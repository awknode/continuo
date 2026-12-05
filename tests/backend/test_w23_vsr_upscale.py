"""Lane w23-vsr (VID-153): RelayVSR as the video upscaler, every setting the artist's own.

Reference: the native core nodes RelayVSRConditioning / VSRDecode (ComfyUI 2f8943324,
comfy_extras/nodes_wan.py) wired as research RELAYVSR.md 4.3 A/B and the measured probe
(LoadVideo -> GetVideoComponents -> UNETLoader -> RelayVSRConditioning -> KSampler 1 step cfg 1
euler/simple, negative = positive -> VSRDecode(detail) -> ImageScale -> CreateVideo -> SaveVideo).
"""
from __future__ import annotations

import hashlib
import importlib.util
import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WF = ROOT / "workflows" / "relayvsr-video-upscale-v1"
FIXTURE = ROOT / "tests" / "backend" / "fixtures" / "vsr" / "object_info_relayvsr_0.44.0.json"


def _load(name: str, filename: str):
    spec = importlib.util.spec_from_file_location(name, ROOT / "backend" / "film-suite" / "dashboard" / "generation" / filename)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _vsr():
    return _load("w23_vsr", "video_upscale.py")


SRC_480 = {"width": 960, "height": 544, "frames": 124, "fps": 24.0, "audio": True}
SRC_768 = {"width": 1376, "height": 768, "frames": 124, "fps": 24.0, "audio": True}


class WorkflowPinTests(unittest.TestCase):
    def test_workflow_folder_is_pinned_like_the_others(self) -> None:
        m = _vsr()
        manifest_raw = (WF / "manifest.json").read_bytes()
        api_raw = (WF / "workflow-api.json").read_bytes()
        self.assertEqual(hashlib.sha256(manifest_raw).hexdigest(), m._PINS["manifest_sha256"])
        self.assertEqual(hashlib.sha256(api_raw).hexdigest(), m._PINS["api_sha256"])
        manifest = json.loads(manifest_raw)
        self.assertEqual(manifest["id"], "relayvsr-video-upscale-v1")
        self.assertEqual(manifest["provider_id"], "comfyui-local")
        self.assertEqual(manifest["workflow"]["api_sha256"], m._PINS["api_sha256"])
        self.assertEqual(manifest["runtime_compatibility"]["policy"], "schema_verified")
        profile = m.load_profile(ROOT / "workflows")
        graph = profile.graph
        classes = {node["class_type"] for node in graph.values()}
        self.assertTrue({"RelayVSRConditioning", "VSRDecode", "LoadVideo", "GetVideoComponents", "KSampler",
                         "ImageScale", "CreateVideo", "SaveVideo"} <= classes)
        sampler = next(n for n in graph.values() if n["class_type"] == "KSampler")["inputs"]
        self.assertEqual((sampler["steps"], sampler["cfg"], sampler["sampler_name"], sampler["scheduler"], sampler["denoise"]),
                         (1, 1.0, "euler", "simple", 1.0))
        self.assertEqual(sampler["positive"], sampler["negative"])  # the PR example: negative = positive

    def test_fingerprint_rederives_from_the_committed_object_info(self) -> None:
        policy = _load("w23_vsr_policy", "runtime_policy.py")
        manifest = json.loads((WF / "manifest.json").read_text(encoding="utf-8"))
        graph = json.loads((WF / "workflow-api.json").read_text(encoding="utf-8"))
        info = json.loads(FIXTURE.read_text(encoding="utf-8"))
        self.assertEqual(policy.derive_fingerprint(graph, manifest, info), manifest["schema_fingerprint"])
        # the fixture never carries the artist's file names (LoadVideo inputs are trimmed to none)
        self.assertEqual(info["LoadVideo"]["input"]["required"]["file"][1]["options"], [])

    def test_a_drifted_graph_is_refused(self) -> None:
        m = _vsr()
        with self.assertRaises(m.VideoUpscaleError) as caught:
            m.load_profile(ROOT / "workflows", pins={**m._PINS, "api_sha256": "0" * 64})
        self.assertEqual(caught.exception.reason_code, "workflow_drift")

    def test_model_sources_lists_relayvsr(self) -> None:
        sources = json.loads((ROOT / "workflows" / "model-sources.json").read_text(encoding="utf-8"))
        listed = sources["workflows"]["relayvsr-video-upscale-v1"]["models"]
        for name in ("diffusion_models/relayvsr_x2_lightx2v_int8_convrot.safetensors", "diffusion_models/relayvsr_x4_int8_convrot.safetensors",
                     "vae/relayvsr_flash_vae_x2_fp32.safetensors", "vae/relayvsr_flash_vae_x4_fp32.safetensors"):
            self.assertIn(name, listed)
            entry = sources["models"][name]
            self.assertEqual(entry["license"], "apache-2.0")
            self.assertEqual(entry["repo"], "Comfy-Org/RelayVSR")
        self.assertIn("RelayVSR", (ROOT / "README.md").read_text(encoding="utf-8"))


