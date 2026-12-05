// WP5 prompt visibility: style text and LoRA trigger words are written into
// the prompt field as ordinary, editable text. Nothing is added at submit.
// WP8 B2: any number of styles. Each style that is on owns one block at the
// end of the prompt, in list order, separated by blank lines. Reordering the
// list reorders the blocks; off removes a block and on puts back its text as
// it was last edited. An edit inside a block is that block's text from then
// on; a block whose text is gone from the prompt leaves the list (Ctrl+Z
// that brings the text back brings the style back).
import { jsx } from "react/jsx-runtime";
import { useEffect, useRef } from "../../../shared/util/react.js";
import { styleItem } from "../../styles/style-api.js";

// Replace the field's text with `next` as one native edit (the smallest
// changed range), so Ctrl+Z in the field undoes it. Without a mounted field
// (or if the browser refuses the edit) the state is set directly.
function editPromptText(area, next, fallback) {
  const now = area ? area.value : null
  if (now === next) return
  if (!area || typeof document === 'undefined' || typeof document.execCommand !== 'function') { fallback(next); return }
  let a = 0
  while (a < now.length && a < next.length && now[a] === next[a]) a++
  let b = 0
  while (b < now.length - a && b < next.length - a && now[now.length - 1 - b] === next[next.length - 1 - b]) b++
  const active = document.activeElement
  let ok = false
  try {
    area.focus({ preventScroll: true })
    // A hidden field cannot take focus: never type into whatever has it instead.
    if (document.activeElement === area) {
      area.setSelectionRange(a, now.length - b)
      const mid = next.slice(a, next.length - b)
      ok = mid ? document.execCommand('insertText', false, mid) : document.execCommand('delete')
    }
  } catch { ok = false }
  if (active && active !== area && typeof active.focus === 'function') active.focus({ preventScroll: true })
  if (!ok || area.value !== next) fallback(next)
}

// A LoRA's catalog trigger text without its trailing separator.
const loraTrigger = option => String((option && option.text) || '').trim().replace(/[,\s]+$/, '')

// Lane w14-img item 2: the user's words without these trigger words: each word goes with the separator insertTrigger
// put before it (", " or " " after , . ; :), or the one after it when it opens the text. Other text is unchanged.
function dropWords(text, words) {
  let out = String(text || '')
  for (const word of words || []) {
    if (!word) continue
    const at = out.indexOf(word)
    if (at < 0) continue
    let before = out.slice(0, at), after = out.slice(at + word.length)
    if (before.endsWith(', ')) before = before.slice(0, -2)
    else if (/[.;:] $/.test(before)) before = before.slice(0, -1)
    else if (!before.trim()) after = after.replace(/^,\s*/, '')
    else before = before.replace(/\s+$/, '')
    out = before + after
  }
  return out
}

const STYLE_SEP = '\n\n'
const onOf = styles => styles.filter(item => item.on)
const textsOf = styles => onOf(styles).map(item => item.text)

// The user's words, then every block in order. Same bytes as the single
// style of WP5 (trimmed words + blank line + style text).
const composePrompt = (head, texts) => [String(head || '').trim(), ...texts].filter(Boolean).join(STYLE_SEP)

// Where the blocks sit when the prompt ends with exactly these texts, in
// order (blank space between them is free); null when it does not.
function parseBlocks(text, texts) {
  const all = String(text || '')
  let end = all.replace(/\s+$/, '').length
  const spans = []
  for (let i = texts.length - 1; i >= 0; i--) {
    const t = texts[i]
    if (!t || end < t.length || all.slice(end - t.length, end) !== t) return null
    spans.unshift({ s: end - t.length, e: end })
    end = all.slice(0, end - t.length).replace(/\s+$/, '').length
  }
  return { head: all.slice(0, end), spans }
}

