"""One Python start per gate for the generation catalog (lane w8-gate, item 2).

Two Node processes stand in for two gate shards: each mounts twice (catalogs() is what mount() calls) and the
page-live runner reads the same catalog. checks/lib/spawn-probe.cjs counts every child-process start of
dashboard.generation.registry.catalog_json. Inside one gate run ($GATE_LOGS shared): 1 start. Outside the gate:
1 per process. The base mount.cjs started Python on every call (4 here).
"""
from __future__ import annotations

import json
import os
import subprocess
from pathlib import Path

from tests.backend.helpers import node_executable

REPO = Path(__file__).resolve().parents[2]
NODE = node_executable()  # w41-host item 2: NODE_EXE, PATH, else the newest Hermes-managed Node (tests/backend/helpers.py)
SHARD = """
const m = require(process.argv[1])
const a = m.catalogs(), b = m.catalogs()
a.generation.providers.push({ id: 'edited-by-this-check' })
if (b.generation.providers.some(p => p.id === 'edited-by-this-check')) throw new Error('catalogs() shares one mutable object')
if (m.generationCatalog && JSON.stringify(m.generationCatalog()) !== JSON.stringify(b.generation)) throw new Error('two answers')
console.log(JSON.stringify({ providers: b.generation.providers.length, image: !!b.image.options }))
"""


def shards(tmp: Path, gate_logs: Path | None, n: int = 2) -> int:
    log = tmp / "spawns.log"
    log.write_text("", encoding="utf-8")
    env = {k: v for k, v in os.environ.items() if k not in ("GATE_LOGS", "PY_ONCE_LOG")}
    env.update(SPAWN_PROBE_LOG=log.as_posix(), NODE_OPTIONS=f'--require "{(REPO / "checks/lib/spawn-probe.cjs").as_posix()}"')
    if gate_logs:
        env["GATE_LOGS"] = gate_logs.as_posix()
    procs = [subprocess.Popen([NODE, "-e", SHARD, (REPO / "checks/lib/mount.cjs").as_posix()], env=env, stdout=subprocess.PIPE,
                              stderr=subprocess.PIPE, text=True) for _ in range(n)]
    for p in procs:
        out, err = p.communicate(timeout=180)
        assert p.returncode == 0, err
        got = json.loads(out.strip().splitlines()[-1])
        assert got["providers"] > 0 and got["image"], got
    return sum("catalog_json" in line for line in log.read_text(encoding="utf-8").splitlines())


def test_one_catalog_start_per_gate_run_across_shards_and_mounts(tmp_path: Path) -> None:
    logs = tmp_path / "gate-logs-1"
    logs.mkdir()
    assert shards(tmp_path, logs) == 1
    # A later shard of the same run reads the file: still 1 in total for the run.
    assert shards(tmp_path, logs, n=1) == 0
    assert len((logs / "py-once" / "starts.log").read_text(encoding="utf-8").splitlines()) == 1


def test_outside_the_gate_a_single_check_still_works_alone_one_start_per_process(tmp_path: Path) -> None:
    assert shards(tmp_path, None) == 2
