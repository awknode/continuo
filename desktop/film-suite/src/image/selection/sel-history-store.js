// A picture's edits survive a restart, another computer and a reinstall: the develop values (masks,
// crop, layers) and the History are kept WITH THE PROJECT (backend studio.image-edits/1 through
// ../edits/image-edits-client.js), keyed by the Original's sha256, like a Lightroom catalog. No
// project keeps them in the profile's private data. Before, they lived in plugin localStorage (64
// pictures of develop values, 16 Histories) and the oldest went when other pictures were edited.
// - The History keeps its packed form: every row (label, kind, develop document incl. masks,
//   generative layers and crop, selection mask) and the current position, so Undo and Redo behave
//   after a restart exactly as before it. Bounded to the rows the History keeps (SEL_HISTORY_MAX + 1)
//   and HIST_PICTURE_CHARS per picture (the oldest rows go first, then the redo tail).
// - Safe: a damaged, foreign, oversized or stale History (its current row is not the kept develop
//   state) is ignored and replaced; the picture opens with its kept develop state.
// - Generative layer pixels stay out: a layer is its edit id (content id) and variant; masks of AI
//   kinds are their segmentation sha. Selection masks are deflated once and shared by the rows.
// - One write per picture SAVE_MS after the last change (at once on a picture or scope change,
//   unmount or page hide), never one per slider step; a failed write waits in the plugin storage
//   outbox and is sent again (image-edits-client.js).
// - Migration: the first open after the update uploads this computer's old localStorage edits into
//   the current scope where the backend keeps none for that picture; nothing is deleted locally.
import { storageGet, storageSet } from "../../shared/api/storage.js";
import { useEffect, useRef } from "../../shared/util/react.js";
import { DEVELOP_GROUPS, developIsEmpty, developItems, developRead, developValues } from "../develop/develop-doc.js";
import { EDITS_READ_MAX, editsHeld, editsLoad, editsRead, editsSave, editsWrite } from "../edits/image-edits-client.js";
import { SEL_HISTORY_MAX, selB64, selDeflate, selInflate, selPack, selUnB64, selUnpack } from "./sel-history-max.js";

export const HIST_SCHEMA = 'studio.image-history/1'
// One picture's History budget (the backend keeps up to 512 KB per picture, develop values included).
export const HIST_PICTURE_CHARS = 250_000
const HIST_LABEL_MAX = 120
const SAVE_MS = 400
// The localStorage keys of the release before: read once by the migration, never deleted.
export const LEGACY_DEV_KEY = 'filmSuite.image.develop'
export const LEGACY_HIST_KEY = 'filmSuite.image.history.'
export const LEGACY_HIST_INDEX_KEY = 'filmSuite.image.historyIndex'
export const MIGRATED_KEY = 'filmSuite.image.editsMigrated'

// FNV-1a over the entry's content: a cut-off or edited entry no longer matches.
function histSum(text) { let h = 0x811c9dc5; for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0 } return h.toString(16).padStart(8, '0') }
const bodyOf = e => JSON.stringify([e.sha, e.w, e.h, e.at, e.devs, e.masks, e.rows])
// A develop document without the values that are at their default (developRead fills them in).
function devCompact(dev) {
  const out = {}
  for (const [k, v] of Object.entries(dev)) if (!DEVELOP_GROUPS.some(g => g.id === k)) out[k] = v
  for (const g of DEVELOP_GROUPS) {
    const vals = developValues(dev, g.id), moved = {}
    for (const c of developItems(g)) if (JSON.stringify(vals[c.id]) !== JSON.stringify(c.def)) moved[c.id] = vals[c.id]
    if (Object.keys(moved).length) out[g.id] = moved
  }
  return out
}
const devSame = (a, b) => JSON.stringify(developRead(a)) === JSON.stringify(developRead(b))
const zCache = new WeakMap()
async function maskZ(packed, n) { let z = zCache.get(packed); if (!z) { z = selB64(await selDeflate(selUnpack(packed, n))); zCache.set(packed, z) } return z }

