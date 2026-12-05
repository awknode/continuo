"""Compare rendered Develop cases with the committed references, with the tolerance of
checks/develop-engine.cjs (per case, |delta| over R, G, B in 8-bit levels: mean <= 0.02,
99.9th percentile <= 1, max <= 2).

    python tools/develop-oracle/compare.py <reference-dir> <rendered-dir>

Exit 0 when every case of <reference-dir>/cases.json passes. Needs Pillow and NumPy.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

MEAN_MAX, P999_MAX, MAX_MAX = 0.02, 1, 2


def main(ref: Path, got: Path) -> int:
    cases = json.loads((ref / "cases.json").read_text(encoding="utf-8"))
    bad = 0
    for case in cases:
        name = case["name"]
        a = np.asarray(Image.open(ref / f"{name}.png").convert("RGB"), dtype=np.int16)
        b = np.asarray(Image.open(got / f"{name}.png").convert("RGB"), dtype=np.int16)
        if a.shape != b.shape:
            print(f"FAIL {name}: size {b.shape[1]}x{b.shape[0]}, reference {a.shape[1]}x{a.shape[0]}")
            bad += 1
            continue
        d = np.abs(a - b).ravel()
        cum = np.cumsum(np.bincount(d, minlength=256))
        p999 = int(np.searchsorted(cum, d.size * 999 // 1000, side="right"))
        mean, top = float(d.mean()), int(d.max())
        good = mean <= MEAN_MAX and p999 <= P999_MAX and top <= MAX_MAX
        bad += not good
        print(f"{'ok  ' if good else 'FAIL'} {name}: mean {mean:.4f} p99.9 {p999} max {top}")
    print(f"{len(cases) - bad}/{len(cases)} pass")
    return 0 if bad == 0 else 1


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    sys.exit(main(Path(sys.argv[1]), Path(sys.argv[2])))
