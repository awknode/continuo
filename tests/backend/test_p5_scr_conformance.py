"""Lane p5-scr: Fountain and FDX to the spec, measured on the official sample (Brick & Steel).

Fixtures: tests/backend/fixtures/script/real-apps/brick-steel.{fountain,fdx,pdf} (fountain.io
downloads; the PDF is Final Draft's own output; sha256 checked below). Each test names its
register row; the probes are the rows' probes.
"""
from __future__ import annotations

import hashlib
import importlib
import io
import re
import zlib
from pathlib import Path

import pytest

from tests.backend.test_script_store import load_script_core

REAL = Path(__file__).with_name("fixtures") / "script" / "real-apps"
SHA = {
    "brick-steel.fountain": "38d51ad8307f46493835d395f76840ba9f93ad7e38d2a51a52a8455ce431c1b1",
    "brick-steel.fdx": "c242f797a33ba55ad121fec758b001738f7bee46c4b170a6f5b7582d9aa8ceed",
    "brick-steel.pdf": "aed4885984842b41e5af61207e745351f59b73e967f5c151bc8ecaf3ee422764",
}


@pytest.fixture(scope="module")
def core():
    mods = load_script_core()
    for part in ("fdx", "pdf", "pages"):
        mods[part] = importlib.import_module(f"film_suite_script_core.{part}")
    return mods


def fixture(name: str) -> bytes:
    data = (REAL / name).read_bytes()
    assert hashlib.sha256(data).hexdigest() == SHA[name], f"{name} is not the official sample"
    return data


def imported(core, text, kind="fountain"):
    parsed = (core["fdx"] if kind == "fdx" else core["fountain"]).parse(text)
    return core["ops"].import_state(parsed, 1, "artist")


def pdf_streams(data: bytes) -> bytes:
    """Every page content stream of one of our PDFs, inflated."""
    out = b""
    for match in re.finditer(rb"stream\n(.*?)\nendstream", data, re.S):
        out += zlib.decompress(match.group(1)) + b"\n"
    return out


def pdf_of(core, state):
    return core["pdf"].write(state, core["fountain"].elements)


def scene_state(core, text):
    state, _ = imported(core, text)
    return state


# --- item 1: Fountain to the spec --------------------------------------------------------


def test_scr043_notes_never_print_but_survive_the_round_trip(core):
    text = "EXT. YARD - DAY\n\nThe gate opens. [[a note]]\n\n[[a whole note line]]\n\nMARA\nHello. [[say it softly]]\n"
    state = scene_state(core, text)
    sid = state["order"][0]
    assert "[[a note]]" in state["scenes"][sid]["text"]  # kept in the document
    data = pdf_streams(pdf_of(core, state)["data"])
    assert b"a note" not in data and b"[[" not in data and b"say it softly" not in data
    assert b"(The gate opens.) Tj" in data and b"(Hello.) Tj" in data
    # the page engine does not count a line that holds only a note
    with_note = core["schema"].derive(state, core["fountain"].elements)["pages"]
    plain = core["schema"].derive(scene_state(core, "EXT. YARD - DAY\n\nThe gate opens.\n\nMARA\nHello.\n"), core["fountain"].elements)["pages"]
    assert with_note["scenes"][sid]["eighths"] == list(plain["scenes"].values())[0]["eighths"]
    lines = core["pages"].paginate([{"id": sid, "elements": core["fountain"].elements(state["scenes"][sid]["text"])}])
    assert lines["pages"] == 1
    # round trip: Fountain export keeps the notes
    again = core["fountain"].write(state, ids=False)
    assert "The gate opens. [[a note]]" in again and "[[a whole note line]]" in again


def test_scr044_two_space_line_keeps_the_dialogue(core):
    parts = core["fountain"].elements("BOB\nFirst line.\n  \nSecond line.")
    assert [p["type"] for p in parts] == ["character", "dialogue"]
    assert parts[1]["text"] == "First line.\n\nSecond line."
    # through the importer and the stored text the two spaces survive
    state = scene_state(core, "INT. ROOM - DAY\n\nBOB\nFirst line.\n  \nSecond line.\n")
    text = state["scenes"][state["order"][0]]["text"]
    assert "First line.\n  \nSecond line." in text
    assert [p["type"] for p in core["fountain"].elements(text)] == ["heading", "character", "dialogue"]
    # the PDF prints both lines with an empty line between them (one speech)
    data = pdf_streams(pdf_of(core, state)["data"]).decode("latin-1")
    ys = [float(m.group(1)) for m in re.finditer(r"([\d.]+) Td \((?:First|Second) line\.\) Tj", data)]
    assert len(ys) == 2 and ys[0] - ys[1] == 24