// After an outside edit of the field: a change inside one block becomes that
// block's text; otherwise the blocks still at the end stay and the rest
// leave the list (returned with their index, so Ctrl+Z can bring them back).
function trackEdit(prevText, text, styles) {
  const on = onOf(styles)
  const prev = parseBlocks(prevText, on.map(item => item.text))
  if (prev && on.length) {
    let a = 0
    while (a < prevText.length && a < text.length && prevText[a] === text[a]) a++
    let b = 0
    while (b < prevText.length - a && b < text.length - a && prevText[prevText.length - 1 - b] === text[text.length - 1 - b]) b++
    const oldEnd = prevText.length - b
    const delta = text.length - prevText.length
    for (let k = 0; k < on.length; k++) {
      const s = prev.spans[k].s
      const e = k === on.length - 1 ? prevText.length : prev.spans[k].e
      if (s <= a && oldEnd <= e) {
        const changed = text.slice(s, e + delta).trim()
        if (!changed) break
        const next = styles.map(item => (item.id === on[k].id ? { ...item, text: changed } : item))
        if (parseBlocks(text, textsOf(next))) return { styles: next, gone: [] }
        break
      }
    }
  }
  let rest = String(text || '')
  const keep = new Set()
  for (let i = on.length - 1; i >= 0; i--) {
    const trimmed = rest.replace(/\s+$/, '')
    if (!trimmed.endsWith(on[i].text)) break
    keep.add(on[i].id)
    rest = trimmed.slice(0, trimmed.length - on[i].text.length)
  }
  const gone = []
  styles.forEach((item, index) => { if (item.on && !keep.has(item.id)) gone.push({ item, index }) })
  return { styles: styles.filter(item => !item.on || keep.has(item.id)), gone }
}

const sameStyles = (a, b) => a === b || (a.length === b.length && a.every((item, i) => item.id === b[i].id && item.text === b[i].text && item.on === b[i].on))

