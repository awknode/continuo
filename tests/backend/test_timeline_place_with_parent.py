"""place_with_parent (lane fs-obvb): a continuation take joined to its parent, end to end.

* The agent's continuo_timeline_apply runs the verb; a take given by ref only gets its media
  facts from the resolver (routes/projects/timeline_1.py _timeline_enrich) like append does.
* A real export (ffmpeg, lossless) of a parent + its extension placed by the verb: the source
  is ONE continuous picture + sound cut at the seam into two files, as an H3 extend delivers
  it (the take starts at the parent's exit frame). The film has no gap and no repeated frame
  (every frame equals the continuous original, decoded exactly), and the sound at the seam is
  where the continuous original has it: the cross-correlation lag of 20 ms windows on both
  sides of the join is within 1 ms (48 samples at 48 kHz), and no window around the join drops out.
"""
from __future__ import annotations

import json
import subprocess
from fractions import Fraction
from pathlib import Path
from unittest import mock

import numpy as np
import pytest

from tests.backend.fixtures.timeline_export import support
from tests.backend.helpers import ffmpeg_path
from tests.backend.test_timeline_routes import api, env  # noqa: F401  (fixtures: an agent on a fresh project)
from tests.backend.test_timeline_ops import ops, schema

FFMPEG = ffmpeg_path()
FFPROBE = FFMPEG.with_name("ffprobe.exe" if FFMPEG.suffix.lower() == ".exe" else "ffprobe")
RATE = 48000
EXIT = 120  # the parent's seam frame (an extend's mctx seams.exit)


def _info(frames):
    return {"frames": frames, "width": 960, "height": 544, "has_audio": True}


def test_agent_places_an_extension_at_its_parent_exit_and_the_route_fills_the_take(env):  # noqa: F811
    added = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=0, ops=[
        {"op": "append", "clip": {"source": {"kind": "take", "ref": "tA"}, "media_info": _info(124), "audio": "on"}}])["data"]
    assert added["created"] == ["c1"]
    resolver = env.api._timeline_module("resolver")
    fact = {"status": "online", "kind": "take", "media_info": _info(55), "source_rate": {"num": 24, "den": 1}}
    with mock.patch.object(resolver, "resolve_ref", return_value=fact) as resolve:
        placed = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=1, ops=[
            {"op": "place_with_parent", "clip": "c1", "relation": "extends", "seams": {"exit": EXIT},
             "take": {"source": {"kind": "take", "ref": "tE"}}}])
    assert placed["ok"], placed
    assert resolve.call_args.args[0] == "tE", "the take's facts come from the resolver"
    data = placed["data"]
    assert data["results"] == [{"op": "place_with_parent", "created": ["c2"], "joins": [EXIT]}]
    assert data["label"] == "Hermes: Place continuation" and data["placed_refs"] == ["tE"]
    items = env.call("continuo_timeline_read", project_ref=env.ref)["data"]["state"]["timelines"][0]["tracks"][0]["items"]
    assert [(i["source"]["ref"], i["source_in_frame"], i["duration_frames"], i["audio"]) for i in items] == [
        ("tA", 0, EXIT, "on"), ("tE", 0, 55, "on")]


def test_a_refused_place_writes_nothing(env):  # noqa: F811
    env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=0, ops=[
        {"op": "append", "clip": {"source": {"kind": "take", "ref": "tA"}, "media_info": _info(124)}}])
    refused = env.call("continuo_timeline_apply", project_ref=env.ref, expected_revision=1, ops=[
        {"op": "place_with_parent", "clip": "c1", "relation": "extends", "seams": {"exit": 200},
         "take": {"source": {"kind": "take", "ref": "tE"}, "media_info": _info(55)}}])["data"]["error"]
    assert refused["code"] == "out_of_range" and refused["op_index"] == 0
    assert env.call("continuo_timeline_read", project_ref=env.ref)["data"]["revision"] == 1


# --- the real export --------------------------------------------------------------------------

def _run(*args):
    subprocess.run([str(FFMPEG), "-hide_banner", "-loglevel", "error", "-y", *map(str, args)], check=True, timeout=600)


def _lag(a: np.ndarray, b: np.ndarray, reach: int = 240) -> int:
    """Samples by which ``a`` trails ``b`` (b's window shifted over a +-reach range)."""
    best, at = None, 0
    for lag in range(-reach, reach + 1):
        x = a[reach + lag: len(a) - reach + lag]
        y = b[reach: len(b) - reach]
        score = float(np.dot(x - x.mean(), y - y.mean()) / (np.linalg.norm(x - x.mean()) * np.linalg.norm(y - y.mean()) + 1e-12))
        if best is None or score > best:
            best, at = score, lag
    return at


