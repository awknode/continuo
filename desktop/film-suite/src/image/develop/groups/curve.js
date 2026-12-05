// Curve group (process 1): the parametric tone curve (Highlights, Lights, Darks, Shadows with
// three region splits), the point curves (RGB, Red, Green, Blue: monotone cubic Hermite through
// the points, Fritsch-Carlson) and Refine Saturation, on encoded (display sRGB) values after the
// gamut map and before grain. Order: parametric, then the RGB point curve, then each channel's.
// Formulas ported from LightCraft (MIT OR Apache-2.0, github.com/storytold/lightcraft @ 0da998f,
// see ../README.md): curve_luts (pipeline/src/finish.rs 24-56), the curves / refine stage of the
// output loop (finish.rs 628-639, refine_saturation 729-740), MonotoneCurve and Lut1
// (color/src/spline.rs 16-114), ranges and defaults from develop/src/controls.rs 187-194. The approved
// reference renders in checks/fixtures/develop are the contract, not that code.

export const CURVE_PROCESS = 1
export const CURVE_CONTROLS = [
  { id: 'highlights', label: 'Highlights', min: -100, max: 100, step: 1, unit: '', def: 0 },
  { id: 'lights', label: 'Lights', min: -100, max: 100, step: 1, unit: '', def: 0 },
  { id: 'darks', label: 'Darks', min: -100, max: 100, step: 1, unit: '', def: 0 },
  { id: 'shadows', label: 'Shadows', min: -100, max: 100, step: 1, unit: '', def: 0 },
  { id: 'splitShadows', label: 'Shadow split', min: 10, max: 70, step: 1, unit: '', def: 25 },
  { id: 'splitMid', label: 'Midtone split', min: 20, max: 80, step: 1, unit: '', def: 50 },
  { id: 'splitHighlights', label: 'Highlight split', min: 30, max: 90, step: 1, unit: '', def: 75 },
  { id: 'refineSaturation', label: 'Refine Saturation', min: 0, max: 100, step: 1, unit: '', def: 100 }
]

// Point curves: [[x, y], ...] in 0..1, sorted by x; [] (or all points on the diagonal) = identity.
export const CURVE_POINTS = [
  { id: 'master', label: 'RGB', name: 'Point Curve', def: [] },
  { id: 'red', label: 'Red', name: 'Point Curve Red', def: [] },
  { id: 'green', label: 'Green', name: 'Point Curve Green', def: [] },
  { id: 'blue', label: 'Blue', name: 'Point Curve Blue', def: [] }
]
export const CURVE_POINTS_MAX = 16
// Points closer than this in x are one point (keeps the spline's segments well defined).
export const CURVE_POINT_GAP = 0.01
const q4 = v => Math.round(v * 10000) / 10000
// Any value -> stored points: finite pairs clamped to 0..1, sorted, nearer than the gap merged
// (the later wins), at most CURVE_POINTS_MAX, fewer than two or all on the diagonal -> [].
export function curvePointsRead(raw) {
  if (!Array.isArray(raw)) return []
  const pts = raw.filter(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)).map(([x, y]) => [q4(Math.min(1, Math.max(0, x))), q4(Math.min(1, Math.max(0, y)))])
  pts.sort((a, b) => a[0] - b[0])
  const out = []
  for (const p of pts) { if (out.length && p[0] - out[out.length - 1][0] < CURVE_POINT_GAP) out[out.length - 1] = p; else out.push(p) }
  if (out.length < 2 || out.length > CURVE_POINTS_MAX || curvePointsIdentity(out)) return []
  return out
}
export const curvePointsIdentity = pts => !pts || pts.length === 0 || pts.every(([x, y]) => Math.abs(x - y) < 1e-9)
export const curvePointsSame = (a, b) => (curvePointsIdentity(a) && curvePointsIdentity(b)) || JSON.stringify(a) === JSON.stringify(b)

// The monotone cubic Hermite spline through `pts` (LightCraft color/src/spline.rs MonotoneCurve).
export function monotoneCurve(pts) {
  const p = pts && pts.length >= 2 ? pts : [[0, 0], [1, 1]]
  const n = p.length, xs = p.map(q => q[0]), ys = p.map(q => q[1])
  const d = []; for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]))
  const ms = new Array(n).fill(0)
  ms[0] = d[0]; ms[n - 1] = d[n - 2]
  for (let i = 1; i < n - 1; i++) ms[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { ms[i] = 0; ms[i + 1] = 0; continue }
    const a = ms[i] / d[i], b = ms[i + 1] / d[i], s = a * a + b * b
    if (s > 9) { const t = 3 / Math.sqrt(s); ms[i] = t * a * d[i]; ms[i + 1] = t * b * d[i] }
  }
  return x => {
    if (x <= xs[0]) return ys[0]
    if (x >= xs[n - 1]) return ys[n - 1]
    let i = 0; while (xs[i + 1] < x) i++
    if (xs[i + 1] === x) return ys[i + 1]
    const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * ms[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * ms[i + 1]
  }
}

