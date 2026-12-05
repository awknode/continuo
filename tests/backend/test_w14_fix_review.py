"""Fixes of Hermes' change review after the cold review of d6d73ff7 (lane w14-fix, SCR-071).

Reference: Final Draft 13 Revision Mode (revision marks belong to the revision that made them; restoring a revision
clears its marks) and the VS Code Keep/Undo snapshot (a decision taken on an older snapshot is refused, not applied).
"""
from __future__ import annotations

import asyncio
import json

import pytest

from tests.backend.test_script_store import SCENE_ONE, SCENE_TWO, change  # noqa: F401
from tests.backend.test_script_store import api, mods, project  # noqa: F401  (fixtures)
from tests.backend.test_script_verbs import env  # noqa: F401  (fixture)

T0 = SCENE_ONE
T1 = SCENE_ONE + "\n\nShe sits."
T2 = SCENE_ONE + "\n\nShe sits.\n\nShe drinks."


def _route(env, **body):
    """The review route as the page calls it: no agent caller context."""
    body.setdefault("project_ref", env.ref)
    request = env.api.ScriptReviewRequest(**body)
    out = asyncio.run(env.api.projects_script_review(request))
    if hasattr(out, "body"):
        return {"status": out.status_code, **json.loads(out.body)}
    return out


def _newest(env):
    return env.call("continuo_script_revisions")["data"]["revisions"][0]


def _scene(env, sid):
    return env.call("continuo_script_read")["data"]["state"]["scenes"][sid]


# --- item 1 · S1: attribution of the undo and its scope -------------------------------------------------------

def test_the_agent_undo_is_hermes_revision_and_the_page_undo_is_the_artists(env):
    sid = env.call("continuo_script_scene_add", expected_revision=env.rev(), text=T0, by="artist")["data"]["scene"]
    env.call("continuo_script_scene_write", expected_revision=env.rev(), scene=sid, text=T1, by="hermes")
    out = env.call("continuo_hermes_changes", undo=[{"scene": sid, "text": T0}], expected_revision=env.rev())
    assert out["ok"], out
    newest = _newest(env)
    assert (newest["by"], newest["label"]) == ("hermes", "Hermes: Undo Hermes change")
    assert _scene(env, sid)["by"] == "hermes" and _scene(env, sid)["text"] == T0
    # The same undo from the page (no caller context) is the artist's.
    env.call("continuo_script_scene_write", expected_revision=env.rev(), scene=sid, text=T1, by="hermes")
    out = _route(env, undo=[{"scene": sid, "text": T0}], expected_revision=env.rev())
    assert out.get("saved") is True, out
    newest = _newest(env)
    assert (newest["by"], newest["label"]) == ("artist", "Undo Hermes change")
    assert _scene(env, sid)["by"] == "artist"


def test_an_undo_of_a_scene_outside_the_review_record_is_refused(env):
    sid = env.call("continuo_script_scene_add", expected_revision=env.rev(), text=T0, by="artist")["data"]["scene"]
    sid2 = env.call("continuo_script_scene_add", expected_revision=env.rev(), text=SCENE_TWO, by="artist")["data"]["scene"]
    env.call("continuo_script_scene_write", expected_revision=env.rev(), scene=sid, text=T1, by="hermes")
    before = env.rev()
    out = env.call("continuo_hermes_changes", undo=[{"scene": sid2, "text": "EXT. NOWHERE - DAY\n\nHermes wrote this."}],
                   expected_revision=before)
    assert not out["ok"] and out["data"]["error"]["code"] == "review_unknown_scene", out
    assert _newest(env)["revision"] == before
    assert _scene(env, sid2)["text"] == SCENE_TWO
    # A mixed undo (one scene in the record, one not) writes nothing either.
    out = env.call("continuo_hermes_changes", undo=[{"scene": sid, "text": T0}, {"scene": sid2, "text": "X"}],
                   expected_revision=before)
    assert not out["ok"] and out["data"]["error"]["code"] == "review_unknown_scene", out
    assert _newest(env)["revision"] == before and _scene(env, sid)["text"] == T1


def test_undoing_one_of_two_runs_in_one_line_still_saves(env):
    line = "Mara waits."
    base = T0
    assert line in base
    sid = env.call("continuo_script_scene_add", expected_revision=env.rev(), text=base, by="artist")["data"]["scene"]
    both = base.replace(line, "Mara schon waits. Jedes Jahr ein Stück.")
    env.call("continuo_script_scene_write", expected_revision=env.rev(), scene=sid, text=both, by="hermes")
    # Undo only "schon": the line is in neither the current text nor the baseline.
    one = base.replace(line, "Mara waits. Jedes Jahr ein Stück.")
    out = env.call("continuo_hermes_changes", undo=[{"scene": sid, "text": one}], expected_revision=env.rev())
    assert out["ok"], out
    assert _scene(env, sid)["text"] == one and _newest(env)["by"] == "hermes"


