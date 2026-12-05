// Remove background (Photoshop: Properties > Quick actions > Remove Background, which adds a layer
// mask that hides the background): a layer of the picture document that holds no pixels, only a
// layer mask made from the subject segmentation (BiRefNet through /image/mask-job, stored by sha256
// in mask-segs.js). Where the mask is black it hides what lies under it - the Original and the lower
// layers - so the picture gets transparency; layers above it draw over the transparent result.
// The mask stays editable like Photoshop's Properties > Masks: Invert, Feather (px) and Density (%).
import { segSample } from './mask-segs.js'

export const LAYER_CUTOUT = 'cutout'
export const CUTOUT_FEATHER = { min: 0, max: 250, def: 0 }
export const CUTOUT_DENSITY = { min: 0, max: 100, def: 100 }
const SHA = /^[0-9a-f]{64}$/
// Feather (Photoshop's mask Feather in px): three box passes per axis, a close Gaussian (same radius
// rule as the selection's Feather), on 0..255 bytes. Pure, so develop-doc stays free of the UI.
function featherBytes(m, w, h, px) {
  const r = Math.max(1, Math.round(0.6 * px - 0.5)), a = Float32Array.from(m), t = new Float32Array(a.length)
  const pass = (src, dst, len, lines, step, line) => {
    for (let k = 0; k < lines; k++) {
      const o = k * line
      let acc = 0
      for (let i = -r; i <= r; i++) acc += src[o + Math.min(len - 1, Math.max(0, i)) * step]
      for (let i = 0; i < len; i++) {
        dst[o + i * step] = acc / (2 * r + 1)
        acc += src[o + Math.min(len - 1, i + r + 1) * step] - src[o + Math.max(0, i - r) * step]
      }
    }
  }
  for (let n = 0; n < 3; n++) { pass(a, t, w, h, 1, w); pass(t, a, h, w, w, 1) }
  const out = new Uint8Array(m.length)
  for (let i = 0; i < out.length; i++) out[i] = Math.round(Math.min(255, Math.max(0, a[i])))
  return out
}
const whole = (v, r, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(r.max, Math.max(r.min, v))) : d)

/** One cutout layer from untrusted input (its id already checked), or null. */
export function cutoutRead(raw, id) {
  if (typeof raw.seg !== 'string' || !SHA.test(raw.seg)) return null
  return { id, op: LAYER_CUTOUT, seg: raw.seg, on: raw.on !== false, invert: raw.invert === true,
    feather: whole(raw.feather, CUTOUT_FEATHER, CUTOUT_FEATHER.def), density: whole(raw.density, CUTOUT_DENSITY, CUTOUT_DENSITY.def) }
}
export const cutoutKey = l => `cut|${l.seg}|${l.invert ? 1 : 0}|${l.feather}|${l.density}`
export const cutoutMask = l => ({ invert: l.invert, feather: l.feather, density: l.density })

// The mask at picture size, 0..255 (255 = shown), memoised per mask settings and size.
const PLANES = new Map()
export function cutoutAlpha(l, w, h) {
  const key = `${cutoutKey(l)}|${w}x${h}`
  const hit = PLANES.get(key)
  if (hit) return hit
  const f = new Float32Array(w * h)
  if (!segSample(l.seg, w, h, f)) return null
  let m = new Uint8Array(w * h)
  for (let i = 0; i < m.length; i++) m[i] = Math.round((l.invert ? 1 - f[i] : f[i]) * 255)
  if (l.feather > 0) m = featherBytes(m, w, h, l.feather)
  if (l.density < 100) { const k = l.density / 100; for (let i = 0; i < m.length; i++) m[i] = Math.round(255 - k * (255 - m[i])) }
  PLANES.set(key, m)
  while (PLANES.size > 6) PLANES.delete(PLANES.keys().next().value)
  return m
}

// The mask thumbnail of the layer row (Photoshop's layer-mask thumbnail: white shows, black hides).
const THUMBS = new Map()
export function cutoutThumb(l, w, h, px = 48) {
  const key = `${cutoutKey(l)}|${w}x${h}|${px}`
  if (THUMBS.has(key)) return THUMBS.get(key)
  const m = cutoutAlpha(l, w, h)
  if (!m) return null
  const rgba = new Uint8ClampedArray(w * h * 4)
  for (let i = 0, j = 0; i < m.length; i++, j += 4) { rgba[j] = rgba[j + 1] = rgba[j + 2] = m[i]; rgba[j + 3] = 255 }
  const src = document.createElement('canvas'); src.width = w; src.height = h; src.getContext('2d').putImageData(new ImageData(rgba, w, h), 0, 0)
  const k = px / Math.max(w, h), out = document.createElement('canvas'); out.width = Math.max(1, Math.round(w * k)); out.height = Math.max(1, Math.round(h * k))
  const g = out.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, out.width, out.height)
  const url = out.toDataURL('image/png')
  THUMBS.set(key, url); while (THUMBS.size > 12) THUMBS.delete(THUMBS.keys().next().value)
  return url
}

/** The mask applied to everything drawn so far: alpha *= mask (straight alpha, RGB kept). */
export function cutoutApply(out, m) {
  for (let i = 0, j = 3; i < m.length; i++, j += 4) if (m[i] !== 255) out[j] = Math.round(out[j] * m[i] / 255)
}
