"""Lane w39-p4-be (catalog review blocking point 4): the shipped installer scripts start no child with the user's
environment.

``scripts/pinned_source.py`` (git, fetching third-party model code) and ``scripts/install-song-engine.py`` (the engine's
Python) passed ``{**os.environ, ...}``; the other installers passed nothing (the child inherits everything).  Every
child of a shipped script now gets the plugin's own minimal environment (``dashboard/engine_process``: ``child_env`` /
``engine_env``), loaded by path in the repository and in the catalog tree alike.  The shipped set is what
``scripts/build-catalog.py`` copies (``copy_engine_installers``).  Variables are planted in this test process only.
"""
from __future__ import annotations

import importlib.util
import json
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import pytest

from tests.backend.test_w39_env_call_sites import scan

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = ROOT / "scripts"
SHIPPED = ["pinned_source.py", "engine_env.py", "engine_models.py"] + [f"install-{e}-engine.py" for e in ("beat", "song", "scene", "lama", "speech")]
PLANTED = {"OPENAI_API_KEY": "planted-secret", "GITHUB_TOKEN": "planted-secret", "HERMES_HOME": "planted-secret",
           "HTTPS_PROXY": "http://user:planted-secret@proxy.invalid:8080", "PYTHONPATH": "planted-secret",
           "SOME_UNRELATED_SETTING": "planted-secret"}


def _load(name: str):
    spec = importlib.util.spec_from_file_location(f"w39_p4_{name.replace('-', '_').removesuffix('.py')}", SCRIPTS / name)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def planted(monkeypatch):
    for name, value in PLANTED.items():
        monkeypatch.setenv(name, value)


def _clean(env) -> bool:
    return isinstance(env, dict) and "planted-secret" not in json.dumps(env) and not (set(PLANTED) & set(env))


def test_the_shipped_scripts_are_the_ones_the_catalog_copies():
    text = (SCRIPTS / "build-catalog.py").read_text(encoding="utf-8")
    assert 'names += ["engine_env.py", "pinned_source.py", "engine_models.py"]' in text
    assert '("beat", "song", "scene", "lama", "speech")' in text


@pytest.mark.parametrize("name", SHIPPED)
def test_every_child_of_a_shipped_script_gets_the_minimal_environment(name):
    findings, _sites = scan((SCRIPTS / name).read_text(encoding="utf-8"))
    assert findings == []


def test_no_shipped_script_hands_on_the_whole_environment():
    for name in SHIPPED:
        text = (SCRIPTS / name).read_text(encoding="utf-8")
        assert "**os.environ" not in text and "os.environ.copy()" not in text and "dict(os.environ" not in text, name


def test_the_process_helper_loads_in_the_repository_and_in_the_catalog_layout(tmp_path):
    tree = tmp_path / "tree"
    (tree / "scripts").mkdir(parents=True)
    (tree / "dashboard" / "engine_process").mkdir(parents=True)
    (tree / "dashboard" / "engine_process" / "__init__.py").write_bytes(
        (ROOT / "backend" / "film-suite" / "dashboard" / "engine_process" / "__init__.py").read_bytes())
    (tree / "scripts" / "pinned_source.py").write_bytes((SCRIPTS / "pinned_source.py").read_bytes())
    spec = importlib.util.spec_from_file_location("w39_p4_tree_pinned", tree / "scripts" / "pinned_source.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    assert callable(module.engine_process.child_env)
    assert Path(module.engine_process.__file__).resolve() == (tree / "dashboard" / "engine_process" / "__init__.py").resolve()
    assert callable(_load("pinned_source.py").engine_process.child_env)


def test_git_for_pinned_code_gets_the_minimal_environment_and_no_prompt(planted):
    module = _load("pinned_source.py")
    seen = {}

    def fake_run(argv, **kwargs):
        seen.update(kwargs)
        return subprocess.CompletedProcess(argv, 0, "", "")

    with mock.patch.object(module.subprocess, "run", fake_run):
        module._git(["--version"])
    assert _clean(seen["env"]) and seen["env"]["GIT_TERMINAL_PROMPT"] == "0"


def test_uv_and_engine_python_of_the_lock_module_get_the_minimal_environment(planted):
    module = _load("engine_env.py")
    seen = {}

    def fake_run(argv, **kwargs):
        seen.update(kwargs)
        return subprocess.CompletedProcess(argv, 0, "", "")

    with mock.patch.object(module.subprocess, "run", fake_run):
        module._run(["uv", "--version"])
    assert _clean(seen["env"])


@pytest.mark.parametrize("name", ["install-beat-engine.py", "install-song-engine.py", "install-scene-engine.py"])
def test_installer_run_gives_its_child_the_minimal_environment(planted, name):
    module = _load(name)
    seen = {}

    def fake_run(argv, **kwargs):
        seen.update(kwargs)
        return subprocess.CompletedProcess(argv, 0, "", "")

    with mock.patch.object(module.subprocess, "run", fake_run):
        module.run(["uv", "venv"])
    assert _clean(seen["env"])


def test_lama_probe_runs_the_engine_python_with_the_engine_environment(planted, tmp_path):
    module = _load("install-lama-engine.py")
    seen = {}

    def fake_run(argv, **kwargs):
        seen.update(kwargs)
        return subprocess.CompletedProcess(argv, 0, '{"torch": "x"}\n', "")

    with mock.patch.object(module.subprocess, "run", fake_run):
        module.probe(tmp_path / "python.exe")
    assert _clean(seen["env"])


def test_git_transports_are_limited_and_a_narrower_limit_is_kept(planted, monkeypatch):
    # The minimal environment must not lose a protocol limit: by default git may fetch over https and from a local
    # folder only (no ssh, git://, ext:: helpers); a narrower limit set by the caller (offline tests: file) is kept.
    module = _load("pinned_source.py")
    seen = {}

    def fake_run(argv, **kwargs):
        seen.update(kwargs)
        return subprocess.CompletedProcess(argv, 0, "", "")

    monkeypatch.delenv("GIT_ALLOW_PROTOCOL", raising=False)
    with mock.patch.object(module.subprocess, "run", fake_run):
        module._git(["--version"])
    assert seen["env"]["GIT_ALLOW_PROTOCOL"] == "https:file"
    monkeypatch.setenv("GIT_ALLOW_PROTOCOL", "file")
    with mock.patch.object(module.subprocess, "run", fake_run):
        module._git(["--version"])
    assert seen["env"]["GIT_ALLOW_PROTOCOL"] == "file" and _clean(seen["env"])
