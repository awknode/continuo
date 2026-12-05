// Find and replace (Ctrl+H; Ctrl+F stays Hermes' own find in page).
//
// A small panel above the page: Find, Replace, previous / next, Replace, Replace all, close.
// Case-insensitive, whole document. Every Replace and Replace all is one undo group
// (Final Draft cannot undo Replace All: SCHREIB-QOL 1.7 / Muss 12). Enter = next,
// Shift+Enter = previous, Esc closes and puts the caret back on the page.
import { StateField, StateEffect, RangeSetBuilder, Transaction } from '@codemirror/state'
import { EditorView, Decoration, showPanel } from '@codemirror/view'
import { isolateHistory } from '@codemirror/commands'

export const setQuery = StateEffect.define()
export const openFind = StateEffect.define()
const MAX_HITS = 5000

export function matches(doc, query) {
  const out = []
  if (!query) return out
  const text = doc.toString().toLowerCase()
  const q = query.toLowerCase()
  let at = text.indexOf(q)
  while (at >= 0 && out.length < MAX_HITS) { out.push({ from: at, to: at + q.length }); at = text.indexOf(q, at + q.length) }
  return out
}

const hit = Decoration.mark({ class: 'sp-find' })
const current = Decoration.mark({ class: 'sp-find sp-find-current' })

export const findField = StateField.define({
  create: () => ({ open: false, query: '', replace: '' }),
  update(value, tr) {
    for (const e of tr.effects) {
      if (e.is(openFind)) value = { ...value, open: e.value }
      if (e.is(setQuery)) value = { ...value, ...e.value }
    }
    return value
  },
  provide: f => [
    showPanel.from(f, v => (v.open ? findPanel : null)),
    EditorView.decorations.compute([f, 'doc', 'selection'], state => {
      const { open, query } = state.field(f)
      if (!open || !query) return Decoration.none
      const sel = state.selection.main
      const b = new RangeSetBuilder()
      for (const m of matches(state.doc, query)) b.add(m.from, m.to, m.from === sel.from && m.to === sel.to ? current : hit)
      return b.finish()
    })
  ]
})

/** Select the next (dir 1) or previous (dir -1) match; false when there is none. */
export function findNext(view, dir = 1) {
  const { query } = view.state.field(findField)
  const all = matches(view.state.doc, query)
  if (!all.length) return false
  const sel = view.state.selection.main
  let pick
  if (dir > 0) pick = all.find(m => m.from >= sel.to && !(m.from === sel.from && m.to === sel.to)) || all[0]
  else pick = [...all].reverse().find(m => m.to <= sel.from) || all[all.length - 1]
  view.dispatch({ selection: { anchor: pick.from, head: pick.to }, scrollIntoView: true, userEvent: 'select.search' })
  return true
}

/** Replace the selected match (or find the next one first). One undo group. */
export function replaceOne(view) {
  const { query, replace } = view.state.field(findField)
  const sel = view.state.selection.main
  if (!query || view.state.sliceDoc(sel.from, sel.to).toLowerCase() !== query.toLowerCase()) return findNext(view, 1)
  view.dispatch({
    changes: { from: sel.from, to: sel.to, insert: replace },
    selection: { anchor: sel.from + replace.length },
    annotations: [isolateHistory.of('full'), Transaction.userEvent.of('input.replace')]
  })
  findNext(view, 1)
  return true
}

/** Replace every match. One undo group; answers the number replaced. */
export function replaceAll(view) {
  const { query, replace } = view.state.field(findField)
  const all = matches(view.state.doc, query)
  if (!all.length) return 0
  view.dispatch({
    changes: all.map(m => ({ from: m.from, to: m.to, insert: replace })),
    annotations: [isolateHistory.of('full'), Transaction.userEvent.of('input.replace.all')]
  })
  return all.length
}

