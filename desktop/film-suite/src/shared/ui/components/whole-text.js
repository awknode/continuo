// Lane w39-words (shared: Cut, Script): a one-line text that never cuts a word or a value. The line shows the longest of its candidates that
// fits the measured width: whole " · " segments, whole phrases with "+N", whole words with "…"; the tooltip holds all.
import { useLayoutEffect, useRef, useState } from "../../util/react.js";
import { jsx } from "react/jsx-runtime";

/** Shorter forms of one label, longest first, each made of whole parts: a phrase list ("Trim, Blade, Swap take +2")
 *  drops phrases into its count; any other text drops whole words and ends in "…". The label itself comes first. */
export function labelForms(label, phrases = null) {
  const text = String(label || '')
  // A phrase list ends in the count of the edits it does not name: " +2 edits" (a label stored before lane w39-p2-detail: " +2").
  const m = /^(.*?)(?: \+(\d+)(?: edits?)?)?$/.exec(text)
  const parts = m[1] ? m[1].split(', ') : []
  if (parts.length > 1 && phrases && parts.every(p => phrases.has(p))) {
    const more = Number(m[2] || 0)
    const count = n => (n ? ` +${n} edit${n === 1 ? '' : 's'}` : '')
    return parts.map((_, i) => { const k = parts.length - i; const rest = more + parts.length - k; return parts.slice(0, k).join(', ') + count(rest) })
  }
  const words = text.split(' ')
  const out = [text]
  for (let k = words.length - 1; k >= 1; k -= 1) out.push(words.slice(0, k).join(' ').replace(/[,;:·–-]+$/, '') + '…')
  return out
}

/** Every form of "<head><label>: <seg> · <seg> …", longest first: whole segments first ("+N more changes" counts the rest),
 *  then the label alone, then the label's shorter forms, then the head alone. */
export function lineForms(head, label, segments = [], phrases = null) {
  const segs = segments.filter(Boolean), n = segs.length, out = []
  for (let k = n; k >= 1; k -= 1) out.push(`${head}${label}: ${segs.slice(0, k).join(' · ')}${k < n ? ` · +${n - k} more change${n - k === 1 ? '' : 's'}` : ''}`)
  for (const form of labelForms(label, phrases)) out.push(head + form)
  if (head) out.push(head.replace(/\s*·\s*$/, ''))
  return out
}

let canvas = null
const widthOf = (el, text) => {
  canvas = canvas || document.createElement('canvas')
  const g = canvas.getContext('2d'), cs = getComputedStyle(el)
  g.font = cs.font || `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
  const spacing = parseFloat(cs.letterSpacing) || 0
  return g.measureText(text).width + spacing * text.length
}

/** One line showing the longest of `forms` that fits its own width (re-measured when the width changes). */
export function WholeText({ forms, title, className = '', testid, attrs = null }) {
  const ref = useRef(null)
  const [pick, setPick] = useState(0)
  const key = forms.join('\u0001')
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return undefined
    const fit = () => {
      const room = el.clientWidth
      if (!room) return
      const i = forms.findIndex(f => widthOf(el, f) <= room - 1)
      setPick(i < 0 ? forms.length - 1 : i)
    }
    fit()
    if (typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [key])
  const shown = forms[Math.min(pick, forms.length - 1)] || ''
  return jsx('span', { ...(attrs || {}), ref, className: 'fw-whole' + (className ? ' ' + className : ''), 'data-testid': testid, 'data-whole': String(Math.min(pick, forms.length - 1)), title, children: shown })
}

// Moved from script/page/script-write.js (lane w39-rcfix2): the two-line sibling of WholeText, same never-mid-word rule.
/** A spoken line on at most two lines, shortened at a word boundary with … (never mid-word; the full line is the tooltip). */
export function TwoLines({ text, className }) {
  const ref = useRef(null)
  const [tick, setTick] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return undefined
    let w = el.clientWidth
    const ro = new ResizeObserver(() => { if (el.clientWidth !== w) { w = el.clientWidth; setTick(t => t + 1) } })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  useLayoutEffect(() => {
    const el = ref.current, node = el && el.firstChild
    if (!node || node.nodeType !== 3) return
    const full = String(text || '')
    node.data = full
    const max = 2 * parseFloat(getComputedStyle(el).lineHeight) + 1
    if (el.scrollHeight <= max) return
    const words = full.split(/\s+/)
    let lo = 1, hi = words.length - 1
    while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); node.data = words.slice(0, mid).join(' ') + '\u2026'; if (el.scrollHeight <= max) lo = mid; else hi = mid - 1 }
    node.data = words.slice(0, lo).join(' ') + '\u2026'
  }, [text, tick])
  return jsx('span', { ref, className, 'data-user-text': '1', 'data-full': text, children: String(text || '') })
}

export const WHOLE_TEXT_CSS = `
.fw-whole{display:block;min-width:0;overflow:hidden;white-space:nowrap}
`
