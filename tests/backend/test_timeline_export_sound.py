"""Timeline export with sound tracks A1-A3 (lane fs-a2 item 3): the mix, loudness, stems, interchange.

Fixture: the cut-mixed cut (92 frames at 24 fps, 3.8333 s) plus
  A1 dialogue: v1 voice (1 kHz tone, -6 dB clip gain, fades 6 / 12 f) at 10, v2 the same file at 60 (+2.5 dB),
  A2 music:    the song file (330 Hz) from source frame 12, 0..80, track gain -4 dB,
  A3 effects:  sfx (3 kHz) at 70, 0.5 s;
plus the song lane (440 Hz) and c_a1's clip sound on (1 kHz from take_a24).

* No sound track: every interchange text and every ffmpeg argv of the film equal d8bdfe8's
  (golden-no-sound-d8bdfe8.json, written by golden_no_sound.py from that commit's code).
* film.mp4: frame count = 92; the AAC stream is the mix after two-pass loudnorm to -14 LUFS
  integrated (within 0.5 LU, measured on the film by ebur128) and <= -1 dBTP; the manifest
  states the measured LUFS and true peak before and after.
* audio/mix.wav (unnormalised) and audio/dialogue.wav, music.wav, effects.wav: 48 kHz 24-bit,
  exactly 92 * 2000 = 184000 samples; dialogue + music + effects = mix (residual < -60 dB).
* Gain, fades and placement are sample exact in the stems (onset, fade ramps, gain ratio).
* mute / solo: a muted track is in no stem and not in the mix; solo leaves only solo tracks.
* FCPXML / FCP7 / OTIO carry A1-A3 as their own tracks with gain (+ fades where the format can).
"""
from __future__ import annotations

import hashlib
import json
import math
import subprocess
import sys
import xml.etree.ElementTree as ET
from fractions import Fraction
from pathlib import Path

import numpy as np
import pytest

from tests.backend.fixtures.timeline_export import support
from tests.backend.helpers import ffmpeg_path, repository_root

FFMPEG = ffmpeg_path()
FFPROBE = FFMPEG.with_name("ffprobe.exe" if FFMPEG.suffix.lower() == ".exe" else "ffprobe")
pytestmark = pytest.mark.skipif(not FFMPEG.is_file() or not FFPROBE.is_file(), reason="ffmpeg is required")
GOLDEN = Path(__file__).with_name("fixtures") / "timeline_export" / "golden-no-sound-d8bdfe8.json"
SR = 48000
TOTAL = 92
SAMPLES = TOTAL * SR // 24  # 184000


def _sound_files(root: Path) -> dict[str, Path]:
    root.mkdir(parents=True, exist_ok=True)
    out = {"voice": root / "voice line.wav", "song": root / "song.flac", "sfx": root / "sfx.wav"}
    support.run(FFMPEG, "-f", "lavfi", "-i", "sine=frequency=1000:sample_rate=48000:d=3", "-af", "volume=-12dB", "-ac", "2", "-c:a", "pcm_s24le", str(out["voice"]))
    support.run(FFMPEG, "-f", "lavfi", "-i", "sine=frequency=330:sample_rate=44100:d=6", "-af", "volume=-10dB", "-ac", "2", str(out["song"]))
    support.run(FFMPEG, "-f", "lavfi", "-i", "sine=frequency=3000:sample_rate=48000:d=0.5", "-af", "volume=-15dB", "-c:a", "pcm_s16le", str(out["sfx"]))
    return out


def _sound(ident, ref, frames, source_in, duration, start, *, gain=0, fade_in=0, fade_out=0, sample_rate=48000, channels=2):
    return {"id": ident, "type": "clip", "duration_frames": duration, "source": {"kind": "media", "ref": ref}, "source_in_frame": source_in,
            "source_rate": {"num": 24, "den": 1}, "media_info": {"frames": frames, "sample_rate": sample_rate, "channels": channels},
            "record_start_frame": start, "gain_db": gain, "fade_in_frames": fade_in, "fade_out_frames": fade_out,
            "enabled": True, "label": ident, "note": ""}


