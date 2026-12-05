"""Wave 10 fix lane imgb, item 1: Strength below 100 % denoises the INPUT picture, not an empty latent.

TextEncodeQwenImage21's third output is ``torch.zeros`` ("Empty latent on the first reference image's
size"), so switch 488 -> 490[2] gave KSampler 487 nothing to keep: denoise 0.7 on zeros = an unrelated
picture.  Below 100 % the compiled graph gains ONE VAEEncode (pixels <- LoadImage 492 = the Suite's crop at
work size, vae <- VAELoader 484) and 487.latent_image points at it.  At 100 % nothing is added.
"""
from __future__ import annotations

import copy
import json
import unittest

from tests.backend.helpers import load_repository_plugin_api
from tests.backend.test_p10_img_strength import BASIS, Modules, _edit


class StrengthLatentTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        api = Modules.load()
        cls.c = api._edit_contract_module()
        cls.a = api._edit_adapter_import()

    def _compile(self, **over):
        snap = self.c.build_edit_snapshot(_edit(self.c, **over), self.c.QWEN_TARGET_ID, *BASIS, 4321)
        adapter = self.a.QwenImageEditAdapter(None)
        _m, pinned = adapter.load_assets()
        return pinned, adapter.compile_graph(snap)

    def test_below_full_the_sampler_latent_is_the_encoded_input_crop(self) -> None:
        pinned, compiled = self._compile(operation="replace", prompt="a rusty red cargo ship", strength=0.7)
        sampler = compiled["487"]["inputs"]
        self.assertEqual(sampler["denoise"], 0.7)
        src = sampler["latent_image"]
        self.assertIsInstance(src, list)
        self.assertEqual(len(src), 2)
        node_id, slot = src
        self.assertEqual(slot, 0)
        self.assertNotIn(node_id, pinned, "the encoder is a node added at compile time")
        node = compiled[node_id]
        self.assertEqual(node, {"class_type": "VAEEncode", "inputs": {"pixels": ["492", 0], "vae": ["484", 0]}})
        self.assertEqual(compiled["492"]["class_type"], "LoadImage")
        self.assertEqual(compiled["484"]["class_type"], "VAELoader")
        # exactly one encoder added (+ the p11-imgb enhancer guard 911/912, enhancer on); nothing else in the graph
        # points at the empty latent path any more
        self.assertEqual(sorted(set(compiled) - set(pinned)), sorted([node_id, "911", "912"]))
        self.assertEqual([compiled[n]["class_type"] for n in ("911", "912")], ["RegexMatch", "ComfySwitchNode"])
        self.assertEqual(sum(1 for n in compiled.values() if n.get("class_type") == "VAEEncode"), 1)
        # the meaningless switch pointer is gone: 488 stays the pinned node
        self.assertEqual(compiled["488"], pinned["488"])
        self.assertEqual(self.a.STRENGTH_POINTERS, {"denoise": "/487/inputs/denoise", "latent": "/487/inputs/latent_image"})

    def test_full_strength_adds_no_encoder(self) -> None:
        pinned, compiled = self._compile()
        self.assertEqual(sorted(compiled), sorted(list(pinned) + ["911", "912"]))  # only the enhancer guard (p11-imgb)
        self.assertEqual([compiled[n]["class_type"] for n in ("911", "912")], ["RegexMatch", "ComfySwitchNode"])
        self.assertEqual(compiled["487"]["inputs"]["latent_image"], pinned["487"]["inputs"]["latent_image"])
        self.assertFalse(any(n.get("class_type") == "VAEEncode" for n in compiled.values()))

    def test_live_preview_still_inserts_on_the_graph_with_the_encoder(self) -> None:
        _pinned, compiled = self._compile(operation="replace", prompt="a sail boat", strength=0.6)
        before = copy.deepcopy(compiled)
        live = self.a.insert_live_preview(compiled, "tiny.safetensors")
        self.assertEqual(live["487"]["inputs"]["model"], [self.a.LIVE_PREVIEW_NODE_ID, 0])
        self.assertEqual(live["487"]["inputs"]["latent_image"], before["487"]["inputs"]["latent_image"])
        self.assertEqual(live[self.a.LIVE_PREVIEW_NODE_ID]["inputs"]["model"], before["487"]["inputs"]["model"])
        self.assertEqual(json.dumps(compiled, sort_keys=True), json.dumps(before, sort_keys=True))


if __name__ == "__main__":
    unittest.main()
