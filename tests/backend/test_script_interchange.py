"""Fountain and FDX import/export (lane script, item 3), proven on real files.

The fixtures are OpenDraft's own export golden files (MIT, tests/backend/fixtures/script/
opendraft-golden/PROVENANCE.md): the same screenplay written by another program as
Fountain and as FDX. Import must find the same scenes, locked numbers (2A, OMITTED),
dual dialogue, act breaks and speakers in both; our export must read back into the same
document; boneyard scenes become aside, top-level # sections act breaks, FDX
SceneProperties Title/Summary the synopsis. Unsafe XML is refused.
"""
from __future__ import annotations

import asyncio
import json
import xml.etree.ElementTree as ET
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import pytest

from tests.backend.helpers import load_repository_plugin_api
from tests.backend.test_agent_route_tools import load_tools
from tests.backend.test_script_store import load_script_core

GOLD = Path(__file__).with_name("fixtures") / "script" / "opendraft-golden"


@pytest.fixture(scope="module")
def core():
    mods = load_script_core()
    import importlib
    mods["fdx"] = importlib.import_module("film_suite_script_core.fdx")
    return mods


def imported(core, name):
    text = (GOLD / name).read_text(encoding="utf-8")
    parsed = (core["fdx"] if name.endswith(".fdx") else core["fountain"]).parse(text)
    state, report = core["ops"].import_state(parsed, 1, "artist")
    return state, report


def shape(core, state):
    """What must survive an exchange: per scene in order heading, number, omitted, speakers, dual."""
    numbers = core["schema"].numbers(state)
    out = []
    for item in state["order"]:
        if isinstance(item, dict):
            out.append(("break", item["title"]))
            continue
        scene = state["scenes"][item]
        parts = core["fountain"].elements(scene["text"])
        heading = next((p["text"] for p in parts if p["type"] == "heading"), None)
        speakers = [core["schema"].speaker_name(p["text"]) for p in parts if p["type"] == "character"]
        dual = sum(1 for p in parts if p["type"] == "character" and p.get("dual"))
        out.append((heading, numbers.get(item), scene["omitted"], tuple(speakers), dual))
    return out


@pytest.mark.parametrize("name", ["feature", "locked-omitted-scenes", "dual-dialogue", "split-speech", "revisions", "radio-play"])
def test_fountain_and_fdx_of_the_same_script_import_to_the_same_shape(core, name):
    fountain_state, _ = imported(core, f"{name}.fountain")
    fdx_state, _ = imported(core, f"{name}.fdx")
    assert shape(core, fountain_state) == shape(core, fdx_state)


def test_locked_and_omitted_numbers_survive_both_formats(core):
    for name in ("locked-omitted-scenes.fountain", "locked-omitted-scenes.fdx"):
        state, report = imported(core, name)
        assert state["numbers_locked"] is True and report["omitted"] == 1
        assert list(core["schema"].numbers(state).values()) == ["1", "2", "2A", "3"], name
        omitted = [sid for sid in state["order"] if state["scenes"][sid]["omitted"]]
        assert len(omitted) == 1 and state["scenes"][omitted[0]]["number"] == "2"


def test_dual_dialogue_survives_both_formats_and_our_fdx_export(core):
    for name in ("dual-dialogue.fountain", "dual-dialogue.fdx"):
        state, _ = imported(core, name)
        (sid,) = state["order"]
        parts = core["fountain"].elements(state["scenes"][sid]["text"])
        assert [(p["type"], p.get("dual", False)) for p in parts if p["type"] == "character"] == [
            ("character", True), ("character", True), ("character", False)], name
        written, _ = core["fdx"].write(state)
        root = ET.fromstring(written.encode("utf-8"))
        duals = root.findall("./Content/DualDialogue")
        assert len(duals) == 1 and [p.findtext("Text") for p in duals[0] if p.get("Type") == "Character"] == ["MARA", "JONAH"]


def test_fdx_new_act_is_an_act_break_and_characters_ignore_sound_lines(core):
    state, report = imported(core, "multicam-sitcom.fdx")
    assert [item["title"] for item in state["order"] if isinstance(item, dict)] == ["ACT ONE"]
    assert report["dropped"]["end_of_act"] == 1
    radio, report = imported(core, "radio-play.fdx")
    derived = core["schema"].derive(radio, core["fountain"].elements)
    assert sorted(c["name"] for c in derived["characters"]) == ["JONAH", "MARA", "NARRATOR"]
    assert report["dropped"]["types"] == {"Sound Effect": 2, "Music Cue": 1}


