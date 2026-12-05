'use strict'
// Lane w32-rel, R1 / CUT-186 (independent technical review): a queued Cut edit never pairs a
// revision with a document from another revision. A write the route completes itself (Add sound via
// /projects/timeline/audio/add = external(), a take placed with remote facts = commit(..., {remote}))
// answers a revision but no document; the next queued edit must work on THAT revision's document,
// not on the one before it, or a whole-state save (track lock / hide) erases the remote addition.
// The REAL hook (src/timeline/view/timeline-edit-session.js) runs in headless Chromium with a
// stateful fake store (revisions kept, expected_revision checked like the CAS of the real store).
//   node checks/rel-cut-stale.cjs [<plugin.js>]   (the plugin path selects the tree; default this tree)
const assert = require('assert')
const fs = require('fs')
const os = require('os')
const path = require('path')

const NM = require('../tools/node-packages.cjs').checkModules()
const plugin = path.resolve(process.argv[2] || path.join(__dirname, '../desktop/film-suite/plugin.js'))
const SRC = path.join(path.dirname(plugin), 'src')
const esbuild = require(path.join(NM, 'esbuild'))
const { chromium } = require(path.join(NM, 'playwright'))

let pass = 0, fail = 0
const check = async (name, fn) => { try { await fn(); pass++; console.log('ok: ' + name) } catch (e) { fail++; console.log('FAIL: ' + name + ' :: ' + (e && e.message)) } }

async function bundle() {
  const work = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'w32-rel-cut-'))
  try {
    const stub = path.join(work, 'runtime-stub.js')
    fs.writeFileSync(stub, 'export const rest = (...args) => window.__rest(...args)\nexport const store = null, os = null, contribute = () => () => {}, runAppAction = () => false, canRunAppAction = () => false, canRevealPath = () => false, revealPath = () => Promise.resolve(false)\nexport default {}\n')
    const sdk = path.join(work, 'sdk.js')
    fs.writeFileSync(sdk, require('./lib/sdk.cjs'))
    const session = path.join(SRC, 'timeline/view/timeline-edit-session.js').replace(/\\/g, '/')
    const ops = path.join(SRC, 'timeline/ops/timeline-ops.js').replace(/\\/g, '/')
    const entry = `import React from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { useTimelineEditSession } from '${session}'
import { defaultState } from '${ops}'
// A stateful fake store: every revision is kept; a write on another revision is refused (CAS).
const first = defaultState()
const server = window.__server = { revision: 1, kept: { 1: structuredClone(first) }, calls: [], hold: false, held: [] }
const commitState = state => { server.revision += 1; server.kept[server.revision] = structuredClone(state); return server.revision }
const conflict = () => ({ error: { code: 'timeline_conflict', message: 'changed meanwhile' } })
// What the remote routes add: a marker the page did not compute (the route completes it).
window.__remoteAdd = label => { const s = structuredClone(server.kept[server.revision]); s.timelines[0].markers.push({ id: 'm_' + label, frame: 0, label, color: 'blue', note: '' }); return commitState(s) }
window.__rest = async (url, opts) => {
  const body = opts && opts.body ? structuredClone(opts.body) : {}
  server.calls.push({ url, expected_revision: body.expected_revision, label: body.label || '' })
  if (url === '/projects/timeline/read') return { exists: true, revision: server.revision, label: '', by: 'artist', state: structuredClone(server.kept[server.revision]) }
  if (url === '/projects/timeline/revisions') return server.kept[body.revision] ? { exists: true, revision: body.revision, label: '', by: 'artist', state: structuredClone(server.kept[body.revision]) } : { error: { code: 'revision_unknown', message: 'gone' } }
  if (body.expected_revision !== server.revision) return conflict()
  if (url === '/projects/timeline/write') return { revision: commitState(body.state) }
  // apply with by artist: the fake route completes the remote op itself (adds what the resolver adds).
  if (url === '/projects/timeline/apply') return { revision: window.__remoteAdd('placed take'), label: body.label, results: [] }
  return { error: { code: 'failed', message: 'unknown route ' + url } }
}
const root = createRoot(document.getElementById('root'))
function App({ doc }) { window.__session = useTimelineEditSession({ project_id: 'prj_' + 'a'.repeat(32) }, doc, () => {}); return null }
flushSync(() => root.render(React.createElement(App, { doc: { exists: true, revision: 1, state: structuredClone(first), label: 'baseline', by: 'artist' } })))
// Track lock: a whole-document save (no verb), exactly as the Cut's lock button writes it.
window.__lock = () => window.__session.writeState(s => { const n = structuredClone(s); n.timelines[0].tracks[0].locked = true; return n }, 'Lock V1')
window.__markers = rev => server.kept[rev === undefined ? server.revision : rev].timelines[0].markers.map(m => m.label)
window.__locked = rev => Boolean(server.kept[rev === undefined ? server.revision : rev].timelines[0].tracks[0].locked)
window.ready = true
`
    const built = await esbuild.build({ stdin: { contents: entry, resolveDir: path.join(SRC, '..') }, bundle: true, write: false, platform: 'browser', format: 'iife', nodePaths: [NM], logLevel: 'silent', alias: { '@hermes/plugin-sdk': sdk },
      define: { 'process.env.NODE_ENV': '"production"' },
      plugins: [{ name: 'fake-rest', setup(b) { b.onResolve({ filter: /runtime\.js$/ }, a => (a.path.includes('shared/api/runtime.js') ? { path: stub } : null)) } }] })
    return built.outputFiles[0].text
  } finally { fs.rmSync(work, { recursive: true, force: true }) }
}

