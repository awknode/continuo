'use strict'
// P8 keys inside Music (fs-music item 5): the pure key -> action map and the
// frame / beat step. The page-live section Music drives the same keys on the
// mounted surface; this check pins the edge cases the page cannot reach cheaply.
// Usage: node checks/music-shortcuts.cjs <plugin.js> (the plugin path selects the tree).
const assert = require('assert')
const path = require('path')
const fs = require('fs')

const plugin = path.resolve(process.argv[2] || 'desktop/film-suite/plugin.js')
const src = path.join(path.dirname(plugin), 'src', 'music', 'transport', 'music-shortcuts.js')
let pass = 0, fail = 0
const check = (name, fn) => { try { fn(); pass++; console.log('ok: ' + name) } catch (e) { fail++; console.log('FAIL: ' + name + ' :: ' + (e && e.message)) } }

let m = null
check('the Music shortcut module exists and loads', () => {
  assert.ok(fs.existsSync(src), 'missing ' + path.relative(process.cwd(), src))
  const esbuild = require(path.join(require('../tools/node-packages.cjs').checkModules(), 'esbuild'))
  const code = esbuild.buildSync({ entryPoints: [src], bundle: true, write: false, format: 'cjs', platform: 'node', external: ['@hermes/plugin-sdk', 'react', 'react/jsx-runtime'], logLevel: 'silent' }).outputFiles[0].text
  const stubRequire = id => (id === '@hermes/plugin-sdk' ? { icons: {} } : require(id))
  const mod = { exports: {} }; new Function('module', 'exports', 'require', code)(mod, mod.exports, stubRequire); m = mod.exports
  assert.strictEqual(typeof m.musicShortcut, 'function'); assert.strictEqual(typeof m.musicShortcutStep, 'function')
})

if (m) {
  const el = (tagName, extra = {}) => ({ tagName, parentElement: null, getAttribute: k => (extra[k] ?? null), ...extra })
  const ev = (key, o = {}) => ({ key, target: o.target || el('DIV'), shiftKey: !!o.shift, ctrlKey: !!o.ctrl, metaKey: !!o.meta, altKey: !!o.alt, defaultPrevented: !!o.prevented })
  const S = m.musicShortcut
  check('Space toggles, I / O mark, F fits, arrows step (Shift = beat), as in the P8 map', () => {
    assert.deepStrictEqual(S(ev(' ')), { kind: 'toggle' })
    assert.deepStrictEqual(S(ev('i')), { kind: 'in' }); assert.deepStrictEqual(S(ev('I', { shift: true })), { kind: 'in' })
    assert.deepStrictEqual(S(ev('o')), { kind: 'out' })
    assert.deepStrictEqual(S(ev('f')), { kind: 'fit' })
    assert.deepStrictEqual(S(ev('ArrowRight')), { kind: 'step', direction: 1, beat: false })
    assert.deepStrictEqual(S(ev('ArrowLeft', { shift: true })), { kind: 'step', direction: -1, beat: true })
  })
  check('typing in a field, select or editable never fires a shortcut', () => {
    for (const tag of ['INPUT', 'TEXTAREA', 'SELECT']) for (const k of [' ', 'i', 'o', 'f', 'ArrowLeft']) assert.strictEqual(S(ev(k, { target: el(tag) })), null, tag + ' ' + k)
    const inner = el('SPAN'); inner.parentElement = el('DIV', { isContentEditable: true })
    assert.strictEqual(S(ev('i', { target: inner })), null)
  })
  check('modifier chords and handled events are left alone (Ctrl+F, Ctrl+I, Alt+O, Cmd+Space)', () => {
    assert.strictEqual(S(ev('f', { ctrl: true })), null); assert.strictEqual(S(ev('i', { ctrl: true })), null)
    assert.strictEqual(S(ev('o', { alt: true })), null); assert.strictEqual(S(ev(' ', { meta: true })), null)
    assert.strictEqual(S(ev('i', { prevented: true })), null)
    assert.strictEqual(S(ev('F', { shift: true })), null, 'Shift+F is not Fit')
  })
  check('fs-music4 L5-02: Space plays the song, Shift+Space plays IN → OUT, L loops (Shift+L / Ctrl+L do not)', () => {
    assert.deepStrictEqual(S(ev(' ')), { kind: 'toggle' })
    assert.deepStrictEqual(S(ev(' ', { shift: true })), { kind: 'range' })
    assert.deepStrictEqual(S(ev('l')), { kind: 'loop' })
    assert.strictEqual(S(ev('L', { shift: true })), null); assert.strictEqual(S(ev('l', { ctrl: true })), null)
    assert.strictEqual(S(ev('l', { target: el('INPUT') })), null); assert.strictEqual(S(ev(' ', { shift: true, target: el('BUTTON') })), null)
  })
  check('fs-music4 L5-04: N toggles Snap; Shift+N, Ctrl+N and N typed in a field do not', () => {
    assert.deepStrictEqual(S(ev('n')), { kind: 'snap' }); assert.deepStrictEqual(S(ev('N')), { kind: 'snap' })
    assert.strictEqual(S(ev('N', { shift: true })), null); assert.strictEqual(S(ev('n', { ctrl: true })), null); assert.strictEqual(S(ev('n', { target: el('INPUT') })), null)
  })
  check('Space on a focused button keeps the button activation (no double toggle)', () => {
    assert.strictEqual(S(ev(' ', { target: el('BUTTON') })), null)
  })
  const st = m.musicShortcutStep
  const beats = [0.5, 1, 1.5, 2, 2.5]
  check('one frame is 1/24 s and is clamped to the song', () => {
    assert.ok(Math.abs(st(1, 1, false, beats, 5) - (1 + 1 / 24)) < 1e-9)
    assert.ok(Math.abs(st(1, -1, false, beats, 5) - (1 - 1 / 24)) < 1e-9)
    assert.strictEqual(st(0, -1, false, beats, 5), 0); assert.strictEqual(st(5, 1, false, beats, 5), 5)
  })
  check('Shift steps to the next / previous beat, never stays on the current one', () => {
    assert.strictEqual(st(0.7, 1, true, beats, 5), 1); assert.strictEqual(st(1, 1, true, beats, 5), 1.5)
    assert.strictEqual(st(1, -1, true, beats, 5), 0.5); assert.strictEqual(st(0.2, -1, true, beats, 5), 0)
    assert.strictEqual(st(2.6, 1, true, beats, 5), 5)
    assert.strictEqual(st(1.2, 1, true, [2, 1, 1.5], 5), 1.5, 'unsorted beats')
  })
  check('without beats Shift steps one second; no song means no step', () => {
    assert.strictEqual(st(1, 1, true, [], 5), 2); assert.strictEqual(st(0.5, -1, true, null, 5), 0)
    assert.strictEqual(st(1, 1, false, beats, 0), null); assert.strictEqual(st(NaN, 1, false, beats, 5), null)
  })
}
console.log(`music-shortcuts: PASS=${pass} FAIL=${fail}`)
process.exitCode = fail ? 1 : 0
