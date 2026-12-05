"""Lane p13-scr item 1 (SCR-009) + item 2 (SCR-058): derived.characters recognises the characters from the text.

Reference: Final Draft 13 / Highland 2 / Arc Studio build the character list from the cues (MARA, MARA (V.O.),
MARA (CONT'D) are one character, charter Script decision 1), and the screenplay convention sets a character's first
appearance in action in caps. Each entry carries ``speaks`` (scenes with a cue) and ``introduced`` (the scene of the
first caps introduction in action, or None); headings, transitions, centered lines and dialogue never introduce.
"""
from __future__ import annotations

from pathlib import Path

import pytest

from tests.backend.test_script_store import load_script_core


@pytest.fixture(scope="module")
def core():
    return load_script_core()


def derived(core, text: str):
    parsed = core["fountain"].parse(text)
    state, _ = core["ops"].import_state(parsed, 1, "artist")
    order = core["schema"].scene_ids_in_order(state)
    return state, order, core["schema"].derive(state, core["fountain"].elements)


def by_name(d):
    return {c["name"]: c for c in d["characters"]}


SCRIPT = (
    "INT. HARBOUR OFFICE - DAY\n\n"
    "MARA (30s), tired, files papers. JONAS waits at the door.\n\n"
    "MARA\nYou kept the boat.\n\n"
    "JONAS (V.O.)\nSomeone had to.\n\n"
    "MARA (CONT'D)\nI SAID NO.\n\n"
    "CUT TO:\n\n"
    "EXT. QUAY - NIGHT\n\n"
    "The boat. OLD PETE, 70, coils a rope. MARA watches.\n\n"
    "> AKT 2 <\n\n"
    "INT. NEW ROOM - DAY\n\n"
    "Nobody here.\n"
)


def test_cue_extensions_and_contd_fold_into_one_character(core):
    _, order, d = derived(core, SCRIPT)
    chars = by_name(d)
    assert chars["MARA"]["lines"] == 2
    assert chars["JONAS"]["lines"] == 1
    assert chars["MARA"]["speaks"] == [order[0]]
    assert chars["JONAS"]["speaks"] == [order[0]]
    assert not any("(" in name for name in chars)


def test_caps_introduction_in_action_is_recognised_once(core):
    _, order, d = derived(core, SCRIPT)
    chars = by_name(d)
    assert chars["MARA"]["introduced"] == order[0]
    assert chars["JONAS"]["introduced"] == order[0]
    # OLD PETE never speaks: found from his caps introduction with the age convention.
    assert chars["OLD PETE"]["introduced"] == order[1]
    assert chars["OLD PETE"]["speaks"] == []
    assert chars["OLD PETE"]["lines"] == 0
    assert order[1] in chars["OLD PETE"]["scenes"]
    # A later caps mention is a presence, never a second introduction.
    assert order[1] in chars["MARA"]["scenes"]


def test_no_false_positive_from_heading_transition_centered_or_dialogue(core):
    _, _, d = derived(core, SCRIPT)
    names = set(by_name(d))
    for wrong in ("INT", "HARBOUR OFFICE", "QUAY", "NIGHT", "CUT TO", "AKT 2", "AKT", "I SAID NO", "NEW ROOM", "SAID"):
        assert wrong not in names, wrong
    assert names == {"MARA", "JONAS", "OLD PETE"}


def test_shouted_words_and_sounds_in_action_are_not_characters(core):
    text = ("INT. ROOM - DAY\n\nA LOUD BANG. The door FLIES open. MARLEN steps in.\n\n"
            "MARLEN\nHello.\n\nSFX: A DOOR CREAKS.\n")
    _, order, d = derived(core, text)
    assert set(by_name(d)) == {"MARLEN"}
    assert by_name(d)["MARLEN"]["introduced"] == order[0]


def test_the_artists_script_scene_three_names_marlen_herr_vossen_birgit(core):
    # The lane's own invented test screenplay (p14-sam FRM-040; the shape of the artist's: preamble + 21 scenes).
    real = Path(__file__).with_name("fixtures") / "script" / "p14-bootsverleiherin.fountain"
    if not real.is_file():
        pytest.fail(f"the artist's script copy is missing: {real}")
    state, order, d = derived(core, real.read_text(encoding="utf-8"))
    numbers = d["numbers"]
    # The artist's scene 3 is the heading he numbered #3# (his file starts at #2#; unlocked numbers are re-counted).
    sid = next(s for s in order if state["scenes"][s]["text"].startswith("INT. BOOTSVERLEIH, KESSEL - TAG 1, MORGEN"))
    present = [c["name"] for c in d["characters"] if sid in c["speaks"] or c["introduced"] == sid]
    assert set(present) == {"MARLEN", "HERR VOSSEN", "BIRGIT"}
    # The preamble (text before the first heading) is not a scene: nobody is in it.
    pre = [s for s in order if s not in numbers]
    for c in d["characters"]:
        assert not set(c["scenes"]) & set(pre), c["name"]
