// Image edits kept with the owner scope (backend studio.image-edits/1, POST /image/edits/read|write):
// a picture's develop values and History, keyed by the Original's sha256, one revision per picture.
// The project keeps them in its folder; No project keeps them in the profile's private data.
// - Write-ahead: every write is first put in the plugin storage outbox (one entry per picture),
//   then sent; it leaves the outbox only once the backend kept it. A failed write stays there and
//   is sent again on the next open or change of that picture (replay).
// - Lane w21-rel (IMG-210): the outbox is work, not a preference: its write reports whether this computer
//   took it (storageKeep). A picture whose write failed AND whose outbox write failed is "unsaved": the
//   line never says "kept on this computer" then, and editsHeld() answers 'unsaved' so the History store
//   keeps that version dirty and Hermes' ack says so (applied vs saved).
// - Conflict: another writer (Hermes, another window) kept a newer revision. Nothing is overwritten
//   silently: the pane keeps its draft, says so, and the artist's next change saves over it.
// - One write in flight per picture; changes meanwhile are coalesced into the next write.
import { atom } from "@hermes/plugin-sdk";
import { rest } from "../../shared/api/runtime.js";
import { storageGet, storageKeep, storageSet } from "../../shared/api/storage.js";

export const EDITS_SCHEMA = 'studio.image-edits/1'
export const EDITS_OUTBOX_KEY = 'filmSuite.image.editsOutbox'
export const EDITS_READ_MAX = 16
const SHA_RE = /^[0-9a-f]{64}$/

// key (scope|sha) -> { revision: number|null, inflight: Promise|null, next: draft|null,
//   local: whether this computer holds the newest draft, held: 'saved'|'kept'|'conflict'|'unsaved'|null }
const KNOWN = new Map()
// key -> { kind: 'conflict' | 'offline' | 'damaged' | 'full', text, title }
export const $editsIssue = atom({})

const keyOf = (scope, sha) => `${scope}|${sha}`
const entry = key => { let k = KNOWN.get(key); if (!k) { k = { revision: null, inflight: null, next: null, local: false, held: null }; KNOWN.set(key, k) } return k }

const ISSUES = {
  conflict: ['Changed elsewhere · yours kept here', 'Hermes or another window saved edits of this picture meanwhile. Nothing was overwritten; your next change here saves yours over them.'],
  offline: ['Not saved · kept on this computer', 'The edits could not be saved with the project; they are kept on this computer and saved with your next change or the next time this picture opens.'],
  damaged: ['Saved edits of this picture are damaged', 'The saved edits of this picture cannot be read; the picture opens without them.'],
  full: ['Not saved · the limit is reached', 'The saved edits of this picture or project reached their size limit; nothing was removed. They are kept on this computer.'],
  // Lane w21-rel (IMG-210): neither the project nor this computer holds the newest edits.
  unsaved: ['Not saved · not on this computer', 'The edits could not be saved with the project and this computer could not keep them (its storage refused them). They are on this picture only while it stays open; the next change or the next open tries again.'],
  conflict_unsaved: ['Changed elsewhere · yours only on screen', 'Hermes or another window saved edits of this picture meanwhile. Nothing was overwritten; this computer could not keep yours (its storage refused them). Your next change here saves yours over them.']
}
function setIssue(key, kind) {
  const all = $editsIssue.get(), cur = all[key]
  if (!kind) { if (cur) { const next = { ...all }; delete next[key]; $editsIssue.set(next) } return }
  if (cur && cur.kind === kind) return
  const [text, title] = ISSUES[kind]
  $editsIssue.set({ ...all, [key]: { kind, text, title } })
}
export const editsIssueOf = (scope, sha) => (scope && sha ? $editsIssue.get()[keyOf(scope, sha)] || null : null)

