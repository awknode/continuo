// Migrated declarations: original text and comments preserved.
import { canRevealPath, rest } from "../../shared/api/runtime.js";
import { $mediaProbes, $shootMediaFolders, $shootTakesReferences } from "../../shared/api/state.js";
import { fimNumberText } from "../../shared/ui/primitives/slider.js";
import { cacheThumb, imageSrc, mediaStreamUrl, previewSrc, thumbCache } from "../../shared/ui/thumbnails/media-stream-url.js";
import { CONTINUATION_MAX_SECONDS, MAX_CONTINUATION_BYTES } from "../../shared/util/constants.js";
import { basename, formatBytes, parentPath } from "../../shared/util/paths/is-url.js";
import { useEffect, useRef, useState } from "../../shared/util/react.js";
import { formatMediaAuditTime } from "../../shoot/continuation-prepare/format-media-audit-time.js";
import { $shootModelPick, foreignContinuationBlock } from "../../catalog/continuation-policy.js";
import { cn, relativeTime, useValue } from "@hermes/plugin-sdk";
import React from "react";
import { jsx, jsxs } from "react/jsx-runtime";
import { isOffline, mediaOfflineGlyph } from "./media-offline.js";
import { requestContext } from "../../project/context/request-context.js";
import { FwIcon } from "../../shared/ui/icons.js";


// --- Your folders: files in the folders the artist approved ----------------
// The list, the approvals and every action belong to the ONE Shoot workbench
// (shootMediaApi / $shootMediaFolders); these components only show them.
const mediaFileOf = asset => ({ ...asset, id: asset.path, source: 'file', label: asset.name || basename(asset.path) })
const mediaFileSeconds = file => (Number.isFinite(Number(file.duration)) && Number(file.duration) > 0 ? Number(file.duration) : 0)
const mediaSecondsText = seconds => `${fimNumberText(Math.round(seconds * 10) / 10)} s`
// The same limits the old Media tab's "usable for continuation" filter used.
// A bounded listing carries a video's length only when it was read before;
// until /media/probe answers, the answer is "checking" (never a wrong "no").
function mediaFileContinuation(file) {
  if (!file || file.kind !== 'video') return { state: 'no', why: [] }
  const seconds = mediaFileSeconds(file)
  const why = []
  if (seconds && seconds > CONTINUATION_MAX_SECONDS) why.push(`longer than ${CONTINUATION_MAX_SECONDS} s`)
  if (!(Number(file.bytes) <= MAX_CONTINUATION_BYTES)) why.push(`larger than ${formatBytes(MAX_CONTINUATION_BYTES)}`)
  if (why.length) return { state: 'no', why }
  if (seconds) return { state: 'yes', why }
  return { state: file.probe === 'failed' ? 'unknown' : 'checking', why }
}
const mediaFileContinues = file => mediaFileContinuation(file).state === 'yes'
const mediaFileWhen = (file, now) => {
  const ms = Number(file.modified) * 1000
  return Number.isFinite(ms) && ms > 0 ? relativeTime(ms, Math.max(now, ms)) : ''
}
// short: the tile line; else the detail line ("modified 3 days ago").
const mediaFileLine = (file, now, short = false) => {
  const when = mediaFileWhen(file, now)
  const seconds = mediaFileSeconds(file)
  return [
    file.kind === 'video' ? 'Video' : 'Picture',
    !short && file.kind === 'video' ? (seconds ? mediaSecondsText(seconds) : file.probe === 'checking' ? '…' : '') : '',
    formatBytes(file.bytes),
    when ? (short ? when : `modified ${when}`) : ''
  ].filter(Boolean).join(' · ')
}
const mediaFileFolder = file => basename(parentPath(file.path)) || parentPath(file.path)
// Where a file sits, said relative to the folder the artist added: "big-a" at
// the top, "big-a › shots" deeper. A long path keeps both ends and loses the
// middle ("big-a › … › night"); the tile title carries the full path.
const MEDIA_WHERE_MAX = 28
function mediaCutMiddle(text, max) {
  if (text.length <= max) return text
  const keep = max - 1
  const head = Math.ceil(keep / 2)
  return text.slice(0, head) + '…' + text.slice(text.length - (keep - head))
}
function mediaFileWhere(file, roots) {
  const norm = value => String(value || '').trim().replace(/\\/g, '/').replace(/\/+$/, '')
  const dir = norm(parentPath(file.path))
  const lower = dir.toLowerCase()
  const root = (Array.isArray(roots) ? roots : []).map(norm)
    .filter(entry => entry && (lower === entry.toLowerCase() || lower.startsWith(entry.toLowerCase() + '/')))
    .sort((a, b) => b.length - a.length)[0]
  if (!root) return mediaCutMiddle(mediaFileFolder(file), MEDIA_WHERE_MAX)
  const parts = [basename(root) || root, ...dir.slice(root.length).split('/').filter(Boolean)]
  const full = parts.join(' › ')
  if (full.length <= MEDIA_WHERE_MAX) return full
  // Keep the separators: the added folder, then "…", then the end of the
  // deepest folder's name.
  const head = parts.length > 2 ? `${parts[0]} › … › ` : `${parts[0]} › `
  const last = parts[parts.length - 1]
  if (head.length + last.length <= MEDIA_WHERE_MAX) return head + last
  const room = MEDIA_WHERE_MAX - head.length - 1
  return room >= 4 ? head + '…' + last.slice(last.length - room) : mediaCutMiddle(full, MEDIA_WHERE_MAX)
}
function mediaProbeFile(path) {
  if (!path || $mediaProbes.get()[path] || !rest) return
  $mediaProbes.set({ ...$mediaProbes.get(), [path]: { state: 'checking' } })
  const folders = $shootMediaFolders.get()
  const roots = folders && Array.isArray(folders.roots) ? folders.roots : []
  const settle = value => $mediaProbes.set({ ...$mediaProbes.get(), [path]: value })
  Promise.resolve()
    .then(() => rest('/media/probe', { method: 'POST', body: { path, ...requestContext(roots) }, timeoutMs: 60_000 }))
    .then(payload => {
      const seconds = payload && !payload.error ? Number(payload.duration) : NaN
      settle(Number.isFinite(seconds) && seconds > 0 ? { state: 'known', duration: seconds, bytes: Number(payload.bytes) || undefined } : { state: 'failed' })
    })
    .catch(() => settle({ state: 'failed' }))
}
// The file with its probed length merged in; probe: 'checking' | 'failed' | undefined.
function useProbedFile(file) {
  const probes = useValue($mediaProbes)
  const path = file && file.kind === 'video' && typeof file.path === 'string' ? file.path : ''
  const needs = Boolean(path) && !mediaFileSeconds(file)
  useEffect(() => { if (needs) mediaProbeFile(path) }, [path, needs])
  if (!file || !needs) return file
  const probe = probes[path]
  if (probe && probe.state === 'known') return { ...file, duration: probe.duration, bytes: Number(file.bytes) > 0 ? file.bytes : probe.bytes }
  return { ...file, probe: probe && probe.state === 'failed' ? 'failed' : 'checking' }
}

