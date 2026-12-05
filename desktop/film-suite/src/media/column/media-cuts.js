// Lane w23-bins (CUT-180): every cut of the project as its own item in Media, like Resolve's Media Pool timelines and
// Premiere's sequences in the Project panel. A "Cuts" group heads the column whenever a project is
// open and videos are shown: one tile per cut in the document's order (the order of Cut's head selector), with its
// poster (the first picture of its V1), length, format and a nest mark when another cut holds it; the cut on Cut's
// screen is ringed. Double-click / Enter opens it in Cut; the menu has Open · Duplicate · Rename · Delete (Delete asks
// first and is off, with its reason, for the only cut and for a cut another cut holds). Dragging a tile onto a cut's
// timeline nests it there (application/x-fs-cut; Cut places it with the agent's own verbs). Every action is a
// timeline verb through /projects/timeline/apply: Hermes does the same with continuo_timeline_apply and reads the
// same facts with continuo_timeline_read detail "cuts".
import { useQuery } from "@hermes/plugin-sdk";
import { cn } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";
import { rest } from "../../shared/api/runtime.js";
import { usePluginEvent } from "../../shared/api/plugin-events.js";
// Lane w24-media (CUT-180 polish; the Media design study): a cut tile reads as a cut, not as a picture or a song: a
// stacked edge behind its poster (several clips), the timeline glyph in the corner (Resolve's timeline symbol), the
// open cut marked "Open" (the cut Cut's selector shows), its length in Cut's own notation ("24 s 00 f", never the m:ss
// of a sound), and the group's own "+" (New cut: the same add_timeline and name rule as Cut's New).
import { ID, modChord } from "../../shared/util/constants.js";
import { useEffect, useLayoutEffect, useRef, useState } from "../../shared/util/react.js";
import { musicProjectRef } from "../../project/context/project-state-keys.js";
import { applyTimelineOps } from "../../timeline/view/timeline-source.js";
import { requestPage } from "../../page/page-request.js";
import { durationText } from "../../timeline/view/timeline-model.js";
import { FILM_SUITE_MEDIA_POLL_MS } from "../../page/jobs/film-suite-path.js";
import { usePollInterval } from "../../shared/api/plugin-events.js";
import { FilmSuiteThumb } from "../feed/normalize-media-item.js";
import { MediaFileThumb } from "../files/media-file-of.js";

const CUT_DRAG = 'application/x-fs-cut'

function useProjectCuts(project, on) {
  const projectRef = musicProjectRef(project)
  const projectId = projectRef ? projectRef.project_id : ''
  // w24-media: Hermes writes the cut list from its own process (continuo_timeline_apply), whose timeline.changed never
  // reaches this page; the group re-reads on the column's media poll like the cut refs do.
  const every = usePollInterval(FILM_SUITE_MEDIA_POLL_MS, 60_000, { visible: on })
  const query = useQuery({
    queryKey: [ID, 'film-suite', 'media-cuts', projectId],
    queryFn: async () => {
      const out = await rest('/projects/timeline/read', { method: 'POST', body: { project_ref: projectRef, detail: 'cuts' }, timeoutMs: 30_000 })
      if (!out || out.error || !Array.isArray(out.cuts)) return { revision: 0, cuts: [] }
      return { revision: Number.isInteger(out.revision) ? out.revision : 0, cuts: out.cuts }
    },
    refetchInterval: every == null ? false : every,
    enabled: Boolean(rest && projectId && on)
  })
  usePluginEvent('timeline.changed', payload => { if (projectId && (!payload || !payload.project_id || payload.project_id === projectId)) void query.refetch() })
  return { ...(query.data || { revision: 0, cuts: [] }), refetch: () => query.refetch() }
}

/** w24-media: a cut's length as Cut writes a length (DESIGN "Time in text"): "24 s 00 f", "1 min 02 s 03 f"; a sound
 * tile's m:ss stays the sound's own. */
function lengthText(cut) {
  return durationText(cut.frames, cut.rate)
}
/** The name Cut's New gives a new cut (timeline-pro-ui.js nextName): "Cut N", the first free N from count + 1. */
function newCutName(cuts) {
  let n = cuts.length + 1
  while (cuts.some(c => c.name === `Cut ${n}`)) n += 1
  return `Cut ${n}`
}
const fpsText = rate => { const f = rate.num / rate.den; return Number.isInteger(f) ? String(f) : f.toFixed(3).replace(/0+$/, '') }
const formatText = cut => `${cut.width}×${cut.height} · ${fpsText(cut.rate)} fps`

