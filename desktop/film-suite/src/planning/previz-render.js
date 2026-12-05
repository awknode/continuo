// The previz renderer (lane w20-plan2 B2): three.js 0.180 (MIT, from Hermes' node_modules, bundled by esbuild like the
// Script editor's CodeMirror; lazy: loaded with the Previz view, never at plugin start; no CDN). One renderer, one
// scene graph per set; every picture (the view, strip cells, Keep frame, the normal-map guide) is drawn from
// evaluate(scene, shot, t) (previz-eval.js). Look after the approved board's pv3d.js: clay materials, a warm key and a
// cool fill, soft contact shadows under everything on the floor, neutral grey mannequins (artist: figures are neutral).
// The scene colours here are picture content (the rendered set), not UI chrome.
import { Raycaster, ACESFilmicToneMapping, BackSide, BoxGeometry, BufferAttribute, CanvasTexture, CapsuleGeometry, Color, ConeGeometry, CylinderGeometry, DirectionalLight, Fog, Group, HemisphereLight,
  Mesh, MeshBasicMaterial, MeshNormalMaterial, AdditiveBlending, MeshStandardMaterial, OrthographicCamera, PerspectiveCamera, PlaneGeometry, PointLight, SRGBColorSpace, Scene, SpotLight,
  SphereGeometry, TorusGeometry, Vector3, WebGLRenderer, PCFShadowMap, PCFSoftShadowMap, BufferGeometry, Line, LineBasicMaterial, Quaternion } from 'three'
import { MANNEQUIN, SKELETON, evaluate, figureTones, keyFrom } from './previz-eval.js'
import { SEATS, kitOf, kitPiece, streak } from './previz-kit.js'

const DEG = Math.PI / 180
// w21-pv item 2 (board 6a / pv3d.js): a darker set, light neutral grey figures, one warm shadow-casting key, a cool fill.
// w23-pvlook (VID-049): the set's colours and its light come from the rig (previz-eval lightRig: the scene heading's
// INT/EXT and time, or the artist's Light); figures stay neutral (artist: no identity in previz).
const PAL = { line: 0x4f4d4a, box: 0x66666a, skin: 0xc4c4c4, chair: 0x4a4848 }

let R = null
function renderer() {
  if (R) return R
  R = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: false })
  // A lost context (driver reset, too many contexts) makes the next draw build a fresh renderer.
  R.domElement.addEventListener('webglcontextlost', e => { e.preventDefault(); R = null }, false)
  R.setPixelRatio(1)
  R.shadowMap.enabled = true
  R.shadowMap.type = PCFSoftShadowMap // w23-pvlook (board pv3d.js): a hard key shadow
  R.toneMapping = ACESFilmicToneMapping
  R.toneMappingExposure = 1.05
  R.outputColorSpace = SRGBColorSpace
  return R
}

let blobTex = null
function blob() {
  if (blobTex) return blobTex
  const c = document.createElement('canvas'); c.width = c.height = 64
  const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  // w23-pvlook2: a tight dark contact shadow (ambient occlusion where the feet meet the ground), the key's own shadow
  // falls beyond it
  r.addColorStop(0, 'rgba(0,0,0,0.88)'); r.addColorStop(0.3, 'rgba(0,0,0,0.6)'); r.addColorStop(0.65, 'rgba(0,0,0,0.24)'); r.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = r; g.fillRect(0, 0, 64, 64)
  blobTex = new CanvasTexture(c)
  return blobTex
}

const clay = color => new MeshStandardMaterial({ color, roughness: 0.92, metalness: 0 })
// w23-pvlook2 item 1: the set's surfaces carry a little bounce (sky and ground light reflected around, an emissive floor
// level in the sky's hue), so a cast shadow on the wall reads as a dark cool wall, never as a black cut-out
const bounce = (color, rig, k = 0.55) => { const m = clay(color); m.emissive = new Color(color).multiply(new Color(rig.hemi[0]).lerp(new Color(0xffffff), 0.6)).multiplyScalar(k * 0.5); return m }
function shadowBlob(group, w, d) {
  const m = new Mesh(new PlaneGeometry(w, d), new MeshBasicMaterial({ map: blob(), transparent: true, depthWrite: false }))
  m.rotation.x = -Math.PI / 2; m.position.y = 0.004; m.userData.blob = true
  group.add(m)
}

// w23-pvlook (c) (study: UE mannequin, FrameForge / Cine Tracer posable actors; maintainer review): a neutral articulated mannequin built on previz-eval SKELETON: an egg head with
// a nose (the face direction, no visor), neck, chest, pelvis, upper arms / forearms / hands, thighs / shins / feet; limbs
// are capsules between joints so elbows and knees read. Stand, sit (on a chair) and walk. Feet at y = 0, facing +z.
const UP = new Vector3(0, 1, 0)
/** w39-p2-previz2: the mannequin's head as ONE smooth mesh on a unit sphere (scaled per figure): the jaw tapers toward a
 *  rounded chin, the face plane is a little flatter than the skull, two shallow sockets sit under the brow line. Built
 *  once, shared. The face is +z. */
let HEAD_GEO = null
function headGeo() {
  if (HEAD_GEO) return HEAD_GEO
  const g = new SphereGeometry(1, 96, 72), p = g.attributes.position, col = new Float32Array(p.count * 3)
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i)
    const front = Math.max(0, z)
    // w39-p2-previz3 (bench 1.2: "lumps, a beak, the face high on the egg"): the features sit at the head's middle (eyes
    // on the centre line, as on a real head), shallower sockets, a broad low nose plane, a soft brow
    if (y < 0.1) { const k = Math.pow((0.1 - y) / 1.1, 1.4); x *= 1 - 0.34 * k; z *= 1 - 0.12 * k } // the jaw narrows to the chin
    if (y < -0.55) z += 0.1 * front * Math.min(1, (-0.55 - y) / 0.3) * Math.exp(-(x * x) / 0.08) // a rounded chin forward
    z -= 0.06 * front * Math.exp(-(x * x) / 0.5) * Math.exp(-((y - 0.45) ** 2) / 0.1) // the forehead slopes back a little
    let occ = 0
    z += 0.045 * front * Math.exp(-((y - 0.12) ** 2) / 0.012) * Math.exp(-(x * x) / 0.35) // a low brow ridge (no shelf: a shelf shades a socket under it) across the forehead
    // (bench 1.2: gaussian dents read as "smeared, melted"): two shallow sockets with a firm rim (a flat-bottomed ellipse,
    // smoothstep edge), the brow above shades their top; only a faint baked shade, the form does the rest
    for (const sx of [-1, 1]) { const e = Math.sqrt(((x - sx * 0.3) / 0.17) ** 2 + ((y + 0.01) / 0.11) ** 2), q = Math.max(0, Math.min(1, (1 - e) / 0.35)), s = front * q * q * (3 - 2 * q); z -= 0.045 * s; occ = Math.max(occ, s) } // sockets: shallow, firm-rimmed (both read three-quarter; deeper ones read as smears)
    // a nose plane: a broad low wedge from between the sockets down to the tip (no beak)
    // (bench 1.2: a narrow ridge cut off at its tip drew a dark streak down its shaded flank and a beak-like notch under
    // it): a wide plane that rises smoothly from the brow and sinks smoothly back into the upper lip, nothing overhangs
    { const t = (0.08 - y) / 0.5, rise = Math.min(1, Math.max(0, t / 0.8)), fade = Math.max(0, Math.min(1, (y + 0.46) / 0.26)), prof = (y < 0.08 ? rise * rise * (3 - 2 * rise) : 0) * fade * fade * (3 - 2 * fade)
      z += 0.1 * front * prof * Math.exp(-(x * x) / 0.02) }
    p.setXYZ(i, x, y, z); col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = 1 - 0.1 * occ // the sockets hold a soft shade (baked occlusion)
  }
  g.setAttribute('color', new BufferAttribute(col, 3))
  g.computeVertexNormals()
  HEAD_GEO = g
  return g
}
/** w39-p2-previz4 (sheet 3.1: "the ferryman turns a brass key", no hand in the insert): a two-bone reach of one arm to a
 *  point in the figure's own space (the shoulder, the elbow bent down and out, the wrist short of the point by the
 *  palm); the skeleton's arm lengths stay. Returns a skeleton copy. */