// null while reading, '' when the picture cannot be shown, else a data URL.
function useLocalPicture(file) {
  const path = file && file.kind === 'image' && typeof file.path === 'string' ? file.path : ''
  const [src, setSrc] = useState(null)
  useEffect(() => {
    let live = true
    setSrc(null)
    if (!path) return undefined
    void previewSrc(path).then(url => { if (live) setSrc(url || '') })
    return () => { live = false }
  }, [path])
  return src
}

// Grid thumbnails of "Your folders" load only near the viewport, at most
// MEDIA_THUMB_CONCURRENCY at once (thousands of full pictures at once froze
// the app). A tile that leaves before its turn drops out of the line.
const MEDIA_FILE_PAGE = 120
const MEDIA_THUMB_CONCURRENCY = 6
const MEDIA_THUMB_MARGIN = '240px 0px'
const mediaThumbLine = { active: 0, waiting: [] }
// Small thumbnails: POST /media/thumb (size 256) first. The route is new; an
// older backend has none (404/405), and a reply the host cannot carry (a raw
// JPEG through the JSON-only plugin door) counts the same. Then the session
// falls back ONCE to reading the picture itself, without asking again. While
// the first answer is pending, the other tiles wait for it (one failing call,
// not six). Three pictures in a row without a thumbnail (no picture library
// on the backend) also end the attempts.
const MEDIA_THUMB_SIZE = 256
const mediaThumbRoute = { state: 'unknown', pending: null, misses: 0, calls: 0 }
const mediaThumbReply = payload => {
  if (typeof payload === 'string' && /^data:image\//.test(payload)) return payload
  if (payload && typeof payload === 'object') {
    const url = payload.data_url || payload.dataUrl || payload.url
    if (typeof url === 'string' && /^data:image\//.test(url)) return url
  }
  return ''
}
async function mediaThumbAsk(path) {
  const folders = $shootMediaFolders.get()
  const roots = folders && Array.isArray(folders.roots) ? folders.roots : []
  mediaThumbRoute.calls += 1
  try {
    const payload = await rest('/media/thumb', { method: 'POST', body: { path, ...requestContext(roots), size: MEDIA_THUMB_SIZE, format: 'data_url' }, timeoutMs: 30_000 })
    const url = mediaThumbReply(payload)
    if (url) return { kind: 'ok', url }
    if (payload && typeof payload === 'object' && /thumbnail unavailable/i.test(String(payload.error || ''))) return { kind: 'file' }
    return { kind: 'route' }
  } catch (error) {
    const text = String((error && error.message) || error || '')
    const status = Number(error && error.statusCode)
    if (/thumbnail unavailable/i.test(text)) return { kind: 'file' }
    if (status === 403 || /\b403\b/.test(text)) return { kind: 'denied' }
    if (status === 404 || status === 405 || /\b40[45]\b|Not Found|Method Not Allowed|Invalid JSON/i.test(text)) return { kind: 'route' }
    return { kind: 'error' }
  }
}
async function mediaThumbSrc(path) {
  const key = 'thumb:' + MEDIA_THUMB_SIZE + ':' + path
  if (thumbCache.has(key)) return thumbCache.get(key) || ''
  while (mediaThumbRoute.state === 'unknown' && mediaThumbRoute.pending) await mediaThumbRoute.pending.catch(() => null)
  // A clip has no local fallback (the shell reads pictures only): no poster = the tile's video glyph.
  const clip = /\.(mp4|mov|m4v|mkv|webm)$/i.test(String(path))
  const fallback = () => (clip ? '' : imageSrc(path))
  if (mediaThumbRoute.state === 'no' || !rest) return fallback()
  const asking = mediaThumbAsk(path)
  if (mediaThumbRoute.state === 'unknown') mediaThumbRoute.pending = asking.then(() => { mediaThumbRoute.pending = null })
  const answer = await asking
  if (answer.kind === 'ok') {
    mediaThumbRoute.state = 'yes'
    mediaThumbRoute.misses = 0
    cacheThumb(key, answer.url)
    return answer.url
  }
  if (answer.kind === 'route') { mediaThumbRoute.state = 'no'; return fallback() }
  if (answer.kind === 'denied') return ''
  if (answer.kind === 'file' && !clip && mediaThumbRoute.state !== 'yes') {
    mediaThumbRoute.misses += 1
    if (mediaThumbRoute.misses >= 3) mediaThumbRoute.state = 'no'
  }
  return fallback()
}
function mediaThumbPump() {
  while (mediaThumbLine.active < MEDIA_THUMB_CONCURRENCY && mediaThumbLine.waiting.length) {
    const job = mediaThumbLine.waiting.shift()
    if (job.dropped) continue
    mediaThumbLine.active += 1
    job.started = true
    Promise.resolve()
      .then(() => mediaThumbSrc(job.path))
      .catch(() => '')
      .then(url => {
        mediaThumbLine.active -= 1
        if (!job.dropped) job.done(url || '')
        mediaThumbPump()
      })
  }
}
function mediaThumbRequest(path, done) {
  const job = { path, done, dropped: false, started: false }
  mediaThumbLine.waiting.push(job)
  mediaThumbPump()
  return () => {
    job.dropped = true
    if (!job.started) mediaThumbLine.waiting = mediaThumbLine.waiting.filter(entry => entry !== job)
  }
}

// MED-101 (w41-safe): a picture whose bytes do not decode (a damaged file, text under a picture's name in a granted
// folder: the host's read hands back its bytes as a data URL unchecked) shows the house placeholder, never the
// browser's broken-image icon. Remembered per src for the session, so a revisit never flashes the broken icon.
const brokenThumbs = new Set()

function MediaFileThumb({ file }) {
  const ref = useRef(null)
  // p5d-med item 3: a clip asks /media/thumb too (its poster frame, cached by the backend); no grey block.
  const path = (file.kind === 'image' || file.kind === 'video') && typeof file.path === 'string' ? file.path : ''
  const [near, setNear] = useState(false)
  const [src, setSrc] = useState(null)
  useEffect(() => {
    setSrc(null)
    setNear(false)
    const node = ref.current
    if (!path || !node) return undefined
    if (typeof IntersectionObserver === 'undefined') { setNear(true); return undefined }
    const scroller = node.closest('.fsp-m-grid') || null
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) setNear(true)
    }, { root: scroller, rootMargin: MEDIA_THUMB_MARGIN })
    observer.observe(node)
    return () => observer.disconnect()
  }, [path])
  useEffect(() => {
    if (!path || !near) return undefined
    return mediaThumbRequest(path, url => setSrc(url))
  }, [path, near])
  // No <video> in the grid: the poster frame (ffmpeg, 10 % in) as a picture; the player is in the detail.
  const [broken, setBroken] = useState(false)
  useEffect(() => { setBroken(Boolean(src && brokenThumbs.has(src))) }, [src])
  if (src && !broken) return jsx('img', { ref, className: 'fsp-m-img', src, alt: file.label, draggable: false, 'data-near': 'true', 'data-poster': file.kind === 'video' ? 'true' : undefined,
    onError: () => { brokenThumbs.add(src); setBroken(true) } })
  if (src && broken) return jsx('span', { ref, className: 'fsp-thumb-empty', 'data-testid': 'media-file-unreadable', 'data-near': 'true', 'aria-label': file.label, children: 'Unavailable' })
  // A clip without a poster (an old backend, an unreadable file): a neutral video glyph, never a grey block.
  if (file.kind === 'video' && !src) return jsx('span', { ref, className: 'fsp-thumb-empty', 'data-testid': 'media-file-clipglyph', 'aria-hidden': 'true', children: jsx('svg', { viewBox: '0 0 24 24', width: 24, height: 24, fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, children: [jsx('rect', { x: 3.5, y: 6.5, width: 12, height: 11, rx: 1 }, 'r'), jsx('path', { d: 'M15.5 10.5l5-3v9l-5-3' }, 'p')] }) })
  return jsx('span', { ref, className: 'fsp-thumb-empty', 'data-near': near ? 'true' : 'false', children: src === '' ? 'Unavailable' : near ? '…' : '' })
}

