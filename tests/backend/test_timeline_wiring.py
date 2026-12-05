"""Timeline wiring after the fs-int merge (fs-tl document + fs-tlx export + fs-tlui view).

1. timeline.changed: a landed write or apply announces {project_id, revision, by} once;
   a dry run or a refused write announces nothing; /events/ping lists the event.
2. read/refs with resolve=true give every online moving source (take, music) a path-free
   ``stream_url`` (hermes-media://stream/<quoted path>, the scheme the renderer already
   plays); stills and offline sources get none; the bare path never appears.
3. The export resolves a real project's timeline itself: without ``sources``/``music`` in
   the request, refs go through fs-tl's resolver (takes by ledger id, music by the pinned
   sha in the analysis cache); a request that names files keeps the ProbeResolver path.
4. verify-baseline.py --refresh covers dashboard/timeline and dashboard/timeline_export,
   so install-local copies both.
"""
from __future__ import annotations

import asyncio
import hashlib
import importlib.util
import json
import shutil
import subprocess
from pathlib import Path
from types import SimpleNamespace
from unittest import mock
from urllib.parse import unquote

import pytest

from tests.backend.helpers import ffmpeg_path, load_repository_plugin_api, repository_root
from tests.backend.test_agent_route_tools import load_tools

FFMPEG = ffmpeg_path()
FFPROBE = FFMPEG.with_name("ffprobe.exe" if FFMPEG.suffix.lower() == ".exe" else "ffprobe")
HAS_FFMPEG = FFMPEG.is_file() and FFPROBE.is_file()
TAKE_A = "studio:" + "a" * 8 + "-aaaa-4aaa-8aaa-" + "a" * 12
TAKE_B = "studio:" + "b" * 8 + "-bbbb-4bbb-8bbb-" + "b" * 12
PICTURE = "imgjob_" + "c" * 32
MAP_ID = "d" * 64


class Recorder:
    def __init__(self) -> None:
        self.events: list[tuple[str, dict]] = []

    def __call__(self, event: str, payload: dict) -> bool:
        self.events.append((event, payload))
        return True

    def named(self, event: str) -> list[dict]:
        return [payload for name, payload in self.events if name == event]


@pytest.fixture(scope="module")
def api():
    return load_repository_plugin_api()


def _make(path: Path, *args: str) -> Path:
    subprocess.run([str(FFMPEG), "-v", "error", "-y", *args, str(path)], check=True, timeout=120)
    return path


@pytest.fixture(scope="module")
def media(tmp_path_factory):
    """Two real takes (24 fps, 100 and 60 frames), one still and one song (wav)."""
    if not HAS_FFMPEG:
        pytest.skip("ffmpeg is required")
    root = tmp_path_factory.mktemp("tl-wiring-media")
    renders = root / "renders"
    renders.mkdir()
    take_a = _make(renders / "take a.mp4", "-f", "lavfi", "-i", "testsrc2=s=640x352:r=24", "-f", "lavfi", "-i",
                   "sine=frequency=1000:sample_rate=48000", "-frames:v", "100", "-t", f"{100 / 24:.6f}",
                   "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest")
    take_b = _make(renders / "take_b.mp4", "-f", "lavfi", "-i", "testsrc=s=640x352:r=24", "-frames:v", "60",
                   "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-an")
    still = _make(renders / "still.png", "-f", "lavfi", "-i", "smptehdbars=s=640x352", "-frames:v", "1")
    song = _make(root / "song.wav", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=8",
                 "-ac", "2", "-c:a", "pcm_s16le")
    return SimpleNamespace(root=root, renders=renders, take_a=take_a, take_b=take_b, still=still, song=song,
                           song_sha=hashlib.sha256(song.read_bytes()).hexdigest())


