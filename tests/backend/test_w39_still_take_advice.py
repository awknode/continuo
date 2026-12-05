"""Maintainer finding (the design notes).

A locked-off shot with a small moving subject is a correct take. The poll's advice already reads "Little motion: check
the take"; the texts Hermes reads (tool descriptions, the bundled video skill) must say the same: look first, and
re-roll only when the prompt asked for motion.
"""
from __future__ import annotations

import re

import pytest

from tests.backend.helpers import repository_root

ROOT = repository_root()
PLUGIN = ROOT / "backend" / "film-suite"
TEXTS = {
    "agent_tools.py": PLUGIN / "agent_tools.py",
    "__init__.py": PLUGIN / "__init__.py",
    "video-prompts": PLUGIN / "skills" / "video-prompts" / "SKILL.md",
}
REROLL = re.compile(r"re-roll|seed ?\+ ?1", re.IGNORECASE)
STILL = re.compile(r"frozen|barely[_ ]moves", re.IGNORECASE)
CONDITION = "asked for motion"


def _flat(path) -> str:
    """Source text with Python string joins and line wraps removed, so a sentence is one run of text."""
    text = path.read_text(encoding="utf-8")
    text = re.sub(r'"\s*\n\s*"', "", text)
    return re.sub(r"\s+", " ", text)


def _advice_sentences(text: str) -> list[str]:
    """Every sentence that pairs a still-take verdict with a re-roll."""
    return [s.strip() for s in re.split(r"(?<=[.!?])\s+(?=[A-Z`\-])", text) if STILL.search(s) and REROLL.search(s)]


@pytest.mark.parametrize("name", sorted(TEXTS))
def test_a_reroll_for_a_still_take_is_tied_to_the_prompt_asking_for_motion(name):
    sentences = _advice_sentences(_flat(TEXTS[name]))
    assert sentences, f"{name}: no sentence pairs a still-take verdict with a re-roll; this test has lost its subject"
    unconditional = [s[:160] for s in sentences if CONDITION not in s]
    assert unconditional == [], f"{name}: tells Hermes to re-roll a still take without the condition: {unconditional}"


@pytest.mark.parametrize("name", sorted(TEXTS))
def test_the_text_says_a_locked_shot_with_small_motion_is_right(name):
    text = _flat(TEXTS[name])
    assert re.search(r"locked shot with (a )?small (moving subject|motion)", text), name


def test_the_helper_finds_an_unconditional_reroll():
    planted = "Set the seed. A poll with frozen=true barely moves: re-roll with seed+1, same args. H3 sound follows."
    assert _advice_sentences(planted) == ["A poll with frozen=true barely moves: re-roll with seed+1, same args."]
    assert CONDITION not in _advice_sentences(planted)[0]
