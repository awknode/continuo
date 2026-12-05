"""Lane w45-s11 item 4 (cold review of s10, Medium 3): a refusal the PAGE shows reads in the artist's words; the agent's
guidance (tool, field and form names) travels beside it in ``hint``, in the same JSON the tool caller receives.

Which s10 refusals the page renders (desktop source, read for this lane):
- ``/image/edit`` (EditRequestError): use-image-generative.js:106-110 ``errText`` and use-image-outpaint.js:150
  ``editErrText`` show ``error.message``; ``/image/box/prompt`` (EditRequestError, BoxError): use-image-box.js:209,219.
  These are changed here.
- Agent-only (unchanged): ``/image/mask-job`` (MaskJobError: mask-job.js:19 throws, every caller shows its own fixed text
  through maskJobThrownText / maskJobFailText); workflow-health ``_unregistered_target`` (use-image-target.js:43-46 asks
  only for catalog workflow targets and reads only ``state``); workflow-submit only sends catalog targets
  (use-image-generation.js:448-449); agent_tools.py ``render_spec is required`` (tool handler only).
Never contacts ComfyUI.
"""
from __future__ import annotations

import importlib
import json
import re

import pytest

from tests.backend.helpers import load_repository_plugin_api

API = load_repository_plugin_api()
EDIT = importlib.import_module(API._image_contract_module().__package__ + ".image_edit_contract")
BOX = importlib.import_module(API._image_contract_module().__package__ + ".image_box")

# Tool names, field paths and forms the artist never reads: continuo_*, a snake_case or dotted name, {...}, [i].
_AGENT_WORDS = re.compile(r"continuo_|\{|\}|\[\d|\b[a-z]+_[a-z_]+\b|\b[a-z]+\.[a-z_]+\b")

CASES = [
    ({"operation": "fill", "model": "qwen-image-2.1", "prompt": "x"}, "{family, variant?, files?}"),
    ({"operation": "fill", "model": "qwen-image-2.1", "prompt": "x"}, "continuo_image_edit_capabilities"),
    ({"operation": "fill", "model": {"family": 3}, "prompt": "x"}, "{family, variant?, files?}"),
    ({"operation": "fill", "prompt": "x", "model": {"family": "qwen-image-2.1", "files": "a"}}, "{role: file name}"),
    ({"operation": "fill", "prompt": "x", "references": "a"}, "{ref, role?, strength?}"),
    ({"operation": "fill", "prompt": "x", "references": [{"ref": 5}]}, "{ref (1-128 characters), role?, strength?}"),
    ({"operation": "fill", "prompt": "x", "references": [{"ref": "a", "role": "boss"}]}, "identity"),
    ({"operation": "fill", "prompt": "x", "options": "a"}, "options"),
    ({"operation": "fill", "prompt": "x", "options": {"instruction_mode": "free"}}, "instruction_mode"),
]


@pytest.mark.parametrize("raw, guidance", CASES)
def test_an_edit_refusal_reads_in_artist_words_and_carries_the_agent_hint(raw, guidance):
    with pytest.raises(EDIT.EditRequestError) as caught:
        EDIT.normalize_request(raw)
    exc = caught.value
    assert not _AGENT_WORDS.search(exc.message), exc.message
    assert guidance in (exc.hint or ""), (exc.message, exc.hint)


def test_a_box_refusal_reads_in_artist_words_and_carries_the_agent_hint():
    with pytest.raises(BOX.BoxError) as caught:
        BOX.normalize_boxes(["not a box"])
    exc = caught.value
    assert not _AGENT_WORDS.search(exc.message), exc.message
    assert "{id, intent, desc, bbox, target_bbox?}" in (exc.hint or ""), (exc.message, exc.hint)


def test_the_edit_route_answers_message_and_hint_side_by_side():
    exc = EDIT.EditRequestError("invalid_edit_request", "The edit model choice is not readable", hint="model is an object")
    answer = json.loads(API._edit_refusal(422, exc).body)["error"]
    assert answer == {"code": "invalid_edit_request", "message": "The edit model choice is not readable", "hint": "model is an object"}
    plain = json.loads(API._edit_refusal(422, EDIT.EditRequestError("invalid_edit_request", "Variants must be 1 to 4")).body)["error"]
    assert plain == {"code": "invalid_edit_request", "message": "Variants must be 1 to 4"}


def test_the_tool_caller_receives_the_hint_in_the_same_answer_as_the_page():
    """Through the mounted /image/edit route (the one the page posts to and continuo_image_edit dispatches to)."""
    import asyncio
    from tests.backend import test_image_edit as support

    async def run():
        scene = support.RouteTests()
        await scene.asyncSetUp()
        try:
            body = scene.body(model="qwen-image-2.1")
            response = await scene.http.post("/image/edit", json=body)
            return response.status_code, response.json()
        finally:
            await scene.asyncTearDown()
    status, answer = asyncio.run(run())
    assert status == 422, answer
    error = answer["error"]
    assert error["code"] == "invalid_edit_request" and error["message"] == "The edit model choice is not readable", answer
    assert "continuo_image_edit_capabilities" in error["hint"] and "{family, variant?, files?}" in error["hint"], answer
