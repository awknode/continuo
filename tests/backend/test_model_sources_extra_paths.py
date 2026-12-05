"""lane w6-link item 5: GET /models/missing honours ComfyUI's extra_model_paths.yaml.

The ComfyUI root the Suite uses (FILM_SUITE_COMFY_ROOT, else the parent of FILM_SUITE_COMFY_MODELS, else the
model catalog's ComfyUI root) may list more model folders in extra_model_paths.yaml: every section's
base_path and every folder list, one line or a multi-line "|" block. The main models/ folder stays first;
a file is found in the first folder that has it.
"""
from __future__ import annotations

import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from tests.backend.helpers import load_repository_plugin_api
from tests.backend.test_model_sources import _post_get

_YAML = """# two bases, multi-line lists (the shape ComfyUI's example and this machine use)
external_models:
    base_path: {big}
    checkpoints: models/checkpoints
    text_encoders: |
        models/text_encoders
        models/clip
    diffusion_models: |
        models/diffusion_models
        models/unet
    vae: models/vae

old_portable:
    base_path: {old}
    is_default: false
    loras: models/loras
    text_encoders: |
        models/text_encoders
        models/clip
"""


class ExtraModelPathsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.api = load_repository_plugin_api()

    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.comfy, big, old = root / "ComfyUI", root / "big files", root / "old"
        files = {
            self.comfy / "models" / "vae" / "main.safetensors": b"main vae",
            big / "models" / "unet" / "unet-only.safetensors": b"unet weights",
            old / "models" / "clip" / "enc.safetensors": b"encoder",
            old / "models" / "loras" / "style.safetensors": b"lora",
            # The same name in main and in an extra base: main is first (its bytes are the right ones).
            self.comfy / "models" / "vae" / "both.safetensors": b"right",
            big / "models" / "vae" / "both.safetensors": b"wrong bytes",
        }
        for path, data in files.items():
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
        (self.comfy / "extra_model_paths.yaml").write_text(_YAML.format(big=big, old=old), encoding="utf-8")

        def entry(folder, name, data):
            return {"name": name, "folder": folder, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest(),
                    "url": "https://huggingface.co/o/r/resolve/" + "a" * 40 + "/" + name, "license": "apache-2.0", "gated": False}
        models = {
            "vae/main.safetensors": entry("vae", "main.safetensors", b"main vae"),
            "diffusion_models/unet-only.safetensors": entry("diffusion_models", "unet-only.safetensors", b"unet weights"),
            "text_encoders/enc.safetensors": entry("text_encoders", "enc.safetensors", b"encoder"),
            "loras/style.safetensors": entry("loras", "style.safetensors", b"lora"),
            "vae/both.safetensors": entry("vae", "both.safetensors", b"right"),
            "vae/nowhere.safetensors": entry("vae", "nowhere.safetensors", b"x"),
        }
        sources = {"schema": "studio.model-sources/1", "models": models,
                   "workflows": {"wf-x-v1": {"models": sorted(models), "node_packages": []}}}
        path = root / "model-sources.json"
        path.write_text(json.dumps(sources), encoding="utf-8")
        for patch in (mock.patch.object(self.api, "_MODEL_SOURCES_PATH", path),
                      mock.patch.object(self.api, "_model_hash_cache_path", return_value=root / "hashes.json"),
                      mock.patch.dict("os.environ", {"FILM_SUITE_COMFY_ROOT": str(self.comfy)})):
            patch.start()
            self.addCleanup(patch.stop)

    def test_every_base_and_multi_line_list_is_read_main_first(self) -> None:
        response = _post_get(self.api, "/models/missing", {"workflow": "wf-x-v1"})
        self.assertEqual(response.status_code, 200, response.text)
        rows = response.json()["workflows"]["wf-x-v1"]["missing"]
        # unet (2nd line of a | block, 1st base), clip (2nd line, 2nd base), loras (2nd base) are found;
        # both.safetensors is the main folder's (right bytes), only nowhere.safetensors is absent.
        self.assertEqual([(r["name"], r["state"]) for r in rows], [("nowhere.safetensors", "absent")])

    def test_roots_list_main_first_then_each_base_in_order(self) -> None:
        roots = self.api._model_folder_roots(self.comfy / "models", "text_encoders")
        names = [str(p).replace("\\", "/").split("/", 0)[0] for p in roots]
        self.assertEqual(roots[0], self.comfy / "models" / "text_encoders")
        self.assertIn(self.comfy / "models" / "clip", roots)
        tail = [p.as_posix().split(Path(self.comfy).parent.as_posix() + "/")[1] for p in roots[2:]]
        self.assertEqual(tail, ["big files/models/text_encoders", "big files/models/clip", "old/models/text_encoders", "old/models/clip"], names)

    def test_no_or_broken_yaml_keeps_the_main_folder_only(self) -> None:
        (self.comfy / "extra_model_paths.yaml").write_text("::: not yaml [", encoding="utf-8")
        rows = _post_get(self.api, "/models/missing", {"workflow": "wf-x-v1"}).json()["workflows"]["wf-x-v1"]["missing"]
        self.assertEqual(sorted(r["name"] for r in rows), ["enc.safetensors", "nowhere.safetensors", "style.safetensors", "unet-only.safetensors"])
        (self.comfy / "extra_model_paths.yaml").unlink()
        rows = _post_get(self.api, "/models/missing", {"workflow": "wf-x-v1"}).json()["workflows"]["wf-x-v1"]["missing"]
        self.assertEqual(len(rows), 4)


if __name__ == "__main__":
    unittest.main()
