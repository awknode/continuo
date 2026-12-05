// The previz set kit (lane w39-p2-previz; study a design study: FrameForge / Cine Tracer set-piece
// libraries, the Tein open-source previs' props.ts "a kit of functions, real metres, everything casts and takes
// shadows"). A set box whose NAME holds a kit word is drawn as that piece, built in code and fitted to the box (centre
// pos, size [w, h, d], yaw; +z is the piece's front); any other name stays a plain box. The words and their order are
// the backend's (planning/previz.py KIT): the first kit word found in the name wins. No assets, no network.
// The colours here are picture content (the rendered set), not UI chrome.
import { BufferAttribute, ShaderMaterial, CanvasTexture, Sprite, SpriteMaterial, BoxGeometry, CircleGeometry, Color, ConeGeometry, CylinderGeometry, DoubleSide, ExtrudeGeometry, Group, IcosahedronGeometry,
  InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, AdditiveBlending, PlaneGeometry, PointLight, Shape, SpotLight,
  SphereGeometry, TorusGeometry, BackSide, FrontSide } from 'three'

const KIT = [['hull', ['hull']], ['lamp', ['lamp', 'lantern']], ['lighthouse', ['lighthouse']], ['ferry', ['ferry', 'boat']],
  ['pier', ['pier', 'jetty', 'dock']], ['water', ['water', 'sea']], ['shore', ['shore']], ['rocks', ['rocks', 'rock']],
  ['cabin', ['cabin', 'room']], ['bollard', ['bollard']], ['rope', ['rope']], ['suitcase', ['suitcase']], ['crate', ['crate']],
  ['bench', ['bench']], ['chair', ['chair']], ['table', ['table']], ['console', ['console', 'desk']]]
/** The kit piece a box name picks, or null (a plain box). */
function kitOf(name) {
  const words = String(name || '').toLowerCase().match(/[a-z]+/g) || []
  for (const [kind, keys] of KIT) if (keys.some(k => words.includes(k))) return kind
  return null
}
const SEATS = new Set(['suitcase', 'bench', 'crate', 'chair'])

// clay greys and a few muted material tones (the Tein clay look: near-neutral set, one tint where it tells something)
const C = { wood: 0x7d6b58, woodDark: 0x5a4c3f, stone: 0x6a6762, stoneDark: 0x4f4c48, paint: 0xb9b6ae, hull: 0x3d434c, band: 0x8f3b32,
  metal: 0x44464a, brass: 0xa8874f, rope: 0xa58f6c, leather: 0x6e5340, glassNight: 0x1d2a44, warm: 0xffd59a }
const mat = (color, rough = 0.9, extra = {}) => new MeshStandardMaterial({ color, roughness: rough, metalness: 0, ...extra })
const shade = m => { m.castShadow = m.receiveShadow = true; return m }
const at = (o, x, y, z, ry = 0) => { o.position.set(x, y, z); o.rotation.y = ry; return o }
// a small seeded random (the same set looks the same in every frame and on every machine)
function rng(seedText) { let h = 2166136261; for (const c of String(seedText)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296 } }


// w39-p2-previz2 (bench 2.1: "a solid grey cone with a visible seam"; 3.1 "the lamp emits nothing"): light you can see.
// One open cone, additive, no depth write; a small shader fades it along its length (dense at the source, gone at the
// end) and toward its silhouette (a soft edge, no seam where a DoubleSide cone meets itself).
function lightCone(len, rad, color, strength) {
  const geo = new ConeGeometry(rad, len, 48, 12, true); geo.translate(0, -len / 2, 0) // the tip at the origin, opening along -y
  const m = new ShaderMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, fog: false,
    uniforms: { c: { value: new Color(color) }, k: { value: strength }, L: { value: len } },
    vertexShader: 'varying float vT; varying vec3 vN; varying vec3 vV; uniform float L; void main(){ vT = clamp(-position.y / L, 0.0, 1.0); vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'varying float vT; varying vec3 vN; varying vec3 vV; uniform vec3 c; uniform float k; void main(){ float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.6); float fall = pow(1.0 - vT, 2.2) * smoothstep(0.0, 0.04, vT); gl_FragColor = vec4(c * k * edge * fall, 1.0); }' })
  const mesh = new Mesh(geo, m); mesh.userData.glow = true; mesh.renderOrder = 2
  return mesh
}
let streakTex = null
/** A soft streak (bright on its centre line, fading to both ends and sides): light lying on the water. */
function streak() {
  if (streakTex) return streakTex
  const c = document.createElement('canvas'); c.width = 32; c.height = 128; const g = c.getContext('2d'), img = g.createImageData(32, 128)
  for (let y = 0; y < 128; y++) for (let x = 0; x < 32; x++) { const u = (x - 15.5) / 16, v = y / 127, a = Math.exp(-u * u * 6) * Math.sin(Math.PI * v) ** 1.5 * (0.6 + 0.4 * Math.sin(y * 1.7) ** 2), i = (y * 32 + x) * 4
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = Math.round(255 * a) }
  g.putImageData(img, 0, 0); streakTex = new CanvasTexture(c)
  return streakTex
}
let haloTex = null
/** A soft additive halo (a glow around a bulb or a lit window). */
function halo(size, color, strength = 1) {
  if (!haloTex) { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32)
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.25, 'rgba(255,255,255,0.45)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); haloTex = new CanvasTexture(c) }
  const s = new Sprite(new SpriteMaterial({ map: haloTex, color: new Color(color).multiplyScalar(strength), blending: AdditiveBlending, depthWrite: false, transparent: true, fog: false }))
  s.scale.set(size, size, 1); s.userData.glow = true; s.renderOrder = 3
  return s
}

