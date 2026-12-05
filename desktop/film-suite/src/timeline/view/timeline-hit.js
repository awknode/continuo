// Hit testing and edit ops for hand editing on the track canvas (BUILD-SPEC §4, R-handles).
// Pure: no React, no DOM. x/y are lane-local px; view = { start (frame at x=0), ppf }.
// Edge zone per side = min(7 px, clip/3); cut zone = min(6 px, min(left, right)/3); a grab
// within min(2.5 px, cut zone) of a storyline cut rolls the cut (Alt: the whole cut zone).
// The middle third of any clip always selects it (filmcraft timeline_hit.rs:18-31,161-164).
import { formatTimecode } from "./timeline-model.js";

const EDGE_PX = 7
const CUT_PX = 6
const ROLL_PX = 2.5

const rowAt = (rows, y) => rows.rows.find(r => y >= r.y && y < r.y + r.h) || null
const nameOf = item => (item.type === 'gap' ? 'Gap' : item.label)

/**
 * What a pointer at (x, y) would grab:
 *   { kind: 'ruler' | 'markers' | 'music' | 'none' }
 *   { kind: 'cut', track, left, right, frame }          roll
 *   { kind: 'edge', track, item, edge: 'in' | 'out' }    trim (ripple on V1)
 *   { kind: 'body', track, item }                        select / slip (Ctrl) / move
 *   { kind: 'empty', track, frame }                      nothing under the pointer on a track
 */
function hitAt(model, rows, view, x, y, { alt = false } = {}) {
  const row = rowAt(rows, y)
  if (!row) return { kind: 'none' }
  if (!row.track) return { kind: row.key }
  const track = row.track, ppf = view.ppf
  const px = f => (f - view.start) * ppf
  const items = track.items
  if (track.role === 'storyline') {
    for (let i = 1; i < items.length; i += 1) {
      const left = items[i - 1], right = items[i]
      const zone = Math.min(CUT_PX, Math.min(left.duration, right.duration) * ppf / 3)
      const roll = alt ? zone : Math.min(ROLL_PX, zone)
      if (Math.abs(x - px(right.start)) <= roll) return { kind: 'cut', track, row, left, right, frame: right.start }
    }
  }
  const fx = view.start + x / ppf
  // Inclusive end, so the last frame's right edge is still the clip's tail.
  const item = items.find(it => fx >= it.start && fx < it.end) || items.find(it => fx >= it.start && fx <= it.end + 1e-9)
  if (!item) return { kind: 'empty', track, row, frame: Math.floor(fx) }
  const zone = Math.min(EDGE_PX, item.duration * ppf / 3)
  if (x - px(item.start) <= zone) return { kind: 'edge', track, row, item, edge: 'in' }
  if (px(item.end) - x <= zone) return { kind: 'edge', track, row, item, edge: 'out' }
  return { kind: 'body', track, row, item }
}

/** The record frame a drag of `hit` moves (what snapping aims at). */
function dragOrigin(hit) {
  if (hit.kind === 'cut') return hit.frame
  if (hit.kind === 'edge') return hit.edge === 'in' ? hit.item.start : hit.item.end
  return null
}

/** Clips whose edges must not be snap targets while `hit` is dragged (they move with it). */
function movingIds(model, hit) {
  if (hit.kind === 'cut') return [hit.left.id, hit.right.id]
  if (!hit.item) return []
  if (hit.track.role !== 'storyline') return [hit.item.id]
  const at = hit.track.items.indexOf(hit.item)
  return hit.track.items.slice(Math.max(0, at)).map(i => i.id)
}

/** Source frames for a slip of `recordDelta` record frames (drag right = earlier source, like Premiere). */
function slipDelta(item, recordDelta, rate) {
  const sr = item.sourceRate || rate
  return Math.round((-recordDelta * sr.num * rate.den) / (sr.den * rate.num))
}

