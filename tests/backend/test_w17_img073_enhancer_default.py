"""Lane w17-img073 (register row IMG-073, P1): the prompt enhancer / upsampler is off unless asked for.

Rule A-3192: a prompt upsampler may exist only as a manual checkbox, never as an automatic step.
On f283fd01 a missing value meant "on" in the edit contract, the edit capabilities, the workflow manifests
(and their catalog descriptors), so an /image/edit request without options was rewritten by a local model.
Every test here is red on f283fd01 and green on w17/img073.
"""
from __future__ import annotations

import asyncio
import importlib.util
import json
import unittest
from pathlib import Path

from tests.backend import test_image_edit as edit_base
from tests.backend.helpers import repository_root

ROOT = repository_root()
GEN = ROOT / "backend" / "film-suite" / "dashboard" / "generation"
SWITCH_IDS = ("prompt_enhancer", "prompt_upsampler")
BOX = [{"id": "b1", "intent": "remove", "bbox": [100, 100, 200, 200], "desc": "a stone"}]


def _load(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _enhancer_families(caps):
    """(family, variant, operation) for every available operation whose family has an enhancer switch."""
    out = []
    for fam in caps["families"]:
        if not isinstance(fam.get("prompt_enhancer"), dict):
            continue
        for op, decl in (fam.get("operations") or {}).items():
            if decl.get("available") and decl.get("prompt_enhancer") is not False:
                out.append((fam["family"], fam.get("variant"), op))
    return out


class ContractDefaultOff(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = edit_base.Modules.load()
        cls.c = cls.api._edit_contract_module()

    def test_capability_default_is_false_for_every_family(self) -> None:
        caps = self.c.load_capabilities()
        seen = 0
        for fam in caps["families"]:
            pe = fam.get("prompt_enhancer")
            if isinstance(pe, dict):
                seen += 1
                self.assertIs(pe.get("default"), False, (fam["family"], pe))
                self.assertTrue(pe.get("note"), fam["family"])  # the measurement note stays
        self.assertGreaterEqual(seen, 3)

    def test_request_without_options_is_not_enhanced_for_every_family_and_operation(self) -> None:
        cases = _enhancer_families(self.c.load_capabilities())
        families = {f for f, _v, _o in cases}
        self.assertTrue({"qwen-image-2.1", "flux3-klein"} <= families, families)
        for family, variant, op in cases:
            raw = {"operation": op, "prompt": "ink", "model": {"family": family, **({"variant": variant} if variant else {})}}
            if op == "box":
                offered = self.c.operation_capability(family, variant, "box").get("intents") or ["remove"]
                raw["boxes"] = [{**BOX[0], "intent": offered[0]}]
            # Outpaint cannot run without its canvas, so its "no enhancer option" cases carry only the canvas.
            base = {"canvas": {"left": 0, "top": 0, "right": 256, "bottom": 0}} if op == "outpaint" else None
            for extra in ({}, {"options": {}}, {"options": {"color_match": True}}):
                if base is not None:
                    extra = {"options": {**base, **extra.get("options", {})}}
                intent = self.c.normalize_request({**raw, **extra})
                self.assertIs(intent["prompt_enhancer"], False, (family, op, extra))

    def test_ticked_box_still_enhances_and_relight_never_does(self) -> None:
        on = self.c.normalize_request({"operation": "restyle", "prompt": "ink", "options": {"prompt_enhancer": True}})
        self.assertIs(on["prompt_enhancer"], True)
        relight = self.c.normalize_request({"operation": "relight", "prompt": "warm light from the left", "options": {"prompt_enhancer": True}})
        self.assertIs(relight["prompt_enhancer"], False)


class WorkflowDefaultsOff(unittest.TestCase):
    def test_every_manifest_and_catalog_descriptor_switch_defaults_false(self) -> None:
        found = []
        for path in sorted((ROOT / "workflows").glob("*/manifest.json")):
            for control in json.loads(path.read_text(encoding="utf-8")).get("descriptor", {}).get("controls", []):
                if control["id"] in SWITCH_IDS:
                    found.append(path.parent.name)
                    self.assertIs(control["default"], False, path.parent.name)
        self.assertTrue({"qwen-image-2.1-create-pe-v3-v2", "qwen-image-2.1-edit-pe-v3-v2", "flux3-klein-sd-create-v1"} <= set(found), found)
        catalog = json.loads((GEN / "model_catalog.v1.json").read_text(encoding="utf-8"))
        hits = 0

        def walk(node):
            nonlocal hits
            if isinstance(node, dict):
                if node.get("id") in SWITCH_IDS and node.get("kind") == "boolean":
                    hits += 1
                    self.assertIs(node["default"], False, node)
                for v in node.values():
                    walk(v)
            elif isinstance(node, list):
                for v in node:
                    walk(v)
        walk(catalog)
        self.assertGreaterEqual(hits, 3)

    def test_create_request_without_the_control_compiles_without_the_enhancer(self) -> None:
        mod = _load("w17_img073_catalog_create", GEN / "catalog_create_workflow_adapter.py")
        graph = mod.create_adapter().compile({"schema": "studio.image-workflow-request/1", "target_id": "flux3-klein-sd-create-v1",
                                              "prompt": "Paint a red hat.", "controls": {}, "references": []})
        self.assertFalse({"30", "31", "32"} & set(graph))
        self.assertIs(graph["33"]["inputs"]["switch"], False)


class RouteAndAgentDefaultOff(unittest.IsolatedAsyncioTestCase):
    """The real /image/edit route on a composition root with the fake engine of test_image_edit."""

    asyncSetUp = edit_base.RouteTests.asyncSetUp
    asyncTearDown = edit_base.RouteTests.asyncTearDown
    body = edit_base.RouteTests.body

    async def test_image_edit_without_options_sends_the_switch_off(self) -> None:
        r = await self.http.post("/image/edit", json=self.body(operation="restyle", prompt="a loose watercolour painting", variants=1))
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(len(self.engine.submits), 1)
        self.assertIs(self.engine.submits[0]["graph"]["505"]["inputs"]["switch"], False)

    async def test_hermes_image_edit_without_prompt_enhancer_is_not_enhanced(self) -> None:
        tools = _load("w17_img073_agent_tools", ROOT / "backend" / "film-suite" / "agent_tools.py")
        row = next(r for r in tools.ROUTE_TOOLS if r[0] == "continuo_image_edit")
        self.assertIn("prompt_enhancer is opt-in", row[3])
        body = self.body(operation="restyle", prompt="a loose watercolour painting", variants=1)
        loop = asyncio.get_running_loop()
        raw = await loop.run_in_executor(None, lambda: asyncio.run(tools.handlers_for(self.api)["continuo_image_edit"](body)))
        ans = json.loads(raw)
        self.assertIn("edit_id", json.dumps(ans), ans)
        self.assertEqual(len(self.engine.submits), 1)
        self.assertIs(self.engine.submits[0]["graph"]["505"]["inputs"]["switch"], False)


if __name__ == "__main__":
    unittest.main()
