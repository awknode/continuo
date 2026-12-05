// Edit > Adjust: presets and copy / paste of the settings (the process of darktable's history-stack
// copy/paste and styles, RawTherapee's processing profiles; no code or format of either).
// - Copy takes every adjustment group (Light … Effects, with their on/off) and Paste puts all of
//   them on the open picture (overwrite). Masks, generative layers and the crop belong to one
//   picture and are never copied.
// - A preset keeps only the groups that were changed when it was saved and Apply sets those groups
//   (append): a "warm" preset leaves the Light of the picture alone.
// Both are kept in the app's storage (every picture, after a restart); each apply/paste is one
// History row.
import { FwButton, FwSection } from "../../../shared/ui/primitives/slider.js";
import { FieldRow } from "../../../shared/ui/components/workstation.js";
import { storageGet, storageSet } from "../../../shared/api/storage.js";
import { useEffect, useRef, useState } from "../../../shared/util/react.js";
import { DEVELOP_GROUPS, DEVELOP_SCHEMA, developGroupDiffers, developGroupNeutral, developOff, developRead, developSetOn, developValues } from "../../develop/develop-doc.js";
import { PRESET_FILE_CHARS, presetFileDownload, presetFileName, presetFileOf, presetFileRead, presetUniqueName } from "./develop-preset-file.js";
import { jsx, jsxs } from "react/jsx-runtime";
import { modChord } from "../../../shared/util/constants.js";

const PRESETS_KEY = 'filmSuite.image.developPresets'
const CLIP_KEY = 'filmSuite.image.developClipboard'
const OPEN_KEY = 'filmSuite.image.developPresetsOpen'
// Copy… (selective copy, Lightroom's Copy Settings dialog, darktable's selective copy): the groups
// last chosen, remembered for every picture; Ctrl+Alt+Shift+C copies them without the list.
const COPY_GROUPS_KEY = 'filmSuite.image.developCopyGroups'
export const PRESETS_MAX = 60
export const PRESET_NAME_MAX = 40
const GROUP_IDS = DEVELOP_GROUPS.map(g => g.id)
const copyGroupsRead = () => { const v = storageGet(COPY_GROUPS_KEY, null), ids = Array.isArray(v) ? GROUP_IDS.filter(id => v.includes(id)) : []; return ids.length ? ids : GROUP_IDS }

// A stored entry -> { groups: { id: values }, off: [ids] } with every value read like a document.
function entryRead(raw) {
  if (!raw || typeof raw !== 'object' || !raw.groups || typeof raw.groups !== 'object') return null
  const ids = GROUP_IDS.filter(id => raw.groups[id] && typeof raw.groups[id] === 'object')
  if (!ids.length) return null
  const d = developRead({ schema: DEVELOP_SCHEMA, ...Object.fromEntries(ids.map(id => [id, raw.groups[id]])), off: Array.isArray(raw.off) ? raw.off : [] })
  return { groups: Object.fromEntries(ids.map(id => [id, developValues(d, id)])), off: developOff(d).filter(id => ids.includes(id)) }
}
// The picture's settings as an entry: `only` 'changed' keeps the groups that differ from neutral.
function entryOf(dev, only) {
  const ids = GROUP_IDS.filter(id => only !== 'changed' || !developGroupNeutral(dev, id))
  return ids.length ? { groups: Object.fromEntries(ids.map(id => [id, developValues(dev, id)])), off: developOff(dev).filter(id => ids.includes(id)) } : null
}
// `dev` with `entry` put on it (its groups and their on/off; the rest of the picture stays).
function entryApply(dev, entry) {
  let next = { ...dev, process: { ...(dev.process || {}) } }
  for (const [id, vals] of Object.entries(entry.groups)) {
    const g = DEVELOP_GROUPS.find(x => x.id === id)
    next[id] = { ...vals }; next.process[id] = g.process
    next = developSetOn(next, id, !entry.off.includes(id))
  }
  return next
}
const presetsRead = () => { const all = storageGet(PRESETS_KEY, null); return all && typeof all === 'object' ? Object.entries(all).map(([name, e]) => [name, entryRead(e), Number(e && e.at) || 0]).filter(([n, e]) => e && n && n.length <= PRESET_NAME_MAX).sort((a, b) => a[0].localeCompare(b[0])) : [] }
const presetsWrite = list => storageSet(PRESETS_KEY, Object.fromEntries(list.map(([n, e, at]) => [n, { at, ...e }])))
const sameEntry = (dev, entry) => {
  const off = developOff(dev)
  return Object.keys(entry.groups).every(id => !developGroupDiffers(dev, { [id]: entry.groups[id] }, id) && off.includes(id) === entry.off.includes(id))
}

