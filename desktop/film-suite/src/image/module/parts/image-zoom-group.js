// The Image bar's zoom group (−, readout, +, Fit, 1:1). Lane w16-img item 1 (IMG-134): every control is disabled
// while no picture is on the stage, in Create and Edit, and names the reason in its title; with a picture all five
// are active. Reference: Lightroom Classic / Photoshop without a document (the View > Zoom commands are greyed).
// The agent reads the same fact from state.image.canvas (published only while a picture is on the canvas).
// Moved out of film-suite-image-module.js (source-size, 800-line cap).
import { FwIcon } from "../../../shared/ui/icons.js";
import { FwButton } from "../../../shared/ui/primitives/slider.js";
import { jsx, jsxs } from "react/jsx-runtime";

const ZOOM_OFF_WHY = 'No picture open'
// Without a picture the readout shows no percentage (Photoshop with no document leaves its zoom field blank): a dash in
// the same 64 px field, so the bar does not jump when a picture opens.
const ZOOM_OFF_TEXT = '\u2013'

function ImageZoomGroup({ on, zoom, scale, zoomText, zoomMenu, zoomBtnRef, zoomBy, zoomFit, zoomActual, openZoomMenu, setZoomMenu, step }) {
  const why = t => (on ? t : `${t} · ${ZOOM_OFF_WHY}`)
  return jsxs('div', { className: 'fw-zoom', role: 'group', 'aria-label': 'Zoom', 'data-enabled': on ? 'true' : 'false', children: [
    jsx(FwButton, { variant: 'ghost', icon: 'minus', 'aria-label': 'Zoom out', title: why('Zoom out (−)'), disabledReason: on ? '' : why('Zoom out (−)'), 'data-testid': 'fw-zoom-out', disabled: !on, onClick: () => zoomBy(1 / step) }, 'o'),
    jsxs('button', { ref: zoomBtnRef, type: 'button', className: 'fw-btn fw-btn-field fw-zoomv', 'data-testid': 'fw-zoom-readout', 'data-scale': String(scale), 'data-mode': zoom.fit ? (zoom.fill ? 'fill' : 'fit') : 'scale', 'aria-haspopup': 'menu', 'aria-expanded': Boolean(zoomMenu), 'aria-label': on ? `Zoom ${zoomText}` : 'Zoom', title: why('Zoom presets'), 'aria-disabled': on ? undefined : 'true', onClick: event => { if (!on) { event.preventDefault(); return } zoomMenu ? setZoomMenu(null) : openZoomMenu() }, children: [jsx('span', { children: on ? zoomText : ZOOM_OFF_TEXT }, 't'), jsx(FwIcon, { name: 'chev', className: 'fw-zoomv-chev' }, 'c')] }, 'v'),
    jsx(FwButton, { variant: 'ghost', icon: 'plus', 'aria-label': 'Zoom in', title: why('Zoom in (+)'), disabledReason: on ? '' : why('Zoom in (+)'), 'data-testid': 'fw-zoom-in', disabled: !on, onClick: () => zoomBy(step) }, 'i'),
    jsx(FwButton, { variant: 'ghost', className: 'fw-zoom-x', 'data-testid': 'fw-zoom-fit', 'aria-pressed': on && Boolean(zoom.fit && !zoom.fill), title: why('Fit the picture to the canvas (Shift+1)'), disabledReason: on ? '' : why('Fit the picture to the canvas (Shift+1)'), disabled: !on, onClick: zoomFit, children: 'Fit' }, 'f'),
    jsx(FwButton, { variant: 'ghost', className: 'fw-zoom-x', 'data-testid': 'fw-zoom-100', 'aria-pressed': on && !zoom.fit && Math.abs(scale - 1) < 1e-6, title: why('Actual pixels, 100% (Shift+0)'), disabledReason: on ? '' : why('Actual pixels, 100% (Shift+0)'), disabled: !on, onClick: zoomActual, children: '1:1' }, 'a')
  ] }, 'zoom')
}

export { ImageZoomGroup, ZOOM_OFF_TEXT, ZOOM_OFF_WHY };