/** The op a drag (or key nudge) of `hit` by `delta` record frames sends. */
function editOp(hit, delta, { slip = false, slide = false, rate } = {}) {
  if (slide && hit.item) return { op: 'slide', clip: hit.item.id, delta }
  if (slip && hit.item) return { op: 'slip', clip: hit.item.id, delta: slipDelta(hit.item, delta, rate) }
  if (hit.kind === 'cut') return { op: 'roll', left: hit.left.id, right: hit.right.id, delta }
  if (hit.kind === 'edge') return { op: 'trim', clip: hit.item.id, edge: hit.edge, delta }
  return null
}

const signed = n => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0')

/** The revision label of an edit, in plain words ("Trim Take 4 end −3 f"). */
function editLabel(hit, op) {
  if (!op) return ''
  if (op.op === 'slip') return `Slip ${nameOf(hit.item)} ${signed(op.delta)} f`
  if (op.op === 'slide') return `Slide ${nameOf(hit.item)} ${signed(op.delta)} f`
  if (op.op === 'roll') return `Roll cut ${nameOf(hit.left)} → ${nameOf(hit.right)} ${signed(op.delta)} f`
  if (op.op === 'trim') return `Trim ${nameOf(hit.item)} ${op.edge === 'in' ? 'start' : 'end'} ${signed(op.delta)} f`
  return op.op
}

/**
 * The drag readout: what moves, by how much, the new length; at a limit the reason.
 * `clamp` = { requested, applied } from the twin; `snap` = { name } or null.
 */
function dragReadout(hit, op, clamp, snap, model) {
  if (!op) return ''
  const applied = clamp ? clamp.applied : op.delta
  const limited = clamp && clamp.applied !== clamp.requested
  const tail = snap ? ` → ${snap.name}` : ''
  if (op.op === 'slide') return `${nameOf(hit.item)} · slide ${signed(applied)} f${limited ? ' · no more frames (handle 0 f)' : ''}`
  if (op.op === 'slip') return `${nameOf(hit.item)} · slip ${signed(applied)} f${limited ? ' · no more frames (handle 0 f)' : ''}`
  if (op.op === 'roll') {
    if (limited) return `Cut ${nameOf(hit.left)} → ${nameOf(hit.right)} · no more frames (handle 0 f)`
    return `Cut ${nameOf(hit.left)} → ${nameOf(hit.right)} · ${signed(applied)} f · ${formatTimecode(model.startTc + hit.frame + applied, model.rate)}${tail}`
  }
  const item = hit.item
  const length = item.duration + (op.edge === 'in' ? -applied : applied)
  if (limited) {
    const longer = op.edge === 'in' ? op.delta < 0 : op.delta > 0
    return longer ? `${nameOf(item)} · no more frames (handle 0 f)` : `${nameOf(item)} · ${length} f (shortest)`
  }
  return `${nameOf(item)} · ${op.edge === 'in' ? 'start' : 'end'} ${signed(applied)} f · ${length} f${tail}`
}

/** The cursor over a hit (C3: edges and cuts say they can be dragged). */
function hitCursor(hit, { ctrl = false, tool = 'select' } = {}) {
  if (!hit) return 'default'
  if (hit.kind === 'body' && hit.item.type === 'clip' && tool === 'blade') return 'crosshair'
  if (hit.kind === 'body' && hit.item.type === 'clip' && (tool === 'slip' || (tool === 'slide' && hit.track.role === 'storyline'))) return 'ew-resize'
  if (hit.kind === 'cut') return 'col-resize'
  if (hit.kind === 'edge') return 'ew-resize'
  if (hit.kind === 'body' && ctrl && hit.item.type === 'clip') return 'ew-resize'
  return 'default'
}

export { CUT_PX, EDGE_PX, ROLL_PX, dragOrigin, dragReadout, editLabel, editOp, hitAt, hitCursor, movingIds, nameOf, rowAt, signed, slipDelta }
