'use strict'
// Lane w22-safe, SCR-079 (review finding F2): a Script reload never drops unsaved or conflicting text.
// The REAL editor (src/script/editor/**) in headless Chromium with the script-editor fake
// (checks/script-editor/page-entry.js, which follows dashboard/script/ops.py). A structural reload
// happens only after a real save; otherwise the local text, its undo history and the held conflict
// stay. A project switch with a failed save keeps a project-scoped recovery draft that comes back
// when the project opens again.
//   node checks/safe-script.cjs [<plugin.js>]   (the plugin path selects the tree; default this tree)
const assert = require('assert')
const path = require('path')

const NM = require('../tools/node-packages.cjs').checkModules()
const plugin = path.resolve(process.argv[2] || path.join(__dirname, '../desktop/film-suite/plugin.js'))
const TREE = path.resolve(path.dirname(plugin), '../..')
const esbuild = require(path.join(NM, 'esbuild'))
const { chromium } = require(path.join(NM, 'playwright'))

let pass = 0, fail = 0
const check = async (name, fn) => { try { await fn(); pass++; console.log('ok: ' + name) } catch (e) { fail++; console.log('FAIL: ' + name + ' :: ' + (e && e.message)) } }

// The shared fake page plus a mount for any project id, and a count of requests in flight.
const ENTRY = `import './page-entry.js'
import { createScriptEditor } from '../../desktop/film-suite/src/script/editor/index.js'
window.inflight = 0
const rest = async (url, opts) => { window.inflight += 1; try { await new Promise(r => setTimeout(r, 0)); return window.fake.apply(url, opts.body) } finally { window.inflight -= 1 } }
window.mountAs = async projectId => {
  if (window.editor) window.editor.destroy()
  const editor = window.editor = createScriptEditor({ parent: document.getElementById('root'), rest, projectRef: { project_id: projectId }, onStatus: () => {} })
  await editor.load()
  return editor.fountain()
}
window.snapshot = () => JSON.parse(JSON.stringify({ revision: window.fake.revision, scenes: window.fake.scenes, order: window.fake.order }))
window.restore = s => Object.assign(window.fake, JSON.parse(JSON.stringify(s)))
`

