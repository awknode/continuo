"""Scene numbers like Final Draft (lane p12-scr item 4, SCR-069/SCR-060).

Reference: Final Draft's Scene Numbers dialog, "Keep Existing Numbers" [FD-NUM]: with numbers locked, a scene
inserted between 3 and 4 becomes 3A; a second one after 3A becomes 3B; the PDF prints 3A left (1.0 in) and right
(7.625 in) of the heading on its baseline; the Fountain export keeps ``#3A#``; unlocking renumbers plainly 1..N
and the export then carries no forced numbers.
"""
from __future__ import annotations

import importlib
import io
import re

import pypdf
import pytest

from tests.backend.test_script_store import load_script_core

SCRIPT = "".join(f"INT. ROOM {n} - DAY\n\nSomeone waits in room {n}.\n\n" for n in range(1, 7))


@pytest.fixture(scope="module")
def core():
    mods = load_script_core()
    for part in ("pages", "pdf"):
        mods[part] = importlib.import_module(f"film_suite_script_core.{part}")
    return mods


def _locked(core):
    state, _ = core["ops"].import_state(core["fountain"].parse(SCRIPT), 1, "artist")
    state, _, _ = core["ops"].apply(state, "numbers_lock", {"locked": True}, expected_revision=1, revision=2, by="artist")
    return state


def _insert_after(core, state, sid, text, revision):
    state, result, _ = core["ops"].apply(state, "scene_add", {"text": text, "at": {"after": sid}}, expected_revision=revision - 1, revision=revision, by="artist")
    return state, result["scene"]


def _pdf_rows(core, state, heading):
    out = core["pdf"].write(state, core["fountain"].elements)
    reader = pypdf.PdfReader(io.BytesIO(out["data"]))
    unescape = lambda t: re.sub(rb"\\(.)", rb"\1", t).decode("cp1252")  # noqa: E731
    for page in reader.pages:
        ops = re.findall(rb"/F\d (\d+) Tf ([\d.]+) ([\d.]+) Td \(((?:[^()\\]|\\.)*)\) Tj", page.get_contents().get_data())
        seen = [(unescape(t), float(x), float(y)) for _size, x, y, t in ops]
        hit = [row for row in seen if row[0] == heading]
        if hit:
            return hit[0], seen
    raise AssertionError(f"{heading} not printed")


def test_locked_insert_between_3_and_4_is_3A_then_3B(core):
    state = _locked(core)
    ids = core["schema"].scene_ids_in_order(state)
    assert [core["schema"].numbers(state)[sid] for sid in ids] == ["1", "2", "3", "4", "5", "6"]
    state, new = _insert_after(core, state, ids[2], "INT. CORRIDOR - DAY\n\nA door.", 3)
    state, newer = _insert_after(core, state, new, "INT. STAIRS - DAY\n\nSteps.", 4)
    shown = core["schema"].numbers(state)
    order = core["schema"].scene_ids_in_order(state)
    assert [shown[sid] for sid in order] == ["1", "2", "3", "3A", "3B", "4", "5", "6"]
    assert state["scenes"][new]["number"] == "3A" and state["scenes"][newer]["number"] == "3B"


def test_locked_3A_prints_left_and_right_and_fountain_keeps_it(core):
    state = _locked(core)
    ids = core["schema"].scene_ids_in_order(state)
    state, _new = _insert_after(core, state, ids[2], "INT. CORRIDOR - DAY\n\nA door.", 3)
    heading, seen = _pdf_rows(core, state, "INT. CORRIDOR - DAY")
    marks = sorted(row for row in seen if row[0] == "3A")
    assert [m[1] for m in marks] == [72.0, 549.0] and all(m[2] == heading[2] for m in marks), (heading, marks)
    text = core["fountain"].write(state, ids=False)
    assert "INT. CORRIDOR - DAY #3A#" in text and "INT. ROOM 4 - DAY #4#" in text, text
    # Read back: the export keeps the locked numbers (round trip).
    back, _ = core["ops"].import_state(core["fountain"].parse(text), 1, "artist")
    order = core["schema"].scene_ids_in_order(back)
    assert back["numbers_locked"] is True and [core["schema"].numbers(back)[sid] for sid in order] == ["1", "2", "3", "3A", "4", "5", "6"]


def test_unlock_renumbers_plainly(core):
    state = _locked(core)
    ids = core["schema"].scene_ids_in_order(state)
    state, _new = _insert_after(core, state, ids[2], "INT. CORRIDOR - DAY\n\nA door.", 3)
    state, result, _ = core["ops"].apply(state, "numbers_lock", {"locked": False}, expected_revision=3, revision=4, by="artist")
    order = core["schema"].scene_ids_in_order(state)
    assert state["numbers_locked"] is False
    assert [core["schema"].numbers(state)[sid] for sid in order] == ["1", "2", "3", "4", "5", "6", "7"]
    text = core["fountain"].write(state, ids=False)
    assert "#3A#" not in text and not re.search(r"#\d+[A-Z]?#", text), text
    _heading, seen = _pdf_rows(core, state, "INT. CORRIDOR - DAY")
    assert not any(row[0] in {"3A", "4"} and row[1] in (72.0, 549.0) for row in seen)
