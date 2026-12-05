// One reorderable list (WP8 B2), same interaction model as the codex-quota
// usage-order list: pointer events, no HTML5 drag and drop. Only the handle
// starts a drag; the dragged row follows the pointer, lifted, and the others
// slide (transform, 140 ms) to open the target slot. Keyboard on the handle:
// Space/Enter lifts, ArrowUp/ArrowDown move, Space/Enter drops, Escape (or
// leaving the handle) cancels. The handle's aria-label says the position.
import { useEffect, useRef, useState } from "../../util/react.js";
import { cn } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";

const moveItem = (list, from, to) => {
  const next = list.slice()
  const [it] = next.splice(from, 1)
  next.splice(to, 0, it)
  return next
}

// Slot index for the dragged row's midpoint over rows with these midpoints.
const dropIndex = (mids, y, from) => {
  let to = 0
  for (let i = 0; i < mids.length; i++) if (i !== from && y > mids[i]) to += 1
  return to
}

// 2 x 3 dots, 2 px each: crisp at any zoom.
function GripDots() {
  const dot = (x, y, k) => jsx('rect', { x, y, width: 2, height: 2 }, k)
  return jsx('svg', { viewBox: '0 0 6 12', width: 6, height: 12, fill: 'currentColor', 'aria-hidden': true, focusable: 'false',
    children: [dot(0, 0, 1), dot(4, 0, 2), dot(0, 5, 3), dot(4, 5, 4), dot(0, 10, 5), dot(4, 10, 6)] })
}

const SETTLE_MS = 150

/**
 * items: [{ id }]; onReorder(ids) gets the new id order.
 * renderItem(item, { handle, index, dragging }) draws one row and places `handle`.
 * noun names an item in the handle's label ("Style", "LoRA").
 */
