"""Bounds for ``POST /media/list`` and the one-file ``POST /media/probe`` / ``POST /media/thumb``.

An approved folder with ~1,400 media files crashed Hermes because the listing
walked everything with ``rglob``, ran ffprobe for every clip and returned it all.
These tests pin the bounded contract using only ``tmp_path`` trees.
"""
from __future__ import annotations

import asyncio
import io
import os
import subprocess
import sys
import threading
import time
from pathlib import Path

import pytest

from tests.backend.helpers import load_repository_plugin_api


@pytest.fixture(scope="module")
def _module():
    return load_repository_plugin_api()


@pytest.fixture()
def api(_module, monkeypatch, tmp_path):
    # _confined_local_path creates the prepared cache dir under LOCALAPPDATA.
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "_localappdata"))
    monkeypatch.setattr(_module, "MEDIA_PROBE_CACHE", {})
    monkeypatch.setattr(_module, "MEDIA_THUMB_CACHE", _module.collections.OrderedDict())
    return _module


def _run(awaitable):
    return asyncio.run(awaitable)


def _touch(path: Path, mtime: float | None = None, data: bytes = b"x") -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    if mtime is not None:
        os.utime(path, (mtime, mtime))
    return path


def _list(api, *roots: Path) -> dict:
    return _run(api.media_list(api.MediaListRequest(approved_roots=[str(r) for r in roots])))


def _names(result: dict) -> set[str]:
    return {asset["name"] for asset in result["assets"]}


# --------------------------------------------------------------------------- depth


def test_depth_limit_returns_depth_two_but_not_depth_three(api, tmp_path):
    root = tmp_path / "root"
    _touch(root / "d0.png")
    _touch(root / "a" / "d1.png")
    _touch(root / "a" / "b" / "d2.png")
    _touch(root / "a" / "b" / "c" / "d3.png")

    result = _list(api, root)

    assert _names(result) == {"d0.png", "d1.png", "d2.png"}
    assert result["summary"]["max_depth"] == 2
    assert result["summary"]["files_found"] == 3
    assert result["summary"]["truncated"] is False
    assert result["summary"]["truncated_reason"] is None


# ----------------------------------------------------------------- skipped dirs


def test_hidden_and_heavy_dirs_are_skipped(api, tmp_path):
    root = tmp_path / "root"
    _touch(root / "keep" / "ok.png")
    _touch(root / "top.jpg")
    for heavy in (
        ".hidden",
        ".git",
        "node_modules",
        "__pycache__",
        "$RECYCLE.BIN",
        "System Volume Information",
        "AppData",
        "NODE_MODULES",  # case-insensitive match
    ):
        _touch(root / heavy / f"inside-{heavy.strip('.$ ').replace(' ', '_')}.png")

    result = _list(api, root)

    assert _names(result) == {"ok.png", "top.jpg"}
    assert result["summary"]["per_root"][0]["dirs_skipped"] >= 7


@pytest.mark.skipif(os.name != "nt", reason="Windows hidden attribute")
def test_windows_hidden_attribute_dir_is_skipped(api, tmp_path):
    root = tmp_path / "root"
    _touch(root / "visible" / "ok.png")
    hidden = root / "quiet"
    _touch(hidden / "secret.png")
    done = subprocess.run(["attrib", "+H", str(hidden)], capture_output=True)
    if done.returncode != 0:
        pytest.skip("cannot set the hidden attribute here")

    assert _names(_list(api, root)) == {"ok.png"}


def test_symlinked_dir_and_file_are_not_followed(api, tmp_path):
    outside = tmp_path / "outside"
    _touch(outside / "escaped.png")
    root = tmp_path / "root"
    _touch(root / "real.png")
    made = False
    try:
        os.symlink(outside, root / "linkdir", target_is_directory=True)
        made = True
    except (OSError, NotImplementedError):
        pass
    try:
        os.symlink(outside / "escaped.png", root / "linkfile.png")
        made = True
    except (OSError, NotImplementedError):
        pass
    if not made:
        pytest.skip("this account cannot create symlinks")

    assert _names(_list(api, root)) == {"real.png"}


