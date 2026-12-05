// Direct manipulation on the volume line of a sound clip (lane fs-duck). `ctx` as in
// timeline-gestures.js. A key drag previews through the ops twin and sends ONE verb on release
// (set_volume_key with from_frame); Alt+click adds a key on the line (set_volume_key), Alt+click or
// double-click on a key removes it (remove_volume_key). The readout bar says frame and dB.
import { addKeyOps, dbOfY, dbText, keyDbAt, keysOf, moveKeyOps, removeKeyOps, sourceFrameAtX } from "./timeline-volume-keys.js";

const START_PX = 2

function rowOf(ctx, hit) { return hit.row }

/** Alt+click on a sound clip: a key at the pointer's frame, at the line's level there (or the pointer's level). */
function addKeyAt(ctx, event, hit) {
  const { edit, local, view, model, onSelect } = ctx
  const clip = hit.item
  const { x, y } = local(event)
  const fps = model.fps
  const sf = sourceFrameAtX(clip, x, view, fps)
  const keys = keysOf(clip, fps)
  // The line's level at the frame the key lands on: adding a key never bends the line.
  const at = clip.start + (sf - clip.sourceIn) / (clip.sourceRate.num / clip.sourceRate.den) * fps
  const onLine = keys.length ? keyDbAt(keys, at) : 0
  const row = rowOf(ctx, hit)
  const db = event.shiftKey ? dbOfY(clip, y, row.y, row.h) : Math.round(onLine * 10) / 10
  onSelect({ kind: 'clip', id: clip.id })
  const plan = addKeyOps(clip, sf, db)
  void edit.commit(plan.ops, plan.label)
}

function removeKey(ctx, hit, key) {
  const plan = removeKeyOps(hit.item, key.source)
  ctx.onSelect({ kind: 'clip', id: hit.item.id })
  void ctx.edit.commit(plan.ops, plan.label)
}

/** Drag a key: left / right in source frames (inside the clip, not past a neighbour), up / down in dB. */
function startKeyDrag(ctx, event, hit, key) {
  const { edit, local, setDrag, onSelect, view, model } = ctx
  const target = event.currentTarget
  const clip = hit.item
  const row = rowOf(ctx, hit)
  const start = local(event)
  const keys = keysOf(clip, model.fps)
  const index = keys.findIndex(k => k.source === key.source)
  const lo = index > 0 ? keys[index - 1].source + 1 : 0
  const hi = index + 1 < keys.length ? keys[index + 1].source - 1 : (clip.frames === null ? Infinity : clip.frames)
  let moved = false, frame = key.source, db = key.db
  if (target.setPointerCapture) target.setPointerCapture(event.pointerId)
  onSelect({ kind: 'clip', id: clip.id })
  const move = e => {
    const p = local(e)
    if (!moved && Math.abs(p.x - start.x) < START_PX && Math.abs(p.y - start.y) < START_PX) return
    moved = true
    frame = Math.max(lo, Math.min(hi, sourceFrameAtX(clip, p.x, view, model.fps)))
    if (e.shiftKey) frame = key.source // Shift: level only
    db = dbOfY(clip, p.y, row.y, row.h)
    edit.preview(moveKeyOps(clip, key.source, frame, db).ops)
    setDrag({ key: { clip: clip.id, source: frame }, text: `${clip.label} · key ${frame} f · ${dbText(db)}` })
  }
  const detach = () => { target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up); target.removeEventListener('pointercancel', cancel) }
  const up = () => {
    detach(); setDrag(null)
    if (!moved || (frame === key.source && db === key.db)) { edit.clearPreview(); return }
    const plan = moveKeyOps(clip, key.source, frame, db)
    void edit.commit(plan.ops, plan.label)
  }
  const cancel = () => { detach(); setDrag(null); edit.clearPreview() }
  target.addEventListener('pointermove', move); target.addEventListener('pointerup', up); target.addEventListener('pointercancel', cancel)
}

export { addKeyAt, removeKey, startKeyDrag }