def test_fountain_sections_boneyard_synopsis_title_page_and_extensions(core):
    text = ("Title: Night Shift\nAuthor: W.\n\n# ACT ONE\n\n## sequence notes\n\n"
            "INT. KITCHEN - NIGHT #4#\n\n= Mara waits for him.\n\nMara waits.\n\nMARA (V.O.)\nWhere were you?\n\n"
            "/*\nEXT. ROOF - NIGHT\n\nA cut scene.\n*/\n\n# ACT TWO\n\nEXT. STREET - DAY #5#\n\nMARA (CONT'D)\nThere.\n")
    parsed = core["fountain"].parse(text)
    state, report = core["ops"].import_state(parsed, 1, "artist")
    assert state["title_page"] == [{"key": "Title", "value": "Night Shift"}, {"key": "Author", "value": "W."}]
    assert [item["title"] if isinstance(item, dict) else core["schema"].numbers(state)[item] for item in state["order"]] == ["ACT ONE", "sequence notes", "4", "ACT TWO", "5"]
    aside = core["schema"].aside_ids(state)
    assert len(aside) == 1 and state["scenes"][aside[0]]["text"] == "EXT. ROOF - NIGHT\n\nA cut scene."
    kitchen = state["order"][2]
    assert state["scenes"][kitchen]["synopsis"] == "Mara waits for him."
    assert state["scenes"][kitchen]["text"] == "INT. KITCHEN - NIGHT\n\nMara waits.\n\nMARA (V.O.)\nWhere were you?"
    assert report["dropped"]["sections"] == [] and state["order"][1]["level"] == 2  # SCR-046: ## is kept as structure
    derived = core["schema"].derive(state, core["fountain"].elements)
    assert [{k: c[k] for k in ("name", "scenes", "lines")} for c in derived["characters"]] == [{"name": "MARA", "scenes": [kitchen, state["order"][4]], "lines": 2}]
    assert derived["characters"][0]["speaks"] == [kitchen, state["order"][4]] and derived["characters"][0]["introduced"] is None and len(derived["characters"][0]) == 5  # p13-scr: + speaks/introduced (no caps intro in this fixture)
    # Export and import again: the same document shape (ids are new, content equal).
    again, _ = core["ops"].import_state(core["fountain"].parse(core["fountain"].write(state, ids=False)), 1, "artist")
    assert shape(core, again) == shape(core, state)
    assert [again["scenes"][s]["text"] for s in core["schema"].aside_ids(again)] == ["EXT. ROOF - NIGHT\n\nA cut scene."]


def test_fdx_scene_properties_become_synopsis_and_go_back_out(core):
    fdx = ('<?xml version="1.0" encoding="UTF-8"?><FinalDraft DocumentType="Script" Version="5"><Content>'
           '<Paragraph Type="Scene Heading" Number="12A"><SceneProperties Title="The wait"><Summary><Paragraph>'
           '<Text>Mara waits.</Text></Paragraph></Summary></SceneProperties><Text>INT. KITCHEN - NIGHT</Text></Paragraph>'
           '<Paragraph Type="Action"><Text>She </Text><Text RevisionID="2">sits.</Text></Paragraph>'
           '<Paragraph Type="Character"><Text>MARA (V.O.)</Text></Paragraph><Paragraph Type="Dialogue"><Text>Late.</Text></Paragraph>'
           '</Content></FinalDraft>')
    state, report = core["ops"].import_state(core["fdx"].parse(fdx), 1, "artist")
    (sid,) = state["order"]
    scene = state["scenes"][sid]
    assert scene["synopsis"] == "The wait\nMara waits." and scene["number"] == "12A"
    assert scene["text"] == "INT. KITCHEN - NIGHT\n\nShe sits.\n\nMARA (V.O.)\nLate."
    assert report["dropped"]["revision_runs"] == 1
    written, _ = core["fdx"].write(state)
    root = ET.fromstring(written.encode("utf-8"))
    head = root.find("./Content/Paragraph")
    assert head.get("Number") == "12A" and head.findtext("Text") == "INT. KITCHEN - NIGHT"
    assert [p.findtext("Text") for p in head.find("SceneProperties/Summary")] == ["The wait", "Mara waits."]


@pytest.mark.parametrize("name", ["feature", "locked-omitted-scenes", "dual-dialogue", "multicam-sitcom", "radio-play", "split-speech"])
def test_our_exports_read_back_to_the_same_document(core, name):
    for suffix in (".fountain", ".fdx"):
        state, _ = imported(core, name + suffix)
        via_fountain, _ = core["ops"].import_state(core["fountain"].parse(core["fountain"].write(state, ids=False)), 1, "artist")
        via_fdx, _ = core["ops"].import_state(core["fdx"].parse(core["fdx"].write(state)[0]), 1, "artist")
        assert shape(core, via_fountain) == shape(core, state), (name, suffix, "fountain")
        assert shape(core, via_fdx) == shape(core, state), (name, suffix, "fdx")
        texts = [state["scenes"][s]["text"] for s in state["order"] if isinstance(s, str)]
        assert [via_fountain["scenes"][s]["text"] for s in via_fountain["order"] if isinstance(s, str)] == texts


