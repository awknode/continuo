// Edit > Crop on the stage (Lightroom): Crop mode shows the whole turned picture under the frame;
// every other mode frames only the crop (zoom-to-crop), also in the Navigator. The picture layers
// (Original, develop render, masks, selection) stay in picture px and are placed through one affine
// (crop-view.js `m`: picture px -> view px); the overlay canvas draws through the same affine.
import { useEffect, useState } from "../../../shared/util/react.js";
import { cropView } from "../../develop/crop-view.js";
import { geomApply } from "../../develop/geometry.js";
import { SEL_DOCS } from "../../selection/sel-history-max.js";

const NAV_EDGE = 320
/** The view of the open Edit picture (null: the stage shows the picture as it is). */
export function cropStageView(ctx, natW, natH) {
  if (ctx.view !== 'edit' || !ctx.stagePicture || !ctx.stageId) return null
  const d = SEL_DOCS.get(ctx.stageId)
  if (!d || d.w !== natW || d.h !== natH || !d.dev || !d.dev.crop) return null
  return cropView(d.dev.crop, natW, natH, false)
}
const k6 = v => Math.round(v * 1e4) / 1e4
/** The style of a picture-size layer: as before without a view, else placed through it (and clipped to a framed crop). */
export function cropLayerStyle(view, geo, w, h) {
  if (!view) return { width: geo.picW + 'px', height: geo.picH + 'px', left: Math.round(geo.left) + 'px', top: Math.round(geo.top) + 'px' }
  const s = geo.scale, m = view.m
  const style = { width: w * s + 'px', height: h * s + 'px', left: Math.round(geo.left) + 'px', top: Math.round(geo.top) + 'px', transformOrigin: '0 0', transform: `matrix(${k6(m[0])},${k6(m[1])},${k6(m[2])},${k6(m[3])},${k6(m[4] * s)},${k6(m[5] * s)})` }
  if (view.framed) style.clipPath = `polygon(${[[0, 0], [view.w, 0], [view.w, view.h], [0, view.h]].map(([x, y]) => geomApply(view.inv, x, y)).map(([x, y]) => `${k6(x * s)}px ${k6(y * s)}px`).join(',')})`
  return style
}
/** Screen px inside the stage -> picture px. */
export const cropStageToSrc = (view, geo, rx, ry) => (view ? geomApply(view.inv, (rx - geo.left) / geo.scale, (ry - geo.top) / geo.scale) : [(rx - geo.left) / geo.scale, (ry - geo.top) / geo.scale])
/** The overlay canvas draws picture px through the view: returns the left / top the stage's own mapping then uses. */
export function cropStagePaint(g, view, geo, dpr) {
  if (!view) return [geo.left, geo.top]
  const m = view.m
  g.setTransform(m[0], m[1], m[2], m[3], (geo.left + geo.scale * m[4]) * dpr, (geo.top + geo.scale * m[5]) * dpr)
  return [0, 0]
}
/** A tool that works in view px (the crop frame): picture px -> its px. */
export const cropUiPt = (ui, view, x, y) => (ui && ui.space === 'view' && view ? geomApply(view.m, x, y) : [x, y])
/** Draw a view-space tool: plain screen mapping of view px. */
export function cropUiPaint(ui, g, view, geo, dpr) {
  if (!(ui.space === 'view' && view)) return false
  g.setTransform(1, 0, 0, 1, 0, 0)
  ui.paint(g, x => (geo.left + x * geo.scale) * dpr, y => (geo.top + y * geo.scale) * dpr, dpr, geo.scale)
  return true
}
/** The Navigator's picture while the view differs from the Original: the turned (cropped) picture, small. */
export function useCropNav(ctx) {
  const pic = ctx.view === 'edit' && ctx.stagePicture ? ctx.stagePicture : null
  const view = pic ? cropStageView(ctx, Number(pic.width) || 0, Number(pic.height) || 0) : null
  const key = view ? `${pic.src.length}:${pic.src.slice(-24)}:${view.m.join(',')}:${view.w}x${view.h}` : ''
  const [shot, setShot] = useState({ key: '', src: '' })
  useEffect(() => {
    if (!key || shot.key === key) return undefined
    let live = true
    const img = new Image()
    img.onload = () => {
      if (!live) return
      try {
        const k = Math.min(1, NAV_EDGE / Math.max(view.w, view.h)), w = Math.max(1, Math.round(view.w * k)), h = Math.max(1, Math.round(view.h * k))
        const c = document.createElement('canvas'); c.width = w; c.height = h
        const g = c.getContext('2d'), m = view.m
        g.imageSmoothingQuality = 'high'; g.setTransform(m[0] * k, m[1] * k, m[2] * k, m[3] * k, m[4] * k, m[5] * k); g.drawImage(img, 0, 0)
        setShot({ key, src: c.toDataURL('image/jpeg', 0.88) })
      } catch { setShot({ key, src: '' }) }
    }
    img.src = pic.src
    return () => { live = false }
  }, [key])
  return view && shot.key === key && shot.src ? shot.src : ''
}
