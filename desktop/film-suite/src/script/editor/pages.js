// One page count everywhere: the screenplay page-break rules (JS twin).
//
// Twin of backend/film-suite/dashboard/script/pages.py, which documents the page, the
// element columns, the space before each element, the break rules and the wrapping. Both
// answer the shared cases in tests/backend/fixtures/script/pages/*.json
// (checks/script-editor.cjs and tests/backend/test_script_pages.py), so the page breaks the
// editor draws, the page count Hermes reads (derived.pages) and a PDF laid out from the same
// rows cannot drift apart. Keep every rule here line for line with the Python twin.

import { printed } from './emphasis.js'

export const LINES_PER_PAGE = 54
export const CPL = Object.freeze({
  heading: 60, action: 60, shot: 60, centered: 60, page_break: 60,
  character: 40, parenthetical: 25, dialogue: 35, lyric: 35, transition: 20
})
export const DUAL_CPL = Object.freeze({ character: 22, parenthetical: 24, dialogue: 26 })
export const SPACE_BEFORE = Object.freeze({
  heading: 2, action: 1, shot: 1, centered: 1, lyric: 1, character: 1,
  transition: 1, parenthetical: 0, dialogue: 0, page_break: 0
})
// Page sizes (charter decision 4; pages.py PAGE_SIZES): Letter = the defaults, A4 keeps every
// left column and the 60-character Action line, Character 38, and 58 lines. The paper size in
// points is pages.py's (the PDF); the editor needs only lines and characters per line.
export const PAGE_SIZES = Object.freeze({
  letter: Object.freeze({ lines: 54, cpl: Object.freeze({}) }),
  a4: Object.freeze({ lines: 58, cpl: Object.freeze({ character: 38 }) })
})
export const pageSize = size => (Object.prototype.hasOwnProperty.call(PAGE_SIZES, size) ? size : 'letter')
/** The page metrics of one page size ('letter' or 'a4'). */
export const metricsFor = size => { const spec = PAGE_SIZES[pageSize(size)]; return metrics({ lines: spec.lines, cpl: spec.cpl }) }
const SPEECH = new Set(['parenthetical', 'dialogue'])
// What prints (emphasis.js): the engine wraps the printed text; a line of notes only takes no room.
const unitsOf = text => String(text).split('\n').map((unit, u) => [u, printed(unit), unit]).filter(([, p, unit]) => !(unit.trim() && !p.trim()))
const EM_DASH = '\u2014'

export function metrics(override = {}) {
  const out = { lines: LINES_PER_PAGE, cpl: { ...CPL }, dual_cpl: { ...DUAL_CPL }, space_before: { ...SPACE_BEFORE } }
  for (const [key, value] of Object.entries(override)) out[key] = value && typeof value === 'object' && typeof out[key] === 'object' ? { ...out[key], ...value } : value
  return out
}

const isAlnum = ch => /^[\p{L}\p{N}]$/u.test(ch)
function breaksBefore(word, i) {
  const before = word[i - 1], here = word[i]
  if (before === '-' && here !== '-') return true
  if ((here === EM_DASH) !== (before === EM_DASH)) return true
  return (before === '!' || before === '?') && isAlnum(here)
}
function pieces(word) {
  const out = []
  let start = 0
  for (let i = 1; i < word.length; i++) if (breaksBefore(word, i)) { out.push(word.slice(start, i)); start = i }
  out.push(word.slice(start))
  return out
}

/** The printed lines of one text at `cpl` characters per line ("\n" = a new line). */
export function wrap(text, cpl) {
  const out = []
  for (const segment of String(text).split('\n')) {
    let line = '', pending = 0, i = 0
    const n = segment.length
    while (i < n) {
      let j = i
      while (j < n && segment[j] === ' ') j++
      pending += j - i
      let k = j
      while (k < n && segment[k] !== ' ') k++
      if (k === j) break // trailing spaces hang at the end of the line
      for (const piece of pieces(segment.slice(j, k))) {
        if (line.length + pending + piece.length <= cpl) line += ' '.repeat(pending) + piece
        else {
          if (line || pending) out.push(line || ' '.repeat(pending))
          let rest = piece
          while (rest.length > cpl) { out.push(rest.slice(0, cpl)); rest = rest.slice(cpl) }
          line = rest
        }
        pending = 0
      }
      i = k
    }
    out.push(line)
  }
  return out
}

