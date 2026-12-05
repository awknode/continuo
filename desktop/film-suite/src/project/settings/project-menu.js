// Lane p5d-frm item 3 (FRM-004, PRJ-003; frame decision 2, project decisions 2 + 4): the bar's project menu and the
// Project settings sheet. The name in the bar opens a short menu (Hermes menu look: up to five recent projects with
// the open one marked neutral, then New project…, Open folder…, Project settings…, All projects = Start). Project
// settings shows the project's name, its folder, its one output folder (Change… / Reset, the artist's hand only:
// PUT /projects/settings/output, refused for Hermes like a folder approval) and its approved folders (read-only;
// Media owns approval). Esc closes either and focus returns to the project name in the bar.
import { usePluginEvent } from "../../shared/api/plugin-events.js";
import { rest, revealPath } from "../../shared/api/runtime.js";
import { pickPaths } from "../../shared/util/paths/is-url.js";
import { musicProjectRef } from "../context/project-state-keys.js";
import { PROJECT_OUTPUT_CSS, ProjectOutputRefusal } from "./project-output.js";
import { applyProjectName, openDirectory, openRecent, refuseWhileBusy } from "../session/project-session.js";
import { useEffect, useLayoutEffect, useRef, useState } from "../../shared/util/react.js";
import { cn } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";

const PROJECT_MENU_RECENT = 5
const guarded = action => () => { void refuseWhileBusy().then(busy => { if (!busy) return action() }) }

// Rows are divs, not <li>: an <li>'s numeric value property is not text (the page's text readers expect strings).
// Esc closes (focus back to the bar's name); a click outside closes once it has landed.
function useDismiss(ref, anchorRef, onClose) {
  useEffect(() => {
    // The click that opened this surface (e.g. "Project settings…" in the menu) is still bubbling to the document
    // when the surface mounts: only a click that started after the mount closes it.
    const opened = performance.now()
    // A value field with an unapplied edit takes its own Esc (revert) first (lane p6-name).
    const onKey = event => { if (event.key === 'Escape') { if (event.target && event.target.dataset && event.target.dataset.dirty === 'true') return; event.stopPropagation(); event.preventDefault(); onClose(true) } }
    const onDown = event => { if (event.timeStamp < opened || !(event.target && event.target.isConnected)) return; const node = ref.current; if (!node || node.contains(event.target) || (anchorRef.current && anchorRef.current.contains(event.target))) return; onClose(false) }
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('click', onDown)
    return () => { document.removeEventListener('keydown', onKey, true); document.removeEventListener('click', onDown) }
  }, [onClose])
}

