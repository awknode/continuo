// "Voice & sound" in Shoot (lane fs-h3aud): the H3 sound inputs, measured in
// fs-h3audio MEASURE.md §2/§5. One section under "Pictures and clips":
//   - up to 3 voice or music files (role menu: Voice of S1..S9 / Music & background),
//     each with an optional start and end, and the running total "9.4 of 15 s";
//   - one Sound track that plays from the first frame, cut to the shot length, and
//     replaces the shot's own sound (measured in fs-h3aud2 take d: silence after the file);
//   - per reference clip a row with its name and "Use this clip's sound" (off by default).
// Files come from the disk picker, a drop from the desktop, a path, or the Music
// tab's IN-OUT selection. The lengths and the refusal come from the backend's
// sound check (the agent reads the same route). Tokens only; one line per input.
import { SOUND_EXTS, SOUND_MAX_FILES, soundOffered, soundTotalText, soundWrongKind } from "../../catalog/targets/catalog-sound.js";
import { FwIcon } from "../../shared/ui/icons.js";
import { dropHasMedia } from "../../shared/ui/thumbnails/media-stream-url.js";
import { DROP_NO_PATH, basename, droppedFiles, isUrl, parentPath, pathsFromDrop, pickPaths } from "../../shared/util/paths/is-url.js";
import { mediaPathInRoot, mediaRootLargeReason } from "../../shared/util/media/by-frame.js";
import { useEffect, useRef, useState } from "../../shared/util/react.js";
import { cn } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";

// One plain line per input (MEASURE §5). Shown as the input's tooltip and once under its heading.
const SOUND_LINES = {
  voice_of: 'The voice is taken, not the words. Loudness and room sound follow the file; lip sync gets a little looser.',
  music_bed: 'This recording plays from the first frame under the dialogue. Only the first part as long as the shot is used.',
  clip: "The clip's sound becomes the shot's sound. The motion is not affected.",
  track: "Plays exactly as given from the first frame and replaces the shot's sound; the picture follows it (lips, beats). Cut to the shot length."
}
const SUBJECTS = [1, 2, 3, 4, 5, 6, 7, 8, 9]
const secText = value => (value === null || value === undefined ? '' : String(value))
/** How long a refused drop shows its reason at the part it was dropped on (ms), as on the keyframe track. */
const SOUND_REFUSAL_MS = 2000
const lenText = value => (Number.isFinite(Number(value)) ? `${(Math.round(Number(value) * 10) / 10).toFixed(1)} s` : '')

// An empty End shows the file's real end (the measured length), never a word.
const endText = seconds => (Number.isFinite(Number(seconds)) && Number(seconds) > 0 ? (Math.round(Number(seconds) * 10) / 10).toFixed(1) : '')

function SoundSpan({ item, label, fileSeconds, onChange }) {
  const field = (key, aria) => jsx('input', { type: 'number', className: 'fw-input fss-sec', min: 0, step: 0.1, 'aria-label': `${aria} of ${label} in seconds`,
    'data-testid': `fsh-sound-${key}`, placeholder: key === 'start' ? '0' : endText(fileSeconds), title: key === 'start' ? 'Start in the file (s); double-click to reset' : 'End in the file (s); leave blank to play to the end; double-click to reset',
    value: secText(item[key]), onDoubleClick: () => onChange({ [key]: null }),
    onChange: event => onChange({ [key]: event.target.value === '' ? null : Number(event.target.value) }) }, key)
  return jsxs('span', { className: 'fss-span', children: [field('start', 'Start'), jsx('span', { className: 'fss-dash', 'aria-hidden': 'true', children: '–' }, 'd'), field('end', 'End')] })
}

