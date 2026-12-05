'use strict'
// Fake backend pieces for the Continuo frame sections (lane w1-frame), layered over the page-live harness'
// fakeRest like timeline-deliver.cjs does. Nothing here is a made-up answer shape:
// - /suite/bridge/state|actions|ack: routes/shared/frame_1.py (state recorded, actions handed out, acks kept)
// - /system/gpu: studio.gpu-status/1 as suite_bridge.gpu_status answers it
// - /projects/script/read|title-page|import: answers built by the REAL dashboard/script modules (Python,
//   scriptViews() below), so the page shows what the backend derives (numbers, the Fountain view)
// - /projects/timeline/read + export: the SAMPLE_CUT fixture and the documented export job snapshots
const fs = require('fs')
const path = require('path')
const { spawnSync } = require('child_process')
const ROOT = path.resolve(__dirname, '..', '..')
const FIXTURE = path.join(ROOT, 'checks', 'fixtures', 'script', 'harbour.fountain')

// The read answers of POST /projects/script/read (view both) for: no script, New script (title = name), the
// imported fixture. Computed by backend/film-suite/dashboard/script exactly as routes/projects/script_1.py does.
function scriptViews(projectName) {
  const python = process.env.HERMES_PYTHON || 'python'
  const code = `
import sys, json
sys.path.insert(0, sys.argv[1])
from dashboard.script import fountain, ops, schema
def view(state):
    return {"derived": schema.derive(state, fountain.elements), "state": state, "fountain": fountain.write(state, ids=True)}
empty = schema.default_state()
created, _, _ = ops.apply(None, "title_page", {"entries": [{"key": "Title", "value": sys.argv[3]}]}, expected_revision=0, revision=1, by="artist")
imported, found = ops.import_state(fountain.parse(open(sys.argv[2], encoding="utf-8").read()), 1, "artist")
print(json.dumps({"empty": view(empty), "created": view(created), "imported": view(imported), "found": found}))
`
  const r = spawnSync(python, ['-c', code, path.join(ROOT, 'backend', 'film-suite'), FIXTURE, projectName], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error('script fixture failed: ' + (r.stderr || r.error))
  return JSON.parse(r.stdout)
}

function frameData(extra = {}) {
  const booth = JSON.parse(fs.readFileSync(path.join(ROOT, 'checks', 'fixtures', 'timeline', 'sample-cut.json'), 'utf8'))
  return { fixtureText: fs.readFileSync(FIXTURE, 'utf8'), booth: booth.state, ...extra }
}

// Runs in the page before the plugin (install's `before`); window.__fmSeed holds frameData().
function FRAME_FAKE() {
  const base = window.fakeRest
  const seed = window.__fmSeed || {}
  const F = window.__fm = { bridge: { states: [], pending: [], acks: [], window: null }, gpu: { schema: 'studio.gpu-status/1', available: true, gpus: [{ name: 'Test GPU', memory_used_mb: 2048, memory_total_mb: 8192 }], source: 'nvidia-smi', cached_seconds: 2 },
    gpuCalls: 0, script: {}, scriptCalls: [], cancels: [], imports: [], analyzeHold: null, exports: [], exportJob: null, exportHold: true, timeline: null, ...seed }
  const sleep = ms => new Promise(r => setTimeout(r, ms))
  window.fakeRest = async (url, opts = {}) => {
    const body = opts.body || {}
    // Lane p11-med item 1 (MED-053): refuse a state like routes/shared/suite_bridge.py validate_state refuses media.selected
    // (imgjob_<32 hex> | folder:<32 hex> | studio:<32 hex or uuid>); a refused state is not recorded, as the backend drops it.
    if (url === '/suite/bridge/state' && body.state && body.state.media && body.state.media.selected != null &&
        !/^(?:imgjob_[0-9a-f]{32}|folder:[0-9a-f]{32}|studio:(?:[0-9a-f]{32}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}))$/.test(String(body.state.media.selected))) {
      (F.bridge.refused = F.bridge.refused || []).push(body.state.media.selected)
      const e = new Error('400: {"error":"media.selected is invalid"}'); e.statusCode = 400; throw e
    }
    if (url === '/suite/bridge/state') { F.bridge.states.push(JSON.parse(JSON.stringify(body.state))); F.bridge.window = body.window_id; return { ok: true, schema: 'studio.suite-ui-state/1', window_id: body.window_id, revision: F.bridge.states.length } }
    if (url === '/suite/bridge/actions') return { ok: true, actions: F.bridge.pending.splice(0) }
    if (url === '/suite/bridge/ack') { F.bridge.acks.push(JSON.parse(JSON.stringify(body))); return { ok: true, schema: 'studio.suite-ui-ack/1', action_id: body.action_id } }
    if (url === '/system/gpu') { F.gpuCalls += 1; return JSON.parse(JSON.stringify(F.gpu)) }
    if (url.startsWith('/projects/script/') && F.views) {
      F.scriptCalls.push({ url, body: JSON.parse(JSON.stringify(body)) })
      const pid = body.project_ref && body.project_ref.project_id
      const cur = F.script[pid] = F.script[pid] || { revision: 0, view: F.views.empty }
      if (url === '/projects/script/read') return { exists: cur.revision > 0, revision: cur.revision, updated_at: null, label: '', by: 'artist', ...JSON.parse(JSON.stringify(cur.view)) }
      if (body.expected_revision !== cur.revision) return { error: { code: 'script_conflict', message: 'The script changed meanwhile; read it and retry.' }, revision: cur.revision }
      if (url === '/projects/script/title-page') { cur.revision += 1; cur.view = F.views.created; return { saved: true, revision: cur.revision } }
      if (url === '/projects/script/import') {
        if (body.format !== 'fountain' || body.text !== F.fixtureText) return { error: { code: 'invalid_script', message: 'not the fixture' } }
        cur.revision += 1; cur.view = F.views.imported; return { saved: true, revision: cur.revision, imported: F.views.found }
      }
    }
    if (url === '/projects/image-producer/cancel') { F.cancels.push(JSON.parse(JSON.stringify(body))); return { schema: 'studio.image-producer-operation/1', state: 'cancelled' } }
    if (url === '/projects/image-producer/import') { F.imports.push({ keys: Object.keys(body).sort(), file_name: body.file_name || null, path: body.path || null })
      // Lane p11-med item 3: refuse like routes/image/import_1.py (a path needs approved roots that contain it), and the
      // same file gives the same job (the backend keys the job by the picture's sha256 in the scope).
      if (body.path && !(body.approved_roots || []).some(r => String(body.path).startsWith(String(r).replace(/[\\/]+$/, '') + '/'))) {
        const e = new Error((body.approved_roots || []).length ? '403: {"error":{"code":"folder_not_approved","message":"That folder is not approved for this project"}}' : '422: {"error":{"code":"path_refused","message":"The file is outside the approved folders"}}')
        e.statusCode = (body.approved_roots || []).length ? 403 : 422; throw e
      }
      if (body.path) { F.importIds = F.importIds || {}; F.importIds[body.path] = F.importIds[body.path] || 'imgjob_' + 'e'.repeat(29) + String(Object.keys(F.importIds).length + 1).padStart(3, '0')
        return { state: 'published', image_producer_job_id: F.importIds[body.path], width: 64, height: 64, imported: { file_name: String(body.path).split('/').pop() } } }
      return { state: 'published', image_producer_job_id: 'imgjob_' + 'd'.repeat(31) + F.imports.length, width: 64, height: 64, imported: { file_name: body.file_name || 'beacon.png' } } }
    if (url === '/music/analyze' && F.analyzeHold) await new Promise(r => { F.analyzeRelease = r })
    if (F.timeline && url === '/projects/timeline/read') return { exists: true, revision: 4, updated_at: '2026-10-20T12:00:00Z', label: '', by: 'artist', state: F.timeline, sources: [] }
    if (F.timeline && url === '/media/feed/poster') return { error: { code: 'no', message: 'no poster' } }
    if (F.timeline && url.startsWith('/projects/timeline/export')) {
      F.exports.push({ url, body: JSON.parse(JSON.stringify(body)) })
      const J = F.exportJob
      if (url === '/projects/timeline/export') { F.exportJob = { job_id: 'tlexp_' + 'b'.repeat(32), kind: body.kind, state: 'running' }; return { schema: 'studio.timeline-export-job/1', job_id: F.exportJob.job_id, kind: body.kind, state: 'running', progress: 0.1, stage: 'write', elapsed_ms: 10 } }
      if (url === '/projects/timeline/export/status') { await sleep(300)
        if (!J) return { error: { code: 'job_unknown', message: 'Export job is unknown' } }
        if (J.state === 'cancelled') return { schema: 'studio.timeline-export-job/1', job_id: J.job_id, kind: J.kind, state: 'cancelled', progress: 0.3, stage: 'write', error: { code: 'cancelled', message: 'The export was cancelled.' } }
        if (F.exportHold) return { schema: 'studio.timeline-export-job/1', job_id: J.job_id, kind: J.kind, state: 'running', progress: 0.3, stage: 'write', elapsed_ms: 400 }
        return { schema: 'studio.timeline-export-job/1', job_id: J.job_id, kind: J.kind, state: 'done', progress: 1, stage: 'done', elapsed_ms: 900, result: { folder: 'exports/timeline/x', files: {}, media_files: 1, total_frames: 10, verification: null, warnings: [] } } }
      if (url === '/projects/timeline/export/cancel') { if (J) J.state = 'cancelled'; return { schema: 'studio.timeline-export-job/1', job_id: body.job_id, state: 'running', progress: 0.3, stage: '' } }
      if (url === '/projects/timeline/export/reveal') return { ok: true, job_id: body.job_id, shown: true }
    }
    return base(url, opts)
  }
}

const seedScript = data => 'window.__fmSeed = ' + JSON.stringify(data)

// The agent's open_page through the fake bridge, as continuo_suite_action enqueues it; resolves to the ack.
function agentOpenPage(page, want) {
  return page.evaluate(async p => {
    const B = window.__fm.bridge
    const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
    const now = Date.now() / 1000
    B.pending.push({ schema: 'studio.suite-ui-action/1', action_id: id, window_id: B.window, action: 'open_page', payload: { page: p }, created_at: now, expires_at: now + 30 })
    // the backend's push hint for a queued action (in push mode the bridge reads actions only on it)
    if (window.__emit) window.__emit('bridge.action', { surface: 'suite', window_id: B.window, action_id: id })
    for (let i = 0; i < 160; i++) { const a = B.acks.find(x => x.action_id === id); if (a) return a.ack; await new Promise(r => setTimeout(r, 50)) }
    return null
  }, want)
}

const lastBridge = page => page.evaluate(() => { const s = window.__fm && window.__fm.bridge.states; return s && s.length ? s[s.length - 1] : null })

module.exports = { FRAME_FAKE, agentOpenPage, frameData, lastBridge, scriptViews, seedScript }
