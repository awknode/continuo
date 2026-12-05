// Relight stage 1b: the colour of the selected light (Photoshop's Color Picker: a saturation /
// brightness field over a hue strip, HSB and hex entry; plus the colour temperature with the named
// Kelvin presets). Rows for the Relight panel; the colour goes through the same rig change as the
// agent's set_edit_light {color} / {kelvin} (relight-rig.js rigSet).
import { FwButton, FwNumber, FwSelect, FwSlider } from "../../../shared/ui/primitives/slider.js";
import { FieldRow } from "../../../shared/ui/components/workstation.js";
import { KELVIN_MAX, KELVIN_MIN, KELVIN_PRESETS, hexHsv, hexOk, hsvHex, kelvinHex } from "../../develop/relight-color.js";
import { jsx, jsxs } from "react/jsx-runtime";

// The temperature track: the blackbody colours from KELVIN_MIN to KELVIN_MAX.
const KELVIN_TRACK = `linear-gradient(90deg,${Array.from({ length: 9 }, (_, i) => { const k = KELVIN_MIN + (KELVIN_MAX - KELVIN_MIN) * i / 8; return `${kelvinHex(k)} ${(i * 12.5).toFixed(1)}%` }).join(',')})`
const HUE_TRACK = 'linear-gradient(90deg,#f00,#ff0 16.7%,#0f0 33.3%,#0ff 50%,#00f 66.7%,#f0f 83.3%,#f00)'
const PRESET_OTHER = 'other'
const DOT = 6 // half the field marker (relight-css.js .fw-light-sv-dot)

