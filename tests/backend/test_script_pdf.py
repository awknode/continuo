"""PDF export and the script.changed push (lane w2-script, items 2 and 3).

* PDF: written by dashboard/script/pdf.py without a library, from the layout of pages.py.
  Read back with pypdf: the page count equals derived.pages.total and the first line of every
  page equals what pages.py says starts that page (the first row, or NAME (CONT'D) after a
  split speech), for every Fountain fixture we have; (MORE), page numbers, locked scene
  numbers left and right, the title page, Courier 12 on US Letter.
* /projects/script/export format pdf (agent tool continuo_script_export) writes
  exports/script/<name>-r<rev>.pdf and answers pages.
* script.changed: every saved write route announces {project_id, revision, by, scenes};
  refused and unchanged writes announce nothing.
"""
from __future__ import annotations

import importlib
import io
import re
from pathlib import Path

import pypdf
import pytest

from tests.backend.test_script_store import load_script_core
from tests.backend.test_script_verbs import add, api, env  # noqa: F401  (fixtures)
from tests.backend.test_push_events import Recorder

FIX = Path(__file__).with_name("fixtures") / "script"
FOUNTAINS = sorted((FIX / "opendraft-golden").glob("*.fountain")) + sorted((FIX / "real-apps").glob("*.fountain")) + [
    Path(__file__).parents[2] / "checks" / "fixtures" / "script" / "harbour.fountain"]


@pytest.fixture(scope="module")
def core():
    mods = load_script_core()
    for part in ("pages", "pdf"):
        mods[part] = importlib.import_module(f"film_suite_script_core.{part}")
    return mods


def _state(core, text: str, locked: bool = False) -> dict:
    state, _ = core["ops"].import_state(core["fountain"].parse(text), 1, "artist")
    if locked:
        state, _, _ = core["ops"].apply(state, "numbers_lock", {"locked": True}, expected_revision=1, revision=2, by="artist")
    return state


def _expected_firsts(core, state: dict) -> list[str]:
    """What pages.py says starts each page: the first printed row, then every break's row."""
    order = [sid for sid in core["schema"].scene_ids_in_order(state) if not state["scenes"][sid]["omitted"]]
    scenes = [{"id": sid, "elements": core["fountain"].elements(state["scenes"][sid]["text"])} for sid in order]
    result = core["pages"].paginate(scenes)
    m = core["pages"].metrics()

    def first_line(s, e, u):
        element = scenes[s]["elements"][e]
        if element.get("dual"):
            return core["pages"].wrap(element["text"], m["dual_cpl"].get(element["type"], 26))[0]
        return core["pages"].wrap(element["text"].split("\n")[u], m["cpl"].get(element["type"], 60))[0]

    firsts = []
    for s, scene in enumerate(scenes):
        for e, element in enumerate(scene["elements"]):
            if element["type"] != "page_break":
                firsts.append(first_line(s, e, 0))
                break
        if firsts:
            break
    for brk in result["breaks"]:
        firsts.append(f"{brk['more']} (CONT'D)" if brk["more"] else first_line(*brk["at"]))
    return firsts[: result["pages"]]


MARK_RE = re.compile(r"^(\d+\.|[A-Z]?\d+[A-Z]*( [A-Z]?\d+[A-Z]*)?)$")


def _lines(page, marks: bool = True) -> list[str]:
    """The page's text lines in drawing order; marks=False leaves out page and scene numbers
    (the writer draws them after the script text)."""
    lines = [line.strip() for line in (page.extract_text() or "").split("\n") if line.strip()]
    return lines if marks else [line for line in lines if not MARK_RE.match(line)]


@pytest.mark.parametrize("path", FOUNTAINS, ids=lambda p: p.stem)
def test_pdf_pages_and_first_lines_equal_pages_py(core, path):
    state = _state(core, path.read_text(encoding="utf-8"))
    derived = core["schema"].derive(state, core["fountain"].elements)["pages"]
    out = core["pdf"].write(state, core["fountain"].elements)
    reader = pypdf.PdfReader(io.BytesIO(out["data"]))
    body = reader.pages[1:] if out["title_page"] else reader.pages
    assert out["pages"] == derived["total"] == len(body), (out["pages"], derived["total"], len(body))
    want = _expected_firsts(core, state)
    got = [_lines(page)[0] if _lines(page) else "" for page in body]
    assert got == [w.strip() for w in want], path.stem


def _long_script() -> str:
    beats = "\n\n".join(f"Beat {i}, and the room keeps still." for i in range(1, 21))
    speech = "\n".join(f"Line {i} of what she says to him." for i in range(1, 70))
    return ("Title: Harbour\nCredit: written by\nAuthor: Test\nDraft date: 22.10.2026\n\n"
            f"INT. KITCHEN - NIGHT\n\n{beats}\n\nMARA\n(quietly)\n{speech}\n\n"
            "EXT. HARBOUR - DAWN\n\nGulls.\n\nMARA\nNow.\n\nJONAH ^\nNow!\n\n> CUT TO:\n\n> THE END <\n")


