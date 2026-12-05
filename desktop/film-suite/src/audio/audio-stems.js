// Audio page, Edit: stems (lane w3-audio, board E15 Edit ⑤ ⑥ ⑧). Under the waveform: before a separation
// "Separate stems" (split Vocals + rest | 4 stems, the model and whether it can run here); while it runs its % and
// Stop; after it the Mix row and one lane per stem with S / M (stems not heard turn pale; the waveform area grows to
// 150 px with stems), Play the audible stems, and "Add N stems to Media". Every action is one /audio/stems route,
// each also an agent tool (continuo_audio_stems_*); the agent's bridge actions run the same functions.
import { rest } from "../shared/api/runtime.js";
import { frameJob } from "../page/frame/frame-jobs.js";
import { useEffect, useRef, useState } from "../shared/util/react.js";
import { FwButton, FwSeg } from "../shared/ui/primitives/slider.js";
import { cn, useValue } from "@hermes/plugin-sdk";
import { $shootContext } from "../shared/api/state.js";
import { $audioStemsView } from "./audio-edit-inspector.js";
import { jsx, jsxs } from "react/jsx-runtime";
import { requestContext } from "../project/context/request-context.js";
import { MUTE_SOLO_CSS, MuteSoloPair } from "../shared/ui/components/mute-solo.js";

// w10-audio item 4 (E15 ④): the Edit waveform has a fixed 220 px; with stems it and the stem lanes share it
// (the Mix row + one 24 px lane per stem, 2 px apart, under a waveform of at least 80 px).
const AUDIO_WAVE_H = 220, STEM_LANE_H = 24, STEM_GAP = 2
const audioStemsHeight = stems => (stems > 0 ? (stems + 1) * STEM_LANE_H + stems * STEM_GAP : 0)
const audioWaveHeight = stems => (stems > 0 ? Math.max(80, AUDIO_WAVE_H - audioStemsHeight(stems)) : AUDIO_WAVE_H)

const SPLIT_OPTIONS = [{ id: 'vocals_rest', label: 'Vocals + rest' }, { id: 'four', label: '4 stems' }]
const failure = out => (out && out.error && (out.error.message || out.error)) || (out && out.detail) || 'Stems are unavailable.'

function stemPath(peaks) {
  if (!peaks || !peaks.length) return ''
  const n = peaks.length, top = [], bottom = []
  for (let i = 0; i < n; i++) { top.push(`${i},${(50 - peaks[i][1] * 50).toFixed(1)}`); bottom.push(`${n - 1 - i},${(50 - peaks[n - 1 - i][0] * 50).toFixed(1)}`) }
  return `M${top.join('L')}L${bottom.join('L')}Z`
}

/** An empty stem or one with no signal (every peak within -60 dBFS of zero) is named "silent". */
function stemSilent(peaks) {
  if (!Array.isArray(peaks) || !peaks.length) return true
  return peaks.every(p => Array.isArray(p) && Math.max(Math.abs(Number(p[0]) || 0), Math.abs(Number(p[1]) || 0)) < 0.001)
}

function StemLane({ stem, solo, mute, audible, onSolo, onMute }) {
  const d = stemPath(stem.peaks)
  return jsxs('div', { className: cn('aud-stem', !audible && 'is-pale'), 'data-testid': 'aud-stem', 'data-id': stem.id, 'data-audible': audible ? 'true' : 'false', children: [
    jsx('span', { className: 'aud-stem-n', children: stem.label }),
    jsx(MuteSoloPair, { className: 'aud-stem-sm', mute: { on: mute, title: `Mute ${stem.label}`, testid: 'aud-stem-mute', run: onMute }, solo: { on: solo, title: `Solo ${stem.label}`, testid: 'aud-stem-solo', run: onSolo } }),
    jsx('span', { className: 'aud-stem-w', children: d ? jsx('svg', { viewBox: `0 0 ${stem.peaks.length} 100`, preserveAspectRatio: 'none', 'aria-hidden': 'true', children: jsx('path', { d, fill: 'currentColor' }) }) : null })
  ] })
}

