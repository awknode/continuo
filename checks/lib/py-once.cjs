'use strict'
// One Python start per gate for a fixed fixture computation (lane w8-gate, item 2).
// pyJson(label, args) runs `python ...args` once and parses its stdout as JSON. Inside the gate ($GATE_LOGS set,
// one directory per run, so the backend inputs cannot change underneath it) the answer is written to
// $GATE_LOGS/py-once/<sha(python, args)>.json and every later mount / shard reads that file; the first caller
// holds <key>.lock while it computes and the others wait for the file. Outside the gate (a single section or
// check) the answer is computed once per process and kept in memory.
// Every real start appends one line to $GATE_LOGS/py-once/starts.log (or $PY_ONCE_LOG), so a run can count them.
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const { spawnSync } = require('child_process')

const PYTHON = () => process.env.HERMES_PYTHON || 'python'
const memo = new Map()
const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
// A lock older than this belongs to a caller that died mid-computation; the waiter then computes itself.
const STALE_LOCK_MS = 120000

function start(label, args, logFile) {
  const result = spawnSync(PYTHON(), args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (logFile) fs.appendFileSync(logFile, `${process.pid} ${label}\n`)
  if (result.status !== 0) throw new Error(`${label} failed: status=${result.status} signal=${result.signal} error=${result.error?.message || 'none'} stderr=${result.stderr || ''}`)
  return result.stdout
}
function pyJson(label, args) {
  const key = crypto.createHash('sha256').update(JSON.stringify([PYTHON(), args])).digest('hex')
  if (memo.has(key)) return JSON.parse(memo.get(key))
  const logs = process.env.GATE_LOGS
  let text
  if (!logs) text = start(label, args, process.env.PY_ONCE_LOG)
  else {
    const dir = path.join(logs, 'py-once')
    fs.mkdirSync(dir, { recursive: true })
    const file = path.join(dir, key + '.json'), lock = path.join(dir, key + '.lock'), log = process.env.PY_ONCE_LOG || path.join(dir, 'starts.log')
    for (;;) {
      if (fs.existsSync(file)) { text = fs.readFileSync(file, 'utf8'); break }
      let fd = null
      try { fd = fs.openSync(lock, 'wx') } catch {
        let age = 0
        try { age = Date.now() - fs.statSync(lock).mtimeMs } catch { continue }
        if (age < STALE_LOCK_MS) { sleep(50); continue }
        try { fs.rmSync(lock, { force: true }) } catch {}
        continue
      }
      try {
        text = start(label, args, log)
        JSON.parse(text)
        const tmp = file + '.' + process.pid + '.tmp'
        fs.writeFileSync(tmp, text)
        fs.renameSync(tmp, file)
      } finally { fs.closeSync(fd); fs.rmSync(lock, { force: true }) }
      break
    }
  }
  memo.set(key, text)
  return JSON.parse(text)
}
module.exports = { pyJson }
