// Nested cuts in the monitor (lane w23-bins, CUT-180): the active cut with every nested clip replaced by what it shows.
// Twin of backend/film-suite/dashboard/timeline_export/export_nest.py (the film), so Cut plays what Deliver renders:
// the inner V1 where the nest is (gaps and the part past the inner end black), the inner V2 on V2, the inner sound
// tracks and song lane at the nest's place, cut to the nest's [source_in, source_in + duration). Pure; never mutates.
// Where the export refuses (sound or V2 overlap) the monitor shows the picture and leaves that sound out.
const SEP = '~'
const isNest = item => item && item.type === 'clip' && item.source && item.source.kind === 'cut'
const clone = v => JSON.parse(JSON.stringify(v))

function lengthOf(t) {
  let end = 0
  for (const tr of t.tracks || []) {
    if (tr.kind === 'music') { if (tr.music) end = Math.max(end, (tr.music.record_start_frame || 0) + (tr.music.duration_frames || 0)); continue }
    if (tr.kind === 'video' && tr.role === 'storyline') { end = Math.max(end, (tr.items || []).reduce((s, i) => s + (i.duration_frames || 0), 0)); continue }
    for (const i of tr.items || []) if (i.type === 'clip' && Number.isInteger(i.record_start_frame)) end = Math.max(end, i.record_start_frame + (i.duration_frames || 0))
  }
  return end
}

function srcFrames(item, frames, rate) {
  const r = item.source_rate || rate
  const sp = item.retime && item.retime.speed ? item.retime.speed : { num: 1, den: 1 }
  return Math.floor((frames * r.num * sp.num * rate.den) / (r.den * sp.den * rate.num))
}

function piece(item, head, length, rate, nestId) {
  const p = {}
  for (const [k, v] of Object.entries(item)) if (!k.startsWith('__') && k !== 'record_start_frame' && k !== 'attach') p[k] = clone(v)
  p.id = nestId + SEP + item.id
  p.duration_frames = length
  if (head && !(item.source && item.source.kind === 'picture')) p.source_in_frame = (item.source_in_frame || 0) + srcFrames(item, head, rate)
  return p
}

function trackPieces(inner, role, first, last) {
  const tr = (inner.tracks || []).find(t => t.kind === 'video' && t.role === role)
  if (!tr || (role === 'overlay' && tr.enabled === false)) return []
  const out = []
  let at = 0
  for (const item of tr.items || []) {
    const start = role === 'storyline' ? at : item.record_start_frame
    const end = start + item.duration_frames
    if (role === 'storyline') at = end
    const lo = Math.max(start, first), hi = Math.min(end, last)
    if (hi > lo) out.push([lo, hi, item.type === 'clip' && item.enabled !== false ? { ...item, __start: start } : null])
  }
  return out
}

