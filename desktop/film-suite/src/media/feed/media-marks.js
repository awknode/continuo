// Media marks: the artist's rating (0-5), reject and tags on results, plus
// Keep for clips (a picture's Keep stays the Image keep route). One store per
// owner scope, read from POST /media/marks/read and written with
// expected_revision through POST /media/marks/write (many items per call).
// The same routes are the agent tools continuo_media_marks_read/_write, so
// what the agent writes is what Media shows after the next read.
import { atom, useValue } from "@hermes/plugin-sdk";
import { rest } from "../../shared/api/runtime.js";
import { $mediaFeedStale } from "../../shared/api/state.js";
import { usePluginEvent, usePollInterval } from "../../shared/api/plugin-events.js";
import { useEffect } from "../../shared/util/react.js";

const MEDIA_MARKS_SCHEMA = 'studio.media-marks/1'
const EMPTY = { scope: null, state: 'unknown', revision: 0, items: {}, issue: '', failed: null }
const $mediaMarks = atom(EMPTY)
let reading = null
let readAt = 0
// P3S-5: the safety-net read when no push event arrives (marks written by Hermes reach the open page).
const MARKS_SAFETY_MS = 60_000
const MARKS_POLL_MS = 20_000 // = FILM_SUITE_MEDIA_POLL_MS (page/jobs/film-suite-path.js), the feed's own rate

const marksFailure = payload => (payload && payload.error && payload.error.code) || 'media_marks_unavailable'
// P3S-5: the host's rest throws on a non-2xx answer ("409: {...}", statusCode 409); a 409 conflict is
// the same fact as an error body naming media_marks_conflict.
const isMarksConflict = error => Number(error && error.statusCode) === 409 || /^409\b/.test(String((error && error.message) || '')) || /"code"\s*:\s*"media_marks_conflict"/.test(String((error && error.message) || ''))
async function sendMarks(body) {
  try {
    return await rest('/media/marks/write', { method: 'POST', body, timeoutMs: 30_000 })
  } catch (error) {
    if (isMarksConflict(error)) return { error: { code: 'media_marks_conflict' } }
    throw error
  }
}

// Lane p12-med item 3 (MED-007): a read never puts an OLDER revision over a newer one. A poll or event read that was
// in flight while a hand mark landed answered the marks from before it; applied, it took the flag away again and left
// the next write on a stale revision (409). Revisions only grow (the backend's expected_revision rule [VGD:19-20]).
async function fetchMarks(scope) {
  try {
    const payload = await rest('/media/marks/read', { method: 'POST', body: { schema: MEDIA_MARKS_SCHEMA, owner_scope: scope }, timeoutMs: 30_000 })
    return payload && !payload.error && payload.items && typeof payload.items === 'object'
      ? { scope, state: 'ok', revision: Number(payload.revision) || 0, items: payload.items, issue: '', failed: null }
      : { scope, state: 'off', revision: 0, items: {}, issue: '', failed: null }
  } catch {
    return { scope, state: 'off', revision: 0, items: {}, issue: '', failed: null }
  }
}
function applyRead(next) {
  const cur = $mediaMarks.get()
  if (cur.scope === next.scope && cur.state === 'ok' && (next.state !== 'ok' || next.revision < cur.revision)) return false
  // A newer read keeps a failure line of the same scope until the artist retries (it is not silently dropped).
  $mediaMarks.set(cur.scope === next.scope && cur.failed ? { ...next, issue: cur.issue, failed: cur.failed } : next)
  return true
}
async function readMediaMarks(scope) {
  if (!rest || !scope) return
  const ticket = {}
  reading = ticket
  readAt = Date.now()
  const next = await fetchMarks(scope)
  const cur = $mediaMarks.get()
  // A failed read turns marks off only when it is the latest read and nothing newer is held.
  if (next.state === 'ok' || reading === ticket || cur.scope !== scope) applyRead(next)
}