@pytest.mark.skipif(os.name != "nt", reason="NTFS junction")
def test_junction_is_not_followed(api, tmp_path):
    outside = tmp_path / "outside"
    _touch(outside / "escaped.png")
    root = tmp_path / "root"
    _touch(root / "real.png")
    done = subprocess.run(
        ["cmd", "/c", "mklink", "/J", str(root / "junction"), str(outside)], capture_output=True
    )
    if done.returncode != 0 or not (root / "junction").exists():
        pytest.skip("cannot create a junction here")

    assert _names(_list(api, root)) == {"real.png"}


# ------------------------------------------------------------------------- cap


def test_cap_keeps_the_newest_files_and_flags_truncation(api, tmp_path):
    root = tmp_path / "root"
    base = 1_700_000_000
    total = 520
    for index in range(total):
        # higher index = newer; spread across folders so BFS order != mtime order
        folder = root / f"f{index % 4}"
        _touch(folder / f"img{index:04d}.png", mtime=base + index)

    result = _list(api, root)

    summary = result["summary"]
    assert api.MEDIA_LIST_MAX_FILES == 500
    assert summary["files_found"] == total
    assert summary["files_returned"] == 500
    assert summary["truncated"] is True
    assert summary["truncated_reason"] == "file_cap"
    assert len(result["assets"]) == 500
    names = _names(result)
    assert all(f"img{index:04d}.png" in names for index in range(20, total))
    assert all(f"img{index:04d}.png" not in names for index in range(20))
    # legacy asset keys survive
    assert {"path", "name", "kind", "bytes", "modified"} <= set(result["assets"][0])
    assert result["errors"] == []


def test_cap_applies_across_roots(api, tmp_path, monkeypatch):
    monkeypatch.setattr(api, "MEDIA_LIST_MAX_FILES", 5)
    first, second = tmp_path / "one", tmp_path / "two"
    for index in range(4):
        _touch(first / f"a{index}.png", mtime=1_700_000_000 + index)
        _touch(second / f"b{index}.png", mtime=1_700_001_000 + index)

    result = _list(api, first, second)

    assert result["summary"]["files_found"] == 8
    assert result["summary"]["files_returned"] == 5
    assert len(result["summary"]["per_root"]) == 2
    assert {"b0.png", "b1.png", "b2.png", "b3.png", "a3.png"} == _names(result)


def test_scan_budget_stops_the_walk(api, tmp_path, monkeypatch):
    monkeypatch.setattr(api, "MEDIA_LIST_SCAN_BUDGET", 10)
    root = tmp_path / "root"
    for index in range(30):
        _touch(root / f"p{index:02d}.png")

    result = _list(api, root)

    assert result["summary"]["truncated"] is True
    assert result["summary"]["truncated_reason"] == "scan_budget"
    assert result["summary"]["files_found"] <= 10


# ------------------------------------------------------------------ time budget


def test_zero_time_budget_truncates(api, tmp_path, monkeypatch):
    monkeypatch.setattr(api, "MEDIA_LIST_TIME_BUDGET_S", 0)
    root = tmp_path / "root"
    _touch(root / "a" / "x.png")

    result = _list(api, root)

    assert result["summary"]["truncated"] is True
    assert result["summary"]["truncated_reason"] == "time_budget"
    assert result["summary"]["files_returned"] == len(result["assets"])


def test_slow_scandir_hits_the_time_budget(api, tmp_path, monkeypatch):
    monkeypatch.setattr(api, "MEDIA_LIST_TIME_BUDGET_S", 0.05)
    root = tmp_path / "root"
    for name in "abcdefgh":
        _touch(root / name / f"{name}.png")
    real_scandir = os.scandir

    def slow_scandir(path):
        time.sleep(0.04)
        return real_scandir(path)

    monkeypatch.setattr(api.os, "scandir", slow_scandir)
    started = time.monotonic()
    result = _list(api, root)
    elapsed = time.monotonic() - started

    assert result["summary"]["truncated_reason"] == "time_budget"
    assert result["summary"]["truncated"] is True
    assert elapsed < 1.0  # 9 directories x 0.04 s would be 0.36 s if unbounded; budget cuts it short


# ---------------------------------------------------------------- event loop


