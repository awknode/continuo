// The one pure evaluation of a previz shot (lane w20-plan2, contract 5 of the owner's architecture review): the live
// view, the strip cells, Keep frame and the normal-map guide export all call evaluate(scene, shot, t) and nothing else
// decides where the camera and the figures are. No three.js, no DOM: plain numbers in, plain numbers out, so a node
// unit (checks/previz-eval.cjs) proves it and the export samples exactly what the view shows.
// Conventions (DESIGN.md "Previz"): metres, y up, right-handed; yaw in degrees, 0 faces +z; lens on a 36 mm wide sensor
// unless the camera says otherwise; aspect "w:h".

const DEFAULT_CAMERA = { lens_mm: 35, sensor_w_mm: 36, aspect: '16:9', roll_deg: 0, start: { pos: [0, 1.6, 4.5], at: [0, 1.2, 0] } }

const lerp = (a, b, k) => a + (b - a) * k
const lerp3 = (a, b, k) => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)]
/** Ease in and out (smoothstep) so a dolly starts and lands softly, like a grip move. */
const ease = t => t * t * (3 - 2 * t)

function aspectOf(camera) {
  const m = /^(\d+):(\d+)$/.exec(String((camera && camera.aspect) || '16:9'))
  return m ? Number(m[1]) / Number(m[2]) : 16 / 9
}
/** Vertical field of view in degrees for a lens on a sensor of the given width at the given aspect. */
function vfov(lensMm, sensorWmm, aspect) {
  const sensorH = sensorWmm / aspect
  return (2 * Math.atan(sensorH / 2 / lensMm) * 180) / Math.PI
}
/** Sample times for an export of n frames: end-inclusive (the first frame is Start, the last is End). */
function sampleTimes(n) {
  if (!(n >= 1)) return []
  if (n === 1) return [0]
  return Array.from({ length: n }, (_, i) => i / (n - 1))
}

