"""Lane w20-plan2 Part B backend (Previz stage 1) with the owner's contracts 2, 3 and 5 (planning
architecture review). Routes as Hermes calls them (continuo_previz_*):
* the set holds geometry and figure INSTANCES (fig-…, optional element/version) plus sparse per-shot overrides; it
  refuses any camera (camera_not_here); a shot camera goes to the shot record (the only camera authority);
* moving a figure for one shot leaves the scene's figure (and every other shot) as it was;
* blocking a scene is ONE proposal with before/after; undo restores the set and every camera it touched, and refuses
  (proposal_conflict) once one of them was changed since;
* a Hermes camera or figure change is a proposal too; the artist's is not.
"""
from __future__ import annotations

import json

from tests.backend.test_timeline_routes import api, env, load_tools  # noqa: F401

SCRIPT = "INT. LIGHTHOUSE - NIGHT\n\nThe lamp turns. KEEPER sits.\n\nKEEPER\nIt turns.\n\nMARA\nLet it.\n\nWIDE ON THE LAMP ROOM\n\nCLOSE ON KEEPER\n"


def _d(out):
    return out["data"] if isinstance(out, dict) and "data" in out else out


def _call(env, name, **a):  # noqa: F811
    return _d(env.call(name, project_ref=env.ref, **a))


def _setup(env):  # noqa: F811
    out = _call(env, "continuo_script_import", expected_revision=0, by="hermes", format="fountain", text=SCRIPT)
    assert out.get("saved"), out
    read = _call(env, "continuo_script_read", view="structured")
    shots = read["derived"]["shots"]
    return shots[0]["scene"], shots


def test_tools_are_registered_at_the_end():
    names = [row[0] for row in load_tools().ROUTE_TOOLS]
    for n in ("continuo_previz_read", "continuo_previz_write", "continuo_previz_camera", "continuo_previz_figure", "continuo_previz_block_scene", "continuo_previz_review"):
        assert n in names and names.index(n) > names.index("continuo_elements_write"), n


def test_the_set_refuses_cameras_and_holds_figure_instances(env):  # noqa: F811
    scene, shots = _setup(env)
    read = _call(env, "continuo_previz_read", scene=scene)
    assert read["ok"] and read["scenes"][scene]["figures"] == [] and read["conventions"]["up"] == "+y"
    bad = _call(env, "continuo_previz_write", expected_revision=read["revision"], scene=scene, set={"cameras": {shots[0]["id"]: {}}})
    assert bad["reason_code"] == "camera_not_here", bad
    out = _call(env, "continuo_previz_write", expected_revision=read["revision"], scene=scene, set={"figures": [{"name": "KEEPER", "pos": [0.5, -2], "pose": "sit"}, {"name": "KEEPER", "pos": [1, 0]}]})
    assert out["ok"], out
    figs = out["scenes"][scene]["figures"]
    assert len(figs) == 2 and figs[0]["id"] != figs[1]["id"] and all(f["id"].startswith("fig-") for f in figs), "two instances of one name stay two"
    stored = json.loads((env.directory / "state" / "previz.json").read_text(encoding="utf-8"))
    assert "camera" not in json.dumps(stored["scenes"]), "the set file holds no camera"


def test_a_per_shot_figure_override_leaves_the_scene_figure(env):  # noqa: F811
    scene, shots = _setup(env)
    out = _call(env, "continuo_previz_figure", scene=scene, figure={"name": "MARA", "pos": [0, 0], "yaw": 0})
    fid = out["scenes"][scene]["figures"][0]["id"]
    out = _call(env, "continuo_previz_figure", scene=scene, shot=shots[1]["id"], figure={"id": fid, "pos": [2, 1], "yaw": 90})
    assert out["ok"], out
    s = out["scenes"][scene]
    assert s["figures"][0]["pos"] == [0.0, 0.0] and s["overrides"][shots[1]["id"]][fid] == {"pos": [2.0, 1.0], "yaw": 90.0}
    assert shots[0]["id"] not in s["overrides"]
    unknown = _call(env, "continuo_previz_figure", scene=scene, shot=shots[0]["id"], figure={"id": "fig-00000000", "pos": [1, 1]})
    assert unknown["reason_code"] == "figure_unknown", unknown


