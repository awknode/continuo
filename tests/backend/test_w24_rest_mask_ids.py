"""w24-rest: generate_edit mask / set_develop_masks ids accept what the tool text says - a mask id as state.develop.masks
shows it (number) or written as text ("1"), or "all" for generate_edit; anything else is refused with a reason that says
what is accepted. Base: a string id "1" failed with "generate_edit mask is invalid". Reference: the hand picks the mask
in the list; Hermes reads the id from state and must be able to send it back as read."""
from __future__ import annotations

import importlib.util
import unittest

from tests.backend.helpers import repository_root


def _bridge():
    spec = importlib.util.spec_from_file_location("w24_rest_image_bridge", repository_root() / "backend" / "film-suite" / "dashboard" / "image_bridge.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class MaskIdTests(unittest.TestCase):
    def setUp(self) -> None:
        self.b = _bridge()
        self.v = self.b.validate_action_payload

    def test_generate_edit_mask_number_text_and_all(self) -> None:
        for given, want in ((1, 1), ("1", 1), (" 7 ", 7), ("all", "all")):
            with self.subTest(given=given):
                out = self.v("generate_edit", {"operation": "remove", "mask": given})
                self.assertEqual(out["mask"], want)

    def test_generate_edit_mask_refusal_names_what_is_accepted(self) -> None:
        for bad in ("x", "0", 0, -1, 1.5, True, "1.0", None):
            with self.subTest(bad=bad):
                with self.assertRaises(Exception) as caught:
                    self.v("generate_edit", {"operation": "remove", "mask": bad})
                self.assertIn('a mask id from state.develop.masks (e.g. 1 or "1") or "all"', str(caught.exception))

    def test_set_develop_masks_select_id_as_text(self) -> None:
        out = self.v("set_develop_masks", {"select": {"id": "2"}})
        self.assertEqual(out["select"], {"id": 2})
        with self.assertRaises(Exception) as caught:
            self.v("set_develop_masks", {"select": {"id": "two"}})
        self.assertIn('a mask id from state.develop.masks (e.g. 1 or "1")', str(caught.exception))
