// Image Box (board E19, Etappe 8): the Box tool of the Edit rail. Boxes drawn on the picture (number
// over the corner, the selected one with handles), the option bar (intent Add · Change · Move · Keep ·
// Remove where the capabilities offer it, Find…, show/hide), and the Box inspector: model, prompt with
// box references (chip "1 tower" = <tower>), the Final prompt fold from /image/box/prompt, the box
// list, the collapsed sections and Apply × N. Apply runs the generative edit with operation "box"; the
// result is a layer like Fill or Remove. The agent's set_edit_boxes / find_edit_boxes / run_edit_boxes
// call the same handlers (agentApi).
import { rest } from "../../shared/api/runtime.js";
import { FW_ICONS, FwIcon } from "../../shared/ui/icons.js";
import { FwButton, FwNumber, FwSection, FwSeg, FwSelect } from "../../shared/ui/primitives/slider.js";
import { EmptySurface } from "../../shared/ui/components/workstation.js";
import { useEffect, useRef, useState } from "../../shared/util/react.js";
import { geomApply } from "../develop/geometry.js";
import { cropStageToSrc } from "../module/parts/crop-stage.js";
import { BOX_DESC_MAX, BOX_INTENTS, BOX_INTENT_LABEL, BOX_INTENT_TITLE, BOX_MAX, boxClamp, boxDefaultFamily, boxFamilies, boxFamilyWhy, boxFindBody, boxIntentsOffered, boxNew, boxPatch, boxPromptBody, boxRefs, boxRunWhy, boxSummary, boxWire } from "./box-model.js";
import { cn } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";
import { modChord } from "../../shared/util/constants.js";

// The rail icon (24 px grid, 1.5 px stroke like the set): a box with corner handles.
if (!FW_ICONS.box) FW_ICONS.box = '<rect x="5" y="6" width="14" height="12" rx="0.5"/><path d="M3 4h4v4H3zM17 4h4v4h-4zM3 16h4v4H3zM17 16h4v4h-4z" stroke-width="1.2"/>'

// One row of the BFL element list, readable (Copy copies the exact text the model receives).
const gridText = g => (Array.isArray(g) ? g.join(',') : '–')
const rowText = r => `${r.id}  ${r.from ? 'from picture' : 'new'}  src ${gridText(r.src_bbox)}  →  ${gridText(r.tgt_bbox)}${r.desc ? `  “${r.desc}”` : ''}`
const BLEND_DEFAULT = { colorMatch: true }
const CONTEXT_DEFAULT = 1.2
const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
const MIN_PX = 4
const FIND_ROUNDS = 6

