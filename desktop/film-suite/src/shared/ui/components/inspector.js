// The shared inspector blocks of board D-1 Tafel 4 (approved), lane w15-ui. DESIGN.md §2 "Inspector" holds the
// numbers; checks/lib/design-grammar.cjs measures them and page-live DesignGallery shows every state.
// Reference: the Image inspector (tab row fw-dtabs + Hide ✕, fw-insp-b body, pinned fw-insp-f footer) and Lightroom
// Classic's right panel / Resolve's Inspector: tabs only for different objects, one fixed label column, values on one
// edge, the main action pinned at the bottom.
import { jsx, jsxs } from 'react/jsx-runtime'
import { cn } from '@hermes/plugin-sdk'
import { FwButton, FwSectionColumn, FwTabs } from '../primitives/slider.js'
import { FwIcon } from '../icons.js'

// w17-pgem (GEM-094, DESIGN.md §2 Inspector 6): the pinned footer (.fw-insp-f) casts its shadow only while content runs on
// under it (Lightroom's and Resolve's panels shade the edge only while there is more to scroll). Every inspector body
// (.fw-insp-b: InspectorFrame, Image, Deliver) is watched once: its footer sibling carries data-under while
// scrollHeight - clientHeight - scrollTop > 1; the shadow rule keys on that attribute (styles/workstation.js).
const CAST_BODY = '.fw-insp-b'
function footerOf(body) {
  for (let e = body.nextElementSibling; e; e = e.nextElementSibling) if (e.classList.contains('fw-insp-f')) return e
  return null
}
function castFooter(body) {
  const foot = footerOf(body)
  if (!foot) return
  const under = body.scrollHeight - body.clientHeight - body.scrollTop > 1
  if (foot.hasAttribute('data-under') !== under) foot.toggleAttribute('data-under', under)
}
function installFooterCast(doc) {
  if (!doc || doc.__fwFooterCast || typeof MutationObserver === 'undefined') return
  doc.__fwFooterCast = true
  const view = doc.defaultView || globalThis
  const seen = new WeakSet(), due = new Set()
  let frame = 0
  const flush = () => { frame = 0; for (const b of due) if (b.isConnected) castFooter(b); due.clear() }
  const later = body => { due.add(body); if (!frame) frame = view.requestAnimationFrame(flush) }
  const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(entries => { for (const en of entries) { const b = en.target.matches(CAST_BODY) ? en.target : en.target.closest(CAST_BODY); if (b) later(b) } })
  const watch = body => {
    if (sizes) { if (!seen.has(body)) { seen.add(body); sizes.observe(body) } for (const c of body.children) if (!seen.has(c)) { seen.add(c); sizes.observe(c) } }
    later(body)
  }
  const scan = root => { if (root.nodeType !== 1) return; if (root.matches(CAST_BODY)) watch(root); for (const b of root.querySelectorAll(CAST_BODY)) watch(b) }
  doc.addEventListener('scroll', e => { const t = e.target; if (t && t.nodeType === 1 && t.matches(CAST_BODY)) later(t) }, { capture: true, passive: true })
  new MutationObserver(records => {
    for (const r of records) {
      const t = r.target.nodeType === 1 ? r.target : r.target.parentElement
      const inBody = t && t.closest(CAST_BODY)
      if (inBody) watch(inBody)
      for (const n of r.addedNodes) scan(n)
      // A footer mounted after its body: the body before it.
      if (t) for (const n of r.addedNodes) if (n.nodeType === 1 && n.classList.contains('fw-insp-f')) { for (let e = n.previousElementSibling; e; e = e.previousElementSibling) if (e.matches(CAST_BODY)) { watch(e); break } }
    }
  }).observe(doc.documentElement || doc, { childList: true, subtree: true, characterData: true })
  scan(doc.documentElement || doc)
}
if (typeof document !== 'undefined') installFooterCast(document)

/** Tab row (36 px) or title row, scrolling body, pinned footer.
 *  tabs: [{ id, label, icon }] (objects only: Settings · History, Clip · Audio · History) or `title` for a panel without
 *  tabs; onHide: the Hide ✕ (Ctrl+[); footer: the primary action ({ label, onClick, disabled, title, testid }) and its
 *  result line (`result`, meta text right below it). */
