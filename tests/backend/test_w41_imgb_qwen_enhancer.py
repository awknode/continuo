"""w41 img-b F6: Qwen-Image 2.1 catalog enhancer (create/edit pe-v3-v2) -- run seed and rewritten_prompt only.

Compile only.  With prompt_enhancer false every compile is byte-identical to the base adapter (b8c5197b, recorded in
fixtures/history_snapshot.v1.json).
"""
from __future__ import annotations

import importlib.util
import json
import re

import pytest

from tests.backend.helpers import repository_root
from tests.backend.history_snapshot import Recorded, dumps_sha256

ROOT = repository_root()
GEN = ROOT / "backend/film-suite/dashboard/generation"
BASE = "b8c5197b8281fbc4a3f1bc5315f7aef06b2b3ca5"


def _load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def now():
    return _load("w41_imgb_f6_now", GEN / "qwen_image_workflow_adapter.py").QwenImageWorkflowAdapter()


@pytest.fixture(scope="module")
def base():
    """The base adapter's compiles (BASE), recorded once from the history."""
    return Recorded("b8c5197b:qwen_image_workflow_adapter")


def request(operation="create", enhancer=True, count=0, seed=71):
    return {"schema": "studio.image-workflow-request/1", "target_id": f"qwen-image-2.1-{operation}-pe-v3-v2",
            "prompt": "  Paint a red hat.\nKeep the quoted text: 'A  B'.  ", "controls": {"prompt_enhancer": enhancer, "seed": seed},
            "references": [{"image": f"filmsuite-ref-{i:032x}.png [temp]", "role": "target" if operation == "edit" and i == 0 else "identity"}
                           for i in range(count)]}


CASES = [("create", 0), ("create", 2), ("edit", 1), ("edit", 10)]


@pytest.mark.parametrize("operation,count", CASES)
def test_enhancer_off_is_byte_identical_to_base(now, base, operation, count):
    for seed in (0, 71, 2 ** 40):
        r = request(operation, False, count, seed)
        assert dumps_sha256(now.compile(r)) == base.sha256(r)


@pytest.mark.parametrize("operation,count", CASES)
def test_enhancer_samples_with_the_run_seed(now, operation, count):
    seeds = [now.compile(request(operation, True, count, seed))["504"]["inputs"]["sampling_mode.seed"] for seed in (71, 72, 73)]
    assert seeds == [71, 72, 73]  # a batch (seed + index) gets one rewrite per picture


def _regex_replace(inputs, text):
    """ComfyUI RegexReplace.execute (comfy_extras/nodes_string.py:397-406): re.sub with the node's flags."""
    flags = (re.IGNORECASE if inputs["case_insensitive"] else 0) | (re.MULTILINE if inputs["multiline"] else 0) \
        | (re.DOTALL if inputs["dotall"] else 0)
    return re.sub(inputs["regex_pattern"], inputs["replace"], text, count=inputs["count"], flags=flags)


def _sent(graph, answer):
    """The cleaned rewrite: 504's answer through 514 -> 515 -> 901 -> 516 (505 on_true).

    Changed by w41-qwen item 1: on this branch 505 on_true is the area-edit guard 912, whose on_true is 516 (the
    guard's own fall-back is proven in test_w41_qwen_enhancer.py); the base graph still wires 505 -> 516. Each form
    is checked exactly; this parse proof reads 516."""
    if graph["505"]["inputs"]["on_true"] == ["912", 0]:
        assert graph["912"]["inputs"] == {"switch": ["911", 0], "on_true": ["516", 0], "on_false": ["502", 0]}
    else:
        assert graph["505"]["inputs"]["on_true"] == ["516", 0] and "912" not in graph
    assert graph["516"]["inputs"]["string"] == ["901", 0]
    assert graph["901"]["inputs"]["string"] == ["515", 0] and graph["515"]["inputs"]["string"] == ["514", 0]
    text = answer
    for node in ("514", "515", "901", "516"):
        text = _regex_replace(graph[node]["inputs"], text)
    return text


ANSWERS = [
    ('<think>plan the hat</think>\n{"rewritten_prompt": "A red felt hat on a chair, soft window light.", "wh_ratio": "3:2"}',
     "A red felt hat on a chair, soft window light."),
    ('{"rewritten_prompt": "Replace the hat with a \\"Panama\\" hat; keep the face.", "wh_ratio": "", "ratio_follow": "<image1>"}',
     'Replace the hat with a "Panama" hat; keep the face.'),
    ('{\n  "rewrited_prompt": "Paint the wall teal.",\n  "wh_ratio": "16:9"\n}', "Paint the wall teal."),
    ('{"wh_ratio": "9:16", "rewritten_prompt": "A tall lighthouse at dusk, path from 1:1 crop"}', "A tall lighthouse at dusk, path from 1:1 crop"),
]


@pytest.mark.parametrize("operation,count", CASES)
@pytest.mark.parametrize("answer,expected", ANSWERS)
def test_only_rewritten_prompt_reaches_the_image_model(now, operation, count, answer, expected):
    assert _sent(now.compile(request(operation, True, count)), answer) == expected


@pytest.mark.parametrize("answer,expected", ANSWERS[:2])
def test_base_leaked_the_ratio_fields(base, answer, expected):
    """The defect this fixes, shown on the base graph: wh_ratio / ratio_follow values land in the text."""
    sent = _sent(base.compile(request("edit", True, 1)), answer)
    assert sent != expected and ("3:2" in sent or "<image1>" in sent)


def test_an_answer_without_the_key_passes_unchanged(now):
    plain = "A red hat on a chair."
    assert _sent(now.compile(request("create", True, 0)), plain) == plain
