// Music work-surface layers drawn ON the waveform (fs-music lane):
// - the timing preview: a second, dashed beat/bar grid for an unsaved Tempo &
//   meter edit (or "your timing" once saved), replacing the old prose diff;
// - the Bar 1 handle: drag it along the waveform to re-phase the bar grid;
// - accents as ticks whose height follows their salience;
// - the energy curve as a thin lane under the waveform;
// - the detected key with an honest sure/unsure state.
// Presentation only: every edit goes through the caller's draft handler.
import { useEffect, useRef, useState } from "../../shared/util/react.js";
import { formatMusicTime, musicEventTime } from "../transport/format-music-time.js";
import { useThemeKey } from "./use-theme-key.js";
import { jsx, jsxs } from "react/jsx-runtime";

// Map rows come as numbers, {time_seconds}, {start_seconds} (bars) or analysis {time}.
function musicLayerTime(row) {
  if (typeof row === 'number') return Number.isFinite(row) ? row : null
  if (!row || typeof row !== 'object') return null
  const value = row.time_seconds ?? row.start_seconds ?? musicEventTime(row)
  return Number.isFinite(Number(value)) ? Number(value) : null
}

function musicLayerTimes(rows) {
  return (Array.isArray(rows) ? rows : []).map(musicLayerTime).filter(time => time !== null)
}

// The dashed layer: the unsaved preview while editing, else the saved timing
// when the artist has saved one. Never the detected grid (that is the solid one).
function musicTimingLayer(previewLayer, savedLayer, savedIsArtist) {
  const pick = previewLayer ? { layer: previewLayer, kind: 'preview' } : savedIsArtist && savedLayer ? { layer: savedLayer, kind: 'saved' } : null
  if (!pick) return null
  const downbeats = musicLayerTimes(pick.layer.downbeats)
  // p13-aud item 2: a Bar 1 anchor resolves to ONE downbeat and every bar; the bars are the grid then.
  const barStarts = musicLayerTimes(pick.layer.bars)
  // Lane w30-fix3 item 5 (AUD-155): with the map's meter ambiguous the resolver draws no bars; its downbeats then never
  // stand in for bars (the page and Hermes' music.timing.bars say beats only, not one bar per beat).
  const meterStatus = pick.layer.meter && typeof pick.layer.meter === 'object' ? pick.layer.meter.status : null
  const barCapable = !meterStatus || ['fixed', 'mixed', 'beats_per_bar_only'].includes(meterStatus)
  // Lane w34-fix item 2 (AUD-155 rest, beat120-sample with the artist's 4/4): the resolver's bars ARE the bars whenever it
  // drew any (every 4th beat); the detector's downbeats (one per beat there) stand in only while it drew none.
  const bars = barStarts.length ? barStarts : barCapable ? downbeats : []
  const bpm = pick.layer.tempo && Number.isFinite(Number(pick.layer.tempo.bpm)) ? Number(pick.layer.tempo.bpm) : null
  return { kind: pick.kind, beats: musicLayerTimes(pick.layer.beats), bars, bpm }
}

// Key and mode with an honest state: a weak major/minor decision reads "unsure".
const MUSIC_KEY_SURE = 0.6
function musicKeyFact(analysis) {
  const key = typeof analysis?.key === 'string' && analysis.key && analysis.key !== '?' ? analysis.key : null
  const mode = analysis?.mode === 'major' || analysis?.mode === 'minor' ? analysis.mode : null
  const confidence = Number(analysis?.key_confidence)
  if (!key || !mode || !(confidence > 0)) return null
  const sure = confidence >= MUSIC_KEY_SURE
  return { name: key, mode, confidence, sure, text: `${key} ${mode}` }
}

function musicAccentRows(analysis) {
  const rows = (Array.isArray(analysis?.accents) ? analysis.accents : [])
    .map(row => ({ time: musicEventTime(row), salience: Number(row?.salience ?? row?.strength) }))
    .filter(row => row.time !== null && Number.isFinite(row.salience) && row.salience >= 0)
  const top = rows.reduce((max, row) => Math.max(max, row.salience), 0)
  return rows.map(row => ({ ...row, level: top > 0 ? row.salience / top : 0 }))
}

function musicEnergyRows(analysis) {
  return (Array.isArray(analysis?.energy) ? analysis.energy : [])
    .map(row => ({ time: musicEventTime(row), value: Number(row?.value) }))
    .filter(row => row.time !== null && Number.isFinite(row.value))
}

