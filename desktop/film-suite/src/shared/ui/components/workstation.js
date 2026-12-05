import { forwardRef } from 'react';
import { jsx, jsxs } from 'react/jsx-runtime';
import { FwButton, FwSeg } from '../primitives/slider.js';
import { GlyphSpinner, Tip } from '@hermes/plugin-sdk';
import { FwIcon } from '../icons.js';

/** Busy mark: Hermes Desktop's own GlyphSpinner in a sized host cell. */
export function Spinner({ label = 'Working', size = 'md', className }) {
  return jsx('span', { className: className ? `fw-spin ${className}` : 'fw-spin', 'data-size': size, children: jsx(GlyphSpinner, { ariaLabel: label }) });
}

/** Structural skins preserve today's DOM and cascade; policy stays in each area. */
const headerSkins = { sheet: ['div', 'fw-sheet-h'], music: ['header', 'fmu-head'], timing: ['div', 'fmu-timing-head'] };
export const PanelHeader = forwardRef(function PanelHeader({ skin = 'sheet', as, className, ...props }, ref) {
  const [tag, css] = headerSkins[skin];
  return jsx(as || tag, { ...props, ref, className: className ?? css });
});

/** Identical Image/Shoot sheet chrome, with area-owned tabs and handlers. */
export function SideSheetHeader({ prefix, options, value, onChange, onClose }) {
  return jsxs(PanelHeader, { skin: 'sheet', children: [
    jsx(FwSeg, { label: 'Side sheet', fill: true, options: options.map(option => ({ ...option, attrs: { 'data-testid': `${prefix}-${option.id}` } })), value, onChange }, 'seg'),
    jsx(FwButton, { variant: 'ghost', icon: 'x', 'aria-label': 'Close the sheet', title: 'Close the sheet (Esc)', 'data-testid': `${prefix}-close`, onClick: onClose }, 'x')
  ] });
}

export const FieldRow = forwardRef(function FieldRow({ layout = 'inline', as = 'div', className, ...props }, ref) {
  return jsx(as, { ...props, ref, className: className ?? (layout === 'property' ? 'fw-prow' : 'fw-row') });
});

// F3b: settings are property rows (FieldRow) and model-fixed values use FixedValue (format.js);
// the chip remains for status badges only.
const chipSkins = { timing: ['span', 'fmu-timing-badge'] };
export const Chip = forwardRef(function Chip({ skin = 'timing', as, className, ...props }, ref) {
  const [tag, css] = chipSkins[skin];
  return jsx(as || tag, { ...props, ref, className: className ?? css });
});

export const InspectorFooter = forwardRef(function InspectorFooter({ skin = 'image', className, ...props }, ref) {
  return jsx('div', { ...props, ref, className: className ?? (skin === 'shoot' ? 'fw-insp-f fsh-foot' : 'fw-insp-f') });
});

/** G-B: one fixed meta line above Generate, the same height in Image and Shoot.
 *  Only the cost text shortens (ellipsis); the time and the no-stop lock keep
 *  their width, so the line never wraps. Full sentences live in the tooltips. */
export function InspectorMeta({ testid, cost, costTitle, eta, etaTitle, lock, lockTestid }) {
  return jsxs('p', { className: 'fw-meta-line', 'data-testid': testid, title: [costTitle || cost, etaTitle].filter(Boolean).join(' · '), children: [
    jsx('span', { className: 'fw-meta-cost', children: cost }, 'c'),
    eta ? jsx('span', { className: 'fw-meta-eta', children: eta }, 'e') : null,
    lock ? jsxs('span', { className: 'fw-meta-lock', title: lock, children: [jsx(FwIcon, { name: 'lock' }, 'i'), jsx('span', { className: 'fw-sr', 'data-testid': lockTestid, 'aria-label': lock, children: 'Can’t be stopped once started' }, 't')] }, 'l') : null
  ] });
}

/** WP3 T1: the one "runs on" chip of Image and Shoot, on the fixed meta line
 *  above Generate. A local run shows no place and no price; a remote one shows
 *  the provider, plus cost only when the provider declares a real one. Time
 *  and the no-stop lock stay. Nothing to say renders nothing. */
export function RunsOnChip({ testid, local, provider, cost, costKind, costTitle, eta, etaTitle, lock, lockTestid }) {
  const price = cost && costKind !== 'free' && !/\bfree\b/i.test(cost) ? cost : ''
  const where = local ? '' : [provider, price].filter(Boolean).join(' · ')
  const whereTitle = local ? '' : [provider, price ? costTitle || price : ''].filter(Boolean).join(' · ')
  if (!where && !eta && !lock) return null
  return jsx(InspectorMeta, { testid, cost: where, costTitle: whereTitle, eta, etaTitle, lock, lockTestid })
}

/** The shared primary action owns button semantics, never admission/submit policy. */
export const GenerateButton = forwardRef(function GenerateButton({ className = 'fw-btn fw-btn-primary fw-btn-lg fw-generate', type = 'button', disabledReason, disabled, onClick, ...props }, ref) {
  const off = Boolean(disabled && disabledReason)
  const button = jsx('button', { ...props, ref, type, className, disabled: off ? undefined : disabled, 'aria-disabled': off ? 'true' : props['aria-disabled'], title: off ? disabledReason : props.title,
    onClick: off ? event => { event.preventDefault(); event.stopPropagation() } : onClick });
  return jsx(Tip, { label: off ? disabledReason : props.title, children: button });
});

const emptySkins = { result: ['div', 'fim-rbox-empty'], edit: ['div', 'fw-later'], music: ['div', 'fmu-empty'], hint: ['p', 'fw-faint'] };
export const EmptySurface = forwardRef(function EmptySurface({ skin = 'result', as, className, ...props }, ref) {
  const [tag, css] = emptySkins[skin];
  return jsx(as || tag, { ...props, ref, className: className ?? css });
});

export const TakeCard = forwardRef(function TakeCard({ skin = 'image', className, type = 'button', ...props }, ref) {
  return jsx('button', { ...props, ref, type, className: (className ?? (skin === 'shoot' ? 'fim-take fsh-take' : 'fim-take')) + ' fw-b' });
});

/** Empty/add media tile; previews and drag/drop ownership remain area-owned. */
export const MediaSlotTile = forwardRef(function MediaSlotTile({ className, type = 'button', ...props }, ref) {
  return jsx('button', { ...props, ref, type, className: className ? className + ' fw-b' : 'fw-b' });
});

/** Legacy text-button skin is explicit; workstation icon buttons remain FwButton. */
export const ToolbarButton = forwardRef(function ToolbarButton({ className = 'fim-btn', type = 'button', ...props }, ref) {
  className = /(^|\s)fw-/.test(className || '') ? className : (className ? className + ' fw-b' : 'fw-b') // w33-design point 13: own fw- class
  return jsx('button', { ...props, ref, type, className });
});
