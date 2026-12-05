// The picture as Edit shows it after the crop: turned (geometry.js) and cut, at full size. Quarter
// turns and the mirror move whole pixels; an angle is resampled on the GPU (geometry-gl.js).
import { cropGeom, cropPx } from './crop.js'
import { geomInvert, geomMatrix, geomMul } from './geometry.js'
import { geomResample } from './geometry-gl.js'

/** `src` (a canvas or an image of W x H px) cropped by `crop` (develop doc) into a new canvas. */
export function cropRender(src, W, H, crop, gpu = true) {
  const r = cropPx(crop, W, H) || { x: 0, y: 0, w: W, h: H }, g = cropGeom(crop)
  if (!g) { const out = document.createElement('canvas'); out.width = r.w; out.height = r.h; out.getContext('2d').drawImage(src, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h); return out }
  return geomResample(src, W, H, geomMul(geomInvert(geomMatrix(g, W, H)), [1, 0, 0, 1, r.x, r.y]), r.w, r.h, gpu)
}