def test_pdf_more_contd_page_numbers_locked_numbers_and_title_page(core):
    state = _state(core, _long_script(), locked=True)
    out = core["pdf"].write(state, core["fountain"].elements)
    reader = pypdf.PdfReader(io.BytesIO(out["data"]))
    assert reader.pdf_header == "%PDF-1.4"
    derived = core["schema"].derive(state, core["fountain"].elements)["pages"]
    assert out["title_page"] is True and len(reader.pages) == out["pages"] + 1 == derived["total"] + 1 >= 3
    title = _lines(reader.pages[0])
    assert title[:3] == ["Harbour", "written by", "Test"] and title[-1] == "22.10.2026"
    body = [_lines(page, marks=False) for page in reader.pages[1:]]
    marks = [_lines(page)[len(_lines(page, marks=False)):] for page in reader.pages[1:]]
    split = [k for k in range(len(body) - 1) if body[k][-1] == "(MORE)"]
    assert split and all(body[k + 1][0] == "MARA (CONT'D)" for k in split), [b[-1] for b in body]
    assert "1." not in marks[0] and all(f"{k + 1}." in marks[k] for k in range(1, len(body))), ("page numbers from page 2 on", marks)
    for page in reader.pages:
        box = page.mediabox
        assert (float(box.width), float(box.height)) == (612, 792)
        fonts = {str(f["/BaseFont"]) for f in page["/Resources"]["/Font"].values()}
        assert fonts <= {"/Courier", "/Courier-Oblique", "/Courier-Bold", "/Courier-BoldOblique"}  # SCR-011: emphasis faces, base-14 only and "/FontFile" not in str(page["/Resources"])
    # Locked numbers print left (1.0 in) and right (7.625 in) of the heading, on its baseline.
    ops = re.findall(rb"/F\d (\d+) Tf ([\d.]+) ([\d.]+) Td \(((?:[^()\\]|\\.)*)\) Tj", reader.pages[1].get_contents().get_data())
    unescape = lambda t: re.sub(rb"\\(.)", rb"\1", t).decode("cp1252")  # noqa: E731
    seen = [(unescape(t), float(x), float(y), int(size)) for size, x, y, t in ops]
    heading = next(row for row in seen if row[0] == "INT. KITCHEN - NIGHT")
    numbers = sorted(row for row in seen if row[0] == "1")
    assert heading[1:] == (108.0, 708.0, 12)  # 1.5 in, first line (72 + 12 pt from the top)
    assert [n[1] for n in numbers] == [72.0, 549.0] and all(n[2] == heading[2] for n in numbers)
    # The cue at 3.5 in, dialogue at 2.5 in, parenthetical at 3.0 in.
    xs = {row[0]: row[1] for row in seen}
    assert (xs["MARA"], xs["(quietly)"], xs["Line 1 of what she says to him."]) == (252.0, 216.0, 180.0)


def test_unlocked_numbers_do_not_print_and_omitted_scenes_do_not_print(core):
    state = _state(core, "INT. A - DAY\n\nOne.\n\nINT. B - DAY\n\nTwo.\n")
    sid = core["schema"].scene_ids_in_order(state)[1]
    state, _, _ = core["ops"].apply(state, "scene_omit", {"scene": sid, "omitted": True}, expected_revision=1, revision=2, by="artist")
    text = _lines(pypdf.PdfReader(io.BytesIO(core["pdf"].write(state, core["fountain"].elements)["data"])).pages[0])
    assert text == ["INT. A - DAY", "One."]


def test_export_route_writes_the_pdf_and_answers_its_pages(env):  # noqa: F811
    first = add(env, "INT. KITCHEN - NIGHT\n\nMara waits.")
    add(env, "EXT. STREET - DAY\n\nJONAH\n" + "\n".join(f"Line {i}." for i in range(1, 61)))
    out = env.call("continuo_script_export", format="pdf")
    assert out["ok"], out
    data = out["data"]
    pages = env.call("continuo_script_read")["data"]["derived"]["pages"]
    assert data["file"] == f"exports/script/script-r{env.rev()}.pdf" and data["format"] == "pdf"
    assert data["pages"] == pages["total"] == 2 and data["title_page"] is False
    reader = pypdf.PdfReader(env.directory / data["file"])
    assert len(reader.pages) == 2 and data["bytes"] == (env.directory / data["file"]).stat().st_size
    assert _lines(reader.pages[0])[0] == "INT. KITCHEN - NIGHT" and _lines(reader.pages[1])[0] == "JONAH (CONT'D)"
    assert first in pages["scenes"]


