"""Wave 13 lane p13-img, item 1 (IMG-129): Replace paints only inside a soft, grown selection.

None of the three pinned edit graphs gives the model the selection (Qwen 487 <- EmptyLatentImage / zeros,
FLUX.3 7 <- ReferenceMultiLatent[2] = reference x 0, FLUX.2 123 <- EmptyFlux2LatentImage), so the new boat
was drawn lower and larger than the oval and pasted back clipped.  Reference: Krita AI Diffusion (denoise mask
= selection grown + feathered, composite mask = the same mask; R3 IMG-129), ComfyUI SetLatentNoiseMask
(nodes.py 1567-1579) + DifferentialDiffusion; the prototype (grow 20 px + blur 14 px at the
1024 work size, seeds 111 and 7).

One shared step for every family: the crop travels with the soft mask as its alpha (LoadImage output 1 is
1 - alpha = the soft mask), the sampler latent is SetLatentNoiseMask(VAEEncode(crop), that mask), the model
is patched by DifferentialDiffusion, denoise 1.0, and stitch pastes through the SAME soft mask.
"""
from __future__ import annotations

import io
import json
import unittest

import numpy as np
from PIL import Image

from tests.backend.test_image_edit import Modules, _png_l, _png_rgb
from tests.backend.test_p10_img_strength import BASIS, _edit

W, H = 960, 544
CROP_EXPECTED = [274, 1, 512, 512]
QWEN, KLEIN3, KLEIN2 = "qwen-image-2.1-edit-pe-v3", "flux3-klein-sd-edit-v1", "flux2-klein-9b-kv-edit-v1"
# family -> (sampler node, latent input path, the node whose model input DifferentialDiffusion patches, model input, load image node)
SAMPLER = {QWEN: ("487", "latent_image", "487", "model", "492"),
           KLEIN3: ("7", "latent_image", "7", "model", "11"),
           KLEIN2: ("123", "latent_image", "138", "model", "76")}


def _harbour() -> np.ndarray:
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float64)
    rng = np.random.default_rng(5)
    rgb = np.stack([120 + 80 * (1 - yy / H), 90 + 50 * np.sin(xx / 61.0), 140 - 40 * (yy / H)], axis=-1)
    return np.clip(np.rint(rgb + rng.normal(0, 3, size=(H, W, 3))), 0, 255).astype(np.uint8)


