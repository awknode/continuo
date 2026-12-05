// The editor's document model: one CodeMirror line per printed line, and beside the text one
// meta record per line (element type and the few flags a screenplay needs).
//
// meta = { t: type, c: continues the element above (soft line break), d: dual dialogue,
//          a: (CONT'D) set by the editor, x: (CONT'D) removed by the writer (never re-added),
//          s: scene id on the first line of a stored scene (null for a scene not saved yet),
//          h: the stable shot id (sh-xxxxxxxx) on a Shot line (null before its first save) }
// The shot id travels with its line like every meta (edits, undo/redo), so a shot whose line
// comes back keeps its id; a new line never inherits one (mapLines gives it a fresh meta).
//
// The metas travel with the text through every change (mapLines) and every change records
// the metas it replaced (invertedEffects), so undo and redo bring element types back together
// with the text. Scenes: a heading line, or a line carrying a scene id, starts a scene.
import { StateField, StateEffect, MapMode } from '@codemirror/state'
import { invertedEffects } from '@codemirror/commands'
import { read, write } from './fountain.js'

export const SOFT = new Set(['action', 'dialogue', 'lyric'])
const BLANK = Object.freeze({ t: 'action', c: false, d: false, a: false, x: false, s: null, h: null })
export const meta = (t, extra = {}) => ({ ...BLANK, t, ...extra })

/** Set consecutive line metas from the line at `pos` (positions in the new document). */
export const setMetas = StateEffect.define({ map: (value, mapping) => ({ ...value, pos: mapping.mapPos(value.pos, 1) }) })
/** Replace every meta (loading a document). */
export const loadMetas = StateEffect.define()

// Line metas through a change: the first touched line keeps its meta (a line start before the
// change stays one), a span with as many lines after as before keeps them 1:1, otherwise each
// old line start that is still a line start keeps its meta and new lines take the type above.
function mapLines(old, tr) {
  const a = tr.startState.doc, b = tr.newDoc
  let fromA = Infinity, toA = -1, fromB = Infinity, toB = -1
  tr.changes.iterChangedRanges((fa, ta, fb, tb) => { fromA = Math.min(fromA, fa); toA = Math.max(toA, ta); fromB = Math.min(fromB, fb); toB = Math.max(toB, tb) })
  if (toA < 0) return old
  const a1 = a.lineAt(fromA).number, a2 = a.lineAt(toA).number
  const b1 = b.lineAt(fromB).number, b2 = b.lineAt(toB).number
  const out = old.slice(0, a1 - 1)
  if (a2 - a1 === b2 - b1) return out.concat(old.slice(a1 - 1))
  const middle = new Array(b2 - b1 + 1).fill(null)
  middle[0] = old[a1 - 1]
  for (let j = a1 + 1; j <= a2; j++) {
    const mapped = tr.changes.mapPos(a.line(j).from, -1, MapMode.TrackDel)
    if (mapped === null) continue
    const line = b.lineAt(mapped)
    if (line.from !== mapped || line.number <= b1 || line.number > b2) continue
    if (middle[line.number - b1] === null) middle[line.number - b1] = old[j - 1]
  }
  for (let k = 0; k < middle.length; k++) {
    if (middle[k] !== null) continue
    const above = k > 0 ? middle[k - 1] : out[out.length - 1]
    middle[k] = above ? { ...BLANK, t: above.t, d: above.d } : BLANK
  }
  return out.concat(middle, old.slice(a2))
}

export const metaField = StateField.define({
  create: state => Array.from({ length: state.doc.lines }, () => BLANK),
  update(value, tr) {
    let out = tr.docChanged ? mapLines(value, tr) : value
    for (const effect of tr.effects) {
      if (effect.is(loadMetas)) out = effect.value.slice(0, tr.newDoc.lines)
      else if (effect.is(setMetas)) {
        const start = tr.newDoc.lineAt(Math.min(effect.value.pos, tr.newDoc.length)).number
        if (out === value) out = value.slice()
        effect.value.metas.forEach((m, k) => { if (start + k <= out.length) out[start + k - 1] = m })
      }
    }
    while (out.length < tr.newDoc.lines) out = out.concat([BLANK])
    return out
  }
})

