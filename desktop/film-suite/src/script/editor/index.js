// The screenplay editor (lane w1-editor): one scene or the whole script as a real page.
//
//   const editor = createScriptEditor({ parent, rest, projectRef, sceneIds })
//   await editor.load()        // reads continuo_script_read, shows the scenes
//   editor.view                // the CodeMirror EditorView
//   editor.actions.*           // every key command by name (the page lane wires them to the
//                              // Hermes palette and the module bridge; Hermes itself writes
//                              // through the continuo_script_* verbs and lands via refresh())
//   editor.destroy()
//   onCaret({scene, element})  // the Script page: caret scene id and element type, per change
//   editor.actions.goToScene(id) / setTypewriter(on)   // scene list click; typewriter scrolling
//
// Keys (SCHREIB-QOL §4b, none of Hermes' Ctrl keys): Enter / Tab / Shift+Tab / Shift+Enter
// element flow, Alt+1..7 element (digit row, never with Ctrl = AltGr), Alt+D dual dialogue,
// Alt+↑/↓ previous/next scene, Ctrl+H find and replace, Ctrl+Shift+V paste Fountain as (⌘ for Ctrl on a Mac)
// elements, Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z undo/redo, Esc closes a proposal or the find bar.
import { Compartment, EditorState, EditorSelection, Prec, Transaction } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { history, historyKeymap, defaultKeymap, undo, redo, undoDepth, redoDepth, isolateHistory } from '@codemirror/commands'
import { metaField, invertMetas, metaOf, setMetas, scenesOf, sceneFountain, linesOf, elementStart, elementEnd } from './model.js'
import { enter, softBreak, tab, backTab, setElement, typingFilter, ALT_DIGIT } from './flow.js'
import { completion, ghostOf, acceptGhost, dismissGhost, setExtraNames, skipContd } from './complete.js'
import { layout, layoutOf, setPageSize, pageSizeField, setSceneNumbers, sceneNumbersField, setHermesMark, hermesMarkField, useHermesMarkElement } from './layout.js'
import { emphasis } from './marks.js'
import { review, reviewField, reviewList, setReview, setReviewCurrent, docTextOf } from './review.js'
import { characters } from './characters.js'
import { find, openFindPanel, closeFindPanel, findNext, replaceAll, replaceOne, setQuery, findField } from './find.js'
import { createSync } from './sync.js'
import { readPasted, speakerOf } from './fountain.js'
import { IS_MAC, modKey } from '../../shared/util/keys.js'

export const UNDO_GROUP_MS = 500

/** Alt+D: make the speech at the caret and the next one dual dialogue, or undo that. */
export function toggleDual(view) {
  const { state } = view
  const metas = state.field(metaField)
  const n = state.doc.lineAt(state.selection.main.head).number
  const speech = k => {
    let a = elementStart(state, k)
    while (a > 1 && metas[a - 1].t !== 'character' && ['dialogue', 'parenthetical'].includes(metas[a - 1].t)) a = elementStart(state, a - 1)
    if (metas[a - 1].t !== 'character') return null
    let b = a
    while (b < metas.length && (metas[b].c || ['dialogue', 'parenthetical'].includes(metas[b].t))) b++
    return { from: a, to: b }
  }
  const here = speech(n)
  if (!here) return true
  let pair
  if (metas[here.from - 1].d) {
    // Off: both speeches of this pair.
    let a = here.from, b = here.to
    while (a > 1 && metas[a - 2].d) a--
    while (b < metas.length && metas[b].d) b++
    pair = { from: a, to: b, on: false }
  } else {
    const next = here.to < metas.length && metas[here.to].t === 'character' ? speech(here.to + 1) : null
    const prev = !next && here.from > 1 ? speech(here.from - 1) : null
    if (next) pair = { from: here.from, to: next.to, on: true }
    else if (prev && !metas[prev.from - 1].d) pair = { from: prev.from, to: here.to, on: true }
    else return true
  }
  const out = metas.slice(pair.from - 1, pair.to).map(m => ({ ...m, d: pair.on, a: false }))
  view.dispatch({ effects: setMetas.of({ pos: state.doc.line(pair.from).from, metas: out }), userEvent: 'input.flow' })
  return true
}

