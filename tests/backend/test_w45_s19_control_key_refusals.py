"""Lane w45-s19 item 2 (cold review s1-s4 Medium): an unknown control key never brings a control character into a refusal.

Before: qwen_image_workflow_adapter.compile and catalog_create_workflow_adapter._values put the caller's unknown control
keys into the refusal as they were sent, and routes/image/workflow_1._workflow_refusal only fell back for a newline:
a key ``bad\\rname`` (or ESC, DEL) reached ``error.message`` / ``reason`` page-visible. Now every echoed key goes
through studio_core/refusal_text.one_line (the shared sanitiser) and the route sanitises the reason it answers, so the
refusal still names the key (``bad name``) on one clean line. Through health and submit, for a Qwen and a catalog target.
"""
from __future__ import annotations

import json
import unicodedata

import pytest

from tests.backend.test_w45_refusals_name_values import _body, _scene

KEYS = {"CR": "bad\rname", "ESC": "bad\x1bname", "DEL": "bad\x7fname", "LF": "bad\nname"}
TARGETS = ("qwen-image-2.1-create-pe-v3-v2", "anima-turbo-create-v1")


def _clean(error):
    for text in (v for v in error.values() if isinstance(v, str)):
        assert not any(unicodedata.category(ch) == "Cc" for ch in text), json.dumps(error)


@pytest.mark.parametrize("target", TARGETS)
@pytest.mark.parametrize("kind", sorted(KEYS))
def test_an_unknown_control_key_is_named_on_one_clean_line(target, kind):
    async def action(scene):
        body = _body(target)
        body["controls"] = {KEYS[kind]: 1}
        submit = await scene.http.post("/projects/image-producer/workflow-submit", json=body)
        health_body = {k: v for k, v in body.items() if k not in ("owner_scope", "operation_id")}
        health = await scene.http.post("/projects/image-producer/workflow-health", json=health_body)
        for r in (health, submit):
            assert r.status_code == 422, r.text
            error = r.json()["error"]
            _clean(error)
            assert error["code"] == "invalid_image_request" and error.get("problem_field") == "controls", error
            assert "offered" in error["message"], error
        # health compiles through the adapter, which names the unknown key: named, its control character a space
        assert "bad name" in health.json()["error"]["message"], health.text
    _scene(action)
