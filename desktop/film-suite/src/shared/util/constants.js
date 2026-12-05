// Migrated declarations: original text and comments preserved.
import { icons } from "@hermes/plugin-sdk";
import { IS_MAC, modChord, modKey, modKeys } from "./keys.js";


const ID = 'film-suite'

const FPS = 24
const MAX_FRAME = 480
const MAX_KEYFRAMES = 10
const MUSIC_HANDLE_GRAB_PX = 8
const MUSIC_SNAP_PX = 6

// Service ceilings. FLUX 3 is new and the vendor has not settled the upper
// bound — when it moves, this constant and the backend's _validate_common are
// the only two places to change.
const DURATION_MIN = 5
const DURATION_MAX = 20
const CONTINUATION_MAX_SECONDS = 15
const MAX_CONTINUATION_BYTES = 50 * 1024 * 1024

const ASPECT_RATIOS = ['auto', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16', '9:21']

// Every named ratio as a number, so a still's own shape can be measured against
// the output frame. "auto" is absent on purpose: it is not a shape, it is the
// absence of a decision, and nothing can be compared to it.
const RATIO_VALUES = {
  '21:9': 21 / 9,
  '16:9': 16 / 9,
  '4:3': 4 / 3,
  '1:1': 1,
  '3:4': 3 / 4,
  '9:16': 9 / 16,
  '9:21': 9 / 21
}
// Two shapes read as the same frame within this much log-distance. 1.5% absorbs
// the rounding in 1920x1080 against 1280x720 without folding 4:3 into 16:9.
const RATIO_EPSILON = 0.015
// A reframe is cut from the still's own pixels and never upscales, but a 6000px
// original would make a data: URL nobody needs. The long edge caps here.
const MAX_REFRAME_EDGE = 2048
// Plain words, not Fill/Fit: an artist deciding what happens to their frame
// should not have to translate CSS vocabulary first.
// Deep enough that a bad Space evenly or a mis-drag is always recoverable,
// shallow enough that ten stills' worth of snapshots stay cheap.
const MAX_UNDO = 40
// A drag settles on whole seconds inside this window. Alt suspends it for the
// odd frame-exact placement.
const SNAP_FRAMES = 4
const FIT_OPTIONS = [
  { id: 'original', label: 'As-is' },
  { id: 'fill', label: 'Crop' },
  { id: 'fit', label: 'Pad' }
]
const IMAGE_EXTS = ['png', 'jpg', 'jpeg', 'webp']
const VIDEO_EXTS = ['mp4']
const IMAGE_FILTERS = [{ name: 'Images', extensions: IMAGE_EXTS }]
const VIDEO_FILTERS = [{ name: 'Video', extensions: VIDEO_EXTS }]
const KEYFRAME_DRAG_TYPE = 'application/x-film-suite-keyframe'

const MODES = {
  text_to_video: { label: 'Text', icon: icons.FileText, detail: 'From a written brief.' },
  image_to_video: { label: 'Image', icon: icons.ImageIcon, detail: 'Animate a single opening frame.' },
  keyframes_to_video: { label: 'Keyframes', icon: icons.Layers3, detail: 'Direct the video through keyframe pictures.' },
  video_continuation: { label: 'Continue', icon: icons.MonitorPlay, detail: 'Extend an existing clip.' }
}
const MODE_OPTIONS = Object.entries(MODES).map(([id, meta]) => ({ id, label: meta.label, icon: meta.icon }))

// Normalized-lowercase terminal/failed sets.  Everything routes through
// normalizeStatus so legacy title-case values are covered by the same sets.
// `ready` is terminal only when the file is confirmed on disk — a Ready job
// without a savedPath is still waiting for the save to land and must keep
// polling.
const TERMINAL = new Set(['failed', 'cancelled', 'moderated'])
const FAILED = new Set(['failed', 'cancelled', 'moderated'])
const MODERATED_STATUSES = new Set(['moderated'])

// Finite reason-code language for failure badges — the renderer never prints
// raw vendor prose in the card; the outcome maps to a stable label.
const REASON_LABELS = {
  ready: 'Ready',
  saved_failed: 'Saved, but could not confirm the file',
  failed_remote: 'Generation failed',
  cancelled: 'Cancelled',
  moderated: 'Moderated',
  rejected_local: 'Rejected by the console',
  submission_unknown: 'Submission status is unknown',
  accepted: ''
}

// Auto-polling gives up here so a wedged job can't tick forever; the card says
// so, and the Refresh above the list still checks on demand.
const MAX_AUTO_POLL_MS = 45 * 60 * 1000

// FLUX 3 accepts one submission per minute and rejects the rest outright, so
// the console holds them instead of burning them. A little headroom over the
// stated 60s absorbs clock drift between this machine and the service.
const SUBMIT_INTERVAL_MS = 63_000
const MAX_QUEUED = 20
const MAX_RATE_LIMIT_RETRIES = 3
/** The service's own words for "you submitted too soon" — worth requeuing
 *  rather than surfacing, since waiting is the whole fix. */
const RATE_LIMITED = /one attempt per minute|rate.?limit|too many requests|\b429\b/i
/** And for "something of yours is already generating". The account runs one
 *  video at a time, so this is a queue signal, not a failure. */
const BUSY = /already have a[^.]*generation running|already generating|one .{0,24}at a time/i
// Every row in the Jobs list leads with the same tile — queued, submitting,
// running or finished — so the content column keeps one left edge to scan down
// and nothing shifts when a queued entry turns into a real job.
//
// Fixed, so it cannot follow whatever text happens to sit beside it — that is
// what made one row's frame a different size from the next. Square rather than
// 16:9 because at this width a letterboxed frame is 45px of sliver against
// four lines of type: too slight to lead the row, and the mismatch is what
// made the list feel ragged. 80px square centre-crops the still, matches the
// height of the column beside it, and gives every row the same solid left edge.
const TILE_FRAME = 'grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-[3px]'
const STORAGE_KEY = 'console'
const MAX_REMEMBERED_JOBS = 40
const MAX_CACHED_THUMBS = 60
const MEDIA_AUDIT_LIMIT = 30
const MEDIA_VIEW_OPTIONS = [
  { id: 'list', label: 'List' },
  { id: 'grid', label: 'Grid' }
]
const MEDIA_TYPE_OPTIONS = [
  { id: 'all', label: 'All' },
  { id: 'image', label: 'Images' },
  { id: 'video', label: 'Videos' }
]
const MEDIA_CONTINUATION_OPTIONS = [
  { id: 'all', label: 'All media' },
  { id: 'usable', label: 'Usable continuation' }
]

const IDLE_STATUS = { tone: 'info', text: 'Direct console (no agent turn)' }

const SUBMIT_KEYS = IS_MAC ? ['⌘', '↵'] : ['Ctrl', '↵']

export { ASPECT_RATIOS, BUSY, CONTINUATION_MAX_SECONDS, DURATION_MAX, DURATION_MIN, FAILED, FIT_OPTIONS, FPS, ID, IDLE_STATUS, IMAGE_EXTS, IMAGE_FILTERS, IS_MAC, KEYFRAME_DRAG_TYPE, MAX_AUTO_POLL_MS, MAX_CACHED_THUMBS, MAX_CONTINUATION_BYTES, MAX_FRAME, MAX_KEYFRAMES, MAX_QUEUED, MAX_RATE_LIMIT_RETRIES, MAX_REFRAME_EDGE, MAX_REMEMBERED_JOBS, MAX_UNDO, MEDIA_AUDIT_LIMIT, MEDIA_CONTINUATION_OPTIONS, MEDIA_TYPE_OPTIONS, MEDIA_VIEW_OPTIONS, MODERATED_STATUSES, MODES, MODE_OPTIONS, MUSIC_HANDLE_GRAB_PX, MUSIC_SNAP_PX, RATE_LIMITED, RATIO_EPSILON, RATIO_VALUES, REASON_LABELS, SNAP_FRAMES, STORAGE_KEY, SUBMIT_INTERVAL_MS, SUBMIT_KEYS, TERMINAL, modChord, modKey, modKeys, TILE_FRAME, VIDEO_EXTS, VIDEO_FILTERS };