function ProjectMenu({ project, anchorRef, onClose, onAll, onSettings }) {
  const ref = useRef(null)
  const [recent, setRecent] = useState(null)
  useDismiss(ref, anchorRef, onClose)
  useEffect(() => {
    let live = true
    Promise.resolve(rest('/projects/recent', { method: 'GET', timeoutMs: 30_000 }))
      .then(out => { if (live) setRecent(Array.isArray(out && out.projects) ? out.projects : []) })
      .catch(() => { if (live) setRecent([]) })
    return () => { live = false }
  }, [])
  useEffect(() => { const first = ref.current && ref.current.querySelector('[role^="menuitem"]:not([aria-disabled="true"])'); if (first) first.focus() }, [recent === null])
  const currentId = project ? project.project_id : ''
  const rows = (recent || []).slice(0, PROJECT_MENU_RECENT)
  const run = action => () => { onClose(false); action() }
  const onKeyDown = event => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    const items = [...ref.current.querySelectorAll('[role^="menuitem"]:not([aria-disabled="true"])')]
    const at = items.indexOf(document.activeElement)
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : event.key === 'ArrowDown' ? (at + 1) % items.length : (at - 1 + items.length) % items.length
    if (items[next]) { event.preventDefault(); items[next].focus() }
  }
  // Lane p5e-frm item 3 (FRM-038, frame decision 10): the Hermes menu idiom. Recent rows are menuitemradio rows with a
  // check column (the open project carries the check glyph and aria-checked) and the project's item count as
  // secondary text (GET /projects/recent item_count); the other rows keep the check column empty so labels align.
  const item = (key, label, onClick, extra = {}) => jsxs('button', {
    type: 'button', role: extra.radio ? 'menuitemradio' : 'menuitem', className: cn('fpm-i fw-b', extra.current && 'is-current'), 'data-testid': 'project-menu-' + key,
    'aria-checked': extra.radio ? (extra.current ? 'true' : 'false') : undefined,
    'aria-current': extra.current ? 'true' : undefined, 'aria-disabled': extra.disabled ? 'true' : undefined, title: extra.title || label,
    onClick: extra.disabled ? undefined : onClick, tabIndex: -1,
    children: [
      jsx('span', { className: 'fpm-ck', 'aria-hidden': 'true', children: extra.current ? jsx('svg', { viewBox: '0 0 16 16', children: jsx('path', { d: 'M3.5 8.5l3 3 6-7' }) }) : null }, 'ck'),
      jsx('span', { className: 'fpm-t', 'data-user-text': extra.user ? '1' : undefined, children: label }, 't'),
      extra.meta ? jsx('span', { className: 'fpm-m', 'data-testid': 'project-menu-count', children: extra.meta }, 'm') : null
    ]
  }, key)
  const countText = p => (Number.isInteger(p.item_count) ? `${p.item_count} ${p.item_count === 1 ? 'item' : 'items'}` : '')
  return jsxs('div', { ref, className: 'fpm', role: 'menu', 'aria-label': 'Project', 'data-testid': 'project-menu', 'data-ready': recent === null ? 'false' : 'true', onKeyDown, children: [
    ...rows.map(p => item('recent-' + p.project_id, p.name, run(guarded(() => p.project_id === currentId ? null : openRecent(p))), { radio: true, current: p.project_id === currentId, user: true, meta: countText(p), disabled: p.available === false, title: p.project_id === currentId ? `${p.name} · open now` : `Open ${p.name}` })),
    rows.length ? jsx('div', { className: 'fpm-sep', role: 'separator' }, 'sep') : null,
    item('new', 'New project…', run(() => { onAll(); guarded(() => openDirectory(true))() }), { title: 'Pick a folder for a new project' }),
    item('open', 'Open folder…', run(guarded(() => openDirectory(false))), { title: 'Open a folder that holds a project' }),
    item('settings', 'Project settings…', run(onSettings), { disabled: !project, title: project ? 'Project settings' : 'Loose work has no project settings' }),
    jsx('div', { className: 'fpm-sep', role: 'separator' }, 'sep2'),
    item('all', 'All projects', run(onAll), { title: 'Start' })
  ] })
}

