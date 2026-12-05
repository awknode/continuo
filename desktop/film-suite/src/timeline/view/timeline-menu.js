// T2c pieces of the Timeline (BUILD-SPEC §6): the clip menu (right click), the track header
// toggles (lock / mute), the drop of a take from Media, and the ops each of them sends. Every
// item is an agent verb (delete, fit_to_beats, swap_take, insert/append, track lock/enabled
// through the same apply route), so Hermes can do what the menu does (P12).
import { useEffect, useLayoutEffect, useRef } from "../../shared/util/react.js";
import { jsx, jsxs } from "react/jsx-runtime";
import { FwIcon } from "../../shared/ui/icons.js";
import { formatTimecode, itemAt, storylineCuts } from "./timeline-model.js";
import { clipById } from "./timeline-keys.js";
import { nameOf } from "./timeline-hit.js";
import { isTakeId } from "../ops/timeline-take-ids.js";
import { FOOTAGE_DRAG, STILL_SECONDS } from "./timeline-add.js";

// Media feed tiles are drag sources of this type (fs-tl2 BUILD-SPEC §6, Shoot's FSH_BIN_DRAG pattern).
const TAKE_DRAG = 'application/x-fs-take'
// Lane w23-bins: Media's cut tiles (media-cuts.js CUT_DRAG; the same string, no import back into Media).
const CUT_DRAG = 'application/x-fs-cut'

/** The payload a Media tile puts on the drag: { ref, label } (a take), or a file of the artist's
 *  folders { kind: 'media', path, still, label } (application/x-fs-footage; registered on drop). */
function readTakeDrag(dataTransfer) {
  const types = dataTransfer ? [...(dataTransfer.types || [])] : []
  // Lane w23-bins (CUT-180): a cut tile from Media nests that cut ({ kind: 'cut', ref: <timeline id> }).
  if (types.includes(CUT_DRAG)) {
    try {
      const v = JSON.parse(dataTransfer.getData(CUT_DRAG) || 'null')
      return v && typeof v.id === 'string' && v.id ? { kind: 'cut', ref: v.id, label: typeof v.name === 'string' ? v.name.slice(0, 80) : '' } : null
    } catch { return null }
  }
  if (types.includes(FOOTAGE_DRAG)) {
    try {
      const v = JSON.parse(dataTransfer.getData(FOOTAGE_DRAG) || 'null')
      return v && typeof v.path === 'string' && v.path ? { kind: 'media', path: v.path, still: v.still === true, audio: v.audio === true, label: typeof v.label === 'string' ? v.label.slice(0, 80) : '' } : null
    } catch { return null }
  }
  if (!dataTransfer || !types.includes(TAKE_DRAG)) return null
  try {
    const v = JSON.parse(dataTransfer.getData(TAKE_DRAG) || 'null')
    return v && isTakeId(v.ref) ? { ref: v.ref, label: typeof v.label === 'string' ? v.label.slice(0, 80) : '' } : null
  } catch { return null }
}

/**
 * Where a dropped take goes: on V1 at the nearest edit point (insert, ripple), on V2 at the
 * pointer frame (overlay). The route fills in the take's media facts (frames, rate).
 */
function dropOps(model, take, { track, frame }) {
  // A take (application/x-fs-take) or a registered file of the artist's folders (kind media; a picture
  // is a still of STILL_SECONDS, like Add to cut).
  const still = Math.max(1, Math.round(STILL_SECONDS * model.rate.num / model.rate.den))
  const kind = take.kind === 'media' || take.kind === 'cut' ? take.kind : 'take'
  const clip = { source: { kind, ref: take.ref }, label: take.label || '', ...(take.still ? { duration_frames: still } : {}) }
  if (track.role === 'storyline') {
    const points = [0, ...storylineCuts(model).map(c => c.frame), track.items.length ? track.items[track.items.length - 1].end : 0]
    const at = points.reduce((best, p) => (Math.abs(p - frame) < Math.abs(best - frame) ? p : best), points[0])
    const index = points.indexOf(at)
    return { ops: [{ op: 'insert', clip, at_frame: at, track: track.id }], label: `Insert ${take.label || 'take'} at ${formatTimecode(model.startTc + at, model.rate)}`, index, at }
  }
  return { ops: [{ op: 'overwrite', clip, at_frame: Math.max(0, frame), track: track.id }], label: `Place ${take.label || 'take'} on ${track.id} at ${formatTimecode(model.startTc + frame, model.rate)}`, at: frame }
}

/** Track lock / mute as the document's own fields (schema: track.locked, track.enabled) via write. */
function trackToggled(state, trackId, field) {
  const next = JSON.parse(JSON.stringify(state))
  const tl = next.timelines.find(t => t.id === next.active) || next.timelines[0]
  const track = tl.tracks.find(t => t.id === trackId)
  track[field] = !track[field]
  return { state: next, value: track[field] }
}

/** The fit-to-beats op of a selection: the song's downbeats as the pinned map has them.
 *  w35-ui-3 (critic run 3 #8): the song on A1 Music is not enough; its beats come from the song's analysis on this
 *  computer (readMusicLane: /music/evidence/import-v6 + /music/map/resolve). A song placed but never analysed (the sample
 *  film's pad) has no map, and the refusal said "needs the song on the music lane" while the song sat there. The refusal
 *  now names what is missing: no song, the beats still being read (lane = { loading }), or the song's analysis. */
