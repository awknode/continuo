"""Wave 13 lane p13-img, item 2 (IMG-131/133): Remove = owned LaMa pre-fill, then the edit model at 50 %.

Remove sent a grey hole; the edit models read it as a canvas and painted a miniature harbour (Qwen / FLUX.2
Klein) or a ghost (FLUX.3).  Reference: Krita AI Diffusion Remove = FillMode.inpaint pre-fill with big-lama before
diffusion (workflow.py 913-915, 961-962), background prompt (1597-1598); maintainer prototype (LaMa + latent
mask g10 b8 + 50 %: box-edge jump 0.63-0.67).  Deliberate difference: Krita skips the pre-fill for edit models
(1546-1547); maintainer decision keeps it.  Engine absent or failing = a named refusal, never the grey path.
"""
from __future__ import annotations

import base64
import importlib.util
import io
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import numpy as np
from PIL import Image

from tests.backend.helpers import repository_root
from tests.backend import test_image_edit as _route_base  # RouteTests' set-up, not its tests (not collected twice)
from tests.backend.test_image_edit import Modules, _png_l, _png_rgb
from tests.backend.test_p10_img_strength import BASIS, _edit

FIXTURES = Path(__file__).resolve().parent / "fixtures" / "p13_img_lama"
QWEN, KLEIN3, KLEIN2 = "qwen-image-2.1-edit-pe-v3", "flux3-klein-sd-edit-v1", "flux2-klein-9b-kv-edit-v1"
FILL = (10, 200, 30)


def _record(folder: Path, runner: str) -> Path:
    model = folder / "big-lama.pt"
    model.write_bytes(b"not a model: the fake runner never reads it")
    (folder / "engine.json").write_text(json.dumps({"schema": "studio.inpaint-engine/1", "python": sys.executable,
                                                    "runner": str(FIXTURES / runner), "model": str(model)}), encoding="utf-8")
    return folder


class EngineEnv:
    """FILM_SUITE_INPAINT_ENGINE_DIR at a temp record (or at an empty folder = not installed); CPU forced."""

    def __init__(self, runner: str | None) -> None:
        self.runner = runner

    def __enter__(self):
        self.tmp = tempfile.TemporaryDirectory()
        folder = Path(self.tmp.name)
        if self.runner:
            _record(folder, self.runner)
        self.env = mock.patch.dict(os.environ, {"FILM_SUITE_INPAINT_ENGINE_DIR": str(folder), "FILM_SUITE_INPAINT_DEVICE": "cpu"})
        self.env.start()
        return folder

    def __exit__(self, *exc):
        self.env.stop()
        self.tmp.cleanup()


class RemoveContractTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = Modules.load()
        cls.c = cls.api._edit_contract_module()
        cls.s = cls.api._edit_service_module

    def _spec(self, target=QWEN):
        fn = getattr(self.c, "latent_mask_for", None)
        self.assertIsNotNone(fn, "no latent mask step")
        spec = fn({"operation": "remove", "target_id": target})
        self.assertIsNotNone(spec, f"remove on {target} has no latent mask")
        return spec

    def test_remove_spec_prefills_with_lama_and_refines_at_half(self) -> None:
        for target in (QWEN, KLEIN3, KLEIN2):
            spec = self._spec(target)
            self.assertEqual((spec["prefill"], spec["prefill_grow_px"], spec["grow_px"], spec["blur_px"], spec["denoise"]),
                             ("lama", 10, 10, 8, 0.5), target)

    def test_compiled_graphs_denoise_half_of_the_family_steps(self) -> None:
        for target in (QWEN, KLEIN3, KLEIN2):
            spec = self._spec(target)
            _m, cls = self.api._edit_family_adapter(target)
            snap = self.c.build_edit_snapshot(_edit(self.c, operation="remove", prompt="the freighter", latent_mask=spec), target, *BASIS, 7)
            self.assertEqual(snap["effective_input"]["denoise"], 0.5, target)
            # background-only: the removed object's name never reaches the model
            self.assertNotIn("freighter", snap["artist_input"]["prompt"], target)
            self.assertEqual(snap["artist_input"]["prompt"], self.c.REMOVE_BACKGROUND_INSTRUCTION)
            adapter = cls(None)
            pinned = adapter.load_assets()[1]
            g = adapter.compile_graph(snap)
            if target == KLEIN2:
                split = g["123"]["inputs"]["sigmas"]
                self.assertEqual(g[split[0]]["class_type"], "SplitSigmasDenoise")
                self.assertEqual(split[1], 1, "the low-sigma half")
                self.assertEqual(g[split[0]]["inputs"], {"sigmas": ["137", 0], "denoise": 0.5})
                self.assertEqual(g["137"]["inputs"]["steps"], 2 * pinned["137"]["inputs"]["steps"], "8 steps, 4 sampled")
            else:
                sampler = "487" if target == QWEN else "7"
                self.assertEqual(g[sampler]["inputs"]["denoise"], 0.5, target)
            sampler = {QWEN: "487", KLEIN3: "7", KLEIN2: "123"}[target]
            self.assertEqual(g[g[sampler]["inputs"]["latent_image"][0]]["class_type"], "SetLatentNoiseMask", target)

    def test_prepare_runs_the_prefill_on_the_crop_inside_the_grown_selection(self) -> None:
        spec = self._spec()
        src = np.full((544, 960, 3), (90, 120, 160), dtype=np.uint8)
        mask = np.zeros((544, 960), dtype=np.uint8); mask[205:309, 470:589] = 255
        seen = {}

        def prefill(crop_png, hole_png):
            seen["crop"] = np.asarray(Image.open(io.BytesIO(crop_png)).convert("RGB"))
            hole = np.asarray(Image.open(io.BytesIO(hole_png)).convert("L"))
            seen["hole"] = hole
            out = seen["crop"].copy(); out[hole > 127] = FILL
            return {"image_png": _png_rgb(out), "device": "cpu", "wall_ms": 1, "engine": {"id": "lama-inpaint"}}
        target = {**self.c.EDIT_TARGETS[QWEN], "target_id": QWEN}
        facts = self.s.prepare(_png_rgb(src), _png_l(mask), contract=self.c, factor=1.2, target=target, latent=spec, prefill=prefill)
        x, y, w, h = facts["crop_box"]
        self.assertEqual(seen["crop"].shape[:2], (h, w), "LaMa runs at the crop's own size")
        hy, hx = np.nonzero(seen["hole"] > 127)
        self.assertEqual((int(hx.min()), int(hy.min())), (470 - x - 10, 205 - y - 10), "selection grown 10 px")
        self.assertEqual((int(hx.max()), int(hy.max())), (588 - x + 10, 308 - y + 10))
        self.assertEqual(facts["prefill"]["grow_px"], 10)
        crop = np.asarray(Image.open(io.BytesIO(facts["crop_png"])).convert("RGB"))
        cy, cx = int((256 - y) * facts["work_size"][1] / h), int((530 - x) * facts["work_size"][0] / w)
        self.assertEqual(tuple(int(v) for v in crop[cy, cx]), FILL, "the model sees the FILLED crop, not grey")
        self.assertNotIn(128, {int(v) for v in crop[cy, cx]})

    def test_prepare_without_engine_refuses_by_name(self) -> None:
        spec = self._spec()
        mask = np.zeros((544, 960), dtype=np.uint8); mask[205:309, 470:589] = 255
        target = {**self.c.EDIT_TARGETS[QWEN], "target_id": QWEN}
        with EngineEnv(None), self.assertRaises(self.s.EditServiceError) as ctx:
            self.s.prepare(_png_rgb(np.zeros((544, 960, 3), np.uint8)), _png_l(mask), contract=self.c, factor=1.2, target=target, latent=spec)
        self.assertEqual(ctx.exception.code, "inpaint_engine_missing")


class EngineClientTests(unittest.TestCase):
    def _module(self):
        path = repository_root() / "backend" / "film-suite" / "dashboard" / "inpaint_core" / "lama_engine.py"
        self.assertTrue(path.is_file(), "no owned LaMa engine client")
        spec = importlib.util.spec_from_file_location("p13_lama_engine_test", path)
        module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
        return module

    def _pair(self):
        img = np.full((64, 80, 3), 100, np.uint8); m = np.zeros((64, 80), np.uint8); m[10:30, 20:50] = 255
        return _png_rgb(img), _png_l(m), m

    def test_fake_runner_protocol_fills_the_mask(self) -> None:
        mod = self._module()
        with EngineEnv("fake_runner.py"):
            img, msk, m = self._pair()
            out = mod.inpaint(img, msk)
        arr = np.asarray(Image.open(io.BytesIO(out["image_png"])).convert("RGB"))
        self.assertTrue((arr[m > 0] == FILL).all())
        self.assertTrue((arr[m == 0] == 100).all())
        self.assertEqual(out["device"], "cpu")

    def test_the_runner_never_sees_the_backends_python_path(self) -> None:
        # Bench finding: the backend runs with PYTHONPATH set; the engine venv imported the backend's numpy and failed.
        mod = self._module()
        with tempfile.TemporaryDirectory() as poison:
            (Path(poison) / "numpy").mkdir()
            (Path(poison) / "numpy" / "__init__.py").write_text("raise ImportError('foreign numpy from PYTHONPATH')\n")
            with EngineEnv("fake_runner.py"), mock.patch.dict(os.environ, {"PYTHONPATH": poison}):
                img, msk, m = self._pair()
                out = mod.inpaint(img, msk)
        arr = np.asarray(Image.open(io.BytesIO(out["image_png"])).convert("RGB"))
        self.assertTrue((arr[m > 0] == FILL).all())

    def test_failing_runner_is_a_named_refusal_with_its_stderr(self) -> None:
        mod = self._module()
        with EngineEnv("failing_runner.py"):
            img, msk, _m = self._pair()
            with self.assertRaises(mod.InpaintEngineError) as ctx:
                mod.inpaint(img, msk)
        self.assertEqual(ctx.exception.code, "inpaint_engine_failed")
        self.assertIn("exit 3", ctx.exception.message)
        self.assertIn("no kernel image", ctx.exception.message)

    def test_absent_record_is_missing(self) -> None:
        mod = self._module()
        with EngineEnv(None):
            self.assertIsNone(mod.locate())
            with self.assertRaises(mod.InpaintEngineError) as ctx:
                mod.inpaint(*self._pair()[:2])
        self.assertEqual(ctx.exception.code, "inpaint_engine_missing")
        self.assertIn("LaMa", ctx.exception.message)


