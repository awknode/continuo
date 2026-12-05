"""VID-214: "Use as blockout" is a Script page verb Hermes can call, script_previz_blockout {shot}.

The page runs the same handler as Previz > More > Use as blockout: it renders the shot's camera move (only the
renderer has the frames), writes the clip into the project's media/ and hands it to Video as Reference clip 1. The
bridge checks the payload in words; continuo_suite_action offers the verb and waits long enough for the render.
"""
from __future__ import annotations

import json
import tempfile
import threading
import time
from pathlib import Path
from unittest import mock

import pytest

from tests.backend.test_suite_frame import load_agent, snapshot
from tests.backend.test_w17_pgem_bridge import load_bridge


def test_the_bridge_takes_a_shot_and_refuses_anything_else_in_words():
    bridge = load_bridge()
    assert bridge.validate_action("script_previz_blockout", {"shot": "sh-0000000a"}) == {"shot": "sh-0000000a"}
    for payload, words in (({}, "script_previz_blockout {shot: sh-xxxxxxxx}"), ({"shot": "2.1"}, "shot must be a shot id (sh-xxxxxxxx)"),
                           ({"shot": "sh-0000000a", "x": 1}, "script_previz_blockout {shot: sh-xxxxxxxx}")):
        with pytest.raises(bridge.SuiteBridgeError) as refused:
            bridge.validate_action("script_previz_blockout", payload)
        assert words in str(refused.value)


def test_the_suite_action_tool_offers_the_verb_and_names_its_payload():
    agent = load_agent()
    tools = {name: (description, properties) for name, description, properties, *_ in agent._SUITE_TOOLS}
    description, properties = tools["continuo_suite_action"]
    assert "script_previz_blockout" in properties["action"]["enum"]
    assert "script_previz_blockout {shot: sh-xxxxxxxx}" in properties["payload"]["description"]
    assert "Use as blockout" in description and "Reference clip 1" in description
    # The take is the shortest length the model renders that holds the shot, and the answer says so in words.
    assert "from continuo_take_length" in description
    assert "holds_shot (false = the shot is longer than the model's longest take)" in description
    # The take is a length on the model's frame grid: the answer carries the exact submit (args) and its frames.
    assert "the shortest length on the model's frame grid that holds the shot" in description
    assert "args (the exact length a submit sends, e.g. {duration_seconds: 6, frames: 141} for a 5.2 s shot)" in description
    # References holds one Previz blockout: the answer names the clips in their order and an own clip that had to leave.
    assert "reference_clips (the file names References then holds, in order: the one Previz blockout first" in description
    assert "pushed_out and reference_note (the words the Video page shows)" in description


def test_hermes_waits_for_the_render_and_gets_the_pages_answer():
    """The page acknowledges after the render and the encode (seconds, not the 4 s of a click): the tool waits."""
    agent = load_agent()
    with tempfile.TemporaryDirectory() as tmp:
        store = agent.suite_bridge.SuiteBridgeStore(Path(tmp))
        window = "win_" + "8" * 32
        store.write_snapshot(window, snapshot())
        # a 6.4 s shot: the page's answer carries the backend's take (158 frames = 6.58 s, sent as duration_seconds 6 with
        # frames 158) and its note
        applied = {"shot": "sh-0000000a", "clip": "media/sh-0000000a-normal-864x480-158f-0a1b2c3d.mp4", "reference_clip": 1, "keyframe": 1,
                   "args": {"duration_seconds": 6, "frames": 158}, "duration_seconds": 6, "frames": 158, "fps": 24, "seconds": 6.583,
                   "holds_shot": True, "width": 864, "height": 480,
                   "note": "The shot is 6.4 s; the take is 6.58 s (158 frames), the shortest length MiniMax H3 · References "
                           "renders that holds the whole shot."}

        def renderer():
            pending = []
            while not pending:
                pending = store.pending(window)
                time.sleep(0.01)
            time.sleep(5.0)  # longer than the 4 s a click-like action waits
            store.ack(window, pending[0]["action_id"], {"ok": True, "reason_code": None, "message": None, "applied": applied})

        worker = threading.Thread(target=renderer, daemon=True)
        with mock.patch.object(agent, "_suite_bridge_store", return_value=store):
            worker.start()
            out = json.loads(agent._handle_suite_action({"action": "script_previz_blockout", "payload": {"shot": "sh-0000000a"}}))
        worker.join(timeout=10)
    assert out["ok"] is True and out["status"] == "acknowledged" and out["applied"] == applied, out


def test_a_refusal_of_the_page_reaches_hermes_in_its_words():
    agent = load_agent()
    with tempfile.TemporaryDirectory() as tmp:
        store = agent.suite_bridge.SuiteBridgeStore(Path(tmp))
        window = "win_" + "9" * 32
        store.write_snapshot(window, snapshot())
        words = "Keep a frame first: Keep frame (K) on 1.1 makes the keyframe of the take."

        def renderer():
            pending = []
            while not pending:
                pending = store.pending(window)
                time.sleep(0.01)
            store.ack(window, pending[0]["action_id"], {"ok": False, "reason_code": "previz_no_kept_frame", "message": words, "applied": None})

        worker = threading.Thread(target=renderer, daemon=True)
        with mock.patch.object(agent, "_suite_bridge_store", return_value=store):
            worker.start()
            out = json.loads(agent._handle_suite_action({"action": "script_previz_blockout", "payload": {"shot": "sh-0000000a"}}))
        worker.join(timeout=5)
    assert out["ok"] is False and out["reason_code"] == "previz_no_kept_frame" and out["message"] == words


def test_the_skill_says_what_the_hand_off_leaves_to_do_before_a_submit():
    """The hand-off carries the camera only: keyframe 1 is the Previz frame itself and the prompt holds one camera
    line, so a take submitted as it stands looks like the Previz. The page leaves that to the person; Hermes is told
    to develop the start picture and write the prompt first."""
    skill = (Path(__file__).resolve().parents[2] / "backend" / "film-suite" / "skills" / "continuo" / "SKILL.md").read_text(encoding="utf-8")
    text = " ".join(skill.split())
    assert "The hand-off carries the camera only" in text
    assert "keyframe 1 is the Previz frame itself" in text and "the prompt holds only the camera line" in text
    assert "a take submitted as it stands looks like the Previz" in text
    assert "develop the kept frame into the start picture" in text and "`continuo_use_in_shoot`" in text
    assert "write the whole prompt (`film-suite:video-prompts`)" in text