def _with_sound(document, **track_overrides):
    def add(timeline):
        tracks = [
            {"id": "A1", "kind": "audio", "role": "dialogue", "gain_db": 0, "mute": False, "solo": False, "locked": False, "items": [
                _sound("v1", "voice", 72, 0, 40, 10, gain=-6, fade_in=6, fade_out=12),
                _sound("v2", "voice", 72, 24, 20, 60, gain=2.5, fade_in=4)]},
            {"id": "A2", "kind": "audio", "role": "music", "gain_db": -4, "mute": False, "solo": False, "locked": False, "items": [
                _sound("s1", "song", 144, 12, 80, 0, sample_rate=44100)]},
            {"id": "A3", "kind": "audio", "role": "effects", "gain_db": 0, "mute": False, "solo": False, "locked": False, "items": [
                _sound("x1", "sfx", 12, 0, 12, 70, channels=1)]},
        ]
        for track in tracks:
            track.update(track_overrides.get(track["id"], {}))
        timeline["tracks"].extend(tracks)
    return support.mutate(document, add)


@pytest.fixture(scope="module")
def env(tmp_path_factory):
    pkg = support.load_package()
    root = tmp_path_factory.mktemp("tlx-sound")
    sources = support.make_sources(FFMPEG, root / "media")
    sounds = _sound_files(root / "sounds")
    music_sha = hashlib.sha256(sources["music"].read_bytes()).hexdigest()
    resolver_module = support.submodule("resolver")
    infos = {ref: resolver_module.probe_source(FFPROBE, path) for ref, path in sources.items() if ref != "music"}
    sound_infos = {ref: resolver_module.probe_sound(FFPROBE, path) for ref, path in sounds.items()}
    resolver = pkg.MappingResolver(infos, {music_sha: resolver_module.probe_music(FFPROBE, sources["music"])}, sounds=sound_infos)
    base = support.fixture_document(music_sha=music_sha)
    document = _with_sound(base)
    exporter = support.submodule("export_package")
    out = root / "exports"
    film = exporter.export_package(pkg.build_plan(document, resolver), out, "film", ffmpeg=FFMPEG, ffprobe=FFPROBE)
    return {"pkg": pkg, "root": root, "resolver": resolver, "base": base, "document": document, "exporter": exporter,
            "film": film, "out": out, "sounds": sounds, "music_sha": music_sha}


