"""One page count everywhere (lane w1-editor, item 3): dashboard/script/pages.py.

* The shared cases (fixtures/script/pages/cases.json) that the editor's JS twin
  (desktop/film-suite/src/script/editor/pages.js, checks/script-editor.cjs) answers too:
  wrapping, a heading never alone at a page foot, (MORE)/(CONT'D) splits with at least two
  lines on each side, never ending a page on a parenthetical, a speech longer than a page,
  dual dialogue as one block, ``===``, the element columns.
* OpenDraft's own PDF exports (fixtures/script/pages/opendraft-pdf, MIT): with OpenDraft's
  page metrics our pagination turns the page where OpenDraft's PDF does, script by script.
* ``continuo_script_read`` answers ``derived.pages`` (total and per scene) from the same
  rules, omitted scenes excluded, and the count moves when a scene grows past a page.
"""
from __future__ import annotations

import importlib
import json
import re
from pathlib import Path

import pytest

from tests.backend.test_script_store import load_script_core
from tests.backend.test_script_verbs import add, api, env  # noqa: F401  (fixtures)

FIX = Path(__file__).with_name("fixtures") / "script"
CASES = json.loads((FIX / "pages" / "cases.json").read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def core():
    mods = load_script_core()
    mods["pages"] = importlib.import_module("film_suite_script_core.pages")
    return mods


@pytest.mark.parametrize("case", CASES["wrap"], ids=lambda c: repr(c["text"])[:30])
def test_wrap_matches_the_shared_cases(core, case):
    assert core["pages"].wrap(case["text"], case["cpl"]) == case["lines"]


@pytest.mark.parametrize("case", CASES["cases"], ids=lambda c: c["name"])
def test_paginate_matches_the_shared_cases(core, case):
    scenes = [{"id": s["id"], "elements": core["fountain"].elements(s["fountain"])} for s in case["scenes"]]
    metrics = core["pages"].metrics(**case.get("metrics", {}))
    assert core["pages"].paginate(scenes, metrics) == case["expect"]


def test_page_is_us_letter_courier_12_with_industry_columns(core):
    pages = core["pages"]
    assert pages.LINES_PER_PAGE == 54  # (11 in - 2 in margins) * 6 lines per inch
    assert pages.CPL["action"] == pages.CPL["heading"] == 60  # 1.5 in .. 7.5 in at 10 cpi
    assert (pages.CPL["character"], pages.CPL["dialogue"], pages.CPL["parenthetical"], pages.CPL["transition"]) == (40, 35, 25, 20)


# --- OpenDraft's PDF exports ----------------------------------------------------------

OPENDRAFT_METRICS = {"lines": 58, "cpl": {"heading": 62, "action": 62, "shot": 62, "character": 41, "dialogue": 36,
                                          "parenthetical": 26, "transition": 21, "lyric": 36}}
_TEXT_RE = re.compile(r'^text\("((?:[^"\\]|\\.)*)", ([\d.]+), ([\d.]+)')


def _pdf_pages(name: str) -> list[list[str]]:
    pages: list[list[str]] = [[]]
    for line in (FIX / "pages" / "opendraft-pdf" / f"{name}.pdf.txt").read_text(encoding="utf-8").splitlines():
        if line.startswith("addPage"):
            pages.append([])
        match = _TEXT_RE.match(line)
        if match and float(match.group(2)) > 100:  # scene numbers print in the margins
            pages[-1].append(match.group(1))
    return pages


# Per script: OpenDraft's page count and the first printed line of each later page; ours must
# agree. multicam-sitcom is the one known difference: OpenDraft's sitcom template starts every
# act on a new page; Fountain has no act element (the act imports as action "ACT ONE"), so our
# document has nothing that forces that page.
AGREE = ["dual-dialogue", "feature", "locked-omitted-scenes", "radio-play", "revisions", "split-speech"]


def _ours(core, name: str) -> tuple[dict, list[dict]]:
    parsed = core["fountain"].parse((FIX / "opendraft-golden" / f"{name}.fountain").read_text(encoding="utf-8"))
    scenes = [{"id": index, "elements": core["fountain"].elements(item["text"])}
              for index, item in enumerate(parsed["items"]) if item["kind"] == "scene" and not item["omitted"]]
    return core["pages"].paginate(scenes, core["pages"].metrics(**OPENDRAFT_METRICS)), scenes


@pytest.mark.parametrize("name", AGREE)
def test_our_page_breaks_agree_with_opendrafts_pdf(core, name):
    pdf = _pdf_pages(name)
    result, scenes = _ours(core, name)
    assert result["pages"] == len(pdf)
    for page, brk in zip(pdf[1:], result["breaks"]):
        s, e, u = brk["at"]
        element = scenes[s]["elements"][e]
        first = element["text"].split("\n")[u]
        expected = f"{brk['more']} (CONT'D)" if brk["more"] else first
        assert page[0] == expected or page[0] == first.upper(), (name, page[0], expected)
        if brk["more"]:
            assert page[1] == first[: len(page[1])]


def test_split_speech_turns_after_the_tenth_line_like_opendraft(core):
    result, _ = _ours(core, "split-speech")
    assert result["breaks"] == [{"page": 2, "at": [0, 3, 10], "more": "MARA", "within": False, "ended": 55}]
    # OpenDraft prints the heading at y=84 and (MORE) at y=744: 55 lines used, then (MORE).
    assert _pdf_pages("split-speech")[0][-1] == "(MORE)"


def test_the_one_known_difference_is_the_sitcom_act_page(core):
    result, _ = _ours(core, "multicam-sitcom")
    assert (result["pages"], len(_pdf_pages("multicam-sitcom"))) == (1, 2)
    assert _pdf_pages("multicam-sitcom")[0] == ["ACT ONE"]


# --- derived.pages through the agent tool ----------------------------------------------


def test_script_read_answers_derived_pages_total_and_per_scene(env):  # noqa: F811
    first = add(env, "INT. KITCHEN - NIGHT\n\nMara waits.")
    long_speech = "\n".join(f"Line {i}." for i in range(1, 61))  # 60 one-line rows
    second = add(env, "EXT. STREET - DAY\n\nJONAH\n" + long_speech)
    omitted = add(env, "INT. HALL - DAY\n\n" + "\n\n".join("Filler." for _ in range(80)))
    out = env.call("continuo_script_scene_omit", expected_revision=env.rev(), scene=omitted, omitted=True)
    assert out["ok"], out
    pages = env.call("continuo_script_read")["data"]["derived"]["pages"]
    assert pages["lines_per_page"] == 54
    # By hand: page 1 = scene 1 (3 lines) + heading, cue and 45 speech rows + (MORE) (53 used);
    # page 2 = JONAH (CONT'D) + 15 rows. Omitted scene excluded.
    assert pages["total"] == 2
    assert pages["scenes"][first] == {"from": 1, "to": 1, "eighths": 1}
    assert pages["scenes"][second]["from"] == 1 and pages["scenes"][second]["to"] == 2
    assert omitted not in pages["scenes"]
    # Growing scene 1 to 39 action paragraphs (26 on page 1 = 53 lines, 13 on page 2 = 25) moves
    # the count to 3 pages; 78 lines = 12 eighths of a 54-line page (rounded).
    grown = env.call("continuo_script_scene_write", expected_revision=env.rev(), scene=first,
                     text="INT. KITCHEN - NIGHT\n\n" + "\n\n".join(f"Beat {i}." for i in range(1, 40)))
    assert grown["ok"], grown
    again = env.call("continuo_script_read")["data"]["derived"]["pages"]
    assert again["total"] == 3 and again["scenes"][first] == {"from": 1, "to": 2, "eighths": 12}
