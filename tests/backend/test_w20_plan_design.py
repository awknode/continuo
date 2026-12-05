"""Lane w20-plan item 1: DESIGN.md names the planning layer (Script views Write | Board, the shot card, shot details with
the professional vocabulary, element versions, portraits in the inspector) before any code (board round 2, variant A)."""
from __future__ import annotations

from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def _section() -> str:
    text = (ROOT / "DESIGN.md").read_text(encoding="utf-8")
    assert "### Planning layer (Script views)" in text
    start = text.index("### Planning layer (Script views)")
    end = text.index("\n### ", start + 10)
    return text[start:end]


def test_planning_section_names_the_views_and_blocks():
    s = _section()
    for word in ("Write | Board | Previz", "Shot card", "Shot details", "Versions", "Portrait", "shot-plan.json", "elements.json"):
        assert word in s, word


def test_planning_vocabulary_fixes_the_board_errors():
    s = _section()
    assert "MCS = Medium Close Shot" in s
    assert "FS = Full Shot" in s
    assert "Drone" in s and "Equipment" in s
    assert "18 · 24 · 35 · 50 · 85 · 135" in s
    assert "Drone" not in s.split("Movement:")[1].split("\n")[0]


def test_planning_section_is_at_most_one_page():
    assert len(_section().splitlines()) <= 45
