"""Lane w39-env item 3: the minimal child environment, proven with real children.

1. A real child process started through the helper prints its environment: none of the planted provider keys, Hermes
   variables or tokens arrive; PATH and the temp folder do.  The same child started WITHOUT the helper sees them all
   (the proof bites).
2. Product code paths, with a stand-in tool that records the environment it was started with: the export resolver
   (ffprobe), the supervised ffmpeg run of the export (Popen), the voice clip cut (ffmpeg), the H3 media probe and the
   route namespace's media probe.  No planted name arrives at the tool.
3. Real ffmpeg and real ffprobe through product code paths still work with the minimal environment, and the tool the
   product's own lookup resolved (FFMPEG_PATH) is passed as the program, never inherited as a variable.

The variables are planted in this test process only; no .env file or credential store is read.  No test here talks
to ComfyUI.
"""
from __future__ import annotations

import importlib.util
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

import pytest

from tests.backend.fixtures.timeline_export import support
from tests.backend.helpers import ffmpeg_path, load_repository_plugin_api

ROOT = Path(__file__).resolve().parents[2]
DASH = ROOT / "backend" / "film-suite" / "dashboard"
FFMPEG = ffmpeg_path()
FFPROBE = FFMPEG.with_name("ffprobe.exe" if FFMPEG.suffix.lower() == ".exe" else "ffprobe")
needs_ffmpeg = pytest.mark.skipif(not FFMPEG.is_file() or not FFPROBE.is_file(), reason="ffmpeg is required")
PLANTED = {
    "OPENAI_API_KEY": "sk-w39-planted-openai", "ANTHROPIC_API_KEY": "sk-w39-planted-anthropic",
    "HERMES_SESSION_TOKEN": "w39-planted-session", "FOO_TOKEN": "w39-planted-foo", "GMI_API_KEY": "w39-planted-gmi",
    "HTTPS_PROXY": "http://w39user:w39pw@proxy.invalid:8080", "HERMES_W39_PLANTED": "w39-planted-hermes",
    "W39_UNLISTED_SETTING": "w39-planted-unlisted",
}
DUMP = "import json, os, sys, tempfile; json.dump({'env': dict(os.environ), 'temp': tempfile.gettempdir()}, sys.stdout)"


def _load(rel: str):
    spec = importlib.util.spec_from_file_location("w39_env_real_" + re.sub(r"\W", "_", rel), DASH / rel)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def planted(monkeypatch):
    for name, value in PLANTED.items():
        monkeypatch.setenv(name, value)
    return PLANTED


def _arrived(env: dict[str, str]) -> list[str]:
    names = {name.upper() for name in env}
    text = "\n".join(env.values())
    return sorted({name for name in PLANTED if name.upper() in names} | {name for name, value in PLANTED.items() if value in text})


def _child(env) -> dict:
    done = subprocess.run([sys.executable, "-I", "-c", DUMP], capture_output=True, text=True, encoding="utf-8", timeout=60,
                          check=True, **({} if env is None else {"env": env}))
    return json.loads(done.stdout)


# --- 1. a real child ------------------------------------------------------------------------------------------------------

def test_a_real_child_started_through_the_helper_sees_no_planted_variable(planted):
    helper = _load("engine_process/__init__.py")
    seen = _child(helper.child_env())
    assert _arrived(seen["env"]) == []
    upper = {name.upper(): value for name, value in seen["env"].items()}
    assert upper["PATH"] == os.environ["PATH"]
    assert os.path.normcase(seen["temp"]) == os.path.normcase(tempfile.gettempdir())
    assert not [name for name in upper if name.startswith("HERMES_") or name.endswith(("_API_KEY", "_TOKEN", "_SECRET"))]