function reachArm(k, side, to) {
  const S = new Vector3(...k['shoulder' + side]), E0 = new Vector3(...k['elbow' + side]), W0 = new Vector3(...k['wrist' + side])
  const L1 = E0.distanceTo(S), L2 = W0.distanceTo(E0), T = new Vector3(...to), d = T.clone().sub(S), D = Math.min(d.length(), L1 + L2 - 0.005) - 0.04
  const u = d.normalize(), W = S.clone().addScaledVector(u, D)
  const pole = new Vector3(side === 'R' ? 0.6 : -0.6, -1, -0.2), p = pole.sub(u.clone().multiplyScalar(pole.dot(u))).normalize()
  const a = Math.max(0, Math.min(D, (L1 * L1 - L2 * L2 + D * D) / (2 * D))), h = Math.sqrt(Math.max(0, L1 * L1 - a * a))
  const E = S.clone().addScaledVector(u, a).addScaledVector(p, h)
  return { ...k, ['elbow' + side]: E.toArray(), ['wrist' + side]: W.toArray() }
}
function mannequin(pose, tone = PAL.skin, band = null, { chair: withChair = true, reach = null } = {}) {
  const g = new Group(), skin = clay(tone), k = reach ? reachArm(SKELETON[pose] || SKELETON.stand, reach.side, reach.to) : SKELETON[pose] || SKELETON.stand
  // w39-p2-previz (study: Tein clay.ts "one muted tint per subject, so they read apart in a grey world"): a top in the
  // figure's tone, muted toward grey, trousers a darker grey of it; head, neck, forearms and hands stay neutral clay
  const top = band == null ? skin : clay(new Color(band).lerp(new Color(0x8e8c88), 0.5).getHex())
  const legs = band == null ? skin : clay(new Color(band).lerp(new Color(0x3c3c40), 0.72).getHex())
  const CLOTH = { chest: top, trapezius: top, deltoidL: top, deltoidR: top, upperArmL: top, upperArmR: top, forearmL: top, forearmR: top, pelvis: legs, thighL: legs, thighR: legs, shinL: legs, shinR: legs }
  const put = (name, m) => { if (CLOTH[name]) m.material = CLOTH[name]; m.name = name; m.userData.part = name; m.castShadow = m.receiveShadow = true; g.add(m); return m }
  const V = a => new Vector3(...a)
  const limb = (name, a, b, r) => { const A = V(a), B = V(b), d = B.clone().sub(A), L = d.length()
    const m = new Mesh(new CapsuleGeometry(r, Math.max(0.001, L - r * 0.6), 6, 14), skin)
    m.position.copy(A).addScaledVector(d, 0.5); m.quaternion.copy(new Quaternion().setFromUnitVectors(UP, d.normalize())); return put(name, m) }
  const ball = (name, at, sx, sy, sz, mat = skin) => { const m = new Mesh(new SphereGeometry(1, 28, 18), mat); m.position.set(...at); m.scale.set(sx, sy, sz); return put(name, m) }
  // the face reads by form, lit like the rest (bench critique: a dark nose read as a hole): skull, a jaw forward and
  // down, a brow, a nose wedge, ears on the head's axis; a short neck into a trapezius bar between the shoulders
  const [hx, hy, hz] = k.head
  // w39-p2-previz2 (bench 1.2: "a one-eyed blob turned away"; the task: a clean neutral mannequin head, no half a face):
  // an egg skull with a smooth narrower lower face blended into it, a faint brow plane across the forehead and a nose
  // ridge down the middle (symmetric: they show where the figure looks and read as no particular face), small ears on
  // the head's axis. Only the skull casts a shadow (the small parts made acne on the face).
  // one sculpted mesh (headGeo: skull, a tapered jaw and chin, two shallow eye sockets, symmetric, no seams), a brow
  // plane and a nose ridge on the centre line that show where the figure looks; small ears on the head's axis
  const headMat = skin.clone(); headMat.vertexColors = true; headMat.emissive = new Color(tone).multiplyScalar(0.12) // (w39-p2-previz3: the nose plane's far flank never drops to a dark blob)
 ; const head = new Mesh(headGeo(), headMat); head.position.set(hx, hy + 0.005, hz - 0.006); head.scale.set(0.088, 0.118, 0.1); put('head', head)
  // (w39-p2-previz3, bench 1.2: the nose's shadow-map edge drew a black streak through the far socket and a crease down
  // the cheek): the head casts its shadow onto the set but takes none, so the face is shaded by its form alone
  head.receiveShadow = false
  // the brow and the nose are sculpted into headGeo; these two named parts sit on them (the page reports the face's
  // proportions from them: w23-pvlook2 item 5)
  // (w39-p2-previz3, bench 1.2: the named nose ball stood out of the lower nose plane as "an ear in the middle of the
  // face"): both named parts stay for the page's face report but draw nothing; the face is the sculpted head alone
  const brow = ball('brow', [hx, hy + 0.016, hz + 0.07], 0.04, 0.009, 0.012); brow.castShadow = false; brow.visible = false
  /* nose */ const nose = new Mesh(new SphereGeometry(1, 16, 12), skin); nose.scale.set(0.008, 0.02, 0.02); nose.position.set(hx, hy - 0.026, hz + 0.085); nose.rotation.x = -0.22; put('nose', nose).castShadow = false; nose.visible = false
  for (const sx of [-1, 1]) ball('ear', [hx + sx * 0.084, hy - 0.012, hz - 0.03], 0.01, 0.022, 0.015).castShadow = false // (w39-p2-previz3: behind the head's middle, as on a real head)
  // w39-p2-previz3 (bench 1.2: "the top of the neck shows a jagged, torn white edge where it meets the head"; cause: a
  // 14-sided capsule whose round cap ended at the jaw line, so its lit cap poked out under the tapered jaw and cast acne
  // on it): one smooth tapered neck (32 sides, no caps) from inside the trapezius to well inside the skull, set under the
  // skull's centre (a neck carries the head from behind the jaw), plain clay (the head's vertex-colour material turns a mesh
  // without colours black), casting no shadow onto the
  // jaw; its top ends 0.03 m under the head's centre, where the skull is wider than the neck from every side
  { const n0 = V(k.neck0), top = new Vector3(hx, hy - 0.03, hz - 0.02), base = new Vector3(n0.x, n0.y - 0.05, n0.z - 0.005), dn = top.clone().sub(base)
    const neck = new Mesh(new CylinderGeometry(0.044, 0.056, dn.length(), 32, 1, true), skin); neck.position.copy(base).addScaledVector(dn, 0.5)
    neck.quaternion.copy(new Quaternion().setFromUnitVectors(UP, dn.normalize())); put('neck', neck).castShadow = false }
  const chest = limb('chest', k.chest0, k.chest1, 0.15); chest.scale.set(1.18, 1, 0.72)
  limb('trapezius', [k.shoulderL[0] * 0.8, k.shoulderL[1] + 0.005, k.shoulderL[2] - 0.01], [k.shoulderR[0] * 0.8, k.shoulderR[1] + 0.005, k.shoulderR[2] - 0.01], 0.06)
  ball('deltoidL', k.shoulderL, 0.065, 0.06, 0.06); ball('deltoidR', k.shoulderR, 0.065, 0.06, 0.06)
  ball('pelvis', k.pelvis, 0.15, 0.1, 0.105)
  for (const s of ['L', 'R']) {
    limb('upperArm' + s, k['shoulder' + s], k['elbow' + s], 0.05)
    limb('forearm' + s, k['elbow' + s], k['wrist' + s], 0.042)
    // w39-p2-previz4 (sheet 1.3: "hands are white ovals two thirds the size of the head"): a hand is a flat palm in the
    // forearm's line (0.1 m long, 0.08 wide: about a third of the head's height with its fingers) and a thumb, in the
    // head's skin tone a shade darker (a lit oval of plain clay blew to white)
    { const w = V(k['wrist' + s]), e = V(k['elbow' + s]), dir = w.clone().sub(e).normalize(), hm = clay(new Color(tone).multiplyScalar(0.82).getHex())
      const palm = new Mesh(new SphereGeometry(1, 20, 14), hm); palm.scale.set(0.034, 0.042, 0.024); palm.position.copy(w).addScaledVector(dir, 0.04)
      palm.quaternion.copy(new Quaternion().setFromUnitVectors(UP, dir)); put('hand' + s, palm)
      const th = new Mesh(new CapsuleGeometry(0.01, 0.03, 4, 8), hm), side = new Vector3(s === 'L' ? 1 : -1, 0, 0.4).normalize()
      th.position.copy(w).addScaledVector(dir, 0.03).addScaledVector(side, 0.03); th.quaternion.copy(new Quaternion().setFromUnitVectors(UP, dir.clone().add(side.multiplyScalar(0.6)).normalize())); th.castShadow = true; th.userData.part = 'thumb'; g.add(th) }
    limb('thigh' + s, k['hip' + s], k['knee' + s], 0.072)
    limb('shin' + s, k['knee' + s], k['ankle' + s], 0.058)
    const f = new Mesh(new BoxGeometry(0.09, 0.07, 0.24), skin); f.position.set(k['ankle' + s][0], Math.max(0.035, k['ankle' + s][1] - 0.045), k['ankle' + s][2] + 0.06); put('foot' + s, f)
  }
  if (pose === 'sit' && withChair) {
    const chair = clay(PAL.chair)
    for (const [w, h, d, x, y, z] of [[0.46, 0.05, 0.46, 0, 0.475, 0.06], [0.46, 0.55, 0.05, 0, 0.75, -0.17]]) { const m = new Mesh(new BoxGeometry(w, h, d), chair); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; g.add(m) }
    for (const [dx, dz] of [[-0.2, -0.15], [0.2, -0.15], [-0.2, 0.26], [0.2, 0.26]]) { const l = new Mesh(new BoxGeometry(0.04, 0.46, 0.04), chair); l.position.set(dx, 0.23, dz); l.castShadow = true; g.add(l) }
  }
  // w23-pvlook2 item 4: the figure's identity band (a belt over the pelvis' top, its Plan tone)
  if (band != null) { const b = new Mesh(new CylinderGeometry(0.158, 0.162, 0.07, 28), new MeshStandardMaterial({ color: band, roughness: 0.8 })); b.position.set(k.pelvis[0], k.pelvis[1] + 0.07, k.pelvis[2]); b.scale.set(1, 1, 0.72); put('band', b) }
  // w39-p2-previz2: a coil of rope between the hands (pose coil: the Ferryman coils a rope)
  if (pose === 'coil') { const rm = clay(0xa58f6c), [lx, ly, lz] = k.wristL, [rx, ry, rz] = k.wristR, cx = (lx + rx) / 2, cy = (ly + ry) / 2 - 0.05, cz = (lz + rz) / 2 + 0.05
    // three loops hanging from the right hand, the left hand feeding the next one; a tail runs down to the deck
    for (let i = 0; i < 3; i++) { const c = new Mesh(new TorusGeometry(0.13 - i * 0.01, 0.017, 8, 28), rm); c.position.set(rx - 0.02 + 0.015 * i, ry - 0.12 - 0.01 * i, rz - 0.01 * i); c.rotation.set(0.15 + 0.08 * i, 0.4, 0.08 * i); c.castShadow = true; c.userData.part = 'rope'; g.add(c) }
    const tail = new Mesh(new CylinderGeometry(0.014, 0.014, ly - 0.02, 6), rm); tail.position.set(lx - 0.02, (ly - 0.02) / 2, lz + 0.02); tail.rotation.z = 0.08; tail.castShadow = true; tail.userData.part = 'rope'; g.add(tail) }
  shadowBlob(g, 0.75, 0.75)
  return g
}
/** w39-p2-previz2 (task: "head towards Ines"): turn the head (skull, face, ears) about the neck by ``deg`` (+ = toward the
 *  figure's left, +x when it faces +z), clamped to 55 degrees: the body keeps its pose, the gaze goes to the partner. */
