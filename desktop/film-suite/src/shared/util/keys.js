// The platform's command key and how a chord is written. No Hermes SDK import: the script editor reads this, and
// its checks bundle the editor without the SDK. constants.js re-exports every name here.
const IS_MAC =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '')
// A Ctrl/⌘ chord as a tooltip writes it ("Ctrl+Shift+A", "⌘Shift+A") and as a menu
// shows it ("Ctrl Shift A", "⌘ Shift A").
const modChord = rest => (IS_MAC ? '⌘' + (rest === 'Enter' ? '↵' : rest) : 'Ctrl+' + rest)
const modKeys = rest => (IS_MAC ? '⌘ ' : 'Ctrl ') + rest
// The platform's command key held (lane w41-mac-a, PR #2 by @ShawnCRMer): ⌘ on a Mac, Ctrl elsewhere. A key check
// that a label writes as modChord(...) reads it here, so the key and its label never disagree.
const modKey = event => Boolean(event && (IS_MAC ? event.metaKey : event.ctrlKey))

export { IS_MAC, modChord, modKey, modKeys }
