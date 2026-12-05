"""w48-os6: the product passes no ffmpeg option that current ffmpeg removed.

ffmpeg 8 removed ``-vsync`` (deprecated since 5.1 for ``-fps_mode``); with it the Chain still pull failed on every frame
("frame N of the guide could not be read") on a machine with ffmpeg 9. ``-fps_mode passthrough`` is the same as
``-vsync 0`` and exists since ffmpeg 5.1."""
from __future__ import annotations

import re
import subprocess

import pytest

from tests.backend.helpers import ffmpeg_path, repository_root

REMOVED = re.compile(r"""["']-vsync["']""")


def test_no_backend_module_passes_the_removed_vsync_option() -> None:
    root = repository_root() / "backend"
    hits = [p.relative_to(root).as_posix() for p in root.rglob("*.py") if REMOVED.search(p.read_text(encoding="utf-8"))]
    assert hits == []


def test_the_chain_still_pull_keeps_every_decoded_frame() -> None:
    text = (repository_root() / "backend/film-suite/dashboard/routes/projects/chain_1.py").read_text(encoding="utf-8")
    assert '"-fps_mode", "passthrough"' in text


# Every global ffmpeg option that 7.1.1 lists in ``-h full`` and 9.0.1 no longer has. A product call with one of
# them fails outright on ffmpeg 9, so none may appear in a backend module, a script or the catalog builder.
REMOVED_IN_FFMPEG_9 = ("vsync", "filter_complex_script", "filter_script", "qphist", "top", "adrift_threshold")
# The option as its own token: not inside a longer name (margin-top, -filter_complex), optionally with a stream
# specifier (-filter_script:v), ended by a quote, white space or the line end.
REMOVED_OPTION = re.compile(r"(?<![\w-])-(" + "|".join(REMOVED_IN_FFMPEG_9) + r")(?::[\w:]*)?(?=[\"'\s,)\]]|$)", re.M)
SCANNED = {"backend": ("*.py",), "scripts": ("*.py", "*.sh", "*.ps1", "*.cjs", "*.mjs", "*.js"), "catalog": ("*.py", "*.json", "*.md")}


def test_no_product_file_passes_an_option_ffmpeg_9_removed() -> None:
    root = repository_root()
    hits = []
    for folder, patterns in SCANNED.items():
        for pattern in patterns:
            for path in sorted((root / folder).rglob(pattern)):
                if "node_modules" in path.parts:
                    continue
                for match in REMOVED_OPTION.finditer(path.read_text(encoding="utf-8", errors="replace")):
                    hits.append(f"{path.relative_to(root).as_posix()}: {match.group(0)}")
    assert hits == []


def test_the_guard_finds_each_removed_option_and_nothing_else() -> None:
    for name in REMOVED_IN_FFMPEG_9:
        assert REMOVED_OPTION.search(f'[ffmpeg, "-{name}", "0"]'), name
        assert REMOVED_OPTION.search(f"ffmpeg -i a.mp4 -{name}:v 1 out.mp4"), name
        assert REMOVED_OPTION.search(f"args=['-{name}']"), name
    for kept in ('"-filter_complex"', '"-fps_mode"', "margin-top: 0", '"--top"', '"-topline"', "-vsyncs", "x-vsync"):
        assert not REMOVED_OPTION.search(kept), kept


def test_the_list_is_what_the_ffmpeg_on_this_machine_has_or_lacks() -> None:
    """With ffmpeg 9 every listed option is gone from ``-h full``; with ffmpeg 7 each is still there (so the list
    names options that really were removed, not a typo). Other versions are not measured here."""
    ffmpeg = ffmpeg_path()
    if not ffmpeg.is_file():
        pytest.skip("ffmpeg is required")
    version = subprocess.run([str(ffmpeg), "-hide_banner", "-version"], capture_output=True, text=True, timeout=60).stdout
    major = re.match(r"ffmpeg version n?(\d+)\.", version)
    if major is None or int(major.group(1)) not in (7, 9):
        pytest.skip(f"measured for ffmpeg 7 and 9 only: {version.splitlines()[0] if version else 'no version line'}")
    text = subprocess.run([str(ffmpeg), "-hide_banner", "-h", "full"], capture_output=True, text=True, timeout=60).stdout
    listed = {line.split()[0].split("[")[0] for line in text.split("AVOptions:")[0].splitlines() if line.startswith("-")}
    present = {name for name in REMOVED_IN_FFMPEG_9 if f"-{name}" in listed}
    assert present == (set(REMOVED_IN_FFMPEG_9) if int(major.group(1)) == 7 else set()), (major.group(1), present)
