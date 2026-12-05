"""Lane p10-vid item 2 (CUT-113): the offline export refusal says the same fact as Deliver's button.

Deliver's Check before render names offline sources as one block row ("Offline: 1 picture clip.", export_check.py) and
the blocked primary reads "Add to render queue: 1 picture clip offline" (``blockReason`` in
``src/timeline/deliver/deliver-settings.js``). Hermes' ``continuo_timeline_export`` on the same cut used to answer
"Some sources are offline; relink them before export." (other words, no count). The refusal now carries the check's
words with the same counting (picture clips in the render range, sound clips and the song lane named separately);
code and details stay.
"""
from __future__ import annotations

import json
import re

import pytest

from tests.backend.helpers import repository_root
from tests.backend.test_timeline_export_route import _call, env  # noqa: F401 - the module fixture

DELIVER = repository_root() / "desktop" / "film-suite" / "src" / "timeline" / "deliver" / "deliver-settings.js"


def block_reason(code: str, message: str) -> str:
    """deliver-settings.js blockReason for one block item: strip the final '.', 'Offline: X' -> 'X offline'."""
    text = re.sub(r"\.$", "", message)
    return re.sub(r"^Offline: ", "", text) + " offline" if code == "offline" else text


def test_the_page_rule_ported_here_is_the_pages_rule():
    source = DELIVER.read_text(encoding="utf-8")
    assert "const m = String(i.message || '').replace(/\\.$/, '')" in source
    assert "return i.code === 'offline' ? m.replace(/^Offline: /, '') + ' offline' : m" in source


def _check(env, body):
    keep = {key: value for key, value in body.items() if key in {"project_ref", "document", "sources", "music", "range", "timeline_id"}}
    answer = _call(env, "continuo_timeline_export_check", keep)
    assert answer["http_status"] == 200, answer
    return answer["data"]


@pytest.mark.parametrize("gone,count", [(("take_b48",), "1 picture clip"), (("take_b48", "pic_43"), "2 picture clips")])
def test_offline_export_names_the_count_like_the_button(env, gone, count):
    body = json.loads(json.dumps(env["body"]))
    for ref in gone:
        del body["sources"][ref]
    result = _call(env, "continuo_timeline_export", body)
    assert result["ok"] is False
    error = result["data"]["error"]
    assert error["code"] == "source_offline"
    assert error["message"] == f"Offline: {count}."
    check = _check(env, body)
    offline = [item for item in check["items"] if item["code"] == "offline"]
    assert len(offline) == 1 and offline[0]["message"] == error["message"]
    assert block_reason("offline", error["message"]) == f"{count} offline"  # "Add to render queue: <this>"
    assert error["details"]["items"] == offline[0]["clips"]


def test_the_song_lane_is_named_apart_from_the_picture_clips(env):
    body = json.loads(json.dumps(env["body"]))
    del body["sources"]["take_b48"]
    # a file inside the approved folder that is not the pinned song: the song lane reads offline (its sha differs)
    body["music"] = {next(iter(body["music"])): str(env["sources"]["take_a24"])}
    result = _call(env, "continuo_timeline_export", body)
    error = result["data"]["error"]
    assert error["code"] == "source_offline"
    assert error["message"] == "Offline: 1 picture clip, 1 music."
    assert error["details"] == {"items": ["c_b1", "M1"]}
    check = _check(env, body)
    assert [item["message"] for item in check["items"] if item["code"] == "offline"] == [error["message"]]