function MediaFilePreview({ file }) {
  const src = useLocalPicture(file)
  if (file.kind === 'video') return jsx('video', { key: file.path, src: mediaStreamUrl(file.path), controls: true, playsInline: true, preload: 'metadata', 'data-testid': 'media-file-video', 'aria-label': file.label })
  if (src) return jsx('img', { src, alt: file.label, draggable: false, 'data-testid': 'media-file-img' })
  return jsx('span', { className: 'fsp-thumb-empty', children: src === '' ? 'Picture unavailable' : 'Loading…' })
}

// The actions of the old Media tab, for one file: they call the SAME
// workbench handlers (through the page) and land in Shoot.
// w15-shell MED-051: in the large view the actions are ghost icon buttons (DESIGN.md Controls: Ghost icon `.fw-btn-icon`,
// borderless, square, tooltip = action); the action's words stay for screen readers and in the tooltip.
function mediaActionButton(icons, { key, icon, className, children, title, ...rest }) {
  if (!icons) return jsx('button', { type: 'button', className, title, ...rest, children }, key)
  return jsxs('button', { type: 'button', className: 'fw-btn fw-btn-ghost fw-btn-icon fsp-lb-act', title, 'aria-label': rest['aria-label'] || children, ...rest, children: [jsx(FwIcon, { name: icon }, 'i'), jsx('span', { className: 'fw-sr', children }, 't')] }, key)
}

