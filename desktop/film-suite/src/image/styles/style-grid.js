// Virtualized thumbnail grid: only the rows in view (plus a small overscan)
// are in the DOM, so 3,549 boards cost the same as one screen of them.
import { FwIcon } from "../../shared/ui/icons.js";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "../../shared/util/react.js";
import { onThumbs, requestThumbs, thumbOf } from "./style-api.js";
import { jsx, jsxs } from "react/jsx-runtime";

const STYLE_TILE_MIN = 148
const STYLE_GAP = 12
const STYLE_PAD = 16
const STYLE_TITLE_H = 38
const STYLE_OVERSCAN = 2

// Re-renders when any thumbnail arrives; returns the lookup.
function useStyleThumbs() {
  const [, bump] = useState(0)
  useEffect(() => onThumbs(() => bump(n => n + 1)), [])
  return thumbOf
}

function StyleThumb({ id, title, large = false }) {
  const thumb = useStyleThumbs()
  const src = id ? thumb(id) : null
  const [broken, setBroken] = useState(false)
  useEffect(() => { setBroken(false); if (id && large) void requestThumbs([id]) }, [id])
  const show = src && !broken
  return jsx('div', { className: 'stb-img' + (show ? '' : ' is-none'), 'data-thumb': show ? 'image' : src === null || broken ? 'none' : 'wait', children: show
    ? jsx('img', { src, alt: title || '', draggable: false, loading: 'lazy', decoding: 'async', onError: () => setBroken(true) })
    : null })
}

function gridGeometry(width) {
  const inner = Math.max(0, width - STYLE_PAD * 2)
  const cols = Math.max(1, Math.floor((inner + STYLE_GAP) / (STYLE_TILE_MIN + STYLE_GAP)))
  const tile = cols ? Math.floor((inner - STYLE_GAP * (cols - 1)) / cols) : inner
  return { cols, tile, rowH: tile + STYLE_TITLE_H + STYLE_GAP }
}

function StyleGrid({ items, selectedId, appliedIds, onSelect, onApply, gridRef, empty, favourites = null, onFavourite, favBusy = false }) {
  const ownRef = useRef(null)
  const ref = gridRef || ownRef
  const [box, setBox] = useState({ w: 0, h: 0, top: 0 })
  useLayoutEffect(() => {
    const node = ref.current
    if (!node) return undefined
    const read = () => setBox(current => (current.w === node.clientWidth && current.h === node.clientHeight ? current : { ...current, w: node.clientWidth, h: node.clientHeight }))
    read()
    if (typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(read)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  const { cols, tile, rowH } = gridGeometry(box.w)
  const rows = Math.ceil(items.length / cols)
  const first = Math.max(0, Math.floor(box.top / rowH) - STYLE_OVERSCAN)
  const last = Math.min(rows, Math.ceil((box.top + box.h) / rowH) + STYLE_OVERSCAN)
  const visibleIds = []
  for (let r = first; r < last; r += 1) for (let c = 0; c < cols; c += 1) { const item = items[r * cols + c]; if (item) visibleIds.push(item.id) }
  const visibleKey = visibleIds.join('|')
  useEffect(() => {
    if (!visibleIds.length) return undefined
    const timer = setTimeout(() => void requestThumbs(visibleIds), 90)
    return () => clearTimeout(timer)
  }, [visibleKey])
  // A new result list starts at the top.
  const itemsKey = items.length + ':' + (items[0] ? items[0].id : '')
  useEffect(() => { const node = ref.current; if (node) { node.scrollTop = 0; setBox(current => ({ ...current, top: 0 })) } }, [itemsKey])

  const indexOf = useCallback(id => items.findIndex(item => item.id === id), [items])
  const reveal = index => {
    const node = ref.current
    if (!node || index < 0) return
    const top = STYLE_PAD + Math.floor(index / cols) * rowH
    if (top < node.scrollTop) node.scrollTop = top - STYLE_PAD
    else if (top + rowH > node.scrollTop + node.clientHeight) node.scrollTop = top + rowH - node.clientHeight + STYLE_PAD
  }
  const move = delta => {
    if (!items.length) return
    const at = indexOf(selectedId)
    const next = at < 0 ? 0 : Math.max(0, Math.min(items.length - 1, at + delta))
    onSelect(items[next].id)
    reveal(next)
  }
  const rowEls = []
  for (let r = first; r < last; r += 1) {
    const tiles = []
    for (let c = 0; c < cols; c += 1) {
      const item = items[r * cols + c]
      if (!item) break
      const fav = favourites ? favourites.has(item.id) : false
      tiles.push(jsxs('div', { className: 'stb-cell', role: 'presentation', children: [
        jsxs('button', {
          type: 'button', className: 'stb-tile', role: 'option', 'aria-selected': item.id === selectedId, 'data-testid': 'stb-tile', 'data-id': item.id,
          title: item.title, tabIndex: -1, onClick: () => onSelect(item.id), onDoubleClick: () => onApply(item.id),
          children: [
            jsxs('div', { style: { position: 'relative' }, children: [
              jsx(StyleThumb, { id: item.id, title: item.title }, 'i'),
              appliedIds.has(item.id) ? jsx('span', { className: 'stb-on', title: 'Applied', children: jsx(FwIcon, { name: 'check' }) }, 'on') : null
            ] }, 'f'),
            jsx('span', { className: 'stb-tile-t', children: item.title }, 't')
          ]
        }, 'b'),
        // WP8 ST2: a star adds the board to Favourites without selecting it.
        favourites ? jsx('button', {
          type: 'button', tabIndex: -1, className: 'stb-fav', 'data-testid': 'stb-fav', 'data-id': item.id, 'aria-pressed': fav, disabled: favBusy,
          'aria-label': fav ? `Remove ${item.title} from Favourites` : `Add ${item.title} to Favourites`, title: fav ? 'Remove from Favourites' : 'Add to Favourites',
          onClick: () => onFavourite(item.id), children: jsx(FwIcon, { name: 'star' })
        }, 'fav') : null
      ] }, item.id))
    }
    rowEls.push(jsx('div', { className: 'stb-row', 'data-testid': 'stb-row', role: 'presentation', style: { top: STYLE_PAD + r * rowH + 'px', gridTemplateColumns: `repeat(${cols}, ${tile}px)` }, children: tiles }, r))
  }
  return jsxs('div', {
    ref, className: 'stb-grid', role: 'listbox', 'aria-label': 'Styles', tabIndex: 0, 'data-testid': 'stb-grid', 'data-rows': rows,
    'aria-activedescendant': undefined,
    onScroll: event => { const top = event.currentTarget.scrollTop; setBox(current => (Math.abs(current.top - top) < 1 ? current : { ...current, top })) },
    onKeyDown: event => {
      if (event.key === 'ArrowRight') { event.preventDefault(); move(1) }
      else if (event.key === 'ArrowLeft') { event.preventDefault(); move(-1) }
      else if (event.key === 'ArrowDown') { event.preventDefault(); move(cols) }
      else if (event.key === 'ArrowUp') { event.preventDefault(); move(-cols) }
      else if (event.key === 'Enter' && selectedId) { event.preventDefault(); onApply(selectedId) }
    },
    children: [
      jsx('div', { className: 'stb-space', style: { height: (rows ? STYLE_PAD * 2 + rows * rowH - STYLE_GAP : 0) + 'px' }, children: rowEls }, 'space'),
      empty || null
    ]
  })
}

export { StyleGrid, StyleThumb, gridGeometry, useStyleThumbs };
