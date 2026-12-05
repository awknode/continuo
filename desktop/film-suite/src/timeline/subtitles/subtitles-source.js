// The Cut's subtitle track ST1 (lane w23-subs, CUT-173 / CUT-011): the ONE adapter to /projects/subtitles/* (routes/
// projects/subtitles_1.py). The hand and Hermes use the same routes (continuo_subtitles_*): read, apply (edit verbs
// against expected_revision), transcribe (+ status), export, frame (the rasteriser's PNG of one cue state, the picture
// the burn-in lays over the film). A Hermes edit reaches the open Cut through subtitles.changed.
import { rest } from "../../shared/api/runtime.js";
import { usePluginEvent, usePollInterval } from "../../shared/api/plugin-events.js";
import { musicProjectRef } from "../../project/context/project-state-keys.js";
import { putFrameJob } from "../../page/frame/frame-jobs.js";
import { ID } from "../../shared/util/constants.js";
import { useRef, useState } from "../../shared/util/react.js";
import { useQuery } from "@hermes/plugin-sdk";

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const WAIT_MS = 20_000
const POLL_MS = 4_000
const SAFETY_MS = 30_000

/** The read answer as the page uses it: null when the route is missing or refused (no ST1 row then). */
function normalizeSubtitles(payload) {
  if (!isObj(payload) || payload.ok !== true || !isObj(payload.track) || !Array.isArray(payload.cues)) return null
  const cues = payload.cues.filter(c => isObj(c) && typeof c.id === 'string' && Number.isInteger(c.start) && Number.isInteger(c.end) && c.end > c.start)
    .map(c => ({ id: c.id, start: c.start, end: c.end, text: String(c.text || ''), lines: Array.isArray(c.lines) ? c.lines.map(String) : [String(c.text || '')],
      words: Array.isArray(c.words) ? c.words.filter(isObj) : [], qc: Array.isArray(c.qc) ? c.qc.map(String) : [], edited: c.edited === true, by: c.by === 'hermes' ? 'hermes' : c.by === 'artist' ? 'artist' : 'transcription' }))
    .sort((a, b) => a.start - b.start)
  return {
    revision: Number.isInteger(payload.revision) ? payload.revision : 0, timelineId: String(payload.timeline_id || ''),
    track: payload.track, cues, states: Array.isArray(payload.states) ? payload.states.filter(isObj) : [],
    rate: isObj(payload.rate) ? payload.rate : null,
    // ST1 is shown once the cut has a subtitle track (Resolve: Add Subtitle Track; a transcription creates it).
    present: cues.length > 0
  }
}

function refusalText(out, fallback) {
  if (isObj(out) && typeof out.message === 'string' && out.message) return out.message
  if (isObj(out) && isObj(out.error) && typeof out.error.message === 'string') return out.error.message
  return fallback
}

/** The state shown at `frame` (the track's states cover every cue; Social = one per spoken word), or null. */
function stateAt(data, frame) {
  if (!data || !data.track || data.track.enabled === false) return null
  return data.states.find(s => s.start <= frame && frame < s.end) || null
}

/**
 * The cut's subtitles: { data, apply(ops, label), transcribe(options), busy, note, say }. `apply` sends the verbs
 * against the read revision; a stale write (subtitles_conflict) reads again and says so, nothing is lost silently.
 */
