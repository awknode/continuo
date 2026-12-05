"""Lane w24-edit2 (owner review of 1cdbd6df): Restyle in a Sky mask to Photoshop Sky Replacement quality,
a Restyle Strength that does what it says, refused models offered with a warning.

References (a design study): Photoshop Edit > Sky Replacement (Shift Edge, Fade Edge, Brightness,
Temperature, Lighting Mode + Adjustment, Colour Adjustment, Output new layers), Select and Mask Decontaminate Colors,
Lightroom Select Sky + Edge / Defringe. Red on 1cdbd6df, green on HEAD.

The test picture is the owner finding's shape: a warm sunset sky, a thin dark mast and two dark "sails" with a narrow
slot of sky between them that the AI mask leaves out, a thin dark stay crossing the sky that the AI mask swallows, a
dark subject whose 1 px anti-aliased edge still carries the old sky (the warm rim), a warm-lit foreground, and a model
output with a violet sky.
"""
from __future__ import annotations

import io
import unittest

import numpy as np
from PIL import Image

from tests.backend.test_image_edit import Modules, _png_l, _png_rgb

W, H = 480, 320
HORIZON = 200
OLD_SKY = np.array([214.0, 168.0, 124.0])
VIOLET = np.array([64.0, 54.0, 92.0])
SUBJECT = np.array([70.0, 18.0, 10.0])
MAST = (236, 240)          # x0, x1: the mast
SAIL_L = (180, 236)        # mainsail columns, rows 60..HORIZON
SLOT = (240, 246)          # the slot of sky between mast and jib (rows 80..HORIZON) - the mask leaves it out
SAIL_R = (246, 300)        # jib
STAY_Y = None              # the stay: a 1 px dark diagonal from (120, 40) to (180, 160)


def _stay():
    pts = []
    for t in np.linspace(0.0, 1.0, 400):
        pts.append((int(round(120 + 60 * t)), int(round(40 + 120 * t))))
    return sorted(set(pts))


def _picture() -> tuple[np.ndarray, np.ndarray]:
    rgb = np.zeros((H, W, 3))
    yy = np.mgrid[0:H, 0:W][0]
    rgb[:] = OLD_SKY - np.stack([0 * yy, 0.05 * yy, 0.08 * yy], -1)
    ground = yy >= HORIZON
    rgb[ground] = [150.0, 110.0, 80.0]   # warm sunset-lit water
    subject = np.zeros((H, W), bool)
    subject[60:HORIZON, SAIL_L[0]:SAIL_L[1]] = True
    subject[40:HORIZON, MAST[0]:MAST[1]] = True
    subject[80:HORIZON, SAIL_R[0]:SAIL_R[1]] = True
    rgb[subject] = SUBJECT
    # the sail edges' anti-aliased pixel carries half the old sky (the warm rim)
    for x in (SAIL_L[0] - 1, SAIL_R[1]):
        rgb[60:HORIZON, x] = 0.5 * SUBJECT + 0.5 * OLD_SKY
    stay = np.zeros((H, W), bool)
    for x, y in _stay():
        stay[y, x] = True
    rgb[stay] = [40.0, 30.0, 26.0]
    # the AI mask: sky above the horizon minus subject, rims, the slot; it swallows the stay; the top 2 rows are missed
    mask = np.zeros((H, W), np.uint8)
    mask[:HORIZON] = 255
    mask[subject] = 0
    for x in (SAIL_L[0] - 1, SAIL_R[1]):
        mask[60:HORIZON, x] = 0
    mask[80:HORIZON, SLOT[0]:SLOT[1]] = 0
    mask[:2] = 0
    return np.clip(np.rint(rgb), 0, 255).astype(np.uint8), mask


def _model(src: np.ndarray) -> np.ndarray:
    out = src.astype(np.float64).copy()
    out[:HORIZON] = VIOLET
    out[:HORIZON][np.all(src[:HORIZON] == SUBJECT.astype(np.uint8), axis=-1)] = SUBJECT
    return np.clip(np.rint(out), 0, 255).astype(np.uint8)


class SkyReplacementTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = api = Modules.load()
        cls.c, cls.s = api._edit_contract_module(), api._edit_service_module
        cls.src, cls.mask = _picture()

    def _run(self, sky=None):
        options = {} if sky is None else {"sky": sky}
        intent = self.c.normalize_request({"operation": "restyle", "prompt": "a stormy violet evening sky", "options": options,
                                           "model": {"family": "qwen-image-2.1"}})
        paste = self.c.paste_for(intent)
        mask = self.mask
        if hasattr(self.s, "refine_sky"):  # the Sky mask job refines SAM3's matte (decision 2)
            mask, _facts = self.s.refine_sky(self.src, self.mask)
        out = self.s.stitch(_png_rgb(self.src), _png_l(mask), _png_rgb(_model(self.src)), [0, 0, W, H],
                            color_match=intent["color_match"], neutral=False, **paste)
        comp = np.asarray(Image.open(io.BytesIO(out["composite_png"])).convert("RGB")).astype(np.float64)
        return intent, comp, out

    def _oldness(self, px: np.ndarray) -> float:
        return float(np.linalg.norm(px - OLD_SKY))

    def test_defaults_are_the_photoshop_dialog_recorded_in_the_recipe(self):
        intent, _comp, out = self._run({})
        self.assertEqual(intent["sky"], {"shift_edge": 2, "fade_edge": 1, "brightness": 0, "temperature": 0,
                                         "lighting_mode": "multiply", "lighting": 50, "color": 50, "haze": 40, "reflect": 70})  # w25-sky: + Luminar haze/reflect
        for key in ("shift_edge", "fade_edge", "brightness", "temperature", "lighting_mode", "lighting", "color", "haze", "reflect"):
            self.assertIn(key, out["sky"])
        with self.assertRaises(self.c.EditRequestError):
            self.c.normalize_request({"operation": "restyle", "prompt": "x", "options": {"sky": {"shift_edge": 99}}})
        with self.assertRaises(self.c.EditRequestError):
            self.c.normalize_request({"operation": "fill", "prompt": "x", "options": {"sky": {}}})

    def test_no_rim_of_the_old_sky_around_the_subject(self):
        _i, comp, _o = self._run({})
        rims = np.concatenate([comp[70:HORIZON - 10, SAIL_L[0] - 1], comp[70:HORIZON - 10, SAIL_R[1]]])
        worst = max(self._oldness(p) for p in rims)
        self.assertGreater(worst, 90.0)  # no rim pixel is still near the old sunset sky
        self.assertLess(float(np.abs(rims.mean(0) - OLD_SKY).min()), 400)

    def test_the_slot_and_the_top_rows_take_the_new_sky(self):
        _i, comp, _o = self._run({})
        slot = comp[90:HORIZON - 10, SLOT[0]:SLOT[1]].reshape(-1, 3)
        top = comp[:2, 20:160].reshape(-1, 3)
        for region in (slot, top):
            self.assertLess(float(np.abs(region.mean(0) - VIOLET).max()), 20.0, region.mean(0))

    def test_the_rigging_stays(self):
        _i, comp, _o = self._run({})
        stay = np.array([comp[y, x] for x, y in _stay() if y < HORIZON - 4])
        self.assertLess(float(stay.mean()), 45.0)  # the stay still reads dark against the new sky
        self.assertLess(float(np.linalg.norm(comp[40:HORIZON - 4, MAST[0]:MAST[1]].reshape(-1, 3).mean(0) - SUBJECT * 0.8)), 40.0)

    def test_the_foreground_is_harmonised_and_zero_settings_keep_it_byte_identical(self):
        _i, comp, out = self._run({})
        water = comp[HORIZON + 20:, :].reshape(-1, 3).mean(0)
        self.assertLess(water.sum(), np.array([150.0, 110.0, 80.0]).sum() - 30)  # darker under the darker sky
        self.assertLess(water[0] - water[2], 70.0 - 15)                       # less warm (toward the violet)
        self.assertEqual(sorted(out["sky"]["outside_by"]), ["color", "haze", "lighting", "reflect", "shift_edge"])  # w25-sky: + haze, reflect
        _i2, comp0, out0 = self._run({"shift_edge": 0, "lighting": 0, "color": 0, "haze": 0, "reflect": 0})
        self.assertEqual(out0["changed_outside_mask"], 0)
        np.testing.assert_array_equal(comp0[HORIZON:], self.src[HORIZON:].astype(np.float64))

    def test_the_horizon_seam_stays_clean(self):
        # bench finding (ferryman, skyB): the top of a dark horizon band was taken for a rigging line and kept old sky
        # specks, and Shift Edge grew the sky into water lit like the old sky. A band under the sky is no line; the
        # water below the horizon never takes the new sky.
        src, mask = self.src.copy(), self.mask.copy()
        src[HORIZON:HORIZON + 4] = [60, 70, 80]  # a dark horizon band, sky on one side only
        src[HORIZON + 4:HORIZON + 10] = OLD_SKY - [6, 18, 22]  # water mirroring the old sky right under it
        refined, _f = self.s.refine_sky(src, mask)
        self.assertTrue((refined[HORIZON - 3:HORIZON] >= mask[HORIZON - 3:HORIZON]).all())  # no sky row lost as a "line"
        out = self.s.stitch(_png_rgb(src), _png_l(refined), _png_rgb(_model(src)), [0, 0, W, H], matte=True,
                            sky={**self.c.SKY_DEFAULTS, "shift_edge": 6, "lighting": 0, "color": 0, "haze": 0, "reflect": 0})  # w25-sky: water and haze off
        comp = np.asarray(Image.open(io.BytesIO(out["composite_png"])).convert("RGB")).astype(np.float64)
        np.testing.assert_array_equal(comp[HORIZON + 1:], src[HORIZON + 1:].astype(np.float64))

    def test_a_restyle_without_sky_settings_keeps_the_w24_edit_paste(self):
        intent = self.c.normalize_request({"operation": "restyle", "prompt": "x", "model": {"family": "qwen-image-2.1"}})
        self.assertNotIn("sky", intent)
        self.assertEqual(self.c.paste_for(intent), {"seam": False, "matte": True})