// `light`: the selected light ({ color, kelvin, tone }); `hue`: the hue kept while the colour has
// none (white, black); `apply(p)`: one rig change; `resetBtn(label, testid, moved, onClick)`; `moved`, `reset`: the colour's.
export function relightColorRows({ light, hue, setHue, apply, resetBtn, moved, reset }) {
  const [h0, s, v] = hexHsv(light.color), h = s > 0 && v > 0 ? h0 : hue
  const setHsv = (hh, ss, vv) => { setHue(hh); apply({ color: hsvHex(hh, ss, vv) }) }
  const fromField = (event, el) => {
    // The marker's centre stays DOT px inside the field, so the field's inner box maps to 0..100 %.
    const r = el.getBoundingClientRect(), x = Math.min(1, Math.max(0, (event.clientX - r.left - DOT) / Math.max(1, r.width - 2 * DOT))), y = Math.min(1, Math.max(0, (event.clientY - r.top - DOT) / Math.max(1, r.height - 2 * DOT)))
    setHsv(h, Math.round(x * 1000) / 10, Math.round((1 - y) * 1000) / 10)
  }
  const field = jsx('div', { className: 'fw-light-sv', 'data-testid': 'fw-gen-light-sv', role: 'group', 'aria-label': 'Saturation and brightness', title: 'Saturation and brightness', 'data-s': String(s), 'data-v': String(v),
    style: { background: `linear-gradient(to top,#000,transparent),linear-gradient(to right,#fff,hsl(${h} 100% 50%))` },
    onPointerDown: event => { event.currentTarget.setPointerCapture(event.pointerId); fromField(event, event.currentTarget) },
    onPointerMove: event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) fromField(event, event.currentTarget) },
    children: jsx('span', { className: 'fw-light-sv-dot', style: { left: `calc(${DOT}px + (100% - ${2 * DOT}px) * ${s / 100})`, top: `calc(${DOT}px + (100% - ${2 * DOT}px) * ${(100 - v) / 100})` } }) }, 'sv')
  const row = (label, testid, children) => jsxs('div', { className: 'fw-prow', 'data-testid': testid, children: [jsx('span', { className: 'fw-lbl', children: label }, 'l'), jsx('div', { className: 'fw-pctl', children }, 'c')] }, testid)
  const num = (label, testid, value, max, set) => jsx(FwNumber, { label, testid, steppers: false, value: Math.round(value), min: 0, max, step: 1, integer: true, onCommit: set }, testid)
  const kelvin = light.kelvin
  const presetValue = kelvin && KELVIN_PRESETS.some(p => p[1] === kelvin) ? String(kelvin) : PRESET_OTHER
  const kv = kelvin || 5500
  const tempRow = jsxs(FieldRow, { className: 'fw-devrow' + (kelvin ? ' is-changed' : ''), 'data-control': 'kelvin', children: [
    jsx('span', { className: 'fw-lbl', title: 'Temperature · double-click resets', onDoubleClick: reset, children: 'Temp' }, 'l'),
    jsx(FwNumber, { label: 'Temperature', testid: 'fw-gen-light-kelvin', steppers: false, value: kelvin || '', min: KELVIN_MIN, max: KELVIN_MAX, step: 50, integer: true, format: x => (Number.isFinite(Number(x)) && Number(x) ? `${Math.round(Number(x))} K` : '–'), onCommit: k => apply({ kelvin: k }) }, 'n'),
    resetBtn('Temperature', 'fw-gen-light-kelvin-reset', Boolean(kelvin), reset),
    jsx('div', { className: 'fw-devrow-track', onDoubleClick: reset, children: jsx(FwSlider, { label: 'Temperature slider', min: KELVIN_MIN, max: KELVIN_MAX, step: 50, value: kv, gradient: KELVIN_TRACK, onChange: k => apply({ kelvin: k }) }) }, 's')
  ] }, 'kelvin')
  return jsxs('div', { className: 'fw-light-picker', 'data-testid': 'fw-gen-light-picker', 'data-color': light.color, children: [
    row('', 'fw-gen-light-svrow', field),
    jsxs(FieldRow, { className: 'fw-devrow' + (moved ? ' is-changed' : ''), 'data-control': 'hue', children: [
      jsx('span', { className: 'fw-lbl', title: 'Hue · double-click resets', onDoubleClick: reset, children: 'Hue' }, 'l'),
      jsx(FwNumber, { label: 'Hue', testid: 'fw-gen-light-h', steppers: false, value: Math.round(h), min: 0, max: 360, step: 1, integer: true, format: x => `${Math.round(Number(x) || 0)}°`, onCommit: hh => setHsv(hh, s, v) }, 'n'),
      resetBtn('Color', 'fw-gen-light-color-reset', moved, reset),
      jsx('div', { className: 'fw-devrow-track', onDoubleClick: reset, children: jsx(FwSlider, { label: 'Hue slider', min: 0, max: 360, step: 1, value: h, gradient: HUE_TRACK, onChange: hh => setHsv(hh, s || 100, v || 100) }) }, 's')
    ] }, 'hue'),
    row('S · V', 'fw-gen-light-sv-nums', [num('Saturation', 'fw-gen-light-s', s, 100, ss => setHsv(h, ss, v)), num('Brightness', 'fw-gen-light-v', v, 100, vv => setHsv(h, s, vv))]),
    row('Hex', 'fw-gen-light-hexrow', jsx('input', { type: 'text', className: 'fw-input', 'data-testid': 'fw-gen-light-hex', 'aria-label': 'Hex', spellCheck: false, maxLength: 7, defaultValue: light.color, key: light.color,
      onKeyDown: event => { event.stopPropagation(); if (event.key === 'Enter') event.currentTarget.blur() },
      onBlur: event => { const t = event.currentTarget.value.trim(), x = t.startsWith('#') ? t : '#' + t; if (hexOk(x)) apply({ color: x.toLowerCase() }); else event.currentTarget.value = light.color } })),
    tempRow,
    row('Kelvin', 'fw-gen-light-kelvin-preset', jsx(FwSelect, { label: 'Kelvin presets', value: presetValue, options: [PRESET_OTHER, ...KELVIN_PRESETS.map(p => String(p[1]))], labels: { [PRESET_OTHER]: kelvin ? `${kelvin} K` : 'Custom', ...Object.fromEntries(KELVIN_PRESETS.map(([n, k]) => [String(k), `${n} · ${k} K`])) }, onChange: x => { if (x !== PRESET_OTHER) apply({ kelvin: Number(x) }) } }))
  ] }, 'picker')
}

// The swatch that opens and closes the picker (the Color row).
export function relightSwatch({ color, text, open, onClick, index }) {
  return jsxs(FwButton, { variant: 'ghost', className: 'fw-light-swatch', 'data-testid': 'fw-gen-light-swatch', 'aria-expanded': open, 'aria-label': `Color of light ${index}`, title: open ? 'Close the color picker' : 'Pick a color', onClick, children: [
    jsx('span', { className: 'fw-light-sw', style: { background: color } }, 'sw'), jsx('span', { className: 'fw-light-swatch-text', children: text }, 't'), jsx('span', { className: 'fw-light-swatch-more', children: open ? 'Close' : 'Pick' }, 'm')] })
}
