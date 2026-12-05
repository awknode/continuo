'use strict'
// Unit check of the Media count model (lane w36-media, GEM-232 "All media 19" vs "All 10", 8 + 10 != 19): every number
// the column and the library print comes from mediaCounts() (desktop/film-suite/src/media/column/media-counts.js).
//   node checks/media-counts.cjs [plugin.js] [older media-counts.js]   (red-before: pass a file that lacks the model)
const path = require('path')
const fs = require('fs')
const SRC = path.join(__dirname, '..', 'desktop', 'film-suite', 'src', 'media', 'column', 'media-counts.js')
let pass = 0, fail = 0
const step = (ok, what) => { ok ? pass++ : fail++; console.log(`${ok ? 'ok' : 'FAIL'}: ${what}`) }
const file = process.argv[3] ? path.resolve(process.argv[3]) : SRC
let mediaCounts = null
try {
  const text = fs.readFileSync(file, 'utf8').replace(/^export \{[^}]*\};?\s*$/m, '')
  const mod = { exports: {} }
  new Function('module', text + '\nmodule.exports = { mediaCounts: typeof mediaCounts === "function" ? mediaCounts : null }')(mod)
  mediaCounts = mod.exports.mediaCounts
} catch (e) { console.log('cannot load the count model: ' + String(e.message || e).slice(0, 160)) }
step(typeof mediaCounts === 'function', `one count model exists (${path.basename(file)})`)
if (typeof mediaCounts === 'function') {
  // Sample film 10: 6 imported pictures, 2 takes, 1 sound take + 10 folder files; the cut uses 6 clips, the pad, a take.
  const R = [...[1, 2, 3, 4, 5, 6].map(n => ({ id: 'p' + n, kind: 'image', targetId: 'filmsuite-import-v1' })), { id: 't1', kind: 'video' }, { id: 't2', kind: 'video' }, { id: 's1', kind: 'audio' }]
  const F = [...[1, 2, 3, 4, 5, 6].map(n => ({ id: 'c' + n, kind: 'video', source: 'file' })), { id: 'pad', kind: 'audio', source: 'file' }, { id: 'long', kind: 'video', source: 'file' }, { id: 'dlv', kind: 'video', source: 'file' }, { id: 'pic', kind: 'image', source: 'file' }]
  const cut = new Set(['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'pad', 't1'])
  const base = { items: [...R, ...F], inCut: i => cut.has(i.id) }
  const c = mediaCounts(base)
  step(c.bins.all === 19 && c.total === 19 && c.shown === 19, `All media counts results + folder files once: ${c.bins.all} (want 19)`)
  step(c.bins.cut === 8 && c.bins.uncut === 11 && c.bins.cut + c.bins.uncut === c.bins.all, `In the cut + Not in the cut = All media (${c.bins.cut} + ${c.bins.uncut} = ${c.bins.all})`)
  step(c.types.image + c.types.video + c.types.audio === c.bins.all && c.types.video === 10 && c.types.image === 7 && c.types.audio === 2, `the type counts add up to their bin ${JSON.stringify(c.types)}`)
  step(c.bins.imported === 6 && c.bins.kept === 0 && c.bins.rejected === 0, `Imported / Kept / Rejected ${JSON.stringify([c.bins.imported, c.bins.kept, c.bins.rejected])}`)
  const v = mediaCounts({ ...base, types: ['video'] })
  step(v.total === 19 && v.shown === 10, `a type filter changes what is shown, never the bin's number (${v.shown} of ${v.total})`)
  const k = mediaCounts({ ...base, items: [...base.items.slice(0, 18), { id: 'pic', kind: 'image', source: 'file', kept: true }, { id: 'r1', kind: 'image', rejected: true }], bin: 'kept' })
  step(k.bins.kept === 1 && k.bins.rejected === 1 && k.bins.all === 19 && k.total === 1, `a rejected item counts only in Rejected; Kept is a subset (${JSON.stringify(k.bins)})`)
  const j = mediaCounts({ ...base, jobs: [{ kind: 'video', state: 'running' }, { kind: 'image', state: 'queued' }, { kind: 'video', state: 'failed' }], bin: 'running' })
  step(j.bins.running === 2 && j.bins.failed === 1 && j.bins.all === 19 && j.total === 2, `work in flight counts in Running / Failed, never in All media (${JSON.stringify([j.bins.running, j.bins.failed, j.bins.all])})`)
  // The feed holds one page (more results than one read): results from the backend's exact bin_counts, files added.
  const s = mediaCounts({ items: [...R.slice(0, 3), ...F], inCut: i => cut.has(i.id), server: { all: 9, kept: 0, imported: 6, rejected: 0 }, complete: false })
  step(s.bins.all === 19 && s.bins.imported === 6 && s.bins.cut + s.bins.uncut === s.bins.all, `with one page loaded the backend's result counts + the files still give All media 19 and the cut split adds up (${JSON.stringify(s.bins)})`)
  const w = mediaCounts({ ...base, jobs: [{ kind: 'video', state: 'running' }], server: { all: 9, kept: 0, imported: 6, rejected: 0, running: 2, failed: 7 } })
  step(w.bins.running === 2 && w.bins.failed === 7, `the backend's job-window counts win over the client's jobs list (${w.bins.running} running, ${w.bins.failed} failed)`)
  const e = mediaCounts({ items: [] })
  step(e.bins.all === 0 && e.bins.uncut === 0 && e.total === 0, 'an empty project counts 0 everywhere')
}
console.log(`media-counts: ${pass + fail} checks, ${fail ? fail + ' FAILED' : 'all passed'}`)
process.exit(fail ? 1 : 0)
