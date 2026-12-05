// One History row on every page (lane w14-scr, GEM-086 / CUT-118; board D-1 Tafel 1 H1, approved).
// Reference: Photoshop's History panel and the board's H1 crop: a fixed 14 px icon column (Hermes' mark for Hermes,
// Lucide "user-round" for the artist, the same box), what, time, and the action (Undo / Restore) only on hover or
// keyboard focus; a dot when a Hermes entry still has changes under review; the whole text, scene and version in the
// tooltip. The text of every row starts at the same x, whoever made the entry.
// The time is the last column, on one right edge for every row (lane w16-ui, GEM-086; Lightroom Classic's History and
// Resolve's undo list keep a fixed value column at the row end): the action sits before it in its own column, hidden at
// rest, so neither the text length nor the action word nor hovering moves the time.
import { jsx, jsxs } from 'react/jsx-runtime'
import { HermesMark } from '../hermes-mark.js'

// Lucide user-round (ISC): the artist's icon, drawn in the same 14 px box as Hermes' mark.
const USER_ROUND = '<circle cx="12" cy="8" r="5"/><path d="M20 21a8 8 0 0 0-16 0"/>'

const hhmm = at => {
  const d = at ? new Date(at) : null
  if (!d || Number.isNaN(d.getTime())) return ''
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** One entry: { by: 'hermes'|'artist', what, at (ISO or HH:MM), tip (full text), testid, revision, open (review dot),
 *  action: { word, title, onClick, disabled, testid } | null, now (the current version, no action), whatClass }. */
// w33-design GEM-231: every page's History uses this row (Image, Script, Cut, and now Video, Audio Edit, Audio Create,
// Music Create): className / attrs keep a page's hooks; whoWord names a row neither Hermes nor you made (Take, Elsewhere).
export function HistoryRow({ by, what, at, tip, testid, revision, open = false, action = null, now = false, whatClass = '', className = '', attrs = null, whoWord = '' }) {
  const hermes = by === 'hermes'
  const who = hermes ? 'Hermes' : (whoWord || 'You')
  const time = /^\d\d:\d\d$/.test(String(at || '')) ? at : hhmm(at)
  const title = [tip || what, time ? `${who} · ${time}` : who].filter(Boolean).join('\n')
  return jsxs('li', { ...(attrs || {}), className: 'fw-hrow' + (now ? ' is-now' : '') + (className ? ' ' + className : ''), 'data-testid': testid, 'data-revision': revision === undefined ? undefined : String(revision), 'data-by': hermes ? 'hermes' : 'artist', title, children: [
    jsx('span', { className: 'fw-hrow-who', children: hermes
      ? jsx(HermesMark, { label: 'Hermes' })
      : jsx('svg', { className: 'fw-hrow-user', viewBox: '0 0 24 24', role: 'img', 'aria-label': who, dangerouslySetInnerHTML: { __html: USER_ROUND } }) }, 'w'),
    // The dot sits right after the text (board H1), not at the row's far edge.
    jsxs('span', { className: 'fw-hrow-main', children: [
      jsx('span', { className: 'fw-hrow-what' + (whatClass ? ' ' + whatClass : ''), 'data-user-text': '1', children: what }, 'l'),
      open ? jsx('span', { className: 'fw-hrow-dot', 'data-testid': 'history-row-open', 'aria-label': 'Not reviewed' }, 'd') : null
    ] }, 'm'),
    jsx('span', { className: 'fw-hrow-at', children: time }, 't'),
    action ? jsx('button', { type: 'button', className: 'fw-hrow-act' + (action.className ? ' ' + action.className : ''), 'data-testid': action.testid, disabled: action.disabled, title: action.title, onClick: action.onClick, children: action.word }, 'b') : jsx('span', { className: 'fw-hrow-act is-none', 'aria-hidden': 'true' }, 'b')
  ] })
}

export const HISTORY_ROW_CSS = `
.fw-hist{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:0;min-width:0}
/* .fw-hist>li (workstation.js, the older list) is flex: the row names itself inside the list so its grid wins. */
.fw-hrow,.fw-hist>li.fw-hrow{display:grid;grid-template-columns:.875rem minmax(0,1fr) auto 5ch;align-items:center;column-gap:8px;min-height:var(--fw-ctl-h,1.75rem);padding:0 4px;border-radius:var(--fw-r1);color:var(--ui-text-primary,var(--fw-t1));font-size:var(--fw-fs,.75rem)}
.fw-hrow:hover,.fw-hrow:focus-within{background:var(--fw-hover)}
.fw-hrow-who{width:.875rem;height:.875rem;display:grid;place-items:center;overflow:visible}
.fw-hrow-who .fw-hmark{--fw-hmark-s:.875rem}
.fw-hrow-user{width:.875rem;height:.875rem;fill:none;stroke:var(--ui-text-secondary,var(--fw-t2));stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}
.fw-hrow-main{display:flex;align-items:center;gap:8px;min-width:0}
.fw-hrow-what{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fw-hrow-dot{flex:none;width:.375rem;height:.375rem;border-radius:var(--fw-r1);background:var(--ui-text-secondary,var(--fw-t2))}
.fw-hrow-at{grid-column:4;grid-row:1;justify-self:end;text-align:right;white-space:nowrap;color:var(--ui-text-secondary,var(--fw-t2));font-size:var(--fw-fs-meta,.6875rem);font-variant-numeric:tabular-nums}
.fw-hrow-act{grid-column:3;grid-row:1;height:var(--fw-ctl-h-sm,1.5rem);padding:0 6px;border:1px solid transparent;border-radius:var(--fw-r1);background:transparent;color:var(--ui-text-primary,var(--fw-t1));font:inherit;font-size:var(--fw-fs,.75rem);cursor:pointer;opacity:0}
.fw-hrow-act.is-none{width:0;padding:0;border:0}
.fw-hrow:hover .fw-hrow-act,.fw-hrow:focus-within .fw-hrow-act,.fw-hrow-act:focus-visible{opacity:1}
.fw-hrow-act:hover:not(:disabled){background:var(--fw-hover)}
.fw-hrow-act:focus-visible{outline:2px solid var(--dt-ring,var(--ui-accent));outline-offset:1px}
.fw-hrow-act:disabled{cursor:default}
`
