// Song map rows (lane w6-song item 4): the tracks of studio.song-map/1 as rows under the waveform, on the
// waveform's own clock (viewStart / viewEnd / width of the Music timeline, so a row mark sits at the same x as the
// beat it belongs to). Track names only; the value shows on hover (and in the row's title); each row can be hidden
// and "Show all" brings them back (stored per machine). Analyse stays one action: when an Analyse job finishes the
// map starts (POST /music/song-map/start, the agent's continuo_song_map_start); opening a song only reads the map
// kept for this file (GET /music/song-map, the agent's continuo_song_map_read), so the rows show exactly what the
// agent reads.
import { rest } from "../../shared/api/runtime.js";
import { storageGet, storageSet } from "../../shared/api/storage.js";
import { useEffect, useMemo, useRef, useState } from "../../shared/util/react.js";
import { atom, useValue } from "@hermes/plugin-sdk";
import { $lyricsAligned } from "../../audio/lyrics-section.js";
import { $shootContext } from "../../shared/api/state.js";
import { FW_TOKENS } from "../../shared/ui/theme.js";
import { jsx, jsxs } from "react/jsx-runtime";
import { requestContext, requestContextQuery } from "../../project/context/request-context.js";
import { audioHitEnvelope, audioTicks } from "../view/audio-lanes.js";

// w18-aedit item 3 (AUD-133): the song map's sections of the open song ({ source, sections } or null), published by the
// rows that read the map, so the Sections band, the inspector Markers list and the bridge read ONE list (song-parts.js).
const $smapSections = atom(null)
import { wordsHeadName, wordsLaneBody, wordsRunning } from "./words-lane.js"; // w18-amap words; w18-amapc running state
import { frameJob } from "../../page/frame/frame-jobs.js"; // w22-words: the read's words job is a row of the Jobs popover

const SMAP_HIDDEN_KEY = 'filmSuite.music.mapRows.hidden'
const SMAP_ROW_H = 24
const SMAP_HOVER_PX = 6

const smapNum = (v, d = 2) => (Number.isFinite(Number(v)) ? Number(v).toFixed(d) : '—')
const smapTime = t => { const s = Math.max(0, Number(t) || 0); return `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}` }
const smapBar = b => (Number.isFinite(Number(b)) ? ` · bar ${Number(b).toFixed(2)}` : '')
const SMAP_NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
const smapMidi = m => (Number.isFinite(m) ? `${SMAP_NOTE[((m % 12) + 12) % 12]}${Math.floor(m / 12) - 1}` : '')

// The value a row shows at time t (the same rule as music_core/song_map.track_value for curves; events and spans
// answer the nearest mark within 6 px / the span under the pointer).
function songMapValueAt(track, t, pxPerSec = 100) {
  if (!track || track.status !== 'ready' || track.data == null) return track ? { text: track.status_label || '' } : null
  const d = track.data
  if (Array.isArray(d)) {
    if (track.kind === 'spans') {
      const s = d.find(x => t >= x.start && t < x.end)
      return s ? { text: `${s.label ? s.label + ' · ' : ''}${smapTime(s.start)}–${smapTime(s.end)}${s.value != null ? ' · ' + smapNum(s.value) : ''}`, t: s.start, value: s.value ?? null, label: s.label ?? null } : null
    }
    let best = null
    for (const e of d) if (!best || Math.abs(e.t - t) < Math.abs(best.t - t)) best = e
    if (!best || Math.abs(best.t - t) * pxPerSec > SMAP_HOVER_PX) return null
    return { text: `${best.word ? best.word + ' · ' : ''}${smapTime(best.t)}${smapBar(best.bar)} · ${smapNum(best.value)}`, t: best.t, value: best.value ?? null, word: best.word ?? null }
  }
  if (Array.isArray(d.values)) {
    const i = Math.floor(t / d.hop_s)
    const v = i >= 0 && i < d.values.length ? d.values[i] : null
    return v == null ? null : { text: `${smapNum(v, 1)} dB`, t, value: v }
  }
  if (Array.isArray(d.points)) {
    let best = null
    for (const p of d.points) if (p.t <= t && (!best || p.t > best.t)) best = p
    return best ? { text: `${smapNum(best.value)}${smapBar(best.bar)}`, t: best.t, value: best.value } : null
  }
  if (Array.isArray(d.f0_hz)) {
    const i = Math.round(t / d.hop_s)
    const v = i >= 0 && i < d.f0_hz.length ? d.f0_hz[i] : null
    if (!v) return { text: 'unvoiced', t, value: 0 }
    return { text: `${smapNum(v, 1)} Hz · ${smapMidi(Math.round(69 + 12 * Math.log2(v / 440)))}`, t, value: v }
  }
  return null
}

