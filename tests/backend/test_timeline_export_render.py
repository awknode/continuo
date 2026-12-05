"""Timeline export item 1: the exact reference movie (render to one film file).

Synthetic sources: 24 fps 1280x704 with a 1 kHz tone, 48 fps with a 2 kHz
tone, a 4:3 still, a 24 fps overlay and a WAV whose 440 Hz tone starts at 1.0 s.
"""
from __future__ import annotations

import hashlib
import json
from fractions import Fraction
from pathlib import Path

import pytest

from tests.backend.fixtures.timeline_export import support
from tests.backend.helpers import ffmpeg_path

FFMPEG = ffmpeg_path()
FFPROBE = FFMPEG.with_name("ffprobe.exe" if FFMPEG.suffix.lower() == ".exe" else "ffprobe")
pytestmark = pytest.mark.skipif(not FFMPEG.is_file() or not FFPROBE.is_file(), reason="ffmpeg is required")


@pytest.fixture(scope="module")
def env(tmp_path_factory):
    pkg = support.load_package()
    root = tmp_path_factory.mktemp("tlx-render")
    sources = support.make_sources(FFMPEG, root / "media")
    music_sha = hashlib.sha256(sources["music"].read_bytes()).hexdigest()
    resolver = support.resolver_for(pkg, sources, music_sha, FFPROBE)
    document = support.fixture_document(music_sha=music_sha)
    plan = pkg.build_plan(document, resolver)
    render = support.submodule("render_film")
    film = root / "film.mp4"
    stages: list[tuple[float, str]] = []
    result = render.render_film(plan, film, ffmpeg=FFMPEG, ffprobe=FFPROBE, quality="lossless",
                                progress=lambda fraction, stage: stages.append((fraction, stage)))
    return {"pkg": pkg, "root": root, "sources": sources, "plan": plan, "film": film, "result": result,
            "resolver": resolver, "document": document, "stages": stages, "render": render, "music_sha": music_sha}


def _expected_source_frame(clip, record_offset: int, rate: Fraction) -> int:
    """Source frame shown at ``record_offset`` frames into a clip (ffmpeg fps= nearest rounding)."""
    exact = clip.source_in + Fraction(record_offset) * clip.source_rate / rate
    return int(exact + Fraction(1, 2)) if exact.denominator != 1 else int(exact)


def _reference_frame(env, clip, record_offset: int) -> bytes:
    """The source frame conformed to the timeline format by the same fit chain, computed independently."""
    source_frame = _expected_source_frame(clip, record_offset, env["plan"].rate)
    path = clip.info.path
    reference = env["root"] / f"ref-{clip.id}-{record_offset}.mkv"
    plan = env["plan"]
    chain = (f"select='eq(n\\,{source_frame})',scale={plan.width}:{plan.height}:force_original_aspect_ratio=decrease:"
             f"force_divisible_by=2:flags=lanczos,pad={plan.width}:{plan.height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,format=yuv420p")
    support.run(FFMPEG, "-i", str(path), "-vf", chain, "-frames:v", "1", "-fps_mode", "passthrough",
                "-c:v", "ffv1", str(reference))
    return support.frames_raw(FFMPEG, reference, [0])[0]


def test_frame_count_equals_storyline_sum_exactly(env):
    total = sum(item["duration_frames"] for item in env["document"]["state"]["timelines"][0]["tracks"][0]["items"])
    assert total == 92
    assert env["result"].frames == total
    assert support.submodule("resolver").count_frames(FFPROBE, env["film"]) == total
    assert support.frame_size(FFPROBE, env["film"]) == (1280, 704)


def test_cut_frames_match_conformed_source_frames(env):
    plan = env["plan"]
    a1, b1, gap, still, a2 = plan.storyline
    checks = [
        (a1, 0), (a1, 29),            # first and last frame of a 24 fps clip with source_in 1
        (b1, 0), (b1, 1), (b1, 19),   # 48 fps conformed to 24: every second source frame
        (a2, 0), (a2, 23),            # same source again, later in
    ]
    for clip, offset in checks:
        record = clip.record_start + offset
        if any(o.record_start <= record < o.record_end for o in plan.overlays):
            continue
        rendered = support.frames_raw(FFMPEG, env["film"], [record])[0]
        assert hashlib.sha256(rendered).hexdigest() == hashlib.sha256(_reference_frame(env, clip, offset)).hexdigest(), (
            f"{clip.id} record frame {record} does not show source frame {_expected_source_frame(clip, offset, plan.rate)}")


