#!/usr/bin/env python3
"""Make Continuo's "Sample film" (w21-pkg, BCK-212): a tiny rights-cleared project a judge opens with no model.

This script is the single source of the sample. What it ships and where each part comes from:
* script.fountain: a three-scene screenplay written for the sample (CC0);
* pictures/shot-01..06.jpg: six photographic stills AI-generated with Krea 2 Turbo (krea2-turbo-t2i-create, w39-p2-sample),
  copied byte for byte from the committed source folder catalog/sample-film-src/ (1280x720 JPEG, no metadata);
* clips/shot-01..06.mp4: each picture as a 4 s, 24 fps clip with a slow push-in (ffmpeg zoompan);
* sound/harbour-pad.mp3: 24 s = 576 frames of music synthesised here with numpy (CC0): the harbour pad as the bed and a
  3/4 barcarolle at 90 BPM on top (a low pulse on beat 1, so a downbeat every 2.0 s and every 4 s shot cut lands on one),
  encoded with ffmpeg (64 kb/s mono);
* sample.json: what the route places (the six clips of 96 frames at 24 fps on V1, the music on the music track).

Output: backend/film-suite/dashboard/samples/sample_film/ (shipped by install-local and build-catalog with dashboard/)
and desktop/film-suite/src/project/start/sample-cover.js (the Start tile's picture, from shot 1).
Usage: python catalog/make-sample-film.py [--ffmpeg PATH]   (deterministic: the same bytes on every run for the pictures
       and the music's samples)
Swap one picture: python catalog/make-sample-film.py --picture N PICKED.png   (writes catalog/sample-film-src/shot-0N.jpg:
       1280x720, JPEG quality 90, every metadata block dropped), then run the script again without --picture.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import shutil
import subprocess
import wave
from pathlib import Path

import numpy as np
from PIL import Image

REPO = Path(__file__).resolve().parents[1]
OUT = REPO / "backend" / "film-suite" / "dashboard" / "samples" / "sample_film"
SRC = REPO / "catalog" / "sample-film-src"
COVER = REPO / "desktop" / "film-suite" / "src" / "project" / "start" / "sample-cover.js"
W, H = 1280, 720
RATE = 24
SHOT_FRAMES = 96

SCRIPT = """Title: The Last Ferry
Credit: Sample film
Author: Continuo
Notes: Made for Continuo's sample project. Pictures: AI-generated with Krea 2 Turbo, shown as still clips, no generated video. Script and music: CC0.

EXT. HARBOUR - DUSK

= Ines waits for a ferry that no longer runs.

WIDE ON THE PIER

The sea is flat and orange. A small ferry sits at the end of the pier, lights off.

CLOSE ON INES

INES (30s) sits on her suitcase.

INES
It always left at seven.

ON THE FERRYMAN

The FERRYMAN (70s) coils a rope without looking up.

FERRYMAN
It left at seven for forty years.

EXT. LIGHTHOUSE - NIGHT

= The lighthouse still turns for nobody.

WIDE ON THE LIGHTHOUSE

The beam sweeps the water. Ines climbs the rocks, suitcase in hand.

INES
Then I'll wait for the light.

INT. FERRY CABIN - NIGHT

= The ferryman starts the engine one last time.

INSERT THE CABIN LAMP

A single lamp. The ferryman turns a brass key. The engine coughs, then holds.

FERRYMAN
One more crossing. Don't tell anyone.

Ines smiles for the first time.

WIDE ON THE FERRY

