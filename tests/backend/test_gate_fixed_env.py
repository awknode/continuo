"""Checks cannot drift with the machine (lane w8-gate, item 3).

- The gate preloads checks/lib/net-guard.cjs: a planted check that calls https.get('https://example.com') FAILS
  with a NET-GUARD line naming the host, even though it swallows the error; a check that talks to its own
  127.0.0.1 server passes.
- The gate fixes TZ/locale for Node: a check started under TZ=Pacific/Kiritimati sees Europe/Berlin.
- mount.cjs gives every page locale en-US and timezoneId Europe/Berlin, whatever zone Node was started in.
"""
from __future__ import annotations

import os
import shutil
import subprocess
from pathlib import Path

from tests.backend.helpers import node_executable, node_modules

REPO = Path(__file__).resolve().parents[2]
NODE = node_executable()  # w41-host item 2: NODE_EXE, PATH, else the newest Hermes-managed Node (tests/backend/helpers.py)
BASH = shutil.which("bash") or "C:/Program Files/Git/bin/bash.exe"
NM = str(node_modules("--checks"))  # w41-host item 2: the folder the gate hands every check (tools/node-packages.cjs)
CHROME = os.environ.get("CHROME_EXE") or None  # None: playwright's own browser lookup (checks/lib/mount.cjs)

NET_CHECK = """'use strict'
const req = require('https').get('https://example.com', r => { console.log('reached', r.statusCode); r.resume() })
req.on('error', () => console.log('swallowed')); req.setTimeout(5000, () => { console.log('no answer'); req.destroy() })
"""
LOCAL_CHECK = """'use strict'
const s = require('http').createServer((q, r) => r.end('ok')).listen(0, '127.0.0.1', async () => {
  const t = await (await fetch('http://127.0.0.1:' + s.address().port)).text(); s.close(); if (t !== 'ok') process.exitCode = 1 })
"""
ZONE_CHECK = """'use strict'
const z = Intl.DateTimeFormat().resolvedOptions().timeZone, h = new Date(0).getHours()
const py = require('child_process').spawnSync(process.env.HERMES_PYTHON || 'python', ['-c', 'import os; print(os.environ.get("TZ"))'], { encoding: 'utf8' }).stdout.trim()
console.log('zone', z, h, 'env', process.env.TZ, 'child', py, 'lang', process.env.LC_ALL)
process.exitCode = z === 'Europe/Berlin' && h === 1 && process.env.TZ === 'Europe/Berlin' && py === 'Europe/Berlin' && process.env.LC_ALL === 'en_US.UTF-8' ? 0 : 1
"""


def gate_repo(root: Path, checks: dict[str, str]) -> Path:
    repo = root / "repo"
    (repo / "checks" / "lib").mkdir(parents=True)
    (repo / "tools").mkdir()
    # w41-host item 3: run-gate.sh resolves the Node packages through the one lookup before any check runs.
    shutil.copyfile(REPO / "tools" / "node-packages.cjs", repo / "tools" / "node-packages.cjs")
    (repo / "desktop" / "film-suite").mkdir(parents=True)
    shutil.copyfile(REPO / "checks" / "run-gate.sh", repo / "checks" / "run-gate.sh")
    for lib in ["gate-cache.cjs", "net-guard.cjs", "fixed-zone.cjs"]:
        shutil.copyfile(REPO / "checks" / "lib" / lib, repo / "checks" / "lib" / lib)
    (repo / "checks" / "lib" / "gate-inputs.json").write_text('{"repo": ["checks"]}', encoding="utf-8")
    (repo / "checks" / "film-suite-page-live.cjs").write_text("// want('One')\n", encoding="utf-8")
    for name, text in checks.items():
        (repo / "checks" / name).write_text(text, encoding="utf-8")
    (repo / "tools" / "build.cjs").write_text("process.exitCode = 0\n", encoding="utf-8")
    (repo / "desktop" / "film-suite" / "plugin.js").write_text("export default 1\n", encoding="utf-8")
    (root / "tmp").mkdir()
    return repo


