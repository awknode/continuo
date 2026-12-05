// Migrated declarations: original text and comments preserved.
import { MEDIA_IMAGE_JOB_RE, useFullPicture } from "../../media/feed/normalize-media-item.js";
import { rest } from "../../shared/api/runtime.js";
import { $filmBooks, $filmFlow, $imageContextsStale, $keptRevisions, $shootContext } from "../../shared/api/state.js";
import { useEffect, useRef } from "../../shared/util/react.js";
import { filmBookWrite, filmBooks } from "../film-book.js";
import { cn, useValue } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";


// --- Add to film -----------------------------------------------------------
// A kept Image picture becomes a new reference picture in the open project's
// film, through the accepted /projects/film-image/* routes (inspect, preview,
// preview/cancel, prepare, execute, status). One explicit click per picture:
// nothing is added automatically, nothing is rendered, and nothing already in
// the film changes. Visible words stay plain; ids and reason codes appear only
// under Details.
const FILM_ADD_KEY = 'filmSuite.film.added'
const FILM_OP = 'studio.image-operation/2'
const FILM_BRANCH = 'new_reference/1'
const FILM_ADOPT = 'film_image_adopt_new_reference'
const FILM_NO_PROJECT = 'No project open'
const filmBusy = new Set()
const filmVerified = new Set()
function filmBook(projectId) {
  const raw = filmBooks()[projectId]
  return {
    revision: raw && Number.isInteger(raw.revision) && raw.revision >= 0 ? raw.revision : 0,
    pics: raw && raw.pics && typeof raw.pics === 'object' ? raw.pics : {},
    open: raw && raw.open && typeof raw.open === 'object' ? raw.open : null
  }
}
function filmFlowSet(key, patch) {
  const current = { ...$filmFlow.get() }
  if (patch === null) delete current[key]
  else current[key] = { ...(current[key] || {}), ...patch }
  $filmFlow.set(current)
}
// jobId -> the saved revision a kept picture is (context, work, revision, name).
function filmRowsFromContexts(contexts) {
  const byJob = {}
  for (const context of Array.isArray(contexts) ? contexts : []) {
    for (const work of (context && context.works) || []) {
      for (const revision of (work && work.saved_revisions) || []) {
        const jobId = revision && revision.image_producer_job_id
        if (jobId && !byJob[jobId]) byJob[jobId] = { jobId, contextId: context.context_id, workId: work.work_id, revisionId: revision.revision_id, label: work.title || 'Untitled' }
      }
    }
  }
  return byJob
}
function useKeptRevision(ownerScope, jobId) {
  const kept = useValue($keptRevisions)
  const stale = useValue($imageContextsStale)
  const hit = kept.scope === ownerScope && jobId ? kept.byJob[jobId] || null : null
  useEffect(() => {
    if (!jobId || hit || !rest || !ownerScope) return undefined
    let live = true
    Promise.resolve(rest('/projects/image-producer/contexts', { method: 'POST', body: { schema: 'studio.image-producer-operation/1', kind: 'image_producer_contexts', owner_scope: ownerScope }, timeoutMs: 30_000 }))
      .then(payload => { if (live && payload && Array.isArray(payload.contexts)) $keptRevisions.set({ scope: ownerScope, byJob: filmRowsFromContexts(payload.contexts) }) })
      .catch(() => {})
    return () => { live = false }
  }, [ownerScope, jobId, Boolean(hit), stale])
  return hit
}
// The real SDK throws on a non-2xx reply ("422: {...}"); keep its code for Details.
async function filmCall(url, body) {
  try {
    return await rest(url, { method: 'POST', body, timeoutMs: 30_000 })
  } catch (error) {
    const text = String((error && error.message) || error)
    const code = /"code"\s*:\s*"([^"]+)"/.exec(text)
    return { error: { code: code ? code[1] : 'no_answer', message: text } }
  }
}
const filmReason = reply => (reply && (reply.reason_code || (reply.error && reply.error.code))) || ''
const filmFailed = reply => !reply || typeof reply !== 'object' || Boolean(reply.error) || reply.kind === 'image_operation_error'
function filmSentence(code) {
  if (code === 'image_conflict' || code === 'image_operation_conflict') return 'The film changed while this was open, so nothing was added.'
  if (code === 'image_preview_expired' || code === 'image_operation_expired') return 'This waited too long and was not added.'
  if (code === 'image_preview_cancelled' || code === 'image_preview_consumed') return 'This was already closed, so nothing was added.'
  if (code === 'image_source_unavailable') return 'This picture can no longer be read, so it was not added.'
  if (code === 'image_capacity') return 'Too many pictures are being added at once.'
  if (code === 'image_wrong_session' || code === 'image_authorization_denied' || /^caller_identity/.test(code)) return 'This window may not change the film of this project.'
  if (code === 'image_operation_unknown') return 'It is not known whether the picture was added.'
  if (code === 'no_answer') return 'Continuo did not answer, so nothing was added.'
  return 'The picture could not be added to the film.'
}
const filmDetails = reply => (reply && reply.error ? `${reply.error.code}: ${reply.error.message}` : reply ? [reply.kind, reply.status, reply.reason_code].filter(Boolean).join(' · ') : 'no reply')
const filmClock = at => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
async function filmCurrentRevision(projectId) {
  const book = filmBook(projectId)
  const known = Object.values(book.pics).find(entry => entry && entry.binding_id && entry.film_reference_id)
  if (known) {
    const reply = await filmCall('/projects/film-image/inspect', { schema: 'studio.image-operation/1', kind: 'film_image_inspect', project_id: projectId, binding_id: known.binding_id, film_reference_id: known.film_reference_id })
    if (reply && Number.isInteger(reply.bindings_revision)) return reply.bindings_revision
  }
  return book.revision
}
async function filmCancelPreview(preview) {
  if (!preview) return null
  const reply = await filmCall('/projects/film-image/preview/cancel', { schema: FILM_OP, kind: 'film_image_preview_cancel', branch_version: FILM_BRANCH, owner_scope: preview.owner_scope, expected_revision: preview.expected_revision, target_scope: preview.target_scope, operation_intent: preview.operation_intent, preview_token: preview.preview_token })
  const projectId = preview.target_scope && preview.target_scope.project_id
  if (projectId && filmBook(projectId).open && filmBook(projectId).open.preview_token === preview.preview_token) filmBookWrite(projectId, book => ({ ...book, open: null }))
  return reply
}
async function filmOpen(project, pic) {
  const key = pic.revisionId
  if (filmBusy.has(key)) return
  filmBusy.add(key)
  filmFlowSet(key, { phase: 'opening', error: '', details: '', preview: null })
  try {
    // Only one picture is offered at a time: close any other open offer first
    // (also one left open before a reload).
    for (const [other, flow] of Object.entries($filmFlow.get())) if (other !== key && flow && flow.preview && flow.phase === 'ready') { filmFlowSet(other, null); await filmCancelPreview(flow.preview) }
    const left = filmBook(project.project_id).open
    if (left && left.source_revision_id !== key) await filmCancelPreview(left)
    let expected = await filmCurrentRevision(project.project_id)
    let reply = null
    // A film changed elsewhere is newer than what this window knows; asking
    // again with the next version is read-only on the backend.
    for (let tries = 0; tries < 24; tries += 1) {
      reply = await filmCall('/projects/film-image/preview', {
        schema: FILM_OP, kind: 'film_image_preview_new_reference', branch_version: FILM_BRANCH, expected_revision: expected,
        target_scope: { scope_kind: 'film_binding_new_reference', project_id: project.project_id, binding_id: null, film_reference_id: null },
        label: String(pic.label || 'Kept picture').slice(0, 160), source_context_id: pic.contextId, source_work_id: pic.workId, source_revision_id: pic.revisionId
      })
      if (filmReason(reply) !== 'image_conflict') break
      expected += 1
    }
    if (filmFailed(reply) || reply.kind !== 'film_image_preview_new_reference_ready') {
      filmFlowSet(key, { phase: 'error', error: filmSentence(filmReason(reply)), details: filmDetails(reply), preview: null })
      return
    }
    filmBookWrite(project.project_id, book => ({ ...book, revision: reply.expected_revision, open: reply }))
    filmFlowSet(key, { phase: 'ready', preview: reply })
  } finally {
    filmBusy.delete(key)
  }
}
async function filmCancel(key) {
  const flow = $filmFlow.get()[key]
  if (!flow || flow.phase === 'adding' || filmBusy.has(key)) return
  filmFlowSet(key, null)
  if (flow.preview) await filmCancelPreview(flow.preview)
}
async function filmConfirm(projectId, key) {
  const flow = $filmFlow.get()[key]
  const preview = flow && flow.preview
  if (!preview || flow.phase !== 'ready' || filmBusy.has(key)) return
  filmBusy.add(key)
  filmFlowSet(key, { phase: 'adding' })
  const fail = reply => {
    filmFlowSet(key, { phase: 'error', error: filmSentence(filmReason(reply)), details: filmDetails(reply), preview: null })
    void filmCancelPreview(preview)
  }
  try {
    const base = { schema: FILM_OP, branch_version: FILM_BRANCH, owner_scope: preview.owner_scope, context_id: preview.source_context_id, expected_revision: preview.expected_revision, target_scope: preview.target_scope, operation_intent: preview.operation_intent, payload: { preview_token: preview.preview_token } }
    const prepared = await filmCall('/projects/film-image/prepare', { ...base, kind: 'image_prepare_operation', target_kind: FILM_ADOPT })
    if (filmFailed(prepared) || prepared.kind !== 'image_operation_prepared') { fail(prepared); return }
    const executed = await filmCall('/projects/film-image/execute', { ...base, kind: FILM_ADOPT, operation_id: prepared.operation_id, issued_at: prepared.issued_at })
    // A finite refusal changed nothing; anything else (a receipt, or no answer)
    // is settled by asking for the operation's status.
    if (executed && executed.kind === 'image_operation_error') { fail(executed); return }
    let receipt = null
    let last = null
    for (let tries = 0; tries < 20; tries += 1) {
      last = await filmCall('/projects/film-image/status', { schema: FILM_OP, kind: 'image_operation_status', branch_version: FILM_BRANCH, owner_scope: preview.owner_scope, operation_id: prepared.operation_id, operation_kind: FILM_ADOPT })
      if (last && last.status === 'committed' && last.receipt) { receipt = last.receipt; break }
      if (!last || last.status !== 'pending') break
      await new Promise(resolve => setTimeout(resolve, 500))
    }
    if (!receipt) { fail(last && !last.error ? last : executed); return }
    const at = Date.now()
    filmBookWrite(projectId, book => ({ revision: receipt.committed_revision, open: null, pics: { ...book.pics, [key]: { binding_id: receipt.result.binding_id, film_reference_id: receipt.target_scope.film_reference_id, at } } }))
    filmFlowSet(key, { phase: 'added', preview: null, at })
  } finally {
    filmBusy.delete(key)
  }
}
// After a reload: ask the film once whether a stored addition is still there.
async function filmVerify(projectId, key) {
  const entry = filmBook(projectId).pics[key]
  if (!entry || filmVerified.has(projectId + key)) return
  filmVerified.add(projectId + key)
  const reply = await filmCall('/projects/film-image/inspect', { schema: 'studio.image-operation/1', kind: 'film_image_inspect', project_id: projectId, binding_id: entry.binding_id, film_reference_id: entry.film_reference_id })
  if (reply && Number.isInteger(reply.bindings_revision)) filmBookWrite(projectId, book => ({ ...book, revision: Math.max(book.revision, reply.bindings_revision) }))
  else if (filmReason(reply) === 'binding-missing') filmBookWrite(projectId, book => { const pics = { ...book.pics }; delete pics[key]; return { ...book, pics } })
}