function MediaFileActions({ file, onAction, onOpenLarge, prefix = 'media-file', icons = false }) {
  const canReveal = canRevealPath()
  // A Shoot model with References takes the picture as a reference.
  const toReferences = useValue($shootTakesReferences)
  const cont = mediaFileContinuation(file)
  const tooLong = file.kind === 'video' && cont.state === 'no'
  // Lane w12-o-shoot-cut item 5 (M-203): the chosen Shoot model decides (catalog data) whether a foreign clip continues.
  const modelPick = useValue($shootModelPick)
  const notThisModel = file.kind === 'video' && cont.state === 'yes' ? foreignContinuationBlock(undefined, modelPick && modelPick.providerId) : null
  const why = cont.why
  // Length not known yet: the action shows, disabled, and says why; it turns
  // on (or into the reason why not) as soon as the length is read.
  const waitTitle = cont.state === 'checking' ? 'Checking the video length…' : `Video length could not be read (Continue takes up to ${CONTINUATION_MAX_SECONDS} s)`
  return jsxs(React.Fragment, { children: [
    jsxs('div', { className: 'fsp-m-actions', 'data-testid': prefix + '-actions', children: [
      file.kind === 'image'
        ? mediaActionButton(icons, { key: 'of', icon: 'video', className: 'fsp-m-btn is-primary fw-b', 'data-testid': prefix + '-opening-frame', title: toReferences ? 'Add to References in Video (prompt kept)' : 'Use as opening frame in Video (prompt kept)', onClick: () => onAction('image', file), children: toReferences ? 'Use in Video' : 'Use as opening frame' })
        : null,
      file.kind === 'image'
        ? mediaActionButton(icons, { key: 'kf', icon: 'kf', className: 'fsp-m-btn fw-b', 'data-testid': prefix + '-keyframe', title: 'Put on the next free keyframe in Video (prompt kept)', onClick: () => onAction('keyframe', file), children: 'Add as keyframe' })
        : null,
      file.kind === 'video' && cont.state === 'yes' && notThisModel
        ? mediaActionButton(icons, { key: 'co', icon: 'cont', className: 'fsp-m-btn is-primary fw-b', 'data-testid': prefix + '-continue', 'data-why': 'model', disabled: true, title: notThisModel, 'aria-label': `Continue from this video (${notThisModel})`, children: 'Continue from this video' })
        : null,
      file.kind === 'video' && cont.state === 'yes' && !notThisModel
        ? mediaActionButton(icons, { key: 'co', icon: 'cont', className: 'fsp-m-btn is-primary fw-b', 'data-testid': prefix + '-continue', title: 'Continue this video on the Video page (prompt kept)', onClick: () => onAction('continuation', file), children: 'Continue from this video' })
        : null,
      file.kind === 'video' && (cont.state === 'checking' || cont.state === 'unknown')
        ? mediaActionButton(icons, { key: 'co', icon: 'cont', className: 'fsp-m-btn is-primary fw-b', 'data-testid': prefix + '-continue', 'data-wait': cont.state, disabled: true, title: waitTitle, 'aria-label': `Continue from this video (${cont.state === 'checking' ? 'checking the video length' : 'length unknown'})`, children: 'Continue from this video' })
        : null,
      onOpenLarge ? mediaActionButton(icons, { key: 'ol', icon: 'expand', className: 'fsp-m-btn fw-b', 'data-testid': prefix + '-large', title: 'Large view (← → files)', onClick: onOpenLarge, children: 'Open large' }) : null,
      canReveal ? mediaActionButton(icons, { key: 'rv', icon: 'reveal', className: 'fsp-m-btn fw-b', 'data-testid': prefix + '-reveal', title: 'Show this file in its folder', onClick: () => onAction('reveal', file), children: 'Show in folder' }) : null
    ] }, 'a'),
    notThisModel
      ? jsx('p', { className: 'fsp-m-hint', 'data-testid': prefix + '-continue-why', children: `${notThisModel}.` }, 'cw')
      : null,
    tooLong
      ? jsx('p', { className: 'fsp-m-hint', 'data-testid': prefix + '-nocontinue', children: `Continue takes videos up to ${CONTINUATION_MAX_SECONDS} s and ${formatBytes(MAX_CONTINUATION_BYTES)}; this one is ${why.join(' and ')}.` }, 'n')
      : null,
    file.kind === 'video' && (cont.state === 'checking' || cont.state === 'unknown')
      ? jsx('p', { className: 'fsp-m-hint', 'data-testid': prefix + '-continue-wait', role: 'status', children: cont.state === 'checking' ? 'Checking the video length…' : `The length could not be read; Continue takes videos up to ${CONTINUATION_MAX_SECONDS} s.` }, 'w')
      : null
  ] })
}