class InstallerTests(unittest.TestCase):
    def _installer(self):
        path = repository_root() / "scripts" / "install-lama-engine.py"
        self.assertTrue(path.is_file(), "no install-lama-engine.py")
        spec = importlib.util.spec_from_file_location("p13_install_lama", path)
        module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
        return module

    def test_reuse_mode_writes_only_the_record_and_the_runner(self) -> None:
        inst = self._installer()
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            venv = tmp / "venv"; (venv / "Scripts").mkdir(parents=True); (venv / "Scripts" / "python.exe").write_bytes(b"")
            model = tmp / "big-lama.pt"; model.write_bytes(b"weights")
            engine = tmp / "engine"
            with self.assertRaises(SystemExit):  # a file that is not big-lama.pt is refused
                inst.install(engine, venv, model, check_venv=False)
            self.assertFalse((engine / "engine.json").exists())
            with mock.patch.object(inst, "MODEL_SHA256", inst.sha256(model)):
                record = inst.install(engine, venv, model, check_venv=False)
            self.assertEqual(sorted(p.name for p in engine.iterdir()), ["engine.json", "runner.py"])
            self.assertEqual(record["schema"], "studio.inpaint-engine/1")
            self.assertEqual(record["model"], str(model), "the model is read in place, never copied")
            self.assertEqual(record["mode"], "reuse_venv")
            self.assertEqual((engine / "runner.py").read_bytes(), inst.RUNNER_SOURCE.read_bytes())
            self.assertEqual(inst.sha256(engine / "runner.py"), record["runner_sha256"])


class RemoveRouteTests(unittest.IsolatedAsyncioTestCase):
    asyncSetUp = _route_base.RouteTests.asyncSetUp
    asyncTearDown = _route_base.RouteTests.asyncTearDown
    body = _route_base.RouteTests.body

    async def test_without_engine_remove_refuses_by_name_and_submits_nothing(self) -> None:
        with EngineEnv(None):
            r = await self.http.post("/image/edit", json=self.body(operation="remove", prompt=""))
        self.assertEqual(r.status_code, 503, r.text)
        self.assertEqual(r.json()["error"]["code"], "inpaint_engine_missing")
        self.assertIn("LaMa", r.json()["error"]["message"])
        self.assertEqual((len(self.engine.uploads), len(self.engine.submits)), (0, 0), "never the old grey path")

    async def test_failing_engine_refuses_with_its_reason(self) -> None:
        with EngineEnv("failing_runner.py"):
            r = await self.http.post("/image/edit", json=self.body(operation="remove", prompt=""))
        self.assertEqual(r.status_code, 502, r.text)
        self.assertEqual(r.json()["error"]["code"], "inpaint_engine_failed")
        self.assertEqual(len(self.engine.submits), 0)

    async def test_remove_sends_the_lama_filled_crop_at_half_strength(self) -> None:
        with EngineEnv("fake_runner.py"):
            r = await self.http.post("/image/edit", json=self.body(operation="remove", prompt="the boat", variants=1))
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(len(self.engine.submits), 1)
        g = self.engine.submits[0]["graph"]
        self.assertEqual(g["487"]["inputs"]["denoise"], 0.5)
        self.assertEqual(g[g["487"]["inputs"]["latent_image"][0]]["class_type"], "SetLatentNoiseMask")
        body = self.engine.uploads[0]  # the multipart body: the PNG starts at its signature
        start = body.index(b"\x89PNG\r\n\x1a\n")
        crop = Image.open(io.BytesIO(body[start:]))
        self.assertEqual(crop.mode, "RGBA")
        rgb = np.asarray(crop.convert("RGB")).reshape(-1, 3)
        self.assertGreater(int((rgb == FILL).all(axis=1).sum()), 1000, "the LaMa fill reaches the model")
        self.assertFalse(((rgb == 128).all(axis=1)).sum() > 1000, "no grey hole")


if __name__ == "__main__":
    unittest.main()