/** Alt+↑ / Alt+↓: caret to the heading of the previous / next scene. */
export function goScene(view, dir) {
  const scenes = scenesOf(view.state)
  const n = view.state.doc.lineAt(view.state.selection.main.head).number
  const i = scenes.findIndex(s => n >= s.from && n <= s.to)
  const target = dir < 0 ? (n > scenes[i].from ? scenes[i] : scenes[i - 1]) : scenes[i + 1]
  if (!target) return true
  view.dispatch({ selection: { anchor: view.state.doc.line(target.from).from }, scrollIntoView: true, userEvent: 'select' })
  return true
}

/** Fountain text -> elements at the caret (one undo group). New headings start new scenes. */
export function pasteFountain(view, text) {
  const scenes = readPasted(text)
  const lines = [], metas = []
  for (const scene of scenes) { const part = linesOf(scene); lines.push(...part.lines); metas.push(...part.metas) }
  if (!lines.length) return false
  const { state } = view
  const sel = state.selection.main
  const line = state.doc.lineAt(sel.from)
  const empty = !line.text.trim() && sel.empty
  const from = empty ? line.from : state.doc.lineAt(sel.to).to
  const to = empty ? line.to : from
  const insert = (empty ? '' : '\n') + lines.join('\n')
  view.dispatch({
    changes: { from, to: Math.max(to, empty ? line.to : to), insert },
    effects: setMetas.of({ pos: from + (empty ? 0 : 1), metas }),
    selection: EditorSelection.cursor(from + insert.length),
    annotations: [Transaction.userEvent.of('input.paste.fountain')], scrollIntoView: true
  })
  return true
}

/** Caret to the heading of the scene with this id (scene list click). */
export function goToScene(view, sid) {
  const target = scenesOf(view.state).find(s => s.sid === sid)
  if (!target) return false
  const at = view.state.doc.line(target.from).from
  // The heading lands one top margin (6 lines) below the view's top, like the top of a page.
  const line = parseFloat(view.dom.ownerDocument.defaultView.getComputedStyle(view.contentDOM).fontSize) || 16
  view.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: 'start', yMargin: 6 * line }), userEvent: 'select' })
  return true
}

/** The caret to the first cue of `name` in scene `sid` (the inspector's character chip), the line in the middle. */
export function goToCue(view, sid, name) {
  const target = scenesOf(view.state).find(s => s.sid === sid)
  if (!target) return false
  const want = String(name || '').toUpperCase()
  const cue = target.elements.find(e => e.type === 'character' && speakerOf(e.text) === want)
  if (!cue) return false
  const at = view.state.doc.line(cue.lines[0]).from
  view.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: 'center' }), userEvent: 'select' })
  return true
}

/** Typewriter scrolling: every typed or moved caret keeps its line at about one third of the view's height
 *  (SCR-022, the artist's words; a Hermes step or a load does not scroll). The scroller gets room below the last line.
 *  CodeMirror only knows start/center/end, so the typewriter's own scroll request carries a mark its handler answers. */
const TYPEWRITER_MARK = 0.3125
export const typewriterScrolling = [
  EditorState.transactionExtender.of(tr => {
    const event = tr.annotation(Transaction.userEvent)
    if (!event || event === 'hermes' || event === 'select.pointer' || !(tr.docChanged || tr.selection)) return null
    return { effects: EditorView.scrollIntoView(tr.newSelection.main.head, { y: 'center', yMargin: TYPEWRITER_MARK }) }
  }),
  EditorView.scrollHandler.of((view, range, target) => {
    if (target.yMargin !== TYPEWRITER_MARK) return false
    // The handler runs inside the update; the layout is read in the next measure, then the scroller moves.
    view.requestMeasure({
      key: TYPEWRITER_MARK,
      read: v => {
        const rect = v.coordsAtPos(range.head, range.assoc || 1)
        return rect ? (rect.top + rect.bottom) / 2 - (v.scrollDOM.getBoundingClientRect().top + v.scrollDOM.clientHeight / 3) : 0
      },
      write: (by, v) => { if (Math.abs(by) >= 1) v.scrollDOM.scrollTop += by }
    })
    return true
  }),
  EditorView.editorAttributes.of({ class: 'sp-typewriter' })
]

function altDigit(event) {
  if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return null
  const m = /^Digit([1-7])$/.exec(event.code || '')
  return m ? ALT_DIGIT[Number(m[1]) - 1] : null
}