function FwSortableList({ items, onReorder, renderItem, noun = 'Item', testid, className }) {
  const [drag, setDrag] = useState(null) // { id, from, to, dy, kbd, settling }
  const refs = useRef({})
  const geo = useRef(null)
  const ids = items.map(item => item.id)
  const canSort = Boolean(onReorder) && ids.length > 1
  const dragRef = useRef(null)
  dragRef.current = drag
  // A list that changes under a drag (row removed elsewhere) ends the drag.
  const key = ids.join('|')
  useEffect(() => { if (dragRef.current && !ids.includes(dragRef.current.id)) setDrag(null) }, [key])

  const commit = (from, to) => { if (from !== to) onReorder(moveItem(ids, from, to)) }
  const measure = () => {
    const rects = ids.map(id => (refs.current[id] ? refs.current[id].getBoundingClientRect() : null))
    return { tops: rects.map(r => (r ? r.top : 0)), heights: rects.map(r => (r ? r.height : 0)), mids: rects.map(r => (r ? r.top + r.height / 2 : 0)) }
  }

  const startPointer = (event, id) => {
    if (!canSort || event.button !== 0) return
    event.preventDefault()
    const from = ids.indexOf(id)
    const y0 = event.clientY
    geo.current = { ...measure(), y0 }
    setDrag({ id, from, to: from, dy: 0, kbd: false })
    const body = event.currentTarget.ownerDocument.body
    body.style.cursor = 'grabbing'
    const win = event.currentTarget.ownerDocument.defaultView
    const sel = win.getSelection && win.getSelection()
    if (sel && sel.removeAllRanges) sel.removeAllRanges()
    const move = ev => {
      ev.preventDefault()
      const g = geo.current
      const dy = ev.clientY - g.y0
      const to = dropIndex(g.mids, g.mids[from] + dy, from)
      setDrag(d => (d ? { ...d, dy, to } : d))
    }
    const cleanup = () => {
      win.removeEventListener('pointermove', move)
      win.removeEventListener('pointerup', up)
      win.removeEventListener('pointercancel', cancel)
      body.style.cursor = ''
    }
    const up = () => {
      cleanup()
      // Glide into the slot, then commit the new order.
      setDrag(d => (d ? { ...d, settling: true } : d))
      setTimeout(() => {
        const d = dragRef.current
        setDrag(null)
        if (d && d.id === id) commit(d.from, d.to)
      }, SETTLE_MS)
    }
    const cancel = () => { cleanup(); setDrag(null) }
    win.addEventListener('pointermove', move)
    win.addEventListener('pointerup', up)
    win.addEventListener('pointercancel', cancel)
  }

  const onKey = (event, id) => {
    if (!canSort) return
    const i = ids.indexOf(id)
    const d = dragRef.current
    if (!d || !d.kbd) {
      if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault()
        geo.current = measure()
        setDrag({ id, from: i, to: i, dy: 0, kbd: true })
      }
      return
    }
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault()
      setDrag(cur => ({ ...cur, to: Math.max(0, Math.min(ids.length - 1, cur.to + (event.key === 'ArrowUp' ? -1 : 1))) }))
    } else if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault()
      setDrag(null)
      commit(d.from, d.to)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      setDrag(null)
    } else if (event.key === 'Tab') setDrag(null)
  }

  // Where each row is drawn during a drag: the dragged one follows the
  // pointer (or jumps slot to slot by keyboard); the rest shift by its height.
  const shiftFor = i => {
    if (!drag || !geo.current) return 0
    const { from, to } = drag
    const g = geo.current
    const h = (g.heights[from] || 0) + (from + 1 < g.tops.length ? g.tops[from + 1] - g.tops[from] - g.heights[from] : from > 0 ? g.tops[from] - g.tops[from - 1] - g.heights[from - 1] : 0)
    if (i === from) {
      if (!drag.kbd && !drag.settling) return drag.dy
      return to > from ? g.tops[to] + g.heights[to] - (g.tops[from] + g.heights[from]) : g.tops[to] - g.tops[from]
    }
    if (from < to && i > from && i <= to) return -h
    if (from > to && i >= to && i < from) return h
    return 0
  }

  return jsx('div', {
    className: cn('fw-sort', drag && 'is-sorting', className), 'data-testid': testid, role: 'list',
    children: items.map((item, i) => {
      const dragging = Boolean(drag && drag.id === item.id)
      const lifted = dragging && !drag.settling
      const pos = dragging ? drag.to : i
      const handle = canSort
        ? jsx('button', {
            type: 'button', className: 'fw-sort-h', 'data-testid': 'fw-sort-handle', 'aria-pressed': dragging && drag.kbd ? true : undefined,
            'aria-label': `${noun} ${pos + 1} of ${ids.length} · Move (Space, arrow keys)`,
            title: 'Reorder',
            onPointerDown: event => startPointer(event, item.id),
            onKeyDown: event => onKey(event, item.id),
            onBlur: () => { const d = dragRef.current; if (d && d.kbd) setDrag(null) },
            children: jsx(GripDots, {})
          }, 'h')
        : null
      return jsx('div', {
        ref: node => { refs.current[item.id] = node },
        role: 'listitem', className: cn('fw-sort-i', lifted && 'is-lifted', dragging && 'is-dragging'), 'data-sort-id': item.id,
        style: {
          transform: drag ? `translateY(${shiftFor(i)}px)` : undefined,
          transition: drag && !(dragging && !drag.kbd && !drag.settling) ? 'transform 140ms cubic-bezier(.2,.7,.3,1)' : 'none',
          zIndex: dragging ? 2 : undefined
        },
        children: renderItem(item, { handle, index: i, dragging })
      }, item.id)
    })
  })
}

// Square edges (WP8 B4); the lifted row reads by its shadow and accent line.
const FW_SORT_CSS = `
.fw-sort{position:relative;display:grid;gap:6px;min-width:0}
.fw-sort-i{position:relative;min-width:0}
.fw-sort.is-sorting{user-select:none}
.fw-sort-i.is-lifted{box-shadow:0 0 0 1px var(--fw-accent-ring),0 10px 24px rgb(0 0 0 / .55)}
.fw-sort-h{flex:none;display:grid;place-items:center;width:16px;height:28px;padding:0;border:0;border-radius:2px;background:transparent;color:var(--fw-t3);cursor:grab;touch-action:none}
.fw-sort-h:hover{background:var(--fw-hover);color:var(--fw-t1)}
.fw-sort-i.is-dragging .fw-sort-h{cursor:grabbing}
.fw-sort-h[aria-pressed=true]{color:var(--fw-t1);background:var(--fw-sel-bg);box-shadow:var(--fw-sel-shadow)}
`

export { FW_SORT_CSS, FwSortableList, moveItem };
