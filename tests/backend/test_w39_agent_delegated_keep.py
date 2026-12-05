"""Lane w39-agent, fix 3: "keep the best one" is the artist handing over the choice.

Found by playing a newcomer agent (request B): it made three pictures, then asked the artist which one to keep and under
what name, because the skill and continuo_image_keep forbid keeping on the artist's behalf without saying what holds
when the artist asks for exactly that. The folder and file rules stay as they are.
"""
from __future__ import annotations

import re

from tests.backend.helpers import repository_root
from tests.backend.test_agent_route_tools import load_tools

SKILL = repository_root() / "backend" / "film-suite" / "skills" / "continuo" / "SKILL.md"
ASKED = re.compile(r"artist (?:asks|asked|hands|tells|told) you[^.]*\b(?:pick|choose|choice|best)\b", re.I)


def delegated(text: str) -> list[str]:
    """Sentences that say what to do when the artist asks Hermes to choose, and that end in a keep."""
    flat = re.sub(r"\s+", " ", text)
    return [s for s in re.split(r"(?<=[.!?])\s+", flat) if ASKED.search(s) and re.search(r"\bkeep\b", s, re.I)]


def test_the_skill_says_what_to_do_when_the_artist_hands_over_the_choice():
    text = SKILL.read_text(encoding="utf-8")
    consent = text[text.index("## Consent"):]
    found = delegated(consent)
    assert found, "Consent: nothing says that 'keep the best one' is to be done, not asked back"
    assert re.search(r"\bname\b", found[0]) and re.search(r"say which one[^.]*why", found[0]), found[0]
    assert "Never approve a folder" in consent and "never pick a file the artist did not name" in consent.lower()
    assert SKILL.stat().st_size < 10_000


def test_image_keep_says_the_same():
    tools = {name: d for name, _m, _p, d in load_tools().ROUTE_TOOLS}
    assert delegated(tools["continuo_image_keep"]), tools["continuo_image_keep"]
    assert "belong to the artist" in tools["continuo_image_keep"]


def test_the_helper_needs_both_the_request_and_the_keep():
    assert delegated("Never rate or keep on the artist's behalf.") == []
    assert delegated("When the artist asks you to pick, describe the pictures.") == []
