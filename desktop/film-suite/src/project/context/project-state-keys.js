// Migrated declarations: original text and comments preserved.
import { HISTORICAL_PROVIDER_ID, HISTORICAL_TARGET_ID } from "../../catalog/legacy-state-migration.js";
import { deriveProviderTarget } from "../../catalog/targets/derive-provider-target.js";
import { isActive } from "../../shared/api/jobs/normalize-status.js";
import { readStored } from "../../shared/api/storage.js";
import { MAX_AUTO_POLL_MS } from "../../shared/util/constants.js";
import { cryptoRandomId } from "../../shared/util/paths/is-url.js";


// Project state is deliberately an explicit allowlist.  The three display
// preferences below remain global chrome state and are never copied into a
// project's Shoot state by this layer.
const PROJECT_STATE_KEYS = Object.freeze([
  'mode',
  'aspectRatio',
  'durationText',
  'audio',
  'grounding',
  'outputFolder',
  'filename',
  'prompt',
  'seed',
  'version',
  'image',
  'video',
  'parent',
  'approvedRoots',
  'mediaAudit',
  'musicTrack',
  'musicSelection',
  'keyframes',
  'jobs',
  'pending',
  'outgoing',
  'lastSubmitAt',
  'sequence',
  'selectedProviderId',
  'selectedTargetId',
  'heldQueue',
  'queueSchemaVersion',
  'drafts',
  'h3Prompt',
  'h3Duration',
  'h3Seed',
  'h3Aspect',
  'h3Megapixels',
  // Optional: written only together and only once a sampling control holds text.
  'h3Steps',
  'h3Sampler',
  'h3Scheduler',
  // Lane w29-fix2 item 1 (VID-166): the catalog targets' drafts (prompt, values, media, sound); only once one exists.
  'catalogDrafts'
])
const GLOBAL_UI_STATE_KEYS = Object.freeze(['mediaView', 'mediaType', 'mediaContinuationFilter'])

function sanitizeProjectState(input) {
  const source = input && typeof input === 'object' ? input : {}
  const state = {}
  for (const key of PROJECT_STATE_KEYS) {
    if (Object.prototype.hasOwnProperty.call(source, key)) state[key] = source[key]
  }
  return state
}

function separateGlobalUiPreferences(input) {
  const source = input && typeof input === 'object' ? input : {}
  const global = {}
  for (const key of GLOBAL_UI_STATE_KEYS) {
    if (Object.prototype.hasOwnProperty.call(source, key)) global[key] = source[key]
  }
  return global
}

function copyProjectSetup(input) {
  // Copy only the canonical shoot setup and drop all work state. `receipts`
  // is intentionally NOT included: it is not part of the project-state
  // allowlist (renderer PROJECT_STATE_KEYS or backend _STATE_KEYS), so adding
  // it here would make a checked copy fail backend validation on create.
  return {
    ...sanitizeProjectState(input),
    jobs: [],
    pending: [],
    outgoing: null,
    heldQueue: []
  }
}

function currentShootState() {
  return readStored()
}

function preChoiceShell(recentProjects) {
  return {
    kind: 'project-choice-shell',
    recent: Array.isArray(recentProjects) ? recentProjects : [],
    allowedRead: '/projects/recent',
    allowedAction: 'recent-read'
  }
}

const SHOOT_SESSION_STORAGE_KEY = 'hermes.film-suite.shoot-context/v1'
const SHOOT_TABS = new Set(['create', 'music', 'media', 'jobs'])
const SHOOT_CONTEXT_NO_PROJECT = 'no-project'
const SHOOT_CONTEXT_PROJECT = 'project'

function readShootSession(storage) {
  if (!storage || typeof storage.getItem !== 'function') return null
  try {
    const raw = storage.getItem(SHOOT_SESSION_STORAGE_KEY)
    if (raw === SHOOT_CONTEXT_NO_PROJECT) return { kind: SHOOT_CONTEXT_NO_PROJECT }
    if (!raw) return null
    const parsed = JSON.parse(raw)
    const projectId = parsed && typeof parsed.project_id === 'string' ? parsed.project_id.trim() : ''
    return parsed && parsed.kind === SHOOT_CONTEXT_PROJECT && projectId
      ? { kind: SHOOT_CONTEXT_PROJECT, project_id: projectId }
      : null
  } catch {
    return null
  }
}

