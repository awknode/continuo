"""Assign to shot (lane w4-library item 4, board E21 panel 3), agent parity: the Media column's shot picker
writes one Media mark, the tag ``shot:<shot id>`` (lane w5-script item 2; was ``shot:<scene id>.<n>``), through POST /media/marks/write. The page-live step
(MediaColumn) pins that write in checks/fixtures/media-shot-assign.json; replayed here through the agent tool
continuo_media_marks_write against the real route it gives the same mark, so Hermes assigns a picture to a
shot with the same call (after continuo_script_read names the shot id in derived.shots).
"""
from __future__ import annotations

import asyncio
import json
import re
from unittest import mock

import pytest

from tests.backend.helpers import load_repository_plugin_api, repository_root
from tests.backend.test_agent_route_tools import load_tools

PINNED = repository_root() / "checks" / "fixtures" / "media-shot-assign.json"
SCOPE = "film_owner:scratch"
SCENE = "s-0123abcd"
SHOT = "sh-0123abcd"


@pytest.fixture(scope="module")
def api():
    return load_repository_plugin_api()


def test_pinned_shot_assignment_replays_through_the_agent_tool(api, tmp_path):
    pinned = json.loads(PINNED.read_text(encoding="utf-8"))
    changes = json.loads(json.dumps(pinned["changes"]).replace("<shot>", SHOT))
    assert all(re.fullmatch(r"shot:sh-[0-9a-f]{8}", tag) for change in changes for tag in change["tags"])
    handlers = load_tools().handlers_for(api)

    def call(name, **args):
        out = json.loads(asyncio.run(handlers[name](args)))
        assert out["ok"], out
        return out["data"]

    with mock.patch.object(api, "_active_hermes_home", return_value=tmp_path):
        data = call("continuo_media_marks_write", schema="studio.media-marks/1", owner_scope=SCOPE, expected_revision=0, changes=changes)
        assert data["revision"] == 1
        # Assigning again (another shot) replaces the tag: the page sends the full tag list without the old shot tag.
        again = [{"item_id": changes[0]["item_id"], "tags": [f"shot:{SCENE}.2"]}]
        call("continuo_media_marks_write", schema="studio.media-marks/1", owner_scope=SCOPE, expected_revision=1, changes=again)
        read = call("continuo_media_marks_read", schema="studio.media-marks/1", owner_scope=SCOPE)
    assert read["items"][changes[0]["item_id"]]["tags"] == [f"shot:{SCENE}.2"]
    assert read["revision"] == 2