@pytest.fixture
def env(api, media, tmp_path, monkeypatch):
    """A real project, a fake Shoot ledger row per take, the song in the analysis cache."""
    store = api.studio_core.RecentProjectStore(hermes_home=tmp_path / "home")
    directory = tmp_path / "project"
    directory.mkdir()
    created = store.create_project(directory, name="Wiring", approved_roots=[str(media.renders)])
    project_id = created["project"]["project_id"]
    rows = {
        TAKE_A: SimpleNamespace(project_id=project_id, state="ready", published_path=str(media.take_a), request={}),
        TAKE_B: SimpleNamespace(project_id=project_id, state="ready", published_path=str(media.take_b), request={}),
    }

    def get_job(ref):
        if ref not in rows:
            raise KeyError(ref)
        return rows[ref]

    local = tmp_path / "la"
    monkeypatch.setenv("LOCALAPPDATA", str(local))
    cache = api.state_root(local / "hermes") / "analysis"
    cache.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(media.song, cache / f"{media.song_sha}.wav")
    recorder = Recorder()
    picture_job = {"state": "published", "artifact": {"width": 640, "height": 352}}
    handlers = load_tools().handlers_for(api)
    patches = [
        mock.patch.object(api, "_recent_project_store_factory", return_value=store),
        mock.patch.object(api, "_project_store_factory", return_value=store.project_store),
        mock.patch.object(api, "_comfy_store", return_value=SimpleNamespace(get_job=get_job)),
        mock.patch.object(api, "FFMPEG_PATH", FFMPEG),
        mock.patch.object(api, "FFPROBE_PATH", FFPROBE),
        mock.patch.object(api.film_events, "_send", recorder),
    ]
    for patch in patches:
        patch.start()
    original_lookups = api._timeline_lookups

    def lookups(pid):
        found = original_lookups(pid)
        found["image_job"] = lambda ref: (picture_job, media.still) if ref == PICTURE else None
        return found

    lookup_patch = mock.patch.object(api, "_timeline_lookups", side_effect=lookups)
    lookup_patch.start()

    def call(name, **args):
        return json.loads(asyncio.run(handlers[name](args)))

    yield SimpleNamespace(api=api, ref={"project_id": project_id}, project_id=project_id, call=call, directory=directory,
                          recorder=recorder, media=media, cache=cache)
    lookup_patch.stop()
    for patch in patches:
        patch.stop()


def _rough_cut(env) -> dict:
    """The agent's rough cut: music placed, two takes and a still appended (media_info from the resolver)."""
    return env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=0, ops=[
        {"op": "place_music", "track_sha256": env.media.song_sha, "map_id": MAP_ID, "duration_frames": 120},
        {"op": "append", "clip": {"source": {"kind": "take", "ref": TAKE_A}, "source_in_frame": 10, "duration_frames": 48}},
        {"op": "append", "clip": {"source": {"kind": "take", "ref": TAKE_B}, "duration_frames": 36}},
        {"op": "append", "clip": {"source": {"kind": "picture", "ref": PICTURE}, "duration_frames": 24}},
    ])


# ------------------------------------------------------------ 1. timeline.changed
def test_timeline_changed_is_a_contract_event(api):
    assert "timeline.changed" in api.film_events.EVENTS
    recorder = Recorder()
    with mock.patch.object(api.film_events, "_send", recorder):
        assert api.film_events.timeline_changed("prj_" + "1" * 32, 3, "hermes") is True
        assert api.film_events.timeline_changed("C:/x", 3, "hermes") is False, "never a path"
        assert api.film_events.timeline_changed("prj_" + "1" * 32, 0, "hermes") is False
        assert api.film_events.timeline_changed("prj_" + "1" * 32, 3, "someone") is False
    assert [(e, {k: v for k, v in p.items() if k != "at"}) for e, p in recorder.events] == [
        ("timeline.changed", {"project_id": "prj_" + "1" * 32, "revision": 3, "by": "hermes", "v": 1})]


def test_apply_and_write_announce_once_dry_run_and_refusals_never(env):
    named = lambda: env.recorder.named("timeline.changed")  # noqa: E731
    dry = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=0, dry_run=True,
                   ops=[{"op": "add_marker", "frame": 0, "name": "Start"}])
    assert dry["ok"] and dry["data"]["dry_run"] is True
    assert named() == [], "a dry run announces nothing"
    applied = _rough_cut(env)
    assert applied["ok"], applied
    assert [(p["project_id"], p["revision"], p["by"]) for p in named()] == [(env.project_id, 1, "hermes")]
    refused = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=0,
                       ops=[{"op": "add_marker", "frame": 0, "name": "Late"}])
    assert refused["ok"] is False and refused["data"]["error"]["code"] == "timeline_conflict"
    stale = env.call("continuo_timeline_write", project_ref=env.ref, expected_revision=0, state={})
    assert stale["ok"] is False
    assert len(named()) == 1, "refused writes announce nothing"
    kept = env.call("continuo_timeline_read", project_ref=env.ref)["data"]["state"]
    written = env.call("continuo_timeline_write", project_ref=env.ref, expected_revision=1, state=kept, label="Undo")
    assert written["ok"] and written["data"]["revision"] == 2
    # w34-sec item 3 (scan finding 18): continuo_timeline_write is a Hermes call, so its revision is Hermes' (it was
    # "artist", TimelineWriteRequest's default).
    assert [(p["revision"], p["by"]) for p in named()] == [(1, "hermes"), (2, "hermes")]
    assert all("/" not in json.dumps(p) and "\\\\" not in json.dumps(p) for p in named())


