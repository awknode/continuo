"""Wave 11 lane p11-img, item 2: gradient-domain ("membrane") paste for area edits (charter image, maintainer decision 11).

The 4 % inner ramp of 1af1c1de cross-faded the OLD picture back in inside a hard selection (a floating mast
top above the new ship at Replace 100 %), and the global colour match left a tone arc at a soft ellipse in a
smooth sky (step 2.38 against the picture's own 0.86).  stitch now colour-matches the output and adds a
correction that is harmonic inside the selection and equals (picture - matched output) on the one-pixel ring
just outside it; alpha stays the mask, so outside stays byte-identical.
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
MAST_X, MAST_Y = (533, 537), (207, 240)  # a thin dark mast INSIDE the selection, near its top edge


def _sky(seed: int = 11) -> np.ndarray:
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float64)
    rng = np.random.default_rng(seed)
    r = 120 + 90 * (1 - yy / H) + 10 * np.sin(xx / 37.0)
    g = 90 + 60 * (1 - yy / H) + 6 * np.sin(xx / 53.0 + yy / 41.0)
    b = 140 - 50 * (yy / H) + 8 * np.cos(yy / 29.0)
    rgb = np.stack([r, g, b], axis=-1) + rng.normal(0, 1.5, size=(H, W, 3))
    return np.clip(np.rint(rgb), 0, 255).astype(np.uint8)


def _with_mast(sky: np.ndarray) -> np.ndarray:
    src = sky.copy()
    src[MAST_Y[0]:MAST_Y[1], MAST_X[0]:MAST_X[1]] = (25, 22, 20)
    return src


def _hard_mask() -> np.ndarray:
    m = np.zeros((H, W), dtype=np.uint8)
    x0, y0, x1, y1 = SEL
    m[y0:y1, x0:x1] = 255
    return m


def _to_work(region: np.ndarray, shift: np.ndarray | float) -> np.ndarray:
    out = np.asarray(Image.fromarray(region).resize((1024, 1024), Image.Resampling.LANCZOS), dtype=np.float64)
    return np.clip(np.rint(out + shift), 0, 255).astype(np.uint8)


def _matched(svc, src: np.ndarray, out: np.ndarray, mask: np.ndarray) -> np.ndarray:
    """The colour-matched model output at crop size (the reference the composite must keep inside)."""
    x, y, w, h = CROP
    piece = np.asarray(Image.fromarray(out).resize((w, h), Image.Resampling.LANCZOS), dtype=np.uint8)
    return svc._color_match(piece, src[y:y + h, x:x + w], mask[y:y + h, x:x + w] == 0).astype(np.float64)


def _comp(res) -> np.ndarray:
    return np.asarray(Image.open(io.BytesIO(res["composite_png"])).convert("RGB"))


def _blur3(a: np.ndarray) -> np.ndarray:
    p = np.pad(a.astype(np.float64), ((1, 1), (1, 1), (0, 0)), mode="edge")
    return sum(p[dy:dy + a.shape[0], dx:dx + a.shape[1]] for dy in range(3) for dx in range(3)) / 9.0


class MembraneTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Modules.load()._edit_service_module

    def test_no_old_content_comes_back_inside_a_hard_selection(self) -> None:
        # (i) the model drew sky where the mast was (+12 brighter): the composite keeps the model's sky
        sky = _sky()
        src, mask = _with_mast(sky), _hard_mask()
        x, y, w, h = CROP
        out = _to_work(sky[y:y + h, x:x + w], 12.0)
        for op, neutral in (("replace", False), ("fill", "fill"), ("remove", False)):
            with self.subTest(op=op):
                res = self.s.stitch(_png_rgb(src), _png_l(mask), _png_rgb(out), CROP, color_match=True, neutral=neutral, seam=True)
                comp = _comp(res).astype(np.float64)
                ref = _matched(self.s, src, out, mask)
                mast = comp[MAST_Y[0]:MAST_Y[1], MAST_X[0]:MAST_X[1]] - ref[MAST_Y[0] - y:MAST_Y[1] - y, MAST_X[0] - x:MAST_X[1] - x]
                self.assertLessEqual(float(np.abs(mast).mean()), 3.0, "the old mast came back")
                self.assertLessEqual(float(np.abs(mast).max()), 8.0, "the old mast came back")
                x0, y0 = SEL[0], SEL[1]
                rows, cols = slice(y0 + 2, y0 + 40), slice(x0 + 2, x0 + 40)
                left = float(np.abs(comp[rows, x0] - comp[rows, x0 - 1]).mean())
                top = float(np.abs(comp[y0, cols] - comp[y0 - 1, cols]).mean())
                own_l = float(np.abs(comp[rows, x0 - 1] - comp[rows, x0 - 2]).mean())
                own_t = float(np.abs(comp[y0 - 1, cols] - comp[y0 - 2, cols]).mean())
                self.assertLessEqual(left, own_l + 1.0, (left, own_l))
                self.assertLessEqual(top, own_t + 1.0, (top, own_t))
                self.assertEqual(res["changed_outside_mask"], 0)
                self.assertEqual(res["unmasked_sha256_before"], res["unmasked_sha256_after"])
                self.assertEqual(res["seam"], "membrane")

    def test_soft_ellipse_in_a_smooth_sky_leaves_no_tone_arc(self) -> None:
        # (ii) the output's tone shift varies across the crop; a global match leaves an arc at the edge
        src = _sky(5)
        yy, xx = np.mgrid[0:H, 0:W].astype(np.float64)
        cx, cy, rx, ry, feather = 440.0, 150.0, 70.0, 55.0, 0.2  # off the crop centre: the local shift differs from the mean
        rho = np.sqrt(((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2)
        mask = np.rint(np.clip((1.0 - rho) / feather, 0.0, 1.0) * 255).astype(np.uint8)
        x, y, w, h = CROP
        wy, wx = np.mgrid[0:1024, 0:1024].astype(np.float64)
        shift = (40.0 * (wx / 1024 - 0.5) + 30.0 * (wy / 1024 - 0.5))[..., None]
        out = _to_work(src[y:y + h, x:x + w], shift)
        res = self.s.stitch(_png_rgb(src), _png_l(mask), _png_rgb(out), CROP, color_match=True, seam=True)
        comp = _comp(res)
        bc, bs = _blur3(comp), _blur3(src)
        edge, own = [], []
        for t in np.linspace(0, 2 * np.pi, 180, endpoint=False):
            po = (int(round(cy + ry * 1.06 * np.sin(t))), int(round(cx + rx * 1.06 * np.cos(t))))
            pi = (int(round(cy + ry * 0.74 * np.sin(t))), int(round(cx + rx * 0.74 * np.cos(t))))
            self.assertEqual(int(mask[po]), 0)
            self.assertEqual(int(mask[pi]), 255)
            edge.append(float(np.abs(bc[pi] - bc[po]).mean()))
            own.append(float(np.abs(bs[pi] - bs[po]).mean()))
        e, o = float(np.mean(edge)), float(np.mean(own))
        self.assertLessEqual(e, 1.5 * o + 0.5, (e, o))
        self.assertEqual(res["changed_outside_mask"], 0)
        keep = mask == 0
        self.assertTrue(np.array_equal(comp[keep], src[keep]))

    def test_without_seam_the_paste_is_the_plain_alpha_blend(self) -> None:
        # (iii) Relight / Outpaint / Box-native (seam=False) are untouched: alpha = mask, the output as drawn
        src, mask = _with_mast(_sky()), _hard_mask()
        mask[SEL[1]:SEL[1] + 6] = 128
        x, y, w, h = CROP
        out = _to_work(src[y:y + h, x:x + w], 30.0)
        res = self.s.stitch(_png_rgb(src), _png_l(mask), _png_rgb(out), CROP)
        piece = np.asarray(Image.fromarray(out).resize((w, h), Image.Resampling.LANCZOS), dtype=np.uint32)
        a = mask[y:y + h, x:x + w].astype(np.uint32)[..., None]
        want = src.copy()
        want[y:y + h, x:x + w] = ((piece * a + src[y:y + h, x:x + w].astype(np.uint32) * (255 - a) + 127) // 255).astype(np.uint8)
        self.assertTrue(np.array_equal(_comp(res), want))
        self.assertEqual(res["seam"], None)

    def test_whole_picture_gets_no_correction(self) -> None:
        src = _sky()
        mask = np.full((H, W), 255, dtype=np.uint8)
        out = np.full((544, 960, 3), 77, dtype=np.uint8)
        res = self.s.stitch(_png_rgb(src), _png_l(mask), _png_rgb(out), [0, 0, W, H], color_match=True, seam=True)
        self.assertTrue(np.all(_comp(res) == 77))
        self.assertEqual(res["seam"], None)


class LocalMembraneTests(unittest.TestCase):
    """p11-imgb item 1 (owner decision 11, refined): one outlier on the ring must not cast colour over
    the whole area. A dark quay bar crosses both side edges of the selection; inside, the model drew sky. The
    ring difference there is ~-100, elsewhere a smooth tone shift: deep inside the area the correction stays
    the tone shift, the bar's difference fades out within a few pixels of the edge."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.s = Modules.load()._edit_service_module

    def test_an_outlier_on_the_ring_does_not_cast_over_the_area(self) -> None:
        sky = _sky(3)
        src, mask = sky.copy(), _hard_mask()
        bar = slice(240, 270)
        src[bar, 430:630] = (30, 34, 40)  # the quay: crosses the left and right edge of SEL
        x, y, w, h = CROP
        out = _to_work(sky[y:y + h, x:x + w], np.array([6.0, 9.0, 4.0]))  # smooth tone shift, no bar
        res = self.s.stitch(_png_rgb(src), _png_l(mask), _png_rgb(out), CROP, color_match=True, seam=True)
        comp = _comp(res).astype(np.float64)
        ref = _matched(self.s, src, out, mask)
        x0, y0, x1, y1 = SEL
        ring = np.zeros((H, W), bool)
        ring[y0 - 1, x0 - 1:x1 + 1] = ring[y1, x0 - 1:x1 + 1] = True
        ring[y0 - 1:y1 + 1, x0 - 1] = ring[y0 - 1:y1 + 1, x1] = True
        ring_diff = src[ring].astype(np.float64) - ref[ring[y:y + h, x:x + w]]
        tone = np.median(ring_diff, axis=0)  # the tone shift the ring agrees on (the bar is the outlier)
        deep = 3 + 2 + 1  # farther than D + 2 px inside the edge
        corr = comp[y0 + deep:y1 - deep, x0 + deep:x1 - deep] - ref[y0 + deep - y:y1 - deep - y, x0 + deep - x:x1 - deep - x]
        mean = corr.reshape(-1, 3).mean(axis=0)
        self.assertTrue(np.all(np.abs(mean - tone) <= 3.0), (mean.tolist(), tone.tolist()))
        rows = corr[bar.start - y0 - deep:bar.stop - y0 - deep]  # the bar's rows, deep inside
        # only the clipped tone part (+/- T = 12 around the ring median) may reach the bar's rows: at most T / 2
        self.assertLessEqual(float(np.abs(rows.reshape(-1, 3).mean(axis=0) - tone).max()), 6.0, "the quay spread inside")
        # edge exact: the first pixel inside meets the picture where the ring agrees with the tone
        left = float(np.abs(comp[y0 + 2:y0 + 30, x0] - comp[y0 + 2:y0 + 30, x0 - 1]).mean())
        own = float(np.abs(comp[y0 + 2:y0 + 30, x0 - 1] - comp[y0 + 2:y0 + 30, x0 - 2]).mean())
        self.assertLessEqual(left, own + 1.0, (left, own))
        self.assertEqual(res["changed_outside_mask"], 0)
        self.assertEqual(res["unmasked_sha256_before"], res["unmasked_sha256_after"])
        self.assertEqual(res["seam"], "membrane")


if __name__ == "__main__":
    unittest.main()
