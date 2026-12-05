// T2c gestures on the track canvas (BUILD-SPEC §6): move a clip body (V1: reorder at the insert
// line; V2: in time, snapped), Shift+click adds to the selection, Ctrl+click toggles, a drag
// from an empty lane draws a marquee, right click opens the clip menu, a take dragged from Media
// drops in. Each gesture previews with the ops twin and sends one apply on release (R-commit).
// `ctx` = { model, rows, view, music, playhead, selection, onSelect, edit, local, setDrag, lanes }.
import { formatTimecode } from "./timeline-model.js";
import { hitAt, rowAt } from "./timeline-hit.js";
import { snapFrame, snapTargets } from "./timeline-snap.js";
import { CUT_DRAG, readTakeDrag, TAKE_DRAG } from "./timeline-menu.js";
import { FOOTAGE_DRAG } from "./timeline-add.js";
import { readSongDrag, SONG_DRAG } from "./timeline-song.js";

const MOVE_START_PX = 6

const selIds = s => (!s ? [] : s.kind === 'clips' ? s.ids : s.kind === 'clip' || s.kind === 'edge' ? [s.id] : [])

/** Shift+click adds a clip, Ctrl+click toggles it (Premiere / Resolve). */
function toggleSelect(ctx, hit, { ctrl }) {
  const ids = selIds(ctx.selection), has = ids.includes(hit.item.id)
  const next = ctrl && has ? ids.filter(i => i !== hit.item.id) : has ? ids : [...ids, hit.item.id]
  ctx.onSelect(next.length ? { kind: 'clips', ids: next } : null)
}

/** Body drag = move. A release without a drag selects (`click`). */
function startMove(ctx, event, hit, click) {
  const { model, edit, local, setDrag } = ctx
  const target = event.currentTarget
  const x0 = local(event).x, y0 = local(event).y, frozen = { start: ctx.view.start, ppf: ctx.view.ppf }
  const current = selIds(ctx.selection)
  const ids = current.includes(hit.item.id) ? current.filter(id => hit.track.items.some(i => i.id === id)) : [hit.item.id]
  const storyline = hit.track.role === 'storyline'
  const targets = !storyline && edit.snapOn ? snapTargets(model, { music: ctx.music, playhead: ctx.playhead, skip: ids }) : []
  const what = ids.length > 1 ? `${ids.length} clips` : hit.item.label
  let moved = false, last = null
  if (target.setPointerCapture) target.setPointerCapture(event.pointerId)
  const move = e => {
    const dx = local(e).x - x0
    // A sound clip may move straight up / down onto another sound track (to_track): vertical travel starts the drag too.
    const dy = hit.track.role === 'sound' ? local(e).y - y0 : 0
    if (!moved && Math.abs(dx) < MOVE_START_PX && Math.abs(dy) < MOVE_START_PX) return
    moved = true
    if (storyline) {
      const f = frozen.start + local(e).x / frozen.ppf
      const rest = hit.track.items.filter(i => !ids.includes(i.id))
      // The insert point: before the first remaining item whose middle lies right of the pointer.
      let to = rest.length
      for (let k = 0; k < rest.length; k += 1) if (f < rest[k].start + rest[k].duration / 2) { to = k; break }
      const order = hit.track.items.map(i => i.id)
      const next = order.filter(id => !ids.includes(id)); next.splice(to, 0, ...ids)
      const at = rest.slice(0, to).reduce((n, i) => n + i.duration, 0)
      last = next.join() === order.join() ? null : { op: { op: 'move', clips: ids, to_index: to }, at }
      if (last) edit.preview([last.op]); else edit.clearPreview()
      setDrag({ insert: last ? rest.slice(0, to).reduce((n, i) => n + i.duration, 0) : null, text: last ? `Move ${what} to ${formatTimecode(model.startTc + at, model.rate)}` : '' })
      return
    }
    // A sound clip dragged onto another sound row moves there too (move with to_track).
    const over = hit.track.role === 'sound' ? rowAt(ctx.rows, local(e).y) : null
    const toTrack = over && over.sound && over.track !== hit.track && !over.track.locked ? over.track.id : null
    if (hit.item.link) { last = null; edit.clearPreview(); setDrag({ text: `${hit.item.label} is linked: it moves with its picture` }); return }
    const raw = Math.round(dx / frozen.ppf)
    const s = e.altKey ? { frame: hit.item.start + raw, target: null } : snapFrame(hit.item.start + raw, targets, { ppf: frozen.ppf, clipFrames: hit.item.duration * 3, kind: 'move' })
    const delta = Math.max(-hit.item.start, s.frame - hit.item.start)
    const op = delta || toTrack ? { op: 'move', clips: ids, ...(delta ? { delta } : {}), ...(toTrack ? { to_track: toTrack } : {}) } : null
    const out = op ? edit.preview([op]) : null
    const blocked = Boolean(out && out.error)
    last = op && !blocked ? { op } : null
    if (!last) edit.clearPreview()
    setDrag({ snap: s.target && !blocked ? s.frame : null, text: op ? `${what} · ${delta > 0 ? '+' : delta < 0 ? '−' : ''}${Math.abs(delta)} f${toTrack ? ' → ' + toTrack : ''}${blocked ? ' · would overlap' : s.target ? ' → ' + s.target.name : ''}` : '' })
  }
  const detach = () => { target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up); target.removeEventListener('pointercancel', cancel) }
  const up = () => {
    detach(); setDrag(null)
    if (!moved) { click(); return }
    if (!last) { edit.clearPreview(); return }
    const d = last.op.delta || 0
    const label = storyline ? `Move ${what} to ${formatTimecode(model.startTc + last.at, model.rate)}` : `Move ${what}${d ? ` ${d > 0 ? '+' : '−'}${Math.abs(d)} f` : ''}${last.op.to_track ? ' to ' + last.op.to_track : ''}`
    void edit.commit([last.op], label)
  }
  const cancel = () => { detach(); setDrag(null); edit.clearPreview() }
  target.addEventListener('pointermove', move); target.addEventListener('pointerup', up); target.addEventListener('pointercancel', cancel)
}

