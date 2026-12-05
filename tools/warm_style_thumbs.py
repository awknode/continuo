"""One-off: fill the style thumbnail disk cache (WP8 ST1).

    python tools/warm_style_thumbs.py --cache <dir> [--limit N]

Fetches previews only for boards without a cached file, from the allowlisted
board host, at most --limit per run. Point --cache at the plugin's
``style-thumbs`` directory explicitly; nothing is resolved from HERMES_HOME.
"""
from __future__ import annotations

import argparse
import importlib.util
import json
from pathlib import Path

DASHBOARD = Path(__file__).resolve().parents[1] / "backend" / "film-suite" / "dashboard"


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--cache", required=True, type=Path)
    parser.add_argument("--limit", type=int, default=500)
    args = parser.parse_args()
    spec = importlib.util.spec_from_file_location("film_suite_style_boards", DASHBOARD / "generation" / "style_boards.py")
    boards = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(boards)
    report = boards.ThumbCache(args.cache).warm(boards.load_index(), limit=args.limit)
    print(json.dumps(report))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
