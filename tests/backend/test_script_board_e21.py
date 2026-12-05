"""Script page to board E21 (lane w10-script).

Item 4: continuo_script_read derived.lines lists the spoken lines of each scene in order with the
speaker, the parenthetical before it and a stable line id in Voice's form (line_<12 hex>); omitted
scenes have none; the id of a line stays when another scene changes and when text after it changes.
Item 3: continuo_script_restore brings a kept revision back as a new revision (History Undo), with
expected_revision = the current one (stale -> 409 script_conflict, nothing saved); the revision list
names it "back to version N" by its author; Hermes and the page use the same route.
"""
from __future__ import annotations

import asyncio
import json
import re
from types import SimpleNamespace
from unittest import mock

import pytest

from tests.backend.helpers import load_repository_plugin_api
from tests.backend.test_agent_route_tools import load_tools

HARBOUR = "EXT. HARBOUR - DAWN\n\nPink sky.\n\nMARA\n(quiet)\nYou kept the boat.\n\nJONAS\nSomeone had to.\n\nWIDE ON THE QUAY\n\nMARA\nI'm not staying."
QUAY = "EXT. QUAY - DAY\n\nThe boat pulls away.\n\nJONAS (V.O.)\nNobody ever is."
LINE_ID = re.compile(r"^line_[0-9a-f]{12}$")


@pytest.fixture
def env(tmp_path):
    api = load_repository_plugin_api()
    store = api.studio_core.RecentProjectStore(hermes_home=tmp_path / "home")
    directory = tmp_path / "project"
    directory.mkdir()
    pid = store.create_project(directory, name="Board")["project"]["project_id"]
    handlers = load_tools().handlers_for(api)
    patches = [mock.patch.object(api, "_recent_project_store_factory", return_value=store),
               mock.patch.object(api, "_project_store_factory", return_value=store.project_store),
               mock.patch.object(api, "_active_hermes_home", return_value=tmp_path / "home")]
    for patch in patches:
        patch.start()

    def raw(tool, **args):
        args.setdefault("project_ref", {"project_id": pid})
        return json.loads(asyncio.run(handlers[tool](args)))

    def call(tool, **args):
        out = raw(tool, **args)
        assert out["ok"], out
        return out["data"]

    yield SimpleNamespace(call=call, raw=raw, pid=pid)
    for patch in patches:
        patch.stop()


def test_read_lists_the_spoken_lines_with_speaker_direction_and_voice_line_ids(env):
    s1 = env.call("continuo_script_scene_add", expected_revision=0, text=HARBOUR)["scene"]
    s2 = env.call("continuo_script_scene_add", expected_revision=1, text=QUAY)["scene"]
    s3 = env.call("continuo_script_scene_add", expected_revision=2, text="INT. LAB - DAY\n\nMARA\nGone.")["scene"]
    env.call("continuo_script_scene_omit", expected_revision=3, scene=s3)
    lines = env.call("continuo_script_read")["derived"]["lines"]
    assert [(l["scene"], l["n"], l["character"], l["text"], l["direction"]) for l in lines] == [
        (s1, 1, "MARA", "You kept the boat.", "(quiet)"), (s1, 2, "JONAS", "Someone had to.", ""),
        (s1, 3, "MARA", "I'm not staying.", ""), (s2, 1, "JONAS", "Nobody ever is.", "")]
    assert all(LINE_ID.fullmatch(l["id"]) for l in lines) and len({l["id"] for l in lines}) == 4
    # Voice addresses lines by exactly this id form (voice/store.py _ID).
    voice_id = re.compile(r"^(?:voice|line)_[0-9a-f]{12}$")
    assert all(voice_id.fullmatch(l["id"]) for l in lines)
    # Stable: a change in another scene and text after a line leave its id.
    env.call("continuo_script_scene_write", expected_revision=4, scene=s2, text=QUAY + "\n\nGulls.")
    env.call("continuo_script_scene_write", expected_revision=5, scene=s1, text=HARBOUR + "\n\nShe turns.")
    again = env.call("continuo_script_read")["derived"]["lines"]
    assert [l["id"] for l in again] == [l["id"] for l in lines]


def test_restore_brings_a_kept_revision_back_as_a_new_revision(env):
    s1 = env.call("continuo_script_scene_add", expected_revision=0, text=HARBOUR)["scene"]
    env.call("continuo_script_scene_write", expected_revision=1, scene=s1, text=HARBOUR + "\n\nHermes wrote this.", by="hermes")
    s2 = env.call("continuo_script_scene_add", expected_revision=2, text=QUAY)["scene"]
    # Stale: refused, nothing saved.
    stale = env.raw("continuo_script_restore", revision=1, expected_revision=2)
    assert not stale["ok"] and stale["http_status"] == 409 and stale["data"]["error"]["code"] == "script_conflict"
    assert env.call("continuo_script_read")["revision"] == 3
    done = env.call("continuo_script_restore", revision=1, expected_revision=3)
    assert done == {"saved": True, "revision": 4, "restored": 1}
    now = env.call("continuo_script_read", view="structured")
    assert now["state"]["order"] == [s1] and now["state"]["scenes"][s1]["text"] == HARBOUR and s2 not in now["state"]["scenes"]
    assert now["state"]["scenes"][s1]["revision"] == 4 and now["state"]["order_revision"] == 4
    listed = env.call("continuo_script_revisions")["revisions"]
    # w15-scr (SCR-072): the restore came through the agent tool, so it is Hermes' revision.
    assert (listed[0]["revision"], listed[0]["label"], listed[0]["by"]) == (4, "Hermes: back to version 1", "hermes")
    assert (listed[2]["label"], listed[2]["by"]) == ("Hermes: write scene", "hermes")
    # Redo = restore the newer one; a later stale write to the restored scene conflicts as usual.
    env.call("continuo_script_restore", revision=3, expected_revision=4, by="hermes")
    back = env.call("continuo_script_read", view="structured")
    assert back["state"]["order"] == [s1, s2] and back["by"] == "hermes" and back["label"] == "Hermes: back to version 3"
    late = env.raw("continuo_script_scene_write", expected_revision=3, scene=s1, text="EXT. HARBOUR - DAWN\n\nLate.")
    assert late["data"]["error"]["code"] == "scene_conflict"
    unknown = env.raw("continuo_script_restore", revision=99, expected_revision=5)
    assert unknown["data"]["error"]["code"] == "revision_unknown"
