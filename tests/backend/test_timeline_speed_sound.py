"""Sound of a retimed clip (lane w6-tempo, item 3, owner decision d), measured on the written film.

One speed of 50 .. 200 % forward keeps the clip's own sound, pitch-corrected (ffmpeg atempo): a
1 kHz take at 50 % and at 200 % still measures 1 kHz (zero crossings), lasts exactly the clip's
record length to the sample, and has no click at its seams (largest sample-to-sample step stays
under a sine's own). A ramp keeps the sound off (the film is silent there).
"""
from __future__ import annotations

import json
import subprocess
from fractions import Fraction

import numpy as np
import pytest

from tests.backend.fixtures.timeline_export import support
from tests.backend.helpers import ffmpeg_path

FFMPEG = ffmpeg_path()
FFPROBE = FFMPEG.with_name("ffprobe.exe" if FFMPEG.suffix.lower() == ".exe" else "ffprobe")
pytestmark = pytest.mark.skipif(not FFMPEG.is_file() or not FFPROBE.is_file(), reason="ffmpeg is required")
W, H, SR = 320, 192, 48000


def _take(path, seconds=10):
    support.run(FFMPEG, "-f", "lavfi", "-i", f"testsrc2=s={W}x{H}:r=24", "-f", "lavfi", "-i", f"sine=frequency=1000:sample_rate={SR}",
                "-frames:v", str(24 * seconds), "-t", str(seconds), "-c:v", "libx264", "-preset", "ultrafast", "-qp", "0",
                "-pix_fmt", "yuv420p", "-c:a", "pcm_s16le", "-shortest", str(path))


def _doc(clips):
    items = []
    for ident, source_in, duration, retime, audio in clips:
        item = {"id": ident, "type": "clip", "duration_frames": duration, "source": {"kind": "take", "ref": "tone"},
                "source_in_frame": source_in, "source_rate": {"num": 24, "den": 1},
                "media_info": {"frames": 240, "width": W, "height": H, "has_audio": True},
                "audio": audio, "enabled": True, "label": ident, "note": "", "anchors": {"in": None, "out": None}}
        if retime:
            item["retime"] = retime
        items.append(item)
    tl = {"id": "tl_01", "name": "Sound", "rate": {"num": 24, "den": 1}, "format": {"width": W, "height": H, "fit": "fit"},
          "start_tc_frame": 86400,
          "tracks": [{"id": "V1", "kind": "video", "role": "storyline", "enabled": True, "locked": False, "items": items},
                     {"id": "V2", "kind": "video", "role": "overlay", "enabled": True, "locked": False, "items": []},
                     {"id": "M1", "kind": "music", "enabled": True, "locked": False, "music": None}],
          "transitions": [], "markers": []}
    return {"schema": "studio.timeline/1.1", "project_id": "prj_" + "0" * 31 + "1", "revision": 1,
            "updated_at": "2026-10-23T12:00:00Z", "state": {"active": "tl_01", "timelines": [tl], "slots": []}}