function water(w, h, d, rig, seed) {
  // a wide sheet with low swells: the key and the sky glint on it; its colour leans to the sky's horizon
  // open water runs out under the sky dome whatever the box's size (bench: a 100 m sheet showed its edge on the horizon)
  w = Math.max(w, 700); d = Math.max(d, 700)
  const geo = new PlaneGeometry(w, d, 140, 140); geo.rotateX(-Math.PI / 2)
  const p = geo.attributes.position, r = rng(seed), a = r() * 6, b = r() * 6
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); p.setY(i, 0.05 * Math.sin(x * 0.9 + a) * Math.cos(z * 0.7 + b) + 0.025 * Math.sin(x * 2.3 + z * 1.7)) }
  geo.computeVertexNormals()
  // (bench: a glossy dark sheet read as red earth with a white streak) the water takes the sky's colour, a broad soft
  // sheen, and a little of the sky as its own light so it never goes black at night
  const sky = rig.sky ? new Color(rig.sky[2]).lerp(new Color(rig.sky[0]), 0.35) : new Color(0x1a2433)
  // w39-p2-previz2 (bench: "water never reflects"): a smoother, slightly metallic sheet so the key and the sky glint on
  // it as a broad sheen; the lit things over it lay their reflections on it (reflect(): sun path, lit windows, the beam)
  // (roughness 0.74: at 0.42 / 0.6 the dusk sun's sheen blew the right quarter of 1.1 to white; the sheen now comes from
  // the horizon tint below, the sun path and the lit things' streaks)
  // w39-p2-previz3 (bench: "water reads as a matte floor, the pier's shadows lie on it as crisp shapes"): a glossier
  // sheet (the key and the moon glint on its swells as a broad sheen), no cast shadows on it (water takes none crisp),
  // a brighter sky colour toward the horizon (a fresnel-like rim baked into its vertex colours: the far water mirrors
  // the sky band, the near water stays deep)
  const night = rig.time === 'night', m = new Mesh(geo, mat(sky.clone().multiplyScalar(0.55).getHex(), 0.74, { metalness: 0.04, vertexColors: true, emissive: sky.clone().multiplyScalar(night ? 0.12 : 0.22) }))
  { const col = new Float32Array(p.count * 3), far = new Color(rig.sky ? rig.sky[2] : 0x2c3b5e).lerp(new Color(rig.sky ? rig.sky[1] : 0x2c3b5e), 0.5), near = new Color(1, 1, 1), t = new Color()
    for (let i = 0; i < p.count; i++) { const r2 = Math.hypot(p.getX(i), p.getZ(i)), k = Math.min(1, Math.max(0, (r2 - 25) / 140)); t.copy(near).lerp(far.clone().multiplyScalar(1.6), k); col[i * 3] = t.r; col[i * 3 + 1] = t.g; col[i * 3 + 2] = t.b }
    geo.setAttribute('color', new BufferAttribute(col, 3)) }
  m.receiveShadow = false; m.position.y = h / 2; m.userData.water = true
  // the low sun's path: a long warm streak on the water toward the sun (dusk / dawn / day)
  if (rig.sky && !night && rig.key && rig.key.from) { const kf = rig.key.from, a = Math.atan2(kf[0], kf[2]) // the path runs from the set toward the sun
    const path = new Mesh(new PlaneGeometry(6, 220), new MeshBasicMaterial({ map: streak(), color: new Color(rig.key.color).multiplyScalar(0.3), transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false }))
    path.rotation.x = -Math.PI / 2; path.userData.glow = true; const pg = at(new Group(), 0, h / 2 + 0.02, 0, a); path.position.set(0, 0, 110); pg.add(path)
    m.add(pg); pg.position.y = 0 }
  const g = new Group(); g.add(m)
  // at night a few soft moonlit streaks on the swells (the sea has a surface, not a black floor)
  if (night) { for (let i = 0; i < 14; i++) { const s = new Mesh(new PlaneGeometry(3 + r() * 4, 1.0 + r() * 0.6), new MeshBasicMaterial({ map: streak(), color: 0x8aa0d0, transparent: true, opacity: 0.28, blending: AdditiveBlending, depthWrite: false, fog: false }))
    s.rotation.x = -Math.PI / 2; s.userData.glow = true; g.add(at(s, (r() - 0.5) * 40, h / 2 + 0.06, 9 + r() * 14)) } } // (lying across the view, as glints on swells do) // (on the near water: behind the boat one drew across its deckhouse)
  return g
}

