// Hermes' changes under review on the sheet (lane w14-scr, SCR-071; board D-1 Tafel 1 variant A, approved).
// Reference: Final Draft 13 Revision Mode (kb.finaldraft.com 27813588722708: revised text marked, an asterisk per
// revised line in the right margin) with Accept / Undo per change like Google Docs suggestions and VS Code Keep/Undo,
// and the old text struck through before the new (Word All Markup; maintainer review addition from variant B).
//
// The page hands the editor the review record's baselines (the scene's stored Fountain before Hermes, from
// /projects/script/review) with setReview; the editor diffs each baseline against the scene's text at word level
// (diffChanges: words and whitespace are tokens, one LCS) and draws: the new text on green (.sp-rev-ins), the old
// text of each change struck through before it (.sp-rev-del, a read-only widget: never document text, so never saved,
// exported or read by continuo_script_read), the current change outlined (.is-cur) and one `*` per affected visual
// line (wrapped lines too) in the margin right of the right scene number (a CodeMirror layer).
// One change = the replaced / inserted / deleted runs of one line (an element): the board's "extend a sentence"
// (two inserted runs in one speech) is one change, as in the board's "3 changes".
import { StateField, StateEffect, Transaction } from '@codemirror/state'
import { EditorView, Decoration, WidgetType, layer, RectangleMarker } from '@codemirror/view'
import { scenesOf, linesOf } from './model.js'
import { read } from './fountain.js'
import { skipContd } from './complete.js'

const TOKEN = /\s+|[^\s]+/g
const tokens = s => String(s || '').match(TOKEN) || []

/** Word-level changes from `base` to `cur`: [{segs: [{from, to, bFrom, bTo, old}], line}] with offsets into `cur`
 *  (from/to) and `base` (bFrom/bTo). Segments on the same line of `cur` form one change. */
export function diffChanges(base, cur) {
  const a = tokens(base), b = tokens(cur)
  let p = 0
  while (p < a.length && p < b.length && a[p] === b[p]) p++
  let s = 0
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++
  const A = a.slice(p, a.length - s), B = b.slice(p, b.length - s)
  const n = A.length, m = B.length
  // LCS table on the differing middle (scenes are short; capped so a rewrite of a whole scene stays one change).
  const ops = []
  if (n * m <= 4_000_000) {
    const T = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) T[i][j] = A[i] === B[j] ? T[i + 1][j + 1] + 1 : Math.max(T[i + 1][j], T[i][j + 1])
    let i = 0, j = 0
    while (i < n || j < m) {
      if (i < n && j < m && A[i] === B[j]) { ops.push(['=', A[i], B[j]]); i++; j++ } else if (j < m && (i >= n || T[i][j + 1] >= T[i + 1][j])) { ops.push(['+', '', B[j]]); j++ } else { ops.push(['-', A[i], '']); i++ }
    }
  } else { for (const t of A) ops.push(['-', t, '']); for (const t of B) ops.push(['+', '', t]) }
  let ai = a.slice(0, p).join('').length, bi = b.slice(0, p).join('').length
  const segs = []
  let seg = null
  for (const [op, x, y] of ops) {
    // A whitespace token kept between two edits of one run stays inside the run (one word run, not two).
    if (op === '=') {
      if (seg && /^[ \t]+$/.test(x)) { seg.pend = (seg.pend || '') + x } else if (seg) { segs.push(seg); seg = null }
      ai += x.length; bi += y.length
      continue
    }
    if (!seg) seg = { from: bi, to: bi, bFrom: ai, bTo: ai, old: '' }
    if (seg.pend) { seg.old += seg.pend; seg.to = bi; seg.bTo = ai; seg.pend = '' }
    seg.old += x; ai += x.length; bi += y.length; seg.to = bi; seg.bTo = ai
  }
  if (seg) segs.push(seg)
  // Trim whitespace at both ends of each segment (the marked text starts and ends at a word).
  const out = []
  for (const g of segs) {
    delete g.pend
    let { from, to, bFrom, bTo } = g
    while (from < to && bFrom < bTo && cur[from] === base[bFrom] && /\s/.test(cur[from])) { from++; bFrom++ }
    while (from < to && bFrom < bTo && cur[to - 1] === base[bTo - 1] && /\s/.test(cur[to - 1])) { to--; bTo-- }
    // The marked text (dFrom..dTo) starts and ends at a word; from..to stays the exact run Undo puts back.
    let dFrom = from, dTo = to
    while (dFrom < dTo && /\s/.test(cur[dFrom])) dFrom++
    while (dTo > dFrom && /\s/.test(cur[dTo - 1])) dTo--
    const lineAt = cur.slice(0, dFrom).split('\n').length
    out.push({ from, to, dFrom, dTo, bFrom, bTo, old: base.slice(bFrom, bTo), line: lineAt })
  }
  const changes = []
  for (const g of out) {
    const last = changes[changes.length - 1]
    if (last && last.line === g.line) last.segs.push(g)
    else changes.push({ line: g.line, segs: [g] })
  }
  return changes
}

