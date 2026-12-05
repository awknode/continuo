// The strip under the Script page (board E21 panel 1 + note 3), moved out of script-write.js by lane p12-scr (the module
// stays under 800 lines). Pure view: rows, shots and Media items in; onJump / onMove out.
import { primaryPicture } from "../../planning/shot-plan-store.js";
import { useLayoutEffect, useRef, useState } from "../../shared/util/react.js";
import { cn } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";
import { FilmSuiteThumb } from "../../media/feed/normalize-media-item.js";
import { placeActLabels } from "./script-strip-acts.js";

function eighthsText(n) {
  if (typeof n !== 'number' || n <= 0) return ''
  const whole = Math.floor(n / 8), rest = n % 8
  return [whole ? String(whole) : '', rest ? `${rest}/8` : ''].filter(Boolean).join(' ')
}
/** The place of a heading for the strip: without INT./EXT. and without the time after the last " - ". */
function placeOf(heading) {
  return String(heading || '').replace(/^(?:INT\.?\/EXT|EXT\.?\/INT|I\/E|INT|EXT|EST)\.?\s+/i, '').replace(/\s+-\s+[^-]*$/, '').trim()
}
/** The picture of a shot: Media pictures tagged shot:<id>, the kept one first, then the newest. */
function shotPicture(items, shotId) {
  const tag = 'shot:' + shotId
  const mine = items.filter(item => item.kind === 'image' && !item.rejected && (item.tags || []).includes(tag))
  mine.sort((a, b) => (Number(b.kept) - Number(a.kept)) || ((b.finishedAt || 0) - (a.finishedAt || 0)))
  return mine[0] || null
}

// --- the strip under the page (board E21 panel 1 + note 3) -------------------------------------------
// The strip is the screenplay order: one cell per scene (never twice), its width from the scene's page
// eighths (STRIP_PX_PER_EIGHTH, at least one control height), the act titles above their first scene. A cell
// shows the scene's picture (its first shot that has one) or a plain frame, and the scene number. Click puts
// the caret into that scene; Shift+click selects a range, Ctrl+click adds or removes one (Hermes look A); dragging a
// selected cell moves every selected scene together in the text (one move, one undo step, p12-scr SCR-003). Aside
// scenes are not in the order, so not in the strip; no scenes, no strip.
// SCR-061: the whole script at once. The widths by eighths are scaled to the strip's own width (a cell at least
// STRIP_MIN_CELL wide, the rest proportional), so every scene is visible without scrolling; only when even the minimum
// cells do not fit (narrow panes) does the strip scroll, the current cell kept in view.
const STRIP_MIN_CELL = 24, STRIP_GAP = 4, STRIP_ACT_GAP = 12, STRIP_PAD = 24
/** Cell widths {id: px} for scenes [{id, eighths}] in groups (sizes) inside `room` px: proportional to the eighths,
 *  none below STRIP_MIN_CELL (those fixed at the minimum and the rest re-scaled). */
