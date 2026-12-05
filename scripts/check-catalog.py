#!/usr/bin/env python3
"""Run Hermes' own catalog admission checks on a built catalog tree, in a clean environment (w20-cat, BCK-204).

Reference: Hermes ``.github/workflows/plugin-catalog-ci.yml`` runs ``hermes plugins validate`` on the pinned tree;
that is ``hermes_cli.plugin_validate.validate_plugin_dir`` (manifest, requires_hermes, deps, capability probe with
declared tools, security scan, core override, private imports, desktop surface). This script calls exactly that
function from the Hermes checkout, with a fresh empty HERMES_HOME and no lazy installs, and additionally reports the
three static lints by name (desktop surface, core override, private imports) so a regression names its file:line.

Usage: python scripts/check-catalog.py [TREE] [--hermes-root DIR] [--json OUT] [--install-deps EMPTY_HOME]   (exit 0 = all green)
Run it with the Hermes venv's python (the CI's interpreter).
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import tempfile
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
DEFAULT_HERMES = Path(os.environ.get("HERMES_AGENT_ROOT") or Path(os.environ.get("LOCALAPPDATA") or Path.home() / "AppData" / "Local") / "hermes" / "hermes-agent")
# Private-import sites that have no public seam yet; disclosed in the PR (CATALOG.md #17, #18) with an issue each.
# Every other private import is a failure here even though Hermes only warns on it.
ACCEPTED_PRIVATE = (
    "dashboard/studio_core/image_core/caller_scope.py",
)


DISCLOSURES = Path(__file__).with_name("catalog-disclosures.json")
_URL = re.compile(r"\b(?:https?|wss?)://([A-Za-z0-9.-]+)")
# The address format written out for the reader ("http://host:port" in a setting's description) names no host.
# Only this exact form is skipped: "http://host/..." or "http://host:8188" still count as a host named "host".
_FORMAT_EXAMPLE = re.compile(r"\b(?:https?|wss?)://host:port\b")


def undisclosed_hosts(tree: Path) -> list[str]:
    """Hosts named in the tree's code or workflows that catalog-disclosures.json does not list (rule 13)."""
    data = json.loads(DISCLOSURES.read_text(encoding="utf-8"))
    known = set(data["network_hosts"]) | set(data["documentation_hosts"]) | set(data["citation_hosts"]["hosts"])
    hits: set[str] = set()
    for path in sorted(tree.rglob("*")):
        if not path.is_file() or path.suffix not in {".py", ".json", ".txt", ".yaml"} or "__pycache__" in path.parts:
            continue
        for host in _URL.findall(_FORMAT_EXAMPLE.sub("", path.read_text(encoding="utf-8", errors="replace"))):
            host = host.lower().rstrip(".")
            if host not in known and host != "localhost":
                hits.add(f"{host} ({path.relative_to(tree).as_posix()})")
    return sorted(hits)


def _manifest_keys(text: str) -> dict[str, list[str]]:
    """Top-level keys of a plugin.yaml, each with the keys one level below it (comments and list items skipped)."""
    keys: dict[str, list[str]] = {}
    top = None
    for line in text.splitlines():
        m = re.match(r"^([a-z_]+):", line)
        if m:
            top = m.group(1)
            keys[top] = []
            continue
        m = re.match(r"^  ([a-z_]+):", line)
        if m and top:
            keys[top].append(m.group(1))
    return keys


def dropped_manifest_keys(tree: Path) -> list[str]:
    """Keys of the source manifest that the built manifest lost. The build writes plugin.yaml from named fields, so a
    key added to the source and not carried there vanishes without an error (config_schema did: no settings form)."""
    source = _manifest_keys((REPO / "backend" / "film-suite" / "plugin.yaml").read_text(encoding="utf-8-sig"))
    built = _manifest_keys((tree / "plugin.yaml").read_text(encoding="utf-8-sig"))
    lost = [key for key in source if key not in built]
    lost += [f"{key}.{sub}" for key, subs in source.items() if key in built for sub in subs if sub not in built[key]]
    return lost


