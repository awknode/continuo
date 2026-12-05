// Media knows sound files (lane fs-msnd). /media/list answers sound files of the artist's folders as
// kind "audio" with duration, samples, rate, channels and their mark id item_id = file:<sha256> (the
// id the Timeline's audio/add gives the same bytes); /media/feed answers a finished generated sound
// (a take whose file is a sound file) as kind "audio". This module draws them: a waveform thumbnail
// from the read-only /media/peaks (cached per content id, drawn in the tile's own theme colours), one
// player for the whole page (one sound at a time; Space plays / stops the selected tile, Esc stops),
// the sound line, the marks of a sound file (the same store and keys as pictures and takes) and the
// detail panel with "Add to cut as" Dialogue / Music / Effects. The agent reads the same routes
// (continuo_media_list / _peaks / _feed, continuo_media_marks_read / _write).
import { humanWhen } from "../column/human-when.js";
import { atom, cn, useValue } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";
import { FwIcon } from "../../shared/ui/icons.js";
import { rest } from "../../shared/api/runtime.js";
import { $shootMediaFolders } from "../../shared/api/state.js";
import { fimNumberText } from "../../shared/ui/primitives/slider.js";
import { mediaStreamUrl } from "../../shared/ui/thumbnails/media-stream-url.js";
import { formatBytes, parentPath } from "../../shared/util/paths/is-url.js";
import { useEffect, useState } from "../../shared/util/react.js";
import { shootWorkState } from "../../shoot/workbench.js";
import { AddToCut, fileCutSource } from "../../timeline/view/timeline-add.js";
import { MediaMarksBar } from "./media-marks-bar.js";
import { requestContext } from "../../project/context/request-context.js";

const SOUND_BUCKETS = 96
const SOUND_ID_RE = /^file:[0-9a-f]{64}$/
const isSound = entry => Boolean(entry) && entry.kind === 'audio'