const HEAD_PARTS = new Set(['head', 'brow', 'nose', 'ear'])
const UPPER_PARTS = new Set(['chest', 'trapezius', 'deltoidL', 'deltoidR', 'upperArmL', 'upperArmR', 'forearmL', 'forearmR', 'handL', 'handR', 'rope'])
// w39-p2-previz3 (bench 1.2: "the head reads as snapped back"): a figure looks UP at a standing partner mostly with
// its eyes; the head does not tip back (it still bows up to 0.35 rad toward a seated one)
function turnHead(g, pose, deg, pitch = 0) {
  const a = Math.max(-55, Math.min(55, deg)) * DEG, k = SKELETON[pose] || SKELETON.stand, [hx, hy, hz] = k.head
  if (!a && !pitch) return
  // the shoulders follow a quarter of the turn (a man turns his head, then his chest), the head the rest
  const spin = (set, ang, cx, cz) => { const q = new Quaternion().setFromAxisAngle(UP, ang)
    for (const m of g.children) if (set.has(m.userData.part)) { const v = new Vector3(m.position.x - cx, 0, m.position.z - cz).applyQuaternion(q); m.position.x = cx + v.x; m.position.z = cz + v.z; m.quaternion.premultiply(q) } }
  spin(UPPER_PARTS, a * 0.25, k.pelvis[0], k.pelvis[2])
  spin(HEAD_PARTS, a, hx, hz)
  if (pitch) { const axis = new Vector3(Math.cos(a), 0, -Math.sin(a)), q = new Quaternion().setFromAxisAngle(axis, Math.max(0, Math.min(0.35, pitch))), piv = new Vector3(hx, hy - 0.09, hz)
    for (const m of g.children) if (HEAD_PARTS.has(m.userData.part)) { m.position.sub(piv).applyQuaternion(q).add(piv); m.quaternion.premultiply(q) } }
}

