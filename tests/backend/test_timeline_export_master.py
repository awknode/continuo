"""Film masters and delivery loudness (lane w2-cutdel items 2 + 3), real ffmpeg exports.

Fixture: the cut-mixed cut (92 frames at 24 fps = 3.8333 s: 24 / 48 fps takes, a gap, a still, a V2
overlay, the song lane and c_a1's own sound) and the same cut with sound tracks A1-A3.

* quality prores_422hq / prores_4444 / dnxhr_hqx writes <name>.mov: ffprobe reads prores HQ / 4444 and
  dnxhd DNXHR HQX, PCM s24le 48 kHz stereo, 92 decoded frames, video and audio duration 92/24 s and
  exactly 184000 samples; the manifest and the job result carry that read-back. verify_master fails
  closed on a wrong frame count or a file that is not the master.
* loudness {target_lufs, ceiling_dbtp}: the film is measured after rendering (ebur128 integrated and
  true peak) and the manifest reports it; -23 and -14 land within 0.5 LU, the peak under the ceiling;
  no target = only the gain that keeps the peak under the ceiling (never louder); a measured peak above
  the ceiling fails closed (loudness_over_ceiling) and leaves no package.
"""
from __future__ import annotations

import hashlib
import json
import re
import subprocess
from fractions import Fraction
from pathlib import Path
from unittest import mock

import pytest

from tests.backend.fixtures.timeline_export import support
from tests.backend.helpers import ffmpeg_path

FFMPEG = ffmpeg_path()
FFPROBE = FFMPEG.with_name("ffprobe.exe" if FFMPEG.suffix.lower() == ".exe" else "ffprobe")
pytestmark = pytest.mark.skipif(not FFMPEG.is_file() or not FFPROBE.is_file(), reason="ffmpeg is required")
TOTAL = 92
SAMPLES = TOTAL * 48000 // 24
MASTERS = {"prores_422hq": ("prores", "HQ", "yuv422p10le"), "prores_4444": ("prores", "4444", "yuv444p10le"),
           "dnxhr_hqx": ("dnxhd", "DNXHR HQX", "yuv422p10le")}


@pytest.fixture(scope="module")
def env(tmp_path_factory):
    pkg = support.load_package()
    root = tmp_path_factory.mktemp("tlx-master")
    sources = support.make_sources(FFMPEG, root / "media")
    music_sha = hashlib.sha256(sources["music"].read_bytes()).hexdigest()
    resolver = support.resolver_for(pkg, sources, music_sha, FFPROBE)
    document = support.fixture_document(music_sha=music_sha)
    return {"pkg": pkg, "root": root, "resolver": resolver, "document": document, "plan": pkg.build_plan(document, resolver),
            "exporter": support.submodule("export_package"), "render": support.submodule("render_film"), "sources": sources,
            "music_sha": music_sha}


def _probe(path: Path) -> list[dict]:
    out = subprocess.run([str(FFPROBE), "-v", "error", "-show_entries",
                          "stream=codec_type,codec_name,profile,pix_fmt,sample_rate,channels,bits_per_raw_sample,duration,duration_ts",
                          "-of", "json", str(path)], capture_output=True, text=True, check=True).stdout
    return json.loads(out)["streams"]


def _ebur128(path: Path) -> tuple[float, float]:
    text = subprocess.run([str(FFMPEG), "-hide_banner", "-nostats", "-i", str(path), "-map", "0:a:0", "-af", "ebur128=peak=true:framelog=quiet",
                           "-f", "null", "-"], capture_output=True, text=True, check=True).stderr
    summary = text[text.rindex("Summary:"):]
    return float(re.search(r"I:\s+(-?[\d.]+) LUFS", summary).group(1)), float(re.search(r"Peak:\s+(-?[\d.]+) dBFS", summary).group(1))


@pytest.mark.parametrize("quality", list(MASTERS))
def test_film_master_is_a_verified_mov_with_pcm_24_bit(env, quality):
    result = env["exporter"].export_package(env["plan"], env["root"] / "out", "film", ffmpeg=FFMPEG, ffprobe=FFPROBE, quality=quality)
    manifest = result.manifest
    film = result.folder / manifest["files"]["film"]["name"]
    assert film.suffix == ".mov" and film.is_file()
    codec, profile, pix_fmt = MASTERS[quality]
    video, audio = [s for s in _probe(film) if s["codec_type"] == "video"], [s for s in _probe(film) if s["codec_type"] == "audio"]
    assert (video[0]["codec_name"], video[0]["profile"], video[0]["pix_fmt"]) == (codec, profile, pix_fmt if quality != "prores_4444" else video[0]["pix_fmt"])
    assert (audio[0]["codec_name"], audio[0]["sample_rate"], audio[0]["channels"], audio[0]["bits_per_raw_sample"]) == ("pcm_s24le", "48000", 2, "24")
    assert int(audio[0]["duration_ts"]) == SAMPLES
    assert abs(Fraction(video[0]["duration"]) - Fraction(TOTAL, 24)) <= Fraction(1, 48)
    assert support.submodule("resolver").count_frames(FFPROBE, film) == TOTAL
    assert manifest["quality"] == quality
    assert manifest["master"]["codec"] == codec and manifest["master"]["profile"] == profile and manifest["master"]["frames"] == TOTAL
    assert manifest["master"]["audio"] == {"codec": "pcm_s24le", "sample_rate": 48000, "channels": 2, "samples": SAMPLES}


