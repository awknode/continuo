"""Lane p13-aud item 2 (AUD-007): Bar 1 and the meter by hand and by Hermes.

Reference: R4 (p12-research/R4-bar-one-and-meter.md): Serato X sets the Downbeat Marker and rebuilds the grid from it at
the track BPM; Ableton "Set 1.1.1 Here"; Logic's downbeat and time signature hints are re-run into the tempo map. What is
stored is the anchor + BPM + meter next to the audio. Continuo stores them in /music/interpretation and re-resolves the
bars (/music/map/resolve). On 7f0fdac5 Hermes' jump_bars {count} was refused "payload is invalid" (bench P3 f4) and
there was no meter verb for Hermes.
"""
from __future__ import annotations

import copy
import importlib.util
import tempfile
import unittest
from pathlib import Path

from tests.backend import test_music_resolver as R
from tests.backend.helpers import repository_root

BRIDGE_PATH = repository_root() / "backend" / "film-suite" / "dashboard" / "music_bridge.py"


def _bridge():
    spec = importlib.util.spec_from_file_location("p13_aud_music_bridge", BRIDGE_PATH)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _body(anchor: float, numerator: int | None) -> dict:
    body = R.contracts.default_interpretation_body()
    body["tempo"].update(mode="fixed", bpm=120, grid_source="regular_grid", confirmed_by_artist=True)
    body["downbeat"] = {"mode": "anchor", "anchor_seconds": anchor, "confirmed_by_artist": True}
    if numerator is not None:
        body["meter"] = {"mode": "fixed", "numerator": numerator, "denominator": 4, "regions": [], "confirmed_by_artist": True}
    return body


class BarOneAndMeterResolveTests(unittest.TestCase):
    def test_bar_one_and_meter_round_trip_into_the_bars(self) -> None:
        evidence = R._fixture()
        for numerator, length in ((None, 1.0), (3, 1.5), (4, 2.0)):
            stored = R._persisted(evidence, _body(0.5, numerator))
            # The stored interpretation reads back exactly (anchor, meter) ...
            self.assertEqual(stored["downbeat"], {"mode": "anchor", "anchor_seconds": 0.5, "confirmed_by_artist": True})
            resolved = R.resolver.resolve_music_map(evidence, stored)
            bars = resolved["bars"]
            # ... and the bars start at Bar 1 and are numerator beats long at 120 BPM (the evidence's 2/bar when unset).
            self.assertGreater(len(bars), 3, numerator)
            self.assertEqual((bars[0]["number"], bars[0]["start_seconds"]), (1, 0.5))
            self.assertAlmostEqual(bars[1]["start_seconds"] - bars[0]["start_seconds"], length, places=6)
            if numerator is not None:
                self.assertEqual((resolved["meter"]["status"], resolved["meter"]["beats_per_bar"]), ("fixed", numerator))

    def test_a_re_analysis_keeps_the_artists_bar_one_and_meter(self) -> None:
        # Logic's hints: the analysis is re-run with them; a new evidence for the same song never rewrites the artist's input.
        evidence = R._fixture()
        stored = R._persisted(evidence, _body(0.5, 3))
        again = copy.deepcopy(evidence)
        first = R.resolver.resolve_music_map(evidence, stored)
        second = R.resolver.resolve_music_map(again, stored)
        self.assertEqual([b["start_seconds"] for b in first["bars"]], [b["start_seconds"] for b in second["bars"]])


class HermesBarVerbsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.bridge = _bridge()

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.store = self.bridge.MusicBridgeStore(Path(self.tmp.name))
        from tests.backend.test_music_bridge import MusicBridgeStoreTests
        self.window_id = "win_" + "b" * 32
        self.store.write_snapshot(self.window_id, MusicBridgeStoreTests.snapshot())

    def enq(self, name, payload):
        return self.store.enqueue_action(self.window_id, name, payload, None, None)["payload"]

    def test_jump_bars_takes_count_alone(self) -> None:
        self.assertEqual(self.enq("jump_bars", {"count": 4}), {"direction": 1, "count": 4})  # base: "payload is invalid"
        self.assertEqual(self.enq("jump_bars", {"direction": -1, "count": 2}), {"direction": -1, "count": 2})
        for payload in ({"count": 0}, {"direction": 0, "count": 1}, {"count": 4, "extra": 1}):
            with self.subTest(payload=payload), self.assertRaises(self.bridge.MusicBridgeValidationError):
                self.enq("jump_bars", payload)

    def test_set_meter_and_set_bar_one_are_hermes_verbs(self) -> None:
        self.assertEqual(self.enq("set_meter", {"beats_per_bar": 3}), {"beats_per_bar": 3})
        self.assertEqual(self.enq("set_bar_one", {}), {})
        for payload in ({"beats_per_bar": 0}, {"beats_per_bar": 33}, {"beats_per_bar": True}, {"beats_per_bar": 3.0}, {}):
            with self.subTest(payload=payload), self.assertRaises(self.bridge.MusicBridgeValidationError) as caught:
                self.enq("set_meter", payload)
            self.assertIn("set_meter payload is invalid", str(caught.exception))
        with self.assertRaises(self.bridge.MusicBridgeValidationError):
            self.enq("set_bar_one", {"time": 3.0})

    def test_the_published_meter_is_validated(self) -> None:
        from tests.backend.test_music_bridge import MusicBridgeStoreTests
        helper = MusicBridgeStoreTests.__new__(MusicBridgeStoreTests)
        good = helper.music_block(timing={"state": "saved", "preview_bpm": None, "bar_one": 2.0, "beats_per_bar": 3})
        self.store.write_snapshot(self.window_id, MusicBridgeStoreTests.snapshot(music=good))
        for bad in (0, 33, "3", True):
            with self.subTest(bad=bad), self.assertRaises(self.bridge.MusicBridgeValidationError):
                self.store.write_snapshot(self.window_id, MusicBridgeStoreTests.snapshot(
                    music=helper.music_block(timing={"state": "saved", "preview_bpm": None, "bar_one": 2.0, "beats_per_bar": bad})))


if __name__ == "__main__":
    unittest.main()
