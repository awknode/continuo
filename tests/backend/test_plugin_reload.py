"""Hermes re-runs a plugin's register() in the same process (plugins install/enable, reload-plugins). When the plugin
files were updated on disk in between, the process still holds the facade loaded from the earlier plugin_api.py, under
the same file path. register() must not reuse that facade for route tools it does not serve."""
from __future__ import annotations

import importlib.util
import sys
from types import SimpleNamespace
from unittest import mock

import pytest

from tests.backend.helpers import load_repository_plugin_api, repository_root


def _load(path, name):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def api():
    return load_repository_plugin_api()


def _earlier_facade(api, tools):
    """The facade an earlier version left behind: same __file__, the routes of one route tool missing."""
    _name, method, path, _description = tools.ROUTE_TOOLS[-1]
    routes = [route for route in api.router.routes if not (route.path == path and method in route.methods)]
    assert len(routes) < len(api.router.routes)
    return SimpleNamespace(__file__=api.__file__, router=SimpleNamespace(routes=routes))


def test_register_after_update_in_same_process_loads_current_backend(api):
    root = repository_root() / "backend" / "film-suite"
    tools = _load(root / "agent_tools.py", "test_reload_agent_tools")
    stale = _earlier_facade(api, tools)
    with mock.patch.dict(sys.modules, {"hermes_dashboard_plugin_film-suite": stale}):
        assert tools.backend_api() is not stale
        plugin = _load(root / "__init__.py", "test_reload_film_suite_plugin")
        ctx = mock.Mock()
        plugin.register(ctx)
    registered = {call.kwargs["name"] for call in ctx.register_tool.call_args_list}
    assert {name for name, *_ in tools.ROUTE_TOOLS} <= registered


def test_unserved_route_tool_fails_with_its_name_not_an_empty_message(api):
    tools = _load(repository_root() / "backend" / "film-suite" / "agent_tools.py", "test_reload_agent_tools_msg")
    name, method, path, _description = tools.ROUTE_TOOLS[-1]
    with pytest.raises(Exception) as caught:
        tools.schemas_for(_earlier_facade(api, tools))
    assert str(caught.value), "Hermes logs str(exc): an empty text hides which route is missing"
    assert name in str(caught.value) and path in str(caught.value)
