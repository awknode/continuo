"""Synthetic sources and package loading for the timeline export tests.

Sources are made with ffmpeg ``testsrc2`` (moving, frame counter burnt in)
plus sine tones, so every clip is distinguishable per frame and per audio band.
"""
from __future__ import annotations

import copy
import importlib.util
import json
import subprocess
import sys
from fractions import Fraction
from pathlib import Path
from typing import Any

import numpy as np

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[3]
PACKAGE_DIR = REPO / "backend" / "film-suite" / "dashboard" / "timeline_export"
PACKAGE_NAME = "film_suite_timeline_export_under_test"


def load_package():
    if PACKAGE_NAME in sys.modules:
        return sys.modules[PACKAGE_NAME]
    init = PACKAGE_DIR / "__init__.py"
    if not init.is_file():
        raise ImportError(f"timeline export package is missing: {init}")
    spec = importlib.util.spec_from_file_location(PACKAGE_NAME, init, submodule_search_locations=[str(PACKAGE_DIR)])
    module = importlib.util.module_from_spec(spec)
    sys.modules[PACKAGE_NAME] = module
    try:
        spec.loader.exec_module(module)
    except BaseException:
        sys.modules.pop(PACKAGE_NAME, None)
        raise
    return module


def submodule(name: str):
    load_package()
    return importlib.import_module(f"{PACKAGE_NAME}.{name}")


def run(ffmpeg: Path, *args: str) -> None:
    subprocess.run([str(ffmpeg), "-hide_banner", "-loglevel", "error", "-y", *args], check=True, timeout=600)


def make_sources(ffmpeg: Path, root: Path) -> dict[str, Path]:
    """Return ref -> path. Moving sources are lossless (qp 0) so decoded frames are exact."""
    root.mkdir(parents=True, exist_ok=True)
    out = {
        "take_a24": root / "take a24.mp4",  # space in the name: URI encoding is exercised
        "take_b48": root / "take_b48.mp4",
        "media_c24": root / "overlay_c24.mp4",
        "pic_43": root / "still_4x3.png",
        "music": root / "music.wav",
    }
    lossless = ["-c:v", "libx264", "-preset", "ultrafast", "-qp", "0", "-pix_fmt", "yuv420p", "-g", "240"]
    run(ffmpeg, "-f", "lavfi", "-i", "testsrc2=s=1280x704:r=24", "-f", "lavfi", "-i", "sine=frequency=1000:sample_rate=48000",
        "-frames:v", "100", "-t", f"{100 / 24:.6f}", *lossless, "-c:a", "aac", "-shortest", str(out["take_a24"]))
    run(ffmpeg, "-f", "lavfi", "-i", "testsrc2=s=1280x704:r=48,hue=h=90", "-f", "lavfi", "-i", "sine=frequency=2000:sample_rate=48000",
        "-frames:v", "120", "-t", "2.5", *lossless, "-c:a", "aac", "-shortest", str(out["take_b48"]))
    run(ffmpeg, "-f", "lavfi", "-i", "testsrc=s=480x480:r=24", "-frames:v", "30", *lossless, "-an", str(out["media_c24"]))
    run(ffmpeg, "-f", "lavfi", "-i", "smptehdbars=s=960x720", "-frames:v", "1", str(out["pic_43"]))
    # Music: 1.0 s silence, then a 440 Hz tone; the timeline reads it from 1.0 s on,
    # so its first sound marks exactly the music lane's record start.
    run(ffmpeg, "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000",
        "-filter_complex", "[0:a]atrim=end_sample=48000[s];[1:a]atrim=end_sample=240000,aformat=channel_layouts=stereo[t];[s][t]concat=n=2:v=0:a=1[a]",
        "-map", "[a]", "-c:a", "pcm_s16le", str(out["music"]))
    return out


def resolver_for(pkg, sources: dict[str, Path], music_sha: str, ffprobe: Path):
    resolver_module = submodule("resolver")
    infos = {ref: resolver_module.probe_source(ffprobe, path) for ref, path in sources.items() if ref != "music"}
    music = {music_sha: resolver_module.probe_music(ffprobe, sources["music"])}
    return pkg.MappingResolver(infos, music)


