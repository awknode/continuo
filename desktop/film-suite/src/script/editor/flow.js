// Element flow: Enter, Tab, Shift+Enter, Alt+1..7, int./ext./i/e. -> heading, Tab inside a
// heading (prefix -> place -> time), upper case where the element is upper case, and the
// faint "⇥ X · ↵ Y" hint at the end of the paragraph.
//
// The flow table is SCHREIB-QOL.md §3 with the owner's decision for Dialogue + Enter: a new
// Character line with the guessed partner shown grey (complete.js); Enter on that empty cue
// makes it Action. Keys never use Ctrl+digit (Hermes owns them): Alt+1..7 by the digit row
// (event.code), never Ctrl+Alt (AltGr on German keyboards).
import { EditorSelection, Transaction } from '@codemirror/state'
import { metaOf, setMetas, meta, elementStart, elementEnd, SOFT } from './model.js'
import { HEADING_RE, headingParts, LABEL, isShotLine, isLoneCue } from './fountain.js'

export const ENTER_NEXT = { heading: 'action', action: 'action', character: 'dialogue', parenthetical: 'dialogue', dialogue: 'character', transition: 'heading', shot: 'action', centered: 'action', lyric: 'action', page_break: 'action' }
export const TAB_NEXT = { heading: 'action', action: 'character', character: 'parenthetical', parenthetical: 'dialogue', dialogue: 'parenthetical', transition: 'heading', shot: null, centered: null, lyric: null, page_break: null }
const TAB_EMPTY = { action: 'character', character: 'action', heading: 'action', dialogue: 'parenthetical', parenthetical: 'dialogue', transition: 'heading', shot: 'action', centered: 'action', lyric: 'action', page_break: 'action' }
export const ALT_DIGIT = ['heading', 'action', 'character', 'parenthetical', 'dialogue', 'transition', 'shot']
export const UPPER = new Set(['heading', 'character', 'transition', 'shot'])
const PREFIX_ONLY = /^(int\.?\/ext|ext\.?\/int|i\/e|int|ext|est)\.?\s*$/i
const FLOW = 'input.flow' // not joinable with typing: every element step is its own undo group

const lineAt = state => state.doc.lineAt(state.selection.main.head)
/** "()" or whitespace only: an element with nothing written yet. */
export const isBlank = (text, type) => !text.trim() || (type === 'parenthetical' && /^\(\s*\)$/.test(text.trim()))
/** The caret counts as at the end of a parenthetical when only ")" follows it. */
function atEnd(state) {
  const sel = state.selection.main
  if (!sel.empty) return false
  const line = state.doc.lineAt(sel.head)
  if (sel.head === line.to) return true
  return metaOf(state, line.number).t === 'parenthetical' && state.doc.sliceString(sel.head, line.to) === ')'
}
const lastLineOfElement = (state, n) => elementEnd(state, n) === n

function retype(state, from, to, type) {
  const changes = [], metas = []
  for (let n = from; n <= to; n++) {
    const line = state.doc.line(n)
    const m = metaOf(state, n)
    let text = line.text
    if (UPPER.has(type)) text = text.toUpperCase()
    if (type === 'parenthetical' && n === from && text.trim() && !text.trim().startsWith('(')) text = '(' + text.trim()
    if (type === 'parenthetical' && n === to && text.trim() && !text.trim().endsWith(')')) text = text.trimEnd() + ')'
    if (m.t === 'parenthetical' && type !== 'parenthetical') text = text.replace(/^\s*\(/, '').replace(/\)\s*$/, '')
    if (type === 'parenthetical' && !text.trim()) text = '()'
    if (text !== line.text) changes.push({ from: line.from, to: line.to, insert: text })
    metas.push({ ...m, t: type, c: n > from && SOFT.has(type) ? m.c : false, a: false, x: false, d: ['character', 'dialogue', 'parenthetical'].includes(type) ? m.d : false })
  }
  return { changes, metas }
}

/** Set the element type of the element(s) holding the selection (Alt+1..7, Hermes' "Set element"). */
export function setElement(view, type) {
  const { state } = view
  const sel = state.selection.main
  const first = elementStart(state, state.doc.lineAt(sel.from).number)
  const last = elementEnd(state, state.doc.lineAt(sel.to).number)
  const { changes, metas } = retype(state, first, last, type)
  const line = state.doc.line(last)
  const caret = type === 'parenthetical' && metas.length === 1 && line.text.trim() === '' ? line.from + 1 : null
  view.dispatch({ changes, effects: setMetas.of({ pos: state.doc.line(first).from, metas }), userEvent: FLOW, ...(caret !== null ? { selection: { anchor: caret } } : {}), scrollIntoView: true })
  return true
}

