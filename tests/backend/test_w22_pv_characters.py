"""Lane w22-pv item 1 (SCR-078): a leading article before an introduced caps name is not part of the name.

Reference: Final Draft 13 / Highland 2 build the character list from the cues; the screenplay convention introduces a
character in caps in action ("A FERRYMAN (70s) coils a rope"). The article is English, not the name: the Sample film
must derive INES and FERRYMAN only (it derived a third, "A FERRYMAN", and Previz blocked two ferrymen).
"""
from __future__ import annotations

from pathlib import Path

import pytest

from tests.backend.test_script_store import load_script_core

ROOT = Path(__file__).resolve().parents[2]
SAMPLE = ROOT / "backend" / "film-suite" / "dashboard" / "samples" / "sample_film" / "script.fountain"


@pytest.fixture(scope="module")
def core():
    return load_script_core()


def derived(core, text: str):
    parsed = core["fountain"].parse(text)
    state, _ = core["ops"].import_state(parsed, 1, "artist")
    return state, core["schema"].derive(state, core["fountain"].elements)


def test_sample_film_derives_ines_and_ferryman_only(core):
    state, d = derived(core, SAMPLE.read_text(encoding="utf-8"))
    names = sorted(c["name"] for c in d["characters"])
    assert names == ["FERRYMAN", "INES"], names
    ferryman = next(c for c in d["characters"] if c["name"] == "FERRYMAN")
    first = core["schema"].scene_ids_in_order(state)[0]
    assert ferryman["introduced"] == first  # "A FERRYMAN (70s)" introduces FERRYMAN in scene 1


@pytest.mark.parametrize("line, expect", [
    ("A FERRYMAN (70s) coils a rope.", ["FERRYMAN"]),
    ("AN OLD SAILOR, 80, spits.", ["OLD SAILOR"]),
    ("THE KEEPER (60s) lights the lamp.", ["KEEPER"]),
    ("Then A MAN walks by.", []),  # no cue, no age: no character (unchanged)
])
def test_leading_article_is_not_part_of_the_name(core, line, expect):
    assert core["schema"].caps_names(line, set()) == expect


def test_article_before_a_cue_name_matches_the_cue(core):
    assert core["schema"].caps_names("A FERRYMAN coils a rope next to INES.", {"FERRYMAN", "INES"}) == ["FERRYMAN", "INES"]


def test_a_name_that_is_only_an_article_or_starts_with_one_by_cue_stays(core):
    # a cue that really begins with THE (a character named "THE BOSS") is matched whole, never cut
    assert core["schema"].caps_names("THE BOSS (50s) enters.", {"THE BOSS"}) == ["THE BOSS"]
    # a lone article with an age is no name
    assert core["schema"].caps_names("A (30s) enters.", set()) == []
