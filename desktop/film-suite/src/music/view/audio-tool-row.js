// Lane w16-tv item 1 (D-2 Tafel 2a, tafel2-kit variants-d2.js editTools; DESIGN.md "Time view" tool row): the Audio Edit
// page's ONE tool row, 36 px above the lanes. The reference is the Cut page's tool row (timeline-toolrow.js, after
// Resolve's Cut/Edit toolbar): square 28 px ghost icons with tooltip = action + key, groups separated by 12 px space,
// the single-select Tool group on the neutral track, View at the right end, and a More menu for what does not fit
// (least used first), so at 496 every action stays reachable.
//   Tool      Select (A) · Range IN–OUT (R) · Marker (M) · Beat here (B)
//   Snapping  Snap (N) · Snap to beats
//   View      Lanes ▾ · Zoom out (-) · Zoom in (=) · Fit IN–OUT (Shift+Z) · Whole song (Z)
// Every item runs the same function as its key and, where one exists, the agent's music bridge verb (set_snap,
// fit_selection, beat_here, set_rows / set_layers through the Lanes menu).
import { useEffect, useLayoutEffect, useRef, useState } from "../../shared/util/react.js";
import { jsx, jsxs } from "react/jsx-runtime";
import { FwIcon } from "../../shared/ui/icons.js";
import { SEL } from "../../timeline/view/sel-look.js";
import { Tip } from "@hermes/plugin-sdk";

// Into More first (least used first); Select stays longest.
const AUDIO_HIDE_ORDER = ['snap-beats', 'zoom-out', 'zoom-in', 'beat', 'whole', 'marker', 'fit', 'range', 'snap', 'lanes', 'select']

/** Which items go into More at `width` (px of the row's content box): fixed square buttons, so pure arithmetic. */
function audioRowOverflow(groups, width, { btn, inner, gap, trackPad }) {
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
  for (const id of AUDIO_HIDE_ORDER) {
    if (need() <= width + 0.5) break
    if (present.has(id)) hidden.add(id)
  }
  return hidden
}

const AUDIO_TOOLROW_CSS = `
.atr{display:flex;align-items:center;gap:12px;flex:0 0 auto;min-width:0;box-sizing:border-box;height:var(--fw-bar-h,2.25rem);padding:0 8px;border-bottom:1px solid var(--fw-line);background:var(--fw-s1,var(--ui-bg-chrome));overflow:hidden}
.atr-g{display:flex;align-items:center;gap:2px;flex:none}
.atr-g[data-group=Tool]{padding:2px;border-radius:var(--fw-r-track,5px);background:var(--fw-track)}
.atr-g[data-off]{display:none}
.atr .atr-b{display:inline-grid;place-items:center;flex:none;box-sizing:border-box;width:var(--fw-ctl-h,1.75rem);height:var(--fw-ctl-h,1.75rem);padding:0;border:1px solid transparent;border-radius:var(--fw-r1,3px);background:transparent;color:var(--fw-t2);font:inherit;cursor:pointer}
.atr .atr-b:hover:not(:disabled):not([aria-disabled=true]){background:var(--fw-hover,var(--fw-s3));color:var(--fw-t1)}
.atr .atr-b[aria-pressed=true],.atr .atr-b[aria-pressed=true]:hover:not(:disabled),.atr .atr-b[aria-expanded=true]{${SEL}}
/* M-131 (owner): an on toggle (Snap, Snap to beats) is the neutral press fill, no shadow; the Tool radios keep look A. */
.fim .atr .atr-b[data-kind=check][aria-pressed=true],.fim .atr .atr-b[data-kind=check][aria-pressed=true]:hover:not(:disabled){background:var(--fw-press);box-shadow:none;border-color:transparent;color:var(--ui-text-primary)}
.atr .atr-b:focus-visible{outline:2px solid var(--fw-accent,var(--ui-accent));outline-offset:-2px}
.atr .atr-b:disabled,.atr .atr-b[aria-disabled=true]{color:var(--fw-t3);cursor:default;background:transparent}
.atr .atr-b svg{width:16px;height:var(--atr-ic,1rem);flex:none}
.atr .atr-b[data-off]{display:none}
.atr-sp{flex:1 1 auto;min-width:0;margin-left:-12px}
.atr-menu{position:fixed;z-index:90;min-width:200px;max-width:280px;max-height:60vh;overflow-y:auto}
.atr-menu .fw-menu-i svg{width:16px;height:var(--atr-ic,1rem);flex:none;color:var(--fw-t2)}
.atr-menu .fw-menu-i[aria-disabled=true]{opacity:.4}
.atr-menu .atr-mk{margin-left:auto;color:var(--fw-t3)}
.atr-menu .atr-mc{width:16px;height:var(--atr-ic,1rem);flex:none;display:inline-grid;place-items:center}
.atr-menu .fw-menu-h{padding:6px 10px 2px}
`

