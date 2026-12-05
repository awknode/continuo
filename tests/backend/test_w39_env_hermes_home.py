"""Lane w39-env2 (item 4 of w39-env): the plugin resolves the Hermes home through Hermes, never from the raw variable.

The catalog reviewer returned two entries for building a path from ``os.environ["HERMES_HOME"]``: a gateway serving
several profiles from one process keeps the launch profile in that variable, so the plugin would read or write the
wrong profile.  ``hermes_constants.get_hermes_home()`` honours the context-local profile override first.

1. Structural: no read of ``HERMES_HOME`` from the environment anywhere in the shipped package (AST, with a detector
   self-test on planted sources).
2. Behaviour, one test per changed function: with a context-local override pointing at profile B and the process
   variable pointing at profile A (the gateway case), each default resolves to B and A stays untouched.
"""
from __future__ import annotations

import ast
import os
import sys
from pathlib import Path

import pytest

from tests.backend.helpers import load_repository_plugin_api

ROOT = Path(__file__).resolve().parents[2]
PACKAGE = ROOT / "backend" / "film-suite"


# ---------------------------------------------------------------- structural


def _is_environ(node: ast.AST) -> bool:
    # os.environ / environ (from os import environ)
    if isinstance(node, ast.Attribute) and node.attr == "environ":
        return True
    return isinstance(node, ast.Name) and node.id == "environ"


def _names_hermes_home(node: ast.AST | None) -> bool:
    return isinstance(node, ast.Constant) and node.value == "HERMES_HOME"


def hermes_home_env_reads(source: str, label: str = "<src>") -> list[str]:
    """Every place a source reads HERMES_HOME from the process environment."""
    hits: list[str] = []
    for node in ast.walk(ast.parse(source)):
        line = getattr(node, "lineno", 0)
        if isinstance(node, ast.Subscript) and _is_environ(node.value) and _names_hermes_home(node.slice):
            hits.append(f"{label}:{line}: environ[HERMES_HOME]")
        elif isinstance(node, ast.Call) and node.args and _names_hermes_home(node.args[0]):
            func = node.func
            if isinstance(func, ast.Attribute) and func.attr in {"get", "pop", "setdefault"} and _is_environ(func.value):
                hits.append(f"{label}:{line}: environ.{func.attr}(HERMES_HOME)")
            elif (isinstance(func, ast.Attribute) and func.attr == "getenv") or (
                isinstance(func, ast.Name) and func.id == "getenv"
            ):
                hits.append(f"{label}:{line}: getenv(HERMES_HOME)")
        elif isinstance(node, ast.Compare) and _names_hermes_home(node.left) and any(
            _is_environ(c) for c in node.comparators
        ):
            hits.append(f"{label}:{line}: HERMES_HOME in environ")
    return hits


def _shipped_sources() -> list[Path]:
    return sorted(
        p for p in PACKAGE.rglob("*.py") if "tests" not in p.relative_to(PACKAGE).parts and "__pycache__" not in p.parts
    )


BAD = [
    'import os\nx = os.environ.get("HERMES_HOME")\n',
    'import os\nx = os.environ["HERMES_HOME"]\n',
    'import os\nx = os.getenv("HERMES_HOME", "")\n',
    'from os import getenv\nx = getenv("HERMES_HOME")\n',
    'from os import environ\nx = environ.get("HERMES_HOME") or "y"\n',
    'import os\nx = os.environ.setdefault("HERMES_HOME", "y")\n',
    'import os\nx = os.environ.pop("HERMES_HOME", None)\n',
    'import os\nif "HERMES_HOME" in os.environ:\n    pass\n',
]
GOOD = [
    "from hermes_constants import get_hermes_home\nx = get_hermes_home()\n",
    'import os\nx = os.environ.get("LOCALAPPDATA")\n',
    'doc = "path is inside HERMES_HOME"\n',
    'def f(hermes_home=None):\n    return {"HERMES_HOME": 1}.get("HERMES_HOME")\n',
]


@pytest.mark.parametrize("source", BAD)
def test_detector_flags_every_planted_read(source):
    assert hermes_home_env_reads(source), source


@pytest.mark.parametrize("source", GOOD)
def test_detector_passes_planted_good_sources(source):
    assert hermes_home_env_reads(source) == [], source


def test_no_shipped_module_reads_hermes_home_from_the_environment():
    files = _shipped_sources()
    assert len(files) > 100, len(files)
    hits: list[str] = []
    for path in files:
        hits += hermes_home_env_reads(path.read_text(encoding="utf-8"), path.relative_to(PACKAGE).as_posix())
    assert hits == []


# ----------------------------------------------------------------- behaviour


@pytest.fixture(scope="module")
def api():
    return load_repository_plugin_api()


@pytest.fixture
def profiles(tmp_path, monkeypatch, api):
    """The gateway case: the process variable names the launch profile A, the active task runs as profile B."""
    import hermes_constants

    launch = tmp_path / "launch-profile-a"
    active = tmp_path / "active-profile-b"
    launch.mkdir()
    active.mkdir()
    monkeypatch.setenv("HERMES_HOME", str(launch))
    token = hermes_constants.set_hermes_home_override(str(active))
    try:
        yield launch, active
    finally:
        hermes_constants.reset_hermes_home_override(token)


def _module(suffix: str):
    for name, module in tuple(sys.modules.items()):
        if name.endswith(suffix):
            return module
    raise AssertionError(f"module *{suffix} not loaded")


def _norm(path) -> str:
    return os.path.normcase(os.path.abspath(str(path)))


def _untouched(folder: Path) -> None:
    assert list(folder.iterdir()) == [], [p.name for p in folder.iterdir()]


def test_path_boundary_default_home_is_the_active_profile(api, profiles):
    launch, active = profiles
    boundary = _module(".path_boundary").PathBoundary()
    assert _norm(boundary.hermes_home) == _norm(active)
    _untouched(launch)


def test_profile_identity_key_default_is_published_in_the_active_profile(api, profiles):
    launch, active = profiles
    key = _module(".path_boundary").profile_identity_key()
    assert type(key) is bytes and len(key) == 32
    written = [p for p in active.rglob("path-identity.key")]
    assert len(written) == 1, written
    _untouched(launch)


def test_receipt_key_paths_default_to_the_active_profile(api, profiles):
    launch, active = profiles
    paths = _module(".receipt_key_enrollment")._paths(None)
    assert _norm(paths.home) == _norm(active)
    assert _norm(paths.key_path).startswith(_norm(active) + os.sep)
    _untouched(launch)


def test_private_operations_default_root_is_in_the_active_profile(api, profiles):
    launch, active = profiles
    operations = api.PrivateOperations(identity_key=b"k" * 32)
    assert _norm(operations._root).startswith(_norm(active) + os.sep), operations._root
    _untouched(launch)