// One change names only the fields it sets: { item_id, rating?, rejected?, kept?, tags? }.
function applyChange(items, change) {
  const out = { ...items }
  const mark = { ...(out[change.item_id] || {}) }
  for (const key of ['rating', 'rejected', 'kept', 'tags']) if (key in change) mark[key] = change[key]
  if ('kept' in change) mark.kept_at = change.kept ? Date.now() / 1000 : null
  const clean = Object.fromEntries(Object.entries(mark).filter(([, v]) => !(v === null || v === false || v === 0 || (Array.isArray(v) && !v.length))))
  if (Object.keys(clean).length) out[change.item_id] = clean
  else delete out[change.item_id]
  return out
}

// Lane p12-medb: failures are kept per item. A write for one item never clears another item's failure (a later
// keep on clip B used to take clip A's "Mark not saved" away while A's change was still unsaved).
function otherFailures(cur, scope, list) {
  if (!cur || cur.scope !== scope || !cur.failed) return null
  const ids = new Set(list.map(change => change.item_id))
  const changes = cur.failed.changes.filter(change => !ids.has(change.item_id))
  return changes.length ? { ids: changes.map(change => change.item_id), changes } : null
}
function withFailures(next, failed) {
  return { ...next, issue: failed ? 'The mark could not be saved.' : '', failed }
}

// Optimistic: the marks show at once. A 409 (someone wrote meanwhile) reads the current marks, puts the artist's
// change on top (flag, stars, reject and tags are separate fields, so the merge is exact) and writes once more; if
// that fails too, the items keep the server's marks and carry a failure the tile shows in place with Retry.
async function writeMediaMarks(scope, changes) {
  const list = changes.filter(change => change && typeof change.item_id === 'string')
  if (!rest || !scope || !list.length) return false
  const before = $mediaMarks.get()
  if (before.scope !== scope || before.state !== 'ok') return false
  let optimistic = before.items
  for (const change of list) optimistic = applyChange(optimistic, change)
  const others = () => otherFailures($mediaMarks.get(), scope, list)
  $mediaMarks.set(withFailures({ ...before, items: optimistic }, others()))
  const send = revision => sendMarks({ schema: MEDIA_MARKS_SCHEMA, owner_scope: scope, expected_revision: revision, changes: list })
  try {
    let payload = await send(before.revision)
    if (payload && payload.error && payload.error.code === 'media_marks_conflict') {
      // Someone (Hermes, another window) wrote meanwhile: read now (this write's own read, never one in flight),
      // then apply ours on top once.
      const fresh = await fetchMarks(scope)
      if (fresh.state !== 'ok') throw new Error('media_marks_unavailable')
      applyRead(fresh)
      const held = $mediaMarks.get()
      const base = held.scope === scope && held.state === 'ok' && held.revision > fresh.revision ? held : fresh
      let again = base.items
      for (const change of list) again = applyChange(again, change)
      $mediaMarks.set(withFailures({ ...base, items: again }, others()))
      payload = await send(base.revision)
    }
    if (!payload || payload.error || !payload.items) throw new Error(marksFailure(payload))
    const written = { scope, state: 'ok', revision: Number(payload.revision) || 0, items: payload.items, issue: '', failed: null }
    const now = $mediaMarks.get()
    $mediaMarks.set(withFailures(now.scope === scope && now.state === 'ok' && now.revision > written.revision ? now : written, others()))
    $mediaFeedStale.set($mediaFeedStale.get() + 1)
    return true
  } catch {
    // The server's marks stand (re-read, not the optimistic ones); the failure names the items and keeps the change.
    const server = await fetchMarks(scope)
    const keep = server.state === 'ok' ? server : before
    const now = $mediaMarks.get()
    const shown = now.scope === scope && now.state === 'ok' && now.revision > keep.revision ? now : keep
    const rest = others()
    const changes = [...(rest ? rest.changes : []), ...list]
    $mediaMarks.set(withFailures(shown, { ids: changes.map(change => change.item_id), changes }))
    return false
  }
}

