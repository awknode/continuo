"""Lane p8-cutb item 1 (CUT-104, VID-106; project charter, its last line).

A take the project names resolves from the project when this Hermes has no job row for it: from the
Video state's row, or else from the recipe the backend wrote beside the file (``<stem>.flux3.json``
naming that job id, its ``published_file_sha256`` equal to the sha256 of ``<stem>.mp4`` beside it).
The scan stays inside the project's ``output/`` and approved folders, depth 1, bounded. A ledger row
wins, then a Video-state row; a forged, foreign or escaping recipe leaves the take offline
(not_found) and no path ever leaves the backend.
"""
from __future__ import annotations

import base64
import hashlib
import json
import shutil
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import pytest

from tests.backend.test_p8_cut_take_project import INFO, TAKE, _mp4, _place, _poster, _read_source, _row, _shoot_state
from tests.backend.test_timeline_routes import api, env  # noqa: F401  (fixtures: an agent on a fresh project)


OTHER = "studio:" + "cd" * 16


def _sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _recipe(mp4: Path, job_id: str, sha: str | None = None) -> Path:
    """The recipe as the backend writes it: studio.recipe/1, top-level job_id and published_file_sha256."""
    recipe = mp4.with_name(mp4.stem + ".flux3.json")
    recipe.write_text(json.dumps({"schema": "studio.recipe/1", "job_id": job_id, "source_media_sha256": sha or _sha(mp4),
                                  "published_file_sha256": sha or _sha(mp4)}), encoding="utf-8")
    return recipe


def test_a_recipe_only_take_resolves_online_with_media_info(env):  # noqa: F811
    take = _mp4(env.directory / "output" / "Copied_video_free_20261029-100833-28ce.mp4")
    _recipe(take, TAKE)
    _place(env)
    found, text = _read_source(env)
    assert (found["status"], found["reason"]) == ("online", None), found
    assert found["media_info"] == INFO, found
    assert "path" not in found
    assert str(take) not in text.replace(found["stream_url"], ""), "the path appears only inside the verified take's stream URL"


def test_the_poster_of_a_recipe_only_take_is_a_jpeg(env):  # noqa: F811
    take = _mp4(env.directory / "output" / "Copied_video_free_poster.mp4")
    _recipe(take, TAKE)
    status, body = _poster(env)
    assert status == 200, body
    assert body["mime_type"] == "image/jpeg"
    assert base64.b64decode(body["data_base64"]).startswith(b"\xff\xd8")
    assert str(take) not in json.dumps(body) and "Copied_video_free_poster" not in json.dumps(body)


def test_a_recipe_in_an_approved_folder_resolves(env, tmp_path):  # noqa: F811
    approved = tmp_path / "renders"
    take = _mp4(approved / "Elsewhere_video.mp4")
    _recipe(take, TAKE)
    real = env.store.read_project

    def with_approved(directory, **kwargs):
        return {**real(directory, **kwargs), "approved_roots": [str(approved)]}
    with mock.patch.object(env.store, "read_project", side_effect=with_approved):
        status, body = _poster(env)
    assert status == 200, body


def test_a_recipe_whose_sha_does_not_match_the_file_stays_offline(env):  # noqa: F811
    take = _mp4(env.directory / "output" / "Forged_video.mp4")
    _recipe(take, TAKE, sha="0" * 64)
    _place(env)
    found, _text = _read_source(env)
    assert (found["status"], found["reason"]) == ("offline", "not_found"), found
    status, body = _poster(env)
    assert (status, body["error"]["code"]) == (404, "media_not_found")


def test_a_recipe_naming_another_id_stays_offline(env):  # noqa: F811
    take = _mp4(env.directory / "output" / "Foreign_video.mp4")
    _recipe(take, OTHER)
    _place(env)
    found, _text = _read_source(env)
    assert (found["status"], found["reason"]) == ("offline", "not_found"), found


def test_a_recipe_without_its_mp4_stays_offline(env):  # noqa: F811
    take = _mp4(env.directory / "output" / "Gone_video.mp4")
    _recipe(take, TAKE)
    take.unlink()
    _place(env)
    found, _text = _read_source(env)
    assert (found["status"], found["reason"]) == ("offline", "not_found"), found


