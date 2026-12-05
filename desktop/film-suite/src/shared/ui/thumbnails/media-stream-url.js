// Migrated declarations: original text and comments preserved.
import { KEYFRAME_DRAG_TYPE, MAX_CACHED_THUMBS, MAX_REFRAME_EDGE, RATIO_VALUES } from "../../util/constants.js";
import { dragTypes, isUrl } from "../../util/paths/is-url.js";
import { leafRest, readGrantedDataUrl } from "../../api/sdk-doors.js";
import { $shootMediaFolders } from "../../api/state.js";
import { useEffect, useState } from "../../util/react.js";
import { GlyphSpinner, Tip, cn, icons } from "@hermes/plugin-sdk";
import { jsx } from "react/jsx-runtime";


/** The shell's streaming scheme (registered by the desktop main process): it
 *  serves a local file with Range support, so a finished clip plays and seeks
 *  in place instead of being copied through a data URL. */
const mediaStreamUrl = path =>
  `hermes-media://stream/${encodeURIComponent(String(path || '').replace(/^file:\/\//i, ''))}`
/** A file OR a dragged link — both resolve to something we can submit. */
const dropHasMedia = event => {
  const types = dragTypes(event)
  return types.includes('Files') || types.includes('text/uri-list')
}
const dropHasKeyframe = event => dragTypes(event).includes(KEYFRAME_DRAG_TYPE)

// -- thumbnails ---------------------------------------------------------------

// path -> data URL ('' means "tried and can't preview"). Bounded so a long
// session of picking files can't grow unboundedly.
const thumbCache = new Map()

function cacheThumb(key, value) {
  if (thumbCache.size >= MAX_CACHED_THUMBS) thumbCache.delete(thumbCache.keys().next().value)
  thumbCache.set(key, value)
}

const dimsCache = new Map()

/** The displayable src for a source: URLs pass through, local paths are read
 *  through the Hermes SDK (ctx.files.readDataUrl, 16 MiB at most) when they lie
 *  in a folder the artist granted Continuo; anything else has no preview ('').
 *  Shares thumbCache with the previews, so a still is read off disk once however
 *  many times it gets looked at. A miss is not cached: a folder granted later
 *  shows the picture on the next look. */
async function imageSrc(source) {
  if (isUrl(source)) return source
  if (thumbCache.has(source)) return thumbCache.get(source) || ''
  const url = await readGrantedDataUrl(source)
  if (url) cacheThumb(source, url)
  return url
}

// A preview of a picture outside every granted folder: the plugin's own POST /media/thumb (the folder grid's route,
// a JPEG of at most 384 px) reads it when it lies in one of the project's approved folders. Previews and shape
// measuring only; a reframe needs the full picture (imageSrc).
const PREVIEW_SIZE = 384
// The folders part of the request (project/context/request-context.js), set by that module when it loads: a static
// import from here closes a module cycle through the catalog (thumbnails <- catalog slots <- project keys).
let previewContext = roots => ({ approved_roots: [...roots] })
const setPreviewContext = fn => { if (typeof fn === 'function') previewContext = fn }
async function previewSrc(source) {
  const full = await imageSrc(source)
  if (full || isUrl(source) || !source) return full
  const key = 'preview:' + PREVIEW_SIZE + ':' + source
  if (thumbCache.has(key)) return thumbCache.get(key) || ''
  const folders = $shootMediaFolders.get()
  const roots = folders && Array.isArray(folders.roots) ? folders.roots : []
  try {
    const payload = await leafRest('/media/thumb', { method: 'POST', body: { path: source, ...previewContext(roots), size: PREVIEW_SIZE, format: 'data_url' }, timeoutMs: 30_000 })
    const url = payload && typeof payload.data_url === 'string' && /^data:image\//.test(payload.data_url) ? payload.data_url : ''
    if (url) cacheThumb(key, url)
    return url
  } catch {
    return ''
  }
}

function decodeImage(src) {
  return new Promise(resolve => {
    if (!src) {
      resolve(null)
      return
    }
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = src
  })
}

/** Pixel dimensions, cached for the session. Stills arrive from wherever the
 *  artist drew them, so the panel cannot assume a shape — it has to look. */
async function measureImage(source) {
  if (dimsCache.has(source)) return dimsCache.get(source)
  const img = await decodeImage(await previewSrc(source))
  const dims = img && img.naturalWidth ? { w: img.naturalWidth, h: img.naturalHeight } : null
  if (dims) dimsCache.set(source, dims)
  return dims
}

