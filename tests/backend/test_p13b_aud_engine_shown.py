"""Lane p13b-aud item 2: the engine select decides which stored analysis the Audio page shows.

Maintainer decision: the shown analysis always belongs to the engine named in the engine select; the select starts on
the default engine (Beat This!) whenever its result is stored; switching shows that engine's stored result without
re-analysis; an engine without a stored result shows Analyse, never the other engine's numbers under its name.
Reference: Rekordbox / Serato keep the analyser's result per track; Logic's Smart Tempo shows the mode the user chose.
On 9d818dfa /music/open answered the LAST run of any engine (bench song-a.mp3: librosa's 174? and no bars after a
librosa run although Beat This! is the default and stored).

A real 6 s WAV is analysed by librosa; the Beat This! result is that analysis with the Beat This! engine record and
another tempo (no GPU, no model), written through the same analyze_cached the job runs.
"""
from __future__ import annotations

import asyncio
import copy
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import httpx
from fastapi import FastAPI

from tests.backend.helpers import load_repository_plugin_api

_FFMPEG = os.environ.get("FFMPEG_PATH") or shutil.which("ffmpeg") or "C:/ffmpeg/bin/ffmpeg.exe"


class EngineShownTests(unittest.TestCase):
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
        self.other = self.songs / "other.wav"
        for path, hz in ((self.song, 110), (self.other, 220)):
            subprocess.run([_FFMPEG, "-v", "error", "-y", "-f", "lavfi", "-i",
                            f"aevalsrc='0.2*sin(2*PI*{hz}*t)+0.8*sin(2*PI*1000*t)*lt(mod(t,0.5),0.03)':s=22050:d=6",
                            "-ac", "1", str(path)], check=True, capture_output=True, timeout=60)
        env = mock.patch.dict(os.environ, {"LOCALAPPDATA": str(self.root / "la"), "FILM_SUITE_BEAT_ENGINE_DIR": str(self.root / "no-engine")})
        env.start()
        self.addCleanup(env.stop)
        self.api._load_music_analysis()
        self.engine = self.api.music_analysis
        # Beat This! counts as installed (the default engine) without running it.
        located = mock.patch.object(self.engine._beat_engine, "locate", return_value=self.root / "engine")
        located.start()
        self.addCleanup(located.stop)

    def _open(self, path: Path, engine: str | None = None) -> dict:
        payload = {"path": str(path), "approved_roots": [str(self.songs)], **({"engine": engine} if engine else {})}

        async def go() -> httpx.Response:
            app = FastAPI()
            app.include_router(self.api.router)
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
                return await client.post("/music/open", json=payload)
        response = asyncio.run(go())
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def _store(self, path: Path, *engines: str) -> None:
        librosa = self.engine.analyze(path, "librosa")
        beat_this = copy.deepcopy(librosa)
        beat_this["engine"] = {"id": "beat_this", "decoder": "minimal", "calibration": self.engine._beat_cal.CALIBRATION_VERSION}
        beat_this["tempo_global"] = {**beat_this["tempo_global"], "bpm": 176.47}
        for name in engines:
            with mock.patch.object(self.engine, "analyze", return_value=beat_this if name == "beat_this" else librosa):
                self.engine.analyze_cached(path, name)

    @staticmethod
    def _engine_of(opened: dict) -> str | None:
        record = (opened.get("analysis") or {}).get("engine") or {}
        return {"beat_this": "beat_this", "librosa_v6": "librosa"}.get(record.get("id"))

    def test_a_librosa_run_after_beat_this_keeps_beat_this_shown(self) -> None:
        self._store(self.song, "beat_this", "librosa")
        opened = self._open(self.song)
        self.assertTrue(opened["analysed"], opened)
        self.assertEqual((self._engine_of(opened), opened.get("engine")), ("beat_this", "beat_this"))
        self.assertEqual(opened["analysis"]["tempo_global"]["bpm"], 176.47)
        self.assertEqual(opened.get("stored_engines"), ["beat_this", "librosa"])

    def test_the_select_shows_that_engines_stored_result_without_analysing(self) -> None:
        self._store(self.song, "beat_this", "librosa")
        with mock.patch.object(self.engine, "analyze", side_effect=AssertionError("switching must not analyse")):
            librosa = self._open(self.song, "librosa")
            back = self._open(self.song, "beat_this")
        self.assertEqual((self._engine_of(librosa), librosa.get("engine")), ("librosa", "librosa"))
        self.assertNotEqual(librosa["analysis"]["tempo_global"]["bpm"], 176.47)
        self.assertEqual((self._engine_of(back), back.get("engine"), back["analysis"]["tempo_global"]["bpm"]), ("beat_this", "beat_this", 176.47))

    def test_an_engine_without_a_result_opens_time_only_never_with_the_other_numbers(self) -> None:
        self._store(self.other, "librosa")
        opened = self._open(self.other, "beat_this")
        self.assertEqual((opened["analysed"], opened["analysis"], opened.get("engine"), opened.get("stored_engines")),
                         (False, None, "beat_this", ["librosa"]))
        # Without a named engine the stored one is shown, under its own name.
        plain = self._open(self.other)
        self.assertEqual((self._engine_of(plain), plain.get("engine")), ("librosa", "librosa"))

    def test_the_bars_come_from_the_shown_engines_analysis(self) -> None:
        # Bench song-a.mp3: after a librosa run the page showed Beat This! but the Tempo & meter / Bar 1 grid was built
        # from the last run (librosa: 174 BPM, 246 bars at 3/4). The evidence import takes the shown engine.
        self._store(self.song, "beat_this", "librosa")
        digest = self._open(self.song)["track_sha256"]
        for name, bpm in (("beat_this", 176.47), ("librosa", None)):
            with self.subTest(engine=name):
                path = self.api._music_legacy_cache_file(digest, name)
                stored = __import__("json").loads(Path(path).read_text(encoding="utf-8"))
                self.assertEqual(self._engine_of({"analysis": stored}), name)
                if bpm is not None:
                    self.assertEqual(stored["tempo_global"]["bpm"], bpm)
        self.assertEqual(Path(self.api._music_legacy_cache_file(digest)).name, f"{digest}.json")

    def test_an_unknown_engine_is_refused(self) -> None:
        async def go() -> httpx.Response:
            app = FastAPI()
            app.include_router(self.api.router)
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
                return await client.post("/music/open", json={"path": str(self.song), "approved_roots": [str(self.songs)], "engine": "madmom"})
        self.assertEqual(asyncio.run(go()).status_code, 422)


if __name__ == "__main__":
    unittest.main()
