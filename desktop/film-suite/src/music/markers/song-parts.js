// w18-aedit item 3 (AUD-133/129; owner audit 4 and 7; Logic Pro's Arrangement track names the parts of a song): ONE
// list of named song parts for the Sections band, the inspector Markers list and the bridge snapshot Hermes reads.
// Source: the song map's `sections` track (SongFormer) when it is ready; the label is the engine's, capitalised
// (intro -> Intro). `silence` is not a part of the song (the Silence lane shows it). Without a song map the basic
// analysis' letter segments read "Part 1…N": a letter (A, B, A) claims a repeat the basic analysis does not know; a word
// label the analysis gives (Intro) is kept, capitalised.

const cap = s => { const t = String(s || '').trim(); return t ? t[0].toUpperCase() + t.slice(1) : '' }
const SKIP = new Set(['silence', 'end', 'start'])

// w18-aedit2 item 2 (owner decision Q2; Logic's Arrangement track names a part once, however many sections it spans):
// neighbouring parts with the same name are ONE part (start of the first, end of the last), re-indexed. The stored song map
// stays unchanged: this is the one read the band, the inspector Markers list and Hermes' snapshot share.
const mergeEqual = parts => parts.reduce((out, p) => {
  const last = out[out.length - 1]
  if (last && last.label === p.label) { last.end = p.end; return out }
  out.push({ ...p, index: out.length }); return out
}, [])

/** { source: 'song-map' | 'analysis' | 'none', parts: [{ time, end, label, index }] }. */
function songParts(args = {}) {
  const r = songPartsRaw(args)
  return { source: r.source, parts: mergeEqual(r.parts) }
}

function songPartsRaw({ map = null, basic = null, duration = 0 } = {}) {
  const dur = Number(duration) > 0 ? Number(duration) : Infinity
  const fromMap = (Array.isArray(map) ? map : [])
    .map(s => ({ time: Number(s?.start), end: Number(s?.end), label: cap(s?.label) }))
    .filter(s => Number.isFinite(s.time) && s.label && !SKIP.has(s.label.toLowerCase()))
  if (fromMap.length) {
    const list = fromMap.sort((a, b) => a.time - b.time)
    return { source: 'song-map', parts: list.map((s, i) => ({ ...s, end: Math.min(dur, i + 1 < list.length ? list[i + 1].time : (Number.isFinite(s.end) && s.end > s.time ? s.end : dur)), index: i })) }
  }
  const list = (Array.isArray(basic) ? basic : [])
    .map(s => ({ time: Number(typeof s === 'number' ? s : s?.time ?? s?.start ?? s?.time_seconds), end: Number(s?.end), word: typeof s?.label === 'string' && s.label.trim().length > 1 ? cap(s.label) : '' }))
    .filter(s => Number.isFinite(s.time)).sort((a, b) => a.time - b.time)
  if (!list.length) return { source: 'none', parts: [] }
  return { source: 'analysis', parts: list.map((s, i) => ({ time: s.time, end: Math.min(dur, i + 1 < list.length ? list[i + 1].time : (Number.isFinite(s.end) && s.end > s.time ? s.end : dur)), label: s.word || `Part ${i + 1}`, index: i })) }
}

/** Parts as the analysis `sections` shape ({ time, end, label }) for the readers that take that shape. */
const songPartsAsSections = parts => parts.map(p => ({ time: p.time, end: p.end, label: p.label }))

export { songParts, songPartsAsSections }
