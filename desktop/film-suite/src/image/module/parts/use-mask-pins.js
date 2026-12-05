// Edit > Masks > pins (Lightroom Classic's mask pins): every component that is not the selected one
// shows a pin on the canvas, at its own point (radial centre, linear midpoint, first brush point) or
// at the centre of its weight (AI and range components); a click on a pin selects that mask and
// component. The selected component's pin is filled (its handles, when it has some, take over).
// Show pins is remembered. Pins hit within PIN_HIT screen px (a 24 px target).
import { useRef, useState } from "../../../shared/util/react.js";
import { storageGet, storageSet } from "../../../shared/api/storage.js";
import { maskPlane } from "../../develop/masks.js";
import { maskPinOf, maskSourceKey } from "../../develop/mask-kinds.js";
import { segReady } from "../../develop/mask-segs.js";

const PINS_KEY = 'filmSuite.image.maskPins'
export const PIN_HIT = 12
const PIN_R = 7
const PIN_PLANE = 96

export function useMaskPins({ doc, masks, sel, kAt, on, source, select }) {
  const [show, setShowState] = useState(() => storageGet(PINS_KEY, true) !== false)
  const setShow = v => { setShowState(v); storageSet(PINS_KEY, v) }
  const cache = useRef(new Map())
  // Picture px of one component's pin (cached by what it depends on).
  const pinOf = k => {
    const src = source(), key = JSON.stringify([k, k.seg ? segReady(k.seg) : 0, maskSourceKey({ components: [k] }, src), doc.w, doc.h])
    if (cache.current.has(key)) return cache.current.get(key)
    let p = maskPinOf({ components: [k] }, null, 0, 0)
    if (!p) {
      const s = Math.min(1, PIN_PLANE / Math.max(doc.w, doc.h)), pw = Math.max(1, Math.round(doc.w * s)), ph = Math.max(1, Math.round(doc.h * s))
      p = maskPinOf({ components: [k] }, maskPlane({ id: 0, on: true, invert: false, refine: 0, amount: 100, components: [{ ...k, op: 'add' }] }, pw, ph, null, src), pw, ph)
    }
    const at = p ? [p[0] * doc.w, p[1] * doc.h] : null
    if (cache.current.size > 256) cache.current.clear()
    cache.current.set(key, at)
    return at
  }
  const list = () => {
    if (!on || !show || !doc) return []
    const out = []
    for (const m of masks) m.components.forEach((k, i) => {
      const at = pinOf(k)
      if (at) out.push({ id: `pin:${m.id}:${i}`, mask: m.id, k: i, at, current: Boolean(sel && m.id === sel.id && i === kAt), mine: Boolean(sel && m.id === sel.id), off: !m.on })
    })
    return out
  }
  // The pin under (x, y) picture px, or null; the current one is not a target (it is selected).
  const hit = (x, y, scale) => {
    let best = null, bd = PIN_HIT / scale
    for (const p of list()) { if (p.current) continue; const d = Math.hypot(p.at[0] - x, p.at[1] - y); if (d <= bd) { bd = d; best = p.id } }
    return best
  }
  const pick = id => { const [, m, k] = id.split(':'); select(Number(m), Number(k)) }
  // Under the handles: dark pins with a white ring, the selected mask's grey, the current one white.
  const paint = (g, fx, fy, dpr) => {
    for (const p of list()) {
      const x = fx(p.at[0]), y = fy(p.at[1]), r = PIN_R * dpr
      g.setLineDash([]); g.beginPath(); g.arc(x, y, r + 1.5 * dpr, 0, Math.PI * 2); g.fillStyle = 'rgba(0,0,0,.55)'; g.fill()
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = p.current ? '#f4f4f6' : p.mine ? '#8a8a92' : '#2a2a2e'; g.globalAlpha = p.off ? 0.5 : 1; g.fill()
      g.lineWidth = 2 * dpr; g.strokeStyle = '#fff'; g.stroke(); g.globalAlpha = 1
    }
  }
  return { show, setShow, list, hit, pick, paint, key: () => JSON.stringify(list().map(p => [p.id, p.at.map(Math.round), p.current, p.mine, p.off])) }
}
