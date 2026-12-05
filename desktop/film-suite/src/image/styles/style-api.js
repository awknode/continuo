// Style browser I/O: the /styles routes, a bounded thumbnail cache and the
// revision-safe category write. Only board ids, titles, texts and data URLs
// cross; no path or preview host ever reaches the renderer.
import { rest } from "../../shared/api/runtime.js";

const STYLE_THUMB_BATCH = 60
const STYLE_THUMB_CACHE_MAX = 1500
const STYLE_DETAIL_CACHE_MAX = 200
const STYLE_NAME_MAX = 60
const STYLE_THUMB_RE = /^data:image\/(?:webp|png|jpeg|gif);base64,[A-Za-z0-9+/=]+$/

// id -> data URL, or null when the board has no preview (neutral placeholder).
const thumbCache = new Map()
const thumbPending = new Set()
const thumbListeners = new Set()
// id -> time of a failed request: shown as no preview, asked again later.
const thumbFailed = new Map()
const STYLE_THUMB_RETRY_MS = 30_000
const detailCache = new Map()
// WP8 ST1: search results live for the whole session (the board index is
// bundled and fixed), so a second open paints from memory.
const searchCache = new Map()
const searchPending = new Map()
const STYLE_SEARCH_CACHE_MAX = 40
// The user's own categories ("My categories"), last read or written.
let categoryCache = null
const FAVOURITES_ID = 'cat_000000000000'

const styleErrorCode = error => {
  const match = String((error && error.message) || error || '').match(/"code"\s*:\s*"([a-z_]{1,64})"/)
  return match ? match[1] : ''
}
const styleErrorStatus = error => {
  const status = Number(error && error.statusCode)
  if (status) return status
  const match = String((error && error.message) || '').match(/^(\d{3})\b/)
  return match ? Number(match[1]) : 0
}
const styleErrorText = (error, fallback) => {
  const match = String((error && error.message) || '').match(/"message"\s*:\s*"([^"\\]{1,200})"/)
  return match ? match[1] : fallback
}
// A 409 is a revision conflict unless the backend named the duplicate name.
const isStyleConflict = error => styleErrorCode(error) === 'style_categories_conflict' || (styleErrorStatus(error) === 409 && styleErrorCode(error) !== 'style_category_exists')

async function styleCall(path, body) {
  if (!rest) throw new Error('Styles are unavailable here')
  return rest(path, { method: 'POST', body, timeoutMs: 20_000 })
}

const searchKey = query => String(query || '').trim().slice(0, 200)
const cachedSearch = query => searchCache.get(searchKey(query)) || null

async function searchStyles(query) {
  const q = searchKey(query)
  if (searchCache.has(q)) return searchCache.get(q)
  if (searchPending.has(q)) return searchPending.get(q)
  const run = (async () => {
    const reply = await styleCall('/styles/search', { query: q, limit: 4000 })
    const items = (Array.isArray(reply && reply.items) ? reply.items : [])
      .filter(item => item && typeof item.id === 'string' && typeof item.title === 'string')
      .map(item => ({ id: item.id, title: item.title.slice(0, 120) }))
    const result = { items, total: Number(reply && reply.total) || items.length, catalogTotal: Number(reply && reply.catalog_total) || 0 }
    // An empty catalog is an unready backend, not an answer to keep.
    if (result.catalogTotal > 0) {
      searchCache.set(q, result)
      if (searchCache.size > STYLE_SEARCH_CACHE_MAX) { const first = searchCache.keys().next().value; if (first !== '') searchCache.delete(first) }
    }
    return result
  })()
  searchPending.set(q, run)
  try { return await run } finally { searchPending.delete(q) }
}

// Image mount: the full list and the first screen of disk-cached previews,
// quietly, so the browser opens at once. Never asks a preview host.
let prefetched = false
async function prefetchStyles() {
  if (prefetched || !rest) return
  prefetched = true
  try {
    const all = await searchStyles('')
    await requestThumbs(all.items.slice(0, STYLE_THUMB_BATCH).map(item => item.id), { cachedOnly: true })
  } catch { prefetched = false }
}

