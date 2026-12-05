"""w39-readme: the catalog README sells on its first screen, stays fully disclosed lower down, renders the same on
GitHub and on the catalog docs page, and ships every picture it names.

References: the catalog docs page renders the README at the pinned commit through an allowlist that drops raw HTML
(hermes-agent website/plugins/plugin-catalog-pages/readme.js: remark-rehype without allowDangerousHtml), and resolves
relative image paths against the pinned tree; the catalog entry's `image` and `screenshots` are raw GitHub URLs into the
same tree (plugin-catalog/README.md, "Entry schema"). So every picture must be in the built tree, and no README line may
depend on raw HTML other than the <details>/<summary> pairs, whose body still renders when the tags are dropped.
"""
from __future__ import annotations

import importlib.util
import os
import re
import subprocess
import sys
from pathlib import Path

from tests.backend.helpers import hermes_agent_root

import pytest

ROOT = Path(__file__).resolve().parents[2]
HERMES = hermes_agent_root()  # HERMES_AGENT_ROOT, else <LOCALAPPDATA>/hermes/hermes-agent (tests/backend/helpers.py)
PICTURES = ("docs/media/hero.png", "docs/media/01-cut.png", "docs/media/02-image.png", "docs/media/03-video.png",
            "docs/media/04-script.png", "docs/media/05-audio.png", "docs/media/06-hermes.png")
BANNER = "docs/media/banner-1200x600.png"