// w22-words (Words job entry): the words job a read starts has no ledger record (/jobs/list), so it reports itself in
// the Jobs popover as the Audio analysis and Stems do (frameJob): "Words", Running until the job ends, then Done or
// Failed with the backend's message. It follows the job by its own status reads, so the row ends even when the song is
// closed before the job ends. One entry per job id: a second read joins the same job and adds no row.
const smapWordsSeen = new Set()
function smapWordsJob(jobId) {
  if (!jobId || smapWordsSeen.has(jobId)) return
  smapWordsSeen.add(jobId)
  frameJob('music', 'Words', () => new Promise(resolve => {
    const tick = async () => {
      const st = await rest(`/music/song-map/status?job_id=${jobId}`, { method: 'GET', timeoutMs: 15_000 }).catch(() => null)
      if (st && st.ok && st.status === 'running') { setTimeout(tick, 1000); return }
      resolve(st && st.ok && st.status === 'done' ? {} : { error: (st && st.error && st.error.message) || (st && st.message) || 'Reading the words failed' })
    }
    setTimeout(tick, 1000)
  })).catch(() => {})
}
function useSongMap({ source, approvedRoots, projectId, analyse, analysed }) {
  const [state, setState] = useState({ map: null, job: null, installed: null })
  const last = useRef({ status: null })
  const live = useRef(0)
  const roots = (approvedRoots || []).join('\n')
  const read = async () => {
    if (!source) return null
    const q = `song=${encodeURIComponent(source)}${requestContextQuery(approvedRoots || [], projectId ? { project_id: projectId } : null)}`
    const out = await rest(`/music/song-map?${q}`, { method: 'GET', timeoutMs: 30_000 }).catch(() => null)
    if (out && out.ok) setState({ map: out.map || null, job: out.job || null, installed: out.engine ? out.engine.installed : null })
    // w18-amapc (AUD-139): a map stored before word recognition comes with the words job its read started; the page
    // follows that job as it follows Analyse's (smap-run), and the words arrive without a reload.
    if (out && out.ok && out.job && out.job.status === 'running' && out.job.kind === 'words') smapWordsJob(out.job.job_id)
    if (out && out.ok && out.job && out.job.status === 'running') watch(out.job.job_id)
    return out
  }
  const watch = jobId => {
    const token = ++live.current
    const tick = async () => {
      if (token !== live.current) return
      const st = await rest(`/music/song-map/status?job_id=${jobId}`, { method: 'GET', timeoutMs: 15_000 }).catch(() => null)
      if (token !== live.current) return
      if (st && st.ok && st.status === 'running') { setState(s => ({ ...s, job: st })); setTimeout(tick, 600); return }
      if (st && st.ok && st.status === 'done') setState(s => ({ ...s, map: st.map, job: null }))
      else if (st && st.ok && st.kind === 'words') { setState(s => ({ ...s, job: null })); void read() } // a failed migration: the stored map, its reason
      else setState(s => ({ ...s, job: st && st.ok ? st : null }))
    }
    setTimeout(tick, 300)
  }
  const start = async () => {
    if (!source) return null
    const body = { song: source, ...requestContext(approvedRoots || [], projectId ? { project_id: projectId } : null) }
    const out = await rest('/music/song-map/start', { method: 'POST', body, timeoutMs: 30_000 }).catch(() => null)
    if (out && out.ok) {
      setState(s => ({ ...s, job: out.status === 'running' ? out : null, map: out.status === 'done' ? out.map : s.map }))
      if (out.status === 'running') watch(out.job_id)
    }
    return out
  }
  // w24-rest AUD-066: corrected lyrics were stored: the map aligns the words to them (words only) and the lane follows.
  const aligned = useValue($lyricsAligned)
  const alignedSeen = useRef(aligned)
  useEffect(() => { if (aligned !== alignedSeen.current) { alignedSeen.current = aligned; if (source && analysed) void start() } }, [aligned])
  // Opening a song reads the kept map only (never starts one).
  useEffect(() => { live.current++; setState({ map: null, job: null, installed: null }); if (source && analysed) void read() }, [source, roots, analysed])
  // Analyse is the one action: when its job ends with an analysis, the map starts on the same file.
  useEffect(() => {
    const prev = last.current.status
    last.current.status = analyse?.status || null
    if (prev === 'running' && analyse?.status === 'done' && analysed) void start()
  }, [analyse?.status, analysed])
  return { ...state, start, read }
}

