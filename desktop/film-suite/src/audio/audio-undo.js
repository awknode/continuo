// Audio page, Edit: Undo / Redo in the header (lane w10-audio, board E15 header). One stack for what the Edit page
// does on the song (IN-OUT, markers, Beat here): each entry carries the inverse it runs, so Undo is the same function
// the page uses to make the change, not a second store. Every step also lands in the page's History (you).
// Ctrl+Z / Ctrl+Shift+Z (Ctrl+Y) while the Edit page is on screen and no field has focus.
import { atom, useValue } from "@hermes/plugin-sdk";
import { UNDO_REDO_CSS, UndoRedoPair } from "../shared/ui/components/undo-redo.js";
import { jsx } from "react/jsx-runtime";

const UNDO_MAX = 60
const $audioUndo = atom({ past: [], future: [] })
let busy = false

/** Record one done change: { label, undo: () => Promise|any, redo: () => Promise|any }. Clears the redo side. */
function pushAudioUndo(entry) {
  if (!entry || typeof entry.undo !== 'function' || typeof entry.redo !== 'function') return
  const { past } = $audioUndo.get()
  $audioUndo.set({ past: [...past, { label: String(entry.label || 'Change'), undo: entry.undo, redo: entry.redo, at: Date.now(), key: entry.key || '' }].slice(-UNDO_MAX), future: [] })
}

/** Merge into the newest entry when it has the same key and is younger than `ms` (one drag = one step). */
function mergeAudioUndo(key, ms, makeEntry) {
  const { past, future } = $audioUndo.get()
  const top = past[past.length - 1]
  if (top && top.key === key && Date.now() - top.at < ms) {
    const next = makeEntry(top)
    $audioUndo.set({ past: [...past.slice(0, -1), { ...top, ...next, at: Date.now(), key }], future })
    return true
  }
  pushAudioUndo({ ...makeEntry(null), key })
  return false
}

async function step(direction, log) {
  if (busy) return { ok: false, reason: 'audio_undo_busy' }
  const { past, future } = $audioUndo.get()
  const from = direction === 'undo' ? past : future
  const entry = from[from.length - 1]
  if (!entry) return { ok: false, reason: direction === 'undo' ? 'audio_nothing_to_undo' : 'audio_nothing_to_redo' }
  busy = true
  try {
    const out = await (direction === 'undo' ? entry.undo() : entry.redo())
    if (out && out.ok === false) return { ok: false, reason: out.reason || 'audio_undo_failed' }
    const rest = from.slice(0, -1)
    $audioUndo.set(direction === 'undo' ? { past: rest, future: [...future, entry] } : { past: [...past, entry], future: rest })
    if (typeof log === 'function') log(`${direction === 'undo' ? 'Undo' : 'Redo'} · ${entry.label}`)
    return { ok: true, label: entry.label }
  } finally { busy = false }
}
const undoAudio = log => step('undo', log)
const redoAudio = log => step('redo', log)
const clearAudioUndo = () => $audioUndo.set({ past: [], future: [] })

/** Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y -> 'undo' | 'redo' | null (never inside a field). */
function audioUndoKey(event) {
  if (!event || event.defaultPrevented || !(event.ctrlKey || event.metaKey) || event.altKey) return null
  const t = event.target, tag = t && typeof t.tagName === 'string' ? t.tagName.toUpperCase() : ''
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || (t && t.isContentEditable)) return null
  const k = String(event.key || '').toLowerCase()
  if (k === 'z') return event.shiftKey ? 'redo' : 'undo'
  if (k === 'y' && !event.shiftKey) return 'redo'
  return null
}

function AudioUndoButtons({ log }) {
  const { past, future } = useValue($audioUndo) || { past: [], future: [] }
  const u = past[past.length - 1], r = future[future.length - 1]
  // w33-design GEM-201 point 2: the shared Undo / Redo pair (DESIGN.md Shared components 2), same ids and tooltips as before.
  return jsx(UndoRedoPair, { className: 'aud-undo', testid: 'aud-undo', undo: { can: Boolean(u), title: u ? `Undo ${u.label} (Ctrl+Z)` : 'Undo · Nothing to undo', run: () => void undoAudio(log), testid: 'aud-undo-b' },
    redo: { can: Boolean(r), title: r ? `Redo ${r.label} (Ctrl+Shift+Z)` : 'Redo · Nothing to redo', run: () => void redoAudio(log), testid: 'aud-redo-b' } })
}


const AUDIO_UNDO_CSS = UNDO_REDO_CSS + `
.aud-undo{display:inline-flex;gap:2px;flex:none}
.aud-undo .fw-btn{min-width:var(--fw-ctl-h,1.75rem);min-height:var(--fw-ctl-h,1.75rem);border-radius:var(--fw-r0,2px)}
`

export { $audioUndo, AUDIO_UNDO_CSS, AudioUndoButtons, audioUndoKey, clearAudioUndo, mergeAudioUndo, pushAudioUndo, redoAudio, undoAudio }
