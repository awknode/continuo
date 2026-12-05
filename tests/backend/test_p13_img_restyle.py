"""Wave 13 lane p13-img, item 3 (IMG-130): Restyle acts.

Restyle at its default 70 % changed almost nothing on Qwen-Image 2.1 (a watercolour stayed a photo): the slider
went to KSampler 487 denoise linearly.  Reference: InvokeAI rescales FLUX img2img strength with exponent 0.2
(INV-gbu 228-260, R1 section 2); Krita's refine path start_at_step = round(steps * (1 - strength)) (K3:81-95).
Strength now maps through one documented curve per family (Qwen: strength ** 0.2), and the prompt enhancer samples
with the run's seed instead of a fixed 0.
"""
from __future__ import annotations

import unittest

from tests.backend.test_image_edit import Modules
from tests.backend.test_p10_img_strength import BASIS, _edit

QWEN, KLEIN3 = "qwen-image-2.1-edit-pe-v3", "flux3-klein-sd-edit-v1"


class RestyleTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = Modules.load()
        cls.c = cls.api._edit_contract_module()

    def _restyle_edit(self, strength=0.7):
        fields = getattr(self.c, "strength_fields", None)
        self.assertIsNotNone(fields, "no strength curve in the edit contract")
        extra = fields({"strength": strength, "target_id": QWEN})
        return _edit(self.c, operation="restyle", prompt="a loose watercolour painting", **extra)

    def test_curve_maps_seventy_percent_to_a_strong_denoise(self) -> None:
        self.assertEqual(self.c.STRENGTH_EXPONENT, 0.2)
        self.assertEqual(self.c.effective_denoise(0.7, self.c.STRENGTH_CURVE), 0.931)
        self.assertEqual(self.c.effective_denoise(0.5, self.c.STRENGTH_CURVE), 0.871)
        self.assertEqual(self.c.effective_denoise(0.2, self.c.STRENGTH_CURVE), 0.725)
        # monotone and inside (strength, 1]
        last = 0.0
        for k in range(1, 100):
            d = self.c.effective_denoise(k / 100, self.c.STRENGTH_CURVE)
            self.assertGreater(d, last)
            self.assertGreaterEqual(d, k / 100)
            self.assertLess(d, 1.0)
            last = d

    def test_restyle_seventy_reaches_the_sampler_through_the_curve(self) -> None:
        snap = self.c.build_edit_snapshot(self._restyle_edit(0.7), QWEN, *BASIS, 4242)
        self.assertEqual(snap["effective_input"]["edit"]["strength"], 0.7, "the slider value stays recorded")
        # Changed by w24-edit2 (IMG-130, decision 3, owner merge W-24): pow_0.2 sent 70-100 % to the same last sigmas
        # (byte-identical renders, measured). Qwen now records start_v1: 70 % = start 0.09 on its own schedule.
        self.assertEqual(snap["effective_input"]["edit"]["strength_curve"], "start_v1")
        sched = self.c.start_schedule(self.c.strength_start(0.7, QWEN), int(self.c.EDIT_TARGETS[QWEN]["sampling"]["steps"]))
        self.assertEqual(self.c.strength_start(0.7, QWEN), 0.09)
        self.assertEqual(snap["effective_input"]["denoise"], self.c.effective_denoise(0.7, "start_v1", QWEN))
        _m, cls = self.api._edit_family_adapter(QWEN)
        g = cls(None).compile_graph(snap)
        self.assertEqual(g["487"]["inputs"]["denoise"], float(sched["denoise"]))
        self.assertEqual(g["487"]["inputs"]["steps"], max(1, int(sched["steps"])))

    def test_a_recorded_snapshot_without_curve_keeps_its_linear_denoise(self) -> None:
        snap = self.c.build_edit_snapshot(_edit(self.c, operation="restyle", prompt="ink", strength=0.7), QWEN, *BASIS, 1)
        self.assertEqual(snap["effective_input"]["denoise"], 0.7)

    def test_a_wrong_curve_is_refused(self) -> None:
        with self.assertRaises(self.c.EditRequestError):
            self.c.build_edit_snapshot(_edit(self.c, operation="restyle", prompt="ink", strength=0.7, strength_curve="linear"), QWEN, *BASIS, 1)
        with self.assertRaises(self.c.EditRequestError):  # a curve without a strength
            self.c.build_edit_snapshot(_edit(self.c, operation="restyle", prompt="ink", strength_curve="pow_0.2"), QWEN, *BASIS, 1)

    def test_enhancer_seed_is_the_run_seed(self) -> None:
        for target, node in ((QWEN, "504"), (KLEIN3, "47")):
            _m, cls = self.api._edit_family_adapter(target)
            for seed in (7, 111):
                snap = self.c.build_edit_snapshot(_edit(self.c, operation="restyle", prompt="ink drawing"), target, *BASIS, seed)
                g = cls(None).compile_graph(snap)
                self.assertEqual(g[node]["inputs"]["sampling_mode.seed"], seed, target)


if __name__ == "__main__":
    unittest.main()
