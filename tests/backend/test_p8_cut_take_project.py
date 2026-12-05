"""Lane p8-cut item 1 (CUT-104, VID-106; project charter decision 2 and its last line).

A copied or moved project reopens complete also for its takes: when this Hermes has no job row
for a take id, the take resolves from the project's own Video state (state/shoot.json) -- the row
with that id, status ready, whose savedPath resolves (realpath) inside the project folder or one of
its approved folders, is a file, whose <stem>.flux3.json recipe names the same job_id and, for a
continuable take, whose .mctx.safetensors sidecar's self_id is the mp4's sha256. Anything else stays
offline (not_found) and no path ever leaves the backend. A ledger row, when present, wins.
"""
from __future__ import annotations

import asyncio
import base64
import hashlib
import json
import struct
import subprocess
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import pytest

from tests.backend.helpers import ffmpeg_path
from tests.backend.test_timeline_routes import api, env  # noqa: F401  (fixtures: an agent on a fresh project)

FFMPEG = ffmpeg_path()
pytestmark = pytest.mark.skipif(not FFMPEG.is_file(), reason="ffmpeg is required")

TAKE = "studio:" + "ab" * 16
INFO = {"frames": 24, "width": 320, "height": 176, "has_audio": False}


def _mp4(path: Path) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run([str(FFMPEG), "-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=320x176:r=24",
                    "-frames:v", "24", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", str(path)],
                   check=True, timeout=120)
    return path


def _recipe(mp4: Path, job_id: str) -> None:
    mp4.with_name(mp4.stem + ".flux3.json").write_text(json.dumps({"schema": "studio.recipe/1", "job_id": job_id}), encoding="utf-8")


def _sidecar(mp4: Path, self_id: str) -> None:
    header = json.dumps({"__metadata__": {"format": "mctx_v1", "self_id": self_id}}).encode("utf-8")
    mp4.with_name(mp4.stem + ".mctx.safetensors").write_bytes(struct.pack("<Q", len(header)) + header)


def _shoot_state(env, rows: list[dict]) -> None:  # noqa: F811
    """The Video state as the page writes it (the store's own write path and allowlist)."""
    pid = env.ref["project_id"]
    current = env.store.read_shoot_state(env.directory, project_id=pid)
    env.store.write_shoot_state(env.directory, project_id=pid, expected_revision=current["revision"],
                                state={**current["state"], "jobs": rows})


def _row(path: Path, take: str = TAKE, status: str = "ready") -> dict:
    return {"id": take, "status": status, "savedPath": str(path), "providerId": "comfyui-local", "targetId": "minimax-h3-frames-v1", "rowContract": 4}


def _empty_ledger(api):  # noqa: F811
    def missing(_ref):
        raise api._comfy_job_store_module.JobNotFoundError()
    return SimpleNamespace(get_job=missing)


def _place(env, take: str = TAKE) -> None:  # noqa: F811
    with mock.patch.object(env.api, "_comfy_store", return_value=_empty_ledger(env.api)):
        placed = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=0, ops=[
            {"op": "append", "clip": {"source": {"kind": "take", "ref": take}, "duration_frames": 24, "media_info": INFO}}])
    assert placed["ok"], placed


def _read_source(env, take: str = TAKE) -> dict:  # noqa: F811
    with mock.patch.object(env.api, "_comfy_store", return_value=_empty_ledger(env.api)):
        read = env.call("continuo_timeline_read", project_ref=env.ref, resolve=True)
    assert read["ok"], read
    sources = {s["ref"]: s for s in read["data"]["sources"]}
    return sources[take], json.dumps(read)


def _poster(env, take: str = TAKE, ledger=None):  # noqa: F811
    request = env.api.MediaFeedPosterRequest(**{"schema": "studio.media-feed/1", "kind": "media_feed_poster",
                                               "owner_scope": "film_owner:" + env.ref["project_id"], "studio_job_id": take})
    with mock.patch.object(env.api, "_comfy_store", return_value=ledger or _empty_ledger(env.api)):
        out = asyncio.run(env.api.media_feed_poster(request))
    if isinstance(out, dict):
        return 200, out
    return out.status_code, json.loads(out.body)


