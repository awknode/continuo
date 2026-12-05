"""w22-cut item 3 (CUT-176): no per-project store recreates a project folder that was moved away.

Reference: DaVinci Resolve / Premiere mark a moved project's media offline; they never recreate its folder.
Measured after Install 127: the render queue made ``<old project folder>/state/export-queue.json(.lock)`` at gateway
start (the Jobs list poll and Deliver read the queue of every recent project), so an offline folder reappeared and the
Start tile no longer said "Folder not found". A store may create ``state/`` only inside an EXISTING project folder whose
manifest validates; with the folder gone it reads empty and writes nothing.
"""
from __future__ import annotations

import asyncio
import json
import shutil
from unittest import mock

import pytest

from tests.backend.helpers import ffmpeg_path, load_repository_plugin_api
from tests.backend.test_agent_route_tools import load_tools

FFMPEG = ffmpeg_path()
FFPROBE = FFMPEG.with_name("ffprobe.exe" if FFMPEG.suffix.lower() == ".exe" else "ffprobe")


@pytest.fixture
def moved(tmp_path, monkeypatch):
    api = load_repository_plugin_api()
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "la"))
    store = api.studio_core.RecentProjectStore(hermes_home=tmp_path / "home")
    patches = [mock.patch.object(api, "_recent_project_store_factory", return_value=store),
               mock.patch.object(api, "_project_store_factory", return_value=store.project_store),
               mock.patch.object(api, "FFMPEG_PATH", FFMPEG), mock.patch.object(api, "FFPROBE_PATH", FFPROBE)]
    for patch in patches:
        patch.start()
    handlers = load_tools().handlers_for(api)

    def call(name, **args):
        return json.loads(asyncio.run(handlers[name](args)))

    out = call("continuo_project_sample", parent=str(tmp_path / "Projects"))
    assert out["ok"], out
    folder = tmp_path / "Projects" / "Sample film"
    project_id = out["data"]["project"]["project_id"]
    # The artist moves the project folder away while the app is closed.
    shutil.move(str(folder), str(tmp_path / "Moved film"))
    assert not folder.exists()
    yield api, call, folder, project_id
    for patch in patches:
        patch.stop()


def test_jobs_list_poll_creates_no_folder_for_a_moved_project(moved):
    _api, call, folder, project_id = moved
    out = call("continuo_jobs_list", schema="studio.jobs-list/1", owner_scope=f"film_owner:{project_id}", limit=40)
    assert out["http_status"] == 200, out
    assert [j for j in out["data"]["jobs"] if j.get("module") == "export"] == []
    assert not folder.exists(), sorted(str(p) for p in folder.rglob("*"))


def test_deliver_queue_read_creates_no_folder_for_a_moved_project(moved):
    _api, call, folder, project_id = moved
    out = call("continuo_timeline_export_queue", project_ref={"project_id": project_id})
    assert not folder.exists(), (out, sorted(str(p) for p in folder.rglob("*")))


def test_status_lookup_binding_recent_stores_creates_no_folder(moved):
    _api, call, folder, _project_id = moved
    call("continuo_timeline_export_status", job_id="tlexp_" + "0" * 24, wait_ms=0)
    assert not folder.exists()


def test_the_queue_store_never_makes_a_missing_project_root(moved, tmp_path):
    api, _call, folder, project_id = moved
    jobs = api._timeline_export_jobs_for(project_id, folder)
    assert jobs.queue(project_id) == []
    assert not folder.exists()
    # A folder that exists but holds no valid manifest of this project gets no state/ either.
    stranger = tmp_path / "stranger"
    stranger.mkdir()
    api._timeline_export_jobs_for("prj_" + "1" * 32, stranger).queue("prj_" + "1" * 32)
    assert not (stranger / "state").exists()


def test_recent_still_says_the_folder_is_missing_after_the_polls(moved):
    _api, call, folder, project_id = moved
    call("continuo_jobs_list", schema="studio.jobs-list/1", owner_scope=f"film_owner:{project_id}", limit=40)
    call("continuo_timeline_export_queue", project_ref={"project_id": project_id})
    recent = call("continuo_projects_list")
    rows = recent["data"]["projects"] if recent.get("ok") else []
    row = next((p for p in rows if p["project_id"] == project_id), None)
    assert row is not None and row["available"] is False, recent
