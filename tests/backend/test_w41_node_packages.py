"""w41-host item 3: the one lookup for Node packages (tools/node-packages.cjs) that build, checks, gate and installer share.

Each case runs the real lookup in Node against fake Hermes roots in tmp_path; nothing is installed or copied from Hermes.
"""
from __future__ import annotations

import os
import re
import subprocess
from pathlib import Path

import pytest

from tests.backend.helpers import node_executable, repository_root

ROOT = repository_root()
LOOKUP = ROOT / "tools" / "node-packages.cjs"
BUILD = ["esbuild", "@codemirror/commands", "@codemirror/state", "@codemirror/view", "three"]


def _package(folder: Path, name: str) -> None:
    (folder / name).mkdir(parents=True, exist_ok=True)
    (folder / name / "package.json").write_text('{"name": "%s"}' % name, encoding="utf-8")


def _run(env_extra: dict[str, str], *args: str) -> subprocess.CompletedProcess:
    node = node_executable()
    assert node, "Node is required for the lookup tests"
    env = {k: v for k, v in os.environ.items() if k not in ("HERMES_NODE_MODULES", "NODE_PATH", "HERMES_AGENT_ROOT")}
    env.update(env_extra)
    return subprocess.run([node, str(LOOKUP), *args], capture_output=True, text=True, env=env, timeout=60)


def test_the_configured_folder_wins_and_is_returned_exactly_as_given(tmp_path: Path) -> None:
    configured = tmp_path / "flat" / "node_modules"
    for name in BUILD:
        _package(configured, name)
    hermes = tmp_path / "hermes-agent"
    for name in BUILD:
        _package(hermes / "node_modules", name)
    res = _run({"HERMES_NODE_MODULES": configured.as_posix(), "HERMES_AGENT_ROOT": str(hermes)})
    assert res.returncode == 0, res.stderr
    # The folder is returned exactly as given (tools/bundle-paths.cjs, not the lookup, keeps it out of the bundle).
    assert res.stdout.strip() == configured.as_posix()


def test_a_configured_folder_without_the_packages_is_refused_without_falling_back(tmp_path: Path) -> None:
    configured = tmp_path / "empty"
    configured.mkdir()
    hermes = tmp_path / "hermes-agent"
    for name in BUILD:
        _package(hermes / "node_modules", name)
    res = _run({"HERMES_NODE_MODULES": str(configured), "HERMES_AGENT_ROOT": str(hermes)})
    assert res.returncode == 3, res.stdout
    assert res.stdout == ""
    assert res.stderr.strip() == (
        f"Node packages not found in HERMES_NODE_MODULES. Looked in: {configured} (missing {', '.join(BUILD)})."
    )


def test_an_older_hermes_keeps_them_flat_in_its_node_modules(tmp_path: Path) -> None:
    hermes = tmp_path / "hermes-agent"
    for name in BUILD:
        _package(hermes / "node_modules", name)
        _package(hermes / "node_modules" / ".pnpm" / "node_modules", name)
    res = _run({"HERMES_AGENT_ROOT": str(hermes)})
    assert res.returncode == 0, res.stderr
    assert Path(res.stdout.strip()) == hermes / "node_modules"


def test_a_current_hermes_keeps_them_in_the_pnpm_hoist(tmp_path: Path) -> None:
    hermes = tmp_path / "hermes-agent"
    _package(hermes / "node_modules", "typescript")  # the pnpm layout (Hermes commit 7062229090): only Hermes' own tools stay flat
    for name in BUILD:
        _package(hermes / "node_modules" / ".pnpm" / "node_modules", name)
    res = _run({"HERMES_AGENT_ROOT": str(hermes)})
    assert res.returncode == 0, res.stderr
    assert Path(res.stdout.strip()) == hermes / "node_modules" / ".pnpm" / "node_modules"


