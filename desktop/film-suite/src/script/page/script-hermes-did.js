// "Hermes did …" on the Script page (lane p13-scr, HER-005 / SCR-038). Reference: the Cut line (in-product,
// src/timeline/view/timeline-readouts.js useHermesDid + HermesDidLine: time, what changed, Undo, Dismiss; the inline
// confirmation beside Undo of PL vrgamedevgirl 61a8fbb). Two sources, one line:
// - a revision Hermes wrote through the continuo_script_* verbs (read by: hermes, not one of this window's writes):
//   before -> after from the kept revision before it; Undo brings that revision back (/projects/script/restore, the
//   History row's path) while nothing else was written since;
// - a text change Hermes made through the page bridge (script_replace, script_replace_all, script_paste_fountain):
//   one isolated undo step of the editor; Undo is that step while the page is unchanged since.
// The entry is published in continuo_suite_state.script.hermes_did; script_hermes_undo / script_hermes_dismiss run
// the same handlers as the two buttons.
// p13b-scr (HER-005): while the line is shown, the scene it changed carries a neutral "H" on its scene-list row and on
// its heading on the sheet (Cut's tlv-hmark / tli-who idiom, without the accent); Undo, Dismiss or a hand edit of that
// scene removes both. The published entry names the scene (script.hermes_did.scene).
import { useEffect, useRef, useState } from '../../shared/util/react.js'
import { rest } from '../../shared/api/runtime.js'
import { FwIcon } from '../../shared/ui/icons.js'
import { HERMES_MARK_CSS, HermesMark as NousMark, hermesMarkElement } from '../../shared/ui/hermes-mark.js'
import { jsx, jsxs } from 'react/jsx-runtime'

const hhmm = d => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
const timeOf = at => { const d = at ? new Date(at) : null; return d && !Number.isNaN(d.getTime()) ? d : new Date() }
const SCENE_ID = /^s-[0-9a-f]{8}$/
const flat = s => String(s || '').replace(/\s+/g, ' ').trim()
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s)

/** What changed between two script states {order, scenes: {id: {text}}}: {before, after} short (the differing words of
 *  the first changed scene), or the first moved scene's position; null when nothing differs. */
export function changeOf(before, after, max = 40) {
  const textOf = (st, id) => { const s = st && st.scenes && st.scenes[id]; return s && !s.omitted ? String(s.text || '') : '' }
  const idsOf = st => ((st && st.order) || []).filter(x => typeof x === 'string')
  const a = idsOf(before), b = idsOf(after)
  for (const id of [...new Set(b.concat(a))]) {
    const x = textOf(before, id), y = textOf(after, id)
    if (x === y) continue
    let p = 0
    while (p < x.length && p < y.length && x[p] === y[p]) p++
    let s = 0
    while (s < x.length - p && s < y.length - p && x[x.length - 1 - s] === y[y.length - 1 - s]) s++
    // Whole words around the difference.
    while (p > 0 && /\S/.test(x[p - 1])) p--
    while (s > 0 && /\S/.test(x[x.length - s])) s--
    const from = flat(x.slice(p, x.length - s)), to = flat(y.slice(p, y.length - s))
    // full: for the tooltip (the line shows the short form with an ellipsis).
    return { scene: id, before: from ? cut(from, max) : '—', after: to ? cut(to, max) : '—', full: `${from ? cut(from, 400) : '—'} → ${to ? cut(to, 400) : '—'}` }
  }
  for (let i = 0; i < b.length; i++) {
    if (a[i] === b[i]) continue
    const id = b[i], from = a.indexOf(id)
    return { scene: id, before: from < 0 ? '—' : `#${from + 1}`, after: `#${i + 1}` }
  }
  return null
}

/** Scenes as {order, scenes} from the editor's [{scene, text}] (a scene not saved yet gets a stand-in id). */
const editorState = list => {
  const order = [], scenes = {}
  list.forEach((s, k) => { const id = s.scene || `new-${k}`; order.push(id); scenes[id] = { text: s.text } })
  return { order, scenes }
}

