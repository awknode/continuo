// The develop engine's spatial planes on the GPU: log luminance, the local-tone base (separable
// median + fast guided filter), clarity (fast guided), texture (Gaussian) and the dehaze dark
// channel (min RGB + Gaussian) with its airlight. Same procedures, constants and pass order as the
// CPU reference (develop-planes.js edgeAwareBase / guidedFast / medianHV / resize / gaussian,
// groups/light.js lightBase, groups/effects.js clarityPlane / texturePlane / darkPlane / airlight),
// on float render targets through gpu-kit.js. Every plane is an R32F texture with row 0 at the top
// like the CPU planes, which the engine binds where it would upload the CPU plane.
import { weights } from '../develop-planes.js'
import { BASE_EPS, baseDetail, baseSigma } from '../groups/light.js'
import { AIRLIGHT_STEP, CLARITY_EPS, claritySigma, darkSigma, textureSigma } from '../groups/effects.js'
import { GPU_HEAD } from './gpu-kit.js'
import { LIN_GLSL, LUM_GLSL, wbUniforms } from './nr-gpu.js'

// The largest median window (baseDetail is at most 24 px: 49 taps).
const MEDIAN_TAPS = 49
// log2 luminance over grey of the white-balanced linear picture (or of the noise-reduced one, uLin).
const L_FS = GPU_HEAD + LIN_GLSL + LUM_GLSL + `uniform sampler2D uLin; uniform int uLinOn;
void main() { ivec2 p = ivec2(gl_FragCoord.xy); o = vec4(logLumOf(uLinOn == 1 ? texelFetch(uLin, p, 0).rgb : linAt(p)), 0.0, 0.0, 0.0); }`
// The dark channel: min of R, G, B of the same linear picture.
const D_FS = GPU_HEAD + LIN_GLSL + `uniform sampler2D uLin; uniform int uLinOn;
void main() { ivec2 p = ivec2(gl_FragCoord.xy); vec3 c = uLinOn == 1 ? texelFetch(uLin, p, 0).rgb : linAt(p); o = vec4(min(min(c.r, c.g), c.b), 0.0, 0.0, 0.0); }`
const COPY_FS = GPU_HEAD + `uniform sampler2D uIn;
void main() { o = vec4(texelFetch(uIn, ivec2(gl_FragCoord.xy), 0).r, 0.0, 0.0, 0.0); }`
// medianHV: one direction, (2r+1) clamped taps, the middle of the sorted window.
const MED_FS = GPU_HEAD + `uniform sampler2D uIn; uniform ivec2 uDir; uniform int uR;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy), last = textureSize(uIn, 0) - 1;
  float v[${MEDIAN_TAPS}]; int k = 2 * uR + 1;
  for (int j = 0; j < k; j++) {
    float x = texelFetch(uIn, clamp(p + uDir * (j - uR), ivec2(0), last), 0).r;
    int i = j;
    while (i > 0 && v[i - 1] > x) { v[i] = v[i - 1]; i--; }
    v[i] = x;
  }
  o = vec4(v[uR], 0.0, 0.0, 0.0);
}`
// The guided filter of p by itself: (p, p²), their means give a and b (guidedCoeffs).
const PP_FS = GPU_HEAD + `uniform sampler2D uIn;
void main() { float p = texelFetch(uIn, ivec2(gl_FragCoord.xy), 0).r; o = vec4(p, p * p, 0.0, 0.0); }`
const AB_FS = GPU_HEAD + `uniform sampler2D uIn; uniform float uEps;
void main() { vec2 m = texelFetch(uIn, ivec2(gl_FragCoord.xy), 0).rg; float v = max(m.y - m.x * m.x, 0.0), a = v / (v + uEps); o = vec4(a, m.x - a * m.x, 0.0, 0.0); }`
const Q_FS = GPU_HEAD + `uniform sampler2D uP, uAB;
void main() { ivec2 p = ivec2(gl_FragCoord.xy); vec2 ab = texelFetch(uAB, p, 0).rg; o = vec4(ab.x * texelFetch(uP, p, 0).r + ab.y, 0.0, 0.0, 0.0); }`
// resize: one direction through a weight table (row i: first source index, count, weights).
const RS_FS = GPU_HEAD + `uniform sampler2D uIn, uW; uniform int uX;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy); int i = uX == 1 ? p.x : p.y;
  int lo = int(texelFetch(uW, ivec2(0, i), 0).r), n = int(texelFetch(uW, ivec2(1, i), 0).r);
  vec4 a = vec4(0.0);
  for (int k = 0; k < n; k++) a += texelFetch(uIn, uX == 1 ? ivec2(lo + k, p.y) : ivec2(p.x, lo + k), 0) * texelFetch(uW, ivec2(k + 2, i), 0).r;
  o = a;
}`
// Every AIRLIGHT_STEP-th dark value (row-major index), four per texel, for the airlight percentile.
const AIR_FS = GPU_HEAD + `uniform sampler2D uIn; uniform int uW, uCount, uStep, uRow;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy); int base = (p.y * uRow + p.x) * 4;
  vec4 r = vec4(0.0);
  for (int c = 0; c < 4; c++) { int k = base + c; if (k < uCount) { int i = k * uStep; r[c] = texelFetch(uIn, ivec2(i % uW, i / uW), 0).r; } }
  o = r;
}`