function fitOps(model, ids, music, lane = null) {
  const map = music && music.map ? music.map : null
  if (!model.music || model.music.empty) return { refuse: 'Put a song on the music lane' }
  if (!map && lane && lane.loading) return { refuse: 'Reading the song’s beats…' }
  if (!map) {
    const item = model.music.onTrack ? model.tracks.flatMap(t => t.items || []).find(i => i.id === model.music.onTrack) : null
    const name = item && item.label && item.label !== 'Sound' ? `“${item.label}”` : 'The song'
    // w36-disabled GEM-204 (merge-141): the refusal is the reason only; the tool tip reads "Fit to beats · <reason>".
    // readMusicLane throws when the song has no analysis here; an answer without a map is a map that could not be read.
    if (!(lane && /not been analysed/.test(lane.error || ''))) return { refuse: `Needs the song’s beats: the beat map of ${name === 'The song' ? 'the song' : name} could not be read. Open it in Audio to analyse it again.` }
    return { refuse: `Needs the song’s beats: ${name} has not been analysed on this computer. Open it in Audio to analyse it.` }
  }
  const story = model.tracks.find(t => t.role === 'storyline')
  const clips = ids.filter(id => story.items.some(i => i.id === id))
  if (!clips.length) return { refuse: 'Select clips on V1' }
  return { ops: [{ op: 'fit_to_beats', clips, grid: 'beat', map }], label: `Fit ${clips.length === 1 ? nameOf(clipById(model, clips[0]).item) : clips.length + ' clips'} to beats` }
}

function ClipMenu({ menu, model, items, onRun, onClose }) {
  const ref = useRef(null)
  // A long menu (a take with Detach sound to A1-A3) opened low in the pane moves up / left so it stays inside.
  useLayoutEffect(() => {
    const m = ref.current, box = m && m.offsetParent
    if (!m || !box) return
    // Taller than the pane (a take's full menu in the 496 px split): it scrolls inside the pane.
    m.style.maxHeight = (box.clientHeight - 8) + 'px'
    const top = Math.max(0, Math.min(menu.y, box.clientHeight - m.offsetHeight - 4)), left = Math.max(0, Math.min(menu.x, box.clientWidth - m.offsetWidth - 4))
    m.style.top = top + 'px'; m.style.left = left + 'px'
  }, [menu.x, menu.y, items.length])
  useEffect(() => {
    const down = event => { if (ref.current && !ref.current.contains(event.target)) onClose() }
    const key = event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose() } }
    document.addEventListener('pointerdown', down, true)
    document.addEventListener('keydown', key, true)
    const first = ref.current && ref.current.querySelector('button:not([aria-disabled=true])')
    if (first) first.focus()
    return () => { document.removeEventListener('pointerdown', down, true); document.removeEventListener('keydown', key, true) }
  }, [])
  return jsx('div', {
    ref, className: 'fw-menu tlv-menu', role: 'menu', 'aria-label': menu.title, 'data-testid': 'tl-menu', style: { left: menu.x + 'px', top: menu.y + 'px' },
    children: items.map((it, i) => it.sep ? jsx('div', { className: 'fw-menu-sep', role: 'separator' }, 's' + i)
      : it.head ? jsx('div', { className: 'fw-menu-h', children: it.head }, 'h' + i)
        : jsxs('button', { type: 'button', role: 'menuitem', className: it.danger ? 'fw-menu-i is-danger' : 'fw-menu-i', 'data-cmd': it.id, 'aria-disabled': it.why ? 'true' : undefined, 'aria-description': it.why || undefined, title: it.why || it.title || undefined,
          onClick: () => { if (it.why) return; onClose(); onRun(it) }, children: [
            jsx('span', { className: 'tlv-menu-t', children: it.label }, 't'),
            it.key || it.hint ? jsx('span', { className: 'fw-menu-k', children: it.key || it.hint }, 'k') : null
          ] }, it.id))
  })
}

/** Lock / mute toggles of one track header (>= 24x24, aria-pressed, word + icon per C6). */
function TrackToggles({ track, onToggle }) {
  const btn = (field, on, icon, word, title) => jsx('button', {
    type: 'button', className: 'tlv-tog fw-b', 'aria-pressed': on, 'data-testid': `tl-${field}-${track.id}`, title, 'aria-label': `${word} ${track.id}`,
    onPointerDown: e => e.stopPropagation(), onClick: e => { e.stopPropagation(); onToggle(track.id, field) },
    children: jsx(FwIcon, { name: icon })
  })
  return jsxs('span', { className: 'tlv-togs', children: [
    btn('locked', track.locked, track.locked ? 'lock' : 'unlock', track.locked ? 'Unlock' : 'Lock', track.locked ? `${track.id} is locked: click to unlock` : `Lock ${track.id} (no edits)`),
    track.lane === 'music'
      ? btn('enabled', !track.enabled, 'vol', track.enabled ? 'Mute' : 'Unmute', track.enabled ? `Mute the music (${track.id}) in the monitor and the film` : `The music (${track.id}) is muted: click to hear it`)
      : btn('enabled', !track.enabled, track.enabled ? 'eye' : 'eye-off', track.enabled ? 'Hide' : 'Show', track.enabled ? `Hide ${track.id} in the monitor` : `${track.id} is hidden: click to show`)
  ] })
}

export { CUT_DRAG, ClipMenu, TAKE_DRAG, TrackToggles, dropOps, fitOps, itemAt, readTakeDrag, trackToggled }
