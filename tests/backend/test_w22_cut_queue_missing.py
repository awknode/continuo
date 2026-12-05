"""w22-cut item 4 (CUT-006 polish, maintainer review): a done render whose files are gone is not "Done".

Reference: Resolve marks media whose file is gone as offline; Media Encoder marks a missing output. The render queue
(/projects/timeline/export/queue, Hermes' continuo_timeline_export_queue) answers ``files_missing: true`` on a done
row whose written folder or files no longer exist, and ``false`` while they exist, read now on every list.
"""
from __future__ import annotations

import shutil

from tests.backend.test_timeline_export_route import _call, _finish, env  # noqa: F401  (module fixture)


def _row(env, job_id):
    out = _call(env, "continuo_timeline_export_queue", {"project_ref": {"project_id": env["project_id"]}})
    assert out["ok"], out
    return next(r for r in out["data"]["jobs"] if r["job_id"] == job_id)


def test_a_done_job_whose_folder_was_deleted_reads_files_missing(env):
    done = _finish(env, _call(env, "continuo_timeline_export", {**env["body"], "kind": "edl", "name": "Missing-check"})["data"])
    assert done["state"] == "done", done
    row = _row(env, done["job_id"])
    assert row["state"] == "done" and row["files_missing"] is False, row
    folder = env["directory"] / row["result"]["folder"]
    assert folder.is_dir(), folder
    shutil.rmtree(folder)
    row = _row(env, done["job_id"])
    assert row["state"] == "done" and row["files_missing"] is True, row


def test_a_done_job_with_one_written_file_gone_reads_files_missing(env):
    done = _finish(env, _call(env, "continuo_timeline_export", {**env["body"], "kind": "fcp7", "name": "Missing-file"})["data"])
    row = _row(env, done["job_id"])
    folder = env["directory"] / row["result"]["folder"]
    first = next(iter(row["result"]["files"].values()))
    (folder / first).unlink()
    assert _row(env, done["job_id"])["files_missing"] is True
