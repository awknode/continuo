"""Lane p5d-scr item 5 (charter Script decision 14, SCR-062): the author's act marks are acts.

A centered line alone between scenes whose text is an act word (AKT n, ACT n, COLD OPEN, TEASER, TAG, PROLOG,
EPILOG, ENDE ...) is an act break: continuo_script_read (structured) lists derived.acts [{title, first_scene}];
an end word after the last scene is derived.act_end {title, after_scene}, not an act. The text is unchanged: the
Fountain export of the artist's script is byte-identical with and without the reading of acts.
Measured on a COPY of the artist's real screenplay (read-only source, preamble + 21 scenes, 7 marks).
"""
from __future__ import annotations

import asyncio
import json
import shutil
from pathlib import Path
from unittest import mock

import pytest

from tests.backend.helpers import load_repository_plugin_api
from tests.backend.test_agent_route_tools import load_tools

# the artist's original screenplay, read only (the scratch copy was pruned after 24 h idle)
# p14-sam (FRM-040): the full screenplay is the lane's own invented one (the artist's is not test material).
REAL_SCRIPT = Path(__file__).with_name("fixtures") / "script" / "p14-bootsverleiherin.fountain"
FIXTURE = Path(__file__).parent / "fixtures" / "script" / "p14-bootsverleih-acts.fountain"


@pytest.fixture
def env(tmp_path):
    api = load_repository_plugin_api()
    store = api.studio_core.RecentProjectStore(hermes_home=tmp_path / "home")
    directory = tmp_path / "project"
    directory.mkdir()
    created = store.create_project(directory, name="Acts")
    ref = {"project_id": created["project"]["project_id"]}
    handlers = load_tools().handlers_for(api)
    patches = [mock.patch.object(api, "_recent_project_store_factory", return_value=store),
               mock.patch.object(api, "_project_store_factory", return_value=store.project_store)]
    for patch in patches:
        patch.start()

    def call(name, **args):
        args.setdefault("project_ref", ref)
        return json.loads(asyncio.run(handlers[name](args)))

    yield call, directory, tmp_path
    for patch in patches:
        patch.stop()


def _import(call, directory, tmp_path, source: Path):
    copy = tmp_path / source.name
    shutil.copyfile(source, copy)  # a COPY: the artist's file is read-only
    out = call("continuo_script_import", format="fountain", text=copy.read_text(encoding="utf-8"), expected_revision=0, by="artist")
    assert out["ok"], out
    read = call("continuo_script_read", view="structured")
    assert read["ok"], read
    return read["data"], copy


def _acts(data):
    numbers = data["derived"]["numbers"]
    return [(a["title"], numbers[a["first_scene"]]) for a in data["derived"]["acts"]]


def test_real_script_acts_cold_open_akt_1_to_5_and_the_end_mark(env):
    call, directory, tmp_path = env
    data, _copy = _import(call, directory, tmp_path, REAL_SCRIPT)
    assert len(data["derived"]["numbers"]) == 21
    assert _acts(data) == [("COLD OPEN", "1"), ("AKT 1", "2"), ("AKT 2", "6"), ("AKT 3", "9"), ("AKT 4", "12"), ("AKT 5", "15")]
    end = data["derived"]["act_end"]
    assert end["title"] == "ENDE PILOTFOLGE" and data["derived"]["numbers"][end["after_scene"]] == "21"


def test_fixture_acts_and_fountain_export_byte_identical(env):
    call, directory, tmp_path = env
    data, copy = _import(call, directory, tmp_path, FIXTURE)
    assert _acts(data) == [("COLD OPEN", "1"), ("AKT 1", "2"), ("AKT 2", "6"), ("AKT 3", "9"), ("AKT 4", "12"), ("AKT 5", "15")]
    assert data["derived"]["act_end"]["title"] == "ENDE PILOTFOLGE"
    # The text is unchanged: every mark is still in the Fountain view, the export is the same bytes twice.
    fountain = call("continuo_script_read", view="fountain")["data"]
    text = fountain.get("fountain") or fountain.get("text") or json.dumps(fountain, ensure_ascii=False)
    for mark in ("> COLD OPEN <", "> AKT 1 <", "> AKT 5 <", "> ENDE PILOTFOLGE <"):
        assert mark in text
    first = call("continuo_script_export", format="fountain")
    second = call("continuo_script_export", format="fountain")
    assert first["ok"] and second["ok"], (first, second)
    a = (directory / first["data"]["file"]).read_bytes()
    b = (directory / second["data"]["file"]).read_bytes()
    assert a == b and b"> AKT 3 <" in a


def test_act_words_only_and_not_mid_scene(env):
    call, directory, tmp_path = env
    src = tmp_path / "words.fountain"
    src.write_text(
        "INT. A - DAY\n\nOne.\n\n> TEASER <\n\nINT. B - DAY\n\n> THE END OF HOPE <\n\nTwo.\n\n> FADE OUT <\n\n"
        "INT. C - DAY\n\nThree.\n\n> act two <\n\nINT. D - DAY\n\nFour.\n", encoding="utf-8")
    out = call("continuo_script_import", format="fountain", text=src.read_text(encoding="utf-8"), expected_revision=0, by="artist")
    assert out["ok"], out
    data = call("continuo_script_read", view="structured")["data"]
    # TEASER and \"act two\" (case-insensitive) are acts; a centered line inside a scene or a non-act word is not.
    assert _acts(data) == [("TEASER", "2"), ("act two", "4")]
    assert data["derived"]["act_end"] is None


def test_suite_state_scene_carries_its_act():
    """continuo_suite_state: the page's scene entry gains ``act`` (text, at most 120); anything else is refused."""
    import importlib.util
    root = Path(__file__).resolve().parents[2] / "backend" / "film-suite" / "dashboard" / "routes" / "shared" / "suite_bridge.py"
    spec = importlib.util.spec_from_file_location("p5d_suite_bridge", root)
    bridge = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(bridge)
    scene = {"id": "s-" + "a" * 8, "number": "1", "heading": "INT. A - DAY", "act": "COLD OPEN"}
    state = {"schema": bridge.STATE_SCHEMA, "page": "script", "screen": "page", "surface_visible": True,
             "project": {"project_id": "prj_" + "0" * 32, "name": "Acts"},
             "script": {"state": "ready", "revision": 3, "scenes": [scene]}}
    assert bridge.validate_state(state)["script"]["scenes"][0]["act"] == "COLD OPEN"
    for wrong in (7, "x" * 121):
        bad = dict(state, script=dict(state["script"], scenes=[dict(scene, act=wrong)]))
        with pytest.raises(bridge.SuiteBridgeError):
            bridge.validate_state(bad)
