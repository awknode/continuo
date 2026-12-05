'use strict'
// Lane w25-sky (GEM-077, maintainer acceptance on Install 130): the artist's Restyle layer in his "Sky" mask was
// made on Install 129 without recorded Sky settings; Regenerate sent a plane (no mask id), so the Restyle ran as a plain
// matte paste (live record imgedit_8fd58238: no `sky` in the intent) - none of the Sky Replacement work reached him.
// Reference: Photoshop Edit > Sky Replacement works on the sky; Lightroom "Update AI edits" re-runs the stored edit.
// node checks/sky-regen.cjs [plugin.js]   bundles src/image/develop/layers.js and reads the BUILT bundle's call site.
const fs = require('fs')
const path = require('path')
const { NM, ROOT } = require('./lib/mount.cjs')
const esbuild = require(path.join(NM, 'esbuild'))
const bundle = fs.readFileSync(path.resolve(process.argv[2] || path.join(ROOT, 'desktop', 'film-suite', 'plugin.js')), 'utf8')
let pass = 0, fail = 0
const step = (ok, what) => { ok ? pass++ : fail++; console.log(`${ok ? 'ok' : 'FAIL'}: ${what}`) }
const js = esbuild.buildSync({ entryPoints: [path.join(ROOT, 'desktop/film-suite/src/image/develop/layers.js')], bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'error' }).outputFiles[0].text
const mod = { exports: {} }
new Function('module', 'exports', 'require', js)(mod, mod.exports, require)
const L = mod.exports
// The artist's layer 3 and mask 1 as stored in Sample film 2 (state/image-edits/2f177a7a...json, read only).
const layer = L.layerRead({ id: 3, edit: 'imgedit_8fd58238a05a63fd9e665eaa526dc308', op: 'restyle', variants: 1, variant: 0, on: true, prompt: 'a stormy violet evening sky with heavy clouds', area: 'Sky', model: 'qwen-image-2.1', src: '0859e51f', seed: 11, sel: '8e6d9e39c20cfae6d29e4c02863085734d016008d6fb2e7490bd2035e2ff21bc', strength: 70 })
const masks = [{ id: 1, name: 'Sky', on: true, components: [{ kind: 'sky', op: 'add' }] }, { id: 2, name: 'Man', components: [{ kind: 'subject', op: 'add' }] }]
const regen = typeof L.layerRegenSky === 'function' ? L.layerRegenSky : null
step(Boolean(regen) && JSON.stringify(regen(layer, masks)) === '{}', `the artist's Restyle layer in his Sky mask (no recorded settings) regenerates as a Sky Replacement with the defaults: ${regen ? JSON.stringify(regen(layer, masks)) : 'no helper'}`)
step(Boolean(regen) && JSON.stringify(regen({ ...layer, sky: { lighting: 0 } }, masks)) === '{"lighting":0}', 'recorded settings win')
step(Boolean(regen) && regen({ ...layer, area: 'Man' }, masks) === null && regen({ ...layer, area: '' }, masks) === null && regen({ ...layer, op: 'fill' }, masks) === null, 'a Restyle in any other area, and any other operation, stays a plain edit')
// The built Regenerate sends it (not only the recorded l.sky).
const at = bundle.indexOf('const regenerate = ')
const body = at < 0 ? '' : bundle.slice(at, bundle.indexOf('// ---- panel ----', at))
step(/layerRegenSky\(l, masks\)/.test(body) && !/\.\.\.\(l\.sky \? \{ sky: l\.sky \} : \{\}\)/.test(body), 'the built Regenerate sends layerRegenSky(l, masks) as its sky settings')
console.log(`w25-sky-regen: ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
