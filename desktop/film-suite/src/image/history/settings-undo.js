// Lane w25-imgfix item 5 (PRJ-005, the artist's window on Install 130: seed 777 -> 42 by hand, Ctrl+Z -> 777, Script and
// back, click into the panel, Ctrl+Shift+Z -> still 777). Image Create's settings had no undo of their own: Ctrl+Z was the
// seed field's native text undo, gone once the field lost focus. Reference: Photoshop and Resolve keep one undo stack per
// document that survives switching panels or pages. Here one stack per owner scope lives at module level (it survives the
// page switch and a remount); a step is the settings before a change (seed, preset, sampling, size). Typing in one field
// within a short time is one step. Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y act on it anywhere in Create except inside a text field
// with its own text undo (the prompt).
const STACKS = new Map()
const MAX = 100
const MERGE_MS = 800

function stackOf(scope) {
  const key = scope || ''
  if (!STACKS.has(key)) STACKS.set(key, { past: [], future: [], last: null, lastAt: 0, lastField: '', applying: null })
  return STACKS.get(key)
}

const fieldOf = (a, b) => Object.keys(b).filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k])).join(',')

// Called on every render with the current settings; records the step before a change.
function noteSettings(scope, now) {
  const s = stackOf(scope)
  const json = JSON.stringify(now)
  if (s.applying !== null) { if (json === s.applying) { s.applying = null; s.last = now } return }
  if (!s.last) { s.last = now; return }
  if (JSON.stringify(s.last) === json) return
  const field = fieldOf(s.last, now), t = Date.now()
  if (!(s.past.length && field === s.lastField && t - s.lastAt < MERGE_MS)) {
    s.past.push(s.last)
    if (s.past.length > MAX) s.past.shift()
  }
  s.future = []
  s.last = now; s.lastAt = t; s.lastField = field
}

function move(scope, dir, apply) {
  const s = stackOf(scope)
  const from = dir === 'undo' ? s.past : s.future, to = dir === 'undo' ? s.future : s.past
  if (!from.length || !s.last) return false
  const target = from.pop()
  to.push(s.last)
  s.applying = JSON.stringify(target)
  s.lastField = ''
  apply(target)
  return true
}

// A field left (blur) or a step Hermes made ends the typing run: the next change is its own step.
function breakSettingsMerge(scope) { stackOf(scope).lastField = '' }

const canUndo = scope => stackOf(scope).past.length > 0
const canRedo = scope => stackOf(scope).future.length > 0

// The key: Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z or Ctrl+Y redo. Text fields with their own text undo keep the key.
function settingsUndoKey(event) {
  const mod = event.ctrlKey || event.metaKey
  if (!mod || event.altKey) return null
  const k = String(event.key || '').toLowerCase()
  if (k === 'z') return event.shiftKey ? 'redo' : 'undo'
  if (k === 'y' && !event.shiftKey) return 'redo'
  return null
}
const ownTextUndo = target => Boolean(target && (target.tagName === 'TEXTAREA' || target.isContentEditable || (target.tagName === 'INPUT' && target.inputMode !== 'numeric' && target.type !== 'number' && target.type !== 'range')))

export { breakSettingsMerge, canRedo, canUndo, move as moveSettings, noteSettings, ownTextUndo, settingsUndoKey }
