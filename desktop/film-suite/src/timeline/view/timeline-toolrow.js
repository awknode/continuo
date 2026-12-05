// The Cut page's ONE tool row (board E5-A, lanes w3-cut, w10-cut item 2, p5e-cut / cut decision 12): Select, Trim,
// Blade, Slip, Slide · Snap, Linked, Beats · Fit to beats · Undo / Redo · Zoom, as square icon buttons like
// Resolve's Cut/Edit toolbar (tooltip = action + key), groups separated by space. What does not fit the width goes
// into a More menu at the end of the row, least used first, so at 496 every one of the 14 actions stays reachable.
// Every tool is a key too (A B T Y U, timeline-keys.js), every toggle a view preference (resettable: double-click
// the row resets to Select / all on).
//   Select  body drag moves, edges trim, cuts roll (the default; Ctrl+drag slips)
//   Blade   a click on a clip cuts that track there (Ctrl+Shift+K cuts every track at the playhead)
//   Trim    edges and cuts only; a body click selects, never moves
//   Slip    a body drag slips the clip's source (Alt+Ctrl+← / → by keys)
//   Slide   a body drag on V1 moves the clip between its neighbours (slide)
import { useEffect, useLayoutEffect, useRef, useState } from "../../shared/util/react.js";
import { jsx, jsxs } from "react/jsx-runtime";
import { FwIcon } from "../../shared/ui/icons.js";
import { SEL } from "./sel-look.js";

const TOOLS = [
  { id: 'select', label: 'Select', key: 'A', icon: 'pointer', title: 'Select' },
  { id: 'trim', label: 'Trim', key: 'T', icon: 'trim', title: 'Trim' },
  { id: 'blade', label: 'Blade', key: 'B', icon: 'blade', title: 'Blade' },
  { id: 'slip', label: 'Slip', key: 'Y', icon: 'slip', title: 'Slip' },
  { id: 'slide', label: 'Slide', key: 'U', icon: 'slide', title: 'Slide' }
]

// Into More first (least used first); Select and Undo stay longest.
const HIDE_ORDER = ['fit-beats', 'linked', 'slide', 'zoom-in', 'zoom-out', 'redo', 'zoom-fit', 'beats', 'slip', 'trim', 'snap', 'blade', 'undo', 'select']

const TOOLROW_CSS = `
.tlv-tools{--tlv-tool-ic:16px;display:flex;align-items:center;gap:12px;flex:0 0 auto;min-width:0;height:var(--fw-bar-h,2.25rem);padding:0 8px;border-bottom:1px solid var(--fw-line);background:var(--fw-s2);overflow:hidden}
.tlv-tgroup{display:flex;align-items:center;gap:2px;flex:none}
/* w12-look2 (decision 3): the single-select Tool group sits on the neutral track (look A visible). */
.tlv-tgroup[aria-label=Tool]{padding:2px;border-radius:var(--fw-r-track,5px);background:var(--fw-track)}
.tlv .tlv-tool{display:inline-grid;place-items:center;flex:none;box-sizing:border-box;width:var(--fw-ctl-h,1.75rem);height:var(--fw-ctl-h,1.75rem);padding:0;border:1px solid transparent;border-radius:var(--fw-r1);background:transparent;color:var(--fw-t2);font:inherit;cursor:pointer}
.tlv .tlv-tool:hover:not([aria-disabled=true]){background:var(--fw-s3);color:var(--fw-t1)}
.tlv .tlv-tool[aria-pressed=true],.tlv .tlv-tool[aria-pressed=true]:hover,.tlv .tlv-tool[aria-expanded=true]{${SEL}}
/* w24-rest (maintainer review: Snap / Linked / Beats on read barely apart from off on dark): a pressed on/off toggle also carries a
   2 px underline in the text colour (look A: neutral, never accent), so its state reads at a glance like Resolve's lit toggles. */
.tlv .tlv-tool[data-kind=check]{position:relative}
.tlv .tlv-tool[data-kind=check][aria-pressed=false]:not(:hover){color:var(--fw-t3)}
.tlv .tlv-tool[data-kind=check][aria-pressed=true]::after{content:'';position:absolute;left:6px;right:6px;bottom:2px;border-bottom:2px solid var(--ui-text-primary)}
.tlv .tlv-tool:focus-visible{outline:2px solid var(--fw-accent);outline-offset:-2px}
.tlv .tlv-tool:disabled,.tlv .tlv-tool[aria-disabled=true]{color:var(--fw-t3);cursor:not-allowed;background:transparent}
.tlv .tlv-tool svg{width:16px;height:var(--tlv-tool-ic);flex:none}
.tlv .tlv-tool[data-off],.tlv-tgroup[data-off]{display:none}
.tlv-tspacer{flex:1 1 auto;min-width:0;margin-left:-12px}
.tlv-tmenu{position:fixed;z-index:90;min-width:200px;max-width:260px}
.tlv-tmenu .fw-menu-i svg{width:16px;height:var(--tlv-tool-ic,1rem);flex:none;color:var(--fw-t2)}
.tlv-tmenu .tlv-tmk{margin-left:auto;color:var(--fw-t3)}
.tlv-tmenu .tlv-tmc{width:16px;height:var(--tlv-tool-ic,1rem);flex:none;display:inline-grid;place-items:center}
`

