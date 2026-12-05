// Autosave through the script verbs and Hermes as co-writer.
//
// No Save button: a change is written ~1.2 s after the last keystroke, scene by scene, with
// continuo_script_scene_write {scene, text, expected_revision, by: 'artist'} (the per-scene
// revision this editor last read or wrote that scene at; a new scene goes through
// scene_add after its predecessor). A scene removed in the editor is omitted, never deleted
// (it keeps its place and number; undo brings it back and the next save restores it).
//
// 409 scene_conflict: the local text stays, the scene is not written again on its own, and
// one quiet line says so. Nothing is overwritten.
//
// Hermes: refresh() reads the script; a scene changed by someone else (by: hermes) is merged
// as exactly one undo group (isolateHistory) - but never while the caret is in that scene:
// it waits and lands when the caret leaves. If the writer changed that scene too (unsaved or
// since the base), nothing lands: the conflict line offers "Use Hermes'" / "Keep mine".
import { Transaction } from '@codemirror/state'
import { isolateHistory } from '@codemirror/commands'
import { scenesOf, sceneFountain, sceneShots, linesOf, setMetas, loadMetas, meta, metaField } from './model.js'
import { read } from './fountain.js'
import { skipContd } from './complete.js'

export const SAVE_DELAY = 1200
export const LINES = {
  saving: 'Saving…',
  saved: '',
  offline: 'Not saved · kept here',
  conflict: 'Changed elsewhere · yours kept here',
  hermes: 'Hermes changed this scene · yours kept here'
}

// SCR-079 (w22-safe): flush() answers 'saved' | 'dirty' | 'blocked'; the text a save did not store is
// kept as a recovery draft per project (localStorage, written before a destructive step: a reload that
// is refused, the editor's end on a project switch) and laid back over the stored script when the
// editor opens that project again. A draft scene changed elsewhere meanwhile meets the 409 path
// (held, Use theirs / Keep mine); the draft goes once a flush saved everything.
export const DRAFT_PREFIX = 'film-suite:script-draft:'
const draftStore = () => { try { return window.localStorage } catch { return null } }

const codeOf = error => {
  const m = String((error && error.message) || '').match(/"code"\s*:\s*"([a-z_]{1,64})"/)
  return (error && error.body && error.body.error && error.body.error.code) || (m ? m[1] : '')
}
const bodyOf = error => {
  if (error && error.body) return error.body
  const m = /^\d{3}: ([\s\S]*)$/.exec(String((error && error.message) || ''))
  try { return m ? JSON.parse(m[1]) : null } catch { return null }
}

