// Media library view (POST /media/feed with the artist's facets): one page of
// 120 at a time, older pages appended on "Load more", the cursor is the last
// item of the page before (next_before). The first page re-reads on its own
// (poll / media.changed); pages already loaded stay, so nothing jumps away.
import { FILM_SUITE_MEDIA_POLL_MS } from "../../page/jobs/film-suite-path.js";
import { rest } from "../../shared/api/runtime.js";
import { $mediaFeedStale } from "../../shared/api/state.js";
import { usePluginEvent, usePollInterval } from "../../shared/api/plugin-events.js";
import { ID } from "../../shared/util/constants.js";
import { useEffect, useRef, useState } from "../../shared/util/react.js";
import { atom, useQuery, useValue } from "@hermes/plugin-sdk";
import { normalizeMediaItem } from "./normalize-media-item.js";

const MEDIA_PAGE = 120
const MEDIA_LIBRARY_SAFETY_MS = 60_000
// Items the Media screen has loaded (beyond the shared first page): the large
// view finds an item it was opened on here.
const $libraryItems = atom({})

const viewBody = (ownerScope, view) => ({
  schema: 'studio.media-feed/1', owner_scope: ownerScope, limit: MEDIA_PAGE,
  kind: view.kind, mark: view.mark, min_rating: view.minRating, query: view.query.trim().slice(0, 200), sort: view.sort
})

async function readPage(ownerScope, view, before) {
  const payload = await rest('/media/feed', { method: 'POST', body: { ...viewBody(ownerScope, view), ...(before ? { before } : {}) }, timeoutMs: 30_000 })
  if (!payload || payload.error || !Array.isArray(payload.items)) throw new Error((payload && payload.error && payload.error.message) || 'The media list is unavailable.')
  // An older backend answers the whole list without the view fields; the
  // screen then filters it itself (library: false).
  const library = typeof payload.total === 'number' && payload.counts && typeof payload.counts === 'object'
  return {
    items: payload.items.map(normalizeMediaItem).filter(Boolean),
    sources: payload.sources && typeof payload.sources === 'object' ? payload.sources : {},
    library, total: library ? payload.total : payload.items.length, counts: library ? payload.counts : null,
    more: library && payload.has_more === true, next: library && typeof payload.next_before === 'string' ? payload.next_before : null,
    windowLimited: payload.window_limited === true
  }
}

function useMediaLibrary(ownerScope, view, { visible = true } = {}) {
  const every = usePollInterval(FILM_SUITE_MEDIA_POLL_MS, MEDIA_LIBRARY_SAFETY_MS, { visible })
  const key = JSON.stringify(viewBody(ownerScope, view))
  const query = useQuery({
    queryKey: [ID, 'film-suite', 'media-library', key],
    queryFn: () => readPage(ownerScope, view, null),
    refetchInterval: every == null ? false : every,
    enabled: Boolean(rest && ownerScope)
  })
  usePluginEvent('media.changed', payload => { if (!payload.owner_scope || payload.owner_scope === ownerScope) void query.refetch() })
  const stale = useValue($mediaFeedStale)
  useEffect(() => { if (stale) void query.refetch() }, [stale])
  // Older pages: [{ items, next, more }], cleared when the view changes.
  const [older, setOlder] = useState({ key, pages: [], loading: false, issue: '' })
  const keyRef = useRef(key)
  keyRef.current = key
  const pages = older.key === key ? older.pages : []
  const first = query.data || null
  const last = pages.length ? pages[pages.length - 1] : first
  const more = Boolean(last && last.more && last.next)
  const loadMore = async () => {
    if (!more || older.loading) return
    const at = key
    setOlder({ key: at, pages, loading: true, issue: '' })
    try {
      const page = await readPage(ownerScope, view, last.next)
      if (keyRef.current === at) setOlder({ key: at, pages: [...pages, page], loading: false, issue: '' })
    } catch (error) {
      if (keyRef.current === at) setOlder({ key: at, pages, loading: false, issue: 'More results could not be read' })
    }
  }
  const seen = new Set()
  const items = []
  for (const page of [first, ...pages]) for (const item of page ? page.items : []) if (!seen.has(item.id)) { seen.add(item.id); items.push(item) }
  useEffect(() => {
    if (!items.length) return
    const map = { ...$libraryItems.get() }
    for (const item of items) map[item.id] = item
    $libraryItems.set(map)
  }, [items.map(item => item.id).join('|')])
  return {
    query, items, library: Boolean(first && first.library), sources: first ? first.sources : null,
    total: first ? first.total : 0, counts: first ? first.counts : null, more, loadMore,
    loadingMore: older.key === key && older.loading, moreIssue: older.key === key ? older.issue : '',
    windowLimited: Boolean(first && first.windowLimited)
  }
}

const libraryItem = id => $libraryItems.get()[id] || null
// p5d-med: the column's folder files, so the lightbox opened from the column finds them by id.
const rememberLibraryItems = items => { const map = { ...$libraryItems.get() }; for (const item of items) map[item.id] = item; $libraryItems.set(map) }

export { MEDIA_PAGE, libraryItem, rememberLibraryItems, useMediaLibrary };
