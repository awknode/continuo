"""Lane w20-dlv item 6 (CUT-006, CUT-005, bench finding on 5fc97fbc): after the app restarts (or from Hermes' process)
a done job of the render queue keeps its Show in folder and its file check. The queue survived the restart, but its
done rows answered "Not checked: Export job is unknown." (QC) and Show in folder answered job_unknown: both read the
folder from a dict of the process that rendered it. Reference: Resolve's Render Queue keeps every finished job's
location after a restart and reveals it [RV-RQ]. The folder now comes from the stored row (path-free relative to the
project, or the artist's chosen folder), confined to the project and its approved folders.
"""
from __future__ import annotations

import copy

import pytest

from tests.backend.test_timeline_export_route import FFMPEG, FFPROBE, _call, _finish, env  # noqa: F401  (module fixture)



def _restart(env):
    api = env["api"]
    api._TIMELINE_EXPORT_STATE.pop("jobs", None)
    api._TIMELINE_EXPORT_STATE.pop("keys", None)
    api._TIMELINE_EXPORT_STATE.pop("folders", None)


def test_show_in_folder_and_file_check_of_a_job_done_before_a_restart(env, monkeypatch):
    body = copy.deepcopy(env["body"])
    done = _finish(env, _call(env, "continuo_timeline_export", {**body, "kind": "film", "quality": "review", "name": "Before-restart"})["data"])
    assert done["state"] == "done", done
    folder = env["directory"] / done["result"]["folder"]
    _restart(env)
    opened = []
    monkeypatch.setattr(env["api"], "_timeline_export_open_folder", lambda path: opened.append(path))
    ref = {"project_id": env["project_id"]}
    row = next(r for r in _call(env, "continuo_timeline_export_queue", {"project_ref": ref})["data"]["jobs"] if r["job_id"] == done["job_id"])
    assert row["state"] == "done"
    shown = _call(env, "continuo_timeline_export_reveal", {"job_id": done["job_id"]})
    assert shown["http_status"] == 200 and shown["data"].get("shown") is True, shown
    assert [p.resolve() for p in opened] == [folder.resolve()]
    _restart(env)
    qc = _call(env, "continuo_timeline_qc", {"project_ref": ref, "job_id": done["job_id"]})
    assert qc["http_status"] == 200 and "error" not in qc["data"], qc
    assert isinstance(qc["data"].get("findings"), list), qc["data"]
    assert str(env["directory"]) not in str(qc["data"])


def test_a_stored_folder_outside_the_project_and_its_approved_folders_is_never_shown(env, monkeypatch, tmp_path):
    body = copy.deepcopy(env["body"])
    done = _finish(env, _call(env, "continuo_timeline_export", {**body, "kind": "edl", "name": "Tampered"})["data"])
    assert done["state"] == "done", done
    store = env["directory"] / "state" / "export-queue.json"
    import json
    saved = json.loads(store.read_text(encoding="utf-8"))
    outside = tmp_path / "elsewhere"
    outside.mkdir()
    for row in saved["jobs"]:
        if row["job_id"] == done["job_id"]:
            assert isinstance(row.get("result"), dict) and row["result"].get("folder"), row
            row["result"]["folder"] = str(outside)
    store.write_text(json.dumps(saved), encoding="utf-8")
    _restart(env)
    opened = []
    monkeypatch.setattr(env["api"], "_timeline_export_open_folder", lambda path: opened.append(path))
    shown = _call(env, "continuo_timeline_export_reveal", {"job_id": done["job_id"]})
    assert opened == [] and shown["data"].get("shown") is not True, shown
