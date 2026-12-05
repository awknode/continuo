// Keyframes of a catalog target (capabilities.keyframes on a target whose
// controls declare a `keyframes` control). The rows are the Shoot keyframe
// state the directed form uses too ({id, source, frame, fit}); a catalog
// target sends them as `keyframes: [{source, frame}]` in catalog order and
// never uses the per-row fit: the catalog's note says how pictures are fitted.
import { basename, extensionOf, isUrl, parentPath } from "../../shared/util/paths/is-url.js";
import { IMAGE_EXTS } from "../../shared/util/constants.js";
import { byFrame, mediaPathInRoot, mediaRootLargeReason, wrongKind } from "../../shared/util/media/by-frame.js";
import { isPreparedPath } from "../../shared/api/legacy-plugin-migration.js";

/** The catalog's keyframes control of a target, or null. */
const catalogKeyframesControl = target =>
  (target && target.capabilities && target.capabilities.keyframes && Array.isArray(target.controls)
    ? target.controls.find(control => control && control.kind === 'keyframes')
    : null) || null

/** Frames a local take of `seconds` really has: round(s * fps), raised to the
 *  next 17k + 5 (the backend's effective_frames; 5 s -> 124). The backend
 *  refuses any keyframe outside 0..effective_frames - 1, so a drift here
 *  shows as a refusal, never as a silently moved anchor. */
function catalogEffectiveFrames(target, seconds) {
  const fps = Number(target && target.output && target.output.fps) || 24
  const base = Math.max(5, Math.round((Number(seconds) || 0) * fps))
  return base + ((((5 - base) % 17) + 17) % 17)
}

/** The last frame a keyframe may sit on (5 s -> 123). */
const catalogLastFrame = (target, seconds) => catalogEffectiveFrames(target, seconds) - 1

/** What a keyframe at `frame` becomes: the opening frame, the closing frame, or a guide. */
const catalogFrameRole = (frame, lastFrame) => (Number(frame) === 0 ? 'Opening frame' : Number(frame) === lastFrame ? 'Closing frame' : '')

/** The rows that are sent: with a picture, sorted, one per frame, at most `max`. */
function catalogKeyframeRows(rows, max) {
  const seen = new Set()
  return (Array.isArray(rows) ? rows : [])
    .filter(row => row && typeof row.source === 'string' && row.source.trim())
    .sort(byFrame)
    .filter(row => { const frame = Number(row.frame); if (seen.has(frame)) return false; seen.add(frame); return true })
    .slice(0, Math.max(1, Number(max) || 10))
}

/** `keyframes` args value ([] when no row has a picture). */
const catalogKeyframeArgs = (rows, max) => catalogKeyframeRows(rows, max).map(row => ({ source: row.source.trim(), frame: Number(row.frame) }))

/** Which rows are wrong, and why Generate is off because of them ('' = fine). */
function catalogKeyframeProblems(rows, lastFrame, max) {
  const invalid = new Set()
  const kept = (Array.isArray(rows) ? rows : []).filter(row => row && typeof row.source === 'string' && row.source.trim())
  const seen = new Map()
  for (const row of kept) {
    const frame = Number(row.frame)
    if (seen.has(frame)) { invalid.add(row.id); invalid.add(seen.get(frame)) } else seen.set(frame, row.id)
    if (!Number.isInteger(frame) || frame < 0 || frame > lastFrame) invalid.add(row.id)
  }
  const remote = kept.find(row => isUrl(row.source.trim()))
  const kind = kept.map(row => wrongKind(row.source, 'image')).find(Boolean)
  const why = kept.length > max ? `Keyframes: at most ${max}`
    : remote ? `${basename(remote.source.trim()) || 'A keyframe'} is a link; keyframes must be Local pictures`
      : kind ? kind
        : invalid.size ? `Keyframe positions must be unique whole frames from 0 to ${lastFrame}` : ''
  return { invalid, why }
}

/** Folders the keyframe pictures need added to the approved folders (the same
 *  rule as a picture placed in a slot; a whole drive or home folder never). */
function catalogKeyframeFolders(rows, approvedRoots) {
  const roots = Array.isArray(approvedRoots) ? approvedRoots : []
  // Only a whole picture name counts: a path still being typed adds nothing.
  const local = (Array.isArray(rows) ? rows : []).map(row => String((row && row.source) || '').trim()).filter(path => path && !isUrl(path) && !isPreparedPath(path) && IMAGE_EXTS.includes(extensionOf(path)))
  // Lane w30-fix3 item 1 (VID-168): a picture staged from Image lives in the app cache (prepared/opening-frames), which
  // the backend reads as staged input; its folder is never a project folder.
  const wanted = [...new Set(local.filter(path => !roots.some(root => mediaPathInRoot(path, root))).map(parentPath).filter(Boolean))]
  return wanted.filter(root => !roots.includes(root) && !/whole drive|home folder/.test(mediaRootLargeReason(root, [])))
}

/** The rows a recorded take's `keyframes` args restore. */
const catalogKeyframesFromArgs = (list, makeRow) =>
  (Array.isArray(list) ? list : []).filter(item => item && typeof item.source === 'string').map(item => ({ ...makeRow(Number(item.frame) || 0), source: item.source }))

/** The aspect key of a catalog value ('16:9 (Widescreen)' -> '16:9'). */
const catalogRatioKey = value => { const match = /^\s*(\d+(?:\.\d+)?:\d+(?:\.\d+)?)/.exec(String(value || '')); return match ? match[1] : '' }

/** A recorded take's args with the next seed (wraps at the control's max). */
function nextSeedArgs(args, target) {
  const control = target && Array.isArray(target.controls) ? target.controls.find(item => item && item.id === 'seed') : null
  const max = control && Number.isFinite(Number(control.max)) ? Number(control.max) : 4294967295
  const seed = Number(args && args.seed)
  return { ...args, seed: Number.isInteger(seed) && seed < max ? seed + 1 : 0 }
}

export { catalogEffectiveFrames, catalogFrameRole, catalogKeyframeArgs, catalogKeyframeFolders, catalogKeyframeProblems, catalogKeyframeRows, catalogKeyframesControl, catalogKeyframesFromArgs, catalogLastFrame, catalogRatioKey, nextSeedArgs };
