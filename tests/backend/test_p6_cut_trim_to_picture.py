"""trim_to_picture (lane p6-cut, cut decision 13): the song ends where the picture ends.

Hand numbers: V1 c1 0-783 (a 32 s 15 f picture at 24 fps), the song on A1 (music) 0-6345 (4:24 09 f) with a
24-frame fade out; a second song clip starting after the picture (7000) goes. The agent's continuo_timeline_apply
(by hermes) runs the same verb as the music clip menu; undo is the kept revision written back. The JS twin
(src/timeline/ops/timeline-cut.js) gives the same document byte for byte (node, the bundled ops).
"""
from __future__ import annotations

import copy
import json
import subprocess
from pathlib import Path

import pytest

from tests.backend.helpers import node_executable, node_modules, repository_root
from tests.backend.test_timeline_ops import ops, schema
from tests.backend.test_timeline_routes import api, env  # noqa: F401  (fixtures: an agent on a fresh project)

SHA = "c" * 64
MAP = "d" * 64
PIC, SONG = 783, 6345


def _state(*, legacy=False, after_song=False):
    state = schema.default_state()
    timeline = state["timelines"][0]
    v1 = next(t for t in timeline["tracks"] if t["role"] == "storyline")
    v1["items"] = [{"id": "c1", "type": "clip", "duration_frames": PIC, "source": {"kind": "take", "ref": "tA"}, "source_in_frame": 0,
                    "source_rate": {"num": 24, "den": 1}, "media_info": {"frames": PIC, "width": 1280, "height": 704, "has_audio": False},
                    "audio": "off", "enabled": True, "label": "Take", "note": "", "anchors": {"in": None, "out": None}}]
    if legacy:
        lane = next(t for t in timeline["tracks"] if t["kind"] == "music")
        lane["music"] = {"track_sha256": SHA, "map_id": MAP, "record_start_frame": 0, "source_in_frame": 0, "duration_frames": SONG, "gain_db": 0}
    else:
        track = schema.new_audio_track("A1", "music")
        song = {"id": "a1", "type": "clip", "duration_frames": SONG, "source": {"kind": "media", "ref": "file:" + SHA}, "source_in_frame": 0,
                "source_rate": {"num": 24, "den": 1}, "media_info": {"frames": 8000, "sample_rate": None, "channels": None},
                "record_start_frame": 0, "gain_db": 0, "fade_in_frames": 0, "fade_out_frames": 24, "enabled": True, "label": "Song", "note": "", "map_id": MAP}
        track["items"] = [song]
        if after_song:
            late = copy.deepcopy(song)
            late.update(id="a2", record_start_frame=7000, duration_frames=500, fade_out_frames=0)
            late.pop("map_id")
            track["items"].append(late)
        timeline["tracks"].append(track)
    schema.validate_state(state)
    return state


def _song(state, ident="a1"):
    timeline = state["timelines"][0]
    return next((i for t in timeline["tracks"] if t["kind"] == "audio" for i in t["items"] if i["id"] == ident), None)


def test_the_song_clip_ends_with_the_picture_and_a_later_clip_goes():
    before = _state(after_song=True)
    frozen = json.dumps(before, sort_keys=True)
    after, results = ops.apply_ops(before, [{"op": "trim_to_picture"}])
    assert json.dumps(before, sort_keys=True) == frozen, "the input document was mutated"
    assert results == [{"op": "trim_to_picture", "picture_end": PIC, "trimmed": ["a1"], "removed": ["a2"], "frames": SONG - PIC + 500}]
    song = _song(after)
    assert (song["record_start_frame"], song["duration_frames"], song["source_in_frame"], song["fade_out_frames"]) == (0, PIC, 0, 24)
    assert _song(after, "a2") is None


def test_the_legacy_m1_song_is_trimmed_too():
    after, results = ops.apply_ops(_state(legacy=True), [{"op": "trim_to_picture"}])
    lane = next(t for t in after["timelines"][0]["tracks"] if t["kind"] == "music")
    assert lane["music"]["duration_frames"] == PIC and results[0]["trimmed"] == [lane["id"]]


@pytest.mark.parametrize("make,code", [
    (lambda: _trimmed(), "nothing_to_trim"),
    (lambda: _no_song(), "no_music_lane"),
    (lambda: _no_picture(), "no_picture"),
    (lambda: _locked(), "locked"),
])
def test_refusals_name_a_reason(make, code):
    with pytest.raises(schema.TimelineError) as caught:
        ops.apply_ops(make(), [{"op": "trim_to_picture"}])
    assert caught.value.code == code


