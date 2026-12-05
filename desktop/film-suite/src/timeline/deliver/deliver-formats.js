// Deliver render settings as data (board E7-pro): the Format list (Movie · Timeline), codecs and
// qualities, loudness presets, the request body the page sends (the same body as the agent's
// continuo_timeline_export), what a format writes, and the queue's "MP4 · H.264 CRF 18" text.
import { musicProjectRef } from "../../project/context/project-state-keys.js";
import { formatTimecode } from "../view/timeline-model.js";
import { lastFrameTc } from "../view/timeline-readouts.js";

/** What a timeline format keeps of a speed ramp or hold (export_package.curve_warnings, lane w7-export). */
const CURVE_EXACT = 'Speed ramps and holds: exact'
const CURVE_AVERAGE = 'Speed ramps: average speed (one speed per clip); holds and one speed: exact'
/** Format dropdown: group, label, the export kind, the file it writes, its tooltip. */
const FORMATS = [
  { id: 'mp4', group: 'Movie', label: 'MP4', kind: 'film' },
  { id: 'mov', group: 'Movie', label: 'Film master (MOV)', kind: 'film' },
  { id: 'fcpxml', group: 'Timeline', label: 'FCPXML 1.9', kind: 'fcpxml', primary: '.fcpxml', title: CURVE_EXACT },
  { id: 'fcp7', group: 'Timeline', label: 'FCP 7 XML', kind: 'fcp7', primary: '.xml', title: CURVE_EXACT },
  { id: 'otio', group: 'Timeline', label: 'OpenTimelineIO', kind: 'otio', primary: '.otio', title: CURVE_AVERAGE },
  { id: 'edl', group: 'Timeline', label: 'EDL (CMX 3600)', kind: 'edl', primary: '.edl', title: CURVE_AVERAGE }
]
const FORMAT = Object.fromEntries(FORMATS.map(f => [f.id, f]))
/** Codec per movie format: the backend's quality ids (render_film.py). */
const CODECS = {
  mp4: [{ id: 'h264', label: 'H.264' }],
  // Apple's ProRes family in Apple's order (ProRes White Paper 2022, Resolve 20 Deliver); FFmpeg prores_ks encodes it.
  mov: [
    { id: 'prores_proxy', label: 'Apple ProRes 422 Proxy', title: 'Apple ProRes 422 Proxy · FFmpeg prores_ks' },
    { id: 'prores_lt', label: 'Apple ProRes 422 LT', title: 'Apple ProRes 422 LT · FFmpeg prores_ks' },
    { id: 'prores_422', label: 'Apple ProRes 422', title: 'Apple ProRes 422 · FFmpeg prores_ks' },
    { id: 'prores_422hq', label: 'Apple ProRes 422 HQ', title: 'Apple ProRes 422 HQ · FFmpeg prores_ks' },
    { id: 'prores_4444', label: 'Apple ProRes 4444', title: 'Apple ProRes 4444 · FFmpeg prores_ks' },
    { id: 'prores_4444xq', label: 'Apple ProRes 4444 XQ', title: 'Apple ProRes 4444 XQ · FFmpeg prores_ks' },
    { id: 'dnxhr_hqx', label: 'Avid DNxHR HQX', title: 'Avid DNxHR HQX · FFmpeg dnxhd' }
  ]
}
const QUALITIES = [{ id: 'review', label: 'CRF 18' }, { id: 'lossless', label: 'Lossless (QP 0)' }]
const QUALITY_TEXT = { review: 'H.264 CRF 18', lossless: 'H.264 Lossless', prores_proxy: 'ProRes 422 Proxy', prores_lt: 'ProRes 422 LT', prores_422: 'ProRes 422', prores_422hq: 'ProRes 422 HQ', prores_4444: 'ProRes 4444', prores_4444xq: 'ProRes 4444 XQ', dnxhr_hqx: 'DNxHR HQX' }
const KIND_TEXT = { fcpxml: 'FCPXML 1.9', fcp7: 'FCP 7 XML', otio: 'OpenTimelineIO', edl: 'EDL (CMX 3600)' }
/** Loudness target: off (ceiling only), the common targets, or a custom value (-40 .. -5 LUFS). */
/** Loudness range (EBU R128 / Tech 3342, w14-dlv CUT-069): the film is brought inside it; Off keeps the mix's own range. */
const LRA = [{ id: 'off', label: 'Off', lu: null }, { id: '7', label: '7 LU', lu: 7 }, { id: '11', label: '11 LU', lu: 11 }, { id: '15', label: '15 LU', lu: 15 }, { id: '20', label: '20 LU', lu: 20 }]
const LOUDNESS = [{ id: 'off', label: 'Off', lufs: null }, { id: '-14', label: '−14 LUFS', lufs: -14 }, { id: '-16', label: '−16 LUFS', lufs: -16 }, { id: '-23', label: '−23 LUFS', lufs: -23 }, { id: 'custom', label: 'Custom', lufs: null }]
const DEFAULTS = Object.freeze({ format: 'mp4', codec: 'h264', quality: 'review', master: 'prores_422hq', loudness: '-14', lra: '11', customLufs: -18, ceiling: -1, name: '', folder: '', tab: 'video' })

