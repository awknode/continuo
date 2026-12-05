"""Camera move in words (lane fs-ctrl): the numpy port of Imagination Studio's subject-masked camera solve.

Synthetic shots with a known move (a crop window travelling over a fixed texture) must come out as
the right sentence; a subject moving in front of a still background must not read as a camera move
once the subject is masked; the same frames give the same solve every run.
"""
from __future__ import annotations

import importlib.util
from pathlib import Path

import numpy as np
import pytest

ROOT = Path(__file__).resolve().parents[2]
CAMERA = ROOT / "backend" / "film-suite" / "dashboard" / "control" / "camera.py"


@pytest.fixture(scope="module")
def cam():
    spec = importlib.util.spec_from_file_location("film_suite_control_camera_test", CAMERA)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _texture(seed: int = 1, h: int = 600, w: int = 900) -> np.ndarray:
    rng = np.random.default_rng(seed)
    noise = rng.random((h, w))
    fy, fx = np.fft.fftfreq(h)[:, None], np.fft.fftfreq(w)[None]
    smooth = np.real(np.fft.ifft2(np.fft.fft2(noise) * np.exp(-(fy ** 2 + fx ** 2) * 400)))
    return (smooth - smooth.min()) / (smooth.max() - smooth.min()) * 255


def _shot(cam, texture, path, w=384, h=216):
    frames = []
    for x, y, s in path:
        ys = (np.arange(h) - h / 2) / s + y
        xs = (np.arange(w) - w / 2) / s + x
        frames.append(cam._sample(texture, xs[None, :].repeat(h, 0), ys[:, None].repeat(w, 1)))
    return frames


@pytest.mark.parametrize("path,words", [
    ([(300 + 6 * i, 300, 1.0) for i in range(24)], "pans right"),
    ([(600 - 6 * i, 300, 1.0) for i in range(24)], "pans left"),
    ([(450, 330 - 4 * i, 1.0) for i in range(24)], "tilts up"),
    ([(450, 300, 1.01 ** i) for i in range(24)], "pushes in"),
    ([(450, 300, 1.0 / 1.01 ** i) for i in range(24)], "pulls back"),
])
def test_known_move_reads_as_its_sentence(cam, path, words):
    frames = _shot(cam, _texture(), path)
    solved = cam.analyze_camera(frames, sample_fps=12, width=1920, height=1080)
    said = cam.describe_camera(solved)
    assert words in said["sentence"], said
    assert said["reliable"] and said["confidence"] > 0.9


def test_still_camera_is_locked_off(cam):
    frames = _shot(cam, _texture(), [(450, 300, 1.0)] * 16)
    said = cam.describe_camera(cam.analyze_camera(frames, sample_fps=12, width=1280, height=720))
    assert said["sentence"] == "Locked-off static shot on a still camera."
    assert said["moves"] == []


def test_moving_subject_is_masked_out(cam):
    """A bright square slides right over a still background. Unmasked, its corners outvote nothing (the
    background is textured) but with the mask the square contributes no corner at all: still a locked shot."""
    texture = _texture(seed=3)
    base = _shot(cam, texture, [(450, 300, 1.0)])[0]
    frames, people = [], []
    for i in range(16):
        frame = base.copy()
        x0 = 120 + 8 * i
        frame[90:150, x0:x0 + 30] = 255 - frame[90:150, x0:x0 + 30] * 0.2
        frames.append(frame)
        cx, cy = (x0 + 15) / 384, 120 / 216
        # OpenPose-18 points: neck at the square's centre, hips below it, so the capsules cover the square.
        person = [[cx, cy - 0.12, 1]] + [[cx, cy - 0.05, 1]] + [[0, 0, 0]] * 6 + [[cx - 0.05, cy + 0.15, 1], [0, 0, 0], [0, 0, 0], [cx + 0.05, cy + 0.15, 1], [0, 0, 0], [0, 0, 0]]
        people.append([person])
    solved = cam.analyze_camera(frames, sample_fps=12, width=384, height=216, people_at=lambda i: people[i])
    said = cam.describe_camera(solved)
    assert said["moves"] == [], said
    mask = cam.subject_mask(384, 216, people[0])
    assert mask is not None and mask[120, 135] == 0 and mask[10, 10] == 255