function pier(w, h, d, rig, seed) {
  const g = new Group(), r = rng(seed), deckT = 0.12, plank = 0.24, n = Math.max(2, Math.floor(d / (plank + 0.025)))
  // planks across the width (one instanced mesh, a little colour play), stringers under them, pilings down into the water
  const pm = new InstancedMesh(new BoxGeometry(w, deckT, plank), mat(C.wood, 0.92), n), M = new Matrix4(), col = new Color()
  for (let i = 0; i < n; i++) { M.makeTranslation(0, h / 2 - deckT / 2 + (r() - 0.5) * 0.008, -d / 2 + (i + 0.5) * (d / n)); pm.setMatrixAt(i, M); pm.setColorAt(i, col.setHex(C.wood).multiplyScalar(0.86 + r() * 0.24)) }
  shade(pm); g.add(pm)
  for (const sx of [-1, 1]) g.add(shade(at(new Mesh(new BoxGeometry(0.18, 0.22, d), mat(C.woodDark)), sx * (w / 2 - 0.25), h / 2 - deckT - 0.11, 0)))
  const post = Math.max(2, Math.round(d / 2.4))
  for (let i = 0; i <= post; i++) for (const sx of [-1, 1]) {
    const L = h + 2.2, m = new Mesh(new CylinderGeometry(0.13, 0.15, L, 10), mat(C.woodDark, 0.95))
    g.add(shade(at(m, sx * (w / 2 - 0.05), h / 2 - L / 2 + 0.05, -d / 2 + (i * d) / post)))
  }
  return g
}

function hullShape(w, d) {
  const s = new Shape(), bow = Math.min(d * 0.22, 2.4)
  s.moveTo(-w / 2, -d / 2 + 0.4); s.quadraticCurveTo(-w / 2, -d / 2, -w / 2 + 0.4, -d / 2); s.lineTo(w / 2 - 0.4, -d / 2); s.quadraticCurveTo(w / 2, -d / 2, w / 2, -d / 2 + 0.4)
  s.lineTo(w / 2, d / 2 - bow); s.quadraticCurveTo(w / 2 * 0.8, d / 2 - bow * 0.2, 0, d / 2); s.quadraticCurveTo(-w / 2 * 0.8, d / 2 - bow * 0.2, -w / 2, d / 2 - bow); s.closePath()
  return s
}
function hull(w, hh, d, top) {
  // an extruded plan (a pointed bow at +z), dark below, a painted band under the rail, a deck
  const g = new Group()
  const geo = new ExtrudeGeometry(hullShape(w, d), { depth: hh, bevelEnabled: false }); geo.rotateX(Math.PI / 2) // extrude goes down from y = 0
  g.add(shade(at(new Mesh(geo, mat(C.hull, 0.8)), 0, top, 0)))
  const band = new ExtrudeGeometry(hullShape(w + 0.06, d + 0.06), { depth: 0.22, bevelEnabled: false }); band.rotateX(Math.PI / 2)
  g.add(shade(at(new Mesh(band, mat(C.band, 0.85)), 0, top - 0.1, 0)))
  const deck = new Mesh(new ExtrudeGeometry(hullShape(w - 0.2, d - 0.2), { depth: 0.02, bevelEnabled: false }).rotateX(Math.PI / 2), mat(C.wood, 0.9))
  deck.receiveShadow = true; g.add(at(deck, 0, top - 0.005, 0))
  return g
}
function windows(g, w, y, z, n, h, matW, side = 1, depthX = null) {
  // a row of n windows on a wall facing +z (or +x when depthX is given: the wall at x = depthX, along z)
  for (let i = 0; i < n; i++) {
    const k = (i + 0.5) / n - 0.5, m = new Mesh(new PlaneGeometry(w / n * 0.62, h), matW)
    if (depthX == null) at(m, k * w, y, z + side * 0.012, side > 0 ? 0 : Math.PI)
    else at(m, depthX + side * 0.012, y, z + k * w, side * Math.PI / 2)
    g.add(m)
  }
}
function ferry(w, h, d, rig, seed, lit) {
  const g = new Group(), hh = h * 0.42, top = -h / 2 + hh
  g.add(hull(w, hh, d, top))
  // the deckhouse aft of midships, a wheelhouse on it, a funnel; windows dark or warm (a light on)
  const dh = h * 0.3, hw = w * 0.78, hd = d * 0.46, hz = -d * 0.1
  g.add(shade(at(new Mesh(new BoxGeometry(hw, dh, hd), mat(C.paint, 0.85)), 0, top + dh / 2, hz)))
  const win = lit ? new MeshBasicMaterial({ color: C.warm, toneMapped: false }) : mat(C.glassNight, 0.3)
  for (const sx of [-1, 1]) windows(g, hd * 0.85, top + dh * 0.58, hz, 5, dh * 0.32, win, sx, sx * hw / 2)
  windows(g, hw * 0.8, top + dh * 0.58, hz + hd / 2, 3, dh * 0.32, win, 1)
  const wh = h * 0.2, ww = hw * 0.62, wd = hd * 0.36, wz = hz + hd * 0.18
  g.add(shade(at(new Mesh(new BoxGeometry(ww, wh, wd), mat(C.paint, 0.85)), 0, top + dh + wh / 2, wz)))
  windows(g, ww * 0.9, top + dh + wh * 0.55, wz + wd / 2, 3, wh * 0.45, win, 1)
  g.add(shade(at(new Mesh(new BoxGeometry(ww + 0.2, 0.08, wd + 0.2), mat(C.metal)), 0, top + dh + wh + 0.04, wz)))
  g.add(shade(at(new Mesh(new CylinderGeometry(0.22, 0.26, h * 0.22, 14), mat(C.band, 0.8)), 0, top + dh + h * 0.11, hz - hd * 0.32)))
  // rails along the deck
  // (w39-p2-previz3, bench 3.2: a bare rail read as "a wire through the deckhouse"): the rail stands on stanchions
  for (const sx of [-1, 1]) { g.add(shade(at(new Mesh(new BoxGeometry(0.05, 0.05, d * 0.7), mat(C.metal)), sx * (w / 2 - 0.08), top + 0.9, -d * 0.05)))
    for (let i = 0; i <= 8; i++) g.add(shade(at(new Mesh(new BoxGeometry(0.04, 0.9, 0.04), mat(C.metal)), sx * (w / 2 - 0.08), top + 0.45, -d * 0.4 + i * d * 0.0875))) }
  if (lit) { const l = new PointLight(C.warm, 3, 6, 2); l.position.set(0, top + dh * 0.6, hz + hd / 2 + 0.6); g.add(l)
    // lit windows glow and lay warm streaks on the water under them (both sides)
    // (w39-p2-previz3, bench 3.2: a 5 m halo sprite beside the deckhouse cut through the boat as a hard light/dark split)
    for (const sx of [-1, 1]) { const hs = halo(hd * 1.1, 0xffc070, 0.22); hs.material.depthTest = false; hs.renderOrder = -0.5; g.add(at(hs, sx * (hw / 2 + 0.2), top + dh * 0.58, hz))
      const r = new Mesh(new PlaneGeometry(hd * 0.8, 6), new MeshBasicMaterial({ map: streak(), color: 0xffb55a, transparent: true, opacity: 0.6, blending: AdditiveBlending, depthWrite: false, fog: false }))
      r.rotation.x = -Math.PI / 2; r.rotation.z = Math.PI / 2; r.userData.glow = true; g.add(at(r, sx * (w / 2 + 3), -h / 2 - 0.02, hz)) } }
  return g
}

