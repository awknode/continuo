"""Lane w25-sky (GEM-077, maintainer acceptance on Install 130): the Sky Replacement composite to film-still
quality. References (a design study): Photoshop Sky Replacement (Shift Edge, Fade Edge, Lighting and
Color Adjustment), Select and Mask Decontaminate Colors, Luminar Sky AI (Horizon Blending, Defocus, Reflection Amount
+ Water Blur), Resolve Fusion sky replacement (Darken-merge gradations). Red on b6630104, green on HEAD.

The test picture carries every defect the compositor named on the artist's ferryman, in the shape it had there
(measured on the renders): a 2 px dark scan border on top that the AI mask leaves out, a
LIGHT mast (sunlit) and a dark stay through the sky, a narrow slot of old sky enclosed between mast and jib that the
mask leaves out, a subject edge pixel mixing the old sky (the warm rim), a hard horizon with a dark shoreline, a model
output whose left 8 columns are stretched copies of one column and whose top row is darker (VAE edge), a model sky
sharper than the photo, and smooth sunset-lit water under the horizon.
"""
from __future__ import annotations

import io
import unittest

import numpy as np
from PIL import Image

from tests.backend.test_image_edit import Modules, _png_l, _png_rgb

W, H = 480, 320
HORIZON = 200
OLD_SKY = np.array([214.0, 166.0, 120.0])
SAIL = np.array([90.0, 30.0, 14.0])
MAST = (300, 303)          # a light mast, sunlit (cream) - the "cross" at the masthead was this kind of pixel
MAST_COL = np.array([236.0, 214.0, 180.0])
SAIL_L = (240, 300)
SLOT = (303, 309)          # old sky between mast and jib, rows 90..HORIZON, the mask leaves it out
SAIL_R = (309, 350)
SUBJECT_TOP = 60


def _stay():
    return sorted({(int(round(120 + 60 * t)), int(round(40 + 120 * t))) for t in np.linspace(0.0, 1.0, 400)})


def _picture() -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    rng = np.random.default_rng(7)
    yy = np.mgrid[0:H, 0:W][0].astype(np.float64)
    rgb = np.zeros((H, W, 3))
    rgb[:] = OLD_SKY - np.stack([0 * yy, 0.04 * yy, 0.06 * yy], -1)
    rgb[:2] = [50.0, 32.0, 14.0]                                       # the dark scan border on top
    rgb[HORIZON - 2:HORIZON + 1] = [120.0, 104.0, 92.0]                # a thin dark shoreline
    rgb[HORIZON + 1:] = [150.0, 112.0, 82.0]                           # smooth water lit like the old sky
    sails = np.zeros((H, W), bool)
    sails[SUBJECT_TOP:HORIZON, SAIL_L[0]:SAIL_L[1]] = True
    sails[90:HORIZON, SAIL_R[0]:SAIL_R[1]] = True
    rgb[sails] = SAIL
    rgb[40:HORIZON, MAST[0]:MAST[1]] = MAST_COL
    rgb[SUBJECT_TOP:HORIZON, SAIL_L[0] - 1] = 0.5 * SAIL + 0.5 * OLD_SKY  # the warm rim
    for x, y in _stay():
        rgb[y, x] = [40.0, 30.0, 26.0]
    rgb += rng.normal(0.0, 1.2, rgb.shape)                             # film grain
    mask = np.zeros((H, W), np.uint8)
    mask[2:HORIZON - 2] = 255
    mask[sails] = 0
    mask[40:HORIZON, MAST[0]:MAST[1]] = 255                            # the light mast reads as sky to the AI mask
    mask[90:HORIZON, SLOT[0]:SLOT[1]] = 0                              # the slot is left out
    mask[SUBJECT_TOP:HORIZON, SAIL_L[0] - 1] = 0
    model = rgb.copy()
    violet = np.array([70.0, 60.0, 100.0]) + 30.0 * np.sin(np.mgrid[0:H, 0:W][1] / 7.0)[..., None] * np.array([1, 1, 1])
    model[:HORIZON] = violet[:HORIZON]
    model[:HORIZON][sails[:HORIZON]] = SAIL
    model[:HORIZON, :8] = model[:HORIZON, 8:9]                         # stretched left columns
    model[0] = 20.0                                                    # the model's dark VAE edge row
    return np.clip(np.rint(rgb), 0, 255).astype(np.uint8), mask, np.clip(np.rint(model), 0, 255).astype(np.uint8)