def test_scr045_backslash_escape_is_honoured(core):
    parts = core["fountain"].elements("He said \\*not bold\\* and \\_plain\\_.")
    assert core["fountain"].printed(parts[0]["text"]) == "He said *not bold* and _plain_."
    state = scene_state(core, "INT. ROOM - DAY\n\nHe said \\*not bold\\*.\n")
    data = pdf_streams(pdf_of(core, state)["data"])
    assert b"(He said *not bold*.) Tj" in data and b"\\\\" not in data
    # the stored text keeps the escape (round trip)
    assert "\\*not bold\\*" in core["fountain"].write(state, ids=False)


def test_scr046_sections_of_any_depth_are_kept(core):
    text = "# ACT ONE\n\n## Sequence: the yard\n\n### Beat: gate\n\nEXT. YARD - DAY\n\nThe gate.\n"
    parsed = core["fountain"].parse(text)
    assert parsed["dropped"]["sections"] == []
    state, _ = core["ops"].import_state(parsed, 1, "artist")
    breaks = [(item["title"], item.get("level", 1)) for item in state["order"] if isinstance(item, dict)]
    assert breaks == [("ACT ONE", 1), ("Sequence: the yard", 2), ("Beat: gate", 3)]
    out = core["fountain"].write(state, ids=False)
    assert "# ACT ONE\n\n## Sequence: the yard\n\n### Beat: gate\n\nEXT. YARD - DAY" in out
    data = pdf_streams(pdf_of(core, state)["data"])
    assert b"Sequence" not in data and b"ACT ONE" not in data  # sections never print
    again, _ = core["ops"].import_state(core["fountain"].parse(out), 1, "artist")
    assert [(i["title"], i.get("level", 1)) for i in again["order"] if isinstance(i, dict)] == breaks


def test_brick_and_steel_fountain_imports_to_the_spec(core):
    state, report = imported(core, fixture("brick-steel.fountain").decode("utf-8"))
    scenes = [state["scenes"][sid] for sid in state["order"] if isinstance(sid, str)]
    assert len(scenes) == 8 and report["dropped"]["sections"] == []
    kinds = [p["type"] for s in scenes for p in core["fountain"].elements(s["text"])]
    assert kinds.count("centered") == 3 and kinds.count("transition") == 7
    assert [k["key"] for k in state["title_page"]] == ["Title", "Credit", "Author", "Source", "Draft date", "Contact"]
    data = pdf_streams(pdf_of(core, state)["data"])
    for marker in (b"*Did you know", b"_Permanently_", b"_Steel", b"**", b"[["):
        assert marker not in data


# --- item 2: FDX to the spec ---------------------------------------------------------------


def kinds_of(core, state):
    """Per printed element in order: (type, dual flag)."""
    out = []
    for sid in state["order"]:
        if isinstance(sid, str):
            out += [(p["type"], bool(p.get("dual"))) for p in core["fountain"].elements(state["scenes"][sid]["text"])]
    return out


def test_scr048_centred_text_survives_fdx(core):
    state, _ = imported(core, fixture("brick-steel.fdx"), "fdx")
    via_fountain, _ = imported(core, fixture("brick-steel.fountain").decode("utf-8"))
    last = state["scenes"][[s for s in state["order"] if isinstance(s, str)][-1]]["text"]
    assert last.rstrip().endswith("> THE END <")
    assert ("centered", False) in kinds_of(core, state)
    # Both files of the sample give the same element sequence, dual flags and centred text included.
    assert kinds_of(core, state) == kinds_of(core, via_fountain)
    written, _ = core["fdx"].write(state)
    assert re.search(r'<Paragraph Type="Action" Alignment="Center">\s*<Text>THE END</Text>', written)
    again, _ = imported(core, written, "fdx")
    assert kinds_of(core, again) == kinds_of(core, state)


