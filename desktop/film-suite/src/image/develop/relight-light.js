// Relight stage 1: live light on the picture's shape (H.1d). The image engine measures the surface
// normals once per picture (MoGe-2, /image/geometry-job) and the subject (the AI subject mask);
// this module lights the picture with them in one WebGL2 pass while a control moves. The lit
// picture is also what Generate sends to the edit model (stage 2), so the model gets the direction
// right (measured: from the left +45 on the live base against +14 from words alone).
//
// Per pixel, in linear light (prototype v5, measured left +39 / right -41, a blue jacket stays blue):
//   key  = clamp((n.l + wrap) / (1 + wrap)) * (1 - falloff + falloff * side)   side: the picture half the light comes from
//   key  = (key / mean key) ^ contrast                                         ratio light: exposure stays, contrast pushes
//   acc  = (fill + tone * strength * key) / mean acc
//   out  = picture * (Y(acc) * (1 + TINT * (acc / Y(acc) - 1)))              the light changes brightness fully, colour by TINT
//   rim  = band * facing * (1 - n.z) * 3, only for light from behind (then key * 0.35, exposure * 0.6):
//          out *= 1 + tone * RIM_GAIN * (1 - exp(-rim)), then a soft shoulder above white
// Stage 1b shadows (NKD Relight's screen-space tracer, relighting_node.py _shadow_factor_gpu): the
// depth pass (MoGe-2 disparity, 1 = near) is a height field; from each pixel the GPU marches
// SHADOW_STEPS steps towards the light over SHADOW_RANGE of the long side (the ray rises by the
// light's elevation), and a surface above the ray (by more than SHADOW_BIAS + SHADOW_SLOPE * t)
// occludes it; the light's softness widens the ramp and the rays (the penumbra). key *= 1 - shadows *
// occlusion. A light from behind casts none (a height field cannot place it); fill and rim are never shadowed.
// The means come from a 128 px grid of the same planes (the CPU), the shading from the GPU. The
// planes are built at most RELIGHT_GEO_MAX px on the long side and sampled with linear filtering:
// the shape is smooth, the picture keeps its full resolution.
export const RELIGHT_GEO_MAX = 1024
export const relightGeoSize = (w, h) => { const k = Math.min(1, RELIGHT_GEO_MAX / Math.max(w, h)); return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))] }

export const RELIGHT_DIRS = { 'from the left': [-1, 0, 0.35], 'from the right': [1, 0, 0.35], 'from the front': [0, 0, 1], 'from behind': [-0.35, 0.35, -1], 'from above': [0, 1, 0.35], 'from below': [0, -1, 0.35] }
export const RELIGHT_TONES = { 'warm golden': [1, 0.72, 0.42], 'neutral white': [1, 1, 1], 'cool blue': [0.55, 0.7, 1], 'soft daylight': [1, 0.96, 0.9], 'dim, moody': [1, 0.82, 0.62] }
// The controls: [id, label, min, max, step, default]. Each light has its own Strength and Softness
// (Photoshop Relight: intensity and diffusion per light); Contrast and Fill belong to the scene.
// Strength scales the light against Fill.
export const RELIGHT_LIGHT_CONTROLS = [['strength', 'Strength', 0, 2, 0.01, 1], ['softness', 'Softness', 0, 1, 0.01, 0.15]]
// Background: the share of the new light on what is not the subject (NKD Relight: a light confined to
// the subject mask, or to the rest); 1 = like the subject (stage 1), 0 = the background keeps its own light.
export const RELIGHT_SCENE_CONTROLS = [['contrast', 'Contrast', 0.5, 4, 0.01, 2.2], ['fill', 'Fill', 0, 1, 0.01, 0.2], ['shadows', 'Shadows', 0, 1, 0.01, 0.6], ['background', 'Background', 0, 1, 0.01, 1]]
export const RELIGHT_CONTROLS = [...RELIGHT_LIGHT_CONTROLS, ...RELIGHT_SCENE_CONTROLS]
export const RELIGHT_DEFAULT = Object.fromEntries(RELIGHT_CONTROLS.map(c => [c[0], c[5]]))
// Up to three lights (Photoshop Relight: at least one, at most three), lit in one pass.
export const RELIGHT_LIGHTS_MAX = 3
export const SHADOW_STEPS = 24, SHADOW_RANGE = 0.15, SHADOW_BIAS = 0.012, SHADOW_SLOPE = 0.03, SHADOW_WINDOW = 0.5, SHADOW_SPREAD = 0.3
const TINT = 0.35, FALLOFF = 0.5, STRENGTH = 1.5, GRID = 128, EXPOSE_CAP = 2.5, BACK_EXPOSE = 0.6, RIM_GAIN = 6, KEY_FLOOR = 0.3
// Light from behind reaches few surfaces; capped they cannot clip (feet, measured). Side light keeps its range.
const exposeCap = R => (R.lights.some(L => L.dir[2] < 0) ? EXPOSE_CAP : 1e3)
// Dim, moody: less fill than the picks' default (prototype: ambient 0.08), when every light is.
const toneFill = tones => (tones.length && tones.every(t => t === 'dim, moody') ? 0.4 : 1)

