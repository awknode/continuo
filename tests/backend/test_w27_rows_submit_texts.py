"""w27-rows item 5 (P3, Hermes texts): continuo_video_submit takes "16:9" and a name without .mp4 on H3.

Maintainer check: Hermes sent aspect_ratio "16:9" and requested_basename without ".mp4" for a local MiniMax H3
target and was refused; the description named neither form. The owner prefers accepting: a ratio naming exactly one
catalog option is read as that option ("16:9 (Widescreen)"), a basename without an extension gets ".mp4"; the tool's
description names both forms.
"""
from __future__ import annotations

import asyncio
from unittest import mock

from tests.backend.helpers import load_repository_plugin_api
from tests.backend.test_agent_route_tools import load_tools


def _sent(api, **fields):
    seen = {}

    async def fake(request):
        seen["request"] = request
        return {"ok": False, "reason_code": "test_stop"}

    request = api.SubmitRequest(schema="studio.generation-request/1", provider_id="comfyui-local",
                                target_id="minimax-h3-frames-v1", client_request_id="w27-rows-5", **fields)
    with mock.patch.object(api, "_v4_submit_route", fake), mock.patch.object(api, "_job_refusal_note", lambda *a, **k: None), \
            mock.patch.object(api, "_announce_shoot_job", lambda *a, **k: None):
        asyncio.run(api.submit(request))
    return seen["request"]


def test_a_short_ratio_reads_as_the_catalog_option_and_the_name_gets_mp4():
    api = load_repository_plugin_api()
    sent = _sent(api, args={"prompt": "ferry at dusk", "aspect_ratio": "16:9"}, requested_basename="harbour-dusk")
    assert sent.args["aspect_ratio"] == "16:9 (Widescreen)"
    assert sent.requested_basename == "harbour-dusk.mp4"


def test_exact_values_and_other_names_pass_unchanged():
    api = load_repository_plugin_api()
    sent = _sent(api, args={"prompt": "p", "aspect_ratio": "9:16 (Portrait Widescreen)"}, requested_basename="a.mp4")
    assert sent.args["aspect_ratio"] == "9:16 (Portrait Widescreen)" and sent.requested_basename == "a.mp4"
    odd = _sent(api, args={"prompt": "p", "aspect_ratio": "5:4"}, requested_basename="clip.mov")
    assert odd.args["aspect_ratio"] == "5:4" and odd.requested_basename == "clip.mov"  # left to the existing refusals


def test_the_description_names_both_forms():
    rows = {name: description for name, _m, _p, description in load_tools().ROUTE_TOOLS}
    text = rows["continuo_video_submit"]
    assert '"16:9 (Widescreen)"' in text and ".mp4" in text, text[:400]
