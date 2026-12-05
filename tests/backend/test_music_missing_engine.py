"""The Music analyse route tells the artist WHICH setup piece is missing.

Hermes' package manager can select a Python environment without the music
engine packages (for example after an update, before the plugin's declared
dependencies were prepared). The route must then name the missing package
instead of the generic "could not be analysed", and must still hide paths.
"""
from __future__ import annotations

import unittest

from tests.backend.helpers import load_repository_plugin_api


class MusicMissingEngineMessageTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = load_repository_plugin_api()

    # P3S-12 spec change (AUD-050/054, VISION Never 1): the missing package is a fact, not an instruction
    # (was: assertIn "'librosa'" + assertIn "Restart Hermes"); now exact equality on the fact text.
    def test_missing_engine_package_is_named_as_a_fact(self) -> None:
        exc = ModuleNotFoundError("No module named 'librosa'", name="librosa")
        message = self.api._music_error(exc)
        self.assertEqual(message, "librosa not installed")
        self.assertNotIn("Restart", message)
        self.assertNotIn("could not be analysed", message)

    def test_submodule_reports_the_top_level_package(self) -> None:
        exc = ModuleNotFoundError("No module named 'numba.core'", name="numba.core")
        self.assertEqual(self.api._music_error(exc), "numba not installed")

    def test_other_failures_keep_their_existing_wording(self) -> None:
        self.assertEqual(self.api._music_error(RuntimeError("boom")), "That track could not be analysed.")
        self.assertEqual(self.api._music_error(RuntimeError("file is empty")), "That track could not be found.")


if __name__ == "__main__":
    unittest.main()