def test_scr049_text_styles_come_in_and_go_out(core):
    state, _ = imported(core, fixture("brick-steel.fdx"), "fdx")
    text = "\n".join(state["scenes"][s]["text"] for s in state["order"] if isinstance(s, str))
    assert "*Did you know Brick and Steel are retired?*" in text
    assert "_Permanently_." in text
    assert "_Steel’s face FILLS the _" not in text and "_Steel’s face FILLS the *Leupold* *Mark 4*" not in text
    runs = core["fountain"].printed(text)
    assert "*" not in runs.replace("\*", "") and "_Permanently_" not in runs
    title = next(e["value"] for e in state["title_page"] if e["key"] == "Title")
    assert title.split("\n")[0] == "_**BRICK AND STEEL**_"  # Bold+Underline+AllCaps
    written, _ = core["fdx"].write(state)
    assert re.search(r'<Text Style="Italic">Did you know Brick and Steel are retired\?</Text>', written)
    assert re.search(r'<Text Style="Underline">Permanently</Text>', written)
    assert re.search(r'<Text Style="Bold\+Underline">BRICK AND STEEL</Text>', written)
    again, _ = imported(core, written, "fdx")
    assert [again["scenes"][s]["text"] for s in again["order"] if isinstance(s, str)] == \
        [state["scenes"][s]["text"] for s in state["order"] if isinstance(s, str)]


def test_scr050_title_page_keys_both_ways(core):
    keys = ["Title", "Credit", "Author", "Source", "Draft date", "Contact"]
    state, _ = imported(core, fixture("brick-steel.fdx"), "fdx")
    page = {e["key"]: core["fountain"].printed(e["value"]) for e in state["title_page"]}
    assert list(page) == keys
    assert page["Credit"] == "Written by" and page["Author"] == "Stu Maschwitz" and page["Source"] == "Story by KTM"
    assert page["Draft date"] == "1/27/2012" and page["Contact"].split("\n") == ["Next Level Productions", "1588 Mission Dr.", "Solvang, CA 93463"]
    via_fountain, _ = imported(core, fixture("brick-steel.fountain").decode("utf-8"))
    assert [e["key"] for e in via_fountain["title_page"]] == keys
    written, _ = core["fdx"].write(via_fountain)
    again, _ = imported(core, written, "fdx")
    assert again["title_page"] == via_fountain["title_page"]


def test_scr051_page_break_notes_and_aside_scenes_go_out(core):
    text = ("EXT. YARD - DAY\n\nThe gate. [[check the gate]]\n\n===\n\nThe dog.\n\n"
            "/*\nINT. SHED - NIGHT\n\nA cut scene. [[maybe later]]\n*/\n")
    state, _ = imported(core, text)
    written, lost = core["fdx"].write(state)
    assert lost["aside_not_exported"] == 0
    assert re.search(r'<Paragraph Type="Action" StartsNewPage="Yes">\s*<Text>The dog\.</Text>', written)
    assert "<ScriptNotes>" in written and "check the gate" in written and "maybe later" in written
    assert "<ContinuoAside>" in written and "INT. SHED - NIGHT" in written
    again, report = imported(core, written, "fdx")
    yard = again["scenes"][again["order"][0]]["text"]
    assert yard == "EXT. YARD - DAY\n\nThe gate. [[check the gate]]\n\n===\n\nThe dog."
    aside = core["schema"].aside_ids(again)
    assert [again["scenes"][s]["text"] for s in aside] == ["INT. SHED - NIGHT\n\nA cut scene. [[maybe later]]"]
    assert report["dropped"]["script_notes"] == 0


# --- item 3: emphasis prints as it reads (SCR-011) ----------------------------------------