def check(tree: Path, hermes: Path) -> dict:
    sys.path.insert(0, str(hermes))
    # A clean machine: an empty HERMES_HOME and an empty LOCALAPPDATA (on this host the user's LOCALAPPDATA holds
    # dependency environments of the live install; a probe that sees them imports their numpy, not a fresh one).
    with tempfile.TemporaryDirectory(prefix="film-suite-catalog-home-") as home:
        os.environ["HERMES_HOME"] = str(Path(home) / "hermes")
        os.environ["LOCALAPPDATA"] = str(Path(home) / "localappdata")
        (Path(home) / "localappdata").mkdir()
        os.environ["HERMES_DISABLE_LAZY_INSTALLS"] = "1"
        os.environ["PYTHONDONTWRITEBYTECODE"] = "1"  # the probe imports the tree: leave it byte-identical
        os.environ.pop("HERMES_SCRATCH_DIR", None)
        from hermes_cli.plugin_validate import validate_plugin_dir
        from hermes_cli.plugin_validate_core_override import core_override_findings
        from hermes_cli.plugin_validate_desktop import desktop_surface_hits
        from hermes_cli.plugin_validate_private_imports import private_attribute_findings, private_import_findings

        report = validate_plugin_dir(tree)
        lints = {
            "desktop_surface": desktop_surface_hits(tree),
            "core_override": core_override_findings(tree),
            "private_imports": private_import_findings(tree),
            "private_attributes": private_attribute_findings(tree),
        }
    unaccepted = [hit for hit in lints["private_imports"] if not hit.replace("\\", "/").startswith(ACCEPTED_PRIVATE)]
    result = {
        "tree": str(tree),
        "validate_ok": bool(report.ok),
        "checks": [[name, bool(ok), detail if len(str(detail)) < 400 else str(detail)[:400] + "..."] for name, ok, detail in report.checks],
        "warnings": [w if len(w) < 400 else w[:400] + "..." for w in report.warnings],
        "lints": lints,
        "unaccepted_private_imports": unaccepted,
        "undisclosed_hosts": undisclosed_hosts(tree),
        "dropped_manifest_keys": dropped_manifest_keys(tree),
    }
    result["real_load"] = real_load(tree, hermes)
    result["ok"] = (result["validate_ok"] and not lints["desktop_surface"] and not lints["core_override"]
                    and not unaccepted and not lints["private_attributes"] and not result["undisclosed_hosts"]
                    and not result["dropped_manifest_keys"]
                    and result["real_load"]["ok"])
    return result


def real_load(tree: Path, hermes: Path) -> dict:
    """w21-pkg BCK-209: install the tree into a fresh HERMES_HOME, enable it, let Hermes discover and register it with
    its real PluginContext and serve film-suite:continuo through skill_view (scripts/catalog_real_load.py). validate
    stubs register_skill, so this is the only step that sees a tree Hermes cannot load."""
    import subprocess
    python = hermes / "venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    with tempfile.TemporaryDirectory(prefix="film-suite-real-load-") as home:
        env = {k: v for k, v in os.environ.items() if k not in ("PYTHONPATH", "HERMES_SCRATCH_DIR")}
        env.update({"HERMES_HOME": str(Path(home) / "hermes"), "LOCALAPPDATA": str(Path(home) / "localappdata"),
                    "HERMES_DISABLE_LAZY_INSTALLS": "1", "PYTHONDONTWRITEBYTECODE": "1"})
        (Path(home) / "localappdata").mkdir()
        run = subprocess.run([str(python if python.is_file() else sys.executable), str(Path(__file__).with_name("catalog_real_load.py")),
                              str(tree), str(hermes)], capture_output=True, text=True, encoding="utf-8", errors="replace",
                             env=env, timeout=900)
    line = next((l for l in run.stdout.splitlines() if l.startswith("REAL-LOAD ")), None)
    if line is None:
        return {"ok": False, "plugin_error": "real-load probe produced no result (exit %s): %s" % (run.returncode, (run.stdout + run.stderr)[-1500:])}
    return json.loads(line[len("REAL-LOAD "):])


# w21-pkg item 7 (BCK-210): ``hermes plugins validate --install-deps`` answers ok:true even when the dependency
# preparation failed (hermes_cli/plugins_cmd_catalog.py cmd_validate catches it, prints "dependency preparation
# failed: ..." to stderr and probes with the running interpreter). These are the signs of that failure.
_DEPS_FAILED = re.compile(r"dependency preparation failed|source-update completion failed|uv (?:sync|venv) (?:exited|failed)")


