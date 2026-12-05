// Migrated declarations: original text and comments preserved.
import { useLayoutEffect, useRef, useState } from "../../util/react.js";
import { FwIcon } from "../icons.js";
import { Switch, Tip, cn, haptic } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";
import React from "react";


// -- small presentational pieces ---------------------------------------------

/** A compact range control. The SDK ships no slider, and a native
 *  <input type="range"> cannot be dressed in the app's chrome without
 *  pseudo-element CSS this file has no way to deliver — so it is built from the
 *  same pointer machinery as the keyframe track and wears the same tokens.
 *  A null value means "unset": the rail draws empty and touching it commits. */
function Slider({ id, value, min, max, onChange, ariaLabel }) {
  const railRef = useRef(null)
  const dragging = useRef(false)
  const span = Math.max(1, max - min)
  const unset = value === null || value === undefined || value === ''
  const current = unset ? min : Math.min(max, Math.max(min, Number(value) || min))
  const pct = unset ? 0 : ((current - min) / span) * 100

  const pick = event => {
    const box = railRef.current && railRef.current.getBoundingClientRect()
    if (!box || !box.width) return
    const ratio = (event.clientX - box.left) / box.width
    onChange(Math.min(max, Math.max(min, Math.round(min + ratio * span))))
  }

  return jsxs('div', {
    id,
    ref: railRef,
    role: 'slider',
    tabIndex: 0,
    'aria-label': ariaLabel,
    'aria-valuemin': min,
    'aria-valuemax': max,
    'aria-valuenow': unset ? undefined : current,
    className:
      'relative flex h-7 min-w-0 flex-1 cursor-pointer items-center outline-none select-none focus-visible:ring-1',
    style: { touchAction: 'none' },
    onPointerDown: event => {
      dragging.current = true
      event.currentTarget.setPointerCapture(event.pointerId)
      pick(event)
    },
    onPointerMove: event => {
      if (dragging.current) pick(event)
    },
    onPointerUp: event => {
      if (!dragging.current) return
      dragging.current = false
      if (event.currentTarget.hasPointerCapture(event.pointerId))
        event.currentTarget.releasePointerCapture(event.pointerId)
      haptic('selection')
    },
    onKeyDown: event => {
      const step =
        event.key === 'ArrowLeft' || event.key === 'ArrowDown'
          ? -1
          : event.key === 'ArrowRight' || event.key === 'ArrowUp'
            ? 1
            : 0
      const wanted = step ? current + step : event.key === 'Home' ? min : event.key === 'End' ? max : null
      if (wanted === null) return
      event.preventDefault()
      onChange(Math.min(max, Math.max(min, wanted)))
    },
    children: [
      jsx('div', { className: 'h-1 w-full rounded-full bg-(--fw-line)' }),
      unset
        ? null
        : jsx('div', {
            className: 'absolute left-0 h-1 rounded-full bg-(--ui-accent)',
            style: { width: `${pct}%`, top: '50%', transform: 'translateY(-50%)' }
          }),
      unset
        ? null
        : jsx('div', {
            className: 'absolute size-3 rounded-full border border-(--fw-line-strong) bg-background shadow-sm',
            style: { left: `${pct}%`, top: '50%', transform: 'translate(-50%, -50%)' }
          })
    ]
  })
}

function Field({ id, label, hint, title, children, className }) {
  return jsxs('div', {
    className: cn('flex min-w-0 flex-col gap-1', className),
    title,
    children: [
      jsx('label', {
        htmlFor: id,
        className: 'text-xs font-medium text-(--ui-text-secondary)',
        children: label
      }),
      children,
      hint ? jsx('p', { className: 'text-xs leading-snug text-(--ui-text-quaternary)', children: hint }) : null
    ]
  })
}

function GroupLabel({ label, action, className }) {
  return jsxs('div', {
    className: cn('flex min-h-6 items-center justify-between gap-2', className),
    children: [
      jsx('span', { className: 'text-xs font-medium text-(--ui-text-secondary)', children: label }),
      action || null
    ]
  })
}

/** Bare switch beside its label — no bordered wrapper (DESIGN.md form controls). */
function ToggleRow({ id, label, hint, checked, onChange }) {
  return jsxs('div', {
    className: 'flex items-start justify-between gap-3',
    children: [
      jsxs('div', {
        className: 'min-w-0',
        children: [
          jsx('label', { htmlFor: id, className: 'block cursor-pointer text-xs font-medium', children: label }),
          jsx('p', { className: 'text-xs leading-snug text-(--ui-text-quaternary)', children: hint })
        ]
      }),
      jsx(Switch, {
        id,
        size: 'xs',
        checked,
        onCheckedChange: onChange,
        'aria-label': label,
        className: 'mt-0.5 shrink-0'
      })
    ]
  })
}

