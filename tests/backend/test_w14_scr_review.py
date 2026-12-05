"""Hermes' changes reviewed in the sheet (lane w14-scr, SCR-071, board D-1 Tafel 1 A).

Reference: Final Draft 13 Revision Mode (revised text marked per line) with per-change Accept/Undo like Google Docs
suggestions / VS Code Keep-Undo. The backend keeps one small review record per project beside the script revisions
(``script/review.json``): for every scene Hermes changed, the scene's text before Hermes (the baseline). The page
diffs baseline -> current text into changes; Accept moves the baseline, Undo writes the old run back (an ordinary
artist revision), Accept all / Undo all clear the record. The record survives a page switch and an app restart
because it lives in the project, and a Hermes write made while the page is closed is recorded too.
"""
from __future__ import annotations

import json

import pytest

from tests.backend.test_script_store import SCENE_ONE, SCENE_TWO, change, load_script_core  # noqa: F401
from tests.backend.test_script_store import api, mods, project  # noqa: F401  (fixtures)
from tests.backend.test_script_verbs import env  # noqa: F401  (fixture)


def test_a_hermes_write_records_the_scene_text_before_it(project, mods):
    script, directory, pid = project
    s1 = change(mods, script, directory, pid, "scene_add", {"text": SCENE_ONE}, 0)["result"]["scene"]
    s2 = change(mods, script, directory, pid, "scene_add", {"text": SCENE_TWO}, 1)["result"]["scene"]
    assert script.review(directory, project_id=pid)["scenes"] == {}
    change(mods, script, directory, pid, "scene_write", {"scene": s1, "text": SCENE_ONE + "\n\nShe sits."}, 2, by="hermes")
    rec = script.review(directory, project_id=pid)
    assert rec["scenes"] == {s1: SCENE_ONE} and rec["hermes_revision"] == 3 and rec["label"] == "scene_write"
    # A second Hermes write keeps the first baseline of that scene and adds the next scene.
    change(mods, script, directory, pid, "scene_write", {"scene": s1, "text": SCENE_ONE + "\n\nShe stands."}, 3, by="hermes")
    change(mods, script, directory, pid, "scene_write", {"scene": s2, "text": SCENE_TWO + "\n\nHe stops."}, 4, by="hermes")
    assert script.review(directory, project_id=pid)["scenes"] == {s1: SCENE_ONE, s2: SCENE_TWO}
    # The file lives beside the revisions; exports and the plain Fountain never carry it.
    assert (directory / "script" / "review.json").is_file()
    assert "She sits" not in (directory / "script" / "script.fountain").read_text(encoding="utf-8")


def test_accept_moves_the_baseline_and_a_scene_back_at_its_baseline_leaves_the_record(project, mods):
    script, directory, pid = project
    s1 = change(mods, script, directory, pid, "scene_add", {"text": SCENE_ONE}, 0)["result"]["scene"]
    new = SCENE_ONE + "\n\nShe sits."
    change(mods, script, directory, pid, "scene_write", {"scene": s1, "text": new}, 1, by="hermes")
    # Accept the change: the baseline becomes the current text -> nothing open -> the scene leaves the record.
    hr = script.review(directory, project_id=pid)["hermes_revision"]  # w14-fix: a decision names the record it was read at
    rec = script.review(directory, project_id=pid, baselines={s1: new}, expected_hermes_revision=hr)
    assert rec["scenes"] == {}
    change(mods, script, directory, pid, "scene_write", {"scene": s1, "text": SCENE_ONE}, 2, by="hermes")
    assert script.review(directory, project_id=pid)["scenes"] == {s1: new}
    # The artist writes the old text back (Undo of the only change): the record drops the scene by itself.
    change(mods, script, directory, pid, "scene_write", {"scene": s1, "text": new}, 3)
    assert script.review(directory, project_id=pid)["scenes"] == {}
    # Clear: Accept all.
    change(mods, script, directory, pid, "scene_write", {"scene": s1, "text": SCENE_ONE}, 4, by="hermes")
    hr = script.review(directory, project_id=pid)["hermes_revision"]
    assert script.review(directory, project_id=pid, clear=True, expected_hermes_revision=hr)["scenes"] == {}


