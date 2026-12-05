"""Deliver sheet backend (t3 item 1): the export request takes a range (IN-OUT) and a folder inside
the project's approved folders; a finished package is shown by job id (/export/reveal). The Deliver
sheet sends exactly these bodies (checks/fixtures/timeline/deliver-requests.json, pinned by the
page-live section TlDeliver); the agent tool sends the same and gets the same package."""
from __future__ import annotations

import json
from pathlib import Path
from unittest import mock

import pytest

from tests.backend.fixtures.timeline_export import support
from tests.backend.test_timeline_export_route import FFMPEG, FFPROBE, _call, _finish, env  # noqa: F401 - shared fixture

pytestmark = pytest.mark.skipif(not FFMPEG.is_file() or not FFPROBE.is_file(), reason="ffmpeg is required")
PINNED = Path(__file__).resolve().parents[2] / "checks" / "fixtures" / "timeline" / "deliver-requests.json"


def _crop():
    return support.submodule("export_range")


def test_range_crops_the_document_frame_exact(env):
    doc = env["body"]["document"]
    timeline = doc["state"]["timelines"][0]
    lens = [i["duration_frames"] for i in timeline["tracks"][0]["items"]]
    cut = _crop().crop_document(doc, 10, 60)
    t = cut["state"]["timelines"][0]
    v1 = t["tracks"][0]["items"]
    assert sum(i["duration_frames"] for i in v1) == 50
    first = timeline["tracks"][0]["items"][0]
    assert v1[0]["duration_frames"] == lens[0] - 10 and v1[0]["source_in_frame"] == first["source_in_frame"] + 10
    assert t["start_tc_frame"] == timeline["start_tc_frame"] + 10
    assert all(10 <= m["frame"] + 10 < 60 for m in t["markers"])
    music = next(tr for tr in t["tracks"] if tr["kind"] == "music")["music"]
    src = next(tr for tr in timeline["tracks"] if tr["kind"] == "music")["music"]
    assert music["record_start_frame"] == max(0, src["record_start_frame"] - 10)
    with pytest.raises(Exception) as caught:
        _crop().crop_document(doc, 30, 30)
    assert getattr(caught.value, "code", "") == "invalid_range"
    assert doc["state"]["timelines"][0]["tracks"][0]["items"][0]["duration_frames"] == lens[0]  # input untouched


def test_agent_export_with_range_and_folder_writes_the_range_into_the_approved_folder(env, tmp_path):
    target = env["media"] / "deliveries"
    target.mkdir(exist_ok=True)
    body = dict(env["body"], kind="fcp7", range={"in_frame": 10, "out_frame": 60}, folder=str(target))
    state = _finish(env, _call(env, "continuo_timeline_export", body)["data"])
    assert state["state"] == "done", state
    done = state["result"]
    folder = Path(done["folder"])
    assert folder.parent == target and folder.is_dir(), done
    assert done["total_frames"] == 50 and done["range"] == {"in_frame": 10, "out_frame": 60}
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["total_frames"] == 50 and manifest["start_tc"].endswith(":00:10")


def test_folder_outside_the_approved_folders_is_refused(env, tmp_path):
    body = dict(env["body"], kind="edl", folder=str(tmp_path))
    out = _call(env, "continuo_timeline_export", body)["data"]
    assert out["error"]["code"] == "folder_outside_roots", out
    missing = dict(env["body"], kind="edl", folder=str(env["media"] / "nope"))
    assert _call(env, "continuo_timeline_export", missing)["data"]["error"]["code"] == "folder_missing"


def test_reveal_opens_a_done_package_by_job_id_only(env):
    api = env["api"]
    state = _finish(env, _call(env, "continuo_timeline_export", dict(env["body"], kind="edl"))["data"])
    assert state["state"] == "done"
    with mock.patch.object(api, "_timeline_export_open_folder") as opened:
        out = _call(env, "continuo_timeline_export_reveal", {"job_id": state["job_id"]})["data"]
    assert out == {"ok": True, "job_id": state["job_id"], "shown": True}
    shown = opened.call_args[0][0]
    assert shown == env["directory"] / state["result"]["folder"]
    unknown = _call(env, "continuo_timeline_export_reveal", {"job_id": "tlexp_" + "0" * 32})
    assert unknown["data"]["error"]["code"] == "job_unknown"


def test_the_deliver_sheets_pinned_requests_are_valid_agent_requests(env):
    """P12: the bodies the Deliver sheet sends (recorded by page-live TlDeliver) run through the agent tool."""
    pinned = json.loads(PINNED.read_text(encoding="utf-8"))
    assert {r["name"] for r in pinned["requests"]} >= {"whole-fcpxml", "inout-fcp7", "film-lossless"}
    api = env["api"]
    for request in pinned["requests"]:
        body = json.loads(json.dumps(request["body"]))
        # The sheet sends the document it read; the test project's document and sources stand in.
        assert set(body) <= {"schema", "project_ref", "kind", "document", "quality", "loudness", "range", "folder", "name", "wait_ms", "timeline_id"}, body
        assert body["schema"] == "studio.timeline-export-request/1" and "sources" not in body and "music" not in body
        body.update(project_ref=env["body"]["project_ref"], document=env["body"]["document"], sources=env["body"]["sources"],
                    music=env["body"]["music"], wait_ms=20000)
        if "folder" in body:
            body["folder"] = str(env["media"])
        if body["kind"] == "film":
            continue  # a film render is covered by test_timeline_export_route; here only the schema
        state = _finish(env, _call(env, "continuo_timeline_export", body)["data"])
        assert state["state"] == "done", (request["name"], state)
    schema = env["tools"].schemas_for(api)["continuo_timeline_export"]["parameters"]["properties"]
    assert {"range", "folder"} <= set(schema)


def test_name_names_the_package_folder_and_files_and_the_queue_label(env):
    """Deliver's Name field (lane w3-deliver): name -> <name>-<kind>-<date-time>/<name>.<ext>; the queue row says it."""
    body = dict(env["body"], kind="fcpxml", name="Harbour cut")
    state = _finish(env, _call(env, "continuo_timeline_export", body)["data"])
    assert state["state"] == "done", state
    folder = env["directory"] / state["result"]["folder"]
    assert folder.name.startswith("Harbour-cut-fcpxml-") and (folder / "Harbour-cut.fcpxml").is_file(), state["result"]
    assert state["result"]["files"]["fcpxml"] == "Harbour-cut.fcpxml"
    queue = _call(env, "continuo_timeline_export_queue", {"project_ref": env["body"]["project_ref"]})["data"]
    row = next(r for r in queue["jobs"] if r["job_id"] == state["job_id"])
    assert row["label"].startswith("Harbour cut · fcpxml"), row
    schema = env["tools"].schemas_for(env["api"])["continuo_timeline_export"]["parameters"]["properties"]
    assert any(option.get("maxLength") == 60 for option in schema["name"].get("anyOf", [schema["name"]])), schema["name"]
    bad = _call(env, "continuo_timeline_export", dict(env["body"], kind="edl", name=""))
    assert bad["http_status"] == 422 or "error" in bad["data"], bad