// ---- Default framing (lane w21-pv item 1; board 6a/pv3d.js: every shot camera frames its figure by its size; Shot
// Designer / FrameForge "frame the subject"). A shot without a stored camera gets one from its record: the figures it
// names (shot elements -> figure.element, else names in the shot line, else the first figure for a Single / close
// size, else all), the span its Size shows (metres from the top of the head down), the lens' field of view, the
// figure's eye level, in front of the way they face (15 degrees off axis), never within 0.5 m of any figure.
const MANNEQUIN = { stand: { top: 1.735, eye: 1.6 }, sit: { top: 1.415, eye: 1.28 }, walk: { top: 1.735, eye: 1.6 }, coil: { top: 1.715, eye: 1.58 }, lean: { top: 1.725, eye: 1.59 } }
// Lane w23-pvlook (VID-049; study: UE mannequin, FrameForge / Cine Tracer posable actors): the neutral articulated
// mannequin's joints per pose, in metres, feet on the floor, facing +z. The renderer draws limbs between joints; the
// unit check proves the anatomy (both feet on the floor, head top = MANNEQUIN.top, a walk's stride).
const J = (o, dy = 0, dz = 0) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, [v[0], v[1] + dy, v[2] + dz]]))
const UPPER = { neck0: [0, 1.44, 0], neck1: [0, 1.53, 0], head: [0, 1.62, 0], chest0: [0, 1.06, 0], chest1: [0, 1.36, 0], shoulderL: [-0.2, 1.38, 0], shoulderR: [0.2, 1.38, 0] }
const SKELETON = {
  stand: { ...UPPER, pelvis: [0, 0.96, 0], hipL: [-0.1, 0.92, 0], hipR: [0.1, 0.92, 0], kneeL: [-0.1, 0.5, 0.015], kneeR: [0.1, 0.5, 0.015], ankleL: [-0.1, 0.08, 0], ankleR: [0.1, 0.08, 0],
    elbowL: [-0.24, 1.1, -0.01], elbowR: [0.24, 1.1, -0.01], wristL: [-0.25, 0.85, 0.03], wristR: [0.25, 0.85, 0.03] },
  walk: { ...UPPER, pelvis: [0, 0.95, 0], hipL: [-0.1, 0.91, 0], hipR: [0.1, 0.91, 0], kneeL: [-0.1, 0.5, 0.16], kneeR: [0.1, 0.49, -0.06], ankleL: [-0.1, 0.08, 0.22], ankleR: [0.1, 0.13, -0.27],
    elbowL: [-0.24, 1.11, -0.11], elbowR: [0.24, 1.11, 0.11], wristL: [-0.25, 0.87, -0.19], wristR: [0.25, 0.88, 0.2] },
  sit: { ...J(UPPER, -0.32, -0.06), pelvis: [0, 0.57, -0.05], hipL: [-0.1, 0.53, -0.02], hipR: [0.1, 0.53, -0.02], kneeL: [-0.1, 0.53, 0.4], kneeR: [0.1, 0.53, 0.4], ankleL: [-0.1, 0.08, 0.43], ankleR: [0.1, 0.08, 0.43],
    elbowL: [-0.24, 0.8, 0.1], elbowR: [0.24, 0.8, 0.1], wristL: [-0.2, 0.66, 0.32], wristR: [0.2, 0.66, 0.32] },
  // w39-p2-previz2 (bench 1.3: "arms hang straight down"; FrameForge / Cine Tracer pose libraries): poses with intent.
  // coil: weight on the right leg (the left knee eased forward), both hands in front at the waist working a coil of
  // rope (the renderer puts the coil in the hands); lean: weight on the left leg, the right hand out on a rail at hip
  // height, the left hand at the hip.
  coil: { ...J(UPPER, -0.02, 0.03), pelvis: [0.02, 0.95, 0], hipL: [-0.08, 0.9, 0], hipR: [0.12, 0.93, 0], kneeL: [-0.11, 0.49, 0.09], kneeR: [0.12, 0.5, 0.01], ankleL: [-0.15, 0.08, 0.07], ankleR: [0.12, 0.08, -0.02],
    elbowL: [-0.24, 1.1, 0.1], elbowR: [0.24, 1.12, 0.1], wristL: [-0.1, 1.08, 0.33], wristR: [0.12, 1.16, 0.31] },
  lean: { ...J(UPPER, -0.01, 0), pelvis: [-0.03, 0.95, 0], hipL: [-0.13, 0.92, 0], hipR: [0.07, 0.9, 0], kneeL: [-0.12, 0.5, 0.01], kneeR: [0.13, 0.49, 0.08], ankleL: [-0.12, 0.08, 0], ankleR: [0.2, 0.08, 0.1],
    elbowL: [-0.32, 1.12, -0.05], elbowR: [0.38, 1.18, 0.02], wristL: [-0.19, 0.98, 0.04], wristR: [0.52, 0.98, 0.06] }
}
// Lane w23-pvlook2 item 4 (maintainer review): a quiet identity cue per figure, a band at the waist in
// one of these tones by the figure's order in the set; the Plan marks the figure with the same tone. Picture content.
const FIGURE_TONES = [0x5f8fbf, 0xc0704f, 0x6fa36a, 0xb59a4a, 0x8a6fb0, 0x4fa3a3]
const figureTone = i => FIGURE_TONES[((i % FIGURE_TONES.length) + FIGURE_TONES.length) % FIGURE_TONES.length]
/** Lane w39-p2-previz (bench 2.1: Ines wore the Ferryman's blue in a scene of her own): a figure keeps its tone in every
 *  scene, picked from its character (element, else name); two figures of one set never share one (the later takes the
 *  next free tone). A figure without either keeps its order's tone. */