def test_one_folder_must_hold_every_package_asked_for(tmp_path: Path) -> None:
    hermes = tmp_path / "hermes-agent"
    for name in BUILD[:2]:
        _package(hermes / "node_modules", name)
    for name in BUILD[2:]:
        _package(hermes / "node_modules" / ".pnpm" / "node_modules", name)
    res = _run({"HERMES_AGENT_ROOT": str(hermes)})
    assert res.returncode == 3
    flat, hoist, desktop = (hermes / "node_modules", hermes / "node_modules" / ".pnpm" / "node_modules",
                            hermes / "apps" / "desktop" / "node_modules")
    assert res.stderr.strip() == (
        "Node packages not found in the Hermes install (HERMES_NODE_MODULES is not set). Looked in: "
        f"{flat} (missing {', '.join(BUILD[2:])}); {hoist} (missing {', '.join(BUILD[:2])}); "
        f"{desktop} (missing {', '.join(BUILD)})."
    )


def test_the_desktop_app_folder_serves_what_only_it_holds(tmp_path: Path) -> None:
    hermes = tmp_path / "hermes-agent"
    _package(hermes / "apps" / "desktop" / "node_modules", "typescript")
    res = _run({"HERMES_AGENT_ROOT": str(hermes)}, "typescript")
    assert res.returncode == 0, res.stderr
    assert Path(res.stdout.strip()) == hermes / "apps" / "desktop" / "node_modules"


def test_the_checks_list_includes_the_build_list() -> None:
    node = node_executable()
    res = subprocess.run([node, "-e", "const m=require(process.argv[1]);console.log(JSON.stringify([m.BUILD_PACKAGES,m.CHECK_PACKAGES]))",
                          str(LOOKUP)], capture_output=True, text=True, timeout=60)
    build, checks = __import__("json").loads(res.stdout)
    assert build == BUILD
    assert set(build) <= set(checks)
    assert {"playwright", "react", "react-dom", "acorn", "pngjs"} <= set(checks)


def test_no_check_or_tool_carries_its_own_node_modules_fallback() -> None:
    # Every place that needs the packages asks the one lookup; a private path or a bare NODE_PATH fallback is a second rule.
    offenders = []
    for path in sorted([*ROOT.glob("checks/*.cjs"), *ROOT.glob("checks/lib/*.cjs"), *ROOT.glob("checks/page-live/*.cjs"), *ROOT.glob("checks/*.sh"),
                        ROOT / "tools" / "build.cjs", *ROOT.glob("scripts/*.py")]):
        text = path.read_text(encoding="utf-8")
        for line_no, line in enumerate(text.splitlines(), 1):
            if re.search(r"hermes-agent[/\\]node_modules['\"]", line) or re.search(r"\.home\(\)[^\n]*hermes-agent/node_modules", line):
                offenders.append(f"{path.relative_to(ROOT).as_posix()}:{line_no}")
    assert offenders == [], offenders


@pytest.mark.parametrize("script", ["tools/build.cjs", "checks/run-gate.sh", "scripts/build-catalog.py", "checks/lib/mount.cjs"])
def test_build_gate_catalog_and_harness_use_the_lookup(script: str) -> None:
    assert "node-packages.cjs" in (ROOT / script).read_text(encoding="utf-8")


@pytest.mark.parametrize("test_file", ["test_p6_cut_trim_to_picture.py", "test_gate_cache.py", "test_gate_fixed_env.py",
                                       "test_gate_py_once.py", "test_gate_wait_ratchet.py", "test_p12_cutb_ducking.py",
                                       "test_model_sources.py"])
def test_js_running_tests_take_node_and_packages_from_the_lookup(test_file: str) -> None:
    # w41-host item 2: no private Node or node_modules path; Node and packages come from tests/backend/helpers.py.
    text = (ROOT / "tests" / "backend" / test_file).read_text(encoding="utf-8")
    assert "node-26." not in text and "hermes-agent/node_modules" not in text
    assert "node_executable" in text
