"""Lane w20-plan item 4: the Script view verb (script_view {view: write|board}) and the published script.view / script.shot."""
from __future__ import annotations

from tests.backend.test_w17_pgem_bridge import load_bridge, snapshot


def test_view_verb_allowed_and_refused():
    bridge = load_bridge()
    assert "script_view" in bridge.ALL_ACTIONS
    bridge.validate_action("script_view", {"view": "board"})
    bridge.validate_action("script_view", {"view": "write"})
    # Changed by w20-plan2 (Previz is the third view now): previz is accepted, every other refusal stays; "grid" refused.
    bridge.validate_action("script_view", {"view": "previz"})
    for payload in ({}, {"view": "grid"}, {"view": 1}, {"view": "board", "x": 1}):
        try:
            bridge.validate_action("script_view", payload)
        except Exception:  # noqa: BLE001
            continue
        raise AssertionError(payload)


def test_published_view_and_shot():
    bridge = load_bridge()
    bridge.validate_state(snapshot(view="board", shot="sh-0000000a"))
    bridge.validate_state(snapshot(view="write", shot=None))
    for bad in ({"view": "grid"}, {"shot": "sh-1"}, {"shot": 3}):
        try:
            bridge.validate_state(snapshot(**bad))
        except Exception:  # noqa: BLE001
            continue
        raise AssertionError(bad)


def test_shot_verb_selects_a_shot_by_id():
    bridge = load_bridge()
    bridge.validate_action("script_shot", {"shot": "sh-0000000a"})
    for payload in ({}, {"shot": "2.2"}, {"shot": "sh-0000000a", "view": "board"}):
        try:
            bridge.validate_action("script_shot", payload)
        except Exception:  # noqa: BLE001
            continue
        raise AssertionError(payload)