function figureTones(figures) {
  const hueOf = c => { const r = ((c >> 16) & 255) / 255, g = ((c >> 8) & 255) / 255, b = (c & 255) / 255, M = Math.max(r, g, b), d = M - Math.min(r, g, b)
    if (!d) return 0; const h = M === r ? ((g - b) / d) % 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4; return (h * 60 + 360) % 360 }
  const gap = (a, b) => Math.abs(((hueOf(FIGURE_TONES[a]) - hueOf(FIGURE_TONES[b]) + 540) % 360) - 180)
  const used = []
  return (figures || []).map((f, i) => {
    const key = String((f && (f.element || f.name)) || '')
    let h = 0
    for (let c = 0; c < key.length; c++) h = (Math.imul(h, 31) + key.charCodeAt(c)) >>> 0
    const own = key ? h % FIGURE_TONES.length : i % FIGURE_TONES.length
    // the character's own tone, unless it sits within 90 degrees of hue of a tone already in this set (bench: green
    // and ochre read alike under dusk light): then the free tone farthest in hue from those used
    let k = own
    if (used.includes(k) || used.some(u => gap(u, k) < 90)) {
      const free = FIGURE_TONES.map((_, j) => j).filter(j => !used.includes(j))
      k = free.length ? free.reduce((best, j) => (Math.min(...used.map(u => gap(u, j))) > Math.min(...used.map(u => gap(u, best))) ? j : best), free[0]) : own
    }
    used.push(k)
    return FIGURE_TONES[k]
  })
}
/** The named parts every mannequin has (the renderer reports them per figure; a page step counts them). */
const PARTS = ['head', 'nose', 'neck', 'chest', 'pelvis', 'upperArmL', 'upperArmR', 'forearmL', 'forearmR', 'handL', 'handR', 'thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR']

