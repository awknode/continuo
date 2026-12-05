"""w41-qwen: the Qwen-Image 2.1 catalog enhancer (create/edit pe-v3-v2) -- guard, official system prompt, budget.
w41-qwen2: the official system prompts are read from the artist's machine; tests use stand-in texts.

Compile only; nothing is sent.  The text chain the image model reads (504 -> 514 -> 515 -> 901 -> 516 -> guard
911/912 -> 505 -> 506 -> 490) is evaluated here with ComfyUI's own node semantics (comfy_extras/nodes_string.py
RegexReplace = re.sub, RegexMatch = re.search; ComfySwitchNode picks on_true/on_false), so a test states what
reaches the image model for a given enhancer answer.
"""
from __future__ import annotations

import importlib.util
import json
import re

import pytest

from tests.backend.helpers import repository_root
from tests.backend.history_snapshot import SNAPSHOT, Recorded, dumps_sha256
from tests.backend.qwen_pe_stand_in import OFFICIAL_SHA256, STAND_IN, pin_stand_ins, stand_in_bytes
from tests.backend.test_p11_imgb_enhancer_guard import JSON_ANSWER, REAL, SOUPS

ROOT = repository_root()
GEN = ROOT / "backend/film-suite/dashboard/generation"
ROUND_ONE = "c8be83d724402812fbb830be256537d2cb84ec25"  # w41/gatefix: seed + rewritten_prompt, no guard
CASES = [("create", 0), ("create", 2), ("edit", 1), ("edit", 3), ("edit", 10)]


def _load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def now():
    return _load("w41_qwen_now", GEN / "qwen_image_workflow_adapter.py").QwenImageWorkflowAdapter()


@pytest.fixture(scope="module")
def guard():
    return _load("w41_qwen_guard", GEN / "qwen_enhancer_guard.py")


@pytest.fixture(scope="module")
def round_one():
    """Round one's compiles (ROUND_ONE), recorded once from the history (fixtures/history_snapshot.v1.json)."""
    return Recorded("c8be83d7:qwen_image_workflow_adapter")


def request(operation="create", enhancer=True, count=0, seed=71, prompt="  Paint a red hat.\nKeep the quoted text: 'A  B'.  "):
    return {"schema": "studio.image-workflow-request/1", "target_id": f"qwen-image-2.1-{operation}-pe-v3-v2",
            "prompt": prompt, "controls": {"prompt_enhancer": enhancer, "seed": seed},
            "references": [{"image": f"filmsuite-ref-{i:032x}.png [temp]", "role": "target" if operation == "edit" and i == 0 else "identity"}
                           for i in range(count)]}


def _flags(inputs):
    return (re.IGNORECASE if inputs["case_insensitive"] else 0) | (re.MULTILINE if inputs["multiline"] else 0) \
        | (re.DOTALL if inputs["dotall"] else 0)


def evaluate(graph, node_id, answer):
    """The value of a text node's output 0, with the TextGenerate node answering ``answer``."""
    node = graph[node_id]
    kind, inputs = node["class_type"], node["inputs"]

    def arg(name):
        value = inputs[name]
        return evaluate(graph, value[0], answer) if isinstance(value, list) else value
    if kind == "TextGenerate":
        return answer
    if kind in ("PrimitiveString", "PrimitiveStringMultiline"):
        return inputs["value"]
    if kind == "PreviewAny":
        return arg("source")
    if kind == "RegexReplace":
        return re.sub(inputs["regex_pattern"], inputs["replace"], arg("string"), count=inputs["count"], flags=_flags(inputs))
    if kind == "RegexMatch":
        try:
            return re.search(inputs["regex_pattern"], arg("string"), _flags(inputs)) is not None
        except re.error:
            return False
    if kind == "ComfySwitchNode":
        return arg("on_true") if arg("switch") else arg("on_false")
    raise AssertionError(f"unexpected node on the text path: {kind}")


def sent(graph, answer):
    """What TextEncodeQwenImage21 490 reads as its prompt."""
    assert graph["490"]["inputs"]["prompt"] == ["506", 0]
    return evaluate(graph, "506", answer)