export function editorExtensions({ onDocChange = () => {}, onSelection = () => {}, fountainPaste }) {
  return [
    history({ newGroupDelay: UNDO_GROUP_MS }),
    metaField, invertMetas,
    EditorState.transactionFilter.of(typingFilter),
    completion, layout, emphasis, characters, find, review,
    EditorView.lineWrapping,
    EditorView.contentAttributes.of({ spellcheck: 'true', autocorrect: 'off', autocapitalize: 'off', 'aria-label': 'Screenplay', 'aria-multiline': 'true' }),
    Prec.highest(EditorView.domEventHandlers({
      keydown(event, view) {
        const type = altDigit(event)
        if (type) { event.preventDefault(); return setElement(view, type) }
        if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && event.code === 'KeyD') { event.preventDefault(); return toggleDual(view) }
        // Ctrl+Shift+V (⇧⌘V on a Mac): the paste event that follows reads Fountain (an empty one keeps it armed).
        if (modKey(event) && event.shiftKey && !event.altKey && event.code === 'KeyV') { fountainPaste.armed = Date.now(); return false }
        if (![IS_MAC ? 'Meta' : 'Control', 'Shift'].includes(event.key)) fountainPaste.armed = 0
        return false
      },
      paste(event, view) {
        if (!fountainPaste.armed || Date.now() - fountainPaste.armed > 2000) { fountainPaste.armed = 0; return false }
        const text = event.clipboardData ? event.clipboardData.getData('text/plain') : ''
        if (!text) return false
        fountainPaste.armed = 0
        event.preventDefault()
        return pasteFountain(view, text)
      }
    })),
    Prec.high(keymap.of([
      { key: 'Enter', run: view => (ghostOf(view.state) ? acceptOrEnd(view) : enter(view)), shift: softBreak },
      { key: 'Tab', run: view => (ghostOf(view.state) ? acceptGhost(view) : tab(view)), shift: backTab },
      { key: 'Escape', run: view => { if (closeFindPanel(view)) return true; if (ghostOf(view.state)) { view.dispatch({ effects: dismissGhost.of(null) }); return true } return false } },
      { key: 'Alt-ArrowUp', run: view => goScene(view, -1) },
      { key: 'Alt-ArrowDown', run: view => goScene(view, 1) },
      { key: 'Mod-h', run: openFindPanel, preventDefault: true },
      { key: 'Mod-y', run: redo, preventDefault: true }
    ])),
    keymap.of([...historyKeymap, ...defaultKeymap.filter(b => !/^(Alt-Arrow|Mod-Enter|Mod-\[|Mod-\]|Mod-Alt|Shift-Mod-k|Mod-i|Mod-\/|Alt-A)/.test(b.key || ''))]),
    EditorView.updateListener.of(update => {
      if (update.docChanged || update.transactions.some(tr => tr.startState.field(metaField) !== tr.state.field(metaField))) onDocChange(update)
      if (update.selectionSet) onSelection(update)
    })
  ]
}

// Enter with a proposal: a typed prefix is accepted (and the flow goes on), the guessed
// partner on an empty cue is declined: the cue becomes Action (SCHREIB-QOL §3 decision).
function acceptOrEnd(view) {
  const ghost = ghostOf(view.state)
  if (ghost.typed) { acceptGhost(view); return enter(view) }
  return enter(view)
}

