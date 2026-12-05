"""The published tree carries usable optional engine installer inputs."""
import importlib.util
import os
from pathlib import Path
import re
import subprocess
import sys

import pytest

ROOT = Path(__file__).resolve().parents[2]
ENGINES = ("beat", "song", "scene", "lama")
LOCKS = ("beat-this", "song-analysis", "scene-analysis")


@pytest.fixture(scope="module")
def tree(tmp_path_factory):
    out = tmp_path_factory.mktemp("catalog-engines") / "catalog"
    run = subprocess.run([sys.executable, str(ROOT / "scripts/build-catalog.py"), "--out", str(out), "--no-private-list"],
                         capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=900)
    assert run.returncode == 0, run.stdout[-2000:] + run.stderr[-4000:]
    return out


def test_catalog_ships_installers_locks_and_script_references(tree):
    expected = [f"scripts/install-{name}-engine.py" for name in ENGINES]
    expected += [f"scripts/engine-locks/{name}{suffix}.txt" for name in LOCKS for suffix in ("", ".cpu", ".macos", ".linux")]
    missing = [path for path in expected if not (tree / path).is_file()]
    assert not missing, missing
    refs = {}
    for source in tree.rglob("*.py"):
        for ref in re.findall(r"\bscripts/[\w./-]+\.(?:py|txt)\b", source.read_text(encoding="utf-8")):
            if not (tree / ref).is_file():
                refs.setdefault(str(source.relative_to(tree)), []).append(ref)
    assert not refs, refs


@pytest.mark.parametrize("name", ENGINES)
def test_catalog_installer_help_and_paths(tree, name):
    path = tree / "scripts" / f"install-{name}-engine.py"
    run = subprocess.run([sys.executable, str(path), "--help"], capture_output=True, text=True, timeout=30)
    assert run.returncode == 0, run.stderr
    spec = importlib.util.spec_from_file_location(f"catalog_{name}", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    runner = getattr(module, "RUNNER_SRC", None) or getattr(module, "RUNNER_SOURCE", None)
    if name == "scene":
        runner = module.CORE / "scene_runner.py"
    assert runner.is_file(), runner
    if name != "lama":
        for cpu in (False, True):
            assert module.engine_env.lock_path(module.ENGINE, cpu).is_file()


def test_catalog_clone_preserves_bytes_and_loads_h3(tree, tmp_path):
    def git(*args):
        subprocess.run(["git", *map(str, args)], check=True, capture_output=True)
    git("-C", tree, "init", "-q")
    git("-C", tree, "-c", "core.autocrlf=false", "add", ".")
    git("-C", tree, "-c", "user.name=test", "-c", "user.email=test@example.invalid", "commit", "-qm", "catalog")
    clone = tmp_path / "clone"
    git("-c", "core.autocrlf=true", "clone", "-q", tree, clone)
    for source in tree.rglob("*"):
        if source.is_file() and ".git" not in source.relative_to(tree).parts:
            target = clone / source.relative_to(tree)
            assert target.read_bytes() == source.read_bytes(), str(source.relative_to(tree))
    code = """import importlib.util,sys
from pathlib import Path
p=Path(sys.argv[1])/'dashboard/generation/workflow_manifest.py'
s=importlib.util.spec_from_file_location('workflow_manifest_clone',p)
m=importlib.util.module_from_spec(s); sys.modules[s.name]=m; s.loader.exec_module(m)
assert m.load_workflow_profile('minimax-h3-t2v', workflow_root=Path(sys.argv[1])/'dashboard/workflows')
"""
    run = subprocess.run([sys.executable, "-c", code, str(clone)], capture_output=True, text=True)
    assert run.returncode == 0, run.stderr
