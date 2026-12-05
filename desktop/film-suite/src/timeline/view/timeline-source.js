// The ONE adapter between the Timeline view and the timeline store (routes
// /projects/timeline/*, routes/projects/timeline_1.py). Shapes:
//   read (resolve: true) -> { exists, revision, updated_at, label, by, state, sources }
//   revisions {revision} -> { exists, revision, updated_at, label, by, state }
//   write                -> { revision, updated_at, created, removed, changed, ... }
//   errors               -> { error: { code, message, retryable, next } }
// `sources` is the resolver's path-free list [{ ref, kind, status, reason, media_info,
// source_rate, stream_url? }]: every online take and the pinned song carry
// `stream_url` (hermes-media://stream/...); stills and offline sources do not.
import { rest } from "../../shared/api/runtime.js";
import { musicProjectRef } from "../../project/context/project-state-keys.js";

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const errorText = (payload, fallback) => (payload && isObj(payload.error) && typeof payload.error.message === 'string' ? payload.error.message : typeof (payload && payload.error) === 'string' ? payload.error : fallback)

function normalizeRead(payload) {
  if (!isObj(payload) || payload.error || payload.ok === false) throw new Error(errorText(payload, 'The timeline could not be read.'))
  const exists = payload.exists !== false && isObj(payload.state)
  return {
    exists,
    revision: Number.isInteger(payload.revision) ? payload.revision : 0,
    updatedAt: typeof payload.updated_at === 'string' ? payload.updated_at : null,
    label: typeof payload.label === 'string' ? payload.label : '',
    by: payload.by === 'hermes' ? 'hermes' : 'artist',
    state: exists ? payload.state : null,
    sources: Array.isArray(payload.sources) ? payload.sources.filter(isObj) : [],
    // Lane p12-cutb (CUT-043): each music track's ducking switch + the last edit's notice (routes/projects/timeline_duck_1.py).
    ducking: isObj(payload.ducking) ? payload.ducking : null
  }
}

/** Read the project's timeline document, with resolved (path-free) sources. */
async function readTimeline(project) {
  const projectRef = musicProjectRef(project)
  if (!projectRef) return null
  const payload = await rest('/projects/timeline/read', { method: 'POST', body: { project_ref: projectRef, resolve: true }, timeoutMs: 30_000 })
  return normalizeRead(payload)
}

/**
 * Undo one write: read the kept revision before it and write that state back
 * as a new revision (so the undo itself can be undone). Returns the new revision.
 */
async function restoreTimelineRevision(project, opts) {
  return (await restoreTimelineState(project, opts)).revision
}

/** Same as restoreTimelineRevision, also answering the state it wrote: { revision, state }. */
async function restoreTimelineState(project, { revision, expectedRevision, label }) {
  const projectRef = musicProjectRef(project)
  if (!projectRef) throw new Error('No project open')
  const kept = await rest('/projects/timeline/revisions', { method: 'POST', body: { project_ref: projectRef, revision }, timeoutMs: 30_000 })
  if (!isObj(kept) || kept.error || !isObj(kept.state)) {
    // The store's own words name its revision numbers; the artist reads one plain sentence.
    const error = new Error(isObj(kept) && isObj(kept.error) && kept.error.code === 'revision_unknown' ? 'Nothing older to undo (that cut is no longer kept).' : errorText(kept, 'That version of the timeline is no longer kept.'))
    error.code = isObj(kept) && isObj(kept.error) && typeof kept.error.code === 'string' ? kept.error.code : 'failed'
    throw error
  }
  const written = await rest('/projects/timeline/write', { method: 'POST', body: { project_ref: projectRef, expected_revision: expectedRevision, state: kept.state, label: String(label || '').slice(0, 120), by: 'artist' }, timeoutMs: 30_000 })
  if (!isObj(written) || written.error || !Number.isInteger(written.revision)) {
    const error = new Error(errorText(written, 'The timeline changed meanwhile; nothing was undone.'))
    error.code = isObj(written) && isObj(written.error) && typeof written.error.code === 'string' ? written.error.code : 'failed'
    throw error
  }
  return { revision: written.revision, state: kept.state }
}

/**
 * One artist edit: the ops go through the same route and algebra as Hermes' edits
 * (POST /projects/timeline/apply, by: artist). Resolves { revision, label, results };
 * a refusal throws an Error carrying `code` (timeline_conflict, locked, ...).
 */
