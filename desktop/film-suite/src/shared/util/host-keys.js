// Which keys Hermes already acted on. Hermes' keybind dispatcher listens on the
// window in the capture phase and runs before any listener a plugin adds; when it
// runs an action for a chord (Ctrl/⌘+D default profile, Ctrl/⌘+1 tab or profile
// slot, Ctrl/⌘+K palette, a chord the artist bound) it marks the key handled, but
// the key still travels on to the page. A listener added after Hermes' on the
// same window capture phase sees that mark first, so the page can tell "Hermes
// did this" apart from "a control of mine handled it" and leave Hermes' chords
// alone instead of acting on them a second time (L8-01).
//
// Only modified chords count: Hermes' soft composer focus (a bare letter, '/' or
// Enter outside a full page) marks keys too, and those still belong to the canvas.
const claimed = new WeakSet()
let installed = false

function watchHostKeys() {
  if (installed || typeof window === 'undefined') return
  installed = true
  window.addEventListener('keydown', event => {
    if (event.defaultPrevented && (event.ctrlKey || event.metaKey || event.altKey)) claimed.add(event)
  }, true)
}

/** True when Hermes ran an action for this key (a React key event or a DOM one). */
const hostClaimed = event => Boolean(event && claimed.has(event.nativeEvent || event))

export { hostClaimed, watchHostKeys };