def test_master_frames_show_the_cut(env, tmp_path):
    """The master is the same cut as the lossless film: frame for frame within 10-bit rounding (PSNR > 40 dB)."""
    render = env["render"]
    lossless = render.render_film(env["plan"], tmp_path / "ref.mp4", ffmpeg=FFMPEG, ffprobe=FFPROBE, quality="lossless")
    master = render.render_film(env["plan"], tmp_path / "m.mov", ffmpeg=FFMPEG, ffprobe=FFPROBE, quality="prores_422hq")
    text = subprocess.run([str(FFMPEG), "-hide_banner", "-i", str(master.path), "-i", str(lossless.path), "-filter_complex",
                           "[0:v]format=yuv420p[a];[1:v]format=yuv420p[b];[a][b]psnr", "-f", "null", "-"],
                          capture_output=True, text=True, check=True).stderr
    psnr = float(re.search(r"average:([\d.]+|inf)", text).group(1).replace("inf", "99"))
    assert psnr > 40, psnr
    assert master.master["frames"] == TOTAL


def test_verify_master_fails_closed(env, tmp_path):
    render = env["render"]
    pkg_error = support.submodule("errors").ExportError
    film = render.render_film(env["plan"], tmp_path / "m.mov", ffmpeg=FFMPEG, ffprobe=FFPROBE, quality="dnxhr_hqx").path
    with pytest.raises(pkg_error) as wrong_frames:
        render.verify_master(FFPROBE, film, "dnxhr_hqx", frames=TOTAL - 1, rate=Fraction(24), samples=SAMPLES)
    assert wrong_frames.value.code == "render_mismatch"
    with pytest.raises(pkg_error) as wrong_codec:
        render.verify_master(FFPROBE, film, "prores_422hq", frames=TOTAL, rate=Fraction(24), samples=SAMPLES)
    assert any("expected prores HQ" in p for p in wrong_codec.value.details["problems"])
    review = render.render_film(env["plan"], tmp_path / "r.mp4", ffmpeg=FFMPEG, ffprobe=FFPROBE, quality="review").path
    with pytest.raises(pkg_error):
        render.verify_master(FFPROBE, review, "prores_4444", frames=TOTAL, rate=Fraction(24), samples=SAMPLES)
    with pytest.raises(pkg_error) as unknown:
        render.render_film(env["plan"], tmp_path / "x.mov", ffmpeg=FFMPEG, ffprobe=FFPROBE, quality="prores_xq")
    assert unknown.value.code == "invalid_request"


@pytest.mark.parametrize("target", [-23.0, -14.0])
def test_delivery_loudness_is_measured_on_the_film(env, target):
    result = env["exporter"].export_package(env["plan"], env["root"] / f"loud{int(-target)}", "film", ffmpeg=FFMPEG, ffprobe=FFPROBE,
                                            quality="prores_422hq", loudness={"target_lufs": target, "ceiling_dbtp": -1.0})
    film = result.folder / result.manifest["files"]["film"]["name"]
    lufs, peak = _ebur128(film)
    assert abs(lufs - target) <= 0.5, lufs
    assert peak <= -1.0, peak
    loud = result.manifest["audio"]["loudness"]
    assert loud["target"] == {"integrated_lufs": target, "true_peak_dbtp": -1.0}
    assert loud["normalization"] == "loudnorm two-pass"
    assert abs(loud["after"]["integrated_lufs"] - lufs) <= 0.1 and abs(loud["after"]["true_peak_dbtp"] - peak) <= 0.1
    assert loud["before"]["integrated_lufs"] is not None and abs(loud["before"]["integrated_lufs"] - target) > 1
    assert support.submodule("resolver").count_frames(FFPROBE, film) == TOTAL
    assert result.manifest["master"]["audio"]["samples"] == SAMPLES


def _hot_plan(env, gain_db):
    def louder(timeline):
        for track in timeline["tracks"]:
            if track["kind"] == "music" and track.get("music"):
                track["music"]["gain_db"] = gain_db
    return env["pkg"].build_plan(support.mutate(env["document"], louder), env["resolver"])


