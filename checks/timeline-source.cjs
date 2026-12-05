'use strict'
// Timeline source adapter (fs-int wiring): the view reads the real routes' answers.
// read (resolve) -> sources with stream_url, which the preview plays as is; Undo is
// revisions {revision} then write {expected_revision, state, by: 'artist'} (the two
// routes the agent uses too); a clip without a backend stream_url is not played from
// a renderer-side file list (the backend checked project, state and file).
// Usage: node checks/timeline-source.cjs <plugin.js> (the plugin path selects the tree).
const assert = require('assert')
const path = require('path')
const fs = require('fs')

const plugin = path.resolve(process.argv[2] || 'desktop/film-suite/plugin.js')
const src = path.join(path.dirname(plugin), 'src', 'timeline', 'view', 'timeline-source.js')
const model = path.join(path.dirname(plugin), 'src', 'timeline', 'view', 'timeline-model.js')
let pass = 0, fail = 0
const check = async (name, fn) => { try { await fn(); pass++; console.log('ok: ' + name) } catch (e) { fail++; console.log('FAIL: ' + name + ' :: ' + (e && e.message)) } }

const calls = []
let answers = {}
const load = file => {
  const esbuild = require(path.join(require('../tools/node-packages.cjs').checkModules(), 'esbuild'))
  const stub = new Proxy({}, { get: (_t, k) => (k === '__esModule' ? false : k === 'rest' ? (url, opts) => { calls.push({ url, body: opts && opts.body }); return Promise.resolve(answers[url]) } : () => null) })
  // The REST door (shared/api/runtime.js) stays external and is answered by the stub.
  // Bundled renderer libraries (the Script editor's @codemirror/*) resolve from Hermes' node_modules, as in tools/build.cjs.
  const code = esbuild.buildSync({ entryPoints: [file], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent',
    nodePaths: [require('../tools/node-packages.cjs').checkModules()],
    external: ['@hermes/plugin-sdk', 'react', 'react/jsx-runtime', 'react-dom', '*/shared/api/runtime.js'] }).outputFiles[0].text
  const mod = { exports: {} }; new Function('module', 'exports', 'require', code)(mod, mod.exports, id => (id === '@hermes/plugin-sdk' || id.startsWith('react') || /shared\/api\/runtime\.js$/.test(id) ? stub : require(id))); return mod.exports
}

const PID = 'prj_' + '7'.repeat(32)
const TAKE = 'studio:' + 'a'.repeat(8) + '-aaaa-4aaa-8aaa-' + 'a'.repeat(12), HELD = 'studio:' + 'b'.repeat(8) + '-bbbb-4bbb-8bbb-' + 'b'.repeat(12), SHA = 'c'.repeat(64)
const URL_A = 'hermes-media://stream/' + encodeURIComponent('C:\\Users\\artist\\renders\\take a.mp4')
const URL_M = 'hermes-media://stream/' + encodeURIComponent('C:\\Users\\artist\\AppData\\Local\\hermes\\film-suite\\analysis\\' + SHA + '.wav')
const clip = (id, ref) => ({ id, type: 'clip', duration_frames: 24, source: { kind: 'take', ref }, source_in_frame: 0, source_rate: { num: 24, den: 1 }, media_info: { frames: 100, width: 640, height: 352, has_audio: true }, audio: 'off', enabled: true, label: '', note: '', anchors: { in: null, out: null } })
const STATE = { active: 'tl_1', slots: [], timelines: [{ id: 'tl_1', name: 'Cut 1', rate: { num: 24, den: 1 }, format: { width: 640, height: 352, fit: 'fit' }, start_tc_frame: 86400, transitions: [], markers: [],
  tracks: [{ id: 'V1', kind: 'video', role: 'storyline', enabled: true, locked: false, items: [clip('c1', TAKE), clip('c2', HELD)] }, { id: 'M1', kind: 'music', enabled: true, locked: false, music: { track_sha256: SHA, map_id: 'd'.repeat(64), record_start_frame: 0, source_in_frame: 0, duration_frames: 48, gain_db: 0 } }] }] }