def test_same_frames_same_solve(cam):
    frames = _shot(cam, _texture(seed=5), [(300 + 5 * i, 300 - 2 * i, 1.0) for i in range(10)])
    one = cam.analyze_camera(frames, sample_fps=12, width=1280, height=720)
    two = cam.analyze_camera(frames, sample_fps=12, width=1280, height=720)
    assert one == two


def test_too_short_has_no_sentence(cam):
    assert cam.describe_camera(None)["sentence"] == ""
    frames = _shot(cam, _texture(), [(450, 300, 1.0)])
    assert cam.describe_camera(cam.analyze_camera(frames, sample_fps=12, width=1, height=1))["reliable"] is False


def test_mask_keeps_a_large_moving_subject_out_of_the_solve(cam):
    """Counter-check of the mask: a subject covering 60 % of the frame slides 6 px per frame over a still
    background. Unmasked, the solve follows the subject (a pan); masked, it reads the still background."""
    background = _shot(cam, _texture(seed=7), [(450, 300, 1.0)])[0]
    subject = _texture(seed=11, h=216, w=600)
    a, b = background.copy(), background.copy()
    a[:, 40:270] = subject[:, 100:330]
    b[:, 46:276] = subject[:, 100:330]
    bare = cam.solve_step(a, b, None)
    mask = np.full(a.shape, 255, np.uint8)
    mask[:, 30:290] = 0
    masked = cam.solve_step(a, b, mask)
    assert abs(bare["tx"] - 6) < 1.0, bare
    assert abs(masked["tx"]) < 0.5, masked


def test_still_camera_with_sensor_noise_does_not_drift(cam):
    """96 frames (8 s at 12/s) of one still picture with fresh noise each frame. Chained frame-to-frame steps
    summed a small bias into a move; solving against a reference frame keeps a locked-off shot locked off."""
    base = _shot(cam, _texture(seed=9), [(450, 300, 1.0)])[0]
    rng = np.random.default_rng(4)
    frames = [np.clip(base + rng.normal(0, 2.0, base.shape), 0, 255) for _ in range(96)]
    solved = cam.analyze_camera(frames, sample_fps=12, width=1280, height=720)
    said = cam.describe_camera(solved)
    assert said["moves"] == [], said
    assert abs(solved["summary"]["panPixels"]) < 0.01 * 1280 and abs(solved["summary"]["tiltPixels"]) < 0.01 * 720
    assert abs(solved["summary"]["zoomRatio"] - 1) < 0.01


def test_subject_box_mask_is_open_to_the_floor(cam):
    person = [[0.5, 0.3, 1], [0.5, 0.4, 1], [0.45, 0.6, 1], [0.55, 0.7, 1]]
    mask = cam.subject_mask(200, 100, [person])
    assert mask[35, 100] == 0 and mask[99, 100] == 0      # on the subject and below it (feet, reflection)
    assert mask[5, 100] == 255 and mask[50, 5] == 255     # above the head and beside the subject
    assert cam.subject_mask(200, 100, [[[0, 0, 0]]]) is None


def test_small_zoom_drift_is_not_named(cam):
    """The live route read a locked-off shot as 1.034-1.041x; 1.05x stays under the 6 % zoom floor nothing is named."""
    frames = _shot(cam, _texture(seed=12), [(450, 300, 1.0 + 0.05 * i / 23) for i in range(24)])
    said = cam.describe_camera(cam.analyze_camera(frames, sample_fps=12, width=1280, height=720))
    assert said["moves"] == [], said
