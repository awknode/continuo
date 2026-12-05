"""Lane p12-int item 1: the Audio range (p12-aud AUD-010) has an agent read tool.

continuo_music_range_read, called in-process through handlers_for(api), answers the range that
POST /music/range stored, with who set it, and null once the range is cleared.
"""
from __future__ import annotations

import asyncio
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import httpx
from fastapi import FastAPI

from tests.backend.helpers import load_repository_plugin_api, repository_root

PID = "prj_" + "a" * 32
SHA = "c" * 64


def load_tools():
    path = repository_root() / "backend" / "film-suite" / "agent_tools.py"
    spec = importlib.util.spec_from_file_location("test_p12_int_agent_tools", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class MusicRangeToolTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = load_repository_plugin_api()
        cls.tools = load_tools()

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

    def _tool(self, body: dict) -> dict:
        return json.loads(asyncio.run(self.tools.handlers_for(self.api)["continuo_music_range_read"](body)))

    def test_tool_is_mapped_to_the_read_route_only(self) -> None:
        rows = [row for row in self.tools.ROUTE_TOOLS if row[2].startswith("/music/range")]
        self.assertEqual([row[:3] for row in rows], [("continuo_music_range_read", "POST", "/music/range/read")])

    def test_tool_reads_the_range_the_route_wrote(self) -> None:
        ref = {"project_id": PID}
        empty = self._tool({"project_ref": ref, "track_sha256": SHA})
        self.assertEqual((empty["ok"], empty["http_status"], empty["data"]), (True, 200, {"ok": True, "track_sha256": SHA, "range": None}))
        self._post("/music/range", {"project_ref": ref, "track_sha256": SHA, "start": 0.0, "end": 20.0, "by": "artist"})
        read = self._tool({"project_ref": ref, "track_sha256": SHA})
        self.assertEqual((read["ok"], read["http_status"]), (True, 200))
        self.assertEqual(read["data"], {"ok": True, "track_sha256": SHA, "range": {"start": 0.0, "end": 20.0}, "by": "artist"})
        self._post("/music/range", {"project_ref": ref, "track_sha256": SHA})
        self.assertIsNone(self._tool({"project_ref": ref, "track_sha256": SHA})["data"]["range"])


if __name__ == "__main__":
    unittest.main()