def test_the_review_refuses_unknown_scenes_and_bad_text(project, mods):
    script, directory, pid = project
    s1 = change(mods, script, directory, pid, "scene_add", {"text": SCENE_ONE}, 0)["result"]["scene"]
    change(mods, script, directory, pid, "scene_write", {"scene": s1, "text": SCENE_ONE + "\n\nX."}, 1, by="hermes")
    hr = script.review(directory, project_id=pid)["hermes_revision"]  # w14-fix: at the current record, still refused
    with pytest.raises(ValueError) as unknown:
        script.review(directory, project_id=pid, baselines={"s-00000000": "x"}, expected_hermes_revision=hr)
    assert unknown.value.code == "review_unknown_scene"
    with pytest.raises(ValueError) as bad:
        script.review(directory, project_id=pid, baselines={s1: 5}, expected_hermes_revision=hr)
    assert bad.value.code == "invalid_op"


def test_route_and_agent_tool_read_and_accept(env):
    out = env.call("continuo_script_scene_add", expected_revision=env.rev(), text=SCENE_ONE, by="artist")
    sid = out["data"]["scene"]
    env.call("continuo_script_scene_write", expected_revision=env.rev(), scene=sid, text=SCENE_ONE + "\n\nShe sits.", by="hermes")
    read = env.call("continuo_hermes_changes")
    assert read["ok"], read
    assert read["data"]["scenes"] == {sid: SCENE_ONE} and read["data"]["hermes_revision"] == env.rev()
    hr = read["data"]["hermes_revision"]  # w14-fix: a decision names the record it was read at
    acc = env.call("continuo_hermes_changes", baselines={sid: SCENE_ONE + "\n\nShe sits."}, expected_hermes_revision=hr)
    assert acc["ok"] and acc["data"]["scenes"] == {}
    bad = env.call("continuo_hermes_changes", baselines={"s-00000000": "x"}, expected_hermes_revision=hr)
    assert not bad["ok"] and "review_unknown_scene" in str(bad), bad


def test_undo_writes_the_old_text_back_as_one_artist_revision_and_refuses_a_stale_scene(env):
    sid = env.call("continuo_script_scene_add", expected_revision=env.rev(), text=SCENE_ONE, by="artist")["data"]["scene"]
    env.call("continuo_script_scene_write", expected_revision=env.rev(), scene=sid, text=SCENE_ONE.replace("Mara waits.", "Mara waits. She smokes."), by="hermes")
    hermes_rev = env.rev()
    out = env.call("continuo_hermes_changes", undo=[{"scene": sid, "text": SCENE_ONE}], expected_revision=hermes_rev)
    assert out["ok"], out
    assert out["data"]["scenes"] == {} and out["data"]["revision"] == hermes_rev + 1
    listed = env.call("continuo_script_revisions")["data"]["revisions"]
    # w14-fix (S1): this undo comes through the agent tool, so it is Hermes' revision (the page's undo stays the artist's).
    assert (listed[0]["by"], listed[0]["label"]) == ("hermes", "Hermes: Undo Hermes change")
    assert env.call("continuo_script_read")["data"]["state"]["scenes"][sid]["text"] == SCENE_ONE
    # Hermes writes again; the artist edits the scene; an Undo from before that edit is refused (scene_conflict).
    env.call("continuo_script_scene_write", expected_revision=env.rev(), scene=sid, text=SCENE_ONE + "\n\nX.", by="hermes")
    stale = env.rev()
    env.call("continuo_script_scene_write", expected_revision=env.rev(), scene=sid, text=SCENE_ONE + "\n\nY.", by="artist")
    refused = env.call("continuo_hermes_changes", undo=[{"scene": sid, "text": SCENE_ONE}], expected_revision=stale)
    assert not refused["ok"] and "scene_conflict" in json.dumps(refused), refused
