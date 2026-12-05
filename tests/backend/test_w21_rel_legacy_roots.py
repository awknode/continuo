"""Lane w21-rel AUD-144 (review codex2-architecture finding 4, probe_legacy_roots.py): the legacy Hermes music
tools (continuo_music_analyze / describe / events / spans, backend/film-suite/__init__.py) read a file only
inside the folders the artist approved, exactly like the hand route /music/analyze (routes/music/analysis_1.py:
_confined_music_path(path, _request_roots(..., server_list=True))). A file outside them is refused
folder_not_approved and the engine never runs; an approved file keeps the compact answer."""
from __future__ import annotations

import importlib.util
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from tests.backend.helpers import load_repository_plugin_api
from tests.backend.p5_prj_roots_fixture import approve_for_test

_ROOT = Path(__file__).resolve().parents[2]
_LEGACY = ("continuo_music_analyze", "continuo_music_describe", "continuo_music_events", "continuo_music_spans")
_ANALYSIS = {
    "schema": "flux3.music/6", "duration": 12.0, "identified_recording": None,
    "tempo_global": {"bpm": 120.0, "status": "fixed"}, "tempo_curve_status": "normalized",
    "meter": {"value": 4, "status": "fixed"}, "sections": [{"start": 0.0, "end": 12.0, "label": "A"}],
    "beats": [0.0, 0.5, 1.0], "downbeats": [0.0], "accents": [], "key": "C", "mode": "major",
    "key_confidence": 0.5, "brightness": None, "integer_spans": [{"bars": 4, "seconds": 8.0}],
}


def _args(name: str, path: Path) -> dict:
    if name in ("continuo_music_describe", "continuo_music_events"):
        return {"path": str(path), "start": 0.0, "end": 4.0}
    return {"path": str(path)}


class LegacyMusicRootsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = load_repository_plugin_api()
        spec = importlib.util.spec_from_file_location("film_suite_w21_rel_legacy_tools", _ROOT / "backend" / "film-suite" / "__init__.py")
        cls.tools = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(cls.tools)

        class Context:
            def __init__(self) -> None:
                self.registrations: dict[str, dict] = {}

            def register_tool(self, **kwargs) -> None:
                self.registrations[kwargs["name"]] = kwargs

            def register_skill(self, *args, **kwargs) -> None:
                return None

        cls.context = Context()
        cls.tools.register(cls.context)

    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        base = Path(tmp.name)
        self.approved = base / "approved"
        self.outside = base / "outside"
        self.approved.mkdir()
        self.outside.mkdir()
        self.song = self.approved / "song.wav"
        self.song.write_bytes(b"approved fixture")
        self.stranger = self.outside / "stranger.wav"
        self.stranger.write_bytes(b"not approved")
        env = mock.patch.dict(os.environ, {"LOCALAPPDATA": str(base / "la")}, clear=False)
        env.start()
        self.addCleanup(env.stop)
        approve_for_test(self, self.api, self.approved)

    def _call(self, name: str, args: dict, analyzer) -> dict:
        engine = self.tools.music_analysis
        with mock.patch.object(engine, "analyze_cached", side_effect=analyzer) as patched, \
                mock.patch.object(engine, "summarize", return_value="summary"):
            out = json.loads(self.context.registrations[name]["handler"](args))
        return out, patched

    def test_every_legacy_music_tool_refuses_a_file_outside_the_approved_folders(self) -> None:
        for name in _LEGACY:
            with self.subTest(tool=name):
                out, engine = self._call(name, _args(name, self.stranger), lambda path: dict(_ANALYSIS))
                self.assertEqual(engine.call_count, 0, f"{name} ran the engine on an unapproved file")
                self.assertFalse(out.get("ok"))
                self.assertEqual(out.get("reason_code"), "folder_not_approved", out)

    def test_the_hand_route_refuses_the_same_file_with_the_same_reason(self) -> None:
        # Parity: the route the page calls answers the same refusal for the same file.
        import asyncio
        with mock.patch.object(self.api._load_music_analysis(), "analyze_cached", side_effect=AssertionError("engine ran")):
            routed = asyncio.run(self.api.music_analyze(self.api.MusicAnalyzeRequest(path=str(self.stranger))))
        self.assertEqual(routed.get("reason_code"), "folder_not_approved")
        legacy, _engine = self._call("continuo_music_analyze", {"path": str(self.stranger)}, lambda path: dict(_ANALYSIS))
        self.assertEqual(legacy.get("reason_code"), routed.get("reason_code"))

    def test_an_approved_file_keeps_the_compact_answers(self) -> None:
        for name in _LEGACY:
            with self.subTest(tool=name):
                seen: list[Path] = []
                out, engine = self._call(name, _args(name, self.song), lambda path: (seen.append(Path(path)), dict(_ANALYSIS))[1])
                self.assertTrue(out.get("ok"), out)
                self.assertEqual(engine.call_count, 1)
                self.assertEqual(seen[0].resolve(), self.song.resolve())
                self.assertEqual(out["path"], str(self.song.resolve()))
        analyze, _ = self._call("continuo_music_analyze", {"path": str(self.song)}, lambda path: dict(_ANALYSIS))
        self.assertEqual(analyze["event_counts"], {"beats": 3, "downbeats": 1, "accents": 0})
        self.assertEqual(analyze["summary"], "summary")

    def test_a_path_tool_schema_offers_the_route_scope_fields(self) -> None:
        # The tools take the same scope the route takes (approved_roots narrow, project_ref names the project).
        for name in _LEGACY:
            props = self.context.registrations[name]["schema"]["parameters"]["properties"]
            with self.subTest(tool=name):
                self.assertIn("approved_roots", props)
                self.assertIn("project_ref", props)

    def test_no_other_legacy_tool_takes_a_local_path(self) -> None:
        # Audit (AUD-144): every non-route tool registered by __init__.py; only the four music tools take a path,
        # and they are guarded above. A new path-taking legacy tool must be added to _LEGACY and guarded.
        route_names = {row[0] for row in self.tools_route_rows()}
        for name, registration in self.context.registrations.items():
            if name in route_names or name in _LEGACY:
                continue
            props = registration["schema"]["parameters"]["properties"]
            with self.subTest(tool=name):
                self.assertFalse({"path", "file", "source", "song", "paths"} & set(props), f"{name} takes a local path: {sorted(props)}")

    def tools_route_rows(self):
        spec = importlib.util.spec_from_file_location("film_suite_w21_rel_route_tools", _ROOT / "backend" / "film-suite" / "agent_tools.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module.ROUTE_TOOLS


if __name__ == "__main__":
    unittest.main()