async function readStyleDetail(id) {
  if (detailCache.has(id)) return detailCache.get(id)
  const reply = await styleCall('/styles/detail', { id })
  const detail = {
    id,
    title: String((reply && reply.title) || '').slice(0, 120),
    keywords: (Array.isArray(reply && reply.keywords) ? reply.keywords : []).filter(k => typeof k === 'string').slice(0, 12).map(k => k.slice(0, 60)),
    summary: String((reply && reply.summary) || '').slice(0, 600),
    style: String((reply && reply.style) || '').slice(0, 4000)
  }
  detailCache.set(id, detail)
  if (detailCache.size > STYLE_DETAIL_CACHE_MAX) detailCache.delete(detailCache.keys().next().value)
  return detail
}

const thumbOf = id => (thumbCache.has(id) ? thumbCache.get(id) : thumbFailed.has(id) ? null : undefined)
const onThumbs = listener => { thumbListeners.add(listener); return () => { thumbListeners.delete(listener) } }
const thumbOk = value => typeof value === 'string' && STYLE_THUMB_RE.test(value)

// Asks only for ids neither cached nor in flight, at most 60 per request.
// WP8 ST1: each batch is answered from the backend's disk cache first (at
// once); only the rest waits on the preview host. A failed request is shown
// as no preview and asked again after a while, never cached as "none".
async function requestThumbs(ids, { cachedOnly = false } = {}) {
  const now = Date.now()
  const want = [...new Set(ids)].filter(id => !thumbCache.has(id) && !thumbPending.has(id) && !(now - (thumbFailed.get(id) || -Infinity) < STYLE_THUMB_RETRY_MS))
  const batches = []
  for (let i = 0; i < want.length; i += STYLE_THUMB_BATCH) batches.push(want.slice(i, i + STYLE_THUMB_BATCH))
  const settle = () => {
    while (thumbCache.size > STYLE_THUMB_CACHE_MAX) thumbCache.delete(thumbCache.keys().next().value)
    thumbListeners.forEach(listener => listener())
  }
  await Promise.all(batches.map(async batch => {
    batch.forEach(id => thumbPending.add(id))
    let rest = batch
    try {
      const fast = await styleCall('/styles/thumbs', { ids: batch, cached_only: true })
      const got = fast && fast.thumbs && typeof fast.thumbs === 'object' ? fast.thumbs : {}
      for (const id of batch) if (thumbOk(got[id])) { thumbCache.set(id, got[id]); thumbFailed.delete(id) }
      rest = batch.filter(id => !thumbCache.has(id))
      if (rest.length < batch.length) settle()
    } catch { rest = batch }
    if (cachedOnly || !rest.length) { batch.forEach(id => thumbPending.delete(id)); return }
    try {
      const reply = await styleCall('/styles/thumbs', { ids: rest })
      const thumbs = reply && reply.thumbs && typeof reply.thumbs === 'object' ? reply.thumbs : {}
      for (const id of rest) { thumbCache.set(id, thumbOk(thumbs[id]) ? thumbs[id] : null); thumbFailed.delete(id) }
    } catch {
      const at = Date.now()
      for (const id of rest) thumbFailed.set(id, at)
    } finally {
      batch.forEach(id => thumbPending.delete(id))
      settle()
    }
  }))
}

// ---- project categories ---------------------------------------------------
const cleanCategories = list => (Array.isArray(list) ? list : [])
  .filter(item => item && typeof item.name === 'string')
  .map(item => ({ id: typeof item.id === 'string' ? item.id : null, name: item.name, boards: Array.isArray(item.boards) ? item.boards.filter(b => typeof b === 'string') : [] }))
const categoryDoc = reply => ({ revision: Number.isInteger(reply && reply.revision) ? reply.revision : 0, categories: cleanCategories(reply && reply.categories) })

// WP8 ST2: "My categories" are the artist's own, stored per user (no
// project id); the backend keeps Favourites first. The last document is kept
// for the next open.
const keepCategories = doc => { categoryCache = doc; return doc }
const cachedCategories = () => categoryCache
const readCategories = async () => keepCategories(categoryDoc(await styleCall('/styles/categories/read', {})))
const writeCategories = async (revision, categories) => keepCategories(categoryDoc(await styleCall('/styles/categories/write', {
  expected_revision: revision,
  categories: categories.map(item => (item.id ? { id: item.id, name: item.name, boards: item.boards } : { name: item.name, boards: item.boards }))
})))

