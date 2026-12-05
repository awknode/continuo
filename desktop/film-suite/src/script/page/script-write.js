// The Script page "Write" (board E21 panel 1, maintainer review): scene list left, the page large
// (the editor core, src/script/editor), the scene's inspector right. No Write|Structure switch,
// no strip (later lanes); the shots at the margin (lane w5-script) beside the page. Focus mode (Ctrl+Shift+D, Esc leaves) shows only the page;
// typewriter scrolling keeps the caret line at about one third of the height.
//
// One command list (scriptCommands) feeds Hermes' palette (Ctrl+K, rows while the page is on
// screen) and the agent (continuo_suite_action script_<id>, runScriptAction): the same run.
// The agent reads the caret scene, its element, focus mode and typewriter in
// continuo_suite_state.script (scriptLiveState).
//
// Hermes' writes reach the open editor through the backend push event script.changed: the page
// reads the script again and the editor takes the changed scenes in (refresh(): one undo step,
// never under the caret) or, when scenes came, went or moved, reloads. A write of this window
// does not bounce back: its revisions are known and skipped.
// The editor core (CodeMirror) loads when Write first mounts: esbuild bundles the dynamic import
// as a lazy module init, so plugin start and the Node sandboxes never run CodeMirror's top level.
const loadEditor = () => import("../editor/index.js");
import { contribute, rest } from "../../shared/api/runtime.js";
import { usePluginEvent } from "../../shared/api/plugin-events.js";
import { storageGet, storageSet } from "../../shared/api/storage.js";
import { FilmSuiteThumb, useMediaFeed } from "../../media/feed/normalize-media-item.js";
import { imageOwnerScope } from "../../image/builder-model/status-poll-limit.js";
import { $imageRestoreRequest, $shotFrameHandOff } from "../../shared/api/state.js";
import { requestPage } from "../../page/page-request.js";
import { runs as emphasisRuns } from "../editor/emphasis.js";
import { FwIcon } from "../../shared/ui/icons.js";
import { isHeading } from "../editor/fountain.js";
import { INSPECTOR_SCRIPT_CSS, SCRIPT_WRITE_CSS as WRITE_CSS } from "./script-write-css.js";
import { SCRIPT_PANES_CSS, useScriptInspector } from "./script-panes.js";
import { SceneStrip, eighthsText, shotPicture } from "./script-strip.js";
import { useNumbersLock } from "./script-numbers-lock.js";
import { ShotMargin } from "../../planning/shot-list.js";
import { primaryPicture, useShotPlan } from "../../planning/shot-plan-store.js";
import { ShotBoard } from "../../planning/shot-board.js";
import { ShotTab } from "../../planning/shot-details.js";
import { renameShotLine } from "../../planning/shot-rename.js";
import { ELEMENTS_CSS, ElementsSection, ShotElements, useElements } from "../../planning/elements-ui.js";
import { PLANNING_CSS } from "../../planning/planning-css.js"; import { PREVIZ_CSS, usePrevizWire } from "../../planning/previz-wire.js"; import { previzCommands } from "./script-previz-actions.js"; // Previz
import { FwSeg } from "../../shared/ui/primitives/slider.js";
import { ChangeActions, HERMES_DID_CSS, HermesDidLine, useHermesDid } from "./script-hermes-did.js";
import { HISTORY_ROW_CSS, HistoryRow } from "../../shared/ui/components/history-row.js";
import { TwoLines, WHOLE_TEXT_CSS, WholeText, labelForms } from "../../shared/ui/components/whole-text.js";
import { InspectorHead } from "../../shared/ui/components/inspector.js";
import { FW_CSS } from "../../shared/ui/theme.js";
import { FwButton, FwSection, FwSectionColumn, FwTabs } from "../../shared/ui/primitives/slider.js";
// GEM-088: the Script page does not load FW_CSS (its bar and sheet have their own rules), so the inspector takes the
// shared blocks' own rules (tab row, tabs, sections, inspector head/list, ghost button, icon) from FW_CSS unchanged,
// scoped to .fss2-insp: the block is used, never restyled (DESIGN.md §3 rule 1), and nothing leaks into the sheet.
const INSPECTOR_BLOCKS_CSS = FW_CSS.split('\n')
  .filter(line => /^\.fw-(ins|insp-b|sec|dtabs|tabs?|grow|btn|ic)\b[^{]*\{[^}]*\}$/.test(line))
  .map(line => { const at = line.indexOf('{'); return line.slice(0, at).split(',').map(x => '.fss2-insp ' + x.trim()).join(',') + line.slice(at) })
  .join('\n')
const SCRIPT_WRITE_CSS = WRITE_CSS + HERMES_DID_CSS + HISTORY_ROW_CSS + WHOLE_TEXT_CSS + SCRIPT_PANES_CSS + INSPECTOR_BLOCKS_CSS + INSPECTOR_SCRIPT_CSS + PLANNING_CSS + ELEMENTS_CSS + PREVIZ_CSS

import { useEffect, useLayoutEffect, useRef, useState } from "../../shared/util/react.js";
import { PALETTE_AREA, cn, host } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";
import { useBarPopovers } from "./script-bar-popovers.js";
import { modChord, modKey } from "../../shared/util/constants.js";

const TYPEWRITER_KEY = 'filmSuite.script.typewriter'
const ELEMENT_LABEL = { heading: 'Scene heading', action: 'Action', character: 'Character', parenthetical: 'Parenthetical', dialogue: 'Dialogue', transition: 'Transition', shot: 'Shot' }
const EXPORT_LABEL = { fountain: 'Fountain', fdx: 'Final Draft (.fdx)', pdf: 'PDF' }
const PAGE_SIZE_LABEL = { letter: 'US Letter', a4: 'A4' }

/** The title as typed, drawn with its Fountain emphasis (bold/italic/underline) and no markers. */
function titleRuns(source) {
  const text = String(source || '')
  // Board E21 (SCR-012): the title sits muted and regular beside "Script" (600): a **bold** run keeps the bar's regular
  // weight (marked data-emph, markers never shown); italic and underline render as typed.
  return emphasisRuns(text).map((r, k) => jsx('span', { 'data-emph': r.bold ? 'bold' : undefined, style: { fontStyle: r.italic ? 'italic' : undefined, textDecoration: r.underline ? 'underline' : undefined }, children: text.slice(r.from, r.to) }, k))
}

// --- live state: the open editor and what the agent reads ---------------------------------
const live = { editor: null, visible: false, focus: false, typewriter: false, shots: true, inspector: true, setInspector: null, caret: { scene: null, element: '' }, setFocus: null, setTypewriter: null, setShots: null, exportAs: null, version: 0,
  hermesDid: null, onHermesEdit: null, hermesUndo: null, hermesDismiss: null, onHandEdit: null,
  hermesAccept: null, hermesAcceptAll: null, hermesUndoAll: null, view: 'write', setView: null, shot: null } // w14-scr (SCR-071): Hermes' changes under review // p13-scr: the "Hermes did" line (script-hermes-did.js)
const liveListeners = new Set()
let liveTimer = null
function liveChanged() {
  clearTimeout(liveTimer)
  liveTimer = setTimeout(() => { live.version += 1; for (const f of [...liveListeners]) f(live.version) }, 120)
}
/** Re-render the caller when the editor's caret scene/element, focus, typewriter or shots change. */
function useScriptLive() {
  const [, set] = useState(0)
  useEffect(() => { liveListeners.add(set); return () => { liveListeners.delete(set) } }, [])
  return live
}
/** The editor part of continuo_suite_state.script (null while no editor is on screen). */
function scriptLiveState() {
  if (!live.editor) return null
  return { current_scene: live.caret.scene || null, element: live.caret.element || 'action', focus_mode: live.focus, typewriter: live.typewriter, shots: Boolean(live.shots), inspector: Boolean(live.inspector), hermes_did: live.hermesDid || null, view: live.view, shot: live.shot || null }
}

// The editor's element order (editor/flow.js ALT_DIGIT): Alt+1..7.
const ALT_DIGIT = ['heading', 'action', 'character', 'parenthetical', 'dialogue', 'transition', 'shot']
const ok = applied => ({ ok: true, reason_code: null, message: null, applied })
const refuse = (reason_code, message) => ({ ok: false, reason_code, message, applied: null })

