"""A move next to an act's edge keeps the scenes in that act (lane p12-scrb item 1).

Reference: Final Draft's Navigator / Scrite's structure: a scene dropped next to a scene joins that scene's act;
act breaks move only when the writer moves them. Charter script decision 14: an act line (``> AKT 2 <`` at the end
of a scene's text) is the act break for list and strip. So a move must never carry the act line along by accident:

* ``after X`` where X is the last scene of an act (X's text ends with the act line): the scenes go before that line.
* ``before Y`` where Y is the first scene of an act: the scenes go after the line (into Y's act).
* a moved scene that itself carries the act line leaves the line at its gap.
"""
from __future__ import annotations

from pathlib import Path

import pytest

from tests.backend.test_script_store import load_script_core

FIXTURE = Path(__file__).parent / "fixtures" / "script" / "p14-bootsverleih-acts.fountain"


@pytest.fixture(scope="module")
def core():
    return load_script_core()


def _state(core):
    state, _ = core["ops"].import_state(core["fountain"].parse(FIXTURE.read_text(encoding="utf-8")), 1, "artist")
    return state


def _scenes(core, state):
    """Numbered scenes in order (the preamble has no number)."""
    numbers = core["schema"].derive(state, core["fountain"].elements)["numbers"]
    return [sid for sid in core["schema"].scene_ids_in_order(state) if numbers.get(sid)]


def _acts(core, state):
    return {a["title"]: a["first_scene"] for a in core["schema"].derive(state, core["fountain"].elements)["acts"]}


def _move(core, state, items, at):
    state, result, changed = core["ops"].apply(state, "move", {"items": items, "at": at}, expected_revision=1, revision=2, by="artist")
    assert changed and "error" not in result
    return state


def _printed(core, state):
    """All scene texts in order without the act lines: the script's words must be unchanged by a move."""
    return sorted(core["fountain"].write(state, ids=False).replace("> AKT 2 <", "").split())


def test_drop_after_the_last_scene_of_an_act_stays_in_that_act(core):
    state = _state(core)
    s = _scenes(core, state)
    acts0 = _acts(core, state)
    assert acts0["AKT 1"] == s[1] and acts0["AKT 2"] == s[5]
    moved = _move(core, state, [s[1], s[2]], {"after": s[4]})
    after = _scenes(core, moved)
    assert after[:6] == [s[0], s[3], s[4], s[1], s[2], s[5]]
    acts = _acts(core, moved)
    assert acts["AKT 1"] == s[3], acts  # scenes 4, 5, 2, 3 are act 1
    assert acts["AKT 2"] == s[5], acts  # the act line still stands directly before scene 6
    assert moved["scenes"][s[2]]["text"].rstrip().endswith("> AKT 2 <")
    assert "AKT 2" not in moved["scenes"][s[4]]["text"]
    assert _printed(core, moved) == _printed(core, state)


def test_drop_before_the_first_scene_of_an_act_joins_that_act(core):
    state = _state(core)
    s = _scenes(core, state)
    moved = _move(core, state, [s[1], s[2]], {"before": s[5]})
    assert _scenes(core, moved)[:6] == [s[0], s[3], s[4], s[1], s[2], s[5]]
    acts = _acts(core, moved)
    assert acts["AKT 1"] == s[3] and acts["AKT 2"] == s[1], acts  # 2, 3 open act 2 (dropped next to its first scene)
    assert moved["scenes"][s[4]]["text"].rstrip().endswith("> AKT 2 <")


def test_moving_the_scene_that_carries_the_act_line_leaves_the_line_at_its_gap(core):
    state = _state(core)
    s = _scenes(core, state)
    moved = _move(core, state, [s[4]], {"after": s[7]})  # scene 5 (ends with > AKT 2 <) into act 2
    after = _scenes(core, moved)
    assert after[:8] == [s[0], s[1], s[2], s[3], s[5], s[6], s[7], s[4]]
    acts = _acts(core, moved)
    assert acts["AKT 1"] == s[1] and acts["AKT 2"] == s[5], acts  # act 2 still starts at scene 6
    assert moved["scenes"][s[3]]["text"].rstrip().endswith("> AKT 2 <")
    assert _printed(core, moved) == _printed(core, state)


def test_a_move_inside_one_act_touches_no_text(core):
    state = _state(core)
    s = _scenes(core, state)
    moved = _move(core, state, [s[1]], {"after": s[3]})
    assert all(moved["scenes"][sid]["text"] == state["scenes"][sid]["text"] for sid in state["scenes"])


def test_a_move_in_an_order_with_a_stored_act_break_keeps_working(core):
    """A stored act break ({break: act} in the order, Fountain ``# ACT ONE``) is not text: the move only reorders."""
    text = "# ACT ONE\n\nINT. A - DAY\n\nOne.\n\nINT. B - DAY\n\nTwo.\n\nINT. C - DAY\n\nThree.\n"
    state, _ = core["ops"].import_state(core["fountain"].parse(text), 1, "artist")
    s = core["schema"].scene_ids_in_order(state)
    assert any(type(item) is dict for item in state["order"])
    moved = _move(core, state, [s[2]], {"before": s[1]})
    assert core["schema"].scene_ids_in_order(moved) == [s[0], s[2], s[1]]
    assert type(moved["order"][0]) is dict
    moved = _move(core, state, [s[0]], {"after": s[2]})
    assert core["schema"].scene_ids_in_order(moved) == [s[1], s[2], s[0]]