function posterItem(cut) {
  const p = cut.poster
  if (!p || (p.kind !== 'take' && p.kind !== 'picture')) return null
  return { id: p.ref, kind: p.kind === 'take' ? 'video' : 'image', label: cut.name }
}

// A folder file (ref file:<sha256>) has no studio job: Media already knows its path from the cut's resolved
// sources (useCutRefs, the "In the cut" items); the tile shows the poster Media shows for that file.
function filePosterOf(cut, files) {
  const p = cut.poster
  if (!p || p.kind !== 'media' || !files) return null
  return files.get(p.ref) || null
}

// A popover (fixed, client coordinates) stays inside the Media column: moved left / up at its edges.
function useKeepInside(ref, at) {
  const [pos, setPos] = useState(at)
  useLayoutEffect(() => {
    const el = ref.current, col = el && el.closest('[data-testid="media-column"]')
    if (!el) return
    const box = col ? col.getBoundingClientRect() : { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }
    const r = el.getBoundingClientRect()
    setPos({ x: Math.max(box.left + 4, Math.min(at.x, box.right - r.width - 4)), y: Math.max(box.top + 4, Math.min(at.y, box.bottom - r.height - 4)) })
  }, [at.x, at.y])
  return pos
}

function CutMenu({ at, cut, cuts, onRun, onClose }) {
  const ref = useRef(null)
  const pos = useKeepInside(ref, at)
  useEffect(() => {
    const first = ref.current && ref.current.querySelector('[role="menuitem"]:not([aria-disabled="true"])')
    if (first) first.focus()
    const key = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose() } }
    const down = e => { if (ref.current && !ref.current.contains(e.target)) onClose() }
    document.addEventListener('keydown', key, true); document.addEventListener('pointerdown', down, true)
    return () => { document.removeEventListener('keydown', key, true); document.removeEventListener('pointerdown', down, true) }
  }, [])
  const holders = cut.nested_in.map(id => (cuts.find(c => c.id === id) || {}).name || id)
  const why = cuts.length === 1 ? 'The project keeps at least one cut' : holders.length ? `Inside ${holders.join(', ')}` : ''
  const row = (id, label, title, off = '') => jsx('button', { type: 'button', role: 'menuitem', className: cn('fmc-mi', id === 'delete' && 'is-danger'), 'data-testid': 'media-cut-menu-' + id,
    'aria-disabled': off ? 'true' : undefined, title: off || title, onClick: () => { if (off) return; onClose(); onRun(id) }, children: label }, id)
  return jsxs('div', { ref, className: 'fmc-menu', role: 'menu', 'aria-label': cut.name, 'data-testid': 'media-cut-menu', style: { left: pos.x, top: pos.y }, children: [
    row('open', 'Open', 'Open in Cut (double-click)'),
    row('duplicate', 'Duplicate', 'A copy of this cut, named “copy”'),
    row('rename', 'Rename', 'Rename this cut (F2)'),
    row('delete', 'Delete…', 'Delete this cut', why)
  ] })
}

function ConfirmDelete({ at, cut, onYes, onClose }) {
  const ref = useRef(null)
  const pos = useKeepInside(ref, at)
  useEffect(() => {
    const no = ref.current && ref.current.querySelector('[data-testid="media-cut-delete-no"]')
    if (no) no.focus()
    const key = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose() } }
    document.addEventListener('keydown', key, true)
    return () => document.removeEventListener('keydown', key, true)
  }, [])
  return jsxs('div', { ref, className: 'fmc-menu fmc-confirm', role: 'alertdialog', 'aria-label': `Delete ${cut.name}`, 'data-testid': 'media-cut-delete', style: { left: pos.x, top: pos.y }, children: [
    jsx('p', { className: 'fmc-confirm-t', children: `Delete ${cut.name}?` }, 't'),
    jsx('p', { className: 'fmc-confirm-m', children: `${lengthText(cut)} · ${cut.clips} clip${cut.clips === 1 ? '' : 's'} · Undo with ${modChord('Z')} in Cut` }, 'm'),
    jsxs('div', { className: 'fmc-confirm-b', children: [
      jsx('button', { type: 'button', className: 'fmc-btn fw-b', 'data-testid': 'media-cut-delete-no', onClick: onClose, children: 'Cancel' }, 'n'),
      jsx('button', { type: 'button', className: 'fmc-btn fw-b is-danger', 'data-testid': 'media-cut-delete-yes', onClick: () => { onClose(); onYes() }, children: 'Delete' }, 'y')
    ] }, 'b')
  ] })
}