def test_no_target_only_keeps_the_peak_under_the_ceiling(env):
    hot = _hot_plan(env, 18)  # the song lane +18 dB: the film peaks near full scale
    before_film = env["render"].render_film(hot, env["root"] / "plain.mp4", ffmpeg=FFMPEG, ffprobe=FFPROBE, quality="review")
    lufs0, peak0 = _ebur128(before_film.path)
    ceiling = -6.0
    assert peak0 > ceiling + 1, peak0
    result = env["exporter"].export_package(hot, env["root"] / "ceil", "film", ffmpeg=FFMPEG, ffprobe=FFPROBE,
                                            quality="review", loudness={"target_lufs": None, "ceiling_dbtp": ceiling})
    film = result.folder / result.manifest["files"]["film"]["name"]
    lufs, peak = _ebur128(film)
    assert peak <= ceiling, (peak, ceiling)
    assert lufs < lufs0 - (peak0 - ceiling) + 0.3, (lufs, lufs0)
    loud = result.manifest["audio"]["loudness"]
    assert loud["normalization"].startswith("gain -") and loud["target"] == {"integrated_lufs": None, "true_peak_dbtp": ceiling}
    loose = env["exporter"].export_package(env["plan"], env["root"] / "loose", "film", ffmpeg=FFMPEG, ffprobe=FFPROBE,
                                           quality="review", loudness={"target_lufs": None, "ceiling_dbtp": 0.0})
    quiet = _ebur128(loose.folder / loose.manifest["files"]["film"]["name"])
    assert loose.manifest["audio"]["loudness"]["normalization"] == "none" and abs(quiet[0] - _ebur128(
        env["render"].render_film(env["plan"], env["root"] / "q.mp4", ffmpeg=FFMPEG, ffprobe=FFPROBE, quality="review").path)[0]) <= 0.1  # never louder


def test_sound_track_mix_takes_the_delivery_target(env):
    from tests.backend.test_timeline_export_sound import _sound_files, _with_sound
    resolver_module = support.submodule("resolver")
    sounds = _sound_files(env["root"] / "sounds")
    infos = {ref: resolver_module.probe_source(FFPROBE, path) for ref, path in env["sources"].items() if ref != "music"}
    resolver = env["pkg"].MappingResolver(infos, {env["music_sha"]: resolver_module.probe_music(FFPROBE, env["sources"]["music"])},
                                          sounds={ref: resolver_module.probe_sound(FFPROBE, p) for ref, p in sounds.items()})
    plan = env["pkg"].build_plan(_with_sound(env["document"]), resolver)
    result = env["exporter"].export_package(plan, env["root"] / "mix23", "film", ffmpeg=FFMPEG, ffprobe=FFPROBE,
                                            quality="dnxhr_hqx", loudness={"target_lufs": -23, "ceiling_dbtp": -2.0})
    film = result.folder / result.manifest["files"]["film"]["name"]
    lufs, peak = _ebur128(film)
    assert abs(lufs + 23) <= 0.5 and peak <= -2.0, (lufs, peak)
    loud = result.manifest["audio"]["loudness"]
    assert loud["target"] == {"integrated_lufs": -23.0, "true_peak_dbtp": -2.0} and abs(loud["after"]["integrated_lufs"] - lufs) <= 0.1
    assert (result.folder / "audio" / "mix.wav").is_file()


def test_a_film_above_the_ceiling_fails_closed(env):
    """The measured peak decides: when the measurement of the written film reads above the ceiling, nothing is exported."""
    render_mix = support.submodule("render_mix")
    real = render_mix.measure
    calls = []

    def hot(ffmpeg, path):
        values = real(ffmpeg, path)
        calls.append(Path(path).name)
        return {**values, "true_peak_dbtp": 0.4} if len(calls) > 1 else values  # the film after normalisation

    out = env["root"] / "hot"
    with mock.patch.object(render_mix, "measure", side_effect=hot):
        with pytest.raises(support.submodule("errors").ExportError) as caught:
            env["exporter"].export_package(env["plan"], out, "film", ffmpeg=FFMPEG, ffprobe=FFPROBE, quality="prores_4444",
                                           loudness={"target_lufs": -16, "ceiling_dbtp": -1.0})
    assert caught.value.code == "loudness_over_ceiling"
    assert caught.value.details == {"true_peak_dbtp": 0.4, "ceiling_dbtp": -1.0, "integrated_lufs": caught.value.details["integrated_lufs"]}
    assert not [p for p in out.iterdir()] if out.exists() else True


def test_loudness_request_is_validated(env, tmp_path):
    error = support.submodule("errors").ExportError
    for bad in ({"target_lufs": -60}, {"ceiling_dbtp": 3}, {"target_lufs": "loud"}, {"lufs": -14}):
        with pytest.raises(error) as caught:
            env["render"].render_film(env["plan"], tmp_path / "x.mp4", ffmpeg=FFMPEG, ffprobe=FFPROBE, loudness=bad)
        assert caught.value.code == "invalid_request"