function SoundRow({ wb, item, index, measured, dupVoice, onRole, onSpan, onRemove }) {
  const name = basename(item.source)
  const value = item.role === 'voice_of' ? `voice:${item.subject}` : 'music_bed'
  return jsxs('div', { className: 'fss-row', role: 'group', 'aria-label': `Sound ${index + 1}: ${name}`, 'data-testid': 'fsh-sound-item', 'data-role': item.role, 'data-path': item.source, title: item.source, children: [
    jsx(FwIcon, { name: 'wave' }, 'i'),
    jsx('span', { className: 'fss-name', children: name }, 'n'),
    jsx('span', { className: 'fss-len', 'data-testid': 'fsh-sound-len', title: 'Length of the part that is used', children: measured && measured.used_seconds !== undefined ? lenText(measured.used_seconds) : '' }, 'l'),
    jsx('button', { type: 'button', className: 'fsm-x fss-x', 'data-testid': 'fsh-sound-remove', title: `Remove ${name}`, 'aria-label': `Remove ${name} from Voice & sound`, onClick: onRemove, children: '✕' }, 'x'),
    jsxs('div', { className: 'fss-ctl', children: [
    jsx('select', { className: 'fw-select fss-role', 'data-testid': 'fsh-sound-role', 'aria-label': `Use ${name} as`, title: SOUND_LINES[item.role], value,
      onChange: event => onRole(event.target.value), children: [
        ...SUBJECTS.map(n => jsx('option', { value: `voice:${n}`, children: `Voice of S${n}` }, n)),
        jsx('option', { value: 'music_bed', children: 'Music & background' }, 'm')
      ] }, 'r'),
    jsx(SoundSpan, { item, label: name, fileSeconds: measured && measured.seconds, onChange: onSpan }, 's')
    ] }, 'c'),
    dupVoice ? jsx('span', { className: 'fss-dup', 'data-testid': 'fsh-sound-dup', children: `S${item.subject} already has a voice` }, 'w') : null
  ] })
}

