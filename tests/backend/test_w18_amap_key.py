"""Lane w18-amap item 3 (AUD-134): the key is right or not claimed as sure.

Reference: Mixed In Key / Rekordbox (key with confidence; never a wrong key stated as certain).  Fixtures are rendered
with numpy here (no audio in the repo): I-vi-IV-V in C major and i-VI-III-VII in A minor (the same four chords' notes,
a relative pair), each with drum noise and a kick, ending on its tonic chord.  On base (Krumhansl profile on mean
chroma) the A minor song reads C major and every confidence is ~0.5.  The UI calls a key sure at >= 0.6
(music-layers.js MUSIC_KEY_SURE); the backend's KEY_SURE is the same gate.
"""
from __future__ import annotations

import importlib.util

import numpy as np
import pytest

from tests.backend.helpers import repository_root

SR = 22050


def _ma():
    path = repository_root() / "backend" / "film-suite" / "dashboard" / "music_analysis.py"
    spec = importlib.util.spec_from_file_location("music_analysis_w18_key", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _song(chords, bpm=116, bars=17, seed=0, detune_cents=0.0):
    rng = np.random.default_rng(seed)
    spb = 60 / bpm
    bar = 4 * spb
    y = np.zeros(int(bars * bar * SR))
    ratio = 2 ** (detune_cents / 1200)
    for b in range(bars):
        root, tones = chords[b % len(chords)] if b < bars - 1 else chords[0]
        s, e = int(b * bar * SR), int((b + 1) * bar * SR)
        t = np.arange(e - s) / SR
        for m in tones:
            f = 440 * 2 ** ((m - 69) / 12) * ratio
            for h in (1, 2, 3):
                y[s:e] += 0.12 / h * np.sin(2 * np.pi * f * h * t)
        y[s:e] += 0.25 * np.sin(2 * np.pi * 440 * 2 ** ((root - 69) / 12) * ratio * t)
        for k in range(4):
            o, n = s + int(k * spb * SR), int(0.08 * SR)
            env = np.exp(-np.arange(n) / (0.02 * SR))
            y[o:o + n] += 0.3 * rng.standard_normal(n) * env
            y[o:o + n] += 0.5 * np.sin(2 * np.pi * 55 * np.arange(n) / SR) * np.exp(-np.arange(n) / (0.03 * SR))
    return (y / np.abs(y).max() * 0.8).astype(np.float32)


C_MAJOR = [(48, [60, 64, 67]), (45, [57, 60, 64]), (41, [53, 57, 60]), (43, [55, 59, 62])]   # C Am F G
A_MINOR = [(45, [57, 60, 64]), (41, [53, 57, 60]), (48, [60, 64, 67]), (43, [55, 59, 62])]   # Am F C G


@pytest.fixture(scope="module")
def ma():
    return _ma()


def test_c_major_progression_reads_c_major(ma):
    key, mode, conf = ma._key_mode(_song(C_MAJOR), SR, 512)
    assert (key, mode) == ("C", "major"), (key, mode, conf)


def test_a_minor_progression_reads_a_minor_never_its_relative(ma):
    key, mode, conf = ma._key_mode(_song(A_MINOR, seed=1), SR, 512)
    assert (key, mode) == ("A", "minor"), (key, mode, conf)


def test_detuned_recording_keeps_its_key(ma):
    # A recording 20 cents flat (song B measures -0.21 semitones): the chroma is tuning-corrected.
    key, mode, _conf = ma._key_mode(_song(C_MAJOR, seed=2, detune_cents=-20), SR, 512)
    assert (key, mode) == ("C", "major")


def test_never_sure_when_the_profile_and_the_tonic_disagree(ma):
    # The chords of C major, but the song ends on G and leans on G in the bass: G major or C major may be named, never
    # with a sure confidence.
    G_END = [(43, [55, 59, 62]), (48, [60, 64, 67]), (45, [57, 60, 64]), (41, [53, 57, 60])]
    key, mode, conf = ma._key_mode(_song(G_END, seed=3, bars=9), SR, 512)
    assert (key, mode) in {("C", "major"), ("G", "major")}
    if (key, mode) != ("G", "major"):
        assert conf < ma.KEY_SURE


def test_silence_claims_nothing(ma):
    assert ma._key_mode(np.zeros(SR * 4, dtype=np.float32), SR, 512)[2] == 0.0


def test_key_sure_gate_matches_the_page():
    src = (repository_root() / "desktop" / "film-suite" / "src" / "music" / "pro" / "music-layers.js").read_text(encoding="utf-8")
    assert "const MUSIC_KEY_SURE = 0.6" in src and _ma().KEY_SURE == 0.6


def test_a_stored_analysis_gets_its_key_read_again_from_its_audio(ma, tmp_path, monkeypatch):
    import json
    import soundfile as sf
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    d = ma._cache_dir()
    sha = "a" * 64
    sf.write(str(d / f"{sha}.wav"), _song(A_MINOR, seed=4), SR)
    old = {k: None for k in ma._REQUIRED_TOP_LEVEL_KEYS}
    old.update({"schema": ma.SCHEMA, "source_sha256": sha, "key": "C", "mode": "major", "key_confidence": 0.508})
    (d / f"{sha}.json").write_text(json.dumps(old), encoding="utf-8")
    got = ma.cached_analysis(tmp_path / "song.mp3", sha)
    assert (got["key"], got["mode"]) == ("A", "minor") and "key_method" not in got     # the v6 contract stays as it is
    assert json.loads((d / f"{sha}.json").read_text(encoding="utf-8"))["key"] == "A"   # kept
    assert (d / f"{sha}.json.key").read_text(encoding="utf-8") == ma.KEY_METHOD


def test_the_engine_analysis_the_page_opens_gets_its_key_read_again(ma, tmp_path, monkeypatch):
    # /music/open reads stored_engine_analysis (<sha>.<engine>.json); the page's key comes from there (bench finding).
    import json
    import soundfile as sf
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    d = ma._cache_dir()
    sha = "b" * 64
    sf.write(str(d / f"{sha}.wav"), _song(A_MINOR, seed=5), SR)
    old = {k: None for k in ma._REQUIRED_TOP_LEVEL_KEYS}
    old.update({"schema": ma.SCHEMA, "source_sha256": sha, "key": "C", "mode": "major", "key_confidence": 0.508})
    old["engine"] = {"id": ma.FALLBACK_ENGINE_ID}
    engine = ma.analysis_engine_choice(old)
    (d / f"{sha}.{engine}.json").write_text(json.dumps(old), encoding="utf-8")
    got = ma.stored_engine_analysis(tmp_path / "song.mp3", engine, sha)
    assert (got["key"], got["mode"]) == ("A", "minor")
    assert "key_method" not in json.loads((d / f"{sha}.{engine}.json").read_text(encoding="utf-8"))
    assert (d / f"{sha}.{engine}.json.key").read_text(encoding="utf-8") == ma.KEY_METHOD
