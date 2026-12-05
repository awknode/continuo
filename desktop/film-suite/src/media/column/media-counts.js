// One count source for the Media column and the Media library (lane w36-media, GEM-232: "All media 19" beside
// "All 10", In the cut 8 + Not in the cut 10 = 18). Every number the two show comes from mediaCounts():
// - the items are ONE list: the results (feed items, marks applied) and the project's folder files, already
//   de-duplicated (a folder clip that is a take, a folder copy of an imported picture);
// - All media = every item that is not rejected; In the cut + Not in the cut = All media by construction
//   (uncut is derived, never counted on its own); the type counts of a bin add up to that bin;
// - Running / Failed count work in flight (jobs), never results.
// Lightroom's Catalog panel and Resolve's Media Pool count this way: one collection, every view a subset of it.
// When the feed holds only its first page (a project with more results than one read), the result part of the
// bins comes from the backend's exact bin_counts and the files are added; uncut stays All media minus In the cut.

// The Import target (pictures made by Import / a drop): the Imported bin. media-column-model.js re-exports it.
const IMPORT_TARGET_ID = 'filmsuite-import-v1'
const COUNT_BINS = ['all', 'kept', 'cut', 'uncut', 'imported', 'running', 'failed', 'rejected']
const COUNT_TYPES = ['image', 'video', 'audio']
const JOB_COUNT_BINS = ['running', 'failed']

// Is this (non-job) item in the bin? Rejected items live only in Rejected (or in All media while "Show rejected").
function inCountBin(item, bin, inCut, showRejected = false) {
  if (bin === 'rejected') return Boolean(item.rejected)
  if (item.rejected && !(bin === 'all' && showRejected)) return false
  if (bin === 'all') return true
  if (bin === 'kept') return Boolean(item.kept)
  if (bin === 'cut') return Boolean(inCut(item))
  if (bin === 'uncut') return !inCut(item)
  if (bin === 'imported') return item.targetId === IMPORT_TARGET_ID
  return false
}

/**
 * items: [{ id, kind, kept, rejected, targetId, source }] (results + files, one list)
 * inCut: item => bool; jobs: [{ kind, state: 'running' | 'queued' | 'failed' }] (in flight, not yet results)
 * server: the feed's bin_counts: all, kept, imported, rejected over the RESULTS (used when the feed is not complete);
 *   running, failed over the job window (always used when given)
 * bin, types: the view; showRejected: rejected items count in All media too
 * -> { bins: {bin: n}, types: {kind: n} (in the bin), total (the bin, every type), shown (the bin, chosen types) }
 */
function mediaCounts({ items = [], inCut = () => false, jobs = [], server = null, complete = true, showRejected = false, bin = 'all', types = COUNT_TYPES } = {}) {
  const list = Array.isArray(items) ? items.filter(item => item && COUNT_TYPES.includes(item.kind)) : []
  const cutOf = item => Boolean(inCut(item))
  const local = Object.fromEntries(COUNT_BINS.map(b => [b, JOB_COUNT_BINS.includes(b) ? 0 : list.filter(item => inCountBin(item, b, cutOf, showRejected)).length]))
  const bins = { ...local }
  if (server && !complete) {
    // The feed holds a page: results from the backend's exact counts, the folder files added from the listing.
    const files = list.filter(item => item.source === 'file')
    const n = b => files.filter(item => inCountBin(item, b, cutOf, showRejected)).length
    bins.all = server.all + (showRejected ? server.rejected : 0) + n('all')
    bins.kept = server.kept + n('kept')
    bins.imported = server.imported + n('imported')
    bins.rejected = server.rejected + n('rejected')
  }
  bins.cut = Math.min(local.cut, bins.all)
  bins.uncut = bins.all - bins.cut
  const flight = (Array.isArray(jobs) ? jobs : []).filter(job => job && COUNT_TYPES.includes(job.kind))
  bins.running = flight.filter(job => job.state === 'running' || job.state === 'queued').length
  bins.failed = flight.filter(job => job.state === 'failed').length
  // The backend counts work over its whole job window (a paged client sees only its jobs list): its numbers win.
  if (server && Number.isInteger(server.running)) bins.running = server.running
  if (server && Number.isInteger(server.failed)) bins.failed = server.failed
  const at = COUNT_BINS.includes(bin) ? bin : 'all'
  const inThis = JOB_COUNT_BINS.includes(at)
    ? flight.filter(job => (at === 'running' ? job.state !== 'failed' : job.state === 'failed'))
    : list.filter(item => inCountBin(item, at, cutOf, showRejected))
  const typeCounts = Object.fromEntries(COUNT_TYPES.map(kind => [kind, inThis.filter(entry => entry.kind === kind).length]))
  const chosen = COUNT_TYPES.filter(kind => (Array.isArray(types) && types.length ? types : COUNT_TYPES).includes(kind))
  // A bin the backend counted (feed not complete) keeps its number; the loaded page cannot say more.
  const total = bins[at]
  const localTotal = inThis.length
  const shown = localTotal === total ? chosen.reduce((sum, kind) => sum + typeCounts[kind], 0) : chosen.length === COUNT_TYPES.length ? total : chosen.reduce((sum, kind) => sum + typeCounts[kind], 0)
  return { bins, types: typeCounts, total, shown }
}

export { IMPORT_TARGET_ID, COUNT_BINS, COUNT_TYPES, JOB_COUNT_BINS, inCountBin, mediaCounts };