def test_scr011_pdf_prints_emphasis_without_markers(core):
    state = scene_state(core, "INT. KITCHEN - DAY\n\nSteam rises. **BOLD** and *it* here, _under_ and ***both***; a lone * stays, \*so\* does this.\n")
    data = pdf_streams(pdf_of(core, state)["data"])
    assert b"/F3 12 Tf 201.60 684.00 Td (BOLD) Tj" in data       # Courier-Bold, x = 108 + 13 ch
    assert b"/F2 12 Tf 266.40 684.00 Td (it) Tj" in data         # Courier-Oblique
    assert b"/F1 12 Tf 331.20 684.00 Td (under) Tj" in data      # underline: regular face …
    assert b"0.6 w 331.20 682.20 m 367.20 682.20 l S" in data      # … and a stroke under its 5 characters
    assert b"/F4 12 Tf 403.20 684.00 Td (both) Tj" in data       # Courier-BoldOblique
    assert b"**" not in data and b"(*it*)" not in data and b"_under_" not in data
    assert b"(; a lone *) Tj" in data and b"(stays, *so* does this.) Tj" in data and b"\\\\" not in data
    full = pdf_of(core, state)["data"]
    assert b"/BaseFont /Courier-Bold " in full and b"/BaseFont /Courier-BoldOblique " in full
    # the wrap is that of the printed text: 54 characters = 1 line, not the 2 the raw 98 would need
    long = scene_state(core, "INT. A - DAY\n\n" + "**word** " * 11 + "\n")
    raw = long["scenes"][long["order"][0]]["text"].split("\n")[2]
    assert len(core["pages"].wrap(raw, 60)) == 2 and len(core["pages"].wrap(core["pages"].printed(raw), 60)) == 1
    assert core["schema"].derive(long, core["fountain"].elements)["pages"]["scenes"][long["order"][0]]["eighths"] == 1


# --- item 4: one page engine, US Letter and A4 (SCR-018/041/047), measured against Final Draft ---


def pdf_rows(data: bytes, skip: int = 0) -> list[list[tuple[int, float, str]]]:
    """Per page of one of our PDFs: (script line 1..n, left x in pt, text of the line), read
    from the content streams (runs on one baseline joined left to right); page numbers excluded."""
    heights = [int(h) for h in re.findall(rb"/MediaBox \[0 0 \d+ (\d+)\]", data)]
    pages = []
    for k, stream in enumerate(re.findall(rb"stream\n(.*?)\nendstream", data, re.S)):
        if k < skip:
            continue
        rows: dict[int, list[tuple[float, str]]] = {}
        for x, y, text in re.findall(rb"BT /F\d 12 Tf ([\d.]+) ([\d.]+) Td \(((?:\\.|[^\\)])*)\) Tj", zlib.decompress(stream)):
            if not x:
                continue
            value = re.sub(rb"\\(.)", rb"\1", text).decode("cp1252")
            rows.setdefault(round(heights[k] - float(y)), []).append((float(x), value))
        out = []
        for top in sorted(rows):
            if top < 72:
                continue
            parts = sorted(rows[top])
            out.append((round((top - 72) / 12), round(parts[0][0], 1), "".join(t for _x, t in parts).strip()))
        pages.append(out)
    return pages


def final_draft_rows():
    """Final Draft's own PDF of the sample (its baselines count from the bottom: y = 792 - top)."""
    import pypdf
    reader = pypdf.PdfReader(io.BytesIO(fixture("brick-steel.pdf")))
    pages = []
    for page in reader.pages[1:]:
        rows: dict[int, list[tuple[float, str]]] = {}

        def visit(text, _cm, tm, _fd, _fs):
            if text.strip():
                rows.setdefault(round(tm[5]), []).append((tm[4], text))
        page.extract_text(visitor_text=visit)
        pages.append([(round((y - 69) / 12), round(sorted(rows[y])[0][0], 1), "".join(t for _x, t in sorted(rows[y])).strip().replace("\u2019", "'"))
                      for y in sorted(rows) if y > 60])
    return pages


def test_scr047_letter_page_breaks_equal_final_drafts_pdf(core):
    """Brick & Steel in US Letter: our PDF has Final Draft's page count, the same first and last
    line on every page, and every element's left edge within one character (7.2 pt)."""
    state, _ = imported(core, fixture("brick-steel.fountain").decode("utf-8"))
    ours = pdf_rows(pdf_of(core, state)["data"], skip=1)
    theirs = final_draft_rows()
    assert len(ours) == len(theirs) == 4
    for k, (a, b) in enumerate(zip(theirs, ours), start=1):
        assert a[0][2] == b[0][2], (k, "first line", a[0], b[0])
        assert a[-1][2] == b[-1][2], (k, "last line", a[-1], b[-1])
    # left edge per element type (Heading/Action 108, Dialogue 180, Character 252) within 7.2 pt
    for text, x in (("EXT. BRICK'S PATIO - DAY", 108), ("Beer's ready!", 180), ("BRICK", 252), ("CUT TO:", 462)):
        mine = next(row for page in ours for row in page if row[2] == text)
        fd = next(row for page in theirs for row in page if row[2] == text)
        assert abs(mine[1] - fd[1]) <= 7.2 and abs(fd[1] - x) <= 7.2, (text, mine, fd)
    assert core["schema"].derive(state, core["fountain"].elements)["pages"]["total"] == 4


