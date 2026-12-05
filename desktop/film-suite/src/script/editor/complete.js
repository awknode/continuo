// Autocomplete (grey rest after the caret) and the automatic (CONT'D).
//
// Names, places and times come from the text itself (plus optional extra names, e.g. the
// names Media gives pictures), most frequent first. The proposal is shown grey after the caret
// at the end of a Character or Scene Heading line: Tab accepts, Enter accepts and goes on, Esc
// closes it until the line changes. An empty Character line after a speech proposes the
// partner (SCHREIB-QOL Muss 4): Tab accepts, Enter turns the empty cue into Action.
//
// (CONT'D) after Action (Muss 5) and the page-break (MORE)/(CONT'D) are layout only: the page
// engine sets them (pages.js), layout.js draws them; the text is never changed.
import { StateField, StateEffect, EditorState, Annotation, RangeSetBuilder } from '@codemirror/state'
import { EditorView, Decoration } from '@codemirror/view'
import { metaField, metaOf, setMetas, scenesOf } from './model.js'
import { speakerOf, headingParts } from './fountain.js'

export const CONTD = " (CONT'D)"
const CONTD_RE = /\s*\(CONT'D\)/i
const SPEECH = new Set(['dialogue', 'parenthetical'])

/** Esc on a proposal: hide it until the line's text changes. */
export const dismissGhost = StateEffect.define()
/** Extra names (e.g. Media's reference names) offered after the script's own. */
export const setExtraNames = StateEffect.define()

const extraNames = StateField.define({
  create: () => [],
  update: (value, tr) => { for (const e of tr.effects) if (e.is(setExtraNames)) value = e.value; return value }
})

const rank = map => [...map.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([name]) => name)
const bump = (map, key) => { if (key) map.set(key, (map.get(key) || 0) + 1) }

/** Characters (by number of speeches), places and times (by number of headings), skipping one line. */
export function vocabulary(state, skipLine = 0) {
  const characters = new Map(), places = new Map(), times = new Map()
  const metas = state.field(metaField)
  for (let n = 1; n <= state.doc.lines; n++) {
    if (n === skipLine) continue
    const m = metas[n - 1]
    if (!m || m.c) continue
    const text = state.doc.line(n).text
    if (m.t === 'character') bump(characters, speakerOf(text))
    else if (m.t === 'heading') {
      const parts = headingParts(text)
      bump(places, parts.place.trim().toUpperCase())
      if (parts.time !== null) bump(times, parts.time.trim().toUpperCase())
    }
  }
  for (const name of state.field(extraNames, false) || []) if (!characters.has(name)) characters.set(String(name).toUpperCase(), 0)
  return { characters: rank(characters), places: rank(places), times: rank(times) }
}

/** The speaker a new cue after a speech most likely belongs to (null when unknown). */
export function guessPartner(state, lineNo) {
  const metas = state.field(metaField)
  const speakers = []
  for (let n = lineNo - 1; n >= 1; n--) {
    const m = metas[n - 1]
    if (m.t === 'heading' && !m.c) break
    if (m.t === 'character' && !m.c) { const s = speakerOf(state.doc.line(n).text); if (s) speakers.push(s) }
    if (n === 1) break
  }
  if (!speakers.length) return null
  const last = speakers[0]
  const other = speakers.find(s => s !== last)
  return other || null
}

function compute(state) {
  const sel = state.selection.main
  if (!sel.empty) return null
  const line = state.doc.lineAt(sel.head)
  if (sel.head !== line.to) return null
  const m = metaOf(state, line.number)
  if (m.c) return null
  const text = line.text
  if (m.t === 'character') {
    if (!text.trim()) {
      const prev = line.number > 1 ? metaOf(state, line.number - 1) : null
      if (!prev || !SPEECH.has(prev.t)) return null
      const partner = guessPartner(state, line.number)
      return partner ? { line: line.number, from: line.to, rest: partner, typed: false, kind: 'character', text } : null
    }
    if (/[(^@]/.test(text)) return null
    const prefix = text.toUpperCase()
    const hit = vocabulary(state, line.number).characters.find(name => name.startsWith(prefix) && name !== prefix)
    return hit ? { line: line.number, from: line.to, rest: hit.slice(prefix.length), typed: true, kind: 'character', text } : null
  }
  if (m.t === 'heading') {
    const parts = headingParts(text)
    if (!parts.prefix) return null
    const vocab = vocabulary(state, line.number)
    if (parts.time === null) {
      const place = parts.place.toUpperCase()
      if (!place.trim()) return null
      const hit = vocab.places.find(p => p.startsWith(place) && p !== place)
      return hit ? { line: line.number, from: line.to, rest: hit.slice(place.length), typed: true, kind: 'place', text } : null
    }
    const time = parts.time.toUpperCase()
    const hit = vocab.times.find(t => t.startsWith(time) && t !== time)
    return hit ? { line: line.number, from: line.to, rest: hit.slice(time.length), typed: time.length > 0, kind: 'time', text } : null
  }
  return null
}

/** The grey proposal at the caret: {line, from, rest, typed, kind} or null. */
export const ghostField = StateField.define({
  create: () => ({ ghost: null, dismissed: null }),
  update(value, tr) {
    let dismissed = value.dismissed
    for (const e of tr.effects) if (e.is(dismissGhost) && value.ghost) dismissed = { line: value.ghost.line, text: value.ghost.text }
    if (!tr.docChanged && !tr.selection && dismissed === value.dismissed && !tr.effects.some(e => e.is(setExtraNames))) return value
    let ghost = compute(tr.state)
    if (ghost && dismissed && dismissed.line === ghost.line && dismissed.text === ghost.text) ghost = null
    else if (dismissed && (!ghost || dismissed.line !== ghost.line || dismissed.text !== ghost.text)) dismissed = ghost ? null : dismissed
    return { ghost, dismissed }
  }
})
export const ghostOf = state => state.field(ghostField).ghost

/** Insert the proposal; returns true when there was one. */
export function acceptGhost(view) {
  const ghost = ghostOf(view.state)
  if (!ghost) return false
  view.dispatch({ changes: { from: ghost.from, insert: ghost.rest }, selection: { anchor: ghost.from + ghost.rest.length }, userEvent: 'input.complete' })
  return true
}

// --- (CONT'D) after Action ---------------------------------------------------------------
// The automatic (CONT'D) is the page engine's (pages.js autoContd, twin of pages.py): the page
// shows it after the cue (layout.js), the PDF prints it and derived.pages.contd names it, and
// it never enters the text, so a (CONT'D) the writer typed is always kept as typed.

/** Loading a document leaves the stored cues exactly as they are. */
export const skipContd = Annotation.define()

// Spelling: character names (cues and extra names) are left out of the system spellchecker
// wherever they appear in the text (Chromium honours a nested spellcheck="false").
const noSpell = Decoration.mark({ attributes: { spellcheck: 'false' }, class: 'sp-name' })
const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const namesNoSpell = EditorView.decorations.compute(['doc', metaField, extraNames], state => {
  const names = vocabulary(state).characters.filter(n => n.length > 1)
  if (!names.length) return Decoration.none
  const re = new RegExp(`(?<![\p{L}\p{N}])(?:${names.map(escapeRe).join('|')})(?![\p{L}\p{N}])`, 'giu')
  const b = new RangeSetBuilder()
  const metas = state.field(metaField)
  for (let n = 1; n <= state.doc.lines; n++) {
    if (metas[n - 1] && metas[n - 1].t === 'character') continue
    const line = state.doc.line(n)
    for (const m of line.text.matchAll(re)) b.add(line.from + m.index, line.from + m.index + m[0].length, noSpell)
  }
  return b.finish()
})

export const completion = [extraNames, ghostField, namesNoSpell]
