"""fs-inout item 3: song analysis only on trigger.

/music/open reads length, waveform and the playback proxy and reuses a stored analysis of the same file content; it
never analyses. /music/analyse/start|status|stop run the analysis as a job with the chosen engine (Beat This! by default
when installed, librosa as the basic fallback); the result is cached per content hash and reused on reopen.
A real short WAV is made with ffmpeg; the beat engine is forced to "not installed" (no GPU) except where stated.
"""
from __future__ import annotations

import asyncio
import os
import shutil
import subprocess
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

import httpx
from fastapi import FastAPI

from tests.backend.helpers import load_repository_plugin_api

_FFMPEG = os.environ.get("FFMPEG_PATH") or shutil.which("ffmpeg") or "C:/ffmpeg/bin/ffmpeg.exe"


@unittest.skipUnless(Path(_FFMPEG).is_file() or shutil.which("ffmpeg"), "ffmpeg is needed to make the test song")
class MusicAnalyseOnTriggerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = load_repository_plugin_api()

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.songs = self.root / "songs"
        self.songs.mkdir()
        self.song = self.songs / "click.wav"
        # 6 s of a 120 bpm click (a 1 kHz blip every 0.5 s) over a low tone: real audio, analysable, tiny.
        subprocess.run([_FFMPEG, "-v", "error", "-y", "-f", "lavfi", "-i",
                        "aevalsrc='0.2*sin(2*PI*110*t)+0.8*sin(2*PI*1000*t)*lt(mod(t,0.5),0.03)':s=22050:d=6",
                        "-ac", "1", str(self.song)], check=True, capture_output=True, timeout=60)
        env = mock.patch.dict(os.environ, {"LOCALAPPDATA": str(self.root / "la"), "FILM_SUITE_BEAT_ENGINE_DIR": str(self.root / "no-engine")})
        env.start()
        self.addCleanup(env.stop)
        self.api._load_music_analysis()

    def _http(self, path: str, payload: object) -> dict:
        async def go() -> httpx.Response:
            app = FastAPI()
            app.include_router(self.api.router)
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
                return await client.post(path, json=payload)
        response = asyncio.run(go())
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def _open(self) -> dict:
        return self._http("/music/open", {"path": str(self.song), "approved_roots": [str(self.songs)]})

    def _wait(self, job_id: str, timeout: float = 120.0) -> dict:
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            status = self._http("/music/analyse/status", {"job_id": job_id})
            if status.get("status") != "running":
                return status
            time.sleep(0.2)
        self.fail("the analysis did not finish")

    def test_open_never_analyses_and_gives_length_waveform_and_proxy(self) -> None:
        engine = self.api.music_analysis
        with mock.patch.object(engine, "analyze", side_effect=AssertionError("open must not analyse")):
            opened = self._open()
        self.assertTrue(opened["ok"], opened)
        self.assertFalse(opened["analysed"])
        self.assertIsNone(opened["analysis"])
        self.assertAlmostEqual(opened["duration"], 6.0, places=2)
        self.assertEqual(opened["buckets_per_sec"], 200)
        self.assertAlmostEqual(len(opened["peaks"]) / 200, 6.0, delta=0.05)
        self.assertTrue(Path(opened["proxy_path"]).is_file())
        self.assertRegex(opened["track_sha256"], r"^[0-9a-f]{64}$")
        # Beat This! not installed here: librosa is the default and Beat This! is listed as not installed.
        self.assertEqual(opened["default_engine"], "librosa")
        self.assertEqual([(e["id"], e["installed"]) for e in opened["engines"]], [("beat_this", False), ("librosa", True)])

    def test_default_engine_is_beat_this_when_installed(self) -> None:
        engine = self.api.music_analysis
        with mock.patch.object(engine._beat_engine, "locate", return_value={"python": "x", "runner": "y"}):
            self.assertEqual(engine.default_engine(), "beat_this")
            self.assertEqual(engine.engine_choices()[0], {"id": "beat_this", "label": "Beat This!", "installed": True, "default": True})

    def test_start_status_done_then_reopen_reuses_the_stored_result(self) -> None:
        started = self._http("/music/analyse/start", {"path": str(self.song), "approved_roots": [str(self.songs)], "engine": "librosa"})
        self.assertTrue(started["ok"], started)
        self.assertRegex(started["job_id"], r"^man_[0-9a-f]{32}$")
        self.assertEqual(started["engine"], "librosa")
        done = self._wait(started["job_id"])
        self.assertEqual(done["status"], "done", done)
        self.assertEqual(done["progress"], 1.0)
        analysis = done["analysis"]
        self.assertEqual(analysis["source_sha256"], started["track_sha256"])
        self.assertTrue(analysis["beats"])
        self.assertEqual(analysis["engine"]["id"], "librosa_v6")
        self.assertNotIn("peaks", analysis)
        engine = self.api.music_analysis
        with mock.patch.object(engine, "analyze", side_effect=AssertionError("reopen must not analyse again")):
            reopened = self._open()
            again = self._http("/music/analyse/start", {"path": str(self.song), "approved_roots": [str(self.songs)], "engine": "librosa"})
            cached = self._wait(again["job_id"])
        self.assertTrue(reopened["analysed"])
        self.assertEqual(reopened["analysis"]["beats"], analysis["beats"])
        self.assertEqual(cached["status"], "done")

    def test_stop_ends_the_job_and_stores_nothing(self) -> None:
        engine = self.api.music_analysis
        real = engine.analyze

        def slow(path, chosen=None, progress=None):
            for _ in range(200):
                progress(0.3, "beats")
                time.sleep(0.02)
            return real(path, chosen, progress)

        with mock.patch.object(engine, "analyze", side_effect=slow):
            started = self._http("/music/analyse/start", {"path": str(self.song), "approved_roots": [str(self.songs)]})
            time.sleep(0.3)
            running = self._http("/music/analyse/status", {"job_id": started["job_id"]})
            stopped = self._http("/music/analyse/stop", {"job_id": started["job_id"]})
            final = self._wait(started["job_id"])
        self.assertEqual(running["status"], "running")
        self.assertEqual(running["stage"], "beats")
        self.assertGreater(running["progress"], 0)
        self.assertIn(stopped["status"], {"running", "stopped"})
        self.assertEqual(final["status"], "stopped")
        self.assertFalse(self._open()["analysed"])

    def test_unknown_job_and_outside_roots_are_refused(self) -> None:
        self.assertEqual(self._http("/music/analyse/status", {"job_id": "man_" + "0" * 32})["reason_code"], "music_analysis_job_unknown")
        outside = self._http("/music/open", {"path": str(self.song), "approved_roots": [str(self.root / "elsewhere")]})
        self.assertIn("error", outside)


if __name__ == "__main__":
    unittest.main()
