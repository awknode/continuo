"""w45 lane s8 item 1: the release run keeps the product's machine-local records under its own --out.

The product keeps job authors, voice and music state, footage indexes and model hashes under
``<records_base()>/hermes`` (dashboard/local_data). The run used to set only HERMES_HOME, so those records landed in
the folder of the machine that started it. Pure parts only: the variables the run sets, where it still finds the
Hermes agent code, and that the product's own answer for both bases then lies under --out on every platform.
"""
from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]


def _load(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module  # dataclasses resolve their module by name while the class is built
    try:
        spec.loader.exec_module(module)
    finally:
        sys.modules.pop(spec.name, None)
    return module


@pytest.fixture(scope="module")
def lib():
    return _load("w45_s8_release_run_lib", ROOT / "scripts" / "release_run_lib.py")


@pytest.fixture(scope="module")
def local_data():
    return _load("w45_s8_local_data", ROOT / "backend" / "film-suite" / "dashboard" / "local_data" / "__init__.py")


def test_the_run_sets_home_and_records_base_under_out(lib, tmp_path):
    env = lib.own_environment(tmp_path / "out")
    assert set(env) == {"HERMES_HOME", "LOCALAPPDATA"}
    assert env["HERMES_HOME"] == str(tmp_path / "out" / "hermes-home")
    assert env["LOCALAPPDATA"] == str(tmp_path / "out" / "machine-local")
    assert env["HERMES_HOME"] != env["LOCALAPPDATA"]


@pytest.mark.parametrize("platform", ["win32", "darwin", "linux"])
def test_the_product_answers_both_bases_under_out_on_every_platform(lib, local_data, tmp_path, monkeypatch, platform):
    out = tmp_path / "out"
    monkeypatch.setattr(local_data.sys, "platform", platform)
    for key, value in lib.own_environment(out).items():
        monkeypatch.setenv(key, value)
    assert lib.inside(local_data.records_base(), out)
    assert lib.inside(local_data.engines_base(), out)
    # without the variable the product falls back to a machine folder: setting it is what isolates the run
    monkeypatch.delenv("LOCALAPPDATA")
    assert not lib.inside(local_data.records_base(), out)


def test_the_agent_code_is_found_from_the_starting_environment(lib, tmp_path):
    home = tmp_path / "home"
    assert lib.agent_root({"HERMES_AGENT_ROOT": str(tmp_path / "agent"), "LOCALAPPDATA": "X:/la"}, home) == tmp_path / "agent"
    assert lib.agent_root({"LOCALAPPDATA": str(tmp_path / "la")}, home) == tmp_path / "la" / "hermes" / "hermes-agent"
    assert lib.agent_root({"HERMES_AGENT_ROOT": "  ", "LOCALAPPDATA": ""}, home) == home / "AppData" / "Local" / "hermes" / "hermes-agent"
    # the run's own records base is never taken for the agent code (it is set only after this answer)
    started = {"LOCALAPPDATA": str(tmp_path / "machine")}
    root = lib.agent_root(started, home)
    assert not lib.inside(root, tmp_path / "out")


def test_inside_is_a_path_rule_not_a_text_prefix(lib, tmp_path):
    assert lib.inside(tmp_path / "out" / "machine-local", tmp_path / "out")
    assert lib.inside(tmp_path / "out", tmp_path / "out")
    assert not lib.inside(tmp_path / "out-other", tmp_path / "out")
    assert not lib.inside(tmp_path, tmp_path / "out")


def test_the_run_sets_its_records_before_it_loads_the_product():
    """The order in scripts/release_run.py: own environment, then the records check, then the plugin API."""
    text = (ROOT / "scripts" / "release_run.py").read_text(encoding="utf-8")
    body = text[text.index("async def run(args)"):]
    agent = body.index("lib.agent_root(os.environ")
    own = body.index("lib.own_environment(out)")
    check = body.index("_own_records(api_path, out)")
    load = body.index('_load("film_suite_release_run_api"')
    assert agent < own < check < load
    assert 'os.environ["HERMES_HOME"] = str(home)' not in text
