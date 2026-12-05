// Survey view (Lightroom Survey, N): 2 to 12 pictures in one fitted grid.
// Remove one (X, Delete), pick one (double-click, Enter, Open), step with the
// arrow keys, Esc closes. The labels name only what differs across them.
// The state lives in the module's `compare` as { survey: true, items, active }
// so everything that steps aside for Compare (the results grid, the canvas
// pan, Full view) steps aside for Survey too.
import { FimKeptBadge, fimSpecLine } from "../components/fim-model-header.js";
import { FwButton } from "../../shared/ui/primitives/slider.js";
import { useEffect, useLayoutEffect, useRef, useState } from "../../shared/util/react.js";
import { compareDiffN } from "./compare-diff.js";
import { cmpItemOf, cmpLoad, cmpReady } from "./compare-items.js";
import { cmpNat } from "./compare-view.js";
import { cn } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";

const SURVEY_MIN = 2
const SURVEY_MAX = 12
const SURVEY_GAP = 8
const SURVEY_PAD = 12

/** Columns and cell size so every cell is as large as possible for the pictures' aspect. */
function surveyLayout(n, box, ar) {
  let best = { cols: 1, rows: n, w: 0, h: 0 }
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols)
    const cw = (box.w - 2 * SURVEY_PAD - SURVEY_GAP * (cols - 1)) / cols, ch = (box.h - 2 * SURVEY_PAD - SURVEY_GAP * (rows - 1)) / rows
    const w = Math.min(cw, ch * ar)
    if (w > best.w) best = { cols, rows, w, h: w / ar }
  }
  return { cols: best.cols, rows: best.rows, w: Math.max(1, Math.floor(best.w)), h: Math.max(1, Math.floor(best.h)) }
}

function SurveyView({ sv, gridRef }) {
  // The hook's ref when given: it reads the column count from this grid (catalog rule 8: our own ref, never document).
  const ownRef = useRef(null)
  const rootRef = gridRef || ownRef
  const live = useRef(sv)
  live.current = sv
  const [box, setBox] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const node = rootRef.current
    if (!node) return undefined
    const read = () => setBox(b => (b.w === node.clientWidth && b.h === node.clientHeight ? b : { w: node.clientWidth, h: node.clientHeight }))
    read()
    if (typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(read)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    const node = rootRef.current, at = document.activeElement
    if (!node || (at && (at.tagName === 'INPUT' || at.tagName === 'TEXTAREA' || at.isContentEditable))) return
    const cell = node.querySelector('[data-testid="fsv-cell"][tabindex="0"]')
    if (cell) cell.focus({ preventScroll: true })
  }, [box.w > 0])
  // Focus follows the active picture, so the arrow keys and Delete act on what is ringed.
  useEffect(() => {
    const node = rootRef.current
    if (!node || !node.contains(document.activeElement) && document.activeElement !== document.body) return
    const cell = node.querySelector(`[data-testid="fsv-cell"][data-job="${sv.active}"]`)
    if (cell && document.activeElement !== cell) cell.focus({ preventScroll: true })
  }, [sv.active, sv.items.length])
  const { items } = sv
  const n0 = cmpNat(items[0])
  const L = box.w ? surveyLayout(items.length, box, Math.max(0.2, Math.min(5, n0.w / n0.h))) : null
  return jsx('div', { ref: rootRef, className: 'fsv', 'data-testid': 'fim-survey', 'data-n': items.length, 'data-cols': L ? L.cols : 0, role: 'grid', 'aria-label': `Survey · ${items.length} pictures`,
    style: L ? { gridTemplateColumns: `repeat(${L.cols}, ${L.w}px)`, gridAutoRows: `${L.h}px` } : undefined,
    children: L ? items.map((item, i) => {
      const on = item.key === sv.active
      const label = sv.labels[i]
      return jsxs('div', { className: cn('fsv-cell', on && 'is-active'), role: 'gridcell', tabIndex: on ? 0 : -1, 'aria-selected': on ? 'true' : 'false', 'data-testid': 'fsv-cell', 'data-job': item.key,
        'aria-label': `${i + 1} of ${items.length}${label.parts.length ? ' · ' + label.parts.join(' · ') : ''}${item.kept ? ', kept' : ''}`, title: label.title,
        // A press on a cell's button acts on that cell without re-rendering under the pointer (the icon would be replaced and the click lost).
        onPointerDown: event => { if (!(event.target.closest && event.target.closest('button'))) live.current.setActive(item.key) }, onDoubleClick: () => live.current.pick(item.key), onFocus: event => { if (!on && event.target === event.currentTarget) live.current.setActive(item.key) },
        children: [
          item.picture ? jsx('img', { src: item.picture.src, alt: item.label || `Picture ${i + 1}`, draggable: false }, 'i') : jsx('span', { className: 'fsv-wait', children: item.missing ? 'Picture unavailable' : 'Loading…' }, 'w'),
          jsx('span', { className: 'fsv-n', 'aria-hidden': 'true', children: String(i + 1) }, 'n'),
          item.kept ? jsx(FimKeptBadge, {}, 'k') : null,
          label.parts.length ? jsx('span', { className: 'fsv-label', 'data-testid': 'fsv-label', children: label.parts.join(' · ') }, 'l') : null,
          jsxs('div', { className: 'fsv-acts', role: 'group', 'aria-label': `Picture ${i + 1} actions`, children: [
            jsx(FwButton, { icon: 'fit', 'data-testid': 'fsv-open', title: 'Open (Enter)', 'aria-label': 'Open', disabled: !item.picture, disabledReason: item.picture ? '' : item.missing ? 'Open · Picture unavailable' : 'Open · The picture is loading', onClick: () => live.current.pick(item.key) }, 'o'),
            jsx(FwButton, { icon: 'x', 'data-testid': 'fsv-remove', title: 'Remove from survey (Delete)', 'aria-label': 'Remove from survey', disabled: items.length <= SURVEY_MIN, disabledReason: items.length <= SURVEY_MIN ? `Remove · A survey keeps at least ${SURVEY_MIN} pictures` : '', onClick: () => live.current.remove(item.key) }, 'x')
          ] }, 'a')
        ] }, item.key)
    }) : null })
}