def run_gate(root: Path, repo: Path, tz: str) -> tuple[int, str]:
    # A machine in zone `tz`: git-bash drops an exported TZ before a native program starts, so the machine's
    # zone is planted inside Node by a preload that runs BEFORE the gate's own preloads.
    machine = root / "machine-zone.cjs"
    machine.write_text(f"process.env.TZ = {tz!r}\n", encoding="utf-8")
    env = {k: v for k, v in os.environ.items() if k not in ("HERMES_SCRATCH_DIR", "NODE_OPTIONS")}
    env.update(NODE_EXE=NODE, TMPDIR=(root / "tmp").as_posix(), NODE_OPTIONS=f'--require="{machine.as_posix()}"')
    res = subprocess.run([BASH, "checks/run-gate.sh", "--no-cache", "--jobs", "3"], cwd=repo, env=env, capture_output=True,
                         text=True, timeout=120)
    logs = Path(res.stdout.split("Logs: ", 1)[1].splitlines()[0].strip())  # the Logs line only, never what follows
    return res.returncode, res.stdout + "".join(f"\n--- {p.name}\n" + p.read_text(encoding="utf-8") for p in sorted(logs.glob("*.log")))


def test_a_planted_check_that_reaches_the_internet_fails_with_a_clear_message(tmp_path: Path) -> None:
    repo = gate_repo(tmp_path, {"net.cjs": NET_CHECK, "local.cjs": LOCAL_CHECK})
    rc, out = run_gate(tmp_path, repo, "Pacific/Kiritimati")
    assert rc == 1, out
    assert any(l.split()[:2] == ["net", "FAIL"] for l in out.splitlines()), out
    assert any(l.split()[:2] == ["local", "PASS"] for l in out.splitlines()), out
    assert "NET-GUARD: blocked a Node connection to example.com:443" in out, out
    assert "reached" not in out, out


def test_the_gate_fixes_the_node_zone_whatever_the_machine_says(tmp_path: Path) -> None:
    for tz in ("Pacific/Kiritimati", "Pacific/Pago_Pago"):
        repo = gate_repo(tmp_path / tz.split("/")[1], {"zone.cjs": ZONE_CHECK})
        rc, out = run_gate(tmp_path / tz.split("/")[1], repo, tz)
        assert rc == 0, out
        assert "zone Europe/Berlin 1 env Europe/Berlin child Europe/Berlin lang en_US.UTF-8" in out, out


def test_mount_gives_every_page_a_fixed_locale_and_zone(tmp_path: Path) -> None:
    plugin = REPO / "desktop" / "film-suite" / "plugin.js"
    probe = """
const { mount } = require(process.argv[1])
;(async () => {
  const m = await mount(process.argv[2])
  // On Windows Chrome follows the system zone whatever TZ says, so the page's own answer cannot tell a fixed
  // context from a machine that happens to be in Berlin: the context options are read as well.
  const o = m.page.context()._options
  try { console.log(JSON.stringify([o.timezoneId, o.locale, ...await m.page.evaluate(() => [Intl.DateTimeFormat().resolvedOptions().timeZone, Intl.DateTimeFormat().resolvedOptions().locale, navigator.language, new Date(0).getHours()])])) }
  finally { await m.close() }
})().catch(e => { console.error(e); process.exit(1) })
"""
    env = {k: v for k, v in os.environ.items() if k not in ("NODE_OPTIONS", "GATE_LOGS")}
    env.update(TZ="Pacific/Pago_Pago", NODE_PATH=NM, TMPDIR=tmp_path.as_posix(), **({"CHROME_EXE": CHROME} if CHROME else {}))
    res = subprocess.run([NODE, "-e", probe, (REPO / "checks/lib/mount.cjs").as_posix(), plugin.as_posix()], env=env,
                         capture_output=True, text=True, timeout=180)
    assert res.returncode == 0, res.stderr
    assert res.stdout.strip().splitlines()[-1] == '["Europe/Berlin","en-US","Europe/Berlin","en-US","en-US",1]', res.stdout