// w36-disabled GEM-204: an off tool stays focusable (aria-disabled + guard) and its tooltip reads "<Action> · <reason>".
function ToolButton({ id, label, icon, title, pressed, onClick, disabled = false, testid, off = false, kind }) {
  const tip = disabled && title && !title.startsWith(label + ' · ') ? `${label} · ${title}` : title
  return jsx('button', { type: 'button', className: 'fw-tlbtn tlv-tool', 'data-testid': testid || `tl-tool-${id}`, 'data-tool': id, 'data-kind': kind || undefined, 'data-off': off ? '' : undefined, 'aria-hidden': off ? 'true' : undefined, tabIndex: off ? -1 : undefined, 'aria-pressed': pressed === undefined ? undefined : pressed, 'aria-label': label, title: tip, 'aria-disabled': disabled ? 'true' : undefined, onClick: event => { if (disabled) { event.preventDefault(); return } if (onClick) onClick(event) }, children: jsx(FwIcon, { name: icon }) })
}

/** The row's actions as data, in row order and grouped: one source for the buttons and the More menu. */
function rowItems({ tool, onTool, toggles, onToggle, edit, view, zoom, fit }) {
  const v = view && view.current
  const groups = [
    { id: 'Tool', items: TOOLS.map(t => ({ id: t.id, label: t.label, icon: t.icon, key: t.key, title: `${t.title} (${t.key})`, kind: 'radio', pressed: tool === t.id, run: () => onTool(t.id) })) },
    { id: 'Snapping', items: [
      { id: 'snap', label: 'Snap', icon: 'magnet', key: 'N', kind: 'check', pressed: toggles.snap, title: `Snap to edges, playhead and markers: ${toggles.snap ? 'on' : 'off'} (N)`, run: () => onToggle('snap') },
      { id: 'linked', label: 'Linked', icon: 'link', kind: 'check', pressed: toggles.linked, title: `Linked: IN–OUT edits cut the sound tracks A1–A3 too: ${toggles.linked ? 'on' : 'off'}`, run: () => onToggle('linked') },
      { id: 'beats', label: 'Beats', icon: 'metronome', kind: 'check', pressed: toggles.beats, title: `Snap to the song's beats, downbeats and sections: ${toggles.beats ? 'on' : 'off'}`, run: () => onToggle('beats') }
    ] },
    // Fit to beats (the agent's fit_to_beats): the selected V1 clips, or every V1 clip when none is selected.
    fit ? { id: 'Fit', items: [{ id: 'fit-beats', label: 'Fit to beats', icon: 'fit-beats', kind: 'cmd', disabled: Boolean(fit.refuse), title: fit.refuse || fit.title, run: fit.run }] } : null,
    // w33-design GEM-201 point 2: Undo / Redo live in the page bar (the shared pair after the cut's name), not here.
    zoom ? { id: 'Zoom', spacer: true, items: [
      { id: 'zoom-out', testid: 'tl-zoom-out', label: 'Zoom out', icon: 'zoom-out', key: '-', kind: 'cmd', title: 'Zoom out (-)', run: () => v && v.zoomOut() },
      { id: 'zoom-in', testid: 'tl-zoom-in', label: 'Zoom in', icon: 'zoom-in', key: '=', kind: 'cmd', title: 'Zoom in (=)', run: () => v && v.zoomIn() },
      { id: 'zoom-fit', testid: 'tl-zoom-fit', label: 'Fit the cut', icon: 'whole', key: 'Shift+Z', kind: 'cmd', title: 'Fit the cut (Shift+Z)', run: () => v && v.fit() }
    ] } : null
  ]
  return groups.filter(Boolean)
}