def test_a_take_of_the_project_state_resolves_online_without_a_ledger_row(env):  # noqa: F811
    take = _mp4(env.directory / "output" / "Copied_video_free_1.mp4")
    _recipe(take, TAKE)
    _sidecar(take, hashlib.sha256(take.read_bytes()).hexdigest())
    _shoot_state(env, [_row(take)])
    _place(env)
    found, text = _read_source(env)
    assert (found["status"], found["reason"]) == ("online", None), found
    assert found["media_info"] == INFO, found
    assert found["source_rate"] == {"num": 24, "den": 1}
    assert "path" not in found, "no path field, exactly like a ledger take"
    assert found["stream_url"].startswith("hermes-media://stream/"), "it plays like a ledger take (the shell's stream scheme)"
    assert str(take) not in text.replace(found["stream_url"], ""), "the path appears only inside the verified take's stream URL"


def test_the_take_tile_poster_answers_a_jpeg_for_a_project_take(env):  # noqa: F811
    take = _mp4(env.directory / "output" / "Copied_video_free_2.mp4")
    _recipe(take, TAKE)
    _shoot_state(env, [_row(take)])
    status, body = _poster(env)
    assert status == 200, body
    assert body["mime_type"] == "image/jpeg"
    assert base64.b64decode(body["data_base64"]).startswith(b"\xff\xd8")
    assert str(take) not in json.dumps(body)


def test_a_saved_path_outside_the_project_stays_offline_not_found(env, tmp_path):  # noqa: F811
    outside = _mp4(tmp_path / "elsewhere" / "forged.mp4")
    _recipe(outside, TAKE)
    _shoot_state(env, [_row(outside)])
    _place(env)
    found, text = _read_source(env)
    assert (found["status"], found["reason"]) == ("offline", "not_found"), found
    assert "forged" not in text and "elsewhere" not in text
    status, body = _poster(env)
    assert (status, body["error"]["code"]) == (404, "media_not_found")
    assert "forged" not in json.dumps(body)


def test_a_traversal_saved_path_stays_offline(env, tmp_path):  # noqa: F811
    outside = _mp4(tmp_path / "elsewhere" / "climb.mp4")
    _recipe(outside, TAKE)
    _shoot_state(env, [_row(env.directory / "output" / ".." / ".." / "elsewhere" / "climb.mp4")])
    _place(env)
    found, _text = _read_source(env)
    assert (found["status"], found["reason"]) == ("offline", "not_found"), found


def test_a_recipe_naming_another_job_stays_offline(env):  # noqa: F811
    take = _mp4(env.directory / "output" / "Copied_video_free_3.mp4")
    _recipe(take, "studio:" + "cd" * 16)
    _shoot_state(env, [_row(take)])
    _place(env)
    found, _text = _read_source(env)
    assert (found["status"], found["reason"]) == ("offline", "not_found"), found
    status, _body = _poster(env)
    assert status == 404


def test_a_take_without_its_recipe_stays_offline(env):  # noqa: F811
    take = _mp4(env.directory / "output" / "Copied_video_free_4.mp4")
    _shoot_state(env, [_row(take)])
    _place(env)
    found, _text = _read_source(env)
    assert (found["status"], found["reason"]) == ("offline", "not_found"), found


def test_a_continuable_take_whose_sidecar_names_another_file_stays_offline(env):  # noqa: F811
    take = _mp4(env.directory / "output" / "Copied_video_free_5.mp4")
    _recipe(take, TAKE)
    _sidecar(take, "0" * 64)
    _shoot_state(env, [_row(take)])
    _place(env)
    found, _text = _read_source(env)
    assert (found["status"], found["reason"]) == ("offline", "not_found"), found


def test_a_row_that_is_not_ready_stays_offline(env):  # noqa: F811
    take = _mp4(env.directory / "output" / "Copied_video_free_6.mp4")
    _recipe(take, TAKE)
    _shoot_state(env, [_row(take, status="failed")])
    _place(env)
    found, _text = _read_source(env)
    assert found["status"] == "offline", found


def test_a_ledger_row_wins_over_the_project_state(env, tmp_path):  # noqa: F811
    project_take = _mp4(env.directory / "output" / "Copied_video_free_7.mp4")
    _recipe(project_take, TAKE)
    _shoot_state(env, [_row(project_take)])
    ledger_file = _mp4(tmp_path / "renders" / "ledger.mp4")
    record = SimpleNamespace(studio_job_id=TAKE, project_id=env.ref["project_id"], state="ready",
                             published_path=str(ledger_file), request={})
    ledger = SimpleNamespace(get_job=lambda ref: record)
    seen = []
    with mock.patch.object(env.api, "_video_poster_jpeg", side_effect=lambda path, width: seen.append(path) or b"\xff\xd8x"):
        status, body = _poster(env, ledger=ledger)
    assert status == 200, body
    assert seen == [str(ledger_file)], "the ledger's file is used when the ledger knows the take"
