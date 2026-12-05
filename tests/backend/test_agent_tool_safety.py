"""Route-tool safety against real services and fake provider I/O only."""
from __future__ import annotations

import asyncio
import importlib.util
import json
from unittest import mock

import httpx
import pytest

from tests.backend.helpers import repository_root
from tests.backend import test_gmi_routes as gmi_fixtures


def tools_module():
    spec = importlib.util.spec_from_file_location("agent_tool_safety", repository_root() / "backend/film-suite/agent_tools.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def gmi():
    gmi_fixtures.GmiRouteTests.setUpClass()
    case = gmi_fixtures.GmiRouteTests()
    case.setUp()
    try:
        yield case
    finally:
        case.tearDown()
        case.doCleanups()


def call(case, name, body):
    return json.loads(asyncio.run(tools_module().handlers_for(case.api)[name](body)))


def test_credit_refusal_is_not_tool_success(gmi):
    gmi.fake.on("POST", "/requests", httpx.Response(402, json={"error": "Insufficient credits"}))
    body = gmi._request({"prompt": "fixture-only request"}).model_dump(exclude_unset=True)
    result = call(gmi, "continuo_video_submit", body)
    gmi.receipts.append(result)
    assert result["data"]["reason_detail"] == "credit_required"
    assert result["data"]["details"]["status"] == "failed"
    assert result["ok"] is False


def test_submission_replay_uses_one_fake_provider_request(gmi):
    gmi._accept()
    body = gmi._request({"prompt": "Literal  spacing — fixture", "seed": 123}).model_dump(exclude_unset=True)
    first = call(gmi, "continuo_video_submit", body)
    second = call(gmi, "continuo_video_submit", body)
    gmi.receipts.extend([first, second])
    assert first["data"]["details"]["id"] == second["data"]["details"]["id"]
    requests = gmi._calls("POST", "/requests")
    assert len(requests) == 1
    assert json.loads(requests[0].content)["model"] == "wan3.0-video"
    assert json.loads(requests[0].content)["payload"]["prompt"] == body["args"]["prompt"]


@pytest.mark.parametrize("overrides", [
    {"target_id": "unapproved-target"},
    {"args": {"prompt": "p", "model": "wan3.0-video-prime"}},
    {"approved_roots": []},
])
def test_existing_target_and_approved_root_guards_block_before_provider(gmi, overrides):
    body = gmi._request({"prompt": "p"}).model_dump(exclude_unset=True)
    body.update(overrides)
    result = call(gmi, "continuo_video_submit", body)
    gmi.receipts.append(result)
    assert result["ok"] is False
    assert gmi.fake.requests == []


def test_agent_cannot_use_legacy_submit_shortcut(gmi):
    with mock.patch.object(gmi.api.flux3_provider, "submit", new=mock.AsyncMock()) as submit:
        result = call(gmi, "continuo_video_submit", {"mode": "text_to_video", "args": {"prompt": "p"}})
    assert result["ok"] is False
    submit.assert_not_awaited()
    assert gmi.fake.requests == []
