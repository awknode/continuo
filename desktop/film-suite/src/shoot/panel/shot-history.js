// Video page History (lane w4-video, board E12): the settings changes of the shot, kept per project
// (the plugin store, key filmSuite.shoot.history, one list per owner scope), so they survive a
// reload and a new session. A change is the difference between two settled snapshots of the shot's
// settings (model, the catalog controls without prompt and media, the H3 extras: sections, LoRAs,
// count, camera); Undo puts the "before" values back through the same setters the controls use.
import { catalogControlLabel, catalogControls, isCatalogMediaKind } from "../../catalog/targets/derive-provider-target.js";
import { filmSuiteJobsQuery } from "../../page/jobs/film-suite-path.js";
import { storageGet, storageSet } from "../../shared/api/storage.js";
import { useEffect, useRef, useState } from "../../shared/util/react.js";
import { rest } from "../../shared/api/runtime.js";
import { host, useQuery } from "@hermes/plugin-sdk";
import { h3xLabel } from "./shot-sections.js";
import { STORED_CHANGE_EVENT } from "../parts/use-shoot-persistence.js";

const SHOT_HISTORY_KEY = 'filmSuite.shoot.history'
const SHOT_HISTORY_MAX = 100
const SETTLE_MS = 900

const readAll = () => { const all = storageGet(SHOT_HISTORY_KEY, {}); return all && typeof all === 'object' && !Array.isArray(all) ? all : {} }

/** The shot's settings now: { target, values, h3x }. */
function shotSnapshot(wb) {
  const target = wb.selectedTarget
  const values = {}
  for (const control of catalogControls(target)) {
    if (control.id === 'prompt' || control.kind === 'keyframes' || isCatalogMediaKind(control.kind)) continue
    values[control.id] = wb.catalogValue(control.id)
  }
  const h3x = wb.h3x && typeof wb.h3x === 'object' ? wb.h3x : {}
  return { provider: wb.selectedProviderId || '', target: wb.selectedTargetId || '', targetLabel: (target && (target.display_label || target.label)) || '', mode: wb.mode || '', values,
    h3x: { values: { ...(h3x.values || {}) }, camera: h3x.camera || '', count: Number(h3x.count) || 1, finish: { ...(h3x.finish || {}) } } }
}

const show = value => (value === undefined || value === null || value === '' ? 'default' : typeof value === 'object' ? JSON.stringify(value) : String(value))

/** What changed between two snapshots, in the page's words ('' = nothing). */
function describeChange(before, after, target) {
  if (before.target !== after.target || before.provider !== after.provider) return { what: `Model · ${after.targetLabel || after.target}`, detail: `Model ${before.targetLabel || before.target} → ${after.targetLabel || after.target}` }
  const parts = []
  for (const id of Object.keys({ ...before.values, ...after.values })) {
    if (show(before.values[id]) === show(after.values[id])) continue
    const control = catalogControls(target).find(item => item.id === id)
    parts.push(`${control ? catalogControlLabel(target, control) : id} ${show(before.values[id])} → ${show(after.values[id])}`)
  }
  const bx = before.h3x, ax = after.h3x
  for (const id of Object.keys({ ...bx.values, ...ax.values })) if (show(bx.values[id]) !== show(ax.values[id])) parts.push(`${id === 'loras' ? 'LoRAs' : h3xLabel({ id, label: id.replace(/_/g, ' ') })} ${id === 'loras' ? `${(bx.values[id] || []).length} → ${(ax.values[id] || []).length}` : `${show(bx.values[id])} → ${show(ax.values[id])}`}`)
  if (bx.camera !== ax.camera) parts.push(`Camera ${bx.camera || 'none'} → ${ax.camera || 'none'}`)
  if (bx.count !== ax.count) parts.push(`Generate × ${bx.count} → × ${ax.count}`)
  if (show(bx.finish) !== show(ax.finish)) parts.push('Finishing changed')
  if (before.mode !== after.mode) parts.push(`Mode ${before.mode} → ${after.mode}`)
  if (!parts.length) return null
  return { what: parts.length === 1 ? parts[0] : `${parts[0]} · +${parts.length - 1}`, detail: parts.join(' · ') }
}

const OWN_KEY = 'filmSuite.shoot.historyOwn'
const OWN_MAX = 2000
const readOwn = () => { const all = storageGet(OWN_KEY, {}); return all && typeof all === 'object' && !Array.isArray(all) ? all : {} }

/** Takes this page sent that it does not list itself (the other takes of a Generate × N batch). */
function rememberOwnTakes(ownerScope, ids) {
  const list = (Array.isArray(ids) ? ids : []).filter(id => typeof id === 'string' && id)
  if (!list.length) return
  const all = readOwn()
  const rec = all[ownerScope] && typeof all[ownerScope] === 'object' ? all[ownerScope] : { since: Date.now(), ids: [] }
  all[ownerScope] = { since: Number(rec.since) || Date.now(), ids: [...new Set([...list, ...(rec.ids || [])])].slice(0, OWN_MAX) }
  storageSet(OWN_KEY, all)
}

