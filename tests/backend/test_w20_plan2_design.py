"""Lane w20-plan2 item B1: DESIGN.md names Previz (one set per scene, every shot a camera; the shot record the only
camera authority; Keep frame = role Previz, never a keyframe; Hermes proposal; the guide seam) before any Previz code."""
from __future__ import annotations

from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def _section() -> str:
    text = (ROOT / "DESIGN.md").read_text(encoding="utf-8")
    assert "### Previz (Script view)" in text
    start = text.index("### Previz (Script view)")
    return text[start:text.index("\n### ", start + 10)]


def test_previz_entry_names_the_contract():
    s = _section()
    for word in ("One set per scene", "only camera authority", "figure instances", "never a\n  keyframe", "Keep frame",
                 "Start and End", "continuo_previz_", "evaluate(scene, shot, t)", "18 · 24 · 35 · 50 · 85 · 135", "metres, y up"):
        assert word in s, word


def test_previz_entry_is_short():
    assert len(_section().splitlines()) <= 25
