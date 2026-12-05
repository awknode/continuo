"""w34-sec item 3 (scan finding 18): a Hermes call records Hermes as the author of timeline, chain and review changes.

Timeline write/apply, timeline audio placement, chain apply and the review routes took ``by`` from the request body,
so a Hermes tool call with by="artist" landed in revision history, timeline.changed and review records without the
"Hermes: " label, as the artist's. The script routes already derive the author (_script_by, SCR-072: "an agent call is
always Hermes' revision, whatever it claims"); these routes now do the same. A page call keeps the by it sends.
"""
from __future__ import annotations

import asyncio
import json
import subprocess
from types import SimpleNamespace
from unittest import mock

import pytest

from tests.backend.helpers import ffmpeg_path, load_repository_plugin_api
from tests.backend.test_agent_route_tools import load_tools


@pytest.fixture(scope="module")
def api():
    return load_repository_plugin_api()


@pytest.fixture
def env(api, tmp_path):
    media = tmp_path / "approved"
    media.mkdir()
    clips = {}
    for name, colour in (("take-a", "red"), ("take-b", "blue")):
        clips[name] = media / f"{name}.mp4"
        subprocess.run([str(ffmpeg_path()), "-v", "error", "-y", "-f", "lavfi", "-i", f"color=c={colour}:s=64x36:r=24:d=1",
                        "-c:v", "libx264", "-pix_fmt", "yuv420p", str(clips[name])], check=True)
    store = api.studio_core.RecentProjectStore(hermes_home=tmp_path / "home")
    directory = tmp_path / "project"
    directory.mkdir()
    created = store.create_project(directory, name="Authors", approved_roots=[str(media)])
    ref = {"project_id": created["project"]["project_id"]}
    handlers = load_tools().handlers_for(api)
    events: list[tuple[str, int, str]] = []
    patches = [mock.patch.object(api, "_recent_project_store_factory", return_value=store),
               mock.patch.object(api, "_project_store_factory", return_value=store.project_store),
               mock.patch.dict("os.environ", {"LOCALAPPDATA": str(tmp_path / "la")}),
               mock.patch.object(api.film_events, "timeline_changed", side_effect=lambda pid, rev, by: events.append((pid, rev, by)))]
    for patch in patches:
        patch.start()

    def hermes(name, **args):
        return json.loads(asyncio.run(handlers[name](args)))

    yield SimpleNamespace(api=api, ref=ref, hermes=hermes, directory=directory, store=store.project_store, clips=clips,
                          media=media, events=events, pid=ref["project_id"])
    for patch in reversed(patches):
        patch.stop()


def _take(n):
    return {"source": {"kind": "take", "ref": f"t{n}"}, "source_in_frame": 1, "duration_frames": 40,
            "media_info": {"frames": 361, "width": 1280, "height": 704, "has_audio": True}}


def _revisions(env):
    return {row["revision"]: row for row in env.hermes("continuo_timeline_revisions", project_ref=env.ref)["data"]["revisions"]}


def test_a_hermes_timeline_apply_that_claims_the_artist_is_stored_as_hermes(env):
    out = env.hermes("continuo_timeline_apply", project_ref=env.ref, expected_revision=0, by="artist",
                     ops=[{"op": "append", "clip": _take(1)}])
    assert out["ok"], out
    row = _revisions(env)[1]
    assert row["by"] == "hermes" and row["label"].startswith("Hermes: "), row
    assert env.events[-1][2] == "hermes"


def test_a_hermes_timeline_write_that_claims_the_artist_is_stored_as_hermes(env):
    env.hermes("continuo_timeline_apply", project_ref=env.ref, expected_revision=0, ops=[{"op": "append", "clip": _take(1)}])
    state = env.store.read_timeline(env.directory, project_id=env.pid)["state"]
    out = env.hermes("continuo_timeline_write", project_ref=env.ref, expected_revision=1, state=state, label="Undo", by="artist")
    assert out["ok"], out
    assert _revisions(env)[2]["by"] == "hermes"
    assert env.events[-1] == (env.pid, 2, "hermes")


def test_a_hermes_audio_placement_that_claims_the_artist_is_stored_as_hermes(env):
    wav = env.media / "line.wav"
    subprocess.run([str(ffmpeg_path()), "-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=1",
                    str(wav)], check=True)
    out = env.hermes("continuo_timeline_audio_add", project_ref=env.ref, paths=[str(wav)],
                     place={"expected_revision": 0, "role": "dialogue", "at_frame": 0, "by": "artist"})
    assert out["ok"], out
    assert _revisions(env)[1]["by"] == "hermes"
    assert env.events[-1][2] == "hermes"


def test_a_hermes_chain_apply_that_claims_the_artist_is_stored_as_hermes(env):
    out = env.hermes("continuo_chain_apply", project_ref=env.ref, chain_id=None, expected_revision=0, by="artist",
                     ops=[{"op": "create", "label": "Courtyard"}])
    assert out["ok"], out
    chain_id = out["data"]["chain"]["chain_id"]
    stored = json.loads((env.directory / "state" / "chains" / f"{chain_id}.json").read_text(encoding="utf-8"))
    assert stored["chain"]["by"] == "hermes", stored["chain"]["by"]


def test_hermes_review_records_that_claim_the_artist_are_stored_as_hermes(env):
    takes = [{"id": "take_a", "label": "Take 1", "path": str(env.clips["take-a"])},
             {"id": "take_b", "label": "Take 2", "path": str(env.clips["take-b"])}]
    started = env.hermes("continuo_review_start", project_ref=env.ref, shot="shot-1", takes=takes, blind=False, by="artist")
    assert started["ok"], started
    comparison = started["data"]["comparison"]
    assert comparison["by"] == "hermes", comparison
    note = env.hermes("continuo_review_note", project_ref=env.ref, comparison_id=comparison["comparison_id"], frame=3,
                      text="Hand pops", by="artist")
    assert note["data"]["note"]["by"] == "hermes", note
    decided = env.hermes("continuo_review_decide", project_ref=env.ref, comparison_id=comparison["comparison_id"],
                         chosen="a", by="artist")
    assert decided["data"]["decision"]["by"] == "hermes", decided


# --- control: the page (caller "artist") keeps the author it sends ------------------------------------------------


def test_a_page_timeline_apply_with_by_artist_stays_the_artists(env):
    api = env.api
    out = asyncio.run(api.projects_timeline_apply(api.TimelineApplyRequest(
        project_ref=api.ProjectReference(**env.ref), expected_revision=0, by="artist", ops=[{"op": "append", "clip": _take(1)}])))
    assert "error" not in out, out
    row = _revisions(env)[1]
    assert row["by"] == "artist" and not row["label"].startswith("Hermes: "), row
    assert env.events[-1][2] == "artist"