class SkyReplacementV2Test(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        api = Modules.load()
        cls.c, cls.s = api._edit_contract_module(), api._edit_service_module
        cls.src, cls.mask, cls.model = _picture()

    def _run(self, sky=None):
        intent = self.c.normalize_request({"operation": "restyle", "prompt": "a stormy violet evening sky with heavy clouds",
                                           "options": {"sky": {} if sky is None else sky}, "model": {"family": "qwen-image-2.1"}})
        mask, _f = self.s.refine_sky(self.src, self.mask)
        out = self.s.stitch(_png_rgb(self.src), _png_l(mask), _png_rgb(self.model), [0, 0, W, H], color_match=intent["color_match"],
                            neutral=False, **self.c.paste_for(intent))
        return intent, np.asarray(Image.open(io.BytesIO(out["composite_png"])).convert("RGB")).astype(np.float64), out

    def test_defaults_add_luminar_haze_and_reflection(self):
        intent, _comp, out = self._run()
        self.assertEqual(intent["sky"]["haze"], 40)
        self.assertEqual(intent["sky"]["reflect"], 70)
        self.assertEqual(out["sky"].get("version"), 2)
        with self.assertRaises(self.c.EditRequestError):
            self.c.normalize_request({"operation": "restyle", "prompt": "x", "options": {"sky": {"haze": 101}}})

    def test_item1_matte_the_top_border_the_slot_and_the_light_mast(self):
        _i, comp, _o = self._run()
        sky_lum = comp[10:HORIZON - 20, 20:200].mean()
        # the dark scan border on top becomes the new sky (no "light line along the top border" or dark one)
        self.assertLess(abs(comp[0:2, 20:200].mean() - sky_lum), 12.0)
        # the slot of old sky between mast and jib takes the new sky (no cream wedge)
        slot = comp[100:HORIZON - 10, SLOT[0] + 1:SLOT[1] - 1].reshape(-1, 3)
        self.assertGreater(float(np.linalg.norm(slot.mean(0) - OLD_SKY)), 90.0, slot.mean(0))
        # the warm rim of the sail is gone (no 2-4 px warm halo)
        rim = comp[SUBJECT_TOP + 10:HORIZON - 10, SAIL_L[0] - 1]
        self.assertLess(float((rim[:, 0] - rim[:, 2]).mean()), 70.0)
        # the sails stay whole (no holes "bitten" in)
        sail = comp[SUBJECT_TOP + 10:HORIZON - 10, SAIL_L[0] + 3:SAIL_L[1] - 3].reshape(-1, 3)
        self.assertLess(float(np.abs(sail - SAIL).max()), 40.0)
        # the dark stay survives (thin standing rigging)
        stay = np.array([comp[y, x] for x, y in _stay() if 10 < y < HORIZON - 4])
        self.assertLess(float(stay.mean()), 45.0)

    def test_item2_plate_no_stretched_edge_no_top_line_grain_matched(self):
        _i, comp, _o = self._run()
        L = comp @ [0.299, 0.587, 0.114]
        rows = slice(12, HORIZON - 30)
        dx_edge = np.abs(np.diff(L[rows, 0:7], axis=1)).mean()
        dx_mid = np.abs(np.diff(L[rows, 40:200], axis=1)).mean()
        self.assertGreater(dx_edge / dx_mid, 0.4, (dx_edge, dx_mid))   # no flat streaks from a stretched column (b6630104: 0.28)
        self.assertLess(abs(L[0:2, 20:200].mean() - L[4:12, 20:200].mean()), 6.0)
        from scipy import ndimage
        hf = lambda x: (x - ndimage.gaussian_filter(x, 2.0))[12:150, 20:110].std()  # noqa: E731  (clean sky: left of the stay)
        ratio = hf(L) / hf(self.src.astype(np.float64) @ [0.299, 0.587, 0.114])
        self.assertTrue(0.6 < ratio < 1.6, ratio)                      # the plate's fine detail matches the photo's

    def test_item3_water_takes_the_new_sky_and_zero_keeps_it(self):
        _i, comp, out = self._run()
        sky = comp[HORIZON - 30:HORIZON - 6, 20:200].reshape(-1, 3).mean(0)
        water = comp[HORIZON + 8:HORIZON + 60, 20:200].reshape(-1, 3).mean(0)
        src_w = self.src[HORIZON + 8:HORIZON + 60, 20:200].reshape(-1, 3).mean(0).astype(np.float64)
        chroma = lambda c: c - c @ [0.299, 0.587, 0.114]  # noqa: E731
        self.assertLess(float(np.linalg.norm(chroma(water) - chroma(sky))), 0.5 * float(np.linalg.norm(chroma(src_w) - chroma(sky))))
        self.assertIn("reflect", out["sky"]["outside_by"])
        _i0, comp0, out0 = self._run({"shift_edge": 0, "lighting": 0, "color": 0, "haze": 0, "reflect": 0})
        self.assertEqual(out0["changed_outside_mask"], 0)
        np.testing.assert_array_equal(comp0[HORIZON + 1:], self.src[HORIZON + 1:].astype(np.float64))

    def test_item4_horizon_is_a_soft_haze_not_a_ruler(self):
        _i, comp, _o = self._run()
        L = comp @ [0.299, 0.587, 0.114]
        jump = lambda img: float(np.abs(np.diff(img[HORIZON - 12:HORIZON + 8, 20:200].mean(1))).max())  # noqa: E731
        _i0, comp0, _o0 = self._run({"haze": 0, "reflect": 0})
        L0 = comp0 @ [0.299, 0.587, 0.114]
        seam = lambda img: abs(float(img[HORIZON - 3, 20:200].mean() - img[HORIZON - 2, 20:200].mean()))  # noqa: E731
        # the sky's last row against the row under it (the mask ends at HORIZON - 3): a ruler cut without haze, a
        # gradation with it; and no row-to-row jump in the band (shoreline included) as large as the hard cut's
        self.assertLess(seam(L), 0.5 * seam(L0), (seam(L), seam(L0)))  # b6630104: no haze, the cut itself
        self.assertLess(jump(L), 0.75 * jump(L0), (jump(L), jump(L0)))

    def test_a_recipe_recorded_before_rebuilds_as_it_was(self):
        # w24-edit2 settings (no haze/reflect) keep the v1 composite byte for byte
        old = {"shift_edge": 2, "fade_edge": 1, "brightness": 0, "temperature": 0, "lighting_mode": "multiply", "lighting": 50, "color": 50}
        mask, _f = self.s.refine_sky(self.src, self.mask)
        out = self.s.stitch(_png_rgb(self.src), _png_l(mask), _png_rgb(self.model), [0, 0, W, H], matte=True, sky=old)
        self.assertNotIn("version", out["sky"])
        full = self.src.copy()
        piece, _r = self.s.register_output(self.src, self.model, mask == 0)
        full[:] = piece
        ref = self.s.sky_composite(self.src, full, mask, old)[0]
        np.testing.assert_array_equal(np.asarray(Image.open(io.BytesIO(out["composite_png"])).convert("RGB")), ref)


if __name__ == "__main__":
    unittest.main()