// Lane w23-pvlook (study: FrameForge "sun position and key brightness", Cine Tracer time of day and windows as the
// light's aperture; board 6a / pv3d.js: a warm practical key, a cool window fill): the light of a set follows its scene
// heading (INT / EXT and the time after the last dash) unless the artist picked a time (set.light). Pure numbers: the
// renderer builds lights from this, the unit check pins it. Positions in metres around the set's centre; ``key.point``
// = a practical (a lamp in the room), else a sun / moon direction (from that point toward the centre).
const TIMES = ['day', 'dawn', 'dusk', 'night']
function headingLight(heading) {
  const h = String(heading || '').toUpperCase()
  const ext = /^\s*(EXT|E\/I)\b/.test(h) && !/^\s*(INT\.?\s*\/\s*EXT|I\/E)\b/.test(h) ? true : /^\s*(INT|I\/E)\b/.test(h) ? false : null
  const m = /(DAWN|SUNRISE|MORNING|DAY|NOON|AFTERNOON|DUSK|SUNSET|EVENING|MAGIC HOUR|NIGHT|MIDNIGHT)\b[^-–—]*$/.exec(h)
  const word = m ? m[1] : ''
  const time = /DAWN|SUNRISE/.test(word) ? 'dawn' : /DUSK|SUNSET|EVENING|MAGIC/.test(word) ? 'dusk' : /NIGHT/.test(word) ? 'night' : word ? 'day' : null
  return { ext: ext === true, time: time || (ext === true ? 'day' : 'night') }
}
function lightRig(heading, choice = 'auto') {
  const auto = headingLight(heading)
  const time = TIMES.includes(choice) ? choice : auto.time, ext = auto.ext
  const id = `${ext ? 'ext' : 'int'}-${time}`
  // w23-pvlook2 (maintainer review; board 6a):
  // one raking hard key low enough that the figures throw their shadow onto the back wall, little ambient (the shadow
  // side stays dark), a rim from behind on the key's opposite side, neutral grey clay (``clay``) lighter than the darker
  // grey set (``wall``/``floor``), and for an exterior a sky gradient (``sky`` zenith / horizon on the sun side / away).
  const RIGS = {
    // interiors: a practical lamp (warm, hard shadow) front left, a window (cool) back right, a cool rim from behind
    'int-night': { bg: 0x121318, fog: [9, 22], hemi: [0x6d7a96, 0x2b241e, 0.32], key: { color: 0xffbf7a, intensity: 34, point: [-2.3, 1.55, 1.1], distance: 12, decay: 1.6 }, fill: { color: 0x7d97d6, intensity: 0.5, from: [3.6, 2.6, -3.8] }, rim: { color: 0x9fb4e6, intensity: 2.2, from: [4, 3, -6] }, wall: 0x67676a, floor: 0x4f4d4b, clay: 0xc4c4c4 },
    'int-dusk': { bg: 0x17181d, fog: [9, 22], hemi: [0x7a7f96, 0x30281f, 0.5], key: { color: 0xffcc99, intensity: 3.6, from: [-4, 2.2, 6] }, fill: { color: 0x8299cf, intensity: 0.6, from: [4, 2.4, -2] }, rim: { color: 0xa9b6dc, intensity: 2.2, from: [4, 3, -6] }, wall: 0x67676a, floor: 0x524f4c, clay: 0xc4c4c4 },
    'int-dawn': { bg: 0x1a1b20, fog: [9, 22], hemi: [0x8a90a6, 0x332b24, 0.4], key: { color: 0xffc9a0, intensity: 3.5, from: [-4, 2.4, 6] }, fill: { color: 0x8aa0d0, intensity: 0.6, from: [4, 2.4, -2] }, rim: { color: 0xb6c2e0, intensity: 2.2, from: [4, 3, -6] }, wall: 0x6a6a6d, floor: 0x55524f, clay: 0xc4c4c4 },
    'int-day': { bg: 0x23252a, fog: [10, 26], hemi: [0xb3bccc, 0x4a4239, 0.55], key: { color: 0xfff1de, intensity: 3.4, from: [-4, 3.2, 6] }, fill: { color: 0xc7d3ea, intensity: 0.6, from: [4.2, 2.6, -1.5] }, rim: { color: 0xffffff, intensity: 1.8, from: [4, 3.4, -6] }, wall: 0x737376, floor: 0x5a5754, clay: 0xc8c8c8 },
    // exteriors: a sun (or the moon) that throws long shadows across the ground and onto the wall; the sky a gradient
    'ext-day': { bg: 0x8d9db3, fog: [40, 160], hemi: [0xbfd2ee, 0x5c5246, 0.7], key: { color: 0xfff3e2, intensity: 3.8, from: [-4, 9, 5] }, fill: { color: 0xb8cbea, intensity: 0.6, from: [5, 3, -2] }, rim: { color: 0xffffff, intensity: 1.6, from: [4, 5, -6] }, wall: 0x6e6e72, floor: 0x5f5c58, ground: 0x585550, clay: 0xc8c8c8, sky: [0x6d8fc4, 0xdfe3ea, 0xbccbe0] },
    'ext-dawn': { bg: 0x4a5068, fog: [9, 30], hemi: [0x95a0c4, 0x4a3c34, 0.85], key: { color: 0xffdcc0, intensity: 4.2, from: [-4, 1.9, 5] }, fill: { color: 0x8aa0dc, intensity: 0.45, from: [3, 2, 6] }, rim: { color: 0xc0d0ff, intensity: 2.4, from: [1.5, 2.6, -6] }, wall: 0x5e5e61, floor: 0x585553, ground: 0x4b4846, clay: 0xc4c4c4, sky: [0x2c3654, 0xd09468, 0x6a6e90] },
    'ext-dusk': { bg: 0x2c3448, fog: [9, 30], hemi: [0x7d8db8, 0x4a3c30, 0.8], key: { color: 0xffc07e, intensity: 4.4, from: [-4, 1.9, 5] }, fill: { color: 0x7d95d8, intensity: 0.45, from: [3, 2, 6] }, rim: { color: 0xb8ccff, intensity: 2.6, from: [1.5, 2.6, -6] }, wall: 0x545458, floor: 0x575451, ground: 0x494643, clay: 0xc4c4c4, sky: [0x1a2240, 0xc8703c, 0x585a7c] },
    'ext-night': { bg: 0x0b0e15, fog: [20, 90], hemi: [0x34405e, 0x141210, 0.4], key: { color: 0x9fb6ec, intensity: 2.2, from: [5, 7, 3] }, fill: { color: 0xffb877, intensity: 0.25, from: [-5, 2, 2] }, rim: { color: 0xb6c6f0, intensity: 1.8, from: [-4, 4, -6] }, wall: 0x4f5157, floor: 0x45433f, ground: 0x363431, clay: 0xbcbcbc, sky: [0x070a12, 0x1c2438, 0x141b2c] }
  }
  return { id, ext, time, auto: !TIMES.includes(choice), ...RIGS[id] }
}
/** Where the key comes from for a point (a practical: from the lamp; a sun: its direction), unit vector on the floor. */
function keyFrom(rig, x, z) {
  const k = rig.key, dx = k.point ? x - k.point[0] : -k.from[0], dz = k.point ? z - k.point[2] : -k.from[2], l = Math.hypot(dx, dz) || 1
  return [dx / l, dz / l]
}
// Lane w23-pvlook item (d) (owner read: the 85 mm CU had no headroom): the air above the head, as a share of the frame
// height, per size (the usual chart: a close-up keeps a little air, a medium more; ECU crops the head; FS/WS show the
// whole figure and centre it).
const HEADROOM = { CU: 0.08, MCU: 0.1, MCS: 0.1, MS: 0.1, MWS: 0.1, FS: 0.08 }
const FIG_CLEAR_M = 0.5
const CLOSE = new Set(['ECU', 'CU', 'MCU', 'INSERT'])
/** The vertical span a size frames, in metres from the top of the head down (headroom included). Lane w22-pv item 3
 *  (the usual size chart, head = 0.23 m top to chin): CU head 0.62 of the frame, chin above the bottom edge; MCU chest up
 *  (0.41); MCS mid chest (0.32); MS waist up (0.26); MWS knees up (0.18). The backend's block uses the same table. */
