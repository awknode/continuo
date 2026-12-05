"""Lane p12-cut item 2 (CUT-021): the hand-over links the song file the artist chose, never the analysis cache.

Reference: FCPXML 1.9 ``<media-rep kind="original-media" src=...>`` names the source file; charter cut decision 8
("Hand-over packages link original media ... never a cache proxy"). A song placed by Use in Cut (``place_music``) is a
sound clip ``file:<track_sha256>`` on the music track; the Cut preview plays the Music analysis cache's WAV proxy of that
recording, the FCPXML asset must point at the recording itself (the cache entry's ``source_path``, same sha256), and the
verification counts the song once as a music clip.
"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
from urllib.parse import unquote, urlparse
from xml.etree import ElementTree

from tests.backend.test_timeline_audio_sources import TAKE, _ff, api, env, sounds  # noqa: F401


def _song(env) -> tuple[str, Path, Path]:
    """song-a.mp3 in the approved folder + its analysis cache entry (JSON with source_path, WAV proxy) under LOCALAPPDATA."""
    song = env.folder / "song-a.mp3"
    if not song.is_file():
        _ff("-f", "lavfi", "-i", "sine=f=220:sample_rate=44100:d=6", "-c:a", "libmp3lame", "-b:a", "128k", str(song))
    sha = hashlib.sha256(song.read_bytes()).hexdigest()
    cache = env.api.state_root(Path(env.tmp) / "la" / "hermes") / "analysis"
    cache.mkdir(parents=True, exist_ok=True)
    proxy = cache / f"{sha}.wav"
    _ff("-i", str(song), "-ar", "48000", "-ac", "2", "-c:a", "pcm_s16le", str(proxy))
    (cache / f"{sha}.json").write_text(json.dumps({"source_path": str(song), "source_sha256": sha}), encoding="utf-8")
    return sha, song, proxy


def _export(env, kind: str) -> dict:
    read = env.call("continuo_timeline_read", project_ref=env.ref)["data"]
    document = {"schema": "studio.timeline/1", "project_id": env.ref["project_id"], "revision": read["revision"], "state": read["state"]}
    job = env.call("continuo_timeline_export", project_ref=env.ref, schema="studio.timeline-export-request/1", kind=kind,
                   document=document, wait_ms=20000)["data"]
    assert "error" not in job, job
    while job["state"] in ("waiting", "running"):
        job = env.call("continuo_timeline_export_status", job_id=job["job_id"], wait_ms=20000)["data"]
    assert job["state"] == "done", job
    return job["result"]


def _cut_with_song(env) -> tuple[str, Path, Path]:
    sha, song, proxy = _song(env)
    ops = [{"op": "append", "clip": {"source": {"kind": "take", "ref": TAKE}, "label": f"Take {n}"}} for n in range(2)]
    ops.append({"op": "place_music", "track_sha256": sha, "map_id": "d" * 64, "duration_frames": 96})
    out = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=0, ops=ops)["data"]
    assert out.get("revision") == 1, out
    return sha, song, proxy


def test_the_fcpxml_song_asset_links_the_chosen_file_and_counts_once(env):
    sha, song, proxy = _cut_with_song(env)
    result = _export(env, "fcpxml")
    folder = Path(result["folder"])
    folder = folder if folder.is_absolute() else env.directory / folder
    root = ElementTree.parse(folder / result["files"]["fcpxml"]).getroot()
    srcs = [rep.attrib["src"] for rep in root.iter("media-rep")]
    paths = [Path(unquote(urlparse(s).path).lstrip("/")) for s in srcs]
    song_assets = [p for p in paths if p.suffix.lower() in {".mp3", ".wav"}]
    assert [p.resolve() for p in song_assets] == [song.resolve()], srcs  # the song once, the artist's file
    assert all("analysis" not in Path(p).parts for p in paths), srcs  # nothing under the analysis cache
    assert result["verification"]["music_clips"] == 1, result["verification"]
    assert result["verification"]["ok"] is True, result["verification"]


def test_a_song_whose_file_changed_is_named_not_linked_silently(env):
    """The cache's source_path no longer holds that recording (edited after analysis): the change is named in a
    warning (lane p12-cutb: the hand-over links the current file, see the test below)."""
    sha, song, proxy = _cut_with_song(env)
    original = song.read_bytes()
    try:
        song.write_bytes(original + b"edited")
        result = _export(env, "fcpxml")
    finally:
        song.write_bytes(original)
    assert "The song changed since it was analysed; beats may be off" in result["warnings"], result["warnings"]


def test_p12_cutb_a_changed_song_links_the_current_file_and_names_the_change(env):
    """Lane p12-cutb (owner answer 4, charter cut decision 8: never a cache proxy): a song whose file changed since the
    analysis is still handed over as the artist's CURRENT file, and the warning names the change."""
    sha, song, proxy = _cut_with_song(env)
    original = song.read_bytes()
    try:
        song.write_bytes(original + b"edited")
        result = _export(env, "fcpxml")
    finally:
        song.write_bytes(original)
    folder = Path(result["folder"])
    folder = folder if folder.is_absolute() else env.directory / folder
    root = ElementTree.parse(folder / result["files"]["fcpxml"]).getroot()
    srcs = [rep.attrib["src"] for rep in root.iter("media-rep")]
    paths = [Path(unquote(urlparse(s).path).lstrip("/")) for s in srcs]
    assert [p.resolve() for p in paths if p.suffix.lower() in {".mp3", ".wav"}] == [song.resolve()], srcs
    assert all("analysis" not in p.parts for p in paths), srcs
    assert "The song changed since it was analysed; beats may be off" in result["warnings"], result["warnings"]
    assert not any("analysed copy" in w for w in result["warnings"]), result["warnings"]