@pytest.mark.skipif(not FFMPEG.is_file() or not FFPROBE.is_file(), reason="ffmpeg is required")
def test_export_of_parent_and_extension_is_seamless_on_frames_and_samples(tmp_path):

    pkg = support.load_package()
    resolver_module = support.submodule("resolver")
    render = support.submodule("render_film")
    # One continuous original: 175 frames of moving picture, a chirp-modulated tone (no two 20 ms
    # windows alike), then split at frame 120 into the parent (0-123, 4 frames past the seam, as an
    # H3 parent has) and the extension (120-174).
    whole = tmp_path / "whole.mkv"
    _run("-f", "lavfi", "-i", "testsrc2=s=320x176:r=24", "-f", "lavfi",
         "-i", f"aevalsrc='0.5*sin(2*PI*(300*t+90*t*t))*(0.6+0.4*sin(2*PI*1.7*t))':s={RATE}:c=stereo",
         "-frames:v", "180", "-t", "7.5", "-c:v", "ffv1", "-c:a", "pcm_s16le", whole)
    parent, child = tmp_path / "parent.mov", tmp_path / "child.mov"
    _run("-i", whole, "-vf", "select='lt(n\,124)',setpts=N/24/TB", "-fps_mode", "cfr", "-r", "24", "-af", f"atrim=end_sample={124 * 2000},asetpts=N/SR/TB", "-frames:v", "124",
         "-c:v", "libx264", "-qp", "0", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "pcm_s16le", parent)
    _run("-i", whole, "-vf", f"select='between(n\,{EXIT}\,174)',setpts=N/24/TB", "-fps_mode", "cfr", "-r", "24", "-af", f"atrim=start_sample={EXIT * 2000}:end_sample={175 * 2000},asetpts=N/SR/TB", "-frames:v", "55",
         "-c:v", "libx264", "-qp", "0", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "pcm_s16le", child)
    infos = {"tA": resolver_module.probe_source(FFPROBE, parent), "tE": resolver_module.probe_source(FFPROBE, child)}
    assert (infos["tA"].frames, infos["tE"].frames) == (124, 55)
    state = schema.default_state()
    state["timelines"][0]["format"] = {"width": 320, "height": 176, "fit": "fit"}
    state, results = ops.apply_ops(state, [
        {"op": "append", "clip": {"source": {"kind": "take", "ref": "tA"}, "media_info": {"frames": 124, "width": 320, "height": 176, "has_audio": True}, "audio": "on"}},
        {"op": "place_with_parent", "clip": "c1", "relation": "extends", "seams": {"exit": EXIT},
         "take": {"source": {"kind": "take", "ref": "tE"}, "media_info": {"frames": 55, "width": 320, "height": 176, "has_audio": True}}},
    ])
    assert results[1]["joins"] == [EXIT]
    plan = pkg.build_plan({"schema": "studio.timeline/1", "state": state}, pkg.MappingResolver(infos))
    film = tmp_path / "film.mp4"
    result = render.render_film(plan, film, ffmpeg=FFMPEG, ffprobe=FFPROBE, quality="lossless")
    assert result.frames == 175, "120 parent frames + 55 take frames: no gap, nothing doubled"
    # Picture: every film frame is the continuous original's frame (decoded exactly).
    film_frames = support.frames_raw(FFMPEG, film, list(range(EXIT - 3, EXIT + 3)))
    reference = support.frames_raw(FFMPEG, whole, list(range(EXIT - 3, EXIT + 3)))
    assert film_frames == reference, "the frames around the join are the original's, in order"
    assert film_frames[2] != film_frames[3], "frame 119 and 120 differ: no repeated frame at the join"
    # Sound: the film's sound is the original's at the same sample, on both sides of the join.
    got = support.audio_mono(FFMPEG, film)
    want = support.audio_mono(FFMPEG, whole)
    seam = EXIT * 2000
    window = int(0.02 * RATE)
    lags = []
    for start in (seam - 3 * window, seam - window, seam, seam + window, seam + 3 * window):
        reach = 240
        a = got[start - reach: start + window + reach]
        b = want[start - reach: start + window + reach]
        lags.append(_lag(a, b, reach))
    assert all(abs(lag) <= RATE // 1000 for lag in lags), f"sound within 1 ms of the original around the join: {lags}"
    rms = [float(np.sqrt(np.mean(got[s: s + 480] ** 2))) for s in range(seam - 4800, seam + 4800, 480)]
    assert min(rms) > 0.25 * float(np.median(rms)), f"no dropout around the join: {rms}"
    err = float(np.max(np.abs(got[seam - 4800: seam + 4800] - want[seam - 4800: seam + 4800])))
    assert err < 0.02, f"the film's sound is the original's sample for sample around the join (max error {err:.4f})"
    print("seam measured", json.dumps({"frames": result.frames, "lags_samples": lags, "rms_min_over_median": round(min(rms) / float(np.median(rms)), 3), "max_sample_err": round(err, 5)}))