const SPAN = { ECU: 0.18, CU: 0.37, MCU: 0.56, INSERT: 0.34, MCS: 0.72, MS: 0.9, MWS: 1.3 }
function sizeSpan(size, top) {
  const fixed = SPAN
  if (size in fixed) return Math.min(fixed[size], top + 0.15)
  return top * ({ FS: 1.16, WS: 2.1, EWS: 4.2 }[size] || 0.98 / 1.735)
}
/** The width a size frames around one figure (shoulders plus air); a group adds its spread. */
const sizeWidth = size => ({ ECU: 0.26, CU: 0.42, MCU: 0.62, INSERT: 0.4 }[size] || 0.8)
const figTop = f => (MANNEQUIN[f.pose] || MANNEQUIN.stand).top
const figEye = f => (MANNEQUIN[f.pose] || MANNEQUIN.stand).eye
function placedFigures(scene, shot) {
  const s = scene || {}
  const over = (shot && s.overrides && s.overrides[shot.id]) || {}
  return (s.figures || []).map(f => ({ ...f, ...(over[f.id] || {}), pos: ((over[f.id] && over[f.id].pos) || f.pos).slice() }))
}
/** The figures a shot is about: its elements, else the names in its line, else the first (Single / close) or all. */
function assignedFigures(figures, frame) {
  const fr = frame || {}
  const els = new Set((fr.elements || []).map(e => e && (e.id || e.key)).filter(Boolean))
  let hit = figures.filter(f => f.element && els.has(f.element))
  if (!hit.length) {
    const text = String(fr.text || '').toUpperCase()
    hit = figures.filter(f => f.name && new RegExp(`(^|[^A-Z0-9])${String(f.name).toUpperCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^A-Z0-9]|$)`).test(text))
  }
  if (!hit.length) hit = fr.type === 'single' || CLOSE.has(fr.size) ? figures.slice(0, 1) : figures.slice()
  return CLOSE.has(fr.size) ? hit.slice(0, 1) : hit
}
const r3 = v => Math.round(v * 1000) / 1000
/**
 * defaultCamera(scene, shot) -> a camera in the shot record's shape framed by the shot's ``frame`` {size, angle, lens,
 * move, type, text, elements}; null when the set has no figure (the view then uses DEFAULT_CAMERA).
 */
