// Style browser: search, virtualized board grid, board detail, Add (one more
// style after the prompt), and the artist's own categories. Opened from the Style section
// of the Image inspector; Esc closes.
import { FwIcon } from "../../shared/ui/icons.js";
import { FwButton } from "../../shared/ui/primitives/slider.js";
import { useEffect, useMemo, useRef, useState } from "../../shared/util/react.js";
import {
  FAVOURITES_ID, STYLE_NAME_MAX, addCategory, cachedCategories, cachedSearch, categoryErrorText, categoryName, changeCategories, deleteCategory, readCategories,
  readStyleDetail, renameCategory, searchStyles, setBoardInCategory, styleErrorText
} from "./style-api.js";
import { StyleGrid, StyleThumb } from "./style-grid.js";
import { FwPickRow } from "../../shared/ui/components/pick-row.js";
import { FwSortableList } from "../../shared/ui/components/sortable-list.js";
import { GlyphSpinner, cn } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";

const ALL = ''
// "Palette: … Lighting: …" reads as one labelled line per part.
const styleParts = text => String(text || '').split(/(?<=[.!?])\s+(?=[A-Z][A-Za-z]*(?: [a-z]+){0,2}:\s)/).map(part => {
  const m = part.match(/^([A-Z][A-Za-z]*(?: [a-z]+){0,2}):\s+([\s\S]*)$/)
  return m ? { label: m[1], text: m[2] } : { label: '', text: part }
})

// WP8 ST1: results come from the module-scope cache (filled on Image mount),
// so a repeat open renders the grid in its first frame.
function useStyleSearch(query) {
  const [state, setState] = useState(() => {
    const hit = cachedSearch(query)
    return hit ? { q: query.trim(), ...hit, loading: false, error: '' } : { q: null, items: [], total: 0, catalogTotal: 0, loading: true, error: '' }
  })
  useEffect(() => {
    const q = query.trim()
    const cached = cachedSearch(q)
    if (cached) { setState(current => (current.q === q && current.items === cached.items ? current : { q, ...cached, loading: false, error: '' })); return undefined }
    let live = true
    setState(current => ({ ...current, loading: true }))
    const timer = setTimeout(async () => {
      try {
        const reply = await searchStyles(q)
        if (!live) return
        setState({ q, ...reply, loading: false, error: '' })
      } catch (error) {
        if (live) setState({ q, items: [], total: 0, catalogTotal: 0, loading: false, error: styleErrorText(error, 'Styles could not be loaded') })
      }
    }, q ? 160 : 0)
    return () => { live = false; clearTimeout(timer) }
  }, [query])
  return state
}

// WP8 ST2: "My categories" belong to the artist (per user, no project),
// with the built-in Favourites first.
function useStyleCategories() {
  const [doc, setDoc] = useState(() => cachedCategories() || { revision: 0, categories: [] })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const reload = async (keepError = false) => {
    try { setDoc(await readCategories()); if (!keepError) setError('') } catch (err) { setError(styleErrorText(err, 'Categories could not be loaded')) }
  }
  useEffect(() => { void reload() }, [])
  const change = async fn => {
    if (busy) return false
    setBusy(true)
    try {
      setDoc(await changeCategories(doc, fn))
      setError('')
      return true
    } catch (err) {
      setError(categoryErrorText(err))
      if (err && err.reload) await reload(true)
      return false
    } finally { setBusy(false) }
  }
  const favourites = doc.categories.find(cat => cat.id === FAVOURITES_ID) || null
  const favSet = useMemo(() => new Set(favourites ? favourites.boards : []), [favourites])
  const toggleFavourite = id => (favourites ? change(setBoardInCategory(FAVOURITES_ID, id, !favSet.has(id))) : Promise.resolve(false))
  return { categories: doc.categories, busy, error, change, clearError: () => setError(''), favSet, toggleFavourite, hasFavourites: Boolean(favourites) }
}

