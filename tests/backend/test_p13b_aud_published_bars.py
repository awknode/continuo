"""Lane p13b-aud item 1: the published Audio state names how many bars the artist's grid draws.

Reference: Serato / Rekordbox grid edit: once the artist set the downbeat and the meter, every readout follows the edited
grid. The page publishes music.timing.bars (the drawn bar lines of the artist's grid, null without one) next to
beats_per_bar, so Hermes reads the same bars the hand sees. The bridge validates every published state; on 9d818dfa the
key was refused ("music.timing fields are invalid"), which drops the whole window for Hermes.
"""
from __future__ import annotations

import importlib.util
import tempfile
import unittest
from pathlib import Path

from tests.backend.helpers import repository_root

BRIDGE_PATH = repository_root() / "backend" / "film-suite" / "dashboard" / "music_bridge.py"


def _bridge():
    spec = importlib.util.spec_from_file_location("p13b_aud_music_bridge", BRIDGE_PATH)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class PublishedBarsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.bridge = _bridge()

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.store = self.bridge.MusicBridgeStore(Path(self.tmp.name))
        self.window_id = "win_" + "c" * 32
        from tests.backend.test_music_bridge import MusicBridgeStoreTests
        self.T = MusicBridgeStoreTests
        self.helper = MusicBridgeStoreTests.__new__(MusicBridgeStoreTests)

    def write(self, timing: dict) -> None:
        self.store.write_snapshot(self.window_id, self.T.snapshot(music=self.helper.music_block(timing=timing)))

    def test_the_artists_bar_count_is_published(self) -> None:
        # Base 9d818dfa: MusicBridgeValidationError "music.timing fields are invalid".
        self.write({"state": "saved", "preview_bpm": None, "bar_one": 2.0, "beats_per_bar": 3, "bars": 19})
        self.write({"state": "none", "preview_bpm": None, "bar_one": None, "beats_per_bar": None, "bars": None})

    def test_older_pages_without_bars_still_publish(self) -> None:
        self.write({"state": "saved", "preview_bpm": None, "bar_one": 2.0, "beats_per_bar": 3})
        self.write({"state": "saved", "preview_bpm": None, "bar_one": 2.0})

    def test_a_bad_bar_count_is_refused_with_its_field(self) -> None:
        for bad in (0, -1, "19", True, 19.0, 100001):
            with self.subTest(bad=bad), self.assertRaises(self.bridge.MusicBridgeValidationError) as caught:
                self.write({"state": "saved", "preview_bpm": None, "bar_one": 2.0, "beats_per_bar": 3, "bars": bad})
            self.assertIn("music.timing.bars is invalid", str(caught.exception))
        with self.assertRaises(self.bridge.MusicBridgeValidationError) as caught:
            self.write({"state": "saved", "preview_bpm": None, "bar_one": 2.0, "bars": 4, "extra": 1})
        self.assertIn("music.timing fields are invalid", str(caught.exception))


if __name__ == "__main__":
    unittest.main()