# --- item 2 · S2 + S3: a decision taken on an older record is refused (review_conflict) -------------------------

def _refused(fn):
    with pytest.raises(ValueError) as caught:
        fn()
    return caught.value


def test_a_stale_accept_is_refused_and_the_later_hermes_change_stays_listed(project, mods):
    script, d, pid = project
    s1 = change(mods, script, d, pid, "scene_add", {"text": T0}, 0)["result"]["scene"]
    change(mods, script, d, pid, "scene_write", {"scene": s1, "text": T1}, 1, by="hermes")  # Hermes A
    seen = script.review(d, project_id=pid)
    change(mods, script, d, pid, "scene_write", {"scene": s1, "text": T2}, 2, by="hermes")  # Hermes B
    now = script.review(d, project_id=pid)
    exc = _refused(lambda: script.review(d, project_id=pid, baselines={s1: None},
                                         expected_hermes_revision=seen["hermes_revision"]))
    assert exc.code == "review_conflict" and exc.details["current"]["scenes"] == {s1: T0}
    assert exc.details["current"]["hermes_revision"] == now["hermes_revision"]
    assert script.review(d, project_id=pid) == now
    # Fresh: the same accept at the record's hermes_revision lands.
    rec = script.review(d, project_id=pid, baselines={s1: None}, expected_hermes_revision=now["hermes_revision"])
    assert rec["scenes"] == {}


def test_a_stale_accept_all_is_refused_and_a_fresh_one_clears(project, mods):
    script, d, pid = project
    s1 = change(mods, script, d, pid, "scene_add", {"text": T0}, 0)["result"]["scene"]
    s2 = change(mods, script, d, pid, "scene_add", {"text": SCENE_TWO}, 1)["result"]["scene"]
    change(mods, script, d, pid, "scene_write", {"scene": s1, "text": T1}, 2, by="hermes")
    seen = script.review(d, project_id=pid)
    change(mods, script, d, pid, "scene_write", {"scene": s2, "text": SCENE_TWO + "\n\nHe stops."}, 3, by="hermes")
    now = script.review(d, project_id=pid)
    exc = _refused(lambda: script.review(d, project_id=pid, clear=True, expected_hermes_revision=seen["hermes_revision"]))
    assert exc.code == "review_conflict"
    assert script.review(d, project_id=pid) == now and set(now["scenes"]) == {s1, s2}
    assert script.review(d, project_id=pid, clear=True, expected_hermes_revision=now["hermes_revision"])["scenes"] == {}


def test_a_decision_without_expected_hermes_revision_is_invalid(project, mods):
    script, d, pid = project
    s1 = change(mods, script, d, pid, "scene_add", {"text": T0}, 0)["result"]["scene"]
    change(mods, script, d, pid, "scene_write", {"scene": s1, "text": T1}, 1, by="hermes")
    for kw in ({"baselines": {s1: None}}, {"clear": True}):
        exc = _refused(lambda: script.review(d, project_id=pid, **kw))
        assert exc.code == "invalid_op" and "expected_hermes_revision" in str(exc)
    assert script.review(d, project_id=pid)["scenes"] == {s1: T0}
    # A plain read needs nothing.
    assert script.review(d, project_id=pid)["hermes_revision"] == 2


def test_a_hand_edit_baseline_after_an_artist_save_still_lands(project, mods):
    script, d, pid = project
    s1 = change(mods, script, d, pid, "scene_add", {"text": T0}, 0)["result"]["scene"]
    change(mods, script, d, pid, "scene_write", {"scene": s1, "text": T1}, 1, by="hermes")
    hr = script.review(d, project_id=pid)["hermes_revision"]
    typed = T1.replace("Mara waits.", "Mara waits by the door.")
    change(mods, script, d, pid, "scene_write", {"scene": s1, "text": typed}, 2)  # the artist's own save
    base = T0.replace("Mara waits.", "Mara waits by the door.")
    rec = script.review(d, project_id=pid, baselines={s1: base}, expected_hermes_revision=hr)
    assert rec["scenes"] == {s1: base} and rec["revision"] == 3


