"""studio.video-step/1 (lane w9-chain item 1): one manifest per chain-capable video target, built from the
target's own module values, and POST /generation/video-step/support answering supported/reasons/effective.

Every route call goes through the agent tool handlers (continuo_video_steps / continuo_video_step_support),
so agent result = route result. Nothing here compiles a graph or touches ComfyUI.
"""
from __future__ import annotations

import asyncio
import json
import subprocess
from pathlib import Path
from unittest import mock

import pytest

from tests.backend.helpers import load_repository_plugin_api
from tests.backend.test_agent_route_tools import load_tools

REF, FRAMES = "minimax-h3-references-v1", "minimax-h3-frames-v1"


@pytest.fixture(scope="module")
def api():
    return load_repository_plugin_api()


@pytest.fixture(scope="module")
def handlers(api):
    return load_tools().handlers_for(api)


def call(handlers, name, **args):
    return json.loads(asyncio.run(handlers[name](args)))


def _clip(path: Path, frames: int, fps: int = 24) -> Path:
    ffmpeg = load_repository_plugin_api().FFMPEG_PATH
    subprocess.run([str(ffmpeg), "-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i",
                    f"testsrc=size=320x180:rate={fps}", "-frames:v", str(frames), "-pix_fmt", "yuv420p",
                    "-c:v", "libx264", str(path)], check=True, capture_output=True)
    return path


@pytest.fixture(scope="module")
def media(tmp_path_factory):
    root = tmp_path_factory.mktemp("approved")
    (root / "still.png").write_bytes(b"\x89PNG\r\n\x1a\n" + b"0" * 64)
    _clip(root / "guide125.mp4", 125)
    _clip(root / "guide100.mp4", 100)
    _clip(root / "guide30fps.mp4", 180, fps=30)
    return root


def steps_by_id(handlers):
    out = call(handlers, "continuo_video_steps")
    assert out["ok"], out
    return {m["id"]: m for m in out["data"]["steps"]}


def test_both_h3_manifests_carry_the_spec_values(handlers):
    steps = steps_by_id(handlers)
    assert set(steps) >= {REF, FRAMES}
    ref, frames = steps[REF], steps[FRAMES]
    for m in (ref, frames):
        assert m["schema"] == "studio.video-step/1"
        assert m["provider_id"] == "comfyui-local" and m["billing"] == "local" and "windows" in m["platforms"]
        assert m["frame_grid"] == {"fps": 24, "rule": "round_then_align", "modulus": 17, "remainder": 5,
                                   "min_seconds": 4, "max_seconds": 15}
        assert m["keyframes"]["max"] == 10 and m["keyframes"]["placement"] == "any"
        assert m["evidence"] is None  # no rendered entry in model_evidence.v1.json: the UI says "Not proven"
        assert isinstance(m["agent_note"], str) and m["agent_note"]
        assert set(m) == {"schema", "id", "label", "provider_id", "billing", "platforms", "evidence", "frame_grid",
                          "keyframes", "motion_guide", "agent_note"}
    assert ref["label"] == "MiniMax H3 · References" and frames["label"] == "MiniMax H3 · Frames"
    assert ref["keyframes"]["mapping"] == "guides" and frames["keyframes"]["mapping"] == "first_last_guides"
    assert ref["motion_guide"]["max"] == 1 and ref["motion_guide"]["accepts"] == ["video"]
    assert ref["motion_guide"]["length_rule"]
    assert frames["motion_guide"] is None


def test_the_manifest_follows_the_target_module_not_a_copy(api, handlers):
    h3 = api._h3c_module
    original = h3.effective_frames

    def thirteen(duration_seconds, fps=24):
        base = max(1, round(duration_seconds * fps))
        return base + ((1 - base) % 13)

    with mock.patch.dict(h3.LIMITS, {"keyframes": 4, "control_video": 2}), \
            mock.patch.object(h3, "effective_frames", thirteen):
        steps = steps_by_id(handlers)
    assert steps[REF]["keyframes"]["max"] == 4 and steps[REF]["motion_guide"]["max"] == 2
    assert steps[REF]["frame_grid"]["modulus"] == 13 and steps[REF]["frame_grid"]["remainder"] == 1
    assert h3.effective_frames is original
    assert steps_by_id(handlers)[REF]["frame_grid"]["modulus"] == 17


def support(handlers, **body):
    out = call(handlers, "continuo_video_step_support", **body)
    assert out["http_status"] == 200, out
    return out["data"]


