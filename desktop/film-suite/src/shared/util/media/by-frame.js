// Migrated declarations: original text and comments preserved.
import { FPS, IMAGE_EXTS, RATIO_EPSILON, RATIO_VALUES, VIDEO_EXTS } from "../constants.js";
import { basename, extensionOf } from "../paths/is-url.js";


const byFrame = (a, b) => Number(a.frame) - Number(b.frame)
const ratioGap = (a, b) => Math.abs(Math.log(a) - Math.log(b))
const sameRatio = (a, b) => ratioGap(a, b) <= RATIO_EPSILON

/** The named ratio a shape sits closest to. Always answers, so it drives the
 *  suggestion — never the "does this match?" test, which uses sameRatio. */
function closestRatio(value) {
  let best = ''
  let gap = Infinity
  for (const name of Object.keys(RATIO_VALUES)) {
    const next = ratioGap(value, RATIO_VALUES[name])
    if (next < gap) {
      gap = next
      best = name
    }
  }
  return best
}

function frameLabel(frame) {
  const total = Math.max(0, Number(frame) || 0)
  return `${Math.floor(total / FPS)}s + ${String(total % FPS).padStart(2, '0')}f`
}

function newKeyframe(frame = 0) {
  return { id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, source: '', frame, fit: 'original' }
}

// "Your folders" safety: Music's own folders are remembered by root -> song.
const MEDIA_MUSIC_ROOTS_KEY = 'filmSuite.media.musicRoots'
const mediaRootKey = value => String(value || '').trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
// True when path lies in root (or is root), on Windows and POSIX paths alike.
function mediaPathInRoot(path, root) {
  const p = mediaRootKey(path)
  const r = mediaRootKey(root)
  return Boolean(r) && (p === r || p.startsWith(r + '/'))
}
// Why a picked folder needs a question before it is added ('' = no question):
// a whole drive, the home folder, or a folder that holds one already added.
function mediaRootLargeReason(root, approved = []) {
  const key = mediaRootKey(root)
  if (!key || /^[a-z]:$/.test(key) || key === '/' || /^\/\/[^/]+(\/[^/]+)?$/.test(key)) return 'whole drive'
  if (/^[a-z]:\/users\/[^/]+$/.test(key) || /^\/(home|users)\/[^/]+$/.test(key)) return 'your home folder'
  const inside = (Array.isArray(approved) ? approved : []).find(item => mediaRootKey(item) !== key && mediaPathInRoot(item, root))
  return inside ? `it holds ${basename(inside) || inside}, which you already added` : ''
}

function approvedRootsForPath(_path, _entry, nominated, _jobs) {
  return [
    ...new Set((Array.isArray(nominated) ? nominated : []).filter(root => typeof root === 'string' && root.trim()))
  ]
}

/** Refuse a file for the wrong slot HERE, by name, instead of letting it
 *  upload and come back as service prose ("source is an image, but this
 *  argument takes a video"). Returns '' when the file is fine — including for
 *  extensionless URLs, where the service is the only authority. */
function wrongKind(value, kind) {
  const ext = extensionOf(value)
  if (!ext) return ''
  const wantsVideo = kind === 'video'
  if ((wantsVideo ? VIDEO_EXTS : IMAGE_EXTS).includes(ext)) return ''
  const name = basename(value)
  if ((wantsVideo ? IMAGE_EXTS : VIDEO_EXTS).includes(ext)) {
    return wantsVideo
      ? `${name} is an image. A source clip must be an MP4.`
      : `${name} is a video. An opening frame must be a PNG, JPEG, or WebP.`
  }
  return wantsVideo ? `${name} is not an MP4.` : `${name} is not a PNG, JPEG, or WebP.`
}

export { MEDIA_MUSIC_ROOTS_KEY, approvedRootsForPath, byFrame, closestRatio, frameLabel, mediaPathInRoot, mediaRootKey, mediaRootLargeReason, newKeyframe, ratioGap, sameRatio, wrongKind };