def fixture_document(name: str = "cut-mixed.json", music_sha: str = "") -> dict[str, Any]:
    text = (HERE / name).read_text(encoding="utf-8")
    return json.loads(text.replace("MUSIC_SHA", music_sha))


# w45 CUT-207 (issue #3): the only film argv changes since the d8bdfe8 golden, applied as exact rewrites so every other
# byte stays pinned. Every segment is limited range and carries the cut's colour tags, the V2 overlay is placed and
# enabled by time (not by the frame counter n, which a filter graph re-initialisation restarts), and the segments are
# compared before the concat.
_W45_TAG = "setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709"
W45_FILM_REWRITES = [("flags=lanczos,", "flags=lanczos:out_range=tv,"),
                     ("setsar=1,format=yuv420p\"", f"setsar=1,format=yuv420p,{_W45_TAG}\""),
                     ("setpts=PTS-STARTPTS+2.166666667/TB", "setpts=PTS+2.166666667/TB"),
                     ("enable='between(n,52,61)'", "enable='gte(t,2.145833333)*lt(t,2.562500000)'")]


def golden_no_sound() -> dict[str, Any]:
    """golden-no-sound-d8bdfe8.json with the w45 rewrites: interchange text unchanged, film argv rewritten."""
    golden = json.loads((HERE / "golden-no-sound-d8bdfe8.json").read_text(encoding="utf-8"))
    text = json.dumps(golden["film_argv"])
    for old, new in W45_FILM_REWRITES:
        assert old in text, old
        text = text.replace(old, new)
    golden["film_argv"] = json.loads(text)
    golden["segment_check"] = [["s0000.mkv", "s0001.mkv", "s0002.mkv", "s0003.mkv", "s0004.mkv", "o0000.mkv"]]
    return golden


def mutate(document: dict[str, Any], fn) -> dict[str, Any]:
    clone = copy.deepcopy(document)
    fn(clone["state"]["timelines"][0])
    return clone


def frames_raw(ffmpeg: Path, path: Path, indices: list[int], *, pix_fmt: str = "yuv420p") -> list[bytes]:
    """Decoded frames at the given indices (ascending), as raw bytes."""
    expr = "+".join(f"eq(n\\,{index})" for index in indices)
    proc = subprocess.run(
        [str(ffmpeg), "-hide_banner", "-loglevel", "error", "-i", str(path), "-map", "0:v:0", "-vf", f"select='{expr}'",
         "-fps_mode", "passthrough", "-f", "rawvideo", "-pix_fmt", pix_fmt, "-"],
        capture_output=True, check=True, timeout=600,
    )
    data = proc.stdout
    size = len(data) // len(indices)
    assert size * len(indices) == len(data), "frame extraction returned a partial frame"
    return [data[i * size:(i + 1) * size] for i in range(len(indices))]


def frame_size(ffprobe: Path, path: Path) -> tuple[int, int]:
    out = subprocess.run([str(ffprobe), "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height",
                          "-of", "csv=p=0", str(path)], capture_output=True, text=True, check=True).stdout.strip()
    w, h = out.split(",")[:2]
    return int(w), int(h)


def audio_mono(ffmpeg: Path, path: Path, rate: int = 48000) -> np.ndarray:
    proc = subprocess.run(
        [str(ffmpeg), "-hide_banner", "-loglevel", "error", "-i", str(path), "-map", "0:a:0", "-ac", "1", "-ar", str(rate),
         "-f", "s16le", "-"], capture_output=True, check=True, timeout=600,
    )
    return np.frombuffer(proc.stdout, dtype="<i2").astype(np.float64) / 32768.0


def band_energy(samples: np.ndarray, frequency: float, rate: int = 48000) -> float:
    """Amplitude of one frequency (single-bin DFT) in a window."""
    if samples.size == 0:
        return 0.0
    t = np.arange(samples.size) / rate
    return float(abs(np.dot(samples, np.exp(-2j * np.pi * frequency * t))) * 2 / samples.size)


def seconds_of(frames: int, rate: Fraction = Fraction(24)) -> float:
    return float(Fraction(frames) / rate)