// Always '.' as decimal mark: a type=number input would show the OS locale
// ('0,8'), which then disagrees with every label and with what is sent.
const fimNumberText = value => (typeof value === 'number' && Number.isFinite(value) ? String(Number(value.toFixed(4))) : '')

function FimNumberField({ label, value, min, max, integer = false, onCommit, width }) {
  // The typed text is only kept while the field has focus. Otherwise the
  // field always shows the live value, so a restore, a Hermes action or a
  // profile switch is visible in the same render instead of one effect later.
  const [draft, setDraft] = useState(null)
  const shown = draft === null ? fimNumberText(value) : draft
  const parsed = Number(shown.replace(',', '.'))
  const valid = shown.trim() !== '' && Number.isFinite(parsed) && parsed >= min && parsed <= max && (!integer || Number.isInteger(parsed))
  return jsxs('label', { className: 'fim-field', style: width ? { width } : undefined, children: [
    jsx('span', { children: label }, 'l'),
    jsx('input', {
      type: 'text',
      inputMode: integer ? 'numeric' : 'decimal',
      'aria-label': label,
      'aria-invalid': valid ? undefined : 'true',
      value: shown,
      onFocus: () => setDraft(fimNumberText(value)),
      onChange: event => {
        const text = event.target.value
        setDraft(text)
        const n = Number(text.replace(',', '.'))
        if (text.trim() !== '' && Number.isFinite(n) && n >= min && n <= max && (!integer || Number.isInteger(n))) onCommit(n)
      },
      onBlur: () => setDraft(null)
    }, 'i')
  ] })
}

function FimBlock({ id, title, summary, open, onToggle, children, testid, summaryWhenOpen = false }) {
  // The summary repeats what the fields show, so it is only drawn while the
  // section is collapsed (templates keep theirs: the picks sit in several
  // strips and the summary is the only place they read as one line).
  return jsxs('section', { className: cn('fim-blk', !open && 'is-collapsed'), 'data-blk': id, 'data-testid': testid, children: [
    jsxs('button', { type: 'button', className: 'fim-blk-h fw-b', 'aria-expanded': open, onClick: onToggle, children: [
      jsx('span', { className: 'fim-chev', 'aria-hidden': 'true', children: '▾' }, 'c'),
      jsx('span', { className: 'fim-label', children: title }, 't'),
      !open || summaryWhenOpen ? jsx('span', { className: 'fim-blk-sum', title: typeof summary === 'string' ? summary : undefined, children: summary }, 's') : null
    ] }, 'h'),
    open ? jsx('div', { className: 'fim-blk-b', children }, 'b') : null
  ] })
}

/** The one button: primary (the main action), secondary, ghost, danger. */
// w36-disabled GEM-204: a caller that passes `disabledReason` ("<Action> · <reason>", derived from the same condition as
// `disabled`) gets the house disabled control: aria-disabled instead of disabled (stays focusable), the reason as its
// tooltip, and a click/keyboard guard. The same pattern as GenerateButton (workstation.js).
function FwButton({ variant = 'secondary', icon, children, className, large = false, disabled, disabledReason, onClick, ...rest }) {
  const off = Boolean(disabled && disabledReason)
  const button = jsxs('button', { type: 'button', ...rest, disabled: off ? undefined : disabled, 'aria-disabled': off ? 'true' : rest['aria-disabled'], title: off ? disabledReason : rest.title,
    onClick: off ? event => { event.preventDefault(); event.stopPropagation() } : onClick,
    className: cn('fw-btn', 'fw-btn-' + variant, large && 'fw-btn-lg', !children && 'fw-btn-icon', className), children: [
    icon ? jsx(FwIcon, { name: icon }, 'i') : null,
    children ? jsx('span', { className: 'fw-btn-t', children }, 't') : null
  ] })
  // Callers that pass a reason (also '' while enabled) keep one stable Tip wrapper, so focus survives the switch.
  return disabledReason == null ? button : jsx(Tip, { label: off ? disabledReason : rest.title, children: button })
}

