"""One ComfyUI root (lane w7-rest item 3).

FILM_SUITE_COMFY_ROOT is the single source: setting it to a temp folder changes what the model catalog
(POST /models/catalog) AND GET /models/missing report, with the same default when it is unset.  Every
other reader (the Krea render spec's models folder, the scene engine request, its installer) goes through
generation/comfy_root.py.  Real ASGI app, fake object_info client; never contacts ComfyUI.
"""
from __future__ import annotations

import asyncio
import hashlib
import importlib.util
import json
import os
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import httpx
from fastapi import FastAPI

from tests.backend.helpers import load_repository_plugin_api, repository_root

ROOT = repository_root()
DASH = ROOT / "backend" / "film-suite" / "dashboard"
VAE = "qwen_image_vae.safetensors"


def _call(api, method: str, path: str, **kw) -> httpx.Response:
    app = FastAPI()
    app.include_router(api.router)

    async def run() -> httpx.Response:
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t") as client:
            return await client.request(method, path, **kw)

    return asyncio.run(run())


class OneComfyRootTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = load_repository_plugin_api()

    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name)
        self.comfy = self.tmp / "ComfyUI"
        self.data = b"vae weights"
        (self.comfy / "models" / "vae").mkdir(parents=True)
        (self.comfy / "models" / "vae" / VAE).write_bytes(self.data)
        entry = {"name": VAE, "folder": "vae", "bytes": len(self.data), "sha256": hashlib.sha256(self.data).hexdigest(),
                 "url": "https://huggingface.co/o/r/resolve/" + "a" * 40 + "/" + VAE, "license": "apache-2.0", "gated": False}
        sources = {"schema": "studio.model-sources/1", "models": {"vae/" + VAE: entry},
                   "workflows": {"wf-root-v1": {"models": ["vae/" + VAE], "node_packages": []}}}
        path = self.tmp / "model-sources.json"
        path.write_text(json.dumps(sources), encoding="utf-8")
        for patch in (mock.patch.object(self.api, "_MODEL_SOURCES_PATH", path),
                      mock.patch.object(self.api, "_model_hash_cache_path", return_value=self.tmp / "hashes.json"),
                      mock.patch.object(self.api, "_model_catalog_client", lambda: None),
                      # never Hermes' real image provider: importing it prepends Hermes' root to sys.path, and spawned
                      # children of later tests (test_project_store) then resolve ``tests`` to Hermes' own package
                      mock.patch.object(self.api._model_catalog_module, "_subscription_state",
                                        lambda: {"connected": False, "reason": "Not connected"})):
            patch.start()
            self.addCleanup(patch.stop)
        saved_path = list(sys.path)
        self.addCleanup(lambda: sys.path.__setitem__(slice(None), saved_path))
        env = {k: v for k, v in os.environ.items() if k not in {"FILM_SUITE_COMFY_ROOT", "FILM_SUITE_COMFY_MODELS"}}
        patch = mock.patch.dict(os.environ, env, clear=True)
        patch.start()
        self.addCleanup(patch.stop)

    def _catalog_vae_present(self) -> bool:
        response = _call(self.api, "POST", "/models/catalog", json={"check_classes": False})
        self.assertEqual(response.status_code, 200, response.text)
        turbo = response.json()["families"][0]["variants"][0]
        return {f["name"]: f["present"] for f in turbo["files"]["vae"]}[VAE]

    def _missing_vae(self) -> list:
        response = _call(self.api, "GET", "/models/missing", params={"workflow": "wf-root-v1"})
        self.assertEqual(response.status_code, 200, response.text)
        return [(r["name"], r["state"]) for r in response.json()["workflows"]["wf-root-v1"]["missing"]]

    def test_setting_the_variable_changes_catalog_and_missing_together(self) -> None:
        with mock.patch.dict(os.environ, {"FILM_SUITE_COMFY_ROOT": str(self.comfy)}):
            self.assertTrue(self._catalog_vae_present())
            self.assertEqual(self._missing_vae(), [])
        empty = self.tmp / "EmptyComfy"
        empty.mkdir()
        with mock.patch.dict(os.environ, {"FILM_SUITE_COMFY_ROOT": str(empty)}):
            self.assertFalse(self._catalog_vae_present())
            self.assertEqual(self._missing_vae(), [(VAE, "absent")])

    def test_same_default_for_both_readers(self) -> None:
        mc = self.api._model_catalog_module
        home = self.tmp / "home"
        with mock.patch.object(Path, "home", classmethod(lambda cls: home)):
            want = home / "Documents" / "ComfyUI-Easy-Install" / "ComfyUI"
            self.assertEqual(mc.comfy_root(), want)
            self.assertEqual(self.api._models_root(), want / "models")
            self.assertEqual(mc.model_roots()["vae"][0], want / "models" / "vae")
        with mock.patch.dict(os.environ, {"FILM_SUITE_COMFY_ROOT": str(self.comfy)}):
            self.assertEqual(mc.model_roots()["vae"][0], self.comfy / "models" / "vae")
            self.assertEqual(self.api._models_root(), self.comfy / "models")

    def test_no_other_hard_coded_root(self) -> None:
        tracked = subprocess.run(["git", "-C", str(ROOT), "ls-files", "--cached", "--others", "--exclude-standard", "backend", "scripts"], capture_output=True, text=True,
                                 check=True).stdout.split()
        found = [p for p in tracked if p.endswith(".py") and "/tests/" not in p
                 and "ComfyUI-Easy-Install" in (ROOT / p).read_text(encoding="utf-8", errors="replace")]
        self.assertEqual(found, ["backend/film-suite/dashboard/generation/comfy_root.py"])
        reads = re.compile(r"""environ(?:\.get\(|\[)\s*["']FILM_SUITE_COMFY_ROOT|getenv\(\s*["']FILM_SUITE_COMFY_ROOT|ENV\)""")
        readers = [p for p in tracked if p.endswith(".py") and "/tests/" not in p
                   and reads.search((ROOT / p).read_text(encoding="utf-8", errors="replace"))]
        self.assertEqual(readers, ["backend/film-suite/dashboard/generation/comfy_root.py"])  # the one place that reads it


