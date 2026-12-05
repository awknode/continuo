"""w41 img-b F8: FLUX.3 create, upsampler on -> the upsampler input opens with "TARGET CANVAS: W:H".

Compile only.  Off (or absent) compiles byte-identical to the base adapter (b8c5197b), as recorded in fixtures/history_snapshot.v1.json.
"""
from __future__ import annotations

import importlib.util
import json

import pytest

from tests.backend.helpers import repository_root
from tests.backend.history_snapshot import Recorded, dumps_sha256

ROOT = repository_root()
GEN = ROOT / "backend/film-suite/dashboard/generation"
BASE = "b8c5197b8281fbc4a3f1bc5315f7aef06b2b3ca5"
TARGET = "flux3-klein-sd-create-v1"
WORDS = "  A red kite over a beach.\nKeep 'A  B'.  "


def _load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def now():
    return _load("w41_imgb_f8_now", GEN / "catalog_create_workflow_adapter.py").create_adapter()


@pytest.fixture(scope="module")
def base():
    """The base adapter's compiles (BASE), recorded once from the history."""
    return Recorded("b8c5197b:catalog_create_workflow_adapter")


def _request(**controls):
    return {"schema": "studio.image-workflow-request/1", "target_id": TARGET, "prompt": WORDS, "controls": controls, "references": []}


@pytest.mark.parametrize("aspect,ratio", [("16:9 (Widescreen)", "16:9"), ("1:1 (Square)", "1:1"), ("9:16 (Portrait Widescreen)", "9:16"),
                                          ("21:9 (Ultrawide)", "21:9")])
def test_upsampler_on_reads_the_canvas_line_first(now, aspect, ratio):
    g = now.compile(_request(prompt_upsampler=True, aspect_ratio=aspect))
    assert g["32"]["inputs"]["prompt"] == f"TARGET CANVAS: {ratio}\n{WORDS}"
    assert g["2"]["inputs"]["value"] == WORDS  # the caption source stays the artist's words
    assert g["33"]["inputs"] == {"switch": True, "on_true": ["32", 0], "on_false": ["2", 0]}


def test_upsampler_on_differs_from_base_only_in_the_upsampler_input(now, base):
    controls = {"prompt_upsampler": True, "aspect_ratio": "16:9 (Widescreen)", "seed": 9}
    g, b = now.compile(_request(**controls)), base.compile(_request(**controls))
    assert b["32"]["inputs"]["prompt"] == ["2", 0]
    g["32"]["inputs"]["prompt"] = ["2", 0]
    assert json.dumps(g, sort_keys=True) == json.dumps(b, sort_keys=True)


@pytest.mark.parametrize("controls", [{}, {"prompt_upsampler": False}, {"prompt_upsampler": False, "aspect_ratio": "21:9 (Ultrawide)", "seed": 4}])
def test_upsampler_off_is_byte_identical_to_base(now, base, controls):
    assert dumps_sha256(now.compile(_request(**controls))) == base.sha256(_request(**controls))
