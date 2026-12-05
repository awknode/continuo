"""Lane w20-song CUT-144: the film export renders the artist's original song file, never the Music analysis cache's
44.1 kHz playback copy (charter cut decision 8 "never a cache proxy"; Resolve / Premiere render from the linked
original media). The resolver the export route builds binds the song's ref to the cache entry's ``source_path`` when
that file still has the pinned sha256; a song changed since the analysis keeps the analysed copy for the render (the
hand-over still links the current file and names the change, lane p12-cutb)."""
from __future__ import annotations

from pathlib import Path

import hashlib
import json

from tests.backend.test_timeline_audio_sources import TAKE, _ff, api, env, sounds  # noqa: F401


def _cut_with_song(env):
    """song-a.mp3 OUTSIDE the project's approved folders (as Audio opens any file the artist picks) + its analysis
    cache entry; the Cut resolves such a song to the cache's playback WAV (timeline_1.py _timeline_song_or_footage)."""
    elsewhere = Path(env.tmp) / "Elsewhere"
    elsewhere.mkdir(exist_ok=True)
    song = elsewhere / "song-a.mp3"
    _ff("-f", "lavfi", "-i", "sine=f=220:sample_rate=48000:d=6", "-c:a", "libmp3lame", "-b:a", "128k", str(song))
    sha = hashlib.sha256(song.read_bytes()).hexdigest()
    cache = env.api.state_root(Path(env.tmp) / "la" / "hermes") / "analysis"
    cache.mkdir(parents=True, exist_ok=True)
    proxy = cache / f"{sha}.wav"
    _ff("-i", str(song), "-ar", "44100", "-ac", "2", "-c:a", "pcm_s16le", str(proxy))
    (cache / f"{sha}.json").write_text(json.dumps({"source_path": str(song), "source_sha256": sha}), encoding="utf-8")
    ops = [{"op": "append", "clip": {"source": {"kind": "take", "ref": TAKE}, "label": f"Take {n}"}} for n in range(2)]
    ops.append({"op": "place_music", "track_sha256": sha, "map_id": "d" * 64, "duration_frames": 96})
    out = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=0, ops=ops)["data"]
    assert out.get("revision") == 1, out
    return sha, song, proxy


def _bound(env):
    from tests.backend.test_timeline_audio_sources import FFPROBE
    env.api._timeline_export_package()  # the route loads its package on first use
    read = env.call("continuo_timeline_read", project_ref=env.ref)["data"]
    document = {"schema": "studio.timeline/1", "project_id": env.ref["project_id"], "revision": read["revision"], "state": read["state"]}
    return env.api._timeline_export_bound_resolver(document, env.ref["project_id"], FFPROBE)


def _song_paths(resolver, sha):
    music = resolver.resolve_music({"track_sha256": sha})
    sound = resolver.resolve_sound({"ref": "file:" + sha})
    return [i.path.resolve() for i in (music, sound) if i is not None]


def test_the_film_renders_the_original_song_not_the_analysis_copy(env):
    sha, song, proxy = _cut_with_song(env)
    resolver, bound = _bound(env)
    paths = _song_paths(resolver, sha)
    assert paths and all(p == song.resolve() for p in paths), (paths, str(proxy))
    assert all("analysis" not in str(v).replace("\\", "/").split("/") for v in bound.values()), bound


def test_a_song_changed_since_the_analysis_renders_the_analysed_copy(env):
    sha, song, proxy = _cut_with_song(env)
    original = song.read_bytes()
    try:
        song.write_bytes(original + b"edited")
        resolver, _ = _bound(env)
        paths = _song_paths(resolver, sha)
        links = [i.link.resolve() for i in (resolver.resolve_music({"track_sha256": sha}), resolver.resolve_sound({"ref": "file:" + sha})) if i is not None and i.link is not None]
    finally:
        song.write_bytes(original)
    assert paths and all(p == proxy.resolve() for p in paths), paths
    assert links and all(p == song.resolve() for p in links), links