function FshSoundSection({ wb, target }) {
  const [over, setOver] = useState('')
  const [typed, setTyped] = useState('')
  // Lane w41-safe2 (VID-175): a refused drop is a fact AT the part it was dropped on (Sound track, Voice & music), for
  // a few seconds, as the keyframe track does it (keyframe-editor.js refuse), never a line above Generate.
  const [refused, setRefused] = useState(null)
  const refusedTimer = useRef(0)
  useEffect(() => () => clearTimeout(refusedTimer.current), [])
  const refuseAt = (zone, text) => {
    clearTimeout(refusedTimer.current)
    setRefused({ zone, text, at: Date.now() })
    refusedTimer.current = setTimeout(() => setRefused(null), SOUND_REFUSAL_MS)
  }
  const refs = soundOffered(target, 'reference_audios')
  const clipSound = soundOffered(target, 'reference_video_sound')
  const track = soundOffered(target, 'sound_track')
  if (!refs && !clipSound && !track) return null
  const sound = wb.catalogSound
  const answer = wb.soundCheck && wb.soundCheck.answer
  const measuredOf = key => ((answer && Array.isArray(answer.items)) ? answer.items.find(item => item.key === key) : null) || null
  const clips = (Array.isArray(wb.catalogMedia.reference_videos) ? wb.catalogMedia.reference_videos : []).filter(Boolean)
  const full = sound.audios.length >= SOUND_MAX_FILES

  // A file's folder becomes one of the approved folders when it is placed (as for pictures).
  const approve = async paths => {
    const roots = [...new Set(paths.filter(path => !isUrl(path) && !wb.approvedRoots.some(root => mediaPathInRoot(path, root))).map(parentPath).filter(Boolean))]
    const wide = roots.find(root => /whole drive|home folder/.test(mediaRootLargeReason(root, [])))
    if (wide) { wb.note(`${basename(paths[0])} is not inside a folder of its own.`, 'warn'); return false }
    return roots.length ? wb.commitApprovedRoots([...wb.approvedRoots, ...roots]) : true
  }
  const refuse = paths => { const wrong = paths.map(soundWrongKind).find(Boolean); if (wrong) wb.note(wrong, 'warn'); return Boolean(wrong) }
  const addAudios = async (paths, span = {}, role = 'voice_of') => {
    const clean = paths.map(path => String(path || '').trim()).filter(Boolean)
    if (!clean.length || refuse(clean) || !(await approve(clean))) return
    const fresh = clean.filter(path => !sound.audios.some(item => item.source === path && item.start === (span.start ?? null) && item.end === (span.end ?? null)))
    if (fresh.length < clean.length) wb.note(`${basename(clean[0])} is already in Voice & sound.`, 'warn')
    if (!fresh.length) return
    clean.splice(0, clean.length, ...fresh)
    const room = SOUND_MAX_FILES - sound.audios.length
    if (room <= 0) { wb.note(`Voice & sound hold at most ${SOUND_MAX_FILES} files.`, 'warn'); return }
    wb.setCatalogSound(current => ({ ...current, audios: [...current.audios, ...clean.slice(0, room).map(source => ({ source, role, subject: 1, start: span.start ?? null, end: span.end ?? null }))] }))
    if (clean.length > room) wb.note(`Voice & sound hold at most ${SOUND_MAX_FILES} files; ${clean.length - room} not added.`, 'warn')
  }
  const setTrack = async (path, span = {}) => {
    const source = String(path || '').trim()
    if (!source || refuse([source]) || !(await approve([source]))) return
    wb.setCatalogSound(current => ({ ...current, track: { source, start: span.start ?? null, end: span.end ?? null } }))
  }
  const pick = async multiple => pickPaths({ filters: [{ name: 'Sound', extensions: SOUND_EXTS }], multiple, title: multiple ? 'Choose voice or music files' : 'Choose a sound track' })
  // The Music tab's song and its IN-OUT selection (start/end in seconds).
  const music = wb.musicTrack ? { path: wb.musicTrack, start: wb.musicSelection ? wb.musicSelection.start : null, end: wb.musicSelection ? wb.musicSelection.end : null } : null
  const musicSpan = music ? { start: music.start === null ? null : Math.round(music.start * 100) / 100, end: music.end === null ? null : Math.round(music.end * 100) / 100 } : {}
  const musicTitle = music ? `${basename(music.path)}${music.start !== null && music.end !== null ? ` ${lenText(music.start)} – ${lenText(music.end)}` : ''}` : ''
  const drop = (zone, place) => ({
    onDragOver: event => { if (!dropHasMedia(event)) return; event.preventDefault(); if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'; if (over !== zone) setOver(zone) },
    onDragLeave: event => { if (!event.currentTarget.contains(event.relatedTarget)) setOver('') },
    onDrop: event => { event.preventDefault(); setOver(''); const paths = pathsFromDrop(event); if (!paths.length) { refuseAt(zone, droppedFiles(event).length ? DROP_NO_PATH : 'No readable file in the drop'); return }
      const wrong = paths.map(soundWrongKind).find(Boolean); if (wrong) { refuseAt(zone, wrong); return }
      setRefused(null); void place(paths) }
  })
  // The shot length the track is cut to: the backend's answer, else a hand-off's take length, else the catalog duration's
  // frames at 24 fps.
  const durationText = String(wb.catalogValue('duration_seconds') ?? '5')
  const frames = (() => { const base = Math.max(5, Math.round((/^\d+$/.test(durationText.trim()) ? Number(durationText) : 5) * 24)); return base + (((5 - base) % 17) + 17) % 17 })()
  const shot = answer && Number.isFinite(Number(answer.shot_seconds)) ? Number(answer.shot_seconds) : wb.takeLength ? wb.takeLength.seconds : frames / 24
  const total = answer && Number.isFinite(Number(answer.total_seconds)) ? Number(answer.total_seconds) : null
  // Lane w30-fix3 item 4 (VID-165): a duration problem belongs to the Duration field, never to the sound.
  const problem = answer && answer.problem && answer.problem_field !== 'duration_seconds' ? answer.problem : ''
  const overBy = total !== null && total > 15 + 1e-6 ? `${(Math.round((total - 15) * 10) / 10).toFixed(1)} s too long` : ''
  const addTyped = () => { const value = typed.trim(); if (!value) return; void addAudios([value]); setTyped('') }

  const refsBlock = refs ? jsxs('div', { className: cn('fss-block', over === 'refs' && 'is-over'), 'data-testid': 'fsh-sound-refs', 'data-count': sound.audios.length, ...drop('refs', addAudios), children: [
    jsxs('div', { className: 'fss-head', children: [
      jsx('span', { className: 'fsh-slot-name fss-t', title: `${SOUND_LINES.voice_of} ${SOUND_LINES.music_bed}`, children: 'Voice & music' }, 't'),
      jsx('span', { className: cn('fss-total', total !== null && total > 15 && 'is-over'), 'data-testid': 'fsh-sound-total', title: 'Each file 2 to 15 s, all together at most 15 s',
        children: sound.audios.length ? (total === null ? '… of 15 s' : soundTotalText(total)) : `0 of ${SOUND_MAX_FILES} files` }, 'n'),
      overBy ? jsx('span', { className: 'fss-total is-over', 'data-testid': 'fsh-sound-over', children: overBy }, 'o') : null,
      jsx('span', { className: 'fw-grow' }, 'g'),
      music ? jsx('button', { type: 'button', className: 'fw-btn fw-btn-secondary fss-add', 'data-testid': 'fsh-sound-from-music', disabled: full, title: `Add the Music selection: ${musicTitle}`, onClick: () => void addAudios([music.path], musicSpan, 'music_bed'), children: 'From Music' }, 'm') : null,
      jsx('button', { type: 'button', className: 'fw-btn fw-btn-secondary fss-add', 'data-testid': 'fsh-sound-add', disabled: full, title: full ? `At most ${SOUND_MAX_FILES} files` : 'Add voice or music files (WAV, MP3, FLAC, M4A, OGG, Opus)', onClick: async () => { const paths = await pick(true); if (paths && paths.length) await addAudios(paths) }, children: 'Add…' }, 'a')
    ] }, 'h'),
    sound.audios.length ? jsx('div', { className: 'fss-list', children: sound.audios.map((item, index) => jsx(SoundRow, { wb, item, index, measured: measuredOf(`reference_audios/${index}`),
      dupVoice: item.role === 'voice_of' && sound.audios.slice(0, index).some(one => one.role === 'voice_of' && one.subject === item.subject),
      onRole: value => wb.setCatalogSound(current => ({ ...current, audios: current.audios.map((one, at) => (at !== index ? one : value === 'music_bed' ? { ...one, role: 'music_bed' } : { ...one, role: 'voice_of', subject: Number(value.split(':')[1]) || 1 })) })),
      onSpan: change => wb.setCatalogSound(current => ({ ...current, audios: current.audios.map((one, at) => (at === index ? { ...one, ...change } : one)) })),
      onRemove: () => wb.setCatalogSound(current => ({ ...current, audios: current.audios.filter((_, at) => at !== index) })) }, item.source + '|' + index)) }, 'list') : null,
    jsxs('div', { className: 'fss-path', children: [
      jsx('input', { type: 'text', className: 'fw-input', 'data-testid': 'fsh-sound-path', 'aria-label': 'Paste the path of a voice or music file', placeholder: 'Voice or music: path', spellCheck: false, value: typed, disabled: full,
        onChange: event => setTyped(event.target.value), onKeyDown: event => { if (event.key === 'Enter') { event.preventDefault(); addTyped() } } }, 'i'),
      typed.trim() ? jsx('button', { type: 'button', className: 'fw-btn fw-btn-secondary fss-add', 'data-testid': 'fsh-sound-path-add', onClick: addTyped, children: 'Use' }, 'u') : null
    ] }, 'p'),
    refused && refused.zone === 'refs' ? jsx('p', { className: 'fss-refused', role: 'status', 'data-testid': 'fsh-sound-refused', 'data-zone': 'refs', title: refused.text, children: refused.text }, 'refused' + refused.at) : null
  ] }, 'refs') : null

  // One row per reference clip: its name, and the switch inside that row.
  const clipsBlock = clipSound && clips.length ? jsxs('div', { className: 'fss-block', 'data-testid': 'fsh-sound-clips', children: [
    jsx('div', { className: 'fss-head', children: jsx('span', { className: 'fsh-slot-name fss-t', title: SOUND_LINES.clip, children: 'Clip sound' }) }, 'h'),
    jsx('div', { className: 'fss-list', children: clips.map((path, index) => {
      const on = sound.clipSound.includes(path)
      const measured = on ? measuredOf(`reference_videos/${index}`) : null
      const name = basename(path)
      return jsxs('div', { className: 'fss-row is-clip', role: 'group', 'aria-label': `Clip ${index + 1}: ${name}`, 'data-testid': 'fsh-sound-clip', 'data-path': path, title: path, children: [
        jsx(FwIcon, { name: 'film' }, 'i'),
        jsx('span', { className: 'fss-name', children: name }, 'n'),
        measured && measured.has_sound === false ? jsx('span', { className: 'fss-warn', children: 'no sound' }, 'w') : jsx('span', {}, 'w'),
        jsx('div', { className: 'fss-ctl', children: jsxs('label', { className: 'fsh-switch fss-clip', title: SOUND_LINES.clip, children: [
          jsx('input', { type: 'checkbox', role: 'switch', 'aria-label': `Use this clip's sound: ${name}`, 'data-testid': 'fsh-sound-clip-switch', checked: on,
            onChange: event => wb.setCatalogSound(current => ({ ...current, clipSound: event.target.checked ? [...current.clipSound, path] : current.clipSound.filter(one => one !== path) })) }, 'i'),
          jsx('span', { className: 'fsh-switch-t', children: "Use this clip's sound" }, 't')
        ] }) }, 'c')
      ] }, path)
    }) }, 'l')
  ] }, 'clips') : null

  const trackItem = sound.track
  const trackBlock = track ? jsxs('div', { className: cn('fss-block', over === 'track' && 'is-over'), 'data-testid': 'fsh-sound-track', ...drop('track', paths => setTrack(paths[0])), children: [
    jsxs('div', { className: 'fss-head', children: [
      jsx('span', { className: 'fsh-slot-name fss-t', title: SOUND_LINES.track, children: 'Sound track' }, 't'),
      jsx('span', { className: 'fw-grow' }, 'g'),
      music && !trackItem ? jsx('button', { type: 'button', className: 'fw-btn fw-btn-secondary fss-add', 'data-testid': 'fsh-track-from-music', title: `Use the Music selection: ${musicTitle}`, onClick: () => void setTrack(music.path, musicSpan), children: 'From Music' }, 'm') : null,
      jsx('button', { type: 'button', className: 'fw-btn fw-btn-secondary fss-add', 'data-testid': 'fsh-track-add', title: 'Choose the sound track (plays from the first frame)', onClick: async () => { const [path] = (await pick(false)) || []; if (path) await setTrack(path) }, children: trackItem ? 'Replace…' : 'Add…' }, 'a')
    ] }, 'h'),
    jsxs('div', { className: 'fss-meta', title: SOUND_LINES.track, children: [
      // Lane w10-video item 7: label + value, the rule is the tooltip (SOUND_LINES.track).
      jsx('span', { 'data-testid': 'fsh-sound-track-at', children: `From frame 0 · ${lenText(shot)}` }, 'f')
    ] }, 'm'),
    trackItem ? jsxs('div', { className: 'fss-row', role: 'group', 'aria-label': `Sound track: ${basename(trackItem.source)}`, 'data-testid': 'fsh-sound-track-item', 'data-path': trackItem.source, title: trackItem.source, children: [
      jsx(FwIcon, { name: 'wave' }, 'i'),
      jsx('span', { className: 'fss-name', children: basename(trackItem.source) }, 'n'),
      jsx('span', { className: 'fss-len', 'data-testid': 'fsh-sound-len', title: 'Length that plays (cut to the shot)', children: measuredOf('sound_track/0') ? lenText(measuredOf('sound_track/0').used_seconds) : '' }, 'l'),
      jsx('button', { type: 'button', className: 'fsm-x fss-x', 'data-testid': 'fsh-sound-track-remove', title: 'Remove the sound track', 'aria-label': 'Remove the sound track', onClick: () => wb.setCatalogSound(current => ({ ...current, track: null })), children: '✕' }, 'x'),
      jsx('div', { className: 'fss-ctl', children: jsx(SoundSpan, { item: trackItem, label: 'the sound track', fileSeconds: measuredOf('sound_track/0') && measuredOf('sound_track/0').seconds, onChange: change => wb.setCatalogSound(current => ({ ...current, track: { ...current.track, ...change } })) }) }, 'c')
    ] }, 'it') : null,
    refused && refused.zone === 'track' ? jsx('p', { className: 'fss-refused', role: 'status', 'data-testid': 'fsh-sound-refused', 'data-zone': 'track', title: refused.text, children: refused.text }, 'refused' + refused.at) : null
  ] }, 'track') : null

  return jsxs('section', { className: 'fw-sec fsh-sound', 'data-blk': 'sound', 'data-testid': 'fsh-sound', children: [
    jsxs('div', { className: 'fw-sec-h is-fixed', children: [
      jsx(FwIcon, { name: 'wave', className: 'fw-sec-ic' }, 'i'),
      jsx('span', { className: 'fw-sec-t', children: 'Voice & sound' }, 't')
    ] }, 'h'),
    jsxs('div', { className: 'fw-sec-b fss-body', children: [
      refsBlock,
      // The refusal sits under the part it is about (voice/music), else under the section's last part.
      problem && refs ? jsx('p', { className: 'fss-problem', role: 'status', 'data-testid': 'fsh-sound-problem', children: problem }, 'pb') : null,
      trackBlock, clipsBlock,
      problem && !refs ? jsx('p', { className: 'fss-problem', role: 'status', 'data-testid': 'fsh-sound-problem', children: problem }, 'pb') : null
    ] }, 'b')
  ] })
}

const FSS_CSS = `
.fsh-sound{flex:none}
.fss-body{display:grid;gap:8px;padding:6px 12px 8px;font-size:var(--fw-fs,.75rem)}
.fss-block{display:grid;gap:4px;min-width:0;border-radius:var(--fw-r1)}
.fss-block.is-over{outline:2px solid var(--fw-accent-ring);outline-offset:1px}
.fss-head{display:flex;align-items:center;gap:4px 8px;flex-wrap:wrap;min-width:0;min-height:var(--fw-ctl-h)}
.fss-t{flex:none;color:var(--fw-t2)}
.fss-total{flex:none;color:var(--fw-t3);font-variant-numeric:tabular-nums;white-space:nowrap}
.fss-total.is-over,.fss-warn,.fss-problem{color:var(--fw-err)}
.fss-problem{margin:0}
/* VID-175: a refused drop, at the part it was dropped on (the keyframe track's refusal look: hover ground, strong line). */
.fss-refused{margin:0;padding:3px 8px;border-radius:var(--fw-r1);background:var(--fw-hover);box-shadow:0 0 0 1px var(--fw-line-strong);color:var(--fw-t1);min-width:0;overflow-wrap:anywhere}
.fss-add{flex:none;padding:0 8px;font-weight:400}
.fss-list{display:grid;gap:6px}
.fss-row{display:grid;grid-template-columns:14px minmax(0,1fr) auto auto;align-items:center;gap:4px 8px;min-width:0;padding:4px 4px 4px 8px;border-radius:var(--fw-r1);background:var(--fw-s0);box-shadow:0 0 0 1px var(--fw-line-2)}
.fss-row>.fw-ic{width:14px;color:var(--fw-t3)}
.fss-name{min-width:0;color:var(--fw-t1);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fss-len{color:var(--fw-t2);font-variant-numeric:tabular-nums;text-align:right}
.fss-ctl{grid-column:2 / -1;display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0}
.fss-role{flex:1 1 9em;width:auto;min-width:0}
.fss-span{display:inline-flex;align-items:center;gap:4px;flex:none}
.fss-span{min-width:0;max-width:100%}
/* w35-ui VID-171: the shared .fw-input (width:100%) loaded after this sheet made each field half the row and pushed End
   past the panel edge; the range fields keep their own width by specificity, never by style order. */
.fsh .fss-span>.fw-input.fss-sec{flex:0 1 5.5em;width:5.5em;min-width:3.5em}
.fss-sec{width:5.5em;text-align:right;padding:0 6px;font-variant-numeric:tabular-nums;appearance:textfield;-moz-appearance:textfield}
.fss-sec::-webkit-inner-spin-button,.fss-sec::-webkit-outer-spin-button{-webkit-appearance:none;margin:0}
.fss-sec::placeholder{color:var(--fw-t3)}
.fss-dash{color:var(--fw-t3)}
.fss-x{position:static;opacity:1;background:transparent;color:var(--fw-t2)}
.fss-path{display:flex;gap:6px;min-width:0}
.fss-clip{flex-wrap:wrap}
.fss-row.is-clip{grid-template-columns:14px minmax(0,1fr) auto}
.fss-meta{display:flex;flex-wrap:wrap;gap:0 8px;color:var(--fw-t3);font-variant-numeric:tabular-nums;min-width:0}
.fss-meta>span+span::before{content:'·';margin-right:8px}
.fss-dup{grid-column:2 / -1;color:var(--fw-t2)}
`

export { FSS_CSS, FshSoundSection, SOUND_LINES };
