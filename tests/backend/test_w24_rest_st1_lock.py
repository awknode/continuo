"""w24-rest ST1 lock (owner decision: parity with V/A tracks): set_track {locked} locks the cut's subtitle track; a locked
ST1 refuses every edit - by Hermes and by the hand - with the reason code a locked picture track answers ("locked");
Show / Hide and the unlock still work. Reference: Resolve's track lock (a locked track can be hidden, not edited)."""
from __future__ import annotations

from tests.backend.test_timeline_audio_sources import FFMPEG, TAKE, _ff, api, env, sounds  # noqa: F401
from tests.backend.test_w23_subs_routes import _call, _page, _transcribe, cut  # noqa: F401


def test_locked_st1_refuses_hand_and_hermes_like_a_locked_v_track(cut):  # noqa: F811
    _transcribe(cut)
    read = _call(cut, "continuo_subtitles_read", project_ref=cut.ref)["data"]
    cid = read["cues"][0]["id"]
    locked = _call(cut, "continuo_subtitles_apply", project_ref=cut.ref, expected_revision=read["revision"], ops=[{"op": "set_track", "locked": True}])["data"]
    assert locked["ok"] and locked["track"]["locked"] is True, locked
    rev = locked["revision"]
    hermes = _call(cut, "continuo_subtitles_apply", project_ref=cut.ref, expected_revision=rev, ops=[{"op": "set_text", "id": cid, "text": "No."}])["data"]
    hand = _page(cut, "projects_subtitles_apply", "SubtitlesApplyRequest", project_ref=cut.ref, expected_revision=rev, ops=[{"op": "move", "id": cid, "delta": 6}])
    style = _page(cut, "projects_subtitles_apply", "SubtitlesApplyRequest", project_ref=cut.ref, expected_revision=rev, ops=[{"op": "set_track", "style": {"size": 7}}])
    # The same code a locked V1 answers through the timeline route (V1 locked the way the hand's lock writes it).
    doc = _call(cut, "continuo_timeline_read", project_ref=cut.ref)["data"]
    state = doc["state"]
    v1 = next(t for t in state["timelines"][0]["tracks"] if t["id"] == "V1")
    v1["locked"] = True
    wrote = _call(cut, "continuo_timeline_write", project_ref=cut.ref, expected_revision=doc["revision"], state=state, label="Lock V1", by="artist")
    assert wrote["ok"], wrote
    v_rev = _call(cut, "continuo_timeline_read", project_ref=cut.ref)["data"]["revision"]
    v_clip = v1["items"][0]["id"]
    v_refusal = _call(cut, "continuo_timeline_apply", project_ref=cut.ref, expected_revision=v_rev, ops=[{"op": "delete", "clips": [v_clip]}])
    v_code = (v_refusal["data"].get("error") or {}).get("code")
    for answer in (hermes, hand, style):
        assert answer["ok"] is False and answer["reason_code"] == "locked" == v_code, (answer, v_refusal)
    # Show / Hide and the unlock still work; then edits land again.
    hide = _page(cut, "projects_subtitles_apply", "SubtitlesApplyRequest", project_ref=cut.ref, expected_revision=rev, ops=[{"op": "set_track", "enabled": False}])
    assert hide["ok"] and hide["track"]["enabled"] is False, hide
    unlock = _page(cut, "projects_subtitles_apply", "SubtitlesApplyRequest", project_ref=cut.ref, expected_revision=hide["revision"], ops=[{"op": "set_track", "locked": False}])
    assert unlock["ok"] and unlock["track"]["locked"] is False, unlock
    moved = _page(cut, "projects_subtitles_apply", "SubtitlesApplyRequest", project_ref=cut.ref, expected_revision=unlock["revision"], ops=[{"op": "move", "id": cid, "delta": 6}])
    assert moved["ok"], moved
