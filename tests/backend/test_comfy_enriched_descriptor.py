"""ComfyUI history descriptors carry extra, provider-added keys since ComfyUI's asset/media
enrichment (comfy_execution/asset_enrichment.py adds "id" and "preview_id",
comfy_execution/media_enrichment.py adds "metadata"). A real history entry:

    {"filename": "ComfyUI_temp_lrtsp_00001_.png", "subfolder": "", "type": "temp",
     "metadata": {"kind": "image", "width": 1024, "height": 1024},
     "id": "04b59b64-58ca-4389-af8e-4077ab68ddbe"}

The strict allow-lists in the adapters rejected these keys, so every finished Krea 2 picture
(and every v4 workflow output) was quarantined as output_invalid. The location keys stay
strictly validated; the enrichment keys are ignored and never copied into the descriptor.
"""
from __future__ import annotations

import importlib
import importlib.util
import sys
import unittest
from types import ModuleType

from tests.backend.helpers import repository_root

_PACKAGE_NAME = "comfy_enriched_descriptor_test_generation"

ENRICHED = {
    "filename": "ComfyUI_temp_lrtsp_00001_.png",
    "subfolder": "",
    "type": "temp",
    "metadata": {"kind": "image", "width": 1024, "height": 1024},
    "id": "04b59b64-58ca-4389-af8e-4077ab68ddbe",
    "preview_id": "5b0c1f9e-0000-4000-8000-000000000001",
}


def _load_package() -> ModuleType:
    generation_dir = repository_root() / "backend" / "film-suite" / "dashboard" / "generation"
    spec = importlib.util.spec_from_file_location(
        _PACKAGE_NAME, generation_dir / "__init__.py", submodule_search_locations=[str(generation_dir)]
    )
    if spec is None or spec.loader is None:
        raise RuntimeError("could not load generation package")
    package = importlib.util.module_from_spec(spec)
    sys.modules[_PACKAGE_NAME] = package
    spec.loader.exec_module(package)
    return package


class EnrichedDescriptorTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        _load_package()
        cls.krea2 = importlib.import_module(f"{_PACKAGE_NAME}.krea2_create_adapter")
        cls.qwen = importlib.import_module(f"{_PACKAGE_NAME}.qwen_image_edit_adapter")
        cls.comfy = importlib.import_module(f"{_PACKAGE_NAME}.comfyui_provider")

    def test_krea2_accepts_enriched_temp_png(self) -> None:
        got = self.krea2._extract_png_descriptor({"outputs": {"167": {"images": [dict(ENRICHED)]}}})
        self.assertEqual(got, {"filename": ENRICHED["filename"], "subfolder": "", "type": "temp",
                               "mime_type": "image/png", "extension": ".png"})

    def test_krea2_still_refuses_unsafe_location(self) -> None:
        for bad in ({"filename": "../escape.png"}, {"subfolder": "x"}, {"type": "output"}, {"filename": "a.webp"}):
            with self.subTest(bad=bad), self.assertRaises(self.krea2.Krea2AdapterError):
                self.krea2._extract_png_descriptor({"outputs": {"167": {"images": [{**ENRICHED, **bad}]}}})

    def test_krea2_still_refuses_unknown_non_enrichment_key(self) -> None:
        with self.assertRaises(self.krea2.Krea2AdapterError):
            self.krea2._extract_png_descriptor({"outputs": {"167": {"images": [{**ENRICHED, "fullpath": "C:/x.png"}]}}})

    def test_qwen_edit_accepts_enriched_temp_png(self) -> None:
        node = self.qwen.OUTPUT_NODE
        got = self.qwen._png_descriptor({"outputs": {node: {"images": [dict(ENRICHED)]}}})
        self.assertEqual(got["filename"], ENRICHED["filename"])
        self.assertNotIn("metadata", got)

    def test_v4_workflow_output_accepts_enriched_descriptor(self) -> None:
        manifest = {"output": {"node_id": "92", "accepted_keys": ["videos"], "required_folder_type": "output", "extension": ".mp4"}}
        desc = {"filename": "take_00001.mp4", "subfolder": "video", "type": "output",
                "metadata": {"kind": "video", "duration": 5.0}, "id": "a1b2", "preview_id": "c3d4"}
        got = self.comfy._v4_output_descriptor({"outputs": {"92": {"videos": [desc]}}}, manifest)
        self.assertEqual(got["filename"], "take_00001.mp4")
        self.assertNotIn("metadata", got)
        self.assertNotIn("id", got)


if __name__ == "__main__":
    unittest.main()
