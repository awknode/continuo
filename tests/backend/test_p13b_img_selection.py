"""Wave 13b lane p13b-img, item 1 (IMG-129): Replace runs on the approved selection FILE.

Item 1: the Replace selection is the approved prototype's oval as a file (fixtures/p13b_img/replace-selection-frame-
960x544.png, sha256 2686d87b...), never retyped numbers. Our latent step (grow 20 + blur 14 at the 1024 work size)
on that file must match the prototype's own soft mask (owner-w12-mask-g20b14.png, owner measured IoU 0.936).

"""
from __future__ import annotations

import hashlib
import io
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

from tests.backend.test_image_edit import Modules, _png_rgb

FIX = Path(__file__).resolve().parent / "fixtures" / "p13b_img"
SELECTION = FIX / "replace-selection-frame-960x544.png"
OWNER_SOFT = FIX / "owner-w12-mask-g20b14.png"
SELECTION_SHA = "2686d87b3feb739648d38ce5ad5694b9c4fd8df6d068542ba69e8d53558b4799"
W, H = 960, 544
QWEN, KLEIN3, KLEIN2 = "qwen-image-2.1-edit-pe-v3", "flux3-klein-sd-edit-v1", "flux2-klein-9b-kv-edit-v1"
GREY = 128


def _harbour() -> np.ndarray:
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float64)
    rng = np.random.default_rng(5)
    rgb = np.stack([200 - 60 * (yy / H), 160 + 50 * np.sin(xx / 61.0), 40 + 40 * (yy / H)], axis=-1)
    return np.clip(np.rint(rgb + rng.normal(0, 3, size=(H, W, 3))), 0, 255).astype(np.uint8)


class ReplaceSelectionFileTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        api = Modules.load()
        cls.c = api._edit_contract_module()
        cls.s = api._edit_service_module
        cls.mask_png = SELECTION.read_bytes()

    def _prepare(self, target: str):
        # Changed by w22-img: the prototype comparison is of the fixed step the prototype used (now a recorded step,
        # still accepted exactly); new Replaces use the scaled step (test_w22_img_replace).
        spec = dict(self.c.LEGACY_LATENT_MASK_SPECS["replace"][0])
        self.assertTrue(self.c.latent_mask_accepted("replace", target, spec))
        t = {**self.c.EDIT_TARGETS[target], "target_id": target}
        facts = self.s.prepare(_png_rgb(_harbour()), self.mask_png, contract=self.c, factor=self.c.CONTEXT_FACTOR_DEFAULT,
                               target=t, latent=spec)
        with Image.open(io.BytesIO(facts["crop_png"])) as im:
            rgba = np.asarray(im.convert("RGBA"))
        x, y, w, h = facts["crop_box"]
        plain = np.asarray(Image.fromarray(_harbour()[y:y + h, x:x + w]).resize(tuple(facts["work_size"]), Image.Resampling.LANCZOS))
        soft = 255 - rgba[..., 3].astype(np.int32)
        return spec, facts, rgba[..., :3].astype(np.int32), plain.astype(np.int32), soft

    def test_selection_file_is_the_approved_one_and_matches_the_prototype_soft_mask(self) -> None:
        self.assertEqual(hashlib.sha256(self.mask_png).hexdigest(), SELECTION_SHA)
        _spec, facts, _rgb, _plain, soft = self._prepare(QWEN)
        self.assertEqual(facts["crop_box"], [274, 1, 512, 512])
        self.assertEqual(facts["mask_sha256"], SELECTION_SHA)
        owner = np.asarray(Image.open(OWNER_SOFT).convert("L"), dtype=np.int32)
        ours, theirs = soft >= 128, owner >= 128
        iou = (ours & theirs).sum() / (ours | theirs).sum()
        self.assertGreaterEqual(round(float(iou), 3), 0.93, f"IoU {iou:.3f}")


if __name__ == "__main__":
    unittest.main()
