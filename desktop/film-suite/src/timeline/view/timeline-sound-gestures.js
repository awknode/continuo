// Direct manipulation on a sound clip (lane fs-a3): drag the gain line up / down (0.5 dB per px,
// Shift 0.1 dB, 0.1 dB steps), drag a fade handle left / right (whole frames, clamped like set_fades).
// Each drag previews through the ops twin and sends ONE verb on release (set_gain / set_fades);
// the readout bar says the value while dragging. `ctx` as in timeline-gestures.js.
import { dragFade, dragGain, fadeOps, gainOps, gainText } from "./timeline-sound.js";

const START_PX = 2

function startGain(ctx, event, hit) {
  const { edit, local, setDrag, onSelect } = ctx
  const target = event.currentTarget
  const clip = hit.item
  const y0 = local(event).y
  let moved = false, value = clip.gainDb
  if (target.setPointerCapture) target.setPointerCapture(event.pointerId)
  onSelect({ kind: 'clip', id: clip.id })
  const move = e => {
    const dy = local(e).y - y0
    if (!moved && Math.abs(dy) < START_PX) return
    moved = true
    value = dragGain(clip.gainDb, dy, e.shiftKey)
    edit.preview(gainOps(clip, value).ops)
    setDrag({ gain: clip.id, text: `${clip.label} · gain ${gainText(value)}` })
  }
  const detach = () => { target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up); target.removeEventListener('pointercancel', cancel) }
  const up = () => {
    detach(); setDrag(null)
    if (!moved || value === clip.gainDb) { edit.clearPreview(); return }
    const plan = gainOps(clip, value)
    void edit.commit(plan.ops, plan.label)
  }
  const cancel = () => { detach(); setDrag(null); edit.clearPreview() }
  target.addEventListener('pointermove', move); target.addEventListener('pointerup', up); target.addEventListener('pointercancel', cancel)
}

function startFade(ctx, event, hit, edge) {
  const { edit, local, setDrag, onSelect, view } = ctx
  const target = event.currentTarget
  const clip = hit.item
  const ppf = view.ppf
  const x0 = local(event).x
  let moved = false, fades = null
  if (target.setPointerCapture) target.setPointerCapture(event.pointerId)
  onSelect({ kind: 'clip', id: clip.id })
  const move = e => {
    const dx = local(e).x - x0
    if (!moved && Math.abs(dx) < START_PX) return
    moved = true
    fades = dragFade(clip, edge, dx, ppf)
    edit.preview(fadeOps(clip, fades).ops)
    const n = edge === 'in' ? fades.fade_in_frames : fades.fade_out_frames
    setDrag({ text: `${clip.label} · fade ${edge === 'in' ? 'in' : 'out'} ${n} f` })
  }
  const detach = () => { target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up); target.removeEventListener('pointercancel', cancel) }
  const up = () => {
    detach(); setDrag(null)
    const same = !fades || (edge === 'in' ? fades.fade_in_frames === clip.fadeIn : fades.fade_out_frames === clip.fadeOut)
    if (!moved || same) { edit.clearPreview(); return }
    const plan = fadeOps(clip, fades)
    void edit.commit(plan.ops, plan.label)
  }
  const cancel = () => { detach(); setDrag(null); edit.clearPreview() }
  target.addEventListener('pointermove', move); target.addEventListener('pointerup', up); target.addEventListener('pointercancel', cancel)
}

export { startFade, startGain }