function CategoryRow({ cat, current, onPick, onRename, onDelete, busy }) {
  const [mode, setMode] = useState('')
  const [name, setName] = useState(cat.name)
  if (mode === 'rename') {
    const commit = async () => { const next = categoryName(name); if (!next || next === cat.name) { setMode(''); return } if (await onRename(next)) setMode('') }
    return jsxs('div', { className: 'stb-cat-edit', 'data-testid': 'stb-cat-rename', children: [
      jsx('input', { className: 'fw-input', 'aria-label': 'Category name', maxLength: STYLE_NAME_MAX, autoFocus: true, value: name, onChange: e => setName(e.target.value),
        onKeyDown: e => { if (e.key === 'Enter') { e.preventDefault(); void commit() } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setName(cat.name); setMode('') } } }, 'i'),
      jsx(FwButton, { variant: 'ghost', icon: 'check', 'aria-label': 'Save name', title: 'Save name', disabled: busy, onClick: () => void commit() }, 'ok')
    ] })
  }
  if (mode === 'delete') {
    return jsxs('div', { className: 'stb-cat', 'aria-current': current, 'data-testid': 'stb-cat-confirm', children: [
      jsx('span', { className: 'stb-cat-name', title: `Delete “${cat.name}”`, children: `Delete “${cat.name}”?` }, 'n'),
      jsx(FwButton, { variant: 'danger', 'data-testid': 'stb-cat-delete-ok', disabled: busy, onClick: async () => { if (await onDelete()) setMode('') }, children: 'Delete' }, 'y'),
      jsx(FwButton, { variant: 'ghost', icon: 'x', 'aria-label': 'Keep category', title: 'Keep', onClick: () => setMode('') }, 'n2')
    ] })
  }
  const builtIn = cat.id === FAVOURITES_ID
  return jsxs('div', { className: 'stb-cat', 'aria-current': current, 'data-testid': 'stb-cat', 'data-name': cat.name, children: [
    jsxs('button', { type: 'button', className: 'stb-cat-pick', onClick: onPick, title: cat.name, children: [
      builtIn ? jsx(FwIcon, { name: 'star', className: 'stb-cat-ic' }, 'i') : null,
      jsx('span', { className: 'stb-cat-name', children: cat.name }, 'n'),
      jsx('span', { className: 'stb-cat-n', children: cat.boards.length }, 'c')
    ] }, 'p'),
    builtIn ? null : jsxs('span', { className: 'stb-cat-acts', children: [
      jsx(FwButton, { variant: 'ghost', icon: 'pencil', 'aria-label': `Rename ${cat.name}`, title: 'Rename', 'data-testid': 'stb-cat-rename-btn', onClick: () => { setName(cat.name); setMode('rename') } }, 'r'),
      jsx(FwButton, { variant: 'ghost', icon: 'x', 'aria-label': `Delete ${cat.name}`, title: 'Delete category', 'data-testid': 'stb-cat-delete-btn', onClick: () => setMode('delete') }, 'd')
    ] }, 'a')
  ] })
}

function StyleCategories({ cats, filter, setFilter, total }) {
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const create = async () => {
    const next = categoryName(name)
    if (!next) { setAdding(false); return }
    if (await cats.change(addCategory(next))) { setAdding(false); setName('') }
  }
  return jsxs('nav', { className: 'stb-cats', 'aria-label': 'Style categories', 'data-testid': 'stb-cats', children: [
    jsx('div', { className: 'stb-cat', 'aria-current': filter === ALL, children: jsxs('button', { type: 'button', className: 'stb-cat-pick', 'data-testid': 'stb-cat-all', onClick: () => setFilter(ALL), children: [
      jsx('span', { className: 'stb-cat-name', children: 'All styles' }, 'n'), jsx('span', { className: 'stb-cat-n', children: total || '' }, 'c')
    ] }) }, 'all'),
    jsxs('div', { className: 'stb-cats-h', children: [
      jsx('span', { className: 'fw-grow', children: 'My categories' }, 't'),
      jsx(FwButton, { variant: 'ghost', icon: 'plus', 'aria-label': 'New category', 'data-testid': 'stb-cat-new', title: 'New category', disabled: cats.busy, onClick: () => { cats.clearError(); setAdding(true) } }, 'add')
    ] }, 'h'),
    ...cats.categories.map(cat => jsx(CategoryRow, {
      cat, current: filter === cat.id, busy: cats.busy, onPick: () => setFilter(cat.id),
      onRename: next => cats.change(renameCategory(cat.id, next)),
      onDelete: async () => { const ok = await cats.change(deleteCategory(cat.id)); if (ok && filter === cat.id) setFilter(ALL); return ok }
    }, cat.id || cat.name)),
    !cats.categories.length && !adding ? jsx('p', { className: 'stb-cats-none', children: 'No categories' }, 'none') : null,
    adding
      ? jsxs('div', { className: 'stb-cat-edit', children: [
          jsx('input', { className: 'fw-input', 'aria-label': 'New category name', 'data-testid': 'stb-cat-name', placeholder: 'Category name', maxLength: STYLE_NAME_MAX, autoFocus: true, value: name, onChange: e => setName(e.target.value),
            onKeyDown: e => { if (e.key === 'Enter') { e.preventDefault(); void create() } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setAdding(false); setName('') } } }, 'i'),
          jsx(FwButton, { variant: 'ghost', icon: 'check', 'aria-label': 'Create category', title: 'Create', 'data-testid': 'stb-cat-create', disabled: cats.busy, onClick: () => void create() }, 'ok')
        ] }, 'new')
      : null,
    cats.error ? jsx('p', { className: 'stb-cats-err', role: 'alert', 'data-testid': 'stb-cats-error', children: cats.error }, 'err') : null
  ] })
}