def test_listing_runs_off_the_event_loop(api, tmp_path, monkeypatch):
    root = tmp_path / "root"
    for name in "abcde":
        _touch(root / name / f"{name}.png")
    real_scandir = os.scandir
    walk_threads: set[int] = set()

    def slow_scandir(path):
        walk_threads.add(threading.get_ident())
        time.sleep(0.05)
        return real_scandir(path)

    monkeypatch.setattr(api.os, "scandir", slow_scandir)

    async def scenario():
        loop_thread = threading.get_ident()
        ticks = 0
        stop = asyncio.Event()

        async def ticker():
            nonlocal ticks
            while not stop.is_set():
                ticks += 1
                await asyncio.sleep(0.005)

        task = asyncio.create_task(ticker())
        await asyncio.sleep(0)
        result = await api.media_list(api.MediaListRequest(approved_roots=[str(root)]))
        stop.set()
        await task
        return loop_thread, ticks, result

    loop_thread, ticks, result = asyncio.run(scenario())

    assert len(result["assets"]) == 5
    assert walk_threads and loop_thread not in walk_threads
    assert ticks >= 5  # the loop kept running while ~0.3 s of scandir sleeps happened


# --------------------------------------------------------------------- probing


def test_listing_never_calls_ffprobe_and_omits_uncached_duration(api, tmp_path, monkeypatch):
    def forbidden(path):
        raise AssertionError("probe_media must not run while listing")

    monkeypatch.setattr(api, "probe_media", forbidden)
    root = tmp_path / "root"
    _touch(root / "clip.mp4", data=b"not really a video")
    _touch(root / "pic.png")

    result = _list(api, root)

    assert _names(result) == {"clip.mp4", "pic.png"}
    clip = next(a for a in result["assets"] if a["name"] == "clip.mp4")
    assert clip["kind"] == "video"
    assert "duration" not in clip and "fps" not in clip
    assert result["errors"] == []


def test_listing_still_returns_cached_probe_fields(api, tmp_path, monkeypatch):
    def forbidden(path):
        raise AssertionError("probe_media must not run while listing")

    monkeypatch.setattr(api, "probe_media", forbidden)
    root = tmp_path / "root"
    clip = _touch(root / "clip.mp4", data=b"1234567")
    resolved = Path(os.path.realpath(clip))
    stat = resolved.stat()
    cached = {"duration": 2.5, "stream_count": 1, "fps": 25.0, "frame_count": 62}
    api.MEDIA_PROBE_CACHE[(str(resolved), stat.st_mtime_ns, stat.st_size)] = cached

    result = _list(api, root)

    asset = result["assets"][0]
    assert asset["path"] == str(resolved)
    assert asset["duration"] == 2.5 and asset["fps"] == 25.0 and asset["frame_count"] == 62


def test_probe_route_is_confined_and_cached(api, tmp_path, monkeypatch):
    root = tmp_path / "root"
    outside = tmp_path / "outside"
    inside_clip = _touch(root / "clip.mp4", data=b"abc")
    outside_clip = _touch(outside / "clip.mp4", data=b"abc")
    calls: list[str] = []
    threads: list[int] = []

    def fake_probe(path):
        calls.append(str(path))
        threads.append(threading.get_ident())
        return {"duration": 1.0, "stream_count": 1, "fps": 25.0, "frame_count": 25}

    monkeypatch.setattr(api, "probe_media", fake_probe)

    blocked = _run(api.media_probe(api.MediaProbeRequest(path=str(outside_clip), approved_roots=[str(root)])))
    assert blocked["reason_code"] == "folder_not_approved"  # lane p12-med item 2: refused by name
    assert calls == []

    request = api.MediaProbeRequest(path=str(inside_clip), approved_roots=[str(root)])
    first = _run(api.media_probe(request))
    second = _run(api.media_probe(request))
    assert first == second
    assert first["duration"] == 1.0 and first["bytes"] == 3
    assert first["path"] == str(Path(os.path.realpath(inside_clip)))
    assert len(calls) == 1  # second answer came from MEDIA_PROBE_CACHE
    assert threading.main_thread().ident not in threads or threads[0] != threading.get_ident()

    # the cache entry is the one the listing reads
    listed = _list(api, root)
    assert listed["assets"][0]["duration"] == 1.0

    # a changed file is probed again
    inside_clip.write_bytes(b"abcdef")
    os.utime(inside_clip, (1_800_000_000, 1_800_000_000))
    third = _run(api.media_probe(request))
    assert len(calls) == 2 and third["bytes"] == 6


