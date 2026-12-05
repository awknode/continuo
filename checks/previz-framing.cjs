'use strict'
// Unit check (lane w21-pv item 1): a new shot's default camera frames its figures by its Size with its lens, at eye
// level, looking at them, never inside a figure. Bundles desktop/film-suite/src/planning/previz-eval.js with esbuild
// and projects the mannequin's points (pure pinhole math, the same lookAt/FOV three.js uses) into the 16:9 frame:
//   head (top, chin, both sides) inside the frame with a margin for every size; the whole figure (feet to head)
//   inside for FS/WS/EWS; the head's share of the frame height grows ECU > CU > MCU > MS > WS; the camera's height is
//   the figure's eye level (Angle eye) and higher for High; the camera is >= 0.5 m from every figure; the 85 mm CU
//   (board shot 1.2) shows the head large and whole; a two shot keeps both heads in the frame.
//   node checks/previz-framing.cjs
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
const { evaluate, defaultCamera } = m.exports
assert.ok(typeof defaultCamera === 'function', 'previz-eval exports defaultCamera (a shot without a camera is framed by its size)')

let n = 0
const ok = (cond, what) => { assert.ok(cond, what); n++; console.log('ok:', what) }
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = a => { const l = Math.hypot(...a); return a.map(v => v / l) }
/** Project a world point through the evaluated camera -> [x, y] in 0..1 of the frame (y down), depth. */
function project(cam, p) {
  const f = unit(sub(cam.at, cam.pos)), r = unit(cross(f, [0, 1, 0])), u = cross(r, f)
  const d = sub(p, cam.pos), z = dot(d, f)
  const t = Math.tan(cam.fov * Math.PI / 360)
  return { x: 0.5 + dot(d, r) / z / (t * cam.aspect) / 2, y: 0.5 - dot(d, u) / z / t / 2, z }
}
// The mannequin's points (previz-render.js): stand head centre 1.62 (r .115), feet 0; sit head 1.3.
const headPts = (f, cam) => {
  const hy = f.pose === 'sit' ? 1.3 : 1.62, [x, z] = f.pos
  const f2 = unit(sub(cam.at, cam.pos)), r = unit(cross(f2, [0, 1, 0]))
  return [[x, hy + 0.115, z], [x, hy - 0.115, z], [x + r[0] * 0.115, hy, z + r[2] * 0.115], [x - r[0] * 0.115, hy, z - r[2] * 0.115]]
}
const inside = (pts, cam, margin) => pts.map(p => project(cam, p)).every(q => q.z > 0 && q.x >= margin && q.x <= 1 - margin && q.y >= margin && q.y <= 1 - margin)
const headShare = (f, cam) => { const q = headPts(f, cam).map(p => project(cam, p)); return q[1].y - q[0].y }

const MARA = { id: 'fig-0000000a', name: 'MARA', element: 'el-0000000a', pos: [-0.6, 0], yaw: 0, pose: 'stand' }
const KEEPER = { id: 'fig-0000000b', name: 'KEEPER', element: null, pos: [0.8, -1], yaw: -30, pose: 'sit' }
const set = { floor: { w: 8, d: 8 }, boxes: [{ id: 'bx-0000000a', name: 'Back wall', pos: [0, 1.4, -3], size: [8, 2.8, 0.15], yaw: 0 }], figures: [MARA, KEEPER], overrides: {} }
const shot = (size, extra = {}) => ({ id: 'sh-0000000a', camera: null, frame: { size, lens: 35, text: 'ON MARA', ...extra } })
const far = (cam, figs) => figs.every(f => Math.hypot(f.pos[0] - cam.pos[0], f.pos[1] - cam.pos[2]) >= 0.5)

const sizes = ['ECU', 'CU', 'MCU', 'MCS', 'MS', 'MWS', 'FS', 'WS', 'EWS']
const share = {}
for (const size of sizes) {
  for (const lens of [24, 35, 50, 85]) {
    const sh = shot(size, { lens })
    const cam = evaluate(set, sh, 0).camera
    const margin = size === 'ECU' ? 0.0 : 0.03
    // ECU fills the frame with the face: the eyes (head centre) inside; every other size: the whole head inside.
    const pts = size === 'ECU' ? [[MARA.pos[0], 1.62, MARA.pos[1]]] : headPts(MARA, cam)
    ok(inside(pts, cam, margin), `${size} ${lens} mm: MARA's head inside the frame with ${margin * 100} % margin`)
    if (['FS', 'WS', 'EWS'].includes(size)) ok(inside([[MARA.pos[0], 0.02, MARA.pos[1]], [MARA.pos[0], 1.735, MARA.pos[1]]], cam, 0.03), `${size} ${lens} mm: the whole figure (feet to head) inside`)
    ok(far(cam, set.figures), `${size} ${lens} mm: the camera is never inside a figure (>= 0.5 m from each)`)
    ok(Math.abs(cam.pos[1] - 1.6) < 1e-6, `${size} ${lens} mm: eye level (camera at MARA's eyes, 1.6 m)`)
    if (lens === 35) share[size] = headShare(MARA, cam)
  }
}
ok(share.ECU > share.CU && share.CU > share.MCU && share.MCU > share.MS && share.MS > share.FS && share.FS > share.WS && share.WS > share.EWS,
  `the head's share of the frame height falls from ECU to EWS ${JSON.stringify(Object.fromEntries(Object.entries(share).map(([k, v]) => [k, Number(v.toFixed(3))])))}`)
