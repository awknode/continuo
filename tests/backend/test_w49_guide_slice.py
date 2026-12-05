"""VID-216 (backend): a guide clip is read from any start frame, frame-exact, without a render.

A synthetic 108-frame clip whose frame i shows i as eight black/white bars (bit k = bar k) names its own frame number
in every decoded picture, whatever the lossy re-encode does to the grey levels. The H3 pre-fit (the bytes ComfyUI receives) at start frames 0, 37 and 96 holds exactly source frames
S..S+N-1. The start frame is an H3 arg per clip, part of the durable identity (another start is another request),
the video-step support takes the guide's offset_frame and refuses one that leaves too few frames in words, and the
shot chain keeps the guide's start: plan and submit carry it, marks map through it, and moving it makes takes stale.
"""
from __future__ import annotations

import asyncio
import json
import subprocess
from pathlib import Path

import numpy as np
import pytest

from tests.backend.helpers import load_repository_plugin_api
from tests.backend.test_agent_route_tools import load_tools
from tests.backend.test_chain_document import REF, STEP_ARGS, env  # noqa: F401 - env is the fixture

FRAMES = 108
W, H = 64, 48
BAR = W // 8


def _bars(i: int) -> np.ndarray:
    picture = np.zeros((H, W, 3), np.uint8)
    for bit in range(8):
        if (i >> bit) & 1:
            picture[:, bit * BAR:(bit + 1) * BAR] = 255
    return picture


def numbered_clip(path: Path, frames: int = FRAMES) -> Path:
    ffmpeg = load_repository_plugin_api().FFMPEG_PATH
    raw = b"".join(_bars(i % 256).tobytes() for i in range(frames))
    subprocess.run([str(ffmpeg), "-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}",
                    "-r", "24", "-i", "-", "-c:v", "libx264", "-qp", "0", "-pix_fmt", "yuv444p", str(path)], input=raw, check=True, capture_output=True)
    return path


def frame_numbers(data: bytes, tmp: Path) -> list[int]:
    """Decode every frame of an mp4 and read its number back from its bars (the centre of each bar)."""
    api = load_repository_plugin_api()
    clip = tmp / "prefit.mp4"
    clip.write_bytes(data)
    out = subprocess.run([str(api.FFMPEG_PATH), "-hide_banner", "-loglevel", "error", "-i", str(clip), "-f", "rawvideo", "-pix_fmt", "gray",
                          "-fps_mode", "passthrough", "-"], check=True, capture_output=True).stdout
    planes = np.frombuffer(out, np.uint8).reshape(-1, H, W)
    return [sum(1 << bit for bit in range(8) if p[:, bit * BAR + 2:(bit + 1) * BAR - 2].mean() > 128) for p in planes]


@pytest.mark.parametrize("start", [0, 37, 96])
def test_the_prefit_holds_exactly_the_source_frames_from_the_start(tmp_path, start):
    api = load_repository_plugin_api()
    clip = numbered_clip(tmp_path / "numbered.mp4")
    n = 12
    data = api._h3m_module.prefit_clip(clip, W, H, n, cover=True, ffmpeg=api.FFMPEG_PATH, scratch=tmp_path / "s", start_frame=start)
    assert frame_numbers(data, tmp_path) == list(range(start, start + n))


def test_a_start_past_the_clip_is_refused_before_any_upload(tmp_path):
    api = load_repository_plugin_api()
    clip = numbered_clip(tmp_path / "numbered.mp4")
    with pytest.raises(api._h3m_module.H3MediaError):
        api._h3m_module.prefit_clip(clip, W, H, 12, cover=True, ffmpeg=api.FFMPEG_PATH, scratch=tmp_path / "s", start_frame=105)


def _args(**extra):
    return {**STEP_ARGS, **extra}


