'use strict'
// Self-test of the gate cache inputs (lane w8-gate): every backend/ or tests/ file a check reads must be covered
// by a "repo" entry of checks/lib/gate-inputs.json, or the gate cache would answer CACHED after that file
// changed. Static scan of every file under checks/, comments stripped (a comment that names a test file is a
// cross-reference, not a read), for
//   'backend/film-suite/...' path strings, path.join(..., 'backend', 'film-suite', ...) joins,
//   Python  from dashboard.x.y import a, b  /  import dashboard.x  (resolved against backend/film-suite),
//   Python  Path(...) / "dashboard" / "x" / "y.py"  joins, 'tests/backend/...' strings and tests.backend.x imports.
// The bare package roots backend/film-suite and backend/film-suite/dashboard are import roots (sys.path), not reads.
//   node checks/gate-inputs.cjs [plugin.js]
const fs = require('fs')
const path = require('path')
const ROOT = path.resolve(__dirname, '..')
const SELF = path.relative(ROOT, __filename).replaceAll('\\', '/')
const ROOTS = new Set(['backend/film-suite', 'backend/film-suite/dashboard', 'tests', 'tests/backend'])

function reads(text) {
  const out = new Set()
  const add = p => { p = p.replace(/\/+$/, '').replace(/\/?\$\{.*$/, ''); if (p && !ROOTS.has(p)) out.add(p) }
  for (const m of text.matchAll(/(?:backend\/film-suite|tests\/backend)(?:\/[A-Za-z0-9_.${}-]+)*/g)) add(m[0])
  for (const m of text.matchAll(/['"`](backend|tests)['"`]((?:\s*,\s*['"`][A-Za-z0-9_.-]+['"`])+)/g)) {
    add([m[1], ...[...m[2].matchAll(/['"`]([A-Za-z0-9_.-]+)['"`]/g)].map(x => x[1])].join('/'))
  }
  for (const m of text.matchAll(/["']dashboard["']((?:\s*\/\s*["'][A-Za-z0-9_.-]+["'])+)/g)) {
    add(['backend/film-suite/dashboard', ...[...m[1].matchAll(/["']([A-Za-z0-9_.-]+)["']/g)].map(x => x[1])].join('/'))
  }
  for (const m of text.matchAll(/\bfrom\s+((?:dashboard|tests\.backend)(?:\.[A-Za-z0-9_]+)*)\s+import\s+([A-Za-z0-9_, ]+)/g)) {
    const base = m[1].startsWith('dashboard') ? 'backend/film-suite/' + m[1].replaceAll('.', '/') : m[1].replaceAll('.', '/')
    if (ROOTS.has(base)) for (const n of m[2].split(',').map(s => s.trim()).filter(Boolean)) add(base + '/' + n)
    else add(base)
  }
  for (const m of text.matchAll(/\bimport\s+(dashboard(?:\.[A-Za-z0-9_]+)+)/g)) add('backend/film-suite/' + m[1].replaceAll('.', '/'))
  return [...out]
}
// Comments out: JS // (not after ':' as in a URL) and /* */, Python # (line start or after whitespace), JSON "note".
// A note: '...' field (a recorder's description of a fixture) is prose as well.
function code(text, file) {
  text = text.replace(/(["']?)note\1\s*:\s*(["'])(?:(?!\2)[^\\]|\\.)*\2/g, '')
  if (file.endsWith('.json')) return text
  if (file.endsWith('.py') || file.endsWith('.sh')) return text.replace(/(^|\s)#.*$/gm, '$1')
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\'"`])\/\/.*$/gm, '$1')
}
const covered = (p, list) => list.some(e => p === e || p.startsWith(e + '/') || p.replace(/\.py$/, '') === e.replace(/\.py$/, '') || e.startsWith(p + '.'))

const failures = []
let proved = 0
// Probes: each text must yield exactly these reads.
const probes = [
  ["path string", "fs.readFileSync(path.join(ROOT, 'backend/film-suite/dashboard/x.json'))", ['backend/film-suite/dashboard/x.json']],
  ['join segments', "path.join(ROOT, 'backend', 'film-suite', 'dashboard', 'y.py')", ['backend/film-suite/dashboard/y.py']],
  ['package root only', "path.join(ROOT, 'backend', 'film-suite')", []],
  ['python import', "'from dashboard.script import fountain, ops'", ['backend/film-suite/dashboard/script']],
  ['python package import', "'from dashboard.generation import h3_media as m'", ['backend/film-suite/dashboard/generation']],
  ['js comment', "// see tests/backend/test_x.py\nconst a = 1 /* backend/film-suite/b.py */", []],
  ['url is not a comment', "const u = 'https://x.test/'; path.join(ROOT, 'backend/film-suite/c.json')", ['backend/film-suite/c.json']],
  ['note field', "fs.writeFileSync(F, JSON.stringify({ note: 'run by tests/backend/test_z.py.', a }))", []],
  ['python comment', "x = 1  # tests/backend/test_y.py", []],
  ['python path join', 'Path(sys.argv[1]) / "dashboard" / "routes" / "z.py"', ['backend/film-suite/dashboard/routes/z.py']],
  ['tests import', 'from tests.backend.fixtures.timeline_export import support', ['tests/backend/fixtures/timeline_export']],
  ['template', '`backend/film-suite/dashboard/generation/${file}`', ['backend/film-suite/dashboard/generation']],
  ['unrelated', "path.join(ROOT, 'desktop/film-suite/src')", []]
]
for (const [name, text, want] of probes) {
  const got = reads(code(text, /python/.test(name) ? 'probe.py' : 'probe.cjs')).sort()
  if (JSON.stringify(got) !== JSON.stringify([...want].sort())) failures.push(`probe ${name}: read ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)
  else proved++
}

const list = JSON.parse(fs.readFileSync(path.join(ROOT, 'checks/lib/gate-inputs.json'), 'utf8')).repo || []
const files = []
const walk = dir => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const f = path.join(dir, e.name); if (e.isDirectory()) { if (e.name !== '__pycache__') walk(f) } else if (/\.(cjs|js|mjs|py|sh|json)$/.test(e.name)) files.push(f) } }
walk(path.join(ROOT, 'checks'))
let scanned = 0
for (const file of files.sort()) {
  const rel = path.relative(ROOT, file).replaceAll('\\', '/')
  if (rel === SELF || rel === 'checks/lib/gate-inputs.json') continue
  scanned++
  for (const p of reads(code(fs.readFileSync(file, 'utf8'), file))) if (!covered(p, list)) failures.push(`${rel} reads ${p}, which checks/lib/gate-inputs.json does not list: add it (or the gate cache misses its changes)`)
}
if (!failures.length) proved++
for (const f of failures) console.error('FAIL: ' + f)
console.log(`gate-inputs: ${scanned} files scanned, ${list.length} listed inputs`)
console.log(`gate-inputs: PASS=${proved} FAIL=${failures.length}`)
if (failures.length) process.exitCode = 1
module.exports = { reads }
