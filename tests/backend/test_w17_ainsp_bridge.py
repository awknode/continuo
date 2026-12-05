"""Lane w17-ainsp item 1 (AUD-077): Hermes hides and shows the Audio inspector like the hand (the ✕ and Ctrl+[).

Reference: the Image inspector (Ctrl+[ toggles it, the ✕ at the right end of the tab row); Hermes does it through the
music bridge verb ``set_inspector {open: bool}`` and reads it back in the published state ``music.inspector``
(``{open, tab}``). Both are refused on the base f283fd01 (verb unsupported, state key unknown).
"""
from __future__ import annotations

import importlib.util
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BRIDGE = ROOT / "backend" / "film-suite" / "dashboard" / "music_bridge.py"


def _bridge():
    spec = importlib.util.spec_from_file_location("w17_ainsp_music_bridge", BRIDGE)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _music_block(**extra):
    return {
        "key": None,
        "accents": {"count": 0, "strongest": []},
        "energy": {"points": 0, "peak_time": None},
        "layers": {"accents": True, "energy": True},
        "timing": {"state": "none", "preview_bpm": None, "bar_one": None},
        **extra,
    }


def _snapshot(music=None):
    state = {
        "schema": "studio.music-ui-state/1", "context_key": "no-project", "context_epoch": "ctx_1", "project_id": None,
        "active_tab": "music", "surface_visible": True,
        "track": {"selected": True, "name": "song.mp3", "sha256": "a" * 64},
        "analysis": {"status": "ready", "available": True, "duration": 12.5},
        "selection": {"start": 1.0, "end": 6.0},
        "transport": {"status": "ready_paused", "ready": True, "playing": False, "logical_time": 1.0, "media_duration": 12.5, "error_code": None},
        "notice": {"tone": "info", "text": "Ready"},
    }
    if music is not None:
        state["music"] = music
    return state


class SetInspectorVerb(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.bridge = _bridge()

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.store = self.bridge.MusicBridgeStore(Path(self.tmp.name))
        self.window = "win_" + "d" * 32
        self.store.write_snapshot(self.window, _snapshot(_music_block()))

    def enq(self, payload):
        return self.store.enqueue_action(self.window, "set_inspector", payload, None, None)["payload"]

    def test_verb_is_allowed_with_its_payload(self):
        self.assertIn("set_inspector", self.bridge._ALLOWED_ACTIONS)
        self.assertEqual(self.bridge.ACTION_PAYLOADS["set_inspector"], (("open", True, "bool"),))
        self.assertEqual(self.enq({"open": False}), {"open": False})
        self.assertEqual(self.enq({"open": True}), {"open": True})
        self.assertIn("set_inspector {open: bool}", self.bridge.payload_description())

    def test_verb_refuses_other_payloads(self):
        for bad in ({}, {"open": 1}, {"open": "false"}, {"open": True, "tab": "song"}, {"shown": True}):
            with self.subTest(bad=bad), self.assertRaises(self.bridge.MusicBridgeValidationError):
                self.enq(bad)

    def test_state_names_the_inspector(self):
        for value in ({"open": True, "tab": "song"}, {"open": False, "tab": "history"}, {"open": True, "tab": "marker"}, {"open": True, "tab": "stem"}):
            with self.subTest(value=value):
                self.store.write_snapshot(self.window, _snapshot(_music_block(inspector=value)))
                self.assertEqual(self.store.list_snapshots(self.window)[0]["state"]["music"]["inspector"], value)

    def test_state_refuses_a_bad_inspector_block(self):
        for bad in ({"open": 1, "tab": "song"}, {"open": True}, {"open": True, "tab": "timing"}, {"open": True, "tab": "song", "w": 3}, "open"):
            with self.subTest(bad=bad), self.assertRaises(self.bridge.MusicBridgeValidationError):
                self.store.write_snapshot(self.window, _snapshot(_music_block(inspector=bad)))


if __name__ == "__main__":
    unittest.main()