const skyFog = rig => new Color(rig.sky[1]).lerp(new Color(rig.sky[2]), 0.55)
/** w23-pvlook2 item 3 (maintainer review): an exterior's sky, a dome with a vertical gradient from the
 *  zenith to the horizon, warm on the sun's side and cooler away from it (dusk / dawn), drawn behind everything; the
 *  ground plane runs out to it and the fog takes the horizon colour, so ground and sky meet at a horizon line. */
function skyDome(rig) {
  const geo = new SphereGeometry(180, 48, 24), pos = geo.attributes.position, col = new Float32Array(pos.count * 3)
  const [zen, sun, away] = rig.sky.map(c => new Color(c)), k = rig.key.from, sl = Math.hypot(k[0], k[2]) || 1
  const tmp = new Color(), fogC = skyFog(rig)
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), l = Math.hypot(x, y, z) || 1
    const up = Math.max(0, y / l), side = ((x / l) * (k[0] / sl) + (z / l) * (k[2] / sl) + 1) / 2 // 1 = toward the sun
    const horizon = away.clone().lerp(sun, 0.1 + 0.9 * Math.pow(side, 1.6))
    // at and below the horizon the dome is the fog's colour, so the ground fades into it without a seam
    const q = Math.min(1, up / 0.03), haze = q * q * (3 - 2 * q)
    tmp.copy(fogC).lerp(horizon, haze).lerp(zen, Math.pow(up, 0.45) * haze)
    col[i * 3] = tmp.r; col[i * 3 + 1] = tmp.g; col[i * 3 + 2] = tmp.b
  }
  geo.setAttribute('color', new BufferAttribute(col, 3))
  const m = new Mesh(geo, new MeshBasicMaterial({ vertexColors: true, side: BackSide, fog: false, depthWrite: false }))
  m.renderOrder = -1; m.userData.sky = true
  return m
}

/** The lights of a rig (previz-eval lightRig) around the set's centre: a hard shadow-casting key (a practical lamp or the
 *  sun / moon), a fill without shadow from the other side, a rim from behind for separation, the sky as hemisphere. */
function lights(S, rig, ext, centre = [0, 0]) {
  S.add(new HemisphereLight(rig.hemi[0], rig.hemi[1], rig.hemi[2]))
  const k = rig.key
  if (k.point && k.down) {
    // w39-p2-previz3 (bench 3.1: "the ceiling above an opaque shade is the brightest surface"): a shaded hanging lamp
    // throws its light DOWN: a wide soft spot from the bulb to the floor (table, faces, laps lit; the ceiling only takes
    // the room's faint bounce), shadows from the figures
    const key = new SpotLight(k.color, k.intensity, k.distance, 1.5, 0.45, k.decay); // (w39-p2-previz4: everything under the shade's mouth takes its light, as from a bare bulb under a shade: an arm at the lamp's height was black, the walls and window frames catch the falloff; the ceiling over the mouth stays dark) key.position.set(...k.point); key.target.position.set(k.point[0], 0, k.point[2]); S.add(key.target)
    key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.002; key.shadow.normalBias = 0.02; key.shadow.camera.near = 0.2; S.add(key)
    // w39-p2-previz4 (sheet 3.1: the helmsman's arm beside the shade read as a black cut-out): the shade's spill, a weak
    // warm light from the bulb in every direction without shadow, so what stands beside the lamp and the walls near it
    // take the lamp's light (the ceiling over the shade only a trace of it)
    const spill = new PointLight(k.color, k.intensity * 0.45, 3.2, 2); spill.position.set(k.point[0], k.point[1] - 0.04, k.point[2]); S.add(spill)
  } else if (k.point) {
    const key = new PointLight(k.color, k.intensity, k.distance, k.decay); key.position.set(...k.point); key.castShadow = true
    key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.002; key.shadow.normalBias = 0.02; key.shadow.camera.near = 0.2; S.add(key)
    // the practical itself: a small warm shade where the light is (the board's lamp; it motivates the key)
    if (k.bulb !== false) { const bulb = new Mesh(new SphereGeometry(0.09, 20, 14), new MeshBasicMaterial({ color: k.color })); bulb.position.set(...k.point); S.add(bulb) }
  } else {
    // w23-pvlook2 item 1 (board 6a: a raking motivated key with a hard cast shadow and falloff across the wall): the sun
    // (or moon) is a far spot aimed at the figures: one hard shadow caster whose pool falls off across the wall and
    // the ground (a vignette from the key, not a flat wash). Low (raking) enough that the figures' shadows land on the
    // back wall behind them.
    // (40 m out: the rays are near parallel like the sun's, so a figure's shadow on the wall keeps its size)
    const [cx, cz] = centre, d = Math.hypot(...k.from) || 1, D = 40
    // w39-p2-previz: a big set (water, a lighthouse) takes a wide sun, not a pool around the figures
    const key = new SpotLight(k.color, k.intensity, 0, rig.wide ? 0.42 : 0.19, rig.wide ? 0.5 : 0.9, 0)
    key.position.set(cx + (k.from[0] / d) * D, (k.from[1] / d) * D, cz + (k.from[2] / d) * D)
    key.target.position.set(cx, 0.9, cz - 0.6); S.add(key.target)
    key.castShadow = true
    key.shadow.mapSize.set(2048, 2048); Object.assign(key.shadow.camera, { near: rig.wide ? D - 20 : D - 7, far: rig.wide ? D + 40 : D + 14 }) // (2048: the spot's cone is ~15 m wide, 7 mm a texel; 4096 cost 64 MB per draw); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.015
    S.add(key)
  }
  for (const l of [rig.fill, rig.rim]) { const d = new DirectionalLight(l.color, l.intensity); d.position.set(...l.from); S.add(d) }
}

const centreOf = frame => frame.figures.length ? [frame.figures.reduce((a, f) => a + f.pos[0], 0) / frame.figures.length, frame.figures.reduce((a, f) => a + f.pos[1], 0) / frame.figures.length] : [0, 0]

/** The scene graph of one evaluated frame. Rebuilt per frame: a previz set is a few dozen meshes. ``parts`` collects
 *  each figure's named parts (the page reports them). */
