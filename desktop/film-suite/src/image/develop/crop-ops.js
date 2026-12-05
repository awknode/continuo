// Edit > Crop operations on a crop value (crop.js; null = the whole picture, no turn). Each returns
// the next crop; the panel and the agent run the same ones, so the agent's result is the panel's.
import { CROP_MIN, cropGeom, cropRead } from './crop.js'
import { geomDims, geomFit, geomInside, geomStraighten } from './geometry.js'

export const cropPlain = c => (c ? { x: c.x, y: c.y, w: c.w, h: c.h } : { x: 0, y: 0, w: 1, h: 1 })
export const cropGeomOf = c => cropGeom(c) || { angle: 0, rot: 0, flip: false }
const withGeom = (rect, g) => cropRead({ ...rect, ...g })

/**
 * The picture turned by `angle` degrees; the crop keeps the centre and aspect of `base` (the frame
 * as it was before the angle moved) and shrinks until no corner is empty (Constrain to image).
 */
export function cropOpAngle(c, angle, W, H, base) {
  const g = { ...cropGeomOf(c), angle }
  const n = cropGeom(withGeom({ x: 0, y: 0, w: 1, h: 1 }, g)) || { angle: 0, rot: 0, flip: false }
  return withGeom(n.angle ? geomFit(n, W, H, base || cropPlain(c)) : base || cropPlain(c), n)
}
/** Straighten: the line x0, y0 -> x1, y1 (0..1 of the turned picture as Crop shows it) becomes level or plumb. */
export function cropOpStraighten(c, line, W, H, fw, fh, base) {
  const g = cropGeomOf(c)
  return cropOpAngle(c, geomStraighten(g.angle, line.x0 * fw, line.y0 * fh, line.x1 * fw, line.y1 * fh), W, H, base)
}
/** A quarter turn of the whole picture and its crop (Lightroom Rotate Left / Right). */
export function cropOpRotate(c, dir) {
  const g = cropGeomOf(c), r = cropPlain(c), right = dir === 'right'
  const rect = right ? { x: 1 - r.y - r.h, y: r.x, w: r.h, h: r.w } : { x: r.y, y: 1 - r.x - r.w, w: r.h, h: r.w }
  return withGeom(rect, { ...g, rot: (g.rot + (right ? 1 : 3)) % 4 })
}
/** A mirror of the picture as shown, with its crop (Flip Horizontal / Vertical). */
export function cropOpFlip(c, axis) {
  const g = cropGeomOf(c), r = cropPlain(c), h = axis === 'horizontal'
  return withGeom(h ? { ...r, x: 1 - r.x - r.w } : { ...r, y: 1 - r.y - r.h }, { flip: !g.flip, rot: ((h ? 0 : 2) - g.rot + 4) % 4, angle: -g.angle })
}
/**
 * The crop at w x h px of the turned picture around its centre (the W / H fields). `side` ('w' or 'h')
 * is the field typed; with an aspect `ratio` (w / h) the other side follows. The frame stays on the
 * picture: a side larger than the picture shrinks (both, with an aspect), the centre moves in, and on
 * a turned picture the frame shrinks about its centre until no corner is empty.
 */
export function cropOpSize(c, w0, h0, side, ratio, W, H) {
  const g = cropGeomOf(c), [fw, fh] = geomDims(g, W, H), r = cropPlain(c)
  const lo = (n, len) => Math.max(1, Math.ceil(CROP_MIN * len), Math.min(len, Math.round(Number(n) || 0)))
  let w = lo(w0, fw), h = lo(h0, fh)
  if (ratio) {
    if (side === 'h') w = Math.round(h * ratio); else h = Math.round(w / ratio)
    const k = Math.min(1, fw / w, fh / h); if (k < 1) { w = Math.max(1, Math.floor(w * k)); h = Math.max(1, Math.floor(h * k)) }
  }
  w = Math.min(w, fw); h = Math.min(h, fh)
  const cx = (r.x + r.w / 2) * fw, cy = (r.y + r.h / 2) * fh
  const x = Math.max(0, Math.min(fw - w, Math.round(cx - w / 2))), y = Math.max(0, Math.min(fh - h, Math.round(cy - h / 2)))
  let rect = { x: x / fw, y: y / fh, w: w / fw, h: h / fh }
  if (g.angle && !geomInside(g, W, H, rect)) rect = geomFit(g, W, H, rect)
  if (!g.angle && !g.rot && !g.flip && w === fw && h === fh) return null
  return withGeom(rect, g)
}
