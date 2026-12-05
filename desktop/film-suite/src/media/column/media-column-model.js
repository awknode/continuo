// The Media column (G1, board E3-spalte, approval of stage 3): one model for the column on
// Image, Video, Cut and Audio. It reads the SAME data as the Media screen (the shared feed of
// the page, the marks store, the large-view and keep hooks) and filters it for the page:
// - bin: all | kept | cut | uncut (cut/uncut read /projects/timeline/refs of the project)
// - types: the kinds shown; they follow the page (Image pictures, Video clips + pictures,
//   Audio sounds, Cut everything) and are remembered per page
// - query, sort, a minimum rating (the filter), and the View menu (tile size, group takes,
//   names, rejected). Rejected results stay hidden unless "Show rejected" is on.
// Every click handler here is also the agent's handler (continuo_suite_action media_*).
import { FILM_SUITE_MEDIA_POLL_MS, filmstripTakeGroups } from "../../page/jobs/film-suite-path.js";
import { rest } from "../../shared/api/runtime.js";
import { storageGet, storageSet } from "../../shared/api/storage.js";
import { usePluginEvent, usePollInterval } from "../../shared/api/plugin-events.js";
import { ID } from "../../shared/util/constants.js";
import { useMemo, useRef, useState } from "../../shared/util/react.js";
import { useMediaMarks, withMarks } from "../feed/media-marks.js";
import { MEDIA_SORT_OPTIONS, sortItems } from "../view/media-facets.js";
import { MEDIA_IMAGE_JOB_RE, normalizeMediaItem } from "../feed/normalize-media-item.js";
import { cutSourceOf } from "../../timeline/ops/timeline-take-ids.js";
import { $cutSourceRequest } from "../../timeline/view/timeline-source-request.js";
import { $cutColumn, $cutColumnRequest } from "../../timeline/view/timeline-panes.js";
import { $planPickRequest } from "../../planning/elements-ui.js";
import { useQuery, useValue } from "@hermes/plugin-sdk";
import { $shootMediaFolders } from "../../shared/api/state.js";
import { $audioOpenSong } from "../../audio/audio-mode.js";
import { shootMediaApi } from "../../shoot/workbench.js";
import { useEffect } from "../../shared/util/react.js";
import { dayLabel } from "./day-label.js";
import { IMPORT_TARGET_ID, mediaCounts } from "./media-counts.js";
import { stillsOfClips, stillsUnderClips } from "./media-stills.js";
import { rememberLibraryItems } from "../feed/media-library.js";
import { openFileInCut } from "../../timeline/view/timeline-source-request.js";
import { openSoundInAudio, openTakeInAudio, takeSoundPath } from "../../music/view/audio-open-request.js";
import { requestPage } from "../../page/page-request.js";
import { importPicture, isImportPath, openImported } from "../../image/import/import-api.js";

const MEDIA_COLUMN_PAGES = ['image', 'shoot', 'music', 'timeline', 'script'] // lane w20-plan: Script (planning board round 2 panels 2/10: drag onto a shot card, pick for a version)
// The column (256 px) docks while the page beside it keeps >= 900 px; below, it is a drawer.
const MEDIA_COLUMN_DOCK_PX = 1156
const MEDIA_TYPES = ['image', 'video', 'audio']
const PAGE_TYPES = { image: ['image'], shoot: ['video', 'image'], music: ['audio'], timeline: ['image', 'video', 'audio'], script: ['image'] }
// The bins (board E3-A): the column's dropdown and the library's left list are the same list.
// imported = pictures made by Import / a drop (target filmsuite-import-v1); running / failed = work in flight.
const MEDIA_BINS = ['all', 'kept', 'cut', 'uncut', 'imported', 'running', 'failed', 'rejected']
const BIN_LABEL = { all: 'All media', kept: 'Kept', cut: 'In the cut', uncut: 'Not in the cut', imported: 'Imported', running: 'Running', failed: 'Failed', rejected: 'Rejected' }
const JOB_BINS = ['running', 'failed']
// The library over Script or Deliver (no column there) keeps its own type choice under this key.
const OTHER_PAGE = 'other'
const TILE_SIZES = ['s', 'm', 'l']
const VISIBLE_KEY = 'filmSuite.mediaColumn.visible'
const VIEW_KEY = 'filmSuite.mediaColumn.view'
const VIEW_DEFAULT = { bin: 'all', query: '', sort: 'newest', minRating: 0, tile: 'm', groupTakes: true, showNames: true, showRejected: false }

