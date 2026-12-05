"""Lane p12-aud item 5 (AUD-008): Hermes halves and doubles the tempo like the hand.

Reference: Rekordbox/Serato x1/2 x2 grid buttons; half-beat grid shift [MX CHANGELOG:267]; whole grid replaced via API
[PL vrgamedevgirl Api_Endpoints.md:75-88]. set_tempo_factor accepts 1/2 and 2 in string and numeric form and queues the
canonical id the page applies (and saves to /music/interpretation); the older factors keep their ids; others refuse.
"""
from __future__ import annotations

import importlib.util
import unittest
from pathlib import Path

_PATH = Path(__file__).resolve().parents[2] / "backend" / "film-suite" / "dashboard" / "music_bridge.py"


def _bridge():
    spec = importlib.util.spec_from_file_location("p12_aud_music_bridge", _PATH)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class TempoFactorTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.bridge = _bridge()

    def _payload(self, factor):
        return self.bridge._validate_action_payload("set_tempo_factor", {"factor": factor})

    def test_half_and_double_are_accepted_in_every_form(self) -> None:
        for factor in ("1/2", 0.5, "0.5"):
            self.assertEqual(self._payload(factor), {"factor": "1/2"}, factor)
        for factor in ("2/1", 2, 2.0, "2"):
            self.assertEqual(self._payload(factor), {"factor": "2/1"}, factor)

    def test_older_factors_keep_their_ids_and_others_refuse(self) -> None:
        self.assertEqual(self._payload(1.5), {"factor": "3/2"})
        self.assertEqual(self._payload("3/4"), {"factor": "3/4"})
        for bad in ("1/3", 3, True, None):
            with self.assertRaises(self.bridge.MusicBridgeValidationError):
                self._payload(bad)


if __name__ == "__main__":
    unittest.main()
