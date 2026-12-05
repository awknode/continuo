'use strict'
// Shoot take ids in the renderer (lane fs-t3c, item 2b-3): src/timeline/ops/timeline-take-ids.js mirrors
// the ledger's one definition backend/film-suite/dashboard/generation/take_ids.py (STUDIO_JOB_ID_BODY):
// "studio:" + 32 hex (V4 / local ComfyUI submits) or the 36-character dashed UUID (Contract-3 rows).
// Both spellings must reach the cut (Media drag, Add to cut, the Timeline drop) and nothing else.
// The bundle passed as argument must not carry the old dashed-only test /^studio:[0-9a-f-]{36}$/,
// which kept every local Comfy take out of the Timeline.
//   node checks/timeline-take-ids.cjs desktop/film-suite/plugin.js
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert')
const { runSuite, ROOT, NM } = require('./lib/mount.cjs')
const esbuild = require(path.join(NM, 'esbuild'))

// Copied verbatim from take_ids.py on fs/h3final (STUDIO_JOB_ID_BODY).
const LEDGER_BODY = 'studio:(?:[0-9a-f]{32}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})'
const DASHED = 'studio:5f0c2a9e-1b7d-4c3e-9a21-0e6f4b8d7c10'
const HEX32 = 'studio:5f0c2a9e1b7d4c3e9a210e6f4b8d7c10'

void runSuite('timeline-take-ids', async check => {
  const plugin = process.argv[2] ? path.resolve(process.argv[2]) : path.join(ROOT, 'desktop/film-suite/plugin.js')
  const work = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'take-ids-'))
  try {
    const out = path.join(work, 'take-ids.cjs')
    let T = null
    try {
      esbuild.buildSync({ entryPoints: [path.join(ROOT, 'desktop/film-suite/src/timeline/ops/timeline-take-ids.js')], outfile: out, bundle: true, platform: 'node', format: 'cjs', logLevel: 'silent' })
      T = require(out)
    } catch (error) { T = { error } }
    await check('the renderer pattern is the ledger pattern, character for character', () => {
      assert.ok(!T.error, 'src/timeline/ops/timeline-take-ids.js is missing: ' + (T.error && T.error.message))
      assert.strictEqual(T.STUDIO_TAKE_ID_BODY, LEDGER_BODY)
      const ledger = path.join(ROOT, 'backend/film-suite/dashboard/generation/take_ids.py')
      if (fs.existsSync(ledger)) assert.ok(fs.readFileSync(ledger, 'utf8').includes(`STUDIO_JOB_ID_BODY = r"${LEDGER_BODY}"`), 'take_ids.py changed: mirror it')
    })
    await check('both spellings are takes: the dashed UUID (Contract-3) and 32 hex (V4 / local ComfyUI)', () => {
      assert.ok(!T.error)
      assert.strictEqual(T.isTakeId(DASHED), true)
      assert.strictEqual(T.isTakeId(HEX32), true)
    })
    await check('anything else is not a take (uppercase, 31/33 hex, misplaced dashes, no prefix, pictures, paths)', () => {
      assert.ok(!T.error)
      for (const bad of [DASHED.toUpperCase(), HEX32.slice(0, -1), HEX32 + 'a', 'studio:5f0c2a9e1b7d-4c3e-9a21-0e6f4b8d7c10aa', 'studio:----------------------------------++',
        'studio:' + '-'.repeat(36), HEX32.slice(7), 'imgjob_' + 'a'.repeat(32), 'C:/takes/a.mp4', ' ' + HEX32, HEX32 + '\n', null, 42]) assert.strictEqual(T.isTakeId(bad), false, String(bad))
    })
    await check('cutSourceOf: a video take (both spellings) -> take, a picture -> picture, a folder file or a running job -> null', () => {
      assert.ok(!T.error)
      assert.deepStrictEqual(T.cutSourceOf({ kind: 'video', id: HEX32, label: 'Take 4' }), { kind: 'take', ref: HEX32, label: 'Take 4' })
      assert.deepStrictEqual(T.cutSourceOf({ kind: 'video', id: DASHED, label: 'x' }, 'Take 1'), { kind: 'take', ref: DASHED, label: 'Take 1' })
      assert.deepStrictEqual(T.cutSourceOf({ kind: 'image', id: 'imgjob_' + 'b'.repeat(32), label: 'Vending machine' }), { kind: 'picture', ref: 'imgjob_' + 'b'.repeat(32), label: 'Vending machine' })
      assert.strictEqual(T.cutSourceOf({ kind: 'video', source: 'file', id: 'D:/footage/a.mp4', label: 'a.mp4' }), null)
      assert.strictEqual(T.cutSourceOf({ kind: 'image', id: HEX32, label: 'x' }), null)
      assert.strictEqual(T.cutSourceOf({ kind: 'video', id: 'imgjob_' + 'b'.repeat(32), label: 'x' }), null)
    })
    await check('the bundle has no dashed-only take test left (/^studio:[0-9a-f-]{36}$/ kept 32-hex takes out of the cut)', () => {
      const text = fs.readFileSync(plugin, 'utf8')
      const n = text.split('studio:[0-9a-f-]{36}').length - 1
      assert.strictEqual(n, 0, `${n} dashed-only take test(s) in ${path.basename(plugin)}`)
      assert.ok(text.includes(LEDGER_BODY), 'the bundle does not carry the ledger pattern')
    })
  } finally { fs.rmSync(work, { recursive: true, force: true }) }
})
