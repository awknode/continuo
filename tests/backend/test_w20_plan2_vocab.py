"""Lane w20-plan2 A3 (owner review): the shot field reads "Framing" with Single, Two shot, Over the shoulder, POV,
Insert, Cutaway, Group; the backend vocabulary refuses the old Establishing code and the page module mirrors it."""
from __future__ import annotations

import importlib.util
import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]


def _plan():
    spec = importlib.util.spec_from_file_location("w20_plan2_shot_plan", ROOT / "backend" / "film-suite" / "dashboard" / "planning" / "shot_plan.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_framing_list_is_the_owners():
    plan = _plan()
    assert [row["name"] for row in plan.VOCABULARY["type"]] == ["Single", "Two shot", "Over the shoulder", "POV", "Insert", "Cutaway", "Group"]


def test_establishing_is_refused_cutaway_accepted():
    plan = _plan()
    doc = plan.empty()
    plan.apply(doc, [{"shot": "sh-0000000a", "details": {"type": "cutaway"}}], None, "artist", "2026-11-05T00:00:00Z")
    assert doc["shots"]["sh-0000000a"]["details"]["type"] == "cutaway"
    with pytest.raises(plan.PlanRefusal) as err:
        plan.apply(doc, [{"shot": "sh-0000000a", "details": {"type": "establishing"}}], None, "artist", "2026-11-05T00:00:00Z")
    assert err.value.reason_code == "type_unknown"


def test_page_vocabulary_mirrors_backend_and_names_framing():
    src = (ROOT / "desktop" / "film-suite" / "src" / "planning" / "shot-vocab.js").read_text(encoding="utf-8")
    plan = _plan()
    page = re.findall(r"\['([a-z_]+)', '([^']+)'\]", src.split("type:")[1].split("\n")[0])
    assert page == [(row["code"], row["name"]) for row in plan.VOCABULARY["type"]]
    assert "['type', 'Framing']" in src
