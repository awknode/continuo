"""Lane w16-scr, SCR-073: a stale window's older review base can never mark the artist's words as Hermes'.

Reference: the w14 cold probe S2b (a cold probe) and Final Draft 13 /
Google Docs collaboration: a decision made on an older copy of a scene is refused as a conflict, never applied.
A baseline post names the script revision it was computed on (``base_revision``); when a scene it touches was saved
after that revision, the post is refused with ``review_stale_base`` (HTTP 409, details.current = the record now).
"""
from __future__ import annotations

import pytest

from tests.backend.test_script_store import SCENE_ONE, change  # noqa: F401
from tests.backend.test_script_store import api, mods, project  # noqa: F401
from tests.backend.test_script_verbs import env  # noqa: F401
from tests.backend.test_w14_fix_review import _route

T0 = SCENE_ONE
T1 = SCENE_ONE + "\n\nShe sits."
T2 = SCENE_ONE + "\n\nShe sits.\n\nShe drinks."
ARTIST = T0.replace("Mara waits.", "Mara waits by the door.")


def _s2b(mods, script, d, pid):
    """The S2b sequence up to the artist's own edit; answers (scene id, the review record, the stale page's revision)."""
    s1 = change(mods, script, d, pid, "scene_add", {"text": T0}, 0)["result"]["scene"]
    change(mods, script, d, pid, "scene_write", {"scene": s1, "text": T1}, 1, by="hermes")  # Hermes A
    change(mods, script, d, pid, "scene_write", {"scene": s1, "text": T2}, 2, by="hermes")  # Hermes B
    change(mods, script, d, pid, "scene_write", {"scene": s1, "text": T0}, 3, by="hermes")  # Hermes C: back to T0
    stale = script.review(d, project_id=pid)  # window 2 reads the record here (script revision 4) and goes stale
    change(mods, script, d, pid, "scene_write", {"scene": s1, "text": ARTIST}, 4)  # the artist's own edit (revision 5)
    return s1, script.review(d, project_id=pid), stale


def test_stale_window_older_base_is_refused(project, mods):
    script, d, pid = project
    s1, rec, stale = _s2b(mods, script, d, pid)
    assert stale["revision"] == 4 and rec["revision"] == 5
    # The stale window posts the older baseline T2, decided on revision 4 at the same hermes_revision.
    with pytest.raises(mods["ops"].ScriptConflict) as caught:
        script.review(d, project_id=pid, baselines={s1: T2}, expected_hermes_revision=rec["hermes_revision"],
                      base_revision=stale["revision"])
    assert caught.value.code == "review_stale_base"
    assert caught.value.details["current"]["revision"] == 5
    after = script.review(d, project_id=pid)
    # Nothing was applied: the artist's words are never inside a Hermes baseline (so never drawn as Hermes' change).
    assert "by the door" not in after["scenes"].get(s1, "") and after["scenes"] == rec["scenes"]


def test_current_window_baseline_still_lands(project, mods):
    """The window that saw the artist's edit (base = the current revision) still moves the baseline while he types."""
    script, d, pid = project
    s1, rec, _stale = _s2b(mods, script, d, pid)
    mapped = T2.replace("Mara waits.", "Mara waits by the door.")
    out = script.review(d, project_id=pid, baselines={s1: mapped}, expected_hermes_revision=rec["hermes_revision"],
                        base_revision=rec["revision"])
    assert out["scenes"][s1] == mapped


def test_base_on_untouched_scene_lands(project, mods):
    """A later save of ANOTHER scene does not make a baseline post for this scene stale (per scene, as the task says)."""
    script, d, pid = project
    s1 = change(mods, script, d, pid, "scene_add", {"text": T0}, 0)["result"]["scene"]
    change(mods, script, d, pid, "scene_write", {"scene": s1, "text": T1}, 1, by="hermes")
    seen = script.review(d, project_id=pid)
    change(mods, script, d, pid, "scene_add", {"text": "EXT. YARD - DAY\n\nRain."}, 2)  # another scene, revision 3
    rec = script.review(d, project_id=pid)
    out = script.review(d, project_id=pid, baselines={s1: None}, expected_hermes_revision=rec["hermes_revision"],
                        base_revision=seen["revision"])
    assert s1 not in out["scenes"]


def test_route_answers_409_review_stale_base(env):
    """The page's route: HTTP 409, code review_stale_base, the record now in details; nothing applied."""
    sid = env.call("continuo_script_scene_add", expected_revision=env.rev(), text=T0, by="artist")["data"]["scene"]
    for text in (T1, T2, T0):
        env.call("continuo_script_scene_write", expected_revision=env.rev(), scene=sid, text=text, by="hermes")
    stale = env.rev()
    hermes_rev = env.call("continuo_hermes_changes")["data"]["hermes_revision"]
    env.call("continuo_script_scene_write", expected_revision=env.rev(), scene=sid, text=ARTIST, by="artist")
    before = env.call("continuo_hermes_changes")["data"]["scenes"]
    out = _route(env, baselines={sid: T2}, expected_hermes_revision=hermes_rev, base_revision=stale)
    assert out["status"] == 409 and out["error"]["code"] == "review_stale_base", out
    assert out["error"]["details"]["current"]["revision"] == env.rev()
    assert env.call("continuo_hermes_changes")["data"]["scenes"] == before
    # The window that saw the artist's edit still lands its baseline.
    ok = _route(env, baselines={sid: None}, expected_hermes_revision=hermes_rev, base_revision=env.rev())
    assert "error" not in ok and sid not in ok["scenes"], ok