def _build_module():
    spec = importlib.util.spec_from_file_location("build_catalog_w39", ROOT / "scripts" / "build-catalog.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _png(path: Path, size=(16, 10), mark: bool = False) -> None:
    from PIL import Image, PngImagePlugin
    path.parent.mkdir(parents=True, exist_ok=True)
    info = PngImagePlugin.PngInfo()
    if mark:
        info.add_text("continuo-placeholder", "1")
    Image.new("RGB", size, (20, 20, 20)).save(path, pnginfo=info)


@pytest.fixture(scope="module")
def media(tmp_path_factory):
    """Stand-in pictures (no placeholder mark) for every name the README and the catalog entry use."""
    folder = tmp_path_factory.mktemp("w39media") / "media"
    for rel in PICTURES + (BANNER,):
        _png(folder / rel[len("docs/media/"):], (1200, 600) if rel == BANNER else (160, 100))
    (folder / "notes.txt").write_text("not a picture", encoding="utf-8")
    return folder


@pytest.fixture(scope="module")
def tree(tmp_path_factory, media):
    out = tmp_path_factory.mktemp("w39readme") / "catalog"
    env = {k: v for k, v in os.environ.items() if k != "PYTHONPATH"}
    env.update({"PYTHONDONTWRITEBYTECODE": "1", "HERMES_AGENT_ROOT": str(HERMES)})
    run = subprocess.run([sys.executable, str(ROOT / "scripts" / "build-catalog.py"), "--out", str(out), "--no-private-list", "--media", str(media)],
                         capture_output=True, text=True, encoding="utf-8", errors="replace", env=env, timeout=900)
    assert run.returncode == 0, run.stdout[-2000:] + run.stderr[-4000:]
    return out


def _readme(tree: Path) -> str:
    return (tree / "README.md").read_text(encoding="utf-8")


def test_the_built_tree_holds_every_picture_the_readme_and_the_entry_name(tree, media):
    text = _readme(tree)
    named = _build_module().readme_pictures(text)
    assert set(PICTURES) <= set(named), named
    for rel in named + [BANNER]:
        assert (tree / rel).is_file(), rel
        assert (tree / rel).read_bytes() == (media / rel[len("docs/media/"):]).read_bytes(), rel
    assert not (tree / "docs" / "media" / "notes.txt").exists(), "only pictures ship"
    shipped = sorted(p.relative_to(tree).as_posix() for p in (tree / "docs").rglob("*") if p.is_file())
    assert shipped == sorted(set(PICTURES) | {BANNER}), shipped


def test_build_fails_when_a_named_picture_is_missing(tmp_path, media):
    module = _build_module()
    readme = (ROOT / "catalog" / "README.template.md").read_text(encoding="utf-8")
    partial = tmp_path / "media"
    for path in media.iterdir():
        if path.name != "04-script.png":
            partial.mkdir(exist_ok=True)
            (partial / path.name).write_bytes(path.read_bytes())
    with pytest.raises(SystemExit) as caught:
        module.copy_media(tmp_path / "out", readme, partial)
    assert "docs/media/04-script.png: missing from the repository" in str(caught.value)
    assert not (tmp_path / "out").exists(), "nothing is copied before every picture is there"


def test_build_fails_when_the_banner_of_the_catalog_entry_is_missing(tmp_path, media):
    module = _build_module()
    partial = tmp_path / "media"
    partial.mkdir()
    for path in media.iterdir():
        if path.name != "banner-1200x600.png":
            (partial / path.name).write_bytes(path.read_bytes())
    with pytest.raises(SystemExit) as caught:
        module.copy_media(tmp_path / "out", "![x](docs/media/hero.png)", partial)
    assert "banner-1200x600.png: missing" in str(caught.value)


@pytest.mark.parametrize("ref, reason", [
    ("https://example.com/a.png", "relative path under docs/media/ only"),
    ("/docs/media/hero.png", "relative path under docs/media/ only"),
    ("pictures/hero.png", "not under docs/media/"),
    ("docs/media/../../LICENSE", "not under docs/media/"),
])
def test_build_refuses_a_picture_outside_docs_media(tmp_path, media, ref, reason):
    with pytest.raises(SystemExit) as caught:
        _build_module().copy_media(tmp_path / "out", f"![x]({ref})", media)
    assert reason in str(caught.value), str(caught.value)


def test_release_build_refuses_a_placeholder_picture_and_a_test_build_accepts_it(tmp_path, media):
    module = _build_module()
    folder = tmp_path / "media"
    folder.mkdir()
    for path in media.iterdir():
        (folder / path.name).write_bytes(path.read_bytes())
    _png(folder / "hero.png", mark=True)
    with pytest.raises(SystemExit) as caught:
        module.copy_media(tmp_path / "out", "![x](docs/media/hero.png)", folder)
    assert "docs/media/hero.png is a placeholder picture" in str(caught.value)
    copied = module.copy_media(tmp_path / "out2", "![x](docs/media/hero.png)", folder, allow_placeholders=True)
    assert "docs/media/hero.png" in copied


def test_first_screen_is_value_name_line_hero_no_model_path_agent_and_install(tree):
    text = _readme(tree)
    tools = re.search(r'"tools": (\d+)', (tree / "BUILD-INFO.json").read_text(encoding="utf-8")).group(1)
    first = text[: text.index("\n## ")]  # everything before the first section heading
    assert text.startswith("# Continuo\n\n**A film studio inside Hermes.**")
    assert first.index("![") < first.index("```"), "the hero picture comes before the install commands"
    assert "(docs/media/hero.png)" in first
    for phrase in ("Start without any model", "Sample film", "MP4", "Only ffmpeg",
                   f"Hermes gets {tools} tools", "you can undo each of its changes", "Only you can approve a folder",
                   "hermes plugins install https://github.com/realartsbro/continuo", "hermes plugins enable film-suite",
                   "open **Capabilities > Plugins**", "turn the **Continuo** switch on"):
        assert phrase in first, phrase
    # Limits and disclosure stay complete but lower: none of them on the first screen.
    for later in ("caution", "Requirements", "511", "GB", "private", "Linux", "macOS", "_has_valid_session_token"):
        assert later not in first, later
    assert text.index("## What this plugin does on your machine") > text.index("## Install")


def test_every_page_section_has_one_picture_and_the_pictures_lead(tree):
    text = _readme(tree)
    for heading, picture in (("## Cut and deliver", "01-cut.png"), ("## Image", "02-image.png"), ("## Video", "03-video.png"),
                             ("## Script", "04-script.png"), ("## Audio", "05-audio.png"),
                             ("## Hermes works beside you", "06-hermes.png")):
        body = text.split(heading + "\n", 1)[1].split("\n## ", 1)[0].strip()
        first_line = body.splitlines()[0]
        assert first_line.startswith("![") and first_line.endswith(f"(docs/media/{picture})"), heading
        assert len(_build_module().readme_pictures(body)) == 1, heading


def test_no_raw_html_that_the_catalog_page_would_drop(tree):
    text = _readme(tree)
    # CommonMark raw-HTML tag: a name of letters, digits and hyphens, then whitespace, "/" or ">" (so "<HERMES_HOME>"
    # is text, and both renderers show it as text).
    tags = set(re.findall(r"</?([a-zA-Z][a-zA-Z0-9-]*)(?=[\s/>])[^>]*>", re.sub(r"```.*?```", "", text, flags=re.S)))
    assert tags <= {"details", "summary"}, tags  # <br>, <kbd>, <img> ... vanish or glue words on the docs page
    assert "<!--" not in text and "[!NOTE]" not in text  # GitHub-only alert syntax shows as literal text there
    # Each <details> carries a bold label OUTSIDE it, so the catalog page (which drops the tags) still shows a heading.
    for m in re.finditer(r"<details>", text):
        before = text[: m.start()].rstrip().rsplit("\n", 1)[-1]
        assert re.fullmatch(r"\*\*[^*]+\*\*", before), before


def test_in_page_links_resolve_to_headings(tree):
    text = _readme(tree)
    slugs = set()
    for heading in re.findall(r"^#{1,6} (.+)$", text, re.M):
        slugs.add(re.sub(r"[^a-z0-9 -]", "", heading.lower()).replace(" ", "-"))
    targets = re.findall(r"\]\(#([^)]+)\)", text)
    assert targets and [t for t in targets if t not in slugs] == []


def test_readme_voice_rules(tree):
    """The artist's plain voice: no borrowed metaphor stock, no 'not just X but Y', no time promise on the value lines."""
    text = _readme(tree)
    lower = text.lower()
    for banned in ("not just", "seamless", "unleash", "supercharge", "effortless", "game-chang", "magic", "revolution",
                   "powerful", "like a basso", "in a minute", "in minutes", "out of the box", "complete film studio"):
        assert banned not in lower, banned
    assert "The name." not in text


def test_install_names_the_plugin_switch_and_never_a_restart_as_the_way_into_the_sidebar(tree):
    """Measured in two sandbox installs (w39-fresh, w39-agent): after a command-line install the window half is off, no
    restart turns it on, the card switch under Capabilities > Plugins does (Hermes runtime-loader.ts:930-931)."""
    text = _readme(tree)
    steps = text.split("### Steps\n", 1)[1].split("\n### ", 1)[0]
    flat = " ".join(steps.split())
    assert "Open **Capabilities > Plugins**, find **Continuo** and turn its switch on" in flat
    assert "restart does not turn the window on" in flat
    row = next(line for line in text.splitlines() if line.startswith("| Continuo is not in the sidebar |"))
    assert "Capabilities > Plugins" in row and "A restart does not do this." in row
    for stale in ("restart Hermes twice", "Restart Hermes once more to load them",
                  "Restart Hermes after `hermes plugins enable"):
        assert stale not in text, stale
    # w41-skills: the package ships five skills; the install step names every one.
    for skill in ("film-suite:continuo", "film-suite:video-prompts", "film-suite:image-prompts",
                  "film-suite:voice-prompts", "film-suite:music-prompts"):
        assert skill in flat, skill


def test_handle_scan_skips_png_pixel_data_and_reads_png_text_chunks(tmp_path):
    """A removed character handle is a text finding. PNG pixel data is compressed bytes in which the same letters can
    occur by chance (a real screenshot carried four letters of a handle inside IDAT and the build refused it). Metadata chunks stay
    scanned, and compressed text chunks are read decompressed."""
    from PIL import Image, PngImagePlugin
    build = _build_module()
    token = "zqhandle"
    root = tmp_path / "tree" / "docs" / "media"
    root.mkdir(parents=True)
    import struct
    import zlib

    def chunk(kind: bytes, body: bytes) -> bytes:
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))

    row = b"\x00" + token.encode() + b"\x00" * 8  # filter byte 0, then 16 grey pixels; level 0 stores them as they are
    (root / "pixels.png").write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 16, 1, 8, 0, 0, 0, 0))
                                      + chunk(b"IDAT", zlib.compress(row, 0)) + chunk(b"IEND", b""))
    Image.open(root / "pixels.png").load()  # a valid picture
    assert token.encode() in (root / "pixels.png").read_bytes()  # the planted bytes really are in the pixel data
    plain = PngImagePlugin.PngInfo()
    plain.add_text("Comment", f"by {token}")
    Image.new("L", (4, 4)).save(root / "plain-text.png", pnginfo=plain)
    packed = PngImagePlugin.PngInfo()
    packed.add_text("Comment", f"by {token} " + "x" * 200, zip=True)
    Image.new("L", (4, 4)).save(root / "packed-text.png", pnginfo=packed)
    assert token.encode() not in (root / "packed-text.png").read_bytes()  # visible only after decompression
    (root / "note.txt").write_text(f"by {token}", encoding="utf-8")
    found = build.handle_findings(tmp_path / "tree", [token])
    assert sorted(f.split(":")[0] for f in found) == ["docs/media/note.txt", "docs/media/packed-text.png",
                                                      "docs/media/plain-text.png"]
