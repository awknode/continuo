"""Lane p5b-scr: one page engine for editor, PDF and Hermes (charter Script decision 4).

* SCR-017 / HER-008: the automatic (CONT'D) of a repeated speaker within a scene and the
  page-break (MORE)/(CONT'D) come from pages.py alone; derived.pages names every page start
  (breaks) and every automatic cue (contd); the PDF prints them on exactly those lines.
  A typed (CONT'D) stays as typed; the stored text never changes.
* SCR-011 rest: the PDF's document title is the plain title (no Fountain markers).
* SCR-010: Brick & Steel against Final Draft's PDF: the three (CONT'D) cues FD adds now match.
"""
from __future__ import annotations

import importlib
import re
import zlib

import pytest

from tests.backend.test_p5_scr_conformance import final_draft_rows, fixture, imported, pdf_of, pdf_rows
from tests.backend.test_script_store import load_script_core


@pytest.fixture(scope="module")
def core():
    loaded = load_script_core()
    for name in ("pages", "pdf", "fdx"):
        loaded[name] = importlib.import_module(f"film_suite_script_core.{name}")
    return loaded


def state_of(core, text, title=None, size=None):
    head = f"Title: {title}\n\n" if title else ""
    state, _ = imported(core, head + text)
    if size:
        state = {**state, "page_size": size}
    core["schema"].validate_state(state)
    return state


REPEAT = "INT. ROOM - DAY\n\nMARA\nHi.\n\nShe sits.\n\nMARA\nBetter.\n\nJONAS\nNo.\n\nMARA (CONT'D)\nTyped.\n"


def test_auto_contd_names_the_repeated_speaker_after_action(core):
    state = state_of(core, REPEAT)
    derived = core["schema"].derive(state, core["fountain"].elements)["pages"]
    sid = state["order"][0]
    elements = core["fountain"].elements(state["scenes"][sid]["text"])
    cues = [k for k, e in enumerate(elements) if e["type"] == "character"]
    # MARA (first) no; MARA after action yes; JONAS no; the typed (CONT'D) is not doubled.
    assert derived["contd"] == [{"scene": sid, "element": cues[1]}]
    assert "CONT'D" not in state["scenes"][sid]["text"].split("MARA (CONT'D)")[0]


def test_pdf_prints_the_automatic_contd_and_keeps_the_typed_one(core):
    state = state_of(core, REPEAT)
    rows = [text for _line, _x, text in pdf_rows(pdf_of(core, state)["data"])[0]]
    cues = [r for r in rows if r.startswith(("MARA", "JONAS"))]
    assert cues == ["MARA", "MARA (CONT'D)", "JONAS", "MARA (CONT'D)"], cues


def test_a_new_scene_or_speech_without_action_gets_no_contd(core):
    state = state_of(core, "INT. ROOM - DAY\n\nMARA\nHi.\n\nMARA\nAgain.\n\nEXT. YARD - DAY\n\nRain.\n\nMARA\nWet.\n")
    assert core["schema"].derive(state, core["fountain"].elements)["pages"]["contd"] == []


def test_derived_breaks_equal_the_pdf_page_starts_with_more_and_contd(core):
    speech = "\n".join(f"Line {i} of the speech." for i in range(30))
    beats = "\n".join(f"Beat {i}." for i in range(30))
    text = f"INT. ROOM - DAY\n\n{beats}\n\nMARA\n{speech}\n\n" + "\n\n".join(f"Action {i} goes on and on." for i in range(70))
    for size, lines in (("letter", 54), ("a4", 58)):
        state = state_of(core, text, size=size if size == "a4" else None)
        pages = core["schema"].derive(state, core["fountain"].elements)["pages"]
        assert pages["size"] == size and pages["lines_per_page"] == lines
        out = pdf_of(core, state)
        printed = pdf_rows(out["data"])
        assert out["pages"] == pages["total"] == len(printed) == len(pages["breaks"]) + 1 >= 3
        assert pages["breaks"][0]["more"] == "MARA" and all(b["more"] is None for b in pages["breaks"][1:])
        sid = state["order"][0]
        elements = core["fountain"].elements(state["scenes"][sid]["text"])
        for brk in pages["breaks"]:
            assert brk["scene"] == sid
            first = printed[brk["page"] - 1][0][2]
            if brk["more"]:
                assert first == "MARA (CONT'D)"
                last = printed[brk["page"] - 2][-1]
                assert last[2] == "(MORE)" and last[1] == 252.0
            else:
                unit = elements[brk["element"]]["text"].split("\n")[brk["unit"]]
                assert first == core["pages"].wrap(core["pages"].printed(unit), 60)[0].strip(), (size, brk, first)


def test_the_stored_text_never_gets_the_automatic_contd(core):
    state = state_of(core, REPEAT)
    sid = state["order"][0]
    assert core["fountain"].write(state, ids=False).count("(CONT'D)") == 1
    assert state["scenes"][sid]["text"].count("(CONT'D)") == 1


def test_pdf_document_title_is_plain(core):
    state = state_of(core, "INT. ROOM - DAY\n\nHi.\n", title="**DIE BOOTSVERLEIHERIN**")
    data = pdf_of(core, state)["data"]
    info = re.search(rb"/Title \(([^)]*)\)", data).group(1)
    assert info == b"DIE BOOTSVERLEIHERIN"
    assert core["pdf"].script_title(state) == "DIE BOOTSVERLEIHERIN"
    title_page = zlib.decompress(re.findall(rb"stream\n(.*?)\nendstream", data, re.S)[0])
    assert b"**" not in title_page and b"(DIE BOOTSVERLEIHERIN) Tj" in title_page


def test_brick_and_steel_contd_cues_match_final_draft(core):
    """SCR-010 table: FD prints STEEL (CONT'D) twice and COGNITO (CONT'D) once; so do we, on the same page lines."""
    state, _ = imported(core, fixture("brick-steel.fountain").decode("utf-8"))
    ours = pdf_rows(pdf_of(core, state)["data"], skip=1)
    fd = final_draft_rows()
    want = [(k, row[0], row[2]) for k, page in enumerate(fd) for row in page if "(CONT'D)" in row[2]]
    got = [(k, row[0], row[2]) for k, page in enumerate(ours) for row in page if "(CONT'D)" in row[2]]
    assert len(want) == 3 and got == want, (want, got)
