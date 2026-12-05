"""Wave 11 lane p11-img, item 3: instruction texts that ask for matching light and no remnant of the old
object (owner's wording; IMG-120, IMG-121).  The texts they replace stay accepted for jobs a ledger
already holds (legacy_instructions): a ledger holding an unknown text refuses to open."""
from __future__ import annotations

import copy
import unittest

from tests.backend import test_image_edit as _tie
from tests.backend.test_image_edit import Modules

LIGHT = ("lit like the rest of the picture: the same direction, colour and softness of light, with matching shadows "
         "and reflections")
KEEP = "Keep everything else in the picture exactly the same."


class InstructionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = Modules.load()
        cls.c = cls.api._edit_contract_module()
        cls.image_contract = cls.api._image_contract_module()

    def test_new_texts_are_the_owners_wording(self) -> None:
        base = {"prompt": "a small red fishing boat", "instruction_mode": "template", "target": ""}
        # Fill keeps its text (owner's rule, real run B: ghost leak and edge step worse with the new text)
        self.assertEqual(self.c.instruction({**base, "operation": "fill"}, "in the center of the picture"),
                         f"Fill the grey area with a small red fishing boat. {KEEP}")
        self.assertEqual(self.c.instruction({**base, "operation": "replace", "prompt": "a rusty red cargo ship", "target": "the white ship"}, ""),
                         f"Replace the white ship completely with a rusty red cargo ship, so that nothing of the white ship remains, {LIGHT}. {KEEP}")
        self.assertEqual(self.c.instruction({**base, "operation": "restyle", "prompt": "a loose watercolour painting"}, ""),
                         "Redraw the whole picture as a loose watercolour painting. Keep the same composition, every subject and the "
                         "whole background; change only the rendering style. Keep every light source where it is and add none.")
        # Remove, Outpaint, Relight and the located-by-words Fill (Strength below 100 %) are unchanged
        self.assertEqual(self.c.instruction({**base, "operation": "fill", "strength": 0.6}, "in the center of the picture"),
                         f"Add a small red fishing boat in the center of the picture. {KEEP}")
        self.assertTrue(self.c.instruction({**base, "operation": "remove", "prompt": ""}, "").startswith("Fill the grey area with only the background"))


class OldTextsStillOpen(unittest.TestCase):
    """A job recorded with the text a 1af1c1de Suite sent still opens; a text no Suite sent is still refused."""

    _edit = _tie.ContractTests._edit
    _basis = _tie.ContractTests._basis

    @classmethod
    def setUpClass(cls) -> None:
        cls.api = Modules.load()
        cls.c = cls.api._edit_contract_module()
        cls.image_contract = cls.api._image_contract_module()

    def test_jobs_recorded_with_the_texts_before_p11_still_open(self) -> None:
        basis, policy = self._basis()
        cases = [
            (self._edit(), f"Fill the grey area with a butterfly, {LIGHT}, at the scene's scale and perspective. {KEEP}"),
            (self._edit(operation="replace", target="the cup"), f"Replace the cup in the center of the picture with a butterfly. {KEEP}"),
            (self._edit(operation="restyle", prompt="a loose watercolour painting", mask_bbox=[256, 256, 768, 768]),
             "Redraw the whole picture as a loose watercolour painting. Keep the same composition, every subject and the whole "
             "background; change only the rendering style."),
        ]
        for edit, old in cases:
            with self.subTest(op=edit["operation"]):
                snap = self.c.build_edit_snapshot(edit, self.c.QWEN_TARGET_ID, basis, policy, 7)
                self.assertNotEqual(snap["artist_input"]["prompt"], old)
                snap["artist_input"]["prompt"] = old
                self.assertEqual(self.image_contract.validate_snapshot(copy.deepcopy(snap)), self.image_contract.canonical_bytes(snap))
        snap = self.c.build_edit_snapshot(self._edit(operation="replace", target="the cup"), self.c.QWEN_TARGET_ID, basis, policy, 7)
        bad = copy.deepcopy(snap); bad["artist_input"]["prompt"] = f"Fill the grey area with a butterfly, {LIGHT}, at the scene's scale and perspective. {KEEP}"
        with self.assertRaises(self.image_contract.ContractError):
            self.image_contract.validate_snapshot(bad)


if __name__ == "__main__":
    unittest.main()
