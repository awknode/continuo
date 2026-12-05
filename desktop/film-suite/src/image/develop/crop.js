// Crop (Edit > Crop): a rectangle of the picture in 0..1 of its width and height, kept in the
// develop document; absent = the whole picture. The Original never changes. Pure helpers; picture
// px only where a function says so. An aspect is width / height in picture px (0 = free).
export const CROP_MIN = 0.02
// `r`: the long side over the short side; the orientation picks landscape or portrait.
export const CROP_ASPECTS = [
  { id: 'free', label: 'Free' },
  { id: 'original', label: 'Original' },
  { id: '1:1', label: '1 : 1', r: 1 },
  { id: '4:5', label: '4 : 5', r: 5 / 4 },
  { id: '2:3', label: '2 : 3', r: 3 / 2 },
  { id: '16:9', label: '16 : 9', r: 16 / 9 }
]
import { geomDims, geomRead } from './geometry.js'
const clamp01 = v => Math.min(1, Math.max(0, v))
const round6 = v => Math.round(v * 1e6) / 1e6

/**
 * A crop from untrusted input, kept inside the picture; null for the whole picture or junk. With a
 * geometry (geometry.js: angle, rot, flip) x / y / w / h are 0..1 of the turned picture and the
 * crop stays even when it covers all of it.
 */
export function cropRead(raw) {
  if (!raw || typeof raw !== 'object') return null
  let x = Number(raw.x), y = Number(raw.y), w = Number(raw.w), h = Number(raw.h)
  if (![x, y, w, h].every(Number.isFinite)) return null
  x = Math.min(1 - CROP_MIN, clamp01(x)); y = Math.min(1 - CROP_MIN, clamp01(y))
  w = Math.min(1 - x, Math.max(CROP_MIN, w)); h = Math.min(1 - y, Math.max(CROP_MIN, h))
  const c = { x: round6(x), y: round6(y), w: round6(w), h: round6(h) }, g = geomRead(raw)
  if (g) return { ...c, ...g }
  return c.x <= 0 && c.y <= 0 && c.w >= 1 && c.h >= 1 ? null : c
}
/** The geometry of a crop ({ angle, rot, flip }) or null. */
export const cropGeom = c => geomRead(c)

/** The crop in whole px of the turned picture ({ x, y, w, h }); `W`, `H`: the Original; null without a crop. */
export function cropPx(c, W0, H0) {
  if (!c) return null
  const [W, H] = geomDims(geomRead(c), W0, H0)
  const w = Math.max(1, Math.min(W, Math.round(c.w * W))), h = Math.max(1, Math.min(H, Math.round(c.h * H)))
  return { x: Math.max(0, Math.min(W - w, Math.round(c.x * W))), y: Math.max(0, Math.min(H - h, Math.round(c.y * H))), w, h }
}

/** Width / height in picture px for an aspect id (0 = free). */
export function cropAspectRatio(id, portrait, W, H) {
  const a = CROP_ASPECTS.find(x => x.id === id)
  if (!a || a.id === 'free') return 0
  const r = a.id === 'original' ? Math.max(W, H) / Math.min(W, H) : a.r
  return portrait ? 1 / r : r
}

/** The largest crop of `ratio` inside the picture, centred where the crop was (Lightroom). */
export function cropFit(c, ratio, W, H) {
  const b = c || { x: 0, y: 0, w: 1, h: 1 }
  if (!ratio) return cropRead(b)
  let w = W, h = Math.round(w / ratio)
  if (h > H) { h = H; w = Math.round(h * ratio) }
  const cx = (b.x + b.w / 2) * W, cy = (b.y + b.h / 2) * H
  const x = Math.round(Math.min(W - w, Math.max(0, cx - w / 2))), y = Math.round(Math.min(H - h, Math.max(0, cy - h / 2)))
  return cropRead({ x: x / W, y: y / H, w: w / W, h: h / H })
}