export function useHermesDid({ data, projectRef, ownRest, editorRef, own, query, live, liveChanged, editorOn = null, layoutTick = 0 }) {
  // w14-scr (SCR-071, board D-1 Tafel 1 A): the review record of the project (/projects/script/review: {scenes: {scene
  // id: stored text before Hermes}, at, label}); the editor diffs it into changes (editor/review.js) and draws them.
  const [record, setRecord] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // The editor owns the baselines while the artist types (editor/review.js maps them on every hand edit). An answer
  // from the backend replaces them only when it is the newest request and no hand edit came or was on its way while it
  // was asked; a dropped answer is fetched again once the last hand edit is stored (owner fix after w14: an older
  // answer put a typed "y" back as Hermes' change "y" -> "yq").
  const asked = useRef(0)
  const handEpoch = useRef(0)
  const handPending = useRef(0)
  const handChain = useRef(Promise.resolve())
  const stale = useRef(false)
  const pid = projectRef.project_id
  const fetchRecord = async () => {
    const n = ++asked.current, ep = handEpoch.current, during = handPending.current > 0
    const out = await rest('/projects/script/review', { method: 'POST', body: { project_ref: projectRef }, timeoutMs: 20_000 }).catch(() => null)
    if (!(out && out.scenes && typeof out.scenes === 'object')) return out
    if (n === asked.current && ep === handEpoch.current && !during && handPending.current === 0) setRecord(out)
    else stale.current = true
    return out
  }
  useEffect(() => { setRecord(null); setError('') }, [pid])
  useEffect(() => { if (data && data.exists) void fetchRecord() }, [pid, data && data.revision])
  const scenesKey = record ? JSON.stringify(record.scenes) : ''
  useEffect(() => { const ed = editorRef.current; if (ed && ed.actions.setReview) ed.actions.setReview(record ? record.scenes : {}) }, [scenesKey, editorOn])
  // The H marks of p13b-scr go (the mark stands only on the Hermes line now, D-1 Tafel 1).
  useEffect(() => { const ed = editorRef.current; if (ed && ed.actions.setHermesMark) ed.actions.setHermesMark(null, hermesMarkElement) }, [editorOn])
  const post = async (body, hand = null) => {
    const n = ++asked.current, ep = hand ? hand.ep : handEpoch.current, during = !hand && handPending.current > 0
    // w16-scr (SCR-073): a baseline post names the script revision this window's texts were computed on; the backend
    // refuses it (review_stale_base) when the artist saved a touched scene after that in another window.
    const e = editorRef.current, base = body.baselines && e && e.sync ? { base_revision: body.base_revision === undefined ? e.sync().revision : body.base_revision } : {}
    const out = await ownRest('/projects/script/review', { method: 'POST', body: { project_ref: projectRef, ...body, ...base }, timeoutMs: 30_000 }).catch(e => ({ error: { code: (e && e.body && e.body.error && e.body.error.code) || '', message: String((e && e.message) || e), details: (e && e.body && e.body.error && e.body.error.details) || null } }))
    if (!(out && !out.error && out.scenes)) return out
    // A hand edit's answer counts when no newer hand edit came; any other answer only when nothing was typed meanwhile.
    const ok = hand ? ep === handEpoch.current : (n === asked.current && ep === handEpoch.current && !during && handPending.current === 0)
    if (ok) setRecord(out)
    else stale.current = true
    return out
  }
  // w14-fix (S2 + S3): every Accept / Accept all / baseline post names the record's hermes_revision it was decided on;
  // the backend refuses it with review_conflict (details.current = the record now) once Hermes saved again since.
  const hermesRev = rec => (rec && typeof rec.hermes_revision === 'number' ? rec.hermes_revision : 0)
  const conflict = out => Boolean(out && out.error && out.error.code === 'review_conflict')
  // w16-scr (SCR-073): this window's texts are older than a save of the scene: the record is read again, nothing lands.
  const staleBase = out => Boolean(out && out.error && out.error.code === 'review_stale_base')
  const conflictRev = out => { const now = out && out.error && out.error.details && out.error.details.current; return now && typeof now.hermes_revision === 'number' ? now.hermes_revision : null }
  // A text change Hermes made through the page bridge (runScriptAction): its scenes' text before it becomes their
  // baseline (saved first, so the stored scene already holds Hermes' text).
  live.onHermesEdit = async ({ before, after }) => {
    setError('')
    const ed = editorRef.current
    if (!ed) return
    // w15-scr (SCR-072): Hermes' text change saves as Hermes' revision (by: 'hermes'), never as the artist's.
    await ed.flush('hermes')
    const was = new Map(before.filter(s => s.scene).map(s => [s.scene, s.text]))
    const known = (record && record.scenes) || {}
    const baselines = {}
    for (const s of after) if (s.scene && was.has(s.scene) && was.get(s.scene) !== s.text && !(s.scene in known)) baselines[s.scene] = was.get(s.scene)
    if (!Object.keys(baselines).length) return
    const out = await post({ baselines, expected_hermes_revision: hermesRev(record) })
    // A Hermes save landed meanwhile: its record is read again (a scene it recorded keeps that baseline).
    if (conflict(out) || staleBase(out)) void fetchRecord()
  }
  // A hand edit in a reviewed scene: the editor moved that scene's baseline (an edit inside a change accepts it); the
  // backend follows, so the review survives a reload exactly as it is on the page.
  live.onHandEdit = ids => {
    const ed = editorRef.current
    if (!ed || !record) return
    const baselines = {}
    for (const sid of ids) if (sid in record.scenes) {
      const left = ed.actions.reviewChanges().filter(c => c.scene === sid).map(c => c.id)
      baselines[sid] = left.length ? ed.actions.reviewText(sid, { undoIds: left }) : null
    }
    if (!Object.keys(baselines).length) return
    // One post after another in typing order, so the backend ends on the newest baselines. The text itself saves on the
    // editor's own delay (sync.js): an immediate save per key would skip the unsaved-edit protection when Hermes writes
    // meanwhile (P3S-10) and add a version per key (owner fix after w14).
    const hand = { ep: ++handEpoch.current }
    const decided = hermesRev(record)
    handPending.current++
    handChain.current = handChain.current.then(async () => {
      const out = await post({ baselines, expected_hermes_revision: decided }, hand)
      if (staleBase(out)) {
        // This window's own save of the scene can land between the keystroke and its post; when every newer revision is
        // this window's own, the baseline still holds every word it shows and is posted once more at the revision now.
        const now = out.error.details && out.error.details.current ? out.error.details.current.revision : null, from = editorRef.current ? editorRef.current.sync().revision : null
        const ownOnly = typeof now === 'number' && typeof from === 'number' && Array.from({ length: Math.max(0, now - from) }, (_, k) => from + 1 + k).every(r => own.current.revisions.has(r))
        const again = ownOnly ? await post({ baselines, expected_hermes_revision: decided, base_revision: now }, hand) : out
        if (!ownOnly || staleBase(again) || conflict(again)) stale.current = true
        return
      }
      if (!conflict(out)) return
      // A hand-edit baseline is computed from the artist's own view (current text with the remaining runs put back), so
      // it never contains Hermes' later text and cannot hide a later Hermes change; dropping it would show the artist's
      // own typing as Hermes'. So it is posted ONCE more at the hermes_revision of the conflict; a second conflict stops
      // and the record is read again.
      const now = conflictRev(out)
      const again = now === null ? out : await post({ baselines, expected_hermes_revision: now }, hand)
      if (conflict(again) || staleBase(again) || now === null) stale.current = true
    }).catch(() => null).then(() => {
      handPending.current--
      if (handPending.current === 0 && stale.current) { stale.current = false; void fetchRecord() }
    })
  }
  void layoutTick
  const ed = editorOn
  const changes = ed && ed.actions.reviewChanges ? ed.actions.reviewChanges() : []
  const current = changes.length ? Math.min(ed.actions.reviewCurrent(), changes.length - 1) : 0
  const numbers = (data && data.derived && data.derived.numbers) || {}
  const nothing = what => ({ ok: false, reason_code: 'script_hermes_nothing', message: `No Hermes change to ${what}.` })
  const pick = id => (id === undefined || id === null ? changes[current] : changes.find(c => c.id === id))
  const refreshEditor = async () => {
    await query.refetch()
    const e = editorRef.current
    if (e) { await e.refresh(); own.current.seen = Math.max(own.current.seen, e.sync().revision) }
  }
  const run = async (what, fn) => {
    if (busy) return { ok: false, reason_code: 'script_hermes_busy', message: 'Hermes changes are being applied.' }
    setBusy(true); setError('')
    try { return await fn() } finally { setBusy(false) }
  }
  const accept = id => run('accept', async () => {
    const c = pick(id), e = editorRef.current
    if (!c || !e) return id ? { ok: false, reason_code: 'script_hermes_change_unknown', message: 'No such open change (script.hermes_did.changes).' } : nothing('accept')
    const others = changes.filter(x => x.scene === c.scene && x.id !== c.id).map(x => x.id)
    const base = others.length ? e.actions.reviewText(c.scene, { keepIds: [c.id] }) : null
    await e.flush()
    const out = await post({ baselines: { [c.scene]: base }, expected_hermes_revision: hermesRev(record) })
    // A newer Hermes change: the record is read again so the artist decides on what he now sees.
    if (conflict(out) || staleBase(out)) await fetchRecord()
    if (staleBase(out)) { setError('Changed since'); return { ok: false, reason_code: 'review_stale_base', message: 'The scene changed in another window; nothing was accepted.' } }
    if (!out || out.error) { setError('Not accepted'); return { ok: false, reason_code: 'script_hermes_not_accepted', message: 'The script changed meanwhile; nothing was accepted.' } }
    return { ok: true, reason_code: null, message: null, applied: { accepted: c.id } }
  })
  // w15-scr (SCR-072): by = 'hermes' when Hermes asked for the undo through the page bridge (script_hermes_undo /
  // script_hermes_undo_all): it is Hermes' revision; ✕ and Undo all by hand stay the artist's.
  const undoOne = (id, by = 'artist') => run('undo', async () => {
    const c = pick(id), e = editorRef.current
    if (!c || !e) return id ? { ok: false, reason_code: 'script_hermes_change_unknown', message: 'No such open change (script.hermes_did.changes).' } : nothing('undo')
    await e.flush()
    const text = e.actions.reviewText(c.scene, { undoIds: [c.id] })
    const expected = Math.max(data.revision, e.sync().revision)
    const out = await post({ undo: [{ scene: c.scene, text }], expected_revision: expected, by })
    if (!out || out.error) { setError('Changed since'); return { ok: false, reason_code: 'script_hermes_changed_since', message: 'The scene changed after Hermes; nothing was undone.' } }
    await refreshEditor()
    return { ok: true, reason_code: null, message: null, applied: { undone: c.id, revision: out.revision } }
  })
  const acceptAll = () => run('accept', async () => {
    if (!changes.length && !(record && Object.keys(record.scenes).length)) return nothing('accept')
    const out = await post({ clear: true, expected_hermes_revision: hermesRev(record) })
    if (conflict(out)) await fetchRecord()
    if (!out || out.error) { setError('Not accepted'); return { ok: false, reason_code: 'script_hermes_not_accepted', message: 'Nothing was accepted.' } }
    return { ok: true, reason_code: null, message: null, applied: { accepted: changes.length } }
  })
  const undoAll = (by = 'artist') => run('undo', async () => {
    const e = editorRef.current
    if (!e || !record || !Object.keys(record.scenes).length) return nothing('undo')
    await e.flush()
    const undo = Object.entries(record.scenes).map(([scene, text]) => ({ scene, text }))
    const out = await post({ undo, expected_revision: Math.max(data.revision, e.sync().revision), by })
    if (!out || out.error) { setError('Changed since'); return { ok: false, reason_code: 'script_hermes_changed_since', message: 'The script changed after Hermes; nothing was undone.' } }
    await refreshEditor()
    return { ok: true, reason_code: null, message: null, applied: { undone: undo.length, revision: out.revision } }
  })
  const go = step => { const e = editorRef.current; if (!e || !changes.length) return false; e.actions.goToChange(current + step); return true }
  live.hermesAccept = accept
  live.hermesUndo = undoOne
  live.hermesAcceptAll = acceptAll
  live.hermesUndoAll = undoAll
  live.hermesDismiss = acceptAll
  const c = changes[current]
  const entry = changes.length ? {
    at: hhmm(timeOf(record && record.at)), label: String((record && record.label) || '').replace(/^Hermes:\s*/i, '') || 'changed the script',
    count: changes.length, current, change: c, scene: c.scene, number: String(numbers[c.scene] || ''), scenes: [...new Set(changes.map(x => x.scene))]
  } : null
  const published = entry ? { label: entry.label.slice(0, 120), at: entry.at, before: cut(c.before, 80), after: cut(c.after, 80), scene: SCENE_ID.test(c.scene) ? c.scene : null, current: current, changes: changes.slice(0, 200).map(x => ({ id: x.id, scene: x.scene, before: cut(x.before, 200), after: cut(x.after, 200) })) } : null
  const key = JSON.stringify(published)
  useEffect(() => { live.hermesDid = published; liveChanged() }, [key])
  return { entry, busy, error, accept, undoOne, acceptAll, undoAll, go, mark: null, reviewScenes: entry ? entry.scenes : [], review: entry ? { revision: record.hermes_revision, what: `Scene ${entry.number} · ${entry.count} ${entry.count === 1 ? 'change' : 'changes'}` } : null }
}

