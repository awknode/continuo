"""Wave 22 lane w22-img2: Replace keeps line art crisp and the soft band stays proportional to the selection.

Reference (a design note, addendum w22-img2):
- w22-img (e4d85751) gave every Replace Krita's scaled soft mask (feather max(10 % diag, 32), grow 4 + f/2, 35 % room
  below). On the owner's flat black/white ink picture that repainted and re-blended a wide band of ink: a grey
  halo under the new locket and softer edges than base 042e516f (vision ranked base first on seeds 111 and 7).
- Krita's 32 px floor assumes selections of a few hundred px; a small selection got a soft band larger than itself.
"""
from __future__ import annotations

import unittest
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

from tests.backend.test_image_edit import Modules, _png_l, _png_rgb

FIX = Path(__file__).resolve().parent / "fixtures"
KF0 = FIX / "image_edit" / "live107-kf0.png"  # the Harbour Demo picture of the owner's case (copy)
INK = FIX / "image_edit" / "ink-plate-800x600.png"  # a synthetic flat-ink plate (make_ink_plate.py beside it)
OVAL = FIX / "p13b_img" / "replace-selection-frame-960x544.png"
QWEN, KLEIN3, KLEIN2 = "qwen-image-2.1-edit-pe-v3", "flux3-klein-sd-edit-v1", "flux2-klein-9b-kv-edit-v1"
BASE_STEP = {"grow_px": 20, "blur_px": 14, "denoise": 1.0}  # the crisp step of base 042e516f


def _rgb(path: Path) -> np.ndarray:
    return np.asarray(Image.open(path).convert("RGB"))


def _ellipse(size: tuple[int, int], box: tuple[int, int, int, int]) -> np.ndarray:
    im = Image.new("L", size, 0)
    ImageDraw.Draw(im).ellipse(box, fill=255)
    return np.asarray(im)


def _tag_mask() -> np.ndarray:
    """The selection on the ink plate: an ellipse inside its blank disc."""
    return _ellipse((800, 600), (315, 376, 455, 506))


def _oval() -> np.ndarray:
    return np.where(np.asarray(Image.open(OVAL).convert("L")) > 0, 255, 0).astype(np.uint8)


def _rect(x0: int, y0: int, x1: int, y1: int) -> np.ndarray:
    m = np.zeros((544, 960), np.uint8)
    m[y0:y1, x0:x1] = 255
    return m


class LineArtTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        api = Modules.load()
        cls.c = api._edit_contract_module()
        cls.s = api._edit_service_module

    def _prepare(self, picture: np.ndarray, mask: np.ndarray, target: str = QWEN):
        spec = self.c.latent_mask_for({"operation": "replace", "target_id": target})
        t = {**self.c.EDIT_TARGETS[target], "target_id": target}
        return self.s.prepare(_png_rgb(picture), _png_l(mask), contract=self.c, factor=self.c.CONTEXT_FACTOR_DEFAULT,
                              target=t, latent=spec)

    def test_flat_ink_plate_keeps_the_crisp_step_and_a_painted_plate_keeps_the_room(self) -> None:
        for target in (QWEN, KLEIN3, KLEIN2):
            facts = self._prepare(_rgb(INK), _tag_mask(), target)
            # line art: exactly base's step (same soft mask, same text: the same seed gives base's crisp object) ...
            self.assertEqual(facts["snapshot_edit"]["latent_mask"], BASE_STEP, target)
            self.assertNotIn("scene_light", facts["snapshot_edit"], target)
            self.assertEqual(facts["record_crop"]["latent_mask"], {**BASE_STEP, "work_size": facts["work_size"]}, target)
            x, y, w, h = facts["crop_box"]
            sel = Image.fromarray(_tag_mask()[y:y + h, x:x + w], mode="L").resize(tuple(facts["work_size"]), Image.Resampling.BILINEAR)
            old = np.asarray(sel.filter(ImageFilter.MaxFilter(41)).filter(ImageFilter.GaussianBlur(14)), dtype=np.uint8)
            old = np.maximum(old, np.where(np.asarray(sel) >= 128, 255, np.asarray(sel)).astype(np.uint8))
            with Image.open(__import__("io").BytesIO(facts["crop_png"])) as im:
                self.assertTrue(np.array_equal(255 - np.asarray(im.getchannel("A")), old), target)
            # ... and the painted harbour keeps the scaled room and its backlight (IMG-129)
            for name, mask in (("oval", _oval()), ("rect", _rect(440, 180, 640, 320))):
                facts = self._prepare(_rgb(KF0), mask, target)
                self.assertEqual(facts["snapshot_edit"]["latent_mask"].get("mode"), "scaled", f"{target} {name}")
                self.assertEqual(facts["snapshot_edit"].get("scene_light"), "backlit", f"{target} {name}")

    def test_the_soft_band_never_outgrows_a_small_selection(self) -> None:
        """A 60 x 50 px selection on kf0: Krita's 32 px floor would blur wider than the object is high."""
        mask = _rect(300, 300, 360, 350)
        facts = self._prepare(_rgb(KF0), mask)
        spec = facts["snapshot_edit"]["latent_mask"]
        x, y, w, h = facts["crop_box"]
        sel = np.asarray(Image.fromarray(mask[y:y + h, x:x + w], mode="L").resize(tuple(facts["work_size"]), Image.Resampling.BILINEAR))
        ys, xs = np.nonzero(sel >= 128)
        short = min(xs.max() - xs.min() + 1, ys.max() - ys.min() + 1)
        ext = self.s.scaled_extent(sel, spec)
        self.assertLessEqual(ext["feather"], round(0.25 * short), ext)
        self.assertGreater(ext["feather"], 0)
        # the large harbour selections are untouched by the cap: Krita's 10 % of the diagonal
        for mask in (_oval(), _rect(440, 180, 640, 320)):
            f = self._prepare(_rgb(KF0), mask)
            x, y, w, h = f["crop_box"]
            sel = np.asarray(Image.fromarray(mask[y:y + h, x:x + w], mode="L").resize(tuple(f["work_size"]), Image.Resampling.BILINEAR))
            ys, xs = np.nonzero(sel >= 128)
            diag = float(np.hypot(xs.max() - xs.min() + 1, ys.max() - ys.min() + 1))
            self.assertEqual(self.s.scaled_extent(sel, f["snapshot_edit"]["latent_mask"])["feather"], round(max(0.10 * diag, 32)))

    def test_ink_step_snapshot_rebuilds_and_a_forged_light_on_it_is_refused(self) -> None:
        from tests.backend.test_p10_img_strength import BASIS, _edit
        snap = self.c.build_edit_snapshot(_edit(self.c, operation="replace", prompt="a small round silver locket",
                                                latent_mask=dict(BASE_STEP)), QWEN, *BASIS, 7)
        self.assertEqual(self.c.rebuild_edit_snapshot(snap), snap)
        with self.assertRaises(self.c.EditRequestError):
            self.c.build_edit_snapshot(_edit(self.c, operation="replace", prompt="a locket", latent_mask=dict(BASE_STEP),
                                             scene_light="backlit"), QWEN, *BASIS, 7)


class BacklitWordingTests(unittest.TestCase):
    """Item 3: the backlit text asks for a reflection broken by the water's ripples and sides as dark as the scene's
    other silhouettes (renders 06.11.: e4d85751's text gave a solid smear and brighter sides)."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.c = Modules.load()._edit_contract_module()

    def test_backlit_text_breaks_the_reflection_and_darkens_the_sides(self) -> None:
        from tests.backend.test_p10_img_strength import BASIS, _edit
        spec = self.c.LATENT_MASK_SPECS["replace"]
        snap = self.c.build_edit_snapshot(_edit(self.c, operation="replace", prompt="a small red wooden fishing boat",
                                                target="the white ship", latent_mask=dict(spec), scene_light="backlit"), QWEN, *BASIS, 7)
        text = snap["artist_input"]["prompt"]
        self.assertIn("broken into the same horizontal ripples as the other reflections on the water", text)
        self.assertIn("its sides facing us in deep shadow as dark as the other silhouettes in the picture", text)
        self.assertEqual(self.c.rebuild_edit_snapshot(snap), snap)
        # a Replace recorded with e4d85751's backlit text still rebuilds with the text it sent
        t = "the white ship in the center of the picture"  # the fixture's crop adds the location phrase
        old_text = (f"Replace {t} completely with a small red wooden fishing boat, so that nothing of {t} remains, with the "
                    "light source directly behind it like everything else in the picture: it is a dark, almost black "
                    "silhouette against the bright background, its own colours only faintly visible in deep shadow, a thin "
                    "warm rim of light along its top edges, and a long dark reflection or shadow of it on the surface below it. "
                    "Keep everything else in the picture exactly the same.")
        self.assertTrue(text.startswith(f"Replace {t} completely"), text)
        old = {**snap, "artist_input": {**snap["artist_input"], "prompt": old_text}}
        self.assertEqual(self.c.rebuild_edit_snapshot(old)["artist_input"]["prompt"], old_text)


if __name__ == "__main__":
    unittest.main()
