// The Script page (board E21). A project without a script shows one line and two buttons
// (panel 2); a script opens Write (panel 1, script-write.js): scene list, the page in the
// editor core, the scene's inspector. Every request is the agent's: continuo_script_read,
// continuo_script_title_page (New script = revision 1 with the title), continuo_script_import,
// the scene verbs the editor saves through, continuo_script_export.
import { musicProjectRef } from "../../project/context/project-state-keys.js";
import { rest } from "../../shared/api/runtime.js";
import { usePollInterval } from "../../shared/api/plugin-events.js";
import { useEffect, useState } from "../../shared/util/react.js";
import { FW_TOKENS } from "../../shared/ui/theme.js";
import { isHeading } from "../editor/fountain.js";
import { SCRIPT_WRITE_CSS, ScriptWrite, scriptLiveState, useScriptLive } from "./script-write.js";
import { printed } from "../editor/emphasis.js";
import { useQuery } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";

const SCRIPT_ID_NOTE_RE = /^\[\[[sa]-[0-9a-f]{8}\]\]$/

// The Fountain text the page shows: the backend's view without the id notes Hermes maps by.
function readableFountain(text) {
  const lines = String(text || '').split('\n')
  const out = []
  for (const line of lines) {
    if (SCRIPT_ID_NOTE_RE.test(line.trim())) continue
    out.push(line)
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

function headingOf(text) {
  for (const line of String(text || '').split('\n')) if (line.trim()) return line.trim().replace(/^\./, '')
  return ''
}

// The scene list in screenplay order: { id, number, heading, pages, omitted }.
function sceneRows(data) {
  if (!data || !data.state) return []
  const state = data.state
  const numbers = (data.derived && data.derived.numbers) || {}
  const pages = (data.derived && data.derived.pages && data.derived.pages.scenes) || {}
  return (state.order || []).filter(item => typeof item === 'string' && state.scenes[item]).map(id => {
    const scene = state.scenes[id]
    const p = pages[id]
    return { id, number: String(numbers[id] || scene.number || ''), heading: headingOf(scene.text), pages: typeof p === 'number' ? p : null, omitted: scene.omitted === true }
  })
    // Text before the first heading is not a scene (charter decision 11): Hermes' scene list skips it, as the page's.
    .filter(row => row.omitted || row.number || isHeading(row.heading))
}

/** The title as typed (first line of the title page's Title, Fountain emphasis included). */
function scriptTitleSource(data) {
  const entry = data && data.state && (data.state.title_page || []).find(e => String(e.key).toLowerCase() === 'title')
  return entry ? String(entry.value).split('\n')[0].trim() : ''
}
/** The title as it prints: no emphasis markers, no notes (emphasis.js printed, twin of the PDF's
 *  script_title). The header and Hermes' suite state show this one. */
function scriptTitle(data) {
  return printed(scriptTitleSource(data)).trim()
}

const scriptQueryKey = projectId => ['film-suite', 'script', projectId || '']

function useScript(project, visible) {
  const ref = musicProjectRef(project)
  const every = usePollInterval(10_000, 30_000, { visible })
  return useQuery({
    queryKey: scriptQueryKey(ref && ref.project_id),
    queryFn: async () => {
      const payload = await rest('/projects/script/read', { method: 'POST', body: { project_ref: ref, view: 'both' }, timeoutMs: 30_000 })
      if (!payload || payload.error) throw new Error((payload && payload.error && payload.error.message) || 'The script could not be read.')
      return payload
    },
    enabled: Boolean(rest && ref),
    refetchInterval: visible && every != null ? every : false
  })
}

// The page's state as Hermes reads it (continuo_suite_state script block); with the editor on
// screen also the caret scene, its element, focus mode and typewriter (script-write.js).
function scriptBridgeState(project, query) {
  const base = scriptBridgeBase(project, query)
  const editor = base.state === 'ready' ? scriptLiveState() : null
  return editor ? { ...base, ...editor } : base
}
function scriptBridgeBase(project, query) {
  if (!project) return { state: 'no_project', revision: 0, scenes: [] }
  if (query.isError && !query.data) return { state: 'error', revision: 0, scenes: [], error: 'The script could not be read.' }
  if (!query.data) return { state: 'loading', revision: 0, scenes: [] }
  const data = query.data
  if (!data.exists) return { state: 'none', revision: data.revision || 0, scenes: [] }
  // Each scene names its act (decision 14: the author's act marks, derived.acts; else a stored act break).
  const actOf = new Map()
  { const marks = new Map(((data.derived && data.derived.acts) || []).map(a => [a.first_scene, a.title])); let act = ''
    for (const item of (data.state && data.state.order) || []) { if (item && typeof item === 'object') { act = String(item.title || ''); continue } if (marks.has(item)) act = marks.get(item); actOf.set(item, act) } }
  // numbers_locked: View > Lock scene numbers and Hermes' continuo_script_numbers write the same flag (decision 17).
  return { state: 'ready', revision: data.revision, title: scriptTitle(data).slice(0, 400), numbers_locked: Boolean(data.state && data.state.numbers_locked),
    scenes: sceneRows(data).slice(0, 2000).map(row => ({ id: row.id, number: row.number.slice(0, 16), heading: row.heading.slice(0, 400), ...(actOf.get(row.id) ? { act: actOf.get(row.id).slice(0, 120) } : {}), ...(row.omitted ? { omitted: true } : {}) })) }
}

const SCRIPT_EXTENSIONS = ['fountain', 'fdx', 'spmd', 'txt']

// Import… reads the screenplay in the page itself: the app's open dialog (a file input, filtered to the
// screenplay types) hands over the file, and its text goes to /projects/script/import. No desktop bridge and no
// folder grant is needed (the Hermes SDK reads text only inside a granted folder). Resolves null on cancel.
function chooseScriptFile() {
  return new Promise(resolve => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = SCRIPT_EXTENSIONS.map(ext => '.' + ext).join(',')
    input.setAttribute('data-testid', 'script-import-file')
    input.style.display = 'none'
    let settled = false
    const done = file => { if (settled) return; settled = true; input.remove(); resolve(file || null) }
    input.addEventListener('change', () => done(input.files && input.files[0]))
    input.addEventListener('cancel', () => done(null))
    document.body.appendChild(input)
    input.click()
  })
}

async function readTextFile(file) {
  const text = await file.text()
  if (typeof text !== 'string') throw new Error('The file could not be read.')
  return text
}

// `query` is the page's useScript(project, visible): the agent's view of the page reads the same one.
function ScriptPage({ project, query, onOpenProject = null, visible = true }) {
  useScriptLive()
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const ref = musicProjectRef(project)
  useEffect(() => { setError('') }, [ref && ref.project_id])
  const data = query.data || null
  const exists = Boolean(data && data.exists)
  const revision = data ? data.revision || 0 : 0

  const run = async (kind, work) => {
    if (busy) return
    setBusy(kind); setError('')
    try {
      const out = await work()
      if (!out || out.error) throw new Error((out && out.error && out.error.message) || 'That did not work.')
      await query.refetch()
    } catch (e) {
      setError(String((e && e.message) || e))
    } finally {
      setBusy('')
    }
  }
  // New script: revision 1, an empty script titled like the project.
  const newScript = () => run('new', () => rest('/projects/script/title-page', { method: 'POST', timeoutMs: 30_000,
    body: { project_ref: ref, expected_revision: revision, by: 'artist', entries: [{ key: 'Title', value: (project && project.name ? project.name : 'Untitled').slice(0, 200) }] } }))
  // SCR-084 (w41-safe): Import… over a script with scenes asks first (the question names the scene count, in the File
  // menu's place like Unlock scene numbers?); one Undo then brings the old script back (ScriptWrite's importUndo, the
  // same /projects/script/restore step a scene move uses). An empty script is replaced without a question.
  const [ask, setAsk] = useState(null) // {file, name, scenes, from}
  const [importUndo, setImportUndo] = useState(null) // {before, after}: the import's revisions
  useEffect(() => { setAsk(null); setImportUndo(null) }, [ref && ref.project_id])
  const nameOf = file => String(file.name).split(/[\/]/).pop().slice(0, 120) // w39-p2-detail2: the file name, as History shows it
  const importFile = async file => {
    const format = /\.fdx$/i.test(file.name) ? 'fdx' : 'fountain'
    const name = nameOf(file)
    await run('import', async () => {
      const text = await readTextFile(file)
      // The revision now (the editor's flush may have saved since the last read): an import replaces only what was seen.
      const fresh = exists ? ((await query.refetch()).data || data) : data
      const before = fresh ? fresh.revision || 0 : 0
      const out = await rest('/projects/script/import', { method: 'POST', timeoutMs: 60_000, body: { project_ref: ref, expected_revision: before, by: 'artist', format, text, name } })
      if (out && out.saved && typeof out.revision === 'number' && before > 0) setImportUndo({ before, after: out.revision })
      return out
    })
  }
  const importScript = async (from = 'file') => {
    setAsk(null)
    const file = await chooseScriptFile()
    if (!file) return
    const fresh = exists ? ((await query.refetch()).data || data) : data
    const scenes = fresh && fresh.exists ? sceneRows(fresh).filter(row => !row.omitted).length : 0
    if (scenes > 0) { setAsk({ file, name: nameOf(file), scenes, from }); return }
    await importFile(file)
  }
  const importAsk = ask ? { from: ask.from, el: jsxs('div', { className: 'fss2-pop fss2-ask', role: 'alertdialog', 'aria-modal': 'true', 'aria-label': `Replace ${ask.scenes} ${ask.scenes === 1 ? 'scene' : 'scenes'}?`, 'data-testid': 'script-import-ask', 'data-scenes': ask.scenes,
    onKeyDown: event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setAsk(null) } }, children: [
      jsx('div', { className: 'fss2-ask-t', children: `Replace ${ask.scenes} ${ask.scenes === 1 ? 'scene' : 'scenes'}?` }, 't'),
      jsx('div', { className: 'fss2-ask-m', title: ask.name, children: ask.name }, 'm'),
      jsxs('div', { className: 'fss2-ask-b', children: [
        jsx('button', { type: 'button', className: 'fw-btn fw-btn-ghost', 'data-testid': 'script-import-cancel', autoFocus: true, onClick: () => setAsk(null), children: 'Cancel' }, 'c'),
        jsx('button', { type: 'button', className: 'fw-btn fw-btn-ghost', 'data-testid': 'script-import-confirm', onClick: () => { const file = ask.file; setAsk(null); void importFile(file) }, children: 'Replace' }, 'r')
      ] }, 'b')
    ] }, 'ask'), cancel: () => setAsk(null) } : null

  let body
  if (!project) {
    body = jsxs('div', { className: 'fss2-empty', 'data-testid': 'script-empty', 'data-why': 'no-project', children: [
      jsx('p', { className: 'fss2-line', children: 'No script in Loose work' }, 'l'),
      onOpenProject ? jsx('div', { className: 'fss2-acts', children: jsx('button', { type: 'button', className: 'fss2-btn is-primary fw-b', onClick: onOpenProject, 'data-testid': 'script-open-project', children: 'Open project…' }) }, 'a') : null
    ] }, 'np')
  } else if (!data) {
    body = jsx('div', { className: 'fss2-empty', 'data-testid': 'script-loading', children: jsx('p', { className: 'fss2-line', children: query.isError ? 'The script could not be read.' : 'Reading…' }) }, 'ld')
  } else if (!exists) {
    // E21 panel 2: one line, two buttons, nothing else.
    body = jsxs('div', { className: 'fss2-empty', 'data-testid': 'script-empty', 'data-why': 'no-script', children: [
      jsx('p', { className: 'fss2-line', children: 'No script in this project' }, 'l'),
      jsxs('div', { className: 'fss2-acts', children: [
        jsx('button', { type: 'button', className: 'fss2-btn is-primary fw-b', disabled: Boolean(busy), onClick: newScript, 'data-testid': 'script-new', title: 'New script', children: busy === 'new' ? 'Creating…' : 'New script' }, 'n'),
        jsx('button', { type: 'button', className: 'fss2-btn fw-b', disabled: Boolean(busy), onClick: () => void importScript(), 'data-testid': 'script-import', title: 'Import a Fountain or Final Draft (.fdx) file', children: busy === 'import' ? 'Importing…' : 'Import…' }, 'i')
      ] }, 'a')
    ] }, 'ns')
  } else {
    body = jsx(ScriptWrite, { project, projectRef: ref, query, title: scriptTitle(data), titleSource: scriptTitleSource(data), visible, onError: setError, onImport: from => void importScript(from), importing: busy === 'import', importAsk, importUndo }, 'w:' + ref.project_id)
  }
  return jsxs('section', { className: 'fss2', 'data-testid': 'script-shell', 'data-state': !project ? 'no_project' : !data ? 'loading' : exists ? 'ready' : 'none', children: [
    jsx('style', { children: SCRIPT_PAGE_CSS + SCRIPT_WRITE_CSS }, 'css'),
    body,
    error ? jsx('p', { className: 'fss2-error', role: 'alert', 'data-testid': 'script-error', children: error }, 'e') : null
  ] })
}

