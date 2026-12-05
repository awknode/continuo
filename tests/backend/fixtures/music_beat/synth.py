"""Licence-free synthetic music with exact beat/downbeat labels for the engine quality test.

A trimmed port of lane fs-music2's make_synth.py (own code): kick, snare, closed hat,
bass and a pad, rendered at 44.1 kHz.  f_measure() is mir_eval.beat.f_measure (+-70 ms,
first 5 s trimmed) re-implemented so CI needs no mir_eval.
"""
from __future__ import annotations

import numpy as np

SR = 44100


def _env(n, a=0.002, d=0.15):
    t = np.arange(n) / SR
    return np.minimum(t / a, 1.0) * np.exp(-t / d)


def _kick(rng, n=int(0.25 * SR)):
    t = np.arange(n) / SR
    f = 50 + 120 * np.exp(-t * 30)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * _env(n, 0.001, 0.12)


def _snare(rng, n=int(0.2 * SR)):
    return (rng.standard_normal(n) * 0.6 + np.sin(2 * np.pi * 190 * np.arange(n) / SR) * 0.4) * _env(n, 0.001, 0.07)


def _hat(rng, n=int(0.05 * SR)):
    x = np.diff(np.concatenate([[0], rng.standard_normal(n)]))
    return x * _env(n, 0.0005, 0.015) * 0.5


def _tone(freq, n, d=0.6):
    t = np.arange(n) / SR
    return sum(a * np.sin(2 * np.pi * freq * (i + 1) * t) for i, a in enumerate((1, .5, .25))) * _env(n, 0.01, d)


def _render(bpm: float, meter: int, bars: int, root: float, seed: int):
    rng = np.random.default_rng(seed)
    beat = 60.0 / bpm
    dur = 0.5 + bars * meter * beat + 1.0
    y = np.zeros(int(dur * SR))

    def add(x, t, g):
        s = int(t * SR)
        e = min(len(y), s + len(x))
        y[s:e] += g * x[: e - s]

    beats, downs = [], []
    t = 0.5
    for _bar in range(bars):
        downs.append(t)
        for k in range(meter):
            bt = t + k * beat
            beats.append(bt)
            if k == 0 or (meter == 4 and k == 2):
                add(_kick(rng), bt, 0.9)
            if (meter == 4 and k in (1, 3)) or (meter == 3 and k in (1, 2)):
                add(_snare(rng), bt, 0.5 if meter == 4 else 0.3)
            add(_hat(rng), bt, 0.25)
            add(_hat(rng), bt + beat / 2, 0.15)
        add(_tone(root, int(meter * beat * SR), d=meter * beat), t, 0.25)
        add(_tone(root * 2, int(meter * beat * SR), d=meter * beat * 0.8), t, 0.12)
        t += meter * beat
    y = 0.8 * y / (np.max(np.abs(y)) + 1e-9)
    return y.astype(np.float32), beats, downs


def items():
    return {
        "s44_120": _render(120, 4, 24, 110.0, 1),
        "s34_96": _render(96, 3, 24, 130.8, 2),
        "s44_174": _render(174, 4, 32, 98.0, 3),
        "s44_72": _render(72, 4, 12, 87.3, 4),
    }


def f_measure(reference, estimated, window: float = 0.07) -> float:
    ref = np.asarray([x for x in reference if x >= 5.0])
    est = np.asarray([x for x in estimated if x >= 5.0])
    if not len(ref) or not len(est):
        return 0.0
    used = np.zeros(len(est), dtype=bool)
    hits = 0
    for r in ref:
        d = np.abs(est - r)
        d[used] = np.inf
        j = int(np.argmin(d))
        if d[j] <= window:
            used[j] = True
            hits += 1
    p, rc = hits / len(est), hits / len(ref)
    return 0.0 if p + rc == 0 else 2 * p * rc / (p + rc)
