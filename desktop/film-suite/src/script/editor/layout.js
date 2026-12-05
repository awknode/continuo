// The page: element columns, space before elements, page breaks with (MORE)/(CONT'D), page
// numbers, dual dialogue side by side, the grey proposal and the "⇥ X · ↵ Y" hint.
//
// Geometry (US Letter, Courier 12 = 10 characters per inch, 6 lines per inch): the page is
// 85ch wide (8.5in) with 15ch left and 10ch right margin, so the text block is 60ch; element
// columns are in ch from the left margin (pages.js CPL: Character 22ch in / 40 wide, Dialogue
// 10ch / 35, Parenthetical 16ch / 25, Transition right / 20). One printed line = 1 line-height.
// The page breaks come from paginate() in pages.js, the same rules as derived.pages.
import { StateField, StateEffect, RangeSetBuilder, EditorState } from '@codemirror/state'
import { EditorView, Decoration, WidgetType } from '@codemirror/view'
import { metaField, printed } from './model.js'
import { paginate, metricsFor, pageSize, autoContd, CONTD, SPACE_BEFORE } from './pages.js'
import { ghostField } from './complete.js'
import { nextSteps } from './flow.js'

const lineClass = {}
for (const t of ['heading', 'action', 'character', 'parenthetical', 'dialogue', 'transition', 'shot', 'centered', 'lyric', 'page_break']) {
  for (const sb of [0, 1, 2]) lineClass[`${t}:${sb}`] = Decoration.line({ class: `sp-el sp-${t} sp-sb${sb}`, attributes: t === 'character' ? { spellcheck: 'false', 'data-el': t } : { 'data-el': t } })
}
const dualLine = Decoration.line({ class: 'sp-dual-edit' })

// The document's page size (charter decision 4): 'letter' (default) or 'a4', set from the
// stored script (page_size) by the page; the page breaks, the lines per page and the page's
// right margin follow it (pages.js PAGE_SIZES, the same table as pages.py and the PDF).
export const setPageSize = StateEffect.define()
export const pageSizeField = StateField.define({
  create: () => 'letter',
  update: (value, tr) => { for (const e of tr.effects) if (e.is(setPageSize)) value = pageSize(e.value); return value }
})

class BreakWidget extends WidgetType {
  constructor(page, ended, more, first, lines) { super(); this.page = page; this.ended = ended; this.more = more; this.first = first; this.lines = lines }
  eq(o) { return o.page === this.page && o.ended === this.ended && o.more === this.more && o.first === this.first && o.lines === this.lines }
  toDOM() {
    const el = document.createElement('div')
    el.className = 'sp-break'
    el.setAttribute('data-page', String(this.page))
    el.setAttribute('aria-hidden', 'true')
    // The rest of the page above (its unused lines), the bottom margin, the gap, the next top margin.
    const rest = Math.max(0, this.lines - this.ended - (this.more ? 1 : 0))
    const more = this.more ? `<div class="sp-more">(MORE)</div>` : ''
    el.innerHTML = `${more}<div class="sp-rest" style="height:${rest}em"></div><div class="sp-gap"><div class="sp-num">${this.page}.</div></div>` +
      (this.more ? `<div class="sp-contd">${escape(this.more)} (CONT'D)</div>` : '')
    return el
  }
  get estimatedHeight() { return -1 }
  ignoreEvent() { return true }
}
const escape = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

// The rest of the last page: its unused lines down to the bottom margin (content padding).
class EndWidget extends WidgetType {
  constructor(used, lines) { super(); this.used = used; this.lines = lines }
  eq(o) { return o.used === this.used && o.lines === this.lines }
  toDOM() {
    const el = document.createElement('div')
    el.className = 'sp-end'
    el.setAttribute('aria-hidden', 'true')
    el.style.height = `${Math.max(0, this.lines - this.used)}em`
    return el
  }
  ignoreEvent() { return true }
}

class GhostWidget extends WidgetType {
  constructor(text) { super(); this.text = text }
  eq(o) { return o.text === this.text }
  toDOM() { const el = document.createElement('span'); el.className = 'sp-ghost'; el.textContent = this.text; el.setAttribute('aria-hidden', 'true'); return el }
  ignoreEvent() { return true }
}

