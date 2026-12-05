// "Duck under dialogue" on a music track (lane fs-duck): a small button in the music track's header
// opens a popover with the five parameters (measured defaults; the track's
// last run when it has one), Duck (the primary) and Off. Duck = one auto_duck verb (the route runs
// the speech detector on every dialogue sound); Off = clear_volume_keys {auto_only} (hand keys stay).
// Every value: drag / scroll / arrow keys on it, double-click resets it to the default.
import { useEffect, useLayoutEffect, useRef, useState } from "../../shared/util/react.js";
import { jsx, jsxs } from "react/jsx-runtime";
import { FwIcon } from "../../shared/ui/icons.js";
import { FwButton } from "../../shared/ui/primitives/slider.js";
import { duckOps, unduckOps } from "./timeline-volume-keys.js";
import { SEL } from "./sel-look.js";

const DEFAULTS = { depth_db: 12, lookahead_ms: 250, attack_ms: 250, hold_ms: 500, release_ms: 600 }
const FIELDS = [
  { key: 'depth_db', label: 'Depth', unit: 'dB', min: 1, max: 40, step: 1, fine: 0.1, title: 'How far the music goes down under speech' },
  { key: 'lookahead_ms', label: 'Look-ahead', unit: 'ms', min: 0, max: 2000, step: 10, fine: 1, title: 'The duck starts this long before the first word' },
  { key: 'attack_ms', label: 'Attack', unit: 'ms', min: 0, max: 2000, step: 10, fine: 1, title: 'Time to go down' },
  { key: 'hold_ms', label: 'Hold', unit: 'ms', min: 0, max: 5000, step: 50, fine: 5, title: 'Stays down this long after the last word; shorter pauses stay ducked' },
  { key: 'release_ms', label: 'Release', unit: 'ms', min: 0, max: 5000, step: 50, fine: 5, title: 'Time to come back up' },
]

const clampField = (f, v) => {
  const n = Math.max(f.min, Math.min(f.max, Number(v)))
  return f.unit === 'dB' ? Math.round(n * 10) / 10 : Math.round(n)
}

function ValueRow({ field, value, set }) {
  const drag = useRef(null)
  const text = field.unit === 'dB' ? `−${value} dB` : `${value} ms`
  return jsxs('div', { className: 'tlduck-row', children: [
    jsx('span', { className: 'tlduck-lbl', title: field.title + ' · double-click resets', onDoubleClick: () => set(DEFAULTS[field.key]), children: field.label }, 'l'),
    jsx('span', {
      className: 'tlduck-val', role: 'slider', tabIndex: 0, 'data-testid': `tl-duck-${field.key}`, 'data-value': String(value), title: `${field.title} (↑ ↓, Shift: fine) · Reset (double-click)`,
      'aria-label': field.label, 'aria-valuemin': field.min, 'aria-valuemax': field.max, 'aria-valuenow': value, 'aria-valuetext': text,
      onPointerDown: e => { e.stopPropagation(); if (e.button !== 0) return; e.currentTarget.setPointerCapture && e.currentTarget.setPointerCapture(e.pointerId); drag.current = { y: e.clientY, from: value } },
      onPointerMove: e => { const d = drag.current; if (!d) return; const dy = d.y - e.clientY; if (Math.abs(dy) < 2) return; set(clampField(field, d.from + Math.round(dy / 2) * (e.shiftKey ? field.fine : field.step))) },
      onPointerUp: () => { drag.current = null }, onPointerCancel: () => { drag.current = null },
      onDoubleClick: () => set(DEFAULTS[field.key]),
      onWheel: e => { e.preventDefault(); e.stopPropagation(); set(clampField(field, value + (e.deltaY < 0 ? 1 : -1) * (e.shiftKey ? field.fine : field.step))) },
      onKeyDown: e => { if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return; e.preventDefault(); e.stopPropagation(); set(clampField(field, value + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? field.fine : field.step))) },
      children: text
    }, 'v')
  ] }, field.key)
}