function readView() {
  const saved = storageGet(VIEW_KEY, null)
  const v = { ...VIEW_DEFAULT, types: {} }
  if (!saved || typeof saved !== 'object') return v
  if (MEDIA_BINS.includes(saved.bin)) v.bin = saved.bin
  if (typeof saved.query === 'string') v.query = saved.query.slice(0, 200)
  if (MEDIA_SORT_OPTIONS.some(s => s.id === saved.sort)) v.sort = saved.sort
  if (Number.isInteger(saved.minRating) && saved.minRating >= 0 && saved.minRating <= 5) v.minRating = saved.minRating
  if (TILE_SIZES.includes(saved.tile)) v.tile = saved.tile
  for (const k of ['groupTakes', 'showNames', 'showRejected']) if (typeof saved[k] === 'boolean') v[k] = saved[k]
  if (saved.types && typeof saved.types === 'object') {
    for (const page of [...MEDIA_COLUMN_PAGES, OTHER_PAGE]) {
      const t = saved.types[page]
      if (Array.isArray(t) && t.length && t.every(x => MEDIA_TYPES.includes(x))) v.types[page] = MEDIA_TYPES.filter(x => t.includes(x))
    }
  }
  return v
}


// The refs the project's cut uses (scissors badge, cut/uncut bins). No project: none.
// Lane w14-cut item 2 (CUT-086; Resolve Media Pool / Premiere Project panel list what the project uses): the read
// resolves the refs, so a folder file the cut uses (file:<sha256>) is known by its path (the resolver's stream URL)
// and a source the column does not list yet becomes an item of its own: the column on Cut counts what the cut uses.
const CUT_STREAM = 'hermes-media://stream/'
const cutPathOf = fact => {
  const url = fact && typeof fact.stream_url === 'string' ? fact.stream_url : ''
  if (!url.startsWith(CUT_STREAM)) return ''
  try { return decodeURIComponent(url.slice(CUT_STREAM.length)) } catch { return '' }
}
// A source of the cut as a column item: a take (video) or picture by its id, a folder file by its path.
function cutItemOf(fact) {
  if (!fact || typeof fact.ref !== 'string' || fact.status !== 'online') return null
  const label = fact.footage && typeof fact.footage.name === 'string' && fact.footage.name ? fact.footage.name : ''
  const base = { prompt: '', settings: {}, finishedAt: null, kept: false, keptName: '', keptAt: null, rating: 0, rejected: false, tags: [], targetId: '', cutSource: true }
  if (fact.kind === 'take') return { ...base, id: fact.ref, kind: 'video', module: 'shoot', label: 'Take' }
  if (fact.kind === 'picture') return { ...base, id: fact.ref, kind: 'image', module: 'image', label: 'Picture' }
  const path = cutPathOf(fact) || (fact.kind === 'media' && typeof fact.path === 'string' ? fact.path : '')
  if (fact.kind !== 'media' || !path) return null
  const kind = fact.audio ? 'audio' : fact.media_info && fact.media_info.frames ? 'video' : 'image'
  return { ...base, id: path, path, source: 'file', ref: '', itemId: '', takeId: '', kind, label: label || path.split(/[\\/]/).pop() }
}
function useCutRefs(project, visible) {
  const projectId = project && project.project_id ? project.project_id : ''
  const every = usePollInterval(FILM_SUITE_MEDIA_POLL_MS, 60_000, { visible })
  const query = useQuery({
    queryKey: [ID, 'film-suite', 'media-column-refs', projectId],
    queryFn: async () => {
      const out = await rest('/projects/timeline/refs', { method: 'POST', body: { project_ref: { project_id: projectId }, resolve: true }, timeoutMs: 30_000 })
      const refs = out && Array.isArray(out.refs) ? out.refs.map(r => r && r.ref).filter(ref => typeof ref === 'string') : []
      const sources = out && Array.isArray(out.sources) ? out.sources.filter(f => f && refs.includes(f.ref)) : []
      // Lane w23-bins: ref -> the folder file's column item (a cut's poster in the Cuts group).
      const files = sources.map(f => [f.ref, cutItemOf(f)]).filter(([, item]) => item && item.source === 'file')
      return { refs, items: sources.map(cutItemOf).filter(Boolean), files }
    },
    refetchInterval: every == null ? false : every,
    enabled: Boolean(rest && projectId)
  })
  usePluginEvent('timeline.changed', payload => { if (projectId && (!payload || !payload.project_id || payload.project_id === projectId)) void query.refetch() })
  return useMemo(() => {
    const data = projectId && query.data ? query.data : { refs: [], items: [] }
    // Every id a column item of the cut has: the refs, and the paths of the folder files the cut uses.
    const set = new Set([...data.refs, ...data.items.map(item => item.id)])
    set.items = data.items
    set.files = new Map(data.files || [])
    return set
  }, [projectId, query.data])
}