def _oval() -> np.ndarray:
    """The task's oval: centre (0.552, 0.473) rx 0.07 ry 0.06 of the crop [274, 1, 512, 512]."""
    x, y, w, h = CROP_EXPECTED
    cx, cy, rx, ry = x + 0.552 * w, y + 0.473 * h, 0.07 * w, 0.06 * h
    yy, xx = np.mgrid[0:H, 0:W]
    return np.where(((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2 <= 1.0, 255, 0).astype(np.uint8)


class LatentMaskTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        api = Modules.load()
        cls.api = api
        cls.c = api._edit_contract_module()
        cls.s = api._edit_service_module

    def _latent(self, op: str = "replace", target: str = QWEN):
        fn = getattr(self.c, "latent_mask_for", None)
        self.assertIsNotNone(fn, "no latent mask step in the edit contract")
        spec = fn({"operation": op, "target_id": target})
        self.assertIsNotNone(spec, f"{op} on {target} has no latent mask")
        if op == "replace":  # Changed by w22-img: new Replaces use the scaled step (test_w22_img_replace); the fixed
            self.assertEqual(spec.get("mode"), "scaled", target)  # prototype step stays exactly as a recorded step
            self.assertTrue(self.c.latent_mask_accepted(op, target, self.c.LEGACY_LATENT_MASK_SPECS["replace"][0]), target)
            return dict(self.c.LEGACY_LATENT_MASK_SPECS["replace"][0])
        return spec

    def _prepare(self, target: str = QWEN):
        spec = self._latent("replace", target)
        t = {**self.c.EDIT_TARGETS[target], "target_id": target}
        facts = self.s.prepare(_png_rgb(_harbour()), _png_l(_oval()), contract=self.c, factor=self.c.CONTEXT_FACTOR_DEFAULT,
                               target=t, latent=spec)
        return spec, facts

    def test_replace_spec_is_the_prototype_values_for_every_family(self) -> None:
        for target in (QWEN, KLEIN3, KLEIN2):
            spec = self._latent("replace", target)
            self.assertEqual((spec["grow_px"], spec["blur_px"], spec["denoise"]), (20, 14, 1.0), target)
            caps = self.c.operation_capability(self.c.EDIT_TARGETS[target]["family"], self.c.EDIT_TARGETS[target]["variant"], "replace")
            self.assertEqual(caps.get("mask"), "latent_mask", target)

    def test_uploaded_crop_carries_the_grown_soft_mask_as_alpha(self) -> None:
        spec, facts = self._prepare()
        with Image.open(io.BytesIO(facts["crop_png"])) as im:
            self.assertEqual(im.mode, "RGBA", "the crop must carry the soft mask (LoadImage output 1)")
            self.assertEqual(list(im.size), facts["work_size"])
            soft_work = 255 - np.asarray(im.getchannel("A"), dtype=np.int32)
        x, y, w, h = facts["crop_box"]
        sel_work = np.asarray(Image.fromarray(_oval()[y:y + h, x:x + w]).resize(tuple(facts["work_size"]), Image.Resampling.BILINEAR))
        self.assertEqual(int(soft_work[sel_work >= 128].min()), 255, "inside the selection the model paints fully")
        self.assertEqual(int(soft_work.min()), 0)
        ys, xs = np.nonzero(sel_work > 0)
        sy, sx = np.nonzero(soft_work > 0)
        grow = spec["grow_px"]
        # grown: the soft mask reaches past the selection by more than the grow (the blur adds its tail) ...
        self.assertGreaterEqual(int(xs.min()) - int(sx.min()), grow)
        self.assertGreaterEqual(int(sy.max()) - int(ys.max()), grow)
        # ... but stays local (grow + 3 sigma of the blur)
        self.assertLessEqual(int(xs.min()) - int(sx.min()), grow + 3 * spec["blur_px"] + 2)
        # soft: a ramp, not a hard step
        self.assertGreater(int(((soft_work > 10) & (soft_work < 245)).sum()), 2000)
        self.assertEqual(facts["latent_mask"]["grow_px"], 20)

    def test_compiled_graph_masks_the_sampler_latent_for_every_family(self) -> None:
        for target in (QWEN, KLEIN3, KLEIN2):
            spec = self._latent("replace", target)
            module, cls = self.api._edit_family_adapter(target)
            edit = _edit(self.c, operation="replace", prompt="a small red wooden fishing boat", latent_mask=spec)
            snap = self.c.build_edit_snapshot(edit, target, *BASIS, 111)
            adapter = cls(None)
            _m, pinned = adapter.load_assets()
            g = adapter.compile_graph(snap)
            sampler, latent_key, model_node, model_key, load = SAMPLER[target]
            src = g[sampler]["inputs"][latent_key]
            self.assertEqual(g[src[0]]["class_type"], "SetLatentNoiseMask", target)
            enc = g[src[0]]["inputs"]["samples"]
            self.assertEqual(g[enc[0]]["class_type"], "VAEEncode", target)
            self.assertEqual(g[enc[0]]["inputs"]["pixels"], [load, 0], target)
            self.assertEqual(g[src[0]]["inputs"]["mask"], [load, 1], f"{target}: the soft mask is the crop's alpha")
            dd = g[model_node]["inputs"][model_key]
            self.assertEqual(g[dd[0]]["class_type"], "DifferentialDiffusion", target)
            self.assertEqual(g[dd[0]]["inputs"]["model"], pinned[model_node]["inputs"][model_key], target)
            if target != KLEIN2:
                self.assertEqual(g[sampler]["inputs"]["denoise"], 1.0, target)
            for cls_name in ("SetLatentNoiseMask", "DifferentialDiffusion", "VAEEncode"):
                self.assertIn(cls_name, module.REQUIRED_CLASSES, target)
            # the pinned graph itself is unchanged (its sha is recorded in every job)
            self.assertEqual(json.dumps(adapter.load_assets()[1], sort_keys=True), json.dumps(pinned, sort_keys=True))

    def test_without_latent_mask_the_graph_is_unchanged(self) -> None:
        for target in (KLEIN3, KLEIN2):
            _module, cls = self.api._edit_family_adapter(target)
            snap = self.c.build_edit_snapshot(_edit(self.c, operation="replace", prompt="a boat"), target, *BASIS, 7)
            g = cls(None).compile_graph(snap)
            self.assertFalse(any(n["class_type"] == "SetLatentNoiseMask" for n in g.values()), target)

    def test_stitch_pastes_through_the_same_soft_mask_and_nothing_outside(self) -> None:
        spec, facts = self._prepare()
        src = _harbour()
        crop = facts["crop_box"]
        self.assertEqual(crop, self.c.crop_box(self.s.mask_bbox(_oval()), (W, H), factor=self.c.CONTEXT_FACTOR_DEFAULT,
                                               min_side=self.c.MIN_CROP_SIDE, multiple=32))
        out = np.full((facts["work_size"][1], facts["work_size"][0], 3), (200, 30, 20), dtype=np.uint8)
        res = self.s.stitch(_png_rgb(src), _png_l(_oval()), _png_rgb(out), crop, color_match=True, seam=True, latent=spec)
        with Image.open(io.BytesIO(res["patch_png"])) as im:
            alpha = np.asarray(im.getchannel("A"), dtype=np.int32)
        soft_full = self.s.soft_mask(_oval(), crop, facts["work_size"], spec)[1]
        self.assertTrue(np.array_equal(alpha, soft_full.astype(np.int32)), "composite mask == the latent mask")
        with Image.open(io.BytesIO(facts["crop_png"])) as im:
            soft_work = 255 - np.asarray(im.getchannel("A"), dtype=np.int32)
        x, y, w, h = crop
        back = np.asarray(Image.fromarray(soft_work.astype(np.uint8)).resize((w, h), Image.Resampling.BILINEAR), dtype=np.int32)
        self.assertLessEqual(int(np.abs(np.maximum(back, _oval()[y:y + h, x:x + w]) - alpha[y:y + h, x:x + w]).max()), 0)
        self.assertGreater(int((alpha > 0).sum()), int((_oval() > 0).sum()) + 2000, "pasted over more than the hard oval")
        with Image.open(io.BytesIO(res["composite_png"])) as im:
            comp = np.asarray(im.convert("RGB"))
        outside = alpha == 0
        self.assertTrue(np.array_equal(comp[outside], src[outside]), "outside the soft mask byte-equal")
        self.assertEqual(res["changed_outside_mask"], 0)
        self.assertEqual(res["latent_mask"], True)


if __name__ == "__main__":
    unittest.main()