export function openFindPanel(view) {
  const sel = view.state.selection.main
  const picked = sel.empty ? null : view.state.sliceDoc(sel.from, sel.to)
  view.dispatch({ effects: [openFind.of(true), ...(picked && !picked.includes('\n') ? [setQuery.of({ query: picked })] : [])] })
  const input = view.dom.querySelector('.sp-find-panel input[name="find"]')
  if (input) { input.focus(); input.select() }
  return true
}
export function closeFindPanel(view) {
  if (!view.state.field(findField).open) return false
  view.dispatch({ effects: openFind.of(false) })
  view.focus()
  return true
}

function button(label, title, run) {
  const b = document.createElement('button')
  b.type = 'button'
  b.textContent = label
  b.title = title
  b.className = 'sp-find-btn'
  b.addEventListener('mousedown', e => e.preventDefault())
  b.addEventListener('click', run)
  return b
}

function findPanel(view) {
  const dom = document.createElement('div')
  dom.className = 'sp-find-panel'
  dom.setAttribute('role', 'search')
  const field = (name, placeholder) => {
    const input = document.createElement('input')
    input.name = name
    input.placeholder = placeholder
    input.setAttribute('aria-label', placeholder)
    input.spellcheck = false
    input.value = view.state.field(findField)[name === 'find' ? 'query' : 'replace']
    input.addEventListener('input', () => view.dispatch({ effects: setQuery.of(name === 'find' ? { query: input.value } : { replace: input.value }) }))
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); if (name === 'replace' && !e.shiftKey) replaceOne(view); else findNext(view, e.shiftKey ? -1 : 1) }
      if (e.key === 'Escape') { e.preventDefault(); closeFindPanel(view) }
    })
    return input
  }
  const find = field('find', 'Find')
  const replace = field('replace', 'Replace')
  const count = document.createElement('span')
  count.className = 'sp-find-count'
  dom.append(find, count,
    button('↑', 'Previous match (Shift+Enter)', () => findNext(view, -1)),
    button('↓', 'Next match (Enter)', () => findNext(view, 1)),
    replace,
    button('Replace', 'Replace this match (Enter in Replace)', () => replaceOne(view)),
    button('Replace all', 'Replace every match (one undo step)', () => replaceAll(view)),
    button('×', 'Close (Esc)', () => closeFindPanel(view)))
  const sync = state => {
    const { query } = state.field(findField)
    const n = query ? matches(state.doc, query).length : 0
    count.textContent = query ? String(n) : ''
  }
  sync(view.state)
  return { dom, top: true, update: u => sync(u.state) }
}

export const findTheme = EditorView.theme({
  '.cm-panels': { backgroundColor: 'var(--fw-row-sel, transparent)', color: 'var(--ui-text-primary, inherit)' },
  '.cm-panels-top': { borderBottom: '1px solid var(--fw-line, transparent)' },
  '.sp-find-panel': { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px', padding: '4px 8px', fontFamily: 'var(--sp-ui-font, sans-serif)', fontSize: '.75rem' },
  '.sp-find-panel input': { minHeight: '1.5rem', boxSizing: 'border-box', width: '14em', maxWidth: '40%', padding: '0 6px', border: '1px solid var(--fw-line-strong, currentColor)', borderRadius: 'var(--sp-r)', background: 'var(--fw-track, transparent)', color: 'inherit', font: 'inherit' },
  '.sp-find-btn': { minHeight: '1.5rem', minWidth: '1.5rem', padding: '0 6px', border: '1px solid var(--fw-line-strong, currentColor)', borderRadius: 'var(--sp-r)', background: 'transparent', color: 'inherit', font: 'inherit', cursor: 'pointer' },
  '.sp-find-btn:hover': { background: 'var(--fw-hover, transparent)' },
  '.sp-find-count': { minWidth: '3ch', color: 'var(--ui-text-tertiary, inherit)', fontSize: '.6875rem' }
})

export const find = [findField, findTheme]
