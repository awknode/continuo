"""
unittest suite for the flux3 music-analysis module (ported synthetic subset).

This is the portable Task-0 port of the authoritative offline analyzer suite.
It contains ONLY the synthetic Flux3MusicAnalysisTests (click tracks, tempo
changes, sine sweeps, muxed cover art), which run entirely offline against
self-synthesised fixtures and never depend on network access or real audio.

The source suite's Flux3RealTrackRegressionTests (which pinned behaviour
against the artist's real reference tracks on disk) is intentionally NOT
ported here: it carries private paths/metadata and network/file dependencies
that do not belong in the worktree. A single MusicV6SuiteProvenanceTests case
records and verifies the provenance of this port (normalized source hash,
exact 59 inherited names, names-list hash, and absence of the real-track
class) without requiring the external source file at runtime.

The engine under test is loaded via importlib from the worktree at
backend/film-suite/dashboard/music_analysis.py (byte-equivalent, after LF
normalization, to the source suite's analysis.py).

Run with:
    python -m unittest tests.backend.test_music_analysis_v6 -v
"""

from __future__ import annotations

import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import librosa
import numpy as np
import soundfile as sf

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import importlib.util, os
_ENGINE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "backend", "film-suite", "dashboard", "music_analysis.py")
_spec = importlib.util.spec_from_file_location("flux3_music_analysis_v6_engine", os.path.abspath(_ENGINE))
music_analysis = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(music_analysis)

FFMPEG = music_analysis.FFMPEG
SR = 44100


def _click_track(bpm: float, duration: float, sr: int = SR, stereo: bool = False) -> np.ndarray:
    """A synthetic percussive click track at an exact BPM.

    Each beat is a short exponentially-decaying noise burst (broadband, so
    onset detection picks it up reliably), on a near-silent bed.
    """
    rng = np.random.RandomState(0)
    n = int(duration * sr)
    y = np.zeros(n, dtype=np.float32)
    beat_period = 60.0 / bpm
    click_len = int(0.02 * sr)
    envelope = np.exp(-np.linspace(0, 25, click_len)).astype(np.float32)
    t = 0.0
    while t < duration:
        start = int(t * sr)
        end = min(start + click_len, n)
        seg_len = end - start
        if seg_len > 0:
            burst = rng.uniform(-1, 1, seg_len).astype(np.float32) * envelope[:seg_len]
            y[start:end] += burst
        t += beat_period
    y = 0.8 * y / (np.max(np.abs(y)) + 1e-9)
    if stereo:
        left = y
        right = np.roll(y, 3) * 0.95
        return np.stack([left, right], axis=1)
    return y


def _accented_click_track(
    bpm: float, duration: float, meter: int = 4, accent: float = 2.4, sr: int = SR
) -> np.ndarray:
    """Like _click_track, but the first beat of every `meter`-beat bar is
    louder.

    _click_track's beats are all the same amplitude by design -- genuinely
    metrically ambiguous, since there is no accent for a downbeat/meter
    detector to fold onto. This fixture gives _infer_meter and _downbeats
    real signal to find, so meter inference can be regression-tested
    against a known ground truth.
    """
    # Same broadband burst shape reused at every beat (only scaled by the
    # per-beat amplitude), rather than a fresh random draw per click. A
    # fresh random burst per beat adds beat-to-beat noise energy
    # comparable to (or larger than) the accent signal itself once you
    # look at onset_strength's logarithmic response to the accent ratio,
    # which swamps the very phase-folding signal this fixture exists to
    # provide; reusing one fixed burst shape makes amplitude the *only*
    # thing that varies beat to beat, which is what an accent/meter
    # detector is actually supposed to pick up on.
    rng = np.random.RandomState(2)
    n = int(duration * sr)
    y = np.zeros(n, dtype=np.float32)
    beat_period = 60.0 / bpm
    click_len = int(0.02 * sr)
    envelope = np.exp(-np.linspace(0, 25, click_len)).astype(np.float32)
    burst_shape = (rng.uniform(-1, 1, click_len).astype(np.float32) * envelope)
    t = 0.0
    beat_i = 0
    while t < duration:
        start = int(t * sr)
        end = min(start + click_len, n)
        seg_len = end - start
        if seg_len > 0:
            amp = accent if beat_i % meter == 0 else 1.0
            y[start:end] += burst_shape[:seg_len] * amp
        t += beat_period
        beat_i += 1
    y = 0.8 * y / (np.max(np.abs(y)) + 1e-9)
    return y


def _tempo_change_track(bpm1: float, bpm2: float, half_duration: float, sr: int = SR) -> np.ndarray:
    a = _click_track(bpm1, half_duration, sr=sr)
    b = _click_track(bpm2, half_duration, sr=sr)
    return np.concatenate([a, b])


def _sparse_intro_then_hit(bpm: float, quiet_duration: float, loud_duration: float,
                            sr: int = SR) -> np.ndarray:
    """quiet_duration seconds of near-silent noise, then a loud click track.

    Used to test the "first strong hit" summary line: it should fire near
    the quiet->loud boundary, not at the single loudest onset wherever
    that happens to be.
    """
    rng = np.random.RandomState(1)
    n_quiet = int(quiet_duration * sr)
    quiet = (rng.uniform(-1, 1, n_quiet) * 0.003).astype(np.float32)
    loud = _click_track(bpm, loud_duration, sr=sr)
    return np.concatenate([quiet, loud])


def _two_harmonic_sections_track(bpm: float, seg_duration: float, sr: int = SR) -> np.ndarray:
    """Two back-to-back sections with distinct harmonic content (a sustained
    pad at one pitch, then a sustained pad a fifth up) on top of the same
    click track, so a real, locatable structural boundary exists at
    seg_duration seconds -- for testing that section-boundary confidence
    genuinely varies rather than being a hardcoded constant."""
    clicks_a = _click_track(bpm, seg_duration, sr=sr)
    clicks_b = _click_track(bpm, seg_duration, sr=sr)
    t = np.linspace(0, seg_duration, int(seg_duration * sr), endpoint=False)
    pad_a = 0.25 * (
        np.sin(2 * np.pi * 220.0 * t) + 0.5 * np.sin(2 * np.pi * 440.0 * t)
    ).astype(np.float32)
    pad_b = 0.25 * (
        np.sin(2 * np.pi * 330.0 * t) + 0.5 * np.sin(2 * np.pi * 660.0 * t)
    ).astype(np.float32)
    section_a = clicks_a + pad_a
    section_b = clicks_b + pad_b
    y = np.concatenate([section_a, section_b])
    y = 0.8 * y / (np.max(np.abs(y)) + 1e-9)
    return y


def _sine_sweep(f0: float, f1: float, duration: float, sr: int = SR) -> np.ndarray:
    n = int(duration * sr)
    t = np.linspace(0, duration, n, endpoint=False)
    phase = 2 * np.pi * (f0 * t + (f1 - f0) * t * t / (2 * duration))
    y = 0.5 * np.sin(phase)
    return y.astype(np.float32)