const inImage = item => Boolean(item && item.kind === 'image' && MEDIA_IMAGE_JOB_RE.test(item.id))
const jobKind = job => (job.module === 'image' ? 'image' : job.module === 'shoot' ? 'video' : job.module === 'voice' ? 'audio' : '')

// Rejected results, read only while "Show rejected" is on: the page's feed hides them (the backend's
// default), so the column asks the same route for mark=rejected.
function useRejected(ownerScope, on, revision) {
  const query = useQuery({
    queryKey: [ID, 'film-suite', 'media-column-rejected', ownerScope, revision],
    queryFn: async () => {
      const out = await rest('/media/feed', { method: 'POST', body: { schema: 'studio.media-feed/1', owner_scope: ownerScope, mark: 'rejected', limit: 500 }, timeoutMs: 30_000 })
      return out && Array.isArray(out.items) ? out.items.map(normalizeMediaItem).filter(Boolean) : []
    },
    enabled: Boolean(rest && ownerScope && on)
  })
  return on && query.data ? query.data : []
}

// Exact bin counts (lane w5-backend item 4): the feed answers bin_counts over the scope's whole window,
// whatever page of it the column holds. One counts-only read (limit 1), again when a result, a mark or a
// job changes. Cut / Not in the cut stay local (they read the project's cut refs).
const SERVER_BINS = ['all', 'kept', 'imported', 'rejected', 'running', 'failed']
function useServerBinCounts(ownerScope, revision) {
  const query = useQuery({
    queryKey: [ID, 'film-suite', 'media-column-bin-counts', ownerScope, revision],
    queryFn: async () => {
      const out = await rest('/media/feed', { method: 'POST', body: { schema: 'studio.media-feed/1', owner_scope: ownerScope, limit: 1 }, timeoutMs: 30_000 })
      const counts = out && out.bin_counts && typeof out.bin_counts === 'object' ? out.bin_counts : null
      return counts && SERVER_BINS.every(b => Number.isInteger(counts[b]) && counts[b] >= 0) ? counts : null
    },
    enabled: Boolean(rest && ownerScope)
  })
  const refetch = query.refetch
  usePluginEvent('media.changed', () => { void refetch() })
  usePluginEvent('jobs.changed', () => { void refetch() })
  return query.data || null
}

