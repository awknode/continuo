"""w32-rel item 2 (CUT-187, independent review R4): ffmpeg's Stop and timeout work while ffmpeg prints nothing.

The old runner checked cancel and the deadline only inside ``for line in proc.stdout``: a stalled ffmpeg (a dead network
drive, a hung filter) blocked the render queue for good. Reference: Media Encoder / Resolve keep Stop live whatever the
encoder prints; a supervisor watches the process, not its output. These tests start a REAL child process (Python that
prints nothing) in place of ffmpeg, so pipes, kill and reap are the operating system's.
"""
from __future__ import annotations

import importlib
import importlib.util
import subprocess
import sys
import threading
import time

import pytest

from tests.backend.helpers import repository_root

PKG_DIR = repository_root() / "backend" / "film-suite" / "dashboard" / "timeline_export"
NAME = "w32_rel_tlx"


def _mod():
    if NAME not in sys.modules:
        spec = importlib.util.spec_from_file_location(NAME, PKG_DIR / "__init__.py", submodule_search_locations=[str(PKG_DIR)])
        pkg = importlib.util.module_from_spec(spec)
        sys.modules[NAME] = pkg
        spec.loader.exec_module(pkg)
    return importlib.import_module(f"{NAME}.ffmpeg_run")


@pytest.fixture
def child(monkeypatch):
    """Replace ffmpeg by a real silent child; answers the list of started processes."""
    mod = _mod()
    started: list[subprocess.Popen] = []
    real = subprocess.Popen

    def use(script: str):
        def popen(_args, **kwargs):
            proc = real([sys.executable, "-c", script], **kwargs)
            started.append(proc)
            return proc
        monkeypatch.setattr(mod.subprocess, "Popen", popen)
    yield mod, use, started
    for proc in started:
        if proc.poll() is None:
            proc.kill()
            proc.wait(5)


SILENT = "import time; time.sleep(60)"
# Closes its output (EOF) but keeps running: the old runner then waited without a limit.
SILENT_EOF_RUNNING = "import os, time\ntry:\n    os.close(1)\nexcept OSError:\n    pass\ntime.sleep(60)"


def _run(mod, **kwargs):
    box: dict = {}

    def target():
        try:
            mod.run_ffmpeg(["ffmpeg"], **kwargs)
            box["ok"] = True
        except BaseException as exc:  # noqa: BLE001 - recorded for the assertion
            box["error"] = exc
    worker = threading.Thread(target=target, daemon=True)
    started = time.monotonic()
    worker.start()
    return worker, box, started


@pytest.mark.parametrize("script", [SILENT, SILENT_EOF_RUNNING])
def test_stop_ends_a_silent_ffmpeg_within_two_seconds(child, script):
    mod, use, started = child
    use(script)
    stop = threading.Event()
    worker, box, t0 = _run(mod, should_cancel=stop.is_set, timeout=600)
    time.sleep(0.3)
    stop.set()
    worker.join(2.0)
    assert not worker.is_alive(), "Stop did not end the run within 2 s while ffmpeg printed nothing"
    assert isinstance(box.get("error"), mod.Cancelled), box
    assert started and started[0].poll() is not None, "the child was not killed and reaped"


@pytest.mark.parametrize("script", [SILENT, SILENT_EOF_RUNNING])
def test_timeout_ends_a_silent_ffmpeg(child, script):
    mod, use, started = child
    use(script)
    worker, box, t0 = _run(mod, timeout=0.5)
    worker.join(3.0)
    assert not worker.is_alive(), "the timeout did not fire while ffmpeg printed nothing"
    error = box.get("error")
    assert isinstance(error, mod.ExportError) and error.code == "ffmpeg_timeout", box
    assert started[0].poll() is not None


def test_silent_eof_with_a_non_zero_exit_is_an_error(child):
    mod, use, _started = child
    use("import sys; sys.exit(3)")
    worker, box, _t0 = _run(mod, timeout=30)
    worker.join(10)
    error = box.get("error")
    assert isinstance(error, mod.ExportError) and error.code == "ffmpeg_failed", box


def test_a_stop_during_a_silent_run_that_then_exits_cleanly_is_still_a_stop(child):
    mod, use, _started = child
    use("import time; time.sleep(0.6)")
    worker, box, _t0 = _run(mod, should_cancel=lambda: True, timeout=30)
    worker.join(5)
    assert isinstance(box.get("error"), mod.Cancelled), box


def test_progress_lines_still_reach_on_frame_and_a_clean_exit_is_success(child):
    mod, use, _started = child
    use("import sys, time\nfor n in (1, 12, 24):\n    print(f'frame={n}', flush=True); time.sleep(0.05)\nprint('progress=end', flush=True)")
    frames: list[int] = []
    worker, box, _t0 = _run(mod, on_frame=frames.append, timeout=30)
    worker.join(10)
    assert box.get("ok") is True, box
    assert frames == [1, 12, 24]
