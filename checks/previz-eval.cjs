'use strict'
// Unit check (lane w20-plan2, contract 5): the one pure evaluate(scene, shot, t) shared by the Previz view and the
// normal-map guide export. Bundles desktop/film-suite/src/planning/previz-eval.js with esbuild and asserts:
// t = 0 is Start, t = 1 is End, a still shot is the same at every t, the move eases (midpoint halfway, slow ends),
// per-shot overrides apply to that shot only, the lens/sensor/aspect give the right vertical FOV, sampling is
// end-inclusive with exactly n samples, and the frame signature changes with world, pose or camera.
//   node checks/previz-eval.cjs
const path = require('path')
const assert = require('assert')
const os = require('os')
const modules = require('../tools/node-packages.cjs').checkModules()
let esbuild
esbuild = require(path.join(modules, 'esbuild'))
const ROOT = path.resolve(__dirname, '..')
const code = esbuild.buildSync({ entryPoints: [path.join(ROOT, 'desktop/film-suite/src/planning/previz-eval.js')], bundle: true, write: false, format: 'cjs', platform: 'node' }).outputFiles[0].text
const m = { exports: {} }
new Function('module', 'exports', code)(m, m.exports)
const { evaluate, sampleTimes, frameSignature, vfov } = m.exports

let n = 0
const ok = (cond, what) => { assert.ok(cond, what); n++; console.log('ok:', what) }
const near = (a, b, e = 1e-9) => Math.abs(a - b) <= e
const set = { floor: { w: 8, d: 8 }, boxes: [{ id: 'bx-0000000a', name: 'Wall', pos: [0, 1.4, -3], size: [8, 2.8, 0.15], yaw: 0 }],
  figures: [{ id: 'fig-0000000a', name: 'MARA', pos: [0, 0], yaw: 0, pose: 'stand' }], overrides: { 'sh-0000000b': { 'fig-0000000a': { pos: [2, 1], yaw: 90 } } } }
const move = { id: 'sh-0000000a', camera: { lens_mm: 24, start: { pos: [0, 1.6, 6], at: [0, 1, 0] }, end: { pos: [0, 1.6, 2], at: [0, 1, 0] } } }
const still = { id: 'sh-0000000b', camera: { lens_mm: 50, start: { pos: [1, 1.5, 3], at: [0, 1.5, 0] } } }

ok(JSON.stringify(evaluate(set, move, 0).camera.pos) === '[0,1.6,6]' && JSON.stringify(evaluate(set, move, 1).camera.pos) === '[0,1.6,2]', 't = 0 is Start, t = 1 is End')
ok(near(evaluate(set, move, 0.5).camera.pos[2], 4), 'the eased move is halfway at t = 0.5')
ok(near(evaluate(set, move, 0.1).camera.pos[2], 6 - 4 * 0.028, 1e-9), 'the move starts slowly (smoothstep: 2.8 % of the way at t = 0.1)')
ok([0, 0.3, 1].every(t => JSON.stringify(evaluate(set, still, t).camera) === JSON.stringify(evaluate(set, still, 0).camera)), 'a still shot is the same at every t')
ok(JSON.stringify(evaluate(set, still, 0).figures[0].pos) === '[2,1]' && evaluate(set, still, 0).figures[0].yaw === 90, "the shot's override places the figure for that shot")
ok(JSON.stringify(evaluate(set, move, 0).figures[0].pos) === '[0,0]' && set.figures[0].pos[0] === 0, 'another shot and the set keep the shared figure')
ok(near(evaluate(set, still, 0).camera.fov, vfov(50, 36, 16 / 9)) && near(vfov(50, 36, 16 / 9), 2 * Math.atan(10.125 / 50) * 180 / Math.PI), 'vertical FOV from lens, 36 mm sensor and 16:9')
ok(near(evaluate(set, { id: 'x', camera: { ...still.camera, aspect: '4:3' } }, 0).camera.aspect, 4 / 3), 'an explicit aspect is used')
ok(JSON.stringify(sampleTimes(5)) === '[0,0.25,0.5,0.75,1]' && sampleTimes(1).length === 1 && sampleTimes(121).length === 121 && sampleTimes(121)[120] === 1, 'sampling is end-inclusive with exactly n samples')
const sig = frameSignature(set, still)
ok(sig === frameSignature(JSON.parse(JSON.stringify(set)), still), 'the signature is stable')
ok(sig !== frameSignature({ ...set, boxes: [] }, still), 'a world change changes the signature')
ok(sig !== frameSignature({ ...set, overrides: { 'sh-0000000b': { 'fig-0000000a': { pos: [2, 1], yaw: 45 } } } }, still), 'a pose change changes the signature')
ok(sig !== frameSignature(set, { ...still, camera: { ...still.camera, lens_mm: 85 } }), 'a camera change changes the signature')
console.log(`previz-eval: ${n} checks passed`)
