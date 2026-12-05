// Lane p13-prj item 2 (PRJ-001, VID-061, VID-057; project charter decisions 1, 2, 4): the project's ONE output folder,
// read by every page that writes results (Video, Deliver, Audio). Reference: Resolve Project Settings > Working Folders
// and Deliver's Location defaulting to the project's render folder. The folder is set only in Project settings
// (PUT /projects/settings/output, the artist's hand); pages read it from POST /projects/state (output_folder,
// project_folder) and re-read it when Project settings or Hermes changes the project (shoot.changed / project.changed).
import { usePluginEvent } from "../../shared/api/plugin-events.js";
import { rest } from "../../shared/api/runtime.js";
import { musicProjectRef } from "../context/project-state-keys.js";
import { useEffect, useState } from "../../shared/util/react.js";
import { pickPaths } from "../../shared/util/paths/is-url.js";
import { jsx, jsxs } from "react/jsx-runtime";

/** { folder, projectFolder, isDefault } of the open project's output folder; null while unread or without a project. */
function useProjectOutput(project) {
  const id = project && project.project_id
  const [out, setOut] = useState(null)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!id || !rest) { setOut(null); return undefined }
    let live = true
    Promise.resolve(rest('/projects/state', { method: 'POST', body: { project_ref: musicProjectRef(project) }, timeoutMs: 30_000 }))
      .then(r => {
        if (!live) return
        const folder = r && typeof r.output_folder === 'string' ? r.output_folder : ''
        // Lane w34-fix item 3 (BCK-226): a folder that is no approved destination on this computer carries its reason.
        setOut(folder ? { folder, projectFolder: typeof r.project_folder === 'string' ? r.project_folder : '', isDefault: r.output_folder_default !== false,
          reason: typeof r.output_folder_reason === 'string' && r.output_folder_reason ? r.output_folder_reason : '' } : null)
      })
      .catch(() => { if (live) setOut(null) })
    return () => { live = false }
  }, [id, tick])
  const again = payload => { if (id && payload && payload.project_id === id) setTick(t => t + 1) }
  usePluginEvent('shoot.changed', again)
  usePluginEvent('project.changed', again)
  return out
}

/** The folder shown relative to the project (‹Project›\output) when it lies inside it, else the full path. */
function projectOutputText(out, name) {
  if (!out || !out.folder) return ''
  const norm = p => String(p || '').replace(/[\\/]+$/, '')
  const root = norm(out.projectFolder), path = norm(out.folder)
  if (root && path.length > root.length && path.slice(0, root.length).toLowerCase() === root.toLowerCase() && /[\\/]/.test(path[root.length])) {
    return '\u2039' + (name || 'Project') + '\u203a' + path.slice(root.length)
  }
  return path
}

/** Read-only value of the project's output folder (full path as tooltip); the place to change it is Project settings. */
function ProjectOutputValue({ project, out, className, testid, fallback = '' }) {
  const text = projectOutputText(out, project && project.name)
  return jsx('span', { className, 'data-testid': testid, 'data-path': out ? out.folder : '', 'data-user-text': '1',
    title: out ? `${out.folder} (Project settings)` : 'The project\u2019s output folder (Project settings)', children: text || fallback })
}

/** Lane w34-fix item 3 (BCK-226 follow-up): the backend refuses an output folder that is outside the project and its
 *  approved folders and was not chosen on this computer (output_folder_not_approved, output_folder_reason). Where the
 *  folder shows (Project settings, Deliver Location) the reason stands in one short line with "Choose again…", which
 *  opens the folder picker and writes the pick as the project's output folder (the artist's hand: the consent on this
 *  computer). Reference: Resolve / Premiere show a foreign project's render location offline until it is linked again. */
function chooseProjectOutput(project) {
  return pickPaths({ directories: true, title: 'Output folder' }).then(([picked]) => {
    if (!picked || !project || !rest) return { ok: false, message: '' }
    return Promise.resolve(rest('/projects/settings/output', { method: 'PUT', body: { project_ref: musicProjectRef(project), output_folder: picked }, timeoutMs: 30_000 }))
      .catch(e => ({ ok: false, message: String((e && e.message) || e) }))
  })
}
function ProjectOutputRefusal({ reason, onChoose, testid = 'project-output-refused', className = '' }) {
  if (!reason) return null
  return jsxs('div', { className: 'fpo-refused' + (className ? ' ' + className : ''), role: 'status', 'data-testid': testid, children: [
    // One short line (the 195 px Deliver column cut the backend sentence to "The output folde…"); the full reason is the tooltip.
    jsx('span', { className: 'fpo-why', 'data-testid': testid + '-reason', title: reason, children: 'Not approved on this computer' }, 'w'),
    jsx('button', { type: 'button', className: 'fpo-again fw-b', 'data-testid': testid + '-choose', title: 'Choose the output folder on this computer', onClick: onChoose, children: 'Choose again…' }, 'c')
  ] })
}
const PROJECT_OUTPUT_CSS = `
.fpo-refused{display:flex;flex-wrap:wrap;align-items:center;column-gap:8px;min-width:0;margin-top:2px}
.fpo-why{flex:0 1 auto;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:var(--fw-warn,var(--ui-text-secondary));font-size:var(--fw-fs-meta,.6875rem)}
.fpo-again{flex:none;padding:0 6px;border:0;border-radius:var(--fw-r1);background:transparent;color:var(--ui-text-secondary);font:inherit;font-size:var(--fw-fs-meta,.6875rem);font-weight:600;cursor:default}
.fpo-again:hover,.fpo-again:focus-visible{color:var(--ui-text-primary)}
.fpo-again:hover,.fpo-again:focus-visible{background:var(--fw-hover);outline:none}
`

export { PROJECT_OUTPUT_CSS, ProjectOutputRefusal, ProjectOutputValue, chooseProjectOutput, projectOutputText, useProjectOutput }
