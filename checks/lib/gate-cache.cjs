'use strict'
// Gate cache for checks/run-gate.sh (lane w8-gate). A check whose key has a recorded PASS is not run again.
// key = sha256(input digest, check name); input digest = sha256 over
//   every repo path in checks/lib/gate-inputs.json (sorted relative path + bytes; ALL of checks/ is one entry,
//   so any change under checks/ re-runs every check: the key is not finer than what the checks can read),
//   the outside files listed there (content), the tools listed there (path + size + mtime),
//   the Node version + node executable (path + size + mtime).
// Cache: <cacheDir>/<key> holds the proving run (written only on rc 0); <cacheDir>/durations.json the last
// measured seconds per check, for longest-first order.
//   node checks/lib/gate-cache.cjs plan <repo> <cacheDir> <useCache 0|1> <out.tsv>   (jobs on stdin)
//   node checks/lib/gate-cache.cjs record <cacheDir> <logs>                          (reads <logs>/plan.tsv, results.txt)
//   node checks/lib/gate-cache.cjs digest <repo>
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

// HERMES_AGENT_ROOT without a value: the one lookup of tools/node-packages.cjs (LOCALAPPDATA, else the home folder).
const computed = { HERMES_AGENT_ROOT: () => require(path.join(__dirname, '..', '..', 'tools', 'node-packages.cjs')).hermesAgentRoot() }
const expand = s => s.replace(/\$\{([A-Z_]+)(?::-([^}]*))?\}/g, (_, k, d) => process.env[k] || d || (computed[k] ? computed[k]() : ''))
const SKIP = new Set(['__pycache__', '.pytest_cache', 'node_modules'])
function walk(abs, rel, out) {
  let st
  try { st = fs.statSync(abs) } catch { out.push([rel, null]); return }
  if (st.isDirectory()) {
    for (const name of fs.readdirSync(abs).sort()) if (!SKIP.has(name) && !name.endsWith('.pyc')) walk(path.join(abs, name), rel + '/' + name, out)
  } else out.push([rel, abs])
}
function statLine(file) {
  if (!file) return 'none'
  try { const st = fs.statSync(file); return `${path.resolve(file)} ${st.size} ${st.mtimeMs}` } catch { return `${file} missing` }
}
function inputs(repo) {
  return JSON.parse(fs.readFileSync(path.join(repo, 'checks/lib/gate-inputs.json'), 'utf8'))
}
function digest(repo) {
  const spec = inputs(repo)
  const h = crypto.createHash('sha256')
  const files = []
  for (const p of spec.repo || []) walk(path.join(repo, p), p, files)
  for (const p of spec.files || []) { const f = expand(p); if (f) walk(f, f, files) }
  for (const [rel, abs] of files) {
    h.update(rel + '\0')
    h.update(abs ? fs.readFileSync(abs) : 'missing')
    h.update('\0')
  }
  for (const t of spec.tools || []) h.update('tool ' + statLine(expand(t)) + '\0')
  h.update(`node ${process.version} ${statLine(process.execPath)}\0`)
  return { digest: h.digest('hex'), files: files.length }
}
const nameOf = job => job.startsWith('page-live:') ? 'page-live-' + job.slice('page-live:'.length) : path.basename(job).replace(/\.cjs$/, '')
const readJson = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return fallback } }

function plan(repo, cacheDir, useCache, outFile) {
  const jobs = fs.readFileSync(0, 'utf8').split(/\r?\n/).map(s => s.trim()).filter(Boolean)
  const { digest: d, files } = digest(repo)
  fs.mkdirSync(cacheDir, { recursive: true })
  const durations = readJson(path.join(cacheDir, 'durations.json'), {})
  const rows = jobs.map((job, i) => {
    const name = nameOf(job)
    const key = crypto.createHash('sha256').update(d + '\0' + name).digest('hex')
    const entry = useCache ? readJson(path.join(cacheDir, key), null) : null
    return { job, name, key, i, cached: entry && entry.rc === 0 ? entry : null, secs: Number.isFinite(durations[name]) ? durations[name] : null }
  })
  // Longest first by the last recorded duration; a check without one keeps the current order, ahead of the
  // measured ones (it may be long).
  const run = rows.filter(r => !r.cached).sort((a, b) => (a.secs === null) !== (b.secs === null) ? (a.secs === null ? -1 : 1) : a.secs === null ? a.i - b.i : b.secs - a.secs || a.i - b.i)
  const lines = [...run.map(r => ['RUN', r.job, r.name, r.key, '-']), ...rows.filter(r => r.cached).map(r => ['CACHED', r.job, r.name, r.key, r.cached.run])]
  fs.writeFileSync(outFile, lines.map(l => l.join('\t')).join('\n') + '\n')
  console.log(`gate-cache: digest ${d.slice(0, 16)} over ${files} files; ${run.length} to run, ${rows.length - run.length} cached`)
}
function record(cacheDir, logs) {
  const planned = fs.readFileSync(path.join(logs, 'plan.tsv'), 'utf8').split('\n').filter(Boolean).map(l => l.split('\t'))
  const keys = Object.fromEntries(planned.filter(p => p[0] === 'RUN').map(p => [p[2], p[3]]))
  const results = fs.existsSync(path.join(logs, 'results.txt')) ? fs.readFileSync(path.join(logs, 'results.txt'), 'utf8').split('\n').filter(Boolean).map(l => l.trim().split(/\s+/)) : []
  const durFile = path.join(cacheDir, 'durations.json')
  const durations = readJson(durFile, {})
  let written = 0
  for (const [rc, secs, name] of results) {
    if (!keys[name]) continue
    durations[name] = Number(secs)
    // Only a PASS is cached; a FAIL leaves no entry (and removes none: a FAIL key never had one).
    if (rc === '0') { fs.writeFileSync(path.join(cacheDir, keys[name]), JSON.stringify({ rc: 0, name, secs: Number(secs), run: logs, at: new Date().toISOString() }) + '\n'); written++ }
  }
  fs.writeFileSync(durFile, JSON.stringify(durations, null, 1) + '\n')
  console.log(`gate-cache: ${written} PASS recorded`)
}

if (require.main === module) {
  const [cmd, ...a] = process.argv.slice(2)
  if (cmd === 'plan') plan(path.resolve(a[0]), a[1], a[2] === '1', a[3])
  else if (cmd === 'record') record(a[0], a[1])
  else if (cmd === 'digest') console.log(JSON.stringify(digest(path.resolve(a[0] || '.'))))
  else { console.error('usage: gate-cache.cjs plan|record|digest ...'); process.exit(2) }
}
module.exports = { digest, nameOf, inputs, expand }
