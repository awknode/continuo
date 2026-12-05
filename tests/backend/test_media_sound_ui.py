"""Marks for sound (lane fs-msnd), agent parity: the marks the rendered Media page writes for a sound
file (page-live MediaSound: 4, K, a tag, keyed by the file's file:<sha256>) are pinned in
checks/fixtures/media-sound/marks-write.json. Replayed here through the agent tools
continuo_media_marks_write / _read against the real routes, they give the same marks the page shows,
and the id is the one /media/list answers for that file's bytes.
"""
from __future__ import annotations

import asyncio
import json
from pathlib import Path
from unittest import mock

import pytest

from tests.backend.helpers import load_repository_plugin_api, repository_root
from tests.backend.test_agent_route_tools import load_tools

PINNED = repository_root() / "checks" / "fixtures" / "media-sound" / "marks-write.json"
LISTED = repository_root() / "checks" / "fixtures" / "media-sound" / "listed.json"


@pytest.fixture(scope="module")
def api():
    return load_repository_plugin_api()


def test_pinned_ui_marks_replay_through_the_agent_tools(api, tmp_path):
    pinned = json.loads(PINNED.read_text(encoding="utf-8"))
    listed = json.loads(LISTED.read_text(encoding="utf-8"))
    rain = next(a for a in listed["assets"] if a["name"] == "rain bed.wav")
    handlers = load_tools().handlers_for(api)

    def call(name, **args):
        out = json.loads(asyncio.run(handlers[name](args)))
        assert out["ok"], out
        return out["data"]

    with mock.patch.object(api, "_active_hermes_home", return_value=tmp_path):
        for write in pinned["writes"]:
            for change in write["changes"]:
                assert change["item_id"] == rain["item_id"], "the UI marks the id /media/list gives the file"
            data = call("continuo_media_marks_write", schema="studio.media-marks/1", owner_scope=pinned["owner_scope"],
                        expected_revision=write["rev"], changes=write["changes"])
            assert data["revision"] == write["rev"] + 1
        read = call("continuo_media_marks_read", schema="studio.media-marks/1", owner_scope=pinned["owner_scope"])
    mark = read["items"][rain["item_id"]]
    assert (mark["rating"], mark["kept"], mark["tags"]) == (4, True, ["rain"])
    assert read["revision"] == len(pinned["writes"])
