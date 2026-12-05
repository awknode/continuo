// Edit > Masks > overlay (Lightroom Classic's mask overlay options): how the selected mask shows.
// Colour: the overlay colour over the picture; On B&W: the same over the picture in black and white
// (a grayscale backdrop filter, so it is the developed picture); On black / On white: the picture only
// where the mask is; Mask: the mask white on black; Edge: only its outline. Colour and Opacity apply
// to Colour and On B&W. Mode, colour and opacity are remembered (all pictures); Shift+O steps the modes.
import { useState } from "../../../shared/util/react.js";
import { storageGet, storageSet } from "../../../shared/api/storage.js";
import { FieldRow } from "../../../shared/ui/components/workstation.js";
import { FwSeg } from "../../../shared/ui/primitives/slider.js";
import { SEL_QM_COLOURS } from "../../selection/sel-history-max.js";
import { jsx, jsxs } from "react/jsx-runtime";

const KEY = 'filmSuite.image.maskOverlay'
export const OVERLAY_MODES = [
  { id: 'red', label: 'Colour', title: 'Colour overlay (Shift+O)' },
  { id: 'mask', label: 'Mask', title: 'White on black (Shift+O)' },
  { id: 'bw', label: 'On B&W', title: 'Colour overlay on black and white (Shift+O)' },
  { id: 'black', label: 'On black', title: 'The picture on black (Shift+O)' },
  { id: 'white', label: 'On white', title: 'The picture on white (Shift+O)' },
  { id: 'edge', label: 'Edge', title: 'Only the outline (Shift+O)' }
]
export const OVERLAY_COLOURS = SEL_QM_COLOURS
export const OVERLAY_OPACITY = { id: 'opacity', label: 'Opacity', min: 0, max: 100, step: 1, def: 50 }
const DEF = { show: true, mode: 'red', colour: 'red', opacity: OVERLAY_OPACITY.def }
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k)
export const overlayRead = (v, base = DEF) => {
  const o = v && typeof v === 'object' ? v : {}, n = Number(o.opacity)
  return { show: typeof o.show === 'boolean' ? o.show : base.show, mode: OVERLAY_MODES.some(m => m.id === o.mode) ? o.mode : base.mode, colour: typeof o.colour === 'string' && own(OVERLAY_COLOURS, o.colour) ? o.colour : base.colour,
    opacity: o.opacity != null && Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : base.opacity }
}
// An agent patch: null when a field is not one of ours.
export const overlayPatchOk = p => Boolean(p && typeof p === 'object') && Object.keys(p).length > 0 && Object.entries(p).every(([k, v]) => (k === 'show' ? typeof v === 'boolean' : k === 'mode' ? OVERLAY_MODES.some(m => m.id === v) : k === 'colour' ? typeof v === 'string' && own(OVERLAY_COLOURS, v) : k === 'opacity' ? Number.isFinite(Number(v)) && v >= 0 && v <= 100 : false))
const CSS = `
.fw .fw-seg.fw-mask-ovmodes{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));height:auto}
.fw .fw-seg.fw-mask-ovmodes>button{min-height:24px;min-width:0;padding:0 4px;white-space:nowrap}
.fw .fw-mask-swatches{display:flex;gap:6px}
.fw .fw-mask-swatches .fw-swatch{width:24px;height:24px}
.fw .fw-mask-swatches .fw-swatch[aria-pressed=true]{box-shadow:0 0 0 2px var(--fw-t1)}
`

