"""Lane p13-cut item 1 (CUT-116, CUT-047 part): an IN-OUT export cuts every track, dialogue and effects too.

Reference: Resolve Deliver "In/Out Range" renders every track inside the range; FCPXML 1.9 gives every
asset-clip (audio roles included) its own offset/start. Base 7f0fdac5: export_range.crop_document cut only
video and the music lane; A1-A3 (kind "audio") stayed at their timeline frames, so a range render had the
dialogue where it sat in the whole cut (frame 0 of the range = frame 0 of the cut), not at IN.

Fixture: the cut-mixed cut (24 fps) lengthened by a gap to 172 frames, plus A1 dialogue: a 6 kHz tone
file of 8 s placed 2-6 s (record 48, 96 frames, source in 0) with two volume keys; A3 effects: a 3 kHz
blip at 1.0-1.5 s (outside the range, dropped). Range 3-5 s (72-120) and 3-7 s (72-168).
"""
from __future__ import annotations

import hashlib
import re
import subprocess
from pathlib import Path

import pytest

from tests.backend.fixtures.timeline_export import support
from tests.backend.helpers import ffmpeg_path

FFMPEG = ffmpeg_path()
FFPROBE = FFMPEG.with_name("ffprobe.exe" if FFMPEG.suffix.lower() == ".exe" else "ffprobe")
pytestmark = pytest.mark.skipif(not FFMPEG.is_file() or not FFPROBE.is_file(), reason="ffmpeg is required")
KEYS = [{"source_frame": 0, "gain_db": 0.0, "auto": False}, {"source_frame": 90, "gain_db": -3.0, "auto": False}]


def _sound(ident, ref, frames, source_in, duration, start, *, fade_in=0, fade_out=0, channels=2, keys=None):
    item = {"id": ident, "type": "clip", "duration_frames": duration, "source": {"kind": "media", "ref": ref}, "source_in_frame": source_in,
            "source_rate": {"num": 24, "den": 1}, "media_info": {"frames": frames, "sample_rate": 48000, "channels": channels},
            "record_start_frame": start, "gain_db": 0, "fade_in_frames": fade_in, "fade_out_frames": fade_out,
            "enabled": True, "label": ident, "note": ""}
    if keys:
        item["volume_keys"] = [dict(k) for k in keys]
    return item


def _document(music_sha: str) -> dict:
    def add(timeline):
        timeline["tracks"][0]["items"].append({"id": "g_tail", "type": "gap", "duration_frames": 80})
        timeline["tracks"].extend([
            {"id": "A1", "kind": "audio", "role": "dialogue", "gain_db": 0, "mute": False, "solo": False, "locked": False, "items": [
                _sound("d1", "voice", 192, 0, 96, 48, fade_in=6, fade_out=6, keys=KEYS)]},
            {"id": "A3", "kind": "audio", "role": "effects", "gain_db": 0, "mute": False, "solo": False, "locked": False, "items": [
                _sound("x1", "sfx", 12, 0, 12, 24, channels=1)]},
        ])
    return support.mutate(support.fixture_document(music_sha=music_sha), add)


@pytest.fixture(scope="module")
def env(tmp_path_factory):
    pkg = support.load_package()
    root = tmp_path_factory.mktemp("p13-range-audio")
    sources = support.make_sources(FFMPEG, root / "media")
    sounds = {"voice": root / "voice.wav", "sfx": root / "sfx.wav"}
    support.run(FFMPEG, "-f", "lavfi", "-i", "sine=frequency=6000:sample_rate=48000:d=8", "-af", "volume=-12dB", "-ac", "2", "-c:a", "pcm_s24le", str(sounds["voice"]))
    support.run(FFMPEG, "-f", "lavfi", "-i", "sine=frequency=3000:sample_rate=48000:d=0.5", "-af", "volume=-15dB", "-c:a", "pcm_s16le", str(sounds["sfx"]))
    music_sha = hashlib.sha256(sources["music"].read_bytes()).hexdigest()
    resolver_module = support.submodule("resolver")
    infos = {ref: resolver_module.probe_source(FFPROBE, path) for ref, path in sources.items() if ref != "music"}
    sound_infos = {ref: resolver_module.probe_sound(FFPROBE, path) for ref, path in sounds.items()}
    resolver = pkg.MappingResolver(infos, {music_sha: resolver_module.probe_music(FFPROBE, sources["music"])}, sounds=sound_infos)
    return {"pkg": pkg, "root": root, "resolver": resolver, "document": _document(music_sha),
            "crop": support.submodule("export_range"), "exporter": support.submodule("export_package")}


