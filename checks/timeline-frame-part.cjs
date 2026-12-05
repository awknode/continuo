'use strict'
// Lane w47-p3 (#8): a split of a Cut push-in keeps the original motion, in the JS twin. The shared fixture
// tests/backend/fixtures/timeline_frame_part/part.json (written by the Python algebra, asserted by
// tests/backend/test_w47_p3_split_motion.py too) lists curves x splits: the JS split must give the same clips byte for
// byte, frameAt every record frame's [zoom, x, y] of the UNSPLIT clip exactly, frameProgress its exact share (within
// 1e-12 of the fraction, and bit-identical to the unsplit clip's), the preview's frameLook the unsplit look, and
// rebaseFrame (the inspector's values, set_frame's start) the Python rebase.
// Pure logic: src is bundled with esbuild and run in Node.
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert')
const ROOT = path.resolve(__dirname, '..')
const NM = require('../tools/node-packages.cjs').nodeModules(['esbuild', 'react'])
const esbuild = require(path.join(NM, 'esbuild'))
const canonical = v => JSON.stringify(sortKeys(v))
function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys)
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map(k => [k, sortKeys(v[k])]))
  return v
}
const work = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'frame-part-'))
let pass = 0, fail = 0
try {
  const entry = path.join(work, 'entry.js')
  fs.writeFileSync(entry, ['ops/timeline-ops.js', 'ops/timeline-frame.js', 'preview/timeline-frame-view.js', 'view/timeline-frame-ui.js']
    .map((f, i) => `export * as m${i} from ${JSON.stringify(path.join(ROOT, 'desktop/film-suite/src/timeline', f).replace(/\\/g, '/'))}`).join('\n'))
  const out = path.join(work, 'bundle.cjs')
  const sdk = path.join(work, 'sdk.js')
  fs.writeFileSync(sdk, 'module.exports = new Proxy({}, { get: () => () => null })') // the Frame value is pure; no UI is drawn
  esbuild.buildSync({ entryPoints: [entry], outfile: out, bundle: true, platform: 'node', format: 'cjs', logLevel: 'error', nodePaths: [NM], alias: { '@hermes/plugin-sdk': sdk } })
  const { m0: T, m1: F, m2: V, m3: U } = require(out)
  const { cases } = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/backend/fixtures/timeline_frame_part/part.json'), 'utf8'))
  assert.ok(cases.length >= 10 && new Set(cases.map(c => c.name.split(',')[0])).size >= 3, 'at least 3 curves x splits')
  for (const c of cases) {
    try {
      let state = c.before
      for (const at of c.splits) state = T.applyOp(state, { op: 'split', at_frame: at }).state
      const items = state.timelines[0].tracks[0].items
      assert.strictEqual(canonical(items.map(i => [i.duration_frames, i.frame])), canonical(c.clips), 'clips differ from the Python twin')
      const whole = c.before.timelines[0].tracks[0].items[0]
      let r = 0
      for (const item of items) {
        for (let k = 0; k < item.duration_frames; k += 1, r += 1) {
          const got = F.frameAt(item.frame, k, item.duration_frames)
          assert.deepStrictEqual([got.zoom, got.x, got.y], c.values[r], `record frame ${r}`)
          const p = F.frameProgress(item.frame, k, item.duration_frames), [n, d] = c.progress[r]
          assert.ok(Math.abs(p - n / d) < 1e-12, `progress on record frame ${r}: ${p} vs ${n}/${d}`)
          assert.strictEqual(p, F.frameProgress(whole.frame, r, whole.duration_frames), `progress on record frame ${r} is not the unsplit clip's`)
          const start = r - k
          const look = V.frameLook({ start, duration: item.duration_frames, frame: item.frame }, r, 'fit')
          const ref = V.frameLook({ start: 0, duration: whole.duration_frames, frame: whole.frame }, r, 'fit')
          assert.deepStrictEqual(look, ref, `preview look on record frame ${r}`)
        }
      }
      assert.strictEqual(r, c.values.length)
      assert.strictEqual(canonical(items.map(i => F.rebaseFrame(i.frame, i.duration_frames))), canonical(c.rebased), 'rebase differs from the Python twin')
      pass += 1; console.log(`ok: ${c.name}`)
    } catch (e) { fail += 1; console.log(`FAIL: ${c.name}: ${e.message}`) }
  }
  // the inspector's Frame value: a part shows the zoom on its own first and last frame (100 % -> 108 % split at 24 of 48)
  {
    const part = (at, of) => ({ zoom: 1000, x: 0, y: 0, move: { zoom: 1080, x: 0, y: 0, ease: 'smooth', part: { at, of } } })
    const shown = [U.frameSummary(part(0, 48), 24), U.frameSummary(part(24, 48), 24), U.frameSummary({ zoom: 1000, x: 0, y: 0, move: { zoom: 1080, x: 0, y: 0, ease: 'smooth' } }, 48)]
    const want = ['Cut fit · 100 → 103.9 %', 'Cut fit · 104.1 → 108 %', 'Cut fit · 100 → 108 %']
    if (canonical(shown) === canonical(want)) { pass += 1; console.log('ok: the inspector shows each part from its own first to its last frame') }
    else { fail += 1; console.log(`FAIL: inspector value ${JSON.stringify(shown)}`) }
  }
  // the same validator sentences as the Python twin
  const sentences = [
    [{ zoom: 1100, x: 0, y: 0, part: { at: 0, of: 48 } }, 24, 'a part belongs to a move, and this clip has no move'],
    [{ zoom: 1000, x: 0, y: 0, move: { zoom: 1080, x: 0, y: 0, ease: 'smooth', part: { at: 30, of: 48 } } }, 24, "the clip's 24 frames from frame 30 run past the move's 48 frames"],
    [{ zoom: 1000, x: 0, y: 0, move: { zoom: 1080, x: 0, y: 0, ease: 'smooth', part: { at: 0.5, of: 48 } } }, 24, 'at is a whole number from 0 and of a whole number from 1'],
  ]
  for (const [frame, d, words] of sentences) {
    const why = F.checkFrame(frame, 'c.frame', d)
    if (why && why.includes(words)) { pass += 1; console.log(`ok: refusal "${words}"`) } else { fail += 1; console.log(`FAIL: refusal "${words}": ${why}`) }
  }
} finally { fs.rmSync(work, { recursive: true, force: true }) }
console.log(`timeline-frame-part: PASS=${pass} FAIL=${fail}`)
process.exit(fail ? 1 : 0)
