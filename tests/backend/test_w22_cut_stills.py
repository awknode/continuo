"""w22-cut item 1 (CUT-177): a still picture from the project's folders shows in Cut (viewer, cut, export).

Reference: DaVinci Resolve / Premiere show a still in the viewer from the linked original file of the media pool, at
viewer size, from any bin the artist is browsing.

Found on 042e516f (Sample film, pictures/shot-01.png; a JPEG since w39-p2-sampleB): /media/thumb answers 403 folder_not_approved when the page sends
a narrower folder of the SAME project (Media's current folder, e.g. clips/), because the media routes checked the path
against the narrowed sent list instead of the server's list. The same guard refuses Hermes' continuo_media_probe.
And Cut has no path for a folder still (the resolver gives stills no stream_url), so the viewer asks /media/thumb by
ref (file:<sha256>, resolved by the backend; the path never leaves it) at viewer size.
"""
from __future__ import annotations

import asyncio
import base64
import io
import json
import subprocess
from unittest import mock

import pytest

from tests.backend.helpers import ffmpeg_path, load_repository_plugin_api
from tests.backend.test_agent_route_tools import load_tools

FFMPEG = ffmpeg_path()
FFPROBE = FFMPEG.with_name("ffprobe.exe" if FFMPEG.suffix.lower() == ".exe" else "ffprobe")


@pytest.fixture
def env(tmp_path, monkeypatch):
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
    # Changed by w23-first (BCK-216): the sample no longer copies its shot pictures into the folder (they are owned
    # pictures, listed once in Media). This test is about folder stills, so it puts the same pictures into the
    # project's pictures/ folder itself, as an artist would; every assertion below is unchanged.
    import shutil
    shutil.copytree(api._SAMPLE_DIR / "pictures", folder / "pictures")
    yield api, call, folder, {"project_id": out["data"]["project"]["project_id"]}
    for patch in patches:
        patch.stop()


def _picture(data_url):
    from PIL import Image
    assert data_url.startswith("data:image/jpeg;base64,"), data_url[:40]
    with Image.open(io.BytesIO(base64.b64decode(data_url.split(",", 1)[1]))) as picture:
        picture.load()
        return picture.convert("RGB")


def _thumb(api, **body):
    out = asyncio.run(api.media_thumb(api.MediaThumbRequest(format="data_url", **body)))
    return getattr(out, "status_code", 200), json.loads(out.body)


def test_page_thumb_of_a_project_picture_while_media_shows_another_project_folder(env):
    api, _call, folder, ref = env
    for sent in ([str(folder / "clips")], [str(folder / "sound")], [str(folder)], []):
        status, body = _thumb(api, path=str(folder / "pictures" / "shot-01.jpg"), approved_roots=sent,
                              project_ref=api.ProjectReference(**ref), size=256)
        assert status == 200, (sent, body)
        assert max(_picture(body["data_url"]).size) == 256


def test_a_file_outside_the_project_stays_refused(env, tmp_path):
    api, _call, folder, ref = env
    outside = tmp_path / "elsewhere"
    outside.mkdir()
    (outside / "x.jpg").write_bytes((folder / "pictures" / "shot-01.jpg").read_bytes())
    status, body = _thumb(api, path=str(outside / "x.jpg"), approved_roots=[str(folder / "clips")],
                          project_ref=api.ProjectReference(**ref), size=256)
    assert status == 403 and body["reason_code"] == "folder_not_approved", body


def test_hermes_probes_a_project_clip_and_a_narrower_sent_folder_still_narrows(env):
    _api, call, folder, ref = env
    # Hermes with the project (no folder, or the project's own folder) reads any file of its folders.
    for sent in ([], [str(folder)]):
        out = call("continuo_media_probe", path=str(folder / "clips" / "shot-02.mp4"), approved_roots=sent, project_ref=ref)
        assert out["ok"] and "error" not in out["data"], (sent, out)
    # A folder Hermes names itself stays a deliberate narrowing (as test_audio_stems asserts): pictures/ only.
    narrowed = call("continuo_media_probe", path=str(folder / "clips" / "shot-02.mp4"),
                    approved_roots=[str(folder / "pictures")], project_ref=ref)
    assert not narrowed["ok"] or "error" in narrowed["data"], narrowed
    refused = call("continuo_media_probe", path=str(folder / "clips" / "shot-02.mp4"),
                   approved_roots=[str(folder.parent)], project_ref=ref)
    assert not refused["ok"] and "folder_not_approved" in json.dumps(refused), refused


def _still_ref(call, folder, ref):
    added = call("continuo_timeline_footage_add", project_ref=ref, paths=[str(folder / "pictures" / "shot-03.jpg")])
    assert added["ok"], added
    item = added["data"]["footage"][0]
    assert item["ref"].startswith("file:") and item["frames"] is None, item
    return item["ref"]


def test_viewer_reads_a_folder_still_by_ref_at_viewer_size(env):
    api, call, folder, ref = env
    still = _still_ref(call, folder, ref)
    status, body = _thumb(api, ref=still, project_ref=api.ProjectReference(**ref), size=1920)
    assert status == 200, body
    picture = _picture(body["data_url"])
    assert picture.size == (1280, 720), picture.size  # the original size (never upscaled), not a 384 px thumbnail
    assert str(folder) not in json.dumps(body)
    # A ref without its project, or a ref the project does not hold, is refused.
    status, _ = _thumb(api, ref=still, size=1920)
    assert status in (403, 404)
    status, _ = _thumb(api, ref="file:" + "0" * 64, project_ref=api.ProjectReference(**ref), size=1920)
    assert status == 404


def test_a_folder_still_in_the_cut_renders_in_the_export(env):
    api, call, folder, ref = env
    still = _still_ref(call, folder, ref)
    tl = call("continuo_timeline_read", project_ref=ref)["data"]
    applied = call("continuo_timeline_apply", project_ref=ref, expected_revision=tl["revision"], ops=[
        {"op": "append", "clip": {"source": {"kind": "media", "ref": still}, "label": "Still", "duration_frames": 48}}])
    assert applied["ok"], applied
    tl = call("continuo_timeline_read", project_ref=ref)["data"]
    started = call("continuo_timeline_export", schema="studio.timeline-export-request/1", project_ref=ref, kind="film",
                   document=tl, wait_ms=20000)
    assert started["ok"], started
    state = started["data"]
    for _ in range(60):
        if state["state"] not in {"waiting", "running"}:
            break
        state = call("continuo_timeline_export_status", job_id=state["job_id"], wait_ms=20000)["data"]
    assert state["state"] == "done", state
    mp4 = folder / state["result"]["folder"] / state["result"]["files"]["film"]
    # The last second is the still (6 clips x 4 s, then 2 s still).
    frame = subprocess.run([str(FFMPEG), "-v", "error", "-ss", "25", "-i", str(mp4), "-frames:v", "1", "-f", "rawvideo",
                            "-pix_fmt", "gray", "-s", "64x36", "-"], capture_output=True, check=True).stdout
    assert len(frame) == 64 * 36 and sum(frame) / len(frame) > 16, sum(frame) / max(1, len(frame))
