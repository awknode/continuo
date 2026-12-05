// Lane p12-shl: one job vocabulary and one remedy per named failure, shared by the Jobs popover, the frame chip and the
// Media job tiles.
// GEM-053 (R3 "reason badge + link") / GEM-054 (R3 "line 2 = exactly one remedy from measured state",
// davinci-resolve-mcp CHANGELOG:119-131): a failed job's first line names what happened from its finite reason code
// (backend generation/contract.py REASON_CODES + REFUSAL_REASON_CODES); its second line is ONE action that does the
// thing. Raw backend / FFmpeg / ComfyUI text stays under Details (data-diagnostic) and Copy error.

// What happened, per code (one short sentence; the backend's plain text for the refusal codes).
const FAILURE_LINE = Object.freeze({
  output_folder_missing: 'No output folder.',
  output_name_missing: 'Output file name missing.',
  output_name_invalid: 'File name not a valid MP4 name.',
  folders_changed: 'Media folders changed.',
  output_folder_not_approved: 'Output folder not approved.',
  folders_invalid: 'Approved media folders invalid.',
  project_mismatch: 'The take does not match the open project.',
  project_folder_missing: 'The project folder was not found.',
  project_unavailable: 'The project folder is unavailable right now.',
  path_refused: 'A chosen folder or file cannot be used.',
  unknown_target: 'This provider does not offer that model.',
  request_id_missing: 'Each take needs an id.',
  request_id_conflict: 'This id was already used for another take.',
  payload_invalid: 'Some settings are missing or not valid.',
  settings_rejected: 'The model did not accept these settings.',
  missing_model: 'A model file is missing.',
  missing_node: 'A required node is missing.',
  unreachable: 'The model could not be reached.',
  output_missing: 'The output file is gone.',
  output_invalid: 'The output file is not valid.',
  save_failed: 'Saving the result failed.',
  moderated: 'Moderated by the provider.',
  job_lost: 'The engine lost this job.',
  provider_busy: 'The engine is busy.',
  out_of_memory: 'Not enough memory.', // lane w24-rest (GEM-056)
  folder_not_approved: 'Folder not approved.'
})

// The one remedy per code: folders -> the project's folders (Project settings); output folder -> choose it;
// model / settings -> the page that sent it; anything else -> Copy error.
const REMEDY_OF_CODE = Object.freeze({
  folders_changed: 'folders', folders_invalid: 'folders', output_folder_not_approved: 'folders', path_refused: 'folders',
  project_folder_missing: 'folders', folder_not_approved: 'folders',
  output_folder_missing: 'output',
  missing_model: 'model', missing_node: 'model', unknown_target: 'model',
  settings_rejected: 'settings', payload_invalid: 'settings', output_name_missing: 'settings', output_name_invalid: 'settings'
})
const REMEDY = Object.freeze({
  folders: { label: 'Open project folders', title: 'Show this project\u2019s folders' },
  output: { label: 'Choose output folder', title: 'Choose the folder every page writes its results to' },
  model: { label: 'Show model', title: 'Open the page that sent it with its model menu focused' },
  settings: { label: 'Open settings', title: 'Open the page that sent it with the refused settings focused' },
  copy: { label: 'Copy error', title: 'Copy the full error text' }
})

// Lane p13-vid (GEM-054, maintainer finding: the path_refused text got vaguer): a refused path names what was refused,
// its folder or file name shortened in the middle (like Finder / Resolve truncate a long name), when the job's text
// carries the path; the full path stays under Details.
const PATH_IN_TEXT = /(?:[A-Za-z]:[\\/]|\\\\|\/)[^\s"'<>|*?]+/
function middleShort(name, max = 32) {
  const s = String(name || '')
  if (s.length <= max) return s
  const keep = max - 1, head = Math.ceil(keep / 2), tail = Math.floor(keep / 2)
  return s.slice(0, head) + '\u2026' + s.slice(s.length - tail)
}
function refusedName(job) {
  if (!job) return ''
  for (const text of [job.refusedPath, job.reason, job.error]) {
    const m = typeof text === 'string' ? PATH_IN_TEXT.exec(text) : null
    if (!m) continue
    const parts = m[0].replace(/[\\/.,;:)]+$/, '').split(/[\\/]/).filter(Boolean)
    if (parts.length) return middleShort(parts[parts.length - 1])
  }
  return ''
}
function failureLine(code, job = null) {
  // w28-fix item 3 (IMG-220): a model that could not load names itself and why, in fact form (Rule 5; maintainer window).
  if (code === 'out_of_memory' && job && job.modelLabel) return `Not enough memory to load ${job.modelLabel}; other work holds it.`
  // w35-ui-3 (critic run 3 #19): a refusal whose reason names the refused item ("“still.png”") and its side (Keyframe 1,
  // the output folder) is shown as that reason, never the code's generic sentence.
  if ((code === 'path_refused' || code === 'output_folder_not_approved') && job && typeof job.reason === 'string' && /\u201c[^\u201d]+\u201d/.test(job.reason)) {
    const text = job.reason.trim().replace(/[.!?]?$/, '.')
    return text.charAt(0).toUpperCase() + text.slice(1)
  }
  if (code === 'path_refused') { const name = refusedName(job); if (name) return `\u201c${name}\u201d cannot be used here.` }
  return typeof code === 'string' && Object.prototype.hasOwnProperty.call(FAILURE_LINE, code) ? FAILURE_LINE[code] : null
}