The ferry pulls away from the pier, one light on.
"""

SHOTS = [
    ("shot-01", "Harbour, wide"), ("shot-02", "Ines on her suitcase"), ("shot-03", "Ferryman"),
    ("shot-04", "Lighthouse beam"), ("shot-05", "Cabin lamp"), ("shot-06", "Ferry leaves"),
]

# w22-dlv (BCK-214): the shot record of each shot line (WIDE ON THE PIER, ...), in the order of the script's shot lines
# and the cut; the sample seeds them with the page's own route (shot-plan/write), the pictures as storyboard pictures.
DETAILS = [
    {"size": "EWS", "type": "cutaway", "angle": "eye", "move": "static", "equipment": "tripod", "lens": 24, "dur": 4},
    {"size": "CU", "type": "single", "angle": "eye", "move": "dolly_in", "equipment": "slider", "lens": 85, "dur": 4},
    {"size": "MS", "type": "single", "angle": "low", "move": "static", "equipment": "tripod", "lens": 50, "dur": 4},
    {"size": "WS", "type": "cutaway", "angle": "low", "move": "tilt", "equipment": "tripod", "lens": 35, "dur": 4},
    {"size": "INSERT", "type": "insert", "angle": "high", "move": "static", "equipment": "tripod", "lens": 85, "dur": 4},
    {"size": "EWS", "type": "cutaway", "angle": "high", "move": "crane", "equipment": "crane", "lens": 24, "dur": 4},
]


JPEG_QUALITY = 90
LICENCE = "CC0-1.0 (script, music). Pictures: AI-generated with Krea 2 Turbo."
# JPEG markers a shipped picture may hold: SOI, APP0 (the JFIF header), DQT, SOF0/SOF2, DHT, DRI, SOS, EOI. No APP1-15
# (EXIF, XMP, ICC, Photoshop) and no COM: nothing that could carry a name, a path or a prompt.
JPEG_MARKERS_ALLOWED = {0xD8, 0xE0, 0xDB, 0xC0, 0xC2, 0xC4, 0xDD, 0xDA, 0xD9}


def jpeg_markers(data: bytes) -> list[int]:
    """The marker bytes of a baseline/progressive JPEG up to its first scan, then SOS and EOI (entropy data skipped)."""
    if data[:2] != b"\xff\xd8":
        raise ValueError("not a JPEG")
    out, i = [0xD8], 2
    while i + 4 <= len(data):
        if data[i] != 0xFF:
            raise ValueError(f"bad marker at {i}")
        kind = data[i + 1]
        out.append(kind)
        if kind == 0xDA:
            break
        i += 2 + int.from_bytes(data[i + 2:i + 4], "big")
    if data[-2:] == b"\xff\xd9":
        out.append(0xD9)
    return out


def source_picture(index: int, picked: Path) -> Path:
    """Write a picked picture into catalog/sample-film-src/ as shot-0N.jpg: 1280x720, JPEG q90, no metadata."""
    with Image.open(picked) as img:
        img.load()
        if abs(img.width * H - img.height * W) > img.height:  # 16:9 within one pixel of height
            raise SystemExit(f"{picked.name}: {img.width}x{img.height} is not 16:9")
        rgb = img.convert("RGB").resize((W, H), Image.LANCZOS)
    SRC.mkdir(parents=True, exist_ok=True)
    dest = SRC / f"{SHOTS[index][0]}.jpg"
    # No exif=, icc_profile= or comment: Pillow then writes only the JFIF header, tables and the scan.
    rgb.save(dest, format="JPEG", quality=JPEG_QUALITY, optimize=True, progressive=False)
    check_picture(dest)
    return dest


def check_picture(path: Path) -> None:
    data = path.read_bytes()
    extra = sorted(set(jpeg_markers(data)) - JPEG_MARKERS_ALLOWED)
    if extra:
        raise SystemExit(f"{path.name}: metadata markers {[hex(m) for m in extra]}")
    with Image.open(path) as img:
        if img.format != "JPEG" or img.size != (W, H):
            raise SystemExit(f"{path.name}: {img.format} {img.size}, expected JPEG {W}x{H}")


def pad(seconds: float = 24.0, sr: int = 44100) -> np.ndarray:
    """A slow two-chord pad (A minor -> F major), soft attack and release, deterministic."""
    t = np.arange(int(seconds * sr)) / sr
    out = np.zeros_like(t)
    chords = [(220.0, 261.63, 329.63), (174.61, 220.0, 261.63)]
    half = len(t) // 2
    for i, chord in enumerate(chords):
        seg = slice(i * half, (i + 1) * half if i == 0 else len(t))
        tt = t[seg] - t[seg][0]
        env = np.minimum(1.0, tt / 2.0) * np.minimum(1.0, (tt[-1] - tt + 1e-9) / 2.0)
        for f in chord:
            out[seg] += env * (np.sin(2 * math.pi * f * tt) + 0.3 * np.sin(2 * math.pi * 2 * f * tt))
    out *= 0.18 / np.max(np.abs(out))
    return out


SR = 44100
SECONDS = SHOT_FRAMES * len(SHOTS) / RATE  # 24.0 s = 576 frames
PEAK = 0.5
BPM = 90  # 3/4: 36 beats = 12 bars, a downbeat every 2.0 s; the pad's chord change at 12 s is bar 7, beat 1


def _thump(accent: float) -> np.ndarray:
    """A soft low pulse: a sine falling 90 -> 48 Hz, 0.35 s, no click."""
    n = int(0.35 * SR); t = np.arange(n) / SR
    f = 48 + 42 * np.exp(-t * 30)
    phase = 2 * math.pi * np.cumsum(f) / SR
    env = (1 - np.exp(-t * 400)) * np.exp(-t * 11)
    return accent * env * np.sin(phase)


def _tick() -> np.ndarray:
    """A quiet brushed tick: high-passed noise, 40 ms (fixed seed)."""
    rng = np.random.default_rng(7)
    n = int(0.04 * SR); t = np.arange(n) / SR
    noise = np.diff(rng.standard_normal(n), prepend=0.0)
    return 0.05 * noise * np.exp(-t * 120)


def _pluck(freq: float, seconds: float = 1.6, seed: int = 0) -> np.ndarray:
    """A Karplus-Strong plucked string (fixed seed)."""
    rng = np.random.default_rng(seed)
    period = int(round(SR / freq))
    buf = rng.uniform(-1, 1, period)
    n = int(seconds * SR); out = np.empty(n)
    for i in range(n):
        out[i] = buf[i % period]
        buf[i % period] = 0.996 * 0.5 * (buf[i % period] + buf[(i + 1) % period])
    return out * np.exp(-np.arange(n) / SR * 1.5)


def _place(dst: np.ndarray, src: np.ndarray, at: float) -> None:
    i = int(round(at * SR))
    if i >= len(dst):
        return
    j = min(len(dst), i + len(src))
    dst[i:j] += src[: j - i]


def music() -> np.ndarray:
    """The sample's music (w39-p2-sample candidate B): the harbour pad as the bed + a 3/4 barcarolle, a boat song's rock.
    A low pulse on beat 1, soft ticks on beats 2 and 3, a plucked bass and a two-note rocking figure, a high answer every
    other bar, a 1.5 s fade, no riser. Deterministic, no samples, no third-party material (CC0)."""
    beat = 60.0 / BPM
    n = int(SECONDS * SR)
    bed = pad(SECONDS, SR)
    drums = np.zeros(n); strings = np.zeros(n)
    for b in range(int(round(SECONDS / beat))):
        _place(drums, _thump(1.0) if b % 3 == 0 else 2.2 * _tick(), b * beat)
    am = [110.00, 329.63, 261.63]   # A2 | E4 C4  (bass on 1, two upper notes rock on 2 and 3)
    fm = [87.31, 261.63, 220.00]    # F2 | C4 A3
    for bar in range(1, 12):
        notes = am if bar < 6 else fm
        for k, f in enumerate(notes):
            _place(strings, (0.22 if k == 0 else 0.11) * _pluck(f, seconds=2.0, seed=bar * 10 + k), (bar * 3 + k) * beat)
        if bar % 2 == 1 and bar < 11:  # a high answer every other bar, on beat 3's off-beat
            _place(strings, 0.07 * _pluck(notes[1] * 2, seed=200 + bar), (bar * 3 + 2.5) * beat)
    mix = bed + drums * 0.55 + strings * 0.8
    t = np.arange(n) / SR
    mix *= np.clip(np.minimum(1.0, (SECONDS - t) / 1.5), 0, 1)
    # Peak 0.5 (-6 dBFS): the plucks' inter-sample peaks plus the MP3 encode must stay under the export's true-peak
    # ceiling of -1.0 dBTP (routes/projects/timeline_export_1.py), so the sample exports as it ships.
    return mix * (PEAK / np.max(np.abs(mix)))


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--ffmpeg", default=os.environ.get("FFMPEG_PATH") or shutil.which("ffmpeg") or "ffmpeg")
    parser.add_argument("--picture", nargs=2, metavar=("N", "FILE"),
                        help="only write FILE (any 16:9 picture) as catalog/sample-film-src/shot-0N.jpg, then stop")
    args = parser.parse_args()
    if args.picture:
        n = int(args.picture[0])
        if not 1 <= n <= len(SHOTS):
            raise SystemExit(f"N must be 1 to {len(SHOTS)}")
        dest = source_picture(n - 1, Path(args.picture[1]))
        print(json.dumps({"source": dest.relative_to(REPO).as_posix(), "bytes": dest.stat().st_size}))
        return 0
    sources = [SRC / f"{stem}.jpg" for stem, _label in SHOTS]
    for source in sources:
        check_picture(source)  # before anything is removed: a missing or unclean source leaves the shipped sample as it was
    if OUT.exists():
        shutil.rmtree(OUT)
    (OUT / "pictures").mkdir(parents=True)
    (OUT / "sound").mkdir()
    # dashboard/samples is a package so install-local and verify-baseline ship it like every dashboard package.
    (OUT.parent / "__init__.py").write_text('"""Continuo\'s sample projects (data only; made by catalog/make-sample-film.py)."""\n', encoding="utf-8")
    (OUT / "script.fountain").write_text(SCRIPT, encoding="utf-8", newline="\n")
    (OUT / "clips").mkdir()
    for (stem, _label), source in zip(SHOTS, sources):
        picture = OUT / "pictures" / f"{stem}.jpg"
        shutil.copyfile(source, picture)
        # Each shot also as a 4 s clip (a slow push-in on the picture): Cut's viewer plays clips of the project's
        # folders; folder stills have no stream there (resolver.stream_url), so the sample's cut uses the clips.
        subprocess.run([args.ffmpeg, "-v", "error", "-y", "-loop", "1", "-framerate", str(RATE), "-i", str(picture),
                        "-vf", f"scale=1408:792,zoompan=z='1+0.0008*on':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={SHOT_FRAMES}:s={W}x{H}:fps={RATE},format=yuv420p",
                        "-frames:v", str(SHOT_FRAMES), "-c:v", "libx264", "-preset", "veryslow", "-crf", "30", "-tune", "stillimage",
                        "-map_metadata", "-1", "-fflags", "+bitexact", "-flags:v", "+bitexact", "-movflags", "+faststart", str(OUT / "clips" / f"{stem}.mp4")], check=True)
    wav = OUT / "sound" / "harbour-pad.wav"
    samples = (music() * 32767).astype("<i2")
    with wave.open(str(wav), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(samples.tobytes())
    subprocess.run([args.ffmpeg, "-v", "error", "-y", "-i", str(wav), "-map_metadata", "-1", "-codec:a", "libmp3lame",
                    "-b:a", "64k", "-ac", "1", str(OUT / "sound" / "harbour-pad.mp3")], check=True)
    wav.unlink()
    manifest = {
        "schema": "film-suite.sample-project/1",
        "name": "Sample film",
        "licence": LICENCE,
        "rate": {"num": RATE, "den": 1},
        "format": {"width": W, "height": H},
        "script": "script.fountain",
        "shots": [{"picture": f"pictures/{stem}.jpg", "clip": f"clips/{stem}.mp4", "label": label, "duration_frames": SHOT_FRAMES,
                   "details": DETAILS[n]} for n, (stem, label) in enumerate(SHOTS)],
        "music": "sound/harbour-pad.mp3",
    }
    (OUT / "sample.json").write_text(json.dumps(manifest, indent=1) + "\n", encoding="utf-8", newline="\n")
    # Start's Sample film tile shows the first shot before any copy exists: a 320x180 JPEG (no metadata) as a data URL module.
    import base64, io
    thumb = io.BytesIO()
    with Image.open(sources[0]) as first:
        first.convert("RGB").resize((320, 180), Image.LANCZOS).save(thumb, format="JPEG", quality=80, optimize=True)
    COVER.write_text("// GENERATED by catalog/make-sample-film.py (the Sample film's first shot, AI-generated with Krea 2 Turbo) - do not edit\n"
                     f"export const SAMPLE_COVER = 'data:image/jpeg;base64,{base64.b64encode(thumb.getvalue()).decode()}'\n",
                     encoding="utf-8", newline="\n")
    total = sum(p.stat().st_size for p in OUT.rglob("*") if p.is_file())
    print(json.dumps({"out": OUT.relative_to(REPO).as_posix(), "bytes": total}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
