"""Lane p12-aud item 3 (AUD-010): the song's IN-OUT is a stored mark of the project and survives a reload.

Reference: Pixaroma load_audio help.mjs:49-50 (typed IN = drag value); Audacity selection toolbar; charter audio
"IN-OUT is a stored mark". /music/range writes {start, end} per track sha256 into <project>/state/music-ranges.json;
/music/range/read gives it back; a clear removes it; OUT before IN is refused with a named reason.
"""
from __future__ import annotations

import asyncio
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import httpx
from fastapi import FastAPI

from tests.backend.helpers import load_repository_plugin_api

PID = "prj_" + "a" * 32
SHA = "b" * 64


class MusicRangeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = load_repository_plugin_api()

    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.project = Path(tmp.name) / "harbour"
        self.project.mkdir()
        patch = mock.patch.object(self.api, "_music_project_directory", side_effect=lambda ref: str(self.project) if ref.project_id == PID else (_ for _ in ()).throw(ValueError("unknown")))
        patch.start()
        self.addCleanup(patch.stop)

    def _post(self, path: str, body: dict) -> dict:
        async def go() -> httpx.Response:
            app = FastAPI()
            app.include_router(self.api.router)
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
                return await client.post(path, json=body)
        response = asyncio.run(go())
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def test_range_is_stored_read_back_and_cleared(self) -> None:
        ref = {"project_id": PID}
        self.assertEqual(self._post("/music/range/read", {"project_ref": ref, "track_sha256": SHA}), {"ok": True, "track_sha256": SHA, "range": None})
        written = self._post("/music/range", {"project_ref": ref, "track_sha256": SHA, "start": 26.438, "end": 52.877, "by": "hermes"})
        self.assertEqual(written, {"ok": True, "track_sha256": SHA, "range": {"start": 26.438, "end": 52.877}})
        doc = json.loads((self.project / "state" / "music-ranges.json").read_text(encoding="utf-8"))
        self.assertEqual(doc, {"schema": "studio.music-ranges/1", "ranges": {SHA: {"start": 26.438, "end": 52.877, "by": "hermes"}}})
        self.assertEqual(self._post("/music/range/read", {"project_ref": ref, "track_sha256": SHA}),
                         {"ok": True, "track_sha256": SHA, "range": {"start": 26.438, "end": 52.877}, "by": "hermes"})
        self.assertEqual(self._post("/music/range", {"project_ref": ref, "track_sha256": SHA}), {"ok": True, "track_sha256": SHA, "range": None})
        self.assertEqual(self._post("/music/range/read", {"project_ref": ref, "track_sha256": SHA})["range"], None)

    def test_out_before_in_is_refused_with_a_reason(self) -> None:
        refused = self._post("/music/range", {"project_ref": {"project_id": PID}, "track_sha256": SHA, "start": 10, "end": 4})
        self.assertEqual(refused, {"ok": False, "reason_code": "music_range_invalid", "message": "OUT must be after IN."})
        self.assertFalse((self.project / "state" / "music-ranges.json").exists())


if __name__ == "__main__":
    unittest.main()