/** Which items go into More at `width` (px of the row's content box): fixed square buttons, so pure arithmetic. */
function overflowAt(groups, width, { btn, inner, gap, trackPad }) {
  const hidden = new Set()
  const need = () => {
    let w = 0, n = 0
    for (const g of groups) {
      const shown = g.items.filter(i => !hidden.has(i.id)).length
      if (!shown) continue
      w += shown * btn + (shown - 1) * inner + (g.id === 'Tool' ? 2 * trackPad : 0)
      n += 1
    }
    if (hidden.size) { w += btn; n += 1 }
    return w + Math.max(0, n - 1) * gap
  }
  const present = new Set(groups.flatMap(g => g.items.map(i => i.id)))
  for (const id of HIDE_ORDER) {
    if (need() <= width + 0.5) break
    if (present.has(id)) hidden.add(id)
  }
  return hidden
}

function MoreMenu({ items, at, onClose }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    // Right edge under the More button, wherever the fixed menu's containing block is (a contained ancestor moves it).
    const b = el.getBoundingClientRect()
    el.style.left = (parseFloat(el.style.left) + (at.right - b.right)) + 'px'
    el.style.top = (parseFloat(el.style.top) + (at.top - b.top)) + 'px'
    const first = el.querySelector('[role^="menuitem"]:not([aria-disabled="true"])')
    if (first) first.focus()
  }, [])
  useEffect(() => {
    const down = e => { if (ref.current && !ref.current.contains(e.target) && !(e.target.closest && e.target.closest('[data-testid="tl-tools-more"]'))) onClose(false) }
    const key = e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(true); return }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
      const list = [...ref.current.querySelectorAll('[role^="menuitem"]')]
      const i = list.indexOf(document.activeElement)
      e.preventDefault(); e.stopPropagation()
      const next = list[(i + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length]
      if (next) next.focus()
    }
    document.addEventListener('pointerdown', down, true)
    document.addEventListener('keydown', key, true)
    return () => { document.removeEventListener('pointerdown', down, true); document.removeEventListener('keydown', key, true) }
  }, [])
  const role = k => (k === 'radio' ? 'menuitemradio' : k === 'check' ? 'menuitemcheckbox' : 'menuitem')
  return jsx('div', { ref, className: 'fw-menu tlv-menu tlv-tmenu', role: 'menu', 'aria-label': 'More tools', 'data-testid': 'tl-tools-menu', 'data-ready': 'true', style: { left: (at.right - 200) + 'px', top: at.top + 'px' },
    children: items.map(it => jsxs('button', { type: 'button', role: role(it.kind), className: 'fw-menu-i', 'data-cmd': it.id, 'aria-checked': it.kind === 'cmd' ? undefined : Boolean(it.pressed), 'aria-disabled': it.disabled ? 'true' : undefined, title: it.title,
      onClick: () => { if (it.disabled) return; onClose(true); it.run() }, children: [
        jsx('span', { className: 'tlv-tmc', 'aria-hidden': 'true', children: it.kind !== 'cmd' && it.pressed ? jsx(FwIcon, { name: 'check' }) : null }, 'c'),
        jsx(FwIcon, { name: it.icon }, 'i'),
        jsx('span', { children: it.label }, 't'),
        it.key ? jsx('span', { className: 'tlv-tmk', children: it.key }, 'k') : null
      ] }, it.id)) })
}

/**
 * `tool` / `onTool`; `toggles` = { snap, linked, beats } with `onToggle(key)`; `edit` (undo / redo,
 * canUndo / canRedo); `view` (zoomIn / zoomOut / fit through viewRef).
 */
