"""Lane w24-rest (maintainer review): a Hermes per-shot figure change names what it changed and lists its shot.

continuo_previz_figure with shot + pose only (a per-shot override) recorded the proposal as "placed a figure" with
shots [] - the artist's Undo line could not say what it undoes. Now the label is "<NAME> <does> in shot <n>" and the
proposal's shots list names the overridden shot. Reference: Photoshop / Resolve history names the edit and its target.
Red on 306caf0a.
"""
from __future__ import annotations

from tests.backend.test_timeline_routes import api, env, load_tools  # noqa: F401
from tests.backend.test_w20_plan2_previz import _call, _setup


def test_a_per_shot_pose_names_figure_pose_and_shot(env):  # noqa: F811
    scene, shots = _setup(env)
    out = _call(env, "continuo_previz_figure", scene=scene, figure={"name": "KEEPER", "pos": [0, 0]})
    fid = out["scenes"][scene]["figures"][0]["id"]
    out = _call(env, "continuo_previz_figure", scene=scene, shot=shots[1]["id"], figure={"id": fid, "pose": "sit"})
    assert out["ok"], out
    prop = [p for p in out["proposals"] if p["state"] == "open"][-1]
    number = shots[1].get("number")
    assert prop["label"] == f"KEEPER sits in shot {number}", prop
    assert prop["shots"] == [shots[1]["id"]], prop


def test_a_scene_figure_names_itself(env):  # noqa: F811
    scene, _shots = _setup(env)
    out = _call(env, "continuo_previz_figure", scene=scene, figure={"name": "MARA", "pos": [1, 0], "pose": "walk"})
    prop = [p for p in out["proposals"] if p["state"] == "open"][-1]
    assert prop["label"] == "MARA walks in the scene" and prop["shots"] == [], prop