function MediaFileDetail({ file: listed, now, onAction, onOpenLarge, onClose }) {
  const file = useProbedFile(listed)
  if (!file) {
    return jsx('aside', { className: 'fsp-m-detail is-empty', 'data-testid': 'media-detail', 'data-source': 'file', children: jsx('p', { className: 'fsp-m-hint', children: 'No file selected' }) })
  }
  return jsxs('aside', { className: 'fsp-m-detail', 'data-testid': 'media-detail', 'data-source': 'file', 'data-kind': file.kind, 'aria-label': 'Details', children: [
    jsxs('div', { className: 'fsp-m-dhead', children: [
      jsx('div', { className: cn('fsp-m-prev', file.kind === 'video' && 'is-video'), 'data-testid': 'media-preview', children: jsx(MediaFilePreview, { file }) }, 'p'),
      jsxs('div', { className: 'fsp-m-dtitle', children: [
        jsx('h3', { className: 'fsp-m-title select-text', 'data-testid': 'media-file-title', 'data-user-text': 'name', title: file.label, children: file.label }, 't'),
        jsx('span', { className: 'fsp-m-meta', 'data-testid': 'media-file-meta', 'data-probe': file.probe || (file.kind === 'video' ? 'known' : undefined), children: mediaFileLine(file, now) }, 'm'),
        jsx('span', { className: 'fsp-m-meta fsp-m-fpath', 'data-user-text': 'path', title: parentPath(file.path), children: parentPath(file.path) }, 'f')
      ] }, 'tt'),
      onClose ? jsx('button', { type: 'button', className: 'fsp-m-close fw-b', 'data-testid': 'media-detail-close', 'aria-label': 'Close details', title: 'Close details', onClick: onClose, children: '✕' }, 'x') : null
    ] }, 'head'),
    jsx(MediaFileActions, { file, onAction, onOpenLarge }, 'act')
  ] })
}

