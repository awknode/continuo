'use strict'
// Unit check (lane w23-pvlook, VID-049; study a design study): the pure numbers behind the Previz look.
//   (d) headroom: every framed size keeps air above the head (7-16 % of the frame height; the 85 mm CU had 5.9 %), the
//       CU still a close-up (head 0.5-2/3), the chin above the bottom edge;
//   (a) light: the rig follows the scene heading (INT NIGHT = a warm practical key with a cool fill; EXT DUSK = a low
//       warm sun; EXT DAY = a high neutral sun; EXT NIGHT = a cool moon), an exterior has a ground plane, the artist's
//       choice (set.light) wins over the heading, the key's side is known for every point;
//   (c) mannequin: one skeleton per pose (stand, sit, walk) with both feet on the floor, the head top at MANNEQUIN.top,
//       elbows and knees bent off the straight line, a walk's stride (feet apart along the facing), 17 named parts.
//   node checks/previz-look.cjs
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
const E = m.exports
let n = 0
const ok = (cond, what) => { assert.ok(cond, what); n++; console.log('ok:', what) }
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = a => { const l = Math.hypot(...a); return a.map(v => v / l) }
function project(cam, p) { const f = unit(sub(cam.at, cam.pos)), r = unit(cross(f, [0, 1, 0])), u = cross(r, f), d = sub(p, cam.pos), z = dot(d, f), t = Math.tan(cam.fov * Math.PI / 360); return { x: 0.5 + dot(d, r) / z / (t * cam.aspect) / 2, y: 0.5 - dot(d, u) / z / t / 2 } }

// ---- (d) headroom per size and lens
ok(typeof E.lightRig === 'function' && E.HEADROOM && E.SKELETON && Array.isArray(E.PARTS), 'previz-eval exports lightRig, HEADROOM, SKELETON and PARTS')
const MARA = { id: 'fig-0000000a', name: 'MARA', pos: [-0.6, 0], yaw: 0, pose: 'stand' }, KEEPER = { id: 'fig-0000000b', name: 'KEEPER', pos: [0.8, -1], yaw: -30, pose: 'sit' }
const set = { floor: { w: 8, d: 8 }, boxes: [], figures: [MARA, KEEPER], overrides: {} }
for (const size of ['CU', 'MCU', 'MCS', 'MS', 'MWS', 'FS']) for (const lens of [24, 35, 50, 85]) {
  const cam = E.evaluate(set, { id: 'x', camera: null, frame: { size, lens, text: 'ON MARA' } }, 0).camera
  const top = project(cam, [-0.6, 1.735, 0]), chin = project(cam, [-0.6, 1.505, 0])
  ok(top.y >= 0.07 && top.y <= 0.16 && chin.y <= 0.97, `${size} ${lens} mm: headroom ${(top.y * 100).toFixed(1)} % of the frame height (7-16 %), chin at ${chin.y.toFixed(2)}`)
  if (size === 'CU') ok(chin.y - top.y >= 0.5 && chin.y - top.y <= 0.667, `CU ${lens} mm: still a close-up, head ${((chin.y - top.y) * 100).toFixed(0)} % (50-67 %)`)
}
const sitCU = E.evaluate(set, { id: 'x', camera: null, frame: { size: 'CU', lens: 85, text: 'ON KEEPER' } }, 0).camera, st = project(sitCU, [0.8, 1.415, -1])
ok(st.y >= 0.07 && st.y <= 0.16, `the seated KEEPER's 85 mm CU keeps headroom too (${(st.y * 100).toFixed(1)} %)`)

