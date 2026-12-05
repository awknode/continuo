"""Stable shot ids (lane w5-script item 1, board E21): every Shot line of a scene has an id
``sh-<8 hex>`` stored in the script state (never in the printed text). It survives edits of
other lines and of the shot's own text, moving the scene, undo/redo (the editor sends the ids
with the text), and the Fountain and FDX round trip ([[shot sh-...]] note / FDX Shot paragraph
with ContinuoShot). Numbering <scene>.<n> is display only (derived.shots). The PDF never prints
the id.
"""
from __future__ import annotations

import importlib
import re

import pytest

from tests.backend.test_script_store import load_script_core

HARBOUR = "EXT. HARBOUR - DAWN\n\nPink sky over still water.\n\nWIDE ON THE QUAY\n\nMARA comes down the steps.\n\nCLOSE ON THE LETTER"
BUS = "INT. BUS - NIGHT\n\nRain on the window.\n\nANGLE ON MARA"
SHOT_ID = re.compile(r"^sh-[0-9a-f]{8}$")


@pytest.fixture(scope="module")
def core():
    mods = load_script_core()
    for part in ("fdx", "pdf", "shots"):
        mods[part] = importlib.import_module(f"film_suite_script_core.{part}")
    return mods


def run(core, state, verb, args, revision):
    after, result, changed = core["ops"].apply(state, verb, args, expected_revision=revision - 1, revision=revision, by="artist")
    return after, result


def seeded(core):
    state, _ = run(core, None, "scene_add", {"text": HARBOUR}, 1)
    state, _ = run(core, state, "scene_add", {"text": BUS}, 2)
    return state, core["schema"].scene_ids_in_order(state)


def shots_of(core, state):
    return [(s["id"], s["number"], s["text"]) for s in core["schema"].derive(state, core["fountain"].elements)["shots"]]


def test_every_shot_line_gets_a_stored_id_and_a_display_number(core):
    state, (one, two) = seeded(core)
    assert len(state["scenes"][one]["shots"]) == 2 and len(state["scenes"][two]["shots"]) == 1
    listed = shots_of(core, state)
    assert [(n, t) for _i, n, t in listed] == [("1.1", "WIDE ON THE QUAY"), ("1.2", "CLOSE ON THE LETTER"), ("2.1", "ANGLE ON MARA")]
    assert all(SHOT_ID.fullmatch(i) for i, _n, _t in listed) and len({i for i, _n, _t in listed}) == 3
    assert [i for i, _n, _t in listed] == state["scenes"][one]["shots"] + state["scenes"][two]["shots"]
    assert "sh-" not in state["scenes"][one]["text"]  # the id is never in the printed text
    derived = core["schema"].derive(state, core["fountain"].elements)["shots"][0]
    assert derived["tag"] == "shot:" + derived["id"] and derived["legacy_tag"] == f"shot:{one}.1"


def test_ids_survive_edits_of_other_lines_and_of_the_shot_line_itself(core):
    state, (one, _two) = seeded(core)
    wide, close = state["scenes"][one]["shots"]
    other = HARBOUR.replace("Pink sky over still water.", "Grey sky.\n\nGulls.")
    state, _ = run(core, state, "scene_write", {"scene": one, "text": other}, 3)
    assert state["scenes"][one]["shots"] == [wide, close]
    own = other.replace("CLOSE ON THE LETTER", "CLOSE ON THE TORN LETTER")
    state, _ = run(core, state, "scene_write", {"scene": one, "text": own}, 4)
    assert state["scenes"][one]["shots"] == [wide, close]


def test_a_shot_inserted_above_gets_a_new_id_and_the_others_keep_theirs(core):
    state, (one, _two) = seeded(core)
    wide, close = state["scenes"][one]["shots"]
    text = HARBOUR.replace("Pink sky over still water.", "Pink sky.\n\nINSERT THE BOAT")
    state, _ = run(core, state, "scene_write", {"scene": one, "text": text}, 3)
    ids = state["scenes"][one]["shots"]
    assert ids[1:] == [wide, close] and ids[0] not in (wide, close)
    assert [n for _i, n, _t in shots_of(core, state)][:3] == ["1.1", "1.2", "1.3"]  # numbers follow, ids stay


def test_moving_the_scene_keeps_its_shot_ids_and_renumbers_the_display(core):
    state, (one, two) = seeded(core)
    ids = state["scenes"][two]["shots"]
    state, _ = run(core, state, "move", {"items": [two], "at": {"before": one}}, 3)
    assert state["scenes"][two]["shots"] == ids
    assert shots_of(core, state)[0] == (ids[0], "1.1", "ANGLE ON MARA")