def test_scr018_editor_pdf_and_hermes_break_on_the_same_lines(core):
    """derived.pages (Hermes) and the PDF come from one paginate(): the same page count and the
    first printed row of every page is the row paginate's break names."""
    state, _ = imported(core, fixture("brick-steel.fountain").decode("utf-8"))
    for size in ("letter", "a4"):
        state = {**state, "page_size": size} if size == "a4" else {k: v for k, v in state.items() if k != "page_size"}
        core["schema"].validate_state(state)
        derived = core["schema"].derive(state, core["fountain"].elements)["pages"]
        out = pdf_of(core, state)
        rows = pdf_rows(out["data"], skip=1)
        assert out["pages"] == derived["total"] == len(rows) and derived["size"] == size
        printed = [sid for sid in state["order"] if isinstance(sid, str)]
        scenes = [{"id": sid, "elements": core["fountain"].elements(state["scenes"][sid]["text"])} for sid in printed]
        result = core["pages"].paginate(scenes, core["pages"].metrics_for(size))
        contd = core["pages"].auto_contd(scenes)  # p5b-scr: a cue prints its automatic (CONT'D) too
        for brk in result["breaks"]:
            s, e, u = brk["at"]
            first = core["pages"].printed(core["pages"].cue_text(scenes[s]["elements"][e], (s, e) in contd).split("\n")[u])
            got = rows[brk["page"] - 1][0][2]
            assert got == (f"{brk['more']} (CONT'D)" if brk["more"] else core["pages"].wrap(first, 60)[0].strip()), (size, brk, got)


def test_scr041_a4_has_its_own_page_and_widths(core):
    pages = core["pages"]
    assert pages.metrics_for("letter")["lines"] == 54 and pages.metrics_for("a4")["lines"] == 58
    letter, a4 = pages.metrics_for("letter")["cpl"], pages.metrics_for("a4")["cpl"]
    assert (letter["action"], letter["character"], letter["dialogue"]) == (60, 40, 35)
    assert (a4["action"], a4["character"], a4["dialogue"]) == (60, 38, 35)
    state, _ = imported(core, fixture("brick-steel.fountain").decode("utf-8"))
    a4_state = {**state, "page_size": "a4"}
    import pypdf
    reader = pypdf.PdfReader(io.BytesIO(pdf_of(core, a4_state)["data"]))
    assert {(float(p.mediabox.width), float(p.mediabox.height)) for p in reader.pages} == {(595.0, 842.0)}
    letter_pages = core["schema"].derive(state, core["fountain"].elements)["pages"]
    a4_pages = core["schema"].derive(a4_state, core["fountain"].elements)["pages"]
    assert a4_pages["lines_per_page"] == 58 and a4_pages["total"] <= letter_pages["total"]
    # a 39-character cue wraps on A4 (38) but not on Letter (40)
    cue = "ABCDEFGHIJ KLMNOPQRST UVWXYZABCD EFGHIJK" + "\nHello."
    one = [{"id": "s", "elements": core["fountain"].elements(cue)}]
    assert core["pages"].groups(one, pages.metrics_for("letter"))[0]["rows"][0]["n"] == 1
    assert core["pages"].groups(one, pages.metrics_for("a4"))[0]["rows"][0]["n"] == 2


def test_page_size_is_a_document_setting_hermes_can_set(core):
    state, _ = imported(core, "INT. A - DAY\n\nHello.\n")
    after, result, changed = core["ops"].apply(state, "page_size", {"size": "a4"}, expected_revision=1, revision=2, by="hermes")
    assert changed and after["page_size"] == "a4" and result == {"page_size": "a4"}
    back, _r, changed = core["ops"].apply(after, "page_size", {"size": "letter"}, expected_revision=2, revision=3, by="artist")
    assert changed and "page_size" not in back
    with pytest.raises(Exception) as bad:
        core["ops"].apply(state, "page_size", {"size": "legal"}, expected_revision=1, revision=2, by="artist")
    assert getattr(bad.value, "code", "") == "invalid_op"