// ---- (a) light from the heading
const rig = h => E.lightRig(h)
const warm = c => ((c >> 16) & 255) - (c & 255), lum = c => 0.2126 * ((c >> 16) & 255) + 0.7152 * ((c >> 8) & 255) + 0.0722 * (c & 255)
const intN = rig('INT. LIGHTHOUSE - NIGHT'), extDusk = rig('EXT. HARBOUR - DUSK'), extDay = rig('EXT. PIER - DAY'), extN = rig('EXT. LIGHTHOUSE - NIGHT'), cabin = rig('INT. FERRY CABIN - NIGHT')
ok(intN.id === 'int-night' && intN.key.point && warm(intN.key.color) >= 80 && warm(intN.fill.color) < 0, `INT NIGHT: a warm practical key (R-B ${warm(intN.key.color)}) at a point in the room and a cool window fill`)
const elev = k => Math.atan2(k.from[1], Math.hypot(k.from[0], k.from[2])) * 180 / Math.PI
ok(extDusk.id === 'ext-dusk' && !extDusk.key.point && elev(extDusk.key) <= 30 && warm(extDusk.key.color) >= 120 && extDusk.ground, `EXT DUSK: a low warm sun (elevation ${elev(extDusk.key).toFixed(0)}° <= 30, R-B ${warm(extDusk.key.color)}) and a ground plane`)
ok(extDay.id === 'ext-day' && elev(extDay.key) >= 45 && Math.abs(warm(extDay.key.color)) < 40 && lum(extDay.bg) > lum(extDusk.bg) && lum(extDusk.bg) > lum(extN.bg), 'EXT DAY: a high neutral sun; the sky darkens day > dusk > night')
ok(extN.id === 'ext-night' && warm(extN.key.color) < 0 && cabin.id === 'int-night', 'EXT NIGHT: a cool moon key; INT. FERRY CABIN - NIGHT is an interior night')
for (const h of ['INT. HOUSE - DAY', 'INT./EXT. CAR - DAY', 'I/E. CAR - NIGHT', 'EXT. ROOF - SUNSET', 'EXT. FIELD - MORNING', 'INT. ROOM', 'HARBOUR', ''])
  ok(E.TIMES.includes(rig(h).time) && rig(h).key && rig(h).fill && rig(h).rim && rig(h).hemi, `"${h}": a whole rig (${rig(h).id})`)
ok(rig('INT./EXT. CAR - DAY').id === 'int-day' && rig('EXT. ROOF - SUNSET').time === 'dusk' && rig('EXT. FIELD - MORNING').time === 'day' && rig('INT. ROOM').time === 'night' && rig('HARBOUR').id === 'int-night', 'heading words: INT./EXT. counts as interior, SUNSET = dusk, MORNING = day, no time indoors = night')
ok(E.lightRig('EXT. HARBOUR - DUSK', 'night').id === 'ext-night' && E.lightRig('EXT. HARBOUR - DUSK', 'auto').id === 'ext-dusk' && E.lightRig('INT. X - NIGHT', 'day').id === 'int-day' && E.lightRig('EXT. X - DAY', 'nope').id === 'ext-day', "the artist's light wins over the heading; auto and unknown follow the heading")
const ev = E.evaluate({ ...set, heading: 'EXT. HARBOUR - DUSK', light: 'night' }, { id: 'x', camera: null, frame: { size: 'MS', text: 'MARA' } }, 0)
ok(ev.light && ev.light.id === 'ext-night', 'evaluate carries the light of the set (heading + choice)')
const sig = l => E.frameSignature({ ...set, heading: 'EXT. HARBOUR - DUSK', light: l }, { id: 'x', camera: null, frame: { size: 'MS' } })
ok(sig('night') !== sig('auto') && sig('dusk') === sig('auto'), 'a light change makes a kept frame stale; the same light keeps it')
const kf = E.keyFrom(intN, 0, 0), kd = E.keyFrom(extDusk, 0, 0)
ok(Math.abs(Math.hypot(...kf) - 1) < 1e-9 && kf[0] > 0 && Math.abs(Math.hypot(...kd) - 1) < 1e-9 && kd[0] > 0, 'the key travels from frame left to right for the lamp and the dusk sun (shadow side = camera right)')

