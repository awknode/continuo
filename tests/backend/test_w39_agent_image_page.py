"""Lane w39-agent, fix 4: three things a newcomer agent could not know on the Image page (request B).

* continuo_image_action refused the window_id from continuo_suite_state (image_window_unavailable): the Image pane
  has its own id, listed by continuo_image_state.
* After a batch of 3 the state and the jobs list name one job; only continuo_media_feed lists the three pictures.
* The only documented way to look at a picture returned 2.4 MB of base64 per picture; a small exported copy does.
"""
from __future__ import annotations

import re

from tests.backend.helpers import repository_root

SKILL = repository_root() / "backend" / "film-suite" / "skills" / "continuo" / "SKILL.md"


def _section() -> str:
    text = SKILL.read_text(encoding="utf-8")
    assert "## Image page" in text, "skill continuo has no Image page section"
    return re.sub(r"\s+", " ", text[text.index("## Image page"):].split("\n## ", 1)[0].replace("\r", ""))


def test_the_image_pane_window_id_comes_from_image_state():
    section = _section()
    sentence = next((s for s in re.split(r"(?<=[.!?])\s+", section) if "window_id" in s), "")
    assert "continuo_image_action" in sentence and "continuo_image_state" in sentence, sentence
    assert "not" in sentence and "continuo_suite_state" in sentence, sentence


def test_a_batch_is_listed_by_the_media_feed():
    section = _section()
    sentence = next((s for s in re.split(r"(?<=[.!?])\s+", section) if "batch" in s.lower()), "")
    assert "continuo_media_feed" in sentence and "one job" in sentence, sentence


def test_looking_at_a_picture_uses_a_small_copy():
    section = _section()
    assert re.search(r"continuo_image_export[^.]*long_edge", section), section
    assert re.search(r"continuo_image_picture[^.]*base64", section), section
    assert SKILL.stat().st_size < 10_000