function StyleDetail({ id, appliedIds, onApply, cats }) {
  const appliedId = appliedIds.has(id) ? id : ''
  const [detail, setDetail] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!id) { setDetail(null); return undefined }
    let live = true
    setError('')
    setDetail(current => (current && current.id === id ? current : null))
    readStyleDetail(id).then(d => { if (live) setDetail(d) }, err => { if (live) setError(styleErrorText(err, 'This style could not be loaded')) })
    return () => { live = false }
  }, [id])
  if (!id) return jsx('aside', { className: 'stb-detail is-empty', 'aria-label': 'Style', 'data-testid': 'stb-detail' })
  const ready = detail && detail.id === id
  return jsxs('aside', { className: 'stb-detail', 'aria-label': 'Style', 'data-testid': 'stb-detail', children: [
    jsxs('div', { className: 'stb-detail-b', children: [
      jsx(StyleThumb, { id, title: ready ? detail.title : '', large: true }, 'img'),
      ready
        ? [
            jsx('h3', { className: 'stb-detail-t', 'data-testid': 'stb-detail-title', children: detail.title }, 't'),
            detail.keywords.length ? jsx('div', { className: 'stb-kw', children: detail.keywords.map(k => jsx('span', { children: k }, k)) }, 'kw') : null,
            jsx('span', { className: 'stb-lbl', children: 'Style text' }, 'l'),
            jsx('div', { className: 'stb-text', 'data-testid': 'stb-style-text', 'data-text': detail.style, children: styleParts(detail.style).map((part, i) => jsxs('span', { children: [part.label ? jsx('b', { children: part.label + ': ' }, 'l') : null, part.text] }, i)) }, 's'),
            cats.categories.length
              ? [
                  jsx('span', { className: 'stb-lbl', children: 'Categories' }, 'cl'),
                  jsx('div', { className: 'stb-incat', role: 'group', 'aria-label': 'Categories', children: cats.categories.map(cat => {
                    const on = cat.boards.includes(id)
                    return jsx(FwButton, { variant: 'secondary', 'aria-pressed': on, 'data-testid': 'stb-incat', 'data-name': cat.name, disabled: cats.busy, title: on ? `Remove from ${cat.name}` : `Add to ${cat.name}`, icon: on ? 'check' : 'plus',
                      onClick: () => void cats.change(setBoardInCategory(cat.id, id, !on)), children: cat.name }, cat.id)
                  }) }, 'cats')
                ]
              : null
          ]
        : error
          ? jsx('p', { className: 'stb-err', role: 'alert', children: error }, 'e')
          : jsx('div', { className: 'stb-wait', style: { position: 'static' }, children: jsx(GlyphSpinner, { ariaLabel: 'Loading style' }) }, 'w')
    ] }, 'b'),
    jsxs('div', { className: 'stb-detail-f', children: [
      jsx(FwButton, { variant: 'primary', 'data-testid': 'stb-apply', disabled: !ready || appliedId === id, title: appliedId === id ? 'This style is applied' : 'Add this style after your prompt',
        onClick: () => onApply(detail), children: appliedId === id ? 'Applied' : 'Add style' }, 'a')
    ] }, 'f')
  ] })
}

