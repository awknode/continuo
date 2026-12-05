"""w28-fix item 0 (CUT-182): after ffmpeg, render_film counts the written film's frames (``ffprobe -count_frames`` over
the whole file, ~60 s for 7200 frames at 98 %). That pass reports the stage ``checking`` (Deliver reads "Checking
frames"), and a Stop during it ends the job as cancelled (nothing kept) instead of being ignored until the count ends.
Reference: Media Encoder / Resolve keep Stop live through their post-encode verify. No media is read: run_ffmpeg is
replaced by a recorder (as tests/backend/fixtures/timeline_export/golden_no_sound.py does) and the count is faked.
"""
from __future__ import annotations

import importlib
import importlib.util
import json
import sys
from fractions import Fraction
from pathlib import Path
from unittest import mock

import pytest

from tests.backend.helpers import repository_root

ROOT = repository_root()
PKG_DIR = ROOT / "backend" / "film-suite" / "dashboard" / "timeline_export"
NAME = "w28_fix_tlx"


def _pkg():
    if NAME not in sys.modules:
        spec = importlib.util.spec_from_file_location(NAME, PKG_DIR / "__init__.py", submodule_search_locations=[str(PKG_DIR)])
        pkg = importlib.util.module_from_spec(spec)
        sys.modules[NAME] = pkg
        spec.loader.exec_module(pkg)
    return sys.modules[NAME]


def _plan():
    pkg = _pkg()
    resolver = importlib.import_module(f"{NAME}.resolver")
    media = Path("C:/w28/media")
    document = json.loads((ROOT / "tests/backend/fixtures/timeline_export/cut-mixed.json").read_text(encoding="utf-8").replace("MUSIC_SHA", "a" * 64))
    infos = {
        "take_a24": resolver.SourceInfo(media / "take a24.mp4", 100, Fraction(24), 1280, 704, True),
        "take_b48": resolver.SourceInfo(media / "take_b48.mp4", 120, Fraction(48), 1280, 704, True),
        "media_c24": resolver.SourceInfo(media / "overlay_c24.mp4", 30, Fraction(24), 480, 480, False),
        "pic_43": resolver.SourceInfo(media / "still_4x3.png", None, None, 960, 720, False),
    }
    music = {"a" * 64: resolver.MusicInfo(media / "music.wav", Fraction(6), 48000, 2)}
    return pkg.build_plan(document, pkg.MappingResolver(infos, music))


def _fake_run(args, on_frame=None, should_cancel=None, what=""):
    if on_frame is not None and "-frames:v" in args:
        on_frame(int(args[args.index("-frames:v") + 1]))
    Path(args[-1]).parent.mkdir(parents=True, exist_ok=True)
    Path(args[-1]).write_bytes(b"")


def _render(tmp_path, *, cancel_in_check: bool):
    _pkg()
    render = importlib.import_module(f"{NAME}.render_film")
    errors = importlib.import_module(f"{NAME}.errors")
    plan = _plan()
    stages: list[str] = []
    state = {"checking": False, "stop": False}

    def progress(_fraction, stage):
        stages.append(stage)

    def count(_ffprobe, path, should_cancel=None):
        # The film's own count (the temp .film. file) is the long pass; a stop arrives while it runs.
        if Path(path).name.startswith(".film."):
            state["checking"] = stages[-1:] == ["checking"]
            if cancel_in_check:
                state["stop"] = True
                if should_cancel is not None and should_cancel():  # the real count kills ffprobe here
                    raise errors.ExportError("cancelled", "The export was cancelled.")
        return plan.total_frames

    # The recorder writes empty segments; the w45 segment parameter check (its own test: test_w45_burn_mixed_cut) is
    # recorded instead of probing them.
    with mock.patch.object(render, "run_ffmpeg", side_effect=_fake_run), mock.patch.object(render, "count_frames", side_effect=count), \
            mock.patch.object(render, "check_segment_parameters", return_value=None):
        render.render_film(plan, tmp_path / "film.mp4", ffmpeg=Path("ffmpeg"), ffprobe=Path("ffprobe"), quality="review",
                           work_dir=tmp_path / "work", progress=progress, should_cancel=lambda: state["stop"])
    return stages, state


def test_the_frame_check_reports_its_own_stage(tmp_path):
    stages, state = _render(tmp_path, cancel_in_check=False)
    assert state["checking"], stages  # the stage while the whole film is counted
    assert "checking" in stages and stages[-1] == "done", stages


def test_a_stop_during_the_frame_check_cancels(tmp_path):
    errors = importlib.import_module(f"{_pkg().__name__}.errors")
    with pytest.raises(errors.ExportError) as caught:
        _render(tmp_path, cancel_in_check=True)
    assert caught.value.code == "cancelled"
    assert not (tmp_path / "film.mp4").exists()  # nothing kept


def test_count_frames_is_killed_on_stop(tmp_path):
    """The real count: a long ffprobe (a Python stand-in that sleeps) ends at once on Stop with cancelled."""
    import time

    _pkg()
    resolver = importlib.import_module(f"{NAME}.resolver")
    errors = importlib.import_module(f"{NAME}.errors")
    # ffprobe stand-in: the interpreter, whose argv is replaced by a sleeping script.
    real = resolver.subprocess.Popen

    def popen(args, **kw):
        return real([sys.executable, "-c", "import time; time.sleep(30)"], **kw)
    asked = time.monotonic()
    with mock.patch.object(resolver.subprocess, "Popen", popen), pytest.raises(errors.ExportError) as caught:
        resolver.count_frames(Path("ffprobe"), tmp_path / "film.mp4", lambda: time.monotonic() - asked > 0.5)
    assert caught.value.code == "cancelled" and time.monotonic() - asked < 10