/** The one segmented control: one selected style (raised fill + strong line + bold). */
function FwSeg({ label, options, value, onChange, fill = false, testid, className }) {
  return jsx('div', { className: cn('fw-seg', fill && 'is-fill', className), role: 'group', 'aria-label': label, 'data-testid': testid, children: options.map(option => {
    // w36-disabled GEM-204: an option with `disabledReason` stays focusable (aria-disabled + guard) and names why.
    const off = Boolean(option.disabled && option.disabledReason)
    const button = jsxs('button', { type: 'button', className: 'fw-seg-b', 'aria-pressed': value === option.id, disabled: off ? undefined : Boolean(option.disabled), 'aria-disabled': off ? 'true' : undefined, title: off ? option.disabledReason : option.wrapTitle ? undefined : option.title, 'aria-describedby': option.describedBy, ...(option.attrs || {}), onClick: event => { if (off) { event.preventDefault(); return } onChange(option.id) }, children: [
      option.icon ? jsx(FwIcon, { name: option.icon }, 'i') : null, option.icon ? jsx('span', { className: 'fw-seg-t', children: option.label }, 't') : option.label
    ] }, option.id)
    return option.wrapTitle && !off ? jsx('span', { className: 'fw-seg-item', title: option.wrapTitle, children: button }, option.id) : button
  }) })
}

/** The one number field: typed text kept while focused, stepper buttons, arrow keys. */
function FwNumber({ label, value, min, max, step = 1, integer = false, onCommit, testid, steppers = true, className, prefix, spin = false, format = null }) {
  const [draft, setDraft] = useState(null)
  // P3S-14 (register GEM-034): a value changed from outside while the field holds a typed draft (the label's
  // double-click reset, Hermes, an undo) drops the draft, so the field shows the value. A commit of the typed text
  // itself keeps the draft (the artist may still be typing "1" on the way to "12").
  const committed = useRef(null)
  useLayoutEffect(() => {
    if (draft !== null && committed.current !== value) setDraft(null)
    committed.current = null
  }, [value])
  // `format` (value -> text) is the look ("+1.00", "40°"); focus keeps the text (so a click or a select-all
  // edits what is shown), and a typed sign or degree sign parses.
  const text = () => (format ? format(value) : fimNumberText(value))
  const num = t => Number(String(t).replace(',', '.').replace('°', '').trim())
  const shown = draft === null ? text() : draft
  const okValue = n => Number.isFinite(n) && n >= min && n <= max && (!integer || Number.isInteger(n))
  const parsed = num(shown)
  const valid = String(shown).trim() !== '' && okValue(parsed)
  const nudge = delta => {
    const base = Number.isFinite(Number(value)) ? Number(value) : min
    let next = Math.min(max, Math.max(min, Number((base + delta).toFixed(4))))
    if (integer) next = Math.round(next)
    committed.current = next
    setDraft(null)
    onCommit(next)
  }
  return jsxs('div', { className: cn('fw-num', !steppers && 'is-bare', prefix && 'has-pre', className), 'data-testid': testid, children: [
    // A faint unit letter inside the field (W, H); the input keeps its own label.
    prefix ? jsx('span', { className: 'fw-num-pre', 'aria-hidden': 'true', children: prefix }, 'pre') : null,
    jsx('input', {
      type: 'text', inputMode: integer ? 'numeric' : 'decimal', 'aria-label': label, 'aria-invalid': valid ? undefined : 'true', value: shown, 'data-v': fimNumberText(value),
      // Catalog controls announce their bounds (spin): role and range for assistive tech.
      ...(spin ? { role: 'spinbutton', 'aria-valuemin': min, 'aria-valuemax': max, 'aria-valuenow': Number.isFinite(Number(value)) ? Number(value) : undefined } : {}),
      onFocus: () => setDraft(text()),
      onChange: event => { const typed = event.target.value; setDraft(typed); const n = num(typed); if (typed.trim() !== '' && okValue(n)) { committed.current = n; onCommit(n) } },
      onBlur: () => setDraft(null),
      onKeyDown: event => { if (event.key === 'ArrowUp' || event.key === 'ArrowDown') { event.preventDefault(); nudge(event.key === 'ArrowUp' ? step : -step) } }
    }, 'i'),
    steppers ? jsx('button', { type: 'button', tabIndex: -1, 'aria-label': `Lower ${label}`, title: `Lower ${label}`, onClick: () => nudge(-step), children: jsx(FwIcon, { name: 'minus' }) }, 'm') : null,
    steppers ? jsx('button', { type: 'button', tabIndex: -1, 'aria-label': `Raise ${label}`, title: `Raise ${label}`, onClick: () => nudge(step), children: jsx(FwIcon, { name: 'plus' }) }, 'p') : null
  ] })
}