def test_a_recipe_deeper_than_one_level_stays_offline(env):  # noqa: F811
    take = _mp4(env.directory / "output" / "deeper" / "Deep_video.mp4")
    _recipe(take, TAKE)
    _place(env)
    found, _text = _read_source(env)
    assert (found["status"], found["reason"]) == ("offline", "not_found"), found


def test_an_output_folder_that_links_outside_the_project_stays_offline(env, tmp_path):  # noqa: F811
    import _winapi  # a directory junction: the link an unprivileged Windows user can make (this host)
    outside = tmp_path / "elsewhere"
    take = _mp4(outside / "Linked_video.mp4")
    _recipe(take, TAKE)
    output = env.directory / "output"
    if output.exists():
        shutil.rmtree(output)
    _winapi.CreateJunction(str(outside), str(output))
    assert (output / "Linked_video.flux3.json").is_file(), "the junction makes the outside recipe look like it sits in output/"
    _place(env)
    found, text = _read_source(env)
    assert (found["status"], found["reason"]) == ("offline", "not_found"), found
    assert "elsewhere" not in text and "Linked_video" not in text
    status, _body = _poster(env)
    assert status == 404


def test_a_dot_dot_named_recipe_never_escapes(env, tmp_path):  # noqa: F811
    outside = _mp4(env.directory.parent / "Climb_video.mp4")
    (env.directory / "output").mkdir(exist_ok=True)
    recipe = env.directory / "output" / "..%2F..%2FClimb_video.flux3.json"
    recipe.write_text(json.dumps({"schema": "studio.recipe/1", "job_id": TAKE, "published_file_sha256": _sha(outside)}), encoding="utf-8")
    _place(env)
    found, _text = _read_source(env)
    assert (found["status"], found["reason"]) == ("offline", "not_found"), found


def test_a_video_state_row_wins_over_a_recipe(env):  # noqa: F811
    by_row = _mp4(env.directory / "output" / "A_row_video.mp4")
    _recipe(by_row, TAKE)
    by_recipe = _mp4(env.directory / "output" / "B_recipe_video.mp4")
    _recipe(by_recipe, TAKE)
    _shoot_state(env, [_row(by_row)])
    seen = []
    with mock.patch.object(env.api, "_video_poster_jpeg", side_effect=lambda path, width: seen.append(path) or b"\xff\xd8x"):
        status, body = _poster(env)
    assert status == 200, body
    assert seen == [str(by_row.resolve())]


def test_a_video_state_row_that_fails_does_not_fall_back_to_a_recipe(env):  # noqa: F811
    take = _mp4(env.directory / "output" / "Failed_row_video.mp4")
    _recipe(take, TAKE)
    _shoot_state(env, [_row(take, status="failed")])
    _place(env)
    found, _text = _read_source(env)
    assert found["status"] == "offline", found


def test_a_ledger_row_wins_over_a_recipe(env, tmp_path):  # noqa: F811
    take = _mp4(env.directory / "output" / "Recipe_video.mp4")
    _recipe(take, TAKE)
    ledger_file = _mp4(tmp_path / "renders" / "ledger.mp4")
    record = SimpleNamespace(studio_job_id=TAKE, project_id=env.ref["project_id"], state="ready",
                             published_path=str(ledger_file), request={})
    seen = []
    with mock.patch.object(env.api, "_video_poster_jpeg", side_effect=lambda path, width: seen.append(path) or b"\xff\xd8x"):
        status, body = _poster(env, ledger=SimpleNamespace(get_job=lambda ref: record))
    assert status == 200, body
    assert seen == [str(ledger_file)]


def test_the_file_is_hashed_once_per_path_size_and_mtime(env):  # noqa: F811
    take = _mp4(env.directory / "output" / "Cached_video.mp4")
    _recipe(take, TAKE)
    real = env.api._h3_mctx_module.sha256_file
    hashed = []
    with mock.patch.object(env.api._h3_mctx_module, "sha256_file", side_effect=lambda p: hashed.append(str(p)) or real(p)):
        for _ in range(3):
            status, body = _poster(env)
            assert status == 200, body
    assert hashed.count(str(take.resolve())) == 1, hashed