function build(frame, parts = null) {
  const kits = frame.boxes.map(b => kitOf(b.name)), has = k => kits.includes(k)
  // w39-p2-previz: a set built from the kit (previz-kit.js). Open water or a shore is the ground (no plane over it); a
  // big set (water, a lighthouse) keeps its far pieces out of the fog; a lamp of the set is the practical key.
  const big = has('water') || has('lighthouse') || has('shore'), lampBox = frame.boxes.find(b => kitOf(b.name) === 'lamp')
  let rig = frame.light
  if (big) rig = { ...rig, fog: [Math.max(rig.fog[0], 28), Math.max(rig.fog[1], 150)], wide: true, hemi: [rig.hemi[0], rig.hemi[1], rig.hemi[2] * (rig.time === 'night' ? 2.2 : 1.2)] }
  // w39-p2-previz2 (bench 3.1: "the lamp emits nothing"): the lamp is THE light of the room: a warm key with a real
  // falloff (decay 2, 6 m) from the bulb, the sky / fill / rim a quarter of the rig's, so the corners stay dark
  if (lampBox && rig.key.point) rig = { ...rig, key: { ...rig.key, point: [lampBox.pos[0], lampBox.pos[1] - 0.14, lampBox.pos[2]], intensity: rig.key.intensity * 0.3, distance: 5, decay: 2, bulb: false },
    hemi: [rig.hemi[0], rig.hemi[1], rig.hemi[2] * 0.15], fill: { ...rig.fill, intensity: rig.fill.intensity * 0.2 }, rim: { ...rig.rim, intensity: rig.rim.intensity * 0.25 } }
  // a big set at night under a practical key (the cabin lamp) still needs a moon on the outside
  // (bench 3.1: the moon lit the cabin's walls evenly from inside) a camera inside a room of the set sees only the lamp
  const room = frame.boxes.find(b => kitOf(b.name) === 'cabin'), cp = frame.camera && frame.camera.pos
  const inside = Boolean(room && cp && Math.abs(cp[0] - room.pos[0]) < room.size[0] / 2 && Math.abs(cp[2] - room.pos[2]) < room.size[2] / 2 && cp[1] < room.pos[1] + room.size[1] / 2)
  if (big && rig.key.point && rig.time === 'night' && !inside) rig = { ...rig, moon: true }
  // inside, the lamp alone: no sky, no window fill, no rim through the walls; its falloff leaves the far corners dark
  if (inside) rig = { ...rig, fog: [30, 60], hemi: [0x6a5444, 0x2a2018, 0.45], // (w39-p2-previz4, sheet 3.1: "a black void": the lamp's bounce off the wood lifts the walls and the window frames)
   fill: { ...rig.fill, intensity: 0 }, rim: { ...rig.rim, intensity: 0 }, key: { ...rig.key, color: 0xffb066, intensity: rig.key.intensity * 0.55 * 0.7, distance: 6, down: true } } // (w39-p2-previz4: 0.7 of pass 3's lamp: the lit top keeps its tone)
  // seen from outside, the cabin's lamp is inside the boat: it lights the boat's windows, not the night (bench 3.2: its
  // shadows cut the hull and deckhouse in hard diagonals); the moon is the key there
  const hullOut = Boolean(room && frame.boxes.some(b => kitOf(b.name) === 'hull') && !inside)
  if (hullOut) rig = { ...rig, key: { ...rig.key, intensity: 0 }, hemi: [0x5a6a92, 0x10141e, rig.hemi[2] * 1.6] }
  if (has('water')) rig = { ...rig, fog: [rig.fog[0], Math.min(rig.fog[1], 170)] } // the water's far edge melts into the haze
  const ext = rig.ext
  const S = new Scene()
  S.background = new Color(rig.bg)
  S.fog = new Fog(rig.sky ? skyFog(rig) : rig.bg, rig.fog[0], rig.fog[1])
  lights(S, rig, ext, centreOf(frame))
  // w39-p2-previz3: a close-up fill from the lens was tried for 1.2 (bench: the turned face lay in the key's shade)
  // (removed again: page-live W23Pvlook (a) needs the CU head's key side >= 1.6x its shadow side and a rim on the shadow
  // edge; the fill lifted the shadow side to 128 against 191. The camera's gaze offset and the face's form carry the read.)
  // w39-p2-previz3 (bench 3.2: "underexposed, the boat does not separate from the sea"): a low moon behind the boat
  // rims the hull and the deckhouse, a soft front moon fills the side we see, a sky glow band sits on the horizon
  if (rig.moon) { const m = new DirectionalLight(0xa9bce8, 1.6); m.position.set(-20, 30, 25); S.add(m)
    const rimL = new DirectionalLight(0xc8d6ff, 2.2); rimL.position.set(4, 30, -40); S.add(rimL)
    S.background = new Color(0x0d1424); S.fog.color = new Color(0x1a2640)
  }
  if (rig.sky) S.add(skyDome(rig))
  const fw = frame.floor.w, fd = frame.floor.d
  // an exterior stands on open ground to the horizon (it catches the long sun shadows); an interior on its floor
  const open = has('water') || has('shore') || has('pier')
  if (ext && !open) { const gr = new Mesh(new PlaneGeometry(400, 400), bounce(rig.ground, rig)); gr.rotation.x = -Math.PI / 2; gr.position.y = -0.002; gr.receiveShadow = true; S.add(gr) }
  const floor = new Mesh(new PlaneGeometry(fw, fd), bounce(ext ? rig.ground : rig.floor, rig)); // (an exterior's floor is its ground: no edge to the horizon) floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; if (!open) S.add(floor)
  // boards on the floor (pv3d.js): scale and the floor plane read in every frame
  const lines = new LineBasicMaterial({ color: PAL.line, transparent: true, opacity: 0.55 })
  // (an exterior is open ground: no floor boards there, w23-pvlook2 item 3)
  if (!ext && !open) for (let x = -fw / 2 + 0.4; x < fw / 2; x += 0.4) S.add(new Line(new BufferGeometry().setFromPoints([new Vector3(x, 0.002, -fd / 2), new Vector3(x, 0.002, fd / 2)]), lines))
  // w39-p2-previz3 (bench 3.2: "a different boat"): a cabin set on a hull (INT. FERRY CABIN) seen from OUTSIDE the
  // cabin is the ferry of the harbour (cream deckhouse, red funnel: the same kit piece as 1.1), lit from inside, scaled
  // to the hull's length; inside, the room and its hull stay
  const hullBox = frame.boxes.find(b => kitOf(b.name) === 'hull')
  let boxes = frame.boxes
  if (room && hullBox && !inside) {
    const k = hullBox.size[2] / 10.5, fh = 3.6 * k
    boxes = frame.boxes.filter(b => b !== hullBox && b.pos[1] + b.size[1] / 2 > hullBox.pos[1] + hullBox.size[1] / 2 + 3 || ['water'].includes(kitOf(b.name)))
    boxes.push({ id: hullBox.id, name: 'Ferry', pos: [hullBox.pos[0], 0.08 * fh, hullBox.pos[2]], size: [3.4 * k, fh, hullBox.size[2]], yaw: hullBox.yaw || 0 })
  }
  // the lit ferry's windows lay warm columns on the water toward the lens (a reflection runs to the viewer)
  const cpos = frame.camera && frame.camera.pos, wb = frame.boxes.find(b => kitOf(b.name) === 'water')
  if (lampBox && cpos && wb) for (const b of boxes) if (kitOf(b.name) === 'ferry') {
    const wy = wb.pos[1] + wb.size[1] / 2 + 0.07, dx = cpos[0] - b.pos[0], dz = cpos[2] - b.pos[2], a = Math.atan2(dx, dz)
    for (const o of [-0.3, 0, 0.3]) { const L = 9, col = new Mesh(new PlaneGeometry(0.5, L), new MeshBasicMaterial({ map: streak(), color: 0xffb35a, transparent: true, opacity: 0.75, blending: AdditiveBlending, depthWrite: false, fog: false }))
      col.rotation.x = -Math.PI / 2; const gq = new Group(); gq.add(col); col.position.set(o * b.size[2] * 0.5, 0, L / 2 + b.size[0] * 0.5); gq.position.set(b.pos[0], wy, b.pos[2]); gq.rotation.y = a; S.add(gq) } }
  for (const b of boxes) {
    const piece = kitPiece(kitOf(b.name) === 'lamp' && room ? { ...b, ceil: room.pos[1] + room.size[1] / 2 - b.pos[1] } : b, rig, frame.t || 0, { lit: Boolean(lampBox) })
    if (piece) { S.add(piece); continue }
    const g = new Group()
    const m = new Mesh(new BoxGeometry(...b.size), /wall/i.test(b.name) ? bounce(rig.wall, rig, 1.6) : clay(PAL.box)); m.castShadow = m.receiveShadow = true
    g.add(m)
    if (b.pos[1] - b.size[1] / 2 < 0.05) { const s = new Group(); shadowBlob(s, b.size[0] + 0.5, b.size[2] + 0.5); s.position.y = -b.pos[1]; g.add(s) }
    g.position.set(...b.pos); g.rotation.y = (b.yaw || 0) * DEG
    S.add(g)
  }
  const tones = figureTones(frame.figures)
  frame.figures.forEach((f, i) => {
    // a figure that sits on a seat of the set (a suitcase, a bench, a crate) needs no chair of its own
    const seat = f.pose === 'sit' && frame.boxes.some(b => SEATS.has(kitOf(b.name)) && Math.hypot(b.pos[0] - f.pos[0], b.pos[2] - f.pos[1]) < 0.5)
    // w39-p2-previz4: a standing figure at a console (its key within an arm's reach) has its hand on the key and looks
    // at it (sheet 3.1: the insert of the key had no hand in it)
    let reach = null
    if (f.pose === 'stand') for (const b of frame.boxes) if (kitOf(b.name) === 'console') {
      const ya = (b.yaw || 0) * DEG, kx = b.size[0] * 0.25, kz = b.size[2] * 0.3 // the kit console's key (previz-kit console_)
      const key = new Vector3(b.pos[0] + kx * Math.cos(ya) + kz * Math.sin(ya) - f.pos[0], b.pos[1] + b.size[1] * 0.43 + 0.03 - kz * Math.tan(0.28) + 0.06, b.pos[2] - kx * Math.sin(ya) + kz * Math.cos(ya) - f.pos[1]).applyAxisAngle(UP, -(f.yaw || 0) * DEG)
      const side = key.x >= 0 ? 'R' : 'L', sh = new Vector3(...SKELETON.stand['shoulder' + side])
      // the fingers close round the bow from the body's side (thumb in, the bow stays in sight beyond the hand)
      if (key.distanceTo(sh) < 0.72 && key.z > 0) reach = { side, to: key.clone().add(new Vector3(side === 'R' ? -0.03 : 0.03, 0.03, 0)).toArray() }
    }
    const g = mannequin(f.pose, rig.clay || PAL.skin, tones[i], { chair: !seat, reach })
    // the head looks at the nearest other figure within 6 m (a two-hander's gaze line), the body keeps its turn
    const near = frame.figures.filter(o => o !== f).map(o => [Math.hypot(o.pos[0] - f.pos[0], o.pos[1] - f.pos[1]), o]).sort((a, b) => a[0] - b[0])[0]
    if (reach) turnHead(g, f.pose, 0, 0.3)
    else if (near && near[0] < 6) { const o = near[1], want = Math.atan2(o.pos[0] - f.pos[0], o.pos[1] - f.pos[1]) / DEG, d = ((want - (f.yaw || 0)) % 360 + 540) % 360 - 180
      const drop = ((MANNEQUIN[f.pose] || MANNEQUIN.stand).eye - (MANNEQUIN[o.pose] || MANNEQUIN.stand).eye) // look down at a seated partner
      turnHead(g, f.pose, d, Math.atan2(drop, near[0])) }
    g.position.set(f.pos[0], 0, f.pos[1]); g.rotation.y = (f.yaw || 0) * DEG
    g.userData.figure = f.id
    if (parts) parts[f.id] = g.children.filter(c => c.userData.part).map(c => c.userData.part)
    // w23-pvlook2 item 5: the face's proportions (nose length out of the face, brow height) as shares of the head width
    if (parts && !parts.face) { const p = n => g.children.find(c => c.userData.part === n), hd = p('head'), no = p('nose'), br = p('brow')
      if (hd && no && br) parts.face = { nose: Number((no.scale.z / hd.scale.x).toFixed(3)), brow: Number((br.scale.y / hd.scale.x).toFixed(3)) } }
    S.add(g)
    // w23-pvlook2 item 1: a soft pool where the figure's own shadow leaves its feet (the dense part of a low key's shadow,
    // between and around the legs), laid along the direction the key throws it (board 6a: contact shadows ground the
    // figures; a low sun's leg shadows alone are two thin lines)
    const [sx, sz] = keyFrom(rig, f.pos[0], f.pos[1]), pool = new Group()
    shadowBlob(pool, 0.5, 1.9)
    pool.position.set(f.pos[0] + sx * 0.8, 0.001, f.pos[1] + sz * 0.8); pool.rotation.y = Math.atan2(sx, sz)
    S.add(pool)
  })
  return S
}

