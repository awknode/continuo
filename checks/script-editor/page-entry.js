// Test page for checks/script-editor.cjs: mounts only the editor module, with a fake of the
// script verbs that follows backend/film-suite/dashboard/script/ops.py (per-scene revision,
// 409 scene_conflict {current, proposed} thrown the way the SDK throws HTTP errors, by).
import { createScriptEditor } from '../../desktop/film-suite/src/script/editor/index.js'
import { undo, redo, undoDepth } from '@codemirror/commands'

const fake = window.fake = {
  revision: 0, scenes: {}, order: [], calls: [], fail: null, nextId: 1,
  seed(scenes) {
    fake.revision = 1; fake.scenes = {}; fake.order = []; fake.calls = []
    for (const text of scenes) { const id = 's-' + String(fake.nextId++).padStart(8, '0'); fake.scenes[id] = { text, synopsis: '', card: null, number: null, numbered: false, omitted: false, revision: 1, by: 'artist' }; fake.order.push(id) }
    return [...fake.order]
  },
  /** What Hermes does: continuo_script_scene_write with by: hermes on the current revision. */
  hermesWrite(id, text) { return fake.apply('/projects/script/scene/write', { scene: id, text, expected_revision: fake.revision, by: 'hermes' }) },
  conflict(id, by = 'artist') {
    const scene = fake.scenes[id]
    const error = new Error('409: ' + JSON.stringify({ error: { code: 'scene_conflict', message: 'changed', details: { scene: id, current: { id, ...scene }, proposed: {} } } }))
    error.statusCode = 409
    void by
    return error
  },
  apply(url, body) {
    fake.calls.push({ url, body: JSON.parse(JSON.stringify(body)) })
    if (fake.fail) { const f = fake.fail; if (f(url, body)) throw new Error('offline') }
    if (url === '/projects/script/read') {
      return { exists: true, revision: fake.revision, state: JSON.parse(JSON.stringify({ title_page: [], scenes: fake.scenes, order: fake.order, order_revision: 1, numbers_locked: false })), derived: {} }
    }
    const by = body.by || 'artist'
    if (url === '/projects/script/scene/write') {
      const scene = fake.scenes[body.scene]
      if (scene.text === body.text) return { saved: false, revision: fake.revision, scene: body.scene, unchanged: true }
      if (scene.revision > body.expected_revision) throw fake.conflict(body.scene)
      fake.revision++
      Object.assign(scene, { text: body.text, revision: fake.revision, by })
      return { saved: true, revision: fake.revision, scene: body.scene, scene_state: { id: body.scene, ...scene } }
    }
    if (url === '/projects/script/scene/add') {
      fake.revision++
      const id = 's-' + String(fake.nextId++).padStart(8, '0')
      fake.scenes[id] = { text: body.text, synopsis: '', card: null, number: null, numbered: false, omitted: false, revision: fake.revision, by }
      const at = body.at
      const index = !at ? fake.order.length : 'index' in at ? at.index : fake.order.indexOf(at.after ?? at.before) + ('after' in at ? 1 : 0)
      fake.order.splice(index, 0, id)
      return { saved: true, revision: fake.revision, scene: id, scene_state: { id, ...fake.scenes[id] } }
    }
    if (url === '/projects/script/scene/omit') {
      const scene = fake.scenes[body.scene]
      if (scene.revision > body.expected_revision) throw fake.conflict(body.scene)
      fake.revision++
      Object.assign(scene, { omitted: body.omitted, revision: fake.revision, by })
      return { saved: true, revision: fake.revision, scene: body.scene, scene_state: { id: body.scene, ...scene } }
    }
    throw new Error('404: unknown ' + url)
  }
}
const rest = async (url, opts) => { await new Promise(r => setTimeout(r, 0)); return fake.apply(url, opts.body) }

window.mountEditor = async ({ scenes = null, only = null, extraNames = [], wholeDoc = null } = {}) => {
  if (window.editor) window.editor.destroy()
  const ids = scenes ? fake.seed(scenes) : []
  const parent = document.getElementById('root')
  window.statusLog = []
  const editor = window.editor = createScriptEditor({ parent, rest: scenes ? rest : null, projectRef: { project_id: 'prj_' + '0'.repeat(32) }, sceneIds: only ? only.map(i => ids[i]) : null, extraNames, onStatus: s => window.statusLog.push(s.state) })
  if (scenes) await editor.load()
  if (wholeDoc !== null) editor.view.dispatch({ changes: { from: 0, to: editor.view.state.doc.length, insert: wholeDoc } })
  editor.view.focus()
  return ids
}
window.cm = { undo: () => undo(window.editor.view), redo: () => redo(window.editor.view), undoDepth: () => undoDepth(window.editor.view.state) }
window.ready = true