const WRAP_CSS = `
.sp-editor{container-type:inline-size;position:relative;display:flex;flex-direction:column;min-height:0;height:100%;
  --sp-paper:var(--ui-bg-editor,var(--fw-track));--sp-desk:var(--ui-bg-chrome);--sp-ink:var(--ui-text-primary);
  /* The character tier (p13-scr, SCR-009): the page ink at full opacity, set bold on cues and introductions. */
  --sp-cue:var(--sp-ink);}
@supports (color:rgb(from red r g b / 1)){.sp-editor{--sp-cue:rgb(from var(--sp-ink) r g b / 1)}}
.sp-editor{
  --sp-faint:var(--ui-text-quaternary,var(--ui-text-tertiary));--sp-hint:var(--ui-text-tertiary);--sp-find:color-mix(in srgb,var(--ui-accent) 32%,transparent);
  --sp-r:3px;--sp-mt:6em;--sp-gap:1rem;background:var(--sp-desk);
  /* The page is 85ch (Courier 12 = 8.5in). Never below 12 px: when 85ch do not fit, the
     margins shrink first (left:right stays 15:10) and the 60ch text block, its line and page
     breaks stay those of the PDF page; only below 60ch + 1rem does the page scroll sideways. */
  --sp-font:max(12px,min(1rem,calc((100cqw - 1rem) / 51)));
  --sp-ml:clamp(2ch,calc((100cqw - 1rem - 60ch) * .6),15ch);--sp-mr:clamp(2ch,calc((100cqw - 1rem - 60ch) * .4),10ch)}
/* A4 (pages.js PAGE_SIZES): 8.27 in wide, the same left margin and columns, the 60ch Action
   line kept; the right margin is 0.77 in (7.7ch) instead of 1 in. */
.sp-editor[data-page-size="a4"]{--sp-mr:clamp(2ch,calc((100cqw - 1rem - 60ch) * .4),7.7ch)}
.sp-editor .cm-editor{flex:1;min-height:0;font-size:var(--sp-font)}
.sp-editor .cm-editor .cm-scroller{padding:var(--sp-gap) 0}
.sp-status{min-height:1.5rem;display:flex;align-items:center;gap:6px;padding:0 8px;font:.6875rem var(--sp-ui-font,sans-serif);color:var(--ui-text-tertiary)}
.sp-status:empty{display:none}
.sp-status button{min-height:1.5rem;padding:0 6px;border:1px solid var(--fw-line-strong);border-radius:var(--sp-r);background:transparent;color:var(--ui-text-secondary);font:inherit;cursor:pointer}
.sp-status button:hover{background:var(--fw-hover)}
.sp-editor .sp-dual-edit{box-shadow:inset 2px 0 0 var(--sp-faint)}
.sp-editor .cm-editor.sp-typewriter .cm-scroller{padding-bottom:67vh}
`

let cssDone = false
function injectCss(doc) {
  if (cssDone && doc.querySelector('style[data-sp-editor]')) return
  const style = doc.createElement('style')
  style.setAttribute('data-sp-editor', '')
  style.textContent = WRAP_CSS
  doc.head.appendChild(style)
  cssDone = true
}

/**
 * Mount the editor. `rest(url, {method, body})` is the plugin's REST door (ctx.rest);
 * `sceneIds` limits it to those scenes (one scene: [id]); omit for the whole script.
 */