def test_a_valid_request_answers_the_effective_frames_and_the_guide_action(handlers, media):
    roots = [str(media)]
    still = str(media / "still.png")
    answer = support(handlers, target_id=REF, duration_seconds=5, approved_roots=roots,
                     keyframes=[{"frame": 0, "source": still}, {"seconds": 2.5, "source": still}],
                     motion_guide={"source": str(media / "guide125.mp4"), "offset_frame": 0})
    assert answer["supported"] is True and answer["reasons"] == []
    eff = answer["effective"]
    assert eff["effective_frames"] == 124 and eff["fps"] == 24
    assert eff["width"] > 0 and eff["height"] > 0
    assert eff["keyframes"] == [{"requested": {"frame": 0}, "resolved_frame": 0},
                                {"requested": {"seconds": 2.5}, "resolved_frame": 60}]
    # VID-216: the answer names the guide frame the shot starts at (0 = the first frame)
    assert eff["motion_guide"] == {"frames_in": 125, "fps_in": 24.0, "frames_used": 124, "action": "cut", "offset_frame": 0}
    frames = support(handlers, target_id=REF, frames=124, approved_roots=roots, keyframes=[], motion_guide=None)
    assert frames["supported"] is True and frames["effective"]["effective_frames"] == 124
    assert frames["effective"]["motion_guide"] is None
    resampled = support(handlers, target_id=REF, duration_seconds=5, approved_roots=roots, keyframes=[],
                        motion_guide={"source": str(media / "guide30fps.mp4"), "offset_frame": 0})
    assert resampled["supported"] is True
    assert resampled["effective"]["motion_guide"] == {"frames_in": 180, "fps_in": 30.0, "frames_used": 124, "action": "resample", "offset_frame": 0}


def _refused(answer, *needles):
    assert answer["supported"] is False, answer
    text = " | ".join(answer["reasons"])
    for needle in needles:
        assert needle in text, (needle, answer["reasons"])
    return answer


def test_every_wrong_request_is_refused_with_its_own_reason(handlers, media):
    roots = [str(media)]
    still = str(media / "still.png")
    guide = {"source": str(media / "guide125.mp4"), "offset_frame": 0}
    base = {"target_id": REF, "duration_seconds": 5, "approved_roots": roots, "motion_guide": None}
    # off-range keyframe: never silently moved
    _refused(support(handlers, **{**base, "keyframes": [{"frame": 124, "source": still}]}), "frame 124", "0 to 123")
    # off the grid (a time between two frames)
    _refused(support(handlers, **{**base, "keyframes": [{"seconds": 1.01, "source": still}]}), "between two frames")
    # two keyframes on one frame
    _refused(support(handlers, **{**base, "keyframes": [{"frame": 60, "source": still}, {"seconds": 2.5, "source": still}]}),
             "two keyframes", "frame 60")
    # VID-216 replaces the refusal of any offset: a guide read from frame 2 of 125 leaves 123 frames for a 124-frame shot
    _refused(support(handlers, **{**base, "keyframes": [], "motion_guide": {**guide, "offset_frame": 2}}), "From frame 2", "123 frames", "the latest start that fits is frame 1")
    _refused(support(handlers, **{**base, "keyframes": [], "motion_guide": {**guide, "offset_frame": -1}}), "offset_frame must be a whole number from 0")
    _refused(support(handlers, **{**base, "keyframes": [], "motion_guide": {**guide, "offset_frame": 125}}), "past its last frame 124")
    # frame and seconds both set
    _refused(support(handlers, **{**base, "keyframes": [{"frame": 1, "seconds": 1.0, "source": still}]}), "exactly one of frame or seconds")
    # missing guide file
    _refused(support(handlers, **{**base, "keyframes": [], "motion_guide": {"source": str(media / "absent.mp4"), "offset_frame": 0}}),
             "guide", "missing")
    # missing keyframe file
    _refused(support(handlers, **{**base, "keyframes": [{"frame": 0, "source": str(media / "absent.png")}]}), "missing")
    # a guide shorter than the shot
    _refused(support(handlers, **{**base, "keyframes": [], "motion_guide": {"source": str(media / "guide100.mp4"), "offset_frame": 0}}),
             "100 frames", "124")
    # duration and frames both, or neither; frames off the grid; unknown target
    _refused(support(handlers, target_id=REF, duration_seconds=5, frames=124, approved_roots=roots, keyframes=[]), "exactly one of duration_seconds or frames")
    _refused(support(handlers, target_id=REF, approved_roots=roots, keyframes=[]), "exactly one of duration_seconds or frames")
    _refused(support(handlers, target_id=REF, frames=120, approved_roots=roots, keyframes=[]), "120", "grid")
    _refused(support(handlers, target_id="no-such-target", duration_seconds=5, approved_roots=roots, keyframes=[]), "unknown")
    # a guide outside the approved folders
    _refused(support(handlers, **{**base, "keyframes": [], "approved_roots": [str(media / "nothing")], "motion_guide": guide}), "outside")


def test_frames_v1_takes_no_guide(handlers, media):
    answer = support(handlers, target_id=FRAMES, duration_seconds=5, approved_roots=[str(media)], keyframes=[],
                     motion_guide={"source": str(media / "guide125.mp4"), "offset_frame": 0})
    _refused(answer, "no motion guide")
    ok = support(handlers, target_id=FRAMES, duration_seconds=5, approved_roots=[str(media)],
                 keyframes=[{"frame": 0, "source": str(media / "still.png")}, {"frame": 123, "source": str(media / "still.png")}])
    assert ok["supported"] is True and ok["effective"]["motion_guide"] is None


def test_support_never_touches_the_engine(api, handlers, media):
    with mock.patch.object(api._h3c_module, "compile_h3_conditioning_request", side_effect=AssertionError("compiled")), \
            mock.patch("urllib.request.urlopen", side_effect=AssertionError("network")):
        answer = support(handlers, target_id=REF, duration_seconds=5, approved_roots=[str(media)], keyframes=[],
                         motion_guide={"source": str(media / "guide125.mp4"), "offset_frame": 0})
    assert answer["supported"] is True
