// fs-music4 S4: Music's view of the project's timeline markers. It reads the
// timeline document (/projects/timeline/read), follows timeline.changed (so a
// marker the Timeline or the agent adds shows up here), and writes through the
// Timeline's own verbs (/projects/timeline/apply: add_marker / move_marker) with
// expected_revision; a conflict re-reads once and retries. No second store.
import { usePluginEvent } from "../../shared/api/plugin-events.js";
import { rest } from "../../shared/api/runtime.js";
import { useCallback, useEffect, useRef, useState } from "../../shared/util/react.js";
import { defaultState } from "../../timeline/ops/timeline-schema.js";
import { musicAddMarkerOp, musicMarkersOf, musicSetCueOp } from "./music-markers.js";

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v)

export function useMusicMarkers({ projectId, sha }) {
  const [doc, setDoc] = useState({ revision: 0, state: null, error: '' })
  const docRef = useRef(doc)
  docRef.current = doc
  const projectRef = projectId ? { project_id: projectId } : null
  const read = useCallback(async () => {
    if (!projectId || !rest) return null
    try {
      const payload = await rest('/projects/timeline/read', { method: 'POST', body: { project_ref: { project_id: projectId }, resolve: false }, timeoutMs: 30_000 })
      if (!isObj(payload) || payload.error) throw new Error('read')
      const next = { revision: Number.isInteger(payload.revision) ? payload.revision : 0, state: payload.exists !== false && isObj(payload.state) ? payload.state : null, error: '' }
      docRef.current = next
      setDoc(next)
      return next
    } catch {
      setDoc(current => ({ ...current, error: 'Markers could not be read' }))
      return null
    }
  }, [projectId])
  useEffect(() => { setDoc({ revision: 0, state: null, error: '' }); void read() }, [read])
  usePluginEvent('timeline.changed', payload => { if (!payload || !payload.project_id || payload.project_id === projectId) void read() })

  // One edit: build the op from the CURRENT document, apply it, re-read; on a conflict once more.
  const edit = useCallback(async (makeOp, by) => {
    if (!projectId || !rest || !sha) return { ok: false, reason: projectId ? 'music_marker_unavailable' : 'music_marker_no_project' }
    for (let attempt = 0; attempt < 2; attempt++) {
      const current = attempt ? await read() : docRef.current
      if (!current) return { ok: false, reason: 'music_marker_unavailable' }
      const op = makeOp(current.state || defaultState())
      if (!op) return { ok: false, reason: 'music_marker_invalid' }
      const result = await rest('/projects/timeline/apply', { method: 'POST', body: { project_ref: { project_id: projectId }, expected_revision: current.revision, ops: [op], label: op.op === 'move_marker' ? 'Music: move cue' : 'Music: marker', by }, timeoutMs: 30_000 }).catch(() => null)
      if (isObj(result) && !result.error && Number.isInteger(result.revision)) {
        const after = await read()
        const marker = after ? musicMarkersOf(after.state, sha).find(m => m.id === op.id) || null : null
        return { ok: true, op, marker }
      }
      if (!(isObj(result) && isObj(result.error) && result.error.code === 'timeline_conflict')) return { ok: false, reason: 'music_marker_failed' }
    }
    return { ok: false, reason: 'music_marker_conflict' }
  }, [projectId, read, sha])

  const markers = musicMarkersOf(doc.state, sha)
  return {
    markers,
    unavailable: !projectRef ? 'No project open' : doc.error,
    addMarker: (time, by = 'artist') => edit(state => musicAddMarkerOp(state, sha, time, by), by),
    setCue: (n, time, by = 'artist') => edit(state => musicSetCueOp(state, sha, n, time, by), by),
    // w10-audio: Undo / Redo of a marker (the same timeline verbs: remove_marker, add_marker with the same id).
    removeMarker: (id, by = 'artist') => edit(() => ({ op: 'remove_marker', id }), by),
    restoreMarker: (op, by = 'artist') => edit(() => ({ ...op }), by)
  }
}
