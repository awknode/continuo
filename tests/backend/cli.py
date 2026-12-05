"""
Command-line entry point for the flux3 music-analysis module (ported test fixture).

Usage:
    python cli.py analyze "<path>"     # analyse (cached), print the summary
    python cli.py json "<path>"        # print the full analysis JSON
    python cli.py spans "<path>"       # print integer-duration spans

All output is written as UTF-8 bytes directly to stdout, bypassing the
Windows console's cp1252 default codec, since track titles / paths may
contain non-ASCII characters.

PORT NOTE: this is a verbatim copy of the source suite's cli.py, changed in
exactly one place — the engine import. Instead of `import analysis`, it loads
the worktree analyzer engine at
backend/film-suite/dashboard/music_analysis.py via importlib, so the three
inherited CLI smoke tests exercise the same engine as the rest of the ported
suite without mutating sys.path or touching any production file.
"""

from __future__ import annotations

import importlib.util
import json
import os
import sys

_ENGINE = os.path.join(
    os.path.dirname(os.path.abspath(__file__)),
    "..",
    "..",
    "backend",
    "film-suite",
    "dashboard",
    "music_analysis.py",
)
_spec = importlib.util.spec_from_file_location(
    "flux3_music_analysis_v6_engine_cli", os.path.abspath(_ENGINE)
)
music_analysis = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(music_analysis)


def _write(s: str) -> None:
    sys.stdout.buffer.write(s.encode("utf-8", "replace"))
    sys.stdout.buffer.write(b"\n")


def main(argv: list[str]) -> int:
    if len(argv) < 2:
        _write(__doc__ or "usage: cli.py <analyze|json|spans> <path>")
        return 2

    command = argv[0]
    path = argv[1] if len(argv) > 1 else None

    if command not in ("analyze", "json", "spans"):
        _write(f"unknown command: {command!r}. Expected analyze|json|spans.")
        return 2

    if not path:
        _write("missing required <path> argument.")
        return 2

    try:
        music_analysis.warmup()
        result = music_analysis.analyze_cached(path)
    except music_analysis.MusicAnalysisError as e:
        _write(f"error: {e}")
        return 1
    except Exception as e:  # noqa: BLE001 - last-resort safety net, never leak raw tracebacks
        _write(f"error: unexpected failure analysing '{path}': {e}")
        return 1

    if command == "analyze":
        _write(music_analysis.summarize(result))
    elif command == "json":
        _write(json.dumps(result, ensure_ascii=False, indent=2))
    elif command == "spans":
        spans = result.get("integer_spans") or []
        if not spans:
            _write("no candidate bar counts in range for this tempo (tempo unknown).")
        else:
            for s in spans:
                tag = "conventional" if s.get("conventional") else "unconventional"
                clean_tag = "clean" if s.get("clean") else "not clean"
                _write(
                    f"{s['bars']} bars = {s['seconds']} s "
                    f"(drift {s['drift_ms']} ms / {s['drift_frames']} frames {s['direction']}, "
                    f"{clean_tag}, {tag})"
                )

    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
