"""Lane w41-settings item 3: Test the connection.

POST /settings/test asks a given address (not saved) for GET /system_stats under the trust rule (origin only, no
redirect, a timeout) and answers the ComfyUI version or the reason as a fact. Another host is asked only for the page,
never for the agent (continuo_settings_test). Fakes run on free loopback ports; nothing reaches 8188 or 8000, and the
"other host" cases never open a connection (the refusal comes first, proven by a patched opener).
"""
from __future__ import annotations

import asyncio
import importlib.util
import json
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest import mock

import httpx
import pytest
from fastapi import FastAPI

from tests.backend.helpers import load_repository_plugin_api, repository_root


def _server(handler):
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server, f"http://127.0.0.1:{server.server_address[1]}"


class _Comfy(BaseHTTPRequestHandler):
    def do_GET(self):  # noqa: N802
        body = json.dumps({"system": {"comfyui_version": "0.3.99-fake"}}).encode()
        self.send_response(200)
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


class _Redirect(_Comfy):
    def do_GET(self):  # noqa: N802
        self.send_response(302)
        self.send_header("Location", "http://127.0.0.1:9/system_stats")
        self.end_headers()


class _Other(_Comfy):
    def do_GET(self):  # noqa: N802
        body = b'{"hello": "not comfy"}'
        self.send_response(200)
        self.end_headers()
        self.wfile.write(body)


class _NotFound(_Comfy):
    def do_GET(self):  # noqa: N802
        self.send_response(404)
        self.end_headers()


class _Slow(_Comfy):
    def do_GET(self):  # noqa: N802
        time.sleep(1.5)
        super().do_GET()


@pytest.fixture()
def servers():
    made = {kind: _server(handler) for kind, handler in
            {"comfy": _Comfy, "redirect": _Redirect, "other": _Other, "missing": _NotFound, "slow": _Slow}.items()}
    try:
        yield {kind: origin for kind, (_server_, origin) in made.items()}
    finally:
        for server, _origin in made.values():
            server.shutdown()
            server.server_close()


@pytest.fixture(autouse=True)
def settings_door(monkeypatch):
    """The door register() leaves (ctx.set_config); here PluginContext.set_config's own body on Hermes' writer."""
    import sys
    import types
    from hermes_cli.plugins_state import _plugin_relative_segments, save_plugin_setting
    door = types.ModuleType("film_suite_settings_door")
    door.set_config = lambda key, value: save_plugin_setting("film-suite", _plugin_relative_segments(key), value)
    monkeypatch.setitem(sys.modules, "film_suite_settings_door", door)
    return door


@pytest.fixture()
def api(tmp_path, monkeypatch):
    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    monkeypatch.setenv("FILM_SUITE_COMFY_NO_PROBE", "settings")  # this test's own home: the setting may be read
    monkeypatch.delenv("FILM_SUITE_COMFY_URL", raising=False)
    return load_repository_plugin_api()


def _page(api, body):
    app = FastAPI()
    app.include_router(api.router)

    async def go():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://127.0.0.1") as client:
            return await client.post("/settings/test", json=body)
    response = asyncio.run(go())
    return response.status_code, response.json()


def _agent(api, args):
    spec = importlib.util.spec_from_file_location("w41_settings_test_tools", repository_root() / "backend" / "film-suite" / "agent_tools.py")
    tools = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(tools)
    return json.loads(asyncio.run(tools.handlers_for(api)["continuo_settings_test"](args)))


def test_an_answering_comfyui_gives_its_version(api, servers):
    status, data = _page(api, {"comfy_url": servers["comfy"]})
    assert status == 200
    assert data == {"ok": True, "address": servers["comfy"].split("//")[1], "version": "0.3.99-fake", "reason": None}


def test_nothing_saved_by_a_test(api, servers, tmp_path):
    _page(api, {"comfy_url": servers["comfy"]})
    assert not (tmp_path / "config.yaml").exists()


@pytest.mark.parametrize("kind,reason", [
    ("redirect", "{label} answers with a redirect; redirects are not followed"),
    ("other", "{label} answers, but not as ComfyUI"),
    ("missing", "{label} answers HTTP 404, not ComfyUI"),
])
def test_the_reason_is_a_fact(api, servers, kind, reason):
    label = servers[kind].split("//")[1]
    status, data = _page(api, {"comfy_url": servers[kind]})
    assert status == 200 and data == {"ok": False, "address": label, "version": None, "reason": reason.format(label=label)}


def test_a_closed_port_and_a_timeout(api, servers):
    _status, data = _page(api, {"comfy_url": "http://127.0.0.1:9"})
    assert data["ok"] is False and data["reason"] == "No ComfyUI answers at 127.0.0.1:9"
    endpoint = api._comfy_endpoint_module
    answer = endpoint.ask(servers["slow"], timeout=0.3)
    assert answer["ok"] is False and answer["reason"] == f"No answer from {servers['slow'].split('//')[1]} within 0.3 s"


def test_an_invalid_address_is_refused(api):
    status, data = _page(api, {"comfy_url": "http://127.0.0.1:8188/api"})
    assert status == 422 and data["error"]["code"] == "settings_invalid"


def test_the_shared_engine_is_never_asked_in_tests(api):
    with mock.patch.object(api._comfy_endpoint_module._opener, "open", side_effect=AssertionError("8188 asked")):
        _status, data = _page(api, {"comfy_url": "http://127.0.0.1:8188"})
    assert data["ok"] is False


def test_the_page_asks_another_host(api):
    """A page test of another host is made (here answered by a patched opener: no network)."""
    class _Answer:
        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

        def read(self, _n):
            return b'{"system": {"comfyui_version": "0.4.0"}}'

    with mock.patch.object(api._comfy_endpoint_module._opener, "open", return_value=_Answer()) as opened:
        _status, data = _page(api, {"comfy_url": "http://10.0.0.5:8188"})
    assert opened.call_args.args[0] == "http://10.0.0.5:8188/system_stats"
    assert data == {"ok": True, "address": "10.0.0.5:8188", "version": "0.4.0", "reason": None}


def test_the_agent_tests_this_machine(api, servers):
    result = _agent(api, {"comfy_url": servers["comfy"]})
    assert result["ok"] is True and result["data"]["version"] == "0.3.99-fake"


@pytest.mark.parametrize("other", ["http://10.0.0.5:8188", "https://studio-box:8188"])
def test_the_agent_never_asks_another_host(api, other):
    with mock.patch.object(api._comfy_endpoint_module._opener, "open", side_effect=AssertionError("asked")):
        result = _agent(api, {"comfy_url": other})
    assert result["ok"] is False and result["http_status"] == 403
    assert result["data"]["error"]["code"] == "settings_other_host"
