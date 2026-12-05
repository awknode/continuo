"""checks/run-gate.sh gate cache (lane w8-gate, item 1), on tiny fake checks in a temp repo.

Never the real 30-minute gate: the temp repo holds the real run-gate.sh and checks/lib/gate-* files,
plus fake checks that append their name to a run log, a fake page-live runner with two sections,
and a fake tools/build.cjs. The key covers ALL of checks/ (one input digest + the check name), so a
change in one checks/page-live/*.cjs re-runs every check: asserted here as such, no fake granularity.
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

from tests.backend.helpers import node_executable

import pytest

REPO = Path(__file__).resolve().parents[2]
NODE = node_executable()  # w41-host item 2: NODE_EXE, PATH, else the newest Hermes-managed Node (tests/backend/helpers.py)
BASH = shutil.which("bash") or "C:/Program Files/Git/bin/bash.exe"

FAKE_CHECK = """'use strict'
const fs = require('fs'), path = require('path')
const name = path.basename(__filename, '.cjs')
fs.appendFileSync(process.env.RUNLOG, name + '\\n')
process.exitCode = (process.env.FAIL_CHECK || '') === name ? 1 : 0
"""
FAKE_PAGE_LIVE = """'use strict'
// want('One') want('Two')
const fs = require('fs')
const only = process.argv[process.argv.indexOf('--only') + 1]
fs.appendFileSync(process.env.RUNLOG, 'page-live-' + only + '\\n')
process.exitCode = (process.env.FAIL_CHECK || '') === 'page-live-' + only ? 1 : 0
"""
INPUTS = {
    "note": "test inputs",
    "repo": ["desktop/film-suite/plugin.js", "checks", "backend/film-suite/dashboard/read.json"],
    "files": [],
    "tools": [],
}


def make_repo(root: Path) -> Path:
    repo = root / "repo"
    (repo / "checks" / "lib").mkdir(parents=True)
    (repo / "checks" / "page-live").mkdir()
    (repo / "tools").mkdir()
    # w41-host item 3: run-gate.sh resolves the Node packages through the one lookup before any check runs.
    shutil.copyfile(REPO / "tools" / "node-packages.cjs", repo / "tools" / "node-packages.cjs")
    (repo / "desktop" / "film-suite").mkdir(parents=True)
    (repo / "backend" / "film-suite" / "dashboard").mkdir(parents=True)
    shutil.copyfile(REPO / "checks" / "run-gate.sh", repo / "checks" / "run-gate.sh")
    for lib in [*(REPO / "checks" / "lib").glob("gate-*"), REPO / "checks" / "lib" / "net-guard.cjs", REPO / "checks" / "lib" / "fixed-zone.cjs"]:
        shutil.copyfile(lib, repo / "checks" / "lib" / lib.name)
    (repo / "checks" / "lib" / "gate-inputs.json").write_text(json.dumps(INPUTS), encoding="utf-8")
    (repo / "checks" / "alpha.cjs").write_text(FAKE_CHECK, encoding="utf-8")
    (repo / "checks" / "beta.cjs").write_text(FAKE_CHECK, encoding="utf-8")
    (repo / "checks" / "film-suite-page-live.cjs").write_text(FAKE_PAGE_LIVE, encoding="utf-8")
    (repo / "checks" / "page-live" / "one.cjs").write_text("module.exports = 1\n", encoding="utf-8")
    (repo / "tools" / "build.cjs").write_text("process.exitCode = 0\n", encoding="utf-8")
    (repo / "desktop" / "film-suite" / "plugin.js").write_text("export default 1\n", encoding="utf-8")
    (repo / "backend" / "film-suite" / "dashboard" / "read.json").write_text("{}\n", encoding="utf-8")
    (repo / "backend" / "film-suite" / "dashboard" / "unread.py").write_text("x = 1\n", encoding="utf-8")
    return repo


class Gate:
    def __init__(self, root: Path):
        self.root = root
        self.repo = make_repo(root)
        self.tmp = root / "tmp"
        self.tmp.mkdir()
        self.runlog = root / "runs.log"

    def run(self, *args: str, fail: str = "") -> tuple[int, list[str], str]:
        self.runlog.write_text("", encoding="utf-8")
        env = {k: v for k, v in os.environ.items() if k not in ("HERMES_SCRATCH_DIR", "NODE_OPTIONS")}
        env.update(NODE_EXE=NODE, TMPDIR=self.tmp.as_posix(), RUNLOG=self.runlog.as_posix(), FAIL_CHECK=fail)
        res = subprocess.run([BASH, "checks/run-gate.sh", "--jobs", "2", *args], cwd=self.repo, env=env,
                             capture_output=True, text=True, timeout=120)
        ran = sorted(x for x in self.runlog.read_text(encoding="utf-8").split("\n") if x)
        return res.returncode, ran, res.stdout + res.stderr


def gate_logs(out: str) -> Path:
    """The gate's log folder: the rest of the "Logs: " line only. Output after it (stderr is appended; a shell
    without the gate's locale writes setlocale warnings there) is not part of the path."""
    return Path(out.split("Logs: ", 1)[1].splitlines()[0].strip())


