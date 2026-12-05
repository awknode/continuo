"""Charter Script decision 11 (lane p5c-scr, SCR-055): text before the first scene heading is not a scene.

A block whose text has no heading (the preamble: "Struktur: Cold Open + 5 Akte", the cast list) gets no
number, does not count and has no strip cell; scene numbers start at the first heading. Pages and eighths
are unchanged. Proven on the full test screenplay (REAL_SCRIPT, p14-bootsverleiherin.fountain) and on the committed fixture
p14-bootsverleih-preamble.fountain (the same shape: a preamble, 21 headings, 14 of them "INT. RATHAUS ...", printed with
the old numbering #2#..#22# that counted the preamble).
"""
from __future__ import annotations

import importlib
import io
import re
from pathlib import Path

import pytest

from tests.backend.test_script_store import load_script_core

FIX = Path(__file__).with_name("fixtures") / "script" / "p14-bootsverleih-preamble.fountain"
# the artist's original screenplay, read only (the scratch copy was pruned after 24 h idle)
# p14-sam (FRM-040): the full screenplay is the lane's own invented one (the artist's is not test material).
REAL_SCRIPT = Path(__file__).with_name("fixtures") / "script" / "p14-bootsverleiherin.fountain"


@pytest.fixture(scope="module")
def core():
    mods = load_script_core()
    for part in ("pages", "pdf", "fdx"):
        mods[part] = importlib.import_module(f"film_suite_script_core.{part}")
    return mods


def _imported(core, text: str) -> dict:
    state, _ = core["ops"].import_state(core["fountain"].parse(text), 1, "artist")
    return state


def _headed(core, state) -> list[str]:
    return [sid for sid in core["schema"].scene_ids_in_order(state) if core["schema"].heading_of(state["scenes"][sid]["text"])]


@pytest.mark.parametrize("source", [FIX, REAL_SCRIPT], ids=["fixture", "real-script"])
def test_preamble_has_no_number_and_numbers_start_at_the_first_heading(core, source):
    state = _imported(core, source.read_text(encoding="utf-8"))
    ids = core["schema"].scene_ids_in_order(state)
    first = ids[0]
    assert core["schema"].heading_of(state["scenes"][first]["text"]) is None  # the preamble is the first block
    derived = core["schema"].derive(state, core["fountain"].elements)
    headed = _headed(core, state)
    assert len(headed) == 21
    assert first not in derived["numbers"]
    assert [derived["numbers"][sid] for sid in headed] == [str(n) for n in range(1, 22)]
    assert len(derived["numbers"]) == 21
    # pages and eighths stay: the preamble keeps its page share
    assert first in derived["pages"]["scenes"]


def _as_printed(text: str) -> str:
    """The real screenplay as it was printed with the old numbering (#2#..#22#, the preamble counted): the original
    has no numbers, the printed copy this case was written against was pruned from scratch. Rebuilt the same way."""
    out, k = [], 1
    for line in text.splitlines():
        if re.match(r"^(INT\.|EXT\.|INT/EXT)", line) and not re.search(r"#\d+#\s*$", line):
            k += 1
            line = f"{line} #{k}#"
        out.append(line)
    return "\n".join(out) + "\n"


@pytest.mark.parametrize("source", [FIX, REAL_SCRIPT], ids=["fixture", "real-script"])
def test_exports_number_from_the_first_heading(core, source):
    raw = source.read_text(encoding="utf-8")
    state = _imported(core, _as_printed(raw) if source == REAL_SCRIPT else raw)
    headed = _headed(core, state)
    first_heading = core["schema"].heading_of(state["scenes"][headed[0]]["text"])
    text = core["fountain"].write(state, ids=False)
    assert f"{first_heading} #1#" in text
    assert "#22#" not in text and len(re.findall(r" #\d+#$", text, re.M)) == 21
    xml, _ = core["fdx"].write(state)
    numbers = re.findall(r'<Paragraph[^>]*Number="([^"]+)"', xml)
    assert numbers == [str(n) for n in range(1, 22)]
    made = core["pdf"].write(state, core["fountain"].elements)
    assert made["data"].startswith(b"%PDF")
    # The printed pages: scene numbers are marks at the heading's baseline, left (72 pt) and right (549 pt).
    run = re.compile(rb"BT /F\d 12 Tf ([\d.]+) ([\d.]+) Td \(((?:\\.|[^\\)])*)\) Tj ET")
    found = None
    for page in core["pdf"].layout_of(state, core["fountain"].elements)["pages"]:
        body = [(float(m[1]), float(m[2]), m[3].decode("latin1")) for m in run.finditer(b"\n".join(page.body))]
        head = next((r for r in body if r[2].startswith(first_heading.split(",")[0])), None)
        if head:
            marks = [(float(m[1]), float(m[2]), m[3].decode("latin1")) for m in run.finditer(b"\n".join(page.marks))]
            found = sorted((x, t) for x, y, t in marks if abs(y - head[1]) < 0.01)
            break
    assert found == [(72.0, "1"), (549.0, "1")], found


def test_unlocked_numbering_skips_a_block_without_heading(core):
    state = _imported(core, "Title: T\n\nStruktur: Cold Open\n\nINT. A - DAY\n\nOne.\n\nEXT. B - NIGHT\n\nTwo.\n")
    assert not state["numbers_locked"]
    ids = core["schema"].scene_ids_in_order(state)
    assert core["schema"].numbers(state) == {ids[1]: "1", ids[2]: "2"}


def test_locking_and_new_scenes_skip_the_preamble(core):
    state = _imported(core, "Title: T\n\nStruktur: Cold Open\n\nINT. A - DAY\n\nOne.\n")
    state, _, _ = core["ops"].apply(state, "numbers_lock", {"locked": True}, expected_revision=1, revision=2, by="artist")
    ids = core["schema"].scene_ids_in_order(state)
    assert state["scenes"][ids[0]]["number"] is None and state["scenes"][ids[1]]["number"] == "1"
    assert core["schema"].assign_locked_numbers(state) == []
    assert core["schema"].numbers(state) == {ids[1]: "1"}