function lighthouse(w, h, d, rig, seed, t) {
  const g = new Group(), y0 = -h / 2, towerH = h * 0.8, rb = w * 0.5, rt = w * 0.33
  // a tapering white tower with two dark bands, a gallery, the lantern room (lit), a cap
  const bands = [[0, 0.3, C.paint], [0.3, 0.42, C.band], [0.42, 0.72, C.paint], [0.72, 0.84, C.band], [0.84, 1, C.paint]]
  for (const [a, b, c] of bands) {
    const ra = rb + (rt - rb) * a, rb2 = rb + (rt - rb) * b, m = new Mesh(new CylinderGeometry(rb2, ra, towerH * (b - a), 28), mat(c, 0.85))
    g.add(shade(at(m, 0, y0 + towerH * (a + b) / 2, 0)))
  }
  const gy = y0 + towerH
  g.add(shade(at(new Mesh(new CylinderGeometry(rt * 1.45, rt * 1.45, 0.18, 28), mat(C.metal)), 0, gy + 0.09, 0)))
  const rail = at(new Mesh(new TorusGeometry(rt * 1.4, 0.03, 6, 32), mat(C.metal)), 0, gy + 0.9, 0); rail.rotation.x = Math.PI / 2; g.add(rail) // (bench: chaining .rotation on add() turned the whole tower)
  const lanternH = h * 0.09
  g.add(at(new Mesh(new CylinderGeometry(rt * 0.85, rt * 0.85, lanternH, 20), new MeshBasicMaterial({ color: 0xfff1c9 })), 0, gy + 0.18 + lanternH / 2, 0))
  g.add(shade(at(new Mesh(new ConeGeometry(rt * 1.05, h * 0.07, 20), mat(C.metal)), 0, gy + 0.18 + lanternH + h * 0.035, 0)))
  // the beam: it turns over the shot (t 0..1), a long soft cone of light out over the water, and the light it throws
  // (bench: the beam went up into the sky) it sweeps across the water in front of the tower, from the right side
  // toward the camera's left, a little down
  const ly = gy + 0.18 + lanternH / 2, a = (115 - 70 * (t || 0)) * Math.PI / 180, L = 46
  // w39-p2-previz2 (bench 2.1: "a solid grey cone with a visible seam"): ONE open cone of light (lightCone: additive,
  // fading along its length and toward its silhouette, no caps, no nested shells), a halo round the lantern, and where
  // the beam meets the sea a long soft glint on the water
  const pivot = at(new Group(), 0, ly, 0, a)
  const beam = lightCone(L, 3.4, 0xfff0c8, 0.4); beam.rotation.set(-Math.PI / 2 + 0.12, 0, 0); pivot.add(beam)
  const core = lightCone(L * 0.55, 1.1, 0xfff6dc, 0.5); core.rotation.set(-Math.PI / 2 + 0.12, 0, 0); pivot.add(core)
  g.add(pivot)
  const h1 = halo(rt * 9, 0xffe7b0, 1.0), h2 = halo(rt * 22, 0xffc070, 0.25); h1.material.depthTest = h2.material.depthTest = false
  g.add(at(h1, 0, ly, 0), at(h2, 0, ly, 0))
  // the beam's touch on the sea: a streak along its line on the water surface (the sea is at y0 - 0.8 below the tower)
  const glint = new Mesh(new PlaneGeometry(2.6, 30), new MeshBasicMaterial({ map: streak(), color: 0xffe3a8, transparent: true, opacity: 0.5, blending: AdditiveBlending, depthWrite: false, fog: false }))
  glint.rotation.x = -Math.PI / 2; glint.userData.glow = true
  const gp = at(new Group(), 0, y0 - 0.72, 0, a); glint.position.set(0, 0, 22); gp.add(glint); g.add(gp)
  // the lantern's own light washes the tower top; a soft fill on the tower so it stands out against the night sky
  const wash = new PointLight(0xbfcbe6, 30, h * 1.4, 1.2); wash.position.set(w * 2.5, y0 + h * 0.45, w * 3); g.add(wash)
  const glow = new PointLight(0xffe2a8, 40, 30, 1.6); glow.position.set(0, ly, 0); g.add(glow)
  const spot = new SpotLight(0xfff0c8, 900, 90, 0.11, 0.6, 1.4); spot.position.set(0, ly, 0)
  spot.target.position.set(Math.sin(a) * 40, -6, Math.cos(a) * 40); g.add(spot, spot.target)
  return g
}

