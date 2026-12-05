// The Clip tab's Frame section (lane w46-d, issue #4): a V1 picture clip's own Fit (Cut · Fit · Fill · Stretch), Zoom,
// X, Y and Push in to (the end zoom of one move over the whole clip, ease smooth). Every control sends set_frame, the
// verb Hermes sends through continuo_timeline_apply; the reset sends set_frame with every value back.
import { jsx } from "react/jsx-runtime";
import { FwNumber } from "../../shared/ui/primitives/slider.js";
import { PropRow } from "../../shared/ui/components/inspector.js";
import { FITS } from "./timeline-fits.js";
import { rebaseFrame } from "../ops/timeline-frame.js";

const pct = v => `${Math.round(v) / 10} %`
const NEUTRAL = { zoom: 1000, x: 0, y: 0 }

/** The section value: "Cut fit", or the clip's fit · zoom (· → end zoom) on its own first and last frame. */
export function frameSummary(clipFrame, duration) {
  if (!clipFrame) return 'Cut fit'
  const frame = rebaseFrame(clipFrame, duration) // lane w47-p3: a part of a split move shows its own first and last frame
  const fit = frame.fit ? FITS.find(f => f.id === frame.fit).label : 'Cut fit'
  // one unit for the range ("104.3 → 108 %"): a part of a split push-in starts on a decimal and the header stays one line
  const zoom = frame.move && frame.move.zoom !== frame.zoom ? `${Math.round(frame.zoom) / 10} → ${pct(frame.move.zoom)}` : pct(frame.zoom)
  return `${fit} · ${zoom}`
}

export function FrameRows({ clip, run }) {
  const f = (clip.frame && rebaseFrame(clip.frame, clip.duration)) || NEUTRAL // display only; set_frame rebases the same way
  const end = f.move ? f.move.zoom : f.zoom
  const send = (args, label) => run([{ op: 'set_frame', clip: clip.id, ...args }], `${label} ${clip.label}`)
  const num = (key, label, testid, min, max) => jsx(FwNumber, { label: `${label} (%)`, value: f[key] / 10, min, max, step: 0.5, testid, format: v => `${Math.round(v * 10) / 10} %`,
    onCommit: v => { const p = Math.round(v * 10); if (p !== f[key]) send({ [key]: p }, label) } })
  return [
    // A select, like the cut's Size: four choices (the cut's fit, Fit, Fill, Stretch) do not fit one segment row at 272 px.
    jsx(PropRow, { label: 'Fit', children: jsx('select', { className: 'fw-select', 'aria-label': 'Clip fit', 'data-testid': 'tl-insp-frame-fit', value: f.fit || 'cut',
      onChange: e => { const v = e.target.value; if (v !== (f.fit || 'cut')) send({ fit: v === 'cut' ? null : v }, `Fit ${v === 'cut' ? 'as the cut' : v}:`) },
      children: [{ id: 'cut', label: 'As the cut', title: 'The cut\u2019s fit' }, ...FITS].map(o => jsx('option', { value: o.id, title: o.title, children: o.label }, o.id)) }) }, 'fit'),
    jsx(PropRow, { label: 'Zoom', children: num('zoom', 'Zoom', 'tl-insp-frame-zoom', 100, 800) }, 'zoom'),
    jsx(PropRow, { label: 'X', children: num('x', 'X', 'tl-insp-frame-x', -100, 100) }, 'x'),
    jsx(PropRow, { label: 'Y', children: num('y', 'Y', 'tl-insp-frame-y', -100, 100) }, 'y'),
    jsx(PropRow, { label: 'Push in to', title: 'Zoom on the clip\u2019s last frame (one smooth move over the clip)', children: jsx(FwNumber, { label: 'Push in to (%)', value: end / 10, min: 100, max: 800, step: 0.5, testid: 'tl-insp-frame-end', format: v => `${Math.round(v * 10) / 10} %`,
      onCommit: v => { const p = Math.round(v * 10); if (p !== end) send({ move: p === f.zoom && (!f.move || (f.move.x === f.x && f.move.y === f.y)) ? null : { zoom: p } }, 'Push in') } }) }, 'end'),
  ]
}

export const frameChanged = clip => Boolean(clip.frame)
export const frameResetOps = clip => [{ op: 'set_frame', clip: clip.id, fit: null, zoom: 1000, x: 0, y: 0, move: null }]
