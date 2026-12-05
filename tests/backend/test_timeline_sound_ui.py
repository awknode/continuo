"""The Timeline's preview mix against the export (lane fs-a3).

Page-live TlSound renders the preview's Web Audio graph offline (OfflineAudioContext, the same
graph the monitor plays) for the cut in checks/fixtures/timeline/sound/docs.json and compares its
level at five probe windows with the levels pinned here in mix-levels.json. This test makes those
levels from the REAL export: dashboard/timeline_export render_mix writes audio/mix.wav for the
same document (the same three FLAC files), and the RMS of mix.wav in each window must equal the
pinned value. So "the preview equals the export within 1 dB" is measured against mix.wav itself.
SOUND_RECORD=1 rewrites mix-levels.json.
"""
from __future__ import annotations

import json
import math
import os
import subprocess
from fractions import Fraction
from pathlib import Path

import numpy as np
import pytest

from tests.backend.fixtures.timeline_export import support
from tests.backend.helpers import ffmpeg_path, repository_root

FFMPEG = ffmpeg_path()
FFPROBE = FFMPEG.with_name("ffprobe.exe" if FFMPEG.suffix.lower() == ".exe" else "ffprobe")
pytestmark = pytest.mark.skipif(not FFMPEG.is_file() or not FFPROBE.is_file(), reason="ffmpeg is required")
FIX = repository_root() / "checks" / "fixtures" / "timeline" / "sound"
# Probe windows: (start frame, frames) at 24 fps; bed only, voice fading in, voice + bed, bed fading out, the hit.
PROBES = [(2, 2), (13, 2), (36, 2), (64, 2), (80, 2)]


def rms_db(block: np.ndarray) -> float:
    value = float(np.sqrt(np.mean(block.astype(np.float64) ** 2)))
    return round(20 * math.log10(value), 2) if value > 0 else -120.0


def levels(mix: np.ndarray) -> list[dict]:
    out = []
    for start, frames in PROBES:
        a, b = start * 2000, (start + frames) * 2000
        out.append({"from_frame": start, "frames": frames, "rms_dbfs": rms_db(mix[a:b])})
    return out


def test_the_export_mix_has_the_pinned_levels_the_preview_is_held_to(tmp_path):
    docs = json.loads((FIX / "docs.json").read_text(encoding="utf-8"))
    pkg = support.load_package()
    resolver_module = support.submodule("resolver")
    render_mix = support.submodule("render_mix")
    take = tmp_path / "take.mp4"
    support.run(FFMPEG, "-f", "lavfi", "-i", "testsrc=s=320x176:r=24", "-frames:v", "480", "-c:v", "libx264", "-pix_fmt", "yuv420p", str(take))
    sounds = {}
    for key, ref in docs["refs"].items():
        path = FIX / f"{key}.flac"
        sounds[ref] = resolver_module.probe_sound(FFPROBE, path)
    resolver = pkg.MappingResolver({docs["take"]: resolver_module.probe_source(FFPROBE, take)}, {}, sounds=sounds)
    plan = pkg.build_plan({"state": docs["mix"]}, resolver)
    assert plan.total_frames == 96 and len(plan.sounds) == 3
    result = render_mix.render_mix(plan, tmp_path / "audio", ffmpeg=FFMPEG)
    raw = subprocess.run([str(FFMPEG), "-v", "error", "-i", str(result.files["mix"]), "-f", "f32le", "-acodec", "pcm_f32le", "-"],
                         capture_output=True, check=True).stdout
    mix = np.frombuffer(raw, "<f4").reshape(-1, 2)
    assert len(mix) == 96 * 2000
    got = {"note": "RMS dBFS of the export's audio/mix.wav (render_mix) for docs.json mix, by tests/backend/test_timeline_sound_ui.py.",
           "sample_rate": 48000, "fps": 24, "probes": levels(mix)}
    pinned = FIX / "mix-levels.json"
    if os.environ.get("SOUND_RECORD") == "1":
        pinned.write_text(json.dumps(got, indent=1) + "\n", encoding="utf-8", newline="\n")
    want = json.loads(pinned.read_text(encoding="utf-8"))
    assert [p["rms_dbfs"] for p in got["probes"]] == pytest.approx([p["rms_dbfs"] for p in want["probes"]], abs=0.05)
    # Every window is audible and the five differ (fade, gain and track gain are all in play).
    assert all(p["rms_dbfs"] > -50 for p in got["probes"]) and len({round(p["rms_dbfs"]) for p in got["probes"]}) >= 4


def test_the_pinned_sound_op_lists_replay_to_the_documents_the_page_wrote():
    """P12: every op list TlSound pins (checks/fixtures/timeline/sound-ops/*.json) applied by the backend
    algebra (the agent's continuo_timeline_apply runs it) gives the document the page's fake route stored."""
    from tests.backend.helpers import load_repository_plugin_api
    api = load_repository_plugin_api()
    module = api._timeline_module("ops")
    pins = sorted((repository_root() / "checks" / "fixtures" / "timeline" / "sound-ops").glob("*.json"))
    assert len(pins) >= 8, [p.name for p in pins]
    for pin in pins:
        data = json.loads(pin.read_text(encoding="utf-8"))
        after, _results = module.apply_ops(data["before_state"], data["ops"])
        assert json.dumps(after, sort_keys=True) == json.dumps(data["after"], sort_keys=True), pin.name