def test_the_route_answers_review_conflict_with_409_and_the_record_now(env):
    sid = env.call("continuo_script_scene_add", expected_revision=env.rev(), text=T0, by="artist")["data"]["scene"]
    env.call("continuo_script_scene_write", expected_revision=env.rev(), scene=sid, text=T1, by="hermes")
    old = env.call("continuo_hermes_changes")["data"]["hermes_revision"]
    env.call("continuo_script_scene_write", expected_revision=env.rev(), scene=sid, text=T2, by="hermes")
    out = _route(env, clear=True, expected_hermes_revision=old)
    assert out["status"] == 409 and out["error"]["code"] == "review_conflict", out
    assert out["error"]["details"]["current"]["scenes"] == {sid: T0}
    out = env.call("continuo_hermes_changes", baselines={sid: None})
    assert not out["ok"] and out["data"]["error"]["code"] == "invalid_op", out
    now = env.call("continuo_hermes_changes")["data"]["hermes_revision"]
    assert env.call("continuo_hermes_changes", clear=True, expected_hermes_revision=now)["data"]["scenes"] == {}


# --- item 3 · S5: an artist save that replaces scene text wholesale ends review of the scenes it changed ---------

def test_an_artist_restore_drops_the_restored_scenes_and_undo_cannot_overwrite_them(env):
    sid = env.call("continuo_script_scene_add", expected_revision=env.rev(), text=T0, by="artist")["data"]["scene"]
    sid2 = env.call("continuo_script_scene_add", expected_revision=env.rev(), text=SCENE_TWO, by="artist")["data"]["scene"]
    env.call("continuo_script_scene_write", expected_revision=env.rev(), scene=sid, text=T0 + "\n\nArtist line.", by="artist")
    artist_rev = env.rev()
    env.call("continuo_script_scene_write", expected_revision=env.rev(), scene=sid, text=T0, by="artist")
    env.call("continuo_script_scene_write", expected_revision=env.rev(), scene=sid, text=T1, by="hermes")
    env.call("continuo_script_scene_write", expected_revision=env.rev(), scene=sid2, text=SCENE_TWO + "\n\nHe stops.", by="hermes")
    assert set(env.call("continuo_hermes_changes")["data"]["scenes"]) == {sid, sid2}
    r = env.call("continuo_script_restore", expected_revision=env.rev(), revision=artist_rev, by="artist")
    assert r["ok"], r
    rec = env.call("continuo_hermes_changes")["data"]["scenes"]
    assert sid not in rec and sid2 not in rec, rec  # both scenes changed by the restore
    out = env.call("continuo_hermes_changes", undo=[{"scene": sid, "text": T0}], expected_revision=env.rev())
    assert not out["ok"] and out["data"]["error"]["code"] == "review_unknown_scene", out
    assert _scene(env, sid)["text"] == T0 + "\n\nArtist line."


def test_a_restore_keeps_scenes_it_did_not_change_and_a_hermes_restore_records(project, mods):
    script, d, pid = project
    s1 = change(mods, script, d, pid, "scene_add", {"text": T0}, 0)["result"]["scene"]
    s2 = change(mods, script, d, pid, "scene_add", {"text": SCENE_TWO}, 1)["result"]["scene"]
    change(mods, script, d, pid, "scene_write", {"scene": s1, "text": T0 + "\n\nArtist line."}, 2)  # r3
    change(mods, script, d, pid, "scene_write", {"scene": s2, "text": SCENE_TWO + "\n\nHe stops."}, 3, by="hermes")  # r4
    kept = script.read_revision(d, project_id=pid, revision=3)["state"]

    def restore(by, expected):
        def mutate(state, current, revision):
            return mods["ops"].apply(state, "restore", {"target": kept, "target_revision": 3, "current": current},
                                     expected_revision=expected, revision=revision, by=by)
        return script.change(d, project_id=pid, expected_revision=expected, mutate=mutate, label="restore", by=by,
                             wholesale=True)
    # Hermes restores r3 (undoes its own s2 change: s2 back at its baseline leaves the record as today).
    restore("hermes", 4)
    assert script.review(d, project_id=pid)["scenes"] == {}
    change(mods, script, d, pid, "scene_write", {"scene": s2, "text": SCENE_TWO + "\n\nHe runs."}, 5, by="hermes")  # r6
    change(mods, script, d, pid, "scene_write", {"scene": s1, "text": T1}, 6, by="hermes")  # r7
    kept = script.read_revision(d, project_id=pid, revision=6)["state"]  # s1 = artist line, s2 = He runs
    restore("artist", 7)  # changes s1 only
    assert script.review(d, project_id=pid)["scenes"] == {s2: SCENE_TWO}
    # A Hermes restore records its baselines as any Hermes save does.
    kept = script.read_revision(d, project_id=pid, revision=2)["state"]  # both scenes as first written
    restore("hermes", 8)
    rec = script.review(d, project_id=pid)["scenes"]
    # s1 is recorded with the artist's text before Hermes; s2 is back at its baseline and leaves the record.
    assert rec == {s1: T0 + "\n\nArtist line."}, rec