def test_cut_frame_is_not_a_neighbour_frame(env):
    """Guard against a test that passes on any frame: the neighbour source frame differs."""
    a1 = env["plan"].storyline[0]
    rendered = support.frames_raw(FFMPEG, env["film"], [0])[0]
    shifted = type(a1)(**{**a1.__dict__, "source_in": a1.source_in + 1})
    assert rendered != _reference_frame(env, shifted, 0)


def test_still_is_held_and_fitted_with_pillarbox(env):
    plan = env["plan"]
    still = plan.storyline[3]
    overlay_end = plan.overlays[0].record_end  # V2 covers the still's first frames
    assert still.record_start < overlay_end < still.record_end - 1
    first, last = support.frames_raw(FFMPEG, env["film"], [overlay_end, still.record_end - 1], pix_fmt="gray")
    assert first == last
    import numpy as np
    image = np.frombuffer(first, dtype=np.uint8).reshape(704, 1280)
    # 960x720 -> 938x704 fitted: (1280-938)/2 = 171 px black bars left and right.
    assert image[:, :160].max() <= 20 and image[:, -160:].max() <= 20
    assert image[:, 200:1080].mean() > 60


def test_gap_is_black(env):
    import numpy as np
    plan = env["plan"]
    gap = plan.storyline[2]
    assert gap.kind == "gap" and gap.record_start < plan.overlays[0].record_start
    frame = support.frames_raw(FFMPEG, env["film"], [gap.record_start], pix_fmt="gray")[0]
    assert np.frombuffer(frame, dtype=np.uint8).max() <= 20


def _luma(frame: bytes, width: int = 1280, height: int = 704):
    import numpy as np
    return np.frombuffer(frame[: width * height], dtype=np.uint8).reshape(height, width)


def test_overlay_is_fitted_and_composited_on_its_record_frames(env):
    """V2: a 480x480 source fits to 704x704 centred (x 288..992); V1 stays visible beside it."""
    import numpy as np
    plan = env["plan"]
    overlay = plan.overlays[0]
    before, first, last, after = (_luma(f) for f in support.frames_raw(
        FFMPEG, env["film"], [overlay.record_start - 1, overlay.record_start, overlay.record_end - 1, overlay.record_end]))
    reference = env["root"] / "overlay-ref.mkv"
    support.run(FFMPEG, "-i", str(overlay.info.path), "-vf",
                f"select='eq(n\\,{overlay.source_in})',scale=1280:704:force_original_aspect_ratio=decrease:"
                "force_divisible_by=2:flags=lanczos,setsar=1,format=yuv420p",
                "-frames:v", "1", "-fps_mode", "passthrough", "-c:v", "ffv1", str(reference))
    ov = _luma(support.frames_raw(FFMPEG, reference, [0])[0], 704, 704)
    assert np.array_equal(first[:, 288:992], ov)              # exact overlay frame source_in
    assert first[:, :280].max() <= 20                          # gap (black) beside it at record 52
    assert not np.array_equal(before[:, 288:992], ov)          # not before its record start
    assert not np.array_equal(after[:, 288:992], last[:, 288:992])  # gone after its record end
    assert after[:, 288:992].mean() > 40                        # the still shows again


def test_music_starts_at_its_record_frame_within_one_audio_frame(env):
    """Music lane: record 40, source_in 24 (= 1.0 s, where the tone starts) -> onset at sample 80000.

    The film is silent between the end of c_a1's audio (record 30) and the music;
    the first sample above -34 dBFS is the onset.  Tolerance: one AAC frame (1024 samples).
    """
    samples = support.audio_mono(FFMPEG, env["film"])
    music = env["plan"].music
    expected = round(support.seconds_of(music.record_start) * 48000)
    assert expected == 80000
    search_from = round(support.seconds_of(env["plan"].storyline[0].record_end) * 48000) + 1024
    import numpy as np
    onset = int(np.argmax(np.abs(samples[search_from:]) > 0.02)) + search_from
    env["measured_music_onset"] = onset
    assert abs(onset - expected) <= 1024, (onset, expected)
    assert np.abs(samples[search_from:expected - 1024]).max() < 0.005
    assert support.band_energy(samples[expected + 1024: expected + 9216], 440) > 0.05