def test_events_ping_lists_timeline_changed(api):
    from fastapi import FastAPI
    import httpx

    app = FastAPI()
    app.include_router(api.router)

    async def ping():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t") as client:
            return (await client.post("/events/ping", json={})).json()

    with mock.patch.object(api.film_events, "_send", Recorder()):
        assert "timeline.changed" in asyncio.run(ping())["events"]


# ------------------------------------------------------------- 2. stream_url
def _stream_path(url: str) -> str:
    assert url.startswith("hermes-media://stream/"), url
    return unquote(url[len("hermes-media://stream/"):])


def test_read_with_resolve_gives_online_moving_sources_a_stream_url(env):
    assert _rough_cut(env)["ok"]
    read = env.call("continuo_timeline_read", project_ref=env.ref, resolve=True)["data"]
    sources = {s["ref"]: s for s in read["sources"]}
    # Lane w11-cut M-99: the song is ONE sound clip file:<track_sha256> on the music track (no M1 lane fact).
    song = "file:" + env.media.song_sha
    assert set(sources) == {TAKE_A, TAKE_B, PICTURE, song}
    assert Path(_stream_path(sources[TAKE_A]["stream_url"])) == env.media.take_a
    assert Path(_stream_path(sources[TAKE_B]["stream_url"])) == env.media.take_b
    assert sources[TAKE_A]["media_info"]["frames"] == 100 and sources[TAKE_A]["source_rate"] == {"num": 24, "den": 1}
    assert "stream_url" not in sources[PICTURE], "a still is drawn from its picture, not streamed"
    music = sources[song]
    assert music["kind"] == "media" and music["status"] == "online" and music["audio"]["samples"] > 0
    assert Path(_stream_path(music["stream_url"])) == env.cache / f"{env.media.song_sha}.wav"
    assert all("path" not in s for s in read["sources"])
    refs = env.call("continuo_timeline_refs", project_ref=env.ref, resolve=True)["data"]
    assert {s["ref"]: s.get("stream_url") for s in refs["sources"]} == {s["ref"]: s.get("stream_url") for s in read["sources"]}


def test_offline_sources_get_no_stream_url(env):
    assert _rough_cut(env)["ok"]
    (env.cache / f"{env.media.song_sha}.wav").unlink()
    with mock.patch.object(env.api, "_comfy_store", return_value=SimpleNamespace(get_job=lambda ref: (_ for _ in ()).throw(KeyError(ref)))):
        read = env.call("continuo_timeline_read", project_ref=env.ref, resolve=True)["data"]
    sources = {s["ref"]: s for s in read["sources"]}
    assert (sources[TAKE_A]["status"], sources[TAKE_A]["reason"]) == ("offline", "not_found")
    song = "file:" + env.media.song_sha  # lane w11-cut M-99: the song clip; not in the folders, its analysis WAV gone
    assert (sources[song]["status"], sources[song]["reason"]) == ("offline", "not_found")
    assert not any("stream_url" in s for s in read["sources"])


# ------------------------------------------------------------- 3. export resolver
def _finish(env, state):
    for _ in range(40):
        if state["state"] not in {"waiting", "running"}:
            return state
        state = env.call("continuo_timeline_export_status", job_id=state["job_id"], wait_ms=20000)["data"]
    raise AssertionError("export did not finish")


def _export(env, kind, **extra):
    document = env.call("continuo_timeline_read", project_ref=env.ref)["data"]
    body = {"schema": "studio.timeline-export-request/1", "project_ref": env.ref, "kind": kind,
            "document": {"schema": "studio.timeline/1", "project_id": env.project_id, "state": document["state"]},
            "wait_ms": 20000, **extra}
    answer = env.call("continuo_timeline_export", **body)
    assert answer["ok"], answer
    return _finish(env, answer["data"])


def test_export_resolves_a_real_timeline_itself(env):
    assert _rough_cut(env)["ok"]
    edl = _export(env, "edl")
    assert edl["state"] == "done", edl
    film = _export(env, "film")
    assert film["state"] == "done", film
    # Changed by owner merge W-22 (CUT-178, w22-dlv): the extent is the timeline end; the placed music runs 120 f, past the 108 f of picture.
    assert film["result"]["total_frames"] == 120
    movie = env.directory / film["result"]["folder"] / film["result"]["files"]["film"]
    counted = subprocess.run([str(FFPROBE), "-v", "error", "-count_frames", "-select_streams", "v:0", "-show_entries",
                              "stream=nb_read_frames", "-of", "default=nw=1:nk=1", str(movie)],
                             capture_output=True, text=True, timeout=120, check=True).stdout.strip()
    assert int(counted) == 120  # 108 f of picture, then black to the music end (CUT-178)
    assert str(env.directory) not in json.dumps(film)