function writeShootSession(storage, decision) {
  if (!storage || typeof storage.setItem !== 'function') return null
  if (decision && decision.kind === SHOOT_CONTEXT_NO_PROJECT) {
    storage.setItem(SHOOT_SESSION_STORAGE_KEY, SHOOT_CONTEXT_NO_PROJECT)
    return { kind: SHOOT_CONTEXT_NO_PROJECT }
  }
  const projectId = decision && typeof decision.project_id === 'string' ? decision.project_id.trim() : ''
  if (decision && decision.kind === SHOOT_CONTEXT_PROJECT && projectId) {
    // Only the id is persisted. The manifest/state is always re-resolved.
    storage.setItem(SHOOT_SESSION_STORAGE_KEY, JSON.stringify({ kind: SHOOT_CONTEXT_PROJECT, project_id: projectId }))
    return { kind: SHOOT_CONTEXT_PROJECT, project_id: projectId }
  }
  return null
}

function validateProjectSession(project, expectedProjectId) {
  const value = project && typeof project === 'object' ? project : null
  const projectId = typeof value?.project_id === 'string' ? value.project_id.trim() : ''
  const expectedId = typeof expectedProjectId === 'string' ? expectedProjectId.trim() : ''
  const name = typeof value?.name === 'string' ? value.name.trim() : ''
  const revision = Number(value?.revision)
  if (!value || !projectId || !expectedId || projectId !== expectedId || !name || !Number.isInteger(revision) || revision < 1) {
    return null
  }
  const hasDirectory = Object.prototype.hasOwnProperty.call(value, 'directory')
  const directory = typeof value.directory === 'string' ? value.directory.trim() : ''
  if (hasDirectory && !/^(?:[A-Za-z]:[\\/]|\\\\|\/)/.test(directory)) return null
  const manifest = value.manifest && typeof value.manifest === 'object' ? value.manifest : null
  if (
    manifest &&
    (manifest.project_id !== projectId || manifest.name !== name || Number(manifest.revision) !== revision)
  ) {
    return null
  }
  return { ...value, project_id: projectId, name, revision, ...(hasDirectory ? { directory } : {}) }
}

function resolveShootSession(storage, payload = null) {
  const saved = readShootSession(storage)
  if (!saved) return null
  if (saved.kind === SHOOT_CONTEXT_NO_PROJECT) return { kind: SHOOT_CONTEXT_NO_PROJECT, project: null }
  if (!payload) return saved
  const project = validateProjectSession(payload.project, saved.project_id)
  const shoot = payload.shoot && typeof payload.shoot === 'object' ? payload.shoot : null
  const shootRevision = Number(shoot?.revision)
  if (!project || !shoot || !Number.isInteger(shootRevision) || shootRevision < 1) return null
  return { kind: SHOOT_CONTEXT_PROJECT, project: { ...project, shoot: { ...shoot, revision: shootRevision } } }
}

function failClosedShootSession(storage) {
  try {
    if (storage && typeof storage.removeItem === 'function') storage.removeItem(SHOOT_SESSION_STORAGE_KEY)
  } catch {
    // A broken session store must fail safe and simply show the chooser again.
  }
  return null
}

function shootSessionStorage() {
  try {
    return typeof window !== 'undefined' && window.sessionStorage ? window.sessionStorage : null
  } catch {
    return null
  }
}

const projectContextKey = project => {
  const id = project && typeof project.project_id === 'string' ? project.project_id.trim() : ''
  return id ? `project:${id}` : 'no-project'
}

const activeWorkBlocker = ({ submitting = false, sending = false, outgoing = null, pending = [], jobs = [], now = Date.now() } = {}) =>
  Boolean(
    submitting ||
      sending ||
      outgoing ||
      pending.length ||
      jobs.some(job => isActive(job) && Number(now) - Number(job.startedAt || now) <= MAX_AUTO_POLL_MS)
  )

const contextSwitchBlocked = (work, heldQueue = []) => {
  const active = activeWorkBlocker(work)
  return Boolean(work?.savePending || work?.saveIssue || (active && !(heldQueue.length && !active)))
}

const projectRefForContext = project => {
  if (!project || typeof project.project_id !== 'string' || !project.project_id.trim()) return null
  const directory = typeof project.directory === 'string' ? project.directory.trim() : ''
  return {
    project_id: project.project_id,
    ...(directory ? { directory } : {})
  }
}

const musicProjectRef = project => {
  if (!project || typeof project.project_id !== 'string' || !project.project_id.trim()) return null
  return { project_id: project.project_id }
}

const PROJECTLESS_OUTPUT_DEFAULTS = { save_to:"", requested_basename:"" }