class StrengthDoesWhatItSaysTest(unittest.TestCase):
    """IMG-130 (decision 3): every 10 % step is a different start on the model's schedule, 0 % = the source."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.c = Modules.load()._edit_contract_module()

    def test_every_ten_percent_differs_on_every_model_with_strength(self):
        for target in self.c.STRENGTH_START:
            steps = int(self.c.EDIT_TARGETS[target]["sampling"]["steps"])
            seen = []
            for pct in range(0, 101, 10):
                sched = self.c.start_schedule(self.c.strength_start(pct / 100, target), steps)
                key = (sched["steps"], sched["total"], sched["denoise"])
                self.assertNotIn(key, seen, (target, pct))
                seen.append(key)
            zero = self.c.start_schedule(self.c.strength_start(0.0, target), steps)
            self.assertEqual(zero["denoise"], 0.0, target)  # 0 % = the source

    def test_comfy_runs_exactly_the_planned_schedule(self):
        # samplers.py set_steps: total = int(steps / denoise), keeps the last ``steps`` sigmas
        for target in self.c.STRENGTH_START:
            steps = int(self.c.EDIT_TARGETS[target]["sampling"]["steps"])
            for pct in range(10, 100, 10):
                sched = self.c.start_schedule(self.c.strength_start(pct / 100, target), steps)
                self.assertEqual(int(sched["steps"] / sched["denoise"]), sched["total"], (target, pct))

    def test_restyle_strength_on_every_restyle_model(self):
        for fam in ("qwen-image-2.1", "flux3-klein", "flux2-klein", "krea2"):
            intent = self.c.normalize_request({"operation": "restyle", "prompt": "x", "strength": 0.7, "model": {"family": fam}})
            self.assertEqual(intent.get("strength"), 0.7, fam)
            self.assertEqual(self.c.strength_fields(intent).get("strength_curve"), "start_v1", fam)


class RefusedModelsAreOfferedTest(unittest.TestCase):
    """Decision 4 and its follow-up: every measured-bad cell on every family is offered with its measured reason as a
    warning (hand: quiet mark + tooltip, Hermes: the answer's warning), never refused."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.c = Modules.load()._edit_contract_module()

    def test_the_measured_bad_cells_run_with_a_warning(self):
        cells = [("flux2-klein", "fill"), ("flux2-klein", "outpaint"), ("flux3-klein", "replace"), ("krea2", "fill"),
                 ("krea2", "remove"), ("krea2", "outpaint"), ("p-h3-image", "outpaint")]
        for fam, op in cells:
            cap = self.c.operation_capability(fam, None, op)
            self.assertTrue(cap["available"], (fam, op))
            self.assertTrue(cap.get("warning"), (fam, op))
            extra = {"options": {"canvas": {"left": 0, "top": 0, "right": 64, "bottom": 0}}} if op == "outpaint" else {}
            intent = self.c.normalize_request({"operation": op, "prompt": "x", "model": {"family": fam}, **extra})
            self.assertTrue(any(w.startswith("model_warning: ") and cap["warning"] in w for w in intent["warnings"]), (fam, op))

    def test_the_default_model_is_one_without_a_warning(self):
        for op in ("fill", "replace", "remove", "restyle", "relight", "outpaint"):
            cap = self.c.operation_capability("qwen-image-2.1", None, op)
            self.assertTrue(cap["available"] and not cap.get("warning"), op)


if __name__ == "__main__":
    unittest.main()