/** The stems panel under the Edit waveform. `api` (optional ref) receives the same functions for the agent bridge. */
function AudioStems({ track, approvedRoots, project: given = null, visible = true, api = null }) {
  const context = useValue($shootContext)
  const project = (context && context.project) || given
  const [split, setSplit] = useState('four')
  const [info, setInfo] = useState(null)
  const [result, setResult] = useState(null)
  const [job, setJob] = useState(null)
  const [note, setNote] = useState('')
  const [solo, setSolo] = useState([])
  const [mute, setMute] = useState([])
  const audio = useRef(null)
  const body = { path: track, ...requestContext(approvedRoots || [], project), split }

  const read = async () => {
    if (!track) return
    try {
      const out = await rest('/audio/stems/read', { method: 'POST', body, timeoutMs: 30_000 })
      if (out && out.ok) { setInfo(out); setResult(out.result || null) } else setNote(failure(out))
    } catch { setNote('Stems are unavailable.') }
  }
  useEffect(() => { setResult(null); setJob(null); setSolo([]); setMute([]); setNote(''); if (track && visible) void read() }, [track, split, visible && 'v'])
  useEffect(() => {
    if (!job || job.status !== 'running') return undefined
    let live = true
    const t = setInterval(async () => {
      const out = await rest('/audio/stems/status', { method: 'POST', body: { job_id: job.job_id }, timeoutMs: 15_000 }).catch(() => null)
      if (!live || !out) return
      if (!out.ok) { setJob(null); job.settle && job.settle(); return }
      setJob(j => ({ ...j, ...out }))
      if (out.status === 'done') { setResult(out.result); job.settle && job.settle() }
      if (out.status === 'error') { setNote(failure(out)); job.settle && job.settle() }
      if (out.status === 'stopped') { setNote('Stopped; nothing was kept.'); job.settle && job.settle() }
    }, 1000)
    return () => { live = false; clearInterval(t) }
  }, [job && job.job_id, job && job.status])

  const separate = async (want = split) => {
    if (!track) return { ok: false, reason_code: 'stems_no_file', message: 'No sound file open' }
    if (want !== split) setSplit(want)
    setNote('')
    const out = await rest('/audio/stems/start', { method: 'POST', body: { ...body, split: want }, timeoutMs: 60_000 }).catch(() => null)
    if (!out || !out.ok) { const message = failure(out); setNote(message); return { ok: false, reason_code: (out && out.error && out.error.code) || 'stems_unavailable', message } }
    if (out.status === 'done') { setResult(out.result); return { ok: true, status: 'done', job_id: null } }
    let settle = null
    frameJob('music', 'Stems', () => new Promise(resolve => { settle = resolve })).catch(() => {})
    setJob({ ...out, settle: () => settle && settle() })
    return { ok: true, status: out.status, job_id: out.job_id }
  }
  const stop = async () => {
    if (!job) return { ok: false, reason_code: 'stems_not_running', message: 'No separation is running.' }
    const out = await rest('/audio/stems/stop', { method: 'POST', body: { job_id: job.job_id }, timeoutMs: 15_000 }).catch(() => null)
    return out && out.ok ? { ok: true, status: out.status, job_id: job.job_id } : { ok: false, reason_code: 'stems_stop_failed', message: 'Could not stop.' }
  }
  const stems = (result && result.stems) || []
  const isAudible = id => !mute.includes(id) && (!solo.length || solo.includes(id))
  const audible = stems.filter(s => isAudible(s.id)).map(s => s.id)
  const toggle = (list, set, id) => set(list.includes(id) ? list.filter(x => x !== id) : [...list, id])
  const stopSound = () => { if (audio.current) { audio.current.pause(); URL.revokeObjectURL(audio.current.src) } audio.current = null }
  useEffect(() => stopSound, [])
  useEffect(() => { if (!visible) stopSound() }, [visible])
  const play = async () => {
    if (audio.current) { stopSound(); setNote(''); return { ok: true, playing: false } }
    if (!audible.length) { setNote('Every stem is muted.'); return { ok: false, reason_code: 'stems_all_muted', message: 'Every stem is muted.' } }
    const out = await rest('/audio/stems/sound', { method: 'POST', body: { ...body, audible }, timeoutMs: 120_000 }).catch(() => null)
    if (!out || !out.ok) { setNote(failure(out)); return { ok: false, reason_code: 'stems_sound_failed', message: failure(out) } }
    const bytes = Uint8Array.from(atob(out.data_b64), c => c.charCodeAt(0))
    const el = new Audio(URL.createObjectURL(new Blob([bytes], { type: out.mime })))
    audio.current = el
    el.addEventListener('ended', stopSound)
    await el.play().catch(() => {})
    return { ok: true, playing: true, audible }
  }
  const toMedia = async () => {
    if (!project || !project.project_id) { setNote('No project open'); return { ok: false, reason_code: 'stems_no_project', message: 'No project open' } }
    const out = await rest('/audio/stems/to-media', { method: 'POST', body: { ...body, project_ref: { project_id: project.project_id } }, timeoutMs: 120_000 }).catch(() => null)
    if (!out || !out.ok) { setNote(failure(out)); return { ok: false, reason_code: 'stems_to_media_failed', message: failure(out) } }
    setNote(`${out.added.length} stems added to Media (Stems/${out.folder}).`)
    return { ok: true, added: out.added.map(a => a.item_id) }
  }
  const setStem = (id, kind, on) => {
    if (!stems.some(s => s.id === id)) return { ok: false, reason_code: 'stems_unknown', message: 'No such stem.' }
    if (kind === 'solo') setSolo(l => (on ? [...new Set([...l, id])] : l.filter(x => x !== id)))
    else setMute(l => (on ? [...new Set([...l, id])] : l.filter(x => x !== id)))
    return { ok: true, [kind]: on, id }
  }
  if (api) api.current = { separate, stop, play, toMedia, setStem, setSplit: s => { setSplit(s); return { ok: true, split: s } }, state: { split, status: job ? job.status : result ? 'done' : 'none', progress: job ? job.progress : result ? 1 : 0, stems: stems.map(s => ({ id: s.id, solo: solo.includes(s.id), mute: mute.includes(s.id), audible: isAudible(s.id) })), measured: result ? result.measured : null } }

  // w4-audio: the Edit inspector's Stems tab shows and drives the same state (the same functions as these buttons).
  const modelOf = (info && info.models && info.models[split]) || ''
  const readyOf = info && info.splits && info.splits[split]
  const viewKey = `${track}|${split}|${job ? job.status : ''}|${job ? Math.round((job.progress || 0) * 100) : ''}|${stems.map(s => s.id).join()}|${solo.join()}|${mute.join()}|${modelOf}|${note}|${audio.current ? 1 : 0}|${readyOf ? readyOf.ready : ''}`
  useEffect(() => {
    $audioStemsView.set(track && visible ? { track, split, model: modelOf, status: job ? job.status : stems.length ? 'done' : 'none', pct: job ? Math.round((job.progress || 0) * 100) : 0,
      stems: stems.map(s => ({ id: s.id, label: s.label, peaks: s.peaks, solo: solo.includes(s.id), mute: mute.includes(s.id), audible: isAudible(s.id) })), kit: api ? api.current : null,
      measured: result ? result.measured : null, note, playing: Boolean(audio.current), notReady: readyOf && readyOf.ready === false ? (readyOf.reasons || []).join(' ') || 'Not ready' : '' } : null)
  }, [viewKey, visible])
  useEffect(() => () => $audioStemsView.set(null), [])
  if (!track) return null
  const ready = info && info.splits && info.splits[split]
  const running = job && job.status === 'running'
  const pct = running ? Math.round((job.progress || 0) * 100) : 0
  const modelLabel = (info && info.models && info.models[split]) || ''
  // w10-audio item 5 (E15 ⑤ ⑥ ⑧): this panel only holds the state; its controls live in the inspector's Stems tab and
  // the lanes (AudioStemLanes) are drawn right under the waveform.
  return null
}