def test_an_import_after_a_hermes_change_still_prunes(env):
    sid = env.call("continuo_script_scene_add", expected_revision=env.rev(), text=T0, by="artist")["data"]["scene"]
    env.call("continuo_script_scene_write", expected_revision=env.rev(), scene=sid, text=T1, by="hermes")
    fountain = env.call("continuo_script_read", view="fountain")["data"]["fountain"].replace("She sits.", "Imported by the artist.")
    i = env.call("continuo_script_import", expected_revision=env.rev(), format="fountain", text=fountain, by="artist")
    assert i["ok"], i
    assert env.call("continuo_hermes_changes")["data"]["scenes"] == {}


# --- item 4 · S6: the agent tool documents its whole path, in the decided order -------------------------------

def test_the_review_tool_states_read_accept_accept_all_undo_and_refusals_in_order(api):
    from tests.backend.test_agent_route_tools import load_tools
    desc = load_tools().schemas_for(api)["continuo_hermes_changes"]["description"]
    marks = ["scenes {scene id:", "baselines {scene id: text|null}", "expected_hermes_revision", "clear: true",
             "undo [{scene, text:", "WHOLE scene text", "expected_revision", "Hermes: Undo Hermes change",
             "review_unknown_scene", "review_conflict", "scene_conflict", "only when he asks"]
    at = [desc.find(m) for m in marks]
    assert all(i >= 0 for i in at) and at == sorted(at), dict(zip(marks, at))


# --- item 5 · S4: a damaged review.json is visible in the save's answer and Accept all recovers it --------------

def _damage(path, kind):
    if kind == "garbage":
        path.write_bytes(b"{nope")
    elif kind == "wrong_shape":
        path.write_text(json.dumps({"scenes": {}}), encoding="utf-8")
    else:
        path.mkdir()


@pytest.mark.parametrize("kind", ["garbage", "wrong_shape"])
def test_accept_all_replaces_an_unreadable_record_file_and_the_next_hermes_save_records(project, mods, kind):
    script, d, pid = project
    s1 = change(mods, script, d, pid, "scene_add", {"text": T0}, 0)["result"]["scene"]
    _damage(d / "script" / "review.json", kind)
    out = change(mods, script, d, pid, "scene_write", {"scene": s1, "text": T1}, 1, by="hermes")
    assert out["saved"] and out["review_saved"] is False
    with pytest.raises(ValueError) as unreadable:
        script.review(d, project_id=pid)
    assert unreadable.value.code == "invalid_script"
    # Missing expected_hermes_revision still refuses; any value is taken (no readable revision to compare).
    with pytest.raises(ValueError) as missing:
        script.review(d, project_id=pid, clear=True)
    assert missing.value.code == "invalid_op"
    rec = script.review(d, project_id=pid, clear=True, expected_hermes_revision=0)
    assert rec["scenes"] == {} and rec["hermes_revision"] == 0
    change(mods, script, d, pid, "scene_write", {"scene": s1, "text": T2}, 2, by="hermes")
    assert script.review(d, project_id=pid)["scenes"] == {s1: T1}


def test_a_directory_named_review_json_still_refuses(project, mods):
    script, d, pid = project
    change(mods, script, d, pid, "scene_add", {"text": T0}, 0)
    _damage(d / "script" / "review.json", "directory")
    with pytest.raises(Exception) as refused:
        script.review(d, project_id=pid, clear=True, expected_hermes_revision=0)
    assert getattr(refused.value, "code", None) == "invalid_project"
    assert (d / "script" / "review.json").is_dir()


def test_the_route_answer_names_review_saved(env):
    sid = env.call("continuo_script_scene_add", expected_revision=env.rev(), text=T0, by="artist")["data"]["scene"]
    out = env.call("continuo_script_scene_write", expected_revision=env.rev(), scene=sid, text=T1, by="hermes")
    assert out["data"]["review_saved"] is True
    (env.directory / "script" / "review.json").write_bytes(b"{nope")
    out = env.call("continuo_script_scene_write", expected_revision=env.rev(), scene=sid, text=T2, by="hermes")
    assert out["ok"] and out["data"]["saved"] and out["data"]["review_saved"] is False, out
    clear = env.call("continuo_hermes_changes", clear=True, expected_hermes_revision=0)
    assert clear["ok"] and clear["data"]["scenes"] == {}, clear