def _write_wav(path: Path, y: np.ndarray, sr: int = SR) -> None:
    sf.write(str(path), y, sr)


def _run_ffmpeg(args: list[str]) -> None:
    proc = subprocess.run(
        [FFMPEG, "-v", "error", "-y", *args],
        capture_output=True,
        text=True,
        encoding="utf-8",
        timeout=120,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"ffmpeg fixture setup failed: {proc.stderr}")


class Flux3MusicAnalysisTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmpdir = Path(tempfile.mkdtemp(prefix="flux3_music_tests_"))

        # Point the cache at an isolated dir so tests don't pollute (or read
        # stale state from) the real %LOCALAPPDATA% cache.
        cls._cache_env_patch = mock.patch.dict(
            os.environ, {"LOCALAPPDATA": str(cls.tmpdir / "localappdata")}
        )
        cls._cache_env_patch.start()

        # 1) 30s click track at a known BPM (120 -> exact bar = 2.0s)
        cls.click_120_path = cls.tmpdir / "click_120.wav"
        _write_wav(cls.click_120_path, _click_track(120.0, 30.0))

        # 2) deliberate tempo change: 100 BPM -> 160 BPM
        cls.tempo_change_path = cls.tmpdir / "tempo_change.wav"
        _write_wav(cls.tempo_change_path, _tempo_change_track(100.0, 160.0, 15.0))

        # 3) stereo click track (exercises the ffmpeg -ac 1 downmix path)
        cls.stereo_path = cls.tmpdir / "stereo_click.wav"
        _write_wav(cls.stereo_path, _click_track(128.0, 20.0, stereo=True))

        # 4) very short file (2s) -- must fail cleanly
        cls.short_path = cls.tmpdir / "short_2s.wav"
        _write_wav(cls.short_path, _sine_sweep(440, 440, 2.0))

        # 5) no percussion: a slow sine sweep, 20s
        cls.sweep_path = cls.tmpdir / "sweep_20s.wav"
        _write_wav(cls.sweep_path, _sine_sweep(80, 4000, 20.0))

        # 6) mp3 with an embedded cover image (mjpeg attached_pic stream)
        cls.mp3_plain_path = cls.tmpdir / "click_128.mp3"
        click_128 = cls.tmpdir / "click_128.wav"
        _write_wav(click_128, _click_track(128.0, 20.0))
        _run_ffmpeg(["-i", str(click_128), "-codec:a", "libmp3lame", "-qscale:a", "4",
                     str(cls.mp3_plain_path)])

        cls.cover_image_path = cls.tmpdir / "cover.jpg"
        _run_ffmpeg([
            "-f", "lavfi", "-i", "color=c=blue:s=64x64:d=1",
            "-frames:v", "1", str(cls.cover_image_path),
        ])

        cls.mp3_with_cover_path = cls.tmpdir / "click_128_with_cover.mp3"
        _run_ffmpeg([
            "-i", str(cls.mp3_plain_path),
            "-i", str(cls.cover_image_path),
            "-map", "0:a", "-map", "1:v",
            "-codec:a", "copy", "-codec:v", "mjpeg",
            "-disposition:v:0", "attached_pic",
            str(cls.mp3_with_cover_path),
        ])

        # 7) sparse intro then a loud hit -- "first strong hit" wording test
        cls.sparse_intro_path = cls.tmpdir / "sparse_intro_then_hit.wav"
        _write_wav(cls.sparse_intro_path, _sparse_intro_then_hit(120.0, 6.0, 14.0))

        # 8) two harmonically-distinct sections -- boundary confidence must
        # genuinely vary, not be a hardcoded constant
        cls.two_section_path = cls.tmpdir / "two_sections.wav"
        _write_wav(cls.two_section_path, _two_harmonic_sections_track(120.0, 20.0))

        # 9) non-ASCII path fixture for cache round-trip test
        cls.nonascii_dir = cls.tmpdir / "café_ünïcödé_测试"
        cls.nonascii_dir.mkdir(parents=True, exist_ok=True)
        cls.nonascii_path = cls.nonascii_dir / "tràck_日本語.wav"
        shutil.copyfile(cls.click_120_path, cls.nonascii_path)

        # 10) accented click tracks with a genuine downbeat accent -- for
        # regression-testing meter inference against a known ground truth
        # (the plain click track is metrically ambiguous by design). 60s
        # (~120-150 beats) rather than 40s: onset_strength's logarithmic
        # response compresses the accent's linear amplitude ratio into a
        # much smaller onset-envelope difference than the ratio suggests,
        # so _infer_meter's phase-folding needs enough beats to average
        # that signal out from beat-to-beat variance reliably.
        cls.accented_4_4_path = cls.tmpdir / "accented_120_4_4.wav"
        _write_wav(cls.accented_4_4_path, _accented_click_track(120.0, 60.0, meter=4))
        cls.accented_3_4_path = cls.tmpdir / "accented_150_3_4.wav"
        _write_wav(cls.accented_3_4_path, _accented_click_track(150.0, 60.0, meter=3))

        # 11) a much longer two-section track (200s, one real transition)
        # -- to prove section count is content-driven, not duration-driven
        # (the old duration-only formula forces the 8-section cap on
        # anything this long, regardless of real structure).
        cls.long_two_section_path = cls.tmpdir / "long_two_sections.wav"
        _write_wav(cls.long_two_section_path, _two_harmonic_sections_track(120.0, 100.0))

    @classmethod
    def tearDownClass(cls):
        cls._cache_env_patch.stop()
        shutil.rmtree(cls.tmpdir, ignore_errors=True)

    # ---- core feature extraction -----------------------------------

    def test_click_track_tempo_detected_within_tolerance(self):
        result = music_analysis.analyze(self.click_120_path)
        bpm = result["tempo_global"]["bpm"]
        # allow tempo-tracker octave errors (bpm/2, bpm*2) as well as the
        # true tempo, within a few BPM tolerance
        candidates = [120.0, 60.0, 240.0]
        closest = min(candidates, key=lambda c: abs(c - bpm))
        self.assertLessEqual(
            abs(bpm - closest), 4.0,
            f"detected bpm {bpm} not close to any of {candidates}",
        )
        self.assertGreater(result["tempo_global"]["confidence"], 0.0)
        self.assertGreater(len(result["beats"]), 10)

    def test_integer_spans_120bpm_all_bars_clean_and_sorted_by_bars(self):
        # At exactly 120 BPM, 4/4 bar = 2.0s exactly, so EVERY bar count
        # 3..10 lands clean (drift 0) within [5, 20]s. All are tied at zero
        # drift, so the tie-break is ascending bar count, regardless of
        # the `conventional` tag -- a shot is not a phrase, so
        # conventional-ness is descriptive, not a sort key.
        spans = music_analysis._integer_spans(120.0)
        conventional_bars = {3, 4, 6, 8}
        got_bars = [s["bars"] for s in spans]
        self.assertEqual(got_bars, sorted(got_bars))
        for s in spans:
            if s["bars"] in range(3, 11):
                self.assertEqual(s["seconds"], s["bars"] * 2)
                self.assertEqual(s["drift_ms"], 0.0)
                self.assertEqual(s["drift_frames"], 0.0)
                self.assertEqual(s["direction"], "exact")
                self.assertTrue(s["clean"])
                self.assertEqual(s["conventional"], s["bars"] in conventional_bars)

    def test_integer_spans_128bpm_matches_known_example(self):
        # bar @ 128 BPM = 1.875s; 8 bars = 15.0s exactly (per spec example),
        # and 8 is a conventional (power-of-two) phrase length.
        spans = music_analysis._integer_spans(128.0)
        eight_bar = next((s for s in spans if s["bars"] == 8), None)
        self.assertIsNotNone(eight_bar)
        self.assertEqual(eight_bar["seconds"], 15)
        self.assertLess(eight_bar["drift_ms"], 1.0)
        self.assertTrue(eight_bar["clean"])
        self.assertTrue(eight_bar["conventional"])

    def test_integer_spans_140bpm_finds_unconventional_span_ranked_first(self):
        # bar @ 140 BPM = 12/7 s exactly; 7 bars = 12.000s exactly
        # (7 * 12/7 = 12). The corrected plan (plan item #1.1, as corrected)
        # confirms this: 140 BPM is NOT an empty case, it's an
        # *unconventional* (non power-of-two) clean span. It must be
        # reported, and -- since it's the only zero-drift candidate -- rank
        # first even though other (drifted) bar counts are also returned.
        spans = music_analysis._integer_spans(140.0)
        self.assertGreater(len(spans), 1)  # never just the single clean hit
        self.assertEqual(
            spans[0],
            {
                "bars": 7, "seconds": 12, "drift_ms": 0.0, "drift_frames": 0.0,
                "direction": "exact", "clean": True, "conventional": False,
            },
        )

    def test_integer_spans_100bpm_matches_plan_table(self):
        # bar @ 100 BPM = 2.4s; 5 bars = 12.0s exactly (multiples of 5),
        # per the corrected plan table. 5 is not a conventional bar count.
        # Ranks first because it's the only exact hit; other bar counts in
        # range are still present, just further down.
        spans = music_analysis._integer_spans(100.0)
        self.assertGreater(len(spans), 1)
        self.assertEqual(
            spans[0],
            {
                "bars": 5, "seconds": 12, "drift_ms": 0.0, "drift_frames": 0.0,
                "direction": "exact", "clean": True, "conventional": False,
            },
        )

    def test_integer_spans_150bpm_finds_two_unconventional_spans(self):
        # bar @ 150 BPM = 1.6s; 5 bars = 8.0s and 10 bars = 16.0s, both exact
        # and both unconventional (5 and 10 are not powers of two / 3x
        # powers of two). Both rank ahead of every drifted candidate.
        spans = music_analysis._integer_spans(150.0)
        self.assertEqual(
            spans[:2],
            [
                {
                    "bars": 5, "seconds": 8, "drift_ms": 0.0, "drift_frames": 0.0,
                    "direction": "exact", "clean": True, "conventional": False,
                },
                {
                    "bars": 10, "seconds": 16, "drift_ms": 0.0, "drift_frames": 0.0,
                    "direction": "exact", "clean": True, "conventional": False,
                },
            ],
        )

    def test_integer_spans_110bpm_never_empty_returns_ranked_candidates(self):
        # 110 BPM (bar = 2.181818s) has no bar count in [5, 20]s that lands
        # exactly, or even within one frame -- but the feature must never
        # go silent just because nothing is "clean". The best (lowest-drift)
        # candidate is 5 bars -> 11s, 90.9ms (~2.18 frames) early, hand-
        # verified: 5 * 2.181818 = 10.909091, rounds to 11.
        spans = music_analysis._integer_spans(110.0)
        self.assertGreater(len(spans), 0)
        best = spans[0]
        self.assertEqual(best["bars"], 5)
        self.assertEqual(best["seconds"], 11)
        self.assertAlmostEqual(best["drift_ms"], 90.91, delta=0.1)
        self.assertEqual(best["direction"], "early")
        self.assertFalse(best["clean"])

    def test_integer_spans_never_empty_across_realistic_tempo_range(self):
        # Measured on real tracks: 117 BPM and 123 BPM have nothing clean
        # in range. The tool must still answer with ranked candidates, not
        # silence, for every plausible song tempo.
        for bpm in (117.0, 123.0, 127.7, 90.0, 200.0):
            spans = music_analysis._integer_spans(bpm)
            self.assertGreater(len(spans), 0, f"bpm={bpm} returned no candidates")

    def test_integer_spans_123bpm_matches_coordinator_worked_example(self):
        # Hand-verified worked example: bar @ 123 BPM = 1.951219512s,
        # 3 bars = 5.853659s, rounds to 6s -> 0.146341s = 3.51 frames
        # early, and not clean (over one frame of drift).
        spans = music_analysis._integer_spans(123.0)
        three_bar = next(s for s in spans if s["bars"] == 3)
        self.assertEqual(three_bar["seconds"], 6)
        self.assertEqual(three_bar["direction"], "early")
        self.assertAlmostEqual(three_bar["drift_frames"], 3.51, delta=0.02)
        self.assertFalse(three_bar["clean"])

    def test_integer_spans_zero_bpm_is_empty(self):
        self.assertEqual(music_analysis._integer_spans(0.0), [])

    def test_integer_spans_sorted_by_drift_then_bars(self):
        for bpm in (110.0, 117.0, 120.0, 123.0, 140.0, 150.0):
            spans = music_analysis._integer_spans(bpm)
            keys = [(abs(s["drift_ms"]), s["bars"]) for s in spans]
            self.assertEqual(keys, sorted(keys), f"not sorted for bpm={bpm}")

    def test_integer_spans_drift_frames_consistent_with_drift_ms(self):
        frame_ms = 1000.0 / 24.0
        for bpm in (100.0, 110.0, 117.0, 123.0, 128.0, 140.0, 150.0):
            for s in music_analysis._integer_spans(bpm):
                self.assertAlmostEqual(
                    s["drift_frames"], s["drift_ms"] / frame_ms, delta=0.01
                )
                self.assertEqual(s["clean"], abs(s["drift_ms"]) < frame_ms)
                if s["drift_ms"] > 1e-9:
                    self.assertEqual(s["direction"], "early")
                elif s["drift_ms"] < -1e-9:
                    self.assertEqual(s["direction"], "late")
                else:
                    self.assertEqual(s["direction"], "exact")

    def test_is_conventional_bar_count(self):
        for bars in (1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64):
            self.assertTrue(music_analysis._is_conventional_bar_count(bars), bars)
        for bars in (5, 7, 9, 10, 11, 13, 20, 25, 50):
            self.assertFalse(music_analysis._is_conventional_bar_count(bars), bars)

    # ---- brightness (log-scale perceptual mapping, defect 5) --------

    def test_brightness_word_thresholds_from_measured_real_track_hz(self):
        # Real centroids measured on the artist's three tracks. Under the
        # old Nyquist-fraction normalisation all three fell below 0.31 and
        # were unreachable-"dark"; the log-scale mapping must separate them
        # correctly: quiet solo piano reads dark, both electronic/hyperpop
        # tracks read bright.
        self.assertEqual(music_analysis._brightness_word(692.55), "dark")
        self.assertEqual(music_analysis._brightness_word(2795.66), "bright")
        self.assertEqual(music_analysis._brightness_word(3344.73), "bright")

    def test_brightness_word_differs_an_octave_apart(self):
        # 500 Hz and 1000 Hz are exactly one octave apart. Hand-verified:
        # norm(500) = ln(500/200)/ln(5000/200) = 0.2849 -> dark;
        # norm(1000) = ln(1000/200)/ln(5000/200) = 0.5002 -> warm.
        # These must not collapse to the same word.
        low_word = music_analysis._brightness_word(500.0)
        high_word = music_analysis._brightness_word(1000.0)
        self.assertNotEqual(low_word, high_word)
        self.assertEqual(low_word, "dark")
        self.assertEqual(high_word, "warm")

    def test_brightness_normalized_is_log_scale_not_nyquist_fraction(self):
        # A Nyquist-fraction normalisation at sr=22050 would give
        # 3344.73 / 11025 = 0.303 -- comfortably "dark" under any sane
        # threshold. The log-scale mapping must give something much
        # higher for the same Hz value.
        norm = music_analysis._brightness_normalized_from_hz(3344.73)
        nyquist_fraction = 3344.73 / 11025.0
        self.assertGreater(norm, nyquist_fraction + 0.3)

    def test_brightness_end_to_end_on_synthesized_tones(self):
        # A steady low tone must read as (or near) dark, and a steady much
        # higher tone must read distinctly brighter -- exercised through
        # the actual _brightness() spectral-centroid path, not just the
        # word-mapping helper.
        low_tone = _sine_sweep(300.0, 300.0, 6.0)
        high_tone = _sine_sweep(3500.0, 3500.0, 6.0)
        low_hz, _ = music_analysis._brightness(low_tone, SR)
        high_hz, _ = music_analysis._brightness(high_tone, SR)
        self.assertLess(low_hz, high_hz)
        self.assertNotEqual(
            music_analysis._brightness_word(low_hz),
            music_analysis._brightness_word(high_hz),
        )

    # ---- tempo precision refinement (defect 6) -----------------------

    def test_refine_tempo_comb_sharpens_hop_quantized_estimate(self):
        # A click track at a precise, non-hop-aligned BPM: the coarse
        # hop=512 estimate is quantized to a couple of percent, but the
        # comb-filter refinement (fine hop=128) must land within a small
        # fraction of a BPM of the true value.
        true_bpm = 127.7
        y = _click_track(true_bpm, 24.0)
        refined_bpm, score, extra = music_analysis._refine_tempo_comb(y, SR, 128.0)
        self.assertGreater(score, 0.0)
        self.assertLess(abs(refined_bpm - true_bpm), 0.2)

    def test_global_tempo_returns_four_tuple_with_extra_dict(self):
        y = _click_track(120.0, 20.0)
        result = music_analysis._global_tempo(y, SR, 512)
        self.assertEqual(len(result), 4)
        bpm, confidence, beat_frames, extra = result
        self.assertGreater(bpm, 0.0)
        self.assertIsInstance(extra, dict)

    def test_global_tempo_prefers_comb_refined_bpm_when_available(self):
        y = _click_track(120.0, 20.0)
        with mock.patch.object(
            music_analysis, "_refine_tempo_comb", return_value=(133.0, 5.0, {})
        ):
            bpm, confidence, beat_frames, extra = music_analysis._global_tempo(y, SR, 512)
        self.assertEqual(bpm, 133.0)

    def test_global_tempo_lowers_confidence_when_refined_disagrees_with_beat_grid(self):
        # If the precise comb-filter estimate and the coarse beat-grid
        # estimate disagree by more than ~1%, that disagreement is real
        # information and confidence must drop rather than silently
        # picking one value.
        y = _click_track(120.0, 20.0)

        with mock.patch.object(
            music_analysis, "_refine_tempo_comb", return_value=(120.05, 5.0, {})
        ):
            _, confidence_agree, _, _ = music_analysis._global_tempo(y, SR, 512)

        with mock.patch.object(
            music_analysis, "_refine_tempo_comb", return_value=(160.0, 5.0, {})
        ):
            _, confidence_disagree, _, _ = music_analysis._global_tempo(y, SR, 512)

        self.assertLess(confidence_disagree, confidence_agree)

    def test_analyze_surfaces_triplet_bpm_when_comb_filter_finds_one(self):
        with mock.patch.object(
            music_analysis, "_refine_tempo_comb",
            return_value=(127.7, 5.0, {"triplet_bpm": 170.27}),
        ):
            result = music_analysis.analyze(self.click_120_path)
        self.assertEqual(result["tempo_global"].get("triplet_bpm"), 170.27)

    def test_tempo_change_track_analyzes_without_crashing(self):
        result = music_analysis.analyze(self.tempo_change_path)
        self.assertGreater(len(result["tempo_curve"]), 0)
        self.assertIn("bpm", result["tempo_global"])
        # tempo curve should show meaningful variation somewhere across
        # the track, since the underlying tempo genuinely changes
        bpms = [p["bpm"] for p in result["tempo_curve"]]
        self.assertGreater(max(bpms) - min(bpms), 0.0)

    def test_stereo_file_is_downmixed_and_analyzed(self):
        result = music_analysis.analyze(self.stereo_path)
        self.assertEqual(result["sample_rate"], music_analysis.TARGET_SR)
        self.assertGreater(result["duration"], 15.0)

    def test_very_short_file_fails_cleanly(self):
        with self.assertRaises(music_analysis.MusicAnalysisError) as ctx:
            music_analysis.analyze(self.short_path)
        msg = str(ctx.exception)
        self.assertIn("short", msg.lower())

    def test_no_percussion_sine_sweep_does_not_crash_and_reports_low_confidence(self):
        result = music_analysis.analyze(self.sweep_path)
        self.assertIsInstance(result, dict)
        # a pure sine sweep has no rhythmic content, so the downbeat-phase
        # heuristic should not be reporting high confidence
        self.assertLessEqual(result["downbeat_confidence"], 0.65)
        self.assertIn("tempo_global", result)

    def test_pulseless_audio_reports_no_tempo_not_a_phantom_bpm(self):
        # Regression test: an ambient/pulseless track used to be able to
        # report a confident-looking tempo (measured on real material: an
        # ambient track with no beat came back as 132.87 BPM at confidence
        # 0.61 -- the highest confidence in the whole battery). A pure sine
        # sweep has no periodic onset structure at all, so the honest
        # answer is "no detectable tempo": bpm null, confidence 0, and
        # every bar-based output suppressed rather than drawn on a grid
        # that isn't there.
        result = music_analysis.analyze(self.sweep_path)
        self.assertIsNone(result["tempo_global"]["bpm"])
        self.assertEqual(result["tempo_global"]["confidence"], 0.0)
        self.assertEqual(result["beats"], [])
        self.assertEqual(result["downbeats"], [])
        self.assertEqual(result["downbeat_confidence"], 0.0)
        self.assertIsNone(result["meter"]["value"])
        self.assertEqual(result["integer_spans"], [])

    def test_global_tempo_returns_none_for_pure_noise_below_pulse_floor(self):
        # Direct unit check of the pulse-presence floor: a signal with no
        # repeating structure at all has no periodic onset pattern for a
        # comb filter to lock onto, so _global_tempo must report
        # (None, 0.0, ...) rather than inventing a BPM from whatever the
        # coarse autocorrelation stage happened to prefer.
        #
        # Raw broadband white noise turns out to be a poor stand-in here:
        # redrawing every sample independently gives it *maximal*
        # frame-to-frame spectral flux (onset_strength measures exactly
        # that), so it reads as "always onsetting" and can score above the
        # floor by the same raw-magnitude effect that makes a real strong
        # pulse score high -- not a meaningful test of "no pulse". A
        # monotonic sine sweep has no periodic content to align a comb to
        # (every window is unlike every other) while still being
        # continuous, non-silent audio, so it is the faithful "no rhythmic
        # pulse" fixture (already relied on by
        # test_pulseless_audio_reports_no_tempo_not_a_phantom_bpm via
        # analyze() -- this is the same fixture exercised directly against
        # _global_tempo as a unit-level check).
        y = _sine_sweep(80, 4000, 20.0, sr=SR)
        bpm, confidence, beat_frames, extra = music_analysis._global_tempo(y, SR, 512)
        self.assertIsNone(bpm)
        self.assertEqual(confidence, 0.0)
        self.assertEqual(len(beat_frames), 0)

    def test_pulse_score_floor_sits_between_measured_no_pulse_and_weak_pulse(self):
        # Pin against the coordinator's independent measurements (hop=128,
        # 60-200 BPM comb scan): ambient/pulseless material scored ~0.15,
        # a real-but-weak pulse (brushed drums, 5/4) scored ~0.31, clear
        # pulses scored 1.2+. The floor must separate the first from the
        # second so a quiet-but-genuine pulse still gets reported.
        self.assertGreater(music_analysis._PULSE_SCORE_FLOOR, 0.15)
        self.assertLess(music_analysis._PULSE_SCORE_FLOOR, 0.31)

    def test_resolve_octave_family_corrects_to_true_tempo_from_wrong_base(self):
        # Regression test: on real drum & bass material the engine reported
        # 113.33 BPM, unrelated by any metrical ratio to the true family
        # (68/85/170.02 measured independently). 113.33 * 1.5 = 170.0
        # exactly, mirroring that relationship -- starting the octave-family
        # search from the "wrong" 113.33-like base must land on the true
        # periodicity (170ish) because that is where the actual comb-filter
        # energy is, not stay stuck on the base.
        true_bpm = 170.0
        wrong_base_bpm = true_bpm / 1.5  # 113.33...
        y = _click_track(true_bpm, 20.0, sr=22050)
        fine_hop = 128
        onset_env = librosa.onset.onset_strength(y=y, sr=22050, hop_length=fine_hop)
        onset_frames = librosa.onset.onset_detect(
            onset_envelope=onset_env, sr=22050, hop_length=fine_hop
        )
        dt = fine_hop / 22050
        bpm, score, extra = music_analysis._resolve_octave_family(
            onset_env, onset_frames, dt, wrong_base_bpm, window_bpm=3.0, step_bpm=0.01
        )
        self.assertGreater(score, 0.0)
        # bpm should land near true_bpm (or an exact octave of it), not
        # stay near the wrong base.
        ratio = bpm / wrong_base_bpm
        nearest_family_ratio = min(
            music_analysis._OCTAVE_FAMILY_MULTIPLIERS, key=lambda m: abs(m - ratio)
        )
        self.assertAlmostEqual(ratio, nearest_family_ratio, delta=0.05)
        self.assertNotAlmostEqual(bpm, wrong_base_bpm, delta=5.0)

    def test_cover_art_mp3_is_decoded_via_vn(self):
        result_plain = music_analysis.analyze(self.mp3_plain_path)
        result_cover = music_analysis.analyze(self.mp3_with_cover_path)
        self.assertAlmostEqual(
            result_plain["duration"], result_cover["duration"], delta=0.5
        )
        self.assertGreater(result_cover["duration"], 15.0)

    # ---- confidences / schema shape ---------------------------------

    def test_every_estimate_field_present_with_confidence(self):
        result = music_analysis.analyze(self.click_120_path)
        self.assertIn("confidence", result["tempo_global"])
        self.assertIn("downbeat_confidence", result)
        self.assertIn("key_confidence", result)
        self.assertIn("meter", result)
        self.assertIn("confidence", result["meter"])
        for sec in result["sections"]:
            self.assertIn("confidence", sec)
        self.assertEqual(result["schema"], music_analysis.SCHEMA)

    # ---- meter inference (defect 11) ----------------------------------

    # fs-beat: on the librosa FALLBACK the phase-fold meter is only a candidate (Ballroom
    # calibration: no fold confidence had useful precision, beat_calibration.py), so the
    # accented tracks keep the right candidate but are not called "fixed".  The Beat This!
    # path that does fix them is covered in test_music_beat_engine.py.
    def test_infer_meter_detects_4_4_from_accented_click_track(self):
        result = music_analysis.analyze(self.accented_4_4_path)
        self.assertEqual(result["engine"]["id"], "librosa_v6")
        self.assertEqual(result["meter"]["status"], "ambiguous")
        self.assertEqual(result["meter"]["candidates"][0]["value"], 4)
        self.assertGreater(result["meter"]["confidence"], 0.0)

    def test_infer_meter_detects_3_4_from_accented_click_track(self):
        result = music_analysis.analyze(self.accented_3_4_path)
        self.assertEqual(result["meter"]["status"], "ambiguous")
        self.assertEqual(result["meter"]["candidates"][0]["value"], 3)

    def test_infer_meter_reports_ambiguity_for_metrically_flat_click_track(self):
        # Uniform beats contain tempo evidence but no bar-position evidence.
        # A professional artifact retains 4 as a low-confidence candidate,
        # but does not convert that prior into global downbeats or bar spans.
        result = music_analysis.analyze(self.click_120_path)
        self.assertIsNone(result["meter"]["value"])
        self.assertEqual(result["meter"]["status"], "ambiguous")
        self.assertEqual(result["meter"]["candidates"][0]["value"], 4)
        self.assertLess(result["meter"]["confidence"], 0.35)
        self.assertEqual(result["downbeats"], [])
        self.assertEqual(result["integer_spans"], [])

    def test_infer_meter_direct_unit_check_against_candidates(self):
        # Direct check of _infer_meter against a known accent every 5th
        # beat -- exercises a meter not equal to the old hardcoded default
        # (4) or the other fixtures (3, 4). Beat times come from real
        # beat-tracking (as the analyze() pipeline actually feeds
        # _infer_meter), not a hand-built arithmetic grid -- a 24s fixture
        # with an idealized grid was tried and is too short/unrealistic:
        # onset_strength's compressed accent signal needs ~120+ real
        # beats to average out beat-to-beat variance reliably (same
        # finding behind the 60s accented_4_4/accented_3_4 fixtures).
        sr = 22050
        hop = 512
        bpm = 140.0
        duration = 60.0
        y = _accented_click_track(bpm, duration, meter=5, sr=sr)
        tempo, beat_frames = librosa.beat.beat_track(y=y, sr=sr, hop_length=hop, trim=False)
        beat_times = librosa.frames_to_time(
            np.atleast_1d(beat_frames), sr=sr, hop_length=hop
        )
        meter, confidence = music_analysis._infer_meter(y, sr, hop, beat_times)
        self.assertEqual(meter, 5)
        self.assertGreater(confidence, 0.0)

    # ---- adaptive section count (defect 8) -----------------------------

    def test_estimate_section_count_from_synthetic_chroma_blocks(self):
        rng = np.random.RandomState(0)
        # min_sep_sec=6.0 at sr=22050/hop=512 is ~258 frames; blocks must be
        # wider than that so both real transitions clear the minimum
        # separation and get counted as two distinct peaks rather than
        # one being merged into the other.
        n_per_block = 320

        def block(vec):
            noise = rng.normal(scale=0.02, size=(12, n_per_block))
            return np.clip(np.array(vec).reshape(12, 1) + noise, 0, None).astype(np.float32)

        v1, v2, v3 = np.eye(12)[0], np.eye(12)[4], np.eye(12)[8]
        chroma = np.concatenate([block(v1), block(v2), block(v3)], axis=1)
        n_segments = music_analysis._estimate_section_count(chroma, sr=22050, hop_length=512)
        # 3 distinct blocks -> 2 real transitions -> ~3 segments, not
        # forced to a duration-based number and not the 8-cap.
        self.assertGreaterEqual(n_segments, 2)
        self.assertLessEqual(n_segments, 4)

    def test_estimate_section_count_is_one_for_uniform_chroma(self):
        # No real transitions anywhere -- must not force a minimum of 2
        # the way the old duration-only formula did. Exactly zero-noise
        # uniform chroma, not noise-perturbed: iid per-frame Gaussian
        # noise on every one of 2000 frames is an unrealistic worst case
        # (real chroma is strongly autocorrelated frame-to-frame, unlike
        # iid noise) and was found to spuriously produce 1-6 false peaks
        # depending on random seed even with the edge-padding fix in
        # _estimate_section_count -- a genuinely flat, unchanging chroma
        # is the actual case this test is meant to cover, and it is
        # deterministic (ptp(vals) < 1e-9 short-circuits to 1).
        chroma = np.tile(np.eye(12)[0].reshape(12, 1), (1, 2000)).astype(np.float32)
        n_segments = music_analysis._estimate_section_count(chroma, sr=22050, hop_length=512)
        self.assertEqual(n_segments, 1)

    def test_section_count_does_not_scale_with_duration_alone(self):
        # 200s track with exactly one real harmonic transition (two
        # back-to-back pads). The old duration-only formula
        # (round(200/30)+1 = 8) would force the 8-section cap on this
        # regardless of real structure; content-driven estimation must
        # not.
        result = music_analysis.analyze(self.long_two_section_path)
        self.assertGreaterEqual(len(result["sections"]), 2)
        self.assertLessEqual(len(result["sections"]), 4)

    def test_section_confidence_is_not_a_hardcoded_constant(self):
        # Regression test: section boundary confidence used to always come
        # back as a fixed 0.95 for every boundary regardless of evidence.
        # With two harmonically-distinct back-to-back sections, the real
        # boundary between them should be scored from a genuine novelty
        # curve, and the trivial track-start boundary must be None (not a
        # detected event, so no defensible confidence exists for it).
        result = music_analysis.analyze(self.two_section_path)
        sections = result["sections"]
        self.assertGreaterEqual(len(sections), 2)
        self.assertIsNone(sections[0]["confidence"])

        all_confidences = [s["confidence"] for s in result["sections"]]
        # It must not be the case that every non-None confidence is
        # identically the same fixed value (the old bug's signature).
        non_none = [c for c in all_confidences if c is not None]
        if len(non_none) >= 1:
            self.assertNotEqual(
                set(round(c, 2) for c in non_none), {0.95},
                "section confidence looks hardcoded to the old 0.95 constant",
            )

    def test_section_confidence_never_fabricated_for_trivial_track(self):
        # A track just over the analyzable-duration floor but still a
        # single, near-featureless loop reports confidence=None for its
        # (trivial) section rather than a placeholder number.
        y = _click_track(120.0, 9.0)
        p = self.tmpdir / "trivial_single_section.wav"
        _write_wav(p, y)
        result = music_analysis.analyze(p)
        for sec in result["sections"]:
            # every boundary here is either the trivial start or a
            # low-evidence forced split on a near-featureless loop -- none
            # of them should be presented as a confident, well-evidenced
            # boundary with a suspiciously round placeholder value.
            self.assertNotEqual(sec["confidence"], 0.95)

    # ---- accent strength normalisation --------------------------------

    def test_accent_strength_normalised_by_percentile_not_max(self):
        # Regression test: normalising by the raw max meant a single
        # outlier onset compressed every other accent into a sliver of the
        # 0..1 scale (measured on the real track: only 1 of 823 accents
        # reached >= 0.85). Our click track has many similarly-loud onsets,
        # so percentile-based normalisation should let several of them
        # register as "strong", not just the single loudest.
        result = music_analysis.analyze(self.click_120_path)
        accents = result["accents"]
        self.assertGreater(len(accents), 10)
        strengths = [a["strength"] for a in accents]
        self.assertTrue(all(0.0 <= s <= 1.0001 for s in strengths))
        strong_count = sum(1 for s in strengths if s >= 0.85)
        self.assertGreater(
            strong_count, 1,
            "percentile-based normalisation should let more than one accent "
            "register as strong on a track with many similarly-loud onsets",
        )

    def test_salience_ranks_accents_tied_at_max_strength(self):
        # Regression test: clipping "strength" at 1.0 collapses everyone at
        # or above the 95th percentile to the identical value, which
        # destroys ranking among the strongest hits -- exactly the ones
        # worth prioritising for a keyframe (plan #4 step 5: prune to
        # MAX_KEYFRAMES by "strongest by onset strength"). Every accent
        # must also carry a raw, unnormalised "salience" that still
        # discriminates between them.
        result = music_analysis.analyze(self.click_120_path)
        accents = result["accents"]
        self.assertTrue(all("salience" in a for a in accents))

        at_ceiling = [a for a in accents if a["strength"] >= 0.999]
        self.assertGreaterEqual(
            len(at_ceiling), 2,
            "fixture should produce at least two accents tied at the clipped "
            "strength ceiling to exercise salience-based ranking",
        )
        salience_values = {round(a["salience"], 3) for a in at_ceiling}
        self.assertGreater(
            len(salience_values), 1,
            "accents tied at strength==1.0 must still differ in salience so "
            "they can be ranked",
        )
        # salience must not be clipped to [0, 1] like strength is -- it's
        # the raw onset-envelope value, whatever scale that happens to be.
        self.assertTrue(any(a["salience"] > 1.0 for a in accents))

    def test_first_strong_hit_reported_after_quiet_intro(self):
        result = music_analysis.analyze(self.sparse_intro_path)
        text = music_analysis.summarize(result)
        self.assertIn("first strong hit", text)
        # the hit should be reported close to the quiet->loud boundary
        # (6.0s into the sparse_intro_then_hit fixture), not at some other
        # arbitrary loudest-onset location
        for line in text.splitlines():
            if "first strong hit" in line:
                mmss = line.split()[0]
                minutes, seconds = mmss.split(":")
                t = int(minutes) * 60 + int(seconds)
                self.assertLess(abs(t - 6), 3)
                break

    def test_first_strong_hit_omitted_when_loud_from_the_start(self):
        # click_120 is uniformly loud from t=0 -- there is no quiet stretch
        # before any accent, so summarize() must not print a "first strong
        # hit" line (a track that starts loud has no interesting first hit).
        result = music_analysis.analyze(self.click_120_path)
        text = music_analysis.summarize(result)
        self.assertNotIn("first strong hit", text)

    def test_analysis_is_deterministic(self):
        r1 = music_analysis.analyze(self.click_120_path)
        r2 = music_analysis.analyze(self.click_120_path)
        r1 = dict(r1)
        r2 = dict(r2)
        r1.pop("analyzed_at")
        r2.pop("analyzed_at")
        self.assertEqual(
            json.dumps(r1, sort_keys=True), json.dumps(r2, sort_keys=True)
        )

    def test_peaks_are_in_range_and_dense(self):
        result = music_analysis.analyze(self.click_120_path)
        peaks = result["peaks"]
        self.assertGreater(len(peaks), 0)
        for lo, hi in peaks[:50]:
            self.assertGreaterEqual(lo, -1.0001)
            self.assertLessEqual(hi, 1.0001)
            self.assertLessEqual(lo, hi)

    # ---- summarize() --------------------------------------------------

    def test_summarize_produces_readable_bounded_text(self):
        result = music_analysis.analyze(self.click_120_path)
        text = music_analysis.summarize(result)
        self.assertIsInstance(text, str)
        self.assertIn("Key:", text)
        self.assertIn("confidence", text.lower())
        self.assertLessEqual(len(text.splitlines()), 40)

    # ---- caching -------------------------------------------------------

    def test_cache_round_trips_and_nonascii_path_works(self):
        r1 = music_analysis.analyze_cached(self.nonascii_path)
        cache_dir = music_analysis._cache_dir()
        cache_file = cache_dir / f"{r1['source_sha256']}.json"
        self.assertTrue(cache_file.exists())

        r2 = music_analysis.analyze_cached(self.nonascii_path)
        # identical analyzed_at proves the second call was served from cache
        # rather than recomputed
        self.assertEqual(r1["analyzed_at"], r2["analyzed_at"])
        self.assertEqual(r1, r2)

        with open(cache_file, "r", encoding="utf-8") as f:
            on_disk = json.load(f)
        self.assertEqual(on_disk["schema"], music_analysis.SCHEMA)

    def test_cache_ignores_entries_with_mismatched_schema(self):
        r1 = music_analysis.analyze_cached(self.click_120_path)
        cache_dir = music_analysis._cache_dir()
        cache_file = cache_dir / f"{r1['source_sha256']}.json"

        corrupted = dict(r1)
        corrupted["schema"] = "flux3.music/0-stale"
        with open(cache_file, "w", encoding="utf-8") as f:
            json.dump(corrupted, f, ensure_ascii=False)

        r2 = music_analysis.analyze_cached(self.click_120_path)
        self.assertEqual(r2["schema"], music_analysis.SCHEMA)
        self.assertNotEqual(r2["schema"], "flux3.music/0-stale")

    def test_cache_ignores_entries_missing_a_required_key_even_with_correct_schema(self):
        # Regression test: a cache entry can have the *current* schema
        # string (e.g. because the schema bump was forgotten in some past
        # build, or because a field was added without a bump at all) while
        # still being structurally stale -- missing a key the current
        # analyze() always produces (here: "accents", which gained
        # "salience" as a sub-field). The schema string alone must not be
        # trusted; a missing required top-level key must also force a
        # recompute rather than handing back a partial dict.
        r1 = music_analysis.analyze_cached(self.click_120_path)
        cache_dir = music_analysis._cache_dir()
        cache_file = cache_dir / f"{r1['source_sha256']}.json"

        truncated = dict(r1)
        self.assertIn("accents", truncated)  # sanity: key really exists
        del truncated["accents"]
        with open(cache_file, "w", encoding="utf-8") as f:
            json.dump(truncated, f, ensure_ascii=False, separators=(",", ":"))

        r2 = music_analysis.analyze_cached(self.click_120_path)
        self.assertIn("accents", r2)
        self.assertGreater(len(r2["accents"]), 0)

    def test_cache_file_is_compact_not_pretty_printed(self):
        # Nothing reads this file by eye and the panel parses it on every
        # track load, so it must not carry pretty-printing overhead
        # (indentation alone was roughly doubling the file size).
        music_analysis.analyze_cached(self.click_120_path)
        r1 = music_analysis.analyze_cached(self.stereo_path)
        cache_dir = music_analysis._cache_dir()
        cache_file = cache_dir / f"{r1['source_sha256']}.json"
        raw = cache_file.read_text(encoding="utf-8")
        self.assertNotIn("\n  ", raw)  # no 2-space-indented pretty-print lines
        # a compact dump has no space after ':' or ',' in our separators
        self.assertNotIn(": ", raw)

    # ---- subprocess hygiene ---------------------------------------------

    def test_subprocess_calls_pass_utf8_encoding(self):
        real_run = subprocess.run
        seen_calls = []

        def spy(*args, **kwargs):
            seen_calls.append(kwargs)
            return real_run(*args, **kwargs)

        with mock.patch("subprocess.run", side_effect=spy):
            music_analysis.analyze(self.click_120_path)

        self.assertGreaterEqual(len(seen_calls), 2)  # ffprobe + ffmpeg
        for kwargs in seen_calls:
            if kwargs.get("text"):
                self.assertEqual(
                    kwargs.get("encoding"), "utf-8",
                    "subprocess.run called with text=True but not encoding='utf-8'",
                )

    # ---- error handling: never leak raw exceptions ----------------------

    def test_missing_file_raises_domain_error(self):
        with self.assertRaises(music_analysis.MusicAnalysisError):
            music_analysis.analyze(self.tmpdir / "does_not_exist.mp3")

    def test_empty_file_raises_domain_error(self):
        empty = self.tmpdir / "empty.mp3"
        empty.write_bytes(b"")
        with self.assertRaises(music_analysis.MusicAnalysisError):
            music_analysis.analyze(empty)

    def test_garbage_bytes_raise_domain_error_not_raw_traceback(self):
        garbage = self.tmpdir / "garbage.mp3"
        garbage.write_bytes(os.urandom(2048))
        with self.assertRaises(music_analysis.MusicAnalysisError):
            music_analysis.analyze(garbage)

    # ---- CLI smoke tests --------------------------------------------------

    def test_cli_analyze_command_runs_and_prints_summary(self):
        cli_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "cli.py")
        env = dict(os.environ)
        env["LOCALAPPDATA"] = str(self.tmpdir / "localappdata")
        proc = subprocess.run(
            [sys.executable, cli_path, "analyze", str(self.click_120_path)],
            capture_output=True,
            timeout=180,
            env=env,
        )
        self.assertEqual(proc.returncode, 0, proc.stderr.decode("utf-8", "replace"))
        out = proc.stdout.decode("utf-8", "replace")
        self.assertIn("Key:", out)

    def test_cli_spans_command_on_120bpm_click(self):
        # Uses the accented (genuine downbeat) fixture rather than the
        # plain click track, so this is exercising the CLI against a
        # clearly-detected meter=4 rather than the low-confidence 4/4
        # default the plain (metrically flat) click track now falls back
        # to (see test_infer_meter_defaults_to_4_4_for_metrically_flat_click_track).
        cli_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "cli.py")
        env = dict(os.environ)
        env["LOCALAPPDATA"] = str(self.tmpdir / "localappdata")
        # fs-beat: bar spans need a fixed meter, which only the beat engine gives now;
        # run the CLI against the test engine (fake runner, same JSON protocol).
        fixtures = Path(__file__).resolve().parent / "fixtures" / "music_beat"
        engine_dir = self.tmpdir / "cli-engine"
        engine_dir.mkdir(exist_ok=True)
        (engine_dir / "engine.json").write_text(json.dumps({
            "schema": "studio.beat-engine/1", "python": sys.executable,
            "runner": str(fixtures / "fake_runner.py"), "checkpoint": str(engine_dir / "final0.ckpt"),
            "versions": {"beat_this": "1.1.0", "torch": "fake"},
        }), encoding="utf-8")
        env["FILM_SUITE_BEAT_ENGINE_DIR"] = str(engine_dir)
        env["FILM_SUITE_BEAT_DEVICE"] = "cpu"
        proc = subprocess.run(
            [sys.executable, cli_path, "spans", str(self.accented_4_4_path)],
            capture_output=True,
            timeout=180,
            env=env,
        )
        self.assertEqual(proc.returncode, 0, proc.stderr.decode("utf-8", "replace"))
        out = proc.stdout.decode("utf-8", "replace")
        self.assertIn("bars", out)

    def test_cli_reports_clean_error_for_short_file(self):
        cli_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "cli.py")
        env = dict(os.environ)
        env["LOCALAPPDATA"] = str(self.tmpdir / "localappdata")
        proc = subprocess.run(
            [sys.executable, cli_path, "analyze", str(self.short_path)],
            capture_output=True,
            timeout=180,
            env=env,
        )
        self.assertEqual(proc.returncode, 1)
        out = proc.stdout.decode("utf-8", "replace")
        self.assertIn("error", out.lower())
        self.assertNotIn("Traceback", out)