// `change` maps the stored list to the next one. A revision conflict reads
// the document again and applies the same change once more; a second
// conflict is reported (and the caller reloads).
async function changeCategories(doc, change) {
  try {
    return await writeCategories(doc.revision, change(doc.categories))
  } catch (error) {
    if (!isStyleConflict(error)) throw error
  }
  const fresh = await readCategories()
  try {
    return await writeCategories(fresh.revision, change(fresh.categories))
  } catch (error) {
    if (!isStyleConflict(error)) throw error
    const again = new Error('Categories changed elsewhere')
    again.reload = true
    throw again
  }
}

const categoryName = text => String(text || '').replace(/\s+/g, ' ').trim().slice(0, STYLE_NAME_MAX)
const addCategory = name => list => [...list, { id: null, name, boards: [] }]
const renameCategory = (id, name) => list => list.map(item => (item.id === id ? { ...item, name } : item))
const deleteCategory = id => list => list.filter(item => item.id !== id)
const setBoardInCategory = (id, boardId, on) => list => list.map(item => {
  if (item.id !== id) return item
  const has = item.boards.includes(boardId)
  if (on === has) return item
  return { ...item, boards: on ? [...item.boards, boardId] : item.boards.filter(b => b !== boardId) }
})
const categoryErrorText = error => (styleErrorCode(error) === 'style_category_exists'
  ? 'A category with this name already exists'
  : error && error.reload ? error.message : styleErrorText(error, 'Categories could not be saved'))

// WP8 B2: one applied style (also what is stored per project): board id,
// title, the board's style text, the text of its block in the prompt (the
// artist's edit, else the style text) and whether it is on.
const STYLE_TEXT_MAX = 8000
const IMAGE_STYLES_MAX = 24
const styleItem = raw => {
  if (!raw || typeof raw.id !== 'string' || !raw.id || typeof raw.style !== 'string') return null
  const style = raw.style.replace(/\s+$/, '').slice(0, STYLE_TEXT_MAX)
  if (!style.trim()) return null
  const text = typeof raw.text === 'string' && raw.text.trim() ? raw.text.trim().slice(0, STYLE_TEXT_MAX) : style
  return { id: raw.id.slice(0, 80), title: String(raw.title || '').slice(0, 160), style, text, on: raw.on !== false }
}

// E8: the style list a run was made with, keyed by the exact prompt it sent
// (the blocks are in that prompt), so "Use these settings" can bring the
// list back. The run record does not hold it; /submit stays as it is.
// Bounded, newest last; renderer-local like the applied list itself.
const IMAGE_RUN_STYLES_KEY = 'filmSuite.image.runStyles'
const IMAGE_RUN_STYLES_MAX = 300
const runStylesKey = prompt => String(prompt || '').trim()
const runStylesNote = (store, prompt, list) => {
  const key = runStylesKey(prompt)
  const all = Array.isArray(store) ? store.filter(entry => entry && entry.prompt !== key) : []
  const kept = (Array.isArray(list) ? list : []).map(styleItem).filter(Boolean).slice(0, IMAGE_STYLES_MAX)
  if (!key || !kept.some(item => item.on)) return all.slice(-IMAGE_RUN_STYLES_MAX)
  return [...all, { prompt: key, styles: kept }].slice(-IMAGE_RUN_STYLES_MAX)
}
const runStylesFind = (store, prompt) => {
  const key = runStylesKey(prompt)
  const entry = Array.isArray(store) && key ? store.find(item => item && item.prompt === key) : null
  return entry && Array.isArray(entry.styles) ? entry.styles.map(styleItem).filter(Boolean) : null
}

export {
  FAVOURITES_ID, IMAGE_RUN_STYLES_KEY, IMAGE_STYLES_MAX, runStylesFind, runStylesNote, STYLE_NAME_MAX, addCategory, cachedCategories, cachedSearch, categoryErrorText, categoryName, changeCategories, deleteCategory, isStyleConflict,
  onThumbs, prefetchStyles, readCategories, readStyleDetail, renameCategory, requestThumbs, searchStyles, setBoardInCategory, styleErrorText, styleItem, thumbOf
};