function RowMenu({ label, testid, items, at, onClose, anchorTestid }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const b = el.getBoundingClientRect()
    el.style.left = (parseFloat(el.style.left) + (at.right - b.right)) + 'px'
    el.style.top = (parseFloat(el.style.top) + (at.top - b.top)) + 'px'
    const first = el.querySelector('[role^="menuitem"]:not([aria-disabled="true"])')
    if (first) first.focus()
  }, [])
  useEffect(() => {
    const down = e => { if (ref.current && !ref.current.contains(e.target) && !(e.target.closest && e.target.closest(`[data-testid="${anchorTestid}"]`))) onClose(false) }
    const key = e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(true); return }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
      const list = [...ref.current.querySelectorAll('[role^="menuitem"]')]
      const i = list.indexOf(document.activeElement)
      e.preventDefault(); e.stopPropagation()
      const next = list[(i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length]
      if (next) next.focus()
    }
    document.addEventListener('pointerdown', down, true)
    document.addEventListener('keydown', key, true)
    return () => { document.removeEventListener('pointerdown', down, true); document.removeEventListener('keydown', key, true) }
  }, [])
  const role = k => (k === 'radio' ? 'menuitemradio' : k === 'check' ? 'menuitemcheckbox' : 'menuitem')
  return jsx('div', { ref, className: 'fw-menu atr-menu', role: 'menu', 'aria-label': label, 'data-testid': testid, 'data-ready': 'true', style: { left: (at.right - 200) + 'px', top: at.top + 'px' },
    children: items.map(it => it.head
      ? jsx('div', { className: 'fw-menu-h', role: 'presentation', children: it.head }, 'h-' + it.head)
      : jsx(Tip, { label: it.title, children: jsxs('button', { type: 'button', role: role(it.kind), className: 'fw-menu-i', 'data-cmd': it.id, 'data-testid': it.menuTestid, 'aria-checked': it.kind === 'cmd' ? undefined : Boolean(it.pressed), 'aria-disabled': it.disabled ? 'true' : undefined, title: it.title,
        onClick: () => { if (it.disabled) return; if (!it.stay) onClose(true); it.run() }, children: [
          jsx('span', { className: 'atr-mc', 'aria-hidden': 'true', children: it.kind !== 'cmd' && it.pressed ? jsx(FwIcon, { name: 'check' }) : null }, 'c'),
          it.icon ? jsx(FwIcon, { name: it.icon }, 'i') : null,
          jsx('span', { children: it.label }, 't'),
          it.key ? jsx('span', { className: 'atr-mk', children: it.key }, 'k') : null
        ] }) }, it.id)) })
}

/**
 * `tool` / `onTool`; `snap` / `onSnap`; `snapBeats` / `onSnapBeats` (null before the analysis = disabled);
 * `beatHereWhy` ('' = Beat here runs `onBeatHere`); `zoom` = { canIn, canOut, onIn, onOut, canFit, onFit, canWhole, onWhole };
 * `lanes` = [{ id, name, shown, toggle }] for the Lanes menu.
 */