/** The one slider: the filled part of the track follows the value. */
// `track`: 'temp' (blue to yellow), 'tint' (green to magenta) or 'hue' (the colour wheel) shows the
// colour scale as the track.
// `gradient`: a CSS gradient of its own as the track (the Color Mixer bands).
function FwSlider({ label, value, min, max, step, onChange, origin = null, track = null, gradient = null }) {
  const v = Number.isFinite(Number(value)) ? Number(value) : min
  const at = n => Math.max(0, Math.min(100, ((n - min) / (max - min || 1)) * 100))
  const pct = at(v)
  // A bipolar control (origin inside the range) fills from its zero, so an untouched one shows no fill.
  const o = origin == null ? null : at(origin)
  const style = o == null ? { '--v': pct + '%' } : { '--v': pct + '%', '--a': Math.min(o, pct) + '%', '--b': Math.max(o, pct) + '%' }
  const cls = (o == null ? 'fw-slider' : 'fw-slider is-bipolar') + (track === 'temp' || track === 'tint' || track === 'hue' ? ` is-${track}` : '') + (gradient ? ' is-band' : '')
  if (gradient) style['--trk'] = gradient
  return jsx('input', { type: 'range', className: cls, 'data-track': track || (gradient ? 'band' : undefined), min, max, step, value: v, 'aria-label': label, style, onChange: event => onChange(Number(event.target.value)) })
}

/** The one select: native list, themed box (no native look). */
function FwSelect({ label, value, options, onChange, labels = null }) {
  return jsx('select', { className: 'fw-select', 'aria-label': label, value, onChange: event => onChange(event.target.value), children: options.map(option => jsx('option', { value: option, children: (labels && labels[option]) || option }, option)) })
}

/** The one tab strip (dock tabs, sheet tabs). */
function FwTabs({ label, tabs, value, onChange, testid, tabTestid = 'fw-dock-tab-' }) {
  return jsx('div', { className: 'fw-tabs', role: 'tablist', 'aria-label': label, 'data-testid': testid, children: tabs.map(tab =>
    jsx('button', { type: 'button', role: 'tab', className: 'fw-tab', 'aria-selected': value === tab.id, 'data-testid': `${tabTestid}${tab.id}`, 'data-icon': tab.icon ? 'true' : undefined, 'aria-disabled': tab.disabled ? 'true' : undefined, title: tab.title, onClick: () => { if (!tab.disabled) onChange(tab.id) }, 'aria-label': tab.icon ? tab.label : undefined, children: tab.icon ? [jsx(FwIcon, { name: tab.icon }, 'i'), jsx('span', { className: 'fw-tab-l', 'aria-hidden': 'true', children: tab.label }, 'l')] : tab.label }, tab.id)) })
}

/** Inside an InspectorFrame every section reserves the action column, so the header values of all sections end on
 *  one x whether or not a section shows its action or its reset (DESIGN.md §2 Inspector 3; Resolve's Inspector keeps
 *  the reset arrow in a fixed slot). */
// Created on first use, like frame-pages' DeliverContext (the host's React is only read at render time).
let sectionColumn = null
const FwSectionColumn = () => sectionColumn || (sectionColumn = React.createContext(false))

/** The one panel section (DESIGN.md §2 Inspector 3): icon · title · value · at most one icon action · chevron.
 *  `value` stays visible open AND collapsed, right-aligned before the chevron on one common edge. `summary` (shown
 *  collapsed) and `meta` (shown open) are the older one-sided forms of the same slot. `changed` + `onReset` add the
 *  reset icon, only while something in the section differs from its default. */