export function useImageSurvey(ctx) {
  const survey = ctx.compare && ctx.compare.survey ? ctx.compare : null
  const open = Boolean(survey)
  const items = survey ? survey.items : []
  const diff = compareDiffN(items)
  const labels = items.map((item, i) => ({ parts: diff.recorded ? diff.parts[i] : [], title: `${i + 1} · ${item.named && item.label ? item.label + ' · ' : ''}${fimSpecLine(item.spec)}` }))
  const active = survey ? (items.some(item => item.key === survey.active) ? survey.active : items[0].key) : ''
  const put = (key, patch) => ctx.setCompare(cur => (cur && cur.survey ? { ...cur, items: cur.items.map(item => (item.key === key && !cmpReady(item) ? { ...item, ...patch } : item)) } : cur))
  const start = list => {
    ctx.setView('result')
    ctx.setCompare({ survey: true, items: list, active: list[0].key })
    for (const item of list) cmpLoad(ctx, item, put)
  }
  const close = () => ctx.setCompare(null)
  const setActive = key => ctx.setCompare(cur => (cur && cur.survey && cur.active !== key && cur.items.some(item => item.key === key) ? { ...cur, active: key } : cur))
  const remove = key => ctx.setCompare(cur => {
    if (!cur || !cur.survey || cur.items.length <= SURVEY_MIN) return cur
    const at = cur.items.findIndex(item => item.key === key)
    if (at < 0) return cur
    const next = cur.items.filter(item => item.key !== key)
    return { ...cur, items: next, active: cur.active === key ? next[Math.min(at, next.length - 1)].key : cur.active }
  })
  const pick = key => {
    const item = items.find(entry => entry.key === key)
    if (!item || !item.picture) return false
    if (((ctx.w && ctx.w.runJobs) || []).some(run => run.jobId === key)) ctx.setGridMode(false)
    ctx.setCompare(null)
    ctx.openVaryCell({ jobId: item.key, prompt: item.prompt || '', spec: item.spec, picture: item.picture, keptAs: item.kept ? item.label : '' })
    return true
  }
  const colsRef = useRef(1)
  const gridRef = useRef(null)
  const key = event => {
    if (!open || event.ctrlKey || event.metaKey || event.altKey) return false
    const t = event.target
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return false
    const run = fn => { event.preventDefault(); event.stopPropagation(); fn(); return true }
    const at = Math.max(0, items.findIndex(item => item.key === active))
    const node = gridRef.current
    const cols = node ? Math.max(1, Number(node.dataset.cols) || 1) : colsRef.current
    colsRef.current = cols
    const move = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }[event.key]
    if (event.key === 'Escape') return run(close)
    if (move) return run(() => setActive(items[Math.max(0, Math.min(items.length - 1, at + move))].key))
    if (event.key === 'Enter' && !(t && t.tagName === 'BUTTON')) return run(() => pick(active))
    if (event.key === 'Delete' || event.key === 'Backspace') return run(() => remove(active))
    return false
  }
  const sv = { items, labels, active, setActive, remove, pick }
  const view = open ? jsx(SurveyView, { sv, gridRef }, 'survey') : null

  // ---- agent: survey {ids} | {active} | {remove} | {pick} | {close} ----
  const stateRef = useRef(null)
  stateRef.current = { items, active }
  const bridge = {
    snapshot: () => (open ? { ids: items.map(item => item.key), active, differs: diff.recorded ? diff.fields : null, labels: labels.map((l, i) => [String(i + 1), ...l.parts].join(' · ')), loading: items.some(item => !cmpReady(item)) } : null),
    apply: async p => {
      if (p.close) { const was = open; if (was) close(); return { ok: true, applied: { open: false }, note: was ? 'closed Survey' : null } }
      if (p.ids) {
        if (!Array.isArray(p.ids) || p.ids.length < SURVEY_MIN || p.ids.length > SURVEY_MAX || new Set(p.ids).size !== p.ids.length) return { ok: false, reason: `Survey takes ${SURVEY_MIN} to ${SURVEY_MAX} different pictures.` }
        const list = p.ids.map(id => cmpItemOf(ctx, id))
        const miss = p.ids.find((id, i) => !list[i])
        if (miss) return { ok: false, reason: `No picture ${miss} here (the canvas, the take, History, Kept or Recent).` }
        start(list)
        for (let waited = 0; waited < 8000; waited += 50) {
          const s = stateRef.current
          if (s.items.length === list.length && s.items.every((item, i) => item.key === p.ids[i] && cmpReady(item))) break
          await new Promise(resolve => setTimeout(resolve, 50))
        }
        return { ok: true, applied: { ids: stateRef.current.items.map(item => item.key), active: stateRef.current.active }, note: `surveying ${list.length} pictures` }
      }
      if (!open) return { ok: false, reason: 'Survey is not open: give ids.' }
      const id = p.active || p.remove || p.pick
      if (!items.some(item => item.key === id)) return { ok: false, reason: `Picture ${id} is not in the survey.` }
      if (p.active) { setActive(id); return { ok: true, applied: { active: id }, note: null } }
      if (p.remove) {
        if (items.length <= SURVEY_MIN) return { ok: false, reason: `A survey keeps at least ${SURVEY_MIN} pictures.` }
        remove(id)
        return { ok: true, applied: { ids: items.filter(item => item.key !== id).map(item => item.key) }, note: 'removed one picture from the survey' }
      }
      if (!pick(id)) return { ok: false, reason: 'That picture is not loaded.' }
      return { ok: true, applied: { opened: id }, note: 'opened the picture' }
    }
  }
  return { open, view, key, bridge, start, close }
}

export { SURVEY_MAX, SURVEY_MIN, surveyLayout };
