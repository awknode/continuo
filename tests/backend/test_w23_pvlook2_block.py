"""Lane w23-pvlook2 item 4 and 6 (owner read of the bench shots: "both figures face the lens at 0 degrees; Ines vanishes
from the 1.3 MS although the plan places her beside the Ferryman; the Low angle at 0.57 m barely reads"): Hermes' block
(continuo_previz_block_scene, the Sample film's seeded scene 1) turns a two-hander toward each other, keeps the partner
in a medium single's frame, and a Low camera looks up at the figure with the size's headroom.
"""
from __future__ import annotations

import json
import math
from pathlib import Path

from tests.backend.test_timeline_routes import api, env, load_tools  # noqa: F401

ROOT = Path(__file__).resolve().parents[2]
SAMPLE_DIR = ROOT / "backend" / "film-suite" / "dashboard" / "samples" / "sample_film"
SCRIPT = (SAMPLE_DIR / "script.fountain").read_text(encoding="utf-8")
DETAILS = [s["details"] for s in json.loads((SAMPLE_DIR / "sample.json").read_text(encoding="utf-8"))["shots"]]


def _d(out):
    return out["data"] if isinstance(out, dict) and "data" in out else out


def _call(env, name, **a):  # noqa: F811
    return _d(env.call(name, project_ref=env.ref, **a))


def _project(cam, p, lens):
    """(x, y) of world point ``p`` in a 16:9 frame through ``cam`` (0..1, y down), pinhole on a 36 mm sensor."""
    pos, at = cam["start"]["pos"], cam["start"]["at"]
    f = [at[i] - pos[i] for i in range(3)]
    n = math.sqrt(sum(v * v for v in f)); f = [v / n for v in f]
    r = [-f[2], 0.0, f[0]]; rn = math.hypot(r[0], r[2]); r = [r[0] / rn, 0.0, r[2] / rn]
    u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]]
    d = [p[i] - pos[i] for i in range(3)]
    z = sum(d[i] * f[i] for i in range(3))
    tv = (36 / (16 / 9)) / 2 / lens
    return 0.5 + sum(d[i] * r[i] for i in range(3)) / z / (tv * 16 / 9) / 2, 0.5 - sum(d[i] * u[i] for i in range(3)) / z / tv / 2


def _blocked(env):  # noqa: F811
    assert _call(env, "continuo_script_import", expected_revision=0, by="hermes", format="fountain", text=SCRIPT).get("saved")
    shots = _call(env, "continuo_script_read", view="structured")["derived"]["shots"]
    rev = _call(env, "continuo_shot_plan_read")["revision"]
    assert _call(env, "continuo_shot_plan_write", expected_revision=rev,
                 changes=[{"shot": s["id"], "details": dict(DETAILS[i])} for i, s in enumerate(shots)])["ok"]
    scene = shots[0]["scene"]
    assert _call(env, "continuo_previz_block_scene", scene=scene)["ok"]
    pv = _call(env, "continuo_previz_read", scene=scene)
    return shots, pv["scenes"][scene]["figures"], pv["cameras"]


def test_block_turns_a_two_hander_toward_each_other(env):  # noqa: F811
    _shots, figs, _cams = _blocked(env)
    assert len(figs) == 2
    for f in figs:
        o = next(g for g in figs if g is not f)
        want = math.degrees(math.atan2(o["pos"][0] - f["pos"][0], o["pos"][1] - f["pos"][1]))
        off = abs((f["yaw"] - want + 180) % 360 - 180)
        # toward the partner (within 60 degrees: the stage cheat toward the room's front), never square to the lens
        assert off <= 60 and abs(f["yaw"]) >= 30, (f["name"], f["yaw"], want)


def test_the_medium_single_keeps_the_partner_in_the_frame(env):  # noqa: F811
    shots, figs, cams = _blocked(env)
    ms = shots[2]  # ON THE FERRYMAN: MS, Low, 50 mm (the Sample's 1.3)
    fm = next(f for f in figs if f["name"] == "FERRYMAN"); ines = next(f for f in figs if f["name"] == "INES")
    cam = cams[ms["id"]]
    x_fm, _ = _project(cam, [fm["pos"][0], 1.4, fm["pos"][1]], 50)
    side = 1 if ines["pos"][0] > fm["pos"][0] else -1
    x_near, _ = _project(cam, [ines["pos"][0] - side * 0.2, 1.3, ines["pos"][1]], 50)
    assert 0.0 < x_near < 1.0 and 0.2 <= x_fm <= 0.45 if side > 0 else 0.55 <= x_fm <= 0.8, (x_fm, x_near, cam)


def test_a_low_camera_looks_up_with_headroom(env):  # noqa: F811
    shots, figs, cams = _blocked(env)
    cam = cams[shots[2]["id"]]
    fm = next(f for f in figs if f["name"] == "FERRYMAN")
    pos, at = cam["start"]["pos"], cam["start"]["at"]
    tilt = math.degrees(math.atan2(at[1] - pos[1], math.hypot(at[0] - pos[0], at[2] - pos[2])))
    # w39-p2-previz2: \"coils a rope\" now poses the Ferryman coil (head top 1.715 m): the head is measured at its pose's
    # top; the bounds are unchanged
    _, top = _project(cam, [fm["pos"][0], {"stand": 1.735, "coil": 1.715}[fm["pose"]], fm["pos"][1]], 50)
    assert pos[1] <= 0.9 and tilt >= 8 and 0.07 <= top <= 0.16, (pos, at, tilt, top)
