"""Build the bundled style-board index from the upstream moodboard catalog.

Usage: python scripts/build-style-boards.py <krea_moodboards_slim.json> [--commit <sha>]

The upstream catalog (MIT, prompt-only, no images) is
https://github.com/Andro-Meta/ComfyUI-Krea-Moodboards ``data/krea_moodboards_slim.json``.
Output is deterministic (sorted keys, gzip mtime 0) so a rebuild from the same
input is byte-identical. Only text and the public thumbnail path are kept;
no image is downloaded or bundled.
"""
from __future__ import annotations

import argparse
import gzip
import io
import json
import re
import sys
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / "backend/film-suite/dashboard/image_builder/style-boards.v1.json.gz"
_UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
_THUMB_PREFIX = "https://optim-images.krea.ai/"


def _text(value: object, limit: int) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip()[:limit]


def _texts(value: object, limit: int, count: int) -> list[str]:
    out: list[str] = []
    for item in value if isinstance(value, list) else []:
        text = _text(item, limit)
        if text and text not in out:
            out.append(text)
    return out[:count]


def build(source: Path, commit: str) -> bytes:
    data = json.loads(source.read_text(encoding="utf-8"))
    boards = []
    seen: set[str] = set()
    for board in data["moodboards"]:
        board_id = str(board.get("uuid") or "")
        if not _UUID.fullmatch(board_id) or board_id in seen:
            raise SystemExit(f"invalid or duplicate board id: {board_id!r}")
        seen.add(board_id)
        guidance = board.get("qwen_guidance") if isinstance(board.get("qwen_guidance"), dict) else {}
        image = str(board.get("primary_image_url") or "")
        boards.append({
            "id": board_id,
            "title": _text(board.get("title"), 120),
            "keywords": _texts(board.get("keywords"), 80, 16),
            "axes": _texts(guidance.get("style_axes"), 80, 12),
            "prompt": _text(guidance.get("prompt_guidance"), 1600),
            "negative": _text(guidance.get("negative_guidance"), 600),
            "summary": _text(guidance.get("source_summary") or board.get("taste_profile"), 900),
            "thumb": image[len(_THUMB_PREFIX):] if image.startswith(_THUMB_PREFIX) else "",
        })
    boards.sort(key=lambda item: (item["title"].lower(), item["id"]))
    payload = {
        "schema": "studio.style-boards/1",
        "source": {"repository": "https://github.com/Andro-Meta/ComfyUI-Krea-Moodboards", "path": "data/krea_moodboards_slim.json", "commit": commit, "license": "MIT"},
        "boards": boards,
    }
    raw = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
    buffer = io.BytesIO()
    with gzip.GzipFile(filename="", mode="wb", fileobj=buffer, compresslevel=9, mtime=0) as handle:
        handle.write(raw)
    return buffer.getvalue()


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("--commit", default="unknown")
    args = parser.parse_args(argv)
    payload = build(args.source, args.commit)
    OUT.write_bytes(payload)
    print(f"wrote {OUT} ({len(payload)} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