// Lane p5e-frm item 4 (PRJ-012, project decision 9): Project settings is a sheet, not a floating box. It sits centred
// over a scrim that covers the suite pane (Hermes dialog look, radius 2-4), width 560 px or the pane minus 32; Esc or a
// click on the scrim closes it and focus returns to the project name. Paths are cut in the middle (drive…leaf folder,
// MidPath) with the full path as tooltip; Show in Explorer, Copy path, Change… and Reset are ghost actions in the
// action tone (secondary ink, 600, hover = neutral fill); Reset only when the output folder differs from the default.
// Lane p6-name (PRJ-013/014, decision 10): the name is a value field (Enter applies via POST /projects/rename, the same
// route as Hermes' continuo_project_rename; Esc reverts; the folder is never renamed). File names = the project's one
// naming template (PUT /projects/settings/naming, Hermes: continuo_project_naming_write) with the next real name under
// it, live while typing; Reset only when changed. Folders inside the project show relative (‹Project›\output), the
// full path as tooltip and on Copy path; only the project folder itself shows its path (middle-cut).
const NAME_TOKENS = ['project', 'page', 'scene', 'take', 'date']
function templateExample(template, tokens) {
  const t = String(template || '').trim()
  if (!t || !tokens) return { text: '', error: '' }
  const unknown = (t.match(/\{([^{}]*)\}/g) || []).map(x => x.slice(1, -1)).find(x => !NAME_TOKENS.includes(x))
  if (unknown !== undefined) return { text: '', error: `Unknown token {${unknown}}` }
  if (!t.includes('{take}') && !t.includes('{date}')) return { text: '', error: 'Needs {take} or {date}' }
  if (/[<>:"/\\|?*]/.test(t.replace(/\{[a-z]+\}/g, ''))) return { text: '', error: 'A file name cannot hold < > : " / \\ | ? *' }
  return { text: t.replace(/\{([a-z]+)\}/g, (_m, k) => tokens[k] || '') + '.png', error: '' }
}
function relativeTo(root, path, name) {
  if (!root || !path) return null
  const norm = p => String(p).replace(/[\\/]+$/, '')
  const r = norm(root), p = norm(path)
  if (p.length <= r.length || p.slice(0, r.length).toLowerCase() !== r.toLowerCase() || !/[\\/]/.test(p[r.length])) return null
  return '\u2039' + (name || 'Project') + '\u203a' + p.slice(r.length)
}
function FolderPath({ text, root, name, testid }) {
  const rel = relativeTo(root, text, name)
  if (!rel) return jsx(MidPath, { text, testid })
  return jsx('span', { className: 'fps-path is-rel', 'data-testid': testid, 'data-path': text, 'data-relative': 'true', 'data-user-text': '1', title: text, children: rel })
}
// One value field: Enter applies, Esc reverts (an unapplied edit takes Esc before the sheet), blur applies.
function ValueField({ value, onApply, testid, label, title }) {
  const [draft, setDraft] = useState(value || '')
  useEffect(() => { setDraft(value || '') }, [value])
  const dirty = draft !== (value || '')
  const revert = () => setDraft(value || '')
  return jsx('input', { className: 'fps-in', 'data-testid': testid, 'aria-label': label, title, value: draft, spellCheck: false, 'data-dirty': dirty ? 'true' : 'false', 'data-user-text': '1',
    onChange: event => setDraft(event.target.value),
    onKeyDown: event => {
      if (event.key === 'Enter') { event.preventDefault(); if (dirty) void onApply(draft, revert) }
      else if (event.key === 'Escape' && dirty) { event.preventDefault(); event.stopPropagation(); revert() }
    },
    onBlur: () => { if (dirty) void onApply(draft, revert) } })
}
const SEP_RE = /[\\/]/
/** The path cut in the middle to fit `room` px: the drive (first segment) … the last segments; the leaf stays whole
 *  while it fits, else its end. `measure(text)` = rendered width. */
function middleCut(full, room, measure) {
  if (!full || measure(full) <= room) return full || ''
  const parts = full.split(SEP_RE)
  const sep = (full.match(SEP_RE) || ['/'])[0]
  const head = parts[0] + sep + '\u2026' + sep
  for (let k = parts.length - 2; k >= 1; k--) {
    const tail = parts.slice(parts.length - k).join(sep)
    if (measure(head + tail) <= room) return head + tail
  }
  const leaf = parts[parts.length - 1]
  if (measure(head + leaf) <= room) return head + leaf
  for (let n = leaf.length - 1; n > 0; n--) { const t = '\u2026' + leaf.slice(leaf.length - n); if (measure(t) <= room) return t }
  return '\u2026'
}
let measureCtx = null
function MidPath({ text, testid, className }) {
  const ref = useRef(null)
  const [shown, setShown] = useState(text || '')
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !text) { setShown(text || ''); return undefined }
    const fit = () => {
      if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d')
      const cs = getComputedStyle(el)
      measureCtx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
      const room = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 1
      setShown(room > 0 ? middleCut(text, room, t => measureCtx.measureText(t).width) : text)
    }
    fit()
    if (typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [text])
  return jsx('span', { ref, className: cn('fps-path', className, !text && 'is-none'), 'data-testid': testid, 'data-path': text || '', 'data-user-text': '1', title: text || '', children: text ? shown : '\u2014' })
}

// File names: the template as a value field, the live example (the next real name) under it, Reset only when changed.
function NamingField({ read, onApply }) {
  const template = read.name_template || ''
  const [draft, setDraft] = useState(template)
  useEffect(() => { setDraft(template) }, [template])
  const dirty = draft !== template
  const example = dirty ? templateExample(draft, read.name_tokens) : { text: read.name_example || '', error: '' }
  const revert = () => setDraft(template)
  return jsxs('div', { className: 'fps-stack', children: [
    jsx('input', { className: 'fps-in', 'data-testid': 'project-settings-naming', 'aria-label': 'File name template', spellCheck: false, 'data-user-text': '1', value: draft, 'data-dirty': dirty ? 'true' : 'false',
      title: 'Tokens {project} {page} {scene} {take} {date} \u00b7 Enter applies, Esc reverts',
      onChange: event => setDraft(event.target.value),
      onKeyDown: event => {
        if (event.key === 'Enter') { event.preventDefault(); if (dirty) void onApply(draft, revert) }
        else if (event.key === 'Escape' && dirty) { event.preventDefault(); event.stopPropagation(); revert() }
      },
      onBlur: () => { if (dirty) void onApply(draft, revert) } }, 'in'),
    jsx('span', { className: cn('fps-ex', example.error && 'is-error'), 'data-testid': 'project-settings-naming-example', 'data-user-text': '1', title: example.error || example.text, children: example.error || example.text || '\u2014' }, 'ex'),
    read.name_template_default === false ? jsx('div', { className: 'fps-acts', children: jsx('button', { type: 'button', className: 'fps-b fw-b', 'data-testid': 'project-settings-naming-reset', title: 'Back to {project}_{page}_{scene}_{take}_{date}', onClick: () => void onApply(null), children: 'Reset' }) }, 'a') : null
  ] })
}

function ProjectSettingsSheet({ project, anchorRef, onClose }) {
  const ref = useRef(null)
  const scrimRef = useRef(null)
  const [read, setRead] = useState(null)
  const [note, setNote] = useState('')
  const [copied, setCopied] = useState('')
  useDismiss(ref, anchorRef, onClose)
  const ref0 = musicProjectRef(project)
  const load = () => Promise.resolve(rest('/projects/state', { method: 'POST', body: { project_ref: ref0 }, timeoutMs: 30_000 }))
    .then(out => setRead(out && typeof out === 'object' ? out : {})).catch(() => setRead({}))
  useEffect(() => { void load() }, [project && project.project_id])
  // lane p6-name: Hermes' template or name change (continuo_project_naming_write / _rename) shows in the open sheet.
  usePluginEvent('shoot.changed', payload => { if (project && payload.project_id === project.project_id) void load() })
  usePluginEvent('project.changed', payload => { if (project && payload.project_id === project.project_id) void load() })
  useEffect(() => { const b = ref.current && ref.current.querySelector('button'); if (b) b.focus() }, [read === null])
  // The scrim covers the suite pane (not the Hermes window): placed over the pane's box inside the bar's box.
  useLayoutEffect(() => {
    const scrim = scrimRef.current
    const host = scrim && scrim.closest('[data-testid="film-suite-page"]')
    const box = scrim && scrim.offsetParent
    if (!scrim || !host || !box) return undefined
    const place = () => { const h = host.getBoundingClientRect(), o = box.getBoundingClientRect(); Object.assign(scrim.style, { left: (h.left - o.left - box.clientLeft) + 'px', top: (h.top - o.top - box.clientTop) + 'px', width: h.width + 'px', height: h.height + 'px' }) }
    place()
    if (typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(place)
    ro.observe(host)
    return () => ro.disconnect()
  }, [])
  const write = async folder => {
    setNote('')
    const out = await Promise.resolve(rest('/projects/settings/output', { method: 'PUT', body: { project_ref: ref0, output_folder: folder }, timeoutMs: 30_000 })).catch(e => ({ ok: false, message: String((e && e.message) || e) }))
    if (!out || out.ok === false) { setNote((out && out.message) || 'The output folder was not changed.'); return }
    await load()
  }
  const change = async () => { const [picked] = await pickPaths({ directories: true, title: 'Output folder' }); if (picked) await write(picked) }
  const reveal = path => { if (path) void revealPath(path) }
  const copy = (path, key) => {
    const clip = typeof navigator !== 'undefined' && navigator.clipboard
    if (!path || !clip || !clip.writeText) return
    void Promise.resolve(clip.writeText(path)).then(() => setCopied(key)).catch(() => setNote('The path was not copied.'))
  }
  // Tab stays inside the sheet (aria-modal).
  const onKeyDown = event => {
    if (event.key !== 'Tab' || !ref.current) return
    const items = [...ref.current.querySelectorAll('button:not(:disabled)')]
    if (!items.length) return
    const at = items.indexOf(document.activeElement)
    const next = event.shiftKey ? (at <= 0 ? items.length - 1 : at - 1) : (at === items.length - 1 ? 0 : at + 1)
    event.preventDefault(); items[next].focus()
  }
  const r = read || {}
  const roots = Array.isArray(r.approved_roots) ? r.approved_roots : []
  const row = (label, control, key) => jsxs('div', { className: 'fps-row', 'data-row': key, children: [jsx('span', { className: 'fps-l', children: label }, 'l'), jsx('div', { className: 'fps-c', children: control }, 'c')] }, key)
  const act = (label, onClick, testid, title, disabled = false) => jsx('button', { type: 'button', className: 'fps-b fw-b', 'data-testid': testid, title, disabled, onClick, children: label }, testid)
  const custom = r.output_folder_default === false
  const name = project ? project.name : ''
  const rename = async (next, revert) => {
    setNote('')
    const clean = String(next || '').trim()
    if (!clean) { revert(); return }  // an empty name reverts (like Esc); the project keeps its name
    const out = await Promise.resolve(rest('/projects/rename', { method: 'POST', body: { project_ref: ref0, name: clean }, timeoutMs: 30_000 })).catch(e => ({ ok: false, message: String((e && e.message) || e) }))
    if (!out || out.ok === false) { revert(); setNote((out && out.message) || 'The project was not renamed.'); return }
    applyProjectName(project.project_id, out.name || clean)
    await load()
  }
  const writeTemplate = async (next, revert) => {
    setNote('')
    const out = await Promise.resolve(rest('/projects/settings/naming', { method: 'PUT', body: { project_ref: ref0, template: next }, timeoutMs: 30_000 })).catch(e => ({ ok: false, message: String((e && e.message) || e) }))
    if (!out || out.ok === false) { if (revert) revert(); setNote((out && out.message) || 'The file names were not changed.'); return }
    await load()
  }
  return jsx('div', { ref: scrimRef, className: 'fps-scrim', 'data-testid': 'project-settings-scrim', children: jsxs('div', { ref, className: 'fps', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Project settings', 'data-testid': 'project-settings', 'data-ready': read === null ? 'false' : 'true', onKeyDown, children: [
    jsxs('div', { className: 'fps-h', children: [jsx('h2', { className: 'fps-title', children: 'Project settings' }, 't'),
      jsx('button', { type: 'button', className: 'fps-x fw-b', 'aria-label': 'Close', title: 'Close (Esc)', 'data-testid': 'project-settings-close', onClick: () => onClose(true), children: jsx('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true', children: jsx('path', { d: 'M6 6l12 12M18 6L6 18' }) }) }, 'x')] }, 'h'),
    row('Name', jsx(ValueField, { value: name, onApply: rename, testid: 'project-settings-name', label: 'Project name', title: 'Rename the project (Enter applies, Esc reverts); the folder keeps its name' }), 'name'),
    row('Project folder', jsxs('div', { className: 'fps-stack', children: [jsx(MidPath, { text: r.project_folder, testid: 'project-settings-folder' }, 'p'),
      jsxs('div', { className: 'fps-acts', children: [
        act('Show in Explorer', () => reveal(r.project_folder), 'project-settings-reveal', 'Show the project folder in Explorer', !r.project_folder),
        act(copied === 'folder' ? 'Copied' : 'Copy path', () => copy(r.project_folder, 'folder'), 'project-settings-folder-copy', 'Copy the project folder path', !r.project_folder)] }, 'a')] }), 'folder'),
    row('Output folder', jsxs('div', { className: 'fps-stack', children: [jsx(FolderPath, { text: r.output_folder, root: r.project_folder, name, testid: 'project-settings-output' }, 'p'),
      jsxs('div', { className: 'fps-acts', children: [
        act('Change…', () => void change(), 'project-settings-output-change', 'Choose the folder every page writes its results to'),
        act(copied === 'output' ? 'Copied' : 'Copy path', () => copy(r.output_folder, 'output'), 'project-settings-output-copy', 'Copy the output folder path', !r.output_folder),
        custom ? act('Reset', () => void write(null), 'project-settings-output-reset', 'Back to the project\u2019s output folder') : null] }, 'a'),
      // w34-fix item 3 (BCK-226): a folder this computer does not trust says why in one line and offers the picker.
      jsx(ProjectOutputRefusal, { reason: typeof r.output_folder_reason === 'string' ? r.output_folder_reason : '', onChoose: () => void change(), testid: 'project-settings-output-refused' }, 'why')] }), 'output'),
    row('File names', jsx(NamingField, { read: r, onApply: writeTemplate }), 'naming'),
    row('Approved folders', jsx('div', { className: 'fps-roots', role: 'list', 'data-testid': 'project-settings-roots', children: roots.length ? roots.map(root => jsx('div', { role: 'listitem', className: 'fps-li', children: jsx(FolderPath, { text: root, root: r.project_folder, name }) }, root)) : jsx('div', { className: 'fps-path is-none', role: 'listitem', children: '\u2014' }, 'none') }), 'roots'),
    note ? jsx('p', { className: 'fps-note', role: 'alert', 'data-testid': 'project-settings-note', children: note }, 'note') : null
  ] }) })
}