// Exactly the keys routes/projects/timeline_1.py answers (tests/backend/test_timeline_wiring.py pins them).
const READ = { exists: true, revision: 3, updated_at: '2026-10-19T12:00:00Z', label: 'Hermes: append', by: 'hermes', state: STATE, sources: [
  { ref: TAKE, kind: 'take', status: 'online', reason: null, media_info: { frames: 100, width: 640, height: 352, has_audio: true }, source_rate: { num: 24, den: 1 }, stream_url: URL_A },
  { ref: HELD, kind: 'take', status: 'offline', reason: 'not_found', media_info: null, source_rate: null },
  { ref: SHA, kind: 'music', status: 'online', reason: null, media_info: null, source_rate: null, stream_url: URL_M }] }

;(async () => {
  let S = null, M = null
  await check('the adapter and the view model load', () => { S = load(src); M = load(model); assert.strictEqual(typeof S.readTimeline, 'function'); assert.strictEqual(typeof M.buildTimelineModel, 'function') })
  if (!S || !M) return
  await check('the adapter does not consult the Shoot workbench file list (the backend resolves sources)', () => {
    const text = fs.readFileSync(src, 'utf8')
    assert.ok(!/normalize-media-item|localClipPath|savedPath/.test(text), 'timeline-source.js still imports a renderer-side path fallback')
  })
  await check('read asks /projects/timeline/read with resolve=true and keeps the real answer (no ok key)', async () => {
    answers = { '/projects/timeline/read': READ }; calls.length = 0
    const doc = await S.readTimeline({ project_id: PID, name: 'x' })
    assert.deepStrictEqual(calls.map(c => c.url), ['/projects/timeline/read'])
    assert.strictEqual(calls[0].body.resolve, true); assert.strictEqual(calls[0].body.project_ref.project_id, PID)
    assert.strictEqual(doc.revision, 3); assert.strictEqual(doc.by, 'hermes'); assert.strictEqual(doc.sources.length, 3)
  })
  await check('online takes play the backend stream_url; offline takes play nothing; the song gets its stream_url', async () => {
    const doc = S.normalizeRead(READ)
    const m = M.buildTimelineModel(doc.state, doc.sources)
    const clips = m.tracks[0].items
    assert.strictEqual(S.clipStreamUrl(clips[0]), URL_A)
    assert.strictEqual(clips[1].offline, true); assert.strictEqual(S.clipStreamUrl(clips[1]), '')
    assert.strictEqual(m.music.streamUrl, URL_M)
  })
  await check('a take without a stream_url (picture-less answer) is not played from elsewhere', () => {
    const doc = S.normalizeRead({ ...READ, sources: READ.sources.map(s => (s.ref === TAKE ? { ...s, stream_url: undefined } : s)) })
    const c = M.buildTimelineModel(doc.state, doc.sources).tracks[0].items[0]
    assert.strictEqual(S.clipStreamUrl(c), '')
  })
  await check('Undo = revisions {revision} then write {expected_revision, kept state, by artist}', async () => {
    answers = { '/projects/timeline/revisions': { exists: true, revision: 2, updated_at: 'x', label: '', by: 'artist', state: STATE }, '/projects/timeline/write': { revision: 4, updated_at: 'y', created: [], removed: [], changed: [] } }
    calls.length = 0
    const rev = await S.restoreTimelineRevision({ project_id: PID, name: 'x' }, { revision: 2, expectedRevision: 3, label: 'Undo Hermes: append' })
    assert.strictEqual(rev, 4)
    assert.deepStrictEqual(calls.map(c => c.url), ['/projects/timeline/revisions', '/projects/timeline/write'])
    assert.strictEqual(calls[0].body.revision, 2)
    assert.deepStrictEqual({ e: calls[1].body.expected_revision, by: calls[1].body.by, label: calls[1].body.label, same: JSON.stringify(calls[1].body.state) === JSON.stringify(STATE) }, { e: 3, by: 'artist', label: 'Undo Hermes: append', same: true })
  })
  await check('a refused write surfaces the route error message', async () => {
    answers = { '/projects/timeline/revisions': { exists: true, revision: 2, state: STATE }, '/projects/timeline/write': { error: { code: 'timeline_conflict', message: 'the timeline is at revision 5', retryable: true, next: 'Read again.' } } }
    await assert.rejects(() => S.restoreTimelineRevision({ project_id: PID, name: 'x' }, { revision: 2, expectedRevision: 3, label: 'u' }), /revision 5/)
  })
})().then(() => { console.log(`timeline-source: ${pass} ok, ${fail} FAIL`); process.exit(fail ? 1 : 0) })
