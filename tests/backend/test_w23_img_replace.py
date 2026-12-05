"""Wave 23 lane w23-img (IMG-129 finish, maintainer decisions): small objects at the selection edge stay.

Reference: Photoshop gives a reflection its own selection below the
object. Changed by w24-edit (maintainer review): Replace edits exactly the selection, so there is no room below and no
water test (the reflection feature is backlog IMG-211). Small objects at the selection edge that it only grazes stay.
"""
from __future__ import annotations

import io
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

from tests.backend.test_image_edit import Modules, _png_l, _png_rgb

FIX = Path(__file__).resolve().parent / "fixtures"
KF0 = FIX / "image_edit" / "live107-kf0.png"
INK = FIX / "image_edit" / "ink-plate-800x600.png"  # synthetic (make_ink_plate.py)
OVAL = FIX / "p13b_img" / "replace-selection-frame-960x544.png"
QWEN = "qwen-image-2.1-edit-pe-v3"
EDGE_OBJECTS_BELOW = ((slice(324, 333), slice(499, 507)), (slice(334, 349), slice(570, 592)))  # small objects just below the oval (kf0 px)
EDGE_OBJECT_INSIDE = (slice(312, 320), slice(510, 534))  # the small object the oval's edge cuts, 35 of 38 dark px inside


def _rgb(path: Path) -> np.ndarray:
    return np.asarray(Image.open(path).convert("RGB"))


def _oval() -> np.ndarray:
    return np.where(np.asarray(Image.open(OVAL).convert("L")) > 0, 255, 0).astype(np.uint8)


def _rect(x0: int, y0: int, x1: int, y1: int, size=(544, 960)) -> np.ndarray:
    m = np.zeros(size, np.uint8)
    m[y0:y1, x0:x1] = 255
    return m


class ReflectionRoomTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        api = Modules.load()
        cls.c = api._edit_contract_module()
        cls.s = api._edit_service_module

    def _prepare(self, picture, mask):
        spec = self.c.latent_mask_for({"operation": "replace", "target_id": QWEN})
        t = {**self.c.EDIT_TARGETS[QWEN], "target_id": QWEN}
        return self.s.prepare(_png_rgb(picture), _png_l(mask), contract=self.c, factor=self.c.CONTEXT_FACTOR_DEFAULT,
                              target=t, latent=spec)

    def test_replace_is_the_selection_over_water_and_over_dry_ground(self) -> None:
        # Changed by w24-edit (maintainer review, Photoshop Generative Fill): no room below anywhere, no reflection
        # record; replaces the w23 water / dry and Auto / On / Off assertions with the same exact step equality.
        kf0 = _rgb(KF0)
        for name, mask in (("oval", _oval()), ("rect", _rect(440, 180, 640, 320)), ("sky", _rect(560, 40, 700, 120))):
            facts = self._prepare(kf0, mask)
            self.assertEqual(facts["snapshot_edit"]["latent_mask"], self.c.LATENT_MASK_SPECS["replace"], name)
            self.assertEqual(facts["snapshot_edit"]["latent_mask"]["below_rel"], 0.0, name)
            self.assertNotIn("reflection", facts["record_crop"], name)

    def test_small_objects_mostly_outside_the_selection_stay_and_one_mostly_inside_is_replaced(self) -> None:
        # maintainer rule: protect small things the selection only grazes (mostly outside it); keeping the small object with
        # 35 of 38 px inside pasted its old outline over the new hull (render), so that one is the artist's
        kf0, oval = _rgb(KF0), _oval()
        facts = self._prepare(kf0, oval)
        spec = facts["snapshot_edit"]["latent_mask"]
        full = self.s.soft_mask(self.s.decode_mask(_png_l(oval), (960, 544)), facts["crop_box"], facts["work_size"], spec,
                                source=kf0)[1]
        lum = kf0[..., 0] * 0.299 + kf0[..., 1] * 0.587 + kf0[..., 2] * 0.114
        keep = self.s.edge_objects(kf0, oval, spec)
        for window in EDGE_OBJECTS_BELOW:  # each small object below is found as one to keep, and its pixels keep the plate
            kept = keep[window] >= 0.99
            self.assertGreaterEqual(int(kept.sum()), 10, window)
            self.assertEqual(int(full[window][kept].max()), 0, f"the small object at {window} keeps the plate")
        self.assertEqual(float(keep[EDGE_OBJECT_INSIDE].max()), 0.0, "the small object mostly inside the selection is not kept")
        # Changed by w24-edit: with no room below, its 3 px outside the selection lie in the soft edge (blended, > 0)
        # and its px inside the selection are painted fully (255), as before
        dark = lum[EDGE_OBJECT_INSIDE] < 60
        inside = oval[EDGE_OBJECT_INSIDE] >= 128
        self.assertEqual(int(full[EDGE_OBJECT_INSIDE][dark & inside].min()), 255, "the small object mostly inside the selection is painted over")
        self.assertGreater(int(full[EDGE_OBJECT_INSIDE][dark & ~inside].min()), 0, "its px outside the selection are blended in the soft edge")
        self.assertEqual(int(full[250, 530]), 255)

    def test_line_art_keeps_the_crisp_step_unchanged(self) -> None:
        ink = _rgb(INK)
        im = Image.new("L", (800, 600), 0)
        from PIL import ImageDraw
        ImageDraw.Draw(im).ellipse((315, 376, 455, 506), fill=255)
        facts = self._prepare(ink, np.asarray(im))
        self.assertEqual(facts["snapshot_edit"]["latent_mask"], {"grow_px": 20, "blur_px": 14, "denoise": 1.0})
        self.assertNotIn("reflection", facts["record_crop"])

    def test_snapshots_of_the_previous_step_still_validate(self) -> None:
        old = {"mode": "scaled", "feather_rel": 0.10, "feather_min_px": 32, "feather_max_short_rel": 0.25,
               "grow_offset_px": 4, "below_rel": 0.35, "denoise": 1.0}
        self.assertTrue(self.c.latent_mask_accepted("replace", QWEN, old))
        # Changed by w24-edit: the w23 dry step is the current step; the w23 water step is a recorded one
        self.assertTrue(self.c.latent_mask_accepted("replace", QWEN, self.c.LATENT_MASK_SPECS["replace"]))
        self.assertTrue(self.c.latent_mask_accepted("replace", QWEN, {**old, "keep_edge_objects": True}))


if __name__ == "__main__":
    unittest.main()
