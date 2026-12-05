"""Lane w39-p2-previz: Hermes' block builds a set that reads as the place (a kit of set pieces by name), poses the
figures from the action, and frames a shot that names a set piece instead of a person (INSERT THE CABIN LAMP)."""
from __future__ import annotations

import importlib.util
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
_spec = importlib.util.spec_from_file_location("w39_previz", ROOT / "backend" / "film-suite" / "dashboard" / "planning" / "previz.py")
pv = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(pv)  # type: ignore[union-attr]

SCENE1 = """EXT. HARBOUR - DUSK

WIDE ON THE PIER

The sea is flat and orange.

CLOSE ON INES

INES (30s) sits on her suitcase.

INES
It always left at seven.

ON THE FERRYMAN

The FERRYMAN (70s) coils a rope without looking up.
"""


def _kits(s):
    return [pv.kit_of(b["name"]) for b in s["boxes"]]


def test_kit_names_pick_pieces_and_unknown_names_stay_boxes():
    assert pv.kit_of("Ferry hull") == "hull" and pv.kit_of("Cabin lamp") == "lamp" and pv.kit_of("Pier") == "pier"
    assert pv.kit_of("Back wall") is None and pv.kit_of("Box") is None
    assert set(pv.KIT_NAMES) >= {"pier", "water", "ferry", "lighthouse", "rocks", "cabin", "lamp", "suitcase", "bench", "table", "chair"}


def test_the_heading_picks_the_place():
    assert {"water", "pier", "ferry", "bollard"} <= set(_kits({"boxes": pv.starting_set("EXT. HARBOUR - DUSK")[0]}))
    assert {"water", "lighthouse", "rocks", "shore"} <= set(_kits({"boxes": pv.starting_set("EXT. LIGHTHOUSE - NIGHT")[0]}))
    boxes, floor = pv.starting_set("INT. FERRY CABIN - NIGHT")
    assert {"cabin", "lamp", "console", "hull"} <= set(_kits({"boxes": boxes})) and floor == {"w": 4.4, "d": 3.4}
    # an unknown place keeps the old start: a back wall (and a table indoors)
    assert [b["name"] for b in pv.starting_set("INT. KITCHEN - DAY")[0]] == ["Back wall", "Table"]
    assert [b["name"] for b in pv.starting_set("EXT. FIELD - DAY")[0]] == ["Back wall"]


def test_the_action_poses_the_figures_and_brings_their_props():
    shots = [{"id": "sh-00000001", "text": "CLOSE ON INES", "details": {"size": "CU", "lens": 85}}]
    s, cams = pv.block(pv.default_set(), "EXT. HARBOUR - DUSK", [{"name": "FERRYMAN"}, {"name": "INES"}], shots, {}, SCENE1)
    poses = {f["name"]: f["pose"] for f in s["figures"]}
    assert poses == {"FERRYMAN": "coil", "INES": "sit"}, poses  # w39-p2-previz2: \"coils a rope\" is the kit pose coil
    ines = next(f for f in s["figures"] if f["name"] == "INES")
    case = next(b for b in s["boxes"] if b["name"] == "Suitcase")
    assert math.hypot(case["pos"][0] - ines["pos"][0], case["pos"][2] - ines["pos"][1]) < 0.2, (case, ines)  # she sits on it
    assert any(b["name"] == "Rope" for b in s["boxes"])  # the ferryman coils a rope
    # the CU frames Ines' head (the figure rule is unchanged by the kit)
    cam = cams["sh-00000001"]["start"]
    assert abs(cam["at"][0] - ines["pos"][0]) < 0.05 and 1.0 < cam["at"][1] < 1.5, cam


