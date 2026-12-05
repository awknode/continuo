// Lane p13b-med item 2: an approved folder that is offline now (an unplugged drive) shows offline in Your folders.
// Reference: DaVinci Resolve's Media Pool marks offline media red ("Media offline") and keeps it listed; nothing is
// relinked or removed. The project answers which approved folders are offline: POST /projects/state `offline_roots`
// (lane p13-prj item 3, PRJ-019; Hermes reads the same field in continuo_project_state). Read only: nothing is written.
import { rest } from "../../shared/api/runtime.js";
import { usePluginEvent } from "../../shared/api/plugin-events.js";
import { useEffect, useState } from "../../shared/util/react.js";
import { jsx, jsxs } from "react/jsx-runtime";

// What /media/list answers for an approved folder that is not there (routes/media/routes_1.py _media_list_scan:
// "An approved media root is not a folder."); a backend error to recognise, never shown as text.
const MEDIA_ROOT_GONE = /^An approved media root is not a folder\.$/
const sameRoot = (a, b) => String(a || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase() === String(b || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()

/** The project's offline approved folders, read on open, when the folder list or its listing changes, and on media.changed. */
function useOfflineRoots(project, ...again) {
  const projectId = project && project.project_id ? project.project_id : ''
  const [state, setState] = useState({ projectId: '', roots: [] })
  const [tick, setTick] = useState(0)
  usePluginEvent('media.changed', () => { if (projectId) setTick(n => n + 1) })
  useEffect(() => {
    if (!projectId) { setState({ projectId: '', roots: [] }); return undefined }
    let live = true
    rest('/projects/state', { method: 'POST', body: { project_ref: { project_id: projectId } }, timeoutMs: 15_000 })
      .then(out => { if (live) setState({ projectId, roots: out && Array.isArray(out.offline_roots) ? out.offline_roots.filter(r => typeof r === 'string' && r) : [] }) })
      .catch(() => { if (live) setState(current => (current.projectId === projectId ? current : { projectId, roots: [] })) })
    return () => { live = false }
  }, [projectId, tick, ...again])
  return state.projectId === projectId ? state.roots : []
}

const isOffline = (offline, root) => Array.isArray(offline) && offline.some(r => sameRoot(r, root))

/** The folder listing's error is only the offline folders' own (each one answers MEDIA_ROOT_GONE): not an error. */
function onlyOfflineErrors(errors, offline) {
  const list = (Array.isArray(errors) ? errors : [errors]).filter(Boolean)
  return Array.isArray(offline) && offline.length > 0 && list.length > 0 && list.every(e => MEDIA_ROOT_GONE.test(String(e)))
}

// A folder outline with a stroke through it: the drive of this folder is not there.
const mediaOfflineGlyph = () => jsxs('svg', { className: 'fsp-m-fold-i is-offline', viewBox: '0 0 16 16', width: 15, height: 15, 'aria-hidden': 'true', focusable: 'false', 'data-testid': 'media-folder-offline-glyph',
  children: [
    jsx('path', { d: 'M1.75 3.25h4.1l1.5 1.6h6.9v7.9H1.75z', fill: 'none', strokeWidth: 1.4, strokeLinejoin: 'round' }, 'f'),
    jsx('path', { d: 'M2 14.5 14.5 2', fill: 'none', strokeWidth: 1.6, strokeLinecap: 'round' }, 's')
  ] })

const MEDIA_OFFLINE_CSS = `
.fsp-m-fold[data-state=offline]{--fsp-m-gone:var(--ui-red);border-style:dashed;color:var(--ui-text-secondary)}
.fsp-m-fold[data-state=offline] .fsp-m-fold-i.is-offline{color:var(--fsp-m-gone)}
.fsp-m-fold-i.is-offline path{stroke:var(--fsp-m-gone)}
`

export { MEDIA_OFFLINE_CSS, MEDIA_ROOT_GONE, isOffline, mediaOfflineGlyph, onlyOfflineErrors, useOfflineRoots };
