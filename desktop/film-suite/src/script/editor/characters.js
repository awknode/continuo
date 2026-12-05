// Characters on the page (lane p13-scr, SCR-009): the characters are recognised from the text, never from a list
// kept by hand (Final Draft 13 / Highland 2 / Arc Studio build the character list from the cues). Cue lines carry
// the character tier (layout.js `.sp-character`); the FIRST caps appearance of each character in action (the
// screenplay convention for an introduction) is marked once as `.sp-intro`. Twin of schema.caps_names (backend):
// a caps run in an Action line is a character when it is a cue name of the script or carries the age convention
// (`OLD PETE, 70`, `MARA (30s)`); headings, transitions, centered lines and dialogue never introduce, and text
// before the first heading (the preamble, decision 11) is not a scene.
import { EditorView, Decoration, ViewPlugin } from '@codemirror/view'
import { metaField } from './model.js'
import { speakerOf } from './fountain.js'

const W = "[A-Z\\u00c0-\\u00d6\\u00d8-\\u00de][A-Z\\u00c0-\\u00d6\\u00d8-\\u00de'\\u2019-]*"
const CAPS_RUN = new RegExp(`(?<![\\p{L}\\p{N}])${W}(?: ${W})*(?![\\p{L}\\p{N}])`, 'gu')
const AGE_AFTER = /^\s*(?:,\s*\d|\(\s*\d)/
// Lane w22-pv (SCR-078): a leading article ("A FERRYMAN (70s)") is not part of the name; cue names are tried first.
const ARTICLES = new Set(['A', 'AN', 'THE'])

/** The names one action line mentions in caps: [{name, from, to}] (offsets in the line). */
export function capsNames(text, cues) {
  const out = []
  for (const m of String(text).matchAll(CAPS_RUN)) {
    const words = m[0].split(' ')
    const starts = []
    let p = m.index
    for (const w of words) { starts.push(p); p += w.length + 1 }
    const lead = words.length > 1 && ARTICLES.has(words[0]) ? 1 : 0
    let k = 0
    while (k < words.length) {
      let hit = false
      for (let j = words.length; j > k; j--) {
        const name = words.slice(k, j).join(' ')
        const aged = j === words.length && k === lead && name.length > 1 && AGE_AFTER.test(text.slice(m.index + m[0].length))
        if (cues.has(name) || aged) { out.push({ name, from: starts[k], to: starts[j - 1] + words[j - 1].length }); k = j; hit = true; break }
      }
      if (!hit) k++
    }
  }
  return out
}

/** The script's characters from the editor state: {cues: Set, intros: [{line, from, to, name}]} (first intro only). */
export function charactersOf(state) {
  const metas = state.field(metaField)
  const doc = state.doc
  const cues = new Set()
  for (let n = 1; n <= doc.lines; n++) {
    const m = metas[n - 1]
    if (m && m.t === 'character' && !m.c) { const name = speakerOf(doc.line(n).text); if (name) cues.add(name) }
  }
  const seen = new Set()
  const intros = []
  let inScene = false
  for (let n = 1; n <= doc.lines; n++) {
    const m = metas[n - 1]
    if (!m) continue
    if (m.t === 'heading') { inScene = true; continue }
    if (!inScene || m.t !== 'action') continue
    const line = doc.line(n)
    if (!/[A-Z\u00c0-\u00de]{2}/.test(line.text)) continue
    for (const hit of capsNames(line.text, cues)) {
      if (seen.has(hit.name)) continue
      seen.add(hit.name)
      intros.push({ line: n, from: line.from + hit.from, to: line.from + hit.to, name: hit.name })
    }
  }
  return { cues, intros }
}

const introMark = name => Decoration.mark({ class: 'sp-intro', attributes: { 'data-character': name } })

function build(state) {
  const { intros } = charactersOf(state)
  return Decoration.set(intros.map(i => introMark(i.name).range(i.from, i.to)), true)
}

export const characterMarks = ViewPlugin.fromClass(class {
  constructor(view) { this.decorations = build(view.state) }
  update(u) { if (u.docChanged || u.startState.field(metaField) !== u.state.field(metaField)) this.decorations = build(u.state) }
}, { decorations: v => v.decorations })

// The character tier: cues and the introduction in action set bold in the page ink (Hermes look: weight, never
// accent or a fill; Courier Prime bold keeps the 10 cpi grid, so line breaks and the page count are unchanged).
export const characterTheme = EditorView.theme({
  '.sp-character': { fontWeight: '700', color: 'var(--sp-cue, var(--sp-ink))' },
  '.sp-intro': { fontWeight: '700', color: 'var(--sp-cue, var(--sp-ink))' }
})

export const characters = [characterMarks, characterTheme]