ALL = ["alpha", "beta", "page-live-One", "page-live-Two", "page-live-core"]


@pytest.fixture()
def gate(tmp_path: Path) -> Gate:
    return Gate(tmp_path)


def test_identical_inputs_second_run_executes_nothing(gate: Gate) -> None:
    rc, ran, out = gate.run()
    assert rc == 0, out
    assert ran == ALL
    assert "PASS=5 FAIL=0 CACHED=0" in out, out
    rc, ran, out = gate.run()
    assert rc == 0, out
    assert ran == [], out
    assert "PASS=5 FAIL=0 CACHED=5" in out, out
    # A skipped check names the run that proved it.
    assert any(line.startswith("CACHED alpha") and "gate-logs-" in line for line in out.splitlines()), out


def test_one_byte_in_plugin_js_reruns_everything(gate: Gate) -> None:
    assert gate.run()[0] == 0
    plugin = gate.repo / "desktop" / "film-suite" / "plugin.js"
    plugin.write_bytes(plugin.read_bytes() + b" ")
    rc, ran, out = gate.run()
    assert rc == 0 and ran == ALL, out


def test_a_page_live_section_change_reruns_every_check_because_the_key_covers_all_of_checks(gate: Gate) -> None:
    # Honest key design: every file under checks/ is in every key, so even unrelated static checks re-run.
    assert gate.run()[0] == 0
    (gate.repo / "checks" / "page-live" / "one.cjs").write_text("module.exports = 2\n", encoding="utf-8")
    rc, ran, out = gate.run()
    assert rc == 0 and ran == ALL, out


def test_a_fail_is_never_cached_and_no_cache_runs_everything(gate: Gate) -> None:
    rc, ran, out = gate.run(fail="beta")
    assert rc == 1 and ran == ALL, out
    assert "PASS=4 FAIL=1 CACHED=0" in out, out
    rc, ran, out = gate.run()
    assert rc == 0 and ran == ["beta"], out
    assert "PASS=5 FAIL=0 CACHED=4" in out, out
    rc, ran, out = gate.run("--no-cache")
    assert rc == 0 and ran == ALL, out
    assert "CACHED=0" in out, out


def test_a_listed_backend_file_reruns_its_checks_an_unlisted_one_does_not(gate: Gate) -> None:
    assert gate.run()[0] == 0
    (gate.repo / "backend" / "film-suite" / "dashboard" / "unread.py").write_text("x = 2\n", encoding="utf-8")
    rc, ran, out = gate.run()
    assert rc == 0 and ran == [], out
    (gate.repo / "backend" / "film-suite" / "dashboard" / "read.json").write_text('{"a": 1}\n', encoding="utf-8")
    rc, ran, out = gate.run()
    assert rc == 0 and ran == ALL, out


def test_uncached_checks_run_longest_first_by_the_last_recorded_duration(gate: Gate) -> None:
    rc, _, out = gate.run()
    assert rc == 0, out
    durations = gate.tmp / "gate-cache" / "durations.json"
    recorded = json.loads(durations.read_text(encoding="utf-8"))
    assert set(recorded) == set(ALL)
    durations.write_text(json.dumps({"alpha": 5, "beta": 50, "page-live-One": 1, "page-live-Two": 20, "page-live-core": 9}), encoding="utf-8")
    rc, _, out = gate.run("--no-cache", "--jobs", "1")
    assert rc == 0, out
    order = [line.split()[2] for line in (gate_logs(out) / "results.txt").read_text().splitlines()]
    assert order == ["beta", "page-live-Two", "page-live-core", "alpha", "page-live-One"], order


def test_the_self_test_flags_a_backend_read_that_is_not_on_the_list(gate: Gate) -> None:
    shutil.copyfile(REPO / "checks" / "gate-inputs.cjs", gate.repo / "checks" / "gate-inputs.cjs")
    env = {k: v for k, v in os.environ.items() if k != "NODE_OPTIONS"}
    ok = subprocess.run([NODE, "checks/gate-inputs.cjs"], cwd=gate.repo, env=env, capture_output=True, text=True, timeout=60)
    assert ok.returncode == 0, ok.stdout + ok.stderr
    (gate.repo / "checks" / "gamma.cjs").write_text(
        "const p = require('path').join(__dirname, '..', 'backend/film-suite/dashboard/unread.py')\n", encoding="utf-8")
    bad = subprocess.run([NODE, "checks/gate-inputs.cjs"], cwd=gate.repo, env=env, capture_output=True, text=True, timeout=60)
    assert bad.returncode == 1, bad.stdout + bad.stderr
    assert "backend/film-suite/dashboard/unread.py" in bad.stderr and "checks/gamma.cjs" in bad.stderr, bad.stderr
    # The Python spelling (a module import) is caught too.
    (gate.repo / "checks" / "gamma.cjs").write_text("const code = 'from dashboard.unread import x'\n", encoding="utf-8")
    bad = subprocess.run([NODE, "checks/gate-inputs.cjs"], cwd=gate.repo, env=env, capture_output=True, text=True, timeout=60)
    assert bad.returncode == 1 and "backend/film-suite/dashboard/unread" in bad.stderr, bad.stdout + bad.stderr