function generationOutputBlocker(project, folder, filename, approvedRoots) {
  // Lane p5c-frm: a project without a folder of its own writes into the project's output folder (the backend's).
  if (project && !folder.trim()) return ''
  // Lane w11-video item 2 (M-1, owner decision): in a project, save_to must lie under an approved root (the backend
  // refuses it otherwise, managed_media_1.py:62); choosing the folder approves it. No implicit backend root.
  const key = value => String(value || '').trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
  if (project && Array.isArray(approvedRoots) && !approvedRoots.some(root => key(root) && (key(folder) === key(root) || key(folder).startsWith(key(root) + '/')))) return 'Output folder not approved'
  if (!folder.trim() && filename.trim()) return 'File name without an output folder'
  return ''
}

function versionedOutputDestination(folder, filename) {
  const saveTo = folder.trim()
  const name = filename.trim()
  // Lane p5c-frm: no folder = the backend's folder and name rule; a stale saved file name is never sent on its own.
  const requestedBasename = !saveTo ? '' : name ? (/\.mp4$/i.test(name) ? name : `${name}.mp4`) : 'video.mp4'
  return { saveTo, requestedBasename }
}

function buildGenerationPayload(entry, project) {
  const item = entry && typeof entry === 'object' ? entry : {}
  const projectRef = projectRefForContext(project)
  const payload = {
    schema: 'studio.generation-request/1',
    provider_id: item.providerId || '',
    target_id: item.targetId || '',
    client_request_id: item.clientRequestId || '',
    args: item.args || {},
    save_to: typeof item.saveTo === 'string' ? item.saveTo : PROJECTLESS_OUTPUT_DEFAULTS.save_to,
    requested_basename:
      typeof item.requestedBasename === 'string'
        ? item.requestedBasename
        : PROJECTLESS_OUTPUT_DEFAULTS.requested_basename,
    approved_roots: Array.isArray(item.approvedRoots) ? [...item.approvedRoots] : []
  }
  // The backend normalizes the default only for this projectless shape.
  // Project payloads carry a transient validation reference; no project path
  // is persisted in the ledger or canonical request identity.
  if (projectRef) {
    payload.project_id = projectRef.project_id
    payload.project_ref = projectRef
  }
  return payload
}

function managedEntryForContext(entry, project, options = {}) {
  const item = entry && typeof entry === 'object' ? entry : {}
  const studio = options.forceV4 || (item.providerId && item.providerId !== HISTORICAL_PROVIDER_ID)
  if (!studio) return item
  const projectRef = projectRefForContext(project)
  const clientRequestId =
    options.freshClientRequestId || typeof item.clientRequestId !== 'string' || !item.clientRequestId.trim()
      ? cryptoRandomId()
      : item.clientRequestId
  return {
    ...item,
    rowContract: 4,
    clientRequestId,
    providerId: item.providerId || HISTORICAL_PROVIDER_ID,
    targetId: item.targetId || HISTORICAL_TARGET_ID,
    expectedProjectId: projectRef ? projectRef.project_id : null,
    requestedBasename:
      typeof item.requestedBasename === 'string'
        ? item.requestedBasename
        : typeof item.filename === 'string'
          ? item.filename.trim()
          : '',
    approvedRoots: Array.isArray(item.approvedRoots) ? [...item.approvedRoots] : [],
    projectRef: projectRef || undefined,
    originContextKey: item.originContextKey || projectContextKey(project)
  }
}

function resumeHeldEntry(entry, project) {
  const original = entry && typeof entry === 'object' ? entry : {}
  const identity = deriveProviderTarget(original)
  const copy = managedEntryForContext(
    {
      ...original,
      ...identity,
      key: `resume-${original.key || 'held'}-${cryptoRandomId()}`,
      attempts: 0
    },
    project,
    { forceV4: true, freshClientRequestId: true }
  )
  // This is a new V4 copy with a fresh clientRequestId; remove the original only afterwards.
  return { copy, originalKey: original.key }
}

const heldQueueOriginContext = (entry, fallbackProject) =>
  (entry && entry.originContextKey) || projectContextKey(fallbackProject)

export { GLOBAL_UI_STATE_KEYS, PROJECTLESS_OUTPUT_DEFAULTS, PROJECT_STATE_KEYS, SHOOT_CONTEXT_NO_PROJECT, SHOOT_CONTEXT_PROJECT, SHOOT_SESSION_STORAGE_KEY, SHOOT_TABS, activeWorkBlocker, buildGenerationPayload, contextSwitchBlocked, copyProjectSetup, currentShootState, failClosedShootSession, generationOutputBlocker, heldQueueOriginContext, managedEntryForContext, musicProjectRef, preChoiceShell, projectContextKey, projectRefForContext, readShootSession, resolveShootSession, resumeHeldEntry, sanitizeProjectState, separateGlobalUiPreferences, shootSessionStorage, validateProjectSession, versionedOutputDestination, writeShootSession };
