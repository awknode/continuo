"""Lane p13b-scr (HER-005): the published "Hermes did" entry names the scene that carries the H mark.

The Script page publishes continuo_suite_state.script.hermes_did {label, at, before, after, scene}. suite_bridge
validates EVERY published state, so the optional key must be accepted (a scene id or null) and anything else
refused; a refused field would drop the whole window for Hermes.
"""
from __future__ import annotations

import importlib.util

import pytest

from tests.backend.helpers import repository_root


@pytest.fixture(scope="module")
def bridge():
    path = repository_root() / "backend" / "film-suite" / "dashboard" / "routes" / "shared" / "suite_bridge.py"
    spec = importlib.util.spec_from_file_location("p13b_scr_suite_bridge", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _state(did):
    return {
        "schema": "studio.suite-ui-state/1", "page": "script", "screen": "page", "surface_visible": True,
        "project": {"project_id": "prj_" + "a" * 32, "name": "Bootsverleiherin"},
        "script": {"state": "ready", "revision": 3, "scenes": [{"id": "s-0000abcd", "number": "1", "heading": "INT. BÜRO - TAG"}], "hermes_did": did},
    }


def _did(**extra):
    return {"label": "write scene", "at": "12:27", "before": "Draußen", "after": "Ein Hund bellt. Draußen", **extra}


def test_hermes_did_names_the_marked_scene(bridge):
    out = bridge.validate_state(_state(_did(scene="s-0000abcd")))
    assert out["script"]["hermes_did"]["scene"] == "s-0000abcd"


def test_hermes_did_scene_may_be_null_or_absent(bridge):
    assert bridge.validate_state(_state(_did(scene=None)))["script"]["hermes_did"]["scene"] is None
    assert "scene" not in bridge.validate_state(_state(_did()))["script"]["hermes_did"]


@pytest.mark.parametrize("bad", ["scene-3", "s-0000ABCD", 3, "", ["s-0000abcd"]])
def test_hermes_did_scene_refuses_anything_but_a_scene_id(bridge, bad):
    with pytest.raises(bridge.SuiteBridgeError, match="script.hermes_did.scene is invalid"):
        bridge.validate_state(_state(_did(scene=bad)))


def test_hermes_did_still_refuses_unknown_keys(bridge):
    with pytest.raises(bridge.SuiteBridgeError, match="script.hermes_did fields are invalid"):
        bridge.validate_state(_state(_did(scene="s-0000abcd", line=4)))
