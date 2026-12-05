// The picture as the artist sees it below develop (audit A-01, A-02, A-03): the Original with the
// visible generative layers drawn over it. One builder for every AI edit that needs "what is shown"
// as its input: the base of a generative edit (the layers below the new one), the picture the live
// relight lights (and its base), and the source picture of Outpaint (cropped to the crop frame).
// Pure pixels; the only DOM use is the PNG encoder. Cutout layers only change alpha and are not part
// of an edit's input (develop/layer-src.js: the stale fingerprint has the same identity).
import { layersComposite, layersSourceKey } from './layers.js'
import { lowerOf } from './layer-src.js'
import { cropPx } from './crop.js'
import { cropRender } from './crop-render.js'

/**
 * A memoised builder: (original, w, h, layers, patches, id = 0) -> RGBA of the Original with the
 * visible generative layers below layer `id` (all of them for id 0). The Original itself when no
 * layer draws; the same array again while neither the Original nor the drawn layers change, so a
 * consumer that caches by identity (the relight engine, develop) does not upload it twice.
 */
export function compositeBuilder() {
  let orig = null, key = '', out = null
  return (original, w, h, layers, patches, id = 0) => {
    if (!original) return original
    const lower = lowerOf(layers, id)
    const k = `${w}x${h}|${layersSourceKey(lower, patches, w, h)}`
    if (orig === original && key === k && out) return out
    orig = original; key = k; out = layersComposite(original, w, h, lower, patches)
    return out
  }
}

/** A rectangle { x, y, w, h } (whole picture pixels) of an RGBA picture, as a new RGBA array. */
export function rgbaCrop(px, w, h, r) {
  if (!r || (r.x === 0 && r.y === 0 && r.w === w && r.h === h)) return px
  const out = new Uint8ClampedArray(r.w * r.h * 4)
  for (let y = 0; y < r.h; y++) out.set(px.subarray(((r.y + y) * w + r.x) * 4, ((r.y + y) * w + r.x + r.w) * 4), y * r.w * 4)
  return out
}

/** RGBA at w x h as PNG bytes (null when the browser cannot encode it). */
export async function rgbaPng(px, w, h) {
  if (!px) return null
  const c = document.createElement('canvas'); c.width = w; c.height = h
  c.getContext('2d').putImageData(new ImageData(px instanceof Uint8ClampedArray ? px : new Uint8ClampedArray(px), w, h), 0, 0)
  const blob = await new Promise(resolve => c.toBlob(resolve, 'image/png'))
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null
}

/**
 * The shown frame for Outpaint (audit A-02): the composite RGBA (W x H) turned and cut like the
 * stage shows the crop (crop-render.js), as PNG bytes with its size; the whole picture without a crop.
 */
export async function compositeFramePng(px, W, H, crop) {
  if (!px) return null
  const r = cropPx(crop, W, H) || { x: 0, y: 0, w: W, h: H }
  const c = document.createElement('canvas'); c.width = W; c.height = H
  c.getContext('2d').putImageData(new ImageData(px instanceof Uint8ClampedArray ? px : new Uint8ClampedArray(px), W, H), 0, 0)
  const out = crop ? cropRender(c, W, H, crop) : c
  const blob = await new Promise(resolve => out.toBlob(resolve, 'image/png'))
  return blob ? { bytes: new Uint8Array(await blob.arrayBuffer()), w: r.w, h: r.h } : null
}
