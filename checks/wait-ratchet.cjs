'use strict'
// Wait ratchet (lane w8-gate): a fixed wait (`waitForTimeout(`) is a guess about time. Counts them per file
// under checks/ and fails when any file's count goes UP against checks/wait-ratchet.json; a file the ledger
// does not know starts at 0. Counts may go down freely; `--update` lowers the ledger to the current counts and
// never raises an entry (a rise or a new file stays a FAIL).
// Counting rule: the identifier token `waitForTimeout` directly followed by `(`, from the acorn tokenizer over
// every .cjs/.js/.mjs file under checks/ - so a comment or a string that mentions it does not count.
//   node checks/wait-ratchet.cjs [plugin.js] [--update]
const fs = require('fs')
const path = require('path')
const { NM } = require('./lib/mount.cjs')
const acorn = require(path.join(NM, 'acorn'))

const ROOT = path.resolve(__dirname, '..')
const CHECKS = path.join(ROOT, 'checks')
const LEDGER = path.join(__dirname, 'wait-ratchet.json')
const UPDATE = process.argv.includes('--update')
const NOTE = 'Wait ratchet ledger: waitForTimeout( calls per file under checks/. Counts may only go down; node checks/wait-ratchet.cjs --update lowers them.'

function countText(text) {
  let n = 0, prev = null
  const opts = { ecmaVersion: 'latest', allowHashBang: true, allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true, allowImportExportEverywhere: true }
  for (const sourceType of ['script', 'module']) {
    try {
      n = 0; prev = null
      for (const tok of acorn.tokenizer(text, { ...opts, sourceType })) {
        if (prev && prev.type.label === 'name' && prev.value === 'waitForTimeout' && tok.type.label === '(') n++
        prev = tok
      }
      return n
    } catch {}
  }
  throw new Error('cannot tokenize')
}
function scanTree(dir, out = {}) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name)
    if (entry.isDirectory()) { if (entry.name !== 'node_modules') scanTree(file, out); continue }
    if (!/\.(cjs|js|mjs)$/.test(entry.name)) continue
    const rel = path.relative(ROOT, file).replaceAll('\\', '/')
    let c
    try { c = countText(fs.readFileSync(file, 'utf8')) } catch (e) { failures.push(`${rel}: ${e.message}; the ratchet cannot count it`); continue }
    if (c) out[rel] = c
  }
  return out
}
function compare(now, ledger) {
  const rose = []
  for (const [file, c] of Object.entries(now)) { const limit = ledger[file] || 0; if (c > limit) rose.push(`${file}: ${limit} -> ${c}`) }
  return rose
}

const failures = []
let proved = 0
// Probes, as design-ratchet does: each planted change must be judged exactly so.
const base = { 'checks/a.cjs': 2 }
const probes = [
  ['a planted +1 fails', compare({ 'checks/a.cjs': 3 }, base).length, 1],
  ['a -1 passes', compare({ 'checks/a.cjs': 1 }, base).length, 0],
  ['a new file with one wait fails', compare({ 'checks/a.cjs': 2, 'checks/b.cjs': 1 }, base).length, 1],
  ['a comment mentioning waitForTimeout does not count', countText("// page.waitForTimeout(100)\n/* await page.waitForTimeout(5) */ const a = 1"), 0],
  ['a string mentioning it does not count', countText("const s = 'page.waitForTimeout(100)'; const t = `waitForTimeout(${1})`"), 0],
  ['a real call counts', countText("async function f(page) { await page.waitForTimeout(100); await PL.page.waitForTimeout (50) }"), 2],
  ['a reference without a call does not count', countText("const w = page.waitForTimeout"), 0]
]
for (const [name, got, want] of probes) { if (got !== want) failures.push(`probe: ${name}: got ${got}, want ${want}`); else proved++ }

const now = scanTree(CHECKS)
const total = Object.values(now).reduce((s, c) => s + c, 0)
let ledger = fs.existsSync(LEDGER) ? JSON.parse(fs.readFileSync(LEDGER, 'utf8')) : null
if (!ledger) {
  if (!UPDATE) failures.push('no ledger: run node checks/wait-ratchet.cjs --update once to record the baseline')
  ledger = { note: NOTE, total: 0, files: {} }
}
const first = !Object.keys(ledger.files).length
const rose = compare(now, ledger.files)
if (UPDATE) {
  // Lower-only: min(old, now) per file; new files and rises are NOT accepted (except the very first record).
  const files = {}
  for (const [file, c] of Object.entries(now).sort()) { const row = first ? c : Math.min(ledger.files[file] || 0, c); if (row) files[file] = row }
  const out = { note: NOTE, total: Object.values(files).reduce((s, c) => s + c, 0), files }
  fs.writeFileSync(LEDGER, JSON.stringify(out, null, 1) + '\n')
  console.log(`wait-ratchet: ledger written, total ${out.total}`)
  for (const r of rose) if (!first) console.error('NOT RAISED: ' + r)
}
if (!UPDATE || !first) for (const r of rose) failures.push('fixed wait added: ' + r + ' (wait for a condition instead: waitForFunction / waitForSelector / expect)')
for (const f of failures) console.error('FAIL: ' + f)
console.log(`wait-ratchet: now ${total} in ${Object.keys(now).length} files, ledger ${ledger.total}`)
console.log(`wait-ratchet: PASS=${proved + (failures.length ? 0 : 1)} FAIL=${failures.length}`)
if (failures.length) process.exitCode = 1
