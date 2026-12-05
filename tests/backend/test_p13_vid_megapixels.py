"""Lane p13-vid item 1 (VID-005): one megapixel list per H3 target.

Reference: official MiniMax H3 sizes Draft ~0.4 MP / Native 0.98 MP (1344x768) [PL docs.comfy.org minimax-h3;
ComfyUI comfy_extras/nodes_minimax_h3.py:32-34,54-67]; owner VID-005: only catalog values are accepted.
The catalog (registry) control, the workflow manifest enum, the durable request identity and the ComfyUI
provider compilers must agree for every H3 target, and a value outside the list is refused with the same
reason code (``megapixels_not_offered``) in every place.
"""

from __future__ import annotations

import importlib
import importlib.util
import json
import sys
import unittest
from copy import deepcopy
from pathlib import Path

from tests.backend.helpers import repository_root

_PACKAGE_NAME = "p13_vid_megapixels_generation"
GEN = repository_root() / "backend" / "film-suite" / "dashboard" / "generation"
CODE = "megapixels_not_offered"
OUTSIDE = (0.25, 1.5, 2.0, 0.75)


def _load_package():
    for name in list(sys.modules):
        if name == _PACKAGE_NAME or name.startswith(f"{_PACKAGE_NAME}."):
            sys.modules.pop(name, None)
    spec = importlib.util.spec_from_file_location(_PACKAGE_NAME, GEN / "__init__.py", submodule_search_locations=[str(GEN)])
    package = importlib.util.module_from_spec(spec)
    sys.modules[_PACKAGE_NAME] = package
    spec.loader.exec_module(package)
    return package


def _code(exc: BaseException) -> str | None:
    return getattr(exc, "reason_code", None) or (str(exc).split(":", 1)[0] if ":" in str(exc) else None)


class OneMegapixelListTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        _load_package()
        cls.registry = importlib.import_module(f"{_PACKAGE_NAME}.registry")
        cls.ri = importlib.import_module(f"{_PACKAGE_NAME}.request_identity")
        cls.provider = importlib.import_module(f"{_PACKAGE_NAME}.comfyui_provider")
        cls.wm = importlib.import_module(f"{_PACKAGE_NAME}.workflow_manifest")
        cls.h3c = importlib.import_module(f"{_PACKAGE_NAME}.h3_conditioning")
        cls.source = importlib.import_module(f"{_PACKAGE_NAME}.h3_megapixels")
        catalog = cls.registry.catalog()
        cls.controls = {}
        for provider in catalog["providers"]:
            for target in provider["targets"]:
                for control in target.get("controls", []):
                    if control.get("id") == "megapixels" and target["id"].startswith("minimax-h3-"):
                        cls.controls[target["id"]] = control

    def test_catalog_lists_exactly_the_source_for_every_h3_target(self) -> None:
        self.assertTrue(self.controls)
        self.assertEqual(set(self.controls), set(self.source.H3_MEGAPIXELS))
        for target_id, control in self.controls.items():
            with self.subTest(target=target_id):
                self.assertEqual(list(control["options"]), list(self.source.options(target_id)))
                self.assertIn(control["default"], control["options"])

    def test_no_h3_list_offers_more_than_native(self) -> None:
        # Native 0.98 MP is the official cap (768*1344); 1.5 / 2.0 are not H3 sizes.
        for target_id in self.source.H3_MEGAPIXELS:
            with self.subTest(target=target_id):
                self.assertTrue(all(v <= 1.0 for v in self.source.accepted(target_id)))

    def test_manifest_enum_is_the_source(self) -> None:
        self.assertEqual(self.wm._SAMPLING_V2_CONTROLS["megapixels"]["enum"], list(self.source.options(self.wm.SAMPLING_V2_TARGET_ID)))
        self.assertEqual(self.wm._EXPECTED_PARAMETERS["megapixels"]["enum"], list(self.source.options("minimax-h3-t2v")))

    def _comfy_args(self, target_id: str, mp: float) -> dict:
        args = {"prompt": "A harbour at dawn.", "duration_seconds": 5, "seed": 1, "aspect_ratio": "16:9 (Widescreen)", "megapixels": mp}
        if target_id == "minimax-h3-t2v-sampling-v2":
            args.update({"steps": 20, "sampler_name": "res_multistep", "scheduler": "simple"})
        return args

    def test_request_identity_accepts_the_list_and_refuses_the_rest_with_one_code(self) -> None:
        for target_id in ("minimax-h3-t2v", "minimax-h3-t2v-sampling-v2"):
            for mp in self.source.accepted(target_id):
                with self.subTest(target=target_id, mp=mp):
                    self.ri._comfy_args(self._comfy_args(target_id, mp), target_id=target_id)
            for mp in OUTSIDE:
                with self.subTest(target=target_id, outside=mp):
                    with self.assertRaises(ValueError) as caught:
                        self.ri._comfy_args(self._comfy_args(target_id, mp), target_id=target_id)
                    self.assertEqual(_code(caught.exception), CODE)

    def test_conditioning_size_refuses_outside_values_with_the_same_code(self) -> None:
        for target_id in ("minimax-h3-frames-v1", "minimax-h3-references-v1"):
            for mp in self.source.accepted(target_id):
                with self.subTest(target=target_id, mp=mp):
                    self.assertIn(self.h3c.size_tier(mp), ("draft", "native"))
                    self.source.check(target_id, mp)
            for mp in OUTSIDE:
                with self.subTest(target=target_id, outside=mp):
                    with self.assertRaises(ValueError) as caught:
                        self.h3c.size_tier(mp)
                    self.assertEqual(_code(caught.exception), CODE)

    def test_provider_compilers_refuse_outside_values_with_the_same_code(self) -> None:
        for mp in OUTSIDE:
            with self.subTest(mp=mp):
                with self.assertRaises(ValueError) as caught:
                    self.source.check("minimax-h3-t2v-sampling-v2", mp)
                self.assertEqual(_code(caught.exception), CODE)
        sampling = deepcopy(self.wm._SAMPLING_V2_CONTROLS)
        sampling["megapixels"]["enum"] = [0.5, 1.0, 1.5, 2.0]
        manifest = {"id": "minimax-h3-t2v-sampling-v2", "sampling": sampling, "parameters": {"megapixels": {"enum": [0.5, 1.0, 1.5, 2.0]}}}
        # The provider ignores a manifest's own wider list: the source decides.
        original = self.provider._validate_pinned_graph
        self.provider._validate_pinned_graph = lambda graph, manifest: None
        try:
            with self.assertRaises(ValueError) as caught:
                self.provider.compile_h3_sampling_request(graph={}, manifest=manifest, args=self._comfy_args("minimax-h3-t2v-sampling-v2", 2.0))
            self.assertEqual(_code(caught.exception), CODE)
        finally:
            self.provider._validate_pinned_graph = original


if __name__ == "__main__":
    unittest.main()