function cameraOf(frame, aspect) {
  const c = frame.camera
  const cam = new PerspectiveCamera(c.fov, aspect || c.aspect, 0.05, 600) // w39-p2-previz: past the sky dome (180 m) from any camera (200 clipped its far side: a dark dome on the horizon)
  cam.position.set(...c.pos); cam.up.set(0, 1, 0); cam.lookAt(new Vector3(...c.at))
  if (c.roll_deg) cam.rotateZ(c.roll_deg * DEG)
  cam.updateProjectionMatrix(); cam.updateMatrixWorld()
  return cam
}

/** Free a frame's GPU buffers after it is drawn: every picture builds its own graph (a few dozen meshes), so nothing
 *  may stay behind (a strip of cells plus a played move would otherwise exhaust the context). */
function dispose(S) {
  S.traverse(o => { if (o.geometry) o.geometry.dispose(); const m = o.material; if (m) for (const x of Array.isArray(m) ? m : [m]) x.dispose() })
  if (S.overrideMaterial) S.overrideMaterial.dispose()
}
function render(S, cam, W, H, canvas) {
  const r = renderer()
  r.setSize(W, H, false)
  r.render(S, cam)
  canvas.getContext('2d').drawImage(r.domElement, 0, 0, W, H)
  dispose(S)
}

