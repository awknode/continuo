"""Scene routes + agent tools (lane w6-scene item 3): POST /scene/analyse, POST|GET /scene/map, studio.scene-map/1.

A fake engine (same JSON protocol, no torch) is installed into a temp FILM_SUITE_SCENE_ENGINE_DIR. Agent result =
route result: everything goes through continuo_scene_analyse / continuo_scene_read. Without an engine the map
says "Not installed".
"""
from __future__ import annotations

import asyncio
import importlib.util
import json
import os
import sys
import time
from pathlib import Path
from unittest import mock

import pytest

from tests.backend.helpers import load_repository_plugin_api, repository_root

FAKE = r'''
import json, sys
req = json.loads(sys.stdin.read())
print(json.dumps({"schema": "studio.scene-runner-result/1", "ok": True, "device": req["device"], "timing": {},
  "parts": {"cuts": {"fps": 24.0, "n_frames": 72, "events": [{"kind": "hard", "label": "Hard_Cut", "start_frame": 24, "end_frame": 24}]},
            "sync": {"available": True, "offset_frames": 2, "offset_only": False, "material": "speech", "foreign": False,
                     "drift": {"measurable": True, "frames": 3.0, "slope_frames_per_s": 1.0, "found": True},
                     "frozen": [{"start_frame": 30, "end_frame": 54}], "face_rate": 1.0},
            "speakers": {"count": 1, "turns": [{"speaker": "0", "start_s": 0.0, "end_s": 2.5}]},
            "motion": {"fps": 24.0, "energy": [0.01] * 72}}, "errors": {}}))
'''


def _tools():
    spec = importlib.util.spec_from_file_location("test_scene_agent_tools", repository_root() / "backend" / "film-suite" / "agent_tools.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture()
def env(tmp_path, monkeypatch):
    api = load_repository_plugin_api()
    media = tmp_path / "approved"
    media.mkdir()
    take = media / "take.mp4"
    take.write_bytes(b"not really a movie, the fake engine does not read it" * 10)
    store = api.studio_core.RecentProjectStore(hermes_home=tmp_path / "home")
    directory = tmp_path / "project"
    directory.mkdir()
    project_id = store.create_project(directory, name="Scene", approved_roots=[str(media)])["project"]["project_id"]
    engine_dir = tmp_path / "engine"
    engine_dir.mkdir()
    monkeypatch.setenv("FILM_SUITE_SCENE_ENGINE_DIR", str(engine_dir))
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "la"))
    monkeypatch.setenv("FILM_SUITE_SCENE_DEVICE", "cpu")
    patches = [mock.patch.object(api, "_recent_project_store_factory", return_value=store),
               mock.patch.object(api, "_project_store_factory", return_value=store.project_store)]
    for p in patches:
        p.start()
    yield {"api": api, "tools": _tools(), "take": take, "media": media, "ref": {"project_id": project_id}, "engine": engine_dir}
    for p in patches:
        p.stop()


def _install_fake(env):
    (env["engine"] / "runner.py").write_text(FAKE, encoding="utf-8")
    (env["engine"] / "engine.json").write_text(json.dumps({"schema": "studio.scene-engine/1", "python": sys.executable,
                                                           "runner": str(env["engine"] / "runner.py"), "weights": {}}), encoding="utf-8")


def _call(env, name, body):
    return json.loads(asyncio.run(env["tools"].handlers_for(env["api"])[name](body)))


def test_routes_and_tools_are_declared():
    api = load_repository_plugin_api()
    paths = {(r.path, m) for r in api.router.routes for m in getattr(r, "methods", ())}
    assert ("/scene/analyse", "POST") in paths
    assert ("/scene/map", "POST") in paths
    assert ("/scene/map", "GET") in paths
    names = {row[0] for row in _tools().ROUTE_TOOLS}
    assert {"continuo_scene_analyse", "continuo_scene_read"} <= names


def test_not_installed_is_named(env):
    out = _call(env, "continuo_scene_analyse", {"project_ref": env["ref"], "path": str(env["take"])})
    assert out["ok"], out
    m = out["data"]["map"]
    assert m["engine"] == {"id": "scene-analysis", "state": "not_installed", "label": "Not installed"}
    assert m["sync"] is None
    assert str(env["take"]) not in json.dumps(out)


def test_analyse_job_then_read_map_on_one_clock(env):
    _install_fake(env)
    out = _call(env, "continuo_scene_analyse", {"project_ref": env["ref"], "path": str(env["take"])})
    assert out["ok"], out
    job = out["data"]["job_id"]
    assert job.startswith("scn_") and out["data"]["state"] == "running"
    for _ in range(100):
        read = _call(env, "continuo_scene_read", {"job_id": job})
        if read["data"]["state"] != "running":
            break
        time.sleep(0.1)
    m = read["data"]["map"]
    assert m["schema"] == "studio.scene-map/1"
    assert m["clock"] == {"fps": 24.0, "frames": 72, "seconds": 3.0}
    assert m["cuts"] == [{"kind": "hard", "at_frame": 24, "at_s": 1.0}]
    assert m["sync"]["text"] == "+2 f \u00b7 83 ms"
    assert m["sync"]["frozen"] == [{"start": {"frame": 30, "s": 1.25}, "end": {"frame": 54, "s": 2.25}}]
    assert m["sync"]["drift"]["frames"] == 3.0
    assert m["speakers"]["count"] == 1
    assert m["engine"]["job"]["device"] == "cpu"
    assert "wall_s" in m["engine"]["job"] and "nvidia_smi_before_mb" in m["engine"]["job"]
    assert str(env["take"]) not in json.dumps(read)
    # the stored map answers by file without a new job, and the GET form reads the job
    again = _call(env, "continuo_scene_read", {"project_ref": env["ref"], "path": str(env["take"])})
    assert again["data"]["state"] == "done" and again["data"]["map"]["sync"]["offset_frames"] == 2
    stored = _call(env, "continuo_scene_analyse", {"project_ref": env["ref"], "path": str(env["take"])})
    assert stored["data"]["job_id"] is None and stored["data"]["map"]["cuts"][0]["at_frame"] == 24
    got = asyncio.run(env["api"].scene_map_get(job_id=job))
    assert got["map"]["schema"] == "studio.scene-map/1"


def test_refusals(env):
    outside = env["media"].parent / "outside.mp4"
    outside.write_bytes(b"x")
    out = _call(env, "continuo_scene_analyse", {"project_ref": env["ref"], "path": str(outside)})
    assert out["data"]["error"]["code"] == "file_outside_roots"
    out = _call(env, "continuo_scene_analyse", {"project_ref": env["ref"], "path": str(env["take"]), "media_id": "file:" + "0" * 64})
    assert out["data"]["error"]["code"] == "media_mismatch"
    out = _call(env, "continuo_scene_analyse", {"project_ref": env["ref"], "take_id": "job_nope"})
    assert out["data"]["error"]["code"] == "take_unknown"
    out = _call(env, "continuo_scene_read", {"job_id": "scn_" + "0" * 32})
    assert out["data"]["error"]["code"] == "job_unknown"
