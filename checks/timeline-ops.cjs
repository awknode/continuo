'use strict'
// Timeline edit algebra (src/timeline/ops) against the shared fixture suite
// tests/backend/fixtures/timeline/*.json, which the Python twin
// (backend/film-suite/dashboard/timeline/ops.py, tests/backend/test_timeline_ops.py) runs too.
// Each case: before + ops -> after byte-identical (canonical JSON), the hand-written spot
// values, the input never mutated, refusals with the same code at the same op, and the
// snapshot undo stack restoring every earlier document byte for byte. Pure logic: the
// module is bundled from src with esbuild and run in Node; the plugin path is not used.
const fs = require('fs'), path = require('path'), os = require('os'), assert = require('assert')
const { runSuite, ROOT, NM } = require('./lib/mount.cjs')
const esbuild = require(path.join(NM, 'esbuild'))
const FIX = path.join(ROOT, 'tests/backend/fixtures/timeline')

const canonical = v => JSON.stringify(sortKeys(v))
function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys)
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map(k => [k, sortKeys(v[k])]))
  return v
}

function items(state) {
  const timeline = state.timelines.find(t => t.id === state.active)
  const found = new Map()
  for (const track of timeline.tracks) {
    let start = 0
    for (const item of track.items || []) {
      const at = item.record_start_frame !== undefined ? item.record_start_frame : start
      found.set(item.id, [item, at]); start = at + item.duration_frames
    }
  }
  return [timeline, found]
}
function spot(state, results, key, field) {
  const [timeline, found] = items(state)
  if (key === '@total') return timeline.tracks.find(t => t.role === 'storyline').items.reduce((n, i) => n + i.duration_frames, 0)
  if (key.startsWith('@start:')) return found.get(key.slice(7))[1]
  if (key.startsWith('@marker:')) return timeline.markers.find(m => m.id === key.slice(8)).frame
  if (key.startsWith('@result:')) { const [, i, name] = key.split(':'); return results[Number(i)][name] }
  if (key.startsWith('@slot:')) { const [, id, name] = key.split(':'); return state.slots.find(s => s.id === id)[name] }
  // studio.timeline/1.1 (fs-tlpro): format, rate, transitions
  if (key.startsWith('@timeline:')) return timeline[key.slice(10)]
  if (key === '@transitions') return timeline.transitions.length
  if (key.startsWith('@tr:')) { const [, id, name] = key.split(':'); return timeline.transitions.find(t => t.id === id)[name] }
  const value = found.get(key)[0][field]
  return value === undefined ? null : value
}