function CutTile({ cut, cuts, ownerScope, files, selected, onSelect, onRun, renaming, onRename, onMenu, showNames }) {
  const poster = posterItem(cut)
  const filePoster = poster ? null : filePosterOf(cut, files)
  const nested = cut.nested_in.length > 0
  const title = `${cut.name}${cut.active ? ' · Open in Cut' : ''} · ${lengthText(cut)} · ${formatText(cut)}${nested ? ' · inside ' + cut.nested_in.map(id => (cuts.find(c => c.id === id) || {}).name || id).join(', ') : ''}`
  const onKeyDown = e => {
    if (renaming) return
    if (e.key === 'Enter') { e.preventDefault(); onRun('open', cut) }
    else if (e.key === 'F2') { e.preventDefault(); onRun('rename', cut) }
    else if (e.key === 'Delete') { e.preventDefault(); onMenu(cut, e.currentTarget, 'delete') }
    else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) { e.preventDefault(); onMenu(cut, e.currentTarget) }
  }
  return jsxs('li', { className: cn('fmc-cell fmc-cutcell', selected && 'is-selected', cut.active && 'is-current'), 'data-testid': 'media-cut', 'data-cut-id': cut.id, 'data-kind': 'cut',
    'data-active': cut.active ? 'true' : 'false', 'data-frames': String(cut.frames), 'data-format': formatText(cut), 'aria-current': cut.active ? 'true' : undefined, title, children: [
    jsxs('button', { type: 'button', className: 'fmc-tile fw-b', 'data-hermes-context-menu-trigger': '', 'aria-label': `${cut.name}, cut${cut.active ? ', open' : ''}, ${lengthText(cut)}, ${formatText(cut)}. Double-click opens it in Cut`, 'aria-pressed': selected,
      draggable: !renaming, onDragStart: e => { e.dataTransfer.effectAllowed = 'copy'; e.dataTransfer.setData(CUT_DRAG, JSON.stringify({ id: cut.id, name: cut.name })); e.dataTransfer.setData('text/plain', cut.name) },
      onClick: () => onSelect(cut.id), onDoubleClick: () => onRun('open', cut), onKeyDown,
      onContextMenu: e => { e.preventDefault(); onSelect(cut.id); onMenu(cut, { x: e.clientX, y: e.clientY }) }, children: [
        jsx('span', { className: 'fmc-cutpile', 'data-testid': 'media-cut-pile', children: jsxs('span', { className: 'fmc-frame', 'data-testid': 'media-cut-frame', children: [
          poster ? jsx(FilmSuiteThumb, { ownerScope, item: poster, className: 'fmc-img' }, 'p')
            : filePoster ? jsx(MediaFileThumb, { file: filePoster }, 'p') : jsx('span', { className: 'fsp-thumb-empty' }, 'p'),
          cut.active ? jsx('span', { className: 'fmc-badge is-open', 'data-testid': 'media-cut-open', title: 'The cut on Cut\u2019s screen', children: 'Open' }, 'o') : null,
          // One kind glyph, top-right: the timeline mark, or the nest mark when another cut holds this one.
          nested ? jsx('span', { className: 'fmc-badge is-kind is-nest', role: 'img', 'aria-label': 'Nested cut', 'data-testid': 'media-cut-nested', title: 'Cut (timeline) inside another cut', children: jsx('svg', { className: 'fmc-ic', viewBox: '0 0 24 24', 'aria-hidden': 'true', dangerouslySetInnerHTML: { __html: '<rect x="4" y="4" width="16" height="16" rx="1"/><rect x="8" y="8" width="8" height="8" rx="1"/>' } }) }, 'k')
            : jsx('span', { className: 'fmc-badge is-kind', role: 'img', 'aria-label': 'Cut', title: 'Cut (timeline)', 'data-testid': 'media-cut-kind', children: jsx('svg', { className: 'fmc-ic', viewBox: '0 0 24 24', 'aria-hidden': 'true', dangerouslySetInnerHTML: { __html: '<rect x="3.5" y="6" width="17" height="12" rx="1"/><path d="M3.5 10h17M8 6v4M13 6v4"/>' } }) }, 'k'),
          jsx('span', { className: cn('fmc-badge is-dur', lengthText(cut).length > 9 && 'is-long'), 'data-testid': 'media-cut-length', children: lengthText(cut) }, 'd')
        ] }) }, 'f'),
        renaming ? null : showNames ? jsxs('span', { className: 'fmc-cap', children: [
          jsx('span', { className: 'fmc-name', 'data-user-text': '1', 'data-testid': 'media-cut-name', children: cut.name }, 'n'),
        ] }, 'c') : null,
        renaming ? null : jsx('span', { className: 'fmc-fmt', 'data-testid': 'media-cut-format', children: formatText(cut) }, 'fm')
      ] }, 'b'),
    renaming ? jsx(RenameField, { cut, onRename }, 'r') : null
  ] })
}