def test_music_is_trimmed_at_its_lane_end(env):
    samples = support.audio_mono(FFMPEG, env["film"])
    total = env["result"].frames
    assert samples.size == pytest.approx(support.seconds_of(total) * 48000, abs=1024)
    music = env["plan"].music
    assert music.record_start + music.duration == total  # lane ends exactly at the storyline end


def test_clip_audio_only_where_audio_on(env):
    samples = support.audio_mono(FFMPEG, env["film"])
    plan = env["plan"]
    a1, b1, _gap, _still, a2 = plan.storyline

    def window(clip):
        start = int(support.seconds_of(clip.record_start) * 48000) + 2048
        end = int(support.seconds_of(clip.record_end) * 48000) - 2048
        return samples[start:end]

    assert support.band_energy(window(a1), 1000) > 0.05          # audio on: its 1 kHz tone is there
    assert support.band_energy(window(b1), 2000) < 0.005         # audio off: no 2 kHz
    assert support.band_energy(window(a2), 1000) < 0.005         # same source, audio off this time


def test_render_reports_progress_to_done(env):
    stages = env["stages"]
    assert stages[-1] == (1.0, "done")
    fractions = [fraction for fraction, _stage in stages]
    assert fractions == sorted(fractions) or max(fractions) == 1.0
    assert {"segments", "film"} <= {stage for _f, stage in stages}


def test_manifest_rows_name_source_in_out(env):
    rows = env["result"].clips
    b1 = next(row for row in rows if row["id"] == "c_b1")
    assert (b1["source_in"], b1["source_out"], b1["record_in"], b1["record_out"]) == (10, 50, 30, 50)
    still = next(row for row in rows if row["id"] == "c_s1")
    assert still["still"] is True and still["source_in"] is None
    json.dumps(rows)


def test_source_overrun_is_refused_before_render(env):
    def overrun(timeline):
        timeline["tracks"][0]["items"][0]["source_in_frame"] = 80  # 80 + 30 > 100 frames
    with pytest.raises(env["pkg"].ExportError) as error:
        env["pkg"].build_plan(support.mutate(env["document"], overrun), env["resolver"])
    assert error.value.code == "invalid_timeline"


def test_offline_source_fails_closed(env):
    def offline(timeline):
        timeline["tracks"][0]["items"][1]["source"]["ref"] = "take_missing"
    with pytest.raises(env["pkg"].ExportError) as error:
        env["pkg"].build_plan(support.mutate(env["document"], offline), env["resolver"])
    assert error.value.code == "source_offline"
    assert error.value.details == {"items": ["c_b1"]}


def test_cancel_stops_render_and_leaves_no_file(env, tmp_path):
    out = tmp_path / "cancelled.mp4"
    calls = {"n": 0}

    def cancel() -> bool:
        calls["n"] += 1
        return calls["n"] > 3

    with pytest.raises(env["pkg"].ExportError) as error:
        env["render"].render_film(env["plan"], out, ffmpeg=FFMPEG, ffprobe=FFPROBE, should_cancel=cancel)
    assert error.value.code == "cancelled"
    assert not out.exists()
    assert [p.name for p in tmp_path.iterdir()] == []


def test_review_quality_film_is_h264_aac_with_exact_frame_count(env, tmp_path):
    out = tmp_path / "review.mp4"
    result = env["render"].render_film(env["plan"], out, ffmpeg=FFMPEG, ffprobe=FFPROBE)
    assert result.frames == 92 and support.submodule("resolver").count_frames(FFPROBE, out) == 92
    import subprocess
    codecs = subprocess.run([str(FFPROBE), "-v", "error", "-show_entries", "stream=codec_name,profile,pix_fmt,sample_rate,channels",
                             "-of", "json", str(out)], capture_output=True, text=True, check=True).stdout
    streams = json.loads(codecs)["streams"]
    assert [s["codec_name"] for s in streams] == ["h264", "aac"]
    assert streams[0]["pix_fmt"] == "yuv420p" and streams[1]["sample_rate"] == "48000" and streams[1]["channels"] == 2
    assert result.sha256 == hashlib.sha256(out.read_bytes()).hexdigest()
