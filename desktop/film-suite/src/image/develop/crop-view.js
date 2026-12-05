// The Edit stage's view of a cropped picture (Lightroom): Crop mode shows the whole turned picture
// with the frame; every other mode frames only the crop. `m` maps picture px to view px; masks,
// the selection and generative layers stay in picture px and are drawn through `m`.
import { cropGeom, cropPx, cropRead } from './crop.js'
import { geomDims, geomInvert, geomMatrix, geomMul } from './geometry.js'

/** The view of a crop (develop doc `crop`) on a W x H picture; null when the stage shows the picture as it is. */
export function cropView(raw, W, H, framed) {
  const c = cropRead(raw), g = cropGeom(c)
  if (!g && !(framed && c)) return null
  const [fw, fh] = geomDims(g, W, H)
  let m = geomMatrix(g, W, H), w = fw, h = fh
  if (framed && c) { const p = cropPx(c, W, H); m = geomMul([1, 0, 0, 1, -p.x, -p.y], m); w = p.w; h = p.h }
  return { m, inv: geomInvert(m), w, h, fw, fh, framed: Boolean(framed && c) }
}
/** The view of an Edit document (selDoc). */
export const cropViewOfDoc = doc => (doc ? cropView(doc.dev && doc.dev.crop, doc.w, doc.h, false) : null)
