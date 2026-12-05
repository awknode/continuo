// Media library facets (R-09): three independent filters that combine,
// Type (Pictures / Videos) x Mark (Kept / Rated ≥ n / Rejected) x State
// (Done / Running / Failed), plus a search over prompt, name and tags. "All"
// clears every facet. Rejected results are hidden unless Rejected is chosen.
// The same view goes to POST /media/feed (kind/mark/min_rating/query/sort), so
// the agent reads the grid the artist sees; this file also applies it locally
// (an older backend answers unfiltered, and job tiles never come from the feed).
import { storageGet, storageSet } from "../../shared/api/storage.js";
import { jsx, jsxs } from "react/jsx-runtime";

const MEDIA_VIEW_KEY = 'filmSuite.media.view'
const MEDIA_VIEW_DEFAULT = { type: '', mark: '', minRating: 3, state: '', query: '', sort: 'newest' }
const MEDIA_SORT_OPTIONS = [
  { id: 'newest', label: 'Newest' },
  { id: 'oldest', label: 'Oldest' },
  { id: 'rating', label: 'Rating' },
  { id: 'kept', label: 'Kept first' },
  // w24-media (Premiere Icon View "Metadata Sort: Name"): shot-01.mp4 beside shot-01.png, 01..10 in number order.
  { id: 'name', label: 'Name' }
]
const FACETS = [
  { group: 'type', chips: [{ id: 'image', label: 'Pictures', title: 'Only pictures' }, { id: 'video', label: 'Videos', title: 'Only videos' }, { id: 'audio', label: 'Sound', title: 'Only sound' }] },
  { group: 'mark', chips: [{ id: 'kept', label: 'Kept ★', title: 'Only kept results (K)' }, { id: 'rated', label: 'Rated', title: 'Only results rated at least this many stars (keys 1–5)' }, { id: 'rejected', label: 'Rejected', title: 'Only rejected results; they are hidden everywhere else (X)' }] },
  { group: 'state', chips: [{ id: 'done', label: 'Done', title: 'Only finished results' }, { id: 'progress', label: 'Running', title: 'Only waiting and running work' }, { id: 'failed', label: 'Failed', title: 'Only failed work' }] }
]

function readMediaView() {
  const saved = storageGet(MEDIA_VIEW_KEY, null)
  const view = { ...MEDIA_VIEW_DEFAULT }
  if (saved && typeof saved === 'object') {
    if (['', 'image', 'video', 'audio'].includes(saved.type)) view.type = saved.type
    if (['', 'kept', 'rated', 'rejected'].includes(saved.mark)) view.mark = saved.mark
    if (Number.isInteger(saved.minRating) && saved.minRating >= 1 && saved.minRating <= 5) view.minRating = saved.minRating
    if (['', 'done', 'progress', 'failed'].includes(saved.state)) view.state = saved.state
    if (typeof saved.query === 'string') view.query = saved.query.slice(0, 200)
  } else {
    // The one-chip filter before the facets: carry its choice over once.
    const old = storageGet('filmSuite.media.filter', 'all')
    if (old === 'image' || old === 'video') view.type = old
    else if (old === 'kept') view.mark = 'kept'
    else if (old === 'progress' || old === 'failed') view.state = old
  }
  const sort = storageGet('filmSuite.media.sort', 'newest')
  if (MEDIA_SORT_OPTIONS.some(s => s.id === sort)) view.sort = sort
  return view
}
function storeMediaView(view) {
  storageSet(MEDIA_VIEW_KEY, { type: view.type, mark: view.mark, minRating: view.minRating, state: view.state, query: view.query })
  storageSet('filmSuite.media.sort', view.sort)
}
const isFiltered = view => Boolean(view.type || view.mark || view.state || view.query.trim())

// The request fields /media/feed takes for this view.
const feedView = view => ({ kind: view.type || 'all', mark: view.mark || 'any', minRating: view.minRating, query: view.query, sort: view.sort })