async function applyTimelineOps(project, { expectedRevision, ops, label }) {
  const projectRef = musicProjectRef(project)
  if (!projectRef) throw new Error('No project open')
  const out = await rest('/projects/timeline/apply', { method: 'POST', body: { project_ref: projectRef, expected_revision: expectedRevision, ops, label: String(label || '').slice(0, 120), by: 'artist' }, timeoutMs: 30_000 })
  if (!isObj(out) || out.error || !Number.isInteger(out.revision)) {
    const error = new Error(errorText(out, 'The edit was not applied.'))
    error.code = out && isObj(out.error) && typeof out.error.code === 'string' ? out.error.code : 'failed'
    throw error
  }
  return { revision: out.revision, label: typeof out.label === 'string' ? out.label : '', results: Array.isArray(out.results) ? out.results : [] }
}

/** Save a whole document (track lock / hide: schema fields, no verb) with expected_revision. */
async function writeTimelineState(project, { expectedRevision, state, label }) {
  const projectRef = musicProjectRef(project)
  if (!projectRef) throw new Error('No project open')
  const out = await rest('/projects/timeline/write', { method: 'POST', body: { project_ref: projectRef, expected_revision: expectedRevision, state, label: String(label || '').slice(0, 120), by: 'artist' }, timeoutMs: 30_000 })
  if (!isObj(out) || out.error || !Number.isInteger(out.revision)) {
    const error = new Error(errorText(out, 'The change was not saved.'))
    error.code = isObj(out) && isObj(out.error) && typeof out.error.code === 'string' ? out.error.code : 'failed'
    throw error
  }
  return { revision: out.revision, state }
}

/** A playable URL for a clip: the resolver's stream URL only. The backend checked the take
 *  (this project's, ready, published); the Shoot workbench's own file list is not consulted. */
function clipStreamUrl(clip) {
  if (!clip || clip.still || clip.offline) return ''
  return clip.streamUrl || ''
}

/** Song facts for the music lane, addressed by hash only (no path): waveform + resolved map. */
async function readMusicLane(project, music) {
  if (!music || music.empty || !/^[0-9a-f]{64}$/.test(music.trackSha256)) return null
  const imported = await rest('/music/evidence/import-v6', { method: 'POST', body: { track_sha256: music.trackSha256 }, timeoutMs: 30_000 })
  if (!isObj(imported) || imported.ok !== true || !/^[0-9a-f]{64}$/.test(imported.evidence_id || '')) throw new Error('The song of this timeline has not been analysed on this computer.')
  const projectRef = musicProjectRef(project)
  const [wave, resolved] = await Promise.all([
    rest('/music/waveform', { method: 'POST', body: { track_sha256: music.trackSha256, evidence_id: imported.evidence_id }, timeoutMs: 30_000 }),
    rest('/music/map/resolve', { method: 'POST', body: { track_sha256: music.trackSha256, evidence_id: imported.evidence_id, ...(projectRef ? { project_ref: projectRef } : {}) }, timeoutMs: 30_000 })
  ])
  const waveform = isObj(wave) && wave.ok === true && isObj(wave.waveform) ? wave.waveform : null
  const map = isObj(resolved) && resolved.ok === true && isObj(resolved.map) ? resolved.map : null
  return {
    peaks: waveform && Array.isArray(waveform.buckets) ? waveform.buckets : [],
    bucketsPerSecond: waveform ? Number(waveform.estimated_effective_bucket_rate_hz) || Number(waveform.requested_bucket_rate_hz) || 0 : 0,
    beats: map && Array.isArray(map.beats) ? map.beats : [],
    downbeats: map && Array.isArray(map.downbeats) ? map.downbeats : [],
    sections: map && Array.isArray(map.sections) ? map.sections : [],
    // The resolved map itself: fit_to_beats takes it (and refuses a map other than the pinned one).
    map,
    mapId: map && typeof map.map_id === 'string' ? map.map_id : '',
    // The timeline pins one analysis version; a newer map is shown, never silently adopted.
    stale: Boolean(map && music.mapId && map.map_id !== music.mapId)
  }
}

/**
 * Register files of the project's own folders as cut sources (lane fs-t4): POST
 * /projects/timeline/footage/add confines each path to the project's approved folders, hashes and
 * probes it, and answers { footage: [{ ref: 'file:<sha256>', name, kind, frames, rate, ... }], errors }.
 */
async function addFootage(project, paths) {
  const projectRef = musicProjectRef(project)
  if (!projectRef) throw new Error('No project open')
  const out = await rest('/projects/timeline/footage/add', { method: 'POST', body: { project_ref: projectRef, paths }, timeoutMs: 120_000 })
  if (!isObj(out) || out.error || !Array.isArray(out.footage)) throw new Error(errorText(out, 'The files could not be added.'))
  return { footage: out.footage.filter(isObj), errors: Array.isArray(out.errors) ? out.errors.filter(isObj) : [] }
}

export { addFootage, applyTimelineOps, writeTimelineState, clipStreamUrl, normalizeRead, readMusicLane, readTimeline, restoreTimelineRevision, restoreTimelineState }
