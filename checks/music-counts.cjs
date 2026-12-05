'use strict'
// Music events header (fs-int review fix): the selection's count line says "1 section",
// never "1 sections". Pure check on the exported formatter the panel renders.
// Usage: node checks/music-counts.cjs <plugin.js> (the plugin path selects the tree).
const assert = require('assert')
const path = require('path')
const fs = require('fs')

const plugin = path.resolve(process.argv[2] || 'desktop/film-suite/plugin.js')
const src = path.join(path.dirname(plugin), 'src', 'music', 'pro', 'music-bridge-snapshot.js')
let pass = 0, fail = 0
const check = (name, fn) => { try { fn(); pass++; console.log('ok: ' + name) } catch (e) { fail++; console.log('FAIL: ' + name + ' :: ' + (e && e.message)) } }

let m = null
check('the Music panel module exports its count line formatter', () => {
  assert.ok(fs.existsSync(src), 'missing ' + path.relative(process.cwd(), src))
  const esbuild = require(path.join(require('../tools/node-packages.cjs').checkModules(), 'esbuild'))
  const code = esbuild.buildSync({ entryPoints: [src], bundle: true, write: false, format: 'cjs', platform: 'node', nodePaths: [require('../tools/node-packages.cjs').checkModules()], external: ['@hermes/plugin-sdk', 'react', 'react/jsx-runtime', 'react-dom'], logLevel: 'silent' }).outputFiles[0].text
  const stub = new Proxy({}, { get: (_t, k) => (k === '__esModule' ? false : () => null) })
  const stubRequire = id => (id === '@hermes/plugin-sdk' || id.startsWith('react') ? stub : require(id))
  const mod = { exports: {} }; new Function('module', 'exports', 'require', code)(mod, mod.exports, stubRequire); m = mod.exports
  assert.strictEqual(typeof m.musicCountsText, 'function')
})

if (m) {
  check('one of each reads singular', () => assert.strictEqual(m.musicCountsText({ sections: 1, downbeats: 1, beats: 1 }), '1 section · 1 bar · 1 beat')) // Changed by p13b-aud item 1: the rows are "Bar N", the count says bars
  check('zero and many read plural', () => assert.strictEqual(m.musicCountsText({ sections: 0, downbeats: 10, beats: 39 }), '0 sections · 10 bars · 39 beats')) // Changed by p13b-aud item 1
  check('mixed counts', () => assert.strictEqual(m.musicCountsText({ sections: 1, downbeats: 4, beats: 16 }), '1 section · 4 bars · 16 beats')) // Changed by p13b-aud item 1
}
console.log(`music-counts: ${pass} ok, ${fail} FAIL`)
process.exit(fail ? 1 : 0)