// --- seconds and the tile line ---------------------------------------------
const soundSeconds = file => (Number.isFinite(Number(file && file.duration)) && Number(file.duration) > 0 ? Number(file.duration) : 0)
function soundClock(seconds) {
  if (!(seconds > 0)) return ''
  if (seconds < 60) return `${fimNumberText(Math.round(seconds * 10) / 10)} s`
  const m = Math.floor(seconds / 60), s = Math.floor(seconds % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}
const soundChannels = n => (n === 1 ? 'mono' : n === 2 ? 'stereo' : n > 2 ? `${n} ch` : '')
const soundRate = hz => (hz > 0 ? `${fimNumberText(Math.round(hz / 100) / 10)} kHz` : '')
/** "Sound · 2 s · stereo · 48 kHz · 375 KB" (short: the tile line, without length, rate and channels: the badge shows the length). */
function soundLine(file, now, short = false) {
  if (file.probe_error) return short ? file.probe_error : `Sound · ${file.probe_error}`
  // Human times (HANDWRITING 22): "Today 18:42", never "178 minutes ago".
  const when = Number(file.modified) > 0 ? humanWhen(Number(file.modified) * 1000, now) : ''
  return ['Sound', short ? '' : soundClock(soundSeconds(file)), short ? '' : soundChannels(file.channels), short ? '' : soundRate(file.sample_rate), formatBytes(file.bytes), when].filter(Boolean).join(' · ')
}

// --- peaks (one request per content id and size, shared by every tile) ---------
const peaksCache = new Map()
function peaksKey(source) { return source.item_id || source.studio_job_id || source.path }
function soundPeaks(source) {
  const key = peaksKey(source)
  if (!key || !rest) return Promise.resolve(null)
  if (peaksCache.has(key)) return peaksCache.get(key)
  const folders = $shootMediaFolders.get()
  const body = source.studio_job_id
    ? { owner_scope: source.owner_scope, studio_job_id: source.studio_job_id, buckets: SOUND_BUCKETS }
    : { path: source.path, ...requestContext(folders && Array.isArray(folders.roots) ? folders.roots : []), buckets: SOUND_BUCKETS }
  const asking = Promise.resolve()
    .then(() => rest('/media/peaks', { method: 'POST', body, timeoutMs: 60_000 }))
    .then(out => (out && !out.error && Array.isArray(out.peaks) ? out.peaks : null))
    .catch(() => null)
  peaksCache.set(key, asking)
  if (peaksCache.size > 600) peaksCache.delete(peaksCache.keys().next().value)
  return asking
}

/** A waveform as one closed SVG contour in a 0..W x 0..100 box (W = buckets): the maxima left to right,
 *  the minima back; scaled to the loudest bucket, at least 1.2 units thick so silence still reads. */
function wavePath(peaks, H = 100) {
  const top = Math.max(0.05, ...peaks.map(([lo, hi]) => Math.max(Math.abs(lo), Math.abs(hi))))
  const mid = H / 2, k = (mid - 2) / top
  const up = peaks.map(([, hi], i) => `${i === 0 ? 'M' : 'L'}${i} ${Math.min(mid - 0.6, mid - hi * k).toFixed(2)}H${i + 1}`)
  const down = peaks.map(([lo], i) => [i, Math.max(mid + 0.6, mid - lo * k)]).reverse().map(([i, y]) => `L${i + 1} ${y.toFixed(2)}H${i}`)
  return up.join('') + down.join('') + 'Z'
}

/** The waveform of one sound, an SVG filled with the element's own colour (currentColor, so it follows the
 *  theme by itself); the played part is a second copy in --fsp-snd-played, clipped to the progress. */
function SoundWave({ source, progress = 0, testid = 'media-sound-wave', className = '' }) {
  const [peaks, setPeaks] = useState(null)
  const [state, setState] = useState('loading')
  const key = source ? peaksKey(source) : ''
  useEffect(() => {
    let live = true
    setPeaks(null); setState(key ? 'loading' : 'none')
    if (!key) return undefined
    void soundPeaks(source).then(p => { if (live) { setPeaks(p); setState(p ? 'ready' : 'none') } })
    return () => { live = false }
  }, [key])
  const d = peaks && peaks.length ? wavePath(peaks) : ''
  const n = peaks ? peaks.length : 0
  return jsx('span', { className: cn('fsp-snd-wave', className), 'data-testid': testid, 'data-state': state, 'aria-hidden': 'true',
    children: d ? jsxs('svg', { className: 'fsp-snd-svg', viewBox: `0 0 ${n} 100`, preserveAspectRatio: 'none', 'data-buckets': n, focusable: 'false', children: [
      jsx('path', { d, fill: 'currentColor' }, 'a'),
      progress > 0 ? jsx('path', { d, className: 'fsp-snd-played', style: { clipPath: `inset(0 ${Math.max(0, 100 - progress * 100).toFixed(2)}% 0 0)` } }, 'p') : null
    ] }) : state === 'none' ? jsx('span', { className: 'fsp-snd-none', 'data-testid': 'media-sound-none', children: jsx(FwIcon, { name: 'wave' }) }) : null })
}

// --- one player for the page --------------------------------------------------
const $soundPlaying = atom({ id: null, at: 0 })
let audioEl = null
let tick = null
function stopSound() {
  if (audioEl) { try { audioEl.pause() } catch { /* already stopped */ } }
  if (tick) { clearInterval(tick); tick = null }
  $soundPlaying.set({ id: null, at: 0 })
}
/** Play one sound (stops the one playing); the same id again stops it. */
function toggleSound(id, path) {
  if (!id || !path || typeof Audio === 'undefined') return
  if ($soundPlaying.get().id === id) { stopSound(); return }
  stopSound()
  if (!audioEl) {
    audioEl = new Audio()
    audioEl.addEventListener('ended', stopSound)
  }
  audioEl.src = mediaStreamUrl(path)
  $soundPlaying.set({ id, at: 0 })
  const started = audioEl.play()
  if (started && typeof started.catch === 'function') started.catch(() => { if ($soundPlaying.get().id === id) stopSound() })
  tick = setInterval(() => { const d = audioEl.duration; $soundPlaying.set({ id, at: d > 0 ? audioEl.currentTime / d : 0 }) }, 120)
}
const useSoundPlaying = () => useValue($soundPlaying) || { id: null, at: 0 }

/** The file of a finished generated sound, when the Shoot workspace knows it (the feed carries no path). */
function generatedSoundPath(item) {
  const jobs = Array.isArray(shootWorkState.jobs) ? shootWorkState.jobs : []
  const hit = jobs.find(job => job && job.id === item.id && job.savedPath)
  return hit ? hit.savedPath : ''
}

/** The play / stop control of one sound tile or the detail (shown on hover and focus in the grid). */
function SoundPlay({ id, path, name, testid = 'media-sound-play', className = '' }) {
  const playing = useSoundPlaying()
  const on = Boolean(id) && playing.id === id
  const off = !path
  return jsx('button', { type: 'button', className: cn('fsp-snd-play', on && 'is-on', className), 'data-testid': testid, 'aria-pressed': on, disabled: off,
    'aria-label': on ? `Stop ${name}` : `Play ${name}`, title: off ? 'This sound can be played once its file is known' : on ? 'Stop (Space or Esc)' : 'Play (Space)',
    onClick: event => { event.stopPropagation(); toggleSound(id, path) }, children: on ? '■' : '▶︎' })
}

// --- marks of a sound file: the same store and keys as pictures and takes ------------
/** The sound file as a marks item ({id: file:<sha256>, rating, rejected, tags, kept}); null without an id. */
function soundMarkItem(file, marks) {
  if (!file || !SOUND_ID_RE.test(String(file.item_id || ''))) return null
  const mark = (marks && marks.state === 'ok' && marks.items[file.item_id]) || {}
  return { id: file.item_id, kind: 'audio', label: file.label, rating: Number.isInteger(mark.rating) ? mark.rating : 0, rejected: mark.rejected === true, tags: Array.isArray(mark.tags) ? mark.tags : [], kept: mark.kept === true }
}
/** What a mark key does to a sound (0-5 rate, X reject / back, K keep / unkeep); null when not a mark key. */
function soundKeyChanges(event, item) {
  if (!item || event.ctrlKey || event.metaKey || event.altKey) return null
  const key = String(event.key)
  if (/^[0-5]$/.test(key)) return [{ item_id: item.id, rating: Number(key) }]
  if (key === 'x' || key === 'X') return [{ item_id: item.id, rejected: !item.rejected }]
  if (key === 'k' || key === 'K') return [{ item_id: item.id, kept: !item.kept }]
  return null
}

/** The detail of one sound file: waveform with play, the sound line, marks, Keep and Add to cut as. */
function SoundFileDetail({ file, now, marks, onMark, onAddToCut, cutTitle, onClose, onReveal }) {
  const item = soundMarkItem(file, marks)
  const playing = useSoundPlaying()
  const source = fileCutSource(file)
  return jsxs('aside', { className: 'fsp-m-detail', 'data-testid': 'media-detail', 'data-source': 'file', 'data-kind': 'audio', 'aria-label': 'Details', children: [
    jsxs('div', { className: 'fsp-m-dhead', children: [
      jsxs('div', { className: 'fsp-m-prev fsp-snd-prev', 'data-testid': 'media-preview', children: [
        jsx(SoundWave, { source: { item_id: file.item_id, path: file.path }, progress: playing.id === file.id ? playing.at : 0, testid: 'media-sound-wave-detail' }, 'w'),
        jsx(SoundPlay, { id: file.id, path: file.probe_error ? '' : file.path, name: file.label, testid: 'media-sound-play-detail', className: 'is-big' }, 'p')
      ] }, 'p'),
      jsxs('div', { className: 'fsp-m-dtitle', children: [
        jsx('h3', { className: 'fsp-m-title select-text', 'data-testid': 'media-file-title', 'data-user-text': 'name', title: file.label, children: file.label }, 't'),
        jsx('span', { className: 'fsp-m-meta', 'data-testid': 'media-file-meta', children: soundLine(file, now) }, 'm'),
        jsx('span', { className: 'fsp-m-meta fsp-m-fpath', 'data-user-text': 'path', title: parentPath(file.path), children: parentPath(file.path) }, 'f')
      ] }, 'tt'),
      onClose ? jsx('button', { type: 'button', className: 'fsp-m-close fw-b', 'data-testid': 'media-detail-close', 'aria-label': 'Close details', title: 'Close details', onClick: onClose, children: '✕' }, 'x') : null
    ] }, 'head'),
    item && onMark ? jsx(MediaMarksBar, { item, onMark }, 'marks') : null,
    jsxs('div', { className: 'fsp-m-actions', 'data-testid': 'media-file-actions', children: [
      item && onMark ? jsxs('button', { type: 'button', className: cn('fsp-m-keep fw-b', item.kept && 'is-kept is-toggle'), 'data-testid': 'media-keep', 'aria-pressed': item.kept, title: item.kept ? 'Unkeep (K)' : 'Keep this sound (K)',
        onClick: () => onMark([{ item_id: item.id, kept: !item.kept }]), children: [jsx(FwIcon, { name: 'flag', className: item.kept ? 'is-filled' : '' }, 's'), item.kept ? ' Kept' : ' Keep'] }, 'k') : null,
      onReveal ? jsx('button', { type: 'button', className: 'fsp-m-btn fw-b', 'data-testid': 'media-file-reveal', title: 'Show this file in its folder', onClick: () => onReveal(file), children: 'Show in folder' }, 'rv') : null
    ] }, 'a'),
    onAddToCut && source && !file.probe_error ? jsx(AddToCut, { source, title: cutTitle, onAdd: onAddToCut, testid: 'media-sound-add-cut', className: 'fsp-snd-cut' }, 'cut') : null,
    file.probe_error ? jsx('p', { className: 'fsp-m-hint is-error', role: 'note', 'data-testid': 'media-sound-problem', children: file.probe_error }, 'pe') : null
  ] })
}

const SOUND_CSS = `
.fsp-snd-wave{position:absolute;inset:0;display:block;color:var(--ui-text-secondary);--fsp-snd-played:var(--ui-accent);background:linear-gradient(var(--fw-track),var(--fw-track)),var(--ui-bg-chrome,#15171a)}
.fsp-snd-svg{position:absolute;left:8px;right:8px;top:18%;width:calc(100% - 16px);height:64%;display:block;overflow:visible}
.fsp-snd-played{fill:var(--fsp-snd-played)}
.fsp-snd-none{position:absolute;left:50%;top:50%;display:flex;width:var(--fw-ctl-h-sm,1.5rem);height:var(--fw-ctl-h-sm,1.5rem);transform:translate(-50%,-50%);color:var(--fw-t3);opacity:.7}
.fsp-snd-none .fw-ic{width:100%;height:100%}
.fsp-snd-flat{position:absolute;left:8px;right:8px;top:50%;border-top:1px solid currentColor;opacity:.5}
.fsp-m-tile.is-sound .fsp-m-frame{aspect-ratio:1}
.fsp-snd-play{--fsp-snd-btn:28px;position:absolute;z-index:2;right:6px;bottom:6px;width:var(--fsp-snd-btn);height:var(--fsp-snd-btn);display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--fw-line-strong);border-radius:var(--fw-r2,4px);background:var(--ui-bg-chrome,#17191b);color:var(--ui-text-primary);font:inherit;font-size:var(--fw-fs,.75rem);cursor:pointer;opacity:0}
.fsp-m-cell:has(> .fsp-snd-play.is-tile){position:relative;container-type:inline-size}
.fsp-snd-play.is-tile{top:calc(100cqw - 34px);bottom:auto}
.fsp-m-cell:hover .fsp-snd-play,.fsp-m-tile:focus-visible + .fsp-snd-play,.fsp-m-tile.is-selected + .fsp-snd-play,.fsp-snd-play.is-on,.fsp-snd-play:focus-visible,.fsp-snd-play.is-big{opacity:1}
.fsp-snd-play.is-on{background:var(--ui-accent);border-color:var(--ui-accent);color:var(--dt-primary-solid-foreground,#141618)}
.fsp-snd-play:disabled{cursor:not-allowed}
.fsp-snd-play.is-big:disabled{opacity:.55}
.fsp-snd-play.is-tile:disabled{opacity:0}
.fsp-snd-play.is-big{--fsp-snd-btn:32px}
.fsp-snd-prev{aspect-ratio:16/7}
.fsp-m-tile[data-rejected=true] .fsp-snd-wave{opacity:.45}
.fsp-snd-cut{margin-top:0}
`

export { $soundPlaying, wavePath, SOUND_CSS, SOUND_ID_RE, SoundFileDetail, SoundPlay, SoundWave, generatedSoundPath, isSound, peaksCache, soundClock, soundKeyChanges, soundLine, soundMarkItem, soundPeaks, soundSeconds, stopSound, toggleSound, useSoundPlaying }