/** p14-sam (HER-050): Hermes' own mark (the Nous Girl, shared/ui/hermes-mark.js). */
export function HermesMark({ at }) {
  return jsx(NousMark, { at, testid: 'script-scene-hmark', className: 'fss2-hmark' })
}

const iconBtn = (testid, label, icon, onClick, disabled = false, extra = {}) => jsx('button', { type: 'button', className: 'fw-btn fw-btn-ghost fw-btn-icon', 'data-testid': testid, disabled, 'aria-label': label, title: label, onClick, children: jsx(FwIcon, { name: icon }), ...extra }, testid)

/** The Hermes line above the page (board D-1 Tafel 1 A): mark · time · scene · N changes · ↑ 1/N ↓ · Undo all · Accept all.
 *  ↑/↓ bring the current change into view even when it is the only one (Final Draft's Next Revision). */
export function HermesDidLine({ entry, busy, error, onUndoAll, onAcceptAll, onGo }) {
  const where = entry.scenes.length > 1 ? `${entry.scenes.length} scenes` : `Scene ${entry.number}`
  const what = `${entry.count} ${entry.count === 1 ? 'change' : 'changes'}`
  const full = [`Hermes ${entry.at} · ${entry.label}`, `${where} · ${what}`, `${entry.current + 1}/${entry.count}: ${entry.change.before || '—'} → ${entry.change.after || '—'}`].join('\n')
  return jsxs('div', { className: 'fss2-hd', role: 'status', 'data-testid': 'script-hermes', 'data-count': String(entry.count), children: [
    jsx(NousMark, { decorative: true, className: 'fss2-hd-mark' }, 'h'),
    jsxs('span', { className: 'fss2-hd-text', 'data-testid': 'script-hermes-text', title: full, children: [
      jsx('span', { className: 'fss2-hd-at', children: `Hermes ${entry.at}` }, 'a'),
      jsx('span', { children: ` · ${where} · ${what}` }, 'l')
    ] }, 't'),
    error ? jsx('span', { className: 'fss2-hd-err', 'data-testid': 'script-hermes-error', title: 'Nothing was changed', children: error }, 'e') : null,
    jsxs('span', { className: 'fss2-hd-nav', children: [
      iconBtn('script-hermes-prev', 'Previous change', 'chev-up', () => onGo(-1)),
      jsx('span', { className: 'fss2-hd-pos', 'data-testid': 'script-hermes-pos', children: `${entry.current + 1}/${entry.count}` }, 'p'),
      iconBtn('script-hermes-next', 'Next change', 'chev', () => onGo(1))
    ] }, 'nav'),
    jsx('button', { type: 'button', className: 'fw-btn fw-btn-ghost fss2-hd-txt', 'data-testid': 'script-hermes-undo-all', disabled: busy, title: "Undo all of Hermes' changes", onClick: () => void onUndoAll(), children: 'Undo all' }, 'ua'),
    jsx('button', { type: 'button', className: 'fw-btn fw-btn-primary fss2-hd-txt', 'data-testid': 'script-hermes-accept-all', disabled: busy, title: "Accept all of Hermes' changes", onClick: () => void onAcceptAll(), children: 'Accept all' }, 'aa')
  ] })
}