def test_the_start_frame_is_an_arg_per_clip_and_joins_the_identity():
    api = load_repository_plugin_api()
    h3c = api._h3c_module
    plan = h3c.validate_args(REF, _args(control_video="C:/m/guide.mp4", control_video_start_frame=37,
                                        reference_videos=["C:/m/a.mp4", "C:/m/b.mp4"], reference_video_start_frames=[0, 96]))
    items = {item["key"]: item for item in h3c.media_items(plan)}
    assert items["control_video/0"]["start_frame"] == 37 and items["reference_videos/1"]["start_frame"] == 96
    assert "start_frame" not in items["reference_videos/0"], "a clip from its first frame is the item it was before"
    for bad, words in ((dict(control_video_start_frame=37), "control_video_start_frame needs control_video"),
                       (dict(control_video="C:/m/g.mp4", control_video_start_frame=-1), "control_video_start_frame must be a whole number from 0"),
                       (dict(reference_videos=["C:/m/a.mp4"], reference_video_start_frames=[0, 1]), "one start frame per reference clip"),
                       (dict(reference_videos=["C:/m/a.mp4"], reference_video_start_frames=[5], reference_video_sound=[0]), "plays from its first frame")):
        with pytest.raises(h3c.H3ConditioningError) as refused:
            h3c.validate_args(REF, _args(**bad))
        assert words in str(refused.value)
    ident = api._request_identity_module
    media = {"path": "a" * 64, "sha256": "b" * 64}
    base = {**_args(), "control_video": media}
    one = ident._h3_conditioning_args({**base, "control_video_start_frame": 37}, REF)
    assert one["control_video_start_frame"] == 37
    assert ident._h3_conditioning_args(base, REF) != one, "another start frame is another request"
    assert ident._h3_conditioning_args({**base, "control_video_start_frame": 36}, REF) != one
    with pytest.raises(ValueError):
        ident._h3_conditioning_args({**base, "control_video_start_frame": "37"}, REF)


def test_support_takes_the_offset_and_refuses_an_overflow_in_words(tmp_path):
    api = load_repository_plugin_api()
    handlers = load_tools().handlers_for(api)
    clip = numbered_clip(tmp_path / "long.mp4", 200)
    roots = [str(tmp_path)]

    def support(offset):
        out = json.loads(asyncio.run(handlers["continuo_video_step_support"]({
            "target_id": REF, "duration_seconds": 5, "keyframes": [], "approved_roots": roots,
            "motion_guide": {"source": str(clip), "offset_frame": offset}})))
        assert out["ok"], out
        return out["data"]

    fits = support(76)  # 200 - 76 = 124 frames, exactly the 5 s shot
    assert fits["supported"] is True and fits["effective"]["motion_guide"]["offset_frame"] == 76, fits
    over = support(77)
    assert over["supported"] is False
    assert "From frame 77 the guide has 123 frames at 24 fps (123 shot frames); the shot needs 124; the latest start that fits is frame 76." in over["reasons"], over["reasons"]
    steps = json.loads(asyncio.run(handlers["continuo_video_steps"]({})))["data"]["steps"]
    assert "offset_frame" in next(s for s in steps if s["id"] == REF)["motion_guide"]["length_rule"]


def test_the_chain_keeps_the_guide_start_plans_it_and_a_move_makes_takes_stale(env):  # noqa: F811
    guide = numbered_clip(env.approved / "blockout.mp4", 200)
    out = env.call("continuo_chain_apply", chain_id=None, expected_revision=0, ops=[
        {"op": "create", "label": "Slice"},
        {"op": "set_guide", "path": str(guide), "approved_roots": [str(env.approved)], "offset_frame": 48},
        {"op": "add_mark", "frame": 48, "label": "Start"}, {"op": "set_step", "target_id": REF, "args": STEP_ARGS}])
    chain = out["chain"]
    assert chain["guide"]["offset_frame"] == 48
    plan = env.call("continuo_chain_plan", chain_id=chain["chain_id"])
    args = plan["submit_args"]["args"]
    assert args["control_video"] == str(guide) and args["control_video_start_frame"] == 48
    assert args["keyframes"][0]["frame"] == 0, "guide frame 48 is the shot's first frame"
    assert plan["support"]["supported"] is True and plan["support"]["effective"]["motion_guide"]["offset_frame"] == 48
    env.api._h3c_module.validate_args(REF, args)
    env.api._chain_record_take(env.api._project_store_factory(), str(env.directory), env.pid, chain["chain_id"], "studio:slice-take-01", by="artist")
    moved = env.call("continuo_chain_apply", chain_id=chain["chain_id"], expected_revision=2, ops=[
        {"op": "set_guide", "path": str(guide), "approved_roots": [str(env.approved)], "offset_frame": 60}])
    stale = moved["status"]["stale"]
    assert [s["studio_job_id"] for s in stale] == ["studio:slice-take-01"] and "guide start moved 48 → 60" in stale[0]["why"], stale
    for bad in (-1, "3", 200):
        refused = env.refused("continuo_chain_apply", chain_id=chain["chain_id"], expected_revision=3, ops=[
            {"op": "set_guide", "path": str(guide), "approved_roots": [str(env.approved)], "offset_frame": bad}])
        assert refused["code"] in ("invalid_op", "frame_outside_guide"), refused
    # a guide from its first frame stores no start: chains made before keep their inputs_sha256
    plain = env.call("continuo_chain_apply", chain_id=None, expected_revision=0, ops=[
        {"op": "create", "label": "Plain"}, {"op": "set_guide", "path": str(guide), "approved_roots": [str(env.approved)]}])
    assert "offset_frame" not in plain["chain"]["guide"]
