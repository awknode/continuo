// "Place with its parent" (lane fs-obvb): a continuation take (extend / prepend / fill gap) into the
// cut, joined to its parent take at the frames its continuation data names. Shoot's Take tab sends
// { take, parents, relation, seams } here ($timelineContinueRequest); the Timeline plans ONE apply:
// a parent not yet on V1 is appended first (its whole take), then the agent's own verb
// `place_with_parent` lands the take at the join (backend timeline/ops_continue.py, its JS twin
// ../ops/timeline-continue.js). One write, one undo step; the joins come back as record frames.
import { atom } from "@hermes/plugin-sdk";
import { formatTimecode } from "./timeline-model.js";
import { isTakeId } from "../ops/timeline-take-ids.js";
import { modChord } from "../../shared/util/constants.js";

// { take: { ref, label }, parents: [{ ref, label }], relation, seams: { exit?, entry? }, n }
const $timelineContinueRequest = atom(null)
const RELATION_WORD = { extends: 'after', prepends: 'before', bridges: 'between' }

/** The request Shoot can send for a finished continuation take, or null with the reason. */
function continueRequestOf(take, parents, mctx) {
  if (!take || !isTakeId(take.ref)) return { request: null, why: 'Only a finished take of this project goes into the cut' }
  if (!mctx || !RELATION_WORD[mctx.relation]) return { request: null, why: 'This take does not continue another take' }
  const seams = mctx.seams || {}
  const need = mctx.relation === 'extends' ? ['exit'] : mctx.relation === 'prepends' ? ['entry'] : ['exit', 'entry']
  if (need.some(k => !seams[k] || !Number.isInteger(seams[k].frame))) return { request: null, why: 'The join frames of this take are unknown' }
  const count = mctx.relation === 'bridges' ? 2 : 1
  if (!Array.isArray(parents) || parents.length < count || parents.slice(0, count).some(p => !p || !isTakeId(p.ref))) return { request: null, why: 'Its parent take is not a take of this project' }
  return { request: { take: { ref: take.ref, label: String(take.label || '').slice(0, 80) }, parents: parents.slice(0, count).map(p => ({ ref: p.ref, label: String(p.label || '').slice(0, 80) })),
    relation: mctx.relation, seams: Object.fromEntries(need.map(k => [k, seams[k].frame])) }, why: '' }
}

// The highest `c<n>` id in use, so the ids the plan names match the ones the verbs mint (newId).
function nextClipNumber(state) {
  let highest = 0
  for (const t of (state && state.timelines) || []) for (const track of t.tracks || []) for (const item of track.items || []) {
    const m = /^c(\d{1,9})$/.exec(String(item.id || '')); if (m) highest = Math.max(highest, Number(m[1]))
  }
  return highest
}

/**
 * The ops of one "Place with its parent" on `model` (the view model) and `state` (the document):
 * parents missing from V1 are appended with explicit ids, then place_with_parent on the first parent
 * (bridges: next = the second). A parent already on V1 is used where it is (its first clip).
 */
function continueOps(model, state, request) {
  const story = model.tracks.find(t => t.role === 'storyline')
  const onStory = ref => story ? story.items.find(i => i.type === 'clip' && i.ref === ref) : null
  let n = nextClipNumber(state)
  const ops = [], ids = []
  for (const parent of request.parents) {
    const found = onStory(parent.ref)
    if (found) { ids.push(found.id); continue }
    const id = `c${++n}`
    ops.push({ op: 'append', track: story ? story.id : 'V1', clip: { id, source: { kind: 'take', ref: parent.ref }, label: parent.label || '', audio: 'on' } })
    ids.push(id)
  }
  const take = { id: `c${++n}`, source: { kind: 'take', ref: request.take.ref }, label: request.take.label || '' }
  ops.push({ op: 'place_with_parent', clip: ids[0], take, relation: request.relation, seams: request.seams, ...(request.relation === 'bridges' ? { next: ids[1] } : {}) })
  const what = request.take.label || 'the take'
  const label = `Place ${what} ${RELATION_WORD[request.relation]} its parent`.slice(0, 120)
  return { ops, label, takeId: take.id, added: ops.length - 1 }
}

/** The bar's statement after the place: where the joins landed (never a button; Ctrl+Z undoes). */
function continueNote(model, request, results) {
  const last = Array.isArray(results) && results.length ? results[results.length - 1] : null
  const joins = last && Array.isArray(last.joins) ? last.joins : []
  const at = joins.map(f => formatTimecode(model.startTc + f, model.rate)).join(' and ')
  return `Placed ${RELATION_WORD[request.relation]} its parent${at ? ` · joins at ${at}` : ''} · ${modChord('Z')} undoes`
}

export { $timelineContinueRequest, continueNote, continueOps, continueRequestOf, nextClipNumber }
