"""Lane w29-fix2 IMG-221 widen (owner, Install 133, 15:48: double-clicking song-a.mp3 in Audio Media froze every
film-suite route for ~30 s; the 2912 px edit result froze them for a minute). The backend is one process with one event
loop: any sync ffmpeg / ffprobe / ledger work inside an async route stops every other route for as long as it runs.

Measured on 97a7a88c (this machine): /music/open, /music/peaks and /music/analyze on song-a.mp3 run their work in worker
threads (loop stall <= 0.14 s); /media/feed read both ledgers ON the loop; /media/frame, /media/prepare and /media/trim
ran ffprobe and ffmpeg ON the loop (seconds per clip, blocking everything). Reference: an app server never does blocking
I/O on its event loop (asyncio docs: "run blocking calls in an executor"; Starlette runs sync endpoints in a threadpool).

Test: while each heavy route runs, a trivial route (/music/bridge/state) answers in < 1 s. The heavy work is made long
on purpose (ffmpeg/ffprobe through a helper that also sleeps 3 s, a ledger read that sleeps 3 s), so the test measures
WHERE the work runs, not how fast this machine is. Red on 97a7a88c, green on HEAD.
"""
from __future__ import annotations

import asyncio
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

import httpx
from fastapi import FastAPI

from tests.backend.helpers import load_repository_plugin_api, make_clip
from tests.backend.p5_prj_roots_fixture import approve_for_test

SLOW_S = 3.0
WINDOW = "win_" + "a" * 32


class ResponsiveTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self) -> None:
        self.api = load_repository_plugin_api()
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.clip = self.root / "clip.mp4"
        make_clip(self.clip, duration=1, fps=24)
        approve_for_test(self, self.api, self.root)
        app = FastAPI(); app.include_router(self.api.router)
        self.http = httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t", timeout=60)

    async def asyncTearDown(self) -> None:
        await self.http.aclose()
        self.tmp.cleanup()

    async def _while(self, heavy) -> tuple[float, float]:
        """Starts ``heavy`` (a request), then times a trivial route on the same loop while it runs."""
        started = time.perf_counter()
        task = asyncio.ensure_future(heavy())
        # The quick request is asked for 0.3 s after the heavy one (inside its slow part) and must answer by 0.3 + 1 s
        # after that start: on a blocked loop the 0.3 s sleep itself only ends when the slow part does.
        await asyncio.sleep(0.3)
        quick = await self.http.post("/music/bridge/state", json={"window_id": WINDOW, "state": {"surface": "music"}})
        took = time.perf_counter() - started - 0.3
        self.assertEqual(quick.status_code, 200, quick.text)
        heavy_answer = await task
        whole = time.perf_counter() - started
        # the heavy request really ran its slow part (else the test proves nothing)
        self.assertGreater(whole, SLOW_S - 0.5, f"the heavy request ended after {whole:.2f} s: {heavy_answer.status_code} {heavy_answer.text[:200]}")
        return took, whole

    def _slow(self, fn):
        def slowed(*a, **k):
            time.sleep(SLOW_S)  # a long decode / probe: blocks whatever thread it runs on
            return fn(*a, **k)
        return slowed

    async def test_media_frame_never_blocks_the_other_routes(self) -> None:
        with mock.patch.object(self.api, "probe_media", self._slow(self.api.probe_media)):
            took, _ = await self._while(lambda: self.http.post("/media/frame", json={"path": str(self.clip), "frame": 3, "fps": 24, "width": 160, "approved_roots": [str(self.root)]}))
        self.assertLess(took, 1.0, f"/music/bridge/state waited {took:.2f} s behind /media/frame")

    async def test_media_prepare_never_blocks_the_other_routes(self) -> None:
        with mock.patch.object(self.api, "probe_media", self._slow(self.api.probe_media)):
            took, _ = await self._while(lambda: self.http.post("/media/prepare", json={"src": str(self.clip), "start": 0.0, "end": 0.5, "approved_roots": [str(self.root)]}))
        self.assertLess(took, 1.0, f"/music/bridge/state waited {took:.2f} s behind /media/prepare")

    async def test_media_feed_never_blocks_the_other_routes(self) -> None:
        with mock.patch.object(self.api, "_image_media_window", self._slow(lambda scope: ([], False))):
            took, _ = await self._while(lambda: self.http.post("/media/feed", json={"schema": "studio.media-feed/1", "owner_scope": "film_owner:scratch"}))
        self.assertLess(took, 1.0, f"/music/bridge/state waited {took:.2f} s behind /media/feed")

    async def test_music_open_never_blocks_the_other_routes(self) -> None:
        song = self.root / "song.wav"
        import wave
        with wave.open(str(song), "wb") as w:
            w.setnchannels(1); w.setsampwidth(2); w.setframerate(8000); w.writeframes(b"\0\0" * 8000)
        with mock.patch.object(self.api, "_music_proxy_peaks", self._slow(self.api._music_proxy_peaks)):
            took, _ = await self._while(lambda: self.http.post("/music/open", json={"path": str(song), "approved_roots": [str(self.root)]}))
        self.assertLess(took, 1.0, f"/music/bridge/state waited {took:.2f} s behind /music/open")


    async def test_a_held_image_film_root_lock_never_stalls_the_loop(self) -> None:
        """Lane w30-fix3 item 3 (w29 open question): ~40 async routes took _IMAGE_FILM_ROOT_LOCK (a threading lock) ON the
        event loop; a worker thread holding it (a background image job, a long root open) froze every route. A route that
        waits for the lock (/image/sources/catalog) now yields while it waits: a trivial route answers in < 1 s, and the
        waiting route still runs its critical section once the lock is free."""
        import threading
        held, release = threading.Event(), threading.Event()

        def holder() -> None:
            with self.api._IMAGE_FILM_ROOT_LOCK:
                held.set()
                release.wait(10)

        thread = threading.Thread(target=holder, daemon=True)
        thread.start()
        self.assertTrue(held.wait(5))
        threading.Timer(SLOW_S, release.set).start()
        from types import SimpleNamespace
        served = []

        class _Root:  # the initialized root: its critical section only records that it ran
            def _require_open(self) -> None:
                return None

            def profile_image_source_catalog(self, scope_id: str) -> dict:
                served.append(scope_id)
                return {"ok": True}

        patches = [mock.patch.object(self.api, "_IMAGE_FILM_ROOT", _Root()),
                   mock.patch.object(self.api, "resolve_trusted_image_film_caller_scope", return_value=SimpleNamespace(scope_id="imgcaller_" + "a" * 64))]
        for patch in patches:
            patch.start()
        try:
            took, whole = await self._while(lambda: self.http.post("/image/sources/catalog", json={"schema": "studio.image-source-catalog-request/1", "kind": "image_source_catalog"}))
        finally:
            release.set()
            thread.join(5)
            for patch in patches:
                patch.stop()
        self.assertEqual(served, ["imgcaller_" + "a" * 64], "the waiting route ran its critical section once the lock was free")
        self.assertLess(took, 1.0, f"/music/bridge/state waited {took:.2f} s while a worker held the Image/Film root lock")
        self.assertFalse(self.api._IMAGE_FILM_ROOT_LOCK._is_owned(), "the waiting route left the lock held")

    async def test_no_async_route_waits_for_the_root_lock_on_the_loop(self) -> None:
        """Every async route body takes the root lock through the loop-safe gate, never a bare ``with`` (static guard)."""
        import ast
        from tests.backend.helpers import repository_root
        bare = []
        for path in sorted((repository_root() / "backend" / "film-suite" / "dashboard" / "routes").rglob("*.py")):
            tree = ast.parse(path.read_text(encoding="utf-8"))
            for fn in ast.walk(tree):
                if not isinstance(fn, ast.AsyncFunctionDef):
                    continue
                for node in ast.walk(fn):
                    if isinstance(node, ast.With) and any(isinstance(i.context_expr, ast.Name) and i.context_expr.id == "_IMAGE_FILM_ROOT_LOCK" for i in node.items):
                        bare.append(f"{path.name}:{node.lineno} {fn.name}")
        self.assertEqual(bare, [])

if __name__ == "__main__":
    unittest.main()
