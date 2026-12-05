"""Relight stage 1/1b: POST /image/geometry-job (studio.image-geometry-job/1).

- the MoGe-2 graph is native core nodes only and byte-stable (recorded digest)
- route contract on a REAL composition root: owned published picture only
  (foreign/unknown = 404), host keys ignored, bad own values 422
- ComfyUI round trip through a fake client: /object_info check, upload to temp,
  submit (never front), history, /view -> RGB normal map and (stage 1b) one-channel
  depth (normalised disparity, for the shadows) at source size, from one inference
- one picture is one job: the second call never submits again
- ComfyUI down / node missing / model missing are finite answers, not cached
"""
from __future__ import annotations

import base64
import hashlib
import io
import json
import unittest
from unittest import mock

from PIL import Image

from tests.backend.test_image_mask_jobs import OBJECT_INFO, SCRATCH, FakeComfy, MaskRouteTests
from tests.backend.helpers import load_repository_plugin_api

GEOMETRY_INFO = {
    "LoadMoGeModel": {"input": {"required": {"model_name": ["COMBO", {"options": ["moge_2_vitl_normal_fp16.safetensors"]}]}}},
    "MoGeInference": {"input": {}}, "MoGeRender": {"input": {}},
}


def _normal_png(width: int, height: int) -> bytes:
    # A frontal plane (0, 0, 1) -> (128, 128, 255) with a left-facing strip (-1, 0, 0) -> (0, 128, 128).
    image = Image.new("RGB", (width, height), (128, 128, 255))
    for y in range(height):
        for x in range(width // 4):
            image.putpixel((x, y), (0, 128, 128))
    out = io.BytesIO(); image.save(out, format="PNG"); return out.getvalue()


def _depth_png(width: int, height: int) -> bytes:
    # MoGeRender depth: grey disparity, 255 near (left) .. 0 far (right), as RGB.
    image = Image.new("RGB", (width, height))
    for x in range(width):
        v = round(255 * (1 - x / (width - 1)))
        for y in range(height):
            image.putpixel((x, y), (v, v, v))
    out = io.BytesIO(); image.save(out, format="PNG"); return out.getvalue()


class FakeGeometryComfy(FakeComfy):
    def __init__(self) -> None:
        super().__init__()
        self.moge_missing = False
        self.no_depth = False
        self.views = []
        self.size = (512, 512)

    async def object_info(self, name):
        if self.down:
            raise self._unreachable()
        if name in self.missing:
            return {}
        info = json.loads(json.dumps({**OBJECT_INFO, **GEOMETRY_INFO}[name]))
        if self.moge_missing and name == "LoadMoGeModel":
            info["input"]["required"]["model_name"] = ["COMBO", {"options": []}]
        return {name: info}

    async def history(self, prompt_id):
        answer = await super().history(prompt_id)
        item = answer.get(prompt_id) or {}
        if item.get("outputs") and not self.no_depth:
            item["outputs"]["7"] = {"images": [{"filename": "ComfyUI_temp_depth.png", "subfolder": "", "type": "temp"}]}
        return answer

    async def view(self, ref):
        self.views.append(ref)
        if ref.get("filename") == "ComfyUI_temp_depth.png":
            # Near on the left (disparity 230), far on the right (40), as MoGeRender depth renders it (RGB grey).
            image = Image.new("RGB", (self.size[0], self.size[1]), (40, 40, 40))
            image.paste((230, 230, 230), (0, 0, self.size[0] // 2, self.size[1]))
            out = io.BytesIO(); image.save(out, format="PNG"); return out.getvalue()
        return _normal_png(self.size[0], self.size[1])


class GeometryGraphTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = load_repository_plugin_api()
        cls.g = cls.api._geometry_jobs_module

    def test_graph_is_native_moge_and_byte_stable(self) -> None:
        graph = self.g.build_graph("filmsuite-geometry-abc.png [temp]")
        self.assertEqual([graph[k]["class_type"] for k in sorted(graph)], ["LoadImage", "LoadMoGeModel", "MoGeInference", "MoGeRender", "PreviewImage", "MoGeRender", "PreviewImage"])
        self.assertEqual(graph["2"]["inputs"]["model_name"], "moge_2_vitl_normal_fp16.safetensors")
        self.assertEqual(graph["4"]["inputs"]["output"], "normal_opengl")
        # Stage 1b: the depth of the same inference for the shadows (one more render node, no second model run).
        self.assertEqual(graph["6"], {"class_type": "MoGeRender", "inputs": {"moge_geometry": ["3", 0], "output": "depth"}})
        self.assertEqual(graph["7"], {"class_type": "PreviewImage", "inputs": {"images": ["6", 0]}})
        self.assertEqual((graph["6"]["inputs"]["output"], graph["6"]["inputs"]["moge_geometry"], graph["7"]["inputs"]["images"]), ("depth", ["3", 0], ["6", 0]))
        self.assertEqual(graph["3"]["inputs"]["resolution_level"], 9)
        self.assertIs(graph["3"]["inputs"]["apply_mask"], False)
        text = json.dumps(graph, sort_keys=True, separators=(",", ":"))
        self.assertEqual(hashlib.sha256(text.encode()).hexdigest()[:16], "614d02d8b835d0bd")

    def test_normals_png_is_rgb_at_source_size(self) -> None:
        png, mean_z = self.g.normals_from_png(_normal_png(64, 64), 128, 96)
        with Image.open(io.BytesIO(png)) as image:
            self.assertEqual((image.mode, image.size), ("RGB", (128, 96)))
            self.assertEqual(image.getpixel((100, 50)), (128, 128, 255))
        self.assertAlmostEqual(mean_z, 0.75, places=1)

    def test_depth_png_is_grey_at_source_size(self) -> None:
        png = self.g.depth_from_png(_depth_png(64, 64), 128, 96)
        with Image.open(io.BytesIO(png)) as image:
            self.assertEqual((image.mode, image.size), ("L", (128, 96)))
            self.assertEqual(image.getpixel((0, 50)), 255)
            self.assertLess(abs(image.getpixel((64, 50)) - 127), 3)

    def test_cache_key_depends_on_the_picture_only(self) -> None:
        self.assertEqual(self.g.cache_key("a" * 64), self.g.cache_key("a" * 64))
        self.assertNotEqual(self.g.cache_key("a" * 64), self.g.cache_key("b" * 64))


class GeometryRouteTests(MaskRouteTests):
    """Reuses the mask route fixture (real composition root, fake engine) for the geometry route."""

    def setUp(self) -> None:
        super().setUp()
        self.comfy = FakeGeometryComfy()
        self.geo = self.api._geometry_jobs_module.make_service(self.api._mask_jobs_module, lambda: self.comfy, self.comfy.opener)
        patch = mock.patch.object(self.api, "_IMAGE_GEOMETRY_JOBS", self.geo)
        patch.start(); self.addCleanup(patch.stop)

    def geometry(self, job_id: str, scope: str = SCRATCH, **extra):
        body = {"schema": "studio.image-geometry-job/1", "owner_scope": scope, "picture": {"image_producer_job_id": job_id}, "wait_ms": 5000, **extra}
        return self.call("/image/geometry-job", body)

    # The inherited mask cases run against the mask service, not this fixture's engine.
    test_background_job_runs_once_and_is_cached = None
    test_points_and_box_reach_sam3 = None
    test_owner_checks_and_invalid_values = None
    test_comfyui_down_is_finite_and_not_cached = None
    test_missing_node_or_model_is_named_and_never_submitted = None
    test_capabilities_name_what_each_kind_lacks_and_never_submit = None
    test_execution_error_and_empty_result = None
    test_running_state_without_wait_and_event_loop_stays_free = None

    def test_geometry_job_runs_once_per_picture_and_is_cached(self) -> None:
        job_id = self.generate()
        first = self.geometry(job_id, profile="default")
        self.assertEqual(first.status_code, 200, first.text)
        body = first.json()
        self.assertEqual(body["state"], "done", body)
        self.assertEqual(body["schema"], "studio.image-geometry-job/1")
        self.assertEqual(body["picture"], {"sha256": hashlib.sha256(self.png).hexdigest(), "width": 1024, "height": 1024})
        normals = body["normals"]
        self.assertEqual((normals["width"], normals["height"], normals["convention"]), (1024, 1024, "opengl"))
        with Image.open(io.BytesIO(base64.b64decode(normals["png_b64"]))) as image:
            self.assertEqual((image.mode, image.size), ("RGB", (1024, 1024)))
            self.assertEqual(image.getpixel((900, 500)), (128, 128, 255))
        self.assertEqual(normals["sha256"], hashlib.sha256(base64.b64decode(normals["png_b64"])).hexdigest())
        depth = body["depth"]
        self.assertEqual((depth["width"], depth["height"], depth["convention"]), (1024, 1024, "disparity"))
        with Image.open(io.BytesIO(base64.b64decode(depth["png_b64"]))) as image:
            self.assertEqual((image.mode, image.size), ("L", (1024, 1024)))
            self.assertEqual((image.getpixel((100, 500)), image.getpixel((900, 500))), (230, 40))
        self.assertEqual(depth["sha256"], hashlib.sha256(base64.b64decode(depth["png_b64"])).hexdigest())
        self.assertEqual([v["filename"] for v in self.comfy.views], ["ComfyUI_temp_x.png", "ComfyUI_temp_depth.png"])
        self.assertEqual(body["model"], {"class": "MoGeInference", "file": "moge_2_vitl_normal_fp16.safetensors"})
        self.assertEqual(len(self.comfy.submits), 1)
        sent = self.comfy.submits[0]
        self.assertEqual(sent["client_id"], "filmsuite-geometry")
        self.assertNotIn("front", json.dumps(sent))
        self.assertEqual(sent["graph"]["4"]["inputs"]["output"], "normal_opengl")
        self.assertEqual(sent["graph"]["6"]["inputs"]["output"], "depth")
        self.assertIn(self.png, self.comfy.uploads[0])
        again = self.geometry(job_id).json()
        self.assertEqual((again["state"], again["prompt_id"]), ("done", body["prompt_id"]))
        self.assertEqual(len(self.comfy.submits), 1, "one picture is one geometry job")

    def test_geometry_without_depth_is_a_finite_failure(self) -> None:
        self.comfy.no_depth = True
        body = self.geometry(self.generate()).json()
        self.assertEqual((body["state"], body["error"]["code"]), ("failed", "geometry_job_failed"), body)
        self.assertIn("depth", body["error"]["message"])

    def test_geometry_owner_checks_and_invalid_values(self) -> None:
        job_id = self.generate(self.project_scope)
        self.assertEqual(self.geometry(job_id).status_code, 404)
        self.assertEqual(self.geometry("imgjob_" + "0" * 32).status_code, 404)
        self.assertEqual(self.geometry(job_id, scope=self.project_scope).json()["state"], "done")
        self.assertEqual(self.geometry(job_id, scope=self.project_scope, wait_ms=999999).status_code, 422)
        bad = {"schema": "studio.image-mask-job/1", "owner_scope": self.project_scope, "picture": {"image_producer_job_id": job_id}}
        self.assertEqual(self.call("/image/geometry-job", bad).status_code, 422)

    def test_geometry_engine_down_or_missing_parts_are_finite_and_never_cached(self) -> None:
        job_id = self.generate()
        self.comfy.down = True
        body = self.geometry(job_id).json()
        self.assertEqual((body["state"], body["error"]["code"]), ("failed", "comfyui_unreachable"), body)
        self.comfy.down = False
        self.comfy.missing = {"MoGeInference"}
        body = self.geometry(job_id).json()
        self.assertEqual((body["state"], body["error"]["code"]), ("failed", "geometry_node_missing"), body)
        self.assertIn("MoGeInference", body["error"]["message"])
        self.comfy.missing = set(); self.comfy.moge_missing = True; self.geo._classes.clear()
        body = self.geometry(job_id).json()
        self.assertEqual(body["error"]["code"], "geometry_model_missing", body)
        self.assertEqual(self.comfy.submits, [])
        self.comfy.moge_missing = False; self.geo._classes.clear()
        self.assertEqual(self.geometry(job_id).json()["state"], "done")
        self.assertEqual(len(self.comfy.submits), 1)

    def test_geometry_execution_error_is_a_sentence(self) -> None:
        job_id = self.generate()
        self.comfy.fail_with = "CUDA out of memory"
        body = self.geometry(job_id).json()
        self.assertEqual((body["state"], body["error"]["code"]), ("failed", "geometry_job_failed"), body)


if __name__ == "__main__":
    unittest.main()