export function useImageBox(ctx) {
  const [boxes, setBoxesState] = useState([])
  const [selected, setSelected] = useState('')
  const [nextIntent, setNextIntent] = useState('remove')
  const [prompt, setPrompt] = useState('')
  const [families, setFamilies] = useState([])
  const [modelPick, setModelPick] = useState('')
  const [variants, setVariants] = useState(1)
  const [seed, setSeed] = useState(0)
  // IMG-073 (artist's rule A-3192): the prompt enhancer is a manual checkbox only, never on by default.
  const [enhance, setEnhance] = useState(false)
  const [colorMatch, setColorMatch] = useState(BLEND_DEFAULT.colorMatch)
  const [context, setContext] = useState(CONTEXT_DEFAULT)
  // Limit (E19, w4-image): 'off' = the boxes' own area; 'selection' = the current selection is a hard mask.
  const [limit, setLimitState] = useState('off')
  // The agent's set_edit_boxes {limit} and run_edit_boxes may land in one tick: Apply reads the ref, not the render.
  const limitRef = useRef('off'); limitRef.current = limit
  const setLimit = v => { limitRef.current = v; setLimitState(v) }
  const [open, setOpen] = useState({})
  const [filesOpen, setFilesOpen] = useState(false)
  const [refsOpen, setRefsOpen] = useState(false)
  const [shown, setShown] = useState(true)
  const [finalOpen, setFinalOpen] = useState(false)
  const [final, setFinal] = useState(null) // { state: 'loading' } | { state: 'done', text, rows, model, mask? } | { state: 'failed', text }
  const [findQ, setFindQ] = useState('')
  const [find, setFind] = useState(null) // { state, query, text? }
  const dragRef = useRef(null)
  const [, setTick] = useState(0)
  const promptRef = useRef(null)
  const markRef = useRef(null)
  const boxesRef = useRef(boxes)
  boxesRef.current = boxes
  const docKey = ctx.selDoc ? ctx.selDoc.key : ''
  const size = ctx.selDoc ? { w: ctx.selDoc.w, h: ctx.selDoc.h } : { w: 0, h: 0 }
  const on = Boolean(ctx.editOn && ctx.tool === 'box' && ctx.selDoc)
  // A new picture starts with no boxes (the boxes are picture px of the picture they were drawn on).
  useEffect(() => { setBoxesState([]); setSelected(''); setFinal(null); setFind(null) }, [docKey])
  // What takes boxes: read when the Box tool opens on a picture (a cheap GET; the gen lane changes it).
  useEffect(() => {
    if (!on) return undefined
    let live = true
    rest('/image/edit/capabilities', { timeoutMs: 20_000 }).then(c => { if (live && c) setFamilies(boxFamilies(c)) }).catch(() => {})
    return () => { live = false }
  }, [on, docKey])
  const offered = boxIntentsOffered(families)
  const intentWhy = id => `${BOX_INTENT_LABEL[id]}: not available for ${families.map(f => f.label).join(' or ') || 'these models'}`
  const intentNow = offered.includes(nextIntent) ? nextIntent : (offered[offered.length - 1] || 'remove')
  const defaultFam = boxDefaultFamily(families, boxes)
  const family = families.find(f => f.id === modelPick) || defaultFam
  const familyChanged = Boolean(modelPick && defaultFam && modelPick !== defaultFam.id)
  const selPct = ctx.selDoc && ctx.selArea ? Math.round(ctx.selArea / (ctx.selDoc.w * ctx.selDoc.h) * 1000) / 10 : 0
  const limitWhyOf = l => (l === 'selection' && !selPct ? 'No area selected' : '')
  const limitWhy = limitWhyOf(limit)
  const baseWhy = !ctx.selDoc ? 'No picture open' : !ctx.stageId || !ctx.ownerScope ? 'Box edits need a picture from this project' : ctx.genBusy ? 'An edit is running' : boxRunWhy(boxes, family)
  const runWhy = baseWhy || limitWhy
  const sel = boxes.find(b => b.id === selected) || null
  const setBoxes = next => { setBoxesState(next); boxesRef.current = next; setFinal(f => (f && f.state !== 'loading' ? null : f)) }

  // ---- canvas geometry: picture px <-> overlay px (the turned / framed crop view too) ----
  const geo = ctx.geo
  const toScr = (x, y) => { if (ctx.cropView) { const [u, v] = geomApply(ctx.cropView.m, x, y); return [geo.left + u * geo.scale, geo.top + v * geo.scale] } return [geo.left + x * geo.scale, geo.top + y * geo.scale] }
  const rectScr = r => { const [l, t] = toScr(r[0], r[1]), [rr, bb] = toScr(r[0] + r[2], r[1] + r[3]); return { left: Math.min(l, rr), top: Math.min(t, bb), width: Math.abs(rr - l), height: Math.abs(bb - t) } }
  const toSrc = (event, el) => { const r = el.getBoundingClientRect(); return cropStageToSrc(ctx.cropView, geo, event.clientX - r.left, event.clientY - r.top) }

  const select = id => { setSelected(id); const b = boxesRef.current.find(x => x.id === id); if (b) setNextIntent(b.intent) }
  const addBox = (rect, intent = intentNow, desc = '') => {
    if (!ctx.selDoc || boxesRef.current.length >= BOX_MAX) return null
    const b = boxNew(boxesRef.current, rect, intent, size, desc)
    setBoxes([...boxesRef.current, b]); setSelected(b.id)
    return b
  }
  const removeBox = id => {
    const list = boxesRef.current, b = list.find(x => x.id === id)
    if (!b) return false
    setBoxes(list.filter(x => x.id !== id))
    if (prompt.includes(`<${id}>`)) setPrompt(prompt.split(`<${id}>`).join(b.desc || id))
    if (selected === id) setSelected('')
    return true
  }
  const patchBox = (id, patch) => {
    const list = boxesRef.current, before = list.find(x => x.id === id)
    const next = boxPatch(list, id, patch, size, prompt)
    const after = next.find((x, i) => list[i] && list[i].id === id) || null
    const moved = before && after && after.id !== before.id
    setBoxes(next)
    if (moved) { if (selected === id) setSelected(after.id) }
    return after
  }
  const setIntent = id => { setNextIntent(id); if (sel) patchBox(sel.id, { intent: id }) }

  // ---- pointer: draw a new box, move / resize the selected one (its Move target too) ----
  const hitBox = (x, y) => { const list = boxesRef.current; for (let i = list.length - 1; i >= 0; i--) { const b = list[i]; for (const [k, r] of [['t', b.target_bbox], ['s', b.bbox]]) if (r && x >= r[0] && y >= r[1] && x <= r[0] + r[2] && y <= r[1] + r[3]) return { id: b.id, part: k } } return null }
  const onDown = event => {
    if (event.button !== 0 || (ctx.spaceRef && ctx.spaceRef.current)) return
    const el = event.currentTarget
    const handle = event.target && event.target.dataset ? event.target.dataset.handle : ''
    const [x, y] = toSrc(event, el)
    event.preventDefault(); event.stopPropagation()
    el.setPointerCapture && el.setPointerCapture(event.pointerId)
    if (handle) { const id = event.target.dataset.box, part = event.target.dataset.part || 's'; const b = boxesRef.current.find(q => q.id === id); dragRef.current = { kind: 'size', id, part, handle, at: [x, y], r0: (part === 't' ? b.target_bbox : b.bbox).slice() }; return }
    const hit = hitBox(x, y)
    if (hit) { select(hit.id); const b = boxesRef.current.find(q => q.id === hit.id); dragRef.current = { kind: 'move', id: hit.id, part: hit.part, at: [x, y], r0: (hit.part === 't' ? b.target_bbox : b.bbox).slice() }; return }
    dragRef.current = { kind: 'new', at: [x, y], now: [x, y] }
    setSelected('')
    setTick(t => t + 1)
  }
  const resized = (r0, handle, dx, dy) => {
    let [x, y, w, h] = r0
    if (handle.includes('w')) { x += dx; w -= dx }
    if (handle.includes('e')) w += dx
    if (handle.includes('n')) { y += dy; h -= dy }
    if (handle.includes('s')) h += dy
    return [x, y, w, h]
  }
  const onMove = event => {
    const d = dragRef.current
    if (!d) return
    const [x, y] = toSrc(event, event.currentTarget)
    if (d.kind === 'new') { d.now = [x, y]; setTick(t => t + 1); return }
    const dx = x - d.at[0], dy = y - d.at[1]
    const r = d.kind === 'move' ? [Math.max(0, Math.min(size.w - d.r0[2], d.r0[0] + dx)), Math.max(0, Math.min(size.h - d.r0[3], d.r0[1] + dy)), d.r0[2], d.r0[3]] : resized(d.r0, d.handle, dx, dy)
    patchBox(d.id, d.part === 't' ? { target_bbox: boxClamp(r, size) } : { bbox: boxClamp(r, size) })
  }
  const onUp = event => {
    const d = dragRef.current
    dragRef.current = null
    if (!d) return
    if (d.kind === 'new') {
      const [x0, y0] = d.at, [x1, y1] = d.now
      if (Math.abs(x1 - x0) >= MIN_PX && Math.abs(y1 - y0) >= MIN_PX) addBox([Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0)])
      setTick(t => t + 1)
    }
    if (event && event.currentTarget && event.currentTarget.releasePointerCapture) { try { event.currentTarget.releasePointerCapture(event.pointerId) } catch { /* released */ } }
  }

  // ---- Find… (local detector): boxes for a text query ----
  const runFind = async query => {
    const q = String(query || '').trim()
    if (!q) return { ok: false, reason: 'No search text' }
    if (!ctx.ownerScope || !ctx.stageId) return { ok: false, reason: 'Find needs a picture from this project' }
    if (find && find.state === 'running') return { ok: false, reason: 'Find is running' }
    setFind({ state: 'running', query: q })
    try {
      let s = null
      for (let round = 0; round < FIND_ROUNDS; round++) {
        s = await rest('/image/box/find', { method: 'POST', body: boxFindBody(ctx.ownerScope, ctx.stageId, q), timeoutMs: 30_000 })
        if (!s || s.state !== 'running') break
      }
      if (!s || s.error) throw new Error((s && s.error && s.error.message) || 'Find did not answer')
      if (s.state === 'failed') throw new Error((s.error && s.error.message) || 'Find failed')
      if (s.state !== 'done') throw new Error('Find did not finish in time')
      const found = Array.isArray(s.boxes) ? s.boxes : []
      if (!found.length) { setFind({ state: 'empty', query: q, text: `Nothing found for “${q}”` }); return { ok: true, added: 0 } }
      let list = boxesRef.current
      const added = []
      for (const f of found) {
        if (list.length >= BOX_MAX || !Array.isArray(f.bbox)) break
        const b = boxNew(list, f.bbox, intentNow, size, String(f.label || q))
        list = [...list, b]; added.push(b.id)
      }
      setBoxes(list)
      if (added.length) setSelected(added[0])
      setFind({ state: 'done', query: q, text: `${added.length} found` })
      return { ok: true, added: added.length, ids: added }
    } catch (error) {
      const text = String((error && error.message) || error).replace(/^\d+:\s*/, '').slice(0, 200)
      setFind({ state: 'failed', query: q, text })
      return { ok: false, reason: text }
    }
  }

  // ---- Final prompt: what the edit would send (nothing runs) ----
  const loadFinal = async () => {
    if (!boxes.length || !ctx.selDoc) { setFinal({ state: 'failed', text: 'No box drawn' }); return null }
    setFinal({ state: 'loading' })
    try {
      const s = await rest('/image/box/prompt', { method: 'POST', body: boxPromptBody(size, prompt, boxes, family), timeoutMs: 30_000 })
      if (!s || s.error) throw new Error((s && s.error && s.error.message) || 'No answer')
      const rows = Array.isArray(s.rows) ? s.rows : null
      const listText = rows ? JSON.stringify(rows) : ''
      const full = typeof s.final_prompt === 'string' ? s.final_prompt : String(s.instruction || s.prompt || '')
      const text = rows && full.endsWith(listText) ? full.slice(0, full.length - listText.length).trim() : full
      const out = { state: 'done', text, full, rows, model: family ? family.label : '', mask: s.mask || null, operation: s.operation || 'box' }
      setFinal(out)
      return out
    } catch (error) {
      const text = String((error && error.message) || error).replace(/^\d+:\s*/, '').slice(0, 200)
      setFinal({ state: 'failed', text })
      return null
    }
  }
  useEffect(() => { if (finalOpen && on && (!final || final.state === 'failed') && boxes.length) void loadFinal() }, [finalOpen, on, final, boxes.length])

  // ---- Apply: the generative edit with the boxes ----
  const apply = (req = {}) => {
    const why = baseWhy || limitWhyOf(limitRef.current)
    if (why) return { ok: false, reason: why }
    if (!ctx.runBox) return { ok: false, reason: 'No picture open in Edit' }
    const opts = { boxes: boxesRef.current.map(boxWire), prompt, model: family ? family.id : '', variants: Number.isInteger(req.variants) ? req.variants : variants, seed: Number.isInteger(req.seed) ? req.seed : seed, colorMatch }
    void ctx.runBox({ ...opts, enhance, context, limit: limitRef.current === 'selection', ...(req.bridgeActionId ? { bridgeActionId: req.bridgeActionId } : {}) }) // w45-s9
    return { ok: true }
  }

  // ---- prompt references: chips over the text (the text holds <id>) ----
  const insertRef = id => {
    const area = promptRef.current, token = `<${id}>`
    const at = area && document.activeElement === area ? area.selectionStart : prompt.length
    const end = area && document.activeElement === area ? area.selectionEnd : prompt.length
    const pre = prompt.slice(0, at), post = prompt.slice(end)
    const pad = pre && !/\s$/.test(pre) ? ' ' : ''
    const next = pre + pad + token + (/^\s/.test(post) ? '' : ' ') + post
    setPrompt(next.slice(0, 2000))
    requestAnimationFrame(() => { const a = promptRef.current; if (a) { a.focus(); const c = (pre + pad + token).length + 1; a.setSelectionRange(c, c) } })
  }
  const refs = boxRefs(prompt, boxes)
  const markChildren = () => {
    const parts = []
    let at = 0
    refs.forEach((r, k) => {
      parts.push(prompt.slice(at, r.s))
      const b = boxes[r.n - 1]
      parts.push(jsxs('span', { className: cn('fw-box-chip', b && b.id === selected && 'is-sel'), 'data-testid': 'fw-box-chip', 'data-box': r.id, children: [
        jsx('span', { className: 'fw-box-chip-slot', children: prompt.slice(r.s, r.e) }, 's'),
        jsxs('span', { className: 'fw-box-chip-t', 'aria-hidden': 'true', children: [jsx('b', { children: String(r.n) }, 'n'), ' ', r.id] }, 't')
      ] }, 'c' + k))
      at = r.e
    })
    parts.push(prompt.slice(at))
    parts.push('\n')
    return parts
  }
  useEffect(() => {
    const area = promptRef.current
    if (!area) return
    area.style.height = 'auto'
    area.style.height = Math.max(64, Math.min(area.scrollHeight + 2, 360)) + 'px'
  }, [prompt, on])

  // ---- keys (Edit, Box tool): Delete removes the selected box, Esc deselects, Ctrl+Enter applies ----
  const key = event => {
    if (!on) return false
    const k = event.key, mod = event.ctrlKey || event.metaKey
    if (mod && k === 'Enter') { event.preventDefault(); apply(); return true }
    if (mod || event.altKey) return false
    if ((k === 'Delete' || k === 'Backspace') && sel) { event.preventDefault(); removeBox(sel.id); return true }
    if (k === 'Escape' && sel) { event.preventDefault(); setSelected(''); return true }
    return false
  }

  // ---- the canvas overlay ----
  const d = dragRef.current
  const drawing = d && d.kind === 'new' ? rectScr([Math.min(d.at[0], d.now[0]), Math.min(d.at[1], d.now[1]), Math.abs(d.now[0] - d.at[0]), Math.abs(d.now[1] - d.at[1])]) : null
  const boxEl = (b, i, part) => {
    const r = rectScr(part === 't' ? b.target_bbox : b.bbox), isSel = b.id === selected
    return jsxs('div', { className: cn('fw-box', isSel && 'is-sel', part === 't' && 'is-target', `is-${b.intent}`), 'data-testid': part === 't' ? 'fw-box-target' : 'fw-box', 'data-box': b.id, 'data-n': String(i + 1), 'data-intent': b.intent, 'data-bbox': (part === 't' ? b.target_bbox : b.bbox).join(','), style: { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' }, children: [
      jsx('span', { className: 'fw-box-n', 'data-testid': 'fw-box-n', children: part === 't' ? `${i + 1}→` : String(i + 1) }, 'n'),
      ...(isSel ? HANDLES.map(h => jsx('span', { className: `fw-box-h is-${h}`, 'data-handle': h, 'data-box': b.id, 'data-part': part }, 'h-' + h)) : [])
    ] }, b.id + part)
  }
  const overlay = on ? jsxs('div', { className: cn('fw-box-layer', !shown && 'is-hidden'), 'data-testid': 'fw-box-layer', onPointerDown: onDown, onPointerMove: onMove, onPointerUp: onUp, onPointerCancel: () => { dragRef.current = null; setTick(t => t + 1) }, children: [
    ...(shown ? boxes.flatMap((b, i) => [boxEl(b, i, 's'), b.intent === 'move' && b.target_bbox ? boxEl(b, i, 't') : null]) : []),
    drawing ? jsx('div', { className: 'fw-box is-drawing', 'data-testid': 'fw-box-drawing', style: { left: drawing.left + 'px', top: drawing.top + 'px', width: drawing.width + 'px', height: drawing.height + 'px' } }, 'drawing') : null
  ] }, 'box-layer') : null

  // ---- the option bar ----
  const bar = on ? [
    jsx('span', { className: 'fw-lbl fw-topt-title', children: 'Box' }, 'h'),
    // w10-image item 3 (E19, principle 4b): every intent is in the bar; one no box model answers is disabled and says why.
    jsx(FwSeg, { label: 'Box intent', testid: 'fw-box-intent', options: BOX_INTENTS.map(id => offered.includes(id) || !families.length ? { id, label: BOX_INTENT_LABEL[id], title: BOX_INTENT_TITLE[id], attrs: { 'data-intent': id } } : { id, label: BOX_INTENT_LABEL[id], disabled: true, wrapTitle: intentWhy(id), attrs: { 'data-intent': id } }), value: sel ? sel.intent : intentNow, onChange: id => { if (offered.includes(id)) setIntent(id) } }, 'intent'),
    jsx('input', { type: 'text', className: 'fw-input fw-box-find', 'data-testid': 'fw-box-find', 'aria-label': 'Find boxes', placeholder: 'Find…', value: findQ, maxLength: 120, disabled: Boolean(find && find.state === 'running'), title: 'Find: place boxes with the detector (Enter)', onChange: e => setFindQ(e.target.value), onKeyDown: e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); void runFind(findQ) } else if (e.key === 'Escape') e.currentTarget.blur() } }, 'find'),
    // w23-img (IMG-010): a labelled Find… action next to the words (the field alone read as no control at all)
    jsx(FwButton, { variant: 'ghost', 'data-testid': 'fw-box-find-run', disabled: Boolean(find && find.state === 'running') || !findQ.trim(), title: !findQ.trim() ? 'Type what to find' : find && find.state === 'running' ? 'Find is running' : 'Find: one box per hit of the local detector (Enter)', onClick: () => void runFind(findQ), children: 'Find…' }, 'find-run'),
    find ? jsx('span', { className: cn('fw-faint fw-box-findnote', find.state === 'failed' && 'is-err'), 'data-testid': 'fw-box-find-note', 'data-state': find.state, role: find.state === 'failed' ? 'alert' : 'status', title: find.text || undefined, children: find.state === 'running' ? `Finding “${find.query}”…` : find.text }, 'fn') : null,
    jsx(FwButton, { variant: 'ghost', icon: shown ? 'eye' : 'eye-off', className: 'fw-box-show', 'data-testid': 'fw-box-show', 'aria-pressed': shown, 'aria-label': shown ? 'Hide boxes' : 'Show boxes', title: shown ? 'Hide boxes' : 'Show boxes', onClick: () => setShown(!shown), children: 'Boxes' }, 'show')
  ] : null

  // ---- the inspector ----
  const secOpen = id => Boolean(open[id])
  const fold = id => () => setOpen(o => ({ ...o, [id]: !o[id] }))
  const resetBtn = (changed, label, onReset, testid) => changed ? jsx(FwButton, { variant: 'ghost', icon: 'restore', className: 'fw-dev-sec-reset', 'data-testid': testid, 'aria-label': `Reset ${label}`, title: `Reset ${label}`, onClick: onReset }) : null
  const row = (label, control, testid) => jsxs('div', { className: 'fw-prow', 'data-testid': testid, children: [jsx('span', { className: 'fw-lbl', children: label }, 'l'), jsx('div', { className: 'fw-pctl', children: control }, 'c')] }, testid)
  const check = (label, value, set, testid, title) => jsxs('label', { className: 'fw-check', title, children: [jsx('input', { type: 'checkbox', checked: Boolean(value), 'data-testid': testid, onChange: e => set(e.target.checked) }, 'i'), jsx('span', { children: label }, 't')] }, testid)
  const modelWhy = family && boxes.length ? boxFamilyWhy(family, boxes) : ''
  const finalEl = finalOpen ? jsxs('div', { className: 'fw-box-final', 'data-testid': 'fw-box-final', 'data-state': final ? final.state : 'idle', children: [
    jsxs('div', { className: 'fw-box-final-h', children: [
      jsx('span', { className: 'fw-lbl', title: final && final.model ? `Final prompt · ${final.model}` : undefined, children: final && final.model ? `Final prompt · ${final.model}` : 'Final prompt' }, 't'),
      jsx(FwButton, { variant: 'ghost', 'data-testid': 'fw-box-final-copy', disabled: !(final && final.state === 'done'), title: 'Copy the final prompt', onClick: () => { if (final && final.full && navigator.clipboard) void navigator.clipboard.writeText(final.full).catch(() => {}) }, children: 'Copy' }, 'c')
    ] }, 'h'),
    !final || final.state === 'loading' ? jsx('p', { className: 'fw-faint', children: 'Reading…' }, 'l')
      : final.state === 'failed' ? jsx('p', { className: 'fw-faint is-err', role: 'alert', 'data-testid': 'fw-box-final-error', children: final.text }, 'e')
      : [jsx('p', { className: 'fw-box-final-t select-text', 'data-testid': 'fw-box-final-text', children: final.text }, 't'),
        final.rows ? jsx('pre', { className: 'fw-box-final-rows select-text', 'data-testid': 'fw-box-final-rows', title: 'Boxes as the model reads them: top, left, bottom, right on 0-1000 of the edited area', children: final.rows.map(rowText).join('\n') }, 'r')
          : final.mask ? jsx('pre', { className: 'fw-box-final-rows select-text', 'data-testid': 'fw-box-final-rows', children: `${final.operation} · mask ${JSON.stringify(final.mask.bbox)} · ${final.mask.coverage_pct} %` }, 'r') : null]
  ] }, 'final') : null
  const promptSec = jsxs(FwSection, { id: 'box-prompt', testid: 'fw-box-prompt', title: 'Prompt', fixed: true, action: jsx(FwButton, { variant: 'ghost', icon: 'refs', 'data-testid': 'fw-box-final-toggle', 'aria-pressed': finalOpen, 'aria-label': 'Final prompt', title: 'Final prompt: what the model receives', disabled: !boxes.length, onClick: () => { setFinal(null); setFinalOpen(!finalOpen) } }), children: [
    jsxs('div', { className: 'fw-box-composer', children: [
      jsx('div', { ref: markRef, className: 'fw-box-mark', 'aria-hidden': 'true', children: markChildren() }, 'mark'),
      jsx('textarea', { ref: promptRef, className: 'fw-box-ta', rows: 3, value: prompt, 'aria-label': 'Box prompt', 'data-testid': 'fw-box-prompt-text', spellCheck: false, placeholder: 'Describe the edit; insert a box with its number', maxLength: 2000,
        onScroll: e => { if (markRef.current) markRef.current.scrollTop = e.currentTarget.scrollTop },
        onChange: e => { setPrompt(e.target.value); setFinal(f => (f && f.state !== 'loading' ? null : f)) },
        onKeyDown: e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); apply() } e.stopPropagation() } }, 'ta')
    ] }, 'comp'),
    finalEl
  ] }, 'box-prompt')
  const list = jsxs(FwSection, { id: 'box-list', testid: 'fw-box-list', title: 'Boxes', fixed: true, meta: family && !family.native ? 'as masks' : boxes.length ? String(boxes.length) : null, metaTestid: 'fw-box-count', action: jsx(FwButton, { variant: 'ghost', icon: 'plus', 'data-testid': 'fw-box-add', 'aria-label': 'Add a box', title: 'Add a box in the middle (or drag on the picture)', disabled: !ctx.selDoc || boxes.length >= BOX_MAX, onClick: () => addBox([size.w / 4, size.h / 4, size.w / 2, size.h / 2]) }), children: [
    boxes.length ? jsx('div', { className: 'fw-box-rows', role: 'list', children: boxes.map((b, i) => jsxs('div', { className: cn('fw-box-row', b.id === selected && 'is-sel'), role: 'listitem', 'data-testid': 'fw-box-row', 'data-box': b.id, onPointerDown: () => select(b.id), children: [
      jsx('button', { type: 'button', className: 'fw-box-num', draggable: true, 'data-testid': 'fw-box-num', 'aria-label': `Insert box ${i + 1} into the prompt`, title: `Insert <${b.id}> into the prompt (or drag it there)`, onDragStart: e => { e.dataTransfer.setData('text/plain', `<${b.id}>`); e.dataTransfer.effectAllowed = 'copy' }, onClick: () => insertRef(b.id), children: String(i + 1) }, 'n'),
      jsx('div', { className: 'fw-box-intentsel', children: jsx('select', { className: 'fw-select', 'aria-label': `Box ${i + 1} intent`, value: b.intent, onChange: e => { select(b.id); patchBox(b.id, { intent: e.target.value }) }, children: BOX_INTENTS.map(x => { const off = !offered.includes(x) && x !== b.intent && families.length > 0; return jsx('option', { value: x, disabled: off, title: off ? intentWhy(x) : undefined, children: BOX_INTENT_LABEL[x] }, x) }) }) }, 'i'),
      jsx(FwButton, { variant: 'ghost', icon: 'x', className: 'fw-box-del', 'data-testid': 'fw-box-delete', 'aria-label': `Delete box ${i + 1}`, title: 'Delete (Del)', onClick: () => removeBox(b.id) }, 'd'),
      jsx('textarea', { className: 'fw-box-desc', rows: 2, 'data-testid': 'fw-box-desc', 'aria-label': `Box ${i + 1} description`, placeholder: b.intent === 'add' || b.intent === 'change' ? 'What goes there' : 'What is in the box', maxLength: BOX_DESC_MAX, value: b.desc, onChange: e => patchBox(b.id, { desc: e.target.value }), onKeyDown: e => e.stopPropagation() }, 'desc')
    ] }, b.id)) }, 'rows') : jsx('p', { className: 'fw-faint', 'data-testid': 'fw-box-none', children: 'No boxes' }, 'none'),
    modelWhy ? jsx('p', { className: 'fw-faint is-err', role: 'status', 'data-testid': 'fw-box-why', children: modelWhy }, 'why') : null
  ] }, 'box-list')
  // w10-image item 2 (E19 callout 5): the model row heads the inspector, as in Create: name, Local, Model files.
  const modelHead = jsxs('div', { className: 'fw-op-model', 'data-testid': 'fw-op-model', children: [
    jsxs('div', { className: 'fw-op-model-top', children: [
      jsx('div', { className: 'fw-op-model-sel', children: families.length ? jsx(FwSelect, { label: 'Box model', value: family ? family.id : '', options: families.map(f => f.id), labels: Object.fromEntries(families.map(f => [f.id, f.label])), onChange: setModelPick }) : jsx('span', { className: 'fw-faint', 'data-testid': 'fw-box-model-none', children: 'No edit model takes boxes' }) }, 's'),
      jsx('span', { className: 'fw-faint fw-op-model-local', children: 'Local' }, 'l'),
      jsx(FwButton, { icon: 'layers', 'data-testid': 'fw-op-model-files', 'aria-expanded': filesOpen, 'aria-label': 'Model files', title: 'Model files', disabled: !family, onClick: () => setFilesOpen(!filesOpen) }, 'f')
    ] }, 'top'),
    filesOpen && family ? jsx('dl', { className: 'fw-meta select-text fw-op-model-files', 'data-testid': 'fw-op-model-filelist', children: [['Target', family.target || '–'], ['Boxes', family.native ? 'read by the model' : 'as masks']].flatMap(([k, v]) => [jsx('dt', { children: k }, k + 't'), jsx('dd', { title: v, children: v }, k + 'd')]) }, 'files') : null
  ] }, 'box-model')
  // References: the same section Create uses; a box model that takes none says so in its summary.
  const refsMax = 0
  const refsSec = jsx(FwSection, { id: 'refs', testid: 'fw-refs', title: 'References', icon: 'refs', summary: refsMax ? `0 of ${refsMax}` : 'None', open: refsOpen, onToggle: () => setRefsOpen(!refsOpen), children: jsx(EmptySurface, { skin: 'hint', className: 'fw-faint', 'data-testid': 'fw-refs-empty', title: family ? `${family.label} takes no references in a box edit` : undefined, children: 'No references' }) }, 'box-refs')
  const gen = jsxs(FwSection, { id: 'box-gen', testid: 'fw-box-sec-generation', title: 'Generation', summary: `${family ? family.label : 'Model'} · seed ${seed}`, open: secOpen('gen'), onToggle: fold('gen'), action: resetBtn(seed !== 0 || familyChanged, 'Generation', () => { setSeed(0); setModelPick('') }, 'fw-box-reset-generation'), children: [
    row('Seed', jsx(FwNumber, { label: 'Seed', testid: 'fw-box-seed', value: seed, min: 0, max: 2 ** 31 - 1, integer: true, onCommit: v => setSeed(Math.max(0, Math.round(v))) }), 'fw-box-seed-row')
  ] }, 'box-gen')
  const enh = jsx(FwSection, { id: 'box-enh', testid: 'fw-box-sec-enhance', title: 'Enhance', summary: enhance ? 'Enhance prompt' : 'Off', open: secOpen('enh'), onToggle: fold('enh'), action: resetBtn(enhance, 'Enhance', () => setEnhance(false), 'fw-box-reset-enhance'), children: check('Enhance prompt', enhance, setEnhance, 'fw-box-enhance', 'Enhance prompt: a local model rewrites your prompt before the run (slower)') }, 'box-enh')
  const blend = jsx(FwSection, { id: 'box-blend', testid: 'fw-box-sec-blend', title: 'Blend', summary: colorMatch ? 'Colour match' : 'Colours as made', open: secOpen('blend'), onToggle: fold('blend'), action: resetBtn(colorMatch !== BLEND_DEFAULT.colorMatch, 'Blend', () => setColorMatch(BLEND_DEFAULT.colorMatch), 'fw-box-reset-blend'), children: check('Colour match', colorMatch, setColorMatch, 'fw-box-colormatch', 'Match the colours of the edited area to the picture') }, 'box-blend')
  // Limit (E19 "Limit = optional mask as a hard limit"): boxes are hints, the Limit is a border. Use selection sends
  // the selection as the mask of the box edit; nothing outside it changes (backend: routes/image/box_1.py).
  const limitSummary = limit === 'selection' ? (selPct ? `Selection · ${selPct} %` : 'Selection · none') : 'Whole picture'
  const limit_ = jsxs(FwSection, { id: 'box-limit', testid: 'fw-box-sec-limit', title: 'Limit', summary: limitSummary, open: secOpen('limit'), onToggle: fold('limit'), action: resetBtn(limit !== 'off', 'Limit', () => setLimit('off'), 'fw-box-reset-limit'), children: [
    row('Limit', jsx(FwSeg, { label: 'Limit', fill: true, testid: 'fw-box-limit', value: limit, onChange: setLimit, options: [
      { id: 'off', label: 'Off', title: 'Off: the edit changes the area around the boxes' },
      { id: 'selection', label: 'Use selection', title: 'Use selection: nothing outside the selection changes' }] }), 'fw-box-limit-row'),
    limitWhy ? jsx('p', { className: 'fw-faint is-err', role: 'status', 'data-testid': 'fw-box-limit-why', children: limitWhy }, 'w') : null
  ] }, 'box-limit')
  const detail = jsx(FwSection, { id: 'box-detail', testid: 'fw-box-sec-detail', title: 'Detail', summary: `Context ${context.toFixed(1)}×`, open: secOpen('detail'), onToggle: fold('detail'), action: resetBtn(context !== CONTEXT_DEFAULT, 'Detail', () => setContext(CONTEXT_DEFAULT), 'fw-box-reset-detail'), children: row('Context', jsx(FwNumber, { label: 'Context around the boxes', testid: 'fw-box-context', value: context, min: 1, max: 4, step: 0.1, onCommit: v => setContext(Math.max(1, Math.min(4, Math.round(v * 10) / 10))) }), 'fw-box-context-row') }, 'box-detail')
  const panel = on ? [modelHead, promptSec, list, refsSec, gen, enh, blend, limit_, detail, ctx.genStatus || null] : null
  const variantsMax = family ? family.variantsMax : 4
  const foot = on ? [
    jsx('span', { className: 'fw-grow' }, 'g'),
    jsx('span', { className: 'fw-faint fw-box-local', 'data-testid': 'fw-box-local', children: 'Local' }, 'loc'),
    jsx(FwButton, { variant: 'primary', large: true, 'data-testid': 'fw-box-apply', disabled: Boolean(runWhy), title: runWhy || `Apply (${modChord('Enter')})`, onClick: () => apply(), children: 'Apply' }, 'run'),
    jsx('div', { className: 'fw-box-n-sel', title: 'Variants', children: jsx(FwSelect, { label: 'Variants', value: String(Math.min(variants, variantsMax)), options: Array.from({ length: variantsMax }, (_, i) => String(i + 1)), labels: Object.fromEntries(Array.from({ length: variantsMax }, (_, i) => [String(i + 1), `× ${i + 1}`])), onChange: v => setVariants(Number(v)) }) }, 'n')
  ] : null

  // ---- the agent's face: the same handlers ----
  const agentState = () => ({
    on, boxes: boxes.map((b, i) => ({ n: i + 1, ...boxWire(b) })), selected: selected || null, intent: sel ? sel.intent : intentNow, intents: offered,
    prompt: prompt.slice(0, 2000), model: family ? family.id : null, models: families.map(f => ({ id: f.id, label: f.label, native: f.native, move: f.move })),
    variants, seed, color_match: colorMatch, limit, run_why: runWhy || null, ...(find ? { find: { state: find.state, query: find.query } } : {})
  })
  const agentSet = p => {
    if (!ctx.selDoc) return { ok: false, reason: 'No picture open in Edit' }
    if (ctx.tool !== 'box' && ctx.pickTool) ctx.pickTool('box')
    if (Array.isArray(p.boxes)) {
      let list = []
      for (const raw of p.boxes) {
        if (list.length >= BOX_MAX) break
        const intent = BOX_INTENTS.includes(raw.intent) ? raw.intent : intentNow
        if (!offered.includes(intent) && families.length) return { ok: false, reason: `${BOX_INTENT_LABEL[intent]} is not offered for any box model` }
        const b = boxNew(list, raw.bbox, intent, size, raw.desc || '')
        if (typeof raw.id === 'string' && /^[A-Za-z_][A-Za-z0-9_]{0,31}$/.test(raw.id) && !list.some(x => x.id === raw.id)) b.id = raw.id
        if (intent === 'move' && Array.isArray(raw.target_bbox)) b.target_bbox = boxClamp(raw.target_bbox, size)
        list = [...list, b]
      }
      setBoxes(list); setSelected(list.length ? list[list.length - 1].id : '')
    }
    if (typeof p.prompt === 'string') setPrompt(p.prompt.slice(0, 2000))
    if (typeof p.model === 'string') { if (!families.some(f => f.id === p.model)) return { ok: false, reason: `${p.model} does not take boxes` }; setModelPick(p.model) }
    if (typeof p.color_match === 'boolean') setColorMatch(p.color_match)
    if (p.limit === 'off' || p.limit === 'selection') setLimit(p.limit)
    if (Number.isInteger(p.variants)) setVariants(Math.max(1, Math.min(variantsMax, p.variants)))
    if (Number.isInteger(p.seed)) setSeed(p.seed)
    return { ok: true, boxes: Array.isArray(p.boxes) ? Math.min(p.boxes.length, BOX_MAX) : boxes.length }
  }
  const agentApi = { state: agentState, set: agentSet, find: q => runFind(q), run: req => apply(req || {}) }
  return { on, overlay, bar, panel, foot, key, agentApi, boxes, families }
}