def test_a_real_engine_child_sees_no_planted_variable_either(planted):
    helper = _load("engine_process/__init__.py")
    seen = _child(helper.engine_env({"HF_HUB_OFFLINE": "1"}))
    assert _arrived(seen["env"]) == []
    assert seen["env"]["HF_HUB_OFFLINE"] == "1"
    assert os.path.normcase(seen["temp"]) == os.path.normcase(tempfile.gettempdir())


def test_a_real_engine_child_can_name_its_user_for_torchs_cache_folder(planted):
    """w39-rcfix item 1: torch calls getpass.getuser() at import time to name its compile cache; without the login name
    in the environment it imports the POSIX-only `pwd` on Windows and the song engine's words task failed."""
    helper = _load("engine_process/__init__.py")
    code = "import getpass, json, sys; json.dump({'user': getpass.getuser()}, sys.stdout)"
    done = subprocess.run([sys.executable, "-I", "-c", code], capture_output=True, text=True, encoding="utf-8", timeout=60,
                          env=helper.engine_env({"HF_HUB_OFFLINE": "1"}))
    assert done.returncode == 0, done.stderr[-400:]
    assert json.loads(done.stdout)["user"] == __import__("getpass").getuser()


def test_the_same_child_without_the_helper_sees_every_planted_variable(planted):
    """The control: this is what every ffmpeg / ffprobe / engine child saw before lane w39-env."""
    assert _arrived(_child(None)["env"]) == sorted(PLANTED)


# --- 2. product call sites, with a tool that records its environment ---------------------------------------------------

@pytest.fixture
def recorder(tmp_path):
    """A stand-in program: writes the environment it was started with next to itself, prints ``{}``, exits 0."""
    folder = tmp_path / "recording-tool"
    folder.mkdir()
    if os.name == "nt":
        tool = folder / "ffprobe.cmd"
        tool.write_text('@echo off\r\nset > "%~dp0env.txt"\r\necho {}\r\n', encoding="ascii")
    else:
        tool = folder / "ffprobe"
        tool.write_text('#!/bin/sh\nenv > "$(dirname "$0")/env.txt"\necho "{}"\n', encoding="ascii")
        tool.chmod(0o755)

    def read() -> dict[str, str]:
        record = folder / "env.txt"
        assert record.is_file(), "the product code did not start the tool"
        lines = record.read_text(encoding="utf-8", errors="replace").splitlines()
        record.unlink()
        return dict(line.split("=", 1) for line in lines if "=" in line and not line.startswith("="))

    return tool, read


def test_the_recording_tool_sees_planted_variables_when_started_plainly(planted, recorder):
    tool, read = recorder
    subprocess.run([str(tool)], capture_output=True, timeout=60, check=True)
    assert _arrived(read()) == sorted(PLANTED)


def test_export_resolver_starts_ffprobe_with_the_minimal_environment(planted, recorder, tmp_path):
    tool, read = recorder
    resolver = support.submodule("resolver")
    assert resolver._ffprobe_json(tool, tmp_path / "clip.mp4") == {}
    env = read()
    assert _arrived(env) == [] and {name.upper() for name in env} >= {"PATH"}


def test_export_ffmpeg_supervisor_starts_ffmpeg_with_the_minimal_environment(planted, recorder):
    tool, read = recorder
    support.submodule("ffmpeg_run").run_ffmpeg([str(tool), "-version"], timeout=60)
    assert _arrived(read()) == []


def test_voice_clip_cut_starts_ffmpeg_with_the_minimal_environment(planted, recorder, tmp_path):
    tool, read = recorder
    voice = _load("voice/runner.py")
    with pytest.raises(voice.VoiceRunError):  # the stand-in writes no clip
        voice.cut_clip(tmp_path / "voice.wav", 0.0, 1.0, tool, tmp_path / "scratch")
    assert _arrived(read()) == []


def test_h3_media_starts_ffmpeg_with_the_minimal_environment(planted, recorder, tmp_path):
    tool, read = recorder
    media = _load("generation/h3_media.py")
    sound = tmp_path / "sound.wav"
    sound.write_bytes(b"not a sound")
    with pytest.raises(media.H3MediaError):  # the stand-in writes no file
        media.prefit_audio(sound, 0.0, 1.0, ffmpeg=tool, scratch=tmp_path / "scratch")
    assert _arrived(read()) == []


