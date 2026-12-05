// Outpaint carries the develop state to the new, larger picture (audit A-02: never drop it
// silently). The new picture is the shown frame (the crop of the picture with its visible layers)
// with margins around it, so the crop and the layers are inside its pixels; every develop group
// carries over as it is. Masks are data in 0..1 of the old picture: they are moved by the crop
// offset and the margins (radii and brush sizes keep their pixel size); AI masks keep what they
// ask for and are found again on the new picture; range masks need no geometry. A turned or
// mirrored crop cannot be mapped this way: then the masks are dropped and the caller says so.
// Pure: no DOM, no React.
import { developSetCrop, developSetLayers, developSetMasks, developMasks, developCrop, developIsEmpty } from './develop-doc.js'
import { cropGeom, cropPx } from './crop.js'

const r6 = v => Math.round(v * 1e6) / 1e6

/**
 * `dev`: the develop document of the old picture (W x H). `margins`: { left, top, right, bottom } px;
 * `crop`: the crop the Outpaint was made from (default the document's).
 * Returns { dev, dropped } where `dropped` is the number of masks that could not be carried.
 */
export function outpaintCarry(dev, W, H, margins, crop = developCrop(dev)) {
  const r = cropPx(crop, W, H) || { x: 0, y: 0, w: W, h: H }
  const NW = r.w + margins.left + margins.right, NH = r.h + margins.top + margins.bottom
  const masks = developMasks(dev)
  let next = developSetLayers(developSetCrop(dev, null), [])
  if (!masks.length) return { dev: next, dropped: 0 }
  if (cropGeom(crop)) return { dev: developSetMasks(next, []), dropped: masks.length }
  const L0 = Math.max(W, H), L1 = Math.max(NW, NH)
  const px = x => r6((x * W - r.x + margins.left) / NW), py = y => r6((y * H - r.y + margins.top) / NH)
  const pt = p => [px(p[0]), py(p[1])]
  const box = b => ({ x: px(b.x), y: py(b.y), w: r6(b.w * W / NW), h: r6(b.h * H / NH) })
  const comp = k => {
    const c = { ...k }
    delete c.seg; delete c.segFor
    if (k.kind === 'linear') return { ...c, a: pt(k.a), b: pt(k.b) }
    if (k.kind === 'radial') return { ...c, c: pt(k.c), rx: r6(k.rx * L0 / L1), ry: r6(k.ry * L0 / L1) }
    if (k.kind === 'brush') return { ...c, strokes: k.strokes.map(s => ({ ...s, points: s.points.map(pt), size: Math.max(1, Math.min(100, r6(s.size * L0 / L1))) })) }
    if (k.kind === 'color') return { ...c, samples: k.samples.map(box) }
    if (k.kind === 'object') return k.box ? { ...c, box: [px(k.box[0]), py(k.box[1]), r6(k.box[2] * W / NW), r6(k.box[3] * H / NH)] } : { ...c, points: k.points.map(p => ({ ...p, x: px(p.x), y: py(p.y) })) }
    return c // subject, background, sky, words (found again), luminance, depth (no geometry)
  }
  next = developSetMasks(next, masks.map(m => ({ ...m, components: m.components.map(comp) })))
  return { dev: next, dropped: 0 }
}

// The carried develop state waits for the new version to open (Accept publishes, then opens it):
// the next picture document of the expected size that is still at "Open picture" takes it as its
// opening state, like a picture's saved develop values. One pending carry at a time.
let PENDING = null // { from, w, h, dev }
export const outpaintCarryPending = p => { PENDING = p }
/** Applies a pending carry to `doc` (a picture document) when it is the new version; true when applied. */
export function outpaintCarryApply(doc) {
  const p = PENDING
  if (!p || !doc || doc.key === p.from || doc.w !== p.w || doc.h !== p.h || doc.hist.length !== 1 || doc.dev) return false
  PENDING = null
  if (developIsEmpty(p.dev)) return false
  doc.dev = p.dev; doc.hist[0].dev = p.dev; doc.ver += 1
  return true
}