/** Marquee from an empty spot of a track: every clip the box touches is selected. */
function startMarquee(ctx, event, start) {
  const { local, setDrag, rows } = ctx
  const target = event.currentTarget
  if (target.setPointerCapture) target.setPointerCapture(event.pointerId)
  let box = null
  const move = e => {
    const p = local(e)
    box = { x: Math.min(start.x, p.x), y: Math.min(start.y, p.y), w: Math.abs(p.x - start.x), h: Math.abs(p.y - start.y) }
    if (box.w + box.h >= MOVE_START_PX) setDrag({ box })
  }
  const up = () => {
    target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up); target.removeEventListener('pointercancel', up)
    setDrag(null)
    if (!box || box.w + box.h < MOVE_START_PX) { ctx.onSelect(null); return }
    const a = ctx.view.start + box.x / ctx.view.ppf, b = ctx.view.start + (box.x + box.w) / ctx.view.ppf
    const ids = []
    for (const r of rows.rows) if (r.track && r.y < box.y + box.h && r.y + r.h > box.y) for (const i of r.track.items) if (i.type === 'clip' && i.start < b && i.end > a) ids.push(i.id)
    ctx.onSelect(ids.length ? { kind: 'clips', ids } : null)
  }
  target.addEventListener('pointermove', move); target.addEventListener('pointerup', up); target.addEventListener('pointercancel', up)
}