def test_a_shot_that_names_a_set_piece_frames_it():
    shots = [{"id": "sh-00000001", "text": "INSERT THE CABIN LAMP", "details": {"size": "INSERT", "lens": 85, "angle": "high"}},
             {"id": "sh-00000002", "text": "WIDE ON THE LIGHTHOUSE", "details": {"size": "WS", "lens": 35, "angle": "low", "move": "tilt"}}]
    s, cams = pv.block(pv.default_set(), "INT. FERRY CABIN - NIGHT", [], shots[:1], {}, "")
    lamp = next(b for b in s["boxes"] if b["name"] == "Cabin lamp")
    c = cams["sh-00000001"]["start"]
    # aimed at the lamp's line (w39-p2-previz3, changed on purpose, at least as strict: the INSERT frames the lamp and
    # the table it lights, so the aim is on the lamp's plumb line between its top and the table top)
    # w39-p2-previz4 (sheet 3.1: "a lamp over an empty slab, no subject"; changed on purpose, at least as strict): the lamp
    # hangs over the console, the key the script names ("The ferryman turns a brass key") is the lit surface under it
    table = next(b for b in s["boxes"] if b["name"] == "Console")
    assert abs(lamp["pos"][0] - table["pos"][0]) < table["size"][0] / 2 and abs(lamp["pos"][2] - table["pos"][2]) < table["size"][2] / 2, (lamp, table)
    assert c["at"][0] == lamp["pos"][0] and c["at"][2] == lamp["pos"][2], c
    assert table["pos"][1] + table["size"][1] / 2 < c["at"][1] < lamp["pos"][1] + lamp["size"][1] / 2, (c, table)
    # w39-p2-previz2: the person whose action works the helm (\"turns a brass key\") stands at the console under the lamp
    s3, _ = pv.block(pv.default_set(), "INT. FERRY CABIN - NIGHT", [{"name": "FERRYMAN"}, {"name": "INES"}], [], {},
                     "A single lamp. The ferryman turns a brass key.\n\nInes smiles.\n")
    fm = next(f for f in s3["figures"] if f["name"] == "FERRYMAN")
    con = next(b for b in s3["boxes"] if b["name"] == "Console")
    assert math.hypot(fm["pos"][0] - con["pos"][0], fm["pos"][1] - con["pos"][2]) < 0.8, (fm, con)
    # inside the cabin: under its ceiling (2.4 m), inside its walls, and far enough that the 85 mm frame holds the whole
    # lamp (bench: at 0.65 m the shade filled the frame). w39-p2-previz3 (bench 3.1: \"a lamp, a ceiling and two crowns
    # cut at the bottom edge\"; changed on purpose, at least as strict): the High insert looks down from above the shade:
    # the shade's top and the lit table top under it are both inside the vertical field, and with the scene's people
    # blocked (the Ferryman at the helm, Ines by him) no head and no chin is in the frame
    cabin = next(b for b in s["boxes"] if b["name"] == "Cabin")
    assert c["pos"][1] < 2.4 and c["pos"][1] > lamp["pos"][1] + lamp["size"][1] / 2 and all(abs(c["pos"][i] - cabin["pos"][i]) < cabin["size"][i] / 2 for i in (0, 2)), c
    for y in (lamp["pos"][1] + lamp["size"][1] / 2, table["pos"][1] + table["size"][1] / 2):
        assert pv._in_frame(c["pos"], c["at"], 85, [lamp["pos"][0], y, lamp["pos"][2]]), (y, c)
    # w39-p2-previz4: the key on the console's sloped top (previz-kit console_: a quarter of the width right of centre,
    # 0.3 of the depth forward) is in the frame's inner 80 %, so the hand on it is not cut by an edge
    kx, kz = table["pos"][0] + table["size"][0] * 0.25, table["pos"][2] + table["size"][2] * 0.3
    nx, ny = pv._ndc(c["pos"], c["at"], 85, [kx, table["pos"][1] + table["size"][1] / 2, kz])
    assert abs(nx) < 0.8 and abs(ny) < 0.8, (nx, ny, c)
    d = math.dist(c["pos"], c["at"])
    assert 2 * math.atan(lamp["size"][1] / 2 / d) < 0.7 * 2 * math.atan(10.125 / 85), d
    s4, cams4 = pv.block(pv.default_set(), "INT. FERRY CABIN - NIGHT", [{"name": "FERRYMAN"}, {"name": "INES"}], shots[:1], {},
                         "A single lamp. The ferryman turns a brass key.\n\nInes smiles.\n")
    c4 = cams4["sh-00000001"]["start"]
    for f in s4["figures"]:
        for y in (1.735, 1.735 - 0.23):
            assert not pv._in_frame(c4["pos"], c4["at"], 85, [f["pos"][0], y, f["pos"][1]]), (f, c4)
    s2, cams2 = pv.block(pv.default_set(), "EXT. LIGHTHOUSE - NIGHT", [], shots[1:], {}, "")
    tower = next(b for b in s2["boxes"] if b["name"] == "Lighthouse")
    c2 = cams2["sh-00000002"]
    assert c2["start"]["pos"][1] < 1.0 and c2["end"]["at"][1] > c2["start"]["at"][1], c2  # Low, a tilt up
    # the whole tower fits the 35 mm frame at the start: its height subtends less than the vertical field of view
    d = math.dist(c2["start"]["pos"], [tower["pos"][0], c2["start"]["pos"][1], tower["pos"][2]])
    assert 2 * math.atan(tower["size"][1] / 2 / d) < 2 * math.atan(10.125 / 35), d


def test_the_blocked_set_passes_the_set_rules():
    s, _ = pv.block(pv.default_set(), "EXT. HARBOUR - DUSK", [{"name": "INES"}], [], {}, SCENE1)
    doc = {"schema": pv.SCHEMA, "revision": 0, "scenes": {"s-00000001": s}, "proposals": []}
    assert pv.apply_set(doc, "s-00000001", {})["boxes"] == s["boxes"]


