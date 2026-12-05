"""Lane w41-folders item 2: the two folders take the address's read and write path (GET/PUT /settings).

GET /settings reports comfy_root and comfy_models like comfy_url (saved value, variable set and its value, source,
the folder in use, whether it exists and looks like one, the fact). PUT /settings writes them through the same door
(ctx.set_config). The agent may read both and may write neither (403 settings_folder_artist). A write while the
variable is set is refused settings_overridden, like the address. Every test runs on its own temporary Hermes home.
"""
from __future__ import annotations

import asyncio
import importlib.util
import json
import sys
import types

import httpx
import pytest
import yaml
from fastapi import FastAPI

from tests.backend.helpers import load_repository_plugin_api, repository_root


@pytest.fixture()
def home(tmp_path, monkeypatch):
    target = tmp_path / "hermes-home"
    target.mkdir()
    monkeypatch.setenv("HERMES_HOME", str(target))
    monkeypatch.setenv("FILM_SUITE_COMFY_NO_PROBE", "settings")  # this test's own home: the setting may be read
    for name in ("FILM_SUITE_COMFY_URL", "FILM_SUITE_COMFY_ROOT", "FILM_SUITE_COMFY_MODELS"):
        monkeypatch.delenv(name, raising=False)
    return target


@pytest.fixture(autouse=True)
def settings_door(monkeypatch):
    """The door register() leaves (ctx.set_config); here PluginContext.set_config's own body on Hermes' writer."""
    load_repository_plugin_api  # noqa: B018 - Hermes on sys.path through the helper below
    from tests.backend.helpers import add_hermes_agent_to_sys_path
    add_hermes_agent_to_sys_path()
    from hermes_cli.plugins_state import _plugin_relative_segments, save_plugin_setting
    door = types.ModuleType("film_suite_settings_door")
    door.set_config = lambda key, value: save_plugin_setting("film-suite", _plugin_relative_segments(key), value)
    monkeypatch.setitem(sys.modules, "film_suite_settings_door", door)
    return door


@pytest.fixture()
def api(home):
    module = load_repository_plugin_api()
    endpoint = module._comfy_endpoint_module
    saved = endpoint._STATE.candidates
    endpoint._STATE.candidates = ("http://127.0.0.1:9",)
    endpoint.forget()
    yield module
    endpoint._STATE.candidates = saved
    endpoint.forget()


def _page(api, method, path, body=None):
    app = FastAPI()
    app.include_router(api.router)

    async def go():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://127.0.0.1") as client:
            return await client.request(method, path, json=body)
    response = asyncio.run(go())
    return response.status_code, response.json()


def _agent(api, name, args=None):
    spec = importlib.util.spec_from_file_location("w41_folders_agent_tools", repository_root() / "backend" / "film-suite" / "agent_tools.py")
    tools = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(tools)
    return json.loads(asyncio.run(tools.handlers_for(api)[name](args or {})))


def _saved(home, key):
    data = yaml.safe_load((home / "config.yaml").read_text(encoding="utf-8")) or {}
    return data["plugins"]["entries"]["film-suite"]["settings"].get(key)


def _comfy(tmp_path, name="ComfyUI"):
    path = tmp_path / name
    (path / "models" / "loras").mkdir(parents=True)
    return path


def test_read_with_nothing_set_is_the_default(api, home, tmp_path, monkeypatch):
    from pathlib import Path
    monkeypatch.setattr(Path, "home", classmethod(lambda cls: tmp_path / "user"))
    _status, data = _page(api, "GET", "/settings")
    root, models = data["settings"]["comfy_root"], data["settings"]["comfy_models"]
    want = tmp_path / "user" / "Documents" / "ComfyUI-Easy-Install" / "ComfyUI"
    assert root == {"key": "comfy_root", "value": "", "variable": "FILM_SUITE_COMFY_ROOT", "variable_set": False,
                    "variable_value": None, "source": "default", "folder": str(want), "exists": False,
                    "looks_like": False, "reason": f"No folder at {want}"}
    assert models["source"] == "default" and models["folder"] == str(want / "models") and models["variable"] == "FILM_SUITE_COMFY_MODELS"
    assert "comfy_url" in data["settings"]  # the address row is unchanged