// The automatic (CONT'D) of a repeated speaker (pages.js autoContd): printed, never in the text.
class ContdWidget extends WidgetType {
  eq() { return true }
  toDOM() { const el = document.createElement('span'); el.className = 'sp-auto-contd'; el.textContent = CONTD; return el }
  ignoreEvent() { return true }
}
const contdWidget = Decoration.widget({ widget: new ContdWidget(), side: 1 })

// Locked scene numbers on the sheet (SCR-060): left and right of the heading's first line where pdf.py prints them
// (NUMBER_LEFT 72 pt = 5ch left of the text block, NUMBER_RIGHT 549 pt = 1.25ch right of it); when the margins are
// narrower (decision 15) the number stays on the paper. Decoration only: the text and the export never change.
export const setSceneNumbers = StateEffect.define()
export const sceneNumbersField = StateField.define({
  create: () => ({}),
  update: (value, tr) => { for (const e of tr.effects) if (e.is(setSceneNumbers)) return e.value || {}; return value }
})
// p13b-scr (HER-005): the scene Hermes changed carries a neutral "H" in the left paper margin of its heading (Cut's
// tlv-hmark / tli-who idiom, Final Draft's revision mark in the margin; never the accent). Decoration only.
export const setHermesMark = StateEffect.define()
export const hermesMarkField = StateField.define({
  create: () => null,
  update: (value, tr) => { for (const e of tr.effects) if (e.is(setHermesMark)) return e.value || null; return value }
})
// p14-sam (HER-050): the mark is Hermes' own (the Nous Girl, shared/ui/hermes-mark.js), 18 px, never the letter H.
// The page hands the editor the shared mark (shared/ui/hermes-mark.js hermesMarkElement) with setHermesMark: the
// lazily loaded editor imports no shared UI module, so the shared bundle stays apart from the CodeMirror code.
let markElement = null
export function useHermesMarkElement(make) { if (typeof make === 'function') markElement = make }
class HermesMarkWidget extends WidgetType {
  constructor(scene, at, digits) { super(); this.scene = scene; this.at = at; this.digits = digits }
  eq(o) { return o.scene === this.scene && o.at === this.at && o.digits === this.digits }
  toDOM() {
    const props = { at: this.at, testid: 'script-heading-hmark', className: 'sp-hmark' }
    const el = markElement ? markElement(props) : document.createElement('img')
    if (!markElement) { el.className = 'sp-hmark'; el.setAttribute('data-testid', props.testid); el.setAttribute('role', 'img'); el.setAttribute('aria-label', `Changed by Hermes ${this.at}`); el.title = `Changed by Hermes ${this.at}` }
    el.setAttribute('data-scene', this.scene)
    el.style.setProperty('--sp-n', String(this.digits))
    return el
  }
  ignoreEvent() { return true }
}
class NumberWidget extends WidgetType {
  constructor(number, side) { super(); this.number = number; this.side = side }
  eq(o) { return o.number === this.number && o.side === this.side }
  toDOM() {
    const el = document.createElement('span')
    el.className = 'sp-snum sp-snum-' + this.side
    el.style.setProperty('--sp-n', String(this.number.length))
    el.textContent = this.number
    el.setAttribute('aria-hidden', 'true')
    el.setAttribute('data-number', this.number)
    return el
  }
  ignoreEvent() { return true }
}

class HintWidget extends WidgetType {
  constructor(text) { super(); this.text = text }
  eq(o) { return o.text === this.text }
  toDOM() { const el = document.createElement('span'); el.className = 'sp-hint'; el.textContent = this.text; el.setAttribute('aria-hidden', 'true'); return el }
  ignoreEvent() { return true }
}

class DualWidget extends WidgetType {
  constructor(columns, line) { super(); this.columns = columns; this.line = line }
  eq(o) { return JSON.stringify(o.columns) === JSON.stringify(this.columns) }
  toDOM(view) {
    const el = document.createElement('div')
    el.className = 'sp-dual'
    for (const column of this.columns) {
      const col = document.createElement('div')
      col.className = 'sp-dual-col'
      for (const e of column) { const p = document.createElement('div'); p.className = `sp-d-${e.type}`; p.textContent = e.text; col.appendChild(p) }
      el.appendChild(col)
    }
    el.addEventListener('mousedown', event => { event.preventDefault(); view.dispatch({ selection: { anchor: view.state.doc.line(this.line).from } }); view.focus() })
    return el
  }
  ignoreEvent(event) { return event.type !== 'mousedown' }
}