def _wrap(text):
    return '<think>plan</think>\n{"rewritten_prompt": ' + json.dumps(text, ensure_ascii=False) + ', "wh_ratio": "3:2"}'


# ---- item 1: the guard ------------------------------------------------------------------------------------------

@pytest.mark.parametrize("operation,count", CASES)
def test_catalog_targets_carry_the_area_edit_guard(now, guard, operation, count):
    graph = now.compile(request(operation, True, count))
    assert graph["911"] == {"class_type": "RegexMatch", "inputs": {
        "string": ["516", 0], "regex_pattern": guard.PATTERN, "case_insensitive": True, "multiline": False, "dotall": True}}
    assert graph["912"] == {"class_type": "ComfySwitchNode", "inputs": {
        "switch": ["911", 0], "on_true": ["516", 0], "on_false": ["502", 0]}}
    assert graph["505"]["inputs"] == {"switch": True, "on_true": ["912", 0], "on_false": ["502", 0]}


def test_the_area_edit_route_keeps_the_same_pattern(guard):
    """One pattern for both routes: the area-edit module re-exports the shared one, byte for byte."""
    text = (GEN / "qwen_image_edit_adapter.py").read_text(encoding="utf-8")
    assert "ENHANCER_GUARD_PATTERN = _guard.PATTERN" in text
    base = SNAPSHOT["c8be83d7:qwen_image_edit_adapter:guard_pattern_literal"]  # round one's source line, recorded
    assert "r'" + guard.PATTERN + "'" in base  # the round-one literal, unchanged


BAD = [*SOUPS, JSON_ANSWER, "", "   "]


@pytest.mark.parametrize("operation,count", CASES)
@pytest.mark.parametrize("bad", BAD)
def test_word_soup_or_grounding_json_falls_back_to_the_artists_prompt(now, operation, count, bad):
    graph = now.compile(request(operation, True, count))
    plain = graph["502"]["inputs"]["value"]
    assert sent(graph, bad) == plain            # the raw answer
    assert sent(graph, _wrap(bad)) == plain     # the same text as the PE's rewritten_prompt


@pytest.mark.parametrize("operation,count", CASES)
@pytest.mark.parametrize("good", REAL)
def test_a_real_rewrite_still_reaches_the_image_model(now, operation, count, good):
    graph = now.compile(request(operation, True, count))
    assert sent(graph, _wrap(good)) == good
    assert sent(graph, good) == good


@pytest.mark.parametrize("operation,count", CASES)
def test_enhancer_off_is_byte_identical_to_round_one(now, round_one, operation, count):
    for seed in (0, 71, 2 ** 40):
        r = request(operation, False, count, seed)
        assert dumps_sha256(now.compile(r)) == round_one.sha256(r)


# ---- item 2: the official system prompt, chosen at compile time ---------------------------------------------------
# w41-qwen2: Continuo ships neither official text; the caller reads it from this machine and passes it in. These tests
# use the stand-in texts of tests/backend/qwen_pe_stand_in.py, pinned for one loaded module instance only.

LANE_QWEN = "dc931bc2"  # w41/int2: the goldens lane qwen built (official text in 501, thinking, budget, penalty)


@pytest.fixture(scope="module")
def pinned():
    module = _load("w41_qwen2_stand_in", GEN / "qwen_image_workflow_adapter.py")
    pin_stand_ins(module)
    return module


@pytest.fixture(scope="module")
def present(pinned):
    return pinned.QwenImageWorkflowAdapter(system_prompts={task: stand_in_bytes(task) for task in STAND_IN})


@pytest.mark.parametrize("operation,count,task", [("create", 0, "t2i"), ("create", 2, "edit"), ("edit", 1, "edit"),
                                                  ("edit", 3, "edit"), ("edit", 10, "edit")])
def test_the_rewriter_gets_the_system_prompt_of_its_checkpoint(present, operation, count, task):
    graph = present.compile(request(operation, True, count))
    assert graph["501"]["inputs"]["value"] == STAND_IN[task]
    assert graph["513"]["inputs"] == {"switch": True, "on_true": ["501", 0], "on_false": ["512", 0]}
    assert graph["504"]["inputs"]["system_prompt"] == ["513", 0] and graph["504"]["inputs"]["use_default_template"] is True
    assert evaluate(graph, "513", "") == STAND_IN[task]  # what TextGenerate reads as its system prompt
    # the checkpoint and the text belong together: PE-T2I + t2i text, PE-I2I + edit text (pe_core.py:111-134)
    assert graph["500"]["inputs"]["clip_name"].endswith("_pe_t2i.int8_convrot.safetensors" if task == "t2i"
                                                        else "_pe_i2i.int8_convrot.safetensors")


