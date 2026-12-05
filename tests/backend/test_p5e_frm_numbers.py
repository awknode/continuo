"""Lane p5e-frm item 2 (SCR-069, script decision 17): the published Script state carries numbers_locked, so Hermes reads
the value the artist's View > Lock scene numbers wrote (the hand calls POST /projects/script/numbers, the route of
continuo_script_numbers). The bridge validator accepts the boolean and refuses anything else."""
from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
_spec = importlib.util.spec_from_file_location("p5e_frm_suite_bridge", ROOT / "backend" / "film-suite" / "dashboard" / "routes" / "shared" / "suite_bridge.py")
bridge = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(bridge)


def _state(**script):
    return {
        "schema": "studio.suite-ui-state/1", "page": "script", "screen": "page", "surface_visible": True,
        "project": {"project_id": "prj_" + "a" * 32, "name": "Harbour film"},
        "script": {"state": "ready", "revision": 3, "scenes": [{"id": "s-0000000a", "number": "1", "heading": "INT. A - DAY"}], **script},
    }


def _valid(state):
    return bridge.validate_state(state)


@pytest.mark.parametrize("locked", [True, False])
def test_published_script_state_carries_numbers_locked(locked):
    out = _valid(_state(numbers_locked=locked))
    assert out["script"]["numbers_locked"] is locked


@pytest.mark.parametrize("bad", ["yes", 1, None, "true"])
def test_numbers_locked_must_be_a_boolean(bad):
    with pytest.raises(bridge.SuiteBridgeError):
        _valid(_state(numbers_locked=bad))