function AudioToolRow({ tool, onTool, snap, onSnap, snapBeats = null, onSnapBeats = null, onBeatHere, beatHereWhy = '', zoom, lanes = [], extra = null }) {
  const groups = [
    { id: 'Tool', items: [
      { id: 'select', testid: 'aud-tool-select', label: 'Select', icon: 'pointer', key: 'A', kind: 'radio', pressed: tool === 'select', title: 'Select · a click moves the playhead (A)', run: () => onTool('select') },
      { id: 'range', testid: 'aud-tool-range', label: 'Range', icon: 'range', key: 'R', kind: 'radio', pressed: tool === 'range', title: 'Range · a drag sets IN–OUT (R)', run: () => onTool('range') },
      { id: 'marker', testid: 'aud-tool-marker', label: 'Marker', icon: 'marker', key: 'M', kind: 'radio', pressed: tool === 'marker', title: 'Marker · a click adds one (M)', run: () => onTool('marker') },
      { id: 'beat', testid: 'aud-tool-beat', label: 'Beat here', icon: 'beat-here', kind: 'cmd', disabled: Boolean(beatHereWhy), title: beatHereWhy ? `Beat here · ${beatHereWhy}` : 'Beat here · grid from the playhead', run: () => onBeatHere && onBeatHere() }
    ] },
    { id: 'Snapping', items: [
      { id: 'snap', testid: 'mpro-snap-toggle', label: 'Snap', icon: 'magnet', key: 'N', kind: 'check', pressed: Boolean(snap), title: `Snap to sections, bars and beats: ${snap ? 'on' : 'off'} (N)`, run: () => onSnap && onSnap() },
      { id: 'snap-beats', testid: 'aud-snap-beats', label: 'Snap to beats', icon: 'metronome', kind: 'check', disabled: snapBeats === null, pressed: Boolean(snapBeats), title: snapBeats === null ? 'Snap to beats · Song not analysed' : `Snap to beats and bars: ${snapBeats ? 'on' : 'off'}`, run: () => onSnapBeats && onSnapBeats() }
    ] },
    { id: 'View', spacer: true, items: [
      { id: 'lanes', testid: 'aud-lanes', label: 'Lanes', icon: 'lanes', kind: 'menu', title: 'Lanes', run: null },
      { id: 'zoom-out', testid: 'mpro-zoom-out', label: 'Zoom out', icon: 'zoom-out', key: '-', kind: 'cmd', disabled: !zoom.canOut, title: zoom.canOut ? 'Zoom out (-)' : 'Zoom out · Whole song in view', run: zoom.onOut },
      { id: 'zoom-in', testid: 'mpro-zoom-in', label: 'Zoom in', icon: 'zoom-in', key: '=', kind: 'cmd', disabled: !zoom.canIn, title: zoom.canIn ? 'Zoom in (=)' : 'Zoom in · Maximum zoom reached', run: zoom.onIn },
      { id: 'fit', testid: 'mpro-fit', label: 'Fit IN–OUT', icon: 'zoom-range', key: 'Shift+Z', kind: 'cmd', disabled: !zoom.canFit, title: zoom.canFit ? 'Fit IN–OUT (Shift+Z)' : 'Fit IN–OUT · IN–OUT already fills the view', run: zoom.onFit },
      { id: 'whole', testid: 'mpro-whole', label: 'Whole song', icon: 'whole', key: 'Z', kind: 'cmd', disabled: !zoom.canWhole, title: zoom.canWhole ? 'Whole song (Z)' : 'Whole song · Already in view', run: zoom.onWhole }
    ] }
  ]
  const rowRef = useRef(null), moreRef = useRef(null), lanesRef = useRef(null)
  const [width, setWidth] = useState(0)
  const [metrics, setMetrics] = useState(null)
  const [menu, setMenu] = useState(null)
  useLayoutEffect(() => {
    const row = rowRef.current
    if (!row) return undefined
    const measure = () => {
      const cs = getComputedStyle(row)
      const content = row.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
      const g = row.querySelector('[data-group="Tool"]')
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
  const hidden = metrics && width > 0 ? audioRowOverflow(groups, width - (extra ? 40 : 0), metrics) : new Set()
  const laneItems = [{ head: 'Lanes' }, ...lanes.map(l => ({ id: `lane-${l.id}`, menuTestid: `aud-lane-${l.id}`, label: l.name, kind: 'check', pressed: l.shown, stay: true, title: `${l.shown ? 'Hide' : 'Show'} ${l.name}`, run: l.toggle }))]
  const hiddenItems = groups.flatMap(g => g.items).filter(i => hidden.has(i.id))
  const moreItems = hiddenItems.flatMap(i => (i.id === 'lanes' ? laneItems : [i]))
  useEffect(() => { if (menu && menu.kind === 'more' && !hiddenItems.length) setMenu(null) }, [hiddenItems.length])
  const open = (kind, ref) => {
    if (menu && menu.kind === kind) { setMenu(null); return }
    const r = ref.current.getBoundingClientRect()
    setMenu({ kind, right: r.right, top: r.bottom + 4 })
  }
  const closeMenu = refocus => { const k = menu && menu.kind; setMenu(null); const back = k === 'lanes' ? lanesRef.current : moreRef.current; if (refocus && back) back.focus() }
  const button = i => jsx(Tip, { label: i.title, children: jsx('button', { type: 'button', ref: i.id === 'lanes' ? lanesRef : undefined, className: 'fw-tlbtn atr-b', 'data-testid': i.testid, 'data-tool': i.id, 'data-kind': i.kind, 'data-off': hidden.has(i.id) ? '' : undefined, 'aria-hidden': hidden.has(i.id) ? 'true' : undefined, tabIndex: hidden.has(i.id) ? -1 : undefined,
    'aria-pressed': i.kind === 'radio' || i.kind === 'check' ? Boolean(i.pressed) : undefined, 'aria-haspopup': i.kind === 'menu' ? 'menu' : undefined, 'aria-expanded': i.kind === 'menu' ? Boolean(menu && menu.kind === 'lanes') : undefined,
    'data-hidden-lanes': i.kind === 'menu' ? lanes.filter(l => !l.shown).map(l => l.id).join(',') : undefined,
    'data-lanes': i.kind === 'menu' ? lanes.map(l => l.id).join(',') : undefined,
    'aria-keyshortcuts': i.key || undefined, 'aria-label': i.label, title: i.title, 'aria-disabled': i.disabled ? 'true' : undefined,
    onClick: event => { if (i.disabled) { event.preventDefault(); event.stopPropagation(); return } if (i.kind === 'menu') open('lanes', lanesRef); else if (i.run) i.run(event) }, children: jsx(FwIcon, { name: i.icon }) }) }, i.id)
  const children = []
  for (const g of groups) {
    if (g.spacer) children.push(jsx('span', { className: 'atr-sp' }, 'sp-' + g.id))
    children.push(jsx('div', { className: 'atr-g', role: 'group', 'aria-label': g.id, 'data-group': g.id, 'data-off': g.items.every(i => hidden.has(i.id)) ? '' : undefined, children: g.items.map(button) }, g.id))
  }
  if (extra) children.push(extra)
  if (hiddenItems.length) children.push(jsx('button', { ref: moreRef, type: 'button', className: 'fw-tlbtn atr-b', 'data-testid': 'aud-toolrow-more', 'data-hidden': hiddenItems.map(i => i.id).join(','), 'aria-haspopup': 'menu', 'aria-expanded': Boolean(menu && menu.kind === 'more'), 'aria-label': 'More tools', title: `More: ${hiddenItems.map(i => i.label).join(', ')}`, onClick: () => open('more', moreRef), children: jsx(FwIcon, { name: 'more' }) }, 'more'))
  return jsxs('div', { ref: rowRef, className: 'atr', role: 'toolbar', 'aria-label': 'Audio tools', 'data-testid': 'aud-toolrow', 'data-tool': tool, 'data-hidden': hiddenItems.map(i => i.id).join(','), children: [
    ...children,
    menu && menu.kind === 'lanes' ? jsx(RowMenu, { label: 'Lanes', testid: 'aud-lanes-menu', items: laneItems, at: menu, onClose: closeMenu, anchorTestid: 'aud-lanes' }, 'lm') : null,
    menu && menu.kind === 'more' && moreItems.length ? jsx(RowMenu, { label: 'More tools', testid: 'aud-toolrow-menu', items: moreItems, at: menu, onClose: closeMenu, anchorTestid: 'aud-toolrow-more' }, 'mm') : null
  ] })
}

export { AUDIO_HIDE_ORDER, AUDIO_TOOLROW_CSS, AudioToolRow, audioRowOverflow }