/** Every change records the metas of the lines it touched, so undo restores them. */
export const invertMetas = invertedEffects.of(tr => {
  const before = tr.startState.field(metaField, false)
  if (!before) return []
  const doc = tr.startState.doc
  let lo = Infinity, hi = -1
  tr.changes.iterChangedRanges((fromA, toA) => { lo = Math.min(lo, doc.lineAt(fromA).number); hi = Math.max(hi, doc.lineAt(toA).number) })
  const back = tr.docChanged ? tr.changes.invert(doc) : null
  for (const effect of tr.effects) {
    if (!effect.is(setMetas)) continue
    const pos = back ? back.mapPos(Math.min(effect.value.pos, tr.newDoc.length), 1) : effect.value.pos
    const first = doc.lineAt(Math.min(pos, doc.length)).number
    lo = Math.min(lo, first)
    hi = Math.max(hi, Math.min(doc.lines, first + effect.value.metas.length - 1))
  }
  if (hi < 0) return []
  return [setMetas.of({ pos: doc.line(lo).from, metas: before.slice(lo - 1, hi) })]
})

export const metaOf = (state, lineNo) => state.field(metaField)[lineNo - 1] || BLANK

/** First line of the element that holds line `n`. */
export function elementStart(state, n) {
  const metas = state.field(metaField)
  while (n > 1 && metas[n - 1].c) n--
  return n
}
export function elementEnd(state, n) {
  const metas = state.field(metaField)
  while (n < metas.length && metas[n].c) n++
  return n
}

const startsScene = (m, n) => n === 1 || m.s !== null || (m.t === 'heading' && !m.c)

/**
 * The document as scenes: [{sid, from, to (line numbers), elements: [{type, text, dual, lines}]}].
 * An element's text joins its lines with "\n".
 */
export function scenesOf(state) {
  const metas = state.field(metaField)
  const doc = state.doc
  const scenes = []
  let scene = null, element = null
  for (let n = 1; n <= doc.lines; n++) {
    const m = metas[n - 1] || BLANK
    const text = doc.line(n).text
    if (startsScene(m, n) && !m.c) {
      scene = { sid: m.s, from: n, to: n, elements: [] }
      scenes.push(scene)
      element = null
    }
    scene.to = n
    if (m.c && element) { element.text += '\n' + text; element.lines.push(n); continue }
    element = { type: m.t, text, dual: m.d, lines: [n], shot: m.t === 'shot' ? (m.h || null) : null }
    scene.elements.push(element)
  }
  return scenes
}

/** One scene's Fountain as stored. */
export const sceneFountain = scene => write(scene.elements)
/** The shot ids of a scene's Shot lines in text order (null for a shot not saved yet). */
export const sceneShots = scene => scene.elements.filter(e => e.type === 'shot' && e.text.trim()).map(e => e.shot || null)

/**
 * The printed shape of every scene, normalised through Fountain (what the backend will read
 * after the save), with the CodeMirror line of every printed unit: [{sid, elements, units}].
 */
export function printed(state) {
  return scenesOf(state).map(scene => {
    const elements = read(write(scene.elements))
    const lines = []
    for (const element of scene.elements) element.text.split('\n').forEach((unit, k) => { if (unit.trim() || element.type === 'page_break') lines.push(element.lines[k]) })
    const units = []
    elements.forEach((element, e) => element.text.split('\n').forEach((_, u) => units.push([e, u])))
    const map = units.length === lines.length ? new Map(units.map(([e, u], k) => [`${e}:${u}`, lines[k]])) : null
    return { sid: scene.sid, from: scene.from, elements, lineOf: (e, u) => (map ? map.get(`${e}:${u}`) ?? null : null) }
  })
}

/** Lines + metas for elements (loading a scene or pasting); `shots`: the stored shot ids, in order. */
export function linesOf(elements, sid = null, shots = null) {
  const lines = [], metas = []
  let shot = 0
  elements.forEach((element, k) => {
    const text = element.type === 'page_break' ? '===' : element.text
    const h = element.type === 'shot' && Array.isArray(shots) ? (shots[shot++] || null) : null
    text.split('\n').forEach((unit, u) => {
      lines.push(unit)
      metas.push(meta(element.type, { c: u > 0, d: !!element.dual, s: k === 0 && u === 0 ? sid : null, h: u === 0 ? h : null }))
    })
  })
  if (!lines.length) { lines.push(''); metas.push(meta('heading', { s: sid })) }
  return { lines, metas }
}