export function InspectorFrame({ label = 'Inspector', tabs = null, tab, onTab, title, onHide, hideTitle = 'Hide the inspector (Ctrl+[)', footer = null, result = '', children, testid, className, bodyTestid }) {
  const row = jsxs('div', { className: cn('fw-dtabs', 'fw-ins-row', !tabs && 'is-title'), 'data-testid': testid ? `${testid}-tabs` : undefined, children: [
    tabs
      ? jsx(FwTabs, { label, tabs, value: tab, onChange: onTab, tabTestid: testid ? `${testid}-tab-` : 'fw-dock-tab-' }, 't')
      : jsx('span', { className: 'fw-ins-title', children: title }, 't'),
    jsx('span', { className: 'fw-grow' }, 'g'),
    onHide ? jsx(FwButton, { variant: 'ghost', icon: 'x', className: 'fw-dock-hide', 'data-testid': testid ? `${testid}-hide` : undefined, 'aria-label': 'Hide the inspector', title: hideTitle, onClick: onHide }, 'x') : null
  ] }, 'row')
  const foot = footer
    ? jsxs('div', { className: 'fw-insp-f fw-ins-f', 'data-testid': testid ? `${testid}-foot` : undefined, children: [
        jsx('button', { type: 'button', className: 'fw-btn fw-btn-primary fw-btn-lg fw-ins-go', disabled: footer.disabled, title: footer.title, 'data-testid': footer.testid, onClick: footer.onClick, children: footer.label }, 'go'),
        jsx('p', { className: 'fw-ins-result', 'data-testid': testid ? `${testid}-result` : undefined, children: result || '\u00a0' }, 'r')
      ] }, 'f')
    : null
  return jsxs('aside', { className: cn('fw-ins', className), 'aria-label': label, 'data-testid': testid, children: [
    row,
    jsx(FwSectionColumn().Provider, { value: true, children: jsx('div', { className: 'fw-insp-b fw-ins-b', 'data-testid': bodyTestid, children }) }, 'b'),
    foot
  ] })
}

/** Object name (14 px / 600) left, one meta value right (track, page count, clip count). No prose. */
export function InspectorHead({ name, meta, testid }) {
  return jsxs('div', { className: 'fw-ins-head', 'data-testid': testid, children: [
    jsx('span', { className: 'fw-ins-name', title: typeof name === 'string' ? name : undefined, children: name }, 'n'),
    meta != null && meta !== '' ? jsx('span', { className: 'fw-ins-meta', children: meta }, 'm') : null
  ] })
}

/** One property row: 68 px label column + 8 px gap, the control fills the rest. `top` top-aligns the label for
 *  multi-line content. `htmlFor` ties the label to its field. */
export function PropRow({ label, children, top = false, htmlFor, testid, title }) {
  return jsxs('div', { className: cn('fw-prow', 'fw-ins-prow', top && 'is-top'), 'data-testid': testid, children: [
    jsx(htmlFor ? 'label' : 'span', { className: 'fw-lbl', htmlFor, title: title || (typeof label === 'string' ? label : undefined), children: label }, 'l'),
    jsx('div', { className: 'fw-pctl fw-ins-ctl', children }, 'c')
  ] })
}

/** A read-only value: text on the same left edge as field text (the field's border + padding), never a greyed field.
 *  `locked` adds the lock glyph (the value is fixed by the model or the project); `wrap` lets a long path wrap so its
 *  distinguishing end stays visible. */
export function PropValue({ children, locked = false, lockTitle = 'Locked', wrap = false, testid, title }) {
  return jsxs('span', { className: cn('fw-ins-val', wrap && 'is-wrap', locked && 'is-locked'), 'data-testid': testid, 'data-locked': locked ? 'true' : undefined, title: title || (typeof children === 'string' ? children : undefined), children: [
    // A path breaks only after a separator (/ \ _ - .), never at a space or inside a word (lane w16-ui; Finder's and
    // Resolve's file-path fields): each segment is one inline block, so a line can only break between segments; a
    // segment wider than the whole column wraps inside itself as the last resort; a short extension stays on its name. The text itself is untouched (copy).
    jsx('span', { className: 'fw-ins-val-t', children: wrap && typeof children === 'string' ? children.split(/(?<=[\/\\_.-])(?![^\/\\._-]{1,5}$)/).map((part, i) => jsx('span', { className: 'fw-ins-seg', children: part }, i)) : children }, 't'),
    locked ? jsxs('span', { className: 'fw-ins-lock', title: lockTitle, children: [jsx(FwIcon, { name: 'lock' }, 'i'), jsx('span', { className: 'fw-sr', children: lockTitle }, 's')] }, 'k') : null
  ] })
}

/** A list in a section (lines, files, takes, jobs): the name column is as wide as the longest name, at most 96 px;
 *  the text runs up to two lines and is cut at a word with an ellipsis (the full text in the tooltip).
 *  rows: [{ id, name, text, meta, testid }]. */
export function NameList({ rows, label, testid }) {
  return jsx('ul', { className: 'fw-ins-list', 'aria-label': label, 'data-testid': testid, children: rows.map(row =>
    jsxs('li', { className: 'fw-ins-li', 'data-testid': row.testid, title: [row.name, row.text].filter(Boolean).join(': '), children: [
      jsx('span', { className: 'fw-ins-li-n', children: row.name }, 'n'),
      jsx('span', { className: 'fw-ins-li-t', children: row.text }, 't'),
      row.meta != null ? jsx('span', { className: 'fw-ins-li-m', children: row.meta }, 'm') : null
    ] }, row.id || row.name)) })
}