def test_route_namespace_starts_its_tools_with_the_minimal_environment(planted, recorder):
    tool, read = recorder
    api = load_repository_plugin_api()
    done = api._run([str(tool)])
    assert done.returncode == 0
    assert _arrived(read()) == []
    assert _arrived(api._child_env()) == [] and _arrived(api._child_env(desktop=True)) == []


# --- 3. real ffmpeg and ffprobe through product code ----------------------------------------------------------------------

@needs_ffmpeg
def test_real_ffmpeg_and_ffprobe_still_work_through_the_export_code(planted, tmp_path):
    """Supervised ffmpeg (Popen) makes a 1 s tone; ffprobe + ffmpeg (probe_sound) read it back; ffprobe counts frames."""
    ffmpeg_run, resolver = support.submodule("ffmpeg_run"), support.submodule("resolver")
    tone = tmp_path / "tone.wav"
    ffmpeg_run.run_ffmpeg([str(FFMPEG), "-y", "-f", "lavfi", "-i", "sine=f=440:sample_rate=48000:d=1", "-ac", "2",
                           "-c:a", "pcm_s16le", str(tone)], timeout=120)
    sound = resolver.probe_sound(FFPROBE, tone)
    assert (sound.sample_rate, sound.channels, sound.samples) == (48000, 2, 48000)
    clip = tmp_path / "clip.mp4"
    ffmpeg_run.run_ffmpeg([str(FFMPEG), "-y", "-f", "lavfi", "-i", "testsrc2=s=64x64:r=25:d=1", "-c:v", "libx264",
                           "-pix_fmt", "yuv420p", str(clip)], timeout=120)
    source = resolver.probe_source(FFPROBE, clip)
    assert (source.frames, source.width, source.height) == (25, 64, 64)
    assert resolver.count_frames(FFPROBE, clip, should_cancel=lambda: False) == 25  # the Popen branch


@needs_ffmpeg
def test_real_ffmpeg_cuts_a_voice_clip_through_the_voice_runner(planted, tmp_path):
    voice = _load("voice/runner.py")
    source = tmp_path / "voice.wav"
    subprocess.run([str(FFMPEG), "-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i",
                    "sine=f=330:sample_rate=48000:d=2", str(source)], check=True, timeout=120)
    wav = voice.cut_clip(source, 0.5, 1.5, FFMPEG, tmp_path / "scratch")
    assert wav[:4] == b"RIFF" and abs(len(wav) - (44 + 48000 * 2)) <= 200  # 1 s, mono, 16 bit


@needs_ffmpeg
def test_the_resolved_tool_is_passed_as_the_program_not_inherited(planted, monkeypatch, tmp_path):
    """FFMPEG_PATH is set by the runner: the product lookup resolves it in the backend, the child gets no such variable."""
    monkeypatch.setenv("FFMPEG_PATH", str(FFMPEG))
    monkeypatch.delenv("FLUX3_FFMPEG", raising=False)
    monkeypatch.delenv("FLUX3_FFPROBE", raising=False)
    locate = _load("generation/ffmpeg_locate.py").locate
    ffmpeg, ffprobe = Path(locate("ffmpeg")), Path(locate("ffprobe"))
    assert ffmpeg == FFMPEG and ffprobe == FFPROBE
    helper = _load("engine_process/__init__.py")
    assert "FFMPEG_PATH" not in {name.upper() for name in helper.child_env()}
    api = load_repository_plugin_api()
    assert api._tool_runs(ffmpeg) and api._tool_runs(ffprobe)  # routes/projects/sample_1.py: "<tool> -version"
    assert support.submodule("ffmpeg_run").ffmpeg_version(ffmpeg)
