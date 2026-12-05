"""w48-os7: the bundle's bytes do not depend on where the Node packages are installed.

esbuild names each bundled package file by its path relative to the working folder. tools/bundle-paths.cjs rewrites
those names to node_modules/<name>@<version>/<file>, so a flat layout (CI, ci/node-packages.sh) and a pnpm store
somewhere else give the same bytes.
"""
from __future__ import annotations

import json
import subprocess
from pathlib import Path

from tests.backend.helpers import node_executable, node_modules

ROOT = Path(__file__).resolve().parents[2]
PATHS = ROOT / "tools" / "bundle-paths.cjs"

_BUILD = """
const [esbuildDir, paths, work, nm] = process.argv.slice(1)
const esbuild = require(esbuildDir)
const { normalise } = require(paths)
const r = esbuild.buildSync({ absWorkingDir: work, entryPoints: ['src/entry.js'], outfile: 'out/plugin.js', bundle: true,
  write: false, format: 'esm', platform: 'browser', nodePaths: [nm], legalComments: 'inline', metafile: true, logLevel: 'silent' })
process.stdout.write(normalise(r.outputFiles[0].text, r.metafile, work))
"""


def _package(dir_: Path, name: str, version: str, body: str) -> None:
    dir_.mkdir(parents=True, exist_ok=True)
    (dir_ / "package.json").write_text(json.dumps({"name": name, "version": version, "main": "index.js"}), encoding="utf-8")
    (dir_ / "index.js").write_text(body, encoding="utf-8")


def _work(base: Path) -> Path:
    work = base / "repo"
    (work / "src").mkdir(parents=True)
    (work / "src" / "entry.js").write_text("import { a } from 'pkg-a'\nimport b from '@scope/b'\nexport default [a, b]\n", encoding="utf-8")
    return work


def _build(work: Path, nm: Path) -> subprocess.CompletedProcess:
    esbuild = node_modules("esbuild") / "esbuild"
    return subprocess.run([node_executable(), "-e", _BUILD, str(esbuild), str(PATHS), str(work), str(nm)],
                          capture_output=True, text=True, encoding="utf-8", timeout=120)


def test_flat_and_pnpm_layouts_give_the_same_bundle(tmp_path: Path) -> None:
    a = "/*! @license pkg-a MIT */\nexport const a = 1\n"
    b = "module.exports = 2\n"
    flat_work = _work(tmp_path / "flat")
    flat = tmp_path / "flat" / "hermes-agent" / "node_modules"
    _package(flat / "pkg-a", "pkg-a", "1.2.3", a)
    _package(flat / "@scope" / "b", "@scope/b", "0.4.0", b)
    # pnpm: each package lives in .pnpm/<name>@<version>/node_modules/<name>, several folders further away.
    pnpm_work = _work(tmp_path / "p" / "deep" / "er")
    store = tmp_path / "elsewhere" / "node_modules" / ".pnpm"
    _package(store / "pkg-a@1.2.3" / "node_modules" / "pkg-a", "pkg-a", "1.2.3", a)
    _package(store / "@scope+b@0.4.0" / "node_modules" / "@scope" / "b", "@scope/b", "0.4.0", b)
    # No symlinks (Windows without developer mode): esbuild resolves from nodePaths, so hand it each store folder.
    first = _build(flat_work, flat)
    assert first.returncode == 0, first.stderr
    second = subprocess.run([node_executable(), "-e", _BUILD.replace("nodePaths: [nm]", "nodePaths: nm.split('|')"),
                             str(node_modules("esbuild") / "esbuild"), str(PATHS), str(pnpm_work),
                             f"{store / 'pkg-a@1.2.3' / 'node_modules'}|{store / '@scope+b@0.4.0' / 'node_modules'}"],
                            capture_output=True, text=True, encoding="utf-8", timeout=120)
    assert second.returncode == 0, second.stderr
    assert first.stdout == second.stdout
    assert "node_modules/pkg-a@1.2.3/index.js" in first.stdout
    assert "node_modules/@scope/b@0.4.0/index.js" in first.stdout
    assert "@license pkg-a MIT" in first.stdout  # legal comments stay
    assert "hermes-agent" not in first.stdout and ".pnpm" not in second.stdout


def test_a_package_without_a_version_is_refused(tmp_path: Path) -> None:
    work = _work(tmp_path)
    nm = tmp_path / "node_modules"
    _package(nm / "pkg-a", "pkg-a", "1.0.0", "export const a = 1\n")
    _package(nm / "@scope" / "b", "@scope/b", "", "module.exports = 2\n")
    res = _build(work, nm)
    assert res.returncode != 0
    assert "bundled package @scope/b has no version" in res.stderr


def test_the_committed_bundle_names_no_install_folder() -> None:
    text = (ROOT / "desktop" / "film-suite" / "plugin.js").read_text(encoding="utf-8")
    assert "hermes-agent/node_modules" not in text and ".pnpm" not in text and "../node_modules" not in text
    assert "node_modules/three@" in text
