"""Lane w25-audio2 (Audio board 2 additions): the music bridge accepts the page's readout block (Bar.Beat, level meter,
numbered sections, pickup) that continuo_music_state hands to Hermes, and refuses malformed ones by name."""
from __future__ import annotations

import importlib.util
import unittest
from pathlib import Path

BRIDGE_PATH = Path(__file__).resolve().parents[2] / "backend" / "film-suite" / "dashboard" / "music_bridge.py"


def _load():
    spec = importlib.util.spec_from_file_location("w25_audio2_music_bridge", BRIDGE_PATH)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


BASE = {
    "key": None, "accents": {"count": 0, "strongest": []}, "energy": {"points": 0, "peak_time": None},
    "layers": {"accents": False, "energy": False}, "timing": {"state": "saved", "preview_bpm": None, "bar_one": 10.519},
}


class ReadoutBlockTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.bridge = _load()

    def music(self, readout):
        return {**BASE, "readout": readout}

    def test_page_readout_is_accepted(self) -> None:
        for readout in (
            {"bar_beat": "38.4", "level": 82.6},
            {"bar_beat": "–", "level": None},
            {"bar_beat": None, "level": None},
            {"bar_beat": "1.1", "level": 0, "pickup": 10.519, "sections": [{"name": "Verse 1", "time": 21.841, "bar": 5}, {"name": "Intro", "time": 0, "bar": None}]},
        ):
            self.bridge._validate_music_block(self.music(readout))

    def test_malformed_readout_is_refused(self) -> None:
        for readout in (
            {"bar_beat": "0.1x", "level": None},
            {"bar_beat": "-1.1", "level": None},
            {"bar_beat": "2.1", "level": 101},
            {"bar_beat": "2.1"},
            {"bar_beat": "2.1", "level": None, "extra": 1},
            {"bar_beat": "2.1", "level": None, "sections": [{"name": "Verse 1", "time": 1, "bar": 0}]},
            {"bar_beat": "2.1", "level": None, "pickup": -1},
        ):
            with self.assertRaises(self.bridge.MusicBridgeValidationError, msg=repr(readout)):
                self.bridge._validate_music_block(self.music(readout))


if __name__ == "__main__":
    unittest.main()