/** The page layout of the document: {size, lines, pages, breaks: [{line, page, ended, more}],
 *  contd: [line of a cue with the automatic (CONT'D)], lastPageLines}. */
export function pageLayout(state) {
  const scenes = printed(state)
  const size = state.field(pageSizeField, false) || 'letter'
  const m = metricsFor(size)
  // A page break after everything tells the lines used on the last page (`ended`).
  const all = scenes.map(s => ({ id: s.sid, elements: s.elements }))
  const probe = paginate(all.concat([{ id: null, elements: [{ type: 'page_break', text: '===' }] }]), m)
  const result = paginate(all, m)
  const contd = []
  for (const key of autoContd(all)) {
    const [s, e] = key.split(':').map(Number)
    const line = scenes[s] ? scenes[s].lineOf(e, 0) : null
    if (line) contd.push(line)
  }
  const tail = probe.breaks.length > result.breaks.length ? probe.breaks[probe.breaks.length - 1].ended : 0
  const breaks = []
  for (const b of result.breaks) {
    const [s, e, u] = b.at
    const line = scenes[s] ? scenes[s].lineOf(e, u) : null
    if (line) breaks.push({ line, page: b.page, ended: b.ended, more: b.more, within: b.within })
  }
  return { size, lines: m.lines, pages: result.pages, breaks, contd: contd.sort((a, b) => a - b), scenes: result.scenes, lastPageLines: tail }
}

function dualGroups(state) {
  const metas = state.field(metaField)
  const groups = []
  let n = 1
  while (n <= metas.length) {
    if (metas[n - 1].d && metas[n - 1].t === 'character') {
      const from = n
      let cues = 0
      while (n <= metas.length && metas[n - 1].d && (metas[n - 1].t !== 'character' || ++cues <= 2)) n++
      groups.push({ from, to: n - 1 })
      continue
    }
    n++
  }
  return groups
}

function build(state) {
  const metas = state.field(metaField)
  const doc = state.doc
  const layout = pageLayout(state)
  const breakAt = new Map(layout.breaks.map(b => [b.line, b]))
  const contdAt = new Set(layout.contd)
  const caret = doc.lineAt(state.selection.main.head).number
  const duals = dualGroups(state).filter(g => caret < g.from || caret > g.to)
  const dualAt = new Map(duals.map(g => [g.from, g]))
  const ghost = state.field(ghostField).ghost
  const numbersNow = state.field(sceneNumbersField, false) || {}
  const hmark = state.field(hermesMarkField, false)
  const steps = state.selection.main.empty ? nextSteps(state, ghost) : null
  const b = new RangeSetBuilder()
  let topOfPage = true
  let n = 1
  while (n <= doc.lines) {
    const line = doc.line(n)
    const m = metas[n - 1]
    const br = breakAt.get(n)
    if (br) { b.add(line.from, line.from, Decoration.widget({ widget: new BreakWidget(br.page, br.ended, br.more ? br.more : null, n, layout.lines), block: true, side: -1 })); topOfPage = true }
    const dual = dualAt.get(n)
    if (dual) {
      const columns = []
      for (let k = dual.from; k <= dual.to; k++) {
        const mk = metas[k - 1]
        if (mk.t === 'character') columns.push([])
        const column = columns[columns.length - 1]
        const text = doc.line(k).text
        if (mk.c && column.length) column[column.length - 1].text += '\n' + text
        else column.push({ type: mk.t, text })
      }
      b.add(line.from, doc.line(dual.to).to, Decoration.replace({ widget: new DualWidget(columns, dual.from), block: true }))
      n = dual.to + 1
      topOfPage = false
      continue
    }
    const sb = m.c ? 0 : (topOfPage ? 0 : (SPACE_BEFORE[m.t] ?? 1))
    if (m.d) b.add(line.from, line.from, dualLine)
    b.add(line.from, line.from, lineClass[`${m.t}:${sb}`] || lineClass['action:1'])
    // Sorted before the scene number widgets (side -2/-1): RangeSetBuilder takes ranges in startSide order.
    if (hmark && m.s === hmark.scene && m.t === 'heading' && !m.c) b.add(line.from, line.from, Decoration.widget({ widget: new HermesMarkWidget(hmark.scene, hmark.at, String(numbersNow[m.s] || '').length), side: -3 }))
    const sceneNumber = m.s && m.t === 'heading' && !m.c ? numbersNow[m.s] : null
    if (sceneNumber) {
      b.add(line.from, line.from, Decoration.widget({ widget: new NumberWidget(sceneNumber, 'l'), side: -2 }))
      b.add(line.from, line.from, Decoration.widget({ widget: new NumberWidget(sceneNumber, 'r'), side: -1 }))
    }
    if (line.text.trim() || m.t !== 'action') topOfPage = false
    if (contdAt.has(n)) b.add(line.to, line.to, contdWidget)
    if (n === caret) {
      if (ghost && ghost.line === n) b.add(ghost.from, ghost.from, Decoration.widget({ widget: new GhostWidget(ghost.rest), side: 1 }))
      if (steps && (steps.tab || steps.enter)) {
        const text = [steps.tab ? `⇥ ${steps.tab}` : '', steps.enter ? `↵ ${steps.enter}` : ''].filter(Boolean).join(' · ')
        b.add(line.to, line.to, Decoration.widget({ widget: new HintWidget(text), side: 2 }))
      }
    }
    n++
  }
  b.add(doc.length, doc.length, Decoration.widget({ widget: new EndWidget(layout.lastPageLines, layout.lines), block: true, side: 1 }))
  return { deco: b.finish(), layout }
}