;(async () => {
  const code = await bundle()
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_EXE || undefined })
  const fresh = async () => {
    const page = await browser.newPage()
    page.setDefaultTimeout(8000)
    const errors = []
    page.on('pageerror', e => errors.push(String(e)))
    await page.route('**/*', r => r.abort())
    await page.setContent('<div id="root"></div>')
    await page.addScriptTag({ content: code })
    await page.waitForFunction(() => window.ready)
    return { page, errors }
  }
  try {
    await check('CUT-186 external then writeState: Add sound (remote route) then a queued track lock keeps the added sound; undo keeps it too', async () => {
      const { page, errors } = await fresh()
      const out = await page.evaluate(async () => {
        const a = window.__session.external(async revision => ({ revision: revision === window.__server.revision ? window.__remoteAdd('added sound') : -1 }), 'Add sound')
        const b = window.__lock()
        const answers = await Promise.all([a, b])
        return { answers, revision: window.__server.revision, markers: window.__markers(), locked: window.__locked() }
      })
      assert.deepEqual(out.answers.map(x => x.revision), [2, 3], 'both writes landed: ' + JSON.stringify(out.answers))
      assert.deepEqual(out.markers, ['added sound'], 'the lock save (revision 3) keeps the remote addition: ' + JSON.stringify(out))
      assert.equal(out.locked, true, 'the lock itself landed')
      const undone = await page.evaluate(async () => { const u = await window.__session.undo(); return { u, markers: window.__markers(), locked: window.__locked() } })
      assert.ok(undone.u.revision === 4, 'undo wrote a new revision: ' + JSON.stringify(undone))
      assert.deepEqual([undone.markers, undone.locked], [['added sound'], false], 'undo takes the lock back and keeps the added sound: ' + JSON.stringify(undone))
      assert.deepEqual(errors, [])
      await page.close()
    })
    await check('CUT-186 remote commit then writeState: a take placed with route-completed facts, then a queued lock keeps the placed take; undo keeps it', async () => {
      const { page, errors } = await fresh()
      const out = await page.evaluate(async () => {
        const a = window.__session.commit([{ op: 'append', track: 'V1', source: { kind: 'take', ref: 'x' } }], 'Place take', { remote: true })
        const b = window.__lock()
        const answers = await Promise.all([a, b])
        return { answers, markers: window.__markers(), locked: window.__locked() }
      })
      assert.equal(out.answers[0], 2, 'the remote commit landed: ' + JSON.stringify(out.answers))
      assert.equal(out.answers[1].revision, 3, 'the lock landed: ' + JSON.stringify(out.answers))
      assert.deepEqual([out.markers, out.locked], [['placed take'], true], 'the lock save keeps what the route added: ' + JSON.stringify(out))
      const undone = await page.evaluate(async () => { await window.__session.undo(); return { markers: window.__markers(), locked: window.__locked() } })
      assert.deepEqual([undone.markers, undone.locked], [['placed take'], false], 'undo takes the lock back only: ' + JSON.stringify(undone))
      assert.deepEqual(errors, [])
      await page.close()
    })
    await check('CUT-186 refused re-read: when the cut cannot be re-read after a remote write, the next save is not sent and the artist is told why', async () => {
      const { page, errors } = await fresh()
      const out = await page.evaluate(async () => {
        const a = window.__session.external(async () => ({ revision: window.__remoteAdd('added sound') }), 'Add sound')
        await a
        const realRest = window.__rest
        window.__rest = async (url, opts) => (url === '/projects/timeline/read' ? { error: { code: 'failed', message: 'unreadable' } } : realRest(url, opts))
        const b = await window.__lock()
        window.__rest = realRest
        return { b, writes: window.__server.calls.filter(c => c.url === '/projects/timeline/write').length, markers: window.__markers(), note: window.__session.note }
      })
      assert.equal(out.writes, 0, 'no whole-state save went out on the old document: ' + JSON.stringify(out))
      assert.ok(out.b && typeof out.b.error === 'string' && /^The cut could not be read after the last edit. Your edit was not applied.$/.test(out.b.error), 'the lock answers a plain reason: ' + JSON.stringify(out.b))
      assert.deepEqual(out.markers, ['added sound'])
      assert.deepEqual(errors, [])
      await page.close()
    })
  } finally { await browser.close() }
  console.log(`w32-rel-cut-stale: ${pass} passed, ${fail} failed`)
  process.exitCode = fail ? 1 : 0
})().catch(e => { console.error(e && e.stack); process.exitCode = 1 })
