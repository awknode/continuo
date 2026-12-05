"""Wave 22 lane w22-img (IMG-129): Replace gives a whole object that sits in the picture.

Reference (a design note):
- Krita AI Diffusion scales the denoise mask with the selection: feather = max(10 % of the selection diagonal, 32 px)
  and grow = 4 + feather / 2 (KR-model 1561-1610, settings.py 218-245).
- Photoshop says to select "a little bigger" so there is room to blend in, and gives a reflection its own area below
  the object (ADOBE add-objects 00:28, create-reflections 00:31).
- Base 042e516f used a fixed grow of 20 + blur 14 at the 1024 work size (about 10 + 7 px in the picture). That left
  no room at a tight oval or rectangle, so the hull was cut (case C).
- Live 116: the new boat was front-lit in a backlit sunset.
"""
from __future__ import annotations

import io
import unittest
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

from tests.backend.test_image_edit import Modules, _png_l, _png_rgb
from tests.backend.test_p10_img_strength import BASIS, _edit

FIX = Path(__file__).resolve().parent / "fixtures"
KF0 = FIX / "image_edit" / "live107-kf0.png"  # the Harbour Demo picture of the owner's case (copy, read only)
OVAL = FIX / "p13b_img" / "replace-selection-frame-960x544.png"  # the approved selection (sha 2686d87b)
QWEN, KLEIN3, KLEIN2 = "qwen-image-2.1-edit-pe-v3", "flux3-klein-sd-edit-v1", "flux2-klein-9b-kv-edit-v1"
LEGACY = {"grow_px": 20, "blur_px": 14, "denoise": 1.0}


def _kf0() -> np.ndarray:
    return np.asarray(Image.open(KF0).convert("RGB"))


def _oval() -> np.ndarray:
    return np.where(np.asarray(Image.open(OVAL).convert("L")) > 0, 255, 0).astype(np.uint8)


def _rect(x0: int = 440, y0: int = 180, x1: int = 640, y1: int = 320) -> np.ndarray:
    """Case C: a tight rectangle around the white ship of kf0."""
    m = np.zeros((544, 960), np.uint8)
    m[y0:y1, x0:x1] = 255
    return m


def _front_lit() -> np.ndarray:
    """A daylight scene: a bright, even sky (no compact light core) over a grey sea."""
    yy, xx = np.mgrid[0:544, 0:960].astype(np.float64)
    rng = np.random.default_rng(3)
    rgb = np.stack([150 + 40 * (1 - yy / 544), 170 + 30 * (1 - yy / 544), 200 - 20 * (yy / 544)], axis=-1)
    return np.clip(np.rint(rgb + rng.normal(0, 4, size=rgb.shape)), 0, 255).astype(np.uint8)


class ReplaceRoomTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        api = Modules.load()
        cls.api = api
        cls.c = api._edit_contract_module()
        cls.s = api._edit_service_module

    def _prepare(self, picture: np.ndarray, mask: np.ndarray, target: str = QWEN, latent=None):
        spec = latent if latent is not None else self.c.latent_mask_for({"operation": "replace", "target_id": target})
        t = {**self.c.EDIT_TARGETS[target], "target_id": target}
        facts = self.s.prepare(_png_rgb(picture), _png_l(mask), contract=self.c, factor=self.c.CONTEXT_FACTOR_DEFAULT,
                               target=t, latent=spec)
        return spec, facts

    def _reach(self, mask: np.ndarray, facts) -> dict:
        """How far the composite (= latent) mask reaches past the selection, in picture px, per side."""
        x, y, w, h = facts["crop_box"]
        full = self.s.soft_mask(mask, facts["crop_box"], facts["work_size"], facts["snapshot_edit"]["latent_mask"])[1]
        ys, xs = np.nonzero(mask > 0)
        fy, fx = np.nonzero(full >= 8)  # where the paste still carries >= 3 % of the new picture
        return {"left": int(xs.min() - fx.min()), "right": int(fx.max() - xs.max()), "top": int(ys.min() - fy.min()),
                "bottom": int(fy.max() - ys.max()), "sel_w": int(xs.max() - xs.min() + 1), "sel_h": int(ys.max() - ys.min() + 1),
                "crop": [x, y, w, h], "full": full}

    def test_soft_mask_scales_with_the_selection_and_leaves_room_below(self) -> None:
        for name, mask in (("oval", _oval()), ("rectangle", _rect())):
            spec, facts = self._prepare(_kf0(), mask)
            r = self._reach(mask, facts)
            diag = float(np.hypot(r["sel_w"], r["sel_h"]))
            # Krita's rule: the transition reaches at least 10 % of the selection diagonal past each side ...
            for side in ("left", "right", "top"):
                if r[side] == 0 and side == "top" and r["crop"][1] == 0:
                    continue
                self.assertGreaterEqual(r[side], int(0.10 * diag), f"{name} {side}: {r}")
            # Changed by w24-edit (maintainer review): Replace edits exactly the selection, so the soft edge reaches as
            # far below as on the other sides (no room below; Photoshop: a reflection is its own selection, IMG-211)
            self.assertGreaterEqual(r["bottom"], int(0.10 * diag), f"{name}: {r}")
            self.assertLessEqual(abs(r["bottom"] - r["left"]), 1, f"{name}: {r}")
            # but it stays local: never the whole crop
            x, y, w, h = r["crop"]
            self.assertLess(int((r["full"][y:y + h, x:x + w] == 0).sum()), w * h)
            self.assertGreater(int((r["full"][y:y + h, x:x + w] == 0).sum()), 0.25 * w * h, name)

    def test_inside_the_selection_the_model_paints_fully_and_outside_stays_byte_identical(self) -> None:
        mask = _rect()
        spec, facts = self._prepare(_kf0(), mask)
        with Image.open(io.BytesIO(facts["crop_png"])) as im:
            soft_work = 255 - np.asarray(im.getchannel("A"), dtype=np.int32)
        x, y, w, h = facts["crop_box"]
        sel_work = np.asarray(Image.fromarray(mask[y:y + h, x:x + w]).resize(tuple(facts["work_size"]), Image.Resampling.BILINEAR))
        self.assertEqual(int(soft_work[sel_work >= 128].min()), 255)
        out = np.full((facts["work_size"][1], facts["work_size"][0], 3), (200, 30, 20), dtype=np.uint8)
        res = self.s.stitch(_png_rgb(_kf0()), _png_l(mask), _png_rgb(out), facts["crop_box"], color_match=True, seam=True,
                            latent=facts["record_crop"]["latent_mask"])
        with Image.open(io.BytesIO(res["patch_png"])) as im:
            alpha = np.asarray(im.getchannel("A"))
        with Image.open(io.BytesIO(res["composite_png"])) as im:
            comp = np.asarray(im.convert("RGB"))
        outside = alpha == 0
        self.assertTrue(np.array_equal(comp[outside], _kf0()[outside]))
        self.assertEqual(res["changed_outside_mask"], 0)

    def test_recorded_fixed_step_still_builds_and_rebuilds_exactly(self) -> None:
        """A Replace recorded at install 127 (grow 20 + blur 14) keeps its soft mask and its text."""
        mask = _oval()
        _spec, facts = self._prepare(_kf0(), mask, latent=dict(LEGACY))
        self.assertNotIn("scene_light", facts["snapshot_edit"])
        x, y, w, h = facts["crop_box"]
        work = facts["work_size"]
        sel = Image.fromarray(mask[y:y + h, x:x + w], mode="L").resize(tuple(work), Image.Resampling.BILINEAR)
        old = np.asarray(sel.filter(ImageFilter.MaxFilter(41)).filter(ImageFilter.GaussianBlur(14)), dtype=np.uint8)
        old = np.maximum(old, np.where(np.asarray(sel) >= 128, 255, np.asarray(sel)).astype(np.uint8))
        self.assertTrue(np.array_equal(self.s.soft_mask(mask, facts["crop_box"], work, LEGACY)[0], old))
        for target in (QWEN, KLEIN3, KLEIN2):
            edit = _edit(self.c, operation="replace", prompt="a small red wooden fishing boat", latent_mask=dict(LEGACY))
            snap = self.c.build_edit_snapshot(edit, target, *BASIS, 111)
            self.assertEqual(self.c.rebuild_edit_snapshot(snap), snap, target)
            self.assertNotIn("silhouette", snap["artist_input"]["prompt"])

    def test_a_snapshot_with_another_step_or_a_forged_light_is_refused(self) -> None:
        for bad in ({"grow_px": 21, "blur_px": 14, "denoise": 1.0}, {**self.c.LATENT_MASK_SPECS["replace"], "below_rel": 0.9}):
            with self.assertRaises(self.c.EditRequestError):
                self.c.build_edit_snapshot(_edit(self.c, operation="replace", prompt="a boat", latent_mask=bad), QWEN, *BASIS, 1)
        for light, spec in (("sideways", self.c.LATENT_MASK_SPECS["replace"]), ("backlit", dict(LEGACY))):
            with self.assertRaises(self.c.EditRequestError):
                self.c.build_edit_snapshot(_edit(self.c, operation="replace", prompt="a boat", latent_mask=dict(spec),
                                                 scene_light=light), QWEN, *BASIS, 1)

    def test_compiled_graph_masks_the_sampler_latent_with_the_scaled_step_for_every_family(self) -> None:
        sampler = {QWEN: ("487", "latent_image", "492"), KLEIN3: ("7", "latent_image", "11"), KLEIN2: ("123", "latent_image", "76")}
        for target in (QWEN, KLEIN3, KLEIN2):
            spec = self.c.latent_mask_for({"operation": "replace", "target_id": target})
            _module, cls = self.api._edit_family_adapter(target)
            edit = _edit(self.c, operation="replace", prompt="a small red wooden fishing boat", latent_mask=spec,
                         scene_light="backlit")
            g = cls(None).compile_graph(self.c.build_edit_snapshot(edit, target, *BASIS, 111))
            node, key, load = sampler[target]
            src = g[node]["inputs"][key]
            self.assertEqual(g[src[0]]["class_type"], "SetLatentNoiseMask", target)
            self.assertEqual(g[src[0]]["inputs"]["mask"], [load, 1], target)


class ReplaceLightTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        api = Modules.load()
        cls.c = api._edit_contract_module()
        cls.s = api._edit_service_module

    def _snap(self, picture: np.ndarray, mask: np.ndarray, target: str = QWEN):
        spec = self.c.latent_mask_for({"operation": "replace", "target_id": target})
        t = {**self.c.EDIT_TARGETS[target], "target_id": target}
        facts = self.s.prepare(_png_rgb(picture), _png_l(mask), contract=self.c, factor=self.c.CONTEXT_FACTOR_DEFAULT,
                               target=t, latent=spec)
        edit = _edit(self.c, operation="replace", prompt="a small red wooden fishing boat", target="the large white ship",
                     source_size=facts["source_size"], mask_bbox=facts["mask_bbox"], crop_box=facts["crop_box"],
                     work_size=facts["work_size"], **facts["snapshot_edit"])
        return facts, self.c.build_edit_snapshot(edit, target, *BASIS, 111)

    def test_backlit_harbour_names_the_light_behind_the_new_object(self) -> None:
        for name, mask in (("oval", _oval()), ("rectangle", _rect())):
            facts, snap = self._snap(_kf0(), mask)
            self.assertEqual(facts["snapshot_edit"].get("scene_light"), "backlit", name)
            text = snap["artist_input"]["prompt"]
            self.assertIn("almost black silhouette against the bright background", text, name)
            self.assertIn("rim of light along its top edges", text, name)
            # Changed by w22-img2 (renders: a solid smear and bright sides with the first wording): the reflection is
            # asked broken into the water's ripples and the sides as dark as the other silhouettes (stricter: two more pins)
            self.assertIn("long dark reflection of it on the water below, broken into the same horizontal ripples", text, name)
            self.assertIn("its sides facing us in deep shadow as dark as the other silhouettes", text, name)
            self.assertEqual(self.c.rebuild_edit_snapshot(snap), snap, name)

    def test_front_lit_scene_keeps_the_generic_light_match(self) -> None:
        facts, snap = self._snap(_front_lit(), _rect())
        self.assertEqual(facts["snapshot_edit"].get("scene_light"), "front")
        self.assertIn(self.c.LIGHT_MATCH, snap["artist_input"]["prompt"])
        self.assertNotIn("silhouette", snap["artist_input"]["prompt"])


if __name__ == "__main__":
    unittest.main()