def dependency_preparation(stdout: str, stderr: str, receipt: dict | None) -> dict:
    """Verdict of one ``validate --install-deps`` run: ok only when Hermes said ok AND preparation did not fail."""
    try:
        report = json.loads(stdout)
    except ValueError:
        report = None
    failures = sorted({m.group(0) for m in _DEPS_FAILED.finditer(stderr or "")})
    receipt_outcome = receipt.get("outcome") if isinstance(receipt, dict) else None
    validate_ok = bool(isinstance(report, dict) and report.get("ok"))
    ok = validate_ok and not failures and receipt_outcome != "failed"
    return {"ok": ok, "validate_ok": validate_ok, "stderr_failures": failures, "receipt_outcome": receipt_outcome}


def run_install_deps(tree: Path, hermes: Path, home: Path) -> dict:
    """The real ``hermes plugins validate TREE --install-deps --json`` in a fresh HERMES_HOME (it installs packages)."""
    import subprocess
    if home.exists() and any(home.iterdir()):
        raise SystemExit(f"--install-deps needs an empty home: {home}")
    (home / "hermes").mkdir(parents=True, exist_ok=True)
    (home / "la").mkdir(exist_ok=True)
    exe = hermes / "venv" / ("Scripts/hermes.exe" if os.name == "nt" else "bin/hermes")
    env = {k: v for k, v in os.environ.items() if k not in ("PYTHONPATH", "HERMES_SCRATCH_DIR", "HERMES_DISABLE_LAZY_INSTALLS")}
    env.update({"HERMES_HOME": str(home / "hermes"), "LOCALAPPDATA": str(home / "la"), "PYTHONDONTWRITEBYTECODE": "1"})
    run = subprocess.run([str(exe), "plugins", "validate", str(tree), "--install-deps", "--json"], capture_output=True,
                         text=True, encoding="utf-8", errors="replace", env=env, timeout=3600)
    latest = home / "hermes" / "logs" / "update_receipts" / "latest.json"
    receipt = json.loads(latest.read_text(encoding="utf-8")) if latest.is_file() else None
    return {"exit_code": run.returncode, **dependency_preparation(run.stdout, run.stderr, receipt),
            "stderr_tail": run.stderr[-1500:]}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("tree", nargs="?", type=Path, default=REPO / "dist" / "catalog")
    parser.add_argument("--hermes-root", type=Path, default=DEFAULT_HERMES)
    parser.add_argument("--json", type=Path)
    parser.add_argument("--install-deps", type=Path, metavar="EMPTY_HOME",
                        help="also run hermes plugins validate --install-deps in this empty home (installs packages)")
    args = parser.parse_args(argv)
    result = check(args.tree.resolve(), args.hermes_root)
    if args.install_deps is not None:
        result["install_deps"] = run_install_deps(args.tree.resolve(), args.hermes_root, args.install_deps.resolve())
        result["ok"] = result["ok"] and result["install_deps"]["ok"]
    text = json.dumps(result, indent=2)
    if args.json:
        args.json.write_text(text + "\n", encoding="utf-8")
    for name, ok, detail in result["checks"]:
        print(f"{'PASS' if ok else 'FAIL'} {name}: {detail}")
    for key, hits in result["lints"].items():
        print(f"{'PASS' if not hits or key == 'private_imports' and not result['unaccepted_private_imports'] else 'FAIL'} lint {key}: {len(hits)} {hits[:6]}")
    print(f"{'FAIL' if result['undisclosed_hosts'] else 'PASS'} disclosed hosts: {result['undisclosed_hosts'][:6]}")
    print(f"{'FAIL' if result['dropped_manifest_keys'] else 'PASS'} manifest keys kept: {result['dropped_manifest_keys'][:6]}")
    rl = result["real_load"]
    print(f"{'PASS' if rl['ok'] else 'FAIL'} real load: error={rl.get('plugin_error')} tools={rl.get('tools')} skills={rl.get('skills')} skill_view={rl.get('skill_view')} views={rl.get('views')}")
    if "install_deps" in result:
        d = result["install_deps"]
        print(f"{'PASS' if d['ok'] else 'FAIL'} dependency preparation: validate ok={d['validate_ok']} receipt={d['receipt_outcome']} stderr={d['stderr_failures']}")
    print("CATALOG CHECK " + ("PASS" if result["ok"] else "FAIL"))
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
