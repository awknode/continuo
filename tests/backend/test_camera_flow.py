"""Camera transfer, measured (lane w9-chain item 4): scene_core/camera_flow.py in the scene engine's venv,
POST /scene/camera (one clip) and POST /projects/chain/measure (guide vs take, kept on the take).

The tests that measure need the scene engine's python (OpenCV 4.12 + numpy). Without it they skip with the reason;
with FILM_SUITE_REQUIRE_ENGINES=1 they FAIL instead.
"""
from __future__ import annotations

import asyncio
import importlib.util
import json
import os
import subprocess
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import numpy as np
import pytest
from PIL import Image

from tests.backend.helpers import load_repository_plugin_api, repository_root
from tests.backend.test_agent_route_tools import load_tools
from tests.backend.test_chain_document import REF, STEP_ARGS, env  # noqa: F401 - env is the fixture

ENGINE_DIR = Path(os.environ.get("USERPROFILE") or Path.home()) / "AppData" / "Local" / "hermes" / "film-suite" / "engines" / "scene-analysis"


def _flow():
    spec = importlib.util.spec_from_file_location("test_camera_flow_module", repository_root() / "backend/film-suite/dashboard/scene_core/camera_flow.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def engine_or_skip() -> Path:
    try:
        _flow().engine_python(ENGINE_DIR)
    except Exception as exc:  # noqa: BLE001
        if os.environ.get("FILM_SUITE_REQUIRE_ENGINES") == "1":
            pytest.fail(f"FILM_SUITE_REQUIRE_ENGINES=1 but the scene engine venv is missing: {exc}")
        pytest.skip(f"the scene engine venv is missing ({exc}); set FILM_SUITE_REQUIRE_ENGINES=1 to make this a failure")
    return ENGINE_DIR


def _texture(path: Path) -> Path:
    rng = np.random.default_rng(3)
    small = rng.integers(0, 256, size=(90, 160, 3), dtype=np.uint8)
    Image.fromarray(small).resize((1280, 720), Image.BICUBIC).save(path)
    return path


def zoom_clip(folder: Path, name="zoom.mp4", frames=48) -> Path:
    ffmpeg = load_repository_plugin_api().FFMPEG_PATH
    picture = _texture(folder / "texture.png")
    out = folder / name
    subprocess.run([str(ffmpeg), "-hide_banner", "-loglevel", "error", "-y", "-i", str(picture), "-vf",
                    f"zoompan=z='1+0.004*on':d={frames}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=640x360:fps=24",
                    "-frames:v", str(frames), "-pix_fmt", "yuv420p", "-c:v", "libx264", "-crf", "12", str(out)], check=True, capture_output=True)
    return out


def static_clip(folder: Path, frames=48) -> Path:
    ffmpeg = load_repository_plugin_api().FFMPEG_PATH
    picture = _texture(folder / "texture-static.png")
    out = folder / "static.mp4"
    subprocess.run([str(ffmpeg), "-hide_banner", "-loglevel", "error", "-y", "-loop", "1", "-i", str(picture), "-vf", "scale=640:360,fps=24",
                    "-frames:v", str(frames), "-pix_fmt", "yuv420p", "-c:v", "libx264", "-crf", "12", str(out)], check=True, capture_output=True)
    return out


def test_a_zoom_in_measures_a_push_in_without_drift(tmp_path):
    engine = engine_or_skip()
    flow = _flow()
    part = flow.run(zoom_clip(tmp_path), engine)
    assert part["frames"] == 48
    assert part["zoom"] > 1.1, part
    assert abs(part["tx"]) < 0.05 and abs(part["ty"]) < 0.05, part
    assert part["inliers"] > 0.5, part


def test_a_static_clip_measures_no_zoom(tmp_path):
    engine = engine_or_skip()
    part = _flow().run(static_clip(tmp_path), engine)
    assert abs(part["zoom"] - 1.0) <= 0.01, part


def test_transfer_of_a_clip_against_itself_is_one_on_the_moving_axis(tmp_path):
    engine = engine_or_skip()
    flow = _flow()
    part = flow.public(flow.run(zoom_clip(tmp_path), engine))
    out = flow.result(part, part)
    assert out["schema"] == "studio.camera-flow/1" and out["guide"] == out["take"] == part
    assert out["transfer"]["zoom"] == 1.0
    for axis in ("tx", "ty", "rot_deg"):
        assert out["transfer"][axis] in (None, 1.0)
    assert out["note"].startswith("The take keeps 100 % of the guide's push-in")


def test_transfer_and_note_are_plain_arithmetic():
    flow = _flow()
    guide = {"zoom": 1.5, "tx": 0.001, "ty": -0.003, "rot_deg": 0.1, "inliers": 0.9}
    take = {"zoom": 1.2, "tx": 0.03, "ty": 0.0, "rot_deg": 0.0, "inliers": 0.8}
    out = flow.result(guide, take)
    assert out["transfer"] == {"zoom": round(np.log(1.2) / np.log(1.5), 3), "tx": None, "ty": None, "rot_deg": None}
    assert out["note"] == f"The take keeps {round(np.log(1.2) / np.log(1.5) * 100)} % of the guide's push-in."
    still = flow.result({"zoom": 1.0, "tx": 0.0, "ty": 0.0, "rot_deg": 0.0, "inliers": 1.0}, take)
    assert still["transfer"] is None and still["note"] == "The guide holds still, so there is no camera move to transfer."


def test_the_engine_missing_is_a_plain_refusal(tmp_path, monkeypatch):
    api = load_repository_plugin_api()
    empty = tmp_path / "no-engine"
    empty.mkdir()
    monkeypatch.setenv("FILM_SUITE_SCENE_ENGINE_DIR", str(empty))
    monkeypatch.setattr(api, "_loose_work_folders", lambda: api._approved_roots_module.LooseWorkFolders(tmp_path / "la" / "loose.json"))
    api._loose_work_folders().write([str(tmp_path)], expected_revision=None)  # lane p5-prj: the artist approved the test folder
    clip = static_clip(tmp_path, frames=6)
    handlers = load_tools().handlers_for(api)
    out = json.loads(asyncio.run(handlers["continuo_scene_camera"]({"path": str(clip), "approved_roots": [str(tmp_path)]})))
    assert out["ok"] is False and out["data"]["error"]["code"] == "engine_missing"
    assert out["data"]["error"]["message"] == "The scene engine is not installed, so the camera move cannot be measured."
    outside = json.loads(asyncio.run(handlers["continuo_scene_camera"]({"path": str(clip), "approved_roots": [str(empty)]})))
    assert outside["data"]["error"]["code"] == "file_outside_roots"


def test_scene_camera_and_chain_measure_through_the_agent_tools(env, monkeypatch):  # noqa: F811 - pytest fixture
    engine = engine_or_skip()
    monkeypatch.setenv("FILM_SUITE_SCENE_ENGINE_DIR", str(engine))
    guide = zoom_clip(env.approved, "guide-zoom.mp4", frames=48)
    take = static_clip(env.approved)
    single = env.call("continuo_scene_camera", path=str(guide), approved_roots=[str(env.approved)], project_ref={"project_id": env.pid})
    assert set(single) == {"zoom", "tx", "ty", "rot_deg", "inliers"} and single["zoom"] > 1.1
    chain = env.call("continuo_chain_apply", chain_id=None, expected_revision=0, ops=[
        {"op": "create", "label": "Push"}, {"op": "set_guide", "path": str(guide), "approved_roots": [str(env.approved)]},
        {"op": "add_mark", "frame": 0, "label": "Start"}])["chain"]
    store = env.api._project_store_factory()
    env.api._chain_record_take(store, str(env.directory), env.pid, chain["chain_id"], "studio:measure-take-01", by="artist")
    row = SimpleNamespace(state="ready", published_path=str(take), project_id=env.pid)
    with mock.patch.object(env.api, "_shoot_take", return_value=row):
        out = env.call("continuo_chain_measure", chain_id=chain["chain_id"], studio_job_id="studio:measure-take-01")
    camera = out["camera"]
    assert camera["schema"] == "studio.camera-flow/1" and camera["guide"] == single
    assert abs(camera["take"]["zoom"] - 1.0) <= 0.01
    assert camera["transfer"]["zoom"] is not None and abs(camera["transfer"]["zoom"]) < 0.1
    assert "push-in" in camera["note"]
    kept = env.call("continuo_chain_read", chain_id=chain["chain_id"])["takes"][0]["camera"]
    assert kept == camera
    unknown = env.refused("continuo_chain_measure", chain_id=chain["chain_id"], studio_job_id="studio:not-a-take")
    assert unknown["code"] == "take_unknown"