function useSubtitles(project, timelineId, visible) {
  const projectRef = musicProjectRef(project)
  const projectId = project && project.project_id ? project.project_id : ''
  const every = usePollInterval(POLL_MS, SAFETY_MS, { visible })
  const query = useQuery({
    queryKey: [ID, 'film-suite', 'subtitles', projectId, timelineId || ''],
    queryFn: async () => normalizeSubtitles(await rest('/projects/subtitles/read', { method: 'POST', body: { project_ref: projectRef, ...(timelineId ? { timeline_id: timelineId } : {}) }, timeoutMs: 30_000 })),
    enabled: Boolean(rest && projectRef && visible),
    retry: false,
    // Like the timeline document: the event is the fast path, a slow poll the safety net (a Hermes call in another
    // process, e.g. a cron or a second gateway, sends no event to this window).
    refetchInterval: visible && every != null ? every : false
  })
  usePluginEvent('subtitles.changed', payload => { if (!payload || !payload.project_id || payload.project_id === projectId) void query.refetch() })
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState(null)
  const live = useRef(null)
  live.current = query.data || null
  const apply = async (ops, label) => {
    const data = live.current
    if (!data || !projectRef) return null
    setBusy(true)
    try {
      const out = await rest('/projects/subtitles/apply', { method: 'POST', body: { project_ref: projectRef, expected_revision: data.revision, ops, ...(timelineId ? { timeline_id: timelineId } : {}) }, timeoutMs: 30_000 })
      if (!isObj(out) || out.ok !== true) {
        const conflict = isObj(out) && out.reason_code === 'subtitles_conflict'
        setNote({ kind: 'error', text: `${label}: ${conflict ? 'not changed, the subtitles changed meanwhile (shown as they are now)' : refusalText(out, 'not changed')}` })
        if (conflict) void query.refetch()
        return null
      }
      setNote({ kind: 'info', text: label })
      const next = normalizeSubtitles(out)
      if (next) { live.current = next; query.refetch() }
      return { next, results: Array.isArray(out.results) ? out.results : [] }
    } catch (error) {
      setNote({ kind: 'error', text: `${label}: ${(error && error.message) || 'not changed'}` })
      return null
    } finally { setBusy(false) }
  }
  // Create subtitles from audio: one job (local recognizer), shown in the Jobs list while it runs, then read again.
  const transcribe = async ({ source = 'dialogue', preset = null, range = null } = {}) => {
    if (!projectRef) return null
    setBusy(true)
    const key = 'local-subtitles-' + Date.now().toString(36)
    const startedAt = Date.now()
    const report = (state, extra = {}) => putFrameJob({ key, module: 'timeline', jobId: key, state, label: 'Subtitles from audio', startedAt, finishedAt: state === 'running' ? null : Date.now(), error: null, progress: null, cancel: null, ...extra })
    report('running')
    try {
      let out = await rest('/projects/subtitles/transcribe', { method: 'POST', body: { project_ref: projectRef, source, wait_ms: WAIT_MS, ...(preset ? { preset } : {}), ...(range ? { range } : {}), ...(timelineId ? { timeline_id: timelineId } : {}) }, timeoutMs: WAIT_MS + 30_000 })
      while (isObj(out) && out.state === 'running' && typeof out.job_id === 'string') {
        report('running', { progress: typeof out.progress === 'number' ? out.progress : null })
        out = await rest('/projects/subtitles/transcribe/status', { method: 'POST', body: { job_id: out.job_id, wait_ms: WAIT_MS }, timeoutMs: WAIT_MS + 30_000 })
      }
      if (!isObj(out) || out.state !== 'done') {
        const text = isObj(out) && isObj(out.error) ? out.error.message : refusalText(out, 'The transcription failed.')
        report('failed', { error: text })
        setNote({ kind: 'error', text: `Subtitles from audio: ${text}` })
        return null
      }
      report('done')
      const r = out.result || {}
      setNote({ kind: 'info', text: `Subtitles from audio · ${r.cues} ${r.cues === 1 ? 'line' : 'lines'} · ${r.words} words${r.kept_edited ? ` · ${r.kept_edited} edited kept` : ''}` })
      await query.refetch()
      return r
    } catch (error) {
      report('failed', { error: String((error && error.message) || error) })
      setNote({ kind: 'error', text: `Subtitles from audio: ${(error && error.message) || 'failed'}` })
      return null
    } finally { setBusy(false) }
  }
  return { data: query.data || null, apply, transcribe, busy, note, say: text => setNote(text ? { kind: 'info', text } : null), dismiss: () => setNote(null), refetch: () => void query.refetch() }
}

/** The PNG (data URL) of one cue state, as the burn-in draws it; cached per revision. */
const frameCache = new Map()
async function subtitleFrame(project, timelineId, revision, cue, active) {
  const key = `${project && project.project_id}/${timelineId}/${revision}/${cue}/${active === null || active === undefined ? '-' : active}`
  if (frameCache.has(key)) return frameCache.get(key)
  const promise = rest('/projects/subtitles/frame', { method: 'POST', body: { project_ref: musicProjectRef(project), cue, ...(Number.isInteger(active) ? { active } : {}), ...(timelineId ? { timeline_id: timelineId } : {}) }, timeoutMs: 30_000 })
    .then(out => (isObj(out) && out.ok === true && typeof out.png_base64 === 'string' ? { url: 'data:image/png;base64,' + out.png_base64, key: String(out.key || '') } : null), () => null)
  frameCache.set(key, promise)
  if (frameCache.size > 400) frameCache.delete(frameCache.keys().next().value)
  return promise
}

/** Write SRT or WebVTT of the cut (the same writer Deliver's packages use). */
async function exportSubtitles(project, timelineId, format) {
  const out = await rest('/projects/subtitles/export', { method: 'POST', body: { project_ref: musicProjectRef(project), format, ...(timelineId ? { timeline_id: timelineId } : {}) }, timeoutMs: 30_000 })
  if (!isObj(out) || out.ok !== true) throw new Error(refusalText(out, 'The file could not be written.'))
  return out
}

export { exportSubtitles, normalizeSubtitles, stateAt, subtitleFrame, useSubtitles }