// ---- (c) mannequin skeletons
const S = E.SKELETON
for (const pose of ['stand', 'sit', 'walk', 'coil', 'lean']) {
  const k = S[pose], top = E.MANNEQUIN[pose].top
  ok(k && ['head', 'neck0', 'neck1', 'chest0', 'chest1', 'shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'wristL', 'wristR', 'pelvis', 'hipL', 'hipR', 'kneeL', 'kneeR', 'ankleL', 'ankleR'].every(j => Array.isArray(k[j]) && k[j].length === 3), `${pose}: every joint`)
  ok(Math.abs(k.head[1] + 0.115 - top) < 0.002, `${pose}: the head top is MANNEQUIN.top (${top})`)
  ok(Math.min(k.ankleL[1], k.ankleR[1]) <= 0.09 && Math.min(k.ankleL[1], k.ankleR[1]) >= 0.06, `${pose}: a foot on the floor`)
  const bend = (a, b, c) => { const u = unit(sub(a, b)), w = unit(sub(c, b)); return Math.acos(Math.max(-1, Math.min(1, dot(u, w)))) * 180 / Math.PI }
  ok(['L', 'R'].every(s => bend(k['shoulder' + s], k['elbow' + s], k['wrist' + s]) < 178 && bend(k['hip' + s], k['knee' + s], k['ankle' + s]) < 179.5), `${pose}: elbows and knees are joints (bent off the straight line)`)
  ok(k.shoulderL[0] < -0.15 && k.shoulderR[0] > 0.15, `${pose}: shoulders ${(k.shoulderR[0] - k.shoulderL[0]).toFixed(2)} m apart`)
}
ok(Math.abs(S.walk.ankleL[2] - S.walk.ankleR[2]) >= 0.4 && Math.sign(S.walk.wristL[2]) === -Math.sign(S.walk.ankleL[2]), `walk: a stride ${Math.abs(S.walk.ankleL[2] - S.walk.ankleR[2]).toFixed(2)} m, arms swing against the legs`)
// w39-p2-previz2: poses with intent: coil holds both hands in front at the waist (not hanging), lean puts a hand out to the side at hip height
ok(['L', 'R'].every(s => S.coil['wrist' + s][1] > 0.95 && S.coil['wrist' + s][2] > 0.25) && Math.abs(S.coil.hipL[1] - S.coil.hipR[1]) >= 0.02, 'coil: both hands in front at the waist, the hips tilt (weight on one leg)')
ok(S.lean.wristR[0] > 0.45 && S.lean.wristR[1] > 0.9 && Math.abs(S.lean.hipL[1] - S.lean.hipR[1]) >= 0.02, 'lean: a hand out on a rail at hip height, the hips tilt')
ok(S.sit.kneeL[2] - S.sit.hipL[2] >= 0.35 && Math.abs(S.sit.kneeL[1] - S.sit.hipL[1]) < 0.05, 'sit: thighs level and forward on the seat')
ok(E.PARTS.length === 17 && new Set(E.PARTS).size === 17 && E.PARTS.includes('nose'), 'the mannequin has 17 named parts, a nose for the face direction')
// ---- w23-pvlook2 item 6: Low reads (the page default and Hermes' block share the height rule): a Low MS on a standing
// figure stands at most at hip height and tilts up >= 8 deg with the MS headroom; High looks down
{
  const one = { floor: { w: 8, d: 8 }, boxes: [], figures: [{ id: 'fig-0000000a', name: 'MARA', pos: [0, 0], yaw: 0, pose: 'stand' }], overrides: {} }
  for (const lens of [35, 50]) {
    const c = E.evaluate(one, { id: 'x', camera: null, frame: { size: 'MS', lens, angle: 'low', text: 'ON MARA' } }, 0).camera
    const tilt = Math.atan2(c.at[1] - c.pos[1], Math.hypot(c.at[0] - c.pos[0], c.at[2] - c.pos[2])) * 180 / Math.PI
    const top = project(c, [0, 1.735, 0])
    ok(c.pos[1] <= 0.9 && tilt >= 8 && top.y >= 0.07 && top.y <= 0.16, `Low MS ${lens} mm: camera ${c.pos[1].toFixed(2)} m (<= 0.9), tilt up ${tilt.toFixed(1)} deg (>= 8), headroom ${(top.y * 100).toFixed(1)} %`)
    const hc = E.evaluate(one, { id: 'x', camera: null, frame: { size: 'MS', lens, angle: 'high', text: 'ON MARA' } }, 0).camera
    ok(hc.at[1] < hc.pos[1] - 0.3, `High MS ${lens} mm looks down (camera ${hc.pos[1].toFixed(2)} m, aim ${hc.at[1].toFixed(2)} m)`)
  }
  ok(E.figureTone(0) !== E.figureTone(1) && E.FIGURE_TONES.length >= 6 && E.figureTone(6) === E.figureTone(0), 'identity tones: neighbours differ, the list repeats after its end')
}
console.log(`previz-look: ${n} checks passed`)
