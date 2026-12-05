"""Wave 13b lane p13b-img, item 2 (IMG-129, FLUX.2 part): FLUX.2 Klein Replace keeps the base behaviour (maintainer review).

Bench on the approved selection file (seeds 111/7): neutral grey in reference AND latent source replaced the ship but
left a glowing disc with a second sun, a grey ring and an erased skyline; grey only in the latent source
(task variant a) kept the white ship and added the same ring. A recolour is less harmful than a hole in the skyline,
so no neutral fill on any family: the crop sent for Replace is the picture itself (alpha = the soft latent mask).
"""
from __future__ import annotations

import io
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

from tests.backend.test_image_edit import Modules, _png_rgb

SELECTION = Path(__file__).resolve().parent / "fixtures" / "p13b_img" / "replace-selection-frame-960x544.png"
W, H = 960, 544
TARGETS = ("qwen-image-2.1-edit-pe-v3", "flux3-klein-sd-edit-v1", "flux2-klein-9b-kv-edit-v1")


def _harbour() -> np.ndarray:
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float64)
    rgb = np.stack([200 - 60 * (yy / H), 160 + 50 * np.sin(xx / 61.0), 40 + 40 * (yy / H)], axis=-1)
    return np.clip(np.rint(rgb), 0, 255).astype(np.uint8)


class ReplaceCropUnfilledTests(unittest.TestCase):
    def test_replace_crop_is_the_picture_on_every_family(self) -> None:
        api = Modules.load()
        c, s = api._edit_contract_module(), api._edit_service_module
        for target in TARGETS:
            spec = c.latent_mask_for({"operation": "replace", "target_id": target})
            # Changed by w22-img: the current step is the scaled one (w22-img DESIGN); the recorded fixed step stays
            # accepted exactly. Both must send the crop unfilled (no grey, no green) on every family.
            self.assertEqual(spec, c.LATENT_MASK_SPECS["replace"], target)
            # Changed by w23-img: the w22 scaled step (install 128) is legacy now; the tuple is pinned exactly, both entries
            self.assertEqual(c.LEGACY_LATENT_MASK_SPECS["replace"], ({"grow_px": 20, "blur_px": 14, "denoise": 1.0},
                             {"mode": "scaled", "feather_rel": 0.10, "feather_min_px": 32, "feather_max_short_rel": 0.25,
                              "grow_offset_px": 4, "below_rel": 0.35, "denoise": 1.0},
                             # Changed by w24-edit: the w23 room-over-water step (install 129) is legacy too, pinned exactly
                             {"mode": "scaled", "feather_rel": 0.10, "feather_min_px": 32, "feather_max_short_rel": 0.25,
                              "grow_offset_px": 4, "below_rel": 0.35, "keep_edge_objects": True, "denoise": 1.0}), target)
            for step in (spec, c.LEGACY_LATENT_MASK_SPECS["replace"][0]):
                facts = s.prepare(_png_rgb(_harbour()), SELECTION.read_bytes(), contract=c, factor=c.CONTEXT_FACTOR_DEFAULT,
                                  target={**c.EDIT_TARGETS[target], "target_id": target}, latent=dict(step))
                with Image.open(io.BytesIO(facts["crop_png"])) as im:
                    rgb = np.asarray(im.convert("RGB")).astype(np.int32)
                x, y, w, h = facts["crop_box"]
                plain = np.asarray(Image.fromarray(_harbour()[y:y + h, x:x + w]).resize(tuple(facts["work_size"]), Image.Resampling.LANCZOS)).astype(np.int32)
                self.assertEqual(int(np.abs(rgb - plain).max()), 0, target)


if __name__ == "__main__":
    unittest.main()