def test_unknown_arguments_are_refused():
    with pytest.raises(schema.TimelineError) as caught:
        ops.apply_ops(_state(), [{"op": "trim_to_picture", "to": 10}])
    assert caught.value.code == "invalid_op"


def _trimmed():
    return ops.apply_ops(_state(), [{"op": "trim_to_picture"}])[0]


def _no_song():
    state = _state()
    state["timelines"][0]["tracks"] = [t for t in state["timelines"][0]["tracks"] if t["kind"] != "audio"]
    return state


def _no_picture():
    state = _state()
    next(t for t in state["timelines"][0]["tracks"] if t["role"] == "storyline")["items"] = []
    return state


def _locked():
    state = _state()
    next(t for t in state["timelines"][0]["tracks"] if t["kind"] == "audio")["locked"] = True
    return state


def test_the_js_twin_gives_the_same_document(tmp_path):
    root = repository_root()
    # w41-host item 2: Node and esbuild by the one lookup of build, checks and installer (tools/node-packages.cjs);
    # a machine without them fails here with the lookup's own reason (missing packages, every folder looked in).
    exe = node_executable()
    assert exe is not None, "node is required for the JS twin"
    nm = node_modules("esbuild")
    assert (nm / "esbuild" / "package.json").is_file(), "esbuild is required for the JS twin"
    cases = [_state(after_song=True), _state(legacy=True)]
    (tmp_path / "cases.json").write_text(json.dumps(cases), encoding="utf-8")
    script = tmp_path / "twin.cjs"
    script.write_text(
        "const esbuild = require(" + json.dumps(str(nm / "esbuild")) + ")\n"
        "const out = esbuild.buildSync({ entryPoints: [" + json.dumps(str(root / "desktop/film-suite/src/timeline/ops/timeline-ops.js")) + "], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'error' })\n"
        "const m = { exports: {} }; new Function('module', 'exports', out.outputFiles[0].text)(m, m.exports)\n"
        "const cases = JSON.parse(require('fs').readFileSync(" + json.dumps(str(tmp_path / "cases.json")) + ", 'utf8'))\n"
        "console.log(JSON.stringify(cases.map(s => m.exports.applyOps(s, [{ op: 'trim_to_picture' }]))))\n", encoding="utf-8")
    got = json.loads(subprocess.run([str(exe), str(script)], capture_output=True, text=True, check=True).stdout)
    for state, js in zip(cases, got):
        after, results = ops.apply_ops(state, [{"op": "trim_to_picture"}])
        assert json.dumps(js["state"], sort_keys=True) == json.dumps(after, sort_keys=True)
        assert js["results"] == results


def test_hermes_trims_the_song_and_undo_restores_it(env):  # noqa: F811
    wrote = env.call("continuo_timeline_write", project_ref=env.ref, expected_revision=0, state=_state(), label="a 0:32 cut under a 4:24 song", by="artist")
    assert wrote["ok"], wrote
    applied = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=1, ops=[{"op": "trim_to_picture"}])
    assert applied["ok"], applied
    data = applied["data"]
    assert data["results"] == [{"op": "trim_to_picture", "picture_end": PIC, "trimmed": ["a1"], "removed": [], "frames": SONG - PIC}]
    assert data["label"] == "Hermes: Trim song to picture" and data["revision"] == 2  # w39-words: the editor's phrase
    read = env.call("continuo_timeline_read", project_ref=env.ref)["data"]
    assert _song(read["state"])["duration_frames"] == PIC
    again = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=2, ops=[{"op": "trim_to_picture"}])
    assert again["ok"] is False and again["data"]["error"]["code"] == "nothing_to_trim"
    # Undo as the page does it: the kept revision written back.
    kept = env.call("continuo_timeline_revisions", project_ref=env.ref, revision=1)["data"]
    back = env.call("continuo_timeline_write", project_ref=env.ref, expected_revision=2, state=kept["state"], label="Undo Trim song to picture", by="artist")
    assert back["ok"], back
    assert _song(env.call("continuo_timeline_read", project_ref=env.ref)["data"]["state"])["duration_frames"] == SONG


def test_range_refusals_keep_their_code_through_the_route(env):  # noqa: F811
    env.call("continuo_timeline_write", project_ref=env.ref, expected_revision=0, state=_state(), label="cut", by="artist")
    refused = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=1, ops=[
        {"op": "lift_range", "in_frame": 5000, "out_frame": 5010, "tracks": ["V1"]}])
    assert refused["ok"] is False and refused["data"]["error"]["code"] == "nothing_in_range"