class SettingsContractTests(unittest.TestCase):
    """Every setting free: detail 0..1, x2/x4, output size, downscale filter, seed; nothing hidden."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.m = _vsr()

    def test_options_offer_every_choice(self) -> None:
        options = self.m.settings_options()
        self.assertEqual(options["model"], ["auto", "x2", "x4"])
        self.assertEqual(options["size"], ["auto", "native", "1080p", "1440p", "2160p", "custom"])
        self.assertEqual(options["filter"], ["lanczos", "bicubic", "bilinear", "area", "nearest-exact"])
        self.assertEqual((options["detail"]["min"], options["detail"]["max"], options["detail"]["step"]), (0.0, 1.0, 0.01))
        self.assertEqual(self.m.DEFAULTS, {"model": "auto", "detail": 0.5, "size": "auto", "filter": "lanczos", "seed": 0})

    def test_detail_is_free_between_zero_and_one(self) -> None:
        for value in (0.0, 0.01, 0.37, 0.5, 0.99, 1.0, 1):
            self.assertEqual(self.m.normalize_settings({"detail": value})["detail"], float(value))
        for bad in (-0.01, 1.01, "0.5", True, None, float("nan")):
            with self.assertRaises(self.m.VideoUpscaleError):
                self.m.normalize_settings({"detail": bad})

    def test_model_default_follows_the_input_height(self) -> None:
        self.assertEqual(self.m.plan(self.m.normalize_settings({}), SRC_480)["model"], "x4")
        self.assertEqual(self.m.plan(self.m.normalize_settings({}), SRC_768)["model"], "x2")
        self.assertEqual(self.m.plan(self.m.normalize_settings({"model": "x2"}), SRC_480)["model"], "x2")
        self.assertEqual(self.m.plan(self.m.normalize_settings({"model": "x4"}), SRC_768)["model"], "x4")

    def test_output_size_per_choice(self) -> None:
        p = lambda s, src=SRC_480: self.m.plan(self.m.normalize_settings(s), src)["canvas"]
        self.assertEqual(p({}), {"width": 1906, "height": 1080})  # x4 default 1080p: height 1080, width keeps 960:544, even
        self.assertEqual(p({}, SRC_768), {"width": 2752, "height": 1536})  # x2 default: as computed
        self.assertEqual(p({"size": "native", "model": "x4"}), {"width": 3840, "height": 2176})
        self.assertEqual(p({"size": "1080p"}, SRC_768), {"width": 1936, "height": 1080})
        self.assertEqual(p({"size": "1440p"}), {"width": 2542, "height": 1440})
        self.assertEqual(p({"size": "2160p", "model": "x4"}), {"width": 3812, "height": 2160})
        self.assertEqual(p({"size": "custom", "width": 1920, "height": 1080}), {"width": 1920, "height": 1080})
        for bad in ({"size": "custom"}, {"size": "custom", "width": 0, "height": 1080}, {"size": "custom", "width": 1921, "height": 1080},
                    {"size": "720p"}, {"width": 1920, "height": 1080}):
            with self.assertRaises(self.m.VideoUpscaleError):
                self.m.plan(self.m.normalize_settings(bad), SRC_480)

    def test_filter_and_seed_are_free(self) -> None:
        for f in ("lanczos", "bicubic", "bilinear", "area", "nearest-exact"):
            self.assertEqual(self.m.normalize_settings({"filter": f})["filter"], f)
        self.assertEqual(self.m.normalize_settings({"seed": 4294967295})["seed"], 4294967295)
        for bad in ({"filter": "sinc"}, {"seed": -1}, {"seed": 1.5}, {"steps": 4}):
            with self.assertRaises(self.m.VideoUpscaleError):
                self.m.normalize_settings(bad)

    def test_compile_writes_every_setting_into_the_graph(self) -> None:
        profile = self.m.load_profile(ROOT / "workflows")
        settings = self.m.normalize_settings({"model": "x4", "detail": 0.37, "size": "custom", "width": 1920, "height": 1080,
                                              "filter": "bicubic", "seed": 77})
        plan = self.m.plan(settings, SRC_480)
        g = self.m.compile_request(graph=profile.graph, manifest=profile.manifest, plan=plan, upload="filmsuite-vsr-" + "a" * 32 + ".mp4 [temp]")
        by = {n["class_type"]: n["inputs"] for n in g.values()}
        self.assertEqual(by["UNETLoader"]["unet_name"], "relayvsr_x4_int8_convrot.safetensors")
        self.assertEqual(by["VAELoader"]["vae_name"], "relayvsr_flash_vae_x4_fp32.safetensors")
        self.assertEqual(by["VSRDecode"]["detail"], 0.37)
        self.assertEqual((by["ImageScale"]["width"], by["ImageScale"]["height"], by["ImageScale"]["upscale_method"]), (1920, 1080, "bicubic"))
        self.assertEqual(by["KSampler"]["seed"], 77)
        self.assertEqual(by["LoadVideo"]["file"], "filmsuite-vsr-" + "a" * 32 + ".mp4 [temp]")
        # x2 uses the x2 VAE (core raises on a mixed pair); native size removes ImageScale structurally
        plan2 = self.m.plan(self.m.normalize_settings({"model": "x2", "size": "native"}), SRC_768)
        g2 = self.m.compile_request(graph=profile.graph, manifest=profile.manifest, plan=plan2, upload="filmsuite-vsr-" + "b" * 32 + ".mp4 [temp]")
        by2 = {n["class_type"]: n["inputs"] for n in g2.values()}
        self.assertEqual(by2["VAELoader"]["vae_name"], "relayvsr_flash_vae_x2_fp32.safetensors")
        self.assertNotIn("ImageScale", by2)

    def test_memory_guard_names_the_reason_and_the_fix(self) -> None:
        ten_s = {**SRC_480, "frames": 241}
        plan = self.m.plan(self.m.normalize_settings({"model": "x4"}), ten_s)
        self.assertEqual(plan["memory_bytes"], 241 * 3840 * 2176 * 12)
        with self.assertRaises(self.m.VideoUpscaleError) as caught:
            self.m.check_memory(plan, ram_free=16 * 1024 ** 3)
        self.assertEqual(caught.exception.reason_code, "vsr_memory")
        self.assertIn("x2", str(caught.exception))
        self.assertIn("IN", str(caught.exception))
        self.m.check_memory(plan, ram_free=64 * 1024 ** 3)  # enough: no refusal


class UpscaleRouteTests(unittest.TestCase):
    """POST /generation/take/upscale (+ /settings): a new linked take, every setting in the graph, refusals before the ledger."""

    @classmethod
    def setUpClass(cls) -> None:
        from tests.backend.test_h3_conditioning import H3RouteTests

        cls.base = H3RouteTests
        H3RouteTests.setUpClass()

    def setUp(self) -> None:
        import subprocess
        from unittest import mock
        from tests.backend.helpers import ffmpeg_path  # noqa: F401 - same helper the H3 tests use

        self.case = self.base("test_comfy_assets_dispatches_per_target")
        self.case.setUp()
        self.addCleanup(self.case.doCleanups)
        self.api = self.case.api
        self.facts_root = Path(self.case.tmp.name) / "facts"
        patcher = mock.patch.object(self.api, "_h3_facts_root", return_value=self.facts_root)
        patcher.start()
        self.addCleanup(patcher.stop)
        # A real 960x544 take with sound, 24 frames (the H3 480p canvas).
        self.take = self.case.root / "take.mp4"
        subprocess.run([str(ffmpeg_path()), "-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=960x544:r=24",
                        "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000", "-frames:v", "24", "-shortest", "-c:v", "libx264",
                        "-pix_fmt", "yuv420p", "-c:a", "aac", str(self.take)], check=True, timeout=120)
        self.take_bytes = self.take.read_bytes()
        self.uploads: list[tuple[str, bytes]] = []

        def upload(data, name, **_kw):
            self.uploads.append((name, data))
            return name

        patcher = mock.patch.object(self.api._vsr_module, "upload_temp", side_effect=upload)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.ram_free = 64 * 1024 ** 3

        async def ram():
            return self.ram_free

        patcher = mock.patch.object(self.api, "_vsr_ram_free", side_effect=ram)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.source_job = "studio:" + "e" * 32
        # any finished video take (here a Wan-free local frames take) of this scope
        row = type("Row", (), {"studio_job_id": self.source_job, "row_contract": 4, "provider_id": "comfyui-local",
                               "target_id": "minimax-h3-frames-v1", "state": "ready", "project_id": None})()
        self.rows = {self.source_job: row}
        real_read = self.api._read_ledger_row
        patcher = mock.patch.object(self.api, "_read_ledger_row", side_effect=lambda job: self.rows.get(job) or real_read(job))
        patcher.start()
        self.addCleanup(patcher.stop)
        real_ops = self.api._private_ops

        class Ops:
            def __init__(inner):
                inner.real = real_ops()

            def load_for_job(inner, r):
                return ("source", r.studio_job_id) if r.studio_job_id in self.rows else inner.real.load_for_job(r)

            def saved_path_for_receipt(inner, op):
                return str(self.take) if isinstance(op, tuple) and op[0] == "source" else inner.real.saved_path_for_receipt(op)

            def __getattr__(inner, name):
                return getattr(inner.real, name)

        patcher = mock.patch.object(self.api, "_private_ops", side_effect=lambda: Ops())
        patcher.start()
        self.addCleanup(patcher.stop)

    def upscale(self, crid, **settings):
        import asyncio

        request = self.api.VideoUpscaleRequest(client_request_id=crid, studio_job_id=self.source_job, save_to=str(self.case.out),
                                               requested_basename="up.mp4", approved_roots=[str(self.case.root)], **settings)
        return asyncio.run(self.api.video_take_upscale(request))

    def test_upscale_submits_every_setting_and_links_the_new_take(self) -> None:
        result = self.upscale("cr-up", model="x4", detail=0.37, size="custom", width=1920, height=1080, filter="bicubic", seed=77,
                              in_frame=4, out_frame=15)
        self.assertIn("details", result, result)
        self.assertEqual(result["details"]["target_id"], "relayvsr-video-upscale-v1")
        self.assertEqual(len(self.case.client.submit_bodies), 1)
        graph = self.case.client.submit_bodies[0]["prompt"]
        by = {n["class_type"]: n["inputs"] for n in graph.values()}
        self.assertEqual(by["UNETLoader"]["unet_name"], "relayvsr_x4_int8_convrot.safetensors")
        self.assertEqual(by["VSRDecode"]["detail"], 0.37)
        self.assertEqual((by["ImageScale"]["width"], by["ImageScale"]["height"], by["ImageScale"]["upscale_method"]), (1920, 1080, "bicubic"))
        self.assertEqual((by["KSampler"]["seed"], by["ImageFromBatch"]["batch_index"], by["ImageFromBatch"]["length"]), (77, 4, 12))
        self.assertEqual(by["TrimAudioDuration"]["start_index"], round(4 / 24, 6))
        self.assertEqual([d for _n, d in self.uploads], [self.take_bytes])
        self.assertEqual(by["LoadVideo"]["file"], self.uploads[0][0])
        facts = self.api._h3m_module.read_take_facts(self.facts_root, result["details"]["id"])
        up = facts["upscale"]
        self.assertEqual((up["relation"], up["source_job"], up["model"], up["detail"], up["filter"], up["frames"], up["canvas"]),
                         ("upscales", self.source_job, "x4", 0.37, "bicubic", 12, {"width": 1920, "height": 1080}))
        self.assertEqual(self.take.read_bytes(), self.take_bytes)  # the source stays as it is

    def test_defaults_are_x4_to_1080p_detail_half_for_a_480p_take(self) -> None:
        result = self.upscale("cr-def")
        self.assertIn("details", result, result)
        by = {n["class_type"]: n["inputs"] for n in self.case.client.submit_bodies[0]["prompt"].values()}
        self.assertEqual((by["UNETLoader"]["unet_name"], by["VAELoader"]["vae_name"]),
                         ("relayvsr_x4_int8_convrot.safetensors", "relayvsr_flash_vae_x4_fp32.safetensors"))
        self.assertEqual((by["VSRDecode"]["detail"], by["ImageScale"]["height"], by["ImageScale"]["upscale_method"], by["KSampler"]["seed"]),
                         (0.5, 1080, "lanczos", 0))

    def test_memory_refusal_names_reason_and_fix_and_never_reaches_the_ledger(self) -> None:
        from unittest import mock

        self.ram_free = 5 * 1024 ** 3
        store = self.api._comfy_store()
        with mock.patch.object(store, "create_or_get_v4", wraps=store.create_or_get_v4) as create:
            result = self.upscale("cr-mem", model="x4")
            create.assert_not_called()
        self.assertEqual(result.get("reason_code"), "vsr_memory", result)
        self.assertIn("x2", result["error"])
        self.assertEqual(self.case.client.submit_bodies, [])

    def test_bad_settings_and_foreign_takes_are_refused(self) -> None:
        self.assertIn("error", self.upscale("cr-bad1", detail=1.5))
        self.assertIn("error", self.upscale("cr-bad2", size="custom"))
        self.assertIn("error", self.upscale("cr-bad3", in_frame=10, out_frame=99))
        self.rows[self.source_job].state = "running"
        self.assertIn("error", self.upscale("cr-run"))
        self.assertEqual(self.case.client.submit_bodies, [])

    def test_a_take_unknown_to_this_ledger_is_a_named_refusal(self) -> None:
        import asyncio

        unknown = "studio:" + "9" * 32
        answer = asyncio.run(self.api.video_take_upscale_settings(self.api.VideoUpscaleSettingsRequest(studio_job_id=unknown)))
        self.assertEqual(answer.get("reason_code"), "invalid_request", answer)
        self.assertIn("not a finished take", answer["error"])
        request = self.api.VideoUpscaleRequest(client_request_id="cr-unknown", studio_job_id=unknown, save_to=str(self.case.out),
                                               requested_basename="up.mp4", approved_roots=[str(self.case.root)])
        result = asyncio.run(self.api.video_take_upscale(request))
        self.assertIn("not a finished take", result.get("error", ""), result)
        self.assertEqual(self.case.client.submit_bodies, [])

    def test_settings_route_answers_options_plan_and_memory(self) -> None:
        import asyncio

        answer = asyncio.run(self.api.video_take_upscale_settings(self.api.VideoUpscaleSettingsRequest(studio_job_id=self.source_job)))
        self.assertEqual(answer["defaults"], {"model": "auto", "detail": 0.5, "size": "auto", "filter": "lanczos", "seed": 0})
        self.assertEqual(answer["source"], {"width": 960, "height": 544, "frames": 24, "fps": 24.0, "audio": True})
        self.assertEqual((answer["plan"]["model"], answer["plan"]["canvas"]), ("x4", {"width": 1906, "height": 1080}))
        self.assertEqual(answer["memory"]["need_bytes"], 24 * 3840 * 2176 * 12)
        self.assertTrue(answer["memory"]["fits"])

    def test_project_remembers_the_last_choice(self) -> None:
        m = self.api._vsr_module
        directory = Path(self.case.tmp.name) / "proj"
        directory.mkdir()
        self.assertEqual(m.read_remembered(directory), {})
        m.write_remembered(directory, m.normalize_settings({"model": "x2", "detail": 0.8, "filter": "area"}))
        self.assertEqual(m.normalize_settings({}, m.read_remembered(directory))["detail"], 0.8)
        self.assertEqual(m.normalize_settings({"detail": 0.2}, m.read_remembered(directory))["detail"], 0.2)

    def test_agent_tools_name_the_routes(self) -> None:
        spec = importlib.util.spec_from_file_location("w23_agent_tools", ROOT / "backend" / "film-suite" / "agent_tools.py")
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        names = {name: path for name, _method, path, _d in module.ROUTE_TOOLS}
        self.assertEqual(names.get("continuo_video_upscale"), "/generation/take/upscale")
        self.assertEqual(names.get("continuo_video_upscale_settings"), "/generation/take/upscale/settings")


if __name__ == "__main__":
    unittest.main()