def test_page_writes_both_through_hermes_writer(api, home, tmp_path):
    comfy, models = _comfy(tmp_path), tmp_path / "Models"
    (models / "checkpoints").mkdir(parents=True)
    status, data = _page(api, "PUT", "/settings", {"comfy_root": str(comfy), "comfy_models": str(models)})
    assert status == 200, data
    assert set(data["written"]) == {"comfy_root", "comfy_models"}
    assert _saved(home, "comfy_root") == str(comfy) and _saved(home, "comfy_models") == str(models)
    root, mod = data["settings"]["comfy_root"], data["settings"]["comfy_models"]
    assert (root["source"], root["folder"], root["exists"], root["looks_like"], root["reason"]) == ("setting", str(comfy), True, True, None)
    assert (mod["source"], mod["folder"], mod["exists"], mod["looks_like"], mod["reason"]) == ("setting", str(models), True, True, None)
    status, data = _page(api, "PUT", "/settings", {"comfy_models": ""})
    assert status == 200 and _saved(home, "comfy_models") == ""
    assert data["settings"]["comfy_models"]["source"] == "default" and data["settings"]["comfy_models"]["folder"] == str(comfy / "models")


def test_a_folder_that_does_not_look_like_one_is_said(api, home, tmp_path):
    plain = tmp_path / "Plain"
    plain.mkdir()
    _status, data = _page(api, "PUT", "/settings", {"comfy_root": str(plain), "comfy_models": str(plain)})
    assert data["settings"]["comfy_root"]["reason"] == "The ComfyUI folder holds no models folder"
    assert data["settings"]["comfy_models"]["looks_like"] is False and data["settings"]["comfy_models"]["exists"] is True
    assert data["settings"]["comfy_models"]["reason"].startswith("The models folder holds none of ComfyUI's model folders")


@pytest.mark.parametrize("key,label", [("comfy_root", "ComfyUI folder"), ("comfy_models", "models folder")])
@pytest.mark.parametrize("bad,fact", [("relative/x", "is not an absolute path"), ("MISSING", "names a folder that does not exist"),
                                      ("\\\\server\\share\\x", "is a network (UNC) or device path")])
def test_each_refusal_is_a_fact_and_nothing_is_written(api, home, tmp_path, key, label, bad, fact):
    if bad == "MISSING":
        bad = str(tmp_path / "gone")
    status, data = _page(api, "PUT", "/settings", {key: bad})
    assert status == 422 and data["error"] == {"code": "settings_invalid", "message": f"The {label} setting {fact}"}
    assert not (home / "config.yaml").exists() or key not in (home / "config.yaml").read_text(encoding="utf-8")


@pytest.mark.parametrize("key,variable", [("comfy_root", "FILM_SUITE_COMFY_ROOT"), ("comfy_models", "FILM_SUITE_COMFY_MODELS")])
def test_the_variable_overrides_and_a_write_is_refused(api, home, tmp_path, monkeypatch, key, variable):
    comfy = _comfy(tmp_path)
    monkeypatch.setenv(variable, str(comfy))
    _status, data = _page(api, "GET", "/settings")
    field = data["settings"][key]
    assert field["variable_set"] is True and field["variable_value"] == str(comfy) and field["source"] == "variable"
    status, data = _page(api, "PUT", "/settings", {key: str(comfy)})
    assert status == 409 and data["error"] == {"code": "settings_overridden", "message": f"{variable} is set and overrides this setting"}


def test_an_unusable_saved_folder_reads_as_its_fact(api, home, tmp_path, settings_door):
    settings_door.set_config("comfy_root", str(tmp_path / "gone"))
    _status, data = _page(api, "GET", "/settings")
    root, models = data["settings"]["comfy_root"], data["settings"]["comfy_models"]
    assert root["source"] == "setting" and root["reason"] == "The ComfyUI folder setting names a folder that does not exist"
    assert models["folder"] is None and models["reason"] == root["reason"]  # its default sits in that folder


def test_the_agent_reads_both_and_writes_neither(api, home, tmp_path):
    comfy = _comfy(tmp_path)
    _page(api, "PUT", "/settings", {"comfy_root": str(comfy)})
    result = _agent(api, "continuo_settings_read")
    assert result["ok"] is True and result["data"]["settings"]["comfy_root"]["folder"] == str(comfy)
    for key in ("comfy_root", "comfy_models"):
        for value in (str(comfy), ""):
            result = _agent(api, "continuo_settings_write", {key: value})
            assert result["ok"] is False, result
            text = json.dumps(result)
            assert "settings_folder_artist" in text and "A folder is the artist's own setting" in text
    assert _saved(home, "comfy_root") == str(comfy) and _saved(home, "comfy_models") is None


def test_the_tool_descriptions_say_so():
    text = (repository_root() / "backend" / "film-suite" / "agent_tools.py").read_text(encoding="utf-8")
    write = next(line for line in text.splitlines() if '"continuo_settings_write"' in line)
    read = next(line for line in text.splitlines() if '"continuo_settings_read"' in line)
    assert "never yours to set" in write and "settings_folder_artist" in write and "comfy_root" in write
    assert "comfy_root" in read and "comfy_models" in read and "FILM_SUITE_COMFY_ROOT" in read
