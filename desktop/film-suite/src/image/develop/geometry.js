// Edit > Crop geometry: quarter turns, a mirror and a fine angle (Straighten) of the picture, kept
// in the crop of the develop document (crop.js). Pure helpers, no DOM.
// Spaces: picture px (the Original, W x H: masks, the selection and generative layers live here)
//   -> Q: the picture mirrored (`flip`, left-right) then turned `rot` quarter turns clockwise (W' x H')
//   -> F: Q turned `angle` degrees clockwise about its centre, same size as Q. The crop is 0..1 of F.
// An affine is [a, b, c, d, e, f]: x' = a x + c y + e, y' = b x + d y + f (canvas setTransform order).
export const GEOM_ANGLE_MAX = 45
const r2 = v => Math.round(v * 100) / 100
const clampAngle = v => Math.max(-GEOM_ANGLE_MAX, Math.min(GEOM_ANGLE_MAX, v))

/** The geometry of a stored crop ({ angle, rot, flip }); null when the picture is not turned. */
export function geomRead(raw) {
  if (!raw || typeof raw !== 'object') return null
  const a = Number(raw.angle), q = Number(raw.rot)
  const angle = Number.isFinite(a) ? r2(clampAngle(a)) + 0 : 0
  const rot = Number.isInteger(q) ? ((q % 4) + 4) % 4 : 0
  const flip = raw.flip === true
  return angle || rot || flip ? { angle, rot, flip } : null
}
/** Width and height of F (and Q) in px. */
export const geomDims = (g, W, H) => (g && g.rot % 2 ? [H, W] : [W, H])
/** `m` after `n`. */
export const geomMul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]]
export const geomApply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
export function geomInvert(m) {
  const det = m[0] * m[3] - m[1] * m[2], a = m[3] / det, b = -m[1] / det, c = -m[2] / det, d = m[0] / det
  return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])]
}
/** Picture px -> F px. */
export function geomMatrix(g, W, H) {
  let m = g && g.flip ? [-1, 0, 0, 1, W, 0] : [1, 0, 0, 1, 0, 0], w = W, h = H
  for (let i = 0; i < (g ? g.rot : 0); i++) { m = geomMul([0, 1, -1, 0, h, 0], m); [w, h] = [h, w] }
  const t = (g ? g.angle : 0) * Math.PI / 180
  if (t) { const co = Math.cos(t), si = Math.sin(t), cx = w / 2, cy = h / 2; m = geomMul([co, si, -si, co, cx - co * cx + si * cy, cy - si * cx - co * cy], m) }
  return m
}

// A turned picture leaves no empty corner in the crop: every corner lies inside it with 1 px to spare.
const padOf = g => (g && g.angle ? 1 : 0)
/** True when the corners of crop `c` (0..1 of F) lie on the turned picture. */
export function geomInside(g, W, H, c) {
  const [w, h] = geomDims(g, W, H), t = ((g && g.angle) || 0) * Math.PI / 180, co = Math.cos(t), si = Math.sin(t), cx = w / 2, cy = h / 2, pad = padOf(g)
  for (const [u, v] of [[c.x, c.y], [c.x + c.w, c.y], [c.x, c.y + c.h], [c.x + c.w, c.y + c.h]]) {
    const dx = u * w - cx, dy = v * h - cy
    if (Math.abs(co * dx + si * dy) > cx - pad + 0.01 || Math.abs(-si * dx + co * dy) > cy - pad + 0.01) return false
  }
  return true
}
/**
 * Constrain to image (Lightroom): the crop `c` (whole picture when null) at the same centre and
 * aspect, shrunk until no corner is empty; a centre far off the turned picture slides towards the
 * middle. Returns the plain rectangle { x, y, w, h } in 0..1 of F.
 */
export function geomFit(g, W, H, c) {
  const [w, h] = geomDims(g, W, H), b = c || { x: 0, y: 0, w: 1, h: 1 }, pad = padOf(g)
  const t = ((g && g.angle) || 0) * Math.PI / 180, co = Math.cos(t), si = Math.sin(t), ac = Math.abs(co), as = Math.abs(si)
  const a = b.w * w / 2, bb = b.h * h / 2
  const sOf = (px, py) => Math.min(1, (w / 2 - pad - Math.abs(co * px + si * py)) / (a * ac + bb * as), (h / 2 - pad - Math.abs(-si * px + co * py)) / (a * as + bb * ac), (w / 2 - Math.abs(px)) / a, (h / 2 - Math.abs(py)) / bb)
  let px = (b.x + b.w / 2) * w - w / 2, py = (b.y + b.h / 2) * h - h / 2, s = sOf(px, py)
  const s0 = sOf(0, 0)
  if (s < s0 / 2) { let lo = 0, hi = 1; for (let i = 0; i < 24; i++) { const k = (lo + hi) / 2; if (sOf(px * k, py * k) >= s0 / 2) lo = k; else hi = k } px *= lo; py *= lo; s = sOf(px, py) }
  return { x: (px - s * a + w / 2) / w, y: (py - s * bb + h / 2) / h, w: 2 * s * a / w, h: 2 * s * bb / h }
}
/** A dragged crop `c1` (plain rectangle) held on the turned picture: the furthest point towards it from `c0`. */
export function geomClamp(g, W, H, c0, c1) {
  if (!g || !g.angle || geomInside(g, W, H, c1)) return c1
  if (!c0 || !geomInside(g, W, H, c0)) return geomFit(g, W, H, c1)
  const at = k => ({ x: c0.x + (c1.x - c0.x) * k, y: c0.y + (c1.y - c0.y) * k, w: c0.w + (c1.w - c0.w) * k, h: c0.h + (c1.h - c0.h) * k })
  let lo = 0, hi = 1
  for (let i = 0; i < 24; i++) { const k = (lo + hi) / 2; if (geomInside(g, W, H, at(k))) lo = k; else hi = k }
  return at(lo)
}
/** Straighten: the angle that makes the line (F px, drawn on the turned picture) level or plumb. */
export function geomStraighten(angle0, x0, y0, x1, y1) {
  let p = Math.atan2(y1 - y0, x1 - x0) * 180 / Math.PI
  if (p > 90) p -= 180; else if (p <= -90) p += 180
  if (p > 45) p -= 90; else if (p < -45) p += 90
  return r2(clampAngle(angle0 - p)) + 0
}
/** Rotate the angle by a drag around the crop centre (Lightroom: drag outside the frame). */
export const geomTurn = (angle0, cx, cy, x0, y0, x1, y1) => r2(clampAngle(angle0 + (Math.atan2(y1 - cy, x1 - cx) - Math.atan2(y0 - cy, x0 - cx)) * 180 / Math.PI)) + 0