/** The text with the change's segments put back to `base` (Undo) or the base with them taken (Accept). */
export function undoText(cur, change) {
  let out = cur
  for (const g of [...change.segs].reverse()) out = out.slice(0, g.from) + g.old + out.slice(g.to)
  return out
}
export function acceptText(base, cur, change) {
  let out = base
  for (const g of [...change.segs].reverse()) out = out.slice(0, g.bFrom) + cur.slice(g.from, g.to) + out.slice(g.bTo)
  return out
}
const flat = s => String(s || '').replace(/\s+/g, ' ').trim()
/** One change as Hermes reads it: the old and new words (flattened). */
export function describe(base, cur, change) {
  // The whole span of the change (first run to last), so the words between its runs read in context.
  const a = change.segs[0], z = change.segs[change.segs.length - 1]
  return { before: flat(base.slice(a.bFrom, z.bTo)), after: flat(cur.slice(a.dFrom, z.dTo)) }
}

/** A stored scene's Fountain as the editor's document lines (the same lines linesOf loads). */
export const docTextOf = fountainText => linesOf(read(String(fountainText || ''))).lines.join('\n')

// --- state -----------------------------------------------------------------------------------
export const setReview = StateEffect.define()
export const setReviewCurrent = StateEffect.define()
// A hand edit (recorded, not a sync landing) inside a change accepts that change; a hand edit elsewhere in a reviewed
// scene is the artist's own text: the baseline follows it, so it never shows as Hermes' change. The other changes of
// the scene stay open (their old text is put back into the new baseline).
function mapHand(value, tr) {
  const old = listFor(tr.startState, value.scenes)
  const edits = []
  tr.changes.iterChangedRanges((fA, tA) => edits.push([fA, tA]))
  const scenes = { ...value.scenes }
  const doc = tr.startState.doc
  for (const sc of scenesOf(tr.startState)) {
    if (!sc.sid || !(sc.sid in scenes)) continue
    const from = doc.line(sc.from).from, to = doc.line(sc.to).to
    if (!edits.some(([a, z]) => a <= to && z >= from)) continue
    const keep = old.filter(c => c.scene === sc.sid && !c.segs.some(g => edits.some(([a, z]) => a <= g.to && z >= g.from)))
    const nf = tr.changes.mapPos(from, -1), nt = tr.changes.mapPos(to, 1)
    const now = tr.newDoc.sliceString(nf, nt)
    const reverts = []
    for (const c of keep) for (const g of c.segs) reverts.push([tr.changes.mapPos(g.from, 1) - nf, tr.changes.mapPos(g.to, -1) - nf, g.old])
    reverts.sort((x, y) => y[0] - x[0])
    let text = now
    for (const [a, z, o] of reverts) text = text.slice(0, a) + o + text.slice(Math.max(a, z))
    if (text === now) delete scenes[sc.sid]
    else scenes[sc.sid] = text
  }
  return { ...value, scenes }
}

/** {scenes: {scene id: baseline as document text}, current: index into reviewList} */
export const reviewField = StateField.define({
  create: () => ({ scenes: {}, current: 0 }),
  update(value, tr) {
    if (tr.docChanged && Object.keys(value.scenes).length && tr.annotation(Transaction.addToHistory) !== false && !tr.annotation(skipContd)) value = mapHand(value, tr)
    for (const e of tr.effects) {
      if (e.is(setReview)) value = { scenes: e.value || {}, current: value.current }
      if (e.is(setReviewCurrent)) value = { ...value, current: e.value }
    }
    return value
  }
})

/** Every open change in document order: [{id, scene, segs (absolute doc offsets), before, after}]. */
export const reviewList = state => listFor(state, state.field(reviewField).scenes)
function listFor(state, scenes) {
  if (!Object.keys(scenes).length) return []
  const out = []
  const doc = state.doc
  for (const sc of scenesOf(state)) {
    if (!sc.sid || !(sc.sid in scenes)) continue
    const start = doc.line(sc.from).from
    const cur = doc.sliceString(start, doc.line(sc.to).to)
    const base = scenes[sc.sid]
    diffChanges(base, cur).forEach((c, k) => {
      const d = describe(base, cur, c)
      out.push({ id: `${sc.sid}.${k + 1}`, scene: sc.sid, index: k, segs: c.segs.map(g => ({ ...g, from: g.from + start, to: g.to + start, dFrom: g.dFrom + start, dTo: g.dTo + start })), before: d.before, after: d.after })
    })
  }
  return out
}

