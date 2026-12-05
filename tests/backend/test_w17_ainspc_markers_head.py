"""Lane w17-ainspc item 4: the published Audio inspector state carries the Markers section head text
(``music.inspector.markers``, Tafel 2 D2.s2a "4 sections" / "none"), so Hermes reads what the page shows.
"""
from __future__ import annotations

import importlib.util
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BRIDGE = ROOT / "backend" / "film-suite" / "dashboard" / "music_bridge.py"


def _bridge():
    spec = importlib.util.spec_from_file_location("w17_ainspc_music_bridge", BRIDGE)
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


class MarkersHeadState(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.bridge = _bridge()

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.store = self.bridge.MusicBridgeStore(Path(self.tmp.name))
        self.window = "win_" + "e" * 32

    def test_state_carries_the_markers_head(self):
        for text in ("4 sections", "none", "2 markers", "4 sections \u00b7 2 markers", "93 bars", "1 beat"):
            value = {"open": True, "tab": "song", "markers": text}
            with self.subTest(text=text):
                self.store.write_snapshot(self.window, _snapshot(_music_block(inspector=value)))
                self.assertEqual(self.store.list_snapshots(self.window)[0]["state"]["music"]["inspector"], value)

    def test_without_the_head_the_block_stays_valid(self):
        value = {"open": False, "tab": "history"}
        self.store.write_snapshot(self.window, _snapshot(_music_block(inspector=value)))
        self.assertEqual(self.store.list_snapshots(self.window)[0]["state"]["music"]["inspector"], value)

    def test_refuses_a_bad_markers_head(self):
        for bad in ("", 4, None, "x" * 41, ["4 sections"]):
            with self.subTest(bad=bad), self.assertRaises(self.bridge.MusicBridgeValidationError):
                self.store.write_snapshot(self.window, _snapshot(_music_block(inspector={"open": True, "tab": "song", "markers": bad})))

    def test_other_keys_stay_refused(self):
        with self.assertRaises(self.bridge.MusicBridgeValidationError):
            self.store.write_snapshot(self.window, _snapshot(_music_block(inspector={"open": True, "tab": "song", "markers": "none", "w": 3})))


if __name__ == "__main__":
    unittest.main()
