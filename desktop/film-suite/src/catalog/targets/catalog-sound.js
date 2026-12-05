// H3 sound of a catalog target (lane fs-h3aud, measured in fs-h3audio MEASURE.md §5).
// A target that declares any of the three sound controls gets them as one draft
// value `sound` instead of plain media slots:
//   audios    [{ source, role: 'voice_of' | 'music_bed', subject, start, end }]  (max 3)
//   clipSound [path of a reference clip whose own sound is used]                (default none)
//   track     { source, start, end } | null                                     (plays from frame 0)
// The /submit args keep catalog order: reference_audios, reference_video_sound
// (indices into reference_videos), sound_track. Empty parts are left out, so a
// take without sound sends exactly what it sent before.
import { basename, extensionOf, isUrl } from "../../shared/util/paths/is-url.js";

const SOUND_IDS = ['reference_audios', 'reference_video_sound', 'sound_track']
const SOUND_EXTS = ['wav', 'mp3', 'flac', 'm4a', 'ogg', 'opus']
const SOUND_LIMIT_SECONDS = 15
const SOUND_MAX_FILES = 3
const SOUND_ROLES = [['voice_of', 'Voice'], ['music_bed', 'Music & background']]

const isSoundControl = control => Boolean(control && SOUND_IDS.includes(control.id))
const soundControlIds = target => (target && Array.isArray(target.controls) ? target.controls : []).filter(isSoundControl).map(control => control.id)
const soundOffered = (target, id) => soundControlIds(target).includes(id)

const seconds = value => {
  if (value === '' || value === null || value === undefined) return null
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null
}

/** The draft's sound, cleaned (unknown shapes become empty). */
function soundDraft(raw) {
  const value = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const audios = (Array.isArray(value.audios) ? value.audios : [])
    .filter(item => item && typeof item.source === 'string' && item.source.trim())
    .slice(0, SOUND_MAX_FILES)
    .map(item => ({ source: item.source.trim(), role: item.role === 'music_bed' ? 'music_bed' : 'voice_of',
      subject: Number.isInteger(item.subject) && item.subject >= 1 && item.subject <= 9 ? item.subject : 1,
      start: seconds(item.start), end: seconds(item.end) }))
  const clipSound = [...new Set((Array.isArray(value.clipSound) ? value.clipSound : []).filter(path => typeof path === 'string' && path))]
  const track = value.track && typeof value.track.source === 'string' && value.track.source.trim()
    ? { source: value.track.source.trim(), start: seconds(value.track.start), end: seconds(value.track.end) } : null
  return { audios, clipSound, track }
}

const span = (entry, item) => {
  if (item.start !== null && item.start > 0) entry.start = item.start
  if (item.end !== null) entry.end = item.end
  return entry
}

/** The /submit value of one sound control ('' / [] / null = left out). */
function soundArg(id, sound, media) {
  const clean = soundDraft(sound)
  if (id === 'reference_audios') {
    return clean.audios.map(item => span(item.role === 'voice_of' ? { source: item.source, role: item.role, subject: item.subject } : { source: item.source, role: item.role }, item))
  }
  if (id === 'reference_video_sound') {
    const clips = Array.isArray(media && media.reference_videos) ? media.reference_videos.filter(Boolean) : []
    return clips.map((path, index) => (clean.clipSound.includes(path) ? index : -1)).filter(index => index >= 0)
  }
  if (id === 'sound_track') return clean.track ? span({ source: clean.track.source }, clean.track) : null
  return null
}

/** Every sound arg of a target, in catalog order (for the check route and the agent). */
function soundArgs(target, sound, media) {
  const args = {}
  for (const id of soundControlIds(target)) {
    const value = soundArg(id, sound, media)
    if (Array.isArray(value) ? value.length : value) args[id] = value
  }
  return args
}

const soundWrongKind = path => {
  const ext = extensionOf(path)
  return ext && !SOUND_EXTS.includes(ext) ? `${basename(path)} is not a sound file (WAV, MP3, FLAC, M4A, OGG or Opus).` : ''
}

/** Why Generate is off because of the sound ('' = fine). `check` is the backend's measured answer. */
function soundBlocker(target, sound, media, check) {
  const ids = soundControlIds(target)
  if (!ids.length) return ''
  const clean = soundDraft(sound)
  const files = [...clean.audios.map(item => item.source), ...(clean.track ? [clean.track.source] : [])]
  const remote = files.find(isUrl)
  if (remote) return `${basename(remote) || 'A sound'} is a link; sound must be a Local file`
  const wrong = files.map(soundWrongKind).find(Boolean)
  if (wrong) return wrong
  const pictures = ['reference_images', 'reference_videos'].some(id => Array.isArray(media && media[id]) && media[id].some(Boolean))
  if (clean.audios.length && !pictures) return 'Voice and music need a reference picture or clip'
  for (const item of [...clean.audios, ...(clean.track ? [clean.track] : [])]) {
    if (item.start !== null && item.end !== null && item.end <= item.start) return `${basename(item.source)}: the end must come after the start`
  }
  if (check && check.problem && check.problem_field !== 'duration_seconds') return check.problem
  return ''
}

/** A recorded take's sound args back as the draft's sound. */
function soundFromArgs(args, media) {
  const value = args && typeof args === 'object' ? args : {}
  const clips = Array.isArray(media && media.reference_videos) ? media.reference_videos : []
  const audios = (Array.isArray(value.reference_audios) ? value.reference_audios : []).filter(item => item && typeof item.source === 'string')
  return soundDraft({
    audios,
    clipSound: (Array.isArray(value.reference_video_sound) ? value.reference_video_sound : []).map(index => clips[index]).filter(Boolean),
    track: value.sound_track && typeof value.sound_track.source === 'string' ? value.sound_track : null
  })
}

/** "9.4 of 15 s" (one decimal, no trailing .0 on the limit). */
const soundTotalText = total => `${(Math.round((Number(total) || 0) * 10) / 10).toFixed(1)} of ${SOUND_LIMIT_SECONDS} s`

export { SOUND_EXTS, SOUND_IDS, SOUND_LIMIT_SECONDS, SOUND_MAX_FILES, SOUND_ROLES, isSoundControl, soundArg, soundArgs, soundBlocker, soundControlIds, soundDraft, soundFromArgs, soundOffered, soundTotalText, soundWrongKind };