// One entry point for Image (stage) and Media (detail). `pic` is a kept picture
// ({ jobId, contextId, workId, revisionId, label }); thumb is its picture URL.
function FilmAddAction({ pic, thumb, surface }) {
  const context = useValue($shootContext)
  const project = context && context.project ? context.project : null
  const books = useValue($filmBooks)
  const flows = useValue($filmFlow)
  const projectId = project ? project.project_id : ''
  const key = pic ? pic.revisionId : ''
  useEffect(() => { if (projectId && key) void filmVerify(projectId, key) }, [projectId, key])
  // The panel opens below the actions: bring its buttons into view (Media's
  // detail column scrolls; the Image caption may sit near the bottom).
  const panelRef = useRef(null)
  const openPhase = flows[key] ? flows[key].phase : 'idle'
  useEffect(() => {
    const node = panelRef.current
    if (node && (openPhase === 'ready' || openPhase === 'error') && typeof node.scrollIntoView === 'function') node.scrollIntoView({ block: 'nearest' })
  }, [openPhase])
  if (!pic) return null
  const testid = surface + '-film'
  if (!project) {
    return jsxs('span', { className: 'fsp-film', 'data-testid': testid, 'data-state': 'no-project', children: [
      jsx('button', { type: 'button', className: 'fsp-film-btn', 'data-testid': testid + '-add', disabled: true, title: FILM_NO_PROJECT, 'aria-describedby': testid + '-why', children: 'Add to film…' }, 'b'),
      jsx('span', { className: 'fsp-film-why', id: testid + '-why', 'data-testid': testid + '-why', children: FILM_NO_PROJECT }, 'w')
    ] })
  }
  void books
  const entry = filmBook(projectId).pics[key]
  const flow = flows[key] || null
  if (flow && flow.phase === 'added') {
    return jsx('span', { className: 'fsp-film', 'data-testid': testid, 'data-state': 'added', children: jsx('span', { className: 'fsp-film-in', 'data-testid': testid + '-in', role: 'status', title: `Added to the film of ${project.name} at ${filmClock(flow.at)}`, children: `✓ Added to film · ${filmClock(flow.at)}` }, 'i') })
  }
  if (entry && !flow) {
    return jsx('span', { className: 'fsp-film', 'data-testid': testid, 'data-state': 'in', children: jsx('span', { className: 'fsp-film-in', 'data-testid': testid + '-in', title: `In the film of ${project.name} since ${filmClock(entry.at)}`, children: '✓ In film' }, 'i') })
  }
  const phase = flow ? flow.phase : 'idle'
  const name = (flow && flow.preview && flow.preview.label) || pic.label
  const panel = phase === 'idle' ? null : jsxs('div', { ref: panelRef, className: 'fsp-film-panel', role: 'group', 'aria-label': 'Add to film', 'data-testid': testid + '-panel', 'data-phase': phase, children: [
    jsxs('div', { className: 'fsp-film-what', children: [
      thumb ? jsx('img', { className: 'fsp-film-thumb', src: thumb, alt: '', draggable: false }, 't') : jsx('span', { className: 'fsp-film-thumb is-empty', 'aria-hidden': 'true' }, 't'),
      jsxs('span', { className: 'fsp-film-text', children: [
        jsx('b', { className: 'fsp-film-name', 'data-testid': testid + '-name', 'data-user-text': 'name', title: name, children: name }, 'n'),
        jsx('span', { className: 'fsp-film-where', 'data-testid': testid + '-where', title: `A reference picture for the film of ${project.name} (a look to match, not a shot)`, children: `A reference picture for the film of ${project.name} (a look to match, not a shot)` }, 'w'),
        jsx('span', { className: 'fsp-film-note', children: phase === 'opening' ? 'Checking the film…' : 'Nothing new is generated' }, 'o')
      ] }, 'x')
    ] }, 'what'),
    phase === 'error'
      ? jsxs('div', { className: 'fsp-film-err', children: [
          jsx('p', { className: 'fsp-film-msg', role: 'alert', 'data-testid': testid + '-error', children: flow.error }, 'm'),
          jsxs('details', { className: 'fsp-film-details', 'data-diagnostic': 'true', children: [jsx('summary', { children: 'Details' }, 's'), jsx('code', { 'data-testid': testid + '-details', children: flow.details }, 'c')] }, 'd')
        ] }, 'err')
      : null,
    jsxs('div', { className: 'fsp-film-acts', children: [
      phase === 'error'
        ? jsx('button', { type: 'button', className: 'fsp-film-btn', 'data-testid': testid + '-retry', onClick: () => void filmOpen(project, pic), children: 'Retry' }, 'r')
        : jsx('button', { type: 'button', className: 'fsp-film-btn is-primary', 'data-testid': testid + '-confirm', disabled: phase !== 'ready', title: phase === 'ready' ? `Add “${name}” to the film of ${project.name}` : undefined, onClick: () => void filmConfirm(projectId, key), children: phase === 'adding' ? 'Adding…' : 'Add to film' }, 'c'),
      jsx('button', { type: 'button', className: 'fsp-film-btn is-ghost', 'data-testid': testid + '-cancel', disabled: phase === 'adding' || phase === 'opening', onClick: () => (phase === 'error' ? filmFlowSet(key, null) : void filmCancel(key)), children: phase === 'error' ? 'Close' : 'Cancel' }, 'x')
    ] }, 'acts')
  ] })
  return jsxs('span', { className: cn('fsp-film', panel && 'has-panel'), 'data-testid': testid, 'data-state': phase, children: [
    phase === 'idle' ? jsx('button', { type: 'button', className: 'fsp-film-btn', 'data-testid': testid + '-add', title: `Add to the film of ${project.name}`, onClick: () => void filmOpen(project, pic), children: 'Add to film…' }, 'b') : null,
    panel
  ] })
}
function MediaFilmAdd({ ownerScope, item }) {
  const kept = Boolean(item && item.kind === 'image' && item.kept && MEDIA_IMAGE_JOB_RE.test(item.id))
  const pic = useKeptRevision(ownerScope, kept ? item.id : '')
  const picture = useFullPicture(ownerScope, kept ? item : null)
  if (!kept || !pic) return null
  return jsx('div', { className: 'fsp-film-row', children: jsx(FilmAddAction, { pic: { ...pic, label: item.keptName || pic.label }, thumb: picture.data ? picture.data.src : '', surface: 'media' }) })
}

export { FILM_ADD_KEY, FILM_ADOPT, FILM_BRANCH, FILM_NO_PROJECT, FILM_OP, FilmAddAction, MediaFilmAdd, filmBook, filmBusy, filmCall, filmCancel, filmCancelPreview, filmClock, filmConfirm, filmCurrentRevision, filmDetails, filmFailed, filmFlowSet, filmOpen, filmReason, filmRowsFromContexts, filmSentence, filmVerified, filmVerify, useKeptRevision };
