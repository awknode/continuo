// Canvas view (lane canvas): the hand by default on Generate, right / middle
// button pan everywhere, Space as the temporary hand in Edit, the corner
// minimap (E11) and the full view (the picture alone on the plugin page).
// The agent drives the same view through set_canvas (canvas bridge below).
import { FwButton } from "../../shared/ui/primitives/slider.js";
import { useEffect, useRef, useState } from "../../shared/util/react.js";
import { FwMinimap, navCentreOn, navClampPan, navClampScale, navVisible, navZoomAt } from "./canvas-nav.js";
import { jsx } from "react/jsx-runtime";

// A right drag that moved more than this many px is a pan, not a context click.
const CANVAS_DRAG_PX = 3
// Elements in the canvas that own their pointer (buttons, the minimap, the step scrubber, toasts).
const CANVAS_OWN_POINTER = 'button, a, input, select, textarea, [role=slider], [role=button], .fw-mini, .fw-toast, .fw-steps, .fw-vary'

function useCanvasView(ctx) {
  // The full view shows the picture alone; the page hides its header, Recent and jobs
  // through :has() while it is on (CSS below), so no page state leaves the module.
  const [viewer, setViewer] = useState(false)
  const openerRef = useRef(null)
  const dragRef = useRef(null)
  const menuOffRef = useRef(0)
  const canView = Boolean(ctx.navOn && !ctx.editOn && ctx.visible)
  const on = Boolean(viewer && canView)
  useEffect(() => { if (viewer && !canView) setViewer(false) }, [viewer, canView])
  // Hermes' command palette opens over the whole window, so the full view stays when it opens.
  useEffect(() => {
    if (!on) return undefined
    const node = ctx.canvasRef.current
    if (node) node.focus({ preventScroll: true })
    return () => { const back = openerRef.current; openerRef.current = null; if (back && back.isConnected) back.focus({ preventScroll: true }) }
  }, [on])
  const open = opener => { if (!canView) return false; openerRef.current = opener || (typeof document !== 'undefined' ? document.activeElement : null); setViewer(true); return true }
  const close = () => setViewer(false)

  const capture = d => { try { if (d.el.setPointerCapture) d.el.setPointerCapture(d.id) } catch { /* the pointer is gone */ } }
  // Pointer: Generate pans with a left drag (the hand is the tool there); right and
  // middle drag pan in every workspace; in Edit the left button belongs to the tool
  // unless it is the Hand or Space is held. A right click without a drag keeps the menu.
  const onPointerDown = event => {
    menuOffRef.current = 0
    if (!ctx.navOn || event.defaultPrevented) return
    if (event.target !== event.currentTarget && event.target.closest && event.target.closest(CANVAS_OWN_POINTER)) return
    const left = event.button === 0
    if (!(event.button === 1 || event.button === 2 || (left && (!ctx.editOn || ctx.tool === 'hand' || ctx.spaceRef.current)))) return
    const v = ctx.viewOf(ctx.zoom)
    const d = { el: event.currentTarget, id: event.pointerId, x: event.clientX, y: event.clientY, ox: v.x, oy: v.y, scale: v.scale, right: event.button === 2, moved: false }
    dragRef.current = d
    // The right button captures only once it drags, so a plain right click still reaches the Edit menu.
    if (!d.right) { event.preventDefault(); capture(d) }
  }
  const onPointerMove = event => {
    const d = dragRef.current
    if (!d) return
    if (!d.moved && Math.hypot(event.clientX - d.x, event.clientY - d.y) <= CANVAS_DRAG_PX) return
    if (!d.moved && d.right) capture(d)
    d.moved = true
    ctx.setZoom(navClampPan({ fit: false, fill: false, scale: d.scale, x: d.ox + event.clientX - d.x, y: d.oy + event.clientY - d.y }, ctx.box, ctx.natW, ctx.natH))
  }
  const end = () => { const d = dragRef.current; menuOffRef.current = d && d.right && d.moved ? Date.now() : 0; dragRef.current = null }
  // The context menu that ends a right-button pan is swallowed (once); a right click without a drag keeps it.
  const onContextMenuCapture = event => {
    if (menuOffRef.current && Date.now() - menuOffRef.current < 600) { menuOffRef.current = 0; event.preventDefault(); event.stopPropagation() }
  }
  const typing = target => target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)
  // Shift+F opens and closes the full view (F alone is Fit / Fill); Esc closes it.
  const viewKey = event => {
    if (event.ctrlKey || event.metaKey || event.altKey || typing(event.target)) return false
    if (event.key === 'Escape' && on) { event.preventDefault(); event.stopPropagation(); close(); return true }
    if (event.shiftKey && (event.key === 'F' || event.key === 'f') && canView) { event.preventDefault(); if (on) close(); else open(null); return true }
    return false
  }

  const panAttr = Boolean(ctx.navOn && !ctx.editOn)
  const minimap = ctx.navOn ? jsx(FwMinimap, { src: ctx.stagePicture.src, natW: ctx.natW, natH: ctx.natH, view: ctx.viewOf(ctx.zoom), box: ctx.box, onView: ctx.setZoom }, 'minimap') : null
  const viewerClose = on ? jsx(FwButton, { variant: 'ghost', icon: 'x', className: 'fw-viewer-x', 'data-testid': 'fw-viewer-close', 'aria-label': 'Close full view', title: 'Close full view (Esc)', onClick: close }, 'viewer-x') : null

  // Agent: set_canvas {zoom?: fit|fill|0.05..32, center?: [u, v] 0..1 of the picture, viewer?: bool}.
  const api = {
    snapshot: () => {
      if (!ctx.navOn || !ctx.natW || !ctx.box.w) return null
      const v = ctx.viewOf(ctx.zoom), vis = navVisible(v, ctx.box, ctx.natW, ctx.natH), r = n => Math.round(n * 10000) / 10000
      return { mode: ctx.zoom.fit ? (ctx.zoom.fill ? 'fill' : 'fit') : 'scale', zoom: r(v.scale), viewer: on, visible: [r(vis.x0 / ctx.natW), r(vis.y0 / ctx.natH), r(vis.x1 / ctx.natW), r(vis.y1 / ctx.natH)] }
    },
    apply: p => {
      if (!ctx.navOn || !ctx.natW || !ctx.box.w) return { ok: false, reason: 'There is no picture on the canvas.' }
      const applied = {}
      if (p.zoom === 'fit' || p.zoom === 'fill') {
        if (p.center) return { ok: false, reason: 'Fit and Fill centre the picture; give a zoom number with center.' }
        ctx.setZoom({ fit: true, fill: p.zoom === 'fill', scale: 1, x: 0, y: 0 }); applied.zoom = p.zoom
      } else if (typeof p.zoom === 'number' || p.center) {
        const base = ctx.viewOf(ctx.zoom), s = typeof p.zoom === 'number' ? navClampScale(p.zoom) : base.scale
        const next = p.center ? navCentreOn({ scale: s }, p.center[0] * ctx.natW, p.center[1] * ctx.natH, ctx.box, ctx.natW, ctx.natH) : navZoomAt(base, s, null, ctx.box, ctx.natW, ctx.natH)
        ctx.setZoom(next); applied.zoom = s
        if (p.center) applied.center = [...p.center]
      }
      if (typeof p.viewer === 'boolean') {
        if (p.viewer && !canView) return { ok: false, reason: 'The full view is for Generate; Edit and Compare keep their panels.' }
        if (p.viewer) open(null); else close()
        applied.viewer = p.viewer
      }
      return { ok: true, applied }
    }
  }
  return { viewer: on, canView, panAttr, open, close, viewKey, minimap, viewerClose, api, handlers: { onPointerDown, onPointerMove, onPointerUp: end, onPointerCancel: end, onContextMenuCapture } }
}

