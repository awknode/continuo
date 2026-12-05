// Fountain emphasis and escapes (twin of backend/film-suite/dashboard/script/emphasis.py; keep
// every rule line for line with it).
//
// `**bold**`, `*italic*`, `***both***`, `_underline_`, nested (`_**BRICK & STEEL**_`); a marker
// opens before a non-space and closes after one on the same line; a marker without its partner
// stays text; `\*` and `\_` are the literal character and the backslash never prints. Notes
// `[[…]]` never print either. The scan is length preserving, so `hidden(line)` names exactly the
// offsets that do not print: the editor hides them on every line but the caret's (Beat), the
// page engine wraps the printed text (`printed`), the PDF draws the same runs.

const ESC = '\ue000', MASK = '\ue001', PAD = '\ue002'
const OPEN = { bold: '\ue010', italic: '\ue012', underline: '\ue014' }
const CLOSE = { bold: '\ue011', italic: '\ue013', underline: '\ue015' }
const STYLE = {}
for (const k of Object.keys(OPEN)) { STYLE[OPEN[k]] = [k, 1]; STYLE[CLOSE[k]] = [k, -1] }
const PASSES = [
  [/\*\*\*(?=[^\s*])([^\n]*?[^\s*])\*\*\*/g, ['bold', 'italic']],
  [/\*\*(?=[^\s*])([^\n]*?[^\s*])\*\*/g, ['bold']],
  [/\*(?=[^\s*])([^\n*]*?[^\s*])\*/g, ['italic']],
  [/\*(?=[^\s*])([^\s*])\*/g, ['italic']],
  [/_(?=[^\s_])([^\n_]*?[^\s_])_/g, ['underline']],
  [/_(?=[^\s_])([^\s_])_/g, ['underline']]
]
const NOTE_RE = /\[\[[\s\S]*?\]\]/g

function work(text) {
  const w = text.split('')
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\\' && i + 1 < text.length && (text[i + 1] === '*' || text[i + 1] === '_')) { w[i] = ESC; w[i + 1] = MASK; i++ }
  }
  let s = w.join('')
  for (const [re, styles] of PASSES) {
    s = s.replace(re, (all, inner) => {
      const half = (all.length - inner.length) / 2
      const opens = styles.map(st => OPEN[st]).join('')
      const closes = styles.slice().reverse().map(st => CLOSE[st]).join('')
      return (opens + PAD.repeat(half)).slice(0, half) + inner + (closes + PAD.repeat(half)).slice(0, half)
    })
  }
  return s
}

/** [{ch, style: Set, i}] of every printed character of one line (notes count as printed here). */
function walk(text) {
  const depth = { bold: 0, italic: 0, underline: 0 }
  const out = []
  const w = work(text)
  for (let i = 0; i < w.length; i++) {
    const c = w[i]
    if (STYLE[c]) { depth[STYLE[c][0]] += STYLE[c][1]; continue }
    if (c === ESC || c === PAD) continue
    out.push({ ch: text[i], bold: depth.bold > 0, italic: depth.italic > 0, underline: depth.underline > 0, i })
  }
  return out
}

/** The printed text: no notes, no emphasis markers, no escape backslashes. */
export const printed = text => walk(String(text).replace(NOTE_RE, '')).map(c => c.ch).join('')

/** Runs of one line with source offsets: [{from, to, bold, italic, underline}] (printed characters). */
export function runs(line) {
  const out = []
  for (const c of walk(String(line))) {
    const last = out[out.length - 1]
    if (last && last.to === c.i && last.bold === c.bold && last.italic === c.italic && last.underline === c.underline) last.to = c.i + 1
    else out.push({ from: c.i, to: c.i + 1, bold: c.bold, italic: c.italic, underline: c.underline })
  }
  return out
}

/** Offsets in a line that never print: notes, emphasis markers and escape backslashes, as [from, to) ranges. */
export function hidden(line) {
  const s = String(line)
  const notes = []
  for (const m of s.matchAll(NOTE_RE)) notes.push([m.index, m.index + m[0].length])
  const shown = new Set(walk(s).map(c => c.i))
  const out = []
  for (let i = 0; i < s.length; i++) {
    const inNote = notes.some(([a, b]) => i >= a && i < b)
    if (shown.has(i) && !inNote) continue
    const last = out[out.length - 1]
    if (last && last[1] === i) last[1] = i + 1
    else out.push([i, i + 1])
  }
  return out
}
