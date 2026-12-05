// Cuts as items (lane w23-bins, CUT-180): a cut placed inside another cut (a nested clip). Twin of
// backend/film-suite/dashboard/timeline/nest.py (the shared fixture suite tests/backend/fixtures/timeline/nest.json runs
// against both). Reference: Resolve's nested timelines / Premiere's nested sequences: one clip, live,
// with its own length. A nested clip's source is { kind: 'cut', ref: <timeline id> }.
// Imports only the schema: timeline-schema.js imports this module (checkNests), and a detour through
// timeline-lookup.js would read its constants before they exist (an import cycle).
import { fail } from './timeline-schema.js'

function checkArgs(args, required) {
  for (const key of Object.keys(args)) if (![...required, 'op', 'timeline'].includes(key)) fail('invalid_op', `${args.op}: unknown argument ${key}`)
  for (const key of required) if (!Object.prototype.hasOwnProperty.call(args, key)) fail('invalid_op', `${args.op}: missing argument ${key}`)
}

export const NEST_KIND = 'cut'

const pictureTracks = timeline => (timeline.tracks || []).filter(t => t.kind === 'video')

/** The cut ids this cut's picture tracks place directly (first-seen order). */
export function nestedRefs(timeline) {
  const out = []
  for (const track of pictureTracks(timeline)) for (const item of track.items || []) {
    const s = item.type === 'clip' ? item.source : null
    if (s && s.kind === NEST_KIND && !out.includes(s.ref)) out.push(s.ref)
  }
  return out
}

/** The cut's length: the end of its last item on any track (Cut's Length). */
export function timelineLength(timeline) {
  let end = 0
  for (const track of timeline.tracks || []) {
    if (track.kind === 'music') { const m = track.music; if (m && typeof m === 'object') end = Math.max(end, (m.record_start_frame || 0) + (m.duration_frames || 0)); continue }
    if (track.kind === 'video' && track.role === 'storyline') { end = Math.max(end, (track.items || []).reduce((s, i) => s + (i.duration_frames || 0), 0)); continue }
    for (const item of track.items || []) if (item.type === 'clip' && Number.isInteger(item.record_start_frame)) end = Math.max(end, item.record_start_frame + (item.duration_frames || 0))
  }
  return end
}

const byId = state => new Map((state.timelines || []).map(t => [t.id, t]))
export const nestUsers = (state, id) => state.timelines.filter(t => nestedRefs(t).includes(id)).map(t => t.id)

export function checkNests(state) {
  const cuts = byId(state)
  for (const t of state.timelines) for (const ref of nestedRefs(t)) {
    const inner = cuts.get(ref)
    if (!inner) fail('not_found', `${t.id}: the nested cut ${ref} does not exist`)
    if (inner.rate.num !== t.rate.num || inner.rate.den !== t.rate.den) fail('nest_rate', `${t.id}: the nested cut ${inner.name} runs at ${inner.rate.num}/${inner.rate.den} fps, this cut at ${t.rate.num}/${t.rate.den}`)
  }
  const mark = new Map()
  const visit = (id, path) => {
    mark.set(id, 1)
    for (const ref of nestedRefs(cuts.get(id))) {
      if (mark.get(ref) === 1) fail('nest_cycle', `a cut cannot contain itself (${[...path, id, ref].map(i => cuts.get(i).name).join(' > ')})`)
      if (!mark.has(ref)) visit(ref, [...path, id])
    }
    mark.set(id, 2)
  }
  for (const id of cuts.keys()) if (!mark.has(id)) visit(id, [])
}

/** { media_info, source_rate } of cut `ref` as a nested source; refuses an unknown, empty or self nest. */
export function nestInfo(state, ref, outer = null) {
  const inner = typeof ref === 'string' ? byId(state).get(ref) : null
  if (!inner) fail('not_found', `the cut ${ref} does not exist`)
  const frames = timelineLength(inner)
  if (frames < 1) fail('nest_empty', `the cut ${inner.name} is empty; there is nothing to place`)
  if (outer && outer.id === inner.id) fail('nest_cycle', `a cut cannot contain itself (${inner.name})`)
  return { media_info: { frames, width: inner.format.width, height: inner.format.height, has_audio: false }, source_rate: { ...inner.rate } }
}

export function opDeleteTimeline(state, args) {
  checkArgs(args, ['id'])
  const id = args.id
  const cuts = byId(state)
  if (!cuts.has(id)) fail('not_found', `timeline ${id} does not exist`)
  if (state.timelines.length === 1) fail('last_cut', `${cuts.get(id).name} is the project's only cut`)
  const holders = nestUsers(state, id).filter(t => t !== id)
  if (holders.length) fail('cut_in_use', `${cuts.get(id).name} is inside ` + holders.map(t => cuts.get(t).name).join(', '))
  const index = state.timelines.findIndex(t => t.id === id)
  state.timelines.splice(index, 1)
  if (state.active === id) state.active = state.timelines[Math.min(index, state.timelines.length - 1)].id
  return { op: 'delete_timeline', removed: [id] }
}

export const NEST_OPS = { delete_timeline: opDeleteTimeline }

// The first storyline clip; a nested cut's first frame is its own first clip (as Resolve shows it).
function posterOf(state, t, seen) {
  seen.add(t.id)
  const story = pictureTracks(t).find(tr => tr.role === 'storyline')
  const first = story ? (story.items || []).find(i => i.type === 'clip') : null
  if (!first) return null
  if (first.source.kind !== NEST_KIND) return first
  const inner = state.timelines.find(x => x.id === first.source.ref)
  return inner && !seen.has(inner.id) ? posterOf(state, inner, seen) : null
}

/** Media's facts of every cut, in document order (Media's Cuts group and the head selector read this). */
export function cutsList(state) {
  return state.timelines.map(t => {
    const frames = timelineLength(t)
    const clips = pictureTracks(t).flatMap(tr => (tr.items || []).filter(i => i.type === 'clip'))
    const poster = posterOf(state, t, new Set())
    return { id: t.id, name: t.name, active: t.id === state.active, frames, rate: { ...t.rate }, seconds: Math.round(frames * t.rate.den / t.rate.num * 1000) / 1000,
      width: t.format.width, height: t.format.height, clips: clips.length, poster: poster ? { kind: poster.source.kind, ref: poster.source.ref } : null,
      nests: nestedRefs(t), nested_in: nestUsers(state, t.id) }
  })
}