const SCRIPT_PAGE_CSS = `
.fss2{${FW_TOKENS};--fss2-row:26px;position:relative;display:flex;flex-direction:column;flex:1 1 auto;min-height:0;min-width:0;height:100%;font-size:var(--fw-fs,.75rem);color:var(--ui-text-secondary)}
.fss2 *{box-sizing:border-box}
.fss2-empty{flex:1 1 auto;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:24px}
.fss2-line{margin:0;font-size:var(--fw-fs,.75rem);color:var(--ui-text-secondary)}
.fss2-acts{display:flex;gap:8px}
.fss2-btn{display:inline-flex;align-items:center;justify-content:center;height:var(--fw-ctl-h);padding:0 12px;border:1px solid var(--fw-line-strong);border-radius:var(--fw-r2);background:transparent;color:var(--ui-text-primary);font:inherit;font-size:var(--fw-fs,.75rem);cursor:pointer;white-space:nowrap}
.fss2-btn:hover:not(:disabled){border-color:var(--fw-line-strong)}
.fss2-btn[aria-pressed=true],.fss2-btn[aria-pressed=true]:hover:not(:disabled){background:var(--fw-press);border-color:transparent;box-shadow:none;color:var(--ui-text-primary)}
.fss2-btn:disabled{opacity:.6;cursor:default}
.fss2-btn.is-primary{background:var(--dt-primary-solid,var(--ui-accent));border-color:var(--dt-primary-solid,var(--ui-accent));color:var(--fw-on-accent);font-weight:600}
.fss2-btn:focus-visible,.fss2-scene:focus-visible{outline:2px solid var(--dt-ring,var(--ui-accent));outline-offset:1px}
.fss2-scenes{display:flex;flex-direction:column;min-height:0;border-right:1px solid var(--fw-line)}
.fss2-scenes-h{display:flex;align-items:center;justify-content:space-between;height:var(--fw-ctl-h);padding:0 12px;font-weight:600;color:var(--ui-text-primary)}
.fss2-count{font-weight:400;color:var(--ui-text-secondary);font-variant-numeric:tabular-nums}
.fss2-list{list-style:none;margin:0;padding:0 6px 8px;overflow-y:auto;min-height:0}
.fss2-scene{display:grid;grid-template-columns:24px minmax(0,1fr) 3.25em;align-items:start;gap:6px;width:100%;min-height:var(--fss2-row);padding:5px 6px;line-height:1rem;border:0;border-radius:var(--fw-r1);background:transparent;color:var(--ui-text-primary);font:inherit;font-size:var(--fw-fs,.75rem);text-align:left;cursor:pointer}
.fss2-scene:hover{background:var(--fw-hover,var(--fw-row-sel))}
.fss2-scene.is-on,.fss2-scene.is-on:hover{background:var(--fw-row-sel);border-color:transparent;box-shadow:none;color:var(--ui-text-primary)}
.fss2-scene.is-omitted .fss2-head{color:var(--ui-text-secondary)}
.fss2-num{color:var(--ui-text-secondary);font-variant-numeric:tabular-nums;text-align:right}
.fss2-head{min-width:0;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;line-clamp:2;overflow-wrap:anywhere;max-height:2rem}
/* The preamble (charter decision 11): the list's first line, unnumbered, in the meta tier. */
.fss2-pre .fss2-head{font-size:var(--fw-fs-meta,.6875rem);color:var(--ui-text-secondary)}
.fss2-pages{color:var(--ui-text-secondary);font-variant-numeric:tabular-nums;text-align:right;white-space:nowrap}
.fss2-error{margin:0;padding:6px 12px;color:var(--fw-err)}
`

export { ScriptPage, readableFountain, sceneRows, scriptBridgeState, useScript };
