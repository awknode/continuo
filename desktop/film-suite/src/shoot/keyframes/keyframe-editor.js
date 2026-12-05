// Migrated declarations: original text and comments preserved where they still apply.
import { FwButton } from "../../shared/ui/primitives/slider.js";
import { KF_DISPLACED_EVENT } from "../parts/use-shoot-persistence.js";
import { FwIcon } from "../../shared/ui/icons.js";
import { measureImage } from "../../shared/ui/thumbnails/media-stream-url.js";
import { FIT_OPTIONS, FPS, IMAGE_FILTERS, MAX_KEYFRAMES, MAX_UNDO, RATIO_VALUES } from "../../shared/util/constants.js";
import { byFrame, closestRatio, newKeyframe, sameRatio, wrongKind } from "../../shared/util/media/by-frame.js";
import { formatFrameTimecode } from "../continuation/format-frame-timecode.js";
import { dragTypes, droppedFiles, isUrl, pathsFromDrop, pickPaths } from "../../shared/util/paths/is-url.js";
import { droppedPictures, stageDroppedPictures, stagePickedPictures } from "./dropped-picture.js";
import { $shootMediaFolders } from "../../shared/api/state.js";
import { mediaPathInRoot } from "../../shared/util/media/by-frame.js";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "../../shared/util/react.js";
import { stageOpeningFrame } from "../../image/components/fim-model-header.js";
import { assetName, rememberAssetName } from "./asset-field.js";
import { KeyframeCard, kfGeometry } from "./keyframe-card.js";
import { kfFreeFrame, kfLayout, kfPackUnder, kfPlace, kfRole, kfScaled, kfSlotPlace, kfSnap } from "./keyframe-ops.js";
import { KF_CSS } from "./keyframe-track-css.js";
import { CHAIN_TRACK_CSS, ChainStrip, ChainInspector, chainSlots } from "../chain/chain-track.js";
import { SegmentedControl, cn, haptic } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";

/** px between the track's sides and the clip span: room for the ruler's end labels. */
const KF_EDGE = 8

// A Bin picture dragged from Shoot's dock (fsh-bin-drag.js FSH_BIN_DRAG).
const BIN_DRAG = 'application/x-fsh-bin'
const IMAGE_JOB_RE = /^imgjob_[0-9a-f]{32}$/
// Lane p6-vid: a picture file of an approved folder dragged from the Media column (media-column.js PICTURE_DRAG),
// a folder file as a cut source (timeline-add.js FOOTAGE_DRAG) and a take (application/x-fs-take).
const PICTURE_DRAG = 'application/x-fs-picture'
const FOOTAGE_DRAG = 'application/x-fs-footage'
const TAKE_DRAG = 'application/x-fs-take'
/** How long a refused drop shows its reason at the drop spot (ms). */
const REFUSAL_MS = 2000
/** Lane p6-vid (VID-091): one time notation on the Video page, SMPTE at the track's frame rate. */
const frameLabel = frame => formatFrameTimecode(frame, FPS)

/** The keyframe track (R-12): each keyframe is its picture placed at its frame
 *  on a timed track, the way an NLE keyframe lane works (Premiere's Effect
 *  Controls, Resolve's keyframe track): drag it along the track (whole frames,
 *  snapping to the opening / closing frame and to whole seconds; Alt = free),
 *  drop a picture on the track to add one at the drop time, Delete removes the
 *  selected one. The ruler is its own row above the pictures, in seconds at
 *  24 fps; every position is a whole frame. The exact frame of the selected
 *  keyframe is typed in the line under the track. The state is unchanged:
 *  `keyframes [{id, source, frame, fit}]`, so /submit bodies stay the same.
 *
 *  Every structural change goes through `commit`, which snapshots first; Undo
 *  (Ctrl+Z) takes it back. */
// w35-ui item 10: the width of one ruler timecode ("00:00:00:00") at the ruler's font, measured once per mount (canvas,
// the ruler's computed font); 84 px until the box exists.
function useRulerLabelWidth(boxRef) {
  const [w, setW] = useState(84)
  useLayoutEffect(() => {
    const box = boxRef.current
    if (!box || typeof document === 'undefined') return
    const probe = document.createElement('span'); probe.className = 'fsh-kf-rl'; probe.style.visibility = 'hidden'; probe.textContent = '00:00:00:00'
    const host = box.querySelector('[data-testid="fsh-kf-ruler"]') || box
    host.appendChild(probe)
    const m = Math.ceil(probe.getBoundingClientRect().width)
    probe.remove()
    if (m > 0 && m !== w) setW(m)
  })
  return w
}