REAL = Path(__file__).with_name("fixtures") / "script" / "real-apps"


@pytest.mark.parametrize("name", ["TestFDX-FD", "TestFDX-FI"])
def test_fdx_saved_by_final_draft_and_fade_in_imports_to_the_expected_fountain(core, name):
    """Files the real programs saved (scene properties, arc beats, title page padding, page layout):
    the scenes read exactly as the Fountain the source project expects for them."""
    state, report = core["ops"].import_state(core["fdx"].parse((REAL / f"{name}.fdx").read_bytes()), 1, "artist")
    expected = core["fountain"].parse((REAL / f"{name}.fountain").read_text(encoding="utf-8"))
    assert [state["scenes"][sid]["text"] for sid in state["order"]] == [item["text"] for item in expected["items"]]
    assert list(core["schema"].numbers(state).values()) == [item["number"] for item in expected["items"]] == ["1", "2"]
    assert state["title_page"][0] == {"key": "Title", "value": "_FDX Test Script_"}  # SCR-049: the title run is Style="Underline"
    derived = core["schema"].derive(state, core["fountain"].elements)
    assert sorted(c["name"] for c in derived["characters"]) == ["DAVE", "DJ", "JIM", "KAY"]


def test_unsafe_or_foreign_xml_is_refused(core):
    bomb = '<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "aaaa">]><FinalDraft><Content/></FinalDraft>'
    for text, code in ((bomb, "invalid_import"), ("<html/>", "invalid_import"), ("not xml", "invalid_import"),
                       ("<FinalDraft>" + " " * (8 * 1024 * 1024) + "</FinalDraft>", "import_too_large")):
        with pytest.raises(ValueError) as refused:
            core["fdx"].parse(text)
        assert refused.value.code == code


# --- through the agent tools: import replaces with expected_revision, export writes files ---


@pytest.fixture
def env(tmp_path):
    api = load_repository_plugin_api()
    store = api.studio_core.RecentProjectStore(hermes_home=tmp_path / "home")
    directory = tmp_path / "project"
    directory.mkdir()
    created = store.create_project(directory, name="Interchange")
    ref = {"project_id": created["project"]["project_id"]}
    handlers = load_tools().handlers_for(api)
    patches = [mock.patch.object(api, "_recent_project_store_factory", return_value=store),
               mock.patch.object(api, "_project_store_factory", return_value=store.project_store)]
    for patch in patches:
        patch.start()

    def call(tool, **args):
        args.setdefault("project_ref", ref)
        return json.loads(asyncio.run(handlers[tool](args)))

    yield SimpleNamespace(call=call, directory=directory)
    for patch in patches:
        patch.stop()


def test_import_and_export_tools_round_trip_into_the_project(env):
    fdx = (GOLD / "locked-omitted-scenes.fdx").read_text(encoding="utf-8")
    first = env.call("continuo_script_import", expected_revision=0, format="fdx", text=fdx, name="locked")
    assert first["ok"] and first["data"]["revision"] == 1 and first["data"]["imported"]["omitted"] == 1
    assert list(first["data"]["numbers"].values()) == ["1", "2", "2A", "3"]
    stale = env.call("continuo_script_import", expected_revision=0, format="fountain", text="INT. A - DAY\n")
    assert stale["http_status"] == 409 and stale["data"]["error"]["code"] == "script_conflict"
    out_fdx = env.call("continuo_script_export", format="fdx", name="locked")
    out_fountain = env.call("continuo_script_export", format="fountain", name="locked")
    assert out_fdx["data"]["file"] == "exports/script/locked-r1.fdx"
    assert out_fountain["data"]["file"] == "exports/script/locked-r1.fountain"
    written = (env.directory / "exports" / "script" / "locked-r1.fdx").read_text(encoding="utf-8")
    heads = [(p.get("Number"), p.findtext("Text")) for p in ET.fromstring(written.encode("utf-8")).iter("Paragraph") if p.get("Type") == "Scene Heading"]
    assert heads == [("1", "INT. HALL - DAY"), ("2", "OMITTED"), ("2A", "INT. HALL - LATER"), ("3", "INT. STAIRS - DAY")]
    plain = (env.directory / "exports" / "script" / "locked-r1.fountain").read_text(encoding="utf-8")
    assert ".OMITTED #2#" in plain and "INT. HALL - LATER #2A#" in plain and "[[" not in plain
    second = env.call("continuo_script_import", expected_revision=1, format="fountain", text=plain)
    assert second["ok"] and second["data"]["revision"] == 2
    again = env.call("continuo_script_read", view="fountain")["data"]
    assert list(again["derived"]["numbers"].values()) == ["1", "2", "2A", "3"]
    # w15-scr (SCR-072): the import came through the agent tool, so it is Hermes' revision.
    assert env.call("continuo_script_revisions")["data"]["revisions"][0]["label"] == "Hermes: import fountain"
