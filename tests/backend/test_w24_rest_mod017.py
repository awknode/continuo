"""Lane w24-rest MOD-017: only the chosen path is computed, for every pinned Image graph.

Reference: ComfyUI runs only what an output needs, but it VALIDATES every node in the prompt (a CLIPLoader whose file is
absent fails the whole prompt even when a lazy switch would never ask for it) and loads nothing it does not run only
if the node is not there. So "OFF" must be structural: the compiled graph carries no node of an unchosen branch.
The Create adapters already pruned (catalog_create_workflow_adapter branches, qwen_image_workflow_adapter 505); the two
Edit adapters with a prompt enhancer (Qwen 2.1 Edit, FLUX.3 Klein Edit) only flipped the switch to False and still sent
the 9 GB enhancer CLIPLoader + TextGenerate chain (red on 306caf0a).
"""
from __future__ import annotations

import importlib
import json
import unittest

from tests.backend import test_image_edit as base
from tests.backend.test_image_edit import Modules

KLEIN = "flux3-klein-sd-edit-v1"
OUTPUT_CLASSES = {"PreviewImage", "PreviewAny", "SaveImage", "SaveVideo", "SaveAudio", "PreviewAudio"}


def _is_link(value):
    return isinstance(value, list) and len(value) == 2 and isinstance(value[0], str) and isinstance(value[1], int)


def _reachable(graph):
    todo = [nid for nid, n in graph.items() if n["class_type"] in OUTPUT_CLASSES]
    seen = set()
    while todo:
        nid = todo.pop()
        if nid in seen:
            continue
        seen.add(nid)
        for value in graph[nid]["inputs"].values():
            if _is_link(value):
                todo.append(value[0])
    return seen


class EditEnhancerOffTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        api = Modules.load()
        cls.c = api._edit_contract_module()
        cls.q = api._edit_adapter_import()
        cls.k = importlib.import_module(cls.q.__name__.rsplit(".", 1)[0] + ".flux3_klein_edit_adapter")

    def _snap(self, target, enhancer):
        e = base.ContractTests._edit(self, prompt_enhancer=enhancer)
        basis, policy = base.ContractTests._basis(self)
        return self.c.build_edit_snapshot(e, target, basis, policy, 4321)

    def _families(self):
        return (
            ("qwen", self.q.QwenImageEditAdapter(None), self.c.QWEN_TARGET_ID, "505", "502",
             "qwen3.5_9b_qwen_image_2.1_pe_i2i.int8_convrot.safetensors"),
            ("klein", self.k.Flux3KleinEditAdapter(None), KLEIN, "51", "34",
             "qwen3.5_9b_flux3_prompt_upsampler_int8_convrot.safetensors"),
        )

    def test_enhancer_off_sends_no_enhancer_node(self) -> None:
        for fam, adapter, target, switch, plain, pe_file in self._families():
            with self.subTest(fam=fam):
                g = adapter.compile_graph(self._snap(target, enhancer=False))
                classes = sorted(n["class_type"] for n in g.values())
                self.assertNotIn("TextGenerate", classes)
                self.assertNotIn(pe_file, json.dumps(g))
                self.assertNotIn("on_true", g[switch]["inputs"])
                self.assertEqual(g[switch]["inputs"]["on_false"], [plain, 0])
                self.assertIs(g[switch]["inputs"]["switch"], False)
                for nid, node in g.items():
                    for name, value in node["inputs"].items():
                        if _is_link(value):
                            self.assertIn(value[0], g, f"{fam} {nid}.{name} dangles")
                # every node sent is on the path to an output: nothing unchosen rides along
                self.assertEqual(sorted(set(g) - _reachable(g)), [])

    def test_enhancer_on_keeps_the_chain(self) -> None:
        for fam, adapter, target, switch, _plain, pe_file in self._families():
            with self.subTest(fam=fam):
                g = adapter.compile_graph(self._snap(target, enhancer=True))
                self.assertIn("TextGenerate", {n["class_type"] for n in g.values()})
                self.assertIn(pe_file, json.dumps(g))
                self.assertEqual(sorted(set(g) - _reachable(g)), [])


class EveryPinnedSwitchTests(unittest.TestCase):
    """Static audit over workflows/*: a lazy ComfySwitchNode whose switch is a constant in a COMPILED graph keeps
    only the chosen input (asserted for the adapters above); the pinned files themselves are templates."""

    def test_audit_list_is_complete(self) -> None:
        from tests.backend.helpers import repository_root
        root = repository_root() / "workflows"
        with_switch = sorted(p.parent.name for p in root.glob("*/workflow-api.json")
                             if "ComfySwitchNode" in p.read_text(encoding="utf-8"))
        # Each one is compiled by an adapter that prunes the unchosen side (see this file and
        # test_qwen_image_workflow.py / test_catalog_create_workflow.py for the Create side).
        self.assertEqual(with_switch, ["flux3-klein-sd-create-v1", "flux3-klein-sd-edit-v1", "qwen-image-2.1-create-pe-v3-v2",
                                       "qwen-image-2.1-edit-pe-v3", "qwen-image-2.1-edit-pe-v3-v2"])


if __name__ == "__main__":
    unittest.main()