def test_probe_failure_is_reported_and_not_cached(api, tmp_path, monkeypatch):
    root = tmp_path / "root"
    clip = _touch(root / "clip.mp4")

    def broken(path):
        raise api.RecipeError("ffprobe exploded")

    monkeypatch.setattr(api, "probe_media", broken)
    result = _run(api.media_probe(api.MediaProbeRequest(path=str(clip), approved_roots=[str(root)])))

    assert result == {"error": "Media probe failed: ffprobe exploded"}
    assert api.MEDIA_PROBE_CACHE == {}


# -------------------------------------------------------------------- thumbnails


def _png_bytes(width: int, height: int) -> bytes:
    from PIL import Image

    buffer = io.BytesIO()
    Image.new("RGBA", (width, height), (10, 120, 200, 128)).save(buffer, "PNG")
    return buffer.getvalue()


def test_thumb_returns_small_jpeg_confined_and_lru_cached(api, tmp_path, monkeypatch):
    pytest.importorskip("PIL")
    from PIL import Image

    root = tmp_path / "root"
    picture = _touch(root / "big.png", data=_png_bytes(1000, 800))
    outside = _touch(tmp_path / "outside" / "big.png", data=_png_bytes(10, 10))

    response = _run(
        api.media_thumb(api.MediaThumbRequest(path=str(picture), approved_roots=[str(root)], size=9999))
    )
    assert response.status_code == 200
    assert response.media_type == "image/jpeg"
    thumb = Image.open(io.BytesIO(response.body))
    assert max(thumb.size) <= 384 and thumb.size[0] > thumb.size[1]

    renders: list[int] = []
    original = api._render_thumbnail
    monkeypatch.setattr(api, "_render_thumbnail", lambda *a, **k: renders.append(1) or original(*a, **k))
    again = _run(
        api.media_thumb(api.MediaThumbRequest(path=str(picture), approved_roots=[str(root)], size=9999))
    )
    assert again.body == response.body
    assert renders == []  # served from the in-memory LRU

    blocked = _run(
        api.media_thumb(api.MediaThumbRequest(path=str(outside), approved_roots=[str(root)], size=64))
    )
    assert blocked.status_code == 403


def test_thumb_data_url_format_is_json_for_the_desktop_rest_bridge(api, tmp_path):
    # The desktop's ctx.rest parses every 2xx body as JSON, so the UI asks for
    # format=data_url and must get {data_url} (a small JPEG), never raw bytes.
    pytest.importorskip("PIL")
    import json as _json

    root = tmp_path / "root"
    picture = _touch(root / "big.png", data=_png_bytes(1000, 800))
    response = _run(
        api.media_thumb(api.MediaThumbRequest(path=str(picture), approved_roots=[str(root)], size=256, format="data_url"))
    )
    assert response.status_code == 200
    payload = _json.loads(response.body)
    assert payload["data_url"].startswith("data:image/jpeg;base64,")
    assert len(payload["data_url"]) < 120_000
    raw = _run(api.media_thumb(api.MediaThumbRequest(path=str(picture), approved_roots=[str(root)], size=256)))
    assert raw.media_type == "image/jpeg"  # the default stays raw JPEG
    with pytest.raises(Exception):
        api.MediaThumbRequest(path=str(picture), approved_roots=[str(root)], format="png-bomb")


def test_thumb_unavailable_is_404(api, tmp_path, monkeypatch):
    root = tmp_path / "root"
    clip = _touch(root / "clip.mp4", data=b"video")
    picture = _touch(root / "pic.png", data=_png_bytes(8, 8))

    video = _run(api.media_thumb(api.MediaThumbRequest(path=str(clip), approved_roots=[str(root)])))
    assert video.status_code == 404

    monkeypatch.setattr(api, "_load_pillow", lambda: None)
    nopil = _run(api.media_thumb(api.MediaThumbRequest(path=str(picture), approved_roots=[str(root)])))
    assert nopil.status_code == 404
    assert b"thumbnail unavailable" in nopil.body


def test_thumb_lru_evicts_oldest(api, tmp_path, monkeypatch):
    pytest.importorskip("PIL")
    monkeypatch.setattr(api, "MEDIA_THUMB_CACHE_MAX_ENTRIES", 2)
    root = tmp_path / "root"
    pictures = [_touch(root / f"p{i}.png", data=_png_bytes(32, 32)) for i in range(3)]
    for picture in pictures:
        _run(api.media_thumb(api.MediaThumbRequest(path=str(picture), approved_roots=[str(root)], size=16)))
    assert len(api.MEDIA_THUMB_CACHE) == 2