function RenameField({ cut, onRename }) {
  const ref = useRef(null)
  const [value, setValue] = useState(cut.name)
  useEffect(() => { if (ref.current) { ref.current.focus(); ref.current.select() } }, [])
  const done = commit => onRename(commit ? value.trim().slice(0, 120) : null)
  return jsx('input', { ref, className: 'fmc-input fmc-rename', 'aria-label': `Rename ${cut.name}`, 'data-testid': 'media-cut-rename', value, maxLength: 120,
    onChange: e => setValue(e.target.value), onBlur: () => done(true),
    onKeyDown: e => { if (e.key === 'Enter') { e.preventDefault(); done(true) } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false) } } })
}

/** The Cuts group of the Media column (null without a project or when videos are hidden). */
function CutsGroup({ project, ownerScope, on, query = '', showNames = true, files = null, onNote }) {
  const data = useProjectCuts(project, on)
  const [selected, setSelected] = useState('')
  const [menu, setMenu] = useState(null)
  const [confirm, setConfirm] = useState(null)
  const [renaming, setRenaming] = useState('')
  if (!on || !data.cuts.length) return null
  const terms = String(query || '').toLowerCase().split(/\s+/).filter(Boolean)
  const shown = data.cuts.filter(c => !terms.length || terms.every(t => c.name.toLowerCase().includes(t)))
  if (!shown.length) return null
  const apply = async (ops, label, after) => {
    try {
      // The revision as it is now: Cut and Hermes write the same document between two reads of this group.
      const fresh = await data.refetch()
      const revision = fresh && fresh.data ? fresh.data.revision : data.revision
      await applyTimelineOps(project, { expectedRevision: revision, ops, label })
      onNote('')
      await data.refetch()
      if (after) after()
    } catch (error) { onNote(String((error && error.message) || error)) ; void data.refetch() }
  }
  const unique = base => { let n = '', i = 1; const names = new Set(data.cuts.map(c => c.name)); n = `${base} copy`; while (names.has(n)) { i += 1; n = `${base} copy ${i}` } return n }
  const run = (what, cut) => {
    if (what === 'open') { void apply([{ op: 'set_active', id: cut.id }], `Show ${cut.name}`.slice(0, 120), () => requestPage('timeline')); return }
    if (what === 'duplicate') { void apply([{ op: 'duplicate_timeline', source: cut.id, name: unique(cut.name), activate: false }], `Duplicate ${cut.name}`.slice(0, 120)); return }
    if (what === 'rename') { setRenaming(cut.id); return }
    if (what === 'delete') void apply([{ op: 'delete_timeline', id: cut.id }], `Delete ${cut.name}`.slice(0, 120))
  }
  const openMenu = (cut, where, only) => {
    const at = where && typeof where.getBoundingClientRect === 'function' ? (r => ({ x: r.left + 12, y: r.top + 12 }))(where.getBoundingClientRect()) : where
    if (only === 'delete') { if (data.cuts.length > 1 && !cut.nested_in.length) setConfirm({ cut, at }); return }
    setMenu({ cut, at })
  }
  return jsxs('section', { className: 'fmc-day fmc-cuts', 'data-testid': 'media-cuts', 'data-revision': String(data.revision), children: [
    jsxs('div', { className: 'fmc-cutsh', children: [
      jsx('h3', { className: 'fmc-dayh', children: 'Cuts' }, 'h'),
      // w24-media: the group's own New (Premiere's New Item > Sequence beside the items): Cut's New, same op and name.
      jsx('button', { type: 'button', className: 'fmc-ib fw-b', 'data-testid': 'media-cut-new', 'aria-label': 'New cut', title: 'New cut',
        onClick: () => { const name = newCutName(data.cuts); const active = data.cuts.find(c => c.active) || data.cuts[0]; void apply([{ op: 'add_timeline', name, rate: { num: active.rate.num, den: active.rate.den } }], `New cut ${name}`, () => requestPage('timeline')) },
        children: jsx('svg', { className: 'fmc-ic', viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false', dangerouslySetInnerHTML: { __html: '<path d="M12 5v14M5 12h14"/>' } }) }, 'n')
    ] }, 'h'),
    jsx('ul', { className: 'fmc-grid', children: shown.map(cut => jsx(CutTile, { cut, cuts: data.cuts, ownerScope, files, selected: selected === cut.id, onSelect: setSelected, onRun: run, onMenu: openMenu, showNames,
      renaming: renaming === cut.id, onRename: name => { setRenaming(''); if (name && name !== cut.name) void apply([{ op: 'rename_timeline', timeline: cut.id, name }], `Rename cut to ${name}`.slice(0, 120)) } }, cut.id)) }, 'g'),
    menu ? jsx(CutMenu, { at: menu.at, cut: menu.cut, cuts: data.cuts, onClose: () => setMenu(null), onRun: what => (what === 'delete' ? setConfirm({ cut: menu.cut, at: menu.at }) : run(what, menu.cut)) }, 'm') : null,
    confirm ? jsx(ConfirmDelete, { at: confirm.at, cut: confirm.cut, onClose: () => setConfirm(null), onYes: () => run('delete', confirm.cut) }, 'c') : null
  ] })
}

const MEDIA_CUTS_CSS = `
.fmc-cutsh{display:flex;align-items:center;justify-content:space-between;gap:8px}
.fmc-cutsh > .fmc-dayh{flex:1 1 auto;min-width:0}
/* The stack: two cards peek above the poster (Photos / Lightroom stacks); the poster keeps the grid's full width. */
.fmc-cutpile{position:relative;display:block;padding-top:6px;container-type:inline-size}
.fmc-cutpile::before,.fmc-cutpile::after{content:"";position:absolute;bottom:calc(100% - 12px);background:var(--fw-s2);box-shadow:inset 0 0 0 1px var(--fw-line-strong);pointer-events:none}
.fmc-cutpile::before{top:0;left:8px;right:8px}
.fmc-cutpile::after{top:3px;left:4px;right:4px}
.fmc-cutpile > .fmc-frame{z-index:1}
.fmc-badge.is-open{left:3px;right:auto;top:3px} /* fix-141: the Audio open-sound badge (media-column.js, w36-audio) sits right; a cut keeps Open at the left */
.fmc-badge.is-kind{right:3px;top:3px;padding:0 3px}
/* A length that does not fit beside nothing on a small poster stays in the tooltip and the label (never clipped). */
@container (max-width: 104px){.fmc-cutpile .fmc-badge.is-dur.is-long{display:none}}
@container (max-width: 64px){.fmc-cutpile .fmc-badge.is-dur{display:none}}
.fmc-fmt{display:block;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:var(--fw-fs-meta);color:var(--ui-text-secondary);font-variant-numeric:tabular-nums}
.fmc-rename{margin-top:3px}
.fmc-mi.is-danger{color:color-mix(in srgb,var(--fw-err) 70%,var(--ui-text-primary))}
.fmc-mi[aria-disabled=true]{opacity:.55;cursor:not-allowed}
.fmc-confirm{gap:6px;padding:10px;max-width:240px}
.fmc-confirm-t{margin:0;color:var(--ui-text-primary);font-weight:600;font-size:var(--fw-fs)}
.fmc-confirm-m{margin:0;color:var(--ui-text-secondary);font-size:var(--fw-fs)}
.fmc-confirm-b{display:flex;justify-content:flex-end;gap:6px}
.fmc-btn.is-danger{border-color:transparent;background:color-mix(in srgb,var(--fw-err) 22%,transparent);color:var(--ui-text-primary)}
`

export { CUT_DRAG, CutsGroup, MEDIA_CUTS_CSS, lengthText as cutLengthText, useProjectCuts }