const norm3 = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l] }

// Box blur of `ch` interleaved channels with radius r (integral image, edges clamped).
function boxBlur(src, w, h, ch, r) {
  if (r <= 0) return src.slice()
  const W = w + 1, sum = new Float64Array(W * (h + 1) * ch), out = new Float32Array(w * h * ch)
  for (let y = 0; y < h; y++) for (let c = 0; c < ch; c++) { let row = 0; for (let x = 0; x < w; x++) { row += src[(y * w + x) * ch + c]; sum[((y + 1) * W + x + 1) * ch + c] = sum[(y * W + x + 1) * ch + c] + row } }
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1)
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1), n = (y1 - y0) * (x1 - x0)
      for (let c = 0; c < ch; c++) out[(y * w + x) * ch + c] = (sum[(y1 * W + x1) * ch + c] - sum[(y0 * W + x1) * ch + c] - sum[(y1 * W + x0) * ch + c] + sum[(y0 * W + x0) * ch + c]) / n
    }
  }
  return out
}
const renorm = (n, i) => { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1e-4; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l }

// The planes the light reads, once per picture: smoothed normals (RGB32F, OpenGL: x right, y up,
// z to the viewer; the background flattened towards a frontal plane, its leaves are noise), the
// subject (0..1) and the rim band inside its silhouette. `normalsRgba`, `subject`: 8-bit at w x h
// (subject: one byte per pixel, null = everything is subject). `depthRgba`: the depth pass (8-bit
// grey, R used) at w x h, or null (then nothing casts a shadow).
export function relightPrep(normalsRgba, subject, w, h, depthRgba = null) {
  const k = Math.max(w, h) / RELIGHT_GEO_MAX, n = new Float32Array(w * h * 3), s = new Float32Array(w * h)
  for (let i = 0, j = 0; i < w * h; i++, j += 4) { n[i * 3] = normalsRgba[j] / 127.5 - 1; n[i * 3 + 1] = normalsRgba[j + 1] / 127.5 - 1; n[i * 3 + 2] = normalsRgba[j + 2] / 127.5 - 1; renorm(n, i * 3); s[i] = subject ? subject[i] / 255 : 1 }
  const fine = boxBlur(n, w, h, 3, Math.max(1, Math.round(2 * k)))
  const broad = subject ? boxBlur(n, w, h, 3, Math.max(2, Math.round(24 * k))) : null
  const soft = subject ? boxBlur(s, w, h, 1, Math.max(1, Math.round(10 * k))) : null
  const band = new Float32Array(w * h)
  for (let i = 0; i < w * h; i++) {
    const a = i * 3
    renorm(fine, a)
    if (broad) { broad[a + 2] += 1.5; renorm(broad, a); for (let c = 0; c < 3; c++) fine[a + c] = fine[a + c] * s[i] + broad[a + c] * (1 - s[i]); renorm(fine, a) }
    band[i] = soft ? Math.min(1, Math.max(0, (s[i] - soft[i]) * 3)) ** 1.5 : 0
  }
  // The grid for the means: every plane sampled at GRID x GRID (nearest).
  const gw = Math.min(GRID, w), gh = Math.min(GRID, h), grid = { w: gw, h: gh, n: new Float32Array(gw * gh * 3), s: new Float32Array(gw * gh), b: new Float32Array(gw * gh) }
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    const sx = Math.min(w - 1, Math.floor((x + 0.5) * w / gw)), sy = Math.min(h - 1, Math.floor((y + 0.5) * h / gh)), i = sy * w + sx, g = y * gw + x
    grid.n.set(fine.subarray(i * 3, i * 3 + 3), g * 3); grid.s[g] = s[i]; grid.b[g] = band[i]
  }
  let depth = null
  if (depthRgba) { depth = new Float32Array(w * h); for (let i = 0; i < w * h; i++) depth[i] = depthRgba[i * 4] / 255 }
  return { w, h, normals: fine, subject: s, band, grid, depth, hasSubject: Boolean(subject) }
}

