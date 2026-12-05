import { EmptySurface, FieldRow } from "../../shared/ui/components/workstation.js";
import { FixedValue, FormatField, isRatioControl } from "../../shared/ui/components/format.js";
// Migrated declarations: original text and comments preserved.
import { catalogControlLabel, catalogControls, catalogHasDefault, catalogOptionText, isCatalogMediaKind } from "../../catalog/targets/derive-provider-target.js";
import { FilmSuiteThumb, MEDIA_IMAGE_JOB_RE, useMediaFeed } from "../../media/feed/normalize-media-item.js";
import { FwButton } from "../../shared/ui/primitives/slider.js";
import { FSH_BIN_DRAG } from "../media-slots/fsh-bin-drag.js";
import { sizeTierText } from "../parts/size-tier-label.js";
import { cn } from "@hermes/plugin-sdk";
import React from "react";
import { jsx, jsxs } from "react/jsx-runtime";


// ---------------------------------------------------------------------------
// Shoot P1a: the page Shoot view on the workstation frame (.fw). These helpers
// are page-only; CatalogSettings / CatalogMediaSlots stay shared with the
// classic pane and are not changed.
const FSH_PROMPT_MAX = target => Number(catalogControls(target).find(control => control.id === 'prompt')?.max_length) || undefined
const FSH_SAFE_KEY = 'filmSuite.shoot.safeArea'
const FSH_DOCK_TAB_KEY = 'filmSuite.shoot.dockTab'
const FSH_BIN_MAX = 40
const FSH_COMPOSER_MIN = 72
const FSH_COMPOSER_MAX = 360
const FSH_SEED_MAX = 2147483647

function fshRandomSeed(min, max) {
  const lo = Number.isFinite(Number(min)) ? Math.max(0, Math.floor(Number(min))) : 0
  const hi = Number.isFinite(Number(max)) ? Math.min(FSH_SEED_MAX, Math.floor(Number(max))) : FSH_SEED_MAX
  return String(lo + Math.floor(Math.random() * (Math.max(hi, lo) - lo + 1)))
}

/** One on/off setting, drawn as a switch (still a checkbox for forms and tests). */
function FshSwitch({ label, testid, checked, onChange }) {
  return jsxs('label', { className: 'fsh-switch', children: [
    jsx('input', { type: 'checkbox', role: 'switch', 'aria-label': label, 'data-testid': testid, checked: Boolean(checked), onChange: event => onChange(event.target.checked) }, 'i'),
    jsx('span', { className: 'fsh-switch-t', children: label }, 't')
  ] })
}

/** The seed as one property row: the number, a new random seed, and a lock
 *  that says whether the next take reuses it (Fixed) or gets a new one (Random). */
function FshSeedRow({ input, value, always = false, min, max, invalid = false, onChange }) {
  const fixed = always || String(value ?? '').trim() !== ''
  const lockTitle = always
    ? 'Seed fixed by this model'
    : fixed ? 'Random seed' : 'Fix seed'
  const lock = jsx(FwButton, { icon: fixed ? 'lock' : 'unlock', className: 'fsh-seed-lock', 'data-testid': 'fsh-seed-lock', 'aria-pressed': fixed, 'aria-label': fixed ? 'Seed fixed' : 'Seed random', disabled: always, title: always ? undefined : lockTitle, onClick: () => onChange(fixed ? '' : fshRandomSeed(min, max)) })
  return jsxs(FieldRow, { layout: 'property', className: cn('fw-prow fsh-seed', invalid && 'is-invalid'), 'data-fixed': fixed ? 'true' : 'false', children: [
    jsx('span', { className: 'fw-lbl', children: 'Seed' }, 'w'),
    jsxs('div', { className: 'fw-pctl', children: [
      input,
      jsx(FwButton, { icon: 'dice', 'aria-label': 'New random seed', title: 'Pick a new random seed (the next take uses it)', 'data-testid': 'fsh-seed-dice', onClick: () => onChange(fshRandomSeed(min, max)) }, 'd'),
      always ? jsx('span', { className: 'fw-seg-item', title: lockTitle, children: lock }, 'l') : jsx(React.Fragment, { children: lock }, 'l')
    ] }, 'c')
  ] })
}

/** One catalog setting as a property row (label column, control right). */
const fshRow = (key, label, control, extra) => jsxs(FieldRow, { layout: 'property', ...(extra || {}), children: [jsx('span', { className: 'fw-lbl', title: label, children: label }, 'l'), jsx('div', { className: 'fw-pctl', children: control }, 'c')] }, key)

