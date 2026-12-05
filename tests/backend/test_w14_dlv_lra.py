"""w14-dlv item 4 (CUT-069): loudness range (LRA) is a delivery setting, measured and shown.

Reference: EBU R128 / EBU Tech 3342 (LRA), EBU Tech 3341 case 1 (1 kHz sine, stereo, 48 kHz, -23 dBFS
per channel reads -23.0 LUFS +-0.1), ffmpeg loudnorm (LRA target; dynamic mode when the source's range
exceeds it), Resolve Fairlight's loudness panel (Integrated, True Peak, Loudness Range side by side).
Default 11 LU for -14 LUFS web delivery; ``lra_lu: null`` (Off) keeps the old 50 LU (the mix's own range).
The fixtures are generated here with ffmpeg; nothing is read from a scratch folder.
"""
from __future__ import annotations

from pathlib import Path

import pytest

from tests.backend.fixtures.timeline_export import support
from tests.backend.helpers import ffmpeg_path

FFMPEG = ffmpeg_path()
FFPROBE = FFMPEG.with_name("ffprobe.exe" if FFMPEG.suffix.lower() == ".exe" else "ffprobe")
assert FFMPEG.is_file() and FFPROBE.is_file(), "ffmpeg and ffprobe are required (fail closed, never skipped)"
AMP_23 = 10 ** (-23 / 20)  # -23 dBFS sine peak


@pytest.fixture(scope="module")
def env(tmp_path_factory):
    root = tmp_path_factory.mktemp("w14lra")
    case1 = root / "tech3341-case1.wav"
    support.run(FFMPEG, "-f", "lavfi", "-i", f"aevalsrc={AMP_23:.10f}*sin(2*PI*1000*t)|{AMP_23:.10f}*sin(2*PI*1000*t):s=48000:d=20",
                "-c:a", "pcm_s24le", str(case1))
    # A wide-range film: a 440 Hz tone falling 22 dB over 32 s (inside the -20 LU relative gate; LRA > 15 LU).
    wide = root / "wide.mp4"
    expr = "0.5*pow(10\\,-22*t/32/20)*sin(2*PI*440*t)"
    support.run(FFMPEG, "-f", "lavfi", "-i", "color=black:s=320x180:r=24", "-f", "lavfi", "-i", f"aevalsrc={expr}|{expr}:s=48000:d=32",
                "-t", "32", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "256k", "-shortest", str(wide))
    return {"root": root, "case1": case1, "wide": wide, "mix": support.submodule("render_mix"), "render": support.submodule("render_film")}


def test_tech_3341_case_1_reads_minus_23_lufs(env):
    measured = env["mix"].measure(FFMPEG, env["case1"])
    print("case 1", measured)
    assert abs(measured["integrated_lufs"] + 23.0) <= 0.1


def test_the_wide_fixture_really_is_wide(env):
    measured = env["mix"].measure(FFMPEG, env["wide"])
    print("wide before", measured)
    assert measured["lra_lu"] > 15


@pytest.mark.parametrize("lra", [11.0, 7.0])
def test_normalising_limits_the_range_to_the_setting(env, lra):
    out = env["root"] / f"wide-{lra:g}.mp4"
    samples = 32 * 48000
    done = env["mix"].normalise_file(FFMPEG, env["wide"], out, target_lufs=-14.0, ceiling_dbtp=-1.0, lra_lu=lra,
                                     audio_args=["-c:a", "aac", "-b:a", "256k"], total_samples=samples)
    after = env["mix"].measure(FFMPEG, out)
    print(f"LRA setting {lra:g}:", done["before"], "->", after)
    assert done["written"] and after["lra_lu"] <= lra + 1.0
    assert abs(after["integrated_lufs"] + 14.0) <= 1.0


def test_off_keeps_the_mix_range(env):
    out = env["root"] / "wide-off.mp4"
    env["mix"].normalise_file(FFMPEG, env["wide"], out, target_lufs=-14.0, ceiling_dbtp=-1.0, lra_lu=None,
                              audio_args=["-c:a", "aac", "-b:a", "256k"], total_samples=32 * 48000)
    after = env["mix"].measure(FFMPEG, out)
    assert after["lra_lu"] > 15, after


def test_delivery_takes_lra_with_default_11_and_off():
    delivery = support.submodule("render_film")._delivery
    assert delivery({"target_lufs": -14, "ceiling_dbtp": -1}) == (-14.0, -1.0, 11.0)
    assert delivery({"target_lufs": -14, "ceiling_dbtp": -1, "lra_lu": 7}) == (-14.0, -1.0, 7.0)
    assert delivery({"target_lufs": -14, "ceiling_dbtp": -1, "lra_lu": None}) == (-14.0, -1.0, None)
    with pytest.raises(Exception) as caught:
        delivery({"target_lufs": -14, "ceiling_dbtp": -1, "lra_lu": 40})
    assert getattr(caught.value, "code", "") == "invalid_request"
    mix = support.submodule("render_mix")
    assert ":LRA=11:" in mix.loudnorm_filter({"input_i": "-20", "input_tp": "-3", "input_lra": "20", "input_thresh": "-30", "target_offset": "0"}, -14, -1.5, 11.0)
    assert ":LRA=50:" in mix.loudnorm_filter({"input_i": "-20", "input_tp": "-3", "input_lra": "20", "input_thresh": "-30", "target_offset": "0"}, -14, -1.5, None)


def test_route_model_accepts_lra_with_the_same_bounds():
    text = (Path(__file__).resolve().parents[2] / "backend" / "film-suite" / "dashboard" / "routes" / "projects" / "timeline_export_1.py").read_text(encoding="utf-8")
    assert "lra_lu: float | None = Field(default=11.0, ge=1, le=20)" in text