@pytest.mark.parametrize("name,operation,count,task", [("create-1-0", "create", 0, "t2i"), ("create-1-2", "create", 2, "edit"),
                                                       ("edit-1-10", "edit", 10, "edit")])
def test_with_its_text_the_graph_is_the_one_lane_qwen_built(present, name, operation, count, task):
    """Lane qwen's golden (committed snapshot of LANE_QWEN, workflow pins moved to the current graphs, the default
    enhancer text of node 501 left empty), its system prompt value replaced by the stand-in: every other byte equal."""
    golden = json.loads((ROOT / "tests/backend/fixtures/qwen-image-pe-v3/lane-qwen" / f"{name}.submit.json").read_text(encoding="utf-8"))
    golden["prompt"]["501"]["inputs"]["value"] = STAND_IN[task]
    assert present.submit_body(request(operation, True, count), "qwen-proof-1") == golden


def test_the_pin_is_qwens_two_texts_and_the_files_are_named_after_their_checkpoints():
    module = _load("w41_qwen2_shipped_pin", GEN / "qwen_image_workflow_adapter.py")
    assert module.SYSTEM_PROMPT_SHA256 == OFFICIAL_SHA256
    manifest = json.loads((ROOT / "workflows/qwen-image-2.1-create-pe-v3-v2/manifest.json").read_text(encoding="utf-8"))
    enhancer = manifest["enhancer"]
    assert module.SYSTEM_PROMPT_FOLDER == "text_encoders"
    assert module.SYSTEM_PROMPT_FILES == {
        "t2i": enhancer["t2i_model"].removesuffix(".safetensors") + ".system_prompt.txt",
        "edit": enhancer["i2i_model"].removesuffix(".safetensors") + ".system_prompt.txt"}
    assert not any((GEN / name).exists() for name in ("qwen_pe_system_prompt_t2i.txt", "qwen_pe_system_prompt_edit.txt"))


@pytest.mark.parametrize("operation", ["create", "edit"])
def test_round_one_sent_no_system_prompt(round_one, operation):
    """The defect, on round one's graph: switch 513 off, so the rewriter's system prompt was the empty string 512."""
    graph = round_one.compile(request(operation, True, 1))
    assert graph["513"]["inputs"]["switch"] is False and evaluate(graph, "513", "") == ""
    assert graph["501"]["inputs"]["value"] == ""  # the public graph ships no default enhancer text


def test_only_the_pinned_text_counts_as_present(pinned):
    good = stand_in_bytes("t2i")
    read = pinned.official_system_prompt
    assert read("t2i", good) == STAND_IN["t2i"]
    assert read("t2i", stand_in_bytes("t2i", crlf=True)) == STAND_IN["t2i"]  # a CRLF copy reads the same text
    assert read("t2i", stand_in_bytes("t2i", trailing_newline=False)) == STAND_IN["t2i"]
    for bad in (None, b"", good.replace(b"t2i", b"T2I"), b"header line\n" + good, good + b"\nextra",
                b"\xff\xfe" + good, good + b" " * (64 * 1024)):
        assert read("t2i", bad) is None, bad[:40] if bad else bad
    assert read("edit", good) is None  # the t2i text is not the edit text
    adapter = pinned.QwenImageWorkflowAdapter(system_prompts={"t2i": good.replace(b"t2i", b"T2I"), "edit": stand_in_bytes("edit")})
    assert adapter.system_prompts == {"t2i": None, "edit": STAND_IN["edit"]}


ITEM_ONE = "77dae30b484d63b9d706a3e4586b1bef071c5c1f"  # w41-qwen item 1: guard, no system prompt, no thinking


