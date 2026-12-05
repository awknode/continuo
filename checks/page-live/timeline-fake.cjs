'use strict'
// Timeline page-live helpers shared by the Tl and TlEdit sections: the REAL edit algebra in the
// page. The ops twin (desktop/film-suite/src/timeline/ops/timeline-ops.js) is bundled with esbuild
// exactly as checks/timeline-ops.cjs does and injected before the plugin (install `before`), and
// window.__tlApply answers /projects/timeline/apply like routes/projects/timeline_1.py does:
// expected_revision (timeline_conflict), dry_run, by (default hermes), the label rule
// ("Hermes: <editor's phrases>", timeline-words.js labelFor), atomic batches (an error carries code + op_index), and the summary
// (created/removed/changed/placed_refs) instead of the document. Without this the fake answered
// "not faked" and every edit test passed vacuously (fs-tl2: 32 gestures, 0 writes).
const path = require('path')

let cached = null
function opsBundle(NM, ROOT) {
  if (cached) return cached
  const esbuild = require(path.join(NM, 'esbuild'))
  const built = esbuild.buildSync({ entryPoints: [path.join(ROOT, 'desktop/film-suite/src/timeline/ops/timeline-ops.js')], bundle: true, write: false, format: 'iife', globalName: '__tlOpsModule', platform: 'browser', logLevel: 'error' })
  cached = built.outputFiles[0].text + `
;window.__tlOps = __tlOpsModule
window.__tlApply = (T, body) => {
  const O = window.__tlOps
  if (!Number.isInteger(body.expected_revision) || !Array.isArray(body.ops) || !body.ops.length) return { error: { code: 'invalid_op', message: 'expected_revision and ops are required', retryable: false, next: '' } }
  if (T.bumpBeforeApply) { T.bumpBeforeApply = false; T.kept = T.kept || {}; T.kept[T.revision] = T.state; T.revision += 1; T.by = 'hermes'; T.label = 'Hermes: Trim' }
  if (body.expected_revision !== T.revision) return { error: { code: 'timeline_conflict', message: 'the timeline is at revision ' + T.revision, retryable: true, next: 'The timeline was not changed.' } }
  let out
  // routes/projects/timeline_1.py _timeline_enrich: a take op without media_info gets the resolver's facts.
  const ops = body.ops.map(o => {
    const op = JSON.parse(JSON.stringify(o))
    const target = ['append', 'insert', 'overwrite'].includes(op.op) ? op.clip : op.op === 'place_with_parent' ? op.take : op.op === 'swap_take' ? op : null
    if (target && typeof target === 'object' && !('media_info' in target)) {
      const ref = op.op === 'swap_take' ? target.ref : (target.source || {}).ref
      const fact = (T.resolve || {})[ref]
      if (fact) { target.media_info = fact.media_info; if (fact.source_rate && !('source_rate' in target)) target.source_rate = fact.source_rate; if (op.op === 'swap_take' && !('kind' in target)) target.kind = 'take' }
    }
    return op
  })
  try { out = O.applyOps(T.state, ops) } catch (e) { return { error: { code: e.code || 'invalid_op', message: String(e.message || e), op_index: e.opIndex === undefined ? null : e.opIndex, retryable: false, next: '' } } }
  const by = body.by === 'artist' ? 'artist' : 'hermes'
  // Lane w39-words: the route's rule (words.label_for): the editor's phrases, three and "+N", whole.
  const label = body.label || O.labelFor(body.ops, by)
  const summary = O.summarize(T.state, out.state)
  ;(T.applied = T.applied || []).push({ ops: JSON.parse(JSON.stringify(body.ops)), by, label, dry: Boolean(body.dry_run), expected: body.expected_revision })
  if (body.dry_run) return { dry_run: true, revision: T.revision, label, results: out.results, ...summary }
  T.kept = T.kept || {}; T.kept[T.revision] = T.state
  T.revision += 1; T.state = out.state; T.by = by; T.label = label
  return { dry_run: false, revision: T.revision, label, results: out.results, ...summary }
}
true`
  return cached
}

module.exports = { opsBundle }