// The commands: id, label, shortcut, payload -> run. Palette rows and agent actions both run these.
function scriptCommands() {
  const ed = () => live.editor
  const after = done => (done === false ? refuse('script_nothing_done', 'Nothing to do there.') : ok({ caret: { ...live.caret }, done: done !== false }))
  const text = (v, max = 2000) => (typeof v === 'string' && v.length <= max ? v : null)
  const list = ALT_DIGIT.map((type, i) => ({ id: 'set_element:' + type, action: 'set_element', label: ELEMENT_LABEL[type], keys: `Alt+${i + 1}`, run: () => after(ed().actions.setElement(type)) }))
  return list.concat([
    { id: 'toggle_dual', label: 'Dual dialogue', keys: 'Alt+D', run: () => after(ed().actions.toggleDual()) },
    { id: 'previous_scene', label: 'Previous scene', keys: 'Alt+↑', run: () => after(ed().actions.previousScene()) },
    { id: 'next_scene', label: 'Next scene', keys: 'Alt+↓', run: () => after(ed().actions.nextScene()) },
    { id: 'find', label: 'Find and replace', keys: 'Ctrl+H', run: () => after(ed().actions.find()) },
    { id: 'undo', label: 'Undo', keys: modChord('Z'), run: () => after(ed().actions.undo()) },
    { id: 'redo', label: 'Redo', keys: modChord('Y'), run: () => after(ed().actions.redo()) },
    { id: 'paste_fountain', label: 'Paste Fountain as elements', keys: modChord('Shift+V'), palette: async () => {
      const clip = typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.readText ? await navigator.clipboard.readText().catch(() => '') : ''
      return clip ? after(ed().actions.pasteFountain(clip)) : refuse('script_clipboard_empty', 'The clipboard holds no text.')
    }, run: p => { const t = text(p.text, 65536); return t ? after(ed().actions.pasteFountain(t)) : refuse('script_bad_payload', 'text: Fountain, up to 65536 characters.') } },
    { id: 'focus_mode', label: 'Focus mode', keys: modChord('Shift+D'), run: p => { const on = typeof p.on === 'boolean' ? p.on : !live.focus; live.setFocus(on); return ok({ focus_mode: on }) } },
    { id: 'typewriter', label: 'Typewriter scrolling', keys: '', run: p => { const on = typeof p.on === 'boolean' ? p.on : !live.typewriter; live.setTypewriter(on); return ok({ typewriter: on }) } },
    // View menu "Shots" (charter decision 5): the shots at the margin on or off (kept per profile).
    { id: 'shots', label: 'Shots at the margin', keys: '', run: p => { const on = typeof p.on === 'boolean' ? p.on : !live.shots; live.setShots(on); return ok({ shots: on }) } },
    ...['pdf', 'fountain', 'fdx'].map(format => ({ id: 'export:' + format, action: 'export', label: `Export ${EXPORT_LABEL[format]}`, keys: '', run: () => live.exportAs(format) })),
    // Agent-only (they take a value the palette cannot ask for):
    // w20-plan (planning board round 2, variant A): Write | Board, the same handler as the bar's segmented control.
    { id: 'shot', agent: true, run: p => (typeof p.shot === 'string' && live.selectShot ? live.selectShot(p.shot) : refuse('script_bad_payload', 'shot: a shot id (sh-xxxxxxxx).')) },
    { id: 'view', agent: true, run: p => (['write', 'board', 'previz'].includes(p.view) ? (live.setView(p.view), ok({ view: p.view })) : refuse('script_bad_payload', 'view: write, board or previz.')) },
    ...previzCommands(live, refuse), // Previz: Keep frame (w20-plan2), Use as blockout (VID-214); script-previz-actions.js
    { id: 'inspector', /* w17-pgem SCR-075: the same handler as ✕, the bar's icon and Ctrl+[ */ agent: true, run: p => { if (p.on !== undefined && typeof p.on !== 'boolean') return refuse('script_bad_payload', 'on: true or false.'); const on = typeof p.on === 'boolean' ? p.on : !live.inspector; live.setInspector(on); return ok({ inspector: on }) } },
    { id: 'go_to_scene', agent: true, run: p => (typeof p.scene === 'string' && ed().actions.goToScene(p.scene) ? ok({ caret: { ...live.caret } }) : refuse('script_scene_unknown', 'No such scene on the page (omitted and aside scenes are not on it).')) },
    { id: 'find_next', agent: true, run: p => { const q = text(p.query, 400); return q ? after(ed().actions.findNext(q, p.backwards === true ? -1 : 1)) : refuse('script_bad_payload', 'query: up to 400 characters.') } },
    { id: 'replace', agent: true, run: p => { const q = text(p.query, 400), r = text(p.replacement, 400); return q && r !== null ? after(ed().actions.replace(q, r)) : refuse('script_bad_payload', 'query and replacement: up to 400 characters.') } },
    { id: 'frame', agent: true, run: p => (typeof p.shot === 'string' && live.frame ? live.frame(p.shot) : refuse('script_bad_payload', 'shot: a shot id (sh-xxxxxxxx).')) },
    { id: 'replace_all', agent: true, run: p => { const q = text(p.query, 400), r = text(p.replacement, 400); return q && r !== null ? after(ed().actions.replaceAll(q, r)) : refuse('script_bad_payload', 'query and replacement: up to 400 characters.') } },
    // p13-scr (HER-005): the "Hermes did" line's Undo and Dismiss, the same handlers as its two buttons.
    // w14-scr (SCR-071, board D-1 Tafel 1): per change {change: id from script.hermes_did.changes; none = the current one}
    // and all at once; the same handlers as ✕ / ✓ at the change and Undo all / Accept all on the Hermes line.
    { id: 'hermes_undo', agent: true, run: p => (typeof p.change === 'string' || p.change === undefined ? (live.hermesUndo ? live.hermesUndo(p.change, 'hermes') : refuse('script_hermes_nothing', 'No Hermes change to undo.')) : refuse('script_bad_payload', 'change: an id from script.hermes_did.changes.')) },
    { id: 'hermes_accept', agent: true, run: p => (typeof p.change === 'string' || p.change === undefined ? (live.hermesAccept ? live.hermesAccept(p.change) : refuse('script_hermes_nothing', 'No Hermes change to accept.')) : refuse('script_bad_payload', 'change: an id from script.hermes_did.changes.')) },
    { id: 'hermes_accept_all', agent: true, run: () => (live.hermesAcceptAll ? live.hermesAcceptAll() : refuse('script_hermes_nothing', 'No Hermes change to accept.')) },
    { id: 'hermes_undo_all', agent: true, run: () => (live.hermesUndoAll ? live.hermesUndoAll('hermes') : refuse('script_hermes_nothing', 'No Hermes change to undo.')) },
    { id: 'hermes_dismiss', agent: true, run: () => (live.hermesDismiss ? live.hermesDismiss() : refuse('script_hermes_nothing', 'No Hermes change to dismiss.')) }
  ])
}

const HERMES_WRITES = { replace: 'replaced text', replace_all: 'replaced all', paste_fountain: 'pasted Fountain' }
/** continuo_suite_action script_<id>: the same run as the palette row. */
async function runScriptAction(action, payload = {}) {
  const id = String(action || '').replace(/^script_/, '')
  if (!live.editor || !live.visible) return refuse('script_not_open', 'Open the Script page of a project with a script first.')
  const p = payload && typeof payload === 'object' ? payload : {}
  const cmd = scriptCommands().find(c => (c.action || c.id) === id && (!c.action || c.id === `${c.action}:${c.action === 'export' ? p.format : p.type}`))
  if (!cmd) return refuse('script_action_unknown', 'Unknown Script action or value.')
  // p13-scr (HER-005): a text change by Hermes is one undo step of its own and shows on the "Hermes did" line.
  const writes = HERMES_WRITES[id]
  const ed = live.editor, before = writes ? ed.fountain() : null
  // w15-scr (SCR-072): the artist's unsaved typing is saved as the artist's first; Hermes' change then saves as Hermes'.
  if (writes) { await ed.flush(); ed.actions.isolate() }
  try {
    const out = await cmd.run(p)
    if (writes && out && out.ok) {
      ed.actions.isolate()
      const now = ed.fountain()
      if (JSON.stringify(now) !== JSON.stringify(before) && live.onHermesEdit) live.onHermesEdit({ label: writes, before, after: now, depth: ed.undoDepth(), text: now.map(s => s.text).join('\n') })
    }
    return out
  } catch (e) { return refuse('script_action_failed', String((e && e.message) || e).slice(0, 240)) }
}

function paletteRows() {
  return scriptCommands().filter(c => !c.agent).map(c => ({
    id: 'script-' + c.id.replace(':', '-'), area: PALETTE_AREA,
    data: {
      id: 'film-suite.script.' + c.id.replace(':', '.'), label: 'Script: ' + c.label, detail: () => c.keys,
      run: async () => {
        if (!live.editor) return
        const done = await (c.palette || c.run)({})
        if (done && !done.ok && host && host.notify) host.notify({ kind: 'info', title: 'Script: ' + c.label, message: done.message })
      }
    }
  }))
}

// --- the scene list -----------------------------------------------------------------------
function headingOf(text) {
  for (const line of String(text || '').split('\n')) if (line.trim()) return line.trim().replace(/^\./, '')
  return ''
}
/** Rows in screenplay order: act breaks and scenes, then the aside scenes. */
function listRows(data) {
  const state = data.state, derived = data.derived || {}
  const numbers = derived.numbers || {}, pages = (derived.pages && derived.pages.scenes) || {}
  const rows = []
  // The author's act marks (decision 14, derived.acts): an act row above its first scene, like a stored act break.
  const actAt = new Map((derived.acts || []).map((a, k) => [a.first_scene, { kind: 'break', id: 'act-mark-' + k, title: a.title, mark: true }]))
  for (const item of state.order || []) {
    if (item && typeof item === 'object') { rows.push({ kind: 'break', id: item.id, title: item.title }); continue }
    const scene = state.scenes[item]
    if (!scene) continue
    if (actAt.has(item)) rows.push(actAt.get(item))
    const p = pages[item]
    // Text before the first heading is not a scene (charter decision 11): no number, not counted, no strip cell.
    const preamble = scene.omitted !== true && !numbers[item] && !isHeading(headingOf(scene.text))
    rows.push({ kind: preamble ? 'preamble' : 'scene', id: item, number: preamble ? '' : String(numbers[item] || ''), heading: headingOf(scene.text), eighths: p ? p.eighths : 0, omitted: scene.omitted === true })
  }
  for (const id of derived.aside || []) if (state.scenes[id]) rows.push({ kind: 'aside', id, heading: headingOf(state.scenes[id].text) })
  return rows
}