// The SDK throws "<status>: <json body>" with statusCode for an HTTP error; a harness may answer { error }.
async function call(url, body) {
  if (!rest) return { ok: false, status: 0, body: null }
  try {
    const out = await rest(url, { method: 'POST', body, timeoutMs: 30_000 })
    if (!out || out.error) return { ok: false, status: Number(out && out.status) || 0, body: out || null }
    return { ok: true, status: 200, body: out }
  } catch (error) {
    const status = Number(error && error.statusCode) || Number((/^(\d{3}):/.exec(String((error && error.message) || '')) || [])[1]) || 0
    let parsed = null
    const m = /^\d{3}: ([\s\S]*)$/.exec(String((error && error.message) || ''))
    if (m) { try { parsed = JSON.parse(m[1]) } catch { parsed = null } }
    return { ok: false, status, body: parsed }
  }
}
const codeOf = r => (r && r.body && r.body.error && typeof r.body.error === 'object' ? r.body.error.code : '') || ''

/** Read up to 16 pictures: { ok, pictures: {sha: {revision, develop, history}}, missing } or { ok: false, damaged? }. */
export async function editsRead(scope, shas) {
  const r = await call('/image/edits/read', { schema: EDITS_SCHEMA, owner_scope: scope, sha256s: shas.slice(0, EDITS_READ_MAX) })
  if (!r.ok || !r.body || typeof r.body.pictures !== 'object') return { ok: false, damaged: codeOf(r) === 'image_edits_damaged' }
  return { ok: true, pictures: r.body.pictures, missing: Array.isArray(r.body.missing) ? r.body.missing : [] }
}

/** One write: { ok, revision } | { ok: false, conflict, revision } | { ok: false, code }. */
export async function editsWrite(scope, sha, revision, item) {
  const r = await call('/image/edits/write', { schema: EDITS_SCHEMA, owner_scope: scope, sha256: sha, expected_revision: revision, develop: item.develop ?? null, history: item.history ?? null })
  if (r.ok && Number.isInteger(r.body.revision)) return { ok: true, revision: r.body.revision }
  const code = codeOf(r)
  if (r.status === 409 && code === 'image_edits_conflict' || code === 'image_edits_conflict') return { ok: false, conflict: true, revision: Number.isInteger(r.body && r.body.revision) ? r.body.revision : null }
  return { ok: false, code: code || (r.status ? `http_${r.status}` : 'unavailable') }
}

function outboxAll() { const v = storageGet(EDITS_OUTBOX_KEY, null); return v && typeof v === 'object' && !Array.isArray(v) ? v : {} }
function outboxGet(key) { const d = outboxAll()[key]; return d && typeof d === 'object' && SHA_RE.test(String(d.sha)) ? d : null }
// Answers whether this computer holds `draft` now (read back by its time stamp).
function outboxPut(key, draft) { return storageKeep(EDITS_OUTBOX_KEY, { ...outboxAll(), [key]: draft }, all => Boolean(all && all[key] && all[key].at === draft.at)) }
function outboxDone(key, at) { const all = outboxAll(); if (all[key] && all[key].at === at) { const next = { ...all }; delete next[key]; storageSet(EDITS_OUTBOX_KEY, next) } }

/**
 * The kept edits of one picture: { develop, history, from: 'project' | 'draft' | 'none' } (from 'draft' when this
 * computer holds a change the backend has not kept yet), or { ..., from: 'offline' } when the backend did not answer.
 */
export async function editsLoad(scope, sha) {
  const key = keyOf(scope, sha), k = entry(key)
  const got = await editsRead(scope, [sha])
  const draft = outboxGet(key)
  if (got.ok) {
    const rec = got.pictures[sha] || null
    k.revision = rec ? rec.revision : 0
    if (draft) {
      // A change this computer kept while the write failed: send it again (replay) unless the backend moved on.
      // (It was read from this computer's outbox, so it is kept here.)
      k.local = true
      if (draft.base === k.revision || (draft.base == null && k.revision === 0)) { setIssue(key, null); k.next = k.next || draft; void pump(scope, sha) }
      else { k.held = 'conflict'; setIssue(key, 'conflict') }
      return { develop: draft.develop ?? null, history: draft.history ?? null, from: 'draft' }
    }
    setIssue(key, null)
    return rec ? { develop: rec.develop ?? null, history: rec.history ?? null, from: 'project' } : { develop: null, history: null, from: 'none' }
  }
  if (got.damaged) { k.revision = null; setIssue(key, 'damaged'); return { develop: null, history: null, from: 'none' } }
  k.revision = null
  if (draft) { k.local = true; k.held = 'kept'; setIssue(key, 'offline'); return { develop: draft.develop ?? null, history: draft.history ?? null, from: 'draft' } }
  return { develop: null, history: null, from: 'offline' }
}