// The lights as the shader takes them: `lights` [{ tone, dir, strength, softness, on }] (dir: a
// preset's words or a vector, x right, y up, z towards the viewer), `scene` { contrast, fill }.
// Lights that are off do not count; with none on there is nothing to light (null).
export function relightRig(lights, scene) {
  const s = { ...RELIGHT_DEFAULT, ...(scene || {}) }, on = (lights || []).filter(l => l && l.on !== false).slice(0, RELIGHT_LIGHTS_MAX)
  if (!on.length) return null
  return {
    lights: on.map(l => ({ dir: norm3(Array.isArray(l.dir) ? l.dir : RELIGHT_DIRS[l.dir] || RELIGHT_DIRS['from the left']), rgb: Array.isArray(l.rgb) ? l.rgb : RELIGHT_TONES[l.tone] || RELIGHT_TONES['neutral white'], strength: STRENGTH * (Number.isFinite(l.strength) ? l.strength : 1), wrap: Number.isFinite(l.softness) ? l.softness : 0.15 })),
    contrast: s.contrast, fill: s.fill * toneFill(on.map(l => l.tone)), shadows: s.shadows, background: s.background
  }
}

// The per-pixel terms (shared by the grid means and, as GLSL below, the shader).
function terms(L, nx, ny, nz, s, band, u, v) {
  const [lx, ly, lz] = L.dir, hyp = Math.hypot(lx, ly)
  let key = Math.min(1, Math.max(0, (nx * lx + ny * ly + nz * lz + L.wrap) / (1 + L.wrap)))
  const side = hyp > 0.1 ? Math.min(1, Math.max(0, 0.5 + 0.5 * (u * lx + v * ly) / hyp)) : 1
  key *= 1 - FALLOFF + FALLOFF * side
  let rim = 0
  if (lz < 0) {
    const facing = hyp > 0.1 ? Math.min(1, Math.max(0, (nx * lx + ny * ly) / hyp + 0.15)) : Math.min(1, Math.max(0, ny + 0.3))
    rim = band * facing * (1 - nz) * 3
  }
  return { key, rim }
}

// The means on the grid: of each light's key, then of the light they add up to.
export function relightMeans(prep, R) {
  const { grid: g } = prep, N = g.w * g.h
  const keys = R.lights.map(L => {
    const k = new Float32Array(N)
    let km = 0
    for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
      const i = y * g.w + x
      k[i] = terms(L, g.n[i * 3], g.n[i * 3 + 1], g.n[i * 3 + 2], g.s[i], g.b[i], (x + 0.5) / g.w * 2 - 1, 1 - (y + 0.5) / g.h * 2).key; km += k[i]
    }
    // A light that reaches few surfaces (from behind) has a small mean: the ratio would blow those up
    // into stripes (measured: black trousers 19 -> 61 of 255 without any rim). The floor keeps it a key.
    return { k, km: Math.max(KEY_FLOOR, km / N), back: L.dir[2] < 0 ? 0.35 : 1, tone: (L.rgb[0] + L.rgb[1] + L.rgb[2]) / 3, strength: L.strength }
  })
  let am = 0
  // The rim is a highlight on top: it stays out of the exposure mean (measured: with it, light
  // from behind darkened the whole picture by 44 of 255 while the rim clipped).
  // Each pixel counts at most EXPOSE_CAP: a light that reaches few pixels (from behind) makes them
  // clip anyway, and counting their full value darkened everything else (measured -44 of 255).
  const cap = exposeCap(R)
  for (let i = 0; i < N; i++) { let a = R.fill; for (const K of keys) a += K.tone * K.strength * (K.k[i] / K.km) ** R.contrast * K.back; am += Math.min(cap, a) }
  // A scene lit from behind is exposed brighter (BACK_EXPOSE), by the share of its light that comes from behind.
  const all = keys.reduce((s, K) => s + K.strength, 0), behind = keys.reduce((s, K) => s + (K.back < 1 ? K.strength : 0), 0)
  return { keyMeans: keys.map(K => K.km), accMean: Math.max(1e-3, am / N) / (all > 0 ? 1 - (1 - BACK_EXPOSE) * behind / all : 1), cap }
}