export function useMaskOverlay() {
  const [o, setO] = useState(() => overlayRead(storageGet(KEY, null)))
  const set = patch => setO(cur => {
    const next = overlayRead(typeof patch === 'function' ? patch(cur) : patch, cur)
    if (next.mode !== cur.mode || next.colour !== cur.colour || next.opacity !== cur.opacity) storageSet(KEY, { mode: next.mode, colour: next.colour, opacity: next.opacity })
    return next
  })
  const cycle = () => set(cur => ({ show: true, mode: OVERLAY_MODES[(OVERLAY_MODES.findIndex(m => m.id === cur.mode) + 1) % OVERLAY_MODES.length].id }))
  // The overlay pixels (RGBA, ow x oh) from the weight plane `a`.
  const fill = (px, a, ow, oh) => {
    if (o.mode === 'mask') for (let i = 0, j = 0; i < a.length; i++, j += 4) { const v = Math.round(a[i] * 255); px[j] = v; px[j + 1] = v; px[j + 2] = v; px[j + 3] = 255 }
    else if (o.mode === 'edge') {
      // The 0.5 line as a white pixel inside with a dark pixel just outside, so it reads on any picture
      // (a coloured line vanishes on the same colour). Each is one overlay px (about 1/512 of the long edge).
      const on = i => a[i] >= 0.5
      for (let y = 0, i = 0; y < oh; y++) for (let x = 0; x < ow; x++, i++) {
        const me = on(i), j = i * 4
        const cross = (x > 0 && on(i - 1) !== me) || (x < ow - 1 && on(i + 1) !== me) || (y > 0 && on(i - ow) !== me) || (y < oh - 1 && on(i + ow) !== me)
        const v = me ? 255 : 0
        px[j] = v; px[j + 1] = v; px[j + 2] = v; px[j + 3] = cross ? (me ? 255 : 200) : 0
      }
    } else if (o.mode === 'black' || o.mode === 'white') {
      const v = o.mode === 'white' ? 255 : 0
      for (let i = 0, j = 0; i < a.length; i++, j += 4) { px[j] = v; px[j + 1] = v; px[j + 2] = v; px[j + 3] = Math.round((1 - a[i]) * 255) }
    } else {
      const c = OVERLAY_COLOURS[o.colour], k = o.opacity / 100 * 255
      for (let i = 0, j = 0; i < a.length; i++, j += 4) { px[j] = c[0]; px[j + 1] = c[1]; px[j + 2] = c[2]; px[j + 3] = Math.round(a[i] * k) }
    }
  }
  const coloured = o.mode === 'red' || o.mode === 'bw'
  const rows = row => [
    jsx('style', { children: CSS }, 'ovcss'),
    jsx(FwSeg, { label: 'Overlay', testid: 'fw-mask-ov-mode', className: 'fw-mask-ovmodes', value: o.mode, onChange: id => set({ mode: id }), options: OVERLAY_MODES.map(m => ({ ...m, attrs: { 'data-mode': m.id } })) }, 'ovm'),
    coloured ? jsxs(FieldRow, { className: 'fw-prow fw-mask-ovcolour', children: [
      jsx('span', { className: 'fw-lbl', title: 'Overlay colour · double-click resets', onDoubleClick: () => set({ colour: DEF.colour }), children: 'Colour' }, 'l'),
      jsx('div', { className: 'fw-mask-swatches', role: 'group', 'aria-label': 'Overlay colour', children: Object.entries(OVERLAY_COLOURS).map(([id, rgb]) => jsx('button', { type: 'button', className: 'fw-swatch', 'data-testid': `fw-mask-ov-colour-${id}`, 'aria-pressed': o.colour === id, 'aria-label': `Overlay ${id}`, title: id[0].toUpperCase() + id.slice(1), style: { background: `rgb(${rgb.join(',')})` }, onClick: () => set({ colour: id }) }, id)) }, 'sw')
    ] }, 'ovc') : null,
    coloured ? row(OVERLAY_OPACITY, o.opacity, v => set({ opacity: v }), 'fw-mask-ov-opacity') : null
  ]
  return { ...o, set, cycle, fill, rows, backdrop: o.mode === 'bw' ? 'grayscale(1)' : '', agent: () => ({ ...o }), agentSet: p => { if (!overlayPatchOk(p)) return false; set(p); return true } }
}
