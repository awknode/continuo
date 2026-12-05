// What an edit changed, for the agent and the "Hermes did" line: created/removed ids, the
// changed items and placed_refs (source refs no timeline used before, so Media can show
// "in cut" and keep them). Twin of summarize/refs_of in
// backend/film-suite/dashboard/timeline/document.py; the fixtures carry the Python summary.

export function refsOf(state) {
  const out = new Map()
  for (const timeline of state.timelines) {
    for (const track of timeline.tracks) {
      for (const item of track.items || []) {
        if (item.type !== 'clip' || item.source.kind === 'cut') continue // w23-bins: a nested cut is no media
        const ref = item.source.ref
        if (!out.has(ref)) out.set(ref, { ref, kind: item.source.kind, timelines: [], clips: 0 })
        const entry = out.get(ref)
        entry.clips++
        if (!entry.timelines.includes(timeline.id)) entry.timelines.push(timeline.id)
      }
    }
  }
  return out
}

function index(state) {
  const found = new Map()
  for (const timeline of state.timelines) {
    for (const track of timeline.tracks) for (const item of track.items || []) found.set(item.id, [track.id, item])
    for (const marker of timeline.markers) found.set(marker.id, ['markers', marker])
    for (const transition of timeline.transitions || []) found.set(transition.id, ['transitions', transition])
  }
  return found
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
// Python's sorted() on str compares code points; so does this for the ids we allow.
const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0)

export function summarize(before, after) {
  const oldIds = index(before), newIds = index(after)
  const created = [...newIds.keys()].filter(id => !oldIds.has(id))
  const removed = [...oldIds.keys()].filter(id => !newIds.has(id))
  const changed = [...newIds.keys()].filter(id => oldIds.has(id) && !same(newIds.get(id)[1], oldIds.get(id)[1]))
    .map(id => ({ track: newIds.get(id)[0], item: newIds.get(id)[1] }))
  for (const id of created) changed.push({ track: newIds.get(id)[0], item: newIds.get(id)[1] })
  const had = refsOf(before)
  const placed = [...refsOf(after).keys()].filter(ref => !had.has(ref)).sort(byCodePoint)
  return { created, removed, changed, placed_refs: placed, active: after.active, timelines: after.timelines.map(t => t.id) }
}