/** ✕ Undo / ✓ Accept at the current change: right of the paper (D-1 Tafel 1 A); narrow: right after the change's text. */
export function ChangeActions({ editor, entry, busy, onUndo, onAccept, tick }) {
  const ref = useRef(null)
  const [pos, setPos] = useState(null)
  useEffect(() => {
    const box = ref.current, ed = editor
    if (!box || !ed || !entry) { setPos(null); return }
    const at = ed.actions.changeBox(entry.change.id)
    const host = box.parentElement.getBoundingClientRect()
    const content = ed.view.contentDOM.getBoundingClientRect()
    const scroller = ed.view.scrollDOM.getBoundingClientRect()
    if (!at || at.bottom < scroller.top || at.top > scroller.bottom) { setPos(null); return }
    // Board D-1 Tafel 1 A (w15-scr SCR-074; Final Draft revision marks sit in the margin): the pair never covers text.
    // 1. In the desk right of the paper when it fits there. 2. Else after the END of the change's visual row (never
    // right after the change mid-line) when the row, the row above and below are free there up to the text column's
    // end. 3. Else in the paper's left margin beside the row. 4. Else in the gap just above or below the row. Every
    // candidate is tested against the glyph rects of the sheet's lines and the asterisks it would overlap.
    const w = box.offsetWidth || 56, h = box.offsetHeight || 30
    const gap = 12
    const cs = getComputedStyle(ed.view.contentDOM)
    const textRight = content.right - (parseFloat(cs.paddingRight) || 0)
    const textLeft = content.left + (parseFloat(cs.paddingLeft) || 0)
    const mid = (at.top + at.bottom) / 2, lh = Math.max(1, at.bottom - at.top)
    const glyphs = []
    const range = document.createRange()
    for (const line of ed.view.contentDOM.querySelectorAll('.cm-line')) {
      const lr = line.getBoundingClientRect()
      if (lr.bottom < mid - h - lh * 2 || lr.top > mid + h + lh * 2) continue
      range.selectNodeContents(line)
      for (const r of range.getClientRects()) if (r.width >= 1 && r.height >= 1) glyphs.push(r)
    }
    const rects = [...glyphs]
    for (const e of ed.view.dom.querySelectorAll('.sp-rev-ast')) { const r = e.getBoundingClientRect(); if (r.width >= 1) rects.push(r) }
    const free = (l, cy) => {
      const L = host.left + l, R = L + w, T = cy - h / 2, B = cy + h / 2
      return L >= host.left && R <= host.right && T >= scroller.top && B <= scroller.bottom &&
        !rects.some(r => r.right > L && r.left < R && r.bottom > T && r.top < B)
    }
    const rowEnd = glyphs.filter(r => Math.abs((r.top + r.bottom) / 2 - mid) < lh / 2).reduce((m, r) => Math.max(m, r.right), at.right || content.left)
    const candidates = [
      [content.right - host.left + gap, mid],
      [Math.min(rowEnd + gap, textRight - w) - host.left, mid],
      [textLeft - gap - w - host.left, mid],
      [(at.right || textLeft) - host.left - w / 2, at.top - h / 2 - 1],
      [(at.right || textLeft) - host.left - w / 2, at.bottom + h / 2 + 1]
    ]
    const outsideFits = content.right - host.left + gap + w <= host.width - 4
    const pick = (outsideFits ? candidates : candidates.slice(1)).find(([l, cy]) => free(l, cy)) || candidates[outsideFits ? 0 : 1]
    setPos({ top: Math.round(pick[1] - host.top), left: Math.round(pick[0]) })
  }, [tick, entry && entry.change.id, editor])
  if (!entry) return null
  return jsx('div', { className: 'fss2-rev', children: jsxs('div', { ref, className: 'fss2-rev-box', 'data-testid': 'script-change-actions', 'data-change': entry.change.id, style: pos ? { top: pos.top + 'px', left: pos.left + 'px' } : { visibility: 'hidden' }, children: [
    iconBtn('script-change-undo', 'Undo this change', 'undo', () => void onUndo(), busy),
    iconBtn('script-change-accept', 'Accept this change', 'check', () => void onAccept(), busy)
  ] }) })
}

