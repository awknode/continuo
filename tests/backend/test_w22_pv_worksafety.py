"""Lane w22-pv work-safety rows (independent review F3-F5),
through the real routes as the page and Hermes call them:
* SCR-081 (F4): undoing Hermes' camera change never erases a set the artist made later (a camera-only change touches no
  set), and the undone lens stays undone (camera.lens_mm and details.lens restored together, stable under a later edit);
* SCR-080 (F3): a camera write carries the shot plan's revision; a stale one is refused (previz_conflict) and the newer
  camera stays; a write without it is refused (revision_required), never last-writer-wins;
* SCR-082 (F5): the two planning files commit both-or-neither: a failed second publication leaves the complete old state
  (no camera change without its review record), and a commit interrupted mid-way is rolled back on the next open.
"""
from __future__ import annotations

import json
from unittest import mock

import pytest

from tests.backend.test_timeline_routes import api, env, load_tools  # noqa: F401

SCRIPT = "INT. ROOM - DAY\n\nMARA waits.\n\nCLOSE ON MARA\n\nWIDE ON THE ROOM\n"


def _cam(lens=35, height=1.6):
    return {"lens_mm": lens, "sensor_w_mm": 36, "aspect": "16:9", "roll_deg": 0, "start": {"pos": [0, height, 4], "at": [0, 1.6, 0]}}


def _setup(env):  # noqa: F811
    out = json.loads(json.dumps(env.call("continuo_script_import", project_ref=env.ref, expected_revision=0, by="hermes", format="fountain", text=SCRIPT)))
    assert (out.get("data") or out).get("saved"), out
    a = env.api
    import asyncio
    rows = asyncio.run(a.projects_script_read(a.ScriptReadRequest(project_ref=a.ProjectReference(**env.ref))))["derived"]["shots"]
    return a.ProjectReference(**env.ref), rows[0]["scene"], rows[0]["id"]


def _plan_rev(a, ref):
    return a._shot_plan_read(a.ShotPlanReadRequest(project_ref=ref))["revision"]


def _setcam(a, ref, shot, cam, who, rev="read"):
    with mock.patch.object(a, "_film_caller", return_value=who):
        args = {"project_ref": ref, "shot": shot, "camera": cam}
        if "expected_revision" not in a.PrevizCameraRequest.model_fields:  # the base had no revision on this door
            rev = None
        if rev == "read":
            args["expected_revision"] = _plan_rev(a, ref)
        elif rev is not None:
            args["expected_revision"] = rev
        return a._previz_answer(lambda: a._previz_camera(a.PrevizCameraRequest(**args)))


def _undo(a, ref, pid):
    with mock.patch.object(a, "_film_caller", return_value="artist"):
        return a._previz_answer(lambda: a._previz_review(a.PrevizReviewRequest(project_ref=ref, action="undo", proposal=pid)))


def test_081_undoing_a_camera_change_keeps_a_later_artist_set(env):  # noqa: F811
    a = env.api
    ref, scene, shot = _setup(env)
    _setcam(a, ref, shot, _cam(), "artist")
    proposed = _setcam(a, ref, shot, _cam(lens=85), "hermes")
    assert proposed["ok"] and proposed["proposal"], proposed
    with mock.patch.object(a, "_film_caller", return_value="artist"):
        added = a._previz_figure(a.PrevizFigureRequest(project_ref=ref, scene=scene, figure={"name": "ARTIST NEW FIGURE"}))
    assert len(added["scenes"][scene]["figures"]) == 1
    undone = _undo(a, ref, proposed["proposal"])
    assert undone["ok"], undone
    assert [f["name"] for f in undone["scenes"][scene]["figures"]] == ["ARTIST NEW FIGURE"], undone["scenes"]
    stored = json.loads((env.directory / "state" / "previz.json").read_text(encoding="utf-8"))
    assert [f["name"] for f in stored["scenes"][scene]["figures"]] == ["ARTIST NEW FIGURE"]
    assert undone["cameras"][shot]["lens_mm"] == 35


def test_081_an_undone_lens_stays_undone(env):  # noqa: F811
    a = env.api
    ref, scene, shot = _setup(env)
    _setcam(a, ref, shot, _cam(), "artist")
    changed = _setcam(a, ref, shot, _cam(lens=85), "hermes")
    undone = _undo(a, ref, changed["proposal"])
    assert undone["ok"], undone
    record = a._shot_plan_read(a.ShotPlanReadRequest(project_ref=ref))["shots"][shot]
    assert record["camera"]["lens_mm"] == 35 and record["details"]["lens"] == 35, record
    with mock.patch.object(a, "_film_caller", return_value="artist"):
        note = a._shot_plan_write(a.ShotPlanWriteRequest(project_ref=ref, expected_revision=undone["shot_plan_revision"], changes=[{"shot": shot, "details": {"notes": "unrelated note"}}]))
    assert note["ok"] and note["shots"][shot]["camera"]["lens_mm"] == 35 and note["shots"][shot]["details"]["lens"] == 35, note["shots"][shot]


