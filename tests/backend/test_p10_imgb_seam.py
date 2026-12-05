"""Wave 10 fix lane imgb, item 2: no visible rectangle at a hard selection edge.

The edit models redraw the WHOLE crop with a shifted tone; stitch pasted it back through a hard 0/255
mask, so the selection's border showed as a step (owner, real composites: 72.6 / 103.0 across the left /
top edge of Replace 70 %, 5.0 in the picture next to it).  For area edits (fill, replace, remove, restyle)
stitch now tone-matches the output to the crop outside the selection and, where the edge is hard, blends
through a ramp INSIDE the selection.  Outside stays byte-identical.
"""
from __future__ import annotations

import io
import unittest

import numpy as np
from PIL import Image

from tests.backend.test_image_edit import Modules, _png_l, _png_rgb

W, H = 960, 544
SEL = (470, 205, 590, 310)  # x0, y0, x1 (excl), y1 (excl): the boat selection of the real runs
CROP = [274, 1, 512, 512]


def _sky() -> np.ndarray:
    """A sunset-like gradient sky with a little texture (the picture's own step stays small)."""
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float64)
    rng = np.random.default_rng(11)
    r = 120 + 90 * (1 - yy / H) + 10 * np.sin(xx / 37.0)
    g = 90 + 60 * (1 - yy / H) + 6 * np.sin(xx / 53.0 + yy / 41.0)
    b = 140 - 50 * (yy / H) + 8 * np.cos(yy / 29.0)
    rgb = np.stack([r, g, b], axis=-1) + rng.normal(0, 1.5, size=(H, W, 3))
    return np.clip(np.rint(rgb), 0, 255).astype(np.uint8)


def _hard_mask() -> np.ndarray:
    m = np.zeros((H, W), dtype=np.uint8)
    x0, y0, x1, y1 = SEL
    m[y0:y1, x0:x1] = 255
    return m


def _model_output(src: np.ndarray, shift: float = 12.0) -> np.ndarray:
    """What the edit model returns: the crop redrawn at work size, every pixel +12 brighter, a boat inside."""
    x, y, w, h = CROP
    crop = Image.fromarray(src[y:y + h, x:x + w]).resize((1024, 1024), Image.Resampling.LANCZOS)
    out = np.asarray(crop, dtype=np.float64) + shift
    sx0, sy0 = (SEL[0] - x) * 2 + 40, (SEL[1] - y) * 2 + 60
    out[sy0:sy0 + 80, sx0:sx0 + 150] = (150, 40, 30)  # the new boat, well inside the selection
    return np.clip(np.rint(out), 0, 255).astype(np.uint8)


def _steps(comp: np.ndarray, band: int) -> dict[str, float]:
    """Mean RGB step across the selection's left and top edge, the picture's own step just outside, and
    the mean step inside the ramp band (the owner's Outpaint measure)."""
    c = comp.astype(np.float64)
    x0, y0, x1, y1 = SEL
    rows, cols = slice(y0 + band + 2, y0 + 40), slice(x0 + band + 2, x0 + 40)
    left = float(np.abs(c[rows, x0] - c[rows, x0 - 1]).mean())
    top = float(np.abs(c[y0, cols] - c[y0 - 1, cols]).mean())
    own_l = float(np.abs(c[rows, x0 - 1] - c[rows, x0 - 2]).mean())
    own_t = float(np.abs(c[y0 - 1, cols] - c[y0 - 2, cols]).mean())
    k = max(1, band)
    in_l = float(np.mean([np.abs(c[rows, x0 + i + 1] - c[rows, x0 + i]).mean() for i in range(k)]))
    in_t = float(np.mean([np.abs(c[y0 + i + 1, cols] - c[y0 + i, cols]).mean() for i in range(k)]))
    return {"left": left, "top": top, "own_left": own_l, "own_top": own_t, "in_left": in_l, "in_top": in_t}


class SeamTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Modules.load()._edit_service_module

    def _stitch(self, **kw):
        src, mask = _sky(), _hard_mask()
        res = self.s.stitch(_png_rgb(src), _png_l(mask), _png_rgb(_model_output(src)), CROP, **kw)
        comp = np.asarray(Image.open(io.BytesIO(res["composite_png"])).convert("RGB"))
        return src, mask, res, comp

    def test_area_edit_leaves_no_step_at_a_hard_selection_edge(self) -> None:
        for op, neutral in (("replace", False), ("fill", "fill"), ("restyle", False)):
            with self.subTest(op=op):
                src, mask, res, comp = self._stitch(color_match=True, neutral=neutral, seam=True)
                # p11-img (maintainer decision 11): the inner ramp became the gradient-domain join; the
                # step across the edge is now measured right at it (no ramp band to skip)
                self.assertEqual(res["seam"], "membrane")
                band = 0
                self.assertTrue(res["color_matched"])
                m = _steps(comp, band)
                self.assertLessEqual(m["left"], m["own_left"] + m["in_left"], m)
                self.assertLessEqual(m["top"], m["own_top"] + m["in_top"], m)
                # and in absolute terms well below the +12 the model added
                self.assertLess(m["left"], 4.0, m)
                self.assertLess(m["top"], 4.0, m)
                keep = mask == 0
                self.assertEqual(res["changed_outside_mask"], 0)
                self.assertTrue(np.array_equal(comp[keep], src[keep]))
                self.assertEqual(res["unmasked_sha256_before"], res["unmasked_sha256_after"])
                # the new content is there: deep inside the selection the boat is pasted at full weight
                x0, y0 = SEL[0], SEL[1]
                self.assertGreater(int(comp[y0 + 45, x0 + 30, 0]) - int(comp[y0 + 45, x0 + 30, 2]), 80)

    def test_without_the_fix_the_step_is_the_tone_shift(self) -> None:
        # the measure itself bites: the plain paste (no colour match, no ramp) shows the +12 at the border
        _src, _mask, _res, comp = self._stitch()
        m = _steps(comp, 0)
        self.assertGreater(m["left"], m["own_left"] + 6.0, m)
        self.assertGreater(m["top"], m["own_top"] + 6.0, m)

    def test_a_soft_mask_keeps_its_own_edge(self) -> None:
        # a feathered selection keeps its own alpha: the soft values blend the joined output exactly by the mask
        # (p11-img: the join has a ring here, but over black and a flat 200 output it is the output's own +-0)
        src = np.zeros((600, 600, 3), dtype=np.uint8)
        mask = np.zeros((600, 600), dtype=np.uint8)
        mask[300, 300] = 128
        mask[300, 301] = 255
        mask[300, 302] = 64
        out = np.full((1024, 1024, 3), 200, dtype=np.uint8)
        res = self.s.stitch(_png_rgb(src), _png_l(mask), _png_rgb(out), [44, 44, 512, 512], seam=True)
        comp = np.asarray(Image.open(io.BytesIO(res["composite_png"])).convert("RGB"))
        patch = np.asarray(Image.open(io.BytesIO(res["patch_png"])).convert("RGBA"))
        self.assertEqual(int(patch[300, 301, 3]), 255)
        self.assertEqual(int(patch[300, 300, 3]), 128)
        self.assertEqual(int(patch[300, 302, 3]), 64)
        v = int(patch[300, 300, 0])
        self.assertEqual(int(comp[300, 300, 0]), (v * 128 + 127) // 255)
        self.assertEqual(int(comp[300, 301, 0]), int(patch[300, 301, 0]))
        self.assertEqual(res["seam"], "membrane")
        self.assertEqual(res["changed_outside_mask"], 0)

    def test_whole_picture_has_no_edge_to_ramp(self) -> None:
        src = _sky()
        mask = np.full((H, W), 255, dtype=np.uint8)
        out = np.full((544, 960, 3), 77, dtype=np.uint8)
        res = self.s.stitch(_png_rgb(src), _png_l(mask), _png_rgb(out), [0, 0, W, H], color_match=True, seam=True)
        comp = np.asarray(Image.open(io.BytesIO(res["composite_png"])).convert("RGB"))
        self.assertTrue(np.all(comp == 77))  # nothing outside to match, no edge inside the picture
        self.assertEqual(res["seam"], None)


class SeamDefaultTests(unittest.TestCase):
    """Colour match (+ the inner ramp) is on by default for area edits; Box keeps its own default and toggle."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.c = Modules.load()._edit_contract_module()

    def test_area_edits_default_on_and_can_be_turned_off(self) -> None:
        # Changed by w24-edit (maintainer acceptance finding): Restyle is pasted through its matte, never matched back
        for op in ("fill", "replace", "remove"):
            with self.subTest(op=op):
                body = {"operation": op, "prompt": "" if op == "remove" else "a red boat"}
                self.assertIs(self.c.normalize_request(body)["color_match"], True)
                off = dict(body, options={"color_match": False})
                self.assertIs(self.c.normalize_request(off)["color_match"], False)
        relight = self.c.normalize_request({"operation": "relight", "prompt": "warm light"})
        self.assertIs(relight["color_match"], False)  # Relight re-tones on purpose: never matched back
        self.assertEqual(sorted(self.c.SEAM_OPERATIONS), ["fill", "remove", "replace"])
        restyle = self.c.normalize_request({"operation": "restyle", "prompt": "a red boat"})
        self.assertIs(restyle["color_match"], False)
        self.assertEqual(self.c.paste_for(restyle), {"seam": False, "matte": True})


if __name__ == "__main__":
    unittest.main()