export const CURVE_N = 1024

const f32 = Math.fround
const sample = (n, fn) => { const v = new Float32Array(n); for (let i = 0; i < n; i++) v[i] = fn(i / (n - 1)); return v }

// Lut1::eval in f32: linear interpolation over 0..1, inputs clamped.
export function lutEval(v, x) {
  const n = v.length, fx = f32(f32(Math.min(1, Math.max(0, x))) * (n - 1)), i = Math.min(Math.floor(fx), n - 2), t = f32(fx - i)
  return f32(v[i] + f32(f32(v[i + 1] - v[i]) * t))
}
const compose = (outer, inner) => inner.map(x => lutEval(outer, x))
export const pointLut = pts => { const fn = monotoneCurve(pts); return sample(CURVE_N, x => fn(x)) }
// The parametric curve (the four regions between the splits), kept monotone: the table every
// point curve reads from (LightCraft finish.rs curve_luts).
export function curveBase(curve) {
  const s1 = f32(curve.splitShadows / 100), s2 = f32(curve.splitMid / 100), s3 = f32(curve.splitHighlights / 100)
  const regions = [[0, s1, curve.shadows], [s1, s2, curve.darks], [s2, s3, curve.lights], [s3, 1, curve.highlights]]
  const base = sample(CURVE_N, x => {
    let d = 0
    for (const [a, b, amt] of regions) {
      if (amt === 0) continue
      const ctr = (a + b) / 2, half = (b - a) * 0.75 + 0.05
      const t = Math.min(1, Math.max(-1, (x - ctr) / half))
      d += amt / 100 * 0.22 * (0.5 + 0.5 * Math.cos(t * Math.PI))
    }
    return Math.min(1, Math.max(0, x + d * 4 * x * (1 - x)))
  })
  for (let i = 1; i < CURVE_N; i++) base[i] = Math.max(base[i], base[i - 1])
  return base
}

// Returns null at identity, else the tables (Float32Array(3 * CURVE_N): red, green, blue rows)
// over encoded 0..1 (LightCraft finish.rs curve_luts).
export function curveTable(curve) {
  const parametric = curve.highlights !== 0 || curve.lights !== 0 || curve.darks !== 0 || curve.shadows !== 0
  const master = !curvePointsIdentity(curve.master), chans = [curve.red, curve.green, curve.blue].map(p => !curvePointsIdentity(p))
  if (!parametric && !master && !chans.some(Boolean)) return null
  let base = curveBase(curve)
  if (master) base = compose(pointLut(curve.master), base)
  const out = new Float32Array(3 * CURVE_N), per = [curve.red, curve.green, curve.blue]
  for (let k = 0; k < 3; k++) out.set(chans[k] ? compose(pointLut(per[k]), base) : base, k * CURVE_N)
  return out
}
export const curveKey = curve => JSON.stringify([curve.highlights, curve.lights, curve.darks, curve.shadows, curve.splitShadows, curve.splitMid, curve.splitHighlights, curve.master, curve.red, curve.green, curve.blue])

export const curveUniforms = curve => ({ uRefine: Math.min(1, Math.max(0, curve.refineSaturation / 100)) })

export const CURVE_GLSL = `
uniform highp sampler2D uCurve; uniform int uCurveOn; uniform float uRefine;
float curveAt(float x, int row) {
  float f = clamp(x, 0.0, 1.0) * ${CURVE_N - 1}.0; int i = min(int(f), ${CURVE_N - 2}); float t = f - float(i);
  float a = texelFetch(uCurve, ivec2(i, row), 0).r, b = texelFetch(uCurve, ivec2(i + 1, row), 0).r;
  return a + (b - a) * t;
}
vec3 curveRefine(vec3 b, vec3 a) {
  const vec3 L = vec3(0.2126, 0.7152, 0.0722);
  float y0 = dot(b, L), y1 = dot(a, L);
  float s0 = (max(max(b.r, b.g), b.b) - min(min(b.r, b.g), b.b)) / max(y0, 1e-4);
  float s1 = (max(max(a.r, a.g), a.b) - min(min(a.r, a.g), a.b)) / max(y1, 1e-4);
  if (s1 <= 1e-6 || s0 <= 1e-6) return a;
  float k = clamp(pow(s0 / s1, 1.0 - uRefine), 0.0, 4.0);
  return vec3(y1) + (a - vec3(y1)) * k;
}
vec3 curveApply(vec3 e) {
  if (uCurveOn == 0) return e;
  vec3 o = vec3(curveAt(e.r, 0), curveAt(e.g, 1), curveAt(e.b, 2));
  return uRefine < 1.0 ? curveRefine(e, o) : o;
}`