/**
 * Drag a handle of the box `b` ({ x0, y0, x1, y1 } px) by dx / dy px inside the bounds `B` (same
 * shape; the picture, or the picture and its largest Outpaint margins). `id`: 'm' moves, 'n' 's'
 * 'e' 'w' an edge, 'nw' 'ne' 'sw' 'se' a corner. With a ratio a corner keeps the opposite corner and
 * the larger move decides the size; an edge keeps the centre of the other axis. `mw`, `mh`: the
 * smallest size.
 */
export function cropBoxDrag(b, id, dx, dy, ratio, B, mw, mh) {
  let { x0, y0, x1, y1 } = b
  if (id === 'm') {
    const w = x1 - x0, h = y1 - y0
    x0 = Math.min(B.x1 - w, Math.max(B.x0, x0 + dx)); y0 = Math.min(B.y1 - h, Math.max(B.y0, y0 + dy)); x1 = x0 + w; y1 = y0 + h
  } else if (!ratio) {
    if (id.includes('w')) x0 = Math.min(x1 - mw, Math.max(B.x0, x0 + dx))
    if (id.includes('e')) x1 = Math.max(x0 + mw, Math.min(B.x1, x1 + dx))
    if (id.includes('n')) y0 = Math.min(y1 - mh, Math.max(B.y0, y0 + dy))
    if (id.includes('s')) y1 = Math.max(y0 + mh, Math.min(B.y1, y1 + dy))
  } else if (id.length === 2) {
    const sx = id.includes('w') ? -1 : 1, sy = id.includes('n') ? -1 : 1
    const ax = sx < 0 ? x1 : x0, ay = sy < 0 ? y1 : y0
    const px = (sx < 0 ? x0 : x1) + dx, py = (sy < 0 ? y0 : y1) + dy
    let w = Math.max(mw, (px - ax) * sx), h = Math.max(mh, (py - ay) * sy)
    if (w / h > ratio) h = w / ratio; else w = h * ratio
    const limW = sx > 0 ? B.x1 - ax : ax - B.x0, limH = sy > 0 ? B.y1 - ay : ay - B.y0
    if (w > limW) { w = limW; h = w / ratio }
    if (h > limH) { h = limH; w = h * ratio }
    x0 = sx > 0 ? ax : ax - w; x1 = x0 + w; y0 = sy > 0 ? ay : ay - h; y1 = y0 + h
  } else if (id === 'e' || id === 'w') {
    const cy = (y0 + y1) / 2
    let w = Math.max(mw, id === 'e' ? Math.min(B.x1, x1 + dx) - x0 : x1 - Math.max(B.x0, x0 + dx))
    let h = w / ratio
    const limH = 2 * Math.min(cy - B.y0, B.y1 - cy)
    if (h > limH) { h = limH; w = h * ratio }
    if (id === 'e') x1 = x0 + w; else x0 = x1 - w
    y0 = cy - h / 2; y1 = cy + h / 2
  } else {
    const cx = (x0 + x1) / 2
    let h = Math.max(mh, id === 's' ? Math.min(B.y1, y1 + dy) - y0 : y1 - Math.max(B.y0, y0 + dy))
    let w = h * ratio
    const limW = 2 * Math.min(cx - B.x0, B.x1 - cx)
    if (w > limW) { w = limW; h = w / ratio }
    if (id === 's') y1 = y0 + h; else y0 = y1 - h
    x0 = cx - w / 2; x1 = cx + w / 2
  }
  return { x0, y0, x1, y1 }
}

/** Drag a handle of the crop `c0` (where the drag started) by dx / dy picture px inside the picture (cropBoxDrag). */
export function cropDrag(c0, id, dx, dy, ratio, W, H) {
  const b = c0 || { x: 0, y: 0, w: 1, h: 1 }
  const r = cropBoxDrag({ x0: b.x * W, y0: b.y * H, x1: (b.x + b.w) * W, y1: (b.y + b.h) * H }, id, dx, dy, ratio, { x0: 0, y0: 0, x1: W, y1: H }, CROP_MIN * W, CROP_MIN * H)
  return cropRead({ x: r.x0 / W, y: r.y0 / H, w: (r.x1 - r.x0) / W, h: (r.y1 - r.y0) / H })
}