export const layoutField = StateField.define({
  create: state => build(state),
  update: (value, tr) => (tr.docChanged || tr.selection || tr.effects.length || tr.startState.field(metaField) !== tr.state.field(metaField) ? build(tr.state) : value),
  provide: f => EditorView.decorations.from(f, v => v.deco)
})
export const layoutOf = state => state.field(layoutField).layout

export const pageTheme = EditorView.theme({
  '&': { fontFamily: '"Courier Prime", "Courier New", Courier, monospace', fontSize: 'inherit', lineHeight: '1', backgroundColor: 'transparent', color: 'inherit' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'inherit', lineHeight: 'inherit', overflowX: 'auto' },
  '.cm-content': { flex: 'none', width: 'calc(60ch + var(--sp-ml) + var(--sp-mr))', boxSizing: 'border-box', padding: 'var(--sp-mt) var(--sp-mr) var(--sp-mt) var(--sp-ml)', margin: '0 auto', background: 'var(--sp-paper)', color: 'var(--sp-ink)', caretColor: 'var(--sp-ink)', fontVariantLigatures: 'none' },
  '.cm-line': { padding: '0', lineHeight: '1', position: 'relative' },
  '.cm-cursor': { borderLeftColor: 'var(--sp-ink)' },
  // Widgets (hint, proposal) never change a line's height: one printed line stays 1em.
  '.cm-line .cm-widgetBuffer': { verticalAlign: 'top' },
  '.sp-sb1': { paddingTop: '1em' },
  '.sp-sb2': { paddingTop: '2em' },
  '.sp-heading, .sp-character, .sp-transition, .sp-shot': { textTransform: 'none' },
  '.sp-heading': { fontWeight: 'normal' },
  '.sp-character': { paddingLeft: '22ch' },
  '.sp-dialogue, .sp-lyric': { paddingLeft: '10ch', paddingRight: '15ch' },
  '.sp-parenthetical': { paddingLeft: '16ch', paddingRight: '19ch' },
  '.sp-transition': { paddingLeft: '40ch', textAlign: 'right' },
  '.sp-centered': { textAlign: 'center' },
  '.sp-lyric': { fontStyle: 'italic' },
  '.sp-ghost': { color: 'var(--sp-faint)' },
  '.sp-snum': { position: 'absolute', whiteSpace: 'pre', pointerEvents: 'none', userSelect: 'none' },
  // Anchored to the heading's own left edge (the paper margin is >= 2ch at every width, decision 15; --sp-ml is a cqw
  // expression and resolves against another container inside a line): 1.6ch at most + .3ch gap always fits. No `top`:
  // like .sp-snum it keeps its static position on the text line (top would count from the space-before padding).
  // p14-sam (HER-050): the mark (--fw-hmark, 14 px) sits in the paper's left margin, its right edge .5ch before the
  // heading text (it touched "EXT." before), centred on the heading's text line, when the margin holds the left scene
  // number, a .3ch gap and the mark (--sp-hneed); in a narrower margin it sits in the heading's space before instead,
  // at the heading's x, its bottom .75ch above the text (the glyph box overhangs the 1em line). The switch is a CSS step: clamp(lo, (room - need) * 1000, hi).
  '.sp-hmark': { '--sp-hm': 'var(--fw-hmark, .875rem)', '--sp-hneed': 'calc(var(--sp-hm) + .8ch + var(--sp-n, 2) * 1ch)', '--sp-hroom': 'min(5ch, var(--sp-ml))', position: 'absolute', left: 'calc(-1 * (var(--sp-hm) + .5ch) + clamp(0px, (var(--sp-hneed) - var(--sp-hroom)) * 1000, var(--sp-hm) + .5ch))', marginTop: 'calc((1em - var(--sp-hm)) / 2 + clamp(-1 * ((1em + var(--sp-hm)) / 2 + .75ch), (var(--sp-hroom) - var(--sp-hneed)) * 1000, 0px))', width: 'var(--sp-hm)', height: 'var(--sp-hm)', display: 'inline-block', verticalAlign: 'top', cursor: 'default' },
  '.sp-snum-l': { left: 'calc(-1 * min(5ch, var(--sp-ml)))' },
  '.sp-snum-r': { left: 'calc(60ch + max(0px, min(1.25ch, var(--sp-mr) - var(--sp-n) * 1ch)))' },
  '.sp-hint': { position: 'absolute', marginLeft: '2ch', whiteSpace: 'nowrap', color: 'var(--sp-hint)', fontFamily: 'var(--sp-ui-font, sans-serif)', fontSize: '.6875rem', lineHeight: 'inherit', pointerEvents: 'none' },
  '.sp-break': { margin: '0 calc(-1 * var(--sp-mr)) 0 calc(-1 * var(--sp-ml))', position: 'relative' },
  '.sp-more': { paddingLeft: 'calc(var(--sp-ml) + 22ch)', height: '1em' },
  '.sp-gap': { position: 'relative', height: 'calc(var(--sp-mt) * 2 + var(--sp-gap))', background: 'linear-gradient(var(--sp-paper) 0, var(--sp-paper) var(--sp-mt), var(--sp-desk) var(--sp-mt), var(--sp-desk) calc(var(--sp-mt) + var(--sp-gap)), var(--sp-paper) calc(var(--sp-mt) + var(--sp-gap)))' },
  // The page number of the NEXT page, top right where pdf.py prints it (charter Script decision 12): right-aligned
  // at the text block's right edge, baseline 36 + 12 pt = 4 lines below the page top, i.e. 2 lines above the
  // end of that page's top margin (the end of the gap).
  '.sp-num': { position: 'absolute', right: 'var(--sp-mr)', bottom: 'calc(var(--sp-mt) - 4em)', height: '1em', lineHeight: '1' },
  '.sp-contd': { paddingLeft: 'calc(var(--sp-ml) + 22ch)', height: '1em' },
  '.sp-dual': { display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: '2ch', paddingTop: '1em', cursor: 'text' },
  '.sp-dual-col > .sp-d-character': { paddingLeft: '8ch' },
  '.sp-dual-col > .sp-d-parenthetical': { paddingLeft: '3ch' },
  '.sp-dual-col > div': { whiteSpace: 'pre-wrap' },
  '.sp-find': { backgroundColor: 'var(--sp-find)' },
  '.sp-find-current': { outline: '1px solid var(--sp-ink)' }
})

export const layout = [pageSizeField, sceneNumbersField, hermesMarkField, layoutField, pageTheme, EditorState.allowMultipleSelections.of(false)]
