// LoRA browser (WP7): every LoRA the image engine lists plus the catalog's,
// in the Style browser's frame (search, base-model filter, preview grid,
// detail with trigger words, example pictures and Civitai info on request).
// Inspector rows follow the Power Lora Loader: on/off, preview, name,
// strength, remove; "+ Add LoRA" opens the browser. Esc closes.
import { FwIcon } from "../../shared/ui/icons.js";
import { FwButton, FwNumber, FwSlider } from "../../shared/ui/primitives/slider.js";
import { useEffect, useMemo, useRef, useState } from "../../shared/util/react.js";
import { LORA_MAX, listLoras, loraErrorText, loraFileStem, loraKeyOf, onThumbs, readLoraInfo, requestLoraThumbs, thumbOf } from "./lora-api.js";
import { FwPickRow } from "../../shared/ui/components/pick-row.js";
import { FwSortableList } from "../../shared/ui/components/sortable-list.js";
import { os } from "../../shared/api/runtime.js";
import { GlyphSpinner, cn } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";

const ALL = ''
const NO_BASE = '\u0000none'

// A catalog trigger text without its trailing separator (same as the prompt blocks).
const catalogTrigger = option => String((option && option.text) || '').trim().replace(/[,\s]+$/, '')

// Library rows merged with the catalog's LoRAs (a backend without the
// library route still offers the catalog).
function mergeLoraRows(libRows, catalogOptions) {
  const rows = Array.isArray(libRows) ? [...libRows] : []
  const seen = new Set(rows.map(row => row.name))
  for (const option of catalogOptions || []) {
    if (!option.file || option.neutral || seen.has(option.file)) continue
    rows.push({ name: option.file, label: option.label, known: true, key: option.key, installed: null, base_model: '', triggers: catalogTrigger(option) ? [catalogTrigger(option)] : [], has_preview: false, civitai: 'none', folder: option.file.includes('/') ? option.file.split('/').slice(0, -1).join('/') : '', strength: option.strength })
  }
  const byKey = Object.fromEntries((catalogOptions || []).map(option => [option.key, option]))
  return rows.map(row => ({ ...row, keyId: row.known && row.key ? row.key : loraKeyOf(row.name), catalogThumb: row.known && byKey[row.key] ? byKey[row.key].thumb_data_url || null : null }))
}

// Library state shared by the inspector rows and the browser.
function useLoraLibrary(active) {
  const [lib, setLib] = useState({ state: 'idle', loras: [] })
  const load = async refresh => {
    setLib(current => ({ ...current, state: current.state === 'idle' ? 'loading' : current.state, refreshing: Boolean(refresh) }))
    try { const reply = await listLoras(refresh); setLib({ state: reply.state, loras: reply.loras }) } catch { setLib({ state: 'unreachable', loras: [] }) }
  }
  useEffect(() => { if (active && lib.state === 'idle') void load(false) }, [active])
  // A Civitai answer updates the row (triggers, base model) without a reread.
  const patchRow = (name, info) => setLib(current => ({ ...current, loras: current.loras.map(row => (row.name === name ? { ...row, triggers: info.triggers && info.triggers.length ? info.triggers : row.triggers, base_model: info.base_model || row.base_model, civitai: info.civitai || row.civitai, has_preview: row.has_preview || Boolean(info.thumb) } : row)) }))
  return { ...lib, reload: () => load(true), patchRow }
}

function useLoraThumbs() {
  const [, bump] = useState(0)
  useEffect(() => onThumbs(() => bump(n => n + 1)), [])
  return thumbOf
}

function LoraThumb({ row, large = false }) {
  const thumb = useLoraThumbs()
  const lib = row ? thumb(row.name) : undefined
  const src = lib || (row && row.catalogThumb) || null
  const [broken, setBroken] = useState(false)
  useEffect(() => { setBroken(false); if (row && row.has_preview && large) void requestLoraThumbs([row.name]) }, [row && row.name])
  const show = src && !broken
  return jsx('div', { className: cn('stb-img', !show && 'is-none'), 'data-thumb': show ? 'image' : 'none', children: show
    ? jsx('img', { src, alt: row.label || '', draggable: false, loading: 'lazy', decoding: 'async', onError: () => setBroken(true) })
    : jsx('span', { className: 'lrb-initials', 'aria-hidden': 'true', children: String(row ? row.label : '?').split(/[\s._-]+/).filter(Boolean).slice(0, 2).map(p => p[0]).join('').toUpperCase() }) })
}