/** The stem lanes under the Edit waveform (Mix + one lane per stem with S / M); nothing before a separation. Each lane
 * is a track of the panel (its name in the track head column) and its envelope shows the waveform's view. */
function AudioStemLanes({ viewStart = 0, viewEnd = 0, duration = 0, Head = null }) {
  const view = useValue($audioStemsView)
  if (!view || !view.stems || !view.stems.length) return null
  const kit = view.kit
  // w35-ui GEM-216 (maintainer review): S / M sit in the lane head (the track's own controls, as Cut's A1 head), not over the
  // lane; a stem without signal says "silent" in its (otherwise empty) lane; the Mix lane carries no text (lengths and residual are a quiet
  // fact in the inspector's Stems section).
  const head = (id, name, extra = null) => (Head ? jsx(Head, { id: `stem-${id}`, name, extra }, 'hd') : null)
  const lane = stem => {
    const n = (stem.peaks || []).length
    const d = stemPath(stem.peaks)
    const x0 = duration > 0 ? (viewStart / duration) * n : 0, w = duration > 0 ? Math.max(0.001, ((viewEnd - viewStart) / duration) * n) : n
    const silent = stemSilent(stem.peaks)
    // w39-face 4 (GEM-227): the one shared M / S pair, the same component as Cut's A1 head (order M S, neutral pressed).
    const sm = jsx(MuteSoloPair, { className: 'aud-stem-sm', mute: { on: stem.mute, title: `Mute ${stem.label}`, testid: 'aud-stem-mute', run: () => kit && kit.setStem(stem.id, 'mute', !stem.mute) },
      solo: { on: stem.solo, title: `Solo ${stem.label}`, testid: 'aud-stem-solo', run: () => kit && kit.setStem(stem.id, 'solo', !stem.solo) } }, 'sm')
    return jsxs('div', { className: cn('mpro-trk aud-stem', !stem.audible && 'is-pale', silent && 'is-silent'), 'data-testid': 'aud-stem', 'data-id': stem.id, 'data-audible': stem.audible ? 'true' : 'false', 'data-silent': silent ? 'true' : undefined, children: [
      head(stem.id, stem.label, sm),
      silent ? jsx('span', { className: 'aud-stem-w aud-stem-silent', 'data-testid': 'aud-stem-silent', children: 'silent' }, 'w') : jsx('span', { className: 'aud-stem-w', children: d ? jsx('svg', { viewBox: `${x0.toFixed(3)} 0 ${w.toFixed(3)} 100`, preserveAspectRatio: 'none', 'aria-hidden': 'true', children: jsx('path', { d, fill: 'currentColor' }) }) : null }, 'w')
    ] }, stem.id)
  }
  return jsxs('section', { className: 'aud-stems has-stems', 'data-testid': 'aud-stems', 'data-state': view.status === 'running' ? 'running' : 'done', 'aria-label': 'Stems', children: [
    jsxs('div', { className: 'aud-stems-lanes', 'data-testid': 'aud-stems-lanes', children: [
      jsxs('div', { className: 'mpro-trk aud-stem is-mix', children: [head('mix', 'Mix'), jsx('span', { className: 'aud-stem-w' }, 'w')] }),
      ...view.stems.map(lane)
    ] })
  ] })
}