# --- script.changed -------------------------------------------------------------------


@pytest.fixture
def heard(env):  # noqa: F811
    from unittest import mock
    recorder = Recorder()
    with mock.patch.object(env.api.film_events, "_send", recorder):
        yield recorder


def test_script_changed_is_a_contract_event(api):  # noqa: F811
    events = api.film_events
    assert "script.changed" in events.EVENTS
    recorder = Recorder()
    from unittest import mock
    with mock.patch.object(events, "_send", recorder):
        assert events.script_changed("prj_" + "1" * 32, 3, "hermes", ["s-0000000a", "s-0000000a", "C:/x"]) is True
        assert events.script_changed("C:/x", 3, "hermes") is False, "never a path"
        assert events.script_changed("prj_" + "1" * 32, 0, "artist") is False
        assert events.script_changed("prj_" + "1" * 32, 3, "someone") is False
        assert events.script_changed("prj_" + "1" * 32, 4, "artist", [f"s-{i:08x}" for i in range(80)]) is True
    payloads = [{k: v for k, v in p.items() if k != "at"} for _, p in recorder.events]
    assert payloads[0] == {"project_id": "prj_" + "1" * 32, "revision": 3, "by": "hermes", "scenes": ["s-0000000a"], "v": 1}
    assert len(payloads[1]["scenes"]) == 50


def test_every_script_write_route_announces_once_with_its_scenes(env, heard):  # noqa: F811
    pid = env.ref["project_id"]
    named = lambda: [(p["project_id"], p["revision"], p["by"], p["scenes"]) for p in heard.named("script.changed")]  # noqa: E731
    a = add(env, "INT. A - DAY\n\nOne.")
    b = add(env, "INT. B - DAY\n\nTwo.", by="hermes")
    assert named() == [(pid, 1, "artist", [a]), (pid, 2, "hermes", [b])]
    calls = [
        ("continuo_script_scene_write", {"scene": a, "text": "INT. A - NIGHT\n\nOne."}, [a]),
        ("continuo_script_scene_omit", {"scene": b, "omitted": True}, [b]),
        ("continuo_script_scene_omit", {"scene": b, "omitted": False}, [b]),
        ("continuo_script_move", {"items": [b], "at": {"index": 0}}, [b]),
        ("continuo_script_aside", {"scenes": [a], "aside": True}, [a]),
        ("continuo_script_aside", {"scenes": [a], "aside": False}, [a]),
        ("continuo_script_break_add", {"title": "ACT ONE", "at": {"index": 0}}, []),
        ("continuo_script_numbers", {"locked": True}, []),
        ("continuo_script_title_page", {"entries": [{"key": "Title", "value": "Harbour"}]}, []),
        ("continuo_script_card_place", {"scene": a, "x": 10.0, "y": 20.0}, [a]),
    ]
    for name, args, scenes in calls:
        before = len(named())
        out = env.call(name, expected_revision=env.rev(), by="hermes", **args)
        assert out["ok"], (name, out)
        assert named()[before:] == [(pid, env.rev(), "hermes", scenes)], name
    # Unchanged (same text) and refused (stale) writes announce nothing.
    before = len(named())
    same = env.call("continuo_script_scene_write", expected_revision=env.rev(), scene=a, text="INT. A - NIGHT\n\nOne.")
    stale = env.call("continuo_script_scene_write", expected_revision=1, scene=a, text="INT. A - X\n\nOne.")
    assert same["ok"] and stale["ok"] is False and named()[before:] == []
    # Whole-script write and import name what they touched.
    fountain = env.call("continuo_script_read", view="fountain")["data"]["fountain"]
    # w15-scr (SCR-072): the artist's write is the page's call (by="artist"); an agent call is Hermes'.
    out = env.call("continuo_script_write", expected_revision=env.rev(), fountain=fountain.replace("One.", "One, again."), by="artist")
    assert out["ok"], out
    assert named()[-1] == (pid, env.rev(), "artist", [a])
    out = env.call("continuo_script_import", expected_revision=env.rev(), format="fountain", text="INT. C - DAY\n\nThree.\n", by="artist")
    assert out["ok"], out
    assert named()[-1] == (pid, out["data"]["revision"], "artist", [])
    heard.check_contract(_Case())


class _Case:
    """The few unittest asserts Recorder.check_contract uses, for pytest functions."""

    def assertIn(self, a, b):  # noqa: N802
        assert a in b, (a, b)

    def assertTrue(self, a, msg=None):  # noqa: N802
        assert a, msg

    def assertEqual(self, a, b):  # noqa: N802
        assert a == b, (a, b)

    def assertIsInstance(self, a, t):  # noqa: N802
        assert isinstance(a, t)

    def assertNotIn(self, a, b):  # noqa: N802
        assert a not in b, (a, b)