function TriggerChips({ words, typed, onInsert, testid = 'fim-lora-trigger' }) {
  if (!words.length) return null
  return jsx('div', { className: 'fw-lora-trigs', children: words.map(word => {
    const has = typed.includes(word)
    return jsxs('button', { type: 'button', className: 'fw-trig', 'data-testid': testid, 'data-word': word, 'aria-pressed': has,
      title: has ? 'In the prompt' : 'Add to the prompt', onClick: () => onInsert(word), children: [jsx(FwIcon, { name: has ? 'check' : 'plus' }, 'i'), jsx('span', { className: 'fw-trig-t', children: word }, 't')] }, word)
  }) })
}

const LORA_AUTO_TRIED = new Set()

function LoraDetail({ row, added, full, onAdd, onRemove, typed, onInsert, onInfo }) {
  const [info, setInfo] = useState(null)
  const [error, setError] = useState('')
  const [fetching, setFetching] = useState(false)
  const [fetchNote, setFetchNote] = useState('')
  const name = row ? row.name : ''
  const nameRef = useRef(name)
  nameRef.current = name
  // Civitai lookup by the file's SHA256. The backend keeps found and
  // not-found answers on disk; a failed lookup is not kept.
  const fetchInfo = async target => {
    setFetching(true); setFetchNote('')
    try {
      const next = await readLoraInfo(target, true)
      if (onInfo) onInfo(target, next)
      if (nameRef.current !== target) return
      setInfo(next)
      setFetchNote(next.fetch_error ? next.fetch_error.message : next.civitai === 'not_found' ? 'Not on Civitai' : '')
    } catch (err) { if (nameRef.current === target) setFetchNote(loraErrorText(err, 'Civitai is not reachable')) } finally { if (nameRef.current === target) setFetching(false) }
  }
  useEffect(() => {
    setFetchNote(''); setFetching(false)
    if (!row || row.installed === false || row.installed === null) { setInfo(null); setError(''); return undefined }
    let live = true
    setError('')
    setInfo(current => (current && current.name === name ? current : null))
    readLoraInfo(name).then(d => {
      if (!live) return
      setInfo(d)
      // A4 (artist's choice): the first time a LoRA's detail opens, its
      // Civitai info and example pictures are looked up once. Never a bulk
      // sweep; at most one automatic try per LoRA and session.
      if (d.civitai === 'none' && !LORA_AUTO_TRIED.has(name)) { LORA_AUTO_TRIED.add(name); void fetchInfo(name) }
    }, err => { if (live) setError(loraErrorText(err, 'This LoRA could not be read')) })
    return () => { live = false }
  }, [name])
  if (!row) return jsx('aside', { className: 'stb-detail is-empty', 'aria-label': 'LoRA', 'data-testid': 'lrb-detail' })
  const ready = info && info.name === name
  const shown = ready ? { ...row, ...info } : row
  const installed = row.installed !== false
  return jsxs('aside', { className: 'stb-detail', 'aria-label': 'LoRA', 'data-testid': 'lrb-detail', 'data-name': name, children: [
    jsxs('div', { className: 'stb-detail-b', children: [
      jsx(LoraThumb, { row: { ...row, has_preview: row.has_preview || Boolean(ready && info.thumb) }, large: true }, 'img'),
      jsx('h3', { className: 'stb-detail-t', 'data-testid': 'lrb-detail-title', children: shown.label }, 't'),
      jsxs('div', { className: 'lrb-facts', children: [
        shown.base_model ? jsx('span', { className: 'lrb-base', 'data-testid': 'lrb-detail-base', title: 'Base model', children: shown.base_model }, 'b') : null,
        jsx('span', { className: 'lrb-file', title: name, children: name }, 'f')
      ] }, 'facts'),
      shown.triggers && shown.triggers.length
        ? [jsx('span', { className: 'stb-lbl', children: 'Trigger words' }, 'tl'), jsx(TriggerChips, { words: shown.triggers, typed, onInsert, testid: 'lrb-trigger' }, 'tw')]
        : ready && shown.tags && shown.tags.length
          ? [jsx('span', { className: 'stb-lbl', children: 'Training tags' }, 'gl'), jsx('div', { className: 'stb-kw', 'data-testid': 'lrb-tags', children: shown.tags.map(t => jsx('span', { children: t }, t)) }, 'gt')]
          : null,
      ready && info.examples.length
        ? [jsx('span', { className: 'stb-lbl', children: 'Examples' }, 'el'), jsx('div', { className: 'lrb-examples', 'data-testid': 'lrb-examples', children: info.examples.map((ex, i) => jsxs('figure', { className: 'lrb-ex', title: ex.prompt || undefined, children: [
            jsx('img', { src: ex.src, alt: ex.prompt ? ex.prompt.slice(0, 120) : `Example ${i + 1}`, draggable: false }, 'i'),
            ex.prompt ? jsx('figcaption', { 'data-testid': 'lrb-example-prompt', children: ex.prompt }, 'c') : null
          ] }, i)) }, 'ex')]
        : null,
      ready && info.description ? [jsx('span', { className: 'stb-lbl', children: 'About' }, 'dl'), jsx('p', { className: 'lrb-about', 'data-testid': 'lrb-about', children: info.description }, 'd')] : null,
      !installed ? jsx('p', { className: 'lrb-note', children: 'Not installed' }, 'ni') : null,
      error ? jsx('p', { className: 'stb-err', role: 'alert', children: error }, 'e') : null,
      installed && row.installed !== null && !ready && !error ? jsx('div', { className: 'stb-wait', style: { position: 'static' }, children: jsx(GlyphSpinner, { ariaLabel: 'Loading LoRA' }) }, 'w') : null,
      installed && row.installed !== null
        ? jsxs('div', { className: 'lrb-civ', children: [
            jsx(FwButton, { variant: 'secondary', icon: 'cloud', 'data-testid': 'lrb-fetch', disabled: fetching || !ready, title: 'Look this file up on Civitai', onClick: () => void fetchInfo(name), children: fetching ? 'Fetching…' : (ready && info.civitai === 'found' ? 'Refresh info' : 'Fetch info') }, 'f'),
            ready && info.link ? jsx('a', { className: 'fw-link', 'data-testid': 'lrb-link', href: info.link, rel: 'noreferrer noopener', onClick: event => { event.preventDefault(); if (os && os.openExternal) void os.openExternal(info.link) }, children: 'Civitai page' }, 'l') : null,
            fetchNote ? jsx('span', { className: 'lrb-note', 'data-testid': 'lrb-fetch-note', role: 'status', children: fetchNote }, 'n') : null
          ] }, 'civ')
        : null
    ] }, 'b'),
    jsxs('div', { className: 'stb-detail-f', children: [
      added
        ? jsx(FwButton, { variant: 'secondary', icon: 'x', 'data-testid': 'lrb-remove', onClick: () => onRemove(row), children: 'Remove' }, 'r')
        : null,
      jsx(FwButton, { variant: 'primary', 'data-testid': 'lrb-add', disabled: added || !installed || full, title: added ? 'Added' : !installed ? 'Not installed' : full ? `Up to ${LORA_MAX} LoRAs` : 'Add this LoRA', onClick: () => onAdd(row), children: added ? 'Added' : 'Add LoRA' }, 'a')
    ] }, 'f')
  ] })
}

