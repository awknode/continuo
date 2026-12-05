// The folders part of every page request (lane p5b-prj, Project charter decision 4).
// The backend decides which folders a request may read: with project_ref that project's manifest only,
// without it the Loose-work list only. So every page request that names approved_roots also names its
// project while one is open, and nothing extra in Loose work. Every call site builds that part here.
import { $shootContext } from "../../shared/api/state.js";
import { projectRefForContext } from "./project-state-keys.js";
import { setPreviewContext } from "../../shared/ui/thumbnails/media-stream-url.js";

/** The project of the page's context (the one the bar shows), or null in Loose work. */
function contextProject() {
  const context = $shootContext.get()
  return (context && context.project) || null
}

/** { approved_roots, project_ref? } for a request body; `project` defaults to the page's context.
 *  idOnly: routes whose project reference takes only project_id (music song map). */
function requestContext(roots, project = contextProject(), { idOnly = false } = {}) {
  const ref = projectRefForContext(project)
  return { approved_roots: Array.isArray(roots) ? [...roots] : [], ...(ref ? { project_ref: idOnly ? { project_id: ref.project_id } : ref } : {}) }
}

/** The same for a GET query string: "&approved_roots=..." per folder and "&project_id=..." with a project. */
function requestContextQuery(roots, project = contextProject()) {
  const { approved_roots: list, project_ref: ref } = requestContext(roots, project)
  return list.map(root => `&approved_roots=${encodeURIComponent(root)}`).join('') + (ref ? `&project_id=${encodeURIComponent(ref.project_id)}` : '')
}

// Picture previews outside the granted folders ask /media/thumb with the same folders part.
setPreviewContext(roots => requestContext(roots))

export { contextProject, requestContext, requestContextQuery };