export const HERMES_DID_CSS = `
.fss2-hd{grid-column:2;grid-row:2;align-self:start;position:relative;z-index:3;display:flex;align-items:center;gap:8px;min-width:0;min-height:var(--fw-bar-h);padding:0 4px 0 8px;background:var(--ui-bg-chrome);border-bottom:1px solid var(--fw-line);color:var(--ui-text-primary);font-size:var(--fw-fs,.75rem)}
.fss2-hd-mark{flex:none}
.fss2-hd-text{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fss2-hd-at{color:var(--ui-text-secondary);font-variant-numeric:tabular-nums}
.fss2-hd .fw-btn{display:inline-flex;align-items:center;justify-content:center;flex:none;width:var(--fw-ctl-h);height:var(--fw-ctl-h);min-width:0;padding:0;border:1px solid transparent;border-radius:var(--fw-r1);background:transparent;box-shadow:none;color:var(--fw-t1);cursor:pointer}
.fss2-hd .fw-btn:hover:not(:disabled){background:var(--fw-hover)}
.fss2-hd .fw-btn:disabled{opacity:.5;cursor:default}
.fss2-hd .fw-btn:focus-visible{outline:2px solid var(--dt-ring,var(--ui-accent));outline-offset:1px}
.fss2-hd .fw-ic{width:1rem;height:1rem;flex:none;fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}
.fss2-hd-err{flex:none;color:var(--ui-text-secondary);font-size:var(--fw-fs-meta,.6875rem)}
.fss2-hd-nav{display:inline-flex;align-items:center;flex:none;gap:0;margin-right:8px}
.fss2-hd-pos{min-width:3.5ch;text-align:center;color:var(--ui-text-secondary);font-variant-numeric:tabular-nums}
.fss2-hd .fw-btn.fss2-hd-txt{width:auto;padding:0 8px;font:inherit;font-size:var(--fw-fs,.75rem);white-space:nowrap}
.fss2-hd .fw-btn.fw-btn-primary{background:var(--fw-accent);color:var(--fw-on-accent);border-color:transparent}
.fss2-hd .fw-btn.fw-btn-primary:hover:not(:disabled){background:var(--fw-accent-hover);color:var(--fw-on-accent)}
.fss2-desk .sp-editor{--sp-rev-ok:var(--ui-green);--sp-rev-no:var(--ui-red)}
/* The current change's Undo / Accept (D-1 Tafel 1 A): beside the page, a quiet framed pair of icon buttons. */
.fss2-rev{grid-column:2;grid-row:2;position:relative;min-width:0;min-height:0;overflow:hidden;pointer-events:none;z-index:2}
.fss2-rev-box{position:absolute;display:flex;gap:0;transform:translateY(-50%);pointer-events:auto;border:1px solid var(--fw-line-strong);border-radius:var(--fw-r1);background:var(--ui-bg-chrome)}
.fss2-rev-box .fw-btn{display:inline-flex;align-items:center;justify-content:center;width:var(--fw-ctl-h);height:var(--fw-ctl-h);min-width:0;padding:0;border:1px solid transparent;border-radius:var(--fw-r1);background:transparent;color:var(--fw-t1);cursor:pointer}
.fss2-rev-box .fw-btn:hover:not(:disabled){background:var(--fw-hover)}
.fss2-rev-box .fw-btn:focus-visible{outline:2px solid var(--dt-ring,var(--ui-accent));outline-offset:1px}
.fss2-rev-box .fw-ic{width:1rem;height:1rem;fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}
.fss2-write.is-focus>.fss2-rev{grid-column:1;grid-row:1/3}
@container fss2 (max-width: 900px){.fss2-rev{grid-column:1}}
/* A scene with open Hermes changes: a neutral dot in the act-chevron column at the number's height (board). */
.fss2-scene{position:relative}
.fss2-rev-dot{position:absolute;left:calc(6px + .4375rem - 3px);top:calc(5px + .5rem - 3px);width:.375rem;height:.375rem;border-radius:var(--fw-r1);background:var(--ui-text-secondary);pointer-events:none}
.fss2-write.is-focus>.fss2-hd{grid-column:1;grid-row:1}
@container fss2 (max-width: 900px){.fss2-hd{grid-column:1}}
/* The mark under the scene number, right-aligned in the number column: the heading column keeps its width and lines. */
.fss2-scene .fss2-num.has-h{display:flex;flex-direction:column;align-items:flex-end;gap:2px}
` + HERMES_MARK_CSS
