"""Assignment by shot id (lane w5-script item 2, board E21): "Assign to shot…" writes the Media mark tag
``shot:<shot id>``. continuo_script_read lists the shots with their ids (derived.shots) and the pictures per
shot (derived.shot_pictures). Stopgap tags ``shot:<scene id>.<n>`` migrate once on read to the id of the shot
at that position; an unmatched one stays and is reported as missing, never dropped. A shot inserted above an
assigned one leaves the picture on its shot.
"""
from __future__ import annotations

import asyncio
import json
from types import SimpleNamespace
from unittest import mock

import pytest

from tests.backend.helpers import load_repository_plugin_api
from tests.backend.test_agent_route_tools import load_tools

HARBOUR = "EXT. HARBOUR - DAWN\n\nPink sky.\n\nWIDE ON THE QUAY\n\nMARA comes down the steps.\n\nCLOSE ON THE LETTER"
PIC_A, PIC_B, PIC_C = ("imgjob_" + c * 32 for c in "abc")


@pytest.fixture
def env(tmp_path):
    api = load_repository_plugin_api()
    store = api.studio_core.RecentProjectStore(hermes_home=tmp_path / "home")
    directory = tmp_path / "project"
    directory.mkdir()
    created = store.create_project(directory, name="Shots")
    pid = created["project"]["project_id"]
    handlers = load_tools().handlers_for(api)
    patches = [mock.patch.object(api, "_recent_project_store_factory", return_value=store),
               mock.patch.object(api, "_project_store_factory", return_value=store.project_store),
               mock.patch.object(api, "_active_hermes_home", return_value=tmp_path / "home")]
    for patch in patches:
        patch.start()

    def call(tool, **args):
        if tool.startswith("continuo_script"):
            args.setdefault("project_ref", {"project_id": pid})
        out = json.loads(asyncio.run(handlers[tool](args)))
        assert out["ok"], out
        return out["data"]

    def marks(changes, revision):
        return call("continuo_media_marks_write", schema="studio.media-marks/1", owner_scope=f"film_owner:{pid}", expected_revision=revision, changes=changes)

    def tags():
        items = call("continuo_media_marks_read", schema="studio.media-marks/1", owner_scope=f"film_owner:{pid}")["items"]
        return {item: mark.get("tags") for item, mark in items.items()}

    yield SimpleNamespace(call=call, marks=marks, tags=tags, pid=pid)
    for patch in patches:
        patch.stop()


def test_script_read_lists_shots_with_ids_and_the_marks_route_takes_the_id_tag(env):
    added = env.call("continuo_script_scene_add", expected_revision=0, text=HARBOUR)
    derived = env.call("continuo_script_read")["derived"]
    shots = derived["shots"]
    assert [(s["number"], s["text"]) for s in shots] == [("1.1", "WIDE ON THE QUAY"), ("1.2", "CLOSE ON THE LETTER")]
    assert all(s["scene"] == added["scene"] and s["tag"] == "shot:" + s["id"] for s in shots)
    env.marks([{"item_id": PIC_A, "tags": [shots[1]["tag"]]}], 0)
    after = env.call("continuo_script_read")["derived"]["shot_pictures"]
    assert after == {"by_shot": {shots[1]["id"]: [PIC_A]}, "missing": [], "migrated": 0}


def test_legacy_scene_position_tags_migrate_once_and_unmatched_ones_stay_missing(env):
    sid = env.call("continuo_script_scene_add", expected_revision=0, text=HARBOUR)["scene"]
    shots = env.call("continuo_script_read")["derived"]["shots"]
    env.marks([{"item_id": PIC_A, "tags": ["harbour", f"shot:{sid}.2"]}, {"item_id": PIC_B, "tags": [f"shot:{sid}.7"]}], 0)
    read = env.call("continuo_script_read")["derived"]["shot_pictures"]
    assert read["migrated"] == 1 and read["by_shot"] == {shots[1]["id"]: [PIC_A]}
    assert read["missing"] == [{"item_id": PIC_B, "tag": f"shot:{sid}.7"}]
    assert env.tags() == {PIC_A: ["harbour", shots[1]["tag"]], PIC_B: [f"shot:{sid}.7"]}  # never dropped
    again = env.call("continuo_script_read")["derived"]["shot_pictures"]
    assert again["migrated"] == 0 and again["by_shot"] == read["by_shot"]


def test_a_shot_inserted_above_an_assigned_one_leaves_the_picture_on_its_shot(env):
    added = env.call("continuo_script_scene_add", expected_revision=0, text=HARBOUR)
    close = env.call("continuo_script_read")["derived"]["shots"][1]
    env.marks([{"item_id": PIC_C, "tags": [close["tag"]]}], 0)
    env.call("continuo_script_scene_write", expected_revision=added["revision"], scene=added["scene"],
             text=HARBOUR.replace("Pink sky.", "Pink sky.\n\nINSERT THE BOAT"))
    derived = env.call("continuo_script_read")["derived"]
    moved = next(s for s in derived["shots"] if s["id"] == close["id"])
    assert moved["number"] == "1.3" and moved["text"] == "CLOSE ON THE LETTER"
    assert derived["shot_pictures"]["by_shot"] == {close["id"]: [PIC_C]}


def test_suite_bridge_accepts_script_frame_with_a_shot_id_only():
    """+ Frame (item 4) agent parity: continuo_suite_action script_frame {shot} through the page bridge."""
    import importlib.util
    from tests.backend.helpers import repository_root
    path = repository_root() / "backend" / "film-suite" / "dashboard" / "routes" / "shared" / "suite_bridge.py"
    spec = importlib.util.spec_from_file_location("suite_bridge_frame_test", path)
    bridge = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(bridge)
    assert bridge.validate_action("script_frame", {"shot": "sh-0123abcd"}) == {"shot": "sh-0123abcd"}
    for bad in ({}, {"shot": "s-0123abcd"}, {"shot": "sh-0123abcd", "x": 1}):
        with pytest.raises(bridge.SuiteBridgeError):
            bridge.validate_action("script_frame", bad)