def _tracks(document: dict) -> dict:
    return {t["id"]: t for t in document["state"]["timelines"][0]["tracks"]}


def test_crop_moves_and_trims_the_dialogue_like_a_picture_clip(env):
    cut = env["crop"].crop_document(env["document"], 72, 120)
    tracks = _tracks(cut)
    (d1,) = tracks["A1"]["items"]
    assert (d1["record_start_frame"], d1["duration_frames"], d1["source_in_frame"]) == (0, 48, 24), d1
    # The keys sit in SOURCE frames: they stay on the same sound, so inside the range the gain curve is the cut's.
    assert d1["volume_keys"] == KEYS
    # The head with the fade-in is gone; the fade-out lies after OUT and is gone too.
    assert (d1["fade_in_frames"], d1["fade_out_frames"]) == (0, 0)
    assert tracks["A3"]["items"] == []  # the effect at 1.0-1.5 s lies before IN
    # Tail crossing: range 3-7 s keeps the clip from IN to its end (6 s) and its fade-out.
    late = _tracks(env["crop"].crop_document(env["document"], 72, 168))["A1"]["items"][0]
    assert (late["record_start_frame"], late["duration_frames"], late["source_in_frame"], late["fade_out_frames"]) == (0, 72, 24, 6)
    # A clip that starts inside the range moves by -IN and keeps its head.
    early = _tracks(env["crop"].crop_document(env["document"], 24, 120))["A1"]["items"][0]
    assert (early["record_start_frame"], early["duration_frames"], early["source_in_frame"], early["fade_in_frames"]) == (24, 72, 0, 6)
    # The input document is untouched.
    assert _tracks(env["document"])["A1"]["items"][0]["record_start_frame"] == 48


def _windows(path: Path, frequency: int) -> list[float]:
    """RMS level (dB) of the band around ``frequency`` per 100 ms window (astats, reset every window)."""
    text = subprocess.run([str(FFMPEG), "-hide_banner", "-nostats", "-i", str(path), "-map", "0:a:0",
                           "-af", f"bandpass=f={frequency}:width_type=q:w=8,asetnsamples=n=4800:p=0,astats=metadata=1:reset=1,"
                                  "ametadata=print:key=lavfi.astats.Overall.RMS_level",
                           "-f", "null", "-"], capture_output=True, text=True, check=True).stderr
    return [float(v) if v not in ("-inf", "inf") else -200.0 for v in re.findall(r"lavfi\.astats\.Overall\.RMS_level=(\S+)", text)]


def _film(env, in_frame: int, out_frame: int, name: str) -> Path:
    cut = env["crop"].crop_document(env["document"], in_frame, out_frame)
    done = env["exporter"].export_package(env["pkg"].build_plan(cut, env["resolver"]), env["root"] / name, "film", ffmpeg=FFMPEG, ffprobe=FFPROBE)
    return Path(done["folder"] if isinstance(done, dict) and "folder" in done else env["root"] / name)


def _mp4(folder: Path) -> Path:
    (film,) = list(folder.rglob("*.mp4"))
    return film


def test_range_film_has_the_dialogue_at_in_and_silence_after_it_ends(env):
    short = _windows(_mp4(_film(env, 72, 120, "r3-5")), 6000)
    assert len(short) >= 19, short
    # 3-5 s: the dialogue (2-6 s in the cut) sounds from the first 100 ms window of the range to its end.
    assert all(level > -40 for level in short[:19]), short
    long = _windows(_mp4(_film(env, 72, 168, "r3-7")), 6000)
    # 3-7 s: dialogue 0-3 s, then silence (the clip ends at 6 s in the cut = 3 s in the range).
    assert all(level > -40 for level in long[:29]), long
    assert all(level < -70 for level in long[31:39]), long