function KeyframeEditor({
  value,
  onChange,
  maxFrame,
  invalidIds,
  onNotice,
  aspectRatio,
  onAspectRatio,
  durationCap,
  onDuration,
  // A catalog target that fits every picture itself (its note says how) has
  // no per-row fit and no crop suggestion.
  fitNote = '',
  // 'ends': frame 0 opens and the last frame closes the take (First / Last,
  // Guide between); 'guides': every picture only guides; null: numbered.
  roles = null,
  // Kept for callers of the old editor; the role now comes from `roles`.
  frameRole = null,
  ownerScope = '',
  // Lane w9-chain-ui: the shot's chain when it has a guide (use-shot-chain.js). Then this track IS the
  // mark track: rows are marks, gestures are chain applies, the guide's frames are its background.
  chain = null,
  // Lane p6-vid: the drop hint the overview row carried ("Pictures: the keyframe track"), on the track while it is open.
  hint = ''
}) {
  const roleMode = chain ? null : roles || (frameRole ? 'ends' : null)
  const [preview, setPreview] = useState(null)
  const rows = useMemo(() => (chain ? chain.rows.map(row => (preview && preview.id === row.id ? { ...row, frame: preview.frame } : row)) : [...value]).sort(byFrame), [value, chain, preview])
  const limit = chain ? chain.max : MAX_KEYFRAMES
  const [dims, setDims] = useState({})
  const [selectedId, setSelectedId] = useState('')
  const [depth, setDepth] = useState(0)
  const [over, setOver] = useState(null)
  const [busy, setBusy] = useState(false)
  // Lane p6-vid (VID-093): a refused drop says why AT the drop spot, briefly, never as a lasting line under the prompt.
  const [refusal, setRefusal] = useState(null)
  const dropAt = useRef(null)
  const refusalTimer = useRef(0)
  useEffect(() => () => clearTimeout(refusalTimer.current), [])
  const refuse = (text, frame = dropAt.current) => {
    haptic('error')
    if (frame === null || frame === undefined) { onNotice(text); return }
    clearTimeout(refusalTimer.current)
    setRefusal({ text, frame, at: Date.now() })
    refusalTimer.current = setTimeout(() => setRefusal(null), REFUSAL_MS)
  }
  const [width, setWidth] = useState(0)
  const [menu, setMenu] = useState(null) // lane p5e-vid: the track's context menu { x, y, id, frame }
  const history = useRef([])
  const lastPush = useRef({ at: 0, label: '' })
  // Lane p7-vid (VID-098): a Hermes write replaced this page's unsaved keyframes: they become one undo step here.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined
    const on = event => {
      const d = event && event.detail
      if (!d || !Array.isArray(d.rows) || !d.projectId || !String(ownerScope || '').includes(d.projectId)) return
      history.current = [...history.current, d.rows].slice(-MAX_UNDO)
      lastPush.current = { at: 0, label: '' }
      setDepth(history.current.length)
    }
    window.addEventListener(KF_DISPLACED_EVENT, on)
    return () => window.removeEventListener(KF_DISPLACED_EVENT, on)
  }, [ownerScope])
  const boxRef = useRef(null)
  const drag = useRef(null)
  const full = rows.length >= limit
  const selected = rows.find(row => row.id === selectedId) || rows[0] || null
  const selIndex = selected ? rows.indexOf(selected) : -1

  useLayoutEffect(() => {
    const el = boxRef.current
    if (!el) return undefined
    const read = () => setWidth(el.clientWidth)
    read()
    if (typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(read)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // -- history ---------------------------------------------------------------
  const snapshot = () => {
    history.current = [...history.current, value].slice(-MAX_UNDO)
    lastPush.current = { at: 0, label: '' }
    setDepth(history.current.length)
  }
  /** Snapshot, then change. Repeats of the same labelled edit inside a short
   *  window fold into one entry, so typing a frame is a single undo. */
  const commit = (next, label) => {
    const at = Date.now()
    if (!label || label !== lastPush.current.label || at - lastPush.current.at > 700) {
      history.current = [...history.current, value].slice(-MAX_UNDO)
      setDepth(history.current.length)
    }
    lastPush.current = { at, label: label || '' }
    onChange(next)
  }
  const undo = () => {
    if (!history.current.length) return
    const past = history.current[history.current.length - 1]
    history.current = history.current.slice(0, -1)
    lastPush.current = { at: 0, label: '' }
    setDepth(history.current.length)
    onChange(past)
    haptic('selection')
  }
  const update = (id, key, next) =>
    commit(value.map(row => (row.id === id ? { ...row, [key]: key === 'frame' ? Number(next) : next } : row)), `${key}:${id}`)

  const nextFreeFrame = current => {
    const taken = new Set(current.map(row => Number(row.frame)))
    const last = [...current].sort(byFrame)[current.length - 1]
    let next = Math.min(maxFrame, last ? Math.max(0, Number(last.frame) + FPS) : 0)
    while (taken.has(next) && next < maxFrame) next += 1
    while (taken.has(next) && next > 0) next -= 1
    return next
  }
  const add = () => {
    const row = newKeyframe(nextFreeFrame(rows))
    commit([...value, row])
    setSelectedId(row.id)
  }

  /** Ripple delete. Removing the HEAD slides the survivors back so the new
   *  first keyframe inherits the old one's position; removing from the middle
   *  or the tail leaves the timeline alone. */
  const remove = id => {
    if (chain) { void chain.ops.remove(id); haptic('selection'); return }
    if (rows.length <= 1) return
    const before = [...value].sort(byFrame)
    const at = before.findIndex(item => item.id === id)
    const kept = before.filter(item => item.id !== id)
    const shift = kept.length && before[0].id === id ? (Number(kept[0].frame) || 0) - (Number(before[0].frame) || 0) : 0
    commit(kept.map(row => ({ ...row, frame: Math.max(0, (Number(row.frame) || 0) - shift) })))
    const nextId = (kept[Math.min(at, kept.length - 1)] || {}).id || ''
    setSelectedId(nextId)
    // Keep focus on the track (the removed picture had it), so Delete / Ctrl+Z keep working.
    setTimeout(() => { const box = boxRef.current; const el = box && [...box.querySelectorAll('[data-testid="fsh-kf-marker"]')].find(item => item.getAttribute('aria-pressed') === 'true'); if (el) el.focus() }, 0)
    haptic('selection')
  }

  /** Even spacing end to end. */
  const distribute = () => {
    const step = rows.length > 1 ? maxFrame / (rows.length - 1) : 0
    commit(rows.map((row, index) => ({ ...row, frame: Math.round(index * step) })))
    haptic('selection')
  }

  // -- shapes ----------------------------------------------------------------
  const sourceKey = rows.map(row => row.source.trim()).join('\u0000')
  useEffect(() => {
    const sources = sourceKey.split('\u0000').filter(Boolean)
    if (!sources.length) return undefined
    let live = true
    void Promise.all(sources.map(source => measureImage(source).then(found => [source, found]))).then(pairs => {
      if (!live) return
      setDims(current => {
        let changed = false
        const next = { ...current }
        for (const [source, found] of pairs) if (found && !next[source]) { next[source] = found; changed = true }
        return changed ? next : current
      })
    })
    return () => { live = false }
  }, [sourceKey])

  const target = RATIO_VALUES[aspectRatio] || 0
  const shapeOf = row => dims[row.source.trim()] || null
  const offFrame = row => { const shape = shapeOf(row); return Boolean(target && shape && !sameRatio(shape.w / shape.h, target)) }
  const measured = rows.map(shapeOf).filter(Boolean)
  // `sharedShape`: the stills agree with each other; `shared`: that shape is
  // also one the service can be asked for.
  const sharedShape = measured.length && measured.every(shape => sameRatio(shape.w / shape.h, measured[0].w / measured[0].h)) ? measured[0].w / measured[0].h : 0
  const sharedName = sharedShape ? closestRatio(sharedShape) : ''
  const shared = sharedName && sameRatio(sharedShape, RATIO_VALUES[sharedName]) ? sharedName : ''
  const offFrameRows = rows.filter(offFrame)
  const strandedRows = rows.filter(row => Number(row.frame) > maxFrame)
  const lastFrame = rows.length ? Number(rows[rows.length - 1].frame) || 0 : 0
  const applyFit = (ids, fit) => { const wanted = new Set(ids); commit(value.map(row => (wanted.has(row.id) ? { ...row, fit } : row))); haptic('selection') }

  // Stranded keyframes outrank a crop suggestion: they block the submit.
  const reconcile = chain ? null : strandedRows.length
    ? { text: `${strandedRows.length} keyframe${strandedRows.length > 1 ? 's' : ''} past the ${Math.round(maxFrame / FPS)} s end.`,
        actions: [
          { label: 'Park at end', run: () => commit(kfPackUnder([...value].sort(byFrame), maxFrame)) },
          { label: 'Compress', run: () => commit(kfScaled(value, maxFrame / Math.max(1, lastFrame), maxFrame)) },
          { label: `Extend to ${Math.min(durationCap, Math.ceil(lastFrame / FPS))} s`, run: () => onDuration(Math.min(durationCap, Math.ceil(lastFrame / FPS))) }
        ] }
    : fitNote ? null
      : shared && shared !== aspectRatio ? { text: `Your stills are ${shared}.`, actions: [{ label: `Use ${shared}`, run: () => onAspectRatio(shared) }] }
        : target && offFrameRows.length
          ? { text: `${offFrameRows.length} still${offFrameRows.length > 1 ? 's' : ''} outside the ${aspectRatio} frame.`,
              actions: [{ label: 'Crop all', run: () => applyFit(offFrameRows.map(row => row.id), 'fill') }, { label: 'Pad all', run: () => applyFit(offFrameRows.map(row => row.id), 'fit') }] }
          : !target && measured.length > 1 && !sharedShape ? { text: 'Stills have different shapes.', actions: [] } : null

  // -- geometry --------------------------------------------------------------
  const geo = kfGeometry(target || (sharedShape || 16 / 9))
  const rulerLabelW = useRulerLabelWidth(boxRef)
  const boxW = width || 640
  // The clip span starts and ends near the track's sides; the end pictures sit
  // inside it (kfPlace), so it only keeps room for the ruler's end labels.
  const inset = Math.min(KF_EDGE, Math.floor(boxW / 4))
  const laneW = Math.max(40, boxW - 2 * inset)
  const span = Math.max(1, maxFrame)
  const xOf = frame => Math.round(inset + (Math.max(0, Math.min(span, Number(frame) || 0)) / span) * laneW)
  const frameAt = clientX => {
    const box = boxRef.current && boxRef.current.getBoundingClientRect()
    if (!box) return 0
    return ((clientX - box.left - (boxRef.current.clientLeft || 0) - inset) / laneW) * span
  }
  const seconds = maxFrame / FPS
  // w35-ui item 10 (critic #4 / CRT-001): labels are thinned by their measured width (11 SMPTE characters at the ruler's
  // font, rulerLabelW) plus air; the first label hangs right of its tick and the last left of it, so the last mark is
  // dropped when it would touch the one before (its tick stays).
  const labelW = rulerLabelW + 8
  const step = [1, 2, 5, 10, 15, 30, 60].find(s => (s * FPS / span) * laneW >= labelW) || 60
  const marks = []
  for (let second = 0; second * FPS <= maxFrame; second += step) marks.push(second)
  const xs = s => xOf(s * FPS)
  // label boxes: first [x, x+w], last (when is-last) [x-w, x], others centred
  const boxOf = (s, i, n) => { const x = xs(s); const lastEnd = i === n - 1 && i > 0 && s * FPS >= maxFrame - FPS; return i === 0 ? [x, x + rulerLabelW] : lastEnd ? [x - rulerLabelW, x] : [x - rulerLabelW / 2, x + rulerLabelW / 2] }
  // every neighbour pair (the first is anchored left, the last right): drop the inner label of a colliding pair
  for (let guard = 0; guard < 64 && marks.length > 1; guard++) {
    const n = marks.length; let bad = -1
    for (let i = 1; i < n; i++) { const a = boxOf(marks[i - 1], i - 1, n), b = boxOf(marks[i], i, n); if (b[0] < a[1] + 4) { bad = i; break } }
    if (bad < 0) break
    marks.splice(bad === n - 1 && n > 2 ? n - 2 : bad, 1)
  }
  const ticks = []
  for (let second = 1; second * FPS <= maxFrame; second += 1) ticks.push(second)

  // -- adding pictures -------------------------------------------------------
  const usable = paths => {
    const list = paths.filter(Boolean)
    const ok = list.filter(path => !wrongKind(path, 'image'))
    if (ok.length < list.length) refuse(wrongKind(list.find(path => wrongKind(path, 'image')), 'image'))
    return ok
  }
  /** Pictures dropped (or picked) at `frame`: the first lands there, the rest on
   *  the next free frames after it; a drop on a picture replaces that picture.
   *  "Add images" onto an untouched track spreads them over the whole take. */
  const absorbPaths = (paths, { frame = null, onto = '' } = {}) => {
    const queue = usable(paths)
    if (!queue.length) return
    const untouched = rows.length === 1 && !rows[0].source.trim() && !Number(rows[0].frame)
    let next = rows
    let pick = ''
    if (onto) { next = next.map(row => (row.id === onto && queue.length ? { ...row, source: queue.shift() } : row)); pick = onto }
    if (frame === null) next = next.map(row => { if (row.source.trim() || !queue.length) return row; if (!pick) pick = row.id; return { ...row, source: queue.shift() } })
    let at = frame
    while (queue.length && next.length < MAX_KEYFRAMES) {
      // An empty keyframe on the drop frame takes the picture instead of a new one beside it.
      // Lane w20-vid (VID-079): on an untouched track the one empty keyframe is the slot every first picture fills
      // (Resolve/Premiere fill the slot under the pointer); a drop anywhere on the track never adds a Guide beside an
      // empty First.
      const blank = frame !== null && (untouched && !next[0].source.trim() ? next[0] : next.find(row => !row.source.trim() && Number(row.frame) === Math.round(at)))
      const place = frame === null ? nextFreeFrame(next) : blank ? Number(blank.frame) : kfFreeFrame(next, at, '', maxFrame)
      const row = blank ? { ...blank, source: queue.shift() } : { ...newKeyframe(place), source: queue.shift() }
      next = blank ? next.map(item => (item.id === blank.id ? row : item)) : [...next, row]
      if (!pick) pick = row.id
      // The rest of a multi-picture drop still lands at the drop frame once First took the first picture.
      if (frame !== null && !(untouched && blank && blank.id === rows[0].id)) at = place + 1
    }
    if (untouched && frame === null && !onto && next.length > 1) {
      const gap = maxFrame / (next.length - 1)
      next = next.map((row, index) => ({ ...row, frame: Math.round(index * gap) }))
    }
    commit(next)
    if (pick) setSelectedId(pick)
    haptic('selection')
    if (queue.length) onNotice(`Kept the first ${MAX_KEYFRAMES} pictures: this model takes at most ${MAX_KEYFRAMES} keyframes.`)
  }
  const pickOne = async title => {
    const [picked] = await pickPaths({ filters: IMAGE_FILTERS, title })
    if (!picked) return ''
    const refusal = wrongKind(picked, 'image')
    if (refusal) { onNotice(refusal); haptic('error'); return '' }
    return picked
  }
  // Lane w41-safe2 (VID-173): a picture chosen in the open dialog from a folder the project does not know is taken by
  // itself (imported, then staged for Video like a dropped picture); its folder never joins the project's folders.
  // A picture inside an approved folder keeps its path, as before.
  const takePicked = async paths => {
    const roots = (($shootMediaFolders.get() || {}).roots) || []
    const known = path => isUrl(path) || roots.some(root => mediaPathInRoot(path, root))
    const strange = paths.filter(path => !known(path))
    // Only inside a project (its folder list is what F5 saw grow); Loose work keeps placing paths as before.
    if (!strange.length || chain || !/^film_owner:prj_/.test(String(ownerScope || ''))) return paths
    setBusy(true)
    try {
      const { paths: staged, labels, error } = await stagePickedPictures(strange, ownerScope)
      for (const path of staged) rememberAssetName(path, labels[path])
      if (error && !staged.length) refuse(error)
      const map = new Map(strange.map((path, i) => [path, staged[i]]))
      return error && staged.length < strange.length ? [...paths.filter(known), ...staged] : paths.map(path => (known(path) ? path : map.get(path))).filter(Boolean)
    } finally { setBusy(false) }
  }
  const browseInto = async id => { const picked = await pickOne('Choose a keyframe picture'); const [taken] = picked ? await takePicked([picked]) : []; if (taken) { update(id, 'source', taken); haptic('selection') } }
  const browseMany = async () => absorbPaths(await takePicked(await pickPaths({ filters: IMAGE_FILTERS, multiple: true, max: MAX_KEYFRAMES, title: 'Choose keyframe pictures' })))
  const browseAt = async frame => { const picked = await pickOne('Choose a keyframe picture'); const taken = picked ? await takePicked([picked]) : []; if (taken.length) absorbPaths(taken, { frame }) }

  /** A Bin picture: prepared like "Use in Shoot", named by its label. */
  const fromBin = async (event, frame, onto) => {
    let data = null
    try { data = JSON.parse(event.dataTransfer.getData(BIN_DRAG) || 'null') } catch { data = null }
    if (!data || data.kind !== 'image' || !IMAGE_JOB_RE.test(String(data.id || ''))) { refuse('Only pictures', frame); return }
    if (!ownerScope || busy) return
    setBusy(true)
    try {
      const staged = await stageOpeningFrame(ownerScope, data.id)
      if (staged.error) { refuse(staged.error, frame); return }
      rememberAssetName(staged.path, data.label || '')
      absorbPaths([staged.path], onto ? { onto } : { frame })
    } finally { setBusy(false) }
  }
  /** A folder file from the Media column: its path (already inside an approved folder, listed by /media/list). */
  const folderPicture = event => {
    const read = type => { try { return JSON.parse(event.dataTransfer.getData(type) || 'null') } catch { return null } }
    const pic = read(PICTURE_DRAG)
    if (pic && typeof pic.path === 'string' && pic.path) return { path: pic.path, label: pic.label || '' }
    const footage = read(FOOTAGE_DRAG)
    if (footage && footage.still && typeof footage.path === 'string' && footage.path) return { path: footage.path, label: footage.label || '' }
    return null
  }
  const accepts = event => { if (chain) return false; const types = dragTypes(event); return [ 'Files', 'text/uri-list', BIN_DRAG, PICTURE_DRAG, FOOTAGE_DRAG, TAKE_DRAG ].some(type => types.includes(type)) }
  const onDrop = (event, onto = '') => {
    if (!accepts(event)) return
    event.preventDefault()
    event.stopPropagation()
    const frame = kfSnap(frameAt(event.clientX), maxFrame, true)
    setOver(null)
    const types = dragTypes(event)
    if (types.includes(BIN_DRAG)) { void fromBin(event, frame, onto); return }
    dropAt.current = frame
    try {
      const folder = folderPicture(event)
      if (folder) { if (folder.label) rememberAssetName(folder.path, folder.label); absorbPaths([folder.path], onto ? { onto } : { frame }); return }
      if (types.includes(FOOTAGE_DRAG) || types.includes(TAKE_DRAG)) { refuse('Only pictures', frame); return }
      const picked = pathsFromDrop(event)
      if (picked.length) { absorbPaths(picked, onto ? { onto } : { frame }); return }
      // Pictures from outside Hermes come in by their bytes (imported, then staged for Video like a Bin picture).
      const pictures = droppedPictures(event)
      if (!pictures.length) { refuse(droppedFiles(event).length ? 'Only pictures' : 'No readable file', frame); return }
      if (!ownerScope || busy) return
      setBusy(true)
      void stageDroppedPictures(pictures, ownerScope).then(({ paths, labels, error }) => {
        for (const path of paths) rememberAssetName(path, labels[path])
        if (paths.length) absorbPaths(paths, onto ? { onto } : { frame })
        else refuse(error || 'No readable file', frame)
      }).finally(() => setBusy(false))
    } finally { dropAt.current = null }
  }
  const dragOver = (event, onto = '') => {
    if (!accepts(event)) return
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
    const frame = onto ? null : kfSnap(frameAt(event.clientX), maxFrame, true)
    setOver(current => (current && current.onto === onto && current.frame === frame ? current : { onto, frame }))
  }

  // -- retiming --------------------------------------------------------------
  const retime = (id, wanted, free, label) => {
    const frame = kfFreeFrame(rows, kfSnap(wanted, maxFrame, free), id, maxFrame)
    // A mark moves on the page while dragged; the drop (or a key) is one move_mark.
    if (chain) { setPreview({ id, frame }); if (label) void chain.ops.move(id, frame).finally(() => setPreview(null)); return }
    const next = value.map(row => (row.id === id ? { ...row, frame } : row))
    if (label) commit(next, label)
    else onChange(next)
  }
  const cardHandlers = (row, index) => ({
    onPointerDown: event => {
      if (event.button !== 0) return
      setSelectedId(row.id)
      drag.current = { id: row.id, x: event.clientX, from: Number(row.frame) || 0, start: frameAt(event.clientX), moved: false }
      event.currentTarget.setPointerCapture(event.pointerId)
    },
    onPointerMove: event => {
      const d = drag.current
      if (!d || d.id !== row.id) return
      if (!d.moved) { if (Math.abs(event.clientX - d.x) < 3) return; d.moved = true; if (!chain) snapshot() }
      retime(row.id, d.from + (frameAt(event.clientX) - d.start), event.altKey)
    },
    onPointerUp: event => {
      const d = drag.current
      if (!d || d.id !== row.id) return
      drag.current = null
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
      if (d.moved) haptic('selection')
      if (d.moved && chain && preview && preview.id === row.id) void chain.ops.move(row.id, preview.frame).finally(() => setPreview(null))
    },
    onKeyDown: event => {
      const frame = Number(row.frame) || 0
      const jump = event.shiftKey ? FPS : 1
      const wanted = event.key === 'ArrowLeft' ? frame - jump : event.key === 'ArrowRight' ? frame + jump : event.key === 'Home' ? 0 : event.key === 'End' ? maxFrame : null
      if (wanted !== null) { event.preventDefault(); setSelectedId(row.id); retime(row.id, wanted, true, `nudge:${row.id}`); return }
      if (event.key === 'Enter' && !chain) { event.preventDefault(); void browseInto(row.id) }
    },
    onFocus: () => setSelectedId(row.id),
    onDoubleClick: () => { if (!chain) void browseInto(row.id) },
    onContextMenu: event => { event.preventDefault(); event.stopPropagation(); setSelectedId(row.id); openMenu(event, { id: row.id }) },
    onDragOver: event => dragOver(event, row.id),
    onDragLeave: () => setOver(null),
    onDrop: event => onDrop(event, row.id)
  })

  // Lane p5e-vid (charter Video 11): add / remove also in the context menu (right-click a picture or the free track).
  const openMenu = (event, at) => {
    const box = boxRef.current ? boxRef.current.getBoundingClientRect() : { left: 0, top: 0 }
    setMenu({ x: Math.round(event.clientX - box.left), y: Math.round(event.clientY - box.top), ...at })
  }
  const menuItems = !menu ? [] : menu.id
    ? (chain ? [{ id: 'remove', label: 'Remove mark', keys: 'Del', run: () => remove(menu.id) }] : [
        { id: 'pick', label: 'Choose picture…', keys: 'Enter', run: () => void browseInto(menu.id) },
        { id: 'remove', label: 'Remove keyframe', keys: 'Del', why: rows.length <= 1 ? 'The last keyframe stays' : '', run: () => remove(menu.id) }])
    : chain ? [{ id: 'add', label: 'Add mark here', run: () => void chain.ops.add(menu.frame) }] : [
        { id: 'add', label: `Add keyframe at frame ${menu.frame}`, why: full ? `${limit} keyframes at most` : '', run: () => void browseAt(menu.frame) },
        { id: 'images', label: 'Add images…', why: full ? `${limit} keyframes at most` : '', run: () => void browseMany() }]
  const menuEl = menu ? [
    jsx('div', { className: 'fw-menu-scrim fsh-kf-scrim', onPointerDown: () => setMenu(null), onContextMenu: event => { event.preventDefault(); setMenu(null) } }, 'mscrim'),
    jsx('div', { className: 'fw-menu fsh-kf-menu', role: 'menu', 'aria-label': 'Keyframe', 'data-testid': 'fsh-kf-menu', style: { left: `${Math.max(4, Math.min(menu.x, boxW - 212))}px`, top: `${menu.y}px` },
      onKeyDown: event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setMenu(null) } },
      children: menuItems.map(item => jsxs('button', { type: 'button', role: 'menuitem', className: 'fw-menu-i', 'data-cmd': item.id, 'aria-disabled': item.why ? 'true' : undefined, title: item.why || undefined,
        onClick: () => { if (item.why) return; setMenu(null); item.run() }, children: [jsx('span', { className: 'fw-grow', children: item.label }, 'l'), item.keys ? jsx('span', { className: 'fw-menu-k', children: item.keys }, 'k') : null] }, item.id)) }, 'menu')
  ] : []

  // -- view ------------------------------------------------------------------
  const roleOf = frame => (roleMode ? kfRole(frame, maxFrame, roleMode === 'ends') : '')
  const placeOf = frame => `frame ${Number(frame) || 0} (${frameLabel(frame)})`
  const cover = row => (fitNote ? /crop/i.test(fitNote) : row.fit === 'fill')
  // w35-ui item 8 (critic #1): one layout for every card, never overlapping (narrower cards when the lane is crowded).
  const layout = kfLayout(rows.map(row => xOf(row.frame)), geo.cardW, inset, inset + laneW)
  const layoutOf = new Map(rows.map((row, i) => [row.id, layout[i]]))
  const placeOfRow = row => layoutOf.get(row.id) || { ...kfPlace(xOf(row.frame), geo.cardW, inset, inset + laneW), width: geo.cardW }
  const slot = full || (chain && chain.placement === 'first_last') ? null : kfSlotPlace(rows.map(row => { const p = placeOfRow(row); return { l: p.left, r: p.left + p.width } }), inset, inset + laneW, geo.picW)
  const slotFrame = slot ? kfFreeFrame(rows, Math.round(((slot.x - inset) / laneW) * span), '', maxFrame) : -1
  const roleWords = { First: 'opening frame', Last: 'closing frame', Guide: 'guide' }

  const ruler = jsxs('div', { className: 'fsh-kf-ruler', 'data-testid': 'fsh-kf-ruler', children: [
    ...ticks.map(second => jsx('span', { className: 'fsh-kf-tk', style: { left: `${xOf(second * FPS)}px` } }, `t${second}`)),
    ...rows.map(row => jsx('span', { className: cn('fsh-kf-pin', selected && row.id === selected.id && 'is-sel'), style: { left: `${xOf(row.frame)}px` } }, `p${row.id}`)),
    ...marks.map((second, i) => jsx('span', { className: cn('fsh-kf-rl', i === 0 && 'is-first', i === marks.length - 1 && i > 0 && second * FPS >= maxFrame - FPS && 'is-last'), 'data-testid': 'fsh-kf-rl', 'data-second': second, style: { left: `${xOf(second * FPS)}px` }, children: frameLabel(second * FPS) }, `m${second}`))
  ] }, 'ruler')

  const track = jsxs('div', {
    className: cn('fsh-kf-track', geo.below && 'is-below'),
    'data-testid': 'fsh-kf-track',
    title: hint || undefined,
    onDragEnter: event => dragOver(event),
    onDragOver: event => dragOver(event),
    onDragLeave: event => { if (!event.currentTarget.contains(event.relatedTarget)) setOver(null) },
    onDrop: event => onDrop(event),
    onContextMenu: event => { event.preventDefault(); openMenu(event, { frame: kfFreeFrame(rows, kfSnap(frameAt(event.clientX), maxFrame, true), '', maxFrame) }) },
    children: [
      chain ? jsx(ChainStrip, { chain, inset, laneW, maxFrame }, 'strip') : null,
      ...(chain ? chainSlots({ chain, rows, maxFrame, xOf, geo, inset, laneW, placeOf }) : []),
      jsx('span', { className: 'fsh-kf-lane', 'data-testid': 'fsh-kf-lane', style: { position: 'absolute', top: 0, bottom: 0, left: `${inset}px`, width: `${laneW}px`, pointerEvents: 'none' } }, 'lane'),
      rows.length > 1 ? jsx('span', { className: 'fsh-kf-used', style: { left: `${xOf(rows[0].frame)}px`, width: `${Math.max(0, xOf(lastFrame) - xOf(rows[0].frame))}px` } }, 'used') : null,
      ...ticks.map(second => jsx('span', { className: 'fsh-kf-grid', style: { left: `${xOf(second * FPS)}px` } }, `g${second}`)),
      strandedRows.length ? jsx('span', { className: 'fsh-kf-end', style: { left: `${inset + laneW}px` } }, 'end') : null,
      over && !over.onto && over.frame !== null ? jsx('span', { className: 'fsh-kf-drop', 'data-testid': 'fsh-kf-drop', 'data-frame': over.frame, style: { left: `${xOf(over.frame)}px` } }, 'drop') : null,
      // Lane p5e-vid: while a picture is dragged over the lane, a picture-shaped drop cell at the frame it would land on.
      over && !over.onto && over.frame !== null ? jsx('span', { className: 'fsh-kf-dropcell', 'data-testid': 'fsh-kf-dropcell', 'data-frame': over.frame, style: { left: `${kfPlace(xOf(over.frame), geo.picW, inset, inset + laneW).left}px`, width: `${geo.picW}px` },
        children: jsx('span', { className: 'fsh-kf-cap', children: String(over.frame) }) }, 'dropcell') : null,
      refusal ? jsx('span', { className: 'fsh-kf-refusal', role: 'status', 'data-testid': 'fsh-kf-refusal', 'data-frame': refusal.frame,
        style: { left: `${kfPlace(xOf(refusal.frame), geo.picW, inset, inset + laneW).left}px`, width: `${geo.picW}px` }, title: refusal.text,
        children: refusal.text }, `refusal${refusal.at}`) : null,
      slotFrame >= 0
        ? jsx('button', { type: 'button', className: 'fsh-kf-slot fw-b', 'data-testid': 'fsh-kf-slot', 'data-frame': slotFrame, style: { left: `${slot.left}px`, width: `${slot.w}px` },
            'aria-label': `Add a keyframe at ${placeOf(slotFrame)}`, title: `Add a keyframe at ${placeOf(slotFrame)}`,
            onClick: () => (chain ? void chain.ops.add(slotFrame) : void browseAt(slotFrame)), children: jsx(FwIcon, { name: 'plus' }) }, 'slot')
        : null,
      ...rows.map((row, index) => {
        const frame = Number(row.frame) || 0
        const role = roleOf(frame)
        const source = row.source.trim()
        const name = source ? assetName(source) : '—'
        const mk = chain ? row.mark : null
        return jsx(KeyframeCard, {
          row, place: placeOfRow(row), geo, cover: cover(row),
          caption: mk ? `${mk.label} · ${frame}` : role ? `${role} · ${frame}` : `${index + 1} · ${frame}`,
          label: mk ? `Mark ${mk.label} · ${placeOf(frame)}` : `Keyframe ${index + 1}${role ? ` · ${role}` : ''} · ${placeOf(frame)}`,
          title: mk ? `${mk.label} · ${mk.picture ? (mk.picture.kind === 'refined' ? 'Refined' : 'Still') : 'No picture'}\n${placeOf(frame)} · drag to move, Alt for any frame, Delete to remove` : `${source || 'No picture'}\n${role ? `${role} (${roleWords[role]}) · ` : ''}${placeOf(frame)} · drag to move, Alt for any frame, Delete to remove`,
          badge: mk && row.stale && row.stale.picture_stale ? { text: 'Stale', title: row.stale.why || 'Stale' } : mk && mk.picture && mk.picture.kind === 'refined' ? { text: 'Refined', title: 'Refined in Image', tone: 'ok' } : null,
          selected: Boolean(selected && selected.id === row.id), bad: invalidIds.has(row.id) || frame > maxFrame,
          over: Boolean(over && over.onto === row.id), handlers: cardHandlers(row, index), name
        }, row.id)
      })
    ]
  }, 'track')

  const tl = jsxs('div', {
    ref: boxRef,
    role: 'group',
    'aria-label': 'Keyframe timeline',
    className: cn('fsh-kf-tl', over && 'is-over'),
    'data-testid': 'fsh-kf-tl',
    // The width the cards were laid out for (ResizeObserver → state): equal to clientWidth once the lane has settled.
    'data-laid-w': width,
    title: fitNote || undefined,
    children: [ruler, track, ...menuEl]
  }, 'tl')

  // A chain track keeps its inspector line while it has no mark, so the first mark moves nothing.
  const inspector = chain
    ? selected ? jsx(ChainInspector, { chain, row: selected, maxFrame, onRemove: () => remove(selected.id) }, 'insp')
      : jsx('div', { className: 'fsh-kf-insp is-empty', 'data-testid': 'fsh-kf-chosen', children: jsx('span', { className: 'fsh-kf-ino', children: 'No mark' }) }, 'insp')
    : selected
    ? (() => {
        const row = selected
        const frame = Number(row.frame) || 0
        const role = roleOf(frame)
        const source = row.source.trim()
        const off = !fitNote && offFrame(row)
        return jsxs('div', { className: 'fsh-kf-insp', 'data-testid': 'fsh-kf-chosen', children: [
          jsx('span', { className: 'fsh-kf-ino', children: `Keyframe ${selIndex + 1}${role ? ` · ${role}` : ''}` }, 'n'),
          jsx('span', { className: 'fsh-kf-iname', 'data-testid': 'fsh-kf-name', title: source || undefined, children: source ? assetName(source) : '—' }, 'nm'),
          jsxs('label', { className: 'fsh-kf-tc', children: [
            jsx('span', { children: 'Frame' }, 'l'),
            jsx('input', { type: 'number', className: 'fw-input', min: 0, max: maxFrame, step: 1, value: row.frame,
              'aria-label': `Keyframe ${selIndex + 1} position in frames`, 'aria-invalid': invalidIds.has(row.id) ? 'true' : undefined,
              title: `0 to ${maxFrame} at ${FPS} fps`, onChange: event => update(row.id, 'frame', event.target.value) }, 'i'),
            jsx('span', { 'data-testid': 'fsh-kf-tc', children: frameLabel(frame) }, 't')
          ] }, 'tc'),
          off
            ? isUrl(source)
              ? jsx('span', { title: 'A remote still cannot be reframed here; the service fits it.', children: 'Remote' }, 'r')
              : jsx(SegmentedControl, { value: row.fit || 'original', onChange: next => update(row.id, 'fit', next), options: FIT_OPTIONS }, 'fit')
            : null,
          jsxs('span', { className: 'fsh-kf-iacts', children: [
            // Lane p5e-vid (charter Video 11): icons, never framed words or a red outline; the same actions as the context menu.
            jsx(FwButton, { variant: 'ghost', icon: 'image', 'data-testid': 'fsh-kf-pick', 'aria-label': `${source ? 'Replace the picture of' : 'Choose a picture for'} keyframe ${selIndex + 1}`, title: `${source ? 'Replace picture' : 'Choose picture'} (Enter, or double-click it on the track)`, onClick: () => void browseInto(row.id) }, 'p'),
            jsx(FwButton, { variant: 'ghost', icon: 'x', 'data-testid': 'fsh-kf-remove', 'aria-label': `Remove keyframe ${selIndex + 1}`, title: `Remove keyframe ${selIndex + 1} (Delete)`, disabled: rows.length <= 1, disabledReason: rows.length <= 1 ? 'Remove · The track keeps at least one keyframe' : '', onClick: () => remove(row.id) }, 'x')
          ] }, 'a')
        ] }, 'insp')
      })()
    : null

  return jsxs('div', {
    className: 'fsh-kf',
    'data-testid': 'fsh-kf',
    // Ctrl+Z and Delete belong to the track, except inside a text field.
    onKeyDown: event => {
      const tag = event.target && event.target.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if ((event.key === 'Delete' || event.key === 'Backspace') && selected && !event.ctrlKey && !event.metaKey) { event.preventDefault(); remove(selected.id); return }
      if (chain || !(event.ctrlKey || event.metaKey) || String(event.key).toLowerCase() !== 'z') return
      event.preventDefault()
      undo()
    },
    children: [
      jsx('style', { children: KF_CSS + (chain ? CHAIN_TRACK_CSS : '') }, 'css'),
      jsxs('div', { className: 'fsh-kf-bar', 'data-testid': 'fsh-kf-bar', children: [
        jsx('span', { className: 'fsh-kf-title', 'data-testid': 'fsh-kf-title', children: `${chain ? 'Marks' : 'Keyframes'} · ${rows.length}/${limit}` }, 't'),
        jsx('span', { className: 'fsh-kf-fps', 'data-testid': 'fsh-kf-fps', title: `Frames 0 to ${maxFrame}`, children: `${FPS} fps` }, 'f'),
        jsxs('span', { className: 'fsh-kf-acts', children: [
          chain ? null : depth ? jsx(FwButton, { variant: 'ghost', icon: 'restore', title: 'Undo (Ctrl+Z)', onClick: undo, children: 'Undo' }, 'u') : null,
          rows.length > 1 && !chain ? jsx(FwButton, { variant: 'ghost', icon: 'sliders', title: 'Space the keyframes evenly over the take', onClick: distribute, children: 'Space evenly' }, 's') : null,
          chain ? null : jsx(FwButton, { variant: 'ghost', icon: 'image', 'data-testid': 'fsh-kf-add-images', 'aria-label': 'Add images', disabled: full, title: 'Add images as keyframes', onClick: () => void browseMany() }, 'i'),
          chain ? null : jsx(FwButton, { variant: 'ghost', icon: 'plus', 'data-testid': 'fsh-kf-add', 'aria-label': 'Add keyframe', disabled: full, title: 'Add keyframe one second after the last', onClick: add }, 'k')
        ] }, 'a')
      ] }, 'bar'),
      reconcile
        ? jsxs('div', { className: 'fsh-kf-warn', role: 'status', children: [
            jsx('span', { className: 'fsh-kf-warn-t', children: reconcile.text }, 't'),
            ...reconcile.actions.map(action => jsx(FwButton, { variant: 'ghost', onClick: action.run, children: action.label }, action.label))
          ] }, 'warn')
        : null,
      tl,
      inspector
    ]
  })
}

export { KeyframeEditor };