const PROJECT_MENU_CSS = PROJECT_OUTPUT_CSS + `
.fpm,.fps{position:absolute;z-index:66;left:6px;bottom:calc(var(--fsb-h) + 4px);display:flex;flex-direction:column;border:1px solid var(--fw-line-strong);border-radius:var(--fw-r2);background:var(--ui-bg-chrome);color:var(--ui-text-primary);box-shadow:var(--fw-shadow);font-size:var(--fw-fs,.75rem)}
.fpm{width:min(280px,calc(100% - 12px));padding:4px}
.fsb .fpm-i{display:flex;align-items:center;gap:12px;width:100%;height:var(--fw-ctl-h);min-height:var(--fw-ctl-h-sm);margin:0;padding:0 10px;border:0;border-radius:var(--fw-r1);background:transparent;color:var(--ui-text-primary);font:inherit;font-size:var(--fw-fs,.75rem);text-align:left;cursor:default}
.fsb .fpm-i:hover:not([aria-disabled=true]),.fpm-i:focus-visible{background:var(--fw-sel-bg,var(--fw-hover));outline:none}
/* Frame decision 10: the check glyph marks the open project (Hermes menu idiom), not a fill. */
.fpm-ck{flex:none;display:inline-flex;align-items:center;justify-content:center;width:var(--fsb-ic);height:var(--fsb-ic);margin-right:-4px;color:var(--ui-text-primary)}
.fpm-ck svg{width:var(--fsb-ic);height:var(--fsb-ic);fill:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}
.fpm-m{flex:none;color:var(--ui-text-secondary);font-size:var(--fw-fs-meta,.6875rem);font-variant-numeric:tabular-nums}
.fsb .fpm-i[aria-disabled=true]{color:var(--ui-text-secondary)}
.fpm-t{flex:1 1 auto;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.fpm-sep{margin:4px 6px;border-top:1px solid var(--fw-line-2,var(--fw-line-strong))}
.fps-scrim{position:absolute;z-index:66;left:0;top:0;width:0;height:0;display:flex;align-items:center;justify-content:center;background:var(--fw-scrim,color-mix(in srgb,var(--ui-bg-chrome) 30%,rgb(0 0 0 / .5)))}
.fsb .fps-scrim .fps{position:static;width:min(560px,calc(100% - 32px));max-height:calc(100% - 32px);overflow:auto;padding:4px 16px 12px;gap:4px}
.fps-h{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:var(--fw-ctl-h)}
.fps-title{margin:0;font-size:var(--fw-fs-title,.875rem);font-weight:600;color:var(--ui-text-primary)}
.fsb .fps button.fps-x{display:inline-flex;align-items:center;justify-content:center;width:var(--fw-ctl-h);height:var(--fw-ctl-h);min-width:var(--fw-ctl-h-sm);min-height:var(--fw-ctl-h-sm);padding:0;border:1px solid transparent;border-radius:var(--fw-r1);background:transparent;color:var(--ui-text-secondary)}
.fps-x svg{width:var(--fsb-ic);height:var(--fsb-ic);fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round}
.fsb .fps button.fps-x:hover{background:var(--fw-hover);color:var(--ui-text-primary)}
.fps-row{display:grid;grid-template-columns:minmax(88px,120px) minmax(0,1fr);align-items:start;gap:12px;padding:6px 0;border-top:1px solid var(--fw-line,var(--fw-line-strong))}
.fps-l{padding-top:4px;color:var(--ui-text-secondary);font-size:var(--fw-fs-meta,.6875rem)}
.fps-c{min-width:0}
.fps-v{display:block;padding-top:4px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
/* The path takes the full row (readable: drive…leaf), its actions sit under it, aligned with the text. */
.fps-stack{display:flex;flex-direction:column;align-items:stretch;min-width:0}
.fps-acts{display:flex;flex-wrap:wrap;gap:4px;margin-left:-8px}
.fps-path{display:block;min-width:0;overflow:hidden;white-space:nowrap;padding:4px 0;color:var(--ui-text-primary);font-variant-numeric:tabular-nums}
.fps-path.is-none{color:var(--ui-text-secondary)}
.fps-roots{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;min-width:0}
.fps-roots .fps-path{padding:3px 0}
.fsb .fps button.fps-b{flex:none;height:var(--fw-ctl-h);min-height:var(--fw-ctl-h-sm);padding:0 8px;border:1px solid transparent;border-radius:var(--fw-r1);background:transparent;color:var(--ui-text-secondary);font:inherit;font-size:var(--fw-fs,.75rem);font-weight:600}
.fsb .fps button.fps-b:hover:not(:disabled){background:var(--fw-hover);color:var(--ui-text-primary)}
.fsb .fps button.fps-b:disabled{color:var(--ui-text-secondary);opacity:.6}
.fps-b:focus-visible,.fps-x:focus-visible,.fpm-i:focus-visible{outline:2px solid var(--dt-ring,var(--ui-accent));outline-offset:-2px}
.fsb .fps input.fps-in{display:block;width:100%;box-sizing:border-box;height:var(--fw-ctl-h);min-height:var(--fw-ctl-h-sm);margin:0;padding:0 8px;border:1px solid var(--fw-line-strong);border-radius:var(--fw-r1);background:transparent;color:var(--ui-text-primary);font:inherit;font-size:var(--fw-fs,.75rem);font-variant-numeric:tabular-nums}
.fsb .fps input.fps-in:focus-visible{outline:2px solid var(--dt-ring,var(--ui-accent));outline-offset:-2px}
.fps-ex{display:block;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;padding:4px 0 0;color:var(--ui-text-secondary);font-size:var(--fw-fs-meta,.6875rem);font-variant-numeric:tabular-nums}
.fps-ex.is-error{color:var(--ui-text-primary)}
.fps-note{margin:4px 0 0;color:var(--ui-text-primary);font-size:var(--fw-fs-meta,.6875rem)}
`

export { PROJECT_MENU_CSS, ProjectMenu, ProjectSettingsSheet }