export function createScriptEditor({ parent, rest, projectRef, sceneIds = null, extraNames = [], onStatus = () => {}, onCaret = () => {}, onLayout = () => {}, onHandEdit = () => {} }) {
  const doc = parent.ownerDocument
  injectCss(doc)
  const root = doc.createElement('div')
  root.className = 'sp-editor'
  root.setAttribute('data-page-size', 'letter')
  const status = doc.createElement('div')
  status.className = 'sp-status'
  status.setAttribute('role', 'status')
  status.setAttribute('aria-live', 'polite')
  parent.appendChild(root)
  let sync = null
  const fountainPaste = { armed: 0 }
  const typewriter = new Compartment()
  let caretKey = ''
  const caretOf = state => {
    const n = state.doc.lineAt(state.selection.main.head).number
    const scene = scenesOf(state).find(s => n >= s.from && n <= s.to)
    return { scene: scene ? scene.sid : null, element: metaOf(state, n).t }
  }
  const tellCaret = state => {
    const now = caretOf(state)
    const key = `${now.scene}|${now.element}`
    if (key === caretKey) return
    caretKey = key
    onCaret(now)
  }
  // p13b-scr: the scenes a hand edit touched: a recorded change that sync did not bring in (sync's own writes of the
  // stored text, Hermes' included, all carry skipContd).
  const tellHand = update => {
    if (!update.docChanged) return
    const hand = update.transactions.filter(tr => tr.docChanged && tr.annotation(Transaction.addToHistory) !== false && !tr.annotation(skipContd))
    if (!hand.length) return
    const lines = new Set()
    update.changes.iterChangedRanges((fA, tA, fB, tB) => { const a = update.state.doc.lineAt(fB).number, z = update.state.doc.lineAt(tB).number; for (let k = a; k <= z; k++) lines.add(k) })
    const ids = scenesOf(update.state).filter(s => [...lines].some(k => k >= s.from && k <= s.to)).map(s => s.sid).filter(Boolean)
    // w14-scr (SCR-071): the edited ranges too (new document offsets): a hand edit inside a Hermes change accepts it.
    const ranges = []
    update.changes.iterChangedRanges((fA, tA, fB, tB) => ranges.push([fB, tB]))
    if (ids.length) onHandEdit(ids, ranges)
  }
  const freshState = () => EditorState.create({
      doc: '',
      extensions: editorExtensions({
        fountainPaste,
        onDocChange: update => { if (sync && update.transactions.some(tr => tr.annotation(Transaction.addToHistory) !== false)) sync.schedule(); tellHand(update); tellCaret(update.state) },
        onSelection: update => { if (sync) sync.land(); tellCaret(update.state) }
      }).concat(typewriter.of([]), EditorView.updateListener.of(update => { if (update.docChanged || update.geometryChanged || update.viewportChanged || update.transactions.some(tr => tr.effects.length)) onLayout() }))
    })
  const view = new EditorView({ parent: root, state: freshState() })
  root.appendChild(status)
  if (extraNames.length) view.dispatch({ effects: setExtraNames.of(extraNames.map(String)) })
  let shown = ''
  const renderStatus = s => {
    const key = `${s.state}|${sync ? JSON.stringify(sync.held()) : ''}`
    if (key === shown) return
    shown = key
    status.textContent = s.text || ''
    if (s.state === 'conflict' || s.state === 'hermes') {
      for (const sid of sync.held().map(h => h.scene)) {
        const theirs = doc.createElement('button'); theirs.type = 'button'
        theirs.textContent = s.state === 'hermes' ? "Use Hermes'" : 'Use theirs'
        theirs.title = 'Replace this scene with the saved text (one undo step)'
        theirs.addEventListener('mousedown', e => e.preventDefault())
        theirs.addEventListener('click', () => sync.resolve(sid, 'theirs'))
        const mine = doc.createElement('button'); mine.type = 'button'
        mine.textContent = 'Keep mine'; mine.title = 'Save your text over it'
        mine.addEventListener('mousedown', e => e.preventDefault())
        mine.addEventListener('click', () => sync.resolve(sid, 'mine'))
        status.append(theirs, mine)
      }
    }
    onStatus(s)
  }
  if (rest && projectRef) sync = createSync({ rest, projectRef, sceneIds: sceneIds ? [...sceneIds] : null, onStatus: renderStatus })
  const blur = () => { if (sync) void sync.flush() }
  view.contentDOM.addEventListener('blur', blur)

  /** The Shot lines on the page (see shots() below). */
  const listShots = () => {
    const metas = view.state.field(metaField)
    const out = []
    for (const scene of scenesOf(view.state)) for (const e of scene.elements) {
      if (e.type !== 'shot' || !e.text.trim()) continue
      const line = view.state.doc.line(e.lines[0])
      const block = view.lineBlockAt(line.from)
      out.push({ id: metas[e.lines[0] - 1].h || null, scene: scene.sid, line: e.lines[0], text: e.text, top: block.top, bottom: block.bottom })
    }
    return out
  }
  const actions = {
    setElement: type => setElement(view, type),
    toggleDual: () => toggleDual(view),
    previousScene: () => goScene(view, -1),
    nextScene: () => goScene(view, 1),
    find: () => openFindPanel(view),
    findNext: (query, dir = 1) => { if (query !== undefined) view.dispatch({ effects: setQuery.of({ query }) }); return findNext(view, dir) },
    replace: (query, replacement) => { view.dispatch({ effects: setQuery.of({ query, replace: replacement }) }); return replaceOne(view) },
    replaceAll: (query, replacement) => { view.dispatch({ effects: setQuery.of({ query, replace: replacement }) }); return replaceAll(view) },
    pasteFountain: text => pasteFountain(view, text),
    undo: () => undo(view),
    /** Close the current undo group (a Hermes edit through the page bridge is one step of its own, p13-scr). */
    isolate: () => { view.dispatch({ annotations: [isolateHistory.of('full'), Transaction.addToHistory.of(false)] }); return true },
    redo: () => redo(view),
    goToScene: sid => goToScene(view, sid),
    goToCue: (sid, name) => goToCue(view, sid, name),
    /** Caret to the start of the Shot line with this id, the line in the middle of the view (the strip, the inspector's Shots). */
    goToShot: id => {
      const shot = listShots().find(s => s.id === id)
      if (!shot) return false
      const at = view.state.doc.line(shot.line).from
      view.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: 'center' }), userEvent: 'select' })
      return true
    },
    setTypewriter: on => { view.dispatch({ effects: typewriter.reconfigure(on ? typewriterScrolling : []) }); return true },
    /** Locked scene numbers {scene id: number} drawn in the margins (SCR-060); {} = none (unlocked). */
    setNumbers: map => {
      const want = map && typeof map === 'object' ? map : {}
      if (JSON.stringify(view.state.field(sceneNumbersField)) !== JSON.stringify(want)) view.dispatch({ effects: setSceneNumbers.of(want), annotations: Transaction.addToHistory.of(false) })
      return true
    },
    /** p13b-scr: the "H" on the heading of the scene Hermes changed ({scene, at} or null). */
    // p14-sam (HER-050): `make` is the page's shared mark element (the Nous Girl), drawn by the heading widget.
    setHermesMark: (mark, make) => {
      useHermesMarkElement(make)
      const want = mark && typeof mark.scene === 'string' ? { scene: mark.scene, at: String(mark.at || '') } : null
      if (JSON.stringify(view.state.field(hermesMarkField)) !== JSON.stringify(want)) view.dispatch({ effects: setHermesMark.of(want), annotations: Transaction.addToHistory.of(false) })
      return true
    },
    hermesMark: () => view.state.field(hermesMarkField),
    // w14-scr (SCR-071): Hermes' changes under review (review.js). `baselines` {scene id: stored Fountain before Hermes}.
    setReview: baselines => {
      const want = {}
      for (const [sid, text] of Object.entries(baselines || {})) want[sid] = docTextOf(text)
      if (JSON.stringify(view.state.field(reviewField).scenes) !== JSON.stringify(want)) view.dispatch({ effects: setReview.of(want), annotations: Transaction.addToHistory.of(false) })
      return true
    },
    /** The open changes in document order: [{id, scene, before, after}]. */
    reviewChanges: () => reviewList(view.state).map(c => ({ id: c.id, scene: c.scene, before: c.before, after: c.after })),
    reviewCurrent: () => view.state.field(reviewField).current,
    /** Make change k the current one and bring it into view (↑/↓ on the Hermes line). */
    goToChange: k => {
      const list = reviewList(view.state)
      if (!list.length) return false
      const i = ((k % list.length) + list.length) % list.length
      const at = list[i].segs[0].from
      view.dispatch({ effects: [setReviewCurrent.of(i), EditorView.scrollIntoView(at, { y: 'center' })], annotations: Transaction.addToHistory.of(false) })
      return true
    },
    /** The scene's stored Fountain with `undoIds` put back to the old text, the others kept (Undo), or with every change
     *  but `keepIds` put back (the new baseline of an Accept). Computed on a scratch state; the document is untouched. */
    reviewText: (sid, { undoIds = null, keepIds = null } = {}) => {
      const list = reviewList(view.state).filter(c => c.scene === sid)
      const back = list.filter(c => (undoIds ? undoIds.includes(c.id) : !keepIds.includes(c.id)))
      const changes = []
      for (const c of back) for (const g of c.segs) changes.push({ from: g.from, to: g.to, insert: g.old })
      const st = view.state.update({ changes, annotations: Transaction.addToHistory.of(false) }).state
      const scene = scenesOf(st).find(s => s.sid === sid)
      return scene ? sceneFountain(scene) : null
    },
    /** The review changes touched by the document ranges [[from, to]] (a hand edit). */
    reviewHit: ranges => reviewList(view.state).filter(c => c.segs.some(g => ranges.some(([a, z]) => a <= g.to && z >= g.from))).map(c => ({ id: c.id, scene: c.scene })),
    /** The change's box on screen (the Undo / Accept buttons at the current change): {top, bottom, right} or null. */
    changeBox: id => {
      const c = reviewList(view.state).find(x => x.id === id)
      if (!c) return null
      const a = view.coordsAtPos(c.segs[0].dFrom, 1)
      if (!a) return null
      // The end of the change's first visual line (its last mark on that row), for the narrow placement after the text.
      let right = a.right
      for (const m of view.contentDOM.querySelectorAll('.sp-rev-ins.is-cur, .sp-rev-del.is-cur')) for (const r of m.getClientRects()) {
        if (r.width >= 1 && Math.abs((r.top + r.bottom) / 2 - (a.top + a.bottom) / 2) < (a.bottom - a.top) / 2) right = Math.max(right, r.right)
      }
      return { top: a.top, bottom: a.bottom, right }
    },
    /** The document's page size ('letter' | 'a4', from the stored script): re-breaks the page. */
    setPageSize: size => {
      const want = size === 'a4' ? 'a4' : 'letter'
      root.setAttribute('data-page-size', want)
      if (view.state.field(pageSizeField) !== want) view.dispatch({ effects: setPageSize.of(want), annotations: Transaction.addToHistory.of(false) })
      return true
    }
  }
  return {
    view, root, actions,
    load: () => (sync ? sync.load(view) : Promise.resolve(null)),
    /** Read the whole script again into a fresh document (a changed scene order, scenes added or
     *  omitted elsewhere): unsaved text is written first, the undo history starts anew, the caret
     *  stays in its scene (same line within it) and the typewriter setting stays.
     *  SCR-079: only after a real save. A save that failed or met a conflict keeps the page, its undo
     *  history and the held scenes, keeps the text as the project's recovery draft and answers
     *  {kept: 'dirty' | 'blocked'}; the caller reloads on a later revision. */
    async reload() {
      if (!sync) return null
      const saved = await sync.flush()
      // Re-checked after the await: typing during the save is unsaved again.
      const now = saved === 'saved' ? sync.outcome() : saved
      if (now !== 'saved') { sync.keepDraft(); return { kept: now } }
      const at = caretOf(view.state)
      const n = view.state.doc.lineAt(view.state.selection.main.head).number
      const from = (scenesOf(view.state).find(s => s.sid === at.scene) || { from: n }).from
      const tw = typewriter.get(view.state)
      const size = view.state.field(pageSizeField), numbered = view.state.field(sceneNumbersField), hmark = view.state.field(hermesMarkField), rv = view.state.field(reviewField)
      view.setState(freshState())
      if (size !== 'letter') view.dispatch({ effects: setPageSize.of(size) })
      if (Object.keys(numbered).length) view.dispatch({ effects: setSceneNumbers.of(numbered) })
      if (hmark) view.dispatch({ effects: setHermesMark.of(hmark) })
      if (Object.keys(rv.scenes).length) view.dispatch({ effects: [setReview.of(rv.scenes), setReviewCurrent.of(rv.current)] })
      if (tw && (!Array.isArray(tw) || tw.length)) view.dispatch({ effects: typewriter.reconfigure(typewriterScrolling) })
      const script = await sync.load(view)
      const target = scenesOf(view.state).find(s => s.sid === at.scene)
      if (target) {
        const line = Math.min(target.to, target.from + (n - from))
        view.dispatch({ selection: { anchor: view.state.doc.line(line).from }, annotations: Transaction.addToHistory.of(false) })
      }
      caretKey = ''
      tellCaret(view.state)
      return script
    },
    refresh: () => (sync ? sync.refresh() : Promise.resolve()),
    flush: (by = 'artist') => (sync ? sync.flush(by) : Promise.resolve('saved')),
    sync: () => sync,
    /** The editor's scenes as stored Fountain: [{scene, text}]. */
    fountain: () => scenesOf(view.state).map(s => ({ scene: s.sid, text: sceneFountain(s) })),
    /** The Shot lines on the page: [{id (null before the first save), scene, line, text, top, bottom}];
     *  top/bottom in px from the top of the document (CodeMirror line blocks, the shots margin). */
    shots: listShots,
    /** {scene: the caret's scene id (null before its first save), element: its element type}. */
    caret: () => caretOf(view.state),
    elementAt: () => metaOf(view.state, view.state.doc.lineAt(view.state.selection.main.head).number).t,
    pages: () => layoutOf(view.state),
    pageSize: () => view.state.field(pageSizeField),
    undoDepth: () => undoDepth(view.state),
    redoDepth: () => redoDepth(view.state),
    findOpen: () => view.state.field(findField).open,
    setExtraNames: names => view.dispatch({ effects: setExtraNames.of(names.map(String)) }),
    destroy() {
      view.contentDOM.removeEventListener('blur', blur)
      // The project changes or the page closes: what is not stored stays as this project's draft first.
      if (sync) { sync.keepDraft(); void sync.flush(); sync.destroy() }
      view.destroy()
      root.remove()
    }
  }
}
