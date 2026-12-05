"""w27-catalog item 3: on a fresh install (the published tree) the LoRA browser lists the user's own LoRAs only.

Maintainer decision. The tree's ``/projects/image-producer/loras``
answers from ComfyUI's ``object_info`` (LoraLoader / LoraLoaderModelOnly ``lora_name``) and the files under the
user's ``models/loras`` (FILM_SUITE_COMFY_ROOT); the published builder catalog adds no row. A picked user LoRA is
admitted for submit and passes the render-spec contract; a LoRA the user does not have (one of the artist's) is
neither listed nor admitted. The engine is faked in-process (never the live ComfyUI at 127.0.0.1:8188).
"""
from __future__ import annotations

import json
import os
import struct
import subprocess
import sys
from pathlib import Path

from tests.backend.helpers import hermes_agent_root

import pytest

ROOT = Path(__file__).resolve().parents[2]
HERMES = hermes_agent_root()  # HERMES_AGENT_ROOT, else <LOCALAPPDATA>/hermes/hermes-agent (tests/backend/helpers.py)
USER_LORAS = ("my_ink_style.safetensors", "people/portrait_light_v3.safetensors")
ARTIST_LORA = "krea2/krea2-style-c.safetensors"  # in the dev repo's builder catalog; the sandbox user does not have it


def _safetensors(meta: dict[str, str]) -> bytes:
    header = json.dumps({"__metadata__": meta, "w": {"dtype": "F32", "shape": [1], "data_offsets": [0, 4]}}).encode()
    return struct.pack("<Q", len(header)) + header + b"\0\0\0\0"


@pytest.fixture(scope="module")
def tree(tmp_path_factory):
    out = tmp_path_factory.mktemp("w27loras") / "catalog"
    env = {**os.environ, "PYTHONDONTWRITEBYTECODE": "1", "HERMES_AGENT_ROOT": str(HERMES)}
    run = subprocess.run([sys.executable, str(ROOT / "scripts" / "build-catalog.py"), "--out", str(out), "--no-private-list"],
                         capture_output=True, text=True, encoding="utf-8", errors="replace", env=env, timeout=900)
    assert run.returncode == 0, run.stdout[-2000:] + run.stderr[-4000:]
    return out


_PROBE = r"""
import asyncio, importlib.util, json, sys
from pathlib import Path
tree, hermes, user_loras, artist = Path(sys.argv[1]), sys.argv[2], json.loads(sys.argv[3]), sys.argv[4]
sys.path.insert(0, hermes)
spec = importlib.util.spec_from_file_location("film_suite_tree_plugin_api", tree / "dashboard" / "plugin_api.py")
api = importlib.util.module_from_spec(spec); sys.modules[spec.name] = api; spec.loader.exec_module(api)
calls = []
async def object_info(self, class_type):  # the fake engine: lists exactly the user's files, Windows separators
    calls.append(class_type)
    listed = [n.replace("/", "\\") for n in user_loras]
    return {class_type: {"input": {"required": {"lora_name": [listed]}}}}
api._comfy_client_module.ComfyUIClient.object_info = object_info
import httpx
from fastapi import FastAPI
app = FastAPI(); app.include_router(api.router)
async def main():
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
        body = (await client.post("/projects/image-producer/loras", json={"schema": "studio.image-producer-operation/1", "kind": "image_producer_loras"})).json()
    from importlib import import_module
    rs = import_module(api._image_contract_module().__package__ + ".krea2_render_spec")
    good = rs.default_spec_v2(1, 1024, 1024)
    admit = {}
    for name in (user_loras[1], artist):
        refused = await api._image_lora_admit({**good, "loras": [{"file": name, "strength": 0.8}]})
        admit[name] = None if refused is None else refused.status_code
    contract = [item["file"] for item in rs.validate_spec({**good, "loras": [{"file": user_loras[1], "strength": 0.8}]}, check_files=False)["loras"]]
    return {"state": body["state"], "rows": body["loras"], "admit": admit, "contract": contract,
            "catalog_lora_files": sorted(rs.catalog_lora_files()), "calls": calls}
print("PROBE " + json.dumps(asyncio.run(main())))
"""


def test_tree_lora_browser_lists_only_the_users_comfyui_loras(tree, tmp_path):
    comfy = tmp_path / "ComfyUI"
    for name in USER_LORAS:
        path = comfy / "models" / "loras" / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(_safetensors({"modelspec.trigger_phrase": "inkwash" if "ink" in name else "soft key light"}))
    env = {**os.environ, "PYTHONDONTWRITEBYTECODE": "1", "HERMES_HOME": str(tmp_path / "home"),
           "LOCALAPPDATA": str(tmp_path / "lad"), "FILM_SUITE_COMFY_ROOT": str(comfy)}
    run = subprocess.run([sys.executable, "-c", _PROBE, str(tree), str(HERMES), json.dumps(list(USER_LORAS)), ARTIST_LORA],
                         capture_output=True, text=True, encoding="utf-8", errors="replace", env=env, timeout=300, cwd=str(tmp_path))
    line = next((l for l in run.stdout.splitlines() if l.startswith("PROBE ")), None)
    assert line, run.stdout[-2000:] + run.stderr[-4000:]
    result = json.loads(line[6:])
    assert result["state"] == "ready" and "LoraLoader" in result["calls"]
    rows = {row["name"]: row for row in result["rows"]}
    assert sorted(rows) == sorted(USER_LORAS), sorted(rows)  # nothing the user does not have
    for row in rows.values():
        assert row["installed"] is True and row["known"] is False and "key" not in row and "catalog_thumb" not in row
    assert rows["my_ink_style.safetensors"]["triggers"] == ["inkwash"]
    assert rows["people/portrait_light_v3.safetensors"]["folder"] == "people"
    assert result["catalog_lora_files"] == []
    assert result["admit"] == {USER_LORAS[1]: None, ARTIST_LORA: 422}  # the user's own LoRA applies; the artist's is unknown here
    assert result["contract"] == [USER_LORAS[1]]