def _pcm(path):
    out = subprocess.run([str(FFMPEG), "-v", "error", "-i", str(path), "-map", "0:a:0", "-f", "f32le", "-ac", "1", "-ar", str(SR), "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(out, np.float32)


def _freq(x):
    signs = np.signbit(x)
    crossings = np.count_nonzero(signs[1:] != signs[:-1])
    return crossings / 2 / (len(x) / SR)


@pytest.fixture(scope="module")
def env(tmp_path_factory):
    pkg = support.load_package()
    root = tmp_path_factory.mktemp("tempo-sound")
    tone = root / "tone.mov"
    _take(tone)
    resolver = pkg.MappingResolver({"tone": support.submodule("resolver").probe_source(FFPROBE, tone)})
    return {"pkg": pkg, "root": root, "resolver": resolver}


SLOW = {"speed": {"num": 1, "den": 2}, "reverse": False, "sampling": "nearest"}
FAST = {"speed": {"num": 2, "den": 1}, "reverse": False, "sampling": "nearest"}
RAMP = {"speed": {"num": 1, "den": 1}, "reverse": False, "sampling": "nearest",
        "curve": [{"frame": 0, "percent": 100, "ease": "linear"}, {"frame": 12, "percent": 50, "ease": "linear"}]}


def test_constant_speed_keeps_pitch_corrected_sound_exact_to_the_sample(env):
    # gap-free cut: plain 24 f | 50 % 48 f | 200 % 24 f | ramp (sound off)
    doc = _doc([("a", 0, 24, None, "on"), ("slow", 24, 48, SLOW, "on"), ("fast", 60, 24, FAST, "on"), ("ramp", 120, 30, RAMP, "off")])
    plan = env["pkg"].build_plan(doc, env["resolver"])
    assert [c.audio for c in plan.storyline] == [True, True, True, False]
    # A film master carries PCM: the sound's length is read back exactly (AAC would add priming samples).
    result = support.submodule("export_package").export_package(plan, env["root"] / "out", "film", ffmpeg=FFMPEG, ffprobe=FFPROBE,
                                                                quality="prores_422hq")
    film = result.folder / result.manifest["files"]["film"]["name"]
    pcm = _pcm(film)
    total = plan.total_frames * SR // 24
    probe = json.loads(subprocess.run([str(FFPROBE), "-v", "error", "-select_streams", "a:0", "-count_packets", "-show_entries",
                                       "stream=duration_ts,sample_rate", "-of", "json", str(film)], capture_output=True, text=True).stdout)
    assert len(pcm) == total == int(probe["streams"][0]["duration_ts"]), (len(pcm), total, probe)
    spans = {"a": (0, 24), "slow": (24, 72), "fast": (72, 96), "ramp": (96, 96 + plan.storyline[3].duration)}
    for name in ("a", "slow", "fast"):
        lo, hi = (f * SR // 24 for f in spans[name])
        body = pcm[lo + 2400:hi - 2400]
        assert abs(_freq(body) - 1000) < 15, (name, _freq(body))  # pitch kept: still 1 kHz
        assert float(np.sqrt(np.mean(body ** 2))) > 0.06, name  # sound is there (ffmpeg sine: amplitude 1/8, rms 0.088)
    lo, hi = (f * SR // 24 for f in spans["ramp"])
    assert float(np.max(np.abs(pcm[lo + 2400:hi - 600]))) < 1e-3  # the ramp is silent
    # No click at the seams between the clips: the largest step stays a sine's (2 pi f / SR * amplitude).
    steps = np.abs(np.diff(pcm[: spans["fast"][1] * SR // 24]))
    sine_step = 2 * np.pi * 1000 / SR * float(np.max(np.abs(pcm[2400:24000])))
    seams = [f * SR // 24 for f in (24, 72)]
    for seam in seams:
        window = steps[seam - 480:seam + 480]
        assert float(np.max(window)) < 1.6 * sine_step, (seam, float(np.max(window)), sine_step)
    print("MEASURED", len(pcm), total, probe["streams"][0]["duration_ts"], {n: round(_freq(pcm[(spans[n][0] * SR // 24) + 2400:(spans[n][1] * SR // 24) - 2400]), 1) for n in ("a", "slow", "fast")}, [round(float(np.max(steps[s - 480:s + 480])), 4) for s in seams], round(sine_step, 4))
    del probe


def test_the_mix_chain_cuts_a_retimed_sound_to_the_sample(tmp_path):
    """render_mix with sound tracks: a 50 % clip's sound fills exactly its record samples (mix.wav)."""
    rm = support.submodule("render_mix")
    assert rm.source_samples(48000, Fraction(1, 2)) == 24000
    assert rm.tempo_chain(Fraction(1), 10) == ""
    chain = rm.tempo_chain(Fraction(1, 2), 96000)
    assert "atempo=0.5" in chain and "apad=whole_len=96000" in chain and "atrim=end_sample=96000" in chain
    tone = tmp_path / "t.wav"
    support.run(FFMPEG, "-f", "lavfi", "-i", f"sine=frequency=1000:sample_rate={SR}", "-t", "4", str(tone))
    out = tmp_path / "o.wav"
    graph = f"[0:a:0]atrim=start_sample=0:end_sample={rm.source_samples(96000, Fraction(1, 2))},asetpts=N/SR/TB{chain}[o]"
    support.run(FFMPEG, "-i", str(tone), "-filter_complex", graph, "-map", "[o]", "-c:a", "pcm_f32le", str(out))
    x = _pcm(out)
    assert len(x) == 96000 and abs(_freq(x[2400:-2400]) - 1000) < 15