export function useImageDevelopPresets({ doc, dev, commit, gestureRef, endBefore, preview = null, setPreview = () => {} }) {
  // The storage is read again after every change (another window may have saved a preset).
  const [rev, setRev] = useState(0)
  const presets = presetsRead()
  const clip = entryRead(storageGet(CLIP_KEY, null))
  const [naming, setNaming] = useState(null) // the name being typed, or null
  const [picking, setPicking] = useState(null) // the groups being chosen for Copy…, or null
  const [exporting, setExporting] = useState(null) // the preset names being chosen for Export…, or null
  const [fileMsg, setFileMsg] = useState(null) // { ok, text } after an import / export
  const fileRef = useRef(null)
  // An opened list (Copy… groups, Export… presets) and the file message are brought into view inside the inspector.
  const panelRef = useRef(null)
  const panelOpen = (picking ? 'c' : '') + (exporting ? 'e' : '') + (fileMsg ? 'm' : '')
  useEffect(() => { if (panelOpen && panelRef.current) panelRef.current.scrollIntoView({ block: 'nearest' }) }, [panelOpen])
  // M-44: Copy… groups and Export… presets close on Escape wherever focus is (the click leaves it on the opener).
  const listOpen = Boolean(picking || exporting)
  useEffect(() => {
    if (!listOpen) return undefined
    const key = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setPicking(null); setExporting(null) } }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [listOpen])
  const inputRef = useRef(null)
  const [open, setOpenState] = useState(() => storageGet(OPEN_KEY, true) !== false)
  const setOpen = v => { setOpenState(v); storageSet(OPEN_KEY, v) }
  const bump = () => setRev(rev + 1)
  const put = (entry, label) => {
    if (!doc || !entry) return false
    const next = entryApply(dev, entry)
    if (!GROUP_IDS.some(id => developGroupDiffers(next, dev, id)) && JSON.stringify(developOff(next)) === JSON.stringify(developOff(dev))) return false
    endBefore(); gestureRef.current.id = ''
    return commit(next, label, false)
  }
  const current = presets.find(([, e]) => sameEntry(dev, e))
  const changedAny = Boolean(entryOf(dev, 'changed'))

  // Copy puts the chosen groups (all by default) on the clipboard; Paste overwrites exactly those.
  const copy = only => {
    if (!doc) return false
    const ids = only && only.length ? GROUP_IDS.filter(id => only.includes(id)) : GROUP_IDS, all = entryOf(dev, 'all')
    storageSet(CLIP_KEY, { at: Date.now(), groups: Object.fromEntries(ids.map(id => [id, all.groups[id]])), off: all.off.filter(id => ids.includes(id)) }); bump()
    return ids
  }
  const copyChosen = only => { const ids = GROUP_IDS.filter(id => (only || copyGroupsRead()).includes(id)); if (!doc || !ids.length) return false; storageSet(COPY_GROUPS_KEY, ids); setPicking(null); return copy(ids) }
  const paste = () => (clip ? { ok: true, changed: put(clip, 'Paste Settings'), groups: Object.keys(clip.groups) } : { ok: false, reason: 'No settings copied' })
  const apply = name => { const p = presets.find(([n]) => n === name); return p ? { ok: true, changed: put(p[1], `Preset: ${name}`), groups: Object.keys(p[1].groups) } : { ok: false, reason: `No preset “${name}”` } }
  const save = raw => {
    const name = String(raw || '').trim().replace(/\s+/g, ' ')
    if (!name || name.length > PRESET_NAME_MAX) return { ok: false, reason: `A preset needs a name of 1 to ${PRESET_NAME_MAX} characters` }
    const entry = entryOf(dev, 'changed')
    if (!entry) return { ok: false, reason: 'Nothing is adjusted: a preset keeps the changed groups' }
    const kept = presets.filter(([n]) => n !== name)
    if (kept.length >= PRESETS_MAX) return { ok: false, reason: `Preset limit reached (${PRESETS_MAX})` }
    presetsWrite([...kept, [name, entry, Date.now()]]); bump()
    return { ok: true, name, replaced: kept.length !== presets.length, groups: Object.keys(entry.groups) }
  }
  const remove = name => { if (!presets.some(([n]) => n === name)) return { ok: false, reason: `No preset “${name}”` }; presetsWrite(presets.filter(([n]) => n !== name)); bump(); return { ok: true, name } }
  // Hover preview (darktable styles, Lightroom presets): the preset drawn on the picture until the
  // pointer leaves it; no History row, the document is untouched.
  const startPreview = name => { const p = presets.find(([n]) => n === name); if (!doc || !p) return { ok: false, reason: `No preset “${name}”` }; if (!preview || preview.name !== name) setPreview({ name, key: doc.key, ver: doc.ver, dev: entryApply(dev, p[1]) }); return { ok: true, name, groups: Object.keys(p[1].groups) } }
  const endPreview = () => { if (preview) setPreview(null); return { ok: true } }
  // Preset files: Export… writes the chosen presets as one JSON file (the app's download door asks
  // where); Import… reads such a file, checks schema and version, and renames on a name conflict.
  const exportFile = names => {
    const list = names ? presets.filter(([n]) => names.includes(n)) : presets
    if (!list.length) return { ok: false, reason: names ? 'No such preset to export' : 'No presets to export' }
    if (names && list.length !== names.length) return { ok: false, reason: `No preset “${names.find(n => !presets.some(([m]) => m === n))}”` }
    const text = JSON.stringify(presetFileOf(list), null, 2), file = presetFileName(list)
    presetFileDownload(text, file); setExporting(null)
    setFileMsg({ ok: true, text: `Exported ${list.length === 1 ? list[0][0] : `${list.length} presets`}` })
    return { ok: true, file, names: list.map(([n]) => n), chars: text.length, text }
  }
  const importText = text => {
    const r = presetFileRead(text, entryRead, PRESETS_MAX)
    if (!r.ok) { setFileMsg({ ok: false, text: r.reason }); return r }
    if (presets.length + r.presets.length > PRESETS_MAX) { const why = `Up to ${PRESETS_MAX} presets: ${presets.length} saved, the file holds ${r.presets.length}`; setFileMsg({ ok: false, text: why }); return { ok: false, reason: why } }
    const taken = new Set(presets.map(([n]) => n)), added = [], at = Date.now()
    for (const [name, entry] of r.presets) { const n = presetUniqueName(name, taken); taken.add(n); added.push([n, entry, at]) }
    presetsWrite([...presets, ...added]); bump()
    const renamed = r.presets.map(([n], i) => [n, added[i][0]]).filter(([a, b]) => a !== b)
    setFileMsg({ ok: true, text: `Imported ${added.map(([n]) => n).join(', ')}`.slice(0, 200) })
    return { ok: true, names: added.map(([n]) => n), ...(renamed.length ? { renamed: renamed.map(([from, to]) => ({ from, to })) } : {}) }
  }
  const importPick = () => { setFileMsg(null); if (fileRef.current) { fileRef.current.value = ''; fileRef.current.click() } }
  const importChosen = async e => {
    const f = e.target.files && e.target.files[0]
    if (!f) return
    if (f.size > PRESET_FILE_CHARS * 4) { setFileMsg({ ok: false, text: 'Not a preset file: it is larger than 512 KB' }); return }
    importText(await f.text())
  }
  const nameNext = () => { for (let i = presets.length + 1; ; i++) if (!presets.some(([n]) => n === `Preset ${i}`)) return `Preset ${i}` }
  const saveTyped = () => { const r = save(naming); if (r.ok) setNaming(null); return r }

  // The group list of Copy…: changed groups read bright, untouched ones dim (like changed tabs).
  const copyGroupsPanel = () => jsxs('div', { ref: panelRef, className: 'fw-copysel', role: 'group', 'aria-label': 'Groups to copy', 'data-testid': 'fw-dev-copy-groups',
    onKeyDown: e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setPicking(null) } else if (e.key === 'Enter' && picking.length) { e.preventDefault(); e.stopPropagation(); copyChosen(picking) } }, children: [
      jsx('div', { className: 'fw-copysel-list', children: DEVELOP_GROUPS.map(g => jsxs('label', { className: 'fw-check', 'data-changed': developGroupNeutral(dev, g.id) ? 'false' : 'true', children: [
        jsx('input', { type: 'checkbox', 'data-group': g.id, checked: picking.includes(g.id), onChange: e => setPicking(GROUP_IDS.filter(id => (id === g.id ? e.target.checked : picking.includes(id)))) }, 'i'),
        jsx('span', { children: g.label }, 't')] }, g.id)) }, 'list'),
      jsxs('div', { className: 'fw-copysel-f', children: [
        jsx(FwButton, { variant: 'ghost', 'data-testid': 'fw-dev-copy-all', onClick: () => setPicking(GROUP_IDS), children: 'All' }, 'a'),
        jsx(FwButton, { variant: 'ghost', 'data-testid': 'fw-dev-copy-none', onClick: () => setPicking([]), children: 'None' }, 'n'),
        jsx('span', { className: 'fw-grow' }, 'g'),
        jsx(FwButton, { 'data-testid': 'fw-dev-copy-cancel', title: 'Cancel (Esc)', onClick: () => setPicking(null), children: 'Cancel' }, 'x'),
        jsx(FwButton, { variant: 'primary', 'data-testid': 'fw-dev-copy-go', title: 'Copy the checked groups (Enter)', disabled: !picking.length, onClick: () => copyChosen(picking), children: 'Copy' }, 'ok')
      ] }, 'f')
    ] }, 'copysel')
  // Export…: the presets as checkboxes (the current one, or all, checked first).
  const exportPanel = () => jsxs('div', { ref: panelRef, className: 'fw-copysel', role: 'group', 'aria-label': 'Presets to export', 'data-testid': 'fw-dev-export-list',
    onKeyDown: e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setExporting(null) } else if (e.key === 'Enter' && exporting.length) { e.preventDefault(); e.stopPropagation(); exportFile(exporting) } }, children: [
      jsx('div', { className: 'fw-copysel-list', children: presets.map(([n]) => jsxs('label', { className: 'fw-check', title: n, children: [
        jsx('input', { type: 'checkbox', 'data-name': n, checked: exporting.includes(n), onChange: e => setExporting(presets.map(([m]) => m).filter(m => (m === n ? e.target.checked : exporting.includes(m)))) }, 'i'),
        jsx('span', { children: n }, 't')] }, n)) }, 'list'),
      jsxs('div', { className: 'fw-copysel-f', children: [
        jsx(FwButton, { variant: 'ghost', 'data-testid': 'fw-dev-export-all', onClick: () => setExporting(presets.map(([n]) => n)), children: 'All' }, 'a'),
        jsx(FwButton, { variant: 'ghost', 'data-testid': 'fw-dev-export-none', onClick: () => setExporting([]), children: 'None' }, 'n'),
        jsx('span', { className: 'fw-grow' }, 'g'),
        jsx(FwButton, { 'data-testid': 'fw-dev-export-cancel', title: 'Cancel (Esc)', onClick: () => setExporting(null), children: 'Cancel' }, 'x'),
        jsx(FwButton, { variant: 'primary', 'data-testid': 'fw-dev-export-go', title: 'Save the checked presets as one file (Enter)', disabled: !exporting.length, onClick: () => exportFile(exporting), children: 'Export' }, 'ok')
      ] }, 'f')
    ] }, 'exportsel')
  const fileRows = [
    // Same columns as the Settings row: Import… under Copy + its chevron, Export… under Paste.
    jsxs(FieldRow, { className: 'fw-presetrow is-copy has-sel is-file', children: [
      jsx('span', { className: 'fw-lbl', children: 'File' }, 'l'),
      jsx(FwButton, { 'data-testid': 'fw-dev-preset-import', title: 'Import presets from a file', onClick: importPick, children: 'Import…' }, 'i'),
      jsx(FwButton, { 'data-testid': 'fw-dev-preset-export', 'aria-expanded': exporting !== null, title: presets.length ? 'Export presets to a file' : 'No saved preset', disabled: !presets.length, onClick: () => { setFileMsg(null); setExporting(exporting ? null : current ? [current[0]] : presets.map(([n]) => n)) }, children: 'Export…' }, 'e')
    ] }, 'file'),
    // The file picker of Import… (no layout box; outside the row grid).
    jsx('input', { ref: fileRef, type: 'file', accept: '.json,application/json', hidden: true, 'data-testid': 'fw-dev-preset-file', onChange: importChosen }, 'fileinput'),
    exporting ? exportPanel() : null,
    fileMsg ? jsx('p', { ...(exporting ? {} : { ref: panelRef }), className: 'fw-preset-msg' + (fileMsg.ok ? '' : ' is-err'), role: fileMsg.ok ? 'status' : 'alert', 'data-testid': 'fw-dev-preset-msg', title: fileMsg.text, children: fileMsg.text }, 'msg') : null
  ]
  const rows = [
    jsxs(FieldRow, { className: 'fw-presetrow', 'data-testid': 'fw-dev-presets', children: [
      jsx('span', { className: 'fw-lbl', children: 'Preset' }, 'l'),
      naming !== null
        ? jsx('input', { ref: inputRef, type: 'text', className: 'fw-input', 'data-testid': 'fw-dev-preset-name', 'aria-label': 'Preset name', maxLength: PRESET_NAME_MAX, autoFocus: true, value: naming,
            onChange: e => setNaming(e.target.value), onKeyDown: e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); saveTyped() } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setNaming(null) } } }, 'n')
        : jsx('select', { className: 'fw-select fw-preset-sel', 'aria-label': 'Preset', value: current ? current[0] : '',
            onChange: e => { endPreview(); if (e.target.value) apply(e.target.value) },
            onMouseOver: e => { const o = e.target; if (o.tagName === 'OPTION') { if (o.value) startPreview(o.value); else endPreview() } },
            onMouseOut: e => { const to = e.relatedTarget; if (!to || to.tagName !== 'OPTION' || !to.value) endPreview() },
            onFocus: e => { const o = e.target; if (o.tagName === 'OPTION' && o.value) startPreview(o.value) },
            onBlur: () => endPreview(), onKeyDown: e => { if (e.key === 'Escape') endPreview() },
            children: ['', ...presets.map(([n]) => n)].map(n => jsx('option', { value: n, children: n || (presets.length ? 'None' : 'No presets') }, n || '-')) }, 's'),
      naming !== null
        ? jsx(FwButton, { variant: 'ghost', icon: 'check', 'data-testid': 'fw-dev-preset-ok', 'aria-label': 'Save preset', title: 'Save the changed groups as this preset (Enter)', disabled: !naming.trim(), onClick: saveTyped }, 'ok')
        : jsx(FwButton, { variant: 'ghost', icon: 'plus', 'data-testid': 'fw-dev-preset-save', 'aria-label': 'Save preset', title: changedAny ? 'Save the changed groups as a preset' : 'Nothing changed', disabled: !changedAny, onClick: () => setNaming(current ? current[0] : nameNext()) }, 'add'),
      naming !== null
        ? jsx(FwButton, { variant: 'ghost', icon: 'x', 'data-testid': 'fw-dev-preset-cancel', 'aria-label': 'Cancel', title: 'Cancel (Esc)', onClick: () => setNaming(null) }, 'no')
        : jsx(FwButton, { variant: 'ghost', icon: 'minus', 'data-testid': 'fw-dev-preset-delete', 'aria-label': 'Delete preset', title: current ? `Delete the preset “${current[0]}”` : 'No preset chosen', disabled: !current, onClick: () => current && remove(current[0]) }, 'del')
    ] }, 'presets'),
    jsxs(FieldRow, { className: 'fw-presetrow is-copy has-sel', children: [
      jsx('span', { className: 'fw-lbl', children: 'Settings' }, 'l'),
      jsx(FwButton, { 'data-testid': 'fw-dev-copy', title: `Copy every adjustment group of this picture (${modChord('Shift+C')}); masks, layers and the crop stay`, onClick: () => copy(), children: 'Copy' }, 'c'),
      jsx(FwButton, { variant: 'ghost', icon: 'chev', 'data-testid': 'fw-dev-copysel', 'aria-expanded': picking !== null, 'aria-label': 'Copy…', title: `Copy chosen groups… (${modChord('Alt+Shift+C')} copies the last choice)`, onClick: () => setPicking(picking ? null : copyGroupsRead()) }, 'cs'),
      jsx(FwButton, { 'data-testid': 'fw-dev-paste', title: clip ? `Paste the copied adjustments onto this picture (${modChord('Shift+V')}, one undo step)` : 'No settings copied', disabled: !clip, onClick: paste, children: 'Paste' }, 'v')
    ] }, 'copy'),
    picking ? copyGroupsPanel() : null,
    ...fileRows
  ]
  // Like Lightroom's Presets panel and Copy / Paste: one foldable section above the groups.
  const section = doc ? jsx(FwSection, { id: 'presets', testid: 'fw-dev-presets-sec', className: 'fw-dev-sec', title: 'Presets', open, onToggle: () => setOpen(!open),
    summary: current ? current[0] : presets.length ? `${presets.length} saved` : 'none', children: rows }, 'presets') : null

  // The agent: one action, `op` copy | paste | save | apply | delete (`name` for the last three;
  // `groups` for copy: the chosen groups, remembered like Copy…).
  const agentSet = p => {
    if (!doc) return { ok: false, reason: 'No picture open in Edit' }
    if (p.op === 'copy') return { ok: true, groups: p.groups ? copyChosen(p.groups) : copy() }
    if (p.op === 'paste') return paste()
    if (p.op === 'save') return save(p.name)
    if (p.op === 'apply') return apply(p.name)
    if (p.op === 'delete') return remove(p.name)
    if (p.op === 'export') { const r = exportFile(p.names || null); if (!r.ok) return r; const { text, ...rest } = r; return { ...rest, ...(text.length <= 2000 ? { document: JSON.parse(text) } : {}) } }
    if (p.op === 'import') return importText(p.file)
    if (p.op === 'preview') return startPreview(p.name)
    if (p.op === 'preview_end') return endPreview()
    return { ok: false, reason: 'Unknown preset operation' }
  }
  const agentState = () => ({ presets: presets.map(([n, e]) => ({ name: n, groups: Object.keys(e.groups) })).slice(0, PRESETS_MAX), current: current ? current[0] : null, copied: Boolean(clip), clipboard: clip ? Object.keys(clip.groups) : [], preview: preview ? preview.name : null })
  return { section, copy: () => (doc ? copy() : false), copyChosen: () => (doc ? copyChosen() : false), paste: () => (doc ? paste().changed : false), agentSet, agentState }
}