function ToolRow({ tool, onTool, toggles, onToggle, onReset, edit, view, zoom = true, fit = null }) {
  const groups = rowItems({ tool, onTool, toggles, onToggle, edit, view, zoom, fit })
  const rowRef = useRef(null), moreRef = useRef(null)
  const [width, setWidth] = useState(0)
  const [metrics, setMetrics] = useState(null)
  const [menu, setMenu] = useState(null)
  useLayoutEffect(() => {
    const row = rowRef.current
    if (!row) return
    const measure = () => {
      const cs = getComputedStyle(row)
      const content = row.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
      const g = row.querySelector('.tlv-tgroup[aria-label="Tool"]')
      // The button size is the control token (--fw-ctl-h); read it from the token so a hidden button never reads 0.
      const probe = document.createElement('span')
      probe.style.cssText = 'position:absolute;visibility:hidden;width:var(--fw-ctl-h,1.75rem)'
      row.appendChild(probe)
      const btn = probe.getBoundingClientRect().width
      probe.remove()
      setMetrics({ btn, gap: parseFloat(cs.columnGap) || 12, inner: g ? parseFloat(getComputedStyle(g).columnGap) || 2 : 2, trackPad: g ? parseFloat(getComputedStyle(g).paddingLeft) || 0 : 0 })
      setWidth(content)
    }
    measure()
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null
    if (ro) ro.observe(row)
    return () => { if (ro) ro.disconnect() }
  }, [])
  const hidden = metrics && width > 0 ? overflowAt(groups, width, metrics) : new Set()
  const hiddenItems = groups.flatMap(g => g.items).filter(i => hidden.has(i.id))
  useEffect(() => { if (menu && !hiddenItems.length) setMenu(null) }, [hiddenItems.length])
  const openMenu = () => {
    if (menu) { setMenu(null); return }
    const r = moreRef.current.getBoundingClientRect()
    setMenu({ right: r.right, top: r.bottom + 4 })
  }
  const closeMenu = refocus => { setMenu(null); if (refocus && moreRef.current) moreRef.current.focus() }
  const children = []
  for (const g of groups) {
    const allOff = g.items.every(i => hidden.has(i.id))
    if (g.spacer) children.push(jsx('span', { className: 'tlv-tspacer' }, 'sp-' + g.id))
    children.push(jsx('div', { className: 'tlv-tgroup', role: 'group', 'aria-label': g.id, 'data-off': allOff ? '' : undefined, children: g.items.map(i => jsx(ToolButton, { id: i.id, testid: i.testid, label: i.label, icon: i.icon, title: i.title, kind: i.kind, pressed: i.kind === 'cmd' ? undefined : i.pressed, disabled: Boolean(i.disabled), off: hidden.has(i.id), onClick: i.run }, i.id)) }, g.id))
  }
  if (!groups.some(g => g.spacer)) children.push(jsx('span', { className: 'tlv-tspacer' }, 'sp'))
  if (hiddenItems.length) children.push(jsx('button', { ref: moreRef, type: 'button', className: 'fw-tlbtn tlv-tool', 'data-testid': 'tl-tools-more', 'data-hidden': hiddenItems.map(i => i.id).join(','), 'aria-haspopup': 'menu', 'aria-expanded': Boolean(menu), 'aria-label': 'More tools', title: `More: ${hiddenItems.map(i => i.label).join(', ')}`, onClick: openMenu, children: jsx(FwIcon, { name: 'more' }) }, 'more'))
  return jsxs('div', { ref: rowRef, className: 'tlv-tools', role: 'toolbar', 'aria-label': 'Cut tools', 'data-testid': 'tl-tools', 'data-tool': tool, 'data-hidden': hiddenItems.map(i => i.id).join(','), onDoubleClick: event => { if (event.target === event.currentTarget) onReset() }, children: [
    ...children,
    menu && hiddenItems.length ? jsx(MoreMenu, { items: hiddenItems, at: menu, onClose: closeMenu }, 'menu') : null
  ] })
}

export { HIDE_ORDER, TOOLROW_CSS, TOOLS, ToolRow, overflowAt }