/** The entry for `rows` (History rows) at `at`, devs and masks shared by identity. */
async function entryBuild(sha, d, rows, at) {
  const devs = [], devIx = new Map(), masks = [], maskIx = new Map()
  const out = []
  for (const row of rows) {
    let di = -1, mi = -1
    if (row.dev) { if (!devIx.has(row.dev)) { devIx.set(row.dev, devs.length); devs.push(devCompact(row.dev)) } di = devIx.get(row.dev) }
    if (row.packed) { if (!maskIx.has(row.packed)) { maskIx.set(row.packed, masks.length); masks.push(await maskZ(row.packed, d.w * d.h)) } mi = maskIx.get(row.packed) }
    out.push([String(row.label || '').slice(0, HIST_LABEL_MAX), row.kind === 'develop' ? 'd' : 's', di, mi])
  }
  const e = { schema: HIST_SCHEMA, sha, w: d.w, h: d.h, at, devs, masks, rows: out }
  e.sum = histSum(bodyOf(e))
  return e
}
/** The newest rows that fit the per-picture budget: oldest rows first, then the redo tail. */
export async function histFit(sha, d) {
  let rows = d.hist.slice(-(SEL_HISTORY_MAX + 1)), at = d.at - (d.hist.length - rows.length)
  for (;;) {
    const e = await entryBuild(sha, d, rows, at), chars = JSON.stringify(e).length
    if (chars <= HIST_PICTURE_CHARS) return { e, chars, dropped: d.hist.length - rows.length }
    if (at > 0) { rows = rows.slice(1); at -= 1 } else if (rows.length - 1 > at) rows = rows.slice(0, -1); else return null
  }
}
/** What is kept for `d`: { develop, history } (null where there is nothing to keep). */
export async function editsOf(sha, d) {
  const develop = d.dev && !developIsEmpty(d.dev) ? d.dev : null
  // Only the opened picture in the History: nothing to keep of it (its develop state is kept anyway).
  if (d.hist.length === 1) return { develop, history: null }
  const fit = await histFit(sha, d)
  return { develop, history: fit ? fit.e : null }
}
/** A kept History entry as doc rows, or null when it cannot be trusted (`develop`: the kept develop state). */
export async function histDecode(sha, w, h, e, develop) {
  if (!e || typeof e !== 'object') return null
  try {
    if (e.schema !== HIST_SCHEMA || e.sha !== sha || e.w !== w || e.h !== h) return null
    if (JSON.stringify(e).length > HIST_PICTURE_CHARS || !Array.isArray(e.rows) || !Array.isArray(e.devs) || !Array.isArray(e.masks)) return null
    if (!e.rows.length || e.rows.length > SEL_HISTORY_MAX + 1 || !Number.isInteger(e.at) || e.at < 0 || e.at >= e.rows.length || e.sum !== histSum(bodyOf(e))) return null
    const devs = e.devs.map(raw => developRead({ ...raw }))
    const packs = []
    for (const z of e.masks) { const m = await selInflate(selUnB64(String(z))); if (m.length !== w * h) return null; packs.push(selPack(m)) }
    const rows = []
    for (const r of e.rows) {
      if (!Array.isArray(r) || r.length !== 4 || typeof r[0] !== 'string' || !['d', 's'].includes(r[1]) || !Number.isInteger(r[2]) || !Number.isInteger(r[3]) || r[2] < -1 || r[2] >= devs.length || r[3] < -1 || r[3] >= packs.length) return null
      rows.push({ label: r[0].slice(0, HIST_LABEL_MAX), packed: r[3] < 0 ? null : packs[r[3]], dev: r[2] < 0 ? null : devs[r[2]], ...(r[1] === 'd' ? { kind: 'develop' } : {}) })
    }
    // Stale: the History does not end on the develop state kept for the picture.
    if (!devSame(rows[e.at].dev, develop)) return null
    return { rows, at: e.at }
  } catch { return null }
}

