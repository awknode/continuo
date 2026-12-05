// One format / aspect / size control for every area (F3b correction 1).
// Options always come from the model's catalog; this file knows no model.
//   <= 4 short options          -> segmented control
//   otherwise                   -> dropdown grouped Landscape / Square / Portrait
//                                  with ratio-shape glyphs
//   size.custom (catalog bounds) -> "Custom…" reveals W × H with an aspect lock
//   one option / fixed value    -> full text + lock ("1024 × 1024", never "1024²")
import { jsx, jsxs } from 'react/jsx-runtime';
import { FwIcon } from '../icons.js';
import { FwButton, FwNumber, FwSeg } from '../primitives/slider.js';
import { useState } from '../../util/react.js';

export const FORMAT_CUSTOM = 'custom';
const SEG_MAX = 4;
const SEG_TEXT_MAX = 6;

/** "16:9", "16:9 (Widescreen)", "9:21" -> [16, 9]; anything else -> null. */
export function parseRatio(option) {
  const m = /^\s*(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)/.exec(String(option ?? ''));
  if (!m) return null;
  const w = Number(m[1]), h = Number(m[2]);
  return w > 0 && h > 0 ? [w, h] : null;
}

/** True when a catalog select describes an aspect: most options are ratios. */
export function isRatioControl(control) {
  const options = Array.isArray(control && control.options) ? control.options : [];
  return options.length > 1 && options.filter(option => parseRatio(option)).length >= options.length - 1;
}

const shapeOf = ratio => (!ratio ? 'other' : ratio[0] > ratio[1] ? 'landscape' : ratio[0] < ratio[1] ? 'portrait' : 'square');
const SHAPE_GLYPH = { landscape: '▭', square: '□', portrait: '▯', other: '' };
const GROUPS = [['landscape', 'Landscape'], ['square', 'Square'], ['portrait', 'Portrait'], ['other', 'Other']];

/** A value the model fixes: full text and a lock, the reason in the tooltip. */
export function FixedValue({ text, title, testid }) {
  return jsxs('span', { className: 'fw-fixed', 'data-testid': testid, title, children: [jsx(FwIcon, { name: 'lock', className: 'fw-fixed-ic' }, 'i'), jsx('span', { children: text }, 't')] });
}

const snapTo = (n, size) => {
  const step = size.step || 1;
  let v = Math.round(n / step) * step;
  if (Number.isFinite(size.min)) v = Math.max(size.min, v);
  if (Number.isFinite(size.max)) v = Math.min(size.max, v);
  return v;
};

/**
 * options: [{ id, label }] from the catalog; value: current option id.
 * size (optional): { width, height, min, max, step, onCustom(w, h) } — enables Custom….
 */
export function FormatField({ label = 'Format', options, value, onChange, size, testid, title, sizeFields = true }) {
  const list = (options || []).map(option => ({ ...option, ratio: option.ratio || parseRatio(option.id) || parseRatio(option.label) }));
  const [lock, setLock] = useState(true);
  if (!list.length && !size) return null;
  if (list.length === 1 && !size) return jsx(FixedValue, { text: list[0].label, title, testid }, 'fixed');
  const custom = Boolean(size) && value === FORMAT_CUSTOM;
  const segmented = !size && list.length <= SEG_MAX && list.every(option => String(option.label).length <= SEG_TEXT_MAX);
  if (segmented) {
    return jsx(FwSeg, { label, fill: true, testid, value, onChange, options: list.map(option => ({ id: option.id, label: option.label, title: title || undefined })) }, 'seg');
  }
  // The shape glyph rides in the option's label attribute; its text stays the catalog text.
  const optionNode = option => jsx('option', { value: option.id, label: SHAPE_GLYPH[shapeOf(option.ratio)] ? `${SHAPE_GLYPH[shapeOf(option.ratio)]}  ${option.label}` : option.label, children: option.label }, option.id);
  const groups = GROUPS.map(([shape, name]) => [name, list.filter(option => shapeOf(option.ratio) === shape)]).filter(([, items]) => items.length);
  const select = jsxs('div', { className: 'fw-fmt', children: [
    jsx('select', { className: 'fw-select', 'aria-label': label, 'data-testid': testid, title, value: custom ? FORMAT_CUSTOM : value ?? '', onChange: event => onChange(event.target.value), children: [
      ...(groups.length > 1
        ? groups.map(([name, items]) => jsx('optgroup', { label: name, children: items.map(optionNode) }, name))
        : list.map(optionNode)),
      size ? jsx('option', { value: FORMAT_CUSTOM, children: sizeFields ? 'Custom…' : 'Custom' }, FORMAT_CUSTOM) : null
    ] }, 's')
  ] }, 'fmt');
  if (!custom || !sizeFields) return select;
  const ratio = size.width / size.height;
  const setW = n => { const w = snapTo(n, size); size.onCustom(w, lock ? snapTo(w / ratio, size) : size.height); };
  const setH = n => { const h = snapTo(n, size); size.onCustom(lock ? snapTo(h * ratio, size) : size.width, h); };
  return jsxs('div', { className: 'fw-fmt-stack', children: [
    select,
    jsxs('div', { className: 'fw-wh', 'data-testid': 'fw-custom-size', children: [
      jsx(FwNumber, { label: 'Width', value: size.width, min: size.min, max: size.max, step: size.step, integer: true, onCommit: setW }, 'w'),
      jsx('span', { className: 'fw-wh-x', 'aria-hidden': 'true', children: '×' }, 'x'),
      jsx(FwNumber, { label: 'Height', value: size.height, min: size.min, max: size.max, step: size.step, integer: true, onCommit: setH }, 'h'),
      jsx(FwButton, { variant: 'ghost', icon: lock ? 'lock' : 'unlock', 'aria-pressed': lock, 'aria-label': 'Keep aspect', 'data-testid': 'fw-aspect-lock', title: lock ? `Aspect kept at ${size.width} × ${size.height}` : 'Width and height change independently', onClick: () => setLock(!lock) }, 'l')
    ] }, 'wh')
  ] });
}

/**
 * W × H that are always editable (WP4). Values are snapped to the catalog step
 * and bounds; with `lock` the other side follows the current aspect.
 * onChange(w, h) receives the new pair; the caller decides the format name.
 */
export function SizeFields({ width, height, min, max, step, lock = false, disabled = false, onChange, title, testid = 'fw-size', between = null, after = null }) {
  const size = { min, max, step };
  const ratio = width / height;
  const setW = n => { const w = snapTo(n, size); onChange(w, lock ? snapTo(w / ratio, size) : height); };
  const setH = n => { const h = snapTo(n, size); onChange(lock ? snapTo(h * ratio, size) : width, h); };
  return jsxs('div', { className: 'fw-wh', 'data-testid': testid, title, children: [
    disabled ? jsx('input', { type: 'text', className: 'fw-input fw-wh-fixed', 'aria-label': 'Width', value: String(width), disabled: true, readOnly: true }, 'w') : jsx(FwNumber, { label: 'Width', prefix: 'W', value: width, min, max, step, integer: true, steppers: false, onCommit: setW }, 'w'),
    ...(between || [jsx('span', { className: 'fw-wh-x', 'aria-hidden': 'true', children: '×' }, 'x')]),
    disabled ? jsx('input', { type: 'text', className: 'fw-input fw-wh-fixed', 'aria-label': 'Height', value: String(height), disabled: true, readOnly: true }, 'h') : jsx(FwNumber, { label: 'Height', prefix: 'H', value: height, min, max, step, integer: true, steppers: false, onCommit: setH }, 'h'),
    after
  ] });
}
