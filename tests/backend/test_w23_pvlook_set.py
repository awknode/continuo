"""Lane w23-pvlook (VID-049, Previz look to board 6a): the set carries the artist's light and passepartout choices and
the walk pose, the same way for the hand (Previz inspector -> /projects/previz/write, /figure) and for Hermes
(continuo_previz_write, continuo_previz_figure). Study: a design study (FrameForge sun/key control,
Cine Tracer time of day, Blender passepartout opacity, posable actors).
"""
from __future__ import annotations

from tests.backend.test_timeline_routes import api, env, load_tools  # noqa: F401

SCRIPT = "EXT. HARBOUR - DUSK\n\nINES waits. A FERRYMAN (70s) coils rope.\n\nINES\nLast one?\n\nCLOSE ON THE FERRYMAN\n"


def _d(out):
    return out["data"] if isinstance(out, dict) and "data" in out else out


def _call(env, name, **a):  # noqa: F811
    return _d(env.call(name, project_ref=env.ref, **a))


def _setup(env):  # noqa: F811
    assert _call(env, "continuo_script_import", expected_revision=0, by="hermes", format="fountain", text=SCRIPT).get("saved")
    shots = _call(env, "continuo_script_read", view="structured")["derived"]["shots"]
    return shots[0]["scene"], shots


def test_light_and_matte_are_set_fields_for_hand_and_hermes(env):  # noqa: F811
    scene, _ = _setup(env)
    read = _call(env, "continuo_previz_read", scene=scene)
    out = _call(env, "continuo_previz_write", expected_revision=read["revision"], scene=scene, set={"light": "night", "matte": 0.5})
    assert out.get("ok"), out
    s = _call(env, "continuo_previz_read", scene=scene)["scenes"][scene]
    assert s["light"] == "night" and s["matte"] == 0.5
    # every other choice and auto (from the scene heading) are accepted; anything else names its reason
    for v in ("auto", "day", "dawn", "dusk"):
        rev = _call(env, "continuo_previz_read", scene=scene)["revision"]
        assert _call(env, "continuo_previz_write", expected_revision=rev, scene=scene, set={"light": v}).get("ok"), v
    rev = _call(env, "continuo_previz_read", scene=scene)["revision"]
    bad = _call(env, "continuo_previz_write", expected_revision=rev, scene=scene, set={"light": "noon"})
    assert bad.get("ok") is False and bad["reason_code"] == "set_invalid", bad
    for m in (-0.1, 1.5, "0.9"):
        bad = _call(env, "continuo_previz_write", expected_revision=rev, scene=scene, set={"matte": m})
        assert bad.get("ok") is False and bad["reason_code"] == "set_invalid", (m, bad)
    for m in (0, 1):
        rev = _call(env, "continuo_previz_read", scene=scene)["revision"]
        assert _call(env, "continuo_previz_write", expected_revision=rev, scene=scene, set={"matte": m}).get("ok"), m


def test_walk_pose_scene_wide_and_per_shot(env):  # noqa: F811
    scene, shots = _setup(env)
    out = _call(env, "continuo_previz_figure", scene=scene, figure={"name": "INES", "pos": [0, 0], "yaw": 0, "pose": "walk"})
    assert out.get("ok"), out
    s = _call(env, "continuo_previz_read", scene=scene)["scenes"][scene]
    fig = next(f for f in s["figures"] if f["name"] == "INES")
    assert fig["pose"] == "walk"
    out = _call(env, "continuo_previz_figure", scene=scene, shot=shots[0]["id"], figure={"id": fig["id"], "pose": "sit"})
    assert out.get("ok"), out
    s = _call(env, "continuo_previz_read", scene=scene)["scenes"][scene]
    assert s["overrides"][shots[0]["id"]][fig["id"]]["pose"] == "sit" and next(f for f in s["figures"] if f["id"] == fig["id"])["pose"] == "walk"
    bad = _call(env, "continuo_previz_figure", scene=scene, figure={"id": fig["id"], "pose": "run"})
    assert bad.get("ok") is False and bad["reason_code"] == "figure_invalid" and "walk" in bad["message"], bad


def test_agent_rows_name_the_new_fields():
    rows = {r[0]: r[3] for r in load_tools().ROUTE_TOOLS}
    assert "light" in rows["continuo_previz_write"] and "matte" in rows["continuo_previz_write"]
    assert "walk" in rows["continuo_previz_figure"]


def test_block_frames_a_close_up_with_headroom(env):  # noqa: F811
    """Hermes' block (continuo_previz_block_scene; the Sample film's seeded cameras) aims a CU so the head keeps air
    above it, like the page's default framing: headroom 7-16 % of the frame height (base 5.9 %), head 50-67 %."""
    import math
    scene, shots = _setup(env)
    close = next(s for s in shots if "FERRYMAN" in s["text"])
    rev = _call(env, "continuo_shot_plan_read")["revision"]
    assert _call(env, "continuo_shot_plan_write", expected_revision=rev, changes=[{"shot": close["id"], "details": {"size": "CU", "lens": 85}}]).get("ok")
    out = _call(env, "continuo_previz_block_scene", scene=scene)
    assert out.get("ok"), out
    pv = _call(env, "continuo_previz_read", scene=scene)
    cam = pv["cameras"][close["id"]]
    fig = next(f for f in pv["scenes"][scene]["figures"] if f["name"] == "FERRYMAN")
    (px, py, pz), (ax, ay, az) = cam["start"]["pos"], cam["start"]["at"]
    dist = math.hypot(fig["pos"][0] - px, fig["pos"][1] - pz)
    t = (36 / (16 / 9)) / 2 / 85
    pitch = math.atan2(ay - py, math.hypot(ax - px, az - pz))
    y = lambda h: 0.5 - math.tan(math.atan2(h - py, dist) - pitch) / t / 2  # noqa: E731
    # w39-p2-previz2: the Ferryman \"coils a rope\" now takes the kit pose coil (head top 1.715 m, not the 1.735 m of
    # stand): the head is measured at its pose's top; the bounds are unchanged
    top_m = {"stand": 1.735, "coil": 1.715, "lean": 1.725, "walk": 1.735}[fig["pose"]]
    headroom, share = y(top_m), y(top_m - 0.23) - y(top_m)
    assert 0.07 <= headroom <= 0.16 and 0.5 <= share <= 0.667, (headroom, share)
