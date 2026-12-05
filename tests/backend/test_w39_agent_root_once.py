"""The Hermes Agent root on sys.path is one per process (lane w39-regress, gate red
test_plugin_identity_migration ... [staging]: "sys.path added" 13 entries).

helpers.add_hermes_agent_to_sys_path() derived the root from LOCALAPPDATA at every call. A test that points
LOCALAPPDATA at its tmp_path (34 modules do) and then loads the plugin API appended a second, non-existent
"<tmp>/hermes/hermes-agent" to sys.path: one more per test, left behind for every later module of the run.
"""
from __future__ import annotations

import sys

from tests.backend import helpers


def test_a_redirected_localappdata_adds_no_second_agent_root(tmp_path, monkeypatch):
    session_root = helpers.add_hermes_agent_to_sys_path()
    before = list(sys.path)
    monkeypatch.delenv("HERMES_AGENT_ROOT", raising=False)
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "localappdata"))
    assert helpers.add_hermes_agent_to_sys_path() == session_root
    assert sys.path == before
    helpers.load_repository_plugin_api()
    assert sys.path == before
    assert not [entry for entry in sys.path if str(tmp_path) in entry]


def test_a_redirected_agent_root_variable_adds_no_second_agent_root(tmp_path, monkeypatch):
    session_root = helpers.add_hermes_agent_to_sys_path()
    before = list(sys.path)
    monkeypatch.setenv("HERMES_AGENT_ROOT", str(tmp_path / "no-agent"))
    assert helpers.add_hermes_agent_to_sys_path() == session_root
    assert sys.path == before


def test_the_resolver_itself_still_follows_the_environment(tmp_path, monkeypatch):
    """hermes_agent_root() stays a plain reading of the environment (test_route_loader uses it as such)."""
    monkeypatch.setenv("HERMES_AGENT_ROOT", str(tmp_path / "agent"))
    assert helpers.hermes_agent_root() == (tmp_path / "agent").resolve()