const words = text => String(text || '').toLowerCase().split(/\s+/).filter(Boolean)
function itemMatches(item, view, skip = '') {
  if (skip !== 'state' && (view.state === 'progress' || view.state === 'failed')) return false
  if (skip !== 'type' && view.type && item.kind !== view.type) return false
  const mark = skip === 'mark' ? '' : view.mark
  if (mark === 'rejected') { if (!item.rejected) return false } else if (item.rejected) return false
  if (mark === 'kept' && !item.kept) return false
  if (mark === 'rated' && !(item.rating >= view.minRating)) return false
  const terms = words(view.query)
  if (terms.length) {
    const hay = [item.prompt, item.label, item.keptName, ...(item.tags || [])].join(' ').toLowerCase()
    if (!terms.every(term => hay.includes(term))) return false
  }
  return true
}
function jobMatches(entry, view, skip = '') {
  if (skip !== 'mark' && view.mark) return false
  if (skip !== 'state' && view.state === 'done') return false
  if (skip !== 'state' && view.state === 'progress' && !entry.active) return false
  if (skip !== 'state' && view.state === 'failed' && (entry.active || entry.job.resentBy)) return false
  if (skip !== 'type' && view.type && (view.type === 'audio' || (view.type === 'image') !== (entry.job.module === 'image'))) return false
  const terms = words(view.query)
  return !terms.length || terms.every(term => String(entry.job.label || '').toLowerCase().includes(term))
}
// w24-media: the name a tile shows (kept name, else its label), compared as people read numbers (2 before 10).
const NAME_ORDER = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })
const itemName = item => String((item && (item.keptName || item.label)) || '')
// The feed arrives newest first (the backend's order, its rule for unknown
// times); the other sorts are stable re-orders of it.
function sortItems(items, sort) {
  const list = [...items]
  if (sort === 'oldest') { const timed = list.filter(item => item.finishedAt || item.keptAt); return [...timed.reverse(), ...list.filter(item => !(item.finishedAt || item.keptAt))] }
  if (sort === 'rating') return list.sort((x, y) => (y.rating || 0) - (x.rating || 0))
  if (sort === 'kept') return list.sort((x, y) => Number(Boolean(y.kept)) - Number(Boolean(x.kept)))
  if (sort === 'name') return list.sort((x, y) => NAME_ORDER.compare(itemName(x), itemName(y)))
  return list
}

// How many tiles a chip would show if it were chosen, the other facets as set.
// With a library backend the results part comes from its counts (it sees every
// result, not only the loaded pages); job tiles are always counted here.
function chipCount(group, id, view, items, jobTiles, server = null) {
  const next = { ...view, [group]: id }
  const jobs = jobTiles.filter(entry => jobMatches(entry, next)).length
  if (!server) return items.filter(item => itemMatches(item, next)).length + jobs
  if (next.state === 'progress' || next.state === 'failed') return jobs
  if (group === 'type') return (server.counts[id] || 0) + jobs
  if (group === 'mark') return (server.counts['mark_' + id] || 0) + jobs
  return server.total + jobs
}

// Inline, so a host rule for bare inputs (often 11 px) never shrinks the field below 13 px.
const FIELD_TEXT = { fontSize: 'var(--fw-fs,.75rem)', height: 26, borderRadius: 4 }
const MEDIA_FACET_CSS = `
.fsp-m-facets{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;min-width:0;flex:1 1 auto;overflow-x:auto;scrollbar-width:none}
.fsp-media.is-wide .fsp-m-filters{align-items:flex-start}
.fsp-media.is-wide .fsp-m-filters > .fsp-m-sort{margin-top:0}
.fsp-m-facets::-webkit-scrollbar{display:none}
.fsp-m-fgroup{display:inline-flex;align-items:center;gap:4px;flex:0 0 auto}
.fsp-m-fgroup + .fsp-m-fgroup{padding-left:10px;border-left:1px solid var(--fw-line)}
.fsp-m-facets .fsp-m-chip{border-radius:4px}
/* w12-look2 (decision 3): the single-select Type filter (All / Pictures / Videos / Sound) on the neutral track, so look A is visible. */
.fsp-m-fgroup[aria-label=Type]{display:inline-flex;gap:2px;padding:2px;border-radius:var(--fw-r-track,5px);background:var(--fw-track)}
.fsp-m-facets .fsp-m-fgroup[aria-label=Type] .fsp-m-chip{border-color:transparent;border-radius:var(--fw-r1,3px)}
.fsp-m-minr{height:26px;border:1px solid var(--fw-line-strong);border-radius:4px;background:var(--fw-track);color:var(--ui-text-primary);font:inherit;font-size:var(--fw-fs,.75rem);padding:0 2px}
.fsp-m-search{flex:1 1 160px;max-width:260px;min-width:120px;height:26px;border:1px solid var(--fw-line-strong);border-radius:4px;background:var(--fw-track);color:var(--ui-text-primary);font:inherit;font-size:var(--fw-fs,.75rem);padding:0 8px}
.fsp-m-search::placeholder{color:var(--fsp-m-fg2)}
.fsp-m-search:focus-visible,.fsp-m-minr:focus-visible{outline:2px solid var(--ui-accent);outline-offset:1px}
.fsp-media.is-narrow .fsp-m-facets{flex:1 1 100%;gap:6px 8px}
.fsp-media.is-narrow .fsp-m-fgroup + .fsp-m-fgroup{padding-left:0;border-left:0}
.fsp-media.is-narrow .fsp-m-search{flex:1 1 140px;height:26px}
.fsp-media.is-narrow .fsp-m-minr{height:24px}
`

