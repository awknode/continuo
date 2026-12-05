"""Lane p5b-bck item 3 (BCK-027, BCK-034): GET /models/missing never blocks a read on hashing weights.

Base: a cold read hashed every present weight file inside the request (P3: 41.8 s cold, the combined
capability read once > 240 s). Now: the hash cache is read once per call; a file hashed for its
(path, size, mtime) is never read again; a large file not hashed yet answers ``unverified`` at once and
is hashed once in the background on a private one-worker pool; a small file is hashed inline.
A fake models root with small files; ``hashlib`` in the plugin namespace is wrapped to count (and slow
down) every real hash. Never touches a real models folder.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import os
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

import httpx
from fastapi import FastAPI

from tests.backend.helpers import load_repository_plugin_api


class _CountingHashlib:
    """Stands in for ``hashlib`` inside the plugin namespace: counts sha256() objects, optional slow update."""

    def __init__(self, delay: float = 0.0) -> None:
        self.count = 0
        self.delay = delay
        self.lock = threading.Lock()

    def sha256(self, *args):
        with self.lock:
            self.count += 1
        real = hashlib.sha256(*args)
        delay = self.delay

        class Slow:
            def update(self, block):
                if delay:
                    time.sleep(delay)
                real.update(block)

            def hexdigest(self):
                return real.hexdigest()

        return Slow()

    def __getattr__(self, name):
        return getattr(hashlib, name)


class ModelsMissingNeverWaitsForAHashTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = load_repository_plugin_api()

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        root = Path(self.tmp.name)
        self.models = root / "models"
        files = {"vae/a.safetensors": b"weights a" * 8, "loras/b.safetensors": b"weights b" * 8,
                 "text_encoders/c.safetensors": b"weights c" * 8}
        models = {}
        for rel, data in files.items():
            path = self.models / rel
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
            folder, name = rel.split("/")
            models[rel] = {"name": name, "folder": folder, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest(),
                           "url": None, "reason": "test", "license": None, "gated": False}
        models["loras/b.safetensors"]["sha256"] = "0" * 64  # b carries another hash
        sources = {"schema": "studio.model-sources/1", "models": models, "workflows": {
            "wf-a-v1": {"models": ["vae/a.safetensors", "loras/b.safetensors"], "node_packages": []},
            "wf-b-v1": {"models": ["text_encoders/c.safetensors", "vae/a.safetensors"], "node_packages": []}}}
        (root / "model-sources.json").write_text(json.dumps(sources), encoding="utf-8")
        for patch in (mock.patch.object(self.api, "_MODEL_SOURCES_PATH", root / "model-sources.json"),
                      mock.patch.object(self.api, "_model_hash_cache_path", return_value=root / "hashes.json"),
                      mock.patch.dict("os.environ", {"FILM_SUITE_COMFY_MODELS": str(self.models)})):
            patch.start()
            self.addCleanup(patch.stop)
        self.app = FastAPI()
        self.app.include_router(self.api.router)

    async def _get(self, client: httpx.AsyncClient, path: str, params: dict | None = None) -> tuple[float, httpx.Response]:
        started = time.monotonic()
        response = await client.get(path, params=params)
        return time.monotonic() - started, response

    def _run(self, coro_factory):
        async def main():
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=self.app), base_url="http://t") as client:
                return await coro_factory(client)
        return asyncio.run(main())

    def _states(self, response: httpx.Response, workflow: str) -> list[tuple[str, str]]:
        return [(row["name"], row["state"]) for row in response.json()["workflows"][workflow]["missing"]]

    def _wait_hashed(self, counter: _CountingHashlib, expected: int) -> None:
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            if counter.count >= expected and not self.api._MODEL_HASH_PENDING:
                return
            time.sleep(0.02)
        self.fail(f"background hash did not finish: {counter.count} hashes, pending {self.api._MODEL_HASH_PENDING}")

    def test_a_second_call_hashes_nothing(self) -> None:
        counter = _CountingHashlib()
        with mock.patch.object(self.api, "hashlib", counter):
            first = self._run(lambda c: self._get(c, "/models/missing"))[1]
            self.assertEqual(counter.count, 3)  # a, b, c once each (small files: inline)
            self.assertEqual(self._states(first, "wf-a-v1"), [("b.safetensors", "wrong_hash")])
            self.assertEqual(self._states(first, "wf-b-v1"), [])
            for _ in range(3):
                again = self._run(lambda c: self._get(c, "/models/missing"))[1]
                self.assertEqual(again.json(), first.json())
            self.assertEqual(counter.count, 3)
            # A changed file (same size, new content and mtime) is hashed again, once.
            changed = self.models / "vae" / "a.safetensors"
            changed.write_bytes(b"weights A" * 8)
            os.utime(changed, ns=(changed.stat().st_atime_ns, changed.stat().st_mtime_ns + 10_000_000))
            self._run(lambda c: self._get(c, "/models/missing", {"workflow": "wf-a-v1"}))
            self.assertEqual(counter.count, 4)

    def test_a_large_unhashed_file_answers_unverified_at_once_and_is_hashed_once_in_the_background(self) -> None:
        counter = _CountingHashlib(delay=1.5)
        with mock.patch.object(self.api, "hashlib", counter), mock.patch.object(self.api, "_MODEL_HASH_INLINE_BYTES", 8, create=True):
            async def burst(client):
                return await asyncio.gather(*(self._get(client, "/models/missing", {"workflow": "wf-a-v1"}) for _ in range(5)))
            answers = self._run(burst)
            for seconds, response in answers:
                self.assertEqual(response.status_code, 200)
                self.assertLess(seconds, 0.5, f"a read waited {seconds:.2f} s for a hash")
                self.assertEqual(self._states(response, "wf-a-v1"), [("a.safetensors", "unverified"), ("b.safetensors", "unverified")])
            self._wait_hashed(counter, 2)
            self.assertEqual(counter.count, 2)  # five reads, each file hashed once
            seconds, done = self._run(lambda c: self._get(c, "/models/missing", {"workflow": "wf-a-v1"}))
            self.assertLess(seconds, 0.5)
            self.assertEqual(self._states(done, "wf-a-v1"), [("b.safetensors", "wrong_hash")])
            self.assertEqual(counter.count, 2)

    def test_a_trivial_route_answers_within_half_a_second_while_a_cold_read_runs(self) -> None:
        # The combined capability read: /models/missing for all workflows beside a trivial to_thread read.
        counter = _CountingHashlib(delay=1.5)
        with mock.patch.object(self.api, "hashlib", counter), mock.patch.object(self.api, "_MODEL_HASH_INLINE_BYTES", 8, create=True):
            async def combined(client):
                async def trivial():
                    started = time.monotonic()
                    await asyncio.to_thread(lambda: None)
                    return time.monotonic() - started
                return await asyncio.gather(self._get(client, "/models/missing"), trivial())
            (missing_s, missing), trivial_s = self._run(combined)
            self.assertLess(trivial_s, 0.5)
            self.assertLess(missing_s, 0.5, f"/models/missing took {missing_s:.2f} s cold")
            self.assertEqual(missing.status_code, 200)
            self._wait_hashed(counter, 3)
            for _ in range(20):
                seconds, again = self._run(lambda c: self._get(c, "/models/missing"))
                self.assertLess(seconds, 1.0)
            self.assertEqual(self._states(again, "wf-a-v1"), [("b.safetensors", "wrong_hash")])
            self.assertEqual(counter.count, 3)

    def test_the_hash_runs_on_its_own_pool_never_the_default_executor(self) -> None:
        names: list[str] = []
        original = self.api._model_file_sha256

        def spy(path):
            names.append(threading.current_thread().name)
            return original(path)

        with mock.patch.object(self.api, "_model_file_sha256", spy), mock.patch.object(self.api, "_MODEL_HASH_INLINE_BYTES", 8, create=True):
            self._run(lambda c: self._get(c, "/models/missing", {"workflow": "wf-b-v1"}))
            self._wait_hashed(_CountingHashlib(), 0)
        self.assertTrue(names)
        self.assertTrue(all(name.startswith("film-suite-model-hash") for name in names), names)


if __name__ == "__main__":
    unittest.main(verbosity=2)
