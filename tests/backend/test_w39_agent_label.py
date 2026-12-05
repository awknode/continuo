"""Lane w39-agent, fix 1: the line the artist reads next to Undo is the label Hermes passes.

Found by playing a newcomer agent (requests C and D): it passed `reason` and no `label`, because the description of
continuo_timeline_apply explains reason and never label. The Cut page then shows the raw verb names
("Hermes 04:25 · fit_to_beats"). The texts must tell the agent to pass label and say who reads it.
"""
from __future__ import annotations

import re

from tests.backend.helpers import repository_root
from tests.backend.test_agent_route_tools import load_tools

ROOT = repository_root()
SKILL = ROOT / "backend" / "film-suite" / "skills" / "continuo" / "SKILL.md"
ROUTE = ROOT / "backend" / "film-suite" / "dashboard" / "routes" / "projects" / "timeline_1.py"


def _sentences(text: str) -> list[str]:
    return [s.strip() for s in re.split(r"(?<=[.!?])\s+(?=[A-Z`a-z])", re.sub(r"\s+", " ", text))]


def label_sentences(text: str) -> list[str]:
    """Sentences that tell the agent to pass the change label and name the artist's Undo line as its reader."""
    return [s for s in _sentences(text) if re.search(r"\blabel\b", s) and "Undo" in s and "artist" in s]


def _limit() -> int:
    source = ROUTE.read_text(encoding="utf-8")
    return int(re.search(r"_TIMELINE_LABEL_MAX\s*=\s*(\d+)", source).group(1))


def test_timeline_apply_and_write_tell_the_agent_to_pass_a_label():
    tools = {name: d for name, _m, _p, d in load_tools().ROUTE_TOOLS}
    for name in ("continuo_timeline_apply", "continuo_timeline_write"):
        found = label_sentences(tools[name])
        assert found, f"{name}: no sentence says to pass label and that the artist reads it next to Undo"
        assert f"at most {_limit()} characters" in found[0], (name, found[0])


def test_the_main_skill_tells_the_agent_to_pass_a_label():
    text = SKILL.read_text(encoding="utf-8")
    found = label_sentences(text)
    assert found, "skill continuo: no sentence says to pass `label` and that the artist reads it next to Undo"
    assert "`label`" in found[0] and "continuo_timeline_apply" in found[0]
    assert SKILL.stat().st_size < 10_000


def test_the_helper_does_not_count_a_clip_label_or_a_reason():
    planted = "Place it like a take: clip {source, label}. reason says why; the revision list keeps it. Undo is the artist's."
    assert label_sentences(planted) == []