// w7-spur: one track system. Every track (ruler, sections band, waveform, energy, the map's rows) has a head in a fixed
// column left of the data (96 px; 28 px with initials in a narrow pane), so no name lies over data and the data of every
// row starts at the ruler's 0. Hidden tracks leave the column; "+ N hidden" at its foot brings them all back. One list of
// hidden ids (map track ids and 'sections' for the band), kept per machine; a click and the agent's set_rows change it.
const $smapHidden = atom(null)
const smapHiddenNow = () => {
  const cur = $smapHidden.get()
  if (Array.isArray(cur)) return cur
  const saved = storageGet(SMAP_HIDDEN_KEY, [])
  return Array.isArray(saved) ? saved.filter(id => typeof id === 'string') : []
}
function smapSetHidden(list) {
  const next = [...new Set((Array.isArray(list) ? list : []).filter(id => typeof id === 'string' && id))]
  $smapHidden.set(next)
  storageSet(SMAP_HIDDEN_KEY, next)
  return next
}
const smapHide = id => smapSetHidden([...smapHiddenNow(), id])
function useSmapHidden() {
  const v = useValue($smapHidden)
  return Array.isArray(v) ? v : smapHiddenNow()
}

// One letter per head; where a letter is taken (by a fixed head or an earlier row) the head takes two: the first letter
// of its second word (Level (instr.) -> Li), else the next letters in order (Snare -> Sn, Silence -> Si, Words -> Wo).
// Every initial in the column then names one track. The fixed heads of the timeline keep their single letter.
const smapInitial = name => (String(name || '').trim()[0] || '·').toUpperCase()
const SMAP_FIXED_INITIALS = ['T', 'M', 'S', 'W', 'E'] // Time, Markers, Sections, Waveform, Energy
function smapInitials(names, reserved = SMAP_FIXED_INITIALS) {
  const used = new Set(reserved), out = {}
  for (const n of names) {
    const raw = String(n || '').trim(), words = raw.split(/[^A-Za-z]+/).filter(Boolean)
    const head = (words[0] || '·')[0].toUpperCase(), rest = (words[0] || '').slice(1).toLowerCase()
    const cands = [head, ...(words[1] ? [head + words[1][0].toLowerCase()] : []), ...[...rest].map(ch => head + ch)]
    const ini = cands.find(c => !used.has(c)) || head
    used.add(ini); out[raw] = ini
  }
  return out
}
// A function, not a module-level element: the bundle is also loaded without React (sandbox checks), so no jsx() at import.
const SmapEye = () => jsx('svg', { width: 14, height: 14, viewBox: '0 0 16 16', 'aria-hidden': 'true', focusable: 'false', children: jsx('path', { d: 'M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8zM8 10.2a2.2 2.2 0 100-4.4 2.2 2.2 0 000 4.4z', fill: 'none', stroke: 'currentColor', strokeWidth: 1.3, strokeLinejoin: 'round' }) })

// The head of one track: its name (an initial when narrow; the full name in the tooltip) and, when the track can be
// hidden, the eye (24 px hit area). id is the track id; testids follow the caller (smap-name / smap-hide for map rows).
function TrackHead({ id, name, count = null, initial = '', onHide = null, nameTestid = 'trk-name', hideTestid = 'trk-eye', className = '', extra = null }) {
  return jsxs('div', { className: `mpro-hd${className ? ' ' + className : ''}${onHide ? ' has-eye' : ''}`, 'data-testid': 'trk-head', 'data-id': id, title: name, children: [
    // The initial is drawn by CSS (data-init) in a narrow pane, so the text is the name only.
    // w18-amapd D3: a count after the name ("Words · 21 lines") in the meta tier (11 px --fw-t2), so it fits the 96 px head.
    jsx('span', { className: 'mpro-hd-name', 'data-testid': nameTestid, 'data-init': initial || smapInitial(name), children: jsx('span', { className: 'mpro-hd-full', children: name }) }, 'n'),
    count ? jsx('span', { className: 'mpro-hd-count', 'data-testid': 'trk-count', children: `·\u2009${count}` }, 'c') : null,
    onHide ? jsx('button', { type: 'button', className: 'mpro-eye', 'data-testid': hideTestid, 'aria-label': `Hide ${name}`, title: `Hide ${name}`, onClick: () => onHide(id), children: SmapEye() }, 'e') : null,
    // w35-ui GEM-216: a lane's own controls (a stem's S / M) sit in its head, never over the lane.
    extra
  ] })
}

// Bar lines (downbeats) of the view, drawn under the data of a lane.
function TrackBarLines({ bars, viewStart, viewEnd, width }) {
  if (!width || !Array.isArray(bars) || !bars.length) return null
  const span = Math.max(0.001, viewEnd - viewStart)
  return jsx('div', { className: 'mpro-barlines', 'data-testid': 'trk-bars', 'aria-hidden': 'true', children: bars.filter(t => t >= viewStart && t <= viewEnd).map(t =>
    jsx('i', { className: 'mpro-barline', 'data-t': t, style: { left: `${Math.round(((t - viewStart) / span) * width)}px` } }, `b${t}`)) })
}

// "+ N hidden" at the foot of the head column: one click shows every hidden track again.
function TrackFoot({ count, onShowAll }) {
  if (!count) return null
  return jsx('div', { className: 'mpro-foot', 'data-testid': 'trk-foot', children: jsx('button', { type: 'button', className: 'mpro-foot-btn', 'data-testid': 'smap-show-all', title: 'Show every hidden track again', onClick: onShowAll, 'data-init': `+${count}`, children: jsx('span', { className: 'mpro-hd-full', children: `+ ${count} hidden` }) }) })
}

