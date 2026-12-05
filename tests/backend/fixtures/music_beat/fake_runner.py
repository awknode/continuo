"""Fake Beat This! runner for tests: same stdin/stdout protocol as music_core/beat_runner.py.

Reads one JSON request on stdin, finds the clicks of a synthetic click track by envelope
peaks, and answers with the result shape of the real runner.  Louder clicks are
downbeats; on an unaccented track every 4th click is.  No torch.
"""
import json
import sys

import numpy as np
import soundfile as sf


def main() -> int:
    req = json.loads(sys.stdin.read())
    y, sr = sf.read(req["audio_path"], dtype="float32", always_2d=False)
    if y.ndim > 1:
        y = y.mean(axis=1)
    hop = int(sr * 0.01)
    env = np.array([np.abs(y[i:i + hop]).max() for i in range(0, len(y) - hop, hop)])
    thr = 0.2 * env.max()
    peaks = [i for i in range(1, len(env) - 1) if env[i] >= thr and env[i] >= env[i - 1] and env[i] > env[i + 1]]
    merged = []
    for p in peaks:
        if merged and p - merged[-1] < 15:
            if env[p] > env[merged[-1]]:
                merged[-1] = p
            continue
        merged.append(p)
    beats = [p * hop / sr for p in merged]
    amps = np.array([env[p] for p in merged])
    accented = amps.max() > 1.5 * np.median(amps)
    downs_idx = [i for i, a in enumerate(amps) if a > 1.5 * np.median(amps)] if accented else list(range(0, len(beats), 4))
    down_prob = [0.95 if i in set(downs_idx) else 0.03 for i in range(len(beats))]
    out = {
        "ok": True,
        "schema": "studio.beat-runner-result/1",
        "device": req.get("device", "cpu"),
        "beats": beats,
        "downbeats": [beats[i] for i in downs_idx],
        "beat_prob": [0.98] * len(beats),
        "mid_prob": [0.02] * max(0, len(beats) - 1),
        "down_prob": down_prob,
        "fps": 50.0,
        "versions": {"beat_this": "1.1.0", "torch": "fake"},
        "timing": {"load_s": 0.0, "infer_s": 0.0},
        "peak_vram_mb": 0.0,
    }
    sys.stdout.write("runner log line\n" + json.dumps(out) + "\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