/** The catalog controls of a target as property rows (decision F-A): numbers
 *  and lists first, then the seed row, the switches and the text fields
 *  (Avoid). Each control keeps data-testid fsh-ctl-<id>; nothing is copied. */
function FshCatalogChips({ wb, target }) {
  const controls = catalogControls(target).filter(control => control.id !== 'prompt' && !isCatalogMediaKind(control.kind))
  const rows = [], switches = [], fields = []
  let seed = null
  for (const control of controls) {
    // Shoot P1b: the sketch's words for the rewrite switch (the classic pane keeps its label).
    const label = control.page_label || catalogControlLabel(target, control)
    const shown = label.replace(/\s*\(s\)$/, '')
    const id = control.id
    const value = wb.catalogValue(id)
    const testid = 'fsh-ctl-' + id
    const set = next => wb.setCatalogValue(id, next)
    if (control.kind === 'textarea') {
      fields.push(jsxs('label', { className: 'fw-prow fsh-avoid', children: [
        jsx('span', { className: 'fw-lbl', children: label }, 'l'),
        jsx('textarea', { rows: 1, 'aria-label': label, 'data-testid': testid, spellCheck: false, value: String(value ?? ''), maxLength: Number(control.max_length) || undefined,
          placeholder: id === 'negative_prompt' ? 'What should not appear' : '', onChange: event => set(event.target.value) }, 'i')
      ] }, id))
    } else if (control.kind === 'integer') {
      const text = String(value ?? '')
      const n = Number(text)
      const min = Number(control.min), max = Number(control.max)
      const invalid = text.trim() !== '' && (!/^-?\d+$/.test(text.trim()) || (Number.isFinite(min) && n < min) || (Number.isFinite(max) && n > max))
      const range = Number.isFinite(min) && Number.isFinite(max) ? `${min} to ${max}` : ''
      const input = jsx('input', { type: 'number', className: 'fw-input', 'aria-label': label, 'data-testid': testid, min: Number.isFinite(min) ? min : undefined, max: Number.isFinite(max) ? max : undefined, step: Number(control.step) || 1,
        placeholder: catalogHasDefault(control) ? '' : 'Random', 'aria-invalid': invalid ? 'true' : undefined, title: range ? `${label}: a whole number from ${range}` : undefined, value: text, onChange: event => set(event.target.value) }, 'i')
      if (id === 'seed') { seed = jsx(FshSeedRow, { input, value: text, always: catalogHasDefault(control), min, max, invalid, onChange: set }, 'seed'); continue }
      const unit = /\(s\)$/.test(label) ? 's' : ''
      // Lane w30-fix3 item 4 (VID-165): an out-of-range value says its range next to the field (never a red box alone).
      const why = invalid && range ? jsx('span', { className: 'fsh-ctl-why', id: testid + '-why', 'data-testid': testid + '-why', role: 'status', children: `${min}–${max}${unit ? ' ' + unit : ''}` }, 'w') : null
      rows.push(fshRow(id, shown, [input, unit ? jsx('span', { className: 'fw-unit', 'aria-hidden': 'true', children: unit }, 'u') : null, why], { className: cn('fw-prow', invalid && 'is-invalid') }))
    } else if (control.kind === 'select') {
      const options = (Array.isArray(control.options) ? control.options : []).map(option => ({ id: String(option), label: sizeTierText(control, option, catalogOptionText(control, option)) }))
      if (options.length === 1) {
        rows.push(fshRow(id, shown, jsx(FixedValue, { testid, text: options[0].label, title: `${shown} is fixed by this model` }, 'f')))
      } else if (isRatioControl(control)) {
        rows.push(fshRow(id, shown, jsx(FormatField, { label, testid, options, value: String(value ?? ''), onChange: set }, 'f')))
      } else {
        rows.push(fshRow(id, shown, jsx('select', { className: 'fw-select', 'aria-label': label, 'data-testid': testid, value: String(value ?? ''), onChange: event => set(event.target.value),
          children: options.map(option => jsx('option', { value: option.id, children: option.label }, option.id)) }, 'i')))
      }
    } else if (control.kind === 'boolean') {
      switches.push(jsx(FshSwitch, { label, testid, checked: value, onChange: set }, id))
    }
  }
  return jsxs('div', { className: 'fsh-chips', 'data-testid': 'fsh-cat-settings', children: [
    ...rows,
    seed,
    switches.length ? jsxs('div', { className: 'fsh-switches', children: switches }, 'sw') : null,
    ...fields
  ] })
}