def _wav(path: Path) -> np.ndarray:
    raw = subprocess.run([str(FFMPEG), "-v", "error", "-i", str(path), "-f", "f64le", "-acodec", "pcm_f64le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype="<f8").reshape(-1, 2)


def _probe(path: Path) -> dict:
    return json.loads(subprocess.run([str(FFPROBE), "-v", "error", "-show_entries", "stream=codec_name,sample_rate,channels,bits_per_raw_sample,bits_per_sample,duration_ts",
                                      "-of", "json", str(path)], capture_output=True, text=True, check=True).stdout)["streams"][0]


def _ebur128(path: Path) -> tuple[float, float]:
    text = subprocess.run([str(FFMPEG), "-hide_banner", "-nostats", "-i", str(path), "-map", "0:a:0", "-af", "ebur128=peak=true:framelog=quiet",
                           "-f", "null", "-"], capture_output=True, text=True, check=True).stderr
    summary = text[text.rindex("Summary:"):]
    import re
    return float(re.search(r"I:\s+(-?[\d.]+) LUFS", summary).group(1)), float(re.search(r"Peak:\s+(-?[\d.]+) dBFS", summary).group(1))


def _amp(block: np.ndarray, frequency: float) -> float:
    return support.band_energy(block[:, 0], frequency)


def test_without_sound_tracks_every_export_is_byte_identical_to_d8bdfe8(tmp_path):
    golden = support.golden_no_sound()  # d8bdfe8 plus the w45 CUT-207 film argv rewrites (support.W45_FILM_REWRITES)
    assert GOLDEN == support.HERE / "golden-no-sound-d8bdfe8.json"
    now = tmp_path / "now.json"
    subprocess.run([sys.executable, str(GOLDEN.with_name("golden_no_sound.py")), str(repository_root()), str(now)], check=True, capture_output=True)
    assert json.loads(now.read_text(encoding="utf-8")) == golden


def test_the_film_is_frame_exact_and_normalised_to_minus_14_lufs(env):
    manifest = env["film"].manifest
    film = env["film"].folder / manifest["files"]["film"]["name"]
    assert support.submodule("resolver").count_frames(FFPROBE, film) == TOTAL
    lufs, peak = _ebur128(film)
    assert abs(lufs + 14) <= 0.5, lufs
    assert peak <= -1.0, peak
    loud = manifest["audio"]["loudness"]
    assert loud["target"] == {"integrated_lufs": -14.0, "true_peak_dbtp": -1.0}
    assert set(loud["before"]) == {"integrated_lufs", "true_peak_dbtp", "lra_lu"} and loud["before"]["integrated_lufs"] < -16
    assert abs(loud["after"]["integrated_lufs"] - lufs) <= 0.1 and abs(loud["after"]["true_peak_dbtp"] - peak) <= 0.1
    mix_lufs, mix_peak = _ebur128(env["film"].folder / "audio" / "mix.wav")
    assert abs(loud["before"]["integrated_lufs"] - mix_lufs) <= 0.1 and abs(loud["before"]["true_peak_dbtp"] - mix_peak) <= 0.1


def test_mix_and_stems_are_48k_24bit_frame_exact_and_sum_to_the_mix(env):
    folder = env["film"].folder / "audio"
    files = env["film"].manifest["files"]
    for name in ("mix", "dialogue", "music", "effects"):
        assert files[f"audio:{name}"]["name"] == f"audio/{name}.wav"
        info = _probe(folder / f"{name}.wav")
        assert (info["codec_name"], int(info["sample_rate"]), info["channels"]) == ("pcm_s24le", SR, 2), info
        assert len(_wav(folder / f"{name}.wav")) == SAMPLES
    mix = _wav(folder / "mix.wav")
    total = _wav(folder / "dialogue.wav") + _wav(folder / "music.wav") + _wav(folder / "effects.wav")
    residual = 20 * math.log10(np.sqrt(np.mean((mix - total) ** 2)) / np.sqrt(np.mean(mix ** 2)))
    assert residual < -60, residual
    env["residual_db"] = residual


def _wav48(path: Path) -> np.ndarray:
    raw = subprocess.run([str(FFMPEG), "-v", "error", "-i", str(path), "-ar", "48000", "-f", "f64le", "-acodec", "pcm_f64le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype="<f8").reshape(-1, 2)


def _mono(path: Path, rate: int | None = None) -> np.ndarray:
    args = [str(FFMPEG), "-v", "error", "-i", str(path), "-ac", "1"] + (["-ar", str(rate)] if rate else []) + ["-f", "f64le", "-acodec", "pcm_f64le", "-"]
    return np.frombuffer(subprocess.run(args, capture_output=True, check=True).stdout, dtype="<f8")


def test_placement_gain_and_fades_are_sample_exact_in_the_stems(env):
    folder = env["film"].folder / "audio"
    dialogue, music, effects = (_wav(folder / f"{n}.wav") for n in ("dialogue", "music", "effects"))
    voice = _wav(env["sounds"]["voice"])
    # v1: record 10..50 f = samples 20000..100000 from source 0, -6 dB, fade in 6 f, fade out 12 f
    # (24000 samples from 76000). c_a1's own sound (take_a24, 1 kHz) is on dialogue too until 30 f
    # (60000), so v1 is compared after it: the steady part 60000..76000 and the fade out.
    g1 = 10 ** (-6 / 20)
    assert np.allclose(dialogue[60000:76000], voice[40000:56000] * g1, atol=2e-5)
    for k in (1, 6000, 12000, 23000):
        expected = voice[56000 + k] * g1 * (1 - k / 24000)
        assert np.allclose(dialogue[76000 + k], expected, atol=2e-5), k
    assert np.abs(dialogue[100000:120000]).max() < 1e-6  # nothing on dialogue between v1 and v2
    # v2: record 60..80 f = 120000..160000 from source 24 f (48000), +2.5 dB, fade in 4 f (8000).
    g2 = 10 ** (2.5 / 20)
    assert np.allclose(dialogue[128000:160000], voice[56000:88000] * g2, atol=2e-5)
    for k in (1, 2000, 4000, 7999):
        assert np.allclose(dialogue[120000 + k], voice[48000 + k] * g2 * k / 8000, atol=2e-5), k
    assert np.abs(dialogue[160000:]).max() < 1e-6
    # Song on A2 (44.1 kHz FLAC from source frame 12 = 0.5 s, track gain -4 dB, 0..80 f); the song
    # lane (440 Hz) is on the music stem too from record frame 40 (80000), so 330 Hz is read before it.
    song = _wav48(env["sounds"]["song"])  # the song file's own stereo channel 0 at 48 kHz
    assert _amp(music[24000:72000], 330) == pytest.approx(support.band_energy(song[48000:96000, 0], 330) * 10 ** (-4 / 20), rel=0.01)
    assert _amp(music[24000:72000], 440) < 1e-4
    assert _amp(music[162000:184000], 330) < 1e-3
    # sfx: mono on A3 at 70 f (140000) for 0.5 s; both channels carry it at its own level (no pan law).
    sfx = _mono(env["sounds"]["sfx"])
    assert np.allclose(effects[140000:164000, 0], sfx[:24000], atol=2e-5) and np.allclose(effects[140000:164000, 1], sfx[:24000], atol=2e-5)
    assert np.abs(effects[:140000]).max() < 1e-6 and np.abs(effects[164000:]).max() < 1e-6


def test_mute_and_solo_leave_tracks_out_of_the_mix_and_the_stems(env, tmp_path):
    exporter = env["exporter"]

    def stems(document, name):
        result = exporter.export_package(env["pkg"].build_plan(document, env["resolver"]), tmp_path / name, "film", ffmpeg=FFMPEG, ffprobe=FFPROBE)
        return {n: _wav(result.folder / "audio" / f"{n}.wav") for n in ("mix", "dialogue", "music", "effects")}, result.manifest

    muted, _manifest = stems(_with_sound(env["base"], A3={"mute": True}), "muted")
    unmuted = _amp(_wav(env["film"].folder / "audio" / "mix.wav")[140000:164000], 3000)
    assert unmuted > 0.02  # the sfx is in the full mix (lavfi sine is 1/8 full scale, -15 dB: 0.0222)
    assert np.abs(muted["effects"]).max() == 0 and _amp(muted["mix"][140000:164000], 3000) < unmuted / 100  # leakage of the other tones only
    solo, manifest = stems(_with_sound(env["base"], A2={"solo": True}), "solo")
    assert np.abs(solo["dialogue"]).max() == 0 and np.abs(solo["effects"]).max() == 0
    full_music = _wav(env["film"].folder / "audio" / "music.wav")  # checked against the file in the placement test
    assert _amp(solo["mix"][24000:72000], 330) == pytest.approx(_amp(full_music[24000:72000], 330), rel=1e-3)
    assert np.allclose(solo["mix"], solo["music"], atol=1e-6)  # only A2: no song lane, no clip sound, no A1 / A3
    assert any("solo" in w for w in manifest["warnings"])


@pytest.mark.parametrize("kind", ["fcpxml", "fcp7", "otio"])
def test_interchange_carries_a1_a3_as_their_own_tracks_with_gain_and_fades(env, kind, tmp_path):
    exporter = env["exporter"]
    result = exporter.export_package(env["pkg"].build_plan(env["document"], env["resolver"]), tmp_path, kind, ffmpeg=FFMPEG, ffprobe=FFPROBE)
    assert result.manifest["verification"]["ok"], result.manifest["verification"]["failures"]
    assert result.manifest["verification"]["sound_clips"] == 4
    text = (result.folder / result.manifest["files"][kind]["name"]).read_text(encoding="utf-8")
    if kind == "fcpxml":
        root = ET.fromstring(text)
        clips = {c.attrib["name"]: c for c in root.iter("asset-clip") if "." in c.attrib.get("audioRole", "")}
        assert {c.attrib["audioRole"] for c in clips.values()} == {"dialogue.A1", "music.A2", "effects.A3"}
        assert {c.attrib["lane"] for c in clips.values()} == {"-4", "-5", "-6"}
        v1 = clips["v1"]
        volume = v1.find("adjust-volume")
        assert volume.attrib["amount"] == "-6dB"
        param = volume.find("param")
        assert param.find("fadeIn").attrib == {"type": "linear", "duration": "6/24s"}
        assert param.find("fadeOut").attrib == {"type": "linear", "duration": "12/24s"}
        assert clips["s1"].find("adjust-volume").attrib["amount"] == "-4dB"  # track gain folded in
        assert clips["s1"].attrib["start"] == "12/24s" and clips["s1"].attrib["duration"] == "80/24s"
    elif kind == "fcp7":
        root = ET.fromstring(text)
        tracks = root.findall("sequence/media/audio/track")
        named = {t.attrib["MZ.TrackName"]: t for t in tracks if "MZ.TrackName" in t.attrib}
        assert set(named) == {"A1 dialogue", "A2 music", "A3 effects"}
        v1 = named["A1 dialogue"].findall("clipitem")[0]
        assert (v1.findtext("start"), v1.findtext("end"), v1.findtext("in"), v1.findtext("out")) == ("10", "50", "0", "40")
        level = v1.find("filter/effect/parameter")
        assert v1.findtext("filter/effect/effectid") == "audiolevels" and level.findtext("parameterid") == "level"
        keys = [(int(k.findtext("when")), float(k.findtext("value"))) for k in level.findall("keyframe")]
        g = 10 ** (-6 / 20)
        assert [w for w, _ in keys] == [0, 6, 28, 40]
        assert keys[0][1] == 0 and keys[3][1] == 0 and keys[1][1] == pytest.approx(g, abs=1e-5) and keys[2][1] == pytest.approx(g, abs=1e-5)
        s1 = named["A2 music"].findall("clipitem")[0]
        assert float(s1.findtext("filter/effect/parameter/value")) == pytest.approx(10 ** (-4 / 20), abs=1e-5)
    else:
        doc = json.loads(text)
        tracks = {t["name"]: t for t in doc["tracks"]["children"]}
        assert {"A1 dialogue", "A2 music", "A3 effects"} <= set(tracks) and tracks["A1 dialogue"]["kind"] == "Audio"
        clips = [c for c in tracks["A1 dialogue"]["children"] if c["OTIO_SCHEMA"] == "Clip.2"]
        assert clips[0]["metadata"]["studio"] == {"id": "v1", "role": "dialogue", "track": "A1", "gain_db": -6, "fade_in_frames": 6, "fade_out_frames": 12}
        assert [c["OTIO_SCHEMA"] for c in tracks["A1 dialogue"]["children"]] == ["Gap.1", "Clip.2", "Gap.1", "Clip.2"]
        assert tracks["A1 dialogue"]["children"][0]["source_range"]["duration"]["value"] == 10.0