// WP8 B2: `applied` is the list of applied styles; Apply adds one more.
function StyleBrowser({ applied, onApply, onClose }) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState(ALL)
  const appliedIds = useMemo(() => new Set(applied.filter(item => item.on).map(item => item.id)), [applied])
  const [selectedId, setSelectedId] = useState(() => { const last = applied[applied.length - 1]; return last ? last.id : '' })
  const search = useStyleSearch(query)
  const cats = useStyleCategories()
  const inputRef = useRef(null)
  useEffect(() => { if (inputRef.current) inputRef.current.focus() }, [])
  const category = filter ? cats.categories.find(cat => cat.id === filter) : null
  useEffect(() => { if (filter && !category && !cats.busy) setFilter(ALL) }, [filter, Boolean(category), cats.busy])
  const items = useMemo(() => {
    if (!category) return search.items
    const inCat = new Set(category.boards)
    return search.items.filter(item => inCat.has(item.id))
  }, [search.items, category])
  const apply = async boardOrId => {
    const board = typeof boardOrId === 'string' ? await readStyleDetail(boardOrId).catch(() => null) : boardOrId
    if (board) onApply(board)
  }
  const countText = search.loading && search.q === null ? '' : category ? `${items.length} in ${category.name}` : search.q ? `${search.total} of ${search.catalogTotal}` : `${search.catalogTotal || search.total} styles`
  return jsxs('div', { className: 'stb-layer', children: [
    jsx('div', { className: 'stb-scrim', 'aria-hidden': 'true', onClick: onClose }, 'scrim'),
    jsxs('div', {
      className: 'stb', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Styles', 'data-testid': 'style-browser',
      onKeyDown: event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose() } },
      children: [
        jsxs('header', { className: 'stb-head', children: [
          jsx('span', { className: 'stb-title', children: 'Styles' }, 't'),
          jsxs('label', { className: 'stb-q', children: [
            jsx(FwIcon, { name: 'search' }, 'i'),
            jsx('input', { ref: inputRef, className: 'fw-input', type: 'search', 'aria-label': 'Search styles', 'data-testid': 'stb-search', placeholder: 'Search styles', autoComplete: 'off', spellCheck: false, value: query,
              onChange: e => setQuery(e.target.value),
              onKeyDown: e => { if (e.key === 'ArrowDown') { e.preventDefault(); const grid = e.currentTarget.closest('.stb').querySelector('.stb-grid'); if (grid) grid.focus(); if (!selectedId && items[0]) setSelectedId(items[0].id) } } }, 'q')
          ] }, 'q'),
          search.loading ? jsx(GlyphSpinner, { ariaLabel: 'Searching' }, 'spin') : null,
          jsx('span', { className: 'stb-count', 'data-testid': 'stb-count', children: countText }, 'n'),
          jsx('span', { className: 'fw-grow' }, 'g'),
          jsx(FwButton, { variant: 'ghost', icon: 'x', 'aria-label': 'Close styles', title: 'Close (Esc)', 'data-testid': 'stb-close', onClick: onClose }, 'x')
        ] }, 'head'),
        jsx(StyleCategories, { cats, filter, setFilter, total: search.catalogTotal }, 'cats'),
        jsx(StyleGrid, {
          items, selectedId, appliedIds, onSelect: setSelectedId, onApply: id => void apply(id),
          favourites: cats.hasFavourites ? cats.favSet : null, onFavourite: id => void cats.toggleFavourite(id), favBusy: cats.busy,
          empty: search.loading && search.q === null
            ? jsx('div', { className: 'stb-wait', children: jsx(GlyphSpinner, { ariaLabel: 'Loading styles' }) }, 'w')
            : search.error
              ? jsx('div', { className: cn('stb-empty', 'stb-err'), role: 'alert', children: search.error }, 'e')
              : !items.length && !search.loading
                ? jsx('div', { className: 'stb-empty', 'data-testid': 'stb-empty', children: category && !category.boards.length ? 'No styles in this category' : 'No style matches' }, 'e')
                : null
        }, 'grid'),
        jsx(StyleDetail, { id: selectedId, appliedIds, onApply: board => void apply(board), cats }, 'detail')
      ]
    }, 'dlg')
  ] })
}

// Inspector section (WP8 B2/B5): '+' in the header opens the browser; one
// row per applied style (handle, on/off, preview, name, remove), ordered by
// drag and drop. WP5 ST3: each style's text lives in the prompt field; a row
// names the board only.
function StyleSection({ styles, onBrowse, onToggle, onRemove, onReorder, FwSection, open = true, onFold }) {
  // E3/item 1: Style folds like every other section; folded, it names the styles that are on.
  const onNames = styles.filter(item => item.on).map(item => item.title)
  return jsx(FwSection, {
    id: 'style', testid: 'fim-style', title: 'Style', icon: 'image', open, onToggle: onFold, summary: onNames.length ? onNames.join(', ') : 'none',
    action: jsx(FwButton, { variant: 'ghost', icon: 'plus', 'data-testid': 'fim-style-browse', title: 'Browse styles', 'aria-label': 'Browse styles', onClick: onBrowse }),
    children: styles.length
      ? jsx(FwSortableList, {
          items: styles, noun: 'Style', testid: 'fim-style-list', onReorder,
          renderItem: (item, { handle }) => jsx(FwPickRow, {
            handle, on: item.on, onToggle: () => onToggle(item.id), toggleLabel: `Use ${item.title}`,
            pic: jsx(StyleThumb, { id: item.id, title: item.title, large: true }), name: item.title,
            sub: item.text !== item.style ? 'Edited' : '',
            onRemove: () => onRemove(item.id), removeLabel: `Remove ${item.title}`,
            ids: { row: 'fim-style-row', on: 'fim-style-on', name: 'fim-style-name', remove: 'fim-style-remove' }, rowProps: { 'data-board': item.id }
          })
        })
      : jsx('span', { className: 'fim-style-none', 'data-testid': 'fim-style-none', children: 'None' })
  })
}

export { StyleBrowser, StyleSection };
