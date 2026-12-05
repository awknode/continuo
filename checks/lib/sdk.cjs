'use strict'
// SDK input contracts mirror the existing browser harness.
module.exports = `
import React from 'react'
import { createPortal } from 'react-dom'
import { useQuery as rqUseQuery } from '@tanstack/react-query'
const h = React.createElement
const el = tag => ({ className, children, size, variant, ...rest }) => h(tag, { className, ...rest }, children)
export const atom = value => { const a = { value, subs: new Set(), get: () => a.value, set: v => { a.value = v; a.subs.forEach(f => f()) }, listen: f => { a.subs.add(f); return () => a.subs.delete(f) } }; return a }
export const useValue = a => { const [, force] = React.useReducer(x => x + 1, 0); React.useEffect(() => a ? a.listen(force) : undefined, [a]); return a ? a.value : null }
export const useQuery = opts => rqUseQuery(opts)
export const Badge = el('span'), EmptyState = ({ title, className }) => h('div', { className, 'data-empty': '1' }, title)
export const Button = ({ children, onClick, disabled, className, title, variant, type, size, ...rest }) => h('button', { ...rest, onClick, disabled, className, title, type, 'data-variant': variant || 'default' }, children)
export const Input = ({ value, onChange, placeholder, className, ...rest }) => h('input', { ...rest, value, onChange, placeholder, className })
export const Textarea = ({ value, onChange, placeholder, rows }) => h('textarea', { value, onChange, placeholder, rows })
export const GlyphSpinner = ({ ariaLabel } = {}) => h('span', { 'data-spinner': '1', 'aria-label': ariaLabel }, '◌')
export const StatusDot = ({ tone }) => h('span', { 'data-dot': tone }, '●')
export const Select = ({ children, value, onValueChange, ...rest }) => {
  const items = []
  const collect = nodes => React.Children.forEach(nodes, n => { if (!React.isValidElement(n)) return; if (n.type === SelectItem) items.push(n); else collect(n.props.children) })
  collect(children)
  return h('select', { ...rest, value, 'data-select': value, onChange: e => onValueChange?.(e.target.value) }, items.map((n,i)=>h('option', { key:i, value:n.props.value }, n.props.children)))
}
export const SelectTrigger = ({ children }) => h('div', null, children)
export const SelectValue = ({ placeholder }) => h('span', null, placeholder)
export const SelectContent = ({ children }) => h('div', { hidden: true }, children)
export const SelectItem = ({ children }) => h('div', null, children)
export const relativeTime = (targetMs, nowMs = Date.now()) => {
  if (typeof targetMs !== 'number' || !Number.isFinite(targetMs)) throw new RangeError('Value need to be finite number for Intl.RelativeTimeFormat.prototype.format()')
  const s = Math.round((targetMs - nowMs) / 1000)
  return new Intl.RelativeTimeFormat('en', { numeric: 'auto' }).format(Math.abs(s) < 60 ? s : Math.round(s / 60), Math.abs(s) < 60 ? 'second' : 'minute')
}
export const cn = (...a) => a.filter(Boolean).join(' ')
export const KbdGroup = ({ keys }) => h('span', { 'data-kbd': '1' }, (keys || []).map(k => h('kbd', { key: k }, k)))
export const SegmentedControl = ({ options, value, onChange, className }) => h('div', { className: 'seg ' + (className || ''), role: 'group' },
  options.map(o => h('button', { key: o.id, type: 'button', 'aria-pressed': value === o.id, 'data-seg': o.id, onClick: () => onChange(o.id) }, o.label)))
export const Codicon = () => null, CopyButton = () => null, Switch = () => null
export const Tip = ({ children }) => children
export const DropdownMenu = ({ children }) => h('div', { 'data-menu': '1', style: { display: 'contents' } }, children)
export const DropdownMenuTrigger = ({ children }) => children
export const DropdownMenuContent = ({ children }) => h('div', { role: 'menu', hidden: true }, children)
export const DropdownMenuItem = ({ children, onSelect }) => h('button', { type: 'button', role: 'menuitem', onClick: () => onSelect && onSelect() }, children)
export const DropdownMenuSeparator = () => h('hr', { role: 'separator' })
// Dialog stand-in shaped like the app's Radix Dialog: portals to body, Esc and an outside pointerdown go through onEscapeKeyDown / onPointerDownOutside first and close via onOpenChange(false) unless prevented.
const DialogCtx = React.createContext(null)
export const Dialog = ({ open, onOpenChange, children }) => open ? h(DialogCtx.Provider, { value: { onOpenChange: onOpenChange || (() => {}) } }, children) : null
export const DialogContent = ({ children, className, showCloseButton = true, onEscapeKeyDown, onPointerDownOutside, onInteractOutside, onOpenAutoFocus, overlayClassName, bodyClassName, fitContent, blurBackdrop, banner, bannerTone, chrome, ...rest }) => {
  const ctx = React.useContext(DialogCtx); const ref = React.useRef(null)
  React.useEffect(() => {
    const node = ref.current
    const first = node && node.querySelector('input,button:not([disabled]),[tabindex]')
    if (first && !node.contains(document.activeElement)) first.focus()
    const key = e => { if (e.key !== 'Escape') return; let prevented = false; const ev = { preventDefault: () => { prevented = true }, key: e.key }; if (onEscapeKeyDown) onEscapeKeyDown(ev); if (!prevented) ctx.onOpenChange(false) }
    const down = e => { if (!node || node.contains(e.target)) return; let prevented = false; const ev = { preventDefault: () => { prevented = true }, target: e.target }; if (onPointerDownOutside) onPointerDownOutside(ev); if (!prevented && onInteractOutside) onInteractOutside(ev); if (!prevented) ctx.onOpenChange(false) }
    document.addEventListener('keydown', key, true); document.addEventListener('pointerdown', down, true)
    return () => { document.removeEventListener('keydown', key, true); document.removeEventListener('pointerdown', down, true) }
  }, [ctx, onEscapeKeyDown, onPointerDownOutside, onInteractOutside])
  return createPortal(h(React.Fragment, null,
    h('div', { 'data-slot': 'dialog-overlay', style: { position: 'fixed', inset: 0, zIndex: 50, background: 'rgba(0,0,0,.22)' } }),
    h('div', { ...rest, ref, role: 'dialog', 'aria-modal': 'true', 'data-slot': 'dialog-content', className: 'fsp-sdk-dialog ' + (className || ''), style: { position: 'fixed', left: '50%', top: '50%', transform: 'translate(-50%,-50%)', zIndex: 51, width: '100%', maxWidth: 512, maxHeight: '85vh', boxSizing: 'border-box', display: 'grid', gap: 12, padding: 16, borderRadius: 12, border: '1px solid #3b3e40', background: '#1f2225', color: '#e9e7e4', font: '13px/1.4 ui-sans-serif,system-ui,sans-serif', boxShadow: '0 10px 40px rgba(0,0,0,.5)' } },
      children, showCloseButton ? h('button', { type: 'button', 'aria-label': 'Close', 'data-slot': 'dialog-close-button', onClick: () => ctx.onOpenChange(false), style: { position: 'absolute', right: 10, top: 10 } }, '×') : null)), document.body)
}
export const DialogHeader = ({ children, className }) => h('div', { className, 'data-slot': 'dialog-header', style: { display: 'flex', flexDirection: 'column', gap: 4 } }, children)
export const DialogFooter = ({ children, className }) => h('div', { className, 'data-slot': 'dialog-footer', style: { display: 'flex', gap: 8, justifyContent: 'flex-end' } }, children)
// Settings primitives (lane w41-settings): plain stand-ins (the settings page is proven in film-suite-page-live).
export const ListRow = ({ title, description, action, below }) => h('div', { 'data-slot': 'list-row' }, title, description, below, action)
export const ConfirmDialog = () => null
export const DialogTitle = ({ children, className }) => h('h2', { className, 'data-slot': 'dialog-title', style: { margin: 0, fontSize: 15, fontWeight: 600 } }, children)
export const DialogDescription = ({ children, className }) => h('p', { className, 'data-slot': 'dialog-description' }, children)
export const haptic = () => {}
export const host = { navigate: p => { window.__navigated.push(p) }, notify: m => window.__notes.push(m), notifyError: (e, title) => window.__notes.push({ kind: 'error', title, message: String(e && e.message) }) }
export const icons = new Proxy({}, { get: () => () => null })
export const PALETTE_AREA = 'palette', ROUTES_AREA = 'routes', SIDEBAR_NAV_AREA = 'sidebar.nav'
export const pluginSettingsHref = (plugin, page) => (typeof window !== 'undefined' && window.__noSettingsHref) ? '' : '/settings?' + new URLSearchParams({ tab: 'plugins', ...(plugin ? { plugin } : {}), ...(page ? { ppage: page } : {}) })
`