function SongMapRow({ track, initial, viewStart, viewEnd, width, bars, onHide, rowH = SMAP_ROW_H, audio = false, wordsJob = null, beat = 0.5, songEnd = 0 }) {
  const span = Math.max(0.001, viewEnd - viewStart)
  const xAt = t => ((t - viewStart) / span) * width
  const [tip, setTip] = useState(null)
  const H = rowH - 1
  const d = track.data
  let body = null
  if (track.status !== 'ready' || d == null) {
    body = jsx('span', { className: 'smap-state', 'data-testid': 'smap-state', title: track.reason_text || '', children: track.status_label }, 's')
  } else if (Array.isArray(d) && track.kind === 'spans') {
    body = d.filter(s => s.end > viewStart && s.start < viewEnd).map((s, i) => {
      const l = Math.max(0, xAt(s.start)), r = Math.min(width, xAt(s.end))
      return jsx('i', { className: `smap-span is-${track.id}${i % 2 ? ' is-odd' : ''}`, 'data-testid': 'smap-mark', 'data-t': s.start, style: { left: `${l}px`, width: `${Math.max(1, r - l)}px` }, children: s.label ? jsx('span', { children: s.label }) : null }, `s${i}`)
    })
  } else if (Array.isArray(d) && audio && track.id !== 'words') {
    // w18-aedit item 4 (owner audit 6; kit .d2-tick): one neutral 1 px tick per hit, height by strength (3..16 px), ticks
    // closer than 2 px merged (the stronger stays), so a dense Hat lane never paints a solid slab and Crash stays visible.
    // w18-aedit2 item 4 (owner review; Logic / Pro Tools thin dense events at low zoom): hits closer than 3 px draw ONE
    // neutral density strip (a full-height 1 px column per pixel with hits, opacity = hits there / the most in any column);
    // zoomed in the single ticks come back.
    // w18-amapc item 3 (AUD-141; Ableton / Logic overviews draw a smoothed envelope of dense events): ONE filled area,
    // its height = the hit rate smoothed over ~1 beat of the map's clock, neutral --fw-t3, baseline at the lane bottom.
    // w18-amapd D1 (owner decision, AUD-141): a secondary lane under the waveform (Logic's / Ableton's overview): 80 % of
    // the lane (>= 2 px headroom), baseline on the lane bottom, --fw-t3 at 35 %, no outline, normalised by the song's
    // 95th percentile (audioHitEnvelope).
    const env = audioHitEnvelope(d, viewStart, viewEnd, width, beat, songEnd)
    const EH = Math.max(4, Math.min(H - 2, Math.round(H * 0.8)))
    const ys = env ? env.ys.map(y => Math.round((EH - y * EH) * 10) / 10) : null
    body = env
      ? jsx('div', { className: 'smap-dens', 'data-testid': 'smap-dens', 'data-rate': env.rate, 'data-hits': d.filter(e => e.t >= viewStart && e.t <= viewEnd).length, 'data-ys': ys.join(','),
        children: jsx('svg', { className: 'smap-env', width, height: EH, viewBox: `0 0 ${width} ${EH}`, preserveAspectRatio: 'none', 'aria-hidden': 'true',
          children: jsx('path', { d: `M0,${EH} ${ys.map((y, x) => `L${x},${y} L${x + 1},${y}`).join(' ')} L${ys.length},${EH} Z` }) }) }, 'dens')
      : audioTicks(d, viewStart, viewEnd, width).map((e, i) => jsx('i', { className: `smap-tick is-${track.id}`, 'data-testid': 'smap-mark', 'data-t': e.t, style: { left: `${e.x}px`, height: `${e.h}px` } }, `e${i}`))
  } else if (Array.isArray(d)) {
    body = d.filter(e => e.t >= viewStart && e.t <= viewEnd).map((e, i) => jsx('i', {
      className: `smap-tick is-${track.id}`, 'data-testid': 'smap-mark', 'data-t': e.t,
      style: { left: `${Math.round(xAt(e.t))}px`, height: `${Math.max(6, Math.round(H * Math.max(0.25, Math.min(1, Number(e.value) || 0.5))))}px` },
      children: e.word && width / span > 40 ? jsx('span', { children: e.word }) : null
    }, `e${i}`))
  } else {
    // curves: one polyline over the visible pixels (level in dB -60..0, novelty 0..1, melody MIDI 36..84)
    let path = '', pen = false
    const step = Math.max(1, Math.floor(width / 600))
    for (let x = 0; x <= width; x += step) {
      const t = viewStart + (x / width) * span
      let y = null
      if (Array.isArray(d.values)) { const v = d.values[Math.floor(t / d.hop_s)]; if (v != null) y = Math.max(0, Math.min(1, (v + 60) / 60)) }
      else if (Array.isArray(d.points)) { let b = null; for (const p of d.points) { if (p.t <= t) b = p; else break } if (b) y = Math.max(0, Math.min(1, b.value)) }
      else if (Array.isArray(d.f0_hz)) { const v = d.f0_hz[Math.round(t / d.hop_s)]; if (v) y = Math.max(0, Math.min(1, (69 + 12 * Math.log2(v / 440) - 36) / 48)) }
      if (y == null) { pen = false; continue }
      path += `${pen ? 'L' : 'M'}${x.toFixed(1)},${(H - 2 - y * (H - 4)).toFixed(1)} `
      pen = true
    }
    body = jsx('svg', { className: `smap-curve is-${track.id}`, width, height: H, viewBox: `0 0 ${width} ${H}`, 'aria-hidden': 'true', children: jsx('path', { d: path.trim() }) }, 'c')
  }
  // w18-amap words: the Words lane (lines and words at their time, a press seeks) from words-lane.js.
  // w18-amapd D3: "whole song" = the view spans the song (the map's duration).
  const whole = songEnd > 0 && viewStart <= 0.01 && viewEnd >= songEnd - 0.05
  if (track.id === 'words') body = wordsLaneBody({ track, viewStart, viewEnd, width, height: H, whole }) || body
  // w18-amapc (AUD-139): while the read's words migration runs, the Words lane names it with its progress.
  if (track.id === 'words' && wordsJob) body = wordsRunning(wordsJob)
  // end w18-amap words
  // The pointer is read on the lane (the data), never on the head.
  const onMove = event => {
    const box = event.currentTarget.getBoundingClientRect()
    const x = event.clientX - box.left
    const v = songMapValueAt(track, viewStart + (x / Math.max(1, width)) * span, width / span)
    setTip({ x, text: v ? v.text : '' })
  }
  return jsxs('div', {
    className: `smap-row is-${track.status}${audio ? ' is-audio' : ''}`, role: 'listitem', 'data-testid': 'smap-row', 'data-id': track.id, 'data-status': track.status, style: rowH !== SMAP_ROW_H ? { height: `${rowH}px` } : undefined,
    'data-engine': track.engine?.id || '', 'data-confidence': track.confidence ?? '', 'aria-label': track.name,
    children: [
      jsx(TrackHead, { id: track.id, name: track.name, count: track.id === 'words' && audio ? wordsHeadName(track, whole) : null, initial, onHide, nameTestid: 'smap-name', hideTestid: 'smap-hide' }, 'hd'),
      jsxs('div', { className: 'smap-lane', 'data-testid': 'smap-lane', title: tip && tip.text ? `${track.name} · ${tip.text}` : track.name, onPointerMove: onMove, onPointerLeave: () => setTip(null), children: [
        jsx(TrackBarLines, { bars, viewStart, viewEnd, width }, 'g'),
        jsx('div', { className: 'smap-data', children: body }, 'd'),
        // Narrow: the head shows an initial, so the hovered row names itself beside the value.
        tip ? jsxs('span', { className: 'smap-tipbox', style: { left: `${Math.min(Math.max(0, tip.x + 8), Math.max(0, width - 200))}px` }, children: [
          jsx('span', { className: 'smap-tip-name', 'data-testid': 'smap-tip-name', children: track.name }, 'n'),
          tip.text ? jsx('span', { className: 'smap-tip', 'data-testid': 'smap-tip', role: 'status', children: tip.text }, 't') : null
        ] }, 't') : null
      ] }, 'l')
    ]
  })
}