function LoraBrowser({ lib, catalogOptions, addedKeys, onAdd, onRemove, onClose, typed, onInsert }) {
  const [query, setQuery] = useState('')
  const [base, setBase] = useState(ALL)
  const rows = useMemo(() => mergeLoraRows(lib.loras, catalogOptions), [lib.loras, catalogOptions])
  const [selected, setSelected] = useState('')
  const inputRef = useRef(null)
  const gridRef = useRef(null)
  useEffect(() => { if (inputRef.current) inputRef.current.focus() }, [])
  // Esc closes even when focus fell out of the dialog (e.g. Add turned disabled).
  useEffect(() => {
    const onKey = event => { if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); onClose() } }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  const bases = useMemo(() => {
    const counts = new Map()
    for (const row of rows) { const k = row.base_model || NO_BASE; counts.set(k, (counts.get(k) || 0) + 1) }
    return [...counts.entries()].sort((a, b) => (a[0] === NO_BASE) - (b[0] === NO_BASE) || a[0].localeCompare(b[0]))
  }, [rows])
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const items = rows.filter(row => (base === ALL || (row.base_model || NO_BASE) === base)
    && words.every(w => (row.label + ' ' + row.name + ' ' + (row.triggers || []).join(' ') + ' ' + (row.base_model || '')).toLowerCase().includes(w)))
  const itemsKey = items.map(row => row.name).join('|')
  useEffect(() => { const names = items.filter(row => row.has_preview).map(row => row.name); if (names.length) void requestLoraThumbs(names.slice(0, 240)) }, [itemsKey])
  // D3: the detail is never blank while tiles are listed (like the Style
  // browser): start on the last added LoRA, else the first tile, and follow
  // the first visible tile when search or base filter hides the selection.
  useEffect(() => {
    if (!items.length || items.some(row => row.name === selected)) return
    const lastAdded = [...addedKeys].reverse().map(key => items.find(row => row.keyId === key)).find(Boolean)
    setSelected((lastAdded || items[0]).name)
  }, [itemsKey])
  const current = items.find(row => row.name === selected) || null
  const full = addedKeys.length >= LORA_MAX
  const add = row => { if (row && row.installed !== false && !addedKeys.includes(row.keyId)) onAdd(row) }
  const move = delta => {
    if (!items.length) return
    const at = items.findIndex(row => row.name === selected)
    const next = items[at < 0 ? 0 : Math.max(0, Math.min(items.length - 1, at + delta))]
    setSelected(next.name)
    const el = gridRef.current && gridRef.current.querySelector(`[data-name="${CSS.escape(next.name)}"]`)
    if (el) el.scrollIntoView({ block: 'nearest' })
  }
  const cols = () => { const g = gridRef.current; const first = g && g.querySelector('.stb-tile'); return first ? Math.max(1, Math.round(g.clientWidth / (first.getBoundingClientRect().width + 12))) : 1 }
  const countText = lib.state === 'loading' ? '' : base !== ALL || words.length ? `${items.length} of ${rows.length}` : `${rows.length} LoRAs`
  return jsxs('div', { className: 'stb-layer', children: [
    jsx('div', { className: 'stb-scrim', 'aria-hidden': 'true', onClick: onClose }, 'scrim'),
    jsxs('div', {
      className: 'stb lrb', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'LoRAs', 'data-testid': 'lora-browser',
      onKeyDown: event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose() } },
      children: [
        jsxs('header', { className: 'stb-head', children: [
          jsx('span', { className: 'stb-title', children: 'LoRAs' }, 't'),
          jsxs('label', { className: 'stb-q', children: [
            jsx(FwIcon, { name: 'search' }, 'i'),
            jsx('input', { ref: inputRef, className: 'fw-input', type: 'search', 'aria-label': 'Search LoRAs', 'data-testid': 'lrb-search', placeholder: 'Search LoRAs', autoComplete: 'off', spellCheck: false, value: query,
              onChange: e => setQuery(e.target.value),
              onKeyDown: e => { if (e.key === 'ArrowDown') { e.preventDefault(); if (gridRef.current) gridRef.current.focus(); if (!selected && items[0]) setSelected(items[0].name) } } }, 'q')
          ] }, 'q'),
          lib.state === 'loading' || lib.refreshing ? jsx(GlyphSpinner, { ariaLabel: 'Loading LoRAs' }, 'spin') : null,
          jsx('span', { className: 'stb-count', 'data-testid': 'lrb-count', children: countText }, 'n'),
          lib.state === 'unreachable' ? jsx('span', { className: 'lrb-note', 'data-testid': 'lrb-offline', title: 'The image engine did not answer; catalog LoRAs only', children: 'Engine offline' }, 'off') : null,
          jsx('span', { className: 'fw-grow' }, 'g'),
          jsx(FwButton, { variant: 'ghost', icon: 'restore', 'aria-label': 'Reload LoRAs', title: 'Read the LoRA folder again', 'data-testid': 'lrb-reload', disabled: lib.refreshing, onClick: () => void lib.reload() }, 'r'),
          jsx(FwButton, { variant: 'ghost', icon: 'x', 'aria-label': 'Close LoRAs', title: 'Close (Esc)', 'data-testid': 'lrb-close', onClick: onClose }, 'x')
        ] }, 'head'),
        jsxs('nav', { className: 'stb-cats', 'aria-label': 'Base models', 'data-testid': 'lrb-bases', children: [
          jsx('div', { className: 'stb-cat', 'aria-current': base === ALL, children: jsxs('button', { type: 'button', className: 'stb-cat-pick', 'data-testid': 'lrb-base-all', onClick: () => setBase(ALL), children: [
            jsx('span', { className: 'stb-cat-name', children: 'All LoRAs' }, 'n'), jsx('span', { className: 'stb-cat-n', children: rows.length || '' }, 'c')
          ] }) }, 'all'),
          jsx('div', { className: 'stb-cats-h', children: jsx('span', { className: 'fw-grow', children: 'Base model' }) }, 'h'),
          ...bases.map(([k, n]) => jsx('div', { className: 'stb-cat', 'aria-current': base === k, children: jsxs('button', { type: 'button', className: 'stb-cat-pick', 'data-testid': 'lrb-base', 'data-base': k === NO_BASE ? '' : k, title: k === NO_BASE ? 'Unknown' : k, onClick: () => setBase(k), children: [
            jsx('span', { className: 'stb-cat-name', children: k === NO_BASE ? 'Unknown' : k }, 'n'), jsx('span', { className: 'stb-cat-n', children: n }, 'c')
          ] }) }, k))
        ] }, 'bases'),
        jsxs('div', {
          ref: gridRef, className: 'stb-grid lrb-grid', role: 'listbox', 'aria-label': 'LoRAs', tabIndex: 0, 'data-testid': 'lrb-grid',
          onKeyDown: event => {
            if (event.key === 'ArrowRight') { event.preventDefault(); move(1) }
            else if (event.key === 'ArrowLeft') { event.preventDefault(); move(-1) }
            else if (event.key === 'ArrowDown') { event.preventDefault(); move(cols()) }
            else if (event.key === 'ArrowUp') { event.preventDefault(); move(-cols()) }
            else if (event.key === 'Enter' && current) { event.preventDefault(); add(current) }
          },
          children: [
            jsx('div', { className: 'lrb-tiles', children: items.map(row => {
              const on = addedKeys.includes(row.keyId)
              return jsxs('button', {
                type: 'button', className: cn('stb-tile', row.installed === false && 'is-missing'), role: 'option', 'aria-selected': row.name === selected, 'data-testid': 'lrb-tile', 'data-name': row.name,
                title: row.installed === false ? `${row.label} · Not installed` : row.label, tabIndex: -1, onClick: () => setSelected(row.name), onDoubleClick: () => add(row),
                children: [
                  jsxs('div', { style: { position: 'relative' }, children: [
                    jsx(LoraThumb, { row }, 'i'),
                    on ? jsx('span', { className: 'stb-on', title: 'Added', children: jsx(FwIcon, { name: 'check' }) }, 'on') : null,
                    row.base_model ? jsx('span', { className: 'lrb-tile-base', children: row.base_model }, 'b') : null
                  ] }, 'f'),
                  jsx('span', { className: 'stb-tile-t', children: row.label }, 't')
                ]
              }, row.name)
            }) }, 'tiles'),
            lib.state === 'loading' && !rows.length
              ? jsx('div', { className: 'stb-wait', children: jsx(GlyphSpinner, { ariaLabel: 'Loading LoRAs' }) }, 'w')
              : !items.length ? jsx('div', { className: 'stb-empty', 'data-testid': 'lrb-empty', children: 'No LoRA matches' }, 'e') : null
          ]
        }, 'grid'),
        jsx(LoraDetail, { row: current, added: current ? addedKeys.includes(current.keyId) : false, full, onAdd: add, onRemove, typed, onInsert, onInfo: lib.patchRow }, 'detail')
      ]
    }, 'dlg')
  ] })
}