// ---- One-time migration of this computer's localStorage edits into the current scope ----
let migrating = null
/** Uploads old local edits where the scope keeps none, then marks it done: { uploaded, skipped, refused }, or null (retry later). */
export function editsMigrate(scope) {
  if (!scope) return Promise.resolve(null)
  const done = storageGet(MIGRATED_KEY, null)
  if (done && typeof done === 'object' && done.at) return Promise.resolve(done)
  if (!migrating) migrating = (async () => {
    const devAll = storageGet(LEGACY_DEV_KEY, null), ix = storageGet(LEGACY_HIST_INDEX_KEY, null)
    const devs = devAll && typeof devAll === 'object' && !Array.isArray(devAll) ? devAll : {}
    const hists = ix && typeof ix === 'object' && !Array.isArray(ix) ? ix : {}
    const shas = [...new Set([...Object.keys(devs), ...Object.keys(hists)])].filter(s => /^[0-9a-f]{64}$/.test(s)).sort()
    const out = { at: Date.now(), scope, uploaded: [], skipped: [], refused: [] }
    for (let i = 0; i < shas.length; i += EDITS_READ_MAX) {
      const chunk = shas.slice(i, i + EDITS_READ_MAX)
      const got = await editsRead(scope, chunk)
      if (!got.ok) return null
      for (const sha of chunk) {
        // Never overwrite: a picture the scope already keeps edits for stays as it is.
        if (!got.missing.includes(sha)) { out.skipped.push(sha); continue }
        const dev = devs[sha] && typeof devs[sha] === 'object' && devs[sha].dev && typeof devs[sha].dev === 'object' ? devs[sha].dev : null
        const raw = storageGet(LEGACY_HIST_KEY + sha, null), hist = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null
        if (!dev && !hist) continue
        let r = await editsWrite(scope, sha, 0, { develop: dev, history: hist })
        // An old History the backend refuses (damaged): keep at least the develop values.
        if (!r.ok && !r.conflict && hist && dev) r = await editsWrite(scope, sha, 0, { develop: dev, history: null })
        if (r.ok) out.uploaded.push(sha)
        else if (r.conflict) out.skipped.push(sha)
        else if (['invalid_image_edits', 'image_edits_too_large', 'image_edits_full'].includes(r.code)) out.refused.push(sha)
        else return null
      }
    }
    storageSet(MIGRATED_KEY, out)
    return out
  })().finally(() => { migrating = null })
  return migrating
}

/**
 * Keeps the edits of the open picture: restores them once per picture and scope while the document is
 * fresh, then writes them SAVE_MS after the last change (at once on a picture or scope change,
 * unmount or page hide). `d.histState`: 'loading' until the restore is decided, then 'ready';
 * `d.keptVer`: the document version the backend holds.
 */
// Lane w21-rel (IMG-210): per scope, the picture open in Edit and its pending write, so the Image bridge can
// write it now and tell Hermes where the edits are (editsSettle) instead of claiming more than happened.
const PENDING = new Map()
/** Write the open picture's pending edits of `scope` now and answer where they are: { sha, saved:
 * 'saved'|'kept'|'conflict'|'unsaved' } (editsHeld), or null when no picture of that scope is open in Edit. */
export async function editsSettle(scope) {
  const p = scope ? PENDING.get(scope) : null
  if (!p) return null
  if (p.s.flush && p.s.key === scope + '|' + p.sha) await p.s.flush()
  else if (p.s.writing) await p.s.writing
  const saved = editsHeld(scope, p.sha)
  return saved ? { sha: p.sha, saved } : null
}

