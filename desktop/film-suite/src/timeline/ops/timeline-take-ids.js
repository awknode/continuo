// The ledger's Shoot take id, mirrored from backend/film-suite/dashboard/generation/take_ids.py
// (STUDIO_JOB_ID_BODY): "studio:" + a UUID4 in either spelling the ledger mints. V4 submits
// (managed / GMI) write the 32-hex form, Contract-3 rows the 36-character dashed form; local
// ComfyUI takes are 32-hex. Every renderer reader (Media drag, Add to cut, the Timeline drop)
// validates against this one pattern, so both spellings go into the cut and nothing else does.
// Pure; checks/timeline-take-ids.cjs pins the pattern text and both spellings.

const STUDIO_TAKE_ID_BODY = 'studio:(?:[0-9a-f]{32}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})'
const STUDIO_TAKE_ID_RE = new RegExp('^' + STUDIO_TAKE_ID_BODY + '$')
// An Image picture (resolver PICTURE_RE): the producer job of a published picture.
const IMAGE_PICTURE_ID_RE = /^imgjob_[0-9a-f]{32}$/

const isTakeId = value => typeof value === 'string' && STUDIO_TAKE_ID_RE.test(value)
const isPictureId = value => typeof value === 'string' && IMAGE_PICTURE_ID_RE.test(value)

/**
 * What a Media result becomes in the cut: { kind: 'take' | 'picture', ref, label } or null
 * (a file of the artist's folders, a job still running, an unknown id).
 */
function cutSourceOf(item, label = '') {
  if (!item || item.source === 'file') return null
  const name = String(label || item.label || '').slice(0, 80)
  if (item.kind === 'video' && isTakeId(item.id)) return { kind: 'take', ref: item.id, label: name }
  if (item.kind === 'image' && isPictureId(item.id)) return { kind: 'picture', ref: item.id, label: name }
  return null
}

export { IMAGE_PICTURE_ID_RE, STUDIO_TAKE_ID_BODY, STUDIO_TAKE_ID_RE, cutSourceOf, isPictureId, isTakeId }