def test_camera_goes_to_the_shot_record(env):  # noqa: F811
    scene, shots = _setup(env)
    # Changed by w22-pv (SCR-080): a camera write carries the shot plan's revision (equally strict otherwise)
    rev = _call(env, "continuo_previz_read", scene=scene)["shot_plan_revision"]
    out = _call(env, "continuo_previz_camera", expected_revision=rev, shot=shots[0]["id"], camera={"lens_mm": 24, "start": {"pos": [0, 1.6, 5], "at": [0, 1, 0]}, "end": {"pos": [0, 1.6, 2], "at": [0, 1, 0]}})
    assert out["ok"], out
    plan = _call(env, "continuo_shot_plan_read")
    cam = plan["shots"][shots[0]["id"]]["camera"]
    assert cam["lens_mm"] == 24 and cam["end"]["pos"] == [0.0, 1.6, 2.0] and plan["shots"][shots[0]["id"]]["details"]["lens"] == 24
    assert out["cameras"][shots[0]["id"]] == cam, "previz reads the same camera"
    assert out["proposals"] and out["proposals"][-1]["by"] == "hermes" and out["proposals"][-1]["state"] == "open"


def test_block_is_one_proposal_and_undo_restores_it(env):  # noqa: F811
    scene, shots = _setup(env)
    blocked = _call(env, "continuo_previz_block_scene", scene=scene)
    assert blocked["ok"], blocked
    s = blocked["scenes"][scene]
    assert sorted(f["name"] for f in s["figures"]) == ["KEEPER", "MARA"] and s["boxes"]
    assert sorted(blocked["cameras_added"]) == sorted(x["id"] for x in shots)
    keeper = next(f for f in s["figures"] if f["name"] == "KEEPER")
    els = _call(env, "continuo_elements_read")
    assert keeper["element"] == next(e["id"] for e in els["elements"] if e["name"] == "KEEPER" and e["kind"] == "character")
    prop = blocked["proposals"][-1]
    assert prop["state"] == "open" and prop["by"] == "hermes" and prop["shots"] == sorted(x["id"] for x in shots)
    plan = _call(env, "continuo_shot_plan_read")
    assert all(plan["shots"][x["id"]]["camera"] for x in shots)
    undone = _call(env, "continuo_previz_review", action="undo", proposal=prop["id"])
    assert undone["ok"] and undone["state"] == "undone" and sorted(undone["restored"]) == sorted(x["id"] for x in shots), undone
    assert undone["scenes"][scene]["figures"] == [] and undone["scenes"][scene]["boxes"] == []
    plan = _call(env, "continuo_shot_plan_read")
    assert all(not (plan["shots"].get(x["id"]) or {}).get("camera") for x in shots), "every camera the block made is gone"


def test_undo_refuses_after_a_later_change(env):  # noqa: F811
    scene, shots = _setup(env)
    blocked = _call(env, "continuo_previz_block_scene", scene=scene)
    pid = blocked["proposals"][-1]["id"]
    rev = _call(env, "continuo_shot_plan_read")["revision"]
    moved = _call(env, "continuo_shot_plan_write", expected_revision=rev, changes=[{"shot": shots[0]["id"], "camera": {"lens_mm": 85, "start": {"pos": [3, 1, 3], "at": [0, 1, 0]}}}])
    assert moved["ok"], moved
    out = _call(env, "continuo_previz_review", action="undo", proposal=pid)
    assert out["ok"] is False and out["reason_code"] == "proposal_conflict" and shots[0]["id"] in out["message"], out
    assert _call(env, "continuo_shot_plan_read")["shots"][shots[0]["id"]]["camera"]["lens_mm"] == 85, "nothing undone"
    dismissed = _call(env, "continuo_previz_review", action="dismiss", proposal=pid)
    assert dismissed["ok"] and dismissed["state"] == "dismissed"
    assert _call(env, "continuo_previz_review", action="undo", proposal=pid)["reason_code"] == "proposal_unknown"