class StruckWidget extends WidgetType {
  constructor(text, cur, id) { super(); this.text = text; this.cur = cur; this.id = id }
  eq(o) { return o.text === this.text && o.cur === this.cur && o.id === this.id }
  toDOM() {
    const el = document.createElement('span')
    el.className = 'sp-rev-del' + (this.cur ? ' is-cur' : '')
    el.setAttribute('data-testid', 'script-change-old')
    el.setAttribute('data-change', this.id)
    el.setAttribute('aria-label', 'Removed: ' + this.text)
    el.textContent = this.text
    return el
  }
  // A click on the struck text puts the caret at the change (Final Draft / Word): never a dead zone on the line.
  ignoreEvent() { return false }
}

const reviewDecos = EditorView.decorations.compute([reviewField, 'doc'], state => {
  const list = reviewList(state)
  if (!list.length) return Decoration.none
  const cur = Math.min(state.field(reviewField).current, list.length - 1)
  const ranges = []
  list.forEach((c, k) => {
    const on = k === cur
    for (const g of c.segs) {
      const old = flat(g.old)
      if (old) ranges.push(Decoration.widget({ widget: new StruckWidget(old, on, c.id), side: -1 }).range(g.dFrom))
      if (g.dTo > g.dFrom) {
        // A run over several lines: one mark per line (line decorations keep the element columns).
        let a = g.dFrom
        while (a < g.dTo) {
          const line = state.doc.lineAt(a)
          const z = Math.min(g.dTo, line.to)
          if (z > a) ranges.push(Decoration.mark({ class: 'sp-rev-ins' + (on ? ' is-cur' : ''), attributes: { 'data-testid': 'script-change-new', 'data-change': c.id } }).range(a, z))
          a = line.to + 1
        }
      }
    }
  })
  return Decoration.set(ranges, true)
})

// One `*` per visual line that carries a mark, in the margin right of the right scene number.
const asterisks = layer({
  above: true,
  class: 'sp-rev-layer',
  update: u => u.docChanged || u.geometryChanged || u.viewportChanged || u.transactions.some(tr => tr.effects.some(e => e.is(setReview) || e.is(setReviewCurrent))),
  markers(view) {
    const content = view.contentDOM
    const marks = content.querySelectorAll('.sp-rev-ins, .sp-rev-del')
    if (!marks.length) return []
    const sr = view.scrollDOM.getBoundingClientRect()
    const baseLeft = sr.left - view.scrollDOM.scrollLeft, baseTop = sr.top - view.scrollDOM.scrollTop
    const cr = content.getBoundingClientRect()
    const cs = getComputedStyle(content)
    const right = cr.right - parseFloat(cs.paddingRight || '0')
    const ch = view.defaultCharacterWidth
    // Right of the right scene number (layout.js .sp-snum-r: 60ch + up to 1.25ch, at most 4 digits), inside the paper.
    const x = Math.min(cr.right - 1.5 * ch, right + Math.max(2.75 * ch, (parseFloat(cs.paddingRight || '0') - ch) * 0.7))
    const rows = []
    for (const m of marks) for (const r of m.getClientRects()) {
      if (r.width < 1 || r.height < 1) continue
      const mid = r.top + r.height / 2
      if (!rows.some(t => Math.abs(t.mid - mid) < r.height / 2)) rows.push({ mid, top: r.top, h: r.height })
    }
    return rows.map(t => new RectangleMarker('sp-rev-ast', x - baseLeft, t.top - baseTop, ch, t.h))
  }
})

const reviewTheme = EditorView.baseTheme({
  // The board's measured look: green 22 %, current 38 % + a 1 px ring.
  '.sp-rev-ins': { background: 'color-mix(in srgb, var(--sp-rev-ok) 22%, transparent)', borderRadius: 'var(--fw-r1)', boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone' },
  '.sp-rev-ins.is-cur': { background: 'color-mix(in srgb, var(--sp-rev-ok) 38%, transparent)', boxShadow: '0 0 0 1px color-mix(in srgb, var(--sp-rev-ok) 70%, transparent)' },
  '.sp-rev-del': { color: 'color-mix(in srgb, var(--sp-rev-no) 80%, var(--sp-ink, currentColor))', textDecoration: 'line-through', textDecorationColor: 'var(--sp-rev-no)', marginRight: '1ch', userSelect: 'none', cursor: 'default' },
  '.sp-rev-layer': { pointerEvents: 'none' },
  '.sp-rev-ast': { position: 'absolute', color: 'var(--sp-ink, currentColor)', lineHeight: '1', '&::before': { content: '"*"' } }
})

export const review = [reviewField, reviewDecos, asterisks, reviewTheme]