function MusicTimingGrid({ layer, viewStart, viewEnd, width }) {
  if (!layer || !width) return null
  const span = Math.max(0.001, viewEnd - viewStart)
  const inView = list => list.filter(time => time >= viewStart && time <= viewEnd)
  const beats = inView(layer.beats), bars = inView(layer.bars)
  const x = time => `${((time - viewStart) / span) * width}px`
  // p12-aud item 4 (AUD-019): the grid's tempo is read in the header only; the waveform label names the layer.
  const label = layer.kind === 'preview' ? 'Preview' : 'Your timing'
  return jsxs('div', {
    className: `mpro-tgrid is-${layer.kind}`, 'data-testid': 'mpro-tgrid', 'data-kind': layer.kind, 'data-bpm': layer.bpm ?? '',
    'data-beats-drawn': beats.length, 'data-bars-drawn': bars.length, 'aria-hidden': 'true',
    children: [
      ...beats.map(time => jsx('i', { className: 'mpro-tg is-beat', 'data-t': time, style: { left: x(time) } }, `b${time}`)),
      ...bars.map(time => jsx('i', { className: 'mpro-tg is-bar', 'data-t': time, style: { left: x(time) } }, `d${time}`)),
      jsxs('span', { className: 'mpro-tg-key', 'data-testid': 'mpro-tgrid-label', children: [jsx('i', { className: 'mpro-tg-swatch' }, 's'), label] }, 'k')
    ]
  })
}

// Bar 1 on the waveform: a flag at the bottom edge. Drag (or Arrow keys) moves
// it; the drop is snapped by the caller and becomes one draft edit.
function MusicBarOneHandle({ time, viewStart, viewEnd, width, timeAt, snap, onCommit, disabled }) {
  const [dragTime, setDragTime] = useState(null)
  const dragging = useRef(false)
  if (!Number.isFinite(time) || !width || typeof onCommit !== 'function') return null
  const shown = dragTime ?? time
  if (shown < viewStart || shown > viewEnd) return null
  const span = Math.max(0.001, viewEnd - viewStart)
  const left = ((shown - viewStart) / span) * width
  const finish = event => {
    if (!dragging.current) return
    dragging.current = false
    event.currentTarget.releasePointerCapture?.(event.pointerId)
    const target = snap(timeAt(event.clientX))
    setDragTime(null)
    if (target !== null && Math.abs(target - time) > 1e-6) onCommit(target)
  }
  return jsx('button', {
    type: 'button', role: 'slider', className: 'mpro-b1', 'data-testid': 'mpro-bar1', style: { left: `${left}px` },
    'aria-label': 'Bar 1', 'aria-valuemin': 0, 'aria-valuemax': viewEnd, 'aria-valuenow': shown, 'aria-valuetext': formatMusicTime(shown, true),
    'aria-disabled': disabled, 'data-time': Number(shown).toFixed(3), title: `Bar 1 (first downbeat) · ${formatMusicTime(shown, true)} · drag`,
    onPointerDown: event => { if (disabled) return; event.preventDefault(); event.stopPropagation(); dragging.current = true; event.currentTarget.setPointerCapture?.(event.pointerId); setDragTime(timeAt(event.clientX)) },
    onPointerMove: event => { if (dragging.current) setDragTime(timeAt(event.clientX)) },
    onPointerUp: finish, onPointerCancel: () => { dragging.current = false; setDragTime(null) },
    onKeyDown: event => {
      if (disabled || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return
      event.preventDefault(); event.stopPropagation()
      const target = snap(time, event.key === 'ArrowRight' ? 1 : -1)
      if (target !== null && Math.abs(target - time) > 1e-6) onCommit(target)
    },
    // fs-music5: "Bar 1", not "1" (a hot cue's flag is its number); the flag starts 4 px right of its line, clear of a 3 px IN line there.
    children: jsx('span', { className: 'mpro-b1-flag', 'data-testid': 'mpro-bar1-flag', children: 'Bar 1' })
  })
}

function MusicAccentTicks({ accents, viewStart, viewEnd, width }) {
  if (!width) return null
  const span = Math.max(0.001, viewEnd - viewStart)
  const shown = accents.filter(row => row.time >= viewStart && row.time <= viewEnd)
  // Ticks closer than 3 px would merge into a bar: keep the stronger one.
  const kept = []
  shown.forEach(row => {
    const x = ((row.time - viewStart) / span) * width
    const last = kept[kept.length - 1]
    if (last && x - last.x < 3) { if (row.level > last.level) kept[kept.length - 1] = { ...row, x } } else kept.push({ ...row, x })
  })
  return jsx('div', { className: 'mpro-acc', 'data-testid': 'mpro-accents', 'data-drawn': kept.length, 'aria-hidden': 'true', children: kept.map(row =>
    jsx('i', { className: 'mpro-acc-tick', 'data-t': row.time, 'data-level': row.level.toFixed(3), style: { left: `${row.x}px`, height: `${Math.round(4 + row.level * 24)}px` } }, `a${row.time}`)) })
}

const MusicEnergyLane = function MusicEnergyLane({ energy, viewStart, viewEnd, width, height = 22, bars = null }) {
  const ref = useRef(null)
  const themeKey = useThemeKey()
  useEffect(() => {
    const canvas = ref.current
    if (!canvas || !width) return
    const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1))
    canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr)
    canvas.style.width = `${width}px`; canvas.style.height = `${height}px`
    const g = canvas.getContext('2d')
    if (!g) return
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height)
    const span = Math.max(0.001, viewEnd - viewStart)
    const top = energy.reduce((max, row) => Math.max(max, row.value), 0)
    if (!(top > 0)) return
    const rows = energy.filter((row, i) => (row.time >= viewStart || energy[i + 1]?.time >= viewStart) && (row.time <= viewEnd || energy[i - 1]?.time <= viewEnd))
    if (rows.length < 2) return
    const h = canvas.height, pad = Math.round(2 * dpr)
    const pt = row => [((row.time - viewStart) / span) * canvas.width, h - pad - (row.value / top) * (h - 2 * pad)]
    g.strokeStyle = getComputedStyle(canvas).color; g.fillStyle = g.strokeStyle
    g.beginPath(); rows.forEach((row, i) => { const [x, y] = pt(row); if (i) g.lineTo(x, y); else g.moveTo(x, y) })
    g.globalAlpha = 1; g.lineWidth = Math.max(1.5, dpr * 1.5); g.stroke()
    g.lineTo(pt(rows[rows.length - 1])[0], h); g.lineTo(pt(rows[0])[0], h); g.closePath(); g.globalAlpha = 0.35; g.fill(); g.globalAlpha = 1
  }, [energy, viewStart, viewEnd, width, height, themeKey])
  // w7-spur: the bar lines run under the curve (the canvas is drawn above them).
  const span = Math.max(0.001, viewEnd - viewStart)
  const lines = Array.isArray(bars) && width ? bars.filter(b => b >= viewStart && b <= viewEnd) : []
  return jsxs('div', { className: 'mpro-energy', 'data-testid': 'mpro-energy', 'data-points': energy.length, title: 'Energy', children: [
    lines.length ? jsx('div', { className: 'mpro-barlines', 'data-testid': 'trk-bars', 'aria-hidden': 'true', children: lines.map(b => jsx('i', { className: 'mpro-barline', 'data-t': b, style: { left: `${Math.round(((b - viewStart) / span) * width)}px` } }, `b${b}`)) }, 'g') : null,
    jsx('canvas', { ref, 'aria-hidden': 'true' }, 'c')
  ] })
}