class MusicV6SuiteProvenanceTests(unittest.TestCase):
    def test_synthetic_suite_origin(self):
        # load tests/fixtures/music-v6/synthetic-suite-origin.json relative to this file
        import hashlib
        import json
        fixture_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "fixtures", "music-v6", "synthetic-suite-origin.json")
        with open(fixture_path, "r", encoding="utf-8") as fixture_file:
            recorded = json.load(fixture_file)
        self.assertEqual(recorded["normalized_source_sha256"], "67bc724256c6489dcfcb04d3588447f22cceee3c675c9a79f3dba90f51a31845")
        self.assertEqual(recorded["copied_class_name"], "Flux3MusicAnalysisTests")
        test_names = sorted(name for name in dir(Flux3MusicAnalysisTests) if name.startswith("test_"))
        self.assertEqual(test_names, recorded["test_names"])
        self.assertEqual(len(test_names), 59)
        canonical = json.dumps(test_names, separators=(",", ":"))
        self.assertEqual(hashlib.sha256(canonical.encode("utf-8")).hexdigest(), recorded["test_names_sha256"] )
        self.assertEqual(recorded["test_names_sha256"], "78341b8f97916ce300dfa52bad175549443e4a5c0001ff5bbbb4dad968a855be")
        self.assertNotIn("Flux3RealTrackRegressionTests", globals())
        # No private real-track paths/titles/metadata may leak into this ported file.
        # The needles are assembled from fragments so this guard never matches itself.
        with open(os.path.abspath(__file__), "r", encoding="utf-8") as this_file:
            module_source = this_file.read()
        forbidden_needles = [
            "Videos/" + "flux3-" + "contest",
            "insp" + "iration",
            "analyzing" + " music",
            "_INSP" + "IRATION_DIR",
            "_ANALYZING_" + "MUSIC_DIR",
        ]
        for forbidden in forbidden_needles:
            self.assertNotIn(
                forbidden,
                module_source,
                f"ported suite leaked a private real-track reference: {forbidden!r}",
            )