/** The button (in the music track's header) and its popover. */
function DuckControl({ track, edit }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [params, setParams] = useState(() => ({ ...DEFAULTS, ...(track.duck || {}) }))
  const ref = useRef(null)
  // Lane p12-cutb (CUT-043): ducking is on by default; a track without a duck record ducks with the defaults, Off = on:false.
  const on = !track.duck || track.duck.on !== false
  const depth = track.duck && track.duck.depth_db !== undefined ? track.duck.depth_db : DEFAULTS.depth_db
  const autoKeys = track.items.reduce((n, c) => n + (c.volumeKeys || []).filter(k => k.auto).length, 0)
  useEffect(() => { if (!open) setParams({ ...DEFAULTS, ...(track.duck || {}) }) }, [open, track.duck && JSON.stringify(track.duck)])
  useEffect(() => {
    if (!open) return undefined
    const down = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    const key = e => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }
    document.addEventListener('pointerdown', down, true); document.addEventListener('keydown', key, true)
    return () => { document.removeEventListener('pointerdown', down, true); document.removeEventListener('keydown', key, true) }
  }, [open])
  // Inside the Cut page: a track low in the pane (the song's music track is the Music lane now, lane w11-cut M-99)
  // opens the popover upward instead of past the bottom edge.
  const [up, setUp] = useState(false)
  useLayoutEffect(() => {
    if (!open) { setUp(false); return }
    const pop = ref.current && ref.current.querySelector('.tlduck-pop'), page = ref.current && ref.current.closest('[data-testid="tl"]')
    if (pop && page && !up && pop.getBoundingClientRect().bottom > page.getBoundingClientRect().bottom) setUp(true)
  }, [open, up])
  const run = async plan => {
    if (!edit || !edit.commit) return
    setBusy(true)
    try { const rev = await edit.commit(plan.ops, plan.label, { remote: true }); if (rev !== null) setOpen(false) } finally { setBusy(false) }
  }
  const p = { depth_db: params.depth_db, attack_ms: params.attack_ms, release_ms: params.release_ms, lookahead_ms: params.lookahead_ms, hold_ms: params.hold_ms }
  return jsxs('span', { ref, className: 'tlduck', children: [
    jsx('button', { type: 'button', className: 'fw-tlb tlv-tog tlduck-btn', 'data-testid': `tl-duck-${track.id}`, 'aria-haspopup': 'dialog', 'aria-expanded': open, 'aria-pressed': on,
      'aria-label': 'Duck under dialogue', title: on ? `Ducked under dialogue (−${depth} dB, ${autoKeys} keys)` : 'Duck under dialogue: off',
      onPointerDown: e => e.stopPropagation(), onClick: e => { e.stopPropagation(); setOpen(o => !o) }, children: jsx(FwIcon, { name: 'wave' }) }, 'b'),
    open ? jsxs('div', { className: 'fw-menu tlv-menu tlduck-pop' + (up ? ' is-up' : ''), role: 'dialog', 'aria-label': 'Duck under dialogue', 'data-testid': 'tl-duck-pop', onPointerDown: e => e.stopPropagation(), children: [
      jsxs('div', { className: 'fw-menu-h tlduck-h', children: [jsx('span', { children: 'Duck under dialogue' }, 't'),
        jsx('span', { className: 'tlduck-state', 'data-testid': 'tl-duck-state', 'data-on': on ? '1' : '0', children: on ? 'On' : 'Off' }, 's')] }, 'h'),
      ...FIELDS.map(f => jsx(ValueRow, { field: f, value: params[f.key], set: v => setParams(x => ({ ...x, [f.key]: v })) }, f.key)),
      jsxs('div', { className: 'tlduck-acts', children: [
        on ? jsx(FwButton, { 'data-testid': 'tl-duck-off', disabled: busy, title: 'Remove the duck keys (keys you set by hand stay)', onClick: () => void run(unduckOps(track)), children: 'Off' }, 'off') : null,
        jsx(FwButton, { variant: 'primary', 'data-testid': 'tl-duck-go', disabled: busy, title: 'Lower every music clip under the dialogue as editable keys', onClick: () => void run(duckOps(p)), children: busy ? 'Ducking…' : on ? 'Duck again' : 'Duck' }, 'go')
      ] }, 'a')
    ] }, 'p') : null
  ] })
}

const DUCK_CSS = `
.tlduck{position:relative;display:inline-flex}
/* Lane p13b-cut (CUT-043; Fairlight track header / Logic track buttons: "on" is the strongest neutral fill with an inverted
   glyph, "off" a quiet button; never the accent). Wave 13's 55 % mix measured 3.29:1 against the light header with a pale
   glyph and read as disabled: the on fill is now 85 % primary text over the chrome, the glyph the chrome colour. */
.tlv .tlduck .tlduck-btn[aria-pressed=true],.tlv .tlduck .tlduck-btn[aria-pressed=true]:hover{${SEL};background:color-mix(in srgb,var(--fw-t1) 85%,var(--fw-s1));color:var(--fw-s1);box-shadow:none}
.tlduck-pop{position:absolute;left:calc(100% + 2px);top:-4px;z-index:9;min-width:216px;padding:4px 0}
.tlduck-pop.is-up{top:auto;bottom:-4px}
.tlduck-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 8px;min-height:var(--fw-ctl-h)}
.tlduck-lbl{color:var(--fw-t2);font-size:var(--fw-fs,.8125rem);cursor:default;user-select:none}
.tlduck-val{min-width:72px;height:var(--fw-ctl-h);line-height:var(--fw-ctl-h);padding:0 4px;text-align:right;border-radius:var(--fw-r1);color:var(--fw-t1);font-size:var(--fw-fs,.8125rem);font-variant-numeric:tabular-nums;cursor:ns-resize;outline:none;touch-action:none;user-select:none}
.tlduck-val:hover,.tlduck-val:focus-visible{background:var(--fw-s3)}
.tlduck-h{display:flex;align-items:center;justify-content:space-between;gap:8px}
.tlduck-state{color:var(--fw-t1);font-variant-numeric:tabular-nums}
.tlduck-acts{display:flex;justify-content:flex-end;gap:4px;padding:6px 8px 2px}
`

export { DUCK_CSS, DuckControl }