/** Keep `item` ({ develop, history }) for the picture: write-ahead into the outbox, then send (coalesced). */
export function editsSave(scope, sha, item) {
  if (!scope || !SHA_RE.test(String(sha))) return Promise.resolve(false)
  const key = keyOf(scope, sha), k = entry(key)
  // A strictly newer time stamp per draft, so the read-back can tell this draft from the one before.
  const at = Math.max(Date.now(), (k.next && k.next.at || 0) + 1, (k.lastAt || 0) + 1)
  k.lastAt = at
  const draft = { scope, sha, base: k.revision, develop: item.develop ?? null, history: item.history ?? null, at }
  k.local = outboxPut(key, draft)
  k.next = draft
  return pump(scope, sha)
}

// A write that did not reach the backend: the line names where the edits are (lane w21-rel, IMG-210).
function failed(key, k, kind) {
  if (kind === 'conflict') { k.held = 'conflict'; setIssue(key, k.local ? 'conflict' : 'conflict_unsaved'); return }
  k.held = k.local ? 'kept' : 'unsaved'
  setIssue(key, k.local || kind === 'damaged' ? kind : 'unsaved')
}

/** Where the newest edits of the picture are: 'saved' (with the project), 'kept' (only on this computer),
 * 'conflict' (another writer saved newer ones; yours wait, never written over), 'unsaved' (nowhere but on
 * screen), or null (nothing written by this page yet). Lane w21-rel (IMG-210). */
export function editsHeld(scope, sha) { const k = scope && sha ? KNOWN.get(keyOf(scope, sha)) : null; return k ? k.held : null }

function pump(scope, sha) {
  const key = keyOf(scope, sha), k = entry(key)
  if (k.inflight) return k.inflight
  k.inflight = (async () => {
    let ok = true
    while (k.next) {
      const draft = k.next
      k.next = null
      if (k.revision == null) {
        // The revision is unknown (the read failed): learn it first; a picture with kept edits we never saw is a conflict.
        const got = await editsRead(scope, [sha])
        if (!got.ok) { failed(key, k, got.damaged ? 'damaged' : 'offline'); ok = false; break }
        const rec = got.pictures[sha] || null
        k.revision = rec ? rec.revision : 0
        if (draft.base == null && k.revision > 0) { failed(key, k, 'conflict'); ok = false; break }
      }
      const out = await editsWrite(scope, sha, k.revision, draft)
      if (out.ok) { k.revision = out.revision; outboxDone(key, draft.at); k.held = k.next ? null : 'saved'; setIssue(key, null); continue }
      ok = false
      if (out.conflict) {
        // Never overwrite: keep the draft (outbox) and the pane's state; the next change writes against this revision.
        if (Number.isInteger(out.revision)) k.revision = out.revision; else k.revision = null
        failed(key, k, 'conflict')
        break
      }
      failed(key, k, out.code === 'image_edits_full' || out.code === 'image_edits_too_large' ? 'full' : out.code === 'image_edits_damaged' ? 'damaged' : 'offline')
      break
    }
    k.inflight = null
    if (k.next && ok) return pump(scope, sha)
    return ok
  })()
  return k.inflight
}

/** For checks: the revision this page knows per picture, and the outbox. */
export function editsDebug() { return { known: Object.fromEntries([...KNOWN].map(([key, k]) => [key, k.revision])), outbox: Object.keys(outboxAll()) } }
