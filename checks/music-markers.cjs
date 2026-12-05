'use strict'
// fs-music4 S4: Music markers ARE Timeline markers. The pure marker module
// (src/music/markers/music-markers.js) builds add_marker / move_marker ops that the
// Timeline's own algebra (src/timeline/ops, the twin of the backend's ops.py)
// applies and validates; the Timeline lookup then returns them with kind "music"
// and the right `by`. Also: per-song ids, the music-lane offset, hot cues, and the
// bar jump (bars when the meter is fixed, beats with a reason otherwise).
// Usage: node checks/music-markers.cjs <plugin.js> (the plugin path selects the tree).
const assert = require('assert'), path = require('path'), fs = require('fs')
const plugin = path.resolve(process.argv[2] || 'desktop/film-suite/plugin.js')
const SRC = path.join(path.dirname(plugin), 'src')
const NM = require('../tools/node-packages.cjs').checkModules()
let pass = 0, fail = 0
const check = (name, fn) => { try { fn(); pass++; console.log('ok: ' + name) } catch (e) { fail++; console.log('FAIL: ' + name + ' :: ' + (e && e.message)) } }
const load = rel => {
  const file = path.join(SRC, rel)
  assert.ok(fs.existsSync(file), 'missing ' + rel)
  const code = require(path.join(NM, 'esbuild')).buildSync({ entryPoints: [file], bundle: true, write: false, format: 'cjs', platform: 'node', external: ['@hermes/plugin-sdk', 'react', 'react/jsx-runtime'], logLevel: 'silent' }).outputFiles[0].text
  const mod = { exports: {} }; new Function('module', 'exports', 'require', code)(mod, mod.exports, id => (id === '@hermes/plugin-sdk' ? { icons: new Proxy({}, { get: () => () => null }) } : require(id))); return mod.exports
}
let M = null, T = null
check('the Music marker module and the Timeline ops load', () => { M = load('music/markers/music-markers.js'); T = load('timeline/ops/timeline-ops.js') })
if (M && T) {
  const SHA = 'c'.repeat(64), OTHER = 'd'.repeat(64)
  const run = (state, op) => { const out = T.applyOps(state, [op]); return out && out.state ? out.state : out }
  check('M at 8.0 s: one Timeline marker at frame 192 (24 fps), kind music, by artist, valid for the Timeline', () => {
    const op = M.musicAddMarkerOp(T.defaultState(), SHA, 8, 'artist')
    assert.deepStrictEqual(op, { op: 'add_marker', id: 'music:cccccccccccc:m1', frame: 192, name: 'Marker 1', kind: 'music', by: 'artist' })
    const s = run(T.defaultState(), op); T.validateState(s)
    const raw = s.timelines[0].markers
    assert.strictEqual(raw.length, 1); assert.strictEqual(raw[0].kind, 'music'); assert.strictEqual(raw[0].by, 'artist'); assert.strictEqual(raw[0].frame, 192)
    const back = M.musicMarkersOf(s, SHA)
    assert.strictEqual(back.length, 1); assert.strictEqual(back[0].time, 8); assert.strictEqual(back[0].cue, null)
  })
  check('the agent\'s add_marker records by: hermes; the next marker is m2', () => {
    const s1 = run(T.defaultState(), M.musicAddMarkerOp(T.defaultState(), SHA, 8))
    const op = M.musicAddMarkerOp(s1, SHA, 2.5, 'hermes')
    assert.strictEqual(op.id, 'music:cccccccccccc:m2'); assert.strictEqual(op.by, 'hermes'); assert.strictEqual(op.frame, 60)
    const s2 = run(s1, op)
    assert.deepStrictEqual(M.musicMarkersOf(s2, SHA).map(m => [m.time, m.by]), [[2.5, 'hermes'], [8, 'artist']])
  })
  check('markers are per song: another song and note/shot markers are not this song\'s', () => {
    let s = run(T.defaultState(), M.musicAddMarkerOp(T.defaultState(), OTHER, 3))
    s = run(s, { op: 'add_marker', frame: 24, kind: 'note', name: 'x' })
    assert.deepStrictEqual(M.musicMarkersOf(s, SHA), []); assert.strictEqual(M.musicMarkersOf(s, OTHER).length, 1)
  })
  check('Shift+1 sets hot cue 1 (add), setting it again moves it (move_marker); 1 finds it', () => {
    const a = M.musicSetCueOp(T.defaultState(), SHA, 1, 4)
    assert.deepStrictEqual(a, { op: 'add_marker', id: 'music:cccccccccccc:cue1', frame: 96, name: 'Cue 1', kind: 'music', by: 'artist' })
    const s1 = run(T.defaultState(), a)
    const b = M.musicSetCueOp(s1, SHA, 1, 6)
    assert.deepStrictEqual(b, { op: 'move_marker', id: 'music:cccccccccccc:cue1', frame: 144 })
    const s2 = run(s1, b)
    assert.strictEqual(M.musicCueTime(M.musicMarkersOf(s2, SHA), 1), 6); assert.strictEqual(M.musicCueTime(M.musicMarkersOf(s2, SHA), 2), null)
    assert.strictEqual(M.musicSetCueOp(s2, SHA, 10, 1), null); assert.strictEqual(M.musicSetCueOp(s2, SHA, 0, 1), null)
  })
  check('with this song on the music lane, a marker sits on the lane: frame = song frame + record start - source in', () => {
    const s0 = T.defaultState(); s0.timelines[0].tracks[2].music = { track_sha256: SHA, map_id: 'e'.repeat(64), record_start_frame: 48, source_in_frame: 24, duration_frames: 720, gain_db: 0 }
    const op = M.musicAddMarkerOp(s0, SHA, 8)
    assert.strictEqual(op.frame, 192 + 24)
    assert.strictEqual(M.musicMarkersOf(run(s0, op), SHA)[0].time, 8)
  })
  check('no song or no timeline: no op', () => {
    assert.strictEqual(M.musicAddMarkerOp(T.defaultState(), 'x', 1), null); assert.strictEqual(M.musicAddMarkerOp(null, SHA, 1), null)
  })
  const fixed = { beats: Array.from({ length: 60 }, (_, i) => i * 0.5), downbeats: Array.from({ length: 15 }, (_, i) => i * 2) }
  check('bar jump at 120 BPM 4/4: from 8.0 s one bar → 10.0 s, four bars → 16.0 s, back one → 6.0 s', () => {
    assert.deepStrictEqual(M.musicBarJump(8, 1, 1, fixed, 30), { time: 10, unit: 'bar', reason: '' })
    assert.strictEqual(M.musicBarJump(8, 1, 4, fixed, 30).time, 16)
    assert.strictEqual(M.musicBarJump(8, -1, 1, fixed, 30).time, 6)
    assert.strictEqual(M.musicBarJump(27, 1, 4, fixed, 30).time, 30, 'clamped to the song end')
  })
  check('without bars (meter unsure) the jump goes by beats and says why', () => {
    const j = M.musicBarJump(8, 1, 4, { beats: fixed.beats, downbeats: [] }, 30)
    assert.strictEqual(j.time, 10); assert.strictEqual(j.unit, 'beat'); assert.ok(/Meter unsure/.test(j.reason))
  })
}
let K = null
check('the Music shortcut module maps the marker keys', () => { K = load('music/transport/music-shortcuts.js') })
if (K) {
  const el = t => ({ tagName: t, parentElement: null, getAttribute: () => null })
  const ev = (key, o = {}) => ({ key, code: o.code || '', target: o.target || el('DIV'), shiftKey: !!o.shift, ctrlKey: !!o.ctrl, metaKey: !!o.meta, altKey: !!o.alt })
  const S = K.musicShortcut
  check('M marker (Shift+M snapped), 1-9 jump, Shift+1-9 set (by key code on any layout), Ctrl/Alt+arrows bars', () => {
    assert.deepStrictEqual(S(ev('m')), { kind: 'marker', snap: false }); assert.deepStrictEqual(S(ev('M', { shift: true })), { kind: 'marker', snap: true })
    assert.deepStrictEqual(S(ev('3', { code: 'Digit3' })), { kind: 'cue', n: 3 })
    assert.deepStrictEqual(S(ev('!', { code: 'Digit1', shift: true })), { kind: 'cue-set', n: 1 })
    assert.deepStrictEqual(S(ev('ArrowRight', { ctrl: true })), { kind: 'bars', direction: 1, many: false })
    assert.deepStrictEqual(S(ev('ArrowLeft', { alt: true })), { kind: 'bars', direction: -1, many: true })
  })
  check('0, Ctrl+M, Ctrl+1, Ctrl+Alt+arrow, Shift+Ctrl+arrow and keys typed in a field do nothing', () => {
    assert.strictEqual(S(ev('0', { code: 'Digit0' })), null); assert.strictEqual(S(ev('m', { ctrl: true })), null); assert.strictEqual(S(ev('1', { code: 'Digit1', ctrl: true })), null)
    assert.strictEqual(S(ev('ArrowRight', { ctrl: true, alt: true })), null); assert.strictEqual(S(ev('ArrowRight', { ctrl: true, shift: true })), null)
    assert.strictEqual(S(ev('m', { target: el('INPUT') })), null); assert.strictEqual(S(ev('1', { code: 'Digit1', target: el('INPUT') })), null)
  })
}
console.log(`music-markers: PASS=${pass} FAIL=${fail}`)
process.exitCode = fail ? 1 : 0