// Inspector rows, Power Lora Loader style. `picked` holds every added LoRA
// (on or off); strengths are the card values (Raw scales at submit).
// WP7 Power Lora Loader rows; WP8 B2/B5: the shared row component in the
// shared sortable list (the order is the order sent), '+' sits in the
// section header.
function LoraRows({ picked, off, strengths, setStrength, toggle, remove, lib, catalogOptions, typed, onInsert, rawTitle, onReorder }) {
  const rows = useMemo(() => mergeLoraRows(lib.loras, catalogOptions), [lib.loras, catalogOptions])
  const byName = useMemo(() => Object.fromEntries(rows.map(row => [row.name, row])), [rows])
  useEffect(() => { const names = picked.map(o => o.file).filter(name => byName[name] && byName[name].has_preview); if (names.length) void requestLoraThumbs(names) }, [picked.map(o => o.file).join('|'), rows.length])
  if (!picked.length) return jsx('span', { className: 'fim-style-none', 'data-testid': 'fim-lora-none', children: 'None' })
  return jsx(FwSortableList, {
    items: picked.map(option => ({ id: option.key, option })), noun: 'LoRA', testid: 'fim-lora-list', className: 'fim-lrs', onReorder,
    renderItem: ({ option }, { handle }) => {
      const row = byName[option.file] || { name: option.file, label: option.label, triggers: [], catalogThumb: option.thumb_data_url || null }
      const isOff = Boolean(off[option.key])
      const own = catalogTrigger(option)
      const libWords = byName[option.file] ? row.triggers || [] : option.triggers || []
      const words = [...(own ? [own] : []), ...libWords.filter(w => !own.includes(w))].slice(0, 8)
      const value = strengths[option.key] ?? option.strength
      return jsx(FwPickRow, {
        handle, on: !isOff, onToggle: () => toggle(option.key), toggleLabel: `Use ${option.label}`,
        pic: jsx(LoraThumb, { row: { ...row, label: option.label } }), name: option.label, nameTitle: option.file, sub: row.base_model || '',
        onRemove: () => remove(option.key), removeLabel: `Remove ${option.label}`,
        ids: { row: 'fim-lora-row', on: 'fim-lora-on', name: 'fim-lora-name', remove: 'fim-lora-remove' },
        rowProps: { 'data-file': option.file, title: rawTitle(option) },
        children: [
          jsxs('div', { className: 'fim-lr-str', children: [
            jsx(FwSlider, { label: `${option.label} strength`, min: 0, max: 2, step: 0.05, value, onChange: n => setStrength(option.key, n) }, 'r'),
            jsx(FwNumber, { label: `${option.label} strength number`, value, min: 0, max: 2, step: 0.05, onCommit: n => setStrength(option.key, n) }, 'n2')
          ] }, 'str'),
          // WP5 P3: trigger words are offered, never added silently.
          jsx(TriggerChips, { words, typed, onInsert }, 'trig')
        ]
      })
    }
  })
}

// Lane w14-img item 2 (IMG-048): the trigger words a LoRA row offers (its catalog text, then the library's words),
// the same list the row's chips show; used to take them out of the prompt when the LoRA goes off.
function loraWords(option, libRows) {
  const row = (libRows || []).find(item => item.name === option.file)
  const own = catalogTrigger(option)
  const lib = row ? row.triggers || [] : option.triggers || []
  return [...(own ? [own] : []), ...lib.filter(w => !own.includes(w))].slice(0, 8)
}

export { LoraBrowser, LoraRows, loraFileStem, loraWords, mergeLoraRows, useLoraLibrary };