/** Right click on a clip: select it (unless it is in the selection) and open the clip menu. */
function contextMenu(ctx, event) {
  const { model, edit, local } = ctx
  if (!model || !edit || !edit.onMenu) return
  const { x, y } = local(event)
  const hit = hitAt(model, ctx.rows, ctx.view, x, y)
  if (!hit.item || hit.item.type !== 'clip') return
  event.preventDefault()
  const current = selIds(ctx.selection)
  const ids = current.includes(hit.item.id) ? current : [hit.item.id]
  if (!current.includes(hit.item.id)) ctx.onSelect({ kind: 'clip', id: hit.item.id })
  edit.onMenu({ x: event.clientX, y: event.clientY, clip: hit.item, track: hit.track, ids })
}

/** Drag-and-drop of a take from Media (application/x-fs-take). */
function dropTarget(ctx, event) {
  const { x, y } = ctx.local(event)
  const row = rowAt(ctx.rows, y)
  if (!row || !row.track || row.track.locked) return null
  const frame = Math.max(0, Math.round(ctx.view.start + x / ctx.view.ppf))
  const snapTo = row.sound ? frame : row.track.role === 'storyline' ? [0, ...row.track.items.map(i => i.end)].reduce((b, p) => (Math.abs(p - frame) < Math.abs(b - frame) ? p : b), 0) : frame
  return { track: row.track, row, frame, snapTo }
}
// The song from Music ("Use in cut" dragged): onto the music lane at the pointer frame.
function songTarget(ctx, event) {
  const { x, y } = ctx.local(event)
  const row = rowAt(ctx.rows, y)
  if (!row || (row.key !== 'music' && !row.musicLane)) return null // w11-cut M-99: the song's music track is the Music lane
  return { row, frame: Math.max(0, Math.round(ctx.view.start + x / ctx.view.ppf)) }
}
function dragOver(ctx, event) {
  const types = [...(event.dataTransfer.types || [])]
  if (ctx.edit && ctx.edit.onSongDrop && types.includes(SONG_DRAG)) {
    const at = songTarget(ctx, event)
    if (!at) return
    event.preventDefault(); event.dataTransfer.dropEffect = 'copy'
    const text = `Song at ${formatTimecode(ctx.model.startTc + at.frame, ctx.model.rate)}`
    ctx.setDrag(d => (d && d.drop && d.drop.frame === at.frame && d.drop.y === at.row.y ? d : { drop: { y: at.row.y, h: at.row.h, frame: at.frame }, text }))
    return
  }
  if (!ctx.edit || !ctx.edit.onDrop || !(types.includes(TAKE_DRAG) || types.includes(FOOTAGE_DRAG) || types.includes(CUT_DRAG))) return
  const at = dropTarget(ctx, event)
  if (!at || (types.includes(CUT_DRAG) && at.row.sound)) return // w23-bins: a cut nests on a picture track
  event.preventDefault(); event.dataTransfer.dropEffect = 'copy'
  const text = `Drop: ${at.track.role === 'storyline' ? 'insert' : at.row.sound ? 'sound on ' + at.track.id : 'place'} at ${formatTimecode(ctx.model.startTc + at.snapTo, ctx.model.rate)}`
  ctx.setDrag(d => (d && d.drop && d.drop.frame === at.snapTo && d.drop.y === at.row.y ? d : { drop: { y: at.row.y, h: at.row.h, frame: at.snapTo }, text }))
}
function drop(ctx, event) {
  const song = readSongDrag(event.dataTransfer)
  if (song) {
    const at = songTarget(ctx, event)
    ctx.setDrag(null)
    if (!at || !ctx.edit || !ctx.edit.onSongDrop) return
    event.preventDefault()
    ctx.edit.onSongDrop(song, at.frame)
    return
  }
  const take = readTakeDrag(event.dataTransfer)
  const at = dropTarget(ctx, event)
  ctx.setDrag(null)
  if (!take || !at || !ctx.edit || !ctx.edit.onDrop || (take.kind === 'cut' && at.row.sound)) return
  event.preventDefault()
  ctx.edit.onDrop(take, at)
}

export { contextMenu, drop, dragOver, selIds, startMarquee, startMove, toggleSelect }
