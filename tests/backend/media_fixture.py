"""w39-readme: stand-in README pictures for tests that build the catalog tree.

The approved screenshots live in docs/media/ and arrive from the artist; a test must not depend on them. These
stand-ins are plain PNGs in a temp folder, passed to scripts/build-catalog.py with --media.
"""
from __future__ import annotations

from pathlib import Path

NAMES = ("hero.png", "01-cut.png", "02-image.png", "03-video.png", "04-script.png", "05-audio.png", "06-hermes.png",
         "banner-1200x600.png")


def standin_media(folder: Path) -> Path:
    from PIL import Image
    folder.mkdir(parents=True, exist_ok=True)
    for name in NAMES:
        Image.new("RGB", (120, 60) if name.startswith("banner") else (160, 100), (20, 20, 20)).save(folder / name)
    return folder