const VS = `#version 300 es
in vec2 aPos; void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`
const FS = `#version 300 es
precision highp float;
uniform highp sampler2D uSrc, uNrm, uSub, uDep;
uniform int uN; uniform vec3 uDir[${RELIGHT_LIGHTS_MAX}], uRgb[${RELIGHT_LIGHTS_MAX}]; uniform float uWrap[${RELIGHT_LIGHTS_MAX}], uStrength[${RELIGHT_LIGHTS_MAX}], uKeyMean[${RELIGHT_LIGHTS_MAX}];
uniform float uContrast, uFill, uAccMean, uCap, uShadow, uBg;
// 1 / picture size, from the CPU: a division in the shader rounded either way from draw to draw
// (ANGLE on D3D11, measured: uv.x 0.49916664 or 0.49916667 for the same pixel), one pixel flipped a level.
uniform vec2 uInvSize;
out vec4 outColor;
// 1 = lit, 0 = in full shadow; uv: row 0 at the top, d: x right, y up, z towards the viewer.
// Three rays (the light's centre and its two edges, spread by its softness: a larger light, a wider
// penumbra that grows with the distance to the occluder); an occluder counts less the farther it is
// (the shadow fades out inside SHADOW_RANGE instead of ending in a hard line).
float shadowOf(vec2 uv, vec3 d, float soft) {
  if (uShadow <= 0.0 || d.z < 0.0 || length(d.xy) < 1e-3) return 1.0;
  vec2 gs = vec2(textureSize(uDep, 0)), k = max(gs.x, gs.y) / gs, dir = normalize(vec2(d.x, -d.y));
  float d0 = texture(uDep, uv).r, win = ${SHADOW_WINDOW.toFixed(2)} * soft + 0.02, rise = d.z / max(length(d.xy), 1e-3), spread = ${SHADOW_SPREAD.toFixed(2)} * soft, sum = 0.0;
  for (int r = -1; r <= 1; r++) {
    float a = float(r) * spread, c = cos(a), s = sin(a);
    vec2 per = vec2(c * dir.x - s * dir.y, s * dir.x + c * dir.y) * k;
    float occ = 0.0;
    for (int i = 1; i <= ${SHADOW_STEPS}; i++) {
      float f = float(i) / ${SHADOW_STEPS}.0, t = f * ${SHADOW_RANGE.toFixed(3)};
      vec2 q = uv + per * t;
      if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) break;
      float surplus = texture(uDep, q).r - d0 - rise * t - ${SHADOW_BIAS.toFixed(3)} - ${SHADOW_SLOPE.toFixed(3)} * t;
      occ = max(occ, clamp(surplus / win, 0.0, 1.0) * (1.0 - f * f));
    }
    sum += occ;
  }
  return 1.0 - uShadow * sum / 3.0;
}
vec3 dec(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c)); }
vec3 enc(vec3 c) { c = clamp(c, 0.0, 1.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c)); }
void main() {
  // Row y of the framebuffer is row y of the picture (row 0 at the top), so readPixels needs no flip.
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec2 uv = (vec2(p) + 0.5) * uInvSize;
  vec3 n = normalize(texture(uNrm, uv).rgb); vec2 sb = texture(uSub, uv).rg;
  float u = uv.x * 2.0 - 1.0, v = 1.0 - uv.y * 2.0;
  vec3 acc = vec3(uFill), rimMul = vec3(1.0);
  for (int j = 0; j < ${RELIGHT_LIGHTS_MAX}; j++) {
    if (j >= uN) break;
    vec3 d = uDir[j];
    float hyp = length(d.xy);
    float key = clamp((dot(n, d) + uWrap[j]) / (1.0 + uWrap[j]), 0.0, 1.0);
    float side = hyp > 0.1 ? clamp(0.5 + 0.5 * (u * d.x + v * d.y) / hyp, 0.0, 1.0) : 1.0;
    key = pow(key * (${(1 - FALLOFF).toFixed(2)} + ${FALLOFF.toFixed(2)} * side) / uKeyMean[j], uContrast);
    float rim = 0.0;
    if (d.z < 0.0) {
      float facing = hyp > 0.1 ? clamp(dot(n.xy, d.xy) / hyp + 0.15, 0.0, 1.0) : clamp(n.y + 0.3, 0.0, 1.0);
      rim = sb.y * facing * (1.0 - n.z) * 3.0;
      key *= 0.35;
    }
    acc += uRgb[j] * uStrength[j] * key * shadowOf(uv, d, uWrap[j]);
    // The rim: added light in the light's own colour, rolled off (a dark shoe must not turn white).
    // Reflected, so it scales the surface (measured: added light lifted black cloth from 19 to 75 of
    // 255, a printed stripe); black cloth catches a faint edge, light materials a bright one.
    rimMul *= 1.0 + uRgb[j] * ${RIM_GAIN.toFixed(2)} * (1.0 - exp(-rim)) * sb.x;
  }
  // Capped like the mean: a few surfaces turned to a light from behind (feet, measured) would clip.
  acc = min(acc, vec3(uCap)) / uAccMean;
  float y = max(dot(acc, vec3(0.2126, 0.7152, 0.0722)), 1e-4);
  acc = y * (1.0 + ${TINT.toFixed(2)} * (acc / y - 1.0));
  // The background takes its share of the new light (Background); the subject all of it.
  vec3 gain = mix(vec3(1.0), acc * rimMul, mix(uBg, 1.0, clamp(sb.x, 0.0, 1.0)));
  vec3 lin = dec(texelFetch(uSrc, p, 0).rgb) * gain;
  outColor = vec4(enc(lin / (1.0 + max(lin - 1.0, 0.0))), 1.0);
}`