function SceneList({ rows, current, onJump, onMove, review = [] }) {
  const [drag, setDrag] = useState(null)
  const [drop, setDrop] = useState(null)
  const where = (event, id) => { const r = event.currentTarget.getBoundingClientRect(); return { id, side: event.clientY < r.top + r.height / 2 ? 'before' : 'after' } }
  const scenes = rows.filter(r => r.kind === 'scene').length
  // Act rows fold their scenes (Final Draft's act outline, Highland's sections); the current scene's act stays open.
  const [folded, setFolded] = useState(() => new Set())
  const children = []
  let asideShown = false
  let hidden = false
  const actOf = new Map()
  { let act = null; for (const r of rows) { if (r.kind === 'break') act = r.id; else if (r.kind === 'scene') actOf.set(r.id, act) } }
  for (const row of rows) {
    if (row.kind === 'break') {
      const open = !folded.has(row.id) || actOf.get(current) === row.id
      hidden = !open
      const count = rows.filter(r => r.kind === 'scene' && actOf.get(r.id) === row.id).length
      children.push(jsx('li', { className: 'fss2-act', 'data-testid': 'script-act', 'data-act': row.id, children: jsxs('button', { type: 'button', className: 'fss2-act-btn fw-b', 'aria-expanded': open, title: `${row.title} · ${count} ${count === 1 ? 'scene' : 'scenes'} · ${open ? 'fold' : 'unfold'}`, onClick: () => setFolded(f => { const n = new Set(f); if (n.has(row.id)) n.delete(row.id); else n.add(row.id); return n }), children: [
        jsx(FwIcon, { name: open ? 'chev' : 'chev-r', className: 'fss2-act-chev' }, 'c'),
        jsx('span', { className: 'fss2-act-t', 'data-user-text': '1', children: row.title }, 't')
      ] }) }, row.id))
      continue
    }
    if (row.kind === 'scene' && hidden && row.id !== current) continue
    if (row.kind === 'aside') {
      if (!asideShown) { asideShown = true; children.push(jsx('li', { className: 'fss2-act', children: 'Aside' }, 'aside-h')) }
      children.push(jsx('li', { className: 'fss2-aside', title: 'Aside: not in the script order', 'data-testid': 'script-aside', children: jsx('span', { className: 'fss2-head', 'data-user-text': '1', children: row.heading || '—' }) }, row.id))
      continue
    }
    const on = current === row.id
    if (row.kind === 'preamble') {
      // The preamble: the list's first line in the meta tier, unnumbered; click jumps to it.
      children.push(jsx('li', { children: jsxs('button', { type: 'button', className: cn('fss2-scene fss2-pre fw-b', on && 'is-on'), 'data-testid': 'script-scene', 'data-id': row.id, 'data-preamble': 'true', 'aria-current': on ? 'true' : undefined, title: row.heading || 'Before scene 1', onClick: () => onJump(row.id), children: [
        jsx('span', { className: 'fss2-num' }, 'n'),
        jsx('span', { className: 'fss2-head', 'data-user-text': '1', children: row.heading || '—' }, 'h'),
        jsx('span', { className: 'fss2-pages' }, 'p')
      ] }) }, row.id))
      continue
    }
    children.push(jsx('li', {
      className: cn(drop && drop.id === row.id && 'is-drop-' + drop.side),
      onDragOver: event => { if (!drag || drag === row.id) return; event.preventDefault(); setDrop(where(event, row.id)) },
      onDragLeave: () => setDrop(d => (d && d.id === row.id ? null : d)),
      onDrop: event => { event.preventDefault(); const target = where(event, row.id); setDrop(null); setDrag(null); if (drag && drag !== row.id) onMove(drag, { [target.side]: row.id }) },
      children: jsxs('button', {
        type: 'button', draggable: true, className: cn('fss2-scene fw-b', on && 'is-on', row.omitted && 'is-omitted'), 'data-testid': 'script-scene', 'data-id': row.id, 'aria-current': on ? 'true' : undefined,
        title: row.omitted ? 'Omitted (keeps its number)' : `${row.heading || 'Scene'} · Go to scene (Alt+↑/↓)`,
        onClick: () => onJump(row.id),
        onDragStart: event => { setDrag(row.id); event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', row.heading || row.id) },
        onDragEnd: () => { setDrag(null); setDrop(null) },
        children: [
          // w14-scr (D-1 Tafel 1): a scene with open Hermes changes carries a neutral dot in the act-chevron column.
          review.includes(row.id) ? jsx('span', { className: 'fss2-rev-dot', 'data-testid': 'script-scene-review', title: 'Hermes changed this scene · not reviewed' }, 'rd') : null,
          jsx('span', { className: 'fss2-num', children: row.number }, 'n'),
          jsx('span', { className: 'fss2-head', 'data-user-text': '1', children: row.omitted ? 'OMITTED' : row.heading || '—' }, 'h'),
          jsx('span', { className: 'fss2-pages', 'data-testid': 'script-scene-length', children: row.omitted ? '' : eighthsText(row.eighths) }, 'p')
        ]
      })
    }, row.id))
  }
  return jsxs('aside', { className: 'fss2-scenes', 'aria-label': 'Scenes', children: [
    jsxs('div', { className: 'fss2-scenes-h', children: [jsx('span', { children: 'Scenes' }, 't'), jsx('span', { className: 'fss2-count', children: String(scenes) }, 'c')] }, 'h'),
    jsx('ol', { className: 'fss2-list', 'data-testid': 'script-scenes', children }, 'l')
  ] })
}

// --- the inspector: tabs Scene | History (board E21, lane w10-script items 3 and 4) ----------------
// Scene: Summary, In this scene, Shots (the scene's shots: number, label, kept frame; click = caret on it),
// Lines (the scene's spoken lines: speaker, text, line id = derived.lines, the ids Voice uses).
// History: the kept revisions, yours and Hermes', newest first; Undo on the newest brings the one before it
// back, Restore on an older one brings that one back (/projects/script/restore, continuo_script_restore).
// Inline, so a host's generic textarea chrome never restyles the field (theme tokens only).
// Decision 16: an unfilled field like the Image inspector's text fields (border only on hover/focus, CSS), growing with its text.
const SUMMARY_STYLE = { background: 'var(--fss2-sum-bg,transparent)', color: 'var(--ui-text-primary)', border: '1px solid var(--fss2-sum-b,transparent)', borderRadius: 'var(--fw-r1)', fontSize: 'var(--fw-fs,.75rem)', fontFamily: 'inherit' }
const INSPECTOR_TABS = [['scene', 'Scene'], ['history', 'History']]
const SHOT_TABS = [['shot', 'Shot'], ['scene', 'Scene'], ['history', 'History']] // w20-plan: a selected shot adds its tab first (board panel 3)
const sceneWord = (n, one, many) => `${n} ${n === 1 ? one : many}`
function SceneTab({ data, sid, ownerScope, items, onSynopsis, onJumpShot, onName, els = null, plan = null }) {
  const scene = sid && data.state.scenes[sid]
  const derived = data.derived || {}
  const [draft, setDraft] = useState(scene ? scene.synopsis : '')
  useEffect(() => { setDraft(scene ? scene.synopsis : '') }, [sid, scene && scene.synopsis])
  // Collapsed sections per scene kind of content (Tafel 4: empty sections start collapsed; a click opens or closes one).
  const [fold, setFold] = useState({})
  const open = (id, has) => (fold[id] === undefined ? has : !fold[id])
  const toggle = (id, has) => () => setFold(f => ({ ...f, [id]: open(id, has) }))
  const pane = (children, extra = {}) => jsx('div', { className: 'fw-insp-b fw-ins-b fss2-insp-pane', role: 'tabpanel', ...extra, children })
  const allPages = derived.pages && derived.pages.total
  // Nothing at the caret (DESIGN.md §2 Inspector 7): the container's properties, never a sentence.
  // w20-plan item 6: the container's properties include the project's elements (portraits, versions; board panel 5).
  if (!scene) return pane([jsx(InspectorHead, { name: 'Script', meta: allPages ? `${allPages} pg` : null, testid: 'script-insp-head' }, 'h'),
    els ? jsx(ElementsSection, { els, items, ownerScope, open: open('elements', true), onToggle: toggle('elements', true) }, 'els') : null])
  const sceneNumber = (derived.numbers || {})[sid]
  if (!sceneNumber && !scene.omitted && !isHeading(headingOf(scene.text))) {
    // The preamble (decision 11): only its length, in the same frame.
    const pp = derived.pages && derived.pages.scenes && derived.pages.scenes[sid]
    return pane(jsx(InspectorHead, { name: jsx('span', { className: 'fss2-insp-t', children: 'Preamble' }), meta: pp ? jsx('span', { className: 'fss2-count', children: `${eighthsText(pp.eighths)} pg` }) : null, testid: 'script-insp-head' }, 'h'), { 'data-preamble': 'true' })
  }
  // Decision 16: the characters first, then the place (marked as place).
  // SCR-058 (p13-scr): who is there = who speaks in the scene or is introduced in caps in its action (derived.characters
  // speaks/introduced, the recogniser in schema.derive); a later caps mention alone is presence for the strip, not a chip.
  const here = c => (Array.isArray(c.speaks) ? c.speaks.includes(sid) || c.introduced === sid : c.scenes.includes(sid))
  const names = (derived.characters || []).filter(here).map(c => ({ name: c.name, place: false }))
    .concat((derived.places || []).filter(p => p.scenes.includes(sid)).map(p => ({ name: p.name, place: true })))
  const pictureOf = name => items.find(item => item.kind === 'image' && !item.rejected && String(item.keptName || item.label).trim().toUpperCase() === name)
  const pages = derived.pages && derived.pages.scenes && derived.pages.scenes[sid]
  const shots = (derived.shots || []).filter(x => x.scene === sid)
  const lines = (derived.lines || []).filter(x => x.scene === sid)
  const save = () => { if (draft !== scene.synopsis) onSynopsis(sid, draft) }
  const nChar = names.filter(x => !x.place).length, nPlace = names.length - nChar
  return pane([
    // Tafel 4a: number + the heading with the same characters as the list and the page (decision 16) left, length right.
    jsx(InspectorHead, { testid: 'script-insp-head',
      name: jsxs('span', { className: 'fss2-insp-t', title: `${sceneNumber || ''} ${scene.omitted ? 'OMITTED' : headingOf(scene.text)}`.trim(), children: [jsx('span', { className: 'fss2-insp-num', children: sceneNumber }, 'n'), ' ', jsx('span', { 'data-user-text': '1', children: scene.omitted ? 'OMITTED' : headingOf(scene.text) }, 'h')] }),
      meta: pages ? jsx('span', { className: 'fss2-count', children: `${eighthsText(pages.eighths)} pg` }) : null }, 'h'),
    jsx(FwSection, { id: 'summary', icon: 'pencil', title: 'Summary', open: open('summary', true), onToggle: toggle('summary', true), summary: scene.synopsis ? scene.synopsis.split('\n')[0] : '',
      changed: Boolean(scene.synopsis), onReset: () => { setDraft(''); onSynopsis(sid, '') }, resetLabel: 'Clear the summary', testid: 'script-insp-summary',
      children: jsx('textarea', { id: 'fss2-summary', className: 'fss2-summary', 'data-testid': 'script-summary', 'aria-label': 'Summary', rows: 4, style: SUMMARY_STYLE, maxLength: 2000, value: draft, placeholder: 'What happens', title: 'Saved when you leave the field · Esc restores',
        onChange: e => setDraft(e.target.value), onBlur: save,
        onKeyDown: e => { if (e.key === 'Escape') { e.stopPropagation(); setDraft(scene.synopsis) } if (e.key === 'Enter' && modKey(e)) { e.preventDefault(); save() } } }) }, 'sum'),
    jsx(FwSection, { id: 'here', icon: 'users', title: 'In this scene', open: open('here', names.length > 0), onToggle: toggle('here', names.length > 0), testid: 'script-insp-here',
      // w17-pgem (SCR-076, Tafel 4a "3 · 1 place"): whole; one reserved 28 px action slot (script-write-css.js) fits 260 px.
      value: names.length ? jsx('span', { title: `${sceneWord(nChar, 'character', 'characters')} · ${sceneWord(nPlace, 'place', 'places')}`, children: `${nChar} · ${sceneWord(nPlace, 'place', 'places')}` }) : 'none',
      children: names.length
        ? jsx('ul', { className: 'fss2-names', 'data-testid': 'script-names', children: names.map(({ name, place }) => {
            const pic = pictureOf(name)
            // A chip: a character goes to its first cue in this scene, the place to the heading.
            return jsx('li', { className: 'fss2-name', 'data-name': name, 'data-kind': place ? 'place' : 'character', 'data-picture': pic ? pic.id : undefined, children: jsxs('button', { type: 'button', className: 'fss2-chip fw-b', 'data-testid': 'script-name-chip', 'aria-label': place ? `Place: ${name}` : undefined, title: place ? `Place · go to the heading` : `${name} · go to the first line`, onClick: () => onName(sid, place ? null : name), children: [
              pic ? jsx('span', { className: 'fss2-pic', children: jsx(FilmSuiteThumb, { ownerScope, item: pic, className: 'fss2-pic-img' }) }, 'p') : null,
              place ? jsx('span', { className: 'fss2-place-ic', role: 'img', 'aria-label': 'Place', children: jsx(FwIcon, { name: 'place' }) }, 'i') : null,
              jsx('span', { 'data-user-text': '1', children: name }, 'n')
            ] }) }, (place ? 'p:' : 'c:') + name)
          }) })
        : null }, 'here'),
    jsx(FwSection, { id: 'shots', icon: 'film', title: 'Shots', open: open('shots', shots.length > 0), onToggle: toggle('shots', shots.length > 0), testid: 'script-insp-shots-sec',
      value: shots.length ? String(shots.length) : 'none',
      children: shots.length ? jsx('ul', { className: 'fss2-ilist', 'data-testid': 'script-insp-shots', children: shots.map(shot => {
        const pic = primaryPicture(plan, items, shot.id, shotPicture) // w33-design GEM-210 (b): the margin's source (the shot record's pictures, then tagged items)
        return jsx('li', { children: jsxs('button', { type: 'button', className: 'fss2-ishot fw-b', 'data-testid': 'script-insp-shot', 'data-shot': shot.id, 'data-picture': pic ? pic.id : undefined, title: `Shot ${shot.number} · go there in the text`, onClick: () => onJumpShot(shot.id), children: [
          jsx('span', { className: cn('fss2-ishot-frame', !pic && 'is-empty'), 'data-testid': 'script-insp-shot-frame', children: pic ? jsx(FilmSuiteThumb, { ownerScope, item: pic, className: 'fss2-shot-img' }) : jsx(FwIcon, { name: 'image' }) /* w20-plan2 A4: the board's calm tile */ }, 'f'),
          jsx('span', { className: 'fss2-ishot-num', children: shot.number }, 'n'),
          jsx('span', { className: 'fss2-ishot-label', 'data-user-text': '1', children: shot.text }, 'l')
        ] }) }, shot.id)
      }) }) : null }, 'shots'),
    // "Lines N" (decision 16): the count as the section value; the list's name column = the longest name, max 96 px
    // (the NameList block's grid; its rows keep data-line and the two-line cut at a word).
    jsx(FwSection, { id: 'lines', icon: 'focus-text', title: 'Lines', open: open('lines', lines.length > 0), onToggle: toggle('lines', lines.length > 0), testid: 'script-insp-lines-head',
      value: lines.length ? String(lines.length) : 'none',
      children: lines.length ? jsx('ul', { className: 'fw-ins-list fss2-ilines', 'aria-label': 'Lines', 'data-testid': 'script-insp-lines', children: lines.map(line => {
        const tip = `${line.character}${line.direction ? ' ' + line.direction : ''}` // w39-p2-detail rule 3: never the line id
        return jsxs('li', { className: 'fw-ins-li fss2-iline', 'data-testid': 'script-insp-line', 'data-line': line.id, title: tip, children: [
          jsx('span', { className: 'fw-ins-li-n fss2-line-who', 'data-user-text': '1', title: tip, children: line.character }, 'w'),
          jsx(TwoLines, { className: 'fw-ins-li-t fss2-line-text', text: line.text }, 't')
        ] }, line.id)
      }) }) : null }, 'lines')
  ])
}

// w14-scr (GEM-086, board D-1 Tafel 1 H1): one row per version through the shared HistoryRow (icon column, what,
// time, the action on hover/focus; a dot while Hermes' version still has changes under review).
// Lane w39-p2-detail (rules 3 and 6): a stored route label ("write script", "import fountain sample") reads in sentence case
// with the format's own name (Fountain, Final Draft); every other label (the artist's, the agent's own) stays as written.
const SCRIPT_FORMATS = { fountain: 'Fountain', fdx: 'Final Draft' }
// w39-p2-detail2 (decided): an import reads "Imported Fountain · <file name>"; the sample's old name word "sample" is dropped.
function scriptRowWords(label) {
  const m = /^import (fountain|fdx)\b\s*(.*)$/.exec(label)
  if (m) { const file = m[2].trim(); return `Imported ${SCRIPT_FORMATS[m[1]]}${file && file !== 'sample' ? ' · ' + file : ''}` }
  return /^[a-z]/.test(label) ? label[0].toUpperCase() + label.slice(1) : label
}
function HistoryTab({ rows, current, onRestore, busy, review = null }) {
  if (rows === null) return jsx('div', { className: 'fw-insp-b fw-ins-b fss2-insp-pane', role: 'tabpanel', 'aria-busy': 'true' })
  return jsx('div', { className: 'fw-insp-b fw-ins-b fss2-insp-pane', role: 'tabpanel', children: jsx('ul', { className: 'fw-hist fss2-hist', 'data-testid': 'script-history', children: rows.slice(0, 100).map((r, k) => {
    const newest = r.revision === current
    const before = rows[k + 1]
    const act = newest ? (before ? { word: 'Undo', to: before.revision, tip: `Undo: back to version ${before.revision}` } : null) : { word: 'Restore', to: r.revision, tip: 'Bring this version back (Undo in this list takes it back)' }
    const label = scriptRowWords(String(r.label || 'Edit').replace(/^Hermes:\s*/, ''))
    const open = Boolean(review && review.revision === r.revision && r.by === 'hermes')
    return jsx(HistoryRow, { by: r.by === 'hermes' ? 'hermes' : 'artist', what: open ? review.what : jsx(WholeText, { forms: labelForms(label), testid: 'script-history-what' }), whatClass: 'fss2-hl', at: r.updated_at, revision: r.revision, testid: 'script-history-row', open, now: !act,
      tip: `${open ? review.what + ' · ' : ''}${label} · Version ${r.revision}`,
      action: act ? { word: act.word, title: act.tip, disabled: busy, onClick: () => onRestore(act.to), testid: 'script-history-act' } : null }, r.revision)
  }) }) })
}

// GEM-088 (board D-1 Tafel 4a, D4.script): the Script inspector on the shared blocks: the 36 px tab row (FwTabs,
// Scene · History) with Hide ✕ while it is a drawer, InspectorHead, FwSection. The frame is composed here from the
// blocks InspectorFrame uses (its tab test ids are fixed to `<testid>-tab-`; Script keeps script-insp-tab-*).
function Inspector({ data, sid, ownerScope, items, tab, onTab, history, onRestore, restoring, onSynopsis, onJumpShot, onName, review = null, onHide = null, shot = null, plan = null, onPlanWrite = null, els = null, onRename = null, previz = null }) {
  const tabs = shot ? SHOT_TABS : INSPECTOR_TABS
  if (tab === 'shot' && !shot) tab = 'scene'
  return jsx('aside', { className: 'fss2-insp', 'aria-label': 'Inspector', 'data-testid': 'script-inspector', 'data-scene': sid || undefined, 'data-tab': tab, children: jsxs('div', { className: 'fw-ins', children: [
    jsxs('div', { className: 'fw-dtabs fw-ins-row', children: [
      jsx(FwTabs, { label: 'Inspector', tabs: tabs.map(([id, word]) => ({ id, label: word, title: word })), value: tab, onChange: onTab, tabTestid: 'script-insp-tab-' }, 't'),
      jsx('span', { className: 'fw-grow' }, 'g'),
      onHide ? jsx(FwButton, { variant: 'ghost', icon: 'x', className: 'fw-dock-hide', 'data-testid': 'script-inspector-hide', 'aria-label': 'Hide the inspector', title: 'Hide the inspector (Ctrl+[)', onClick: onHide }, 'x') : null
    ] }, 'row'),
    jsx(FwSectionColumn().Provider, { value: true, children: tab === 'history' ? jsx(HistoryTab, { rows: history, current: data.revision, onRestore, busy: restoring, review }, 'h')
      : tab === 'shot' && previz ? previz() : tab === 'shot' ? jsx(ShotTab, { shot, sceneNumber: (data.derived && data.derived.numbers || {})[shot.scene], plan, items, ownerScope, onWrite: onPlanWrite, onRename, elementsSection: els ? jsx(ShotElements, { shotId: shot.id, rec: (plan && plan.shots && plan.shots[shot.id]) || { elements: [] }, els, onWrite: onPlanWrite, open: true, onToggle: () => {} }, 'se') : null }, 'shot:' + shot.id)
      : jsx(SceneTab, { data, sid: shot ? sid : (sid === undefined ? null : sid), ownerScope, items, onSynopsis, onJumpShot, onName, els, plan }, 's') }, 'b')
  ] }) })
}

// --- the shots at the margin (board E21 panel 1) --------------------------------------------------
// Each Shot line of the page has an entry beside the page at its height: the assigned picture as its
// frame (a Media picture tagged shot:<shot id>: assigned in Media, by Hermes, or the take kept from a
// "+ Frame" run) with the number <scene>.<n>; a shot without a picture shows only its number. Click
// opens the picture in Media. "Shots" in the toolbar shows or hides the margin (kept per profile).
const SHOTS_KEY = 'filmSuite.script.shots'
// ShotMargin (the shot list beside the page) lives in src/planning/shot-list.js (lane w20-plan item 3).

// --- + Frame (board E21 panel 5) ----------------------------------------------------------------
// "+ Frame" on a shot without picture opens Image Create with the prompt from the shot line and the scene
// heading (Image's own "Use these settings" handler, labelled Script · Scene n · Shot n.m). The run
// belongs to the shot (lane w6-link item 1): Image sends the shot id with every Generate, the job's
// studio.recipe/1 keeps it, and Keep (K) makes the kept picture the shot's picture on the backend (the
// same Media mark shot:<id> "Assign to shot…" writes), so a reload in between keeps the link. Item 3: the
// previous shot's kept frame of the same scene goes along as one reference (Image places it only when the
// chosen model has a reference slot). No assign button in Image. Hermes: script_frame.
function framePrompt(scene, shot) {
  const heading = headingOf(scene ? scene.text : '')
  const where = heading.replace(/^(?:INT\.?\/EXT|EXT\.?\/INT|I\/E|INT|EXT|EST)\.?\s+/i, '')
  const text = shot.text.charAt(0) + shot.text.slice(1).toLowerCase()
  return `${text}. ${where.charAt(0) + where.slice(1).toLowerCase()}.`.replace(/\s+-\s+/g, ', ')
}
/** The kept frame of the shot before this one in the same scene (its picture), or null. The page's own
 *  order (the editor's Shot lines) when it is open, else the last script read. */
function previousFrame(data, shot, items, order) {
  const shots = ((order && order.length ? order : (data.derived && data.derived.shots)) || []).filter(s => s.id && s.scene === shot.scene)
  const at = shots.findIndex(s => s.id === shot.id)
  if (at <= 0) return null
  const pic = shotPicture(items, shots[at - 1].id)
  return pic && pic.kept ? pic : null
}
function startFrame({ data, shot, existing = [], order = null }) {
  const scene = data.state.scenes[shot.scene]
  const sceneNumber = (data.derived && data.derived.numbers || {})[shot.scene] || ''
  const previous = previousFrame(data, shot, existing, order)
  $imageRestoreRequest.set({ prompt: framePrompt(scene, shot), render_spec: null, label: `Script · Scene ${sceneNumber} · Shot ${shot.number}`, shot_id: shot.id, reference: previous ? previous.id : null })
  $shotFrameHandOff.set({ shot_id: shot.id, label: `Script · Scene ${sceneNumber} · Shot ${shot.number}`, prompt: framePrompt(scene, shot) })
  requestPage('image')
  return { shot: shot.id, number: shot.number, prompt: framePrompt(scene, shot), opened: true, reference: previous ? previous.id : null }
}

// --- the Write surface ----------------------------------------------------------------------
function ScriptWrite({ project, projectRef, query, title, titleSource = '', visible, onError, onImport = null, importing = false, importAsk = null, importUndo = null }) {
  const data = query.data
  const deskRef = useRef(null)
  const editorRef = useRef(null)
  const [moveUndo, setMoveUndo] = useState(null) // {before, after}: the last move from the list or the strip
  // SCR-084 (w41-safe): an import over scenes is one step too: Undo brings the script before it back (the move's restore).
  useEffect(() => { if (importUndo) setMoveUndo(importUndo) }, [importUndo])
  // The import question closes on a click outside it (Esc and Cancel too), like the bar's menus.
  useEffect(() => {
    if (!importAsk) return undefined
    const doc = deskRef.current && deskRef.current.ownerDocument
    if (!doc) return undefined
    const away = event => { if (!(event.target && event.target.closest && event.target.closest('[data-testid="script-import-ask"]'))) importAsk.cancel() }
    doc.addEventListener('pointerdown', away, true)
    return () => doc.removeEventListener('pointerdown', away, true)
  }, [importAsk])
  const own = useRef({ revisions: new Set(), inflight: 0, seen: data.revision, waiting: false })
  const [caret, setCaret] = useState({ scene: null, element: '' })
  const [focus, setFocus] = useState(false)
  const viewRef = useRef(null)
  const [panel, setPanel] = useState(null)
  const { sidePanes, /* w17-pgem SCR-075 + w15-scr panes (script-panes.js) */ inspOpen, inspShown, setInspector } = useScriptInspector(viewRef, focus, panel, setPanel, live, liveChanged)
  const [typewriter, setTypewriter] = useState(() => storageGet(TYPEWRITER_KEY, false) === true)
  const [exporting, setExportingRaw] = useState(false)
  // One menu open at a time: Export…, View, the element switcher.
  const [menu, setMenu] = useState(null)
  const barRef = useBarPopovers() // w35-ui item 2 (critic run 3 #2): bar menus placed outside the bar's clip
  const setExporting = v => setExportingRaw(e => { const next = typeof v === 'function' ? v(e) : v; if (next) setMenu(null); return next })
  const openMenu = id => { setExportingRaw(false); setMenu(m => (m === id ? null : id)) }
  const pageSize = data.state && data.state.page_size === 'a4' ? 'a4' : 'letter'
  const [sizing, setSizing] = useState(false)
  const [note, setNote] = useState('')
  const [shotsOn, setShotsOn] = useState(() => storageGet(SHOTS_KEY, true) !== false)
  const [layoutTick, setLayoutTick] = useState(0)
  const [editorOn, setEditorOn] = useState(null)
  const [tab, setTab] = useState('scene')
  // w20-plan: the centre view (Write | Board) and the selected shot (Board click, inspector tab Shot).
  const [view, setView] = useState('write')
  const [shotSel, setShotSel] = useState(null)
  useEffect(() => { live.view = view; live.setView = setView; liveChanged() }, [view])
  useEffect(() => { live.shot = shotSel; liveChanged() }, [shotSel])
  const [history, setHistory] = useState(null)
  const [restoring, setRestoring] = useState(false)
  const ownerScope = imageOwnerScope(project)
  const shotFeed = useMediaFeed(ownerScope, { visible })
  const shotPlan = useShotPlan(projectRef, visible) // lane w20-plan: the one shot record (shot list, Board, shot details)
  const els = useElements(projectRef, visible) // lane w20-plan item 6: elements with versions
  const pvw = usePrevizWire({ data, plan: shotPlan.plan, live, view, shotSel, setShotSel: id => { setShotSel(id); setTab('shot') }, caretScene: caret.scene, projectRef, ownerScope, onPlanWrite: changes => shotPlan.write(changes), liveChanged }) // lane w20-plan2
  // A shot typed in this window is not in the last script read yet (the editor's own writes do not re-read):
  // its margin row (id, scene, text, number) stands in, so + Frame works on it at once.
  const frame = row => { const shot = ((data.derived && data.derived.shots) || []).find(s => s.id === row.id) || (row.id && row.scene && data.state.scenes[row.scene] ? { id: row.id, scene: row.scene, text: row.text, number: row.number } : null); return shot ? startFrame({ data, shot, existing: shotFeed.items || [], order: editorRef.current ? editorRef.current.shots() : null }) : null }
  live.frame = shotId => {
    const shot = ((data.derived && data.derived.shots) || []).find(s => s.id === shotId)
    if (!shot) return refuse('script_shot_unknown', 'No such shot in the script (continuo_script_read derived.shots).')
    if (primaryPicture(shotPlan.plan, shotFeed.items || [], shotId, shotPicture)) return refuse('script_shot_has_picture', 'This shot has a picture; + Frame is for a shot without one.')
    return ok(startFrame({ data, shot, existing: shotFeed.items || [], order: editorRef.current ? editorRef.current.shots() : null }))
  }
  useEffect(() => { storageSet(SHOTS_KEY, shotsOn); live.shots = shotsOn; live.setShots = setShotsOn; liveChanged() }, [shotsOn])

  // A write of this window: its revision is known before the push of it is looked at.
  const ownRest = async (url, opts) => {
    const writes = url !== '/projects/script/read'
    if (writes) own.current.inflight += 1
    try {
      const out = await rest(url, opts)
      if (writes && out && out.saved && typeof out.revision === 'number') own.current.revisions.add(out.revision)
      return out
    } finally { if (writes) own.current.inflight -= 1 }
  }

  useEffect(() => {
    const parent = deskRef.current
    if (!parent) return undefined
    let editor = null, gone = false
    void loadEditor().then(({ createScriptEditor }) => {
      if (gone) return
      let frame = 0
      const relayout = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; setLayoutTick(t => t + 1) }) }
      editor = createScriptEditor({ parent, rest: ownRest, projectRef, onCaret: c => { live.caret = c; setCaret(c); liveChanged() }, onLayout: relayout, onHandEdit: ids => { if (live.onHandEdit) live.onHandEdit(ids) } })
      editor.view.scrollDOM.addEventListener('scroll', relayout, { passive: true })
      editorRef.current = editor
      setEditorOn(editor)
      live.editor = editor
      editor.root.setAttribute('data-testid', 'script-page')
      if (live.typewriter) editor.actions.setTypewriter(true)
      return editor.load().then(() => { own.current.seen = Math.max(own.current.seen, editor.sync().revision); live.caret = editor.caret(); setCaret(live.caret); liveChanged() })
    }).catch(() => onError('The script could not be read.'))
    return () => { gone = true; if (!editor) return; if (live.editor === editor) live.editor = null; editor.destroy(); editorRef.current = null; setEditorOn(null); liveChanged() }
  }, [projectRef.project_id])

  // Someone else wrote (Hermes, another window): take it in. The editor's own writes do not bounce.
  const takeIn = async () => {
    const o = own.current, editor = editorRef.current
    if (!editor || !query.data) return
    if (o.inflight) { if (!o.waiting) { o.waiting = true; setTimeout(() => { o.waiting = false; void takeIn() }, 150) } return }
    const revision = query.data.revision
    if (revision <= o.seen) return
    let foreign = false
    for (let r = o.seen + 1; r <= revision; r++) if (!o.revisions.has(r)) foreign = true
    const before = o.seen
    o.seen = revision
    if (!foreign) return
    const state = query.data.state
    const want = (state.order || []).filter(id => typeof id === 'string' && state.scenes[id] && !state.scenes[id].omitted)
    const have = editor.fountain().map(s => s.scene).filter(Boolean)
    // The same scenes in the same order: the changed ones land (one undo step each, never under
    // the caret). Otherwise read the whole script again, unless a held conflict would be lost.
    if (JSON.stringify(want) === JSON.stringify(have) || editor.sync().held().length) await editor.refresh()
    else { const out = await editor.reload(); if (out && out.kept && o.seen === revision) o.seen = before } // SCR-079: kept page = revision unseen, retried next
  }
  useEffect(() => { void takeIn() }, [data.revision])
  // The page follows the document's page size (the View menu here, continuo_script_page_size for Hermes).
  useEffect(() => { if (editorOn) editorOn.actions.setPageSize(pageSize) }, [pageSize, editorOn])
  // Locked scene numbers on the sheet (SCR-060, pdf.py NUMBER_LEFT/RIGHT); unlocked: none.
  const lockedNumbers = data.state && data.state.numbers_locked ? ((data.derived && data.derived.numbers) || {}) : {}
  const lockedKey = JSON.stringify(lockedNumbers)
  useEffect(() => { if (editorOn) editorOn.actions.setNumbers(lockedNumbers) }, [lockedKey, editorOn])
  const choosePageSize = async size => {
    setMenu(null)
    if (size === pageSize || sizing) return
    setSizing(true)
    try {
      if (editorRef.current) await editorRef.current.flush()
      const current = Math.max(data.revision, editorRef.current ? editorRef.current.sync().revision : 0)
      const out = await ownRest('/projects/script/page-size', { method: 'POST', body: { project_ref: projectRef, expected_revision: current, by: 'artist', size }, timeoutMs: 20_000 }).catch(e => ({ error: { message: String((e && e.message) || e) } }))
      if (!out || out.error) { onError('The page size was not changed; the script changed meanwhile.'); return }
      await query.refetch()
      if (editorRef.current) { await editorRef.current.refresh(); own.current.seen = Math.max(own.current.seen, editorRef.current.sync().revision) }
    } finally { setSizing(false) }
  }
  // View > Lock scene numbers (script decision 17, SCR-069): script-numbers-lock.js (the route Hermes' verb uses).
  const lock = useNumbersLock({ data, editorRef, ownRest, projectRef, query, own, onError, setMenu })
  // A click outside an open menu closes it (Esc too, onKeyDown).
  useEffect(() => {
    if (!menu && !exporting) return undefined
    const doc = deskRef.current && deskRef.current.ownerDocument
    if (!doc) return undefined
    const away = event => { if (!(event.target && event.target.closest && event.target.closest('.fss2-menu'))) { setMenu(null); setExportingRaw(false) } }
    doc.addEventListener('pointerdown', away, true)
    return () => doc.removeEventListener('pointerdown', away, true)
  }, [menu, exporting])
  const pickElement = type => { setMenu(null); if (editorRef.current) { editorRef.current.actions.setElement(type); editorRef.current.view.focus() } }
  usePluginEvent('script.changed', payload => { if (payload.project_id === projectRef.project_id) void query.refetch() })
  const hermes = useHermesDid({ data, projectRef, ownRest, editorRef, own, query, live, liveChanged, editorOn, layoutTick })

  // Focus mode, typewriter, export: the same handlers for the buttons, the keys, the palette and Hermes.
  useEffect(() => {
    live.focus = focus; live.setFocus = setFocus; liveChanged()
    if (focus && editorRef.current) editorRef.current.view.focus()
  }, [focus])
  useEffect(() => {
    live.typewriter = typewriter; live.setTypewriter = setTypewriter; liveChanged()
    storageSet(TYPEWRITER_KEY, typewriter)
    if (editorRef.current) editorRef.current.actions.setTypewriter(typewriter)
  }, [typewriter])
  const exportAs = async format => {
    setExporting(false)
    const out = await rest('/projects/script/export', { method: 'POST', body: { project_ref: projectRef, format }, timeoutMs: 60_000 }).catch(e => ({ error: { message: String((e && e.message) || e) } }))
    if (!out || out.error) { onError((out && out.error && out.error.message) || 'The export did not work.'); return refuse('script_export_failed', 'The export did not work.') }
        setNote(`${EXPORT_LABEL[format]} exported${out.pages ? ` · ${out.pages} ${out.pages === 1 ? 'page' : 'pages'}` : ''}`)
    return ok({ file: out.file, format, pages: out.pages ?? null, revision: out.revision })
  }
  live.exportAs = exportAs
  useEffect(() => { live.visible = visible; liveChanged(); return () => { live.visible = false } }, [visible])
  useEffect(() => (visible ? contribute(paletteRows()) || undefined : undefined), [visible])

  const onKeyDown = event => {
    if (modKey(event) && event.shiftKey && !event.altKey && event.code === 'KeyD') { event.preventDefault(); setFocus(f => !f); return }
    // Ctrl+Z with nothing left in the editor's own history: the last scene move (the editor reads the moved script anew).
    if (modKey(event) && !event.shiftKey && !event.altKey && event.code === 'KeyZ' && !event.defaultPrevented && moveLive) { event.preventDefault(); void undoMove(); return }
    if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key === '[') { event.preventDefault(); setInspector(!inspShown); return }
    if (event.key === 'Escape' && !event.defaultPrevented) {
      if (panel || exporting || menu) { setPanel(null); setExporting(false); setMenu(null); return }
      if (focus) { event.preventDefault(); setFocus(false) }
    }
  }
  // History (item 3): the kept revisions while the tab is open, read again after every revision.
  useEffect(() => {
    if (tab !== 'history') return undefined
    let gone = false
    void rest('/projects/script/revisions', { method: 'POST', body: { project_ref: projectRef }, timeoutMs: 20_000 })
      .then(out => { if (!gone) setHistory(out && Array.isArray(out.revisions) ? out.revisions : []) }).catch(() => { if (!gone) setHistory([]) })
    return () => { gone = true }
  }, [tab, data.revision, projectRef.project_id])
  const restoreTo = async target => {
    if (restoring) return
    setRestoring(true)
    try {
      if (editorRef.current) await editorRef.current.flush()
      const current = Math.max(data.revision, editorRef.current ? editorRef.current.sync().revision : 0)
      const out = await ownRest('/projects/script/restore', { method: 'POST', body: { project_ref: projectRef, expected_revision: current, by: 'artist', revision: target }, timeoutMs: 30_000 }).catch(e => ({ error: { message: String((e && e.message) || e) } }))
      if (!out || out.error) { onError('That version could not be brought back; the script changed meanwhile.'); return }
      setNote(`Back to version ${target}`)
      await query.refetch()
      if (editorRef.current) { await editorRef.current.reload(); own.current.seen = Math.max(own.current.seen, editorRef.current.sync().revision) }
    } finally { setRestoring(false) }
  }
  const jumpShot = id => { setPanel(null); if (editorRef.current && editorRef.current.actions.goToShot(id)) editorRef.current.view.focus() }
  const jump = sid => { setPanel(null); if (editorRef.current && editorRef.current.actions.goToScene(sid)) editorRef.current.view.focus() }
  // An inspector chip: the character's first cue in the scene (the place: the heading).
  const jumpName = (sid, name) => { setPanel(null); const ed = editorRef.current; if (!ed) return; if (name ? ed.actions.goToCue(sid, name) : ed.actions.goToScene(sid)) ed.view.focus() }
  // A move (one scene from the list, the selected scenes from the strip) is one step: the revision before it is kept, and
  // Undo (button or Ctrl+Z, when the editor has nothing of its own to undo) brings exactly that revision back while no
  // other change came after the move.
  const move = async (sids, at) => {
    if (editorRef.current) await editorRef.current.flush()
    const before = Math.max(data.revision, editorRef.current ? editorRef.current.sync().revision : 0)
    const out = await ownRest('/projects/script/move', { method: 'POST', body: { project_ref: projectRef, expected_revision: before, by: 'artist', items: Array.isArray(sids) ? sids : [sids], at }, timeoutMs: 20_000 }).catch(e => ({ error: { message: String((e && e.message) || e) } }))
    if (!out || out.error) { onError('The scene could not be moved; the script changed meanwhile.'); return }
    setMoveUndo(out.saved && typeof out.revision === 'number' ? { before, after: out.revision } : null)
    await query.refetch()
    // The page follows the move (p12-scrb item 2): the caret and the view go to the first moved scene, the same as
    // clicking its cell (charter script: list, strip, inspector and page show the same scene).
    if (editorRef.current) { await editorRef.current.reload(); editorRef.current.actions.goToScene(Array.isArray(sids) ? sids[0] : sids) }
  }
  const undoMove = async () => {
    const step = moveUndo
    if (!step) return false
    setMoveUndo(null)
    const out = await ownRest('/projects/script/restore', { method: 'POST', body: { project_ref: projectRef, expected_revision: step.after, by: 'artist', revision: step.before }, timeoutMs: 30_000 }).catch(e => ({ error: { message: String((e && e.message) || e) } }))
    if (!out || out.error) { onError('The move could not be undone; the script changed meanwhile.'); return false }
    await query.refetch()
    if (editorRef.current) { await editorRef.current.reload(); own.current.seen = Math.max(own.current.seen, editorRef.current.sync().revision) }
    return true
  }
  // w20-plan item 4 (planning board panel 2): "+ Shot" appends one Shot line to the scene through the scene's own write
  // route (the same Shot lines feed the page, the shot list and the Board); the new shot comes back selected.
  const addShot = async sid => {
    if (editorRef.current) await editorRef.current.flush()
    const fresh = (await query.refetch()).data || data
    const scene = fresh.state && fresh.state.scenes[sid]
    if (!scene) return null
    const out = await ownRest('/projects/script/scene/write', { method: 'POST', body: { project_ref: projectRef, expected_revision: fresh.revision, by: 'artist', scene: sid, text: scene.text.replace(/\s+$/, '') + '\n\nANGLE ON\n' }, timeoutMs: 20_000 }).catch(e => ({ error: { message: String((e && e.message) || e) } }))
    if (!out || out.error) { onError('The shot was not added; the scene changed meanwhile.'); return null }
    const after = (await query.refetch()).data || data
    if (editorRef.current) { await editorRef.current.reload(); own.current.seen = Math.max(own.current.seen, editorRef.current.sync().revision) }
    const mine = ((after.derived && after.derived.shots) || []).filter(s => s.scene === sid)
    const made = mine[mine.length - 1]
    if (made) { setShotSel(made.id); setTab('shot') }
    return made ? made.id : null
  }
  const selectShot = id => { setShotSel(id); setTab('shot'); if (!inspShown) setInspector(true) }
  live.selectShot = id => (((data.derived && data.derived.shots) || []).some(s => s.id === id) ? (selectShot(id), ok({ shot: id })) : refuse('script_shot_unknown', 'No such shot in the script (continuo_script_read derived.shots).'))
  const synopsis = async (sid, text) => {
    const out = await ownRest('/projects/script/scene/write', { method: 'POST', body: { project_ref: projectRef, expected_revision: Math.max(data.revision, editorRef.current ? editorRef.current.sync().revision : 0), by: 'artist', scene: sid, synopsis: text }, timeoutMs: 20_000 }).catch(e => ({ error: { message: String((e && e.message) || e) } }))
    if (!out || out.error) { onError('The summary was not saved; the scene changed meanwhile.'); return }
    void query.refetch()
  }

  const rows = listRows(data)
  void layoutTick // Undo/Redo follow the editor's history (every change relayouts)
  // A change after the move (the hand, Hermes) ends its undo step: Undo then belongs to the editor again.
  const moveLive = Boolean(moveUndo && data.revision <= moveUndo.after && !(editorOn && editorOn.undoDepth() > 0))
  const canUndo = Boolean(editorOn && (editorOn.undoDepth() > 0 || moveLive)), canRedo = Boolean(editorOn && editorOn.redoDepth() > 0)
  const elementNow = caret.element || 'action'
  const runImport = from => { if (editorRef.current) void editorRef.current.flush().then(() => onImport(from)); else onImport(from) }
  const exportItems = ['pdf', 'fountain', 'fdx'].map(f => jsx('button', { type: 'button', role: 'menuitem', className: 'fss2-item fw-b', 'data-format': f, onClick: () => { setMenu(null); void exportAs(f) }, children: EXPORT_LABEL[f] }, f))
  const viewItems = [
    jsxs('button', { type: 'button', role: 'menuitemcheckbox', 'aria-checked': shotsOn, className: 'fss2-item fss2-item-row fw-b', 'data-testid': 'script-shots-toggle', 'data-view': 'shots', title: 'Shots at the margin', onClick: () => { setMenu(null); setShotsOn(v => !v) }, children: [jsx('span', { children: 'Shots' }, 'l'), jsx('span', { className: 'fss2-check', 'aria-hidden': 'true', children: shotsOn ? '✓' : '' }, 'c')] }, 'sh'),
    jsxs('button', { type: 'button', role: 'menuitemcheckbox', 'aria-checked': typewriter, className: 'fss2-item fss2-item-row fw-b', 'data-testid': 'script-typewriter', 'data-view': 'typewriter', title: 'Typewriter scrolling', onClick: () => { setMenu(null); setTypewriter(t => !t) }, children: [jsx('span', { children: 'Typewriter' }, 'l'), jsx('span', { className: 'fss2-check', 'aria-hidden': 'true', children: typewriter ? '✓' : '' }, 'c')] }, 'tw'),
    lock.item,
    jsx('div', { className: 'fss2-pop-label', role: 'presentation', children: 'Page size' }, 'psl'),
    ...['letter', 'a4'].map(size => jsxs('button', { type: 'button', role: 'menuitemradio', 'aria-checked': pageSize === size, disabled: sizing, className: 'fss2-item fss2-item-row fw-b', 'data-testid': 'script-page-size', 'data-size': size, title: `Page size ${PAGE_SIZE_LABEL[size]}`, onClick: () => void choosePageSize(size), children: [jsx('span', { children: PAGE_SIZE_LABEL[size] }, 'l'), jsx('span', { className: 'fss2-check', 'aria-hidden': 'true', children: pageSize === size ? '✓' : '' }, 'c')] }, size))
  ]
  return jsxs('div', { ref: viewRef, style: sidePanes.style, className: cn('fss2-write', focus && 'is-focus', panel && 'has-panel is-' + panel, sidePanes.three && !inspOpen && 'no-insp'), 'data-testid': 'script-view', 'data-revision': data.revision, 'data-focus': focus ? 'true' : 'false', onKeyDown, children: [
    jsxs('div', { ref: barRef, className: 'fss2-top', role: 'toolbar', 'aria-label': 'Script', 'data-testid': 'script-toolbar', children: [
      jsx('button', { type: 'button', className: 'fw-btn fw-btn-ghost fw-btn-icon fss2-narrow', 'aria-pressed': panel === 'scenes', onClick: () => setPanel(p => (p === 'scenes' ? null : 'scenes')), 'data-testid': 'script-show-scenes', 'aria-label': 'Scenes', title: 'Scenes', children: jsx(FwIcon, { name: 'panel-l' }) }, 'ls'),
      jsxs('span', { className: 'fss2-lead', children: [
        jsx('span', { className: 'fss2-page-name', 'data-testid': 'script-page-name', children: 'Script' }, 'pn'),
        jsx('span', { className: 'fss2-title', 'data-testid': 'script-title', 'data-user-text': '1', title: title || 'Untitled', children: title ? titleRuns(titleSource || title) : 'Untitled' }, 't'),
        // w35-ui GEM-214 (maintainer review): no page count in the header ("too much info here"); the scene list counts scenes,
        // each scene row its length, Hermes reads derived.pages. Write / Board stay where they are (a board decision).
        note ? jsx('span', { className: 'fss2-count fss2-note', 'data-testid': 'script-export-note', title: 'In the project folder: exports/script', children: note }, 'note') : null
      ] }, 'lead'),
      // w20-plan (planning board round 2, variant A): Write | Board as one segmented control after the document name.
      jsx(FwSeg, { label: 'View', testid: 'script-views', className: 'fpl-views', value: view, onChange: v => { setView(v); if (v === 'write') setShotSel(null) }, options: [{ id: 'write', label: 'Write', title: 'Write', attrs: { 'data-testid': 'script-view-write', className: 'fw-b' } }, { id: 'board', label: 'Board', title: 'Board', attrs: { 'data-testid': 'script-view-board', className: 'fw-b' } }, { id: 'previz', label: 'Previz', title: 'Previz', attrs: { 'data-testid': 'script-view-previz', className: 'fw-b' } }] }, 'views'),
      jsx('span', { className: 'fss2-gap' }, 'g'),
      // Groups by space only (charter decision 5): Element | Undo Redo | Import… Export | View Focus; at <= 900 px the
      // last two groups fold into More (⋯). Frames only on the value field; actions are frameless (the Image bar idiom).
      view !== 'write' ? null /* w20-plan: the element field acts on the sheet only */ : jsxs('span', { className: 'fss2-menu fss2-grp', 'data-group': 'element', children: [
        jsxs('button', { type: 'button', className: 'fw-btn fw-btn-field fss2-elem', 'aria-expanded': menu === 'element', 'aria-haspopup': 'menu', 'aria-label': `Element: ${ELEMENT_LABEL[elementNow] || 'Action'}`, disabled: !editorOn, onMouseDown: e => e.preventDefault(), onClick: () => openMenu('element'), 'data-testid': 'script-element', 'data-element': elementNow, title: 'Element (Alt+1…7)', children: [
          // Every label stacked in one grid cell (only the current one visible): the field is as wide as the widest
          // label and never jumps when the element changes.
          // (the other labels as CSS content: the field's text stays the current element's name).
          jsx('span', { className: 'fss2-elem-v', children: ALT_DIGIT.map(type => (type === elementNow ? jsx('span', { className: 'fss2-elem-t', children: ELEMENT_LABEL[type] }, type) : jsx('span', { className: 'fss2-elem-t is-ghost', 'aria-hidden': 'true', 'data-label': ELEMENT_LABEL[type] }, type))) }, 'v'),
          jsx(FwIcon, { name: 'chev', className: 'fss2-chev' }, 'c')
        ] }, 'b'),
        menu === 'element' ? jsx('div', { className: 'fss2-pop fss2-pop-left', role: 'menu', 'data-testid': 'script-element-menu', children: ALT_DIGIT.map((type, i) => jsxs('button', { type: 'button', role: 'menuitemradio', 'aria-checked': elementNow === type, className: 'fss2-item fss2-item-row fw-b', 'data-element': type, onMouseDown: e => e.preventDefault(), onClick: () => pickElement(type), children: [jsx('span', { children: ELEMENT_LABEL[type] }, 'l'), jsx('span', { className: 'fss2-key', children: `Alt+${i + 1}` }, 'k')] }, type)) }, 'm') : null
      ] }, 'el'),
      jsxs('span', { className: 'fss2-grp', 'data-group': 'history', children: [
        // w36-disabled GEM-204: the shared FwButton keeps an off Undo / Redo focusable and names why.
        jsx(FwButton, { variant: 'ghost', icon: 'undo', className: 'fw-btn-icon', disabled: !canUndo, disabledReason: canUndo ? '' : !editorOn ? 'Undo · The script is not open for writing' : 'Undo · Nothing to undo', onClick: () => { if (!editorRef.current) return; if (moveLive) void undoMove(); else editorRef.current.actions.undo(); editorRef.current.view.focus() }, 'data-testid': 'script-undo', 'aria-label': 'Undo', title: `Undo (${modChord('Z')})` }, 'u'),
        jsx(FwButton, { variant: 'ghost', icon: 'redo', className: 'fw-btn-icon', disabled: !canRedo, disabledReason: canRedo ? '' : !editorOn ? 'Redo · The script is not open for writing' : 'Redo · Nothing to redo', onClick: () => { if (editorRef.current) { editorRef.current.actions.redo(); editorRef.current.view.focus() } }, 'data-testid': 'script-redo', 'aria-label': 'Redo', title: 'Redo (Ctrl+Y)' }, 'r')
      ] }, 'hist'),
      // w15-scr (GEM-084, DESIGN.md §2 Bar; Final Draft 13 keeps Import/Export in its File menu): the document actions
      // are one quiet File menu, never two bar buttons with the weight of the frequent ones.
      jsxs('span', { className: 'fss2-grp fss2-wide', 'data-group': 'file', children: [
        jsxs('span', { className: 'fss2-menu', children: [
          jsxs('button', { type: 'button', className: 'fw-btn fw-btn-ghost fss2-menu-btn', 'aria-expanded': menu === 'file' || exporting, 'aria-haspopup': 'menu', onClick: () => openMenu('file'), 'data-testid': 'script-file', title: 'File: Import, Export', children: [jsx('span', { children: 'File' }, 't'), jsx(FwIcon, { name: 'chev', className: 'fss2-chev' }, 'c')] }, 'b'),
          menu === 'file' || exporting ? jsxs('div', { className: 'fss2-pop', role: 'menu', 'data-testid': 'script-file-menu', children: [
            onImport ? jsx('button', { type: 'button', role: 'menuitem', className: 'fss2-item fw-b', disabled: importing, 'data-testid': 'script-import', onClick: () => { setMenu(null); runImport('file') }, children: importing ? 'Importing…' : 'Import…' }, 'im') : null,
            jsx('div', { className: 'fss2-pop-label', role: 'presentation', children: 'Export' }, 'xl'),
            jsx('div', { role: 'group', 'aria-label': 'Export', 'data-testid': 'script-export-menu', className: 'fss2-pop-grp', children: exportItems }, 'x')
          ] }, 'm') : null,
          importAsk && importAsk.from === 'file' ? importAsk.el : null
        ] }, 'x')
      ] }, 'file'),
      jsxs('span', { className: 'fss2-grp fss2-wide', 'data-group': 'view', children: [
        jsxs('span', { className: 'fss2-menu', children: [
          jsxs('button', { type: 'button', className: 'fw-btn fw-btn-ghost fss2-menu-btn', 'aria-expanded': menu === 'view', 'aria-haspopup': 'menu', onClick: () => openMenu('view'), 'data-testid': 'script-view-menu-button', title: 'View: shots, typewriter, page size', children: [jsx('span', { children: 'View' }, 't'), jsx(FwIcon, { name: 'chev', className: 'fss2-chev' }, 'c')] }, 'b'),
          menu === 'view' ? jsx('div', { className: 'fss2-pop', role: 'menu', 'data-testid': 'script-view-menu', children: viewItems }, 'm') : null,
          menu === 'unlock' ? lock.ask : null
        ] }, 'v'),
        jsx('button', { type: 'button', className: 'fw-btn fw-btn-ghost fw-btn-icon', 'aria-pressed': focus, onClick: () => setFocus(true), 'data-testid': 'script-focus', 'aria-label': 'Focus', title: 'Focus (Ctrl+Shift+D)', children: jsx(FwIcon, { name: 'focus-text' }) }, 'f')
      ] }, 'view'),
      // <= 900 px: Import…, Export, View and Focus in one menu (the same handlers, the same test ids inside).
      jsxs('span', { className: 'fss2-menu fss2-grp fss2-more', 'data-group': 'more', children: [
        jsx('button', { type: 'button', className: 'fw-btn fw-btn-ghost fw-btn-icon', 'aria-expanded': menu === 'more', 'aria-haspopup': 'menu', 'aria-label': 'More', onClick: () => openMenu('more'), 'data-testid': 'script-more', title: 'More: Import, Export, View, Focus', children: jsx(FwIcon, { name: 'more' }) }, 'b'),
        menu === 'unlock-more' ? lock.ask : null,
        importAsk && importAsk.from === 'more' ? importAsk.el : null,
        menu === 'more' ? jsxs('div', { className: 'fss2-pop', role: 'menu', 'data-testid': 'script-more-menu', children: [
          onImport ? jsx('button', { type: 'button', role: 'menuitem', className: 'fss2-item fw-b', disabled: importing, 'data-testid': 'script-more-import', onClick: () => { setMenu(null); runImport('more') }, children: importing ? 'Importing…' : 'Import…' }, 'im') : null,
          jsx('div', { className: 'fss2-pop-label', role: 'presentation', children: 'Export' }, 'xl'),
          jsx('div', { role: 'group', 'aria-label': 'Export', 'data-testid': 'script-export-menu', className: 'fss2-pop-grp', children: exportItems }, 'x'),
          jsx('div', { className: 'fss2-pop-label', role: 'presentation', children: 'View' }, 'vl'),
          jsx('div', { role: 'group', 'aria-label': 'View', 'data-testid': 'script-view-menu', className: 'fss2-pop-grp', children: viewItems }, 'v'),
          jsxs('button', { type: 'button', role: 'menuitem', className: 'fss2-item fss2-item-row fw-b', 'data-testid': 'script-more-focus', onClick: () => { setMenu(null); setFocus(true) }, children: [jsx('span', { children: 'Focus' }, 'l'), jsx('span', { className: 'fss2-key', children: modChord('Shift+D') }, 'k')] }, 'f')
        ] }, 'm') : null
      ] }, 'more'),
          jsx('button', { type: 'button', className: 'fw-btn fw-btn-ghost fw-btn-icon fss2-narrow fss2-insp-btn', 'aria-pressed': inspShown, onClick: () => setInspector(!inspShown), 'data-testid': 'script-show-scene', 'aria-label': 'Scene inspector', title: 'Scene inspector: Scene · History (Ctrl+[)', children: jsx(FwIcon, { name: 'panel-r' }) }, 'ss')
    ] }, 'top'),
    jsx(SceneList, { rows, current: caret.scene, onJump: jump, onMove: (sid, at) => void move(sid, at), review: hermes.reviewScenes }, 'list'),
    jsx('div', { className: 'fss2-desk', ref: deskRef, hidden: view !== 'write', 'data-element': caret.element || '' }, 'desk'), pvw.centre(Boolean(hermes.entry || pvw.hasLine)), pvw.line,
    view === 'board' ? jsx(ShotBoard, { data, plan: shotPlan.plan, items: shotFeed.items || [], ownerScope, fallback: shotPicture, selected: shotSel, onSelect: selectShot,
      onDropPicture: (id, item) => void shotPlan.write([{ shot: id, pictures_ops: [{ op: 'add', item }] }]) /* w20-plan2: an op, never the whole list */,
      onMove: (sid, order) => void shotPlan.write([], { scene: sid, order }), onAddShot: sid => void addShot(sid), line: Boolean(hermes.entry) }, 'board') : null,
    hermes.entry && !pvw.hasLine ? jsx(HermesDidLine, { entry: hermes.entry, busy: hermes.busy, error: hermes.error, onUndoAll: hermes.undoAll, onAcceptAll: hermes.acceptAll, onGo: hermes.go }, 'hermes') : null,
    hermes.entry && view === 'write' /* w20-plan: the ✕/✓ sit on the sheet's text, never over Board cards */ ? jsx(ChangeActions, { editor: editorOn, entry: hermes.entry, busy: hermes.busy, onUndo: () => hermes.undoOne(), onAccept: () => hermes.accept(), tick: layoutTick }, 'rev') : null,
    focus ? null : jsx(SceneStrip, { rows, current: caret.scene, onMove: (sids, at) => void move(sids, at), shots: (data.derived && data.derived.shots) || [], items: shotFeed.items || [], plan: shotPlan.plan, ownerScope, onJump: jump }, 'strip'),
    shotsOn && !focus && view === 'write' ? jsx(ShotMargin, { editor: editorOn, data, items: shotFeed.items || [], ownerScope, tick: layoutTick, onFrame: row => void frame(row), plan: shotPlan.plan, fallback: shotPicture }, 'shots') : null,
    jsx(Inspector, { data, previz: pvw.on ? pvw.inspector : null, sid: view === 'board' && !shotSel ? null : caret.scene /* w20-plan: on the Board nothing selected = the script (its elements) */, ownerScope, items: shotFeed.items || [], tab, onTab: setTab, history, review: hermes.review, onRestore: target => void restoreTo(target), restoring, onSynopsis: (sid, text) => void synopsis(sid, text), onJumpShot: jumpShot, onName: jumpName, onHide: () => setInspector(false), shot: ((data.derived && data.derived.shots) || []).find(s => s.id === shotSel) || null, plan: shotPlan.plan, onPlanWrite: changes => void shotPlan.write(changes), els, onRename: (shot, text) => renameShotLine({ shot, text, editorRef, query, ownRest, projectRef, own }) }, 'insp'),
    ...sidePanes.splitters
  ] })
}

const scriptLiveHandle = () => live // lane w20-plan2: the hidden Previz normal-clip seam (script-previz-hook.js)
export { SCRIPT_WRITE_CSS, ScriptWrite, eighthsText, listRows, runScriptAction, scriptCommands, scriptLiveHandle, scriptLiveState, useScriptLive };
