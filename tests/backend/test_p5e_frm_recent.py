"""Lane p5e-frm item 5 (FRM-029/031/034, frame decision 10): GET /projects/recent answers, per project, item_count
(pictures + clips + sounds in the folders Media lists for it + the scenes of its stored script) and cover (the newest
picture, else the newest clip, as {path, kind} inside an approved folder; null when there is neither). A project made
or opened through a route announces media.changed for its scope, so an open Start re-reads Recent (no polling)."""
from __future__ import annotations

import asyncio
import os
import time
from pathlib import Path
from unittest import mock

from PIL import Image

from tests.backend.test_p5_prj_media_roots import _api, env  # noqa: F401 - shared fixture


def _recent(api):
    return asyncio.run(api.projects_recent())


def _row(api, project):
    return next(p for p in _recent(api)["projects"] if p["project_id"] == project["project_id"])


def test_recent_answers_item_count_and_cover_keys(env):  # noqa: F811
    row = _row(env["api"], env["project"])
    assert set(row) == {"project_id", "name", "available", "item_count", "cover"}


def test_item_count_is_pictures_clips_sounds_and_scenes(env):  # noqa: F811
    api, approved = env["api"], env["approved"]
    # The fixture's approved folder holds still.png; add a clip, a sound, a nested picture and a non-media file.
    (approved / "take.mp4").write_bytes(b"\x00" * 64)
    (approved / "room.wav").write_bytes(b"RIFF" + b"\x00" * 60)
    (approved / "notes.txt").write_text("no media")
    (approved / "sub").mkdir()
    Image.new("RGB", (8, 8)).save(approved / "sub" / "frame.jpg")
    assert _row(api, env["project"])["item_count"] == 4
    ref = api.ProjectReference(project_id=env["project"]["project_id"])
    fountain = "INT. HARBOUR - DAY\n\nGulls.\n\nEXT. PIER - NIGHT\n\nWind.\n\nINT. BOAT - NIGHT\n\nQuiet.\n"
    out = asyncio.run(api.projects_script_write(api.ScriptWriteRequest(project_ref=ref, expected_revision=0, fountain=fountain)))
    assert not (isinstance(out, dict) and out.get("error")), out
    # lane w14-shell (FRM-008): scenes are not media; Start counts what Media's All media counts.
    assert _row(api, env["project"])["item_count"] == 4


def test_cover_is_the_newest_picture_else_the_newest_clip(env):  # noqa: F811
    api, approved = env["api"], env["approved"]
    still = approved / "still.png"
    newer = approved / "late.png"
    Image.new("RGB", (8, 8), (200, 10, 10)).save(newer)
    now = time.time()
    os.utime(still, (now - 100, now - 100))
    os.utime(newer, (now, now))
    clip = approved / "take.mp4"
    clip.write_bytes(b"\x00" * 64)
    os.utime(clip, (now + 50, now + 50))  # a newer clip does not beat a picture
    cover = _row(api, env["project"])["cover"]
    assert cover == {"path": str(newer), "kind": "image", "root": str(approved)}
    still.unlink(); newer.unlink()
    assert _row(api, env["project"])["cover"] == {"path": str(clip), "kind": "video", "root": str(approved)}
    clip.unlink()
    assert _row(api, env["project"])["cover"] is None


def test_cover_lies_inside_an_approved_root_and_renders_through_media_thumb(env):  # noqa: F811
    api = env["api"]
    cover = _row(api, env["project"])["cover"]
    ref = api.ProjectReference(project_id=env["project"]["project_id"])
    roots = [Path(r) for r in api._manifest_roots_of(ref)]
    assert any(Path(cover["path"]).is_relative_to(r) for r in roots)
    answer = asyncio.run(api.media_thumb(api.MediaThumbRequest(path=cover["path"], approved_roots=[cover["root"]], project_ref=ref, size=64, format="data_url")))
    assert answer.status_code == 200


def test_files_outside_the_project_folders_are_not_counted(env):  # noqa: F811
    api = env["api"]
    before = _row(api, env["project"])["item_count"]
    Image.new("RGB", (8, 8)).save(env["private"] / "secret.png")
    assert _row(api, env["project"])["item_count"] == before


def test_a_missing_project_counts_nothing_and_the_list_still_reads(env, tmp_path):  # noqa: F811
    api = env["api"]
    other = tmp_path / "gone"
    other.mkdir()
    made = asyncio.run(api.projects_create(api.ProjectCreateRequest(directory=str(other), name="Gone")))
    for f in sorted(other.rglob("*"), reverse=True):
        f.unlink() if f.is_file() else f.rmdir()
    other.rmdir()
    rows = {p["project_id"]: p for p in _recent(api)["projects"]}
    gone = rows[made["project"]["project_id"]]
    assert gone["available"] is False and gone["item_count"] == 0 and gone["cover"] is None
    assert rows[env["project"]["project_id"]]["item_count"] >= 1


def test_project_create_and_open_announce_media_changed_for_the_scope(env, tmp_path):  # noqa: F811
    api = env["api"]
    sent = []
    with mock.patch.object(api.film_events, "_send", lambda event, payload: sent.append((event, payload)) or True):
        folder = tmp_path / "fresh"
        folder.mkdir()
        made = asyncio.run(api.projects_create(api.ProjectCreateRequest(directory=str(folder), name="Fresh")))
        pid = made["project"]["project_id"]
        asyncio.run(api.projects_open_recent(api.ProjectOpenRecentRequest(project_id=pid)))
    scopes = [p.get("owner_scope") for e, p in sent if e == "media.changed"]
    assert scopes == ["film_owner:" + pid, "film_owner:" + pid]


def test_the_routes_answer_through_the_wrapped_endpoints(env):  # noqa: F811
    api = env["api"]
    for path, method, name in (("/projects/recent", "GET", "_projects_recent_with_facts"), ("/projects/create", "POST", "projects_create"), ("/projects/open-recent", "POST", "projects_open_recent")):
        route = next(r for r in api.router.routes if getattr(r, "path", "").endswith(path) and method in r.methods)
        assert route.endpoint.__name__ in (name, "_projects_recent_with_facts") and route.dependant.call is route.endpoint