// The engine on its own canvas (one GL context, kept while the Relight panel lives).
export function createRelightEngine(canvas) {
  const gl = canvas.getContext('webgl2', { premultipliedAlpha: false, preserveDrawingBuffer: true, antialias: false })
  if (!gl) throw new Error('WebGL2 is not available')
  const shader = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s }
  const prog = gl.createProgram()
  gl.attachShader(prog, shader(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog))
  gl.useProgram(prog)
  const quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
  const aPos = gl.getAttribLocation(prog, 'aPos'); gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0)
  const U = name => gl.getUniformLocation(prog, name)
  const tex = (unit, name) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); gl.uniform1i(U(name), unit); return t }
  const tSrc = tex(0, 'uSrc'), tNrm = tex(1, 'uNrm'), tSub = tex(2, 'uSub'), tDep = tex(3, 'uDep')
  for (const [t, unit] of [[tNrm, 1], [tSub, 2], [tDep, 3]]) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR) }
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
  let size = null, src = null, geo = null
  return {
    setPicture(rgba, w, h) {
      if (src === rgba) return
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tSrc)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba)
      src = rgba; size = { w, h }; canvas.width = w; canvas.height = h
    },
    setGeometry(prep) {
      if (geo === prep) return
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tNrm)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB16F, prep.w, prep.h, 0, gl.RGB, gl.FLOAT, prep.normals)
      const sb = new Float32Array(prep.w * prep.h * 2)
      for (let i = 0; i < prep.w * prep.h; i++) { sb[i * 2] = prep.subject[i]; sb[i * 2 + 1] = prep.band[i] }
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, tSub)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, prep.w, prep.h, 0, gl.RG, gl.FLOAT, sb)
      // Without a depth pass a flat one: nothing rises above a ray, nothing is shadowed.
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, tDep)
      if (prep.depth) gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, prep.w, prep.h, 0, gl.RED, gl.FLOAT, prep.depth)
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, 1, 1, 0, gl.RED, gl.FLOAT, new Float32Array([0]))
      geo = prep
    },
    // The lit picture: RGBA8, row 0 at the top (the geometry may be smaller: it is sampled).
    // `R`: relightRig(...).
    render(R) {
      if (!size || !geo || !R) return null
      const m = relightMeans(geo, R), n = R.lights.length, pad = (k, f) => Array.from({ length: RELIGHT_LIGHTS_MAX * k }, (_, i) => (i < n * k ? f(i) : 0))
      gl.uniform1i(U('uN'), n)
      gl.uniform3fv(U('uDir'), pad(3, i => R.lights[Math.floor(i / 3)].dir[i % 3])); gl.uniform3fv(U('uRgb'), pad(3, i => R.lights[Math.floor(i / 3)].rgb[i % 3]))
      gl.uniform1fv(U('uWrap'), pad(1, i => R.lights[i].wrap)); gl.uniform1fv(U('uStrength'), pad(1, i => R.lights[i].strength)); gl.uniform1fv(U('uKeyMean'), pad(1, i => m.keyMeans[i]))
      gl.uniform1f(U('uContrast'), R.contrast); gl.uniform1f(U('uFill'), R.fill)
      gl.uniform1f(U('uAccMean'), m.accMean); gl.uniform1f(U('uCap'), m.cap); gl.uniform1f(U('uShadow'), geo.depth ? R.shadows : 0); gl.uniform1f(U('uBg'), Number.isFinite(R.background) ? R.background : 1)
      gl.uniform2f(U('uInvSize'), 1 / size.w, 1 / size.h)
      gl.viewport(0, 0, size.w, size.h)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      const { w, h } = size, out = new Uint8ClampedArray(w * h * 4)
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(out.buffer))
      return out
    },
    dispose() { const ext = gl.getExtension('WEBGL_lose_context'); if (ext) ext.loseContext() }
  }
}