/** Draw a shot at time t into a 2D canvas of its own size (frame-exact: the canvas aspect is the camera's). */
function shotInto(canvas, scene, shot, t = 0, { normal = false } = {}) {
  const frame = { ...evaluate(scene, shot, t), t }
  const W = canvas.width, H = canvas.height
  const S = build(frame)
  if (normal) {
    S.overrideMaterial = new MeshNormalMaterial()
    S.background = new Color(0x8080ff) // a flat surface facing the camera: (0, 0, 1) -> rgb(128, 128, 255)
    S.fog = null
    S.traverse(o => { if (o.userData && o.userData.blob) o.visible = false })
  }
  render(S, cameraOf(frame, W / H), W, H, canvas)
  return frame
}

/** The big view: the shot's frame (camera aspect) centred in a larger canvas with the context around it (the same
 *  camera, a wider view offset); returns the frame rectangle in canvas pixels. */
function viewInto(canvas, scene, shot, t = 0) {
  const frame = { ...evaluate(scene, shot, t), t }
  const W = canvas.width, H = canvas.height, a = frame.camera.aspect
  // w23-pvlook (f): the frame fills the stage with 16 px of air (the context outside is under the passepartout), so no
  // dead band separates it from the strip
  const air = Math.min(16, W * 0.04, H * 0.04)
  let fw = W - 2 * air, fh = fw / a
  if (fh > H - 2 * air) { fh = H - 2 * air; fw = fh * a }
  // the frame sits on the stage's bottom (16 px over the strip); spare height goes to the matte above it (the tags'
  // place when a head is near the top), never to a band between the picture and the strip; board pv3d.js setViewOffset
  const rect = { x: (W - fw) / 2, y: H - air - fh, w: fw, h: fh }
  const cam = cameraOf(frame, W / H)
  cam.fov = (2 * Math.atan(Math.tan((frame.camera.fov * DEG) / 2) * (H / fh))) / DEG
  cam.setViewOffset(W, H, W / 2 - (rect.x + rect.w / 2), H / 2 - (rect.y + rect.h / 2), W, H)
  cam.updateProjectionMatrix(); cam.updateMatrixWorld()
  const parts = {}
  const S = build(frame, parts)
  // w39-p2-previz (bench 3.2: tags over a cabin that hides both figures): a figure whose head the set hides from the
  // lens (a wall, a hull, a rock between) gets no tag; figures never hide each other here (hidden() does that)
  const covered = new Set(), ray = new Raycaster(), solid = []
  S.traverse(o => { if (o.isMesh && !o.userData.blob && !o.userData.sky && !o.userData.water) { let p = o, fig = false; while (p) { if (p.userData && p.userData.figure) { fig = true; break } p = p.parent } if (!fig && !(o.material && o.material.transparent)) solid.push(o) } })
  S.updateMatrixWorld(true)
  for (const f of frame.figures) {
    const head = new Vector3(f.pos[0], (MANNEQUIN[f.pose] || MANNEQUIN.stand).top - 0.12, f.pos[1]), dir = head.clone().sub(cam.position), far = dir.length()
    ray.set(cam.position, dir.normalize()); ray.far = far - 0.25
    if (ray.intersectObjects(solid, false).length) covered.add(f.id)
  }
  render(S, cam, W, H, canvas)
  // w23-pvlook2 item 3: where the horizon (a point far ahead at the camera's height) lands in the canvas
  const fw3 = new Vector3(); cam.getWorldDirection(fw3); fw3.y = 0; fw3.normalize()
  const hz = new Vector3(cam.position.x + fw3.x * 170, cam.position.y, cam.position.z + fw3.z * 170).project(cam)
  const horizon = { y: ((1 - hz.y) / 2) * H, sky: Boolean(frame.light.sky) }
  const kit = [...new Set(S.children.filter(o => o.userData && o.userData.kit).map(o => o.userData.kit))].sort().join(',')
  return { frame, rect, horizon, kit, face: parts.face || null, light: frame.light.id, figures: projectFigures(frame, cam, W, H).map(f => ({ ...f, covered: covered.has(f.id), parts: parts[f.id] || [] })) }
}

/** Where each figure lands in the canvas (w21-pv items 1/2): its head box (top, chin, both sides), its feet and the
 *  tag point above the head, in canvas pixels; ``front`` = in front of the camera. */