def test_the_editor_sends_the_ids_back_so_undo_restores_a_removed_shot(core):
    state, (one, _two) = seeded(core)
    wide, close = state["scenes"][one]["shots"]
    without = HARBOUR.replace("\n\nWIDE ON THE QUAY", "")
    state, _ = run(core, state, "scene_write", {"scene": one, "text": without, "shots": [close]}, 3)
    assert state["scenes"][one]["shots"] == [close]
    state, _ = run(core, state, "scene_write", {"scene": one, "text": HARBOUR, "shots": [wide, close]}, 4)  # Ctrl+Z
    assert state["scenes"][one]["shots"] == [wide, close]
    # An id another scene holds is never taken over.
    taken = state["scenes"][_two]["shots"][0]
    state, _ = run(core, state, "scene_write", {"scene": one, "text": HARBOUR + "\n\nPOV MARA", "shots": [wide, close, taken]}, 5)
    assert state["scenes"][one]["shots"][:2] == [wide, close] and state["scenes"][one]["shots"][2] != taken


def test_fountain_round_trip_carries_the_ids_as_notes_and_the_pdf_never_prints_them(core):
    state, (one, two) = seeded(core)
    ids = state["scenes"][one]["shots"] + state["scenes"][two]["shots"]
    plain = core["fountain"].write(state, ids=False)
    assert f"WIDE ON THE QUAY [[shot {ids[0]}]]" in plain and f"ANGLE ON MARA [[shot {ids[2]}]]" in plain
    again, _ = core["ops"].import_state(core["fountain"].parse(plain), 1, "artist")
    order = core["schema"].scene_ids_in_order(again)
    assert again["scenes"][order[0]]["shots"] + again["scenes"][order[1]]["shots"] == ids
    assert again["scenes"][order[0]]["text"] == HARBOUR  # the note is not text
    # Hermes writes the whole script back with the notes: ids kept, a shot it adds gets a new one.
    agent = core["fountain"].write(state, ids=True).replace("Rain on the window.", "Rain.\n\nPOV THE DRIVER")
    state2, _ = run(core, state, "write_fountain", {"fountain": agent, "base": None}, 3)
    assert state2["scenes"][one]["shots"] == ids[:2] and state2["scenes"][two]["shots"][1] == ids[2]
    pdf = core["pdf"].write(state, core["fountain"].elements)["data"]
    assert b"sh-" not in pdf and b"[[" not in pdf


def test_fdx_round_trip_carries_the_ids_on_shot_paragraphs(core):
    state, (one, two) = seeded(core)
    ids = state["scenes"][one]["shots"] + state["scenes"][two]["shots"]
    text, _lost = core["fdx"].write(state)
    assert f'<Paragraph Type="Shot" ContinuoShot="{ids[0]}">' in text
    again, report = core["ops"].import_state(core["fdx"].parse(text), 1, "artist")
    order = core["schema"].scene_ids_in_order(again)
    assert again["scenes"][order[0]]["shots"] + again["scenes"][order[1]]["shots"] == ids
    assert again["scenes"][order[0]]["text"] == HARBOUR and "Shot" not in report["dropped"]["types"]


def test_a_scene_stored_before_shot_ids_reads_stable_derived_ids(core):
    state, (one, _two) = seeded(core)
    for scene in state["scenes"].values():
        del scene["shots"]
    core["schema"].validate_state(state)
    first = shots_of(core, state)
    assert first == shots_of(core, state) and all(SHOT_ID.fullmatch(i) for i, _n, _t in first)
    state, _ = run(core, state, "scene_write", {"scene": one, "text": HARBOUR + "\n\nThe end."}, 3)
    assert state["scenes"][one]["shots"] == [i for i, n, _t in first if n.startswith("1.")]


def test_shot_ids_are_validated(core):
    state, (one, two) = seeded(core)
    bad = {**state, "scenes": {**state["scenes"], one: {**state["scenes"][one], "shots": ["sh-1"]}}}
    with pytest.raises(core["schema"].ScriptError):
        core["schema"].validate_state(bad)
    twice = {**state, "scenes": {**state["scenes"], two: {**state["scenes"][two], "shots": [state["scenes"][one]["shots"][0]]}}}
    with pytest.raises(core["schema"].ScriptError):
        core["schema"].validate_state(twice)
