"""Lane w41-folders item 1: the ComfyUI folder and the models folder are declared plugin settings.

Order for each: the variable (FILM_SUITE_COMFY_ROOT / FILM_SUITE_COMFY_MODELS, the override), else the setting
``plugins.entries.film-suite.settings.comfy_root`` / ``comfy_models``, else today's behaviour (the root recorded at
install, then ``default_comfy_root()``; no extra models folder). A saved folder that is not text, relative, a network
path or missing is a stated fact, never another folder. A saved change reaches the next call without a restart. Every
test runs on its own temporary Hermes home and writes with Hermes' own writer (``save_plugin_setting``).
"""
from __future__ import annotations

import asyncio
import importlib.util
import json
import os
from pathlib import Path
from unittest import mock

import httpx
import pytest
import yaml
from fastapi import FastAPI

from tests.backend.helpers import add_hermes_agent_to_sys_path, load_repository_plugin_api

ROOT = Path(__file__).resolve().parents[2]
GEN = ROOT / "backend" / "film-suite" / "dashboard" / "generation"
VAE = "qwen_image_vae.safetensors"


def _load(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture()
def home(tmp_path, monkeypatch):
    """A temporary Hermes home of this test only; both variables unset."""
    add_hermes_agent_to_sys_path()
    target = tmp_path / "hermes-home"
    target.mkdir()
    monkeypatch.setenv("HERMES_HOME", str(target))
    monkeypatch.setenv("FILM_SUITE_COMFY_NO_PROBE", "settings")  # this test's own home: the setting may be read
    for name in ("FILM_SUITE_COMFY_ROOT", "FILM_SUITE_COMFY_MODELS", "FILM_SUITE_COMFY_URL"):
        monkeypatch.delenv(name, raising=False)
    return target


@pytest.fixture()
def cr(home):
    return _load("w41_folders_comfy_root", GEN / "comfy_root.py")


def _save(key: str, value) -> None:
    from hermes_cli.plugins_state import save_plugin_setting
    save_plugin_setting("film-suite", (key,), value)


def _comfy(base: Path, name: str) -> Path:
    path = base / name
    (path / "models" / "vae").mkdir(parents=True)
    return path


def test_the_manifest_declares_both_folders_after_the_address():
    schema = yaml.safe_load((ROOT / "backend" / "film-suite" / "plugin.yaml").read_text(encoding="utf-8"))["config_schema"]
    assert list(schema) == ["comfy_url", "comfy_root", "comfy_models", "unload_after_minutes"]  # w47-q2: the minutes after them
    for key, variable in (("comfy_root", "FILM_SUITE_COMFY_ROOT"), ("comfy_models", "FILM_SUITE_COMFY_MODELS")):
        assert schema[key]["type"] == "str" and schema[key]["default"] == ""
    # Changed by the owner (artist: the form explained everything two and three times): Hermes renders each
    # description as UI text under its field, so it is one short fact and never names an environment variable.
    assert {key: schema[key]["description"] for key in schema} == {
        "comfy_url": "http://host:port. Another machine receives your prompts and pictures.",
        "comfy_root": "Where ComfyUI is installed.",
        "comfy_models": "Models outside the ComfyUI folder.",
        "unload_after_minutes": "Minutes after Continuo's last job; 0 = never. Your own ComfyUI work keeps its models while you work.",
    }
    assert not any("FILM_SUITE" in schema[key]["description"] or "Empty" in schema[key]["description"] for key in schema)
    assert schema["comfy_root"]["label"] == "ComfyUI folder" and schema["comfy_models"]["label"] == "Models folder"


def test_setting_set_and_variable_unset_is_the_folder(cr, home, tmp_path):
    comfy, models = _comfy(tmp_path, "Comfy"), tmp_path / "Models"
    models.mkdir()
    _save("comfy_root", str(comfy))
    _save("comfy_models", str(models))
    assert cr.comfy_root() == comfy and cr.comfy_root("C:/recorded") == comfy  # the setting comes before the record
    assert cr.comfy_models() == models
    assert cr.folder_source("comfy_root") == "setting" and cr.folder_source("comfy_models") == "setting"


def test_the_variable_wins_over_the_setting(cr, home, tmp_path, monkeypatch):
    _save("comfy_root", str(_comfy(tmp_path, "Saved")))
    (tmp_path / "SavedModels").mkdir()
    _save("comfy_models", str(tmp_path / "SavedModels"))
    monkeypatch.setenv("FILM_SUITE_COMFY_ROOT", str(tmp_path / "Env"))
    monkeypatch.setenv("FILM_SUITE_COMFY_MODELS", str(tmp_path / "EnvModels"))
    assert cr.comfy_root() == tmp_path / "Env" and cr.comfy_models() == tmp_path / "EnvModels"
    assert cr.folder_source("comfy_root") == "variable" and cr.folder_source("comfy_models") == "variable"


@pytest.mark.parametrize("key", ["comfy_root", "comfy_models"])
@pytest.mark.parametrize("bad,fact", [
    ("relative/ComfyUI", "is not an absolute path"),
    ("MISSING", "names a folder that does not exist"),
    ("\\\\server\\share\\ComfyUI", "is a network (UNC) or device path"),
    ("//server/share/ComfyUI", "is a network (UNC) or device path"),
    (42, "is not text"),
    (["C:/x"], "is not text"),
])
def test_an_unusable_setting_is_a_fact_never_another_folder(cr, home, tmp_path, key, bad, fact):
    if bad == "MISSING":
        bad = str(tmp_path / "gone")
    _save(key, bad)
    label = {"comfy_root": "ComfyUI folder", "comfy_models": "models folder"}[key]
    reader = cr.comfy_root if key == "comfy_root" else cr.comfy_models
    probed = []
    real = Path.is_dir

    def watch(self):
        probed.append(str(self))
        return real(self)
    with mock.patch.object(Path, "is_dir", watch):
        with pytest.raises(cr.FolderSettingError) as raised:
            reader()
    assert str(raised.value) == f"The {label} setting {fact}" and raised.value.setting_key == key
    if "network" in fact:
        assert [p for p in probed if "server" in p] == []  # refused on its text: the host is never contacted


def test_a_change_takes_effect_without_a_restart(home, tmp_path):
    """One loaded plugin: the catalog, /models/missing and the Krea spec's models folder follow each save."""
    api = load_repository_plugin_api()
    first, second = _comfy(tmp_path, "First"), _comfy(tmp_path, "Second")
    mc = api._model_catalog_module
    krea = _load("w41_folders_krea_spec", GEN / "krea2_render_spec.py")
    _save("comfy_root", str(first))
    assert mc.comfy_root() == first and api._models_root() == first / "models"
    assert mc.model_roots()["vae"][0] == first / "models" / "vae" and krea.MODEL_ROOT == first / "models"
    assert krea.models_folder() == first / "models"
    _save("comfy_root", str(second))
    assert mc.comfy_root() == second and api._models_root() == second / "models"
    assert mc.model_roots()["vae"][0] == second / "models" / "vae" and krea.MODEL_ROOT == second / "models"
    other = tmp_path / "OtherModels"
    other.mkdir()
    _save("comfy_models", str(other))
    assert api._models_root() == other
    (other / "vae").mkdir()
    (other / "vae" / VAE).write_bytes(b"x")
    assert mc.model_file_bytes("vae", VAE, 16) == b"x"  # the models folder is read before the ComfyUI folder's own
    _save("comfy_models", "")
    _save("comfy_root", "")
    assert api._models_root() == mc.comfy_root() / "models" and mc.model_file_bytes("vae", VAE, 16) is None


def test_a_test_attribute_on_the_krea_spec_still_decides(home, tmp_path):
    krea = _load("w41_folders_krea_spec2", GEN / "krea2_render_spec.py")
    with mock.patch.object(krea, "MODEL_ROOT", tmp_path / "pinned"):
        assert krea.models_folder() == tmp_path / "pinned" and krea.MODEL_ROOT == tmp_path / "pinned"
    _save("comfy_root", str(_comfy(tmp_path, "After")))
    assert krea.MODEL_ROOT == tmp_path / "After" / "models"  # the patch is gone: dynamic again


def test_nothing_set_is_todays_behaviour_on_windows(cr, home, tmp_path):
    proxy = mock.Mock(wraps=os)
    proxy.name = "nt"
    proxy.environ = {}
    fake_home = tmp_path / "user"
    with mock.patch.multiple(cr, os=proxy), mock.patch.object(Path, "home", classmethod(lambda cls: fake_home)):
        want = fake_home / "Documents" / "ComfyUI-Easy-Install" / "ComfyUI"
        assert cr.comfy_root() == want and cr.comfy_root("C:/recorded") == Path("C:/recorded")
        assert cr.comfy_models() is None
        assert cr.folder_source("comfy_root") is None and cr.folder_source("comfy_models") is None


def test_the_test_session_never_reads_the_artists_settings(cr, home, tmp_path, monkeypatch):
    _save("comfy_root", str(_comfy(tmp_path, "Saved")))
    monkeypatch.setenv("FILM_SUITE_COMFY_NO_PROBE", "1")  # the session's guard: no setting at all
    assert cr.comfy_root("C:/recorded") == Path("C:/recorded") and cr.comfy_models() is None


def _call(api, method, path, **kw):
    app = FastAPI()
    app.include_router(api.router)

    async def run():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t") as client:
            return await client.request(method, path, **kw)
    return asyncio.run(run())


def test_the_model_routes_state_an_unusable_folder(home, tmp_path):
    api = load_repository_plugin_api()
    _save("comfy_root", str(tmp_path / "gone"))
    with mock.patch.object(api, "_model_catalog_client", lambda: None):
        response = _call(api, "GET", "/models/missing")
        assert response.status_code == 409, response.text
        assert response.json()["error"] == {"code": "comfy_folder_invalid",
                                            "message": "The ComfyUI folder setting names a folder that does not exist"}
        response = _call(api, "POST", "/models/catalog", json={"check_classes": False})
        assert response.status_code == 409 and response.json()["error"]["code"] == "comfy_folder_invalid", response.text


# Lane w46-eg G-a (FRM-047): the models row lists every folder ComfyUI reads models from, by one rule
# (model_catalog.model_roots: <root>/models, then extra_model_paths.yaml), the saved models folder first.
def _kinds_of(folders, path):
    return next(f["kinds"] for f in folders if f["path"] == str(path))


def test_the_models_row_lists_every_folder_comfyui_reads(cr, home, tmp_path):
    comfy = _comfy(tmp_path, "Comfy")
    (comfy / "extra_model_paths.yaml").write_text(
        "big:\n    base_path: " + str(tmp_path / "Big").replace("\\", "/") + "\n"
        "    diffusion_models: |\n        models/diffusion_models\n        models/unet\n    loras: models/loras\n"
        "old:\n    base_path: " + str(tmp_path / "Old").replace("\\", "/") + "\n    vae: models/vae\n    checkpoints: models/checkpoints\n",
        encoding="utf-8")
    _save("comfy_root", str(comfy))
    field = cr.describe("comfy_models")
    paths = [f["path"] for f in field["folders"]]
    assert paths == [str(comfy / "models"), str(tmp_path / "Big" / "models"), str(tmp_path / "Old" / "models")], paths
    assert _kinds_of(field["folders"], tmp_path / "Big" / "models") == ["diffusion_models", "loras"]
    assert _kinds_of(field["folders"], tmp_path / "Old" / "models") == ["vae"]  # checkpoints is no kind the Suite reads
    assert "vae" in _kinds_of(field["folders"], comfy / "models")
    # A saved models folder elsewhere comes first, as model_file_bytes reads it.
    elsewhere = tmp_path / "Weights"
    (elsewhere / "loras").mkdir(parents=True)
    _save("comfy_models", str(elsewhere))
    folders = cr.describe("comfy_models")["folders"]
    assert folders[0]["path"] == str(elsewhere) and "loras" in folders[0]["kinds"]
    assert [f["path"] for f in folders][1:] == paths
    assert "folders" not in cr.describe("comfy_root")  # the ComfyUI row is one folder


def test_an_unreadable_extra_paths_file_lists_the_defaults_only(cr, home, tmp_path):
    comfy = _comfy(tmp_path, "Comfy")
    (comfy / "extra_model_paths.yaml").write_text("big: [unclosed\n", encoding="utf-8")
    _save("comfy_root", str(comfy))
    assert [f["path"] for f in cr.describe("comfy_models")["folders"]] == [str(comfy / "models")]
    _save("comfy_root", str(tmp_path / "gone"))
    field = cr.describe("comfy_models")
    assert field["folders"] == [] and field["reason"] == "The ComfyUI folder setting names a folder that does not exist"


def test_the_agent_reads_the_folder_list_and_the_tool_says_so(home, tmp_path):
    api = load_repository_plugin_api()
    tools = _load("w46_eg_agent_tools", ROOT / "backend" / "film-suite" / "agent_tools.py")
    comfy = _comfy(tmp_path, "Comfy")
    _save("comfy_root", str(comfy))
    result = json.loads(asyncio.run(tools.handlers_for(api)["continuo_settings_read"]({})))
    folders = result["data"]["settings"]["comfy_models"]["folders"]
    assert folders[0]["path"] == str(comfy / "models") and "vae" in folders[0]["kinds"], folders
    text = (ROOT / "backend" / "film-suite" / "agent_tools.py").read_text(encoding="utf-8")
    read = next(line for line in text.splitlines() if '"continuo_settings_read"' in line)
    assert "settings.comfy_models.folders" in read and "extra_model_paths.yaml" in read