def test_081_undo_refuses_after_a_later_lens_edit(env):  # noqa: F811
    a = env.api
    ref, scene, shot = _setup(env)
    _setcam(a, ref, shot, _cam(), "artist")
    changed = _setcam(a, ref, shot, _cam(lens=85), "hermes")
    with mock.patch.object(a, "_film_caller", return_value="artist"):
        a._shot_plan_write(a.ShotPlanWriteRequest(project_ref=ref, expected_revision=_plan_rev(a, ref), changes=[{"shot": shot, "details": {"lens": 50}}]))
    out = _undo(a, ref, changed["proposal"])
    assert out["ok"] is False and out["reason_code"] == "proposal_conflict", out
    assert a._shot_plan_read(a.ShotPlanReadRequest(project_ref=ref))["shots"][shot]["camera"]["lens_mm"] == 50


def test_080_a_stale_camera_write_is_refused(env):  # noqa: F811
    a = env.api
    ref, scene, shot = _setup(env)
    first = _setcam(a, ref, shot, _cam(), "artist")
    stale_rev = first["shot_plan_revision"]
    stale = {k: v for k, v in first["cameras"][shot].items() if k != "height_m"}
    newer = _setcam(a, ref, shot, _cam(lens=85), "hermes")
    assert newer["ok"], newer
    stale["start"]["pos"][1] = 2.0
    refused = _setcam(a, ref, shot, stale, "artist", rev=stale_rev)
    assert refused["ok"] is False and refused["reason_code"] == "previz_conflict", refused
    cam = a._shot_plan_read(a.ShotPlanReadRequest(project_ref=ref))["shots"][shot]["camera"]
    assert cam["lens_mm"] == 85 and cam["start"]["pos"][1] == 1.6, cam


def test_080_a_camera_write_without_the_revision_is_refused(env):  # noqa: F811
    a = env.api
    ref, scene, shot = _setup(env)
    out = _setcam(a, ref, shot, _cam(), "artist", rev=None)
    assert out["ok"] is False and out["reason_code"] == "revision_required", out
    tool = env.call("continuo_previz_camera", project_ref=env.ref, shot=shot, camera=_cam())
    data = tool.get("data") or tool
    assert data.get("ok") is False and data.get("reason_code") == "revision_required", tool


def test_082_a_failed_second_publication_leaves_the_old_state(env):  # noqa: F811
    a = env.api
    ref, scene, shot = _setup(env)
    _setcam(a, ref, shot, _cam(), "artist")
    plan_before = (env.directory / "state" / "shot-plan.json").read_bytes()
    tx = a._planning_module("store")._Transaction
    real = tx.save

    def fail_second(self, name, document):
        if name == "previz.json":
            raise a.studio_core.ProjectError("project_io_failed", "injected failure of the second publication")
        return real(self, name, document)

    with mock.patch.object(tx, "save", fail_second):
        refused = _setcam(a, ref, shot, _cam(lens=135), "hermes")
    assert refused["ok"] is False, refused
    disk = json.loads((env.directory / "state" / "shot-plan.json").read_bytes())
    assert disk["shots"][shot]["camera"]["lens_mm"] == 35, "no camera change without its review record"
    assert json.loads(plan_before)["revision"] == disk["revision"]
    read = a._previz_answer(lambda: a._previz_read(a.PrevizReadRequest(project_ref=ref)))
    assert read["cameras"][shot]["lens_mm"] == 35 and not [p for p in read["proposals"] if p["state"] == "open"], read


def test_082_an_interrupted_commit_is_rolled_back_on_the_next_open(env):  # noqa: F811
    """A process dies between the two publications: the next open restores the complete old state from the journal."""
    a = env.api
    ref, scene, shot = _setup(env)
    _setcam(a, ref, shot, _cam(), "artist")
    tx = a._planning_module("store")._Transaction
    real = tx.save

    class Crash(BaseException):
        pass

    def crash_second(self, name, document):
        if name == "previz.json":
            raise Crash()
        return real(self, name, document)

    with mock.patch.object(tx, "save", crash_second), pytest.raises(Crash):
        with mock.patch.object(a, "_film_caller", return_value="hermes"):
            extra = {"expected_revision": _plan_rev(a, ref)} if "expected_revision" in a.PrevizCameraRequest.model_fields else {}
            a._previz_camera(a.PrevizCameraRequest(project_ref=ref, shot=shot, camera=_cam(lens=135), **extra))
    # the crash left the first file published (what a dying process leaves behind)
    assert json.loads((env.directory / "state" / "shot-plan.json").read_bytes())["shots"][shot]["camera"]["lens_mm"] == 135
    read = a._previz_answer(lambda: a._previz_read(a.PrevizReadRequest(project_ref=ref)))
    assert read["ok"] and read["cameras"][shot]["lens_mm"] == 35, read
    assert json.loads((env.directory / "state" / "shot-plan.json").read_bytes())["shots"][shot]["camera"]["lens_mm"] == 35
