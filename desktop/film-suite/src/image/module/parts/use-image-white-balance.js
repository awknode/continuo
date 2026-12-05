// Edit > Adjust > Color: the WB row (As Shot · Auto · Custom), the white-balance picker and their
// agent path. The values are Temp and Tint of the Color group (one History row per change); the
// picker reads the picture under the adjustments (pixels of the Original and the shown layers).
import { FwButton, FwSelect } from "../../../shared/ui/primitives/slider.js";
import { useEffect, useRef, useState } from "../../../shared/util/react.js";
import { developSet, developValues } from "../../develop/develop-doc.js";
import { WB_PRESETS, wbAuto, wbPick, wbSpot } from "../../develop/white-balance.js";
import { jsx, jsxs } from "react/jsx-runtime";

const WB_LABEL = { as_shot: 'As Shot', auto: 'Auto', ...Object.fromEntries(WB_PRESETS.map(p => [p.id, p.label])), custom: 'Custom' }
const MISSED = 'Nothing usable there (blown out or black)'

export function useImageWhiteBalance({ doc, dev, pixels, commit, gestureRef, endBefore, mode }) {
  const color = developValues(dev, 'color')
  const [picking, setPicking] = useState(false)
  const [missed, setMissed] = useState(false)
  // Auto once per picture (it reads every few pixels of the whole picture).
  const autoRef = useRef({ src: null, v: null })
  const auto = () => { const a = autoRef.current; if (a.src !== pixels) { a.src = pixels; a.v = pixels && doc ? wbAuto(pixels, doc.w, doc.h) : null } return a.v }
  const preset = WB_PRESETS.find(p => p.temp === color.temp && p.tint === color.tint)
  const wbMode = color.temp === 0 && color.tint === 0 ? 'as_shot' : (() => { const a = auto(); return a && a.temp === color.temp && a.tint === color.tint ? 'auto' : preset ? preset.id : 'custom' })()
  useEffect(() => { if (mode !== 'adjust') { setPicking(false); setMissed(false) } }, [mode])
  useEffect(() => { setPicking(false); setMissed(false) }, [doc ? doc.key : ''])

  const put = (v, label) => {
    if (!doc || !v) return false
    const next = developSet(developSet(dev, 'color', 'temp', v.temp), 'color', 'tint', v.tint)
    const was = developValues(dev, 'color')
    if (was.temp === v.temp && was.tint === v.tint) return false
    endBefore()
    gestureRef.current.id = ''
    return commit(next, `White Balance: ${label}`, false)
  }
  const setMode = m => {
    if (m === 'as_shot') return { ok: true, changed: put({ temp: 0, tint: 0 }, 'As Shot'), temp: 0, tint: 0 }
    if (m === 'auto') { const a = auto(); return a ? { ok: true, changed: put(a, 'Auto'), temp: a.temp, tint: a.tint, clamped: a.clamped } : { ok: false, reason: 'The picture has no usable pixels for Auto' } }
    const p = WB_PRESETS.find(x => x.id === m)
    if (p) return { ok: true, changed: put(p, p.label), temp: p.temp, tint: p.tint }
    return { ok: false, reason: 'Unknown white balance' }
  }
  // `box` in picture px; a click is the spot around one pixel. The picker closes after a hit.
  const pickBox = box => {
    if (!doc || !pixels) return { ok: false, reason: 'The picture is still loading' }
    const v = wbPick(pixels, doc.w, doc.h, box)
    if (!v) { setMissed(true); return { ok: false, reason: MISSED } }
    setMissed(false); setPicking(false)
    return { ok: true, changed: put(v, 'Picked'), temp: v.temp, tint: v.tint, clamped: v.clamped }
  }
  const togglePick = on => { const next = on === undefined ? !picking : Boolean(on); if (next) endBefore(); setPicking(next && Boolean(doc)); setMissed(false); return next }
  const pickEnd = () => { if (!picking) return false; setPicking(false); setMissed(false); return true }

  // The stage sends clicks and boxes here while the picker is on (the same path as Masks > Object).
  const wbUi = picking && doc ? {
    pick: info => { pickBox(info.box || wbSpot(info.x, info.y)) },
    hit: () => null, cursor: () => '', drag: () => {}, paint: () => {},
    key: 'wb-pick'
  } : null

  const moved = color.temp !== 0 || color.tint !== 0
  const options = ['as_shot', 'auto', ...WB_PRESETS.map(p => p.id), ...(wbMode === 'custom' ? ['custom'] : [])]
  const row = doc ? jsxs('div', { className: 'fw-wbrow', 'data-testid': 'fw-dev-wb', 'data-mode': wbMode, children: [
    jsx('span', { className: 'fw-lbl', title: 'White balance · double-click resets to As Shot', onDoubleClick: () => setMode('as_shot'), children: 'WB' }, 'l'),
    jsx(FwSelect, { label: 'White balance', value: wbMode, options, labels: WB_LABEL, onChange: v => { if (v !== 'custom') setMode(v) } }, 's'),
    jsx(FwButton, { variant: 'ghost', icon: 'pipette', className: 'fw-wb-pick', 'data-testid': 'fw-dev-wb-pick', 'aria-pressed': picking, 'aria-label': 'White balance picker', title: picking ? 'White balance picker (Esc ends)' : 'White balance picker', onClick: () => togglePick() }, 'p'),
    jsx(FwButton, { variant: 'ghost', icon: 'restore', className: 'fw-devrow-reset', 'data-testid': 'fw-dev-wb-reset', 'aria-label': 'Reset white balance', title: 'Reset white balance (As Shot)', tabIndex: moved ? 0 : -1, 'aria-hidden': moved ? undefined : 'true', onClick: () => setMode('as_shot') }, 'r')
  ] }, 'wb') : null
  const pickLine = picking ? jsxs('div', { className: 'fw-mask-pickline', 'data-testid': 'fw-dev-wb-picking', children: [
    jsx('span', { className: 'fw-grow', children: missed ? MISSED : 'Picking white balance' }, 't'),
    jsx(FwButton, { variant: 'ghost', 'data-testid': 'fw-dev-wb-pick-done', onClick: () => pickEnd(), children: 'Done' }, 'd')
  ] }, 'wbpick') : null

  // The agent: { mode: as_shot|auto|daylight|cloudy|shade|flash } | { x, y, w?, h? } (0..1 of the picture) | { picking }.
  const agentSet = p => {
    if (typeof p.picking === 'boolean') return { ok: true, picking: togglePick(p.picking), changed: false }
    if (p.mode) return setMode(p.mode)
    if (!doc) return { ok: false, reason: 'No picture open in Edit' }
    const box = p.w !== undefined ? [p.x * doc.w, p.y * doc.h, Math.max(1, p.w * doc.w), Math.max(1, p.h * doc.h)] : wbSpot(Math.min(doc.w - 1, Math.floor(p.x * doc.w)), Math.min(doc.h - 1, Math.floor(p.y * doc.h)))
    const r = pickBox(box)
    if (!r.ok) setPicking(false)
    return r
  }
  const agentState = () => ({ mode: wbMode, picking })
  return { row: row ? [row, pickLine] : null, wbUi, pickEnd, toggle: () => togglePick(), agentSet, agentState }
}