export const count = (text, cpl) => wrap(text, cpl).length

/** The name of a cue without extensions, dual mark ^ and forcing @, upper case. */
export function speaker(cue) {
  let name = String(cue).trim()
  if (name.endsWith('^')) name = name.slice(0, -1).trimEnd()
  if (name.startsWith('@')) name = name.slice(1)
  while (name.endsWith(')') && name.includes('(')) name = name.slice(0, name.lastIndexOf('(')).trimEnd()
  return name.toUpperCase()
}

export const CONTD = " (CONT'D)"
const CONTD_RE = /\(\s*CONT'D\s*\)/i
/** "s:e" of every cue that prints an automatic (CONT'D) (pages.py auto_contd): the same speaker
 *  again in the same scene after something printed that is not speech; a heading or a dual cue
 *  starts over; a cue that carries a (CONT'D) of its own keeps it as typed. */
export function autoContd(scenes) {
  const out = new Set()
  scenes.forEach((scene, s) => {
    let last = null, between = false
    scene.elements.forEach((element, e) => {
      const kind = element.type
      if (kind === 'character' && !element.dual) {
        const who = speaker(printed(element.text))
        if (who && who === last && between && !CONTD_RE.test(element.text)) out.add(`${s}:${e}`)
        if (who) last = who
        between = false
        return
      }
      if (kind === 'character') { last = null; between = false; return }
      if (!SPEECH.has(kind) && printed(element.text).trim()) between = true
      if (kind === 'heading') last = null
    })
  })
  return out
}
/** The text a cue prints: its own text plus the automatic (CONT'D) when the rule sets one. */
export const cueText = (element, contd) => (contd ? element.text + CONTD : element.text)

function rowsOf(element, s, e, m, contd = false) {
  const cpl = m.cpl[element.type] ?? 60
  return unitsOf(cueText(element, contd)).map(([u, unit]) => ({ n: count(unit, cpl), at: [s, e, u], kind: element.type }))
}
const sum = rows => rows.reduce((total, row) => total + row.n, 0)

/** Keep-together groups in print order: {sb, rows, speech, head, kind}. */
export function groups(scenes, m) {
  const flat = []
  scenes.forEach((scene, s) => scene.elements.forEach((element, e) => { if (element.type === 'page_break' || unitsOf(element.text).length) flat.push([s, e, element]) }))
  const contd = autoContd(scenes)
  const blocks = []
  let i = 0
  while (i < flat.length) {
    const [s, e, element] = flat[i]
    const kind = element.type
    if (kind === 'page_break') {
      blocks.push({ sb: 0, rows: [{ n: 0, at: [s, e, 0], kind }], speech: null, head: 0, kind })
      i++
      continue
    }
    if (element.dual) {
      const columns = []
      let j = i
      while (j < flat.length && flat[j][0] === s && flat[j][2].dual) {
        const item = flat[j][2]
        if (item.type === 'character' || !columns.length) {
          if (columns.length === 2) break
          columns.push(0)
        }
        columns[columns.length - 1] += count(printed(item.text), m.dual_cpl[item.type] ?? m.dual_cpl.dialogue)
        j++
      }
      blocks.push({ sb: m.space_before.character, rows: [{ n: Math.max(...columns), at: [s, e, 0], kind: 'dual' }], speech: null, head: 0, kind: 'dual' })
      i = j
      continue
    }
    if (kind === 'character') {
      let j = i + 1
      while (j < flat.length && flat[j][0] === s && SPEECH.has(flat[j][2].type) && !flat[j][2].dual) j++
      if (j > i + 1) {
        let rows = rowsOf(element, s, e, m, contd.has(`${s}:${e}`))
        const head = rows.length
        for (const [s2, e2, item] of flat.slice(i + 1, j)) rows = rows.concat(rowsOf(item, s2, e2, m))
        blocks.push({ sb: m.space_before.character, rows, speech: speaker(element.text), head, kind: 'speech' })
        i = j
        continue
      }
    }
    blocks.push({ sb: m.space_before[kind] ?? 1, rows: rowsOf(element, s, e, m, contd.has(`${s}:${e}`)), speech: null, head: 0, kind })
    i++
  }
  const out = []
  for (let k = 0; k < blocks.length; k++) {
    const block = blocks[k]
    const next = blocks[k + 1]
    if (block.kind === 'heading' && next && next.kind !== 'heading' && next.kind !== 'page_break') {
      const first = { ...next.rows[0], n: next.rows[0].n + next.sb }
      out.push({ sb: block.sb, rows: block.rows.concat([first], next.rows.slice(1)), speech: next.speech, head: block.rows.length + next.head, kind: next.kind })
      k++
      continue
    }
    out.push(block)
  }
  return out
}

function splitAt(group, room) {
  const { rows, head } = group
  for (let k = rows.length - 1; k > head; k--) {
    const before = sum(rows.slice(0, k)), said = sum(rows.slice(head, k)), after = sum(rows.slice(k))
    if (before <= room && said >= 2 && after >= 2 && rows[k - 1].kind !== 'parenthetical') return k
  }
  return null
}

/**
 * scenes: [{id, elements: [{type, text, dual?}]}] in print order.
 * Returns {pages, breaks, scenes}; a break {page, at: [scene, element, unit], more, within, ended}
 * names the first row of a new page (`ended` = lines used on the page before it).
 */
export function paginate(scenes, m = metrics()) {
  const lines = m.lines
  const state = { page: 1, used: 0, top: 0, started: false }
  const breaks = []
  const spans = new Map()
  const mark = (scene, n) => {
    const span = spans.get(scene) || [state.page, state.page, 0]
    span[1] = state.page
    span[2] += n
    spans.set(scene, span)
  }
  const turn = (at, more) => {
    const ended = state.used
    state.page++
    state.used = state.top = more ? 1 : 0
    breaks.push({ page: state.page, at: [...at], more, within: false, ended })
    if (more) mark(at[0], 1)
  }
  const place = (row, extra = 0) => {
    let n = row.n + extra
    while (state.used + n > lines) {
      const take = lines - state.used
      mark(row.at[0], take)
      n -= take
      state.page++
      state.used = state.top = 0
      breaks.push({ page: state.page, at: [...row.at], more: null, within: true, ended: lines })
    }
    mark(row.at[0], n)
    state.used += n
  }
  for (const group of groups(scenes, m)) {
    const rows = group.rows
    if (group.kind === 'page_break') {
      if (state.started && state.used > state.top) turn(rows[0].at, null)
      continue
    }
    state.started = true
    const total = sum(rows)
    const sb = state.used > state.top ? group.sb : 0
    if (state.used + sb + total <= lines) {
      rows.forEach((row, index) => place(row, index === 0 ? sb : 0))
      continue
    }
    let start = 0
    if (state.used > state.top) {
      const split = group.speech ? splitAt(group, lines - state.used - sb - 1) : null
      if (split !== null) {
        rows.slice(0, split).forEach((row, index) => place(row, index === 0 ? sb : 0))
        turn(rows[split].at, group.speech)
        start = split
      } else turn(rows[0].at, null)
    }
    for (let index = start; index < rows.length; index++) {
      const row = rows[index]
      const spoken = group.speech !== null && index >= group.head
      const limit = spoken && index + 1 < rows.length ? lines - 1 : lines
      if (index > start && state.used > state.top && state.used + row.n > limit) turn(row.at, spoken ? group.speech : null)
      place(row)
    }
  }
  const outScenes = scenes.map((scene, s) => {
    const span = spans.get(s)
    if (!span) return { id: scene.id ?? null, from: null, to: null, eighths: 0 }
    return { id: scene.id ?? null, from: span[0], to: span[1], eighths: Math.max(1, Math.floor((span[2] * 8 + Math.floor(lines / 2)) / lines)) }
  })
  return { pages: state.started ? state.page : 0, breaks, scenes: outScenes }
}