// Lane w39-p4-fix: the pixels a reframe is baked from. Inside a granted folder the full picture (ctx.files.readDataUrl,
// 16 MiB at most); otherwise, or over 16 MiB, the plugin's own POST /media/thumb at the reframe edge (it reads the
// project's approved folders, as the submit does, and never scales a picture up). '' when neither can read it.
async function reframeSrc(source) {
  const full = await imageSrc(source)
  if (full || isUrl(source) || !source) return full
  const key = 'reframe:' + MAX_REFRAME_EDGE + ':' + source
  if (thumbCache.has(key)) return thumbCache.get(key) || ''
  const folders = $shootMediaFolders.get()
  const roots = folders && Array.isArray(folders.roots) ? folders.roots : []
  try {
    const payload = await leafRest('/media/thumb', { method: 'POST', body: { path: source, ...previewContext(roots), size: MAX_REFRAME_EDGE, reframe: true, format: 'data_url' }, timeoutMs: 60_000 })
    const url = payload && typeof payload.data_url === 'string' && /^data:image\//.test(payload.data_url) ? payload.data_url : ''
    if (url) cacheThumb(key, url)
    return url
  } catch {
    return ''
  }
}

/** Redraw a still into the output frame: `fill` covers and centre-crops, `fit`
 *  letterboxes on black. Returns a data: URL — image_source.py accepts those,
 *  so a reframe never has to write a file anywhere. An empty string means "could
 *  not": the Video page then blocks Generate for that keyframe (use-shoot-validation.js)
 *  rather than send the unframed picture under a Crop / Pad choice. */
async function reframeImage(source, fit, ratio) {
  const target = RATIO_VALUES[ratio]
  if (!target || fit === 'original') return ''
  const img = await decodeImage(await reframeSrc(source))
  if (!img || !img.naturalWidth) return ''
  const w = img.naturalWidth
  const h = img.naturalHeight
  const wide = target > w / h
  // Crop takes the largest target-shaped rectangle that fits INSIDE the still;
  // pad takes the smallest one that contains it. Either way the frame is
  // derived from the still's own resolution, so nothing is ever scaled up.
  const boxW = fit === 'fill' ? (wide ? w : h * target) : wide ? h * target : w
  const boxH = fit === 'fill' ? (wide ? w / target : h) : wide ? h : w / target
  const scale = Math.min(1, MAX_REFRAME_EDGE / Math.max(boxW, boxH))
  const outW = Math.max(1, Math.round(boxW * scale))
  const outH = Math.max(1, Math.round(boxH * scale))
  const canvas = document.createElement('canvas')
  canvas.width = outW
  canvas.height = outH
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, outW, outH)
  ctx.drawImage(img, (outW - w * scale) / 2, (outH - h * scale) / 2, w * scale, h * scale)
  try {
    return canvas.toDataURL('image/jpeg', 0.92)
  } catch (error) {
    // A tainted canvas cannot be exported: the bake failed ('').
    return ''
  }
}

/** Resolve a path or URL to something an <img> can show. */
function useThumbnail(source) {
  const value = String(source || '').trim()
  const [state, setState] = useState(() => (value ? 'loading' : 'empty'))
  const [src, setSrc] = useState('')

  useEffect(() => {
    if (!value) {
      setState('empty')
      setSrc('')
      return
    }
    if (isUrl(value)) {
      setState('ready')
      setSrc(value)
      return
    }
    if (thumbCache.has(value)) {
      const hit = thumbCache.get(value)
      setState(hit ? 'ready' : 'none')
      setSrc(hit || '')
      return
    }
    let live = true
    setState('loading')
    setSrc('')
    void previewSrc(value).then(url => {
      if (!live) return
      setState(url ? 'ready' : 'none')
      setSrc(url || '')
    })
    return () => {
      live = false
    }
  }, [value])

  return { state, src }
}

/** Fixed-size preview box. Doubles as the "choose a file" affordance. */
function MediaThumb({ source, fallbackIcon, onPick, label, className, imgClassName }) {
  const { state, src } = useThumbnail(source)
  const Fallback = fallbackIcon || icons.ImageIcon

  const inner =
    state === 'ready'
      ? jsx('img', { src, alt: '', className: cn('size-full rounded-[3px]', imgClassName || 'object-cover') })
      : state === 'loading'
        ? jsx(GlyphSpinner, { ariaLabel: 'Loading preview', className: 'text-[0.6875rem]' })
        : jsx(Fallback, { className: 'size-4 text-(--ui-text-quaternary)' })

  const box = jsx(onPick ? 'button' : 'div', {
    ...(onPick ? { type: 'button', onClick: onPick, 'aria-label': label } : {}),
    className: cn(
      'grid shrink-0 place-items-center overflow-hidden rounded-[3px] border border-(--fw-line) bg-(--fw-track)',
      onPick && 'cursor-pointer hover:border-(--fw-line-strong)',
      className
    ),
    children: inner
  })

  return label ? jsx(Tip, { label, children: box }) : box
}

export { MediaThumb, cacheThumb, decodeImage, dimsCache, dropHasKeyframe, dropHasMedia, imageSrc, measureImage, mediaStreamUrl, previewSrc, reframeImage, setPreviewContext, thumbCache, useThumbnail };