function newLine(view, type, { split = false, keepDual = false } = {}) {
  const { state } = view
  const sel = state.selection.main
  const line = state.doc.lineAt(sel.head)
  const m = metaOf(state, line.number)
  const at = split ? sel.from : Math.max(sel.to, line.to)
  const tail = split ? state.doc.sliceString(sel.to, line.to) : ''
  const insert = type === 'parenthetical' && !tail ? '\n()' : '\n'
  const dual = keepDual && m.d && ['character', 'dialogue', 'parenthetical'].includes(type)
  const next = meta(type, { d: dual })
  const head = at + 1 + (insert === '\n()' ? 1 : 0)
  view.dispatch({
    changes: { from: at, to: split ? sel.to : at, insert },
    selection: EditorSelection.cursor(head),
    effects: setMetas.of({ pos: at + 1, metas: [next] }),
    userEvent: FLOW, scrollIntoView: true
  })
  return true
}

export function enter(view) {
  const { state } = view
  const sel = state.selection.main
  const line = lineAt(state)
  const m = metaOf(state, line.number)
  if (sel.empty && isBlank(line.text, m.t)) {
    if (m.t === 'action' && !m.c) return true // nothing to end: an empty Action stays as it is
    const { changes, metas } = retype(state, line.number, line.number, 'action')
    if (m.t === 'parenthetical') { changes.length = 0; changes.push({ from: line.from, to: line.to, insert: '' }) }
    view.dispatch({ changes, effects: setMetas.of({ pos: line.from, metas: [{ ...metas[0], c: false, s: m.s }] }), userEvent: FLOW })
    return true
  }
  if (!atEnd(state) || !lastLineOfElement(state, line.number)) return newLine(view, m.t === 'parenthetical' ? 'dialogue' : m.t, { split: true, keepDual: true })
  if (m.t === 'parenthetical' && sel.head < line.to) view.dispatch({ selection: { anchor: line.to } })
  // M-206: a shot line typed by hand as Action (e.g. right under the heading) is a Shot: it gets its margin row and
  // + Frame instead of being saved as a forced Action line (!CLOSE ON …). One transaction, one undo step.
  if (m.t === 'action' && !m.c && elementStart(state, line.number) === line.number && isShotLine(line.text)) {
    view.dispatch({
      changes: { from: line.to, insert: '\n' },
      selection: EditorSelection.cursor(line.to + 1),
      effects: [setMetas.of({ pos: line.from, metas: [{ ...m, t: 'shot', h: null }] }), setMetas.of({ pos: line.to + 1, metas: [meta(ENTER_NEXT.shot)] })],
      userEvent: FLOW, scrollIntoView: true
    })
    return true
  }
  return newLine(view, ENTER_NEXT[m.t] || 'action', { keepDual: m.t !== 'dialogue' })
}

/** Shift+Enter: a line break inside the same element (Action, Dialogue, Lyric). */
export function softBreak(view) {
  const { state } = view
  const line = lineAt(state)
  const m = metaOf(state, line.number)
  if (!SOFT.has(m.t)) return enter(view)
  const sel = state.selection.main
  view.dispatch({ changes: { from: sel.from, to: sel.to, insert: '\n' }, selection: EditorSelection.cursor(sel.from + 1), effects: setMetas.of({ pos: sel.from + 1, metas: [{ ...m, c: true, s: null, a: false, x: false }] }), userEvent: FLOW })
  return true
}