function defaultCamera(scene, shot) {
  const frame = (shot && shot.frame) || {}
  const figures = placedFigures(scene, shot)
  const subject = assignedFigures(figures, frame)
  if (!subject.length) return null
  const lens = Number(frame.lens) || DEFAULT_CAMERA.lens_mm, aspect = 16 / 9, size = frame.size || 'MS'
  const v = vfov(lens, 36, aspect) * Math.PI / 180, h = 2 * Math.atan(Math.tan(v / 2) * aspect)
  const cx = subject.reduce((a, f) => a + f.pos[0], 0) / subject.length, cz = subject.reduce((a, f) => a + f.pos[1], 0) / subject.length
  let fx = subject.reduce((a, f) => a + Math.sin((f.yaw || 0) * Math.PI / 180), 0), fz = subject.reduce((a, f) => a + Math.cos((f.yaw || 0) * Math.PI / 180), 0)
  if (Math.hypot(fx, fz) < 0.3 * subject.length && subject.length > 1) {
    // facing each other: the camera looks across the line between them, from the room's front (+z)
    const dx = subject[1].pos[0] - subject[0].pos[0], dz = subject[1].pos[1] - subject[0].pos[1]
    fx = -dz; fz = dx; if (fz < 0) { fx = -fx; fz = -fz }
  }
  const n = Math.hypot(fx, fz) || 1; fx /= n; fz /= n
  const top = Math.max(...subject.map(figTop)), low = Math.min(...subject.map(figTop)), eye = figEye(subject[0])
  const vSpan = sizeSpan(size, top) + (top - low)
  const aimY = Math.max(top * 0.45, top + vSpan * 0.06 - vSpan / 2)
  // w23-pvlook2 item 6 (maintainer review): the same height rule as Hermes' block (previz.py
  // block): from the size's reference height (where a level camera of that size aims), Low 0.8 m below it (min 0.35 m),
  // High 1.2 m above, Overhead 3 m above; the aim then keeps the size's headroom (aimAt), so a Low looks up at the figure
  // (the page used eye - 0.7 m, Hermes' block ref - 0.8 m: one shot, two heights).
  const refY = size in HEADROOM ? Math.max(top * 0.45, top - sizeSpan(size, top) * (0.5 - HEADROOM[size])) : size in SPAN ? Math.max(top * 0.45, top + sizeSpan(size, top) * 0.06 - sizeSpan(size, top) / 2) : 1.2
  const camY = { high: refY + 1.2, low: Math.max(0.35, refY - 0.8), overhead: refY + 3.0, ground: 0.25 }[frame.angle] ?? eye
  // The points the frame must hold: each subject's head (top, both sides) and the lowest point its size shows.
  const keyPts = (rx, rz) => subject.flatMap(f => { const t = figTop(f), w = sizeWidth(size) / 2, b = Math.max(0.02, t - sizeSpan(size, t) * 0.92)
    if (size === 'ECU') return [[f.pos[0], figEye(f), f.pos[1]]]
    return [[f.pos[0], t, f.pos[1]], [f.pos[0] + rx * w, t - 0.12, f.pos[1] + rz * w], [f.pos[0] - rx * w, t - 0.12, f.pos[1] - rz * w], [f.pos[0], b, f.pos[1]]] })
  const fits = (pos, at, pts) => {
    const fw = [at[0] - pos[0], at[1] - pos[1], at[2] - pos[2]], fl = Math.hypot(...fw); const f = fw.map(x => x / fl)
    const rl = Math.hypot(f[2], f[0]) || 1, r = [-f[2] / rl, 0, f[0] / rl], u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]]
    // w22-pv item 3: a close size keeps its small headroom (a 0.9 margin pushed every CU back to an MCU)
    const tv = Math.tan(v / 2), th = tv * aspect, mg = CLOSE.has(size) ? 0.98 : 0.9
    return pts.every(p => { const d = [p[0] - pos[0], p[1] - pos[1], p[2] - pos[2]], z = d[0] * f[0] + d[1] * f[1] + d[2] * f[2]
      return z > 0.05 && Math.abs((d[0] * r[0] + d[2] * r[2]) / z) <= th * mg && Math.abs((d[0] * u[0] + d[1] * u[1] + d[2] * u[2]) / z) <= tv * mg })
  }
  const tryAt = off => {
    const a = Math.atan2(fx, fz) + off * Math.PI / 180, dx = Math.sin(a), dz = Math.cos(a)
    const rx = dz, rz = -dx // the camera's right on the floor
    const across = subject.map(f => (f.pos[0] - cx) * rx + (f.pos[1] - cz) * rz), deep = subject.map(f => (f.pos[0] - cx) * dx + (f.pos[1] - cz) * dz)
    const hSpan = Math.max(...across) - Math.min(...across) + sizeWidth(size)
    let dist = Math.max(vSpan / (2 * Math.tan(v / 2)), hSpan / (2 * Math.tan(h / 2)))
    dist = Math.max(dist, Math.max(...deep) + FIG_CLEAR_M + (CLOSE.has(size) ? 0.02 : 0.1)) // w22-pv: a close lens may come in to the clearance
    if (frame.angle === 'overhead') dist *= 0.35
    // w23-pvlook (d): a size with a headroom aims so the top of the head sits that share below the frame's top edge
    const aimAt = d => { if (!(size in HEADROOM) || frame.angle === 'overhead') return [cx, aimY, cz]
      const up = Math.atan2(top - camY, d) - Math.atan((0.5 - HEADROOM[size]) * 2 * Math.tan(v / 2))
      return [cx, camY + Math.tan(up) * d, cz] }
    const pts = keyPts(rx, rz)
    // perspective (a near figure, a tilt) can push a point out: back off until every key point is inside
    for (let i = 0; i < 40 && !fits([cx + dx * dist, camY, cz + dz * dist], aimAt(dist), pts); i++) dist *= 1.06
    const pos = [cx + dx * dist, camY, cz + dz * dist], at = aimAt(dist)
    const clear = figures.every(f => Math.hypot(f.pos[0] - pos[0], f.pos[1] - pos[2]) >= FIG_CLEAR_M)
    return { pos, at, dist, dx, dz, rx, rz, clear }
  }
  let k = null
  for (const off of subject.length > 1 ? [0, 20, -20, 40, -40, 65, -65] : [15, -15, 35, -35, 60, -60, 90, -90]) { k = tryAt(off); if (k.clear) break }
  const start = { pos: k.pos.map(r3), at: k.at.map(r3) }
  const aimH = k.at[1]
  const cam = { lens_mm: lens, sensor_w_mm: 36, aspect: '16:9', roll_deg: frame.angle === 'dutch' ? 12 : 0, start }
  const p = k.pos, d = k.dist
  const end = {
    dolly_in: { pos: [cx + k.dx * Math.max(FIG_CLEAR_M + 0.15, d * 0.55), p[1], cz + k.dz * Math.max(FIG_CLEAR_M + 0.15, d * 0.55)] },
    dolly_out: { pos: [cx + k.dx * d * 1.6, p[1], cz + k.dz * d * 1.6] },
    zoom: { pos: [cx + k.dx * Math.max(FIG_CLEAR_M + 0.15, d * 0.6), p[1], cz + k.dz * Math.max(FIG_CLEAR_M + 0.15, d * 0.6)] },
    truck: { pos: [p[0] + k.rx * 1.2, p[1], p[2] + k.rz * 1.2], at: [cx + k.rx * 1.2, aimH, cz + k.rz * 1.2] },
    pedestal: { pos: [p[0], p[1] + 0.6, p[2]], at: [cx, aimH + 0.6, cz] },
    crane: { pos: [p[0] + k.dx * 0.6, p[1] + 1.8, p[2] + k.dz * 0.6] },
    arc: (() => { const a = Math.atan2(k.dx, k.dz) + 0.6; return { pos: [cx + Math.sin(a) * d, p[1], cz + Math.cos(a) * d] } })(),
    pan: { at: [cx + k.rx * d * 0.5, aimH, cz + k.rz * d * 0.5] },
    tilt: { at: [cx, aimH + 0.7, cz] }
  }[frame.move]
  if (end) cam.end = { pos: (end.pos || p).map(r3), at: (end.at || start.at).map(r3) }
  return cam
}

