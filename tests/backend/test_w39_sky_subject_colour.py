"""Lane w39-regress item 6: where the 2912^2 Sky restyle stitch spends its time, and one exact speed-up.

Profile (cProfile, this machine, nothing else of this lane running): stitch 32.9 s = sky_replace.composite 26.1 s
(local_colour 12.0 s in 4 calls, subject_colour 5.5 s in 2 calls, own arithmetic 3.3 s) + refine_sky 4.5 s.
subject_colour copied a whole 3-channel picture for each of its 29 / 49 neighbour offsets; it now remembers which
offset won and reads the colours once. The answer is the same array, bit for bit (first test); the second test is
red on the old code (ratio about 1.0).
"""
from __future__ import annotations

import time

import numpy as np

from tests.backend.test_image_edit import Modules


def _reference(src, dist, allowed, radius=3):
    """subject_colour as it was at a5576c3b (the specification of the result)."""
    H, W = dist.shape
    best = np.where(allowed, dist, -1.0)
    col = src.copy()
    pad_d = np.pad(np.where(allowed, dist, -1.0), radius, constant_values=-1.0)
    pad_c = np.pad(src, ((radius, radius), (radius, radius), (0, 0)), mode="edge")
    for dy in range(-radius, radius + 1):
        for dx in range(-radius, radius + 1):
            if dy * dy + dx * dx > radius * radius:
                continue
            d = pad_d[radius + dy:radius + dy + H, radius + dx:radius + dx + W]
            better = d > best
            best = np.where(better, d, best)
            col = np.where(better[..., None], pad_c[radius + dy:radius + dy + H, radius + dx:radius + dx + W], col)
    return col, best


def _sky_module():
    return Modules.load()._edit_service_module._sky_v2()


def _case(h, w, seed):
    rng = np.random.default_rng(seed)
    src = rng.uniform(0, 255, (h, w, 3))
    dist = rng.uniform(0, 200, (h, w))
    dist[::7, ::5] = dist[0, 0]  # ties: the first offset in scan order must win, as before
    allowed = rng.uniform(0, 1, (h, w)) > 0.35
    return src, dist, allowed


def test_subject_colour_is_bit_equal_to_the_previous_implementation():
    sky = _sky_module()
    for (h, w, seed) in [(61, 83, 1), (40, 40, 2), (7, 5, 3), (1, 9, 4)]:
        src, dist, allowed = _case(h, w, seed)
        for radius in (1, 3, 4):
            col, best = sky.subject_colour(np, src, dist, allowed, radius)
            ref_col, ref_best = _reference(src, dist, allowed, radius)
            assert col.dtype == ref_col.dtype and best.dtype == ref_best.dtype
            assert np.array_equal(col, ref_col), (h, w, radius)
            assert np.array_equal(best, ref_best), (h, w, radius)
    # nothing allowed: the source itself, every best -1
    src, dist, _ = _case(12, 12, 5)
    col, best = sky.subject_colour(np, src, dist, np.zeros((12, 12), bool))
    assert np.array_equal(col, src) and np.all(best == -1.0)
    assert col is not src


def test_subject_colour_reads_the_colours_once():
    """Relative to the previous implementation in the same process (so machine load cancels out): at least 1.5x."""
    sky = _sky_module()
    src, dist, allowed = _case(1400, 1400, 6)

    def best_of(fn, n=3):
        times = []
        for _ in range(n):
            t0 = time.perf_counter(); fn(); times.append(time.perf_counter() - t0)
        return min(times)
    new = best_of(lambda: sky.subject_colour(np, src, dist, allowed, 4))
    old = best_of(lambda: _reference(src, dist, allowed, 4))
    assert old / new >= 1.5, f"subject_colour {new:.2f} s against {old:.2f} s before ({old / new:.2f}x)"