// w16-tv item 2 (Tafel 2 MOVED "lane eyes and + N hidden -> Lanes menu"; DESIGN.md lane heights): with lanesMenu the rows
// carry no eye and no foot, curves are 32 px and event/span rows 22 px, and onTracks reports the rows for the menu.
const AUDIO_ROW_H = { curve: 32 }
function SongMapRows({ source, approvedRoots, projectId: given = null, analyse, analysed, viewStart, viewEnd, width, bars = [], extraHidden = 0, onShowAll = null, lanesMenu = false, onTracks = null }) {
  // The project whose lyrics the map reads: the Suite's context (as the stems panel reads it), else the workbench's.
  const context = useValue($shootContext)
  const projectId = (context && context.project && context.project.project_id) || given
  const sm = useSongMap({ source, approvedRoots, projectId, analyse, analysed })
  const hidden = useSmapHidden()
  // The sections are the band under the ruler (its head hides it); the map's own Sections row is not drawn a second time.
  const tracks = useMemo(() => (sm.map?.tracks || []).filter(t => t.id !== 'sections'), [sm.map])
  const secTrack = (sm.map?.tracks || []).find(t => t.id === 'sections')
  const secData = secTrack && secTrack.status === 'ready' && Array.isArray(secTrack.data) ? secTrack.data : null
  useEffect(() => { $smapSections.set(source && secData ? { source, sections: secData } : null) }, [source, secData])
  useEffect(() => () => $smapSections.set(null), [])
  const initials = useMemo(() => smapInitials(tracks.map(t => t.name)), [tracks])
  const trackKey = tracks.map(t => `${t.id}:${t.name}`).join('|')
  useEffect(() => { if (onTracks) onTracks(tracks.map(t => ({ id: t.id, name: t.name }))) }, [trackKey, Boolean(onTracks)])
  if (!source || !analysed || !width) return lanesMenu ? null : jsx(TrackFoot, { count: extraHidden, onShowAll: () => { smapSetHidden([]); if (onShowAll) onShowAll() } })
  const running = sm.job && sm.job.status === 'running'
  const wordsJob = running && sm.job.kind === 'words' ? sm.job : null
  // w18-amapc item 3: one beat of the map's clock (median beat interval) smooths the drum envelope.
  const clockBeats = (sm.map && sm.map.clock && Array.isArray(sm.map.clock.beats)) ? sm.map.clock.beats : []
  const gaps = clockBeats.slice(1).map((t, i) => t - clockBeats[i]).filter(g => g > 0).sort((a, b) => a - b)
  const beat = gaps.length ? gaps[gaps.length >> 1] : 0.5
  const shownAll = tracks.filter(t => !hidden.includes(t.id))
  // w18-aedit item 4 (AUD-128; Pro Tools names missing plug-ins once, with their count): on Audio Edit two or more lanes the
  // song engine would fill read as ONE row with the count, never N "Not installed" rows.
  const missing = lanesMenu ? shownAll.filter(t => t.status === 'not_installed') : []
  const shown = missing.length >= 2 ? shownAll.filter(t => t.status !== 'not_installed') : shownAll
  const hiddenHere = tracks.length - shownAll.length
  const showAll = () => { smapSetHidden([]); if (onShowAll) onShowAll() }
  return jsxs('div', { className: 'smap', 'data-testid': 'smap', 'data-project': projectId || '', 'data-state': running ? 'running' : sm.map ? 'done' : 'none', 'data-hidden': hidden.join(','), role: 'list', 'aria-label': 'Song map', children: [
    running && !wordsJob ? jsx('span', { className: 'smap-run', 'data-testid': 'smap-run', role: 'status', children: `Song map · ${Math.round((Number(sm.job.progress) || 0) * 100)} %` }, 'r') : null,
    shown.length || missing.length >= 2 ? jsx('div', { className: 'smap-rows', 'data-testid': 'smap-rows', ...(lanesMenu ? { tabIndex: 0, 'aria-label': 'Lanes (scrolls)' } : {}), children: [
      ...shown.map(t => jsx(SongMapRow, { track: t, initial: initials[String(t.name || '').trim()], viewStart, viewEnd, width, bars, onHide: lanesMenu ? null : smapHide, rowH: lanesMenu ? (AUDIO_ROW_H[t.kind] || 22) : SMAP_ROW_H, audio: lanesMenu, wordsJob, beat, songEnd: Number(sm.map && sm.map.duration) || 0 }, t.id)),
      missing.length >= 2 ? jsxs('div', { className: 'smap-row smap-need', role: 'listitem', 'data-testid': 'smap-need-engine', 'data-count': missing.length, title: `Song engine (SongFormer) · Needed by ${missing.length} lanes: ${missing.map(t => t.name).join(' · ')}`, /* w18-aedit2 item 5 (owner Q1: no control without an action; the tooltip names the engine) */ children: [
        jsx(TrackHead, { id: 'engine', name: 'Song engine' }, 'hd'),
        jsxs('div', { className: 'smap-lane smap-need-l', children: [
          // w39-p2-detail2 (decided, rule 8): no sentence on the lane; which lanes need the engine is the row's tooltip.
        ] }, 'l')
      ] }, 'need') : null
    ] }, 'rows') : null,
    lanesMenu ? null : jsx(TrackFoot, { count: hiddenHere + extraHidden, onShowAll: showAll }, 'foot')
  ] })
}