/** The backend's file-name rule (export_package.safe_name): anything else becomes '-'. */
const safeName = text => String(text || '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-._]+|[-._]+$/g, '').slice(0, 60) || 'timeline'

/** The export quality of the settings (film kinds only). */
function qualityOf(s) { return s.format === 'mov' ? s.master : s.quality }

/** { target_lufs, ceiling_dbtp, lra_lu } of the settings; null target = no target, the ceiling still holds. */
function loudnessOf(s) {
  const preset = LOUDNESS.find(l => l.id === s.loudness) || LOUDNESS[1]
  const lufs = preset.id === 'custom' ? Number(s.customLufs) : preset.lufs
  const lra = LRA.find(l => l.id === s.lra) || LRA[2]
  return { target_lufs: Number.isFinite(lufs) ? lufs : null, ceiling_dbtp: Number(s.ceiling), lra_lu: lra.lu }
}

/** The request body (the agent tool's body; no sources: the project resolves them). */
function deliverBody({ project, doc, settings, range, name }) {
  const f = FORMAT[settings.format] || FORMAT.mp4
  const body = { schema: 'studio.timeline-export-request/1', project_ref: musicProjectRef(project), kind: f.kind, document: { project_id: project.project_id, revision: doc.revision, state: doc.state } }
  if (f.kind === 'film') { body.quality = qualityOf(settings); body.loudness = loudnessOf(settings) }
  if (range) body.range = { in_frame: range.in, out_frame: range.out }
  if (settings.folder) body.folder = settings.folder
  if (name) body.name = name
  // Lane w23-subs (Resolve Deliver > Subtitle Settings): files next to the package are the backend's default; Burn in
  // (films only) and Off are sent.
  const subs = subtitleMode(settings, f)
  if (subs !== 'files') body.subtitles = subs
  return body
}

/** What Deliver does with the cut's subtitles: files (SRT + WebVTT, FCPXML captions), burn (films: also in the picture)
 *  or off. A timeline package cannot burn in, so there Burn in reads as files. */
function subtitleMode(settings, f = FORMAT[settings.format] || FORMAT.mp4) {
  const m = settings.subtitles === 'burn' || settings.subtitles === 'off' ? settings.subtitles : 'files'
  return m === 'burn' && f.kind !== 'film' ? 'files' : m
}

/** The check body: the same document and range, nothing renders. */
function checkBody({ project, doc, range }) {
  const body = { project_ref: musicProjectRef(project), document: { project_id: project.project_id, revision: doc.revision, state: doc.state } }
  if (range) body.range = { in_frame: range.in, out_frame: range.out }
  return body
}

/** IN (or 0) to OUT + 1 (or the timeline end: the last item on any track, lane p5e-cut), or null without marks. */
function marksRange(marks, model) {
  if (!marks || (marks.in === null && marks.out === null)) return null
  const a = marks.in !== null ? marks.in : 0, b = marks.out !== null ? marks.out + 1 : model.length
  return b > a ? { in: a, out: Math.min(b, model.length) } : null
}

const seconds = (frames, model) => frames / (model.fps || 24)
// Seconds of a range to 0.1 s (lane w10-cut item 3: 314 f at 24 fps = 13.1 s, never rounded to 13 s).
const secText = s => `${(Math.round(s * 10) / 10).toFixed(1)} s`

/** "IN – OUT · 01:00:08:00 – 01:00:25:23" (or Entire timeline): the end is the last frame rendered (w17-pcut CUT-120);
 *  the length stands once, in the render bar. */
function rangeText(model, range) {
  const a = range ? range.in : 0, b = range ? range.out : model.length
  return `${range ? 'IN – OUT' : 'Entire timeline'} · ${formatTimecode(model.startTc + a, model.rate)} – ${lastFrameTc(model, b)}`
}

/** "HH:MM:SS:FF" (or a frame count) -> record frame, or null. */
function parseTimecode(text, model) {
  const t = String(text || '').trim()
  const fps = Math.max(1, Math.round(model.fps || 24))
  if (/^\d+$/.test(t)) return Number(t)
  const m = /^(\d{1,2}):(\d{2}):(\d{2})[:;](\d{2})$/.exec(t)
  if (!m) return null
  const frame = ((Number(m[1]) * 60 + Number(m[2])) * 60 + Number(m[3])) * fps + Number(m[4]) - model.startTc
  return frame >= 0 ? frame : null
}

/** The file names a format writes, as export_package names them. */
function writesFiles(settings, model, name, subtitles = 0) {
  const f = FORMAT[settings.format] || FORMAT.mp4
  const base = safeName(name || model.name)
  const sound = model.tracks.some(t => t.role === 'sound')
  // Lane w23-subs: a cut with subtitles writes <name>.srt and <name>.vtt beside the package (not with Subtitles Off).
  const subs = subtitles > 0 && subtitleMode(settings, f) !== 'off' ? [`${base}.srt`, `${base}.vtt`] : []
  if (f.kind === 'film') return [`${base}${settings.format === 'mov' ? '.mov' : '.mp4'}`, ...(sound ? ['audio/ (mix + stems)'] : []), ...subs, 'manifest.json']
  const takes = new Set(model.tracks.filter(t => t.role !== 'sound').flatMap(t => t.items.filter(i => i.type === 'clip' && !i.still).map(i => i.ref))).size
  const v2 = model.tracks.some(t => t.role === 'overlay' && t.items.some(i => i.type === 'clip'))
  return [
    ...(f.kind === 'edl' ? [] : [`${base}${f.primary}`]), `${base}.edl`, ...(v2 ? [`${base}-V2.edl`] : []), ...(model.markers.length ? [`${base}-markers.edl`] : []),
    `${base}-clips.csv`, `${base}-markers.csv`, ...subs, `media/ (${takes} ${takes === 1 ? 'take' : 'takes'})`, 'README.txt', 'manifest.json'
  ]
}

/** The backend's folder stamp (export_package: time.strftime("%Y%m%d-%H%M%S", time.gmtime())), for `now`. */
const stampOf = now => { const d = new Date(now), p = n => String(n).padStart(2, '0'); return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}-${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}` }

/** No typed name: the project rule's package name from the check (owner after p7-cut, PRJ-015), its date-time running
 *  live in local time like the backend's rule; '' when the check named none. */
function rulePackageName(check, now = Date.now()) {
  if (!check || !check.packageName) return ''
  const d = new Date(now), p = n => String(n).padStart(2, '0')
  const live = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
  return safeName(check.packageStamp ? check.packageName.split(check.packageStamp).join(live) : check.packageName)
}

/** The package folder as the backend will name it now: "<Location>/<name>-<kind>-<YYYYMMDD-HHMMSS>" (lane p5e-cut). */
function writesFolder(settings, model, name, now = Date.now()) {
  const f = FORMAT[settings.format] || FORMAT.mp4
  return `${settings.folder || 'output'}/${safeName(name || model.name)}-${f.kind}-${stampOf(now)}`
}

/** The queue's format text of a job: "MP4 · H.264 CRF 18", "MOV · ProRes 4444", "FCPXML 1.9". */
function jobFormatText(kind, quality) {
  if (kind !== 'film') return KIND_TEXT[kind] || kind
  const q = quality || 'review'
  return `${q === 'review' || q === 'lossless' ? 'MP4' : 'MOV'} · ${QUALITY_TEXT[q] || q}`
}

/** The quality of a queue row: from the label "<name> · film · <quality>". */
function rowQuality(row) {
  const parts = String(row.label || '').split(' · ')
  return row.kind === 'film' ? parts[parts.length - 1] : null
}

/** One row of the 496 summary: "MP4 · H.264 CRF 18 · 1280 × 720 · 24 fps". */
function settingsSummary(settings, model) {
  const f = FORMAT[settings.format] || FORMAT.mp4
  const fps = model.fps % 1 ? model.fps.toFixed(3) : String(model.fps)
  return `${f.kind === 'film' ? jobFormatText('film', qualityOf(settings)) : f.label} · ${model.format.width} × ${model.format.height} · ${fps} fps`
}

export { CODECS, DEFAULTS, FORMAT, FORMATS, subtitleMode, rulePackageName, stampOf, LOUDNESS, LRA, QUALITIES, checkBody, deliverBody, jobFormatText, loudnessOf, marksRange, parseTimecode, qualityOf, rangeText, rowQuality, safeName, secText, seconds, settingsSummary, writesFiles, writesFolder }
