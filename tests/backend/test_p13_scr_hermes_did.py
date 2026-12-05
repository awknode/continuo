"""Lane p13-scr item 3 (HER-005 / SCR-038): the Script page's "Hermes did" line on the agent path.

Reference: the Cut line (src/timeline/view/timeline-readouts.js HermesDidLine: time, before -> after, Undo, Dismiss).
The page publishes the entry as continuo_suite_state.script.hermes_did {label, at, before, after}; Hermes runs the
line's two buttons as script_hermes_undo / script_hermes_dismiss (no payload). suite_bridge validates both.
"""
from __future__ import annotations

import importlib.util

import pytest

from tests.backend.helpers import repository_root


@pytest.fixture(scope="module")
def bridge():
    path = repository_root() / "backend" / "film-suite" / "dashboard" / "routes" / "shared" / "suite_bridge.py"
    spec = importlib.util.spec_from_file_location("p13_scr_suite_bridge", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_hermes_undo_and_dismiss_are_script_actions_without_payload(bridge):
    for action in ("script_hermes_undo", "script_hermes_dismiss"):
        assert action in bridge.ALL_ACTIONS
        assert bridge.validate_action(action, {}) == {}
        with pytest.raises(bridge.SuiteBridgeError):
            bridge.validate_action(action, {"revision": 1})


def test_the_script_block_names_hermes_did_and_checks_its_fields(bridge):
    # The full published state is validated by validate_state in page-live P13Script step 3 (real page state);
    # here: the validator's script block accepts the key and checks label/at/before/after by length.
    source = (repository_root() / "backend" / "film-suite" / "dashboard" / "routes" / "shared" / "suite_bridge.py").read_text(encoding="utf-8")
    assert '"numbers_locked", "hermes_did"}' in source
    for field, maximum in (("label", 120), ("at", 5), ("before", 80), ("after", 80)):
        assert f'_text(did["{field}"], "script.hermes_did.{field}", {maximum})' in source