void runSuite('timeline-ops', async check => {
  const work = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'timeline-ops-'))
  try {
    const out = path.join(work, 'timeline-ops.cjs')
    esbuild.buildSync({ entryPoints: [path.join(ROOT, 'desktop/film-suite/src/timeline/ops/timeline-ops.js')], outfile: out, bundle: true, platform: 'node', format: 'cjs', logLevel: 'error' })
    const T = require(out)
    const suites = fs.readdirSync(FIX).filter(f => f.endsWith('.json')).sort().map(f => JSON.parse(fs.readFileSync(path.join(FIX, f), 'utf8')))
    const total = suites.reduce((n, s) => n + s.cases.length, 0)
    await check(`fixture suite is complete (${suites.length} suites, ${total} cases)`, () => {
      const names = suites.map(s => s.suite)
      for (const n of ['ripple', 'roll', 'slip', 'split', 'swap', 'overlap', 'stills', 'batch', 'fit', 'invalid']) assert.ok(names.includes(n), n)
      assert.ok(total >= 60, String(total))
    })
    for (const suite of suites) {
      for (const c of suite.cases) {
        await check(`${suite.suite}: ${c.name}`, () => {
          if (c.state !== undefined) {
            assert.throws(() => T.validateState(suite.states[c.state]), e => e instanceof T.TimelineError && e.code === c.error.code)
            return
          }
          const before = suite.states[c.before], frozen = canonical(before)
          if (c.error) {
            assert.throws(() => T.applyOps(before, c.ops), e => e instanceof T.TimelineError && e.code === c.error.code && e.opIndex === c.error.op_index)
            assert.strictEqual(canonical(before), frozen)
            return
          }
          const { state: after, results } = T.applyOps(before, c.ops)
          assert.strictEqual(canonical(before), frozen, 'the input document was mutated')
          assert.strictEqual(canonical(after), canonical(c.after))
          assert.strictEqual(canonical(results), canonical(c.results))
          assert.strictEqual(canonical(T.summarize(before, after)), canonical(c.summary), 'summary (placed_refs) differs from the Python twin')
          for (const [key, field, value] of c.expect) assert.deepStrictEqual(spot(after, results, key, field), value, `${key} ${field}`)
          if (c.after_each) {
            const stack = [frozen]
            let current = before
            c.ops.forEach((op, i) => { current = T.applyOp(current, op).state; assert.strictEqual(canonical(current), canonical(c.after_each[i])); stack.push(canonical(current)) })
            const undone = stack.slice(0, -1).reverse().map(s => JSON.parse(s))
            assert.strictEqual(canonical(undone[undone.length - 1]), frozen)
          }
        })
      }
    }
    await check('roll conserves the storyline length for every delta', () => {
      const before = suites.find(s => s.suite === 'roll').states.s1
      const total0 = spot(before, [], '@total')
      for (let d = -200; d <= 200; d += 7) assert.strictEqual(spot(T.applyOp(before, { op: 'roll', left: 'c1', delta: d }).state, [], '@total'), total0)
    })
    await check('clamp query names the legal delta and applies nothing', () => {
      const before = suites.find(s => s.suite === 'slip').states.s1, frozen = canonical(before)
      assert.deepStrictEqual(T.clampOp(before, { op: 'slip', clip: 'c2', delta: 500 }), { requested: 500, applied: 201 })
      assert.strictEqual(canonical(before), frozen)
    })
    await check('a 48 fps take on a 24 fps timeline consumes two source frames per frame', () => {
      const spec = { source: { kind: 'take', ref: 't48' }, source_rate: { num: 48, den: 1 }, media_info: { frames: 100, width: 64, height: 64, has_audio: false } }
      const s = T.applyOp(T.defaultState(), { op: 'append', clip: spec }).state
      const clip = s.timelines[0].tracks[0].items[0]
      assert.strictEqual(clip.duration_frames, 50)
      const { state, result } = T.applyOp(s, { op: 'trim', clip: clip.id, edge: 'in', delta: 5 })
      assert.strictEqual(result.applied, 5)
      assert.strictEqual(state.timelines[0].tracks[0].items[0].source_in_frame, 10)
    })
    // T2a drift guard: the bundle the artist runs carries the twin, and its verb list is exactly
    // the agent tool's (continuo_timeline_apply in agent_tools.py): no UI-only verb, none missing.
    await check('the shipped plugin bundles the ops twin (its edits preview with the real algebra)', () => {
      const plugin = process.argv[2] ? fs.readFileSync(path.resolve(process.argv[2]), 'utf8') : ''
      for (const name of ['opRoll', 'opSlip', 'opTrim', 'clampOp', 'opFitToBeats']) assert.ok(plugin.includes(name), `${name} is not in ${process.argv[2]}`)
    })
    await check('the bundled OPS verbs equal the agent verb list of continuo_timeline_apply', () => {
      const tools = fs.readFileSync(path.join(ROOT, 'backend/film-suite/agent_tools.py'), 'utf8')
      const row = tools.split('\n').find(l => l.includes('"continuo_timeline_apply"'))
      const m = /Apply edit verbs by name, atomically, with expected_revision: ([a-z_, ]+)\./.exec(row || '')
      assert.ok(m, 'the apply row no longer lists its verbs')
      assert.deepStrictEqual(m[1].split(',').map(v => v.trim()).sort(), Object.keys(T.OPS).sort())
    })
  } finally { fs.rmSync(work, { recursive: true, force: true }) }
})
