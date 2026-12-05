'use strict'
// Lane w22-safe, CUT-179 (review finding F1): the Cut edit session is fenced per project.
// The REAL hook (src/timeline/view/timeline-edit-session.js) runs in headless Chromium with a fake
// REST door the step controls (a write can be held and released). A late answer of project A
// finishes on A but never becomes B's document; edits A had not sent yet are never sent once the
// project changed, and the artist is told; B's edits are never queued behind A's late answer.
//   node checks/safe-cut.cjs [<plugin.js>]   (the plugin path selects the tree; default this tree)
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
  const work = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'w22-safe-cut-'))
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
// The fake door: every write is recorded; a held write answers when the step releases it.
const server = window.__server = { calls: [], hold: false, held: [], revision: {} }
window.__rest = (url, opts) => {
  const body = opts && opts.body ? structuredClone(opts.body) : {}
  const id = body.project_ref && body.project_ref.project_id
  server.calls.push({ url, project: id, expected_revision: body.expected_revision, sequence: body.state ? body.state.timelines[0].name : null, label: body.label || '' })
  const answer = () => { server.revision[id] = (server.revision[id] || 0) + 1; return { revision: server.revision[id] } }
  if (url === '/projects/timeline/read') return Promise.resolve({ exists: true, revision: server.revision[id] || 0, state: window.__stateOf(id) })
  if (server.hold) return new Promise(resolve => server.held.push(() => resolve(answer())))
  return Promise.resolve(answer())
}
window.__stateOf = id => { const s = defaultState(); s.timelines[0].name = id.slice(4, 5) + '-ONLY sequence'; return s }
const root = createRoot(document.getElementById('root'))
let refetches = 0
function App({ project, doc }) { window.__session = useTimelineEditSession(project, doc, () => { refetches += 1 }); return null }
window.__refetches = () => refetches
window.__show = (letter, revision) => {
  const id = 'prj_' + letter.repeat(32)
  window.__server.revision[id] = revision
  flushSync(() => root.render(React.createElement(App, { project: { project_id: id }, doc: { exists: true, revision, state: window.__stateOf(id), label: '', by: 'artist' } })))
}
window.__toggle = word => window.__session.writeState(s => structuredClone(s), word)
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
  const A = 'prj_' + 'a'.repeat(32), B = 'prj_' + 'b'.repeat(32)
  const writes = page => page.evaluate(() => window.__server.calls.filter(c => c.url === '/projects/timeline/write'))
  try {
    await check('CUT-179 delayed write: A answers late after the switch; B\'s next track toggle sends B\'s sequence on B\'s revision', async () => {
      const { page, errors } = await fresh()
      await page.evaluate(() => window.__show('a', 1))
      await page.evaluate(() => { window.__server.hold = true; window.__pendingA = window.__toggle('A track toggle') })
      await page.waitForFunction(() => window.__server.held.length === 1)
      await page.evaluate(() => { window.__server.hold = false; window.__show('b', 2) })
      const answerA = await page.evaluate(async () => { window.__server.held.shift()(); return window.__pendingA })
      assert.equal(answerA.revision, 2, 'A\'s write finishes on A: ' + JSON.stringify(answerA))
      await page.evaluate(() => window.__toggle('B track toggle'))
      const sent = await writes(page)
      assert.deepEqual(sent.map(c => [c.project, c.sequence, c.expected_revision]), [[A, 'a-ONLY sequence', 1], [B, 'b-ONLY sequence', 2]], 'one write per project, each with its own sequence and revision: ' + JSON.stringify(sent))
      assert.deepEqual(errors, [])
      await page.close()
    })
    await check('CUT-179 queued edit: an A edit not sent before the switch is never sent, and B says so', async () => {
      const { page, errors } = await fresh()
      await page.evaluate(() => window.__show('a', 1))
      await page.evaluate(() => { window.__server.hold = true; window.__pendingA = window.__toggle('A lock V1'); window.__queuedA = window.__toggle('A hide V2') })
      await page.waitForFunction(() => window.__server.held.length === 1)
      await page.evaluate(() => { window.__server.hold = false; window.__show('b', 2) })
      await page.waitForFunction(() => window.__session.note !== null)
      const note = await page.evaluate(() => window.__session.note)
      assert.ok(note && note.kind === 'error' && note.text === 'Not sent: 1 Cut edit (project changed)', 'B names the edit that was not sent: ' + JSON.stringify(note))
      // B is never queued behind A's late answer: B's edit is sent while A's write is still held.
      await page.evaluate(() => { window.__pendingB = window.__toggle('B track toggle') })
      const gone = await page.waitForFunction(() => window.__server.calls.some(c => c.label === 'B track toggle')).then(() => true, () => false)
      assert.ok(gone, 'B\'s edit is not queued behind A\'s held write')
      const beforeRelease = await writes(page)
      assert.deepEqual(beforeRelease.map(c => [c.project, c.label]), [[A, 'A lock V1'], [B, 'B track toggle']], 'B\'s edit went out while A was held: ' + JSON.stringify(beforeRelease))
      const out = await page.evaluate(async () => { window.__server.held.shift()(); return [await window.__pendingA, await window.__queuedA] })
      assert.equal(out[0].revision, 2, 'the sent A edit finished on A')
      assert.equal(out[1].cancelled, true, 'the unsent A edit answers cancelled: ' + JSON.stringify(out[1]))
      const sent = await writes(page)
      assert.deepEqual(sent.map(c => c.label), ['A lock V1', 'B track toggle'], 'A hide V2 was never sent: ' + JSON.stringify(sent))
      assert.equal(await page.evaluate(() => window.__session.busy), false, 'B is not busy with A\'s work')
      assert.deepEqual(errors, [])
      await page.close()
    })
    await check('CUT-179 switch back: B\'s late answer never becomes A\'s document when the artist returns to A', async () => {
      const { page, errors } = await fresh()
      await page.evaluate(() => window.__show('a', 1))
      await page.evaluate(() => window.__show('b', 5))
      await page.evaluate(() => { window.__server.hold = true; window.__pendingB = window.__toggle('B track toggle') })
      await page.waitForFunction(() => window.__server.held.length === 1)
      await page.evaluate(() => { window.__server.hold = false; window.__show('a', 3) })
      await page.evaluate(async () => { window.__server.held.shift()(); await window.__pendingB })
      await page.evaluate(() => window.__toggle('A track toggle'))
      const sent = await writes(page)
      assert.deepEqual(sent.map(c => [c.project, c.sequence, c.expected_revision]), [[B, 'b-ONLY sequence', 5], [A, 'a-ONLY sequence', 3]], 'A sends A\'s sequence on A\'s revision: ' + JSON.stringify(sent))
      assert.deepEqual(errors, [])
      await page.close()
    })
  } finally { await browser.close() }
  console.log(`w22-safe-cut: ${pass} passed, ${fail} failed`)
  process.exitCode = fail ? 1 : 0
})().catch(e => { console.error(e && e.stack); process.exitCode = 1 })