def test_the_placed_song_exports_once_as_a_music_role_sound_clip(env):
    """Lane w11-cut M-99: one representation of the song. place_music puts it on the music track; FCPXML, FCP7 and
    OTIO carry exactly one music-role audio clip of the song (no second M1 copy) and the film's music stem holds it."""
    assert _rough_cut(env)["ok"]
    state = env.call("continuo_timeline_read", project_ref=env.ref)["data"]["state"]
    tracks = state["timelines"][0]["tracks"]
    assert next(t for t in tracks if t["kind"] == "music")["music"] is None
    songs = [i for t in tracks if t["kind"] == "audio" and t["role"] == "music" for i in t["items"]]
    assert [(s["source"]["ref"], s["map_id"], s["duration_frames"]) for s in songs] == [("file:" + env.media.song_sha, MAP_ID, 120)]
    for kind, pattern in (("fcpxml", "audioRole=\"music"), ("fcp7", "<audio>"), ("otio", "\"role\": \"music\"")):
        done = _export(env, kind)
        assert done["state"] == "done", (kind, done)
        main = env.directory / done["result"]["folder"] / done["result"]["files"][kind]
        text = main.read_text(encoding="utf-8")
        assert env.media.song_sha in text or f"{env.media.song_sha}.wav" in text or "Song" in text, (kind, "the song is in the export")
        if kind == "fcpxml":
            assert text.count('audioRole="music') == 1, text.count('audioRole="music')
        if kind == "otio":
            assert text.count('"role": "music"') == 1, text.count('"role": "music"')
    film = _export(env, "film")
    assert film["state"] == "done", film
    stems = film["result"]["files"]
    assert "audio:music" in stems, stems


def test_export_with_named_files_keeps_the_probe_resolver(env):
    assert _rough_cut(env)["ok"]
    song = env.media.renders / "song.wav"
    shutil.copyfile(env.media.song, song)
    named = {TAKE_A: str(env.media.take_a), TAKE_B: str(env.media.take_b), PICTURE: str(env.media.still)}
    with mock.patch.object(env.api, "_comfy_store", side_effect=AssertionError("named files never ask the ledger")):
        done = _export(env, "edl", sources=named, music={env.media.song_sha: str(song)})
        assert done["state"] == "done", done
        document = env.call("continuo_timeline_read", project_ref=env.ref)["data"]["state"]
        outside = env.call("continuo_timeline_export", schema="studio.timeline-export-request/1", project_ref=env.ref, kind="edl",
                           document={"state": document}, sources=named, music={env.media.song_sha: str(env.media.song)})
    assert outside["data"]["error"]["code"] == "source_outside_roots", outside


def test_export_of_an_offline_take_refuses_with_the_item(env):
    assert _rough_cut(env)["ok"]
    rows = {TAKE_B: SimpleNamespace(project_id=env.project_id, state="ready", published_path=str(env.media.take_b), request={})}
    with mock.patch.object(env.api, "_comfy_store", return_value=SimpleNamespace(get_job=lambda ref: rows[ref])):
        answer = env.call("continuo_timeline_export", schema="studio.timeline-export-request/1", project_ref=env.ref, kind="edl",
                          document={"state": env.call("continuo_timeline_read", project_ref=env.ref)["data"]["state"]})
    assert answer["data"]["error"]["code"] == "source_offline", answer


# ------------------------------------------------------------- 4. install coverage
def test_refresh_covers_the_timeline_packages(tmp_path):
    script = repository_root() / "scripts" / "verify-baseline.py"
    spec = importlib.util.spec_from_file_location("timeline_wiring_baseline_fixture", script)
    checker = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(checker)
    baseline = checker.refresh_baseline(repository_root=repository_root(), baseline_path=tmp_path / "b.json", captured_at="fixture")
    for name in ("timeline", "timeline_export"):
        entry = baseline["packages"].get(name)
        assert entry is not None, f"install would omit dashboard/{name}"
        assert entry["repository_directory"] == f"backend/film-suite/dashboard/{name}"
        assert "__init__.py" in entry["files"] and "resolver.py" in entry["files"]
