'use strict'
// Preload probe: node --require checks/lib/spawn-probe.cjs ... appends one line per child_process start
// (spawnSync/execFileSync/spawn/execFile) to $SPAWN_PROBE_LOG: "<pid> <command> <first 160 chars of the args>".
// Used to count Python starts per gate (lane w8-gate, item 2). No effect without SPAWN_PROBE_LOG.
const fs = require('fs')
const cp = require('child_process')
const LOG = process.env.SPAWN_PROBE_LOG
if (LOG) {
  for (const fn of ['spawnSync', 'execFileSync', 'spawn', 'execFile']) {
    const orig = cp[fn]
    cp[fn] = function (cmd, args, ...rest) {
      try { fs.appendFileSync(LOG, `${process.pid} ${cmd} ${(Array.isArray(args) ? args.join(' ') : '').replace(/\s+/g, ' ').slice(0, 160)}\n`) } catch {}
      return orig.call(this, cmd, args, ...rest)
    }
  }
}