function rocks(w, h, d, rig, seed, n = 5) {
  const g = new Group(), r = rng(seed)
  for (let i = 0; i < n; i++) {
    const geo = new IcosahedronGeometry(1, 1), p = geo.attributes.position
    for (let k = 0; k < p.count; k++) { const s = 0.8 + r() * 0.4; p.setXYZ(k, p.getX(k) * s, p.getY(k) * s * 0.75, p.getZ(k) * s) }
    geo.computeVertexNormals()
    const sz = 0.35 + r() * 0.4, m = new Mesh(geo, mat(r() < 0.5 ? C.stone : C.stoneDark, 0.97)); m.userData.flat = true
    m.scale.set(w * sz * 0.5, h * (0.6 + r() * 0.5), d * sz * 0.5)
    g.add(shade(at(m, (r() - 0.5) * w * 0.6, -h / 2 + m.scale.y * 0.55, (r() - 0.5) * d * 0.6, r() * 6.3)))
  }
  return g
}
function shore(w, h, d, rig, seed) {
  // (bench: a box read as a concrete slab) a low rolling mound of rock and shingle, its edge broken by boulders
  const g = new Group(), r = rng(seed), geo = new PlaneGeometry(w, d, 48, 48); geo.rotateX(-Math.PI / 2)
  const p = geo.attributes.position
  for (let i = 0; i < p.count; i++) { const x = p.getX(i) / (w / 2), z = p.getZ(i) / (d / 2), edge = Math.max(Math.abs(x), Math.abs(z))
    p.setY(i, h / 2 - Math.pow(edge, 4) * (h + 0.6) + 0.12 * Math.sin(p.getX(i) * 1.3 + r() * 0.3) * Math.cos(p.getZ(i) * 1.1)) }
  geo.computeVertexNormals()
  g.add(shade(new Mesh(geo, mat(C.stoneDark, 0.97))))
  for (const [ox, oz, ow, od] of [[0, d / 2 - 0.8, w, 2], [-w / 2 + 0.8, 0, 2, d], [w / 2 - 0.8, 0, 2, d]]) { const e = rocks(ow, 1.0, od, rig, seed + ox + oz, 10); e.position.set(ox, h / 2 - 0.35, oz); g.add(e) }
  return g
}

