"""Lane w24-edit, maintainer acceptance finding (Install 129): Generative Restyle inside a Sky mask damaged
the subject (a cream halo around the man, a ghost mast and cut sails, the sky amber instead of violet).

Measured on a real run (a sky picture, SAM3 "sky", Qwen 2.1, 70 %, seed 11): the
mask hugs the sails within 1-3 px and holds no sail pixel. The damage is the composite: the model output comes back
shifted 9-15 px (its own reframing), so the band of new sky next to the rig carried the model's own mast and sails;
the colour match pulled the new sky to the OLD sky's statistics (raw sky mean RGB 64/54/89 -> composite 190/169/140);
the membrane forced the new sky to the subject's colours along the matte edge (the halo).

Photoshop Sky Replacement (Shift Edge, Fade Edge, colour decontamination) composites the new sky through the sky
matte and never pulls it back to the old sky. Restyle now pastes like that: no colour match and no membrane by
default (Restyle re-tones on purpose, like Relight), the output registered to the picture on the kept area, and the
band of DECONTAMINATE_PX next to the kept subject filled from the new sky just inside it.
"""
from __future__ import annotations

import io
import unittest

import numpy as np
from PIL import Image

from tests.backend.test_image_edit import Modules, _png_l, _png_rgb

W, H = 640, 384
MAST = (300, 306)          # x0, x1 (excl): a thin dark mast through the sky
SKY_ROWS = 220             # rows above are sky, below is ground
SHIFT = 9                  # the model's own reframing, px to the right (measured 9-15 on the real run)
VIOLET = np.array([70, 55, 120], np.float64)


def _source() -> np.ndarray:
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float64)
    rng = np.random.default_rng(5)
    sky = np.stack([200 - 0.1 * yy, 150 + 0 * yy, 110 + 0 * yy], -1)
    ground = np.stack([90 + 20 * np.sin(xx / 13.0) + 10 * np.cos(yy / 7.0), 70 + 15 * np.sin(xx / 17.0 + yy / 9.0),
                       50 + 10 * np.cos(xx / 11.0)], -1)
    rgb = np.where((yy < SKY_ROWS)[..., None], sky, ground) + rng.normal(0, 1.0, (H, W, 3))
    rgb[:, MAST[0]:MAST[1]] = [30, 20, 18]
    return np.clip(np.rint(rgb), 0, 255).astype(np.uint8)


def _sky_mask() -> np.ndarray:
    m = np.zeros((H, W), np.uint8)
    m[:SKY_ROWS] = 255
    m[:, MAST[0]:MAST[1]] = 0
    return m


def _model_output(src: np.ndarray) -> np.ndarray:
    """What the model gives back: the picture redrawn with a violet sky, everything shifted SHIFT px right."""
    out = src.astype(np.float64).copy()
    yy = np.mgrid[0:H, 0:W][0]
    sky = (yy < SKY_ROWS)
    rng = np.random.default_rng(9)
    out[sky] = VIOLET + rng.normal(0, 2.0, (int(sky.sum()), 3))
    out[:, MAST[0]:MAST[1]] = [32, 22, 20]
    out = np.roll(out, SHIFT, axis=1)
    out[:, :SHIFT] = out[:, SHIFT:SHIFT + 1]
    return np.clip(np.rint(out), 0, 255).astype(np.uint8)


class RestyleInsideASkyMaskTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = api = Modules.load()
        cls.c, cls.s = api._edit_contract_module(), api._edit_service_module

    def _composite(self) -> tuple[np.ndarray, np.ndarray, dict]:
        src, mask = _source(), _sky_mask()
        intent = self.c.normalize_request({"operation": "restyle", "prompt": "a stormy violet evening sky", "strength": 0.7,
                                           "model": {"family": "qwen-image-2.1"}})
        paste = (self.c.paste_for(intent) if hasattr(self.c, "paste_for")  # the result route's own choice
                 else {"seam": intent["operation"] in self.c.SEAM_OPERATIONS})
        out = self.s.stitch(_png_rgb(src), _png_l(mask), _png_rgb(_model_output(src)), [0, 0, W, H],
                            color_match=intent["color_match"], neutral=False, **paste)
        comp = np.asarray(Image.open(io.BytesIO(out["composite_png"])).convert("RGB")).astype(np.float64)
        return src.astype(np.float64), comp, out

    def test_restyle_keeps_its_new_look(self):
        # Restyle re-tones on purpose (like Relight): no colour match to the old picture, no membrane join
        intent = self.c.normalize_request({"operation": "restyle", "prompt": "watercolour", "model": {"family": "qwen-image-2.1"}})
        self.assertFalse(intent["color_match"])
        self.assertNotIn("restyle", self.c.SEAM_OPERATIONS)
        _src, comp, _out = self._composite()
        open_sky = comp[20:SKY_ROWS - 20, 40:260]
        self.assertLess(float(np.abs(open_sky.mean((0, 1)) - VIOLET).max()), 6.0)  # the sky is the model's violet

    def test_the_subject_stays_and_no_ghost_or_halo_beside_it(self):
        src, comp, out = self._composite()
        self.assertEqual(out["changed_outside_mask"], 0)
        np.testing.assert_array_equal(comp[:, MAST[0]:MAST[1]], src[:, MAST[0]:MAST[1]])  # the mast itself
        # the new sky beside the mast, from 3 px off it: no ghost mast (the model's mast sat SHIFT px right) and no
        # halo (no old-sky or mast colour pulled in): within noise of the model's violet
        band = np.concatenate([comp[10:SKY_ROWS - 10, MAST[0] - 20:MAST[0] - 3], comp[10:SKY_ROWS - 10, MAST[1] + 3:MAST[1] + 20]], 1)
        dev = np.abs(band - VIOLET).max(2)
        self.assertLessEqual(float(np.percentile(dev, 99.5)), 10.0)
        self.assertGreater(float(band.min()), 35.0)  # no dark ghost-mast pixel anywhere in the band

    def test_a_restyle_recorded_before_keeps_its_old_paste(self):
        # recorded before w24-edit: colour match on in the intent; its composite rebuilds as it was (membrane, no matte)
        self.assertEqual(self.c.paste_for({"operation": "restyle", "color_match": True}), {"seam": True, "matte": False})
        self.assertEqual(self.c.paste_for({"operation": "replace", "color_match": True}), {"seam": True})

    def test_the_proof_names_the_registration(self):
        _src, _comp, out = self._composite()
        self.assertEqual(out.get("registered"), [SHIFT, 0])


if __name__ == "__main__":
    unittest.main()
