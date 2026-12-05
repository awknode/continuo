"""Lane p5-vid (VID-020, charter Video decision 2): Video runs local only.

The paid video targets FLUX 3 (Nous Portal, ``flux3-managed``) and Wan 3.0 (GMI Cloud, ``gmi-cloud``) are not
in any catalog the page or Hermes reads, and ``/submit`` refuses them with ``paid_target_not_offered`` BEFORE any
ledger, credential or network access. No test makes a network call: every paid client is replaced by a tripwire.
"""
from __future__ import annotations

import asyncio
import importlib.util
import json
import re
from unittest import mock

import pytest

from tests.backend.helpers import load_repository_plugin_api, repository_root

PAID = ("flux3-managed", "gmi-cloud")


def offer_paid_targets(api):
    """Test-only fixture registry with the paid targets registered explicitly, for tests of the KEPT provider
    logic (request building, response parsing, health, migration). The product never reads it."""
    registry = api._generation_registry
    return mock.patch.object(registry, "DEFAULT_REGISTRY", registry.create_default_registry(paid_targets=True))


class Tripwire(AssertionError):
    pass


def _trip(*_args, **_kwargs):
    raise Tripwire("a paid path was touched")


async def _atrip(*_args, **_kwargs):
    raise Tripwire("a paid path was touched")


@pytest.fixture(scope="module")
def api():
    return load_repository_plugin_api()


@pytest.fixture
def tripwires(api):
    """Every credential lookup, HTTP client, ledger and provider submit of the paid paths raises."""
    patches = [
        mock.patch.object(api, "_gmi_api_key", side_effect=_trip),
        mock.patch.object(api, "_gmi_client", side_effect=_trip),
        mock.patch.object(api, "_gmi_http_factory", new=_trip),
        mock.patch.object(api, "_comfy_store", side_effect=_trip),
        mock.patch.object(api.flux3_provider, "submit", new=_atrip),
        mock.patch.object(api.flux3_provider, "validate", side_effect=_trip),
        mock.patch.object(api.flux3, "check_bfl_requirements", side_effect=_trip),
    ]
    for patcher in patches:
        patcher.start()
    yield
    for patcher in reversed(patches):
        patcher.stop()


def _load_tools():
    path = repository_root() / "backend" / "film-suite" / "agent_tools.py"
    spec = importlib.util.spec_from_file_location("test_p5_vid_agent_tools", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _v4(api, provider_id, target_id, **extra):
    body = dict(schema="studio.generation-request/1", provider_id=provider_id, target_id=target_id,
                client_request_id="p5-vid-1", args={"prompt": "a slow push in"}, **extra)
    return api.SubmitRequest(**body)


def test_catalog_lists_only_local_targets(api):
    catalog = asyncio.run(api.generation_catalog())
    ids = [provider["id"] for provider in catalog["providers"]]
    assert ids == ["comfyui-local"]
    assert all(provider["location"] == "local" for provider in catalog["providers"])
    text = json.dumps(catalog)
    for word in ("flux3-managed", "gmi-cloud", "Nous Portal", "GMI Cloud", "Wan 3.0", "wan3-video"):
        assert word not in text


def test_switch_is_a_module_constant_not_an_env_var_or_setting(api):
    registry = api._generation_registry
    assert registry.PAID_VIDEO_TARGETS_OFFERED is False
    assert registry.PAID_VIDEO_PROVIDER_IDS == frozenset(PAID)
    source = (repository_root() / "backend" / "film-suite" / "dashboard" / "generation" / "registry.py").read_text(encoding="utf-8")
    assert re.search(r"^PAID_VIDEO_TARGETS_OFFERED = False$", source, re.M)
    assert "os.environ" not in source and "getenv" not in source
    for provider_id in PAID:
        with pytest.raises(registry.InvalidRequestError):
            registry.resolve(provider_id, "text-to-video" if provider_id == "flux3-managed" else "wan3-video")


def test_provider_code_stays_and_a_fixture_registry_can_register_it(api):
    registry = api._generation_registry
    fixture = registry.create_default_registry(paid_targets=True)
    assert fixture.provider_ids() == ("flux3-managed", "comfyui-local", "gmi-cloud")
    assert fixture.resolve("gmi-cloud", "wan3-video").target_id == "wan3-video"
    assert fixture.resolve("flux3-managed", "image-to-video").target_id == "image-to-video"
    assert registry.create_default_registry().provider_ids() == ("comfyui-local",)
    assert callable(api._gmi_module.GmiClient) and callable(api.flux3_provider.submit)


@pytest.mark.parametrize("provider_id,target_id", [("gmi-cloud", "wan3-video"), ("flux3-managed", "text-to-video"),
                                                   ("flux3-managed", "keyframes-to-video")])
def test_submit_refuses_paid_target_before_any_network_or_credential(api, tripwires, provider_id, target_id):
    result = asyncio.run(api.submit(_v4(api, provider_id, target_id, save_to="", requested_basename="")))
    assert result == {"error": "Paid models are not offered.", "reason_code": "paid_target_not_offered",
                      "reason_text": "Paid models are not offered."}


def test_legacy_flux_shape_without_provider_is_refused_too(api, tripwires):
    result = asyncio.run(api.submit(api.SubmitRequest(mode="text_to_video", args={"prompt": "x"})))
    assert result["reason_code"] == "paid_target_not_offered"
    assert result["error"] == "Paid models are not offered."


def test_inner_submit_paths_refuse_paid_targets(api, tripwires):
    for provider_id, target_id in (("gmi-cloud", "wan3-video"), ("flux3-managed", "text-to-video")):
        result = asyncio.run(api._v4_submit_route(_v4(api, provider_id, target_id)))
        assert result["reason_code"] == "paid_target_not_offered"
    result = asyncio.run(api._gmi_submit_route(_v4(api, "gmi-cloud", "wan3-video")))
    assert result["reason_code"] == "paid_target_not_offered"


def test_health_of_paid_target_reads_no_key_and_probes_nothing(api, tripwires):
    for provider_id, target_id in (("gmi-cloud", "wan3-video"), ("flux3-managed", "text-to-video")):
        result = asyncio.run(api.generation_health(api.GenerationHealthRequest(provider_id=provider_id, target_id=target_id)))
        assert result["reason_code"] == "paid_target_not_offered"


def test_hermes_catalog_and_submit_tools(api, tripwires):
    tools = _load_tools()
    handlers = tools.handlers_for(api)
    catalog = json.loads(asyncio.run(handlers["continuo_targets_catalog"]({})))
    assert catalog["ok"] is True
    assert [p["id"] for p in catalog["data"]["providers"]] == ["comfyui-local"]
    answer = json.loads(asyncio.run(handlers["continuo_video_submit"]({
        "schema": "studio.generation-request/1", "provider_id": "gmi-cloud", "target_id": "wan3-video",
        "client_request_id": "p5-vid-agent-1", "args": {"prompt": "a slow push in"}})))
    assert answer["ok"] is False
    assert answer["data"]["reason_code"] == "paid_target_not_offered"
    assert answer["data"]["error"] == "Paid models are not offered."
    descriptions = {name: text for name, _m, _p, text in tools.ROUTE_TOOLS}
    for word in ("Nous Portal", "GMI", "Wan 3", "FLUX 3"):
        assert word not in descriptions["continuo_targets_catalog"]
        assert word not in descriptions["continuo_video_submit"]
    assert "Local only" in descriptions["continuo_targets_catalog"]
    assert "paid_target_not_offered" in descriptions["continuo_video_submit"]