const FW_CANVAS_VIEW_CSS = `
.fw:not([data-ws=edit]){--fw-rail-w:0px}
.fw:not([data-ws=edit]) .fw-rail{display:none}
.fw:not([data-ws=edit]) .fw-canvas[data-tool]{cursor:default}
.fw:not([data-ws=edit]) .fw-canvas[data-pan=true]{cursor:grab}
.fw:not([data-ws=edit]) .fw-canvas[data-pan=true]:active{cursor:grabbing}
.fw .fw-mini{z-index:8}
.fsp:has(.fsp-slot:not([hidden]) .fw.is-viewer) :is(.fsp-head,.fmc,.fsp-scrim,.fsp-jobs){display:none}
.fw.is-viewer,.fw.is-viewer.is-right,.fw.is-viewer.no-controls{grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr);grid-template-areas:"canvas"}
.fw.is-viewer > :not(.fw-canvas){display:none}
.fw.is-viewer .fw-canvas{background:#000}
.fw .fw-viewer-x{position:absolute;top:12px;right:12px;z-index:9;background:rgb(8 8 10 / .6)}
/* Item 21: the dock tab row is as tall as the options bar, so both bottom lines are one line (W-15: both are
   --fw-bar-h, 36 px, DESIGN.md §2 Bar and Inspector 1, at every width);
   Kept tiles keep the picture clear (the name under it) and show the picture's own aspect. */
.fw .fw-dtabs{height:var(--fw-bar-h);box-sizing:border-box}
.fw .fw-kept-grid{gap:12px 8px;align-items:start}
.fw .fw-kept-grid .fim-take-wrap{gap:4px}
.fw .fw-kept-grid .fw-kept-name{position:static;max-width:100%;padding:0;border-radius:0;background:none;color:var(--fw-t3);font-size:var(--fw-fs,.75rem);line-height:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fw .fw-kept-grid .fim-take[aria-current=true]{box-shadow:0 0 0 2px var(--fw-pick)}
.fw .fw-kept-grid .fim-take[aria-current=true] + .fw-kept-name{color:var(--fw-t1)}
/* Item 19: Close (was Clear) is not destructive: the picture stays in Recent; plain hover. */
.fw .fw-cap-clear:hover:not(:disabled){color:var(--fw-t1);background:var(--fw-hover)}
/* Item 14: the options bar never squeezes the Controls toggle; it sheds width instead
   (Commands becomes its icon, then Fit and 1:1 go; the zoom readout stays). */
.fw .fw-bar{container:fw-bar/inline-size}
.fw .fw-bar > *{flex-shrink:0}
.fw .fw-bar > .fw-grow,.fw .fw-bar > .fw-agent{flex-shrink:1}
@container fw-bar (max-width:640px){.fw .fw-cmd{width:var(--fw-ctl-h);padding:0}.fw .fw-cmd .fw-btn-t,.fw .fw-cmd .fw-kbd{display:none}}
@container fw-bar (max-width:520px){.fw .fw-zoom-x{display:none}}
@container fw-bar (max-width:460px){.fw .fw-ws button{padding:0 8px}.fw .fw-zoom{padding-left:0}}
@container fw-bar (max-width:460px){.fw .fw-zoomv{min-width:64px}}
@container fim (min-width:900px) and (max-width:1100px){.fw .fw-bar{gap:12px;padding:0 6px}} /* w33-design: groups by >= 12 px (DESIGN.md Bar) */
@container fim (max-width:899px){.fw.is-viewer,.fw.is-viewer.is-right,.fw.is-viewer.no-controls{grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr);grid-template-areas:"canvas"}}
`

export { CANVAS_DRAG_PX, FW_CANVAS_VIEW_CSS, useCanvasView };