/** Retry the failed mark of this scope (the tile's Retry). */
function retryMediaMarks(scope) {
  const cur = $mediaMarks.get()
  if (cur.scope !== scope || !cur.failed) return Promise.resolve(false)
  return writeMediaMarks(scope, cur.failed.changes)
}

function useMediaMarks(scope) {
  const marks = useValue($mediaMarks) || EMPTY
  // A consumer that mounts while the store is not ok (first read failed, or a backend without marks
  // at that moment) reads again, so one early failure never turns marks off for later screens.
  useEffect(() => { if (scope && (marks.scope !== scope || marks.state !== 'ok')) void readMediaMarks(scope) }, [scope])
  usePluginEvent('media.changed', payload => {
    if (payload.owner_scope && payload.owner_scope !== scope) return
    void readMediaMarks(scope)
  })
  // P3S-5: the same rule as the feed: without push the marks are read again at the media rate, with push
  // a slow safety net; many consumers share one read (a read within half the interval is not repeated).
  const every = usePollInterval(MARKS_POLL_MS, MARKS_SAFETY_MS)
  useEffect(() => {
    if (!scope || !every) return undefined
    const timer = setInterval(() => { if (Date.now() - readAt >= every / 2) void readMediaMarks(scope) }, every)
    return () => clearInterval(timer)
  }, [scope, every])
  return marks.scope === scope ? marks : { ...EMPTY, scope }
}

// The item as the artist marked it. Without a marks store (an older backend)
// the feed's own fields stand.
function withMarks(item, marks) {
  if (!item || !marks || marks.state !== 'ok') return item
  const mark = marks.items[item.id] || {}
  const out = { ...item, rating: Number.isInteger(mark.rating) ? mark.rating : 0, rejected: mark.rejected === true, tags: Array.isArray(mark.tags) ? mark.tags : [] }
  if (item.kind === 'video' || item.kind === 'audio') { out.kept = mark.kept === true; out.keptAt = mark.kept && Number(mark.kept_at) > 0 ? mark.kept_at * 1000 : null }
  return out
}

// What a mark key does to the items it targets (Media grid and large view alike).
// Digits 0-5 rate; X rejects or brings back; K keeps (clips here, pictures
// through Image's keep). Returns the changes, or null when the key is not a mark key.
function markKeyChanges(event, targets) {
  if (!targets.length || event.ctrlKey || event.metaKey || event.altKey) return null
  const key = String(event.key)
  if (/^[0-5]$/.test(key)) return targets.map(item => ({ item_id: item.id, rating: Number(key) }))
  if (key === 'x' || key === 'X') {
    const all = targets.every(item => item.rejected)
    return targets.map(item => ({ item_id: item.id, rejected: !all }))
  }
  if (key === 'k' || key === 'K') {
    const clips = targets.filter(item => item.kind === 'video' || item.kind === 'audio')
    const all = clips.length > 0 && clips.every(item => item.kept)
    return clips.map(item => ({ item_id: item.id, kept: !all }))
  }
  return null
}

// Generic tile badges other areas can add (e.g. a cut marking the takes it
// uses). A provider returns [{ key, label, title }] for an item; Media draws
// them in the tile's badge row. Nothing registers one yet.
const tileBadgeProviders = new Set()
function registerMediaTileBadge(provider) {
  tileBadgeProviders.add(provider)
  return () => tileBadgeProviders.delete(provider)
}
function mediaTileBadges(item) {
  const out = []
  for (const provider of tileBadgeProviders) {
    try { for (const badge of provider(item) || []) if (badge && badge.key && badge.label) out.push(badge) } catch { /* one provider never breaks a tile */ }
  }
  return out
}

export { $mediaMarks, MEDIA_MARKS_SCHEMA, markKeyChanges, mediaTileBadges, readMediaMarks, registerMediaTileBadge, retryMediaMarks, useMediaMarks, withMarks, writeMediaMarks };
