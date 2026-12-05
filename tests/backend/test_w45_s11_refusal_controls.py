"""Lane w45-s11 item 3 (cold review of s10, Medium 2): no control character in any refusal built from caller input.

The review ran ``render_spec`` with a key ``bad\\nINJECTED`` and got a two-line refusal. Every s10 refusal that echoes
caller-supplied text (render_spec keys, voice-state take keys, H3 v2 arg names, request_json arg names, folders) now goes
through ONE sanitiser (studio_core/refusal_text.py ``one_line``): control, format (bidi marks), surrogate and line or
paragraph separators become a space, and the echoed text is capped. Never contacts ComfyUI.
"""
from __future__ import annotations

import importlib
import importlib.util
import json
import sys
import unicodedata
from copy import deepcopy
from pathlib import Path

import pytest

from tests.backend.helpers import repository_root

ROOT = repository_root()
GEN = ROOT / "backend/film-suite/dashboard/generation"
HOSTILE = ["bad\nINJECTED", "bad\rINJECTED", "bad\tINJECTED", "bad\x00INJECTED", "bad\u202eDETCEJNI", "bad\u200fINJECTED",
           "bad\u2028INJECTED", "bad\x1b[31mINJECTED"]
_HIDDEN = {"Cc", "Cf", "Cs", "Zl", "Zp"}


def _clean(text: str) -> bool:
    return not any(unicodedata.category(ch) in _HIDDEN for ch in text)


def _load(relative: str, name: str):
    spec = importlib.util.spec_from_file_location(name, ROOT / relative)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


TEXT = _load("backend/film-suite/dashboard/studio_core/refusal_text.py", "w45_s11_refusal_text")
KREA = _load("backend/film-suite/dashboard/generation/krea2_render_spec.py", "w45_s11_krea2_render_spec")
STORE = _load("backend/film-suite/dashboard/voice/store.py", "w45_s11_voice_store")


@pytest.mark.parametrize("raw", HOSTILE)
def test_the_one_sanitiser_turns_every_hidden_character_into_a_space(raw):
    out = TEXT.one_line(raw, 40)
    assert _clean(out) and out.startswith("bad ") and len(out) == len(raw), repr(out)
    assert TEXT.one_line("x" * 500, 40) == "x" * 39 + "\u2026"


@pytest.mark.parametrize("raw", HOSTILE)
def test_a_render_spec_key_with_a_control_character_stays_one_clean_line(raw):
    with pytest.raises(ValueError) as caught:
        KREA.validate_spec({**KREA.default_spec_v2(7, 1024, 1024), raw: 1}, check_files=False)
    message = str(caught.value)
    assert _clean(message), repr(message)
    assert "unexpected bad " in message and len(message) <= 200, message


@pytest.mark.parametrize("raw", HOSTILE)
def test_a_lora_key_with_a_control_character_stays_one_clean_line(raw):
    spec = KREA.default_spec_v2(7, 1024, 1024)
    spec["loras"] = [{"file": "a.safetensors", "strength": 1.0, raw: 2}]
    with pytest.raises(ValueError) as caught:
        KREA.validate_spec(spec, check_files=False)
    assert _clean(str(caught.value)), repr(str(caught.value))


@pytest.mark.parametrize("raw", HOSTILE)
def test_a_voice_take_key_with_a_control_character_stays_one_clean_line(raw):
    body = {"voices": [], "characters": {}, "lines": [], "takes": {"studio:" + raw: {}}}
    with pytest.raises(STORE.VoiceStoreError) as caught:
        STORE.validate_body(body)
    message = str(caught.value)
    assert _clean(message) and "studio:bad " in message, repr(message)


def _generation_package(name: str):
    spec = importlib.util.spec_from_file_location(name, GEN / "__init__.py", submodule_search_locations=[str(GEN)])
    package = importlib.util.module_from_spec(spec)
    sys.modules[name] = package
    spec.loader.exec_module(package)
    return package


@pytest.fixture(scope="module")
def generation():
    name = "w45_s11_generation"
    _generation_package(name)
    yield name
    for key in [k for k in sys.modules if k == name or k.startswith(name + ".")]:
        sys.modules.pop(key, None)


@pytest.mark.parametrize("raw", HOSTILE)
def test_an_h3_v2_arg_name_with_a_control_character_stays_one_clean_line(generation, raw):
    provider = importlib.import_module(generation + ".comfyui_provider")
    folder = ROOT / "workflows" / "minimax-h3-t2v"
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    graph = json.loads((folder / "workflow-api.json").read_text(encoding="utf-8"))
    manifest = deepcopy(manifest)
    manifest["id"] = "minimax-h3-t2v-sampling-v2"
    manifest["sampling"] = {"steps": {"pointer": "/105:9/inputs/steps", "minimum": 1, "maximum": 100}}
    with pytest.raises(ValueError) as caught:
        provider.compile_h3_sampling_request(graph=graph, manifest=manifest, args={"prompt": "x", raw: 1})
    message = str(caught.value)
    assert _clean(message) and "unexpected bad " in message, repr(message)


@pytest.mark.parametrize("raw", HOSTILE)
def test_a_request_json_arg_name_with_a_control_character_stays_one_clean_line(generation, raw):
    identity = importlib.import_module(generation + ".request_identity")
    payload = {"schema": identity.GENERATION_REQUEST_SCHEMA, "client_request_id": "c1", "provider_id": "comfyui",
               "target_id": "minimax-h3-t2v", "args": {"prompt": "x", raw: 1}, "approved_roots": []}
    with pytest.raises(Exception) as caught:
        identity._validate_durable_payload(payload)
    message = str(caught.value)
    assert "unknown or private field" in message, message
    assert _clean(message) and "bad " in message, repr(message)


@pytest.mark.parametrize("raw", HOSTILE)
def test_the_submit_route_answers_the_validator_text_as_one_clean_line(raw):
    from tests.backend.helpers import load_repository_plugin_api
    api = load_repository_plugin_api()

    class Refused:
        def errors(self):
            return [{"loc": ("body", "render_spec"), "msg": f"Value error, render_spec: unexpected {raw} (schema x)"}]
    answer = json.loads(api._render_spec_error(Refused()).body)["error"]
    assert answer["code"] == "invalid_render_spec"
    assert _clean(answer["message"]) and "unexpected bad " in answer["message"], answer