@pytest.fixture(scope="module")
def item_one():
    """Item one's compiles (ITEM_ONE), recorded once from the history (fixtures/history_snapshot.v1.json)."""
    return Recorded("77dae30b:qwen_image_workflow_adapter")


@pytest.mark.parametrize("operation,count", CASES)
@pytest.mark.parametrize("given", ["none", "other", "half"])
def test_without_its_text_the_enhancer_runs_as_published(pinned, item_one, operation, count, given):
    """No text, another text, or only the other task's text: the graph lane qwen's item 1 built (guard and parse,
    no system prompt, thinking off, 8192 tokens, presence 0), byte for byte."""
    task = "edit" if count else "t2i"
    texts = {"none": None, "other": {t: b"some other prompt" for t in STAND_IN},
             "half": {("t2i" if task == "edit" else "edit"): stand_in_bytes("t2i" if task == "edit" else "edit")}}[given]
    adapter = pinned.QwenImageWorkflowAdapter(system_prompts=texts)
    for seed in (0, 71):
        r = request(operation, True, count, seed)
        assert dumps_sha256(adapter.compile(r)) == item_one.sha256(r)
    gen = adapter.compile(request(operation, True, count))["504"]["inputs"]
    assert gen["thinking"] is False and gen["max_length"] == 8192 and gen["sampling_mode.presence_penalty"] == 0


# ---- item 3: thinking and token budget ------------------------------------------------------------------------------

FIXTURES = ROOT / "tests/backend/fixtures/qwen-image-pe-v3"
# QwenLM prompt_rewrite pe_core.py:83-97 PROFILES and README "thinking | on (required)"
OFFICIAL = {"t2i": {"max_new_tokens": 16256, "presence_penalty": 1.5}, "edit": {"max_new_tokens": 24000, "presence_penalty": 0}}


@pytest.mark.parametrize("operation,count,task", [("create", 0, "t2i"), ("create", 2, "edit"), ("edit", 1, "edit"),
                                                  ("edit", 3, "edit"), ("edit", 10, "edit")])
def test_the_rewriter_thinks_with_the_official_budget(present, operation, count, task):
    gen = present.compile(request(operation, True, count))["504"]["inputs"]
    assert gen["thinking"] is True
    # TextGenerate max_length counts generated tokens only (ComfyUI qwen35.py _generate_mtp: while len(ids) <
    # max_length over the generated ids), so it is max_new_tokens.
    assert gen["max_length"] == OFFICIAL[task]["max_new_tokens"]
    assert gen["sampling_mode.presence_penalty"] == OFFICIAL[task]["presence_penalty"]
    # the installed node's declared bounds (object_info fixture of the pinned engine)
    schema = json.loads((FIXTURES / "health-object-info.json").read_text())["TextGenerate"]["input"]
    bounds = schema["required"]["max_length"][1]
    assert bounds["min"] <= gen["max_length"] <= bounds["max"]
    on = next(o for o in schema["required"]["sampling_mode"][1]["options"] if o["key"] == "on")["inputs"]
    presence = on["optional"]["presence_penalty"][1]
    assert presence["min"] <= gen["sampling_mode.presence_penalty"] <= presence["max"]
    assert schema["optional"]["thinking"][0] == "BOOLEAN"


@pytest.mark.parametrize("operation", ["create", "edit"])
def test_round_one_ran_without_thinking_on_8192(round_one, operation):
    gen = round_one.compile(request(operation, True, 1))["504"]["inputs"]
    assert gen["thinking"] is False and gen["max_length"] == 8192 and gen["sampling_mode.presence_penalty"] == 0


@pytest.mark.parametrize("operation,count", CASES)
def test_a_rewrite_cut_off_inside_its_think_block_falls_back(present, operation, count):
    """Budget spent while thinking: TextGenerate returns "" as its text (nodes_textgen.py:90-99, reasoning without
    </think> after a prompt that opened <think>); the guard then passes the artist's prompt."""
    graph = present.compile(request(operation, True, count))
    assert sent(graph, "") == graph["502"]["inputs"]["value"]
    # a stray reasoning tail before the answer is still cut by 514
    assert sent(graph, "reasoning tail</think>\n" + _wrap(REAL[0]).split("</think>\n", 1)[1]) == REAL[0]