function cabin(w, h, d, rig, seed) {
  // a room seen from inside (walls face in, so the near wall never hides the shot) inside a painted shell seen from
  // outside (faces out): from outside it is a closed deckhouse, from inside a room. The ceiling is the shell's roof.
  const g = new Group(), inner = mat(0x5e5248, 0.92, { side: BackSide }), outer = mat(C.paint, 0.85, { side: FrontSide })
  const room = shade(new Mesh(new BoxGeometry(w, h + 0.01, d), inner)); room.position.y = 0.005 - 0.01; room.castShadow = false; g.add(room) // (its floor face just under the set's floor: no z-fight)
  const shell = shade(new Mesh(new BoxGeometry(w + 0.14, h + 0.12, d + 0.14), outer)); shell.position.y = 0.06; g.add(shell)
  // night windows: blue panes inside (the dark outside), warm panes outside (the light is on)
  // (bench 3.1: flat navy slabs read as "painted panels") night windows from inside: a dark sky over a darker sea with a
  // faint moonlit line between them (a canvas, built once), each in a varnished wooden frame with a cross bar
  const inWin = new MeshBasicMaterial({ map: nightPane(), color: 0x8a8a8a }), outWin = new MeshBasicMaterial({ color: C.warm, toneMapped: false })
  windows(g, w * 0.8, h * 0.18, -d / 2 + 0.02, 3, h * 0.28, inWin, 1)
  for (let i = 0; i < 3; i++) { const x = ((i + 0.5) / 3 - 0.5) * w * 0.8, pw = w * 0.8 / 3 * 0.62, ph = h * 0.28, fm = mat(C.woodDark, 0.8)
    for (const [fw, fh, fx, fy] of [[pw + 0.08, 0.05, 0, ph / 2 + 0.02], [pw + 0.08, 0.06, 0, -ph / 2 - 0.02], [0.05, ph + 0.06, -pw / 2 - 0.02, 0], [0.05, ph + 0.06, pw / 2 + 0.02, 0]]) // (w39-p2-previz3: no centre bar: under a lamp before the pane it read as the lamp's post)
      g.add(shade(at(new Mesh(new BoxGeometry(fw, fh, 0.04), fm), x + fx, h * 0.18 + fy, -d / 2 + 0.03))) }
  // wainscot: a darker wooden band round the walls below the windows, a ship's interior rather than a plain room
  for (const [bw, bd, bx, bz] of [[w - 0.02, 0.03, 0, -d / 2 + 0.03], [0.03, d - 0.02, -w / 2 + 0.03, 0], [0.03, d - 0.02, w / 2 - 0.03, 0]])
    g.add(shade(at(new Mesh(new BoxGeometry(bw, 0.9, bd), mat(C.woodDark, 0.85)), bx, -h / 2 + 0.45, bz)))
  windows(g, w * 0.8, h * 0.18, -d / 2 - 0.08, 3, h * 0.28, outWin, -1)
  for (const sx of [-1, 1]) { windows(g, d * 0.6, h * 0.18, 0, 2, h * 0.28, inWin, -sx, sx * (w / 2 - 0.02)); windows(g, d * 0.6, h * 0.18, 0, 2, h * 0.28, outWin, sx, sx * (w / 2 + 0.08)) }
  // seen from outside it is the ferry's deckhouse (the same funnel and roof rail as the ferry piece)
  g.add(shade(at(new Mesh(new BoxGeometry(w + 0.4, 0.1, d + 0.4), mat(C.metal)), 0, h / 2 + 0.17, 0)))
  g.add(shade(at(new Mesh(new CylinderGeometry(0.3, 0.36, 1.4, 14), mat(C.band, 0.8)), 0, h / 2 + 0.9, -d / 2 - 0.9)))
  const wh = 1.0, ww = w * 0.6, wd = d * 0.45
  g.add(shade(at(new Mesh(new BoxGeometry(ww, wh, wd), mat(C.paint, 0.85, { side: FrontSide })), 0, h / 2 + 0.22 + wh / 2, 0.2)))
  windows(g, ww * 0.9, h / 2 + 0.22 + wh * 0.55, 0.2 + wd / 2, 3, wh * 0.45, outWin, 1)
  return g
}
let nightTex = null
function nightPane() {
  if (nightTex) return nightTex
  const c = document.createElement('canvas'); c.width = 64; c.height = 64; const g = c.getContext('2d'), sky = g.createLinearGradient(0, 0, 0, 40)
  sky.addColorStop(0, '#060a16'); sky.addColorStop(1, '#16203a'); g.fillStyle = sky; g.fillRect(0, 0, 64, 40)
  g.fillStyle = '#4a5878'; g.fillRect(0, 39, 64, 1); const sea = g.createLinearGradient(0, 41, 0, 64); sea.addColorStop(0, '#0e1528'); sea.addColorStop(1, '#04060c'); g.fillStyle = sea; g.fillRect(0, 41, 64, 23)
  nightTex = new CanvasTexture(c)
  return nightTex
}
function lamp(w, h, d, rig) {
  // a hanging cabin lamp: the cord runs up through the ceiling (never out of the picture into the matte), an open brass
  // shade glowing warm inside, a bright bulb with a halo, a soft cone of light down to the console, and a warm point
  // light with falloff (lights() makes the rig's practical key from it: the corners stay dark)
  const g = new Group(), cl = Math.max(0.4, (rig.ceil || 0.8) - h * 0.32) // (w39-p2-previz3: the cord runs all the way to the ceiling)
  g.add(at(new Mesh(new CylinderGeometry(0.008, 0.008, cl, 6), mat(C.brass, 0.5, { emissive: new Color(0x3a2810) })), 0, h * 0.32 + cl / 2, 0)) // (a brass cord catches the light: dark, the shade floated)
  g.add(at(new Mesh(new CylinderGeometry(0.06, 0.08, 0.04, 16), mat(C.brass, 0.5, { metalness: 0.3 })), 0, (rig.ceil || 0.5) - 0.02, 0)) // the rose on the ceiling
  // w39-p2-previz3 (bench 3.1: "the ceiling is the brightest surface, the outside of an opaque shade lit as if from in
  // front"): the shade's outside is dark brass (its light is inside), the glow sits only in and under the shade's mouth
  const s = new Mesh(new ConeGeometry(w * 0.5, h * 0.55, 24, 1, true), mat(C.brass, 0.5, { metalness: 0.3, side: FrontSide, emissive: new Color(0x2e200f) })); s.castShadow = false // (w39-p2-previz4: an arm beside the lamp lay in the shade's shadow as a black cut-out)
  const inside = new Mesh(new ConeGeometry(w * 0.49, h * 0.54, 24, 1, true), new MeshBasicMaterial({ color: 0xffd08a, side: BackSide, toneMapped: false }))
  g.add(at(s, 0, h * 0.05, 0), at(inside, 0, h * 0.05, 0))
  g.add(at(new Mesh(new SphereGeometry(w * 0.16, 16, 12), new MeshBasicMaterial({ color: 0xfff6e0, toneMapped: false })), 0, -h * 0.16, 0))
  g.add(at(halo(w * 0.7, 0xffd9a0, 0.55), 0, -h * 0.24, 0))
  const cone = lightCone(1.7, w * 2.4, 0xffb766, 0.11); cone.position.set(0, -h * 0.2, 0); g.add(cone)
  const pool = new SpotLight(0xffc98a, 3.5, 4, 0.7, 0.6, 2); // (w39-p2-previz4: 0.7x: the surface under it keeps tone) // (w39-p2-previz3: 22 blew a table 0.4 m under it to white; the rig's key does the room)
   pool.position.set(0, -h * 0.1, 0); pool.target.position.set(0, -3, 0); pool.castShadow = true; g.add(pool, pool.target)
  return g
}
function console_(w, h, d) {
  // a ship's console: a cabinet with a sloped top, a wheel on its front, a brass key, two dials
  const g = new Group()
  g.add(shade(new Mesh(new BoxGeometry(w, h * 0.85, d), mat(C.woodDark, 0.9))))
  const top = shade(new Mesh(new BoxGeometry(w, 0.06, d * 1.05), mat(C.wood, 0.85))); top.position.set(0, h * 0.43, 0.02); top.rotation.x = 0.28; g.add(top)
  const wheel = new Group(), wr = Math.min(0.32, h * 0.32)
  wheel.add(shade(new Mesh(new TorusGeometry(wr, 0.025, 8, 28), mat(C.wood, 0.8))))
  for (let i = 0; i < 8; i++) { const sp = new Mesh(new CylinderGeometry(0.012, 0.012, wr * 2.3, 6), mat(C.wood, 0.8)); sp.rotation.z = i * Math.PI / 8; wheel.add(sp) }
  wheel.position.set(-w * 0.18, h * 0.25, d / 2 + 0.12); g.add(wheel)
  // (w39-p2-previz4, sheet 3.1: the key read as "a stub or knob"): a brass lock plate on the sloped top near its front
  // edge, the key standing in it with a flat bow, where a hand at the helm reaches it
  { const brass = mat(0xd4a548, 0.3, { metalness: 0.6, emissive: new Color(0x4a3410) }), kz = d * 0.3, ky = h * 0.43 + 0.03 - kz * Math.tan(0.28)
    const plate = new Mesh(new CylinderGeometry(0.035, 0.035, 0.012, 20), brass); plate.rotation.x = 0.28; g.add(at(plate, w * 0.25, ky, kz))
    g.add(at(new Mesh(new CylinderGeometry(0.008, 0.008, 0.05, 8), brass), w * 0.25, ky + 0.025, kz))
    const bow = new Mesh(new TorusGeometry(0.032, 0.011, 8, 20), brass); g.add(at(bow, w * 0.25, ky + 0.08, kz, 0.5)) }
  for (const x of [0.05, 0.3]) { const dial = new Mesh(new CylinderGeometry(0.06, 0.06, 0.02, 20), mat(C.metal, 0.5)) /* (w39-p2-previz4: dark dials: brass ones read as "the key") */; dial.rotation.x = Math.PI / 2 - 0.28; g.add(at(dial, w * x - w * 0.05, h * 0.47, -d * 0.1)) }
  return g
}
function bollard(w, h) {
  const g = new Group()
  g.add(shade(at(new Mesh(new CylinderGeometry(w * 0.4, w * 0.45, h * 0.8, 14), mat(C.metal, 0.6)), 0, -h * 0.1, 0)))
  g.add(shade(at(new Mesh(new CylinderGeometry(w * 0.5, w * 0.42, h * 0.2, 14), mat(C.metal, 0.6)), 0, h * 0.4, 0)))
  return g
}
function rope(w, h) {
  const g = new Group(), n = 3
  for (let i = 0; i < n; i++) { const t = new Mesh(new TorusGeometry(w * 0.36 - i * 0.02, h / (n * 2), 8, 24), mat(C.rope, 0.95)); t.rotation.x = Math.PI / 2; g.add(shade(at(t, 0, -h / 2 + h / (n * 2) + i * h / n, 0))) }
  return g
}
function suitcase(w, h, d) {
  const g = new Group()
  g.add(shade(new Mesh(new BoxGeometry(w, h, d), mat(C.leather, 0.8))))
  for (const sx of [-0.3, 0.3]) g.add(shade(at(new Mesh(new BoxGeometry(0.04, h + 0.01, d + 0.01), mat(C.woodDark, 0.8)), sx * w, 0, 0)))
  const hd = new Mesh(new TorusGeometry(0.07, 0.014, 6, 14, Math.PI), mat(C.woodDark)); g.add(shade(at(hd, 0, h / 2, 0)))
  return g
}
function crate(w, h, d) {
  const g = new Group(); g.add(shade(new Mesh(new BoxGeometry(w * 0.96, h * 0.96, d * 0.96), mat(C.wood, 0.95))))
  for (const y of [-1, 1]) for (const z of [-1, 1]) g.add(shade(at(new Mesh(new BoxGeometry(w, 0.05, 0.05), mat(C.woodDark)), 0, y * (h / 2 - 0.025), z * (d / 2 - 0.025))))
  return g
}
function bench(w, h, d) {
  const g = new Group(); g.add(shade(at(new Mesh(new BoxGeometry(w, 0.06, d), mat(C.wood)), 0, h / 2 - 0.03, 0)))
  for (const sx of [-1, 1]) g.add(shade(at(new Mesh(new BoxGeometry(0.06, h - 0.06, d * 0.85), mat(C.woodDark)), sx * (w / 2 - 0.08), -0.03, 0)))
  return g
}
function table(w, h, d) {
  const g = new Group(); g.add(shade(at(new Mesh(new BoxGeometry(w, 0.05, d), mat(C.wood)), 0, h / 2 - 0.025, 0)))
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(shade(at(new Mesh(new BoxGeometry(0.05, h - 0.05, 0.05), mat(C.woodDark)), sx * (w / 2 - 0.06), -0.025, sz * (d / 2 - 0.06))))
  return g
}
function chair(w, h, d) {
  const g = new Group(), seat = Math.min(h, 0.46)
  g.add(shade(at(new Mesh(new BoxGeometry(w, 0.05, d), mat(C.woodDark)), 0, -h / 2 + seat, 0)))
  if (h > seat + 0.1) g.add(shade(at(new Mesh(new BoxGeometry(w, h - seat, 0.05), mat(C.woodDark)), 0, -h / 2 + seat + (h - seat) / 2, -d / 2 + 0.025)))
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(shade(at(new Mesh(new BoxGeometry(0.04, seat, 0.04), mat(C.woodDark)), sx * (w / 2 - 0.03), -h / 2 + seat / 2, sz * (d / 2 - 0.03))))
  return g
}

/** A kit piece for a set box, centred and turned like the box (null: not a kit name). ``t`` = the shot time 0..1. */
function kitPiece(box, rig, t = 0, { lit = false } = {}) {
  const kind = kitOf(box.name)
  if (!kind) return null
  const [w, h, d] = box.size, seed = box.id || box.name
  const make = { water, pier, ferry: (a, b, c) => ferry(a, b, c, rig, seed, lit), hull: (a, b, c) => { const g = new Group(); g.add(hull(a, b, c, b / 2)); return g }, lighthouse: (a, b, c) => lighthouse(a, b, c, rig, seed, t),
    rocks, shore, cabin, lamp: (a, b, c) => lamp(a, b, c, { ...rig, ceil: box.ceil }), console: console_, bollard, rope, suitcase, crate, bench, table, chair }[kind]
  const g = make(w, h, d, rig, seed)
  g.position.set(...box.pos); g.rotation.y = ((box.yaw || 0) * Math.PI) / 180
  g.userData.kit = kind
  return g
}

export { SEATS, kitOf, kitPiece, streak }