// The approved folders, one pill each (full path and when it was added in the
// title; folders Music added carry a Music tag), remove with a confirmation
// that says what happens, and the recent removals. More than 8: "+N more".
const MEDIA_FOLDER_PILLS = 8
// A plain folder outline (the SDK's icon set has only an open folder, which
// reads as "open this").
const mediaFolderGlyph = () => jsx('svg', { className: 'fsp-m-fold-i', viewBox: '0 0 16 16', width: 15, height: 15, 'aria-hidden': 'true', focusable: 'false', 'data-testid': 'media-folder-glyph',
  children: jsx('path', { d: 'M1.75 3.25h4.1l1.5 1.6h6.9v7.9H1.75z', fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinejoin: 'round' }) })
// The one "remove this folder" confirm (folder bar ✕ and the library sidebar's Remove folder…, w39-face 9).
function MediaFolderConfirm({ root, onRemove, onCancel }) {
  return jsxs('div', { className: 'fsp-m-fold-confirm', role: 'group', 'aria-label': 'Remove folder', 'data-testid': 'media-folder-confirm', 'data-root': root, children: [
    jsxs('span', { children: ['Stop using ', jsx('b', { 'data-user-text': 'folder', children: basename(root) || root }, 'b'), '? The files stay where they are; Continuo stops reading them.'] }, 't'),
    jsx('button', { type: 'button', className: 'fsp-m-btn is-danger fw-b', 'data-testid': 'media-folder-remove-yes', onClick: () => onRemove(root), children: 'Stop using' }, 'y'),
    jsx('button', { type: 'button', className: 'fsp-m-btn is-ghost fw-b', 'data-testid': 'media-folder-remove-no', onClick: onCancel, children: 'Cancel' }, 'n')
  ] })
}
function MediaFolderBar({ folders, now, confirmRoot, onAskRemove, onRemove, onCancel, offline = [] }) {
  const roots = folders.roots
  const addedAt = folders.addedAt || {}
  const music = folders.music && typeof folders.music === 'object' ? folders.music : {}
  const removed = (Array.isArray(folders.removed) ? folders.removed : []).slice(0, 3)
  const [allShown, setAllShown] = useState(false)
  const shownRoots = allShown || roots.length <= MEDIA_FOLDER_PILLS ? roots : roots.slice(0, MEDIA_FOLDER_PILLS)
  const hidden = roots.length - shownRoots.length
  const when = at => { const ms = Date.parse(at); return Number.isFinite(ms) ? relativeTime(ms, Math.max(now, ms)) : 'time not recorded' }
  return jsxs('section', { className: 'fsp-m-folders', 'data-testid': 'media-folders', 'aria-label': 'Your folders', children: [
    jsxs('ul', { className: 'fsp-m-fl', children: [...shownRoots.map(root => {
      const at = addedAt[root]
      const song = typeof music[root] === 'string' ? music[root] : ''
      const origin = song ? `Added for Music: ${song}` : at ? `Added ${formatMediaAuditTime(at)}` : 'Added before changes were recorded'
      // Lane p13b-med item 2: an offline folder (unplugged drive) keeps its row, marked like Resolve's "Media offline".
      const gone = isOffline(offline, root)
      return jsxs('li', { className: cn('fsp-m-fold', song && 'is-music'), 'data-testid': 'media-folder', 'data-root': root, 'data-origin': song ? 'music' : 'artist', 'data-state': gone ? 'offline' : 'online', title: gone ? `Offline · ${root}` : `${root}\n${origin}`, children: [
        gone ? jsx(mediaOfflineGlyph, {}, 'i') : jsx(mediaFolderGlyph, {}, 'i'),
        jsx('span', { className: 'fsp-m-fold-n', 'data-user-text': 'folder', children: basename(root) || root }, 'n'),
        gone ? jsx('span', { className: 'fw-sr', children: ' · offline' }, 'o') : null,
        song ? jsx('span', { className: 'fsp-m-fold-tag', 'data-testid': 'media-folder-music', children: 'Music' }, 'm') : null,
        jsx('button', { type: 'button', className: 'fsp-m-fold-x', 'data-testid': 'media-folder-remove', 'aria-label': `Stop using ${basename(root) || root}`, title: 'Remove folder (files stay on disk)', 'aria-expanded': confirmRoot === root, onClick: () => onAskRemove(root), children: [
          jsx('span', { 'aria-hidden': 'true', children: '✕' }, 'g'),
          jsx('span', { className: 'fsp-m-fold-xt', 'data-testid': 'media-folder-remove-text', children: 'Stop using' }, 't')
        ] }, 'x')
      ] }, root)
    }),
    hidden > 0 || (allShown && roots.length > MEDIA_FOLDER_PILLS)
      ? jsx('li', { className: 'fsp-m-fold-more', children: jsx('button', { type: 'button', className: 'fsp-m-btn is-ghost fw-b', 'data-testid': 'media-folder-more', 'aria-expanded': allShown, onClick: () => setAllShown(value => !value), children: allShown ? 'Show fewer' : `+${hidden} more` }) }, 'more')
      : null] }, 'l'),
    confirmRoot ? jsx(MediaFolderConfirm, { root: confirmRoot, onRemove, onCancel }, 'c') : null,
    removed.length
      ? jsx('p', { className: 'fsp-m-hint fsp-m-fold-log', 'data-testid': 'media-folder-log', title: removed.map(entry => `Removed ${entry.root} · ${formatMediaAuditTime(entry.at)}`).join('\n'), children: removed.map(entry => `Removed ${basename(entry.root) || entry.root} · ${when(entry.at)}`).join('  ·  ') }, 'r')
      : null
  ] })
}

export { mediaActionButton, MediaFolderConfirm, MEDIA_FILE_PAGE, MEDIA_FOLDER_PILLS, MEDIA_THUMB_CONCURRENCY, MEDIA_THUMB_MARGIN, MEDIA_THUMB_SIZE, MEDIA_WHERE_MAX, MediaFileActions, MediaFileDetail, MediaFilePreview, MediaFileThumb, MediaFolderBar, mediaCutMiddle, mediaFileContinuation, mediaFileContinues, mediaFileFolder, mediaFileLine, mediaFileOf, mediaFileSeconds, mediaFileWhen, mediaFileWhere, mediaFolderGlyph, mediaProbeFile, mediaSecondsText, mediaThumbAsk, mediaThumbLine, mediaThumbPump, mediaThumbReply, mediaThumbRequest, mediaThumbRoute, mediaThumbSrc, useLocalPicture, useProbedFile };