function MediaFacets({ view, setView, items, jobTiles, showVideo, showJobs, narrow, server = null, showSound = false }) {
  const set = patch => setView({ ...view, ...patch })
  const chip = (group, c) => {
    const on = view[group] === c.id
    return jsxs('button', {
      type: 'button', className: 'fsp-m-chip', 'aria-pressed': on, 'data-filter': c.id, 'data-facet': group, 'data-testid': 'media-filter', title: c.title,
      onClick: () => set({ [group]: on ? '' : c.id }),
      children: [c.label, ' ', jsx('b', { children: chipCount(group, c.id, view, items, jobTiles, server) }, 'n')]
    }, c.id)
  }
  const cleared = { ...view, type: '', mark: '', state: '' }
  const allJobs = jobTiles.filter(entry => jobMatches(entry, cleared)).length
  const all = (server ? server.counts.everything || 0 : items.filter(item => itemMatches(item, cleared)).length) + allJobs
  const groups = FACETS.map(f => ({ ...f, chips: f.chips.filter(c => (c.id !== 'video' || showVideo) && (c.id !== 'audio' || showSound || view.type === 'audio') && ((c.id !== 'progress' && c.id !== 'failed') || showJobs || view.state === c.id)) }))
  return jsxs('div', { className: 'fsp-m-chips fsp-m-facets', role: 'group', 'aria-label': 'Filter', 'data-testid': 'media-chips', children: [
    jsxs('button', { type: 'button', className: 'fsp-m-chip', 'aria-pressed': !isFiltered(view), 'data-filter': 'all', 'data-testid': 'media-filter', title: 'Show everything: clear type, mark, state and search', onClick: () => setView({ ...MEDIA_VIEW_DEFAULT, minRating: view.minRating, sort: view.sort }), children: ['All', ' ', jsx('b', { children: all }, 'n')] }, 'all'),
    ...groups.map(g => jsxs('span', { className: 'fsp-m-fgroup', role: 'group', 'aria-label': g.group === 'type' ? 'Type' : g.group === 'mark' ? 'Mark' : 'State', 'data-group': g.group, 'data-testid': 'media-facet-' + g.group, children: [
      ...g.chips.map(c => chip(g.group, c)),
      g.group === 'mark' && view.mark === 'rated'
        ? jsx('select', { className: 'fsp-m-minr', style: FIELD_TEXT, 'aria-label': 'At least', 'data-testid': 'media-min-rating', title: 'At least this many stars (double-click resets to 3)', value: view.minRating, onDoubleClick: () => set({ minRating: 3 }), onChange: event => set({ minRating: Number(event.target.value) }),
            children: [1, 2, 3, 4, 5].map(n => jsx('option', { value: n, children: `≥ ${n} ★` }, n)) }, 'minr')
        : null
    ] }, g.group)),
    jsx('input', { type: 'search', className: 'fsp-m-search', style: FIELD_TEXT, 'data-testid': 'media-search', 'aria-label': 'Search prompts, names and tags', placeholder: narrow ? 'Search' : 'Search prompt, name, tag', title: 'Search prompts, names and tags (Esc clears)', value: view.query, maxLength: 200,
      onChange: event => set({ query: event.target.value }), onKeyDown: event => { if (event.key === 'Escape' && view.query) { event.stopPropagation(); set({ query: '' }) } } }, 'q')
  ] })
}

export { MEDIA_FACET_CSS, MEDIA_SORT_OPTIONS, MEDIA_VIEW_DEFAULT, MEDIA_VIEW_KEY, MediaFacets, feedView, isFiltered, itemMatches, jobMatches, readMediaView, sortItems, storeMediaView };