export function useImageEditsKeep(d, sha, scope, bump) {
  const ref = useRef({ timer: 0, flush: null })
  // The one-time migration runs on the first open of Image after the update (not only when a picture opens).
  useEffect(() => { if (scope) void editsMigrate(scope) }, [scope])
  useEffect(() => {
    if (!d || !sha || !scope || d.keptFor === scope + '|' + sha) return
    const s = ref.current
    if (s.flush && s.d === d) s.flush()
    // The same picture in another scope (a project switch): it opens with that scope's edits.
    if (d.keptFor && d.keptFor.endsWith('|' + sha)) { d.hist = [{ label: 'Open picture', packed: null, dev: null }]; d.at = 0; d.dev = null; d.mask = null; d.ver += 1 }
    d.keptFor = scope + '|' + sha; d.histState = 'loading'; d.keptVer = -1
    const key = d.keptFor, ver = d.ver
    // Fresh: nothing done yet (an Outpaint version opens with the carried develop state instead).
    const fresh = d.hist.length === 1 && d.at === 0 && !d.mask && !d.dev
    void (async () => {
      await editsMigrate(scope)
      const got = fresh ? await editsLoad(scope, sha) : null
      if (d.keptFor !== key) return
      let restored = false, replace = false
      if (got && d.hist.length === 1 && !d.mask && d.ver === ver) {
        const develop = got.develop ? developRead(got.develop) : null
        const hist = got.history ? await histDecode(sha, d.w, d.h, got.history, got.develop) : null
        if (d.keptFor === key && d.hist.length === 1 && !d.mask && d.ver === ver) {
          if (hist) { d.hist = hist.rows; d.at = hist.at; d.dev = hist.rows[hist.at].dev || null; d.mask = selUnpack(hist.rows[hist.at].packed, d.w * d.h); restored = true }
          else if (develop && !developIsEmpty(develop)) { d.dev = develop; d.hist[0].dev = develop; restored = true }
          if (restored) d.ver += 1
          // A History that cannot be trusted is replaced by the one the picture has now.
          // (A draft of this computer is sent again by the client when the backend has not moved on.)
          replace = Boolean(got.history && !hist)
          if (!replace) d.keptVer = d.ver
        }
      }
      d.histState = 'ready'
      if (bump) bump()
    })()
  }, [sha, scope, d ? d.key : ''])
  useEffect(() => {
    const s = ref.current
    if (!d || !sha || !scope || d.keptFor !== scope + '|' + sha || d.histState !== 'ready' || d.keptVer === d.ver) return
    if (s.flush) { clearTimeout(s.timer); if (s.key !== d.keptFor || s.d !== d) s.flush() }
    const ver = d.ver, key = d.keptFor
    s.key = key; s.d = d
    PENDING.set(scope, { sha, s })
    // A version counts as handled once the project or this computer holds it, or another writer's newer edits
    // stopped it (a conflict is never overwritten silently: the draft waits for the next change). Lane w21-rel
    // (IMG-210): a write that neither the backend nor this computer kept ('unsaved') leaves the version dirty;
    // it is written again on the next change, a picture or scope change, unmount or page hide, never by itself.
    const arm = () => () => {
      s.flush = null; clearTimeout(s.timer)
      const run = editsOf(sha, d).then(item => editsSave(scope, sha, item)).then(() => {
        if (d.ver !== ver || d.keptFor !== key) return
        if (editsHeld(scope, sha) === 'unsaved') { if (!s.flush) s.flush = arm() } else d.keptVer = ver
      })
      s.writing = run.finally(() => { if (s.writing === run) s.writing = null })
      return run
    }
    s.flush = arm()
    s.timer = setTimeout(() => s.flush && s.flush(), SAVE_MS)
  })
  useEffect(() => {
    const s = ref.current, hide = () => { if (s.flush) s.flush() }
    if (typeof window !== 'undefined') window.addEventListener('pagehide', hide)
    return () => { if (typeof window !== 'undefined') window.removeEventListener('pagehide', hide); hide() }
  }, [])
}
