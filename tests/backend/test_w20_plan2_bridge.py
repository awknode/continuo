"""Lane w20-plan2 B2/B3: the Script view verb takes previz, the page publishes script.view previz, and Keep frame is a
page verb (script_previz_keep {shot}) Hermes can call (the same handler as the inspector's Keep frame)."""
from __future__ import annotations

from tests.backend.test_w17_pgem_bridge import load_bridge, snapshot


def test_previz_view_and_keep_verb():
    bridge = load_bridge()
    bridge.validate_action("script_view", {"view": "previz"})
    bridge.validate_state(snapshot(view="previz", shot="sh-0000000a"))
    bridge.validate_action("script_previz_keep", {"shot": "sh-0000000a"})
    for payload in ({}, {"shot": "2.1"}, {"shot": "sh-0000000a", "x": 1}):
        try:
            bridge.validate_action("script_previz_keep", payload)
        except Exception:  # noqa: BLE001
            continue
        raise AssertionError(payload)