ok(share.CU >= 0.3 && share.CU <= 0.75, `CU: the head is 30-75 % of the frame height (${share.CU.toFixed(3)})`)
// Board shot 1.2: 85 mm, CU, on the KEEPER (seated): a readable close shot of his head.
const k12 = evaluate(set, { id: 'sh-0000000b', camera: null, frame: { size: 'CU', lens: 85, text: 'ANGLE ON THE KEEPER' } }, 0).camera
ok(inside(headPts(KEEPER, k12), k12, 0.05) && headShare(KEEPER, k12) > 0.3 && Math.abs(k12.pos[1] - 1.28) < 1e-6 && far(k12, set.figures),
  `85 mm CU on the KEEPER: his whole head inside, ${(headShare(KEEPER, k12) * 100).toFixed(0)} % of the frame height, at his seated eye level`)
const front = project(k12, [KEEPER.pos[0], 1.3, KEEPER.pos[1]])
ok(Math.abs(front.x - 0.5) < 0.2, `the close shot looks at him (head ${front.x.toFixed(2)} across the frame)`)
// The elements decide before the names: a shot naming MARA's element frames MARA even when the text names the KEEPER.
const byEl = evaluate(set, { id: 'x', camera: null, frame: { size: 'CU', lens: 50, text: 'KEEPER', elements: [{ id: 'el-0000000a' }] } }, 0).camera
ok(Math.abs(project(byEl, [MARA.pos[0], 1.62, MARA.pos[1]]).x - 0.5) < 0.2, 'a shot\'s element picks its figure before a name in its line')
// A two shot (no name): both heads in the frame.
const two = evaluate(set, { id: 'x', camera: null, frame: { size: 'MS', lens: 35, text: 'THE ROOM', type: 'two_shot' } }, 0).camera
ok(inside(headPts(MARA, two), two, 0.03) && inside(headPts(KEEPER, two), two, 0.03) && far(two, set.figures), 'a two shot keeps both heads inside the frame')
// High angle: above the eyes, still looking at the figure.
const hi = evaluate(set, shot('MS', { angle: 'high' }), 0).camera
ok(hi.pos[1] > 2.0 && inside(headPts(MARA, hi), hi, 0.03), 'High: the camera above eye level, the head still inside')
// A Movement gives an End that stays outside the figures; a stored camera always wins.
const dol = defaultCamera(set, shot('WS', { move: 'dolly_in' }))
ok(dol.end && Math.hypot(dol.end.pos[0] - MARA.pos[0], dol.end.pos[2] - MARA.pos[1]) >= 0.5 && Math.hypot(dol.end.pos[0] - MARA.pos[0], dol.end.pos[2] - MARA.pos[1]) < Math.hypot(dol.start.pos[0] - MARA.pos[0], dol.start.pos[2] - MARA.pos[1]), 'Dolly in: an End closer to the figure, never inside it')
const stored = { lens_mm: 50, start: { pos: [3, 1, 3], at: [0, 1, 0] } }
ok(JSON.stringify(evaluate(set, { id: 'x', camera: stored, frame: { size: 'CU' } }, 0).camera.pos) === '[3,1,3]', 'a stored camera (the shot record) is never replaced by the default')
ok(defaultCamera({ ...set, figures: [] }, shot('CU')) === null, 'no figure: no default framing')
// ---- Lane w22-pv item 3 (the usual size chart; maintainer acceptance: the 85 mm CU read as an MCU): the head's share
// of the frame height (top of the head to the chin, 0.23 m) per size at every lens, the chin above the bottom edge for a
// CU, the top of the head inside. Bands: ECU > 0.7 (the face fills the frame); CU 1/2-2/3; MCU 0.36-0.48 (chest up);
// MCS 0.28-0.36; MS 0.2-0.3 (waist up); MWS 0.14-0.21; FS / WS hold the whole figure (above).
const BANDS = { CU: [0.5, 0.667], MCU: [0.36, 0.48], MCS: [0.28, 0.36], MS: [0.2, 0.3], MWS: [0.14, 0.21] }
for (const [size, [lo, hi]] of Object.entries(BANDS)) {
  for (const lens of [24, 35, 50, 85]) {
    const cam = evaluate(set, shot(size, { lens }), 0).camera
    const q = headPts(MARA, cam).map(p => project(cam, p)), h = q[1].y - q[0].y
    ok(h >= lo && h <= hi && q[0].y >= 0.02 && q[1].y <= 0.97, `${size} ${lens} mm: head ${(h * 100).toFixed(0)} % of the frame height (band ${lo * 100}-${(hi * 100).toFixed(0)} %), top inside, chin above the bottom edge (${q[1].y.toFixed(2)})`)
  }
}
// The owner's shot 1.2: CU 85 mm on the FERRYMAN standing next to INES (Sample film): a close-up, not an MCU.
const ferry = { floor: { w: 8, d: 8 }, boxes: [], overrides: {}, figures: [{ id: 'fig-00000001', name: 'INES', pos: [-0.6, 0], yaw: 0, pose: 'stand' }, { id: 'fig-00000002', name: 'FERRYMAN', pos: [0.6, 0], yaw: 0, pose: 'stand' }] }
const c12 = evaluate(ferry, { id: 'x', camera: null, frame: { size: 'CU', lens: 85, text: 'CLOSE ON THE FERRYMAN' } }, 0).camera
const f12 = headPts(ferry.figures[1], c12).map(p => project(c12, p)), s12 = f12[1].y - f12[0].y
ok(s12 >= 0.5 && s12 <= 0.667 && f12[1].y <= 0.97 && Math.abs((f12[2].x + f12[3].x) / 2 - 0.5) < 0.15 && far(c12, ferry.figures),
  `85 mm CU CLOSE ON THE FERRYMAN: his head ${(s12 * 100).toFixed(0)} % of the frame height, chin at ${f12[1].y.toFixed(2)}, centred, camera clear of both figures`)
console.log(`previz-framing: ${n} checks passed`)
