"""Lane w45-s10 item 6: a refusal that names a field also names the form it takes (voice state, image edit request).

Seen in the 1.1.2 agent probe: #53 ``voices[0].id is invalid`` (the form is voice_<12 hex>) and #126 ``The model choice is
invalid`` (an object {family, variant?, files?} was expected; the agent sent a string). Every "is invalid" refusal of the
voice state and the edit request validators now says the expected form.
"""
from __future__ import annotations

import importlib.util
import re

import pytest

from tests.backend.helpers import repository_root

ROOT = repository_root()


def _load(relative, name):
    spec = importlib.util.spec_from_file_location(name, ROOT / relative)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


STORE = _load("backend/film-suite/dashboard/voice/store.py", "w45_s10_voice_store")


def _voice(**over):
    voice = {"id": "voice_0123456789ab", "name": "Fisher", "source": "description", "clip": None, "words": "",
             "description": "a low calm voice", "seed": None, "profile": {}}
    voice.update(over)
    return voice


def _body(**over):
    body = {"voices": [_voice()], "characters": {}, "lines": [], "takes": {}}
    body.update(over)
    return body


def _refusal(body):
    with pytest.raises(STORE.VoiceStoreError) as caught:
        STORE.validate_body(body)
    return str(caught.value)


@pytest.mark.parametrize("body, form", [
    (_body(voices=[_voice(id="Fisher")]), "voice_<12 hex>"),
    (_body(voices=[_voice(), _voice()]), "used twice"),
    (_body(lines=[{"id": "1", "character": "A", "text": "", "direction": ""}]), "line_<12 hex>"),
    (_body(takes={"take-1": {"line_id": "line_0123456789ab", "selected": False, "gain_db": 0, "facts": {}}}), "studio:<36"),
])
def test_voice_state_id_refusals_name_the_form(body, form):
    message = _refusal(body)
    assert form in message and not message.endswith("is invalid"), message


def test_project_id_refusal_names_the_form():
    with pytest.raises(STORE.VoiceStoreError) as caught:
        STORE.read(ROOT, "harbour")
    assert "prj_<32 hex>" in str(caught.value), str(caught.value)


def test_no_voice_store_refusal_says_only_is_invalid():
    for path in ("backend/film-suite/dashboard/voice/store.py", "backend/film-suite/dashboard/routes/audio/takes_1.py"):
        text = (ROOT / path).read_text(encoding="utf-8")
        assert not re.search(r'is invalid"\)', text), path


EDIT = None


def _edit():
    global EDIT
    if EDIT is None:
        from tests.backend.helpers import load_repository_plugin_api
        api = load_repository_plugin_api()
        EDIT = __import__("importlib").import_module(api._image_contract_module().__package__ + ".image_edit_contract")
    return EDIT


@pytest.mark.parametrize("raw, form", [
    ({"operation": "fill", "model": "qwen-image-2.1", "prompt": "x"}, "{family"),
    ({"operation": "fill", "model": {"family": 3}, "prompt": "x"}, "family"),
    ({"operation": "fill", "prompt": "x", "seed": -1}, "whole number"),
    ({"operation": "fill", "prompt": "x", "references": [{"ref": 5}]}, "{ref"),
    ({"operation": "fill", "prompt": "x", "references": "a"}, "list"),
    ({"operation": "fill", "prompt": "x", "options": "a"}, "object"),
    ({"operation": "fill", "prompt": "x", "options": {"instruction_mode": "free"}}, "template or raw"),
    ({"operation": "fill", "prompt": "x" * 3000}, "2000"),
    ({"operation": "fill", "prompt": "x", "model": {"family": "qwen-image-2.1", "files": "a"}}, "{role"),
])
def test_edit_request_refusals_name_the_form(raw, form):
    contract = _edit()
    with pytest.raises(contract.EditRequestError) as caught:
        contract.normalize_request(raw)
    message = caught.value.message
    # Changed on purpose by w45-s11 item 4 (cold review of s10, Medium 3), at least as strict: the page shows ``message``
    # (use-image-generative.js errText), so the form moved into ``hint``, which the tool caller gets in the same answer.
    # The form must be named (now in message + hint) and the message still never ends in "is/are invalid".
    named = message + " | " + (getattr(caught.value, "hint", None) or "")
    assert form in named and not message.endswith("is invalid") and not message.endswith("are invalid"), named