const SMAP_CSS = `
.smap{${FW_TOKENS};position:relative}
.smap-run{position:absolute;right:6px;top:-22px;z-index:7;padding:0 6px;border-radius:var(--fw-r0,2px);background:var(--fw-row-sel);font-size:var(--fw-fs,.75rem);line-height:var(--fw-lh);color:var(--ui-text-secondary);pointer-events:none}
/* The rows scroll under the fixed ruler, band and waveform; the head column (the rows' first grid column) scrolls with them. */
.smap-rows{margin-left:calc(-1 * var(--mp-head));max-height:var(--mp-rows-h);overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;scrollbar-width:none;border-top:1px solid var(--fw-line)}
.smap-rows:focus-visible{outline:2px solid var(--ui-accent);outline-offset:-2px}
.smap-rows::-webkit-scrollbar{display:none}
.smap-row{display:grid;grid-template-columns:var(--mp-head) minmax(0,1fr);height:var(--fw-ctl-h-sm);border-bottom:1px solid var(--fw-line)}
.smap-row:last-child{border-bottom:0}
.smap-lane{position:relative;min-width:0;overflow:hidden;background:var(--fw-row-sel)}
.smap-data{position:absolute;inset:0;z-index:1}
.smap-state{position:absolute;left:6px;top:4px;font-size:.6875rem;line-height:var(--fw-lh);color:var(--ui-text-secondary)}
.smap-tick{position:absolute;bottom:0;width:1px;margin-left:0;background:var(--ui-text-primary);opacity:.8}
.smap-tick.is-kick{background:var(--ui-accent)}
.smap-tick>span{position:absolute;left:3px;bottom:2px;font-size:.6875rem;font-style:normal;line-height:calc(var(--fw-lh) - .125rem);color:var(--ui-text-primary);white-space:nowrap}
.smap-span{position:absolute;top:2px;bottom:2px;border-left:2px solid var(--ui-accent);background:color-mix(in srgb,var(--ui-accent) 18%,transparent);overflow:hidden}
.smap-span.is-odd{background:color-mix(in srgb,var(--ui-accent) 30%,transparent)}
.smap-span>span{position:absolute;left:4px;top:2px;font-size:.6875rem;font-style:normal;line-height:var(--fw-lh);color:var(--ui-text-primary);white-space:nowrap}
.smap-curve{position:absolute;left:0;top:0}
.smap-curve path{fill:none;stroke:var(--ui-accent);stroke-width:1.25}
.smap-tipbox{position:absolute;top:1px;z-index:9;display:inline-flex;gap:6px;max-width:200px;padding:1px 6px;border:1px solid var(--fw-line-strong);border-radius:var(--fw-r0,2px);background:var(--fw-row-sel,var(--fw-row-sel));color:var(--ui-text-primary);font-size:.6875rem;line-height:calc(var(--fw-lh) - .125rem);white-space:nowrap;overflow:hidden;pointer-events:none}
.smap-tip-name{display:none;color:var(--ui-text-secondary)}
.smap-tipbox:not(:has(.smap-tip)){display:none}
/* Heads: the same 11 px secondary label for every track; the eye is a 24 px control. */
.mpro-hd{${FW_TOKENS};display:flex;align-items:center;gap:2px;min-width:0;height:100%;padding:0 0 0 6px;border-right:1px solid var(--fw-line-2);background:linear-gradient(var(--fw-row-sel),var(--fw-row-sel)),var(--ui-bg-elevated,var(--ui-bg-chrome,#16181d));color:var(--ui-text-secondary);font-size:.6875rem;line-height:var(--fw-lh);overflow:hidden}
.mpro-trk{position:relative}
.mpro-trk>.mpro-hd,.mpro-stage>.mpro-hd{position:absolute;top:0;bottom:0;right:100%;width:var(--mp-head);height:auto;border-left:1px solid var(--fw-line);border-bottom:1px solid var(--fw-line)}
.mpro-trk.is-ruler>.mpro-hd{border-top:1px solid var(--fw-line);border-top-left-radius:var(--fw-r2);align-items:flex-start;padding-top:5px}
.smap-row>.mpro-hd{position:relative}
.mpro-hd-name{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mpro-eye{flex:none;display:inline-flex;align-items:center;justify-content:center;width:var(--fw-ctl-h-sm);height:var(--fw-ctl-h-sm);padding:0;border:0;border-radius:var(--fw-r0,2px);background:transparent;color:var(--ui-text-secondary);cursor:pointer}
.mpro-eye:hover{background:var(--fw-track);color:var(--ui-text-primary)}
.mpro-eye:focus-visible,.mpro-foot-btn:focus-visible{outline:2px solid var(--ui-accent);outline-offset:-2px}
.mpro-foot{${FW_TOKENS};margin-left:calc(-1 * var(--mp-head));width:var(--mp-head);border-top:1px solid var(--fw-line)}
.mpro-foot-btn{display:flex;align-items:center;width:100%;height:var(--fw-ctl-h-sm);padding:0 6px;border:0;background:linear-gradient(var(--fw-row-sel),var(--fw-row-sel)),var(--ui-bg-elevated,var(--ui-bg-chrome,#16181d));color:var(--ui-text-primary);font:inherit;font-size:.6875rem;white-space:nowrap;cursor:pointer}
/* the foot is a control: the edge every button has (fim-btn), so it never reads as one more lane; same 24 px, the layout does not move */
.mpro-foot-btn{border:1px solid var(--fw-line-2);border-radius:var(--fw-r1);background:var(--fw-track)}
.mpro-foot-btn:hover{background:var(--fw-row-sel);border-color:var(--ui-text-secondary)}
/* w18-aedit items 3-4 (board 2a, kit .d2-tick/.d2-span/.d2-curve): on Audio Edit every map lane is monochrome and neutral:
   ticks 1 px --fw-t2, spans --fw-t2 35 %, curves --fw-t2 1.25 px; the ground is the lane ground (no extra fill). */
.smap-row.is-audio>.smap-lane{background:var(--ui-bg-editor,var(--ui-bg-chrome))}
.smap-row.is-audio .smap-tick,.smap-row.is-audio .smap-tick.is-kick{width:1px;background:var(--fw-t2,var(--ui-text-secondary));opacity:1}
.smap-row.is-audio .smap-span,.smap-row.is-audio .smap-span.is-odd{top:5px;bottom:5px;border-left:0;background:color-mix(in srgb,var(--fw-t2,var(--ui-text-secondary)) 35%,transparent)}
.smap-row.is-audio .smap-curve path{stroke:var(--fw-t2,var(--ui-text-secondary))}
.smap-need{grid-template-columns:var(--mp-head) minmax(0,1fr);height:var(--fw-ctl-h-sm)}
.smap-need-l{display:flex;align-items:center;gap:8px;padding:0 0 0 8px;background:var(--ui-bg-editor,var(--ui-bg-chrome))}
.smap-need-t{color:var(--ui-text-secondary);font-size:var(--fw-fs,.75rem);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.smap-dens{position:absolute;inset:0;pointer-events:none}
.smap-dens>i{position:absolute;top:0;bottom:0;width:1px;background:var(--fw-t2,var(--ui-text-secondary))}
.smap-env{position:absolute;left:0;bottom:0;display:block}
.smap-env path{fill:var(--fw-t3,var(--ui-text-tertiary));fill-opacity:.35;stroke:none} /* w18-amapd D1: a secondary lane, dimmer than the waveform */
/* w18-amapd D2 (AUD-140): a narrow song part's two-letter short form sits in a label chip: the part's text style, --fw-hover fill, 2 px radius, 1 px sides */
/* w18-amapd D3: the Words head with its line count keeps a 4 px inset (the regions' own text inset) so "Words · 83 lines" fits the head */
.mpro.is-audio .mpro-hd:has(.mpro-hd-count){padding-left:4px}
.mpro-hd-count{flex:none;font-size:var(--fw-fs-meta,.6875rem);font-weight:400;white-space:nowrap;color:var(--fw-t2,var(--ui-text-secondary))}
.mpro-hd:has(.mpro-hd-count)>.mpro-hd-name{flex:0 1 auto}
@container fim (max-width: 640px){.mpro-hd-count{display:none}}
.mpro.is-audio .mpro-sec>.mpro-sec-chip{padding:0 1px;border-radius:var(--fw-r0,2px);background:var(--fw-hover);line-height:1rem;overflow:visible}
/* Bar lines run through every track under its data: opaque, 1 px, mixed from the row ground (contrast >= 1.5:1 measured). */
.mpro-barlines{position:absolute;inset:0;z-index:0;pointer-events:none}
.mpro-barline{position:absolute;top:0;bottom:0;width:1px;background:var(--mp-barline)}
@container fim (max-width: 640px){
  .mpro-hd{justify-content:center;padding:0}
  /* Initials: the name's text is kept (screen readers, the tooltip says it in full); the cell shows its first letter. */
  .mpro-hd-name>.mpro-hd-full,.mpro-foot-btn>.mpro-hd-full{display:none}
  .mpro-hd-name::before,.mpro-foot-btn::before{content:attr(data-init)}
  .mpro-hd-name{flex:none;text-align:center}
  /* The eye covers the initial's cell (>= 24 px) and shows on hover or focus; the initial stays readable otherwise. */
  .mpro-hd.has-eye .mpro-eye{position:absolute;inset:0;width:auto;height:auto;min-width:var(--fw-ctl-h-sm);min-height:var(--fw-ctl-h-sm);opacity:0;pointer-events:none;background:var(--fw-track)}
  .mpro-hd.has-eye:hover .mpro-eye,.smap-row:hover .mpro-hd.has-eye .mpro-eye,.mpro-hd.has-eye .mpro-eye:focus-visible{opacity:1;pointer-events:auto}
  .mpro-foot-btn{justify-content:center;padding:0}
  .smap-tip-name{display:inline}
  .smap-tipbox:not(:has(.smap-tip)){display:inline-flex}
}
`

export { $smapSections, SMAP_CSS, SMAP_HIDDEN_KEY, SongMapRows, smapInitials, TrackBarLines, TrackFoot, TrackHead, smapHide, smapHiddenNow, smapSetHidden, songMapValueAt, useSmapHidden };
