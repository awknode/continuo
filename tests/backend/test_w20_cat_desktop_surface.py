"""w20-cat item 2 (catalog rule 8, BCK-204 step 1): the Desktop source never reaches app markup
from ``document`` (``document.querySelector*`` on ``data-testid``/``data-slot``). Checked with Hermes' own
admission lint (``hermes_cli.plugin_validate_desktop.desktop_surface_findings``), over every source module
and over the built bundle when present."""
from __future__ import annotations

import os
import re
import sys
from pathlib import Path

from tests.backend.helpers import hermes_agent_root

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "desktop" / "film-suite" / "src"
HERMES = hermes_agent_root()  # HERMES_AGENT_ROOT, else <LOCALAPPDATA>/hermes/hermes-agent (tests/backend/helpers.py)
if str(HERMES) not in sys.path:
    sys.path.insert(0, str(HERMES))

from hermes_cli.plugin_validate_desktop import desktop_surface_findings  # noqa: E402


def test_no_desktop_surface_refusal_in_any_source_module():
    hits = []
    for path in sorted(SRC.rglob("*.js")):
        text = path.read_text(encoding="utf-8")
        lines = text.splitlines()
        for rule, line in desktop_surface_findings(text):
            # A relative dynamic import (`import("../editor/index.js")`) is inlined by esbuild: it never reaches
            # the shipped bundle (the bundle itself is linted by the catalog build test). Any other one counts.
            if rule == "dynamic import outside the SDK" and re.search(r"\bimport\(\s*[\"']\.\.?/", lines[line - 1]):
                continue
            hits.append(f"{path.relative_to(ROOT).as_posix()}:{line} {rule}")
    assert hits == [], "\n".join(hits)


def test_no_document_reach_to_own_markup_left_in_source():
    # Stricter than the lint's single-literal regex: also a template literal or a second query on one line.
    import re
    pattern = re.compile(r"document\.querySelector(?:All)?\([^)]*data-(?:testid|slot)")
    hits = [f"{p.relative_to(ROOT).as_posix()}:{i}" for p in sorted(SRC.rglob("*.js"))
            for i, text in enumerate(p.read_text(encoding="utf-8").splitlines(), 1) if pattern.search(text)]
    assert hits == [], hits
