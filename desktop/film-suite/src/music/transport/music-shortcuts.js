// P8 keys inside Music: Space plays the song from the playhead (pause when
// playing), Shift+Space plays IN -> OUT, L loops IN -> OUT, I / O set IN / OUT
// at the playhead, Left / Right one frame (Shift: one beat; one second without
// beats), F fit.
// Pure: the timeline maps the returned action onto its existing actions, so a
// key does exactly what the matching button (or the agent's bridge action) does.
import { FPS } from "../../shared/util/constants.js";

const TYPING_TAGS = ['INPUT', 'TEXTAREA', 'SELECT', 'OPTION']

function musicShortcutTyping(target) {
  let current = target && typeof target === 'object' ? target : null
  while (current) {
    const tag = typeof current.tagName === 'string' ? current.tagName.toUpperCase() : ''
    if (TYPING_TAGS.includes(tag)) return true
    if (current.isContentEditable === true) return true
    current = current.parentElement || null
  }
  return false
}

// One frame at the Film Suite frame rate; Shift jumps to the next / previous beat.
function musicShortcutStep(time, direction, shiftKey, beats, duration) {
  if (!Number.isFinite(time) || !Number.isFinite(duration) || duration <= 0) return null
  const clamp = value => Math.min(duration, Math.max(0, value))
  if (!shiftKey) return clamp(time + direction / FPS)
  const list = (Array.isArray(beats) ? beats : []).map(Number).filter(Number.isFinite).sort((a, b) => a - b)
  if (!list.length) return clamp(time + direction)
  const eps = 1e-4
  if (direction > 0) { const next = list.find(t => t > time + eps); return clamp(next === undefined ? duration : next) }
  const before = list.filter(t => t < time - eps); return clamp(before.length ? before[before.length - 1] : 0)
}

// -> { kind: 'toggle' | 'range' | 'loop' | 'snap' | 'in' | 'out' | 'clear' | 'fit' | 'marker' } | { kind: 'step', direction, beat }
//    | { kind: 'cue' | 'cue-set', n } | { kind: 'bars', direction, many } | null
// 'toggle' is Space (the whole song from the playhead), 'range' is Shift+Space (IN -> OUT).
function musicShortcut(event) {
  if (!event || event.defaultPrevented) return null
  if (musicShortcutTyping(event.target)) return null
  const key = event.key
  // fs-music4 S4: Ctrl+←/→ one bar, Alt+←/→ N bars (the bar-jump size).
  if ((key === 'ArrowLeft' || key === 'ArrowRight') && !event.metaKey && !event.shiftKey && (event.ctrlKey !== event.altKey)) {
    return { kind: 'bars', direction: key === 'ArrowRight' ? 1 : -1, many: event.altKey === true }
  }
  // fs-inout: Alt+X clears IN-OUT (the whole song), as in the Timeline's source monitor.
  if (event.altKey && !event.ctrlKey && !event.metaKey && (key === 'x' || key === 'X')) return { kind: 'clear' }
  if (event.ctrlKey || event.metaKey || event.altKey) return null
  // M adds a marker at the playhead; 1-9 jump to hot cue N; Shift+1-9 set it (by key code, so any layout works).
  const digit = /^Digit([1-9])$/.exec(String(event.code || '')) || (/^[1-9]$/.test(String(key)) ? [null, key] : null)
  if (digit) return { kind: event.shiftKey === true ? 'cue-set' : 'cue', n: Number(digit[1]) }
  if (key === 'm' || key === 'M') return { kind: 'marker', snap: event.shiftKey === true }
  if (key === ' ' || key === 'Spacebar') {
    // A focused button or checkbox keeps its own Space (activate), like before.
    const tag = event.target && typeof event.target.tagName === 'string' ? event.target.tagName.toUpperCase() : ''
    if (tag === 'BUTTON' || tag === 'LABEL') return null
    return event.shiftKey === true ? { kind: 'range' } : { kind: 'toggle' }
  }
  const lower = typeof key === 'string' && key.length === 1 ? key.toLowerCase() : ''
  if (lower === 'l' && !event.shiftKey) return { kind: 'loop' }
  if (lower === 'n' && !event.shiftKey) return { kind: 'snap' }
  if (lower === 'i') return { kind: 'in' }
  if (lower === 'o') return { kind: 'out' }
  if (lower === 'f' && !event.shiftKey) return { kind: 'fit' }
  // w16-tv item 1 (Tafel 2a tool row; Cut's keys): Z the whole song, Shift+Z fit IN–OUT, - / = zoom, A Select, R Range.
  if (lower === 'z') return event.shiftKey ? { kind: 'fit' } : { kind: 'whole' }
  if (key === '-' || key === '_') return { kind: 'zoom', direction: -1 }
  if (key === '=' || key === '+') return { kind: 'zoom', direction: 1 }
  if (lower === 'a' && !event.shiftKey) return { kind: 'tool', id: 'select' }
  if (lower === 'r' && !event.shiftKey) return { kind: 'tool', id: 'range' }
  // p13-aud item 2 (AUD-007; R4: Serato X, Ableton "Set 1.1.1 Here"): B puts Bar 1 on the beat at the playhead.
  if (lower === 'b' && !event.shiftKey) return { kind: 'bar_one' }
  if (key === 'ArrowLeft' || key === 'ArrowRight') return { kind: 'step', direction: key === 'ArrowRight' ? 1 : -1, beat: event.shiftKey === true }
  return null
}

export { musicShortcut, musicShortcutStep, musicShortcutTyping };