// Lane p13-vid (GEM-054; reference: macOS Finder / Resolve "Show in ..." select the item): Show model / Open settings
// land on the field. The frame switches to the sending page and posts this request; that page focuses its model menu
// (model) or opens and focuses the refused settings (settings), then clears the request.
let fieldFocusSeq = 0
let fieldFocusRequest = null
const fieldFocusListeners = new Set()
function requestFieldFocus(kind, job) {
  if (kind !== 'model' && kind !== 'settings') return
  fieldFocusSeq += 1
  fieldFocusRequest = { kind, module: (job && job.module) || '', reasonCode: (job && job.reasonCode) || null, seq: fieldFocusSeq }
  for (const fn of [...fieldFocusListeners]) fn(fieldFocusRequest)
}
function takeFieldFocus(module, seq) {
  if (!fieldFocusRequest || fieldFocusRequest.module !== module || (seq !== undefined && fieldFocusRequest.seq !== seq)) return null
  const out = fieldFocusRequest; fieldFocusRequest = null; return out
}
function peekFieldFocus() { return fieldFocusRequest }
function onFieldFocus(fn) { fieldFocusListeners.add(fn); return () => fieldFocusListeners.delete(fn) }

// The one remedy of a failed job: { kind, label, title }. Without a code that names one, Copy error (when there is
// an error to copy), else nothing.
function failureRemedy(job) {
  // w24-rest: a request refused before sending (state refused) names the same one remedy.
  if (!job || (job.state !== 'failed' && job.state !== 'refused')) return null
  const kind = (typeof job.reasonCode === 'string' && REMEDY_OF_CODE[job.reasonCode]) || (job.error || job.reason ? 'copy' : null)
  return kind ? { kind, ...REMEDY[kind] } : null
}

// GEM-058 (R3 "one state vocabulary"; frame charter owner decision 3): one word + glyph + tone per job state, the
// same in the Jobs popover, the frame chip and the Media job tiles. Never "queued", "generating", "In progress",
// "Stopped".
const JOB_STATES = Object.freeze({
  queued: Object.freeze({ word: 'Waiting', glyph: 'clock', tone: 'quiet' }),
  running: Object.freeze({ word: 'Running', glyph: 'spinner', tone: 'quiet' }),
  done: Object.freeze({ word: 'Done', glyph: 'done', tone: 'ok' }),
  uncollected: Object.freeze({ word: 'Done · not loaded', glyph: 'done-open', tone: 'accent' }),
  failed: Object.freeze({ word: 'Failed', glyph: 'failed', tone: 'error' }),
  cancelled: Object.freeze({ word: 'Cancelled', glyph: 'cancelled', tone: 'quiet' }),
  // w24-rest (maintainer review): a request refused before it was sent is not a job that failed: quiet, never counted.
  refused: Object.freeze({ word: 'Refused', glyph: 'refused', tone: 'quiet' }),
  approval: Object.freeze({ word: 'Needs your OK', glyph: 'approval', tone: 'accent' })
})
function jobStateKey(job) {
  if (!job) return 'queued'
  // Lane w24-rest (VID-030/035): only an Image run is "not loaded" at raw ready (its picture is fetched after); a Video
  // take's ledger row is ready once its file is published, so ready is Done there.
  if (job.state === 'done' && job.module !== 'shoot' && (job.rawState === 'ready' || job.rawState === 'ingested')) return 'uncollected'
  return Object.prototype.hasOwnProperty.call(JOB_STATES, job.state) ? job.state : 'queued'
}
const jobState = job => JOB_STATES[jobStateKey(job)]

// A take whose cancel is kept but not settled yet (the backend's cancel_pending) is neither waiting nor running: every
// surface that shows its state (Jobs row, Media running tile, Video take strip and stage) says this, with no place in
// the line, no clock and no Stop.
const WILL_BE_CANCELLED = 'Will be cancelled'
// The line's length a place is read against, or null: a total below the place is no total (the two are counted over
// the same takes of the engine's line, so a smaller one is a stale read).
const lineTotalOf = (position, total) => (Number.isInteger(position) && position > 0 && Number.isInteger(total) && total >= position ? total : null)
// A waiting take's words: "Waiting · 3 of 12", "Waiting · 3" without a total, "Waiting" without a place.
function waitingLine(position, total = null) {
  if (!(Number.isInteger(position) && position > 0)) return JOB_STATES.queued.word
  const of = lineTotalOf(position, total)
  return `${JOB_STATES.queued.word} · ${position}${of ? ` of ${of}` : ''}`
}

export { JOB_STATES, WILL_BE_CANCELLED, jobState, jobStateKey, lineTotalOf, waitingLine };
export { FAILURE_LINE, REMEDY, REMEDY_OF_CODE, failureLine, failureRemedy }
export { middleShort, onFieldFocus, peekFieldFocus, refusedName, requestFieldFocus, takeFieldFocus }