// The k-th smallest of a (in place, Hoare selection): the value sort()[k] would give.
function select(a, k) {
  let lo = 0, hi = a.length - 1
  while (hi > lo) {
    const pivot = a[(lo + hi) >> 1]
    let i = lo, j = hi
    while (i <= j) { while (a[i] < pivot) i++; while (a[j] > pivot) j--; if (i <= j) { const t = a[i]; a[i] = a[j]; a[j] = t; i++; j-- } }
    if (k <= j) hi = j; else if (k >= i) lo = i; else return a[k]
  }
  return a[k]
}

// `kit` (createGpuKit), the engine's source texture, the 8-bit decode table of nr-gpu.js.
export function createGpuPlanes(kit, gl, srcTex, decTex) {
  // Targets by role and size, allocated on first use and kept while the size stays.
  let size = '', T = new Map(), tables = new Map()
  const freeAll = () => { for (const t of T.values()) kit.free(t); T = new Map(); for (const t of tables.values()) gl.deleteTexture(t); tables = new Map() }
  const tgt = (role, w, h, fmt = 'r') => {
    const key = `${role}:${w}x${h}:${fmt}`
    if (!T.has(key)) { const t = kit.target(w, h, fmt); if (!t) throw new Error('no float target'); T.set(key, t) }
    return T.get(key)
  }
  const sized = (w, h) => { if (size !== `${w}x${h}`) { freeAll(); size = `${w}x${h}` } }
  // The weight table of resize(src -> dst, filter) as an R32F texture (2 + taps columns, dst rows).
  const table = (src, dst, filter) => {
    const key = `${src}>${dst}:${filter}`
    if (tables.has(key)) return tables.get(key)
    const ws = weights(src, dst, filter), cols = 2 + Math.max(...ws.map(([, v]) => v.length)), d = new Float32Array(cols * dst)
    ws.forEach(([lo, v], i) => { d[i * cols] = lo; d[i * cols + 1] = v.length; d.set(v, i * cols + 2) })
    const t = gl.createTexture()
    gl.activeTexture(gl.TEXTURE9); gl.bindTexture(gl.TEXTURE_2D, t)
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, cols, dst, 0, gl.RED, gl.FLOAT, d)
    tables.set(key, t)
    return t
  }
  const resize = (src, w, h, nw, nh, filter, mid, out) => {
    if (w === nw && h === nh) return src
    kit.run(RS_FS, { uIn: src, uW: table(w, nw, filter) }, { uX: ['1i', 1] }, mid, nw, h)
    return kit.run(RS_FS, { uIn: mid, uW: table(h, nh, filter) }, { uX: ['1i', 0] }, out, nw, nh)
  }
  // guidedCoeffs on a w x h plane (its .r): the Gaussian means of a and b, in .rg of one of the
  // two `rg` targets of `tag` at that size.
  const coeffs = (p, w, h, sigma, eps, tag) => {
    const A = tgt(tag + 'A', w, h, 'rg'), B = tgt(tag + 'B', w, h, 'rg')
    const m = kit.gaussian(kit.run(PP_FS, { uIn: p }, {}, A, w, h), [B, A], w, h, sigma)
    const ab = kit.run(AB_FS, { uIn: m }, { uEps: ['1f', eps] }, m === A ? B : A, w, h)
    return kit.gaussian(ab, [ab === A ? B : A, ab], w, h, sigma)
  }
  // guidedFast(p) into `out` (R32F, w x h).
  const guidedFast = (p, w, h, sigma, eps, out) => {
    const s = Math.min(16, Math.max(1, Math.floor(sigma / 3)))
    let ab
    if (s <= 1) ab = coeffs(p, w, h, sigma, eps, 'g')
    else {
      const lw = Math.max(1, Math.ceil(w / s)), lh = Math.max(1, Math.ceil(h / s))
      const lp = resize(p, w, h, lw, lh, 'box', tgt('dx', lw, h), tgt('lp', lw, lh))
      const lab = coeffs(lp, lw, lh, sigma / s, eps, 'l')
      ab = resize(lab, lw, lh, w, h, 'bilinear', tgt('ux', w, lh, 'rg'), tgt('gA', w, h, 'rg'))
    }
    return kit.run(Q_FS, { uP: p, uAB: ab }, {}, out, w, h)
  }
  // An R32F Gaussian of `src` (.r) into `out`.
  const blurInto = (src, w, h, sigma, out) => {
    const g = kit.gaussian(src, [tgt('t0', w, h), tgt('t1', w, h)], w, h, sigma)
    return g === out ? out : kit.run(COPY_FS, { uIn: g }, {}, out, w, h)
  }
  const linIns = lin => ({ uSrc: srcTex, uDec: decTex, uLin: lin || srcTex })
  const linUni = (wb, lin) => ({ ...wbUniforms(wb), uLinOn: ['1i', lin ? 1 : 0] })
  const api = {
    // The picture's linear source: `lin` (noise-reduced RGBA32F) or the source with `wb`.
    logL(w, h, wb, lin) { sized(w, h); return kit.run(L_FS, linIns(lin), linUni(wb, lin), tgt('L', w, h), w, h) },
    base(L, w, h) {
      sized(w, h)
      const long = Math.max(w, h), r = baseDetail(long)
      let p = L
      if (r) {
        kit.run(MED_FS, { uIn: L }, { uDir: ['2i', 1, 0], uR: ['1i', r] }, tgt('t0', w, h), w, h)
        p = kit.run(MED_FS, { uIn: tgt('t0', w, h) }, { uDir: ['2i', 0, 1], uR: ['1i', r] }, tgt('med', w, h), w, h)
      }
      return guidedFast(p, w, h, baseSigma(long), BASE_EPS, tgt('base', w, h))
    },
    clarity(L, w, h) { sized(w, h); return guidedFast(L, w, h, claritySigma(Math.max(w, h)), CLARITY_EPS, tgt('clarity', w, h)) },
    texture(L, w, h) { sized(w, h); return blurInto(L, w, h, textureSigma(Math.max(w, h)), tgt('texture', w, h)) },
    // { tex, air }: the dark plane and the airlight (airlight() of the same values).
    dark(w, h, wb, lin) {
      sized(w, h)
      const d = kit.run(D_FS, linIns(lin), linUni(wb, lin), tgt('t2', w, h), w, h)
      const tex = blurInto(d, w, h, darkSigma(Math.max(w, h)), tgt('dark', w, h))
      const count = Math.ceil(w * h / AIRLIGHT_STEP)
      if (!count) return { tex, air: 1 }
      const texels = Math.ceil(count / 4), aw = Math.min(texels, 2048), ah = Math.ceil(texels / aw)
      const at = kit.run(AIR_FS, { uIn: tex }, { uW: ['1i', w], uCount: ['1i', count], uStep: ['1i', AIRLIGHT_STEP], uRow: ['1i', aw] }, tgt('air', aw, ah, 'rgba'), aw, ah)
      const v = kit.read(at, aw, ah).subarray(0, count)
      return { tex, air: Math.max(0.05, select(v, Math.min(count - 1, Math.floor(count * 0.995)))) }
    },
    dispose() { freeAll(); size = '' }
  }
  return api
}