const MLAYER_CSS = `
.mpro-tgrid{position:absolute;inset:0;pointer-events:none;z-index:2}
.mpro-tg{position:absolute;display:block;width:0;border-left:1px dashed var(--mp-tg)}
.mpro-tg.is-beat{bottom:0;height:34%}
.mpro-tg.is-bar{top:0;bottom:0;border-left-width:2px}
.mpro-tgrid{--mp-tg:var(--ui-yellow,#c08532)}
.mpro-tgrid.is-saved{--mp-tg:var(--ui-green,#55a583)}
.mpro-tg-key{position:absolute;right:6px;top:4px;display:inline-flex;align-items:center;gap:6px;padding:0 6px;height:20px;border-radius:3px;background:color-mix(in srgb,var(--ui-bg-chrome) 85%,transparent);color:var(--ui-text-primary);font-size:var(--fw-fs,.75rem);line-height:20px;white-space:nowrap}
.mpro-tg-swatch{display:inline-block;width:0;height:12px;border-left:2px dashed var(--mp-tg)}
.mpro-b1{position:absolute;bottom:0;width:24px;height:24px;margin-left:-12px;padding:0;border:0;background:transparent;cursor:ew-resize;z-index:5;touch-action:none}
/* fs-music5: Bar 1 is part of the bar grid, so it wears the grid colour (markers are yellow, OUT orange, IN green). */
.mpro-b1::before{content:'';position:absolute;left:11px;bottom:0;width:2px;height:24px;background:var(--mp-grid)}
.mpro-b1-flag{position:absolute;left:16px;bottom:0;min-width:18px;height:20px;padding:0 5px;white-space:nowrap;border:1px solid var(--mp-grid);border-left-width:3px;border-radius:var(--fw-r1,3px);background:var(--ui-bg-chrome);color:var(--ui-text-primary);font-size:var(--fw-fs,.75rem);font-weight:600;line-height:18px;text-align:center}
.mpro-b1:focus-visible{outline:2px solid var(--ui-accent);outline-offset:1px}
.mpro-acc{position:absolute;inset:0;pointer-events:none;z-index:2}
.mpro-acc-tick{position:absolute;top:0;width:2px;margin-left:-1px;background:var(--ui-orange,#db704b);opacity:.9}
.mpro-energy{position:relative;height:22px;border-top:1px solid color-mix(in srgb,var(--ui-base) 10%,transparent);background:var(--ui-bg-editor,var(--ui-bg-chrome));color:var(--ui-cyan,#6f9ba6);overflow:hidden}
.mpro-energy canvas{position:absolute;inset:0;z-index:1;display:block}
.mpro-key.is-unsure{color:var(--ui-text-secondary)}
`

export { MLAYER_CSS, MUSIC_KEY_SURE, MusicAccentTicks, MusicBarOneHandle, MusicEnergyLane, MusicTimingGrid, musicAccentRows, musicEnergyRows, musicKeyFact, musicLayerTime, musicLayerTimes, musicTimingLayer };