function projectFigures(frame, cam, W, H) {
  const right = new Vector3().setFromMatrixColumn(cam.matrixWorld, 0).setY(0).normalize()
  const px = p => { const v = new Vector3(...p).project(cam); return { x: ((v.x + 1) / 2) * W, y: ((1 - v.y) / 2) * H, z: v.z } }
  return frame.figures.map(f => {
    const m = MANNEQUIN[f.pose] || MANNEQUIN.stand, hy = m.top - 0.115, [x, z] = f.pos
    const pts = [[x, m.top, z], [x, m.top - 0.23, z], [x + right.x * 0.115, hy, z + right.z * 0.115], [x - right.x * 0.115, hy, z - right.z * 0.115]].map(px)
    const feet = px([x, 0, z]), tag = px([x, m.top + 0.12, z])
    // floor points toward the camera: inside the contact shadow (0.3 m) and on the open floor beyond it (1.1 m)
    // (along the camera's right: the key from the front left throws the shadow there, the seated legs point forward)
    const near = px([x + right.x * 0.3, 0, z + right.z * 0.3]), open = px([x + right.x * 1.2, 0, z + right.z * 1.2])
    const front = pts.every(q => q.z < 1 && q.z > -1)
    // w22-pv item 5: the floor 0.8 m from the feet away from the key (in the cast shadow) and toward it (lit floor)
    const [lx, lz] = keyFrom(frame.light, x, z)
    const cast = px([x + lx * 0.8, 0, z + lz * 0.8]), litFloor = px([x - lx * 0.8, 0, z - lz * 0.8])
    // w23-pvlook (a): the head's side toward the key and the side away from it, on the surface the camera sees
    const cx = cam.position.x - x, cz = cam.position.z - z, cl = Math.hypot(cx, cz) || 1, hc = m.top - 0.118
    const side = s => px([x + s * 0.06 * Math.sign(-(lx * right.x + lz * right.z) || 1) * right.x + (cx / cl) * 0.07, hc + 0.03, z + s * 0.06 * Math.sign(-(lx * right.x + lz * right.z) || 1) * right.z + (cz / cl) * 0.07])
    const lit = side(1), shade = side(-1)
    // w23-pvlook2 item 2: the rim, a point on the shadow side just inside the head's silhouette
    const sgn = Math.sign(-(lx * right.x + lz * right.z) || 1)
    const edge = px([x - sgn * 0.083 * right.x + (cx / cl) * 0.02, hc + 0.02, z - sgn * 0.083 * right.z + (cz / cl) * 0.02])
    // w23-pvlook2 item 1: where the key throws this figure's chest onto the back wall (the cast shadow) and a wall point
    // 0.9 m further along, out of every figure's shadow (lit); null without a wall or a sun key
    const wl = frame.boxes.find(b => /wall/i.test(b.name) && !(b.yaw || 0)), K = frame.light.key
    let wallCast = null, wallLit = null
    if (wl && !K.point) {
      // the key is a spot 40 m out along its direction from the figures' centre (lights()): a ray from it through the
      // figure's upper chest, continued to the wall's face
      const fz = wl.pos[2] + wl.size[2] / 2 + 0.01, d = Math.hypot(...K.from), [ccx, ccz] = centreOf(frame)
      const P = [ccx + (K.from[0] / d) * 40, (K.from[1] / d) * 40, ccz + (K.from[2] / d) * 40], Q = [x, m.top - 0.4, z]
      const s = (fz - P[2]) / (Q[2] - P[2]), c = [P[0] + (Q[0] - P[0]) * s, P[1] + (Q[1] - P[1]) * s]
      if (s > 1 && c[1] > 0.15 && c[1] < wl.pos[1] + wl.size[1] / 2 - 0.1 && Math.abs(c[0] - wl.pos[0]) < wl.size[0] / 2 - 0.5) {
        wallCast = px([c[0], c[1], fz]); wallLit = px([c[0] + Math.sign(c[0] - P[0]) * 0.75, c[1], fz]) }
    }
    // the figure's body (shoulders to feet) on screen and its distance: a nearer body hides a head behind it
    const bp = [[x + right.x * 0.24, m.top - 0.3, z + right.z * 0.24], [x - right.x * 0.24, m.top - 0.3, z - right.z * 0.24], [x + right.x * 0.2, 0, z + right.z * 0.2], [x - right.x * 0.2, 0, z - right.z * 0.2], [x, m.top, z]].map(px)
    const body = { x0: Math.min(...bp.map(q => q.x)), x1: Math.max(...bp.map(q => q.x)), y0: Math.min(...bp.map(q => q.y)), y1: Math.max(...bp.map(q => q.y)) }
    const depth = Math.hypot(cam.position.x - x, cam.position.z - z)
    const ring = [0, 1, 2, 3, 4, 5, 6, 7].map(i => px([x + Math.sin(i * Math.PI / 4) * 0.2, 0, z + Math.cos(i * Math.PI / 4) * 0.2])) // the ground around the feet
    const bandAt = px([x + (cx / cl) * 0.12, (SKELETON[f.pose] || SKELETON.stand).pelvis[1] + 0.07, z + (cz / cl) * 0.12]) // the band's front
    return { id: f.id, name: f.name || 'Figure', front, depth, body, cast: { x: cast.x, y: cast.y }, litFloor: { x: litFloor.x, y: litFloor.y }, lit: { x: lit.x, y: lit.y }, shade: { x: shade.x, y: shade.y }, edge: { x: edge.x, y: edge.y }, band: { x: bandAt.x, y: bandAt.y }, ring: ring.map(q => ({ x: q.x, y: q.y })), wallCast: wallCast && { x: wallCast.x, y: wallCast.y }, wallLit: wallLit && { x: wallLit.x, y: wallLit.y }, head: { x0: Math.min(...pts.map(q => q.x)), x1: Math.max(...pts.map(q => q.x)), y0: Math.min(...pts.map(q => q.y)), y1: Math.max(...pts.map(q => q.y)) }, feet: { x: feet.x, y: feet.y }, tag: { x: tag.x, y: tag.y }, shadow: { x: near.x, y: near.y }, floor: { x: open.x, y: open.y } }
  })
}

/** Top view (orthographic from above, +z down the canvas): the set; returns the metres -> pixels mapping. */
function topInto(canvas, scene, shot, t = 0, { fit = null } = {}) {
  const frame = evaluate(scene, shot, t)
  const W = canvas.width, H = canvas.height
  // w21-pv item 4: fitted to what the Plan shows (figures, cameras, aims; ``fit`` = extra [x, z] points) with 1.1 m of
  // air; the figures are left out of the picture (the Plan draws them as marks).
  const pts = [...frame.figures.map(f => f.pos), ...(fit || [])]
  let cx = 0, cz = 0, half = Math.max(frame.floor.w, frame.floor.d) / 2 + 0.6
  if (pts.length) {
    const xs = pts.map(p => p[0]), zs = pts.map(p => p[1])
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs)
    cx = (x0 + x1) / 2; cz = (z0 + z1) / 2
    // (a wide shot's camera may stand beyond the floor: the Plan keeps it and its number inside, 1.1 m of air)
    // w22-pv item 4: at least 26 px of air on every side too, so a camera's number (13 px behind it) stays inside
    const kz = 1 - 52 / H, kx = 1 - 52 / W
    half = Math.min(30, Math.max(1.8, (z1 - z0) / 2 + 1.1, (z1 - z0) / 2 / kz, ((x1 - x0) / 2 + 1.1) * H / W, (x1 - x0) / 2 / kx * H / W))
  }
  const cam = new OrthographicCamera((-half * W) / H, (half * W) / H, half, -half, 0.1, 100)
  cam.position.set(cx, 40, cz); cam.up.set(0, 0, -1); cam.lookAt(cx, 0, cz); cam.updateProjectionMatrix()
  // w22-pv item 4 ("nothing outside the floor area"): the Plan's floor grows to hold every mark (a wide shot's camera
  // may stand beyond the set's floor) with 1.6 m of air (a camera's number sits 13 px behind it); the 3D view keeps the set's own floor.
  const ext = pts.length ? Math.max(...pts.map(p => Math.max(Math.abs(p[0]), Math.abs(p[1])))) * 2 + 3.2 : 0
  const fl = { w: Math.max(frame.floor.w, ext), d: Math.max(frame.floor.d, ext) }
  const S = build({ ...frame, floor: fl, figures: [] }); S.fog = null
  render(S, cam, W, H, canvas)
  const scale = H / 2 / half
  const fx0 = W / 2 + (-fl.w / 2 - cx) * scale, fz0 = H / 2 + (-fl.d / 2 - cz) * scale
  return { frame, floorPx: { x0: Math.max(0, fx0), y0: Math.max(0, fz0), x1: Math.min(W, fx0 + fl.w * scale), y1: Math.min(H, fz0 + fl.d * scale) }, toPx: (x, z) => [W / 2 + (x - cx) * scale, H / 2 + (z - cz) * scale], toWorld: (px, py) => [(px - W / 2) / scale + cx, (py - H / 2) / scale + cz], scale }
}

/** A PNG (base64, no prefix) of the shot at width x height, at time t; ``normal`` = the guide pass. */
function shotPng(scene, shot, width, height, t = 0, normal = false) {
  const c = document.createElement('canvas'); c.width = width; c.height = height
  shotInto(c, scene, shot, t, { normal })
  return c.toDataURL('image/png').replace(/^data:image\/png;base64,/, '')
}

export { shotInto, shotPng, topInto, viewInto }