export function createSync({ rest, projectRef, sceneIds = null, onStatus = () => {} }) {
  let view = null
  let docRevision = 0
  const base = new Map() // sid -> {revision (document revision we last synced it at), text, omitted}
  const blocked = new Map() // sid -> {kind: 'conflict' | 'hermes', current}
  const pending = new Map() // sid -> scene state from Hermes waiting for the caret to leave
  let timer = null, saving = null, running = null, again = false, status = 'saved', destroyed = false, failedLast = null
  // Drafts only for the whole script of a project (a scene-only editor shows a part).
  const draftKey = !sceneIds && projectRef && typeof projectRef.project_id === 'string' ? DRAFT_PREFIX + projectRef.project_id : null

  const setStatus = (next, detail = null) => {
    status = next
    onStatus({ state: next, text: LINES[next] ?? '', detail })
  }
  const call = (url, body) => rest(url, { method: 'POST', body: { project_ref: projectRef, ...body }, timeoutMs: 20000 })

  /** The script as {order: [sid], scenes: {sid: scene}} (only `sceneIds` when given). */
  async function readScript() {
    const out = await call('/projects/script/read', { view: 'structured' })
    if (!out || out.error) throw Object.assign(new Error('read failed'), { body: out })
    docRevision = Math.max(docRevision, out.revision || 0)
    const order = (out.state.order || []).filter(item => typeof item === 'string')
    const ids = sceneIds ? order.filter(id => sceneIds.includes(id)).concat(sceneIds.filter(id => !order.includes(id) && out.state.scenes[id])) : order
    return { revision: out.revision, ids, scenes: out.state.scenes, derived: out.derived }
  }

  function documentOf(script, draft = null) {
    const lines = [], metas = []
    // A recovery draft: its text over the stored scene (the base stays the stored text, so it is
    // unsaved), its new scenes after their predecessor. Changed since the draft: the write is based
    // on the draft's revision and meets the conflict path.
    const over = new Map(), added = new Map()
    if (draft) {
      for (const d of draft.scenes) {
        if (d.scene && script.scenes[d.scene] && !script.scenes[d.scene].omitted) { if (script.scenes[d.scene].text !== d.text) over.set(d.scene, d) }
        else if (!d.scene) { const at = d.after && script.ids.includes(d.after) ? d.after : ''; added.set(at, [...(added.get(at) || []), d.text]) }
      }
    }
    const put = (text, sid, shots) => { const part = linesOf(read(text), sid, shots); lines.push(...part.lines); metas.push(...part.metas) }
    for (const text of added.get('') || []) put(text, null, null)
    for (const sid of script.ids) {
      const scene = script.scenes[sid]
      if (!scene || scene.omitted) continue
      const d = over.get(sid)
      put(d ? d.text : scene.text, sid, d ? null : scene.shots)
      base.set(sid, { revision: d && scene.revision > d.base_revision ? d.base_revision : script.revision, text: scene.text, omitted: false, shots: Array.isArray(scene.shots) ? scene.shots : null })
      for (const text of added.get(sid) || []) put(text, null, null)
    }
    if (!lines.length) { lines.push(''); metas.push(meta('heading')) }
    return { text: lines.join('\n'), metas }
  }

  async function load(target) {
    view = target
    const script = await readScript()
    // A (re)load takes the stored script as it is: what this editor knew before is gone.
    base.clear(); pending.clear(); blocked.clear(); failedLast = null
    const draft = readDraft(script)
    const { text, metas } = documentOf(script, draft)
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: text },
      effects: loadMetas.of(metas), selection: { anchor: 0 },
      annotations: [Transaction.addToHistory.of(false), skipContd.of(true)]
    })
    setStatus('saved')
    if (draft && unsaved().length) schedule()
    return script
  }

  /** The scenes on the page that the store does not hold as they are: [{scene, after, text, base_revision}]. */
  function unsaved() {
    if (!view) return []
    const out = []
    let previous = null
    for (const scene of scenesOf(view.state)) {
      const text = sceneFountain(scene)
      const known = scene.sid ? base.get(scene.sid) : null
      if (scene.sid ? (!known || known.omitted || known.text !== text) && text.trim() : text.trim()) out.push({ scene: scene.sid || null, after: previous, text, base_revision: known ? known.revision : docRevision })
      if (scene.sid) previous = scene.sid
    }
    return out
  }
  /** 'saved' only when every scene on the page is stored as it is and nothing is held. */
  function outcome() {
    if (blocked.size) return 'blocked'
    return failedLast || unsaved().length ? 'dirty' : 'saved'
  }
  function readDraft(script) {
    const store = draftStore()
    if (!draftKey || !store) return null
    let draft = null
    try { draft = JSON.parse(store.getItem(draftKey) || 'null') } catch { return null }
    if (!draft || !Array.isArray(draft.scenes)) return null
    // A draft of another script (none of its scenes exist here) is not this script's text.
    if (!(draft.known || []).some(sid => script.scenes[sid])) return null
    return draft
  }
  /** Keep what is not stored as this project's recovery draft (or drop the draft when all is stored). */
  function keepDraft() {
    const store = draftStore()
    if (!draftKey || !store || !view) return
    const scenes = unsaved()
    try {
      if (!scenes.length && !blocked.size) store.removeItem(draftKey)
      else if (scenes.length) store.setItem(draftKey, JSON.stringify({ at: Date.now(), known: [...base.keys()], scenes }))
    } catch { /* storage full or blocked: the page still holds the text */ }
  }

  function schedule() {
    if (destroyed) return
    clearTimeout(timer)
    if (status !== 'conflict' && status !== 'hermes') setStatus('saving')
    timer = setTimeout(() => { void flush() }, SAVE_DELAY)
  }

  /** Write every changed scene now (also called on blur / before unmount). by = 'hermes' only for a text change Hermes
   *  made through the page bridge (w15-scr, SCR-072: Hermes' page action is Hermes' revision, the hand stays the artist's). */
  async function flush(by = 'artist') {
    clearTimeout(timer)
    if (!view) return 'saved'
    if (saving) {
      // Joined: the answer is the outcome after the running save and the one queued behind it.
      if (by === 'artist') { again = true; return running }
      await saving.catch(() => null)
      return flush(by)
    }
    running = save(by)
    return running
  }
  async function save(by) {
    saving = (async () => {
      let failed = null
      const scenes = scenesOf(view.state)
      const seen = new Set()
      let previous = null
      for (const scene of scenes) {
        const text = sceneFountain(scene)
        if (scene.sid) {
          seen.add(scene.sid)
          const known = base.get(scene.sid)
          if (blocked.has(scene.sid)) { previous = scene.sid; continue }
          const shots = sceneShots(scene)
          // Same text: nothing to write (the backend keeps the shot ids of unchanged text).
          if (known && known.text === text && !known.omitted) { previous = scene.sid; continue }
          if (!text.trim()) { previous = scene.sid; continue }
          try {
            // shots only when the scene has Shot lines (a scene without them writes as before).
            const body = { scene: scene.sid, text, ...(shots.length ? { shots } : {}), expected_revision: known ? known.revision : docRevision, by }
            if (known && known.omitted) await call('/projects/script/scene/omit', { scene: scene.sid, omitted: false, expected_revision: known.revision, by }).then(out => took(scene.sid, out, known.text))
            const out = await call('/projects/script/scene/write', body)
            if (out && out.error) throw Object.assign(new Error(out.error.code || 'error'), { body: out })
            took(scene.sid, out, text)
            adoptShots(scene.sid, out)
          } catch (error) { failed = onWriteError(scene.sid, error, text) || failed }
        } else if (text.trim()) {
          try {
            const out = await call('/projects/script/scene/add', { text, ...(sceneShots(scene).length ? { shots: sceneShots(scene) } : {}), expected_revision: docRevision, by, ...(previous ? { at: { after: previous } } : {}), ...(sceneIds && !previous ? { at: { index: 0 } } : {}) })
            if (!out || out.error || !out.scene) throw Object.assign(new Error('add failed'), { body: out })
            took(out.scene, out, text)
            if (sceneIds) sceneIds.push(out.scene)
            const line = view.state.doc.line(scene.from)
            const m = view.state.field(metaField)[scene.from - 1]
            view.dispatch({ effects: setMetas.of({ pos: line.from, metas: [{ ...m, s: out.scene }] }), annotations: [Transaction.addToHistory.of(false), skipContd.of(true)] })
            adoptShots(out.scene, out)
            seen.add(out.scene)
            previous = out.scene
            continue
          } catch (error) { failed = 'offline' }
        }
        if (scene.sid) previous = scene.sid
      }
      for (const [sid, known] of base) {
        if (seen.has(sid) || known.omitted || blocked.has(sid)) continue
        try {
          const out = await call('/projects/script/scene/omit', { scene: sid, omitted: true, expected_revision: known.revision, by })
          if (out && out.error) throw Object.assign(new Error('omit failed'), { body: out })
          base.set(sid, { ...known, revision: out.revision, omitted: true })
          docRevision = Math.max(docRevision, out.revision)
        } catch (error) { failed = onWriteError(sid, error, known.text) || failed }
      }
      failedLast = failed
      if (blocked.size) setStatus([...blocked.values()].some(b => b.kind === 'hermes') ? 'hermes' : 'conflict', [...blocked.keys()])
      else setStatus(failed || 'saved')
    })()
    try { await saving } finally {
      saving = null
    }
    if (again) { again = false; return flush() }
    const result = outcome()
    keepDraft()
    return result
  }

  function took(sid, out, text) {
    if (!out || typeof out.revision !== 'number') return
    docRevision = Math.max(docRevision, out.revision)
    base.set(sid, { revision: out.revision, text: out.scene_state ? out.scene_state.text : text, omitted: out.scene_state ? out.scene_state.omitted : false, shots: out.scene_state && Array.isArray(out.scene_state.shots) ? out.scene_state.shots : null })
  }

  // The ids the backend gave the scene's Shot lines (new shots get theirs here): onto the line
  // metas, outside the undo history, so the next write and every undo carry them.
  function adoptShots(sid, out) {
    const ids = out && out.scene_state && Array.isArray(out.scene_state.shots) ? out.scene_state.shots : null
    const scene = ids && scenesOf(view.state).find(s => s.sid === sid)
    if (!scene) return
    const shotEls = scene.elements.filter(e => e.type === 'shot' && e.text.trim())
    if (shotEls.length !== ids.length || shotEls.every((e, k) => e.shot === ids[k])) return
    const metas = view.state.field(metaField)
    const effects = shotEls.map((e, k) => setMetas.of({ pos: view.state.doc.line(e.lines[0]).from, metas: [{ ...metas[e.lines[0] - 1], h: ids[k] }] }))
    view.dispatch({ effects, annotations: [Transaction.addToHistory.of(false), skipContd.of(true)] })
  }

  function onWriteError(sid, error, text) {
    const code = codeOf(error)
    if (code === 'scene_conflict') {
      const body = bodyOf(error)
      const current = body && body.error && body.error.details ? body.error.details.current : null
      blocked.set(sid, { kind: current && current.by === 'hermes' ? 'hermes' : 'conflict', current, mine: text })
      return null
    }
    return 'offline'
  }

  // --- Hermes as co-writer -------------------------------------------------------------

  const caretScene = () => {
    const n = view.state.doc.lineAt(view.state.selection.main.head).number
    return scenesOf(view.state).find(s => n >= s.from && n <= s.to) || null
  }

  /** Replace one scene's lines with `text`, as one undo group of its own. */
  function replaceScene(sid, text, author, shots = null) {
    const scene = scenesOf(view.state).find(s => s.sid === sid)
    if (!scene) return false
    const doc = view.state.doc
    const from = doc.line(scene.from).from
    const to = doc.line(scene.to).to
    const part = linesOf(read(text), sid, shots)
    view.dispatch({
      changes: { from, to, insert: part.lines.join('\n') },
      effects: setMetas.of({ pos: from, metas: part.metas }),
      annotations: [isolateHistory.of('full'), Transaction.userEvent.of(author === 'hermes' ? 'hermes' : 'input.replace'), skipContd.of(true)]
    })
    return true
  }

  /** Read the script again and take in what others (Hermes) wrote. */
  async function refresh() {
    if (!view) return
    await flush()
    const script = await readScript()
    for (const sid of script.ids) {
      const scene = script.scenes[sid]
      const known = base.get(sid)
      if (!scene || !known || scene.revision <= known.revision) continue
      if (scene.text === known.text && scene.omitted === known.omitted) { base.set(sid, { ...known, revision: script.revision }); continue }
      pending.set(sid, { ...scene, docRevision: script.revision })
    }
    land()
  }

  /** Land waiting Hermes changes. P3S-10: also in the scene the caret is in, when it holds nothing unsaved (its text
   *  is the last synced one): the caret keeps its line and column there. An unsaved edit is never overwritten: the
   *  scene is held (both kept, the conflict line offers the choice), as the 409 path does. */
  function land() {
    if (!view || !pending.size) return
    const here = view.hasFocus ? caretScene() : null
    for (const [sid, scene] of [...pending]) {
      const local = scenesOf(view.state).find(s => s.sid === sid)
      const known = base.get(sid)
      const mine = local ? sceneFountain(local) : null
      pending.delete(sid)
      if (mine !== null && known && mine !== known.text) {
        blocked.set(sid, { kind: scene.by === 'hermes' ? 'hermes' : 'conflict', current: scene, mine })
        continue
      }
      if (scene.omitted) { base.set(sid, { revision: scene.docRevision, text: scene.text, omitted: true }); continue }
      const caret = here && here.sid === sid ? (() => { const head = view.state.selection.main.head, line = view.state.doc.lineAt(head); return { row: line.number - here.from, col: head - line.from } })() : null
      replaceScene(sid, scene.text, scene.by, scene.shots)
      if (caret) {
        const now = scenesOf(view.state).find(s => s.sid === sid)
        if (now) {
          const line = view.state.doc.line(Math.min(now.to, now.from + caret.row))
          view.dispatch({ selection: { anchor: line.from + Math.min(caret.col, line.length) }, annotations: Transaction.addToHistory.of(false) })
        }
      }
      base.set(sid, { revision: scene.docRevision, text: scene.text, omitted: false, shots: scene.shots || null })
    }
    if (blocked.size) setStatus([...blocked.values()].some(b => b.kind === 'hermes') ? 'hermes' : 'conflict', [...blocked.keys()])
  }

  /** Resolve a held scene: 'theirs' takes the stored text (one undo group), 'mine' writes ours over it. */
  async function resolve(sid, choice) {
    const held = blocked.get(sid)
    if (!held) return false
    blocked.delete(sid)
    const script = await readScript()
    const scene = script.scenes[sid]
    if (choice === 'theirs' && scene) {
      replaceScene(sid, scene.text, scene.by, scene.shots)
      base.set(sid, { revision: script.revision, text: scene.text, omitted: scene.omitted })
    } else if (scene) {
      base.set(sid, { revision: script.revision, text: scene.text, omitted: scene.omitted })
    }
    if (!blocked.size) setStatus('saved')
    await flush()
    return true
  }

  return {
    load, flush, refresh, resolve, land, schedule, outcome, keepDraft,
    get status() { return status },
    get revision() { return docRevision },
    held: () => [...blocked.entries()].map(([sid, b]) => ({ scene: sid, kind: b.kind })),
    waiting: () => [...pending.keys()],
    baseText: sid => (base.get(sid) || {}).text ?? null,
    destroy() { destroyed = true; clearTimeout(timer) }
  }
}