class OtherReadersTests(unittest.TestCase):
    def test_scene_engine_request_and_render_spec_follow_the_variable(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            code = ("import importlib.util, json, sys\n"
                    "from pathlib import Path\n"
                    f"d = Path({str(DASH)!r})\n"
                    "s = importlib.util.spec_from_file_location('se', d / 'scene_core' / 'scene_engine.py')\n"
                    "m = importlib.util.module_from_spec(s); s.loader.exec_module(m)\n"
                    "k = importlib.util.spec_from_file_location('ks', d / 'generation' / 'krea2_render_spec.py')\n"
                    "km = importlib.util.module_from_spec(k); k.loader.exec_module(km)\n"
                    "print(json.dumps([str(m.comfy_root('C:/recorded')), str(km.MODEL_ROOT)]))\n")
            env = {**os.environ, "FILM_SUITE_COMFY_ROOT": tmp}
            out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, env=env, timeout=120)
            self.assertEqual(out.returncode, 0, out.stderr[-2000:])
            scene, models = json.loads(out.stdout.strip().splitlines()[-1])
            self.assertEqual(Path(scene), Path(tmp))
            self.assertEqual(Path(models), Path(tmp) / "models")
            env.pop("FILM_SUITE_COMFY_ROOT")
            out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, env=env, timeout=120)
            self.assertEqual(out.returncode, 0, out.stderr[-2000:])
            scene, _models = json.loads(out.stdout.strip().splitlines()[-1])
            self.assertEqual(Path(scene), Path("C:/recorded"))  # unset: the root recorded at install time


if __name__ == "__main__":
    unittest.main()