;(async () => {
  const built = esbuild.buildSync({ stdin: { contents: ENTRY, resolveDir: path.join(TREE, 'checks/script-editor') }, bundle: true, write: false, format: 'iife', platform: 'browser', nodePaths: [NM], logLevel: 'silent' })
  const code = built.outputFiles[0].text
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_EXE || undefined })
  const fresh = async () => {
    const page = await browser.newPage()
    page.setDefaultTimeout(8000)
    const errors = []
    page.on('pageerror', e => errors.push(String(e)))
    await page.route('**/*', r => (r.request().url() === 'http://editor.test/' ? r.fulfill({ contentType: 'text/html', body: '<html><body><div id="root"></div></body></html>' }) : r.abort()))
    await page.goto('http://editor.test/')
    await page.addScriptTag({ content: code })
    await page.waitForFunction(() => window.ready)
    return { page, errors }
  }
  const ORIGINAL = 'INT. ROOM - DAY\n\nThe room is quiet.'
  const ENDING = 'MY UNSAVED ENDING.'
  // The editor stores a typed action line that reads like a heading or a name with Fountain's forced-action '!'.
  const STORED = ORIGINAL + '\n\n!' + ENDING
  const typeEnding = page => page.evaluate(() => window.editor.view.dispatch({ changes: { from: window.editor.view.state.doc.length, insert: '\n\nMY UNSAVED ENDING.' } }))
  try {
    await check('SCR-079 write-only outage + Hermes adds a scene: reload keeps the unsaved ending and its undo, says not saved; after the outage the reload takes both', async () => {
      const { page, errors } = await fresh()
      const [sid] = await page.evaluate(s => window.mountEditor({ scenes: [s] }), ORIGINAL)
      await typeEnding(page)
      const depth = await page.evaluate(() => window.editor.undoDepth())
      await page.evaluate(() => { window.fake.fail = url => url.endsWith('/scene/write') })
      await page.evaluate(() => window.fake.apply('/projects/script/scene/add', { text: 'INT. HALL - DAY\n\nFootsteps.', expected_revision: window.fake.revision, by: 'hermes' }))
      const kept = await page.evaluate(() => window.editor.reload())
      const after = await page.evaluate(() => ({ text: window.editor.fountain().map(s => s.text), status: window.editor.sync().status, depth: window.editor.undoDepth() }))
      assert.ok(after.text.length === 1 && after.text[0].includes(ENDING), 'the ending is still on the page: ' + JSON.stringify(after.text))
      assert.equal(after.status, 'offline', 'the line says not saved, never saved')
      assert.equal(after.depth, depth, 'the undo history is kept')
      assert.deepEqual(kept, { kept: 'dirty' }, 'the reload answers that it kept the page')
      await page.evaluate(() => { window.fake.fail = null })
      assert.equal(await page.evaluate(() => window.editor.flush()), 'saved', 'flush answers saved once the write went through')
      await page.evaluate(() => window.editor.reload())
      const done = await page.evaluate(() => window.editor.fountain().map(s => s.text))
      assert.deepEqual(done, [STORED, 'INT. HALL - DAY\n\nFootsteps.'], 'after the save the reload brings Hermes\' scene in: ' + JSON.stringify(done))
      assert.equal(await page.evaluate(id => window.fake.scenes[id].text, sid), STORED, 'the ending is stored')
      assert.deepEqual(errors, [])
      await page.close()
    })
    await check('SCR-079 same-scene Hermes conflict + new scene: reload keeps the ending, holds the scene (Use Hermes\' / Keep mine), never says saved', async () => {
      const { page, errors } = await fresh()
      const [sid] = await page.evaluate(s => window.mountEditor({ scenes: [s] }), ORIGINAL)
      await typeEnding(page)
      await page.evaluate(([id]) => { window.fake.hermesWrite(id, 'INT. ROOM - DAY\n\nHERMES ENDING.'); window.fake.apply('/projects/script/scene/add', { text: 'INT. HALL - DAY\n\nFootsteps.', expected_revision: window.fake.revision, by: 'hermes' }) }, [sid])
      const kept = await page.evaluate(() => window.editor.reload())
      const after = await page.evaluate(() => ({ text: window.editor.fountain().map(s => s.text), status: window.editor.sync().status, held: window.editor.sync().held() }))
      assert.ok(after.text[0].includes(ENDING), 'the ending is still on the page: ' + JSON.stringify(after.text))
      assert.deepEqual(after.held, [{ scene: sid, kind: 'hermes' }], 'the scene is held for the choice')
      assert.equal(after.status, 'hermes')
      assert.deepEqual(kept, { kept: 'blocked' })
      await page.evaluate(([id]) => window.editor.sync().resolve(id, 'mine'), [sid])
      const second = await page.evaluate(() => window.editor.reload())
      const both = await page.evaluate(() => window.editor.fountain().map(s => s.text))
      assert.deepEqual(both, [STORED, 'INT. HALL - DAY\n\nFootsteps.'], 'Keep mine, then the reload brings the new scene: ' + JSON.stringify({ second, both }))
      assert.deepEqual(errors, [])
      await page.close()
    })
    await check('SCR-079 project switch with a failed save: the draft stays with its project and comes back (and is written) when it opens again', async () => {
      const { page, errors } = await fresh()
      const A = 'prj_' + 'a'.repeat(32), B = 'prj_' + 'b'.repeat(32)
      await page.evaluate(s => window.fake.seed([s]), ORIGINAL)
      const [first] = await page.evaluate(id => window.mountAs(id), A)
      await typeEnding(page)
      await page.evaluate(() => { window.fake.fail = url => url.endsWith('/scene/write') })
      assert.equal(await page.evaluate(() => window.editor.flush()), 'dirty', 'the failed save answers dirty')
      const storeA = await page.evaluate(() => window.snapshot())
      // The switch: A's editor goes (its last save fails too), B opens on B's script.
      await page.evaluate(() => { window.editor.destroy(); window.editor = null })
      await page.waitForFunction(() => window.inflight === 0)
      await page.evaluate(() => { window.fake.fail = null; window.fake.seed(['INT. BOAT - NIGHT\n\nWater.']) })
      const inB = await page.evaluate(id => window.mountAs(id), B)
      assert.deepEqual(inB.map(s => s.text), ['INT. BOAT - NIGHT\n\nWater.'], 'A\'s draft never shows in B')
      await page.evaluate(() => { window.editor.destroy(); window.editor = null })
      await page.waitForFunction(() => window.inflight === 0)
      // Back to A, writes work again.
      await page.evaluate(s => window.restore(s), storeA)
      const inA = await page.evaluate(id => window.mountAs(id), A)
      assert.deepEqual(inA.map(s => s.text), [STORED], 'the ending is back in A: ' + JSON.stringify({ inA, draft: await page.evaluate(id => window.localStorage.getItem('film-suite:script-draft:' + id), A) }))
      assert.equal(await page.evaluate(() => window.editor.flush()), 'saved')
      assert.equal(await page.evaluate(id => window.fake.scenes[id].text, first.scene), STORED, 'and stored')
      assert.equal(await page.evaluate(id => window.localStorage.getItem('film-suite:script-draft:' + id), A), null, 'the draft is gone once saved')
      assert.deepEqual(errors, [])
      await page.close()
    })
  } finally { await browser.close() }
  console.log(`w22-safe-script: ${pass} passed, ${fail} failed`)
  process.exitCode = fail ? 1 : 0
})().catch(e => { console.error(e && e.stack); process.exitCode = 1 })