/** History rows of settings changes for this scope, recorded as the artist changes them, with undo.
 *  `own` / `since`: the takes that are NOT Hermes'. The job ledger says who sent each take (/jobs/list
 *  `by`, noted on the submit path: an agent tool call = hermes); every ledger take it does not mark
 *  hermes is the artist's, so History no longer guesses from what this page remembers sending. */
function useShotHistory(wb, ownerScope) {
  const [rows, setRows] = useState(() => (readAll()[ownerScope] || []))
  const [ownRec, setOwnRec] = useState(() => readOwn()[ownerScope] || null)
  useEffect(() => { setRows(readAll()[ownerScope] || []); setOwnRec(readOwn()[ownerScope] || null); base.current = null }, [ownerScope])
  const jobIds = (wb.jobs || []).map(job => job && job.id).filter(Boolean)
  const jobKey = jobIds.join('|')
  useEffect(() => {
    const all = readOwn()
    const rec = all[ownerScope] && typeof all[ownerScope] === 'object' ? all[ownerScope] : { since: Date.now(), ids: [] }
    const known = new Set(rec.ids || [])
    const fresh = jobIds.filter(id => !known.has(id))
    if (all[ownerScope] && !fresh.length) return
    const next = { since: Number(rec.since) || Date.now(), ids: [...fresh, ...(rec.ids || [])].slice(0, OWN_MAX) }
    all[ownerScope] = next; storageSet(OWN_KEY, all); setOwnRec(next)
  }, [jobKey, ownerScope])
  const base = useRef(null)
  const skip = useRef(false)
  const snap = shotSnapshot(wb)
  const key = JSON.stringify(snap)
  const save = next => { setRows(next); const all = readAll(); all[ownerScope] = next.slice(0, SHOT_HISTORY_MAX); storageSet(SHOT_HISTORY_KEY, all) }
  useEffect(() => {
    if (!wb.selectedTarget) return undefined
    const timer = setTimeout(() => {
      const now = JSON.parse(key)
      if (!base.current || skip.current) { base.current = now; skip.current = false; return }
      const change = describeChange(base.current, now, wb.selectedTarget)
      if (change) save([{ id: 'set_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), who: 'you', kind: 'settings', at: Date.now(), ...change, before: base.current, after: now, undone: false }, ...(readAll()[ownerScope] || [])])
      base.current = now
    }, SETTLE_MS)
    return () => clearTimeout(timer)
  }, [key, ownerScope])
  const undo = change => {
    if (!change || change.undone || !change.before) return
    // Lane p13b-vid item 2: a stored change the page took over (Hermes' write, another window) is undone field by field
    // through the same setters the merge used; the next autosave writes it as the artist's change.
    if (change.restore && typeof change.restore === 'object') {
      for (const [key, value] of Object.entries(change.restore)) { const setter = wb['set' + key[0].toUpperCase() + key.slice(1)]; if (typeof setter === 'function') setter(value) }
      save((readAll()[ownerScope] || []).map(row => (row.id === change.id ? { ...row, undone: true } : row)))
      return
    }
    const b = change.before
    skip.current = true
    const restore = () => {
      for (const [id, value] of Object.entries(b.values || {})) wb.setCatalogValue(id, value)
      if (wb.setH3x && b.h3x) wb.setH3x({ values: { ...(b.h3x.values || {}) }, camera: b.h3x.camera || '', count: b.h3x.count || 1, finish: { ...(b.h3x.finish || {}) } })
    }
    if (b.target !== wb.selectedTargetId || b.provider !== wb.selectedProviderId) { wb.selectTarget(b.provider, b.target); setTimeout(restore, 0) } else restore()
    save((readAll()[ownerScope] || []).map(row => (row.id === change.id ? { ...row, undone: true } : row)))
  }
  // shoot.changed (lane w5-backend item 2): Hermes wrote this project's Shoot settings
  // (continuo_project_state_write). The row names what changed against the last state read here.
  const projectId = ownerScope && ownerScope.startsWith('film_owner:prj_') ? ownerScope.slice('film_owner:'.length) : ''
  const lastState = useRef(null)
  const wbRef = useRef(wb)
  wbRef.current = wb
  const readRev = useRef(0)
  const readState = async () => {
    if (!projectId || !rest) return null
    try { const out = await rest('/projects/state', { method: 'POST', body: { project_ref: { project_id: projectId } }, timeoutMs: 15_000 }); if (out && Number.isInteger(out.revision)) readRev.current = out.revision; return out && out.state && typeof out.state === 'object' ? out.state : null } catch { return null }
  }
  const label = k => k.replace(/^[a-z]+\d+(?=[A-Z])/, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, c => c.toUpperCase())
  // VID-119: the held queue is "Needs your OK" on the page (film-suite-shoot-view.js); never the internal word.
  const KEY_WORDS = { h3Prompt: 'Prompt', prompt: 'Prompt', selectedTargetId: 'Model', selectedProviderId: 'Model', heldQueue: 'Needs your OK' }
  const words = keys => [...new Set(keys.map(k => KEY_WORDS[k] || label(k)))]
  // Lane p13b-vid item 2 (VID-062): a stored revision the page took over without shoot.changed (Hermes' tool in its own
  // process writes the file; only the gateway process announces it) is one History row with Undo of the replaced fields.
  // The backend does not store who wrote a revision, so the row says Elsewhere until shoot.changed by hermes for the
  // same revision names Hermes (then that row is upgraded, never a second row).
  useEffect(() => {
    if (!projectId || typeof window === 'undefined') return undefined
    const onStored = event => {
      const d = event && event.detail
      if (!d || d.projectId !== projectId || !Array.isArray(d.keys) || !d.keys.length) return
      const rows = readAll()[ownerScope] || []
      if (rows.some(row => row && row.revision === d.revision)) return
      const restore = {}
      for (const key of d.keys) restore[key] = d.before ? d.before[key] : undefined
      const named = words(d.keys)
      save([{ id: 'set_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), who: 'elsewhere', kind: 'settings', at: Date.now(), what: `Settings · ${named.slice(0, 3).join(', ')}${named.length > 3 ? ` · +${named.length - 3}` : ''}`, detail: named.join(' · '), before: wbRef.current ? shotSnapshot(wbRef.current) : {}, restore, revision: d.revision, undone: false, remote: true }, ...rows])
    }
    window.addEventListener(STORED_CHANGE_EVENT, onStored)
    return () => window.removeEventListener(STORED_CHANGE_EVENT, onStored)
  }, [projectId, ownerScope])
  useEffect(() => {
    lastState.current = null
    let live = true
    void readState().then(state => { if (live && state) lastState.current = state })
    if (!projectId || !host || typeof host.onEvent !== 'function') return () => { live = false }
    let dispose = null
    try {
      dispose = host.onEvent('plugin.film-suite.shoot.changed', async event => {
        const payload = event && event.payload && typeof event.payload === 'object' ? event.payload : {}
        const before = lastState.current
        const after = await readState()
        if (!live) return
        if (after) lastState.current = after
        if (payload.project_id !== projectId || payload.by !== 'hermes') return
        // Item 2: the page already took this revision over (its row says Elsewhere): that row is Hermes' change.
        const rev = readRev.current
        const known = (readAll()[ownerScope] || []).find(row => row && row.remote && rev && row.revision === rev)
        if (known) { save((readAll()[ownerScope] || []).map(row => (row.id === known.id ? { ...row, who: 'hermes' } : row))); return }
        // No earlier read (before is null): nothing to compare, so the row names no fields instead of every stored key.
        const keys = after && before ? Object.keys({ ...before, ...after }).filter(k => show(before[k]) !== show(after[k])) : []
        const named = words(keys)
        const what = named.length ? `Settings · ${named.slice(0, 3).join(', ')}${named.length > 3 ? ` · +${named.length - 3}` : ''}` : 'Settings changed'
        save([{ id: 'set_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), who: 'hermes', kind: 'settings', at: Date.now(), what, detail: named.length ? named.join(' · ') : what, before: wbRef.current ? shotSnapshot(wbRef.current) : null, revision: rev || undefined, undone: false, remote: true }, ...(readAll()[ownerScope] || [])])
      })
    } catch { dispose = null }
    return () => { live = false; if (typeof dispose === 'function') { try { dispose() } catch { /* gone */ } } }
  }, [projectId, ownerScope])
  const stored = readOwn()[ownerScope] || ownRec
  // The page's Jobs list from the shared cache (no second poll), with each take's author.
  const listed = useQuery({ ...filmSuiteJobsQuery(ownerScope), enabled: false })
  const ledger = listed.data && Array.isArray(listed.data.jobs) ? listed.data.jobs : []
  const hermes = new Set(ledger.filter(job => job && job.by === 'hermes').map(job => job.jobId))
  const own = new Set([...((stored && stored.ids) || []), ...ledger.filter(job => job && job.by !== 'hermes').map(job => job.jobId)].filter(id => !hermes.has(id)))
  return { changes: rows, undo, own, since: 1 }
}

export { SHOT_HISTORY_KEY, describeChange, rememberOwnTakes, shotSnapshot, useShotHistory };