function flattenTimeline(state, timeline, depth = 0) {
  if (depth > 16) return clone(timeline)
  const out = clone(timeline)
  const byId = new Map(state.timelines.map(t => [t.id, t]))
  const over = [], sounds = [], songs = []
  for (const track of out.tracks) {
    if (track.kind !== 'video') continue
    const story = track.role === 'storyline'
    const items = []
    let at = 0
    for (const item of track.items || []) {
      const start = story ? at : item.record_start_frame || 0
      if (story) at += item.duration_frames
      if (!isNest(item)) { items.push(item); continue }
      const raw = byId.get(item.source.ref)
      const inner = raw ? (raw.tracks.some(t => t.kind === 'video' && (t.items || []).some(isNest)) ? flattenTimeline(state, raw, depth + 1) : raw) : null
      const first = item.source_in_frame || 0, length = item.duration_frames, last = first + length
      const on = item.enabled !== false && inner
      const pieces = []
      for (const [lo, hi, it] of on ? trackPieces(inner, 'storyline', first, last) : []) {
        if (!it) { if (story) pieces.push({ id: `${item.id}${SEP}g${lo}`, type: 'gap', duration_frames: hi - lo }); continue }
        const p = piece(it, lo - it.__start, hi - lo, out.rate, item.id)
        if (!story) p.record_start_frame = start + (lo - first)
        pieces.push(p)
      }
      const covered = story ? pieces.reduce((s, p) => s + p.duration_frames, 0) : 0
      if (story && covered < length) pieces.push({ id: `${item.id}${SEP}black`, type: 'gap', duration_frames: length - covered })
      items.push(...pieces)
      if (!on) continue
      if (story) for (const [lo, hi, it] of trackPieces(inner, 'overlay', first, last)) {
        if (!it) continue
        const p = piece(it, lo - it.__start, hi - lo, out.rate, item.id); p.record_start_frame = start + (lo - first); over.push(p)
      }
      for (const it of inner.tracks) {
        if (it.kind === 'audio' && it.mute !== true) for (const s of it.items || []) {
          const a = s.record_start_frame, b = a + s.duration_frames, lo = Math.max(a, first), hi = Math.min(b, last)
          if (hi <= lo || s.enabled === false) continue
          const p = clone(s); delete p.attach; delete p.link
          p.id = item.id + SEP + s.id; p.record_start_frame = start + (lo - first); p.duration_frames = hi - lo
          if (lo > a) { p.source_in_frame = (s.source_in_frame || 0) + srcFrames(s, lo - a, out.rate); p.fade_in_frames = Math.max(0, (p.fade_in_frames || 0) - (lo - a)) }
          if (hi < b) p.fade_out_frames = Math.max(0, (p.fade_out_frames || 0) - (b - hi))
          sounds.push([it.role, p])
        } else if (it.kind === 'music' && it.music && it.enabled !== false) {
          const m = it.music, a = m.record_start_frame, b = a + m.duration_frames, lo = Math.max(a, first), hi = Math.min(b, last)
          if (hi > lo) songs.push({ ...clone(m), record_start_frame: start + (lo - first), source_in_frame: (m.source_in_frame || 0) + (lo - a), duration_frames: hi - lo })
        }
      }
    }
    track.items = items
  }
  const v2 = out.tracks.find(t => t.kind === 'video' && t.role === 'overlay')
  const free = (list, p) => !list.some(o => p.record_start_frame < o.record_start_frame + o.duration_frames && o.record_start_frame < p.record_start_frame + p.duration_frames)
  if (v2) { for (const p of over) if (free(v2.items, p)) v2.items.push(p); v2.items.sort((x, y) => x.record_start_frame - y.record_start_frame) }
  for (const [role, p] of sounds) {
    let tr = out.tracks.find(t => t.kind === 'audio' && t.role === role)
    if (!tr) {
      const ids = new Set(out.tracks.map(t => t.id)), id = ['A1', 'A2', 'A3'].find(i => !ids.has(i))
      if (!id || out.tracks.filter(t => t.kind === 'audio').length >= 3) continue
      tr = { id, kind: 'audio', role, gain_db: 0, mute: false, solo: false, locked: false, items: [] }
      out.tracks.push(tr)
    }
    if (free(tr.items, p)) { tr.items.push(p); tr.items.sort((x, y) => x.record_start_frame - y.record_start_frame) }
  }
  const lane = out.tracks.find(t => t.kind === 'music')
  if (lane && !lane.music && songs.length === 1) lane.music = songs[0]
  return out
}

/** The state the monitor plays: the active cut with its nests flattened (the same state when it has none). */
function playState(state) {
  if (!state || !Array.isArray(state.timelines)) return state
  const i = state.timelines.findIndex(t => t.id === state.active)
  const t = state.timelines[i]
  if (!t || !(t.tracks || []).some(tr => tr.kind === 'video' && (tr.items || []).some(isNest))) return state
  const timelines = state.timelines.slice()
  timelines[i] = flattenTimeline(state, t)
  return { ...state, timelines }
}

export { SEP as NEST_SEP, flattenTimeline, isNest, lengthOf as nestLength, playState }
