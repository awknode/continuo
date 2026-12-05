"""Make checks/fixtures/develop/portrait/source.png from catalog/sample-film-src/shot-02.jpg.

    python tools/develop-oracle/portrait_source.py <out.png>

The sample film's shot 2 (an AI picture shipped with the catalog), the box x 515 .. 1075.625,
y 0 .. 720 (the 299:384 aspect of the reference size) resampled to 299 x 384 with Pillow's
Lanczos filter (Image.Resampling.LANCZOS, box argument), RGB, saved as PNG with no text, EXIF
or colour chunks (IHDR, IDAT, IEND only). Needs Pillow.
"""
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
W, H = 299, 384
X0 = 515.0


def main(out: Path) -> None:
    src = Image.open(ROOT / "catalog/sample-film-src/shot-02.jpg").convert("RGB")
    box = (X0, 0.0, X0 + src.height * W / H, float(src.height))
    src.resize((W, H), Image.Resampling.LANCZOS, box=box).save(out, optimize=True)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(Path(sys.argv[1]))