/** The camera a shot is seen through: its stored one (the shot record's), else its default framing. */
function shotCamera(scene, shot) {
  return (shot && shot.camera) || defaultCamera(scene, shot) || DEFAULT_CAMERA
}

/**
 * evaluate(scene, shot, t) -> { camera: {pos, at, up, fov, aspect, lens_mm, roll_deg}, figures: [{id, name, pos [x,z],
 * yaw, pose, element, version}], boxes, floor }. ``scene`` is the set (studio.previz/1 scene), ``shot`` is
 * {id, camera (the shot record's, may be null), frame? (the record's size, angle, lens, move, type, text, elements)};
 * t in [0, 1] runs Start -> End (eased). Per-shot overrides apply to that shot only.
 */
function evaluate(scene, shot, t = 0) {
  const s = scene || { floor: { w: 8, d: 8 }, boxes: [], figures: [], overrides: {} }
  const cam = shotCamera(s, shot)
  const start = cam.start || DEFAULT_CAMERA.start
  const end = cam.end || null
  const k = end ? ease(Math.max(0, Math.min(1, Number(t) || 0))) : 0
  const pos = end ? lerp3(start.pos, end.pos, k) : start.pos.slice()
  const at = end ? lerp3(start.at, end.at, k) : start.at.slice()
  const aspect = aspectOf(cam)
  const lens = Number(cam.lens_mm) || 35
  const over = (shot && s.overrides && s.overrides[shot.id]) || {}
  const figures = (s.figures || []).map(f => ({ ...f, ...(over[f.id] || {}), pos: ((over[f.id] && over[f.id].pos) || f.pos).slice() }))
  return {
    camera: { pos, at, up: [0, 1, 0], fov: vfov(lens, Number(cam.sensor_w_mm) || 36, aspect), aspect, lens_mm: lens, roll_deg: Number(cam.roll_deg) || 0 },
    figures, boxes: (s.boxes || []).map(b => ({ ...b })), floor: s.floor || { w: 8, d: 8 },
    light: lightRig(s.heading, s.light) // w23-pvlook: the scene heading (``heading`` the page adds) or the artist's time
  }
}

/** A short fingerprint of what a kept frame shows (camera at t = 0, figures with this shot's overrides, boxes): Keep
 *  frame stores it, and any change of world, pose or camera makes the frame stale ("Update frame"). */
function frameSignature(scene, shot) {
  const e = evaluate(scene, shot, 0)
  const text = JSON.stringify([e.camera.pos, e.camera.at, e.camera.lens_mm, e.camera.aspect, e.camera.roll_deg,
    e.figures.map(f => [f.id, f.pos, f.yaw, f.pose]), e.boxes.map(b => [b.id, b.pos, b.size, b.yaw]), shotCamera(scene, shot).end || null, e.light.id])
  let h1 = 0x811c9dc5, h2 = 0x01000193
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619) >>> 0; h2 = Math.imul(h2 + c, 2246822519) >>> 0 }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0')
}

export { DEFAULT_CAMERA, FIGURE_TONES, figureTone, figureTones, HEADROOM, MANNEQUIN, PARTS, SKELETON, TIMES, aspectOf, headingLight, keyFrom, lightRig, assignedFigures, defaultCamera, ease, evaluate, frameSignature, sampleTimes, shotCamera, sizeSpan, vfov }