function stripWidths(groups, room) {
  const cells = groups.flat()
  const gaps = groups.reduce((n, g) => n + Math.max(0, g.length - 1) * STRIP_GAP, 0) + Math.max(0, groups.filter(g => g.length).length - 1) * STRIP_ACT_GAP
  const free = Math.max(0, room - gaps)
  const fixed = new Set()
  let scale = 0
  for (let round = 0; round <= cells.length; round++) {
    const flex = cells.filter(c => !fixed.has(c.id))
    const eighths = flex.reduce((n, c) => n + Math.max(1, c.eighths || 0), 0)
    scale = eighths ? (free - fixed.size * STRIP_MIN_CELL) / eighths : 0
    const under = flex.filter(c => Math.max(1, c.eighths || 0) * scale < STRIP_MIN_CELL)
    if (!under.length) break
    for (const c of under) fixed.add(c.id)
  }
  const out = {}
  for (const c of cells) out[c.id] = fixed.has(c.id) ? STRIP_MIN_CELL : Math.max(STRIP_MIN_CELL, Math.floor(Math.max(1, c.eighths || 0) * scale * 100) / 100)
  return out
}
function SceneStrip({ rows, shots, items, ownerScope, onJump, onMove, current, plan = null }) {
  const stripRef = useRef(null)
  const [room, setRoom] = useState(0)
  const [picked, setPicked] = useState([])
  const [drop, setDrop] = useState(null)
  const anchor = useRef(null), dragging = useRef(null)
  useLayoutEffect(() => {
    const strip = stripRef.current
    if (!strip || typeof ResizeObserver === 'undefined') return undefined
    const measure = () => setRoom(strip.clientWidth - STRIP_PAD)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(strip)
    return () => ro.disconnect()
  }, [Boolean(rows.length)])
  // The current scene's cell stays in view (the strip scrolls sideways only; the page never moves).
  useLayoutEffect(() => {
    const strip = stripRef.current
    const cell = strip && current ? strip.querySelector(`[data-scene="${current}"]`) : null
    if (!cell) return
    const s = strip.getBoundingClientRect(), c = cell.getBoundingClientRect()
    if (c.left < s.left) strip.scrollLeft -= s.left - c.left + 12
    else if (c.right > s.right) strip.scrollLeft += c.right - s.right + 12
  }, [current, room])
  // Act labels (decision 17, SCR-070): a label writes its full name and may run over the gap into the next act's
  // spare room (that act's label moves right); only when two names collide does the shorter one end in an ellipsis
  // (the full name stays the tooltip). Measured after every layout; no state, so no render loop.
  useLayoutEffect(() => { const strip = stripRef.current; if (strip) placeActLabels(strip) })
  const scenes = rows.filter(r => r.kind === 'scene' && !r.omitted)
  if (!scenes.length) return null
  const groups = []
  let group = { id: 'start', title: '', cells: [] }
  for (const row of rows) {
    if (row.kind === 'break') { if (group.cells.length || group.title) groups.push(group); group = { id: row.id, title: row.title, cells: [] }; continue }
    if (row.kind === 'scene' && !row.omitted) group.cells.push(row)
  }
  groups.push(group)
  const widths = stripWidths(groups.map(g => g.cells), room)
  const orderIds = scenes.map(r => r.id)
  const sel = picked.filter(id => orderIds.includes(id))
  const pick = (event, id) => {
    if (event.shiftKey && anchor.current && orderIds.includes(anchor.current)) {
      const [i, j] = [orderIds.indexOf(anchor.current), orderIds.indexOf(id)].sort((x, y) => x - y)
      setPicked(orderIds.slice(i, j + 1)); return
    }
    anchor.current = id
    if (event.ctrlKey || event.metaKey) { setPicked(sel.includes(id) ? sel.filter(x => x !== id) : [...sel, id]); return }
    setPicked([id]); onJump(id)
  }
  const sideOf = (event, id) => { const r = event.currentTarget.getBoundingClientRect(); return { id, side: event.clientX < r.left + r.width / 2 ? 'before' : 'after' } }
  const pictureOf = sid => { for (const shot of shots) if (shot.scene === sid) { const pic = primaryPicture(plan, items, shot.id, shotPicture); if (pic) return pic } return null }
  const cell = row => {
    const pic = pictureOf(row.id)
    const width = widths[row.id] || STRIP_MIN_CELL
    const on = current === row.id
    // Number + shortened place (decision 13); without a picture the frame is a filled neutral tile (decision 13 revised, SCR-067).
    const picked = sel.includes(row.id), target = drop && drop.id === row.id ? drop.side : null
    return jsxs('button', { type: 'button', role: 'listitem', className: cn('fss2-strip-cell fw-b', on && 'is-on', picked && 'is-sel', !pic && 'is-empty', target && 'is-drop is-drop-' + target), style: { width: width + 'px' }, 'data-testid': 'script-strip-cell', 'data-scene': row.id, 'data-eighths': row.eighths || 0, 'data-picture': pic ? pic.id : undefined, 'aria-current': on ? 'true' : undefined, 'data-selected': picked ? 'true' : undefined,
      title: `${row.number ? row.number + ' · ' : ''}${row.heading || 'Scene'}${row.eighths ? ' · ' + eighthsText(row.eighths) : ''}`, onClick: event => pick(event, row.id), draggable: Boolean(onMove),
      onDragStart: event => { const moving = sel.includes(row.id) ? orderIds.filter(id => sel.includes(id)) : [row.id]; if (!sel.includes(row.id)) setPicked([row.id]); dragging.current = moving; event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', moving.join(' ')) },
      onDragOver: event => { const moving = dragging.current; if (!moving || moving.includes(row.id)) return; event.preventDefault(); const d = sideOf(event, row.id); setDrop(o => (o && o.id === d.id && o.side === d.side ? o : d)) },
      onDragLeave: () => setDrop(d => (d && d.id === row.id ? null : d)),
      onDrop: event => { event.preventDefault(); const moving = dragging.current, d = sideOf(event, row.id); dragging.current = null; setDrop(null); if (moving && !moving.includes(row.id)) onMove(moving, { [d.side]: row.id }) },
      onDragEnd: () => { dragging.current = null; setDrop(null) }, children: [
        jsx('span', { className: 'fss2-strip-frame', children: pic ? jsx(FilmSuiteThumb, { ownerScope, item: pic, className: 'fss2-shot-img' }) : null }, 'f'),
        jsxs('span', { className: 'fss2-strip-label', children: [jsx('span', { className: 'fss2-strip-num', children: row.number }, 'n'), ' ', jsx('span', { className: 'fss2-strip-place', 'data-user-text': '1', children: placeOf(row.heading) }, 'p')] }, 'l')
      ] }, row.id)
  }
  return jsx('div', { ref: stripRef, className: 'fss2-strip', 'data-testid': 'script-strip', role: 'list', 'aria-label': 'Scenes in screenplay order', children: groups.filter(g => g.cells.length).map(g =>
    jsxs('div', { className: 'fss2-strip-act', 'data-testid': 'script-strip-act', children: [
      jsx('span', { className: 'fss2-strip-actl', 'data-user-text': '1', title: g.title || undefined, children: g.title || '\u00a0' }, 'l'),
      jsx('div', { className: 'fss2-strip-row', children: g.cells.map(cell) }, 'r')
    ] }, g.id)) })
}

export { SceneStrip, eighthsText, placeOf, shotPicture };
