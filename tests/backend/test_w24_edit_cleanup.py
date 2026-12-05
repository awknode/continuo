"""Wave 24 lane w24-edit item 1 (maintainer review): Replace edits exactly the selection, with no hint line.

Reference (a design study, PS-GF): in Photoshop Generative Fill the selection is the region, and a
reflection gets its own selection. The Replace panel's size hint and its Room for reflection control broke DESIGN
rule 5 (Quiet), so both are gone for the hand and for Hermes. The full reflection feature is backlog IMG-211.
Red on 306caf0a: the current Replace step leaves room below over water, and the contract and the bridge take
``reflection`` and ``hint``.
"""
from __future__ import annotations

import unittest
from pathlib import Path

import numpy as np
from PIL import Image

from tests.backend.test_image_bridge import BRIDGE_PATH, _load
from tests.backend.test_image_edit import Modules, _png_l, _png_rgb

FIX = Path(__file__).resolve().parent / "fixtures"
KF0 = FIX / "image_edit" / "live107-kf0.png"
OVAL = FIX / "p13b_img" / "replace-selection-frame-960x544.png"
QWEN = "qwen-image-2.1-edit-pe-v3"
REPO = Path(__file__).resolve().parents[2]


def _oval() -> np.ndarray:
    return np.where(np.asarray(Image.open(OVAL).convert("L")) > 0, 255, 0).astype(np.uint8)


class ReplaceIsTheSelectionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        api = Modules.load()
        cls.c = api._edit_contract_module()
        cls.s = api._edit_service_module

    def test_replace_over_water_leaves_no_room_below(self) -> None:
        kf0 = np.asarray(Image.open(KF0).convert("RGB"))
        spec = self.c.latent_mask_for({"operation": "replace", "target_id": QWEN})
        self.assertEqual(spec["below_rel"], 0.0)
        t = {**self.c.EDIT_TARGETS[QWEN], "target_id": QWEN}
        facts = self.s.prepare(_png_rgb(kf0), _png_l(_oval()), contract=self.c, factor=self.c.CONTEXT_FACTOR_DEFAULT,
                               target=t, latent=spec)
        self.assertEqual(facts["snapshot_edit"]["latent_mask"]["below_rel"], 0.0)
        self.assertNotIn("reflection", facts["record_crop"])
        # the soft band never reaches further below the selection than above it (no room below)
        mask = self.s.decode_mask(_png_l(_oval()), (960, 544))
        full = self.s.soft_mask(mask, facts["crop_box"], facts["work_size"], facts["snapshot_edit"]["latent_mask"], source=kf0)[1]
        ys = np.nonzero(mask >= 128)[0]
        soft = np.nonzero(full.max(axis=1) > 0)[0]
        self.assertLessEqual(int(soft.max()) - int(ys.max()), int(ys.min()) - int(soft.min()) + 1)

    def test_recorded_snapshots_with_the_room_still_rebuild(self) -> None:
        old = {"mode": "scaled", "feather_rel": 0.10, "feather_min_px": 32, "feather_max_short_rel": 0.25,
               "grow_offset_px": 4, "below_rel": 0.35, "keep_edge_objects": True, "denoise": 1.0}
        self.assertTrue(self.c.latent_mask_accepted("replace", QWEN, old))

    def test_the_contract_refuses_reflection(self) -> None:
        self.assertFalse(hasattr(self.c, "REFLECTION_ROOM"))
        self.assertFalse(hasattr(self.s, "reflective_below"))
        self.assertNotIn("reflection", self.s.prepare.__code__.co_varnames)


class BridgeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.bridge = _load("film_suite_image_bridge_w24_edit", BRIDGE_PATH)

    def test_generate_edit_has_no_reflection(self) -> None:
        with self.assertRaises(self.bridge.ImageBridgeValidationError):
            self.bridge.validate_action_payload("generate_edit", {"operation": "replace", "prompt": "a boat", "reflection": "off"})
        self.assertNotIn('("reflection", False', Path(BRIDGE_PATH).read_text(encoding="utf-8"))

    def test_published_state_has_no_hint_or_reflection(self) -> None:
        text = Path(BRIDGE_PATH).read_text(encoding="utf-8")
        self.assertNotIn('"hint"', text)
        self.assertNotIn("REFLECTION_ROOM", text)


class NoHintInThePanelTests(unittest.TestCase):
    def test_renderer_has_no_size_hint_and_no_reflection_control(self) -> None:
        parts = REPO / "desktop" / "film-suite" / "src" / "image" / "module" / "parts"
        self.assertFalse((parts / "replace-hint.js").exists())
        gen = (parts / "use-image-generative.js").read_text(encoding="utf-8")
        for gone in ("fw-gen-size-hint", "fw-gen-reflection", "REPLACE_SIZE_HINT", "Room for reflection", "sizeHint"):
            self.assertNotIn(gone, gen)

    def test_the_tool_description_names_neither(self) -> None:
        init = (REPO / "backend" / "film-suite" / "__init__.py").read_text(encoding="utf-8")
        row = next(line for line in init.splitlines() if line.lstrip().startswith('"generate_edit {'))
        self.assertNotIn("reflection", row)
        self.assertNotIn(".hint", row)

    def test_no_gull_wording_left(self) -> None:
        for rel in ("backend/film-suite/dashboard/generation/image_edit_service.py",
                    "backend/film-suite/dashboard/generation/image_edit_contract.py",
                    "tests/backend/test_w23_img_replace.py"):
            self.assertNotRegex((REPO / rel).read_text(encoding="utf-8").lower(), r"\bgulls?\b", rel)


if __name__ == "__main__":
    unittest.main()