def test_a_new_script_without_dialogue_still_gets_its_people_and_framed_shots():
    text = "EXT. HARBOUR - NIGHT\n\nWIDE ON THE QUAY\n\nMARA sits on a crate. TOMAS walks up the pier with a lantern.\n\nCLOSE ON MARA\n"
    assert pv.introduced_names(text) == ["MARA", "TOMAS"]
    assert pv.size_from_line("WIDE ON THE QUAY") == "WS" and pv.size_from_line("CLOSE ON MARA") == "CU" and pv.size_from_line("INSERT THE KEY") == "INSERT"
    shots = [{"id": "sh-00000001", "text": "WIDE ON THE QUAY", "details": {}}, {"id": "sh-00000002", "text": "CLOSE ON MARA", "details": {}}]
    s, cams = pv.block(pv.default_set(), "EXT. HARBOUR - NIGHT", [{"name": n} for n in pv.introduced_names(text)], shots, {}, text)
    poses = {f["name"]: f["pose"] for f in s["figures"]}
    assert poses == {"MARA": "sit", "TOMAS": "walk"}, poses
    mara = next(f for f in s["figures"] if f["name"] == "MARA")
    assert any(b["name"] == "Crate" and math.hypot(b["pos"][0] - mara["pos"][0], b["pos"][2] - mara["pos"][1]) < 0.2 for b in s["boxes"]), s["boxes"]
    cu = cams["sh-00000002"]["start"]
    assert math.dist(cu["pos"], [mara["pos"][0], cu["pos"][1], mara["pos"][1]]) < 1.6, cu  # a CU distance, not the 1.9 m default
    wide = cams["sh-00000001"]["start"]
    assert math.hypot(wide["pos"][0], wide["pos"][2]) > 4, wide


def test_poses_with_intent_come_from_the_kit_by_name():
    """w39-p2-previz2 item 1: coil (hands at work on a rope) and lean (a hand on a rail) are kit poses; the action's
    words pick them, and the set rules accept them by name (Hermes can set them with continuo_previz_figure)."""
    assert {"stand", "sit", "walk", "coil", "lean"} <= set(pv.POSES)
    assert pv._action("The FERRYMAN coils a rope.", "FERRYMAN")[0] == "coil"
    assert pv._action("TOMAS leans on the rail.", "TOMAS")[0] == "lean"
    doc = {"schema": pv.SCHEMA, "revision": 0, "scenes": {"s-00000001": pv.default_set()}, "proposals": []}
    for pose in ("coil", "lean"):
        assert pv._figure({"name": "A", "pos": [0, 0], "yaw": 0, "pose": pose})["pose"] == pose


def test_a_close_up_sees_the_face_three_quarter_with_the_horizon_under_the_chin():
    """w39-p2-previz2 item 1 (bench 1.2: a one-eyed blob turned away, the horizon through the chin): the CU camera stands
    28 degrees off the line the figure looks along (its gaze at the partner), and a level CU puts the horizon (the
    camera's height, seen at infinity) below the chin."""
    shots = [{"id": "sh-00000001", "text": "CLOSE ON INES", "details": {"size": "CU", "lens": 85, "angle": "eye"}}]
    s, cams = pv.block(pv.default_set(), "EXT. HARBOUR - DUSK", [{"name": "FERRYMAN"}, {"name": "INES"}], shots, {}, SCENE1)
    ines = next(f for f in s["figures"] if f["name"] == "INES")
    c = cams["sh-00000001"]["start"]
    look = pv.gaze(ines, s["figures"])
    cam_dir = math.degrees(math.atan2(c["pos"][0] - ines["pos"][0], c["pos"][2] - ines["pos"][1]))
    off = abs((cam_dir - look + 540) % 360 - 180)
    assert 20 <= off <= 35, (off, look, c)
    # the horizon sits at the camera's height; seen through the tilt it lands below the chin (eye - 0.13 m) in frame
    vh = math.atan((36 / (16 / 9)) / 2 / 85)
    tilt = math.atan2(c["at"][1] - c["pos"][1], math.dist(c["pos"][::2], c["at"][::2]))
    horizon = 0.5 + math.tan(tilt) / math.tan(vh) / 2  # share of the frame height from the top
    chin = 0.5 - math.tan(math.atan2(1.415 - 0.115 - 0.12 - c["pos"][1], math.dist(c["pos"][::2], c["at"][::2])) - tilt) / math.tan(vh) / 2
    assert horizon > chin + 0.05 and horizon < 1.0, (horizon, chin, c)


def test_people_carry_the_wide_shots():
    """w39-p2-previz2 item 4 (bench 1.1, 2.1: figures a few pixels tall): a WS / EWS on a set piece with people in the
    set comes in until a standing figure is 0.16 (EWS) / 0.2 (WS) of the frame height, the place still in the aim."""
    for heading, line, size, lens in (("EXT. HARBOUR - DUSK", "WIDE ON THE PIER", "EWS", 24), ("EXT. LIGHTHOUSE - NIGHT", "WIDE ON THE LIGHTHOUSE", "WS", 35)):
        shots = [{"id": "sh-00000001", "text": line, "details": {"size": size, "lens": lens, "angle": "eye"}}]
        s, cams = pv.block(pv.default_set(), heading, [{"name": "INES"}], shots, {}, "")
        c = cams["sh-00000001"]["start"]
        ines = s["figures"][0]
        d = math.dist(c["pos"][::2], ines["pos"])
        share = 1.735 / (2 * d * (36 / (16 / 9)) / 2 / lens)
        assert share >= (0.15 if size == "EWS" else 0.19), (heading, share, c)
