"""w28-fix item 5c (P3 HER-TXT-3): continuo_suite_action's payload description read "script_view {view: value}" with no
allowed values. The values come from the one table the validator checks (suite_bridge.SCRIPT_VIEWS), so the text and
the check can never differ. Reference: music_bridge.ACTION_PAYLOADS names every value (HER-051).
"""
from __future__ import annotations

import pytest

from tests.backend.helpers import load_repository_plugin_api


@pytest.fixture(scope="module")
def bridge():
    return load_repository_plugin_api().suite_bridge


def test_script_view_names_its_values(bridge):
    text = bridge.payload_description()
    assert "script_view {view: write|board|previz}" in text, text[text.find("script_view"):][:80]


def test_the_text_and_the_check_share_one_table(bridge):
    for view in bridge.SCRIPT_VIEWS:
        bridge.validate_action("script_view", {"view": view})
    with pytest.raises(Exception):
        bridge.validate_action("script_view", {"view": "grid"})
