"""Lane w45-s19 item 3 (cold review s1-s4 Medium): the segment parameter check (CUT-207) stays cancellable.

Before: render_film's check_segment_parameters probed every segment with a blocking subprocess.run (120 s timeout each)
and never looked at Stop, so a Stop during the check waited for the probe and then every remaining one. Now Stop is read
between segments and each probe runs through the cancellable probe path of resolver.count_frames (polled every 0.2 s,
killed on Stop): a Stop during a probe ends the export as ``cancelled`` within one second, and render_film hands its own
Stop to the check.
"""
from __future__ import annotations

import importlib
import sys
import time
from pathlib import Path
from unittest import mock

import pytest

from tests.backend.test_w28_fix_render_check_cancel import NAME, _fake_run, _pkg, _plan


def _modules():
    _pkg()
    return (importlib.import_module(f"{NAME}.render_film"), importlib.import_module(f"{NAME}.resolver"),
            importlib.import_module(f"{NAME}.errors"))


def test_a_stop_during_a_segment_probe_ends_within_one_second(tmp_path):
    render, resolver, errors = _modules()
    real = resolver.subprocess.Popen
    started = []

    def popen(args, **kw):  # the ffprobe stand-in hangs for 30 s
        started.append(time.monotonic())
        return real([sys.executable, "-c", "import time; time.sleep(30)"], **kw)
    stop = {"at": None}

    def should_cancel():
        if started and stop["at"] is None:
            stop["at"] = time.monotonic()
        return stop["at"] is not None
    segments = [tmp_path / f"s{i:04d}.mkv" for i in range(5)]
    with mock.patch.object(resolver.subprocess, "Popen", popen), pytest.raises(errors.ExportError) as caught:
        render.check_segment_parameters(Path("ffprobe"), segments, should_cancel=should_cancel)
    assert caught.value.code == "cancelled", caught.value
    assert time.monotonic() - stop["at"] < 1.0
    assert len(started) == 1  # no later segment was probed


def test_a_stop_between_segments_probes_nothing_more(tmp_path):
    render, resolver, errors = _modules()
    calls = []

    def probe(*args, **kw):
        calls.append(args)
        return '{"streams": [{"width": 8, "height": 8}]}'
    segments = [tmp_path / f"s{i:04d}.mkv" for i in range(4)]
    with mock.patch.object(render, "probe_output", side_effect=probe), pytest.raises(errors.ExportError) as caught:
        render.check_segment_parameters(Path("ffprobe"), segments, should_cancel=lambda: len(calls) >= 2)
    assert caught.value.code == "cancelled" and len(calls) == 2


def test_render_film_hands_its_stop_to_the_segment_check(tmp_path):
    render, _resolver, errors = _modules()
    plan = _plan()
    state = {"stop": False}
    seen = []

    def check(_ffprobe, segments, should_cancel=None):
        seen.append(should_cancel)
        state["stop"] = True
        if should_cancel is not None and should_cancel():
            raise errors.ExportError("cancelled", "The export was cancelled.")
    with mock.patch.object(render, "run_ffmpeg", side_effect=_fake_run), mock.patch.object(render, "count_frames", return_value=plan.total_frames), \
            mock.patch.object(render, "check_segment_parameters", side_effect=check), pytest.raises(errors.ExportError) as caught:
        render.render_film(plan, tmp_path / "film.mp4", ffmpeg=Path("ffmpeg"), ffprobe=Path("ffprobe"), quality="review",
                           work_dir=tmp_path / "work", progress=lambda *_a: None, should_cancel=lambda: state["stop"])
    assert caught.value.code == "cancelled" and seen and seen[0] is not None
    assert not (tmp_path / "film.mp4").exists()