export function tab(view) {
  const { state } = view
  const sel = state.selection.main
  const line = lineAt(state)
  const m = metaOf(state, line.number)
  if (!sel.empty) return true
  if (isBlank(line.text, m.t)) return setElement(view, TAB_EMPTY[m.t] || 'action')
  // "int" + Tab on a new Action line: the heading with its prefix, caret at the place (FD).
  if (m.t === 'action' && !m.c && PREFIX_ONLY.test(line.text)) {
    const prefix = line.text.trim().replace(/\.$/, '').toUpperCase() + '. '
    view.dispatch({ changes: { from: line.from, to: line.to, insert: prefix }, selection: { anchor: line.from + prefix.length }, effects: setMetas.of({ pos: line.from, metas: [meta('heading', { s: m.s })] }), userEvent: FLOW })
    return true
  }
  if (m.t === 'heading') {
    if (PREFIX_ONLY.test(line.text)) {
      const prefix = line.text.trim().replace(/\.$/, '').toUpperCase() + '. '
      view.dispatch({ changes: { from: line.from, to: line.to, insert: prefix }, selection: { anchor: line.from + prefix.length }, userEvent: FLOW })
      return true
    }
    const parts = headingParts(line.text)
    if (parts.time === null) {
      const text = line.text.replace(/\s+$/, '')
      view.dispatch({ changes: { from: line.from + text.length, to: line.to, insert: ' - ' }, selection: { anchor: line.from + text.length + 3 }, userEvent: FLOW })
      return true
    }
    if (sel.head - line.from <= parts.dash) { view.dispatch({ selection: { anchor: line.to }, userEvent: 'select' }); return true }
    return newLine(view, 'action')
  }
  // P3S-3: a cue typed in full on a new Action line (MARA) is the Character line; Tab = its Parenthetical
  // (SCHREIB-QOL §3), never a second cue. One transaction: cue + "()" with the caret inside, one undo step.
  if (m.t === 'action' && !m.c && atEnd(state) && elementStart(state, line.number) === line.number && lastLineOfElement(state, line.number) && isLoneCue(line.text)) {
    view.dispatch({
      changes: { from: line.to, insert: '\n()' },
      selection: EditorSelection.cursor(line.to + 2),
      effects: setMetas.of({ pos: line.from, metas: [{ ...m, t: 'character', a: false, x: false }, meta('parenthetical')] }),
      userEvent: FLOW, scrollIntoView: true
    })
    return true
  }
  if (atEnd(state) && lastLineOfElement(state, line.number)) {
    const next = TAB_NEXT[m.t]
    if (!next) return true
    if (m.t === 'parenthetical' && sel.head < line.to) view.dispatch({ selection: { anchor: line.to } })
    return newLine(view, next, { keepDual: true })
  }
  return TAB_NEXT[m.t] ? setElement(view, TAB_NEXT[m.t]) : true
}

/** Shift+Tab: back one step (Character -> Action, Parenthetical -> Character line type, ...). */
export function backTab(view) {
  const m = metaOf(view.state, lineAt(view.state).number)
  const back = { character: 'action', parenthetical: 'dialogue', dialogue: 'character', transition: 'action', shot: 'action' }[m.t]
  return back ? setElement(view, back) : true
}

/**
 * Typing: upper case in upper-case elements, and an Action line that starts with int./ext./
 * i/e./est. becomes a Scene Heading at once. Part of the typing transaction (one undo step).
 */
export const typingFilter = tr => {
  if (!tr.docChanged || !tr.isUserEvent('input.type') || tr.isUserEvent('input.type.compose')) return tr
  const doc = tr.newDoc
  const lines = new Map() // line number -> {upper, heading, sid}
  tr.changes.iterChanges((fromA, toA, fromB, toB, inserted) => {
    const text = inserted.toString()
    if (text.includes('\n')) return
    const m = metaOf(tr.startState, tr.startState.doc.lineAt(fromA).number)
    const line = doc.lineAt(toB)
    const heading = m.t === 'action' && !m.c && HEADING_RE.test(line.text)
    if (heading || (UPPER.has(m.t) && line.text !== line.text.toUpperCase())) lines.set(line.number, { heading, sid: m.s })
  })
  if (!lines.size) return tr
  const changes = [], effects = []
  for (const [n, { heading, sid }] of lines) {
    const line = doc.line(n)
    if (line.text !== line.text.toUpperCase()) changes.push({ from: line.from, to: line.to, insert: line.text.toUpperCase() })
    if (heading) effects.push(setMetas.of({ pos: line.from, metas: [meta('heading', { s: sid })] }))
  }
  return [tr, { changes, effects, sequential: true, annotations: Transaction.userEvent.of('input.type') }]
}

/** What Tab and Enter do next at the caret, for the hint: {tab, enter} labels or null. */
export function nextSteps(state, ghost) {
  const sel = state.selection.main
  if (!sel.empty) return null
  const line = state.doc.lineAt(sel.head)
  const m = metaOf(state, line.number)
  if (!atEnd(state) || !lastLineOfElement(state, line.number)) return null
  if (ghost) return { tab: 'Accept', enter: ghost.typed ? 'Accept' : LABEL.action }
  if (isBlank(line.text, m.t)) return { tab: LABEL[TAB_EMPTY[m.t]], enter: m.t === 'action' ? null : LABEL.action }
  if (m.t === 'action' && !m.c && PREFIX_ONLY.test(line.text)) return { tab: 'Place', enter: LABEL.action }
  if (m.t === 'heading') {
    if (PREFIX_ONLY.test(line.text)) return { tab: 'Place', enter: LABEL.action }
    if (headingParts(line.text).time === null) return { tab: 'Time', enter: LABEL.action }
    return { tab: LABEL.action, enter: LABEL.action }
  }
  if (m.t === 'action' && !m.c && elementStart(state, line.number) === line.number && isLoneCue(line.text)) return { tab: LABEL.parenthetical, enter: LABEL.action }
  const next = TAB_NEXT[m.t]
  return { tab: next ? LABEL[next] : null, enter: LABEL[ENTER_NEXT[m.t] || 'action'] }
}