const AUDIO_STEMS_CSS = MUTE_SOLO_CSS + `
.aud-stems.has-stems{padding:0;border-top:0;gap:0}
.aud-stems.has-stems .mpro-hd,.aud-stems.has-stems .mpro-hd *{font-size:.75rem!important}
.aud-stems.has-stems .aud-stem{display:block;position:relative;height:var(--aud-stem-h)}
.aud-stems.has-stems .aud-stem-w{display:block;position:absolute;inset:0;height:var(--aud-stem-h)}
.aud-stems.has-stems .aud-stem.is-mix .aud-stem-w{display:flex;padding-left:6px}
.aud-stems.has-stems .aud-stem-sm{position:static;flex:none;display:inline-flex;gap:2px;margin-left:auto;padding-right:2px}
.aud-stems.has-stems .aud-stem-silent{display:flex;align-items:center;padding-left:8px;color:var(--fw-t3,var(--ui-text-secondary));font-size:var(--fw-fs-meta,.6875rem)}
.aud-stems{--aud-stems-row:40px;--aud-stems-bar:2px;--aud-stem:30px;--aud-stem-h:24px;display:flex;flex-direction:column;gap:6px;padding:8px 0;border-top:1px solid var(--fw-line);font-size:.75rem;color:var(--ui-text-secondary)}
.aud-stems-h{display:flex;align-items:center;flex-wrap:wrap;gap:8px;min-width:0}
.aud-stems-t{font-weight:600;color:var(--ui-text-primary)}
.aud-stems-m{color:var(--ui-text-secondary);white-space:nowrap}
.aud-stems .fw-btn{min-height:var(--fw-ctl-h-sm,1.5rem);border-radius:var(--fw-r0,2px)}
.aud-stems-none{display:flex;gap:8px;align-items:center;min-height:var(--aud-stems-row)}
.aud-stems-run{display:flex;align-items:center;gap:10px;min-height:var(--aud-stems-row)}
.aud-stems-bar{position:relative;flex:0 1 240px;height:var(--aud-stems-bar);background:var(--fw-line)}
.aud-stems-bar>span{position:absolute;left:0;top:0;bottom:0;background:var(--ui-accent)}
.aud-stems-lanes{display:grid;gap:2px}
.aud-stem{display:grid;grid-template-columns:72px 56px minmax(0,1fr);align-items:center;gap:6px;height:var(--aud-stem);min-width:0}
.aud-stem-n{color:var(--ui-text-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.aud-stem-sm{display:inline-flex;gap:2px}
.aud-stem-w{position:relative;height:var(--fw-ctl-h,1.75rem);min-width:0;color:var(--ui-accent);overflow:hidden;white-space:nowrap}
.aud-stem-w svg{position:absolute;inset:0;width:100%;height:100%}
.aud-stem.is-pale .aud-stem-w{color:var(--ui-text-quaternary,var(--fw-line-strong));opacity:.55}
.aud-stem.is-mix .aud-stem-w{display:flex;align-items:center;color:var(--ui-text-secondary)}
.aud-stems-note{margin:0}
`

export { AUDIO_STEMS_CSS, AUDIO_WAVE_H, AudioStemLanes, AudioStems, audioWaveHeight, stemPath, stemSilent }