function FwSection({ id, title, icon, summary, open = true, onToggle, children, testid, className, fixed = false, action = null, meta = null, metaTestid, value = null, valueTestid, changed = false, onReset = null, resetLabel }) {
  const reserve = React.useContext(FwSectionColumn())
  const reset = changed && onReset
    ? jsx(FwButton, { variant: 'ghost', icon: 'restore', className: 'fw-sec-reset', 'data-testid': testid ? `${testid}-reset` : undefined, 'aria-label': resetLabel || `Reset ${title}`, title: resetLabel || `Reset ${title}`, onClick: onReset }, 'r')
    : null
  const acts = [reset, action].filter(Boolean)
  const head = [
    icon ? jsx(FwIcon, { name: icon, className: 'fw-sec-ic' }, 'i') : null,
    jsx('span', { className: 'fw-sec-t', children: title }, 't'),
    value != null && value !== ''
      ? jsx('span', { className: 'fw-sec-sum fw-sec-val', 'data-testid': valueTestid, title: typeof value === 'string' ? value : undefined, children: value }, 'v')
      : !open && summary ? jsx('span', { className: 'fw-sec-sum', title: typeof summary === 'string' ? summary : undefined, children: summary }, 's') : null,
    // E4: a live value in the header while open (e.g. the prompt's character count), in the summary's column.
    (value == null || value === '') && open && meta ? jsx('span', { className: 'fw-sec-sum fw-sec-meta', 'data-testid': metaTestid, children: meta }, 'm') : null,
    // D1: one anatomy. The '+' slot and the chevron column are always at the same x.
    acts.length || reserve ? jsx('span', { className: cn('fw-sec-gap', acts.length > 1 && 'is-2'), 'aria-hidden': 'true' }, 'g') : null,
    fixed ? jsx('span', { className: 'fw-sec-chev is-blank', 'aria-hidden': 'true' }, 'c') : jsx(FwIcon, { name: 'chev', className: 'fw-sec-chev' }, 'c')
  ]
    return jsxs('section', { className: cn('fw-sec', !open && 'is-collapsed', changed && 'is-changed', className), 'data-blk': id, 'data-testid': testid, children: [
    // WP8 B5: an action (the section's '+') sits beside the header, never inside its button.
    acts.length
      ? jsxs('div', { className: 'fw-sec-hw', children: [
          fixed
            ? jsx('div', { className: 'fw-sec-h is-fixed', children: head }, 'h')
            : jsx('button', { type: 'button', className: 'fw-sec-h', 'aria-expanded': open, onClick: onToggle, children: head }, 'h'),
          jsx('span', { className: 'fw-sec-act', children: acts }, 'a')
        ] }, 'hw')
      : fixed
        ? jsx('div', { className: 'fw-sec-h is-fixed', children: head }, 'h')
        : jsx('button', { type: 'button', className: 'fw-sec-h', 'aria-expanded': open, onClick: onToggle, children: head }, 'h'),
    open ? jsx('div', { className: 'fw-sec-b', children }, 'b') : null
  ] })
}

/** A drag handle between two panes: pointer drag, arrow keys (Shift = 32 px), Home/End, double-click resets. */
function FwSplitter({ label, value, min, max, side, onSize, onReset, testid }) {
  const dragRef = useRef(null)
  return jsx('div', {
    className: 'fw-split', role: 'separator', tabIndex: 0, 'aria-orientation': 'vertical', 'aria-label': label,
    'aria-valuenow': Math.round(value), 'aria-valuemin': min, 'aria-valuemax': max, 'data-testid': testid, 'data-side': side,
    title: `${label} · Reset (double-click)`,
    onPointerDown: event => {
      if (event.button !== 0) return
      event.preventDefault()
      if (event.currentTarget.setPointerCapture) event.currentTarget.setPointerCapture(event.pointerId)
      dragRef.current = { x: event.clientX, w: value }
    },
    onPointerMove: event => { const d = dragRef.current; if (d) onSize(d.w + (side === 'left' ? 1 : -1) * (event.clientX - d.x)) },
    onPointerUp: () => { dragRef.current = null },
    onPointerCancel: () => { dragRef.current = null },
    onDoubleClick: onReset,
    onKeyDown: event => {
      const stepPx = event.shiftKey ? 32 : 8
      const grow = side === 'left' ? 1 : -1
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') { event.preventDefault(); onSize(value + (event.key === 'ArrowRight' ? grow : -grow) * stepPx) }
      else if (event.key === 'Home') { event.preventDefault(); onSize(min) }
      else if (event.key === 'End') { event.preventDefault(); onSize(max) }
      else if (event.key === 'Enter') { event.preventDefault(); onReset() }
    }
  })
}

export { Field, FimBlock, FimNumberField, FwButton, FwNumber, FwSection, FwSectionColumn, FwSeg, FwSelect, FwSlider, FwSplitter, FwTabs, GroupLabel, Slider, ToggleRow, fimNumberText };
