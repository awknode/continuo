"""The public privacy guard (checks/privacy-guard.py) holds on the tracked tree and finds what it is for."""
from __future__ import annotations

import importlib.util
import struct
import zlib

from tests.backend.helpers import repository_root

ROOT = repository_root()


def _guard():
    spec = importlib.util.spec_from_file_location("privacy_guard_under_test", ROOT / "checks" / "privacy-guard.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _png(extra: bytes = b"") -> bytes:
    def chunk(kind: bytes, body: bytes) -> bytes:
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))
    ihdr = struct.pack(">IIBBBBB", 1, 1, 8, 0, 0, 0, 0)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + extra + chunk(b"IDAT", zlib.compress(b"\x00\x00"))
            + chunk(b"IEND", b""))


def test_the_tracked_tree_is_clean():
    guard = _guard()
    findings = guard.scan(ROOT, guard.tracked_files(ROOT))
    assert not findings, findings[:30]


def test_it_finds_paths_names_tokens_and_picture_text(tmp_path):
    guard = _guard()
    (tmp_path / "w12-notes.md").write_text("ok", encoding="utf-8")
    (tmp_path / "a.py").write_text("p = 'C:/Users/maria/Documents'\nq = '/home/jo/x'\n"
                                   "t = 'ghp_" + "a" * 30 + "'\n", encoding="utf-8")
    (tmp_path / "ok.py").write_text("p = 'C:/Users/artist/Documents'\nq = '/home/artist/x'\n", encoding="utf-8")
    text_chunk = struct.pack(">I", 9) + b"tEXtAuthorABC" + b"\x00\x00\x00\x00"
    (tmp_path / "pic.png").write_bytes(_png(text_chunk))
    (tmp_path / "clean.png").write_bytes(_png())
    (tmp_path / "pic.jpg").write_bytes(b"\xff\xd8\xff\xe1\x00\x08Exif\x00\x00\xff\xda\x00\x02")
    found = guard.scan(tmp_path)
    kinds = sorted(line.rsplit(": ", 1)[-1] for line in found)
    assert kinds == ["jpeg-EXIF", "lane-file-name", "machine-path", "machine-path", "png-tEXt", "token"], found
    assert not [line for line in found if line.startswith(("ok.py", "clean.png"))]