/** Bin (dock): the media list, simple. "Use in Shoot" hands a picture to the
 *  model on the left the same way Image and Media do (stageOpeningFrame ->
 *  the model's picture slot). Nothing starts. */
function FshBin({ ownerScope, frame, onOpenMedia, dropHint = '' }) {
  const feed = useMediaFeed(ownerScope)
  const items = feed.items.slice(0, FSH_BIN_MAX)
  if (!feed.query.data && feed.query.isError) return jsx('p', { className: 'fw-faint', role: 'alert', 'data-testid': 'fsh-bin-error', children: 'The media list is unavailable.' })
  if (!feed.query.data) return jsx('p', { className: 'fw-faint', 'data-testid': 'fsh-bin-loading', children: 'Loading…' })
  if (!items.length) return jsx(EmptySurface, { skin: 'hint', className: 'fw-faint', 'data-testid': 'fsh-bin-empty', children: 'No pictures or clips. Keep pictures in Image, or add folders in Media.' })
  const canUse = item => Boolean(frame && frame.run && item.kind === 'image' && MEDIA_IMAGE_JOB_RE.test(item.id))
  return jsxs('div', { className: 'fsh-bin', 'data-testid': 'fsh-bin', children: [
    dropHint ? jsx('p', { className: 'fw-faint fsh-bin-hint', 'data-testid': 'fsh-bin-hint', children: dropHint }, 'h') : null,
    jsx('ul', { className: 'fsh-bin-list', children: items.map(item => jsxs('li', { className: cn('fsh-bin-row', canUse(item) && 'is-drag'), 'data-testid': 'fsh-bin-item', 'data-id': item.id, 'data-kind': item.kind,
      // Shoot P1b: a picture of this project drags as application/x-fsh-bin; the slot stages it (stageOpeningFrame) and
      // places it. Clips in the Bin carry no file path yet, so they do not drag.
      draggable: canUse(item) || undefined,
      title: canUse(item) ? undefined : item.kind === 'video' ? 'Clips cannot be dragged from the Bin' : undefined,
      onDragStart: canUse(item) ? event => { event.dataTransfer.effectAllowed = 'copy'; event.dataTransfer.setData(FSH_BIN_DRAG, JSON.stringify({ id: item.id, kind: item.kind, label: item.keptName || item.label })); event.dataTransfer.setData('text/plain', item.keptName || item.label) } : undefined,
      children: [
      jsx('span', { className: 'fsh-bin-pic', children: jsx(FilmSuiteThumb, { ownerScope, item, className: 'fsh-bin-img' }) }, 'p'),
      jsxs('span', { className: 'fsh-bin-b', children: [
        jsx('span', { className: 'fsh-bin-l', title: item.label, children: item.label }, 'l'),
        jsx('span', { className: 'fsh-bin-k', children: item.kind === 'video' ? 'Clip' : 'Picture' }, 'k'),
        canUse(item)
          ? jsx(FwButton, { className: 'fsh-bin-use', 'data-testid': 'fsh-bin-use', disabled: Boolean(frame.busyId), title: 'Use in Video', onClick: () => void frame.run({ jobId: item.id, label: item.keptName || item.label }), children: frame.busyId === item.id ? 'Preparing…' : 'Use in Video' }, 'u')
          : onOpenMedia ? jsx(FwButton, { className: 'fsh-bin-use', 'data-testid': 'fsh-bin-media', onClick: () => onOpenMedia(item.id), children: 'Open in Media' }, 'm') : null
      ] }, 'b')
    ] }, item.id)) }, 'l'),
    frame && frame.issue ? jsx('p', { className: 'fsh-bin-issue', role: 'alert', 'data-testid': 'fsh-bin-issue', children: frame.issue.text }, 'i') : null
  ] })
}

export { FSH_BIN_MAX, FSH_COMPOSER_MAX, FSH_COMPOSER_MIN, FSH_DOCK_TAB_KEY, FSH_PROMPT_MAX, FSH_SAFE_KEY, FSH_SEED_MAX, FshBin, FshCatalogChips, FshSeedRow, FshSwitch, fshRow, fshRandomSeed };