// W10A-9 (owner decision, board E15 "no second collection", E3-spalte): on Audio the column is the ONE sound
// collection: the sound files of the approved folders (the library's own folder listing, /media/list through the
// Shoot workbench) plus the sound results. A file is an item with source 'file' and its path as id.
// Lane p5d-med item 2 (MED-040, maintainer review): on every column page of an open project the column lists the folder
// files with the results (one source with the library's "Your folders"): pictures, clips and sounds, each an item
// with source 'file' and its path as id (the library's file id), the file's modified time as its day.
const FILE_KINDS = ['image', 'video', 'audio']
// Lane p11-med item 1 (MED-053): the item keeps its path as the internal id; what the page publishes and Hermes selects
// by is the listing's path-free ref (folder:<32 hex>); a listing without one publishes no selection, never the path.
const FOLDER_REF_RE = /^folder:[0-9a-f]{32}$/
const TAKE_ID_RE = /^studio:(?:[0-9a-f]{32}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/
// The id a tile's marks live under: a take file's take id, any other item's own id.
const markIdOf = item => item && item.source === 'file' && item.takeId ? item.takeId : item ? item.id : null
// owner scope + ref -> the import of that folder picture (one import per file while the page runs).
const FOLDER_IMPORTS = new Map()
const fileItem = asset => ({ ...asset, id: asset.path, kind: asset.kind, source: 'file', path: asset.path, itemId: typeof asset.item_id === 'string' ? asset.item_id : '',
  ref: typeof asset.ref === 'string' && FOLDER_REF_RE.test(asset.ref) ? asset.ref : '',
  // Lane p13-med (VID-100): a folder clip that IS a take (its recipe names the studio id, /media/list take_id) keeps and
  // shows the take's own Media mark, the Take tab's mark.
  takeId: asset.kind === 'video' && typeof asset.take_id === 'string' && TAKE_ID_RE.test(asset.take_id) ? asset.take_id : '',
  label: asset.name || asset.path.split(/[\\/]/).pop(), prompt: '', settings: { duration_seconds: Number(asset.duration) || 0 }, finishedAt: Number(asset.modified) > 0 ? Number(asset.modified) * 1000 : null,
  kept: false, keptName: '', keptAt: null, rating: 0, rejected: false, tags: [] })
// The id Hermes reads and selects by: a folder file's ref, any other item's own id.
const publicId = item => !item ? null : item.source === 'file' ? (item.ref || null) : item.id
function useFolderFiles(on, page = '') {
  const folders = useValue($shootMediaFolders)
  const roots = folders && Array.isArray(folders.roots) ? folders.roots : []
  const listed = folders && Array.isArray(folders.listed) ? folders.listed : null
  const key = roots.join('\n')
  // Folders not read yet: the column reads them once (the library's "Show files", bounded by /media/list); a folder
  // added later is not read on its own (the Load rule), it shows after the next "Show files" / "Read again".
  useEffect(() => { if (on && roots.length && shootMediaApi && !folders.loading && !listed) void shootMediaApi.refresh() }, [on, key, Boolean(folders && folders.loading), Boolean(listed)])
  // Lane w25-cutfix (AUD-150; Resolve / Lightroom re-read a watched folder when it is shown again): a file copied into
  // the project's folders lists when its page is shown again or the window comes back, never only after Read again.
  const shownPage = useRef('')
  useEffect(() => {
    const was = shownPage.current
    shownPage.current = on ? page : ''
    if (on && was && was !== page && roots.length && shootMediaApi && listed && !(folders && folders.loading)) void shootMediaApi.refresh()
  }, [on, page])
  useEffect(() => {
    if (!on || typeof document === 'undefined') return undefined
    const back = () => { if (document.visibilityState === 'visible' && shootMediaApi && roots.length && !($shootMediaFolders.get() || {}).loading) void shootMediaApi.refresh() }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [on, key])
  const assets = on && listed && folders && Array.isArray(folders.assets) ? folders.assets : null
  const items = useMemo(() => (assets || []).filter(a => a && FILE_KINDS.includes(a.kind) && typeof a.path === 'string').map(fileItem), [assets])
  // The lightbox finds a folder file by its id like a library page item (Enter / double-click in the column).
  useEffect(() => { if (items.length) rememberLibraryItems(items) }, [items])
  return items
}

function useMediaColumn({ ownerScope, feed, page, project, jobs = [], narrow, onOpenInImage, onOpenLarge, onEnlarge, onOpenMedia, onOpenShoot = null }) {
  const available = MEDIA_COLUMN_PAGES.includes(page)
  const [view, setViewState] = useState(readView)
  const store = next => { setViewState(next); storageSet(VIEW_KEY, next) }
  const [shownBy, setShownBy] = useState(() => { const s = storageGet(VISIBLE_KEY, null); return s && typeof s === 'object' ? s : {} })
  // The 496 drawer is closed until asked for; it never changes the docked choice.
  const [drawer, setDrawer] = useState(false)
  const [selected, setSelected] = useState(null)
  // lane w20-plan: on Script the column starts hidden (the sheet keeps its width until the artist shows it); elsewhere shown.
  const docked = page === 'script' ? shownBy[page] === true : shownBy[page] !== false
  const visible = available && (narrow ? drawer : docked)
  // The library (Enlarge) reads this same state over any page; without a column it keeps its own types.
  // w21-gatefix (P12Jobs after the w20-plan merge): Script's column is a hidden-by-default picture picker; while it is
  // not shown, the library over Script keeps its own types as before (every kind: a failed Video job keeps its tile
  // and remedy), and it shares the column's pictures-only state once the artist shows the column there.
  const key = available && !(page === 'script' && !visible) ? page : OTHER_PAGE
  const types = view.types[key] || PAGE_TYPES[key] || MEDIA_TYPES
  const marks = useMediaMarks(ownerScope)
  const refs = useCutRefs(project, available)
  const rejectedOn = view.showRejected || view.bin === 'rejected'
  const rejected = useRejected(ownerScope, Boolean(ownerScope), marks.revision)
  const hasCut = Boolean(project && project.project_id)
  const server = useServerBinCounts(ownerScope, marks.revision)
  const sounds = page === 'music'
  // Audio reads its folder sounds with or without a project (W10A-9); the other pages list the project's files.
  const folderAll = useFolderFiles(available && (sounds || hasCut), page)
  // Lane w25-cutfix (Install 130, Sample film 2 "35 of 74"; Lightroom skips suspected duplicates by content): a folder
  // picture whose bytes are an imported picture of this scope is that picture: one tile, the file stays on disk.
  const importedShas = useMemo(() => new Set(feed.items.map(raw => raw && raw.contentSha).filter(Boolean)), [feed.items])
  const folderOwn = useMemo(() => importedShas.size ? folderAll.filter(item => !(item.kind === 'image' && item.sha256 && importedShas.has(item.sha256))) : folderAll, [folderAll, importedShas])
  const folderSounds = sounds ? folderOwn.filter(item => item.kind === 'audio') : folderOwn
  const withFiles = !sounds && (folderSounds.length > 0 || (page === 'timeline' && Boolean(refs.items && refs.items.some(item => item.source === 'file'))))
  const openSong = useValue($audioOpenSong)

  // Everything this scope made, as the artist marked it; rejected only on request.
  const base = useMemo(() => {
    const seen = new Set(), out = []
    const feedIds = new Set(feed.items.map(raw => raw && raw.id))
    // Lane w14-cut item 2: on Cut the sources the cut uses are items too (after the folder files and results, so a
    // listed file or result keeps its own tile; a source the column does not list yet shows by itself).
    const cutItems = page === 'timeline' && refs.items ? refs.items : []
    for (const raw of [...folderSounds, ...feed.items, ...(rejectedOn ? rejected : []), ...cutItems]) {
      if (!raw || seen.has(raw.id)) continue
      // One place per take: the take's own tile wins over its file.
      if (raw.source === 'file' && raw.takeId && feedIds.has(raw.takeId)) continue
      seen.add(raw.id)
      const item = raw.source === 'file' && raw.takeId ? { ...withMarks({ ...raw, id: raw.takeId }, marks), id: raw.id } : withMarks(raw, marks)
      if (item.rejected && !rejectedOn) continue
      out.push({ ...item, inCut: refs.has(item.id) })
    }
    return out
  }, [feed.items, rejected, rejectedOn, marks, refs, folderSounds, sounds, page])
  const inBin = (item, bin) => bin === 'kept' ? item.kept : bin === 'cut' ? item.inCut : bin === 'uncut' ? !item.inCut
    : bin === 'imported' ? item.targetId === IMPORT_TARGET_ID : bin === 'rejected' ? item.rejected : JOB_BINS.includes(bin) ? false : !item.rejected || view.showRejected
  const jobList = (Array.isArray(jobs) ? jobs : []).filter(job => job && !base.some(item => item.id === job.jobId))
  const activeJobs = jobList.filter(job => (job.state === 'running' || job.state === 'queued') && !job.resentBy)
  const failedJobs = jobList.filter(job => job.state === 'failed' && !job.resentBy && !job.interrupted) // w25-imgfix
  const localCounts = Object.fromEntries(MEDIA_BINS.map(b => [b, b === 'running' ? activeJobs.length : b === 'failed' ? failedJobs.length
    : b === 'rejected' ? new Set([...rejected.map(item => item.id), ...base.filter(item => item.rejected).map(item => item.id)]).size : base.filter(item => inBin(item, b)).length]))
  // The server's numbers where it has them; All media counts the rejected too while they are shown.
  // On Audio every number counts sounds (files + results), so the footer and the library say one truth.
  // p5d-med: the folder files count in All media (and Not in the cut) like the results: one count source.
  // Lane w14-cut item 2: the cut's own sources the folder listing and the feed do not hold count in All media too.
  // Lane w36-media (GEM-232): every number of the column and the library comes from ONE model (media-counts.js):
  // All media = results + folder files, In the cut + Not in the cut = All media, the type counts add up to their bin.
  const bin = !hasCut && (view.bin === 'cut' || view.bin === 'uncut') ? 'all' : view.bin
  const countItems = useMemo(() => { const ids = new Set(base.map(item => item.id)); return [...base, ...rejected.filter(item => !ids.has(item.id)).map(item => ({ ...withMarks(item, marks), rejected: true, inCut: refs.has(item.id) }))] }, [base, rejected, marks, refs])
  const flight = [...activeJobs.map(job => ({ kind: jobKind(job), state: 'running' })), ...failedJobs.map(job => ({ kind: jobKind(job), state: 'failed' }))]
  const resultsHere = base.filter(item => item.source !== 'file' && !item.cutSource && !item.rejected).length
  // The library and the column are ONE state (board E3-A): the library's Type is the column's types (G carries them).
  const libTypes = types
  const colCounts = mediaCounts({ items: sounds ? countItems.filter(item => item.kind === 'audio') : countItems, inCut: item => item.inCut, jobs: flight, server: sounds ? null : server, complete: !server || resultsHere >= server.all, showRejected: view.showRejected, bin, types })
  const binCounts = colCounts.bins
  const terms = String(view.query || '').toLowerCase().split(/\s+/).filter(Boolean)
  const matches = item => types.includes(item.kind) && inBin(item, bin) && (!view.minRating || (item.rating || 0) >= view.minRating)
    && (!terms.length || terms.every(t => [item.prompt, item.label, item.keptName, ...(item.tags || [])].join(' ').toLowerCase().includes(t)))
  // w24-media: a clip's still (same file stem) follows its clip; with Group takes on it joins the clip's tile.
  const stillOf = stillsOfClips(base.filter(matches))
  const sorted = stillsUnderClips(sortItems(base.filter(matches), view.sort), stillOf)
  // Group takes: the pictures of one take (batch) show as one tile with a stack and its count.
  const takes = filmstripTakeGroups(sorted)
  const shown = []
  sorted.forEach((item, i) => {
    const g = takes[i]
    if (view.groupTakes && stillOf.has(item.id)) { const lead = shown.find(e => e.item.id === stillOf.get(item.id)); if (lead) { lead.stills.push(item); return } }
    if (view.groupTakes && g && !g.first) { const lead = shown[shown.length - 1]; if (lead && lead.take === g.key) lead.stack += 1; return }
    shown.push({ item, take: g ? g.key : '', stack: g ? 1 : 0, stills: [], stillOf: stillOf.get(item.id) || '' })
  })
  const now = Date.now()
  const timed = view.sort === 'newest' || view.sort === 'oldest'
  // One section per day, in the order the days first appear (an item without a time joins its day).
  const groups = []
  const byLabel = new Map()
  for (const entry of shown) {
    const label = timed ? dayLabel(entry.item.finishedAt || entry.item.keptAt, now) : 'All'
    if (!byLabel.has(label)) { const g = { label, entries: [] }; byLabel.set(label, g); groups.push(g) }
    byLabel.get(label).entries.push(entry)
  }
  // A running or waiting take of a shown type, with its time (the bar's clock rule).
  const running = (bin === 'all' || bin === 'running' ? activeJobs : bin === 'failed' ? failedJobs : []).filter(job => types.includes(jobKind(job)))
  const ids = shown.map(entry => entry.item.id)

  // Lane p11-med item 2 (MED-053): the internal id of the item Hermes names by its public id (a folder file's ref);
  // a folder file's path is no public id (the bridge refuses it), so it resolves to nothing here either.
  const idOf = pub => { const item = base.find(i => (i.source === 'file' ? i.ref : i.id) === pub); return item ? item.id : null }
  const byId = id => base.find(item => item.id === id) || countItems.find(item => item.id === id) || null

  const setFilter = patch => {
    const next = { ...view, types: { ...view.types } }
    if (patch.bin !== undefined) next.bin = patch.bin
    if (patch.types !== undefined) next.types[key] = MEDIA_TYPES.filter(t => patch.types.includes(t))
    if (patch.query !== undefined) next.query = String(patch.query).slice(0, 200)
    if (patch.sort !== undefined) next.sort = patch.sort
    if (patch.minRating !== undefined) next.minRating = patch.minRating
    store(next)
  }
  const setViewOpts = patch => store({ ...view, ...patch })
  const setLibTypes = list => setFilter({ types: MEDIA_TYPES.filter(t => list.includes(t)).length ? list : MEDIA_TYPES })
  const resetView = () => store({ ...VIEW_DEFAULT, types: { ...view.types, [key]: PAGE_TYPES[key] || MEDIA_TYPES } })
  const toggleType = kind => { const on = types.includes(kind); if (on && types.length === 1) return; setFilter({ types: on ? types.filter(t => t !== kind) : [...types, kind] }) }
  const setVisible = next => {
    if (!available) return
    if (narrow) { setDrawer(Boolean(next)); return }
    const map = { ...shownBy, [page]: Boolean(next) }
    setShownBy(map); storageSet(VISIBLE_KEY, map)
  }  // Lane w14-cut item 4 (GEM-003): on Cut the column says whether it is shown and shows itself on the Cut's request.
  useEffect(() => { if (page === 'timeline') $cutColumn.set({ shown: Boolean(visible) }) }, [page, visible])
  const columnAsked = useValue($cutColumnRequest)
  const columnSeen = useRef(columnAsked)
  useEffect(() => { if (columnAsked !== columnSeen.current) { columnSeen.current = columnAsked; if ((page === 'timeline' || page === 'script') /* w20-plan: Script asks the same way */ && available && !visible) setVisible(true) } }, [columnAsked])

  // A click selects. On Image it keeps the old Recent click: a picture opens on the stage,
  // a clip or a sound (Image cannot show it) opens the Media screen on it.
  // Cut open (board E5-A, lane w4-cutdel): a picked clip or picture goes to the Cut viewer's Source side.
  const sendToCut = item => {
    // A folder file on Cut opens on the Source side (registered there as file:<sha256>), as the library's tile does.
    if (page === 'timeline' && item && item.source === 'file') return openFileInCut(item) ? 'cut_source' : null
    const source = page === 'timeline' && item ? cutSourceOf(item, item.keptName || item.label) : null
    if (!source) return null
    $cutSourceRequest.set({ ref: source.ref, label: source.label })
    return 'cut_source'
  }
  // The library's click: select (the shared selection) and, on Cut, the Cut source; never opens Image.
  const pick = (id, given) => {
    const item = given || byId(id)
    setSelected(id || null)
    return { ok: Boolean(item), opened: item ? sendToCut(item) : null }
  }
  // Lane p11-med item 3 (IMG-123, MED-028): a folder picture opens on the Image stage like a library picture: it is
  // imported once through the page's own import (the approved folders; the same file = the same job, the backend's
  // sha256 rule), then opened through the same open path. A refusal is named in the column's note.
  const [issue, setIssue] = useState('')
  const openFolderPicture = item => {
    if (!item || item.source !== 'file' || item.kind !== 'image' || !isImportPath(item.path) || !ownerScope) return false
    setIssue('')
    const key = ownerScope + '\n' + (item.ref || item.path)
    const known = FOLDER_IMPORTS.get(key)
    const run = known || importPicture(ownerScope, { path: item.path })
    if (!known) FOLDER_IMPORTS.set(key, run)
    run.then(picture => openImported({ ...picture, label: item.label || picture.label }), error => {
      FOLDER_IMPORTS.delete(key)
      setIssue(String((error && error.message) || error))
    })
    return true
  }
  // "Open in Image" (every picture, every column page; charter media decision 4): Image opens with it on the stage.
  const canOpenInImage = item => Boolean(item && item.kind === 'image' && (inImage(item) || (item.source === 'file' && isImportPath(item.path))))
  const openInImage = item => {
    if (!canOpenInImage(item)) return false
    setSelected(item.id)
    const done = item.source === 'file' ? openFolderPicture(item) : Boolean(onOpenInImage && (onOpenInImage(item), true))
    if (done && page !== 'image') requestPage('image')
    return done
  }
  // Double-click / Enter on Image: a picture opens on the stage (the click's own result), never only the large view.
  const openOnImage = item => page === 'image' && item && item.source === 'file' && item.kind === 'image' ? openInImage(item) : false
  const select = id => {
    const item = byId(id)
    if (!item) return { ok: false }
    setSelected(id)
    // Lane w36-audio item 2 (owner decision; pro tools load a clip clicked in the bin into the source viewer): on Audio a
    // click on a sound opens it as Audio Edit's source, a generated sound as its file (the open commit's dirty guard first).
    if (page === 'music' && item.kind === 'audio') return { ok: true, opened: openSound(item) ? 'audio' : null }
    if (page === 'timeline') return { ok: true, opened: sendToCut(item) }
    // w20-plan item 6: on Script a clicked picture is the pick for an element's version (as Cut's click goes to its Source).
    if (page === 'script' && item.kind === 'image') { $planPickRequest.set({ id: item.id, kind: item.kind, n: Date.now() }); return { ok: true, opened: 'script_pick' } }
    if (page === 'image' && item.source === 'file' && item.kind === 'image') return { ok: true, opened: openFolderPicture(item) ? 'image' : null }
    // w24-rest (VID-030/035): on Video a picked take is the page's take (stage, player, Take tab), whoever made it -
    // Resolve / Premiere open a clip picked in the bin in the viewer.
    if (page === 'shoot' && item.kind === 'video' && item.source !== 'file' && onOpenShoot) { onOpenShoot(item); return { ok: true, opened: 'shoot' } }
    if (page !== 'image' || item.source === 'file') return { ok: true, opened: null }
    if (inImage(item) && onOpenInImage) { onOpenInImage(item); return { ok: true, opened: 'image' } }
    if (onOpenMedia) { onOpenMedia(item.id); return { ok: true, opened: 'media' } }
    return { ok: true, opened: null }
  }
  // p5d-med item 5 (AUD-057): a folder sound opens in Audio (the Audio view commits it like its own picker).
  const openSound = item => {
    if (!item || item.kind !== 'audio' || !(item.source === 'file' ? openSoundInAudio(item.path) : openTakeInAudio(item.id))) return false
    setSelected(item.id)
    if (page !== 'music') requestPage('music')
    return true
  }
  // w20-song CUT-025 (Resolve/Premiere: a double-click in the bin opens the clip in the Source viewer): on Cut, a clip or
  // picture the click already sent to the Source side stays there; the large view would cover the Source it just opened.
  const openLarge = (id, trigger) => {
    const item = byId(id)
    if (page === 'timeline' && item && item.kind !== 'audio' && sendToCut(item)) return
    if (onOpenLarge) onOpenLarge(id, ids, trigger || null)
  }
  const enlarge = () => onEnlarge && onEnlarge({ selected, types, query: view.query, bin, sort: view.sort, minRating: view.minRating })
  // What the agent reads (continuo_suite_state media): the same numbers the footer prints.
  // "x of y": the items shown (a grouped take counts its pictures) of everything in the bin, every type.
  const count = sorted.length
  const unit = sounds ? 'sounds' : withFiles ? 'items' : 'results'
  // The sound open in Audio Edit: the tile the artist picked when it is that file (a take's tile or its file's), else the first.
  const soundPath = item => (item.source === 'file' ? item.path : item.kind === 'audio' ? takeSoundPath(item.id) : '')
  const picked = sounds && openSong && selected ? byId(selected) : null
  const current = !sounds || !openSong ? '' : picked && soundPath(picked) === openSong ? picked.id : (base.find(item => soundPath(item) === openSong) || {}).id || ''
  // lane p7-jobs (IMG-119): the jobs in flight the column shows as tiles (the footer's "N running"; Hermes reads them in
  // continuo_jobs_list; the bridge's media keys are pinned by suite_bridge.py and stay as they are).
  // A take whose cancel is not settled keeps its tile (it reads "Will be cancelled") but is not counted as running work,
  // as the frame bar leaves it out of its counts.
  const runningCount = running.filter(job => (job.state === 'running' || job.state === 'queued') && !job.cancelPending).length
  const bridge = { visible, bin, types, query: view.query, sort: view.sort, min_rating: view.minRating, count, total: binCounts[bin], selected: selected && ids.includes(selected) ? publicId(byId(selected)) : null }
  return {
    // w39-face 8 (GEM-212): the feed is still on its first read (no answer, no error): the column draws skeletons.
    loading: Boolean(feed.query && !feed.query.data && !feed.query.isError),
    available, visible, docked, narrow, page, view: { ...view, bin }, types, unit, libTypes, setLibTypes, server, items: countItems, current, hasCut, binCounts, groups, shown, ids, running, runningCount, selected, byId, idOf, issue, canOpenInImage, openInImage, openOnImage, marks, total: binCounts[bin], count,
    setFilter, setViewOpts, resetView, toggleType, setVisible, select, pick, openSound, setSelected, openLarge, enlarge, bridge, inImage, inBin, rejectedOn, project, isInCut: id => refs.has(id), cutFiles: refs.files
  }
}

export { BIN_LABEL, IMPORT_TARGET_ID, markIdOf, JOB_BINS, MEDIA_COLUMN_DOCK_PX, MEDIA_BINS, MEDIA_COLUMN_PAGES, MEDIA_TYPES, PAGE_TYPES, TILE_SIZES, VIEW_DEFAULT, dayLabel, useMediaColumn };