def test_it_finds_remarks_dates_and_private_pointers(tmp_path):
    """One planted line per comment rule, and the harmless look-alikes each rule must leave alone."""
    guard = _guard()
    (tmp_path / "a.py").write_text('# the owner said "make it pop a bit more" here\nx = 1\n', encoding="utf-8")
    (tmp_path / "b.js").write_text("// live 06.11. the engine failed\nconst a = 1\n", encoding="utf-8")
    (tmp_path / "c.cjs").write_text("// the artist on 12 Nov asked for it\n", encoding="utf-8")
    (tmp_path / "d.py").write_text('# Freigabe "Film Suite klein und gesperrt"\n', encoding="utf-8")
    (tmp_path / "e.js").write_text("// see scratch/w47/cr2/probe.py and w47-s1-REPORT.md\n", encoding="utf-8")
    (tmp_path / "workflows" / "wf").mkdir(parents=True)
    (tmp_path / "workflows" / "wf" / "manifest.json").write_text('{"source": "his renders of 13 Nov 2026"}\n', encoding="utf-8")
    (tmp_path / "skills").mkdir()
    (tmp_path / "skills" / "ref.md").write_text("Measured by the maintainer 2026-11-07.\n", encoding="utf-8")
    (tmp_path / "f.py").write_text('"""Docstring: bench 05.11. showed it."""\n', encoding="utf-8")
    (tmp_path / "g.sh").write_text("# Default measured 24.10. on the gate\necho ok\n", encoding="utf-8")
    (tmp_path / "h.js").write_text("/* the maintainer review of the bench sheet: \"too much info here\" */\n",
                                   encoding="utf-8")
    # Harmless look-alikes: a field name, a UI string the code shows, a WCAG criterion, a version, a shell variable,
    # a name with an umlaut, a work id, a role tag without date or quote, licence and commit provenance, a version
    # key, an outside source's citation, a date inside a code string, a UI quote that is also code elsewhere.
    clean = {
        "k1.py": 'owner = row["owner"]\nlabel = "Waiting · 3 of 12"  # "Waiting · 3 of 12" (maintainer review)\n',
        "k2.js": "// WCAG 2.2 SC 1.4.11, ffmpeg 5.1. and Shot 1.1.\nconst day = 'Oct 18'\n",
        "k3.py": "# ComfyUI 0.45.0 (w47-s1 item 2, owner decision 5, maintainer review)\n",
        "k4.sh": 'mkdir "$scratch/home"\n',
        "k5.py": "# Ottosson (Björn), 2020; \"Björn Ottosson\" in the source\n",
        "k6.py": "# MIT licensed at commit a9cc507b (2026-10-20); moved to GPL-3.0 in fd1dd416 (released in 1.13.3)\n",
        "k7.py": "# until 2026-10-22 (the recorded text)\n",
        "k8.py": 'TITLE = "the strip is the order, width = pages"\n'
                 '# owner review: "the strip is the order, width = pages"\n',
        "k9.js": "// FLUX.2 Klein (\"Klein\") and the 4.5. rule; render at 23:41\n",
        "k11.cjs": "// Changed by w18-acre2 (owner review): a notes-only take is named \"Take n · Notes\"\n",
        "skills/k10.md": "A caption collapses to it [community GitHub issue #21, 2026-06-07].\n",
        "skills/k12.md": "- `[community]` Banodoco #qwen-image, Reddit r/comfyui\n  (2026-09/10) and 2026-09-19 to 2026-11-10\n",
    }
    for name, body in clean.items():
        (tmp_path / name).write_text(body, encoding="utf-8")
    found = [line for line in guard.scan(tmp_path) if line.rsplit(": ", 1)[-1] in guard.COMMENT_RULES]
    kinds = sorted(line.rsplit(": ", 1)[-1] for line in found)
    # One finding per line and rule: e.js names two private notes on one line.
    assert kinds == ["attributed-quote", "attributed-quote", "dated-mention", "dated-mention", "dated-mention",
                     "german-quote", "private-pointer", "role-date", "role-date", "role-date"], found
    assert {line.split(": ")[0] for line in found} == {
        "a.py:1", "b.js:1", "c.cjs:1", "d.py:1", "e.js:1", "workflows/wf/manifest.json:1", "skills/ref.md:1",
        "f.py:1", "g.sh:1", "h.js:1"}, found
    assert not [line for line in found if line.startswith(tuple(clean))], found


def test_the_built_bundle_is_read_for_its_own_comments_only(tmp_path):
    """The bundle keeps the comments of its source files, so a dated note there is found; a package section is
    third-party text and is not read."""
    guard = _guard()
    (tmp_path / "desktop").mkdir()
    (tmp_path / "desktop" / "plugin.js").write_text(
        "// node_modules/three@0.180.0/build/three.module.js\n// three.js, 03.11. release notes\nvar a = 1;\n"
        "// desktop/film-suite/src/x.js\n// live 06.11. it broke\nvar b = '06.11.';\n", encoding="utf-8")
    found = guard.scan(tmp_path)
    assert found == ["desktop/plugin.js:5: dated-mention"], found


def test_a_built_tree_is_stopped_the_way_the_package_build_runs_it(tmp_path):
    """``--root`` (the call the package workflow makes on the built tree) finds a dated note in shipped data."""
    guard = _guard()
    (tmp_path / "dashboard" / "workflows" / "wf").mkdir(parents=True)
    (tmp_path / "dashboard" / "workflows" / "wf" / "manifest.json").write_text(
        '{\n  "id": "wf",\n  "source": {"note": "the artist\'s renders of 13 Nov 2026"}\n}\n', encoding="utf-8")
    assert guard.main(["--root", str(tmp_path)]) == 1
    assert guard.scan(tmp_path) == ["dashboard/workflows/wf/manifest.json:3: role-date"]