function usePromptBlocks({ promptRef, typed, setTyped, styles, setStyles, scope }) {
  const on = onOf(styles)
  const parsed = parseBlocks(typed, on.map(item => item.text))
  // What the last reconcile (or our own change) left: outside edits are measured against it.
  const seenRef = useRef(null)
  // Our own change in flight (list + field): renders in between are not edits.
  const pendingRef = useRef(null)
  // Styles that left the list, newest first.
  const recentRef = useRef([])
  const remember = (gone, at) => {
    recentRef.current = [
      ...gone.map(entry => ({ ...entry, scope: at })),
      ...recentRef.current.filter(entry => entry.scope !== at || !gone.some(g => g.item.id === entry.item.id))
    ].slice(0, 12)
  }
  const edit = next => editPromptText(promptRef.current, next, setTyped)
  const commit = nextStyles => {
    // Blocks are only rewritten while the field holds them as the list says.
    const head = parsed ? parsed.head : typed
    const nextText = composePrompt(head, textsOf(nextStyles))
    pendingRef.current = { typed: nextText, styles: nextStyles }
    setStyles(nextStyles)
    edit(nextText)
  }

  const addStyle = raw => {
    const board = styleItem({ ...raw, text: undefined, on: true })
    if (!board || !parsed) return
    const have = styles.find(item => item.id === board.id)
    if (have && have.on) return
    commit(have ? styles.map(item => (item.id === board.id ? { ...item, on: true } : item)) : [...styles, board])
  }
  const removeStyle = id => {
    const index = styles.findIndex(item => item.id === id)
    if (index < 0 || !parsed) return
    remember([{ item: styles[index], index }], scope)
    commit(styles.filter(item => item.id !== id))
  }
  const toggleStyle = id => { if (parsed) commit(styles.map(item => (item.id === id ? { ...item, on: !item.on } : item))) }
  const reorderStyles = ids => {
    const byId = new Map(styles.map(item => [item.id, item]))
    const next = ids.map(id => byId.get(id)).filter(Boolean)
    if (next.length === styles.length && parsed) commit(next)
  }

  useEffect(() => {
    const pending = pendingRef.current
    if (pending) {
      const textOk = typed === pending.typed
      const listOk = sameStyles(styles, pending.styles)
      if (textOk && listOk) { pendingRef.current = null; seenRef.current = { scope, typed, styles }; return }
      if (textOk || listOk) return
      pendingRef.current = null
    }
    const seen = seenRef.current
    if (seen && seen.scope === scope && seen.typed === typed && sameStyles(seen.styles, styles)) return
    const texts = textsOf(styles)
    if (!seen || seen.scope !== scope) {
      // First sight of this project's list (stored, or the project changed):
      // its blocks are written into the prompt once, so what is sent shows.
      if (texts.length && !parseBlocks(typed, texts)) {
        const nextText = composePrompt(typed, texts)
        pendingRef.current = { typed: nextText, styles }
        setTyped(nextText)
        return
      }
      seenRef.current = { scope, typed, styles }
      return
    }
    // A style whose text comes back (Ctrl+Z) returns to the list, or turns on.
    const back = [
      ...recentRef.current.filter(entry => entry.scope === scope && !styles.some(item => item.id === entry.item.id))
        .map(entry => { const cand = styles.slice(); cand.splice(Math.min(entry.index, cand.length), 0, { ...entry.item, on: true }); return { entry, cand } }),
      ...styles.filter(item => !item.on).map(item => ({ entry: null, cand: styles.map(other => (other.id === item.id ? { ...other, on: true } : other)) }))
    ].find(({ cand }) => parseBlocks(typed, textsOf(cand)) && !parseBlocks(seen.typed, textsOf(cand)))
    if (back) {
      if (back.entry) recentRef.current = recentRef.current.filter(other => other !== back.entry)
      pendingRef.current = { typed, styles: back.cand }
      setStyles(back.cand)
      return
    }
    if (parseBlocks(typed, texts)) { seenRef.current = { scope, typed, styles }; return }
    const tracked = trackEdit(seen.typed, typed, styles)
    if (tracked.gone.length) remember(tracked.gone, scope)
    pendingRef.current = { typed, styles: tracked.styles }
    setStyles(tracked.styles)
  }, [typed, styles, scope])

  // A trigger word joins the user's words, before the style blocks.
  // Lane w14-img item 2 (IMG-048): several words in one edit, and the reverse: a LoRA switched off or removed takes
  // its trigger words out of the user's words again (the style blocks stay as they are).
  const insertTriggers = words => {
    const add = (Array.isArray(words) ? words : [words]).filter(word => word && !typed.includes(word))
    if (!add.length) return
    let joined = (parsed ? parsed.head : typed).replace(/\s+$/, '')
    for (const word of add) joined = joined ? joined + (/[,.;:]$/.test(joined) ? ' ' : ', ') + word : word
    edit(parsed && on.length ? composePrompt(joined, on.map(item => item.text)) : joined)
  }
  const insertTrigger = word => insertTriggers([word])
  const dropTriggers = words => {
    const head = parsed ? parsed.head : typed
    const next = dropWords(head, words)
    if (next === head) return
    edit(parsed && on.length ? composePrompt(next, on.map(item => item.text)) : next)
  }
  // The mark layer sits under the transparent field and marks each block.
  const markChildren = () => {
    if (!parsed || !on.length) return null
    const parts = []
    let at = 0
    parsed.spans.forEach((span, k) => {
      parts.push(typed.slice(at, span.s))
      parts.push(jsx('mark', { className: 'fw-pmark-style', 'data-testid': 'fim-prompt-style', 'data-board': on[k].id, children: typed.slice(span.s, span.e) }, on[k].id))
      at = span.e
    })
    parts.push(typed.slice(at) + '\n')
    return parts
  }
  return { linked: Boolean(parsed && on.length), styles, addStyle, removeStyle, toggleStyle, reorderStyles, insertTrigger, insertTriggers, dropTriggers, markChildren }
}

export { composePrompt, dropWords, editPromptText, loraTrigger, parseBlocks, trackEdit, usePromptBlocks };
