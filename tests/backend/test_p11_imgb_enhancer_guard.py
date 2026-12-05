"""Wave 11 fix lane p11-imgb, item 2: the prompt enhancer's rewrite only reaches the image model when it reads
as an instruction.

Run D Restyle 70 (04b24239) rendered with token soup ("a a the a the the a, ...") as its prompt; with sampling
off a Fill text came back as grounding JSON ("bbox_2d"). The enhancer seed is fixed, so a given picture + text
collapses every time. At compile time (the pinned graph and its sha stay unchanged) the enhancer switch's
on_true goes through a guard of two native nodes: ``RegexMatch`` (comfy_extras/nodes_string.py: re.search,
case-insensitive + dotall) on the cleaned enhancer text, and a ``ComfySwitchNode`` (lazy inputs) that passes
that text when it matches, else the plain instruction. Both enhancer families: Qwen (505 / 516 / 502) and
FLUX.3 Klein edit (51 / 47 / 34).
"""
from __future__ import annotations

import json
import re
import unittest

from tests.backend import test_image_edit as base
from tests.backend.test_image_edit import Modules

KLEIN = "flux3-klein-sd-edit-v1"

SOUPS = (
    'a a the a the the a, a, a the, the a " a a by "  a " " " " the',
    "a a the a the a",
    'a the, " a the, the the "  " " " " " " " " the a,, a',
)
JSON_ANSWER = 'Picture 1", "bbox_2d": [386, 397, 612, 604]}'
REAL = (
    # after-w11/C-replace-100 history text_out (Qwen, Replace 100)
    "Replace the white ship in the center of the picture completely with a rusty red cargo ship, so that nothing "
    "of the original white ship remains — its hull, superstructure, masts and deck structures are all replaced by "
    "the new vessel.",
    # after-w11/A-hermes-replace-default history text_out (Qwen, Replace from Hermes)
    "replace. the white boat in the center of the picture. a small red wooden fishing boat. Replace the white boat "
    "in the center of the image completely with a small red wooden fishing boat, leaving no trace of the original "
    "white boat's hull, superstructure, masts, or rigging.",
    # after-w11/F-flux3-klein-replace-100 history text_out (FLUX.3 Klein enhancer)
    "Create a photograph preserving the first image exactly as the canvas, with only the central white ship "
    "replaced by a rusty red cargo ship. Keep unchanged the square composition and fixed viewpoint across calm "
    "harbor water at sunset.",
)


class EnhancerGuardTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        api = Modules.load()
        cls.c = api._edit_contract_module()
        cls.q = api._edit_adapter_import()
        import importlib
        cls.k = importlib.import_module(cls.q.__name__.rsplit(".", 1)[0] + ".flux3_klein_edit_adapter")

    def _snap(self, target, enhancer=True, **over):
        e = base.ContractTests._edit(self, prompt_enhancer=enhancer, **over)
        basis, policy = base.ContractTests._basis(self)
        return self.c.build_edit_snapshot(e, target, basis, policy, 4321)

    def _families(self):
        return (
            ("qwen", self.q.QwenImageEditAdapter(None), self.c.QWEN_TARGET_ID, "505", "516", "502"),
            ("klein", self.k.Flux3KleinEditAdapter(None), KLEIN, "51", "47", "34"),
        )

    def _pattern(self) -> str:
        return self.q.ENHANCER_GUARD_PATTERN

    # (a) the compiled graph carries the guard, wired exactly
    def test_compiled_graph_guards_the_enhancer_text(self) -> None:
        for fam, adapter, target, switch, cleaned, plain in self._families():
            with self.subTest(fam=fam):
                _m, pinned = adapter.load_assets()
                self.assertEqual(pinned[switch]["inputs"]["on_true"], [cleaned, 0])
                self.assertEqual(pinned[switch]["inputs"]["on_false"], [plain, 0])
                compiled = adapter.compile_graph(self._snap(target))
                added = sorted(set(compiled) - set(pinned))
                self.assertEqual(len(added), 2, added)
                match_id = next(n for n in added if compiled[n]["class_type"] == "RegexMatch")
                guard_id = next(n for n in added if compiled[n]["class_type"] == "ComfySwitchNode")
                self.assertEqual(compiled[match_id]["inputs"], {
                    "string": [cleaned, 0], "regex_pattern": self._pattern(),
                    "case_insensitive": True, "multiline": False, "dotall": True})
                self.assertEqual(compiled[guard_id]["inputs"], {
                    "switch": [match_id, 0], "on_true": [cleaned, 0], "on_false": [plain, 0]})
                self.assertEqual(compiled[switch]["inputs"]["on_true"], [guard_id, 0])
                self.assertEqual(compiled[switch]["inputs"]["on_false"], [plain, 0])
                self.assertIs(compiled[switch]["inputs"]["switch"], True)
                for nid in pinned:  # nothing else rewired
                    if nid != switch:
                        self.assertEqual(set(compiled[nid]), set(pinned[nid]))
                        self.assertEqual(compiled[nid]["class_type"], pinned[nid]["class_type"])

    # (c) the enhancer switched off adds no guard (Changed by w24-rest, MOD-017: and sends no enhancer node at all)
    def test_enhancer_off_adds_nothing(self) -> None:
        pruned = {"qwen": ["500", "501", "503", "504", "512", "513", "514", "515", "516", "901"], "klein": ["46", "47", "48"]}
        for fam, adapter, target, switch, cleaned, plain in self._families():
            with self.subTest(fam=fam):
                _m, pinned = adapter.load_assets()
                compiled = adapter.compile_graph(self._snap(target, enhancer=False))
                self.assertEqual(sorted(set(pinned) - set(compiled)), pruned[fam])
                self.assertEqual(set(compiled) - set(pinned), set())
                self.assertNotIn(cleaned, compiled)
                self.assertEqual(compiled[switch]["inputs"], {"switch": False, "on_false": [plain, 0]})
                self.assertIs(compiled[switch]["inputs"]["switch"], False)
                self.assertFalse(any(n["class_type"] == "RegexMatch" for n in compiled.values()))

    def test_guard_survives_strength_and_live_preview(self) -> None:
        compiled = self.q.QwenImageEditAdapter(None).compile_graph(
            self._snap(self.c.QWEN_TARGET_ID, operation="restyle", prompt="a loose watercolour painting", strength=0.7))
        self.assertEqual(sorted(n["class_type"] for k, n in compiled.items() if k in ("910",)), ["VAEEncode"])
        guard = compiled["505"]["inputs"]["on_true"][0]
        self.assertEqual(compiled[guard]["class_type"], "ComfySwitchNode")
        before = json.dumps(compiled, sort_keys=True)
        live = self.q.insert_live_preview(compiled, "tiny.safetensors")
        self.assertEqual(live["505"]["inputs"]["on_true"], [guard, 0])
        self.assertEqual(json.dumps(compiled, sort_keys=True), before)

    # (b) the regex, with the flags RegexMatch uses (re.search, IGNORECASE | DOTALL)
    def test_pattern_refuses_soup_json_and_empty_and_accepts_real_rewrites(self) -> None:
        rx = re.compile(self._pattern(), re.IGNORECASE | re.DOTALL)
        for bad in SOUPS + (JSON_ANSWER, "", "   "):
            with self.subTest(bad=bad[:30]):
                self.assertIsNone(rx.search(bad))
        long_soup = (SOUPS[0] + " ") * 400  # ~30 000 characters: refused and in bounded time
        self.assertIsNone(rx.search(long_soup))
        for good in REAL:
            with self.subTest(good=good[:30]):
                self.assertIsNotNone(rx.search(good))
        self.assertIsNotNone(rx.search(REAL[0] * 60))


if __name__ == "__main__":
    unittest.main()
