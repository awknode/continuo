// fs-music4 S4: markers and hot cues on the Music surface. Flags in their own
// row under the ruler (one per Timeline marker of kind "music" for this song),
// a thin line per marker through the lanes, and a Markers list beside the
// events with the bar-jump size. Colours only via --ui-* tokens.
// fs-music5: the flag shows the SAME text as the list: a hot cue its number
// (the key that jumps to it), any other marker its Timeline name, ellipsized to
// the room before the next flag; flags never share a row with the ruler labels.
import { formatMusicTime, musicEventTime } from "../transport/format-music-time.js";
import { useState } from "../../shared/util/react.js";
import { atom, useValue } from "@hermes/plugin-sdk";
import { FwIcon } from "../../shared/ui/icons.js";
import { HermesMark } from "../../shared/ui/hermes-mark.js";
import { musicProTextWidth } from "../text-measure.js";
import { jsx, jsxs } from "react/jsx-runtime";

const MUSIC_JUMP_SIZES = [1, 2, 4, 8]
const MUSIC_FLAG_MAX = 160
const MUSIC_FLAG_MIN = 18

/** The one text a marker shows on its flag and in the list: a hot cue its number, else its name. */
const musicMarkerLabel = m => (m && m.cue ? String(m.cue) : (m && String(m.name || '').trim()) || 'Marker')
/** Its title: what it is in words (hot cue and its key, who set it). */
const musicMarkerTitle = m => `${m.cue ? `Hot cue ${m.cue}` : musicMarkerLabel(m)} · ${formatMusicTime(m.time, true)}${m.by === 'hermes' ? ' · Hermes' : ''}`

const MUSIC_MARKER_CSS = `
.mpro{--mp-mk:color-mix(in srgb,var(--ui-yellow) 70%,var(--ui-base))}
.mpro-mrow{position:relative;height:1.375rem;border-bottom:1px solid var(--fw-line);overflow:hidden}
.mpro-mflag{position:absolute;top:0;bottom:0;width:0;border-left:1px solid var(--mp-mk);pointer-events:none;z-index:4;font-style:normal}
.mpro-mflag>b{position:absolute;top:2px;left:0;box-sizing:border-box;min-width:${MUSIC_FLAG_MIN}px;block-size:1.125rem;padding:0 5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:var(--ui-bg-chrome,var(--fw-track));border:1px solid var(--mp-mk);border-left-width:3px;border-radius:var(--fw-r1,3px);color:var(--ui-text-primary);font-size:var(--fw-fs,.75rem);line-height:var(--fw-lh,1rem);font-weight:600;text-align:center;font-variant-numeric:tabular-nums}
.mpro-mflag.is-left>b{left:auto;right:0;border-left-width:1px;border-right-width:3px}
.mpro-mflag.is-hermes,.mpro-mline.is-hermes{border-left-style:dotted}
.mpro-hmark.fw-hmark{display:inline-block;vertical-align:-3px;margin-right:4px;pointer-events:none}
.mpro-mlines{position:absolute;left:0;right:0;bottom:0;pointer-events:none;z-index:5}
.mpro-mline{position:absolute;top:0;bottom:0;width:0;border-left:1px solid var(--mp-mk)}
.mpro-marks-sec{display:flex;flex-direction:column;gap:6px;padding-top:8px;border-top:1px solid var(--fw-line)}
.mpro-marks-head{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.mpro-marks-list{display:flex;flex-wrap:wrap;gap:4px 6px;margin:0;padding:0;list-style:none}
.mpro-mk-row{display:inline-flex;align-items:center;gap:6px;min-height:var(--fw-ctl-h,1.75rem);max-width:240px;padding:0 8px;border:1px solid var(--fw-line-strong);border-left:3px solid var(--mp-mk);border-radius:var(--fw-r1,3px);background:var(--fw-track);color:var(--ui-text-primary);font:inherit;font-size:var(--fw-fs,.75rem);font-variant-numeric:tabular-nums;cursor:pointer}
.mpro-mk-row .mpro-mk-n{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
.mpro-mk-row .mpro-mk-t{flex:0 0 auto;color:var(--ui-text-secondary)}
.mpro-jump{display:inline-flex;align-items:center;gap:6px;color:var(--ui-text-secondary);font-size:var(--fw-fs,.75rem)}
.mpro-jump select{height:var(--fw-ctl-h,1.75rem);padding:0 4px;border:1px solid var(--fw-line-strong);border-radius:var(--fw-r1,3px);background:var(--fw-track);color:var(--ui-text-primary);font:inherit;font-size:var(--fw-fs,.75rem)}
/* w17-ainspb item 3 (Tafel 2 D2.s2a marksList): the inspector's Markers section body. A quiet list: name | time on the
   label column, the row at the playhead grey (Hermes look A), no boxes, no heading; the list scrolls inside its room. */
.mmk{display:flex;flex-direction:column;gap:8px;min-width:0}
/* w18-aedit2 item 3 ("12 sections" over 9 visible rows, no sign of more): the list shows every row it counts
   and scrolls with the inspector (Logic's Marker List grows with its pane), never clipped inside a fixed room. */
.mmk-list{display:flex;flex-direction:column;gap:2px;margin:0;padding:0;list-style:none}
.mmk-row{display:grid;grid-template-columns:68px minmax(0,1fr);gap:8px;align-items:center;width:100%;min-height:var(--fw-ctl-h-sm);padding:0 4px;border:0;border-radius:var(--fw-r1,3px);background:transparent;color:var(--fw-t1);font:inherit;font-size:var(--fw-fs,.75rem);text-align:left;font-variant-numeric:tabular-nums;cursor:pointer}
.mmk-row:hover{background:var(--fw-hover)}
.mmk-row.is-cur{background:var(--fw-row-sel,var(--fw-hover));color:var(--fw-t2)}
.mmk-row>.mmk-n{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mmk-row>.mmk-t{color:var(--fw-t2)}
.mmk-row.is-hermes>.mmk-n{font-style:italic}
`

/** Where each flag goes: right of its line (left of it at the far edge); its width is the room before the next flag. */
function musicFlagLayout(markers, viewStart, viewEnd, width) {
  const span = Math.max(0.001, viewEnd - viewStart)
  const shown = (markers || []).filter(m => m.time >= viewStart && m.time <= viewEnd).map(m => ({ m, x: ((m.time - viewStart) / span) * width, label: musicMarkerLabel(m) }))
  const out = []
  let lastRight = 0
  shown.forEach((item, index) => {
    // 13 px text: the shared 12 px measure plus 10 %, plus the 3 px colour edge and padding.
    // Lane w39-p2-mark: a marker Hermes set carries the Nous mark (14 px + 4 px gap) before its text.
    const want = Math.min(MUSIC_FLAG_MAX, Math.ceil(musicProTextWidth(item.label) * 1.1) + 8 + (item.m.by === 'hermes' ? 18 : 0))
    const next = shown[index + 1]
    const room = next ? next.x - item.x - 3 : width - item.x
    const before = item.x - lastRight - 3
    // Only the last flag may hang left of its line (at the far edge), and only into free room.
    const left = room < want && !next && before > room
    const w = Math.max(MUSIC_FLAG_MIN, Math.floor(left ? Math.min(want, before) : Math.min(want, room)))
    lastRight = left ? item.x : item.x + w
    out.push({ ...item, left, w })
  })
  return out
}

/** The marker row under the ruler: one flag per marker with the list's text, ellipsized to its room. */
function MusicMarkerFlags({ markers, viewStart, viewEnd, width }) {
  return jsx('div', { className: 'mpro-mrow', 'data-testid': 'mpro-mrow', children: width ? musicFlagLayout(markers, viewStart, viewEnd, width).map(({ m, x, label, left, w }) => jsx('i', {
    className: `mpro-mflag${m.by === 'hermes' ? ' is-hermes' : ''}${left ? ' is-left' : ''}`, 'data-testid': 'mpro-mflag', 'data-id': m.id, 'data-t': m.time.toFixed(3),
    style: { left: `${x}px` }, title: musicMarkerTitle(m),
    children: jsxs('b', { style: { maxWidth: `${w}px` }, children: [m.by === 'hermes' ? jsx(HermesMark, { decorative: true, className: 'mpro-hmark', testid: 'mpro-mflag-hermes' }, 'h') : null, label] })
  }, m.id)) : null })
}

/** A thin line per marker down through the section lane, the flag strip and the waveform: 1 px in the marker colour (IN/OUT are 3 px green / orange). */
function MusicMarkerLines({ markers, viewStart, viewEnd, width, top = 0 }) {
  if (!width) return null
  const span = Math.max(0.001, viewEnd - viewStart)
  return jsx('div', { className: 'mpro-mlines', 'data-testid': 'mpro-mlines', 'aria-hidden': 'true', style: { top: `${top}px` }, children: (markers || []).filter(m => m.time >= viewStart && m.time <= viewEnd).map(m =>
    jsx('i', { className: `mpro-mline${m.by === 'hermes' ? ' is-hermes' : ''}`, 'data-testid': 'mpro-mline', 'data-id': m.id, 'data-t': m.time.toFixed(3), style: { left: `${Math.round(((m.time - viewStart) / span) * width)}px` } }, m.id)) })
}

/** The Markers list: Add (M), the bar-jump size, and one row per marker (click = playhead there). */
function MusicMarkerList({ kit, onSeek }) {
  if (!kit) return null
  const { markers, unavailable, onAdd, jumpBars, setJumpBars, jumpReason } = kit
  return jsxs('section', { className: 'mpro-marks-sec', 'data-testid': 'mpro-markers', 'aria-label': 'Markers', children: [
    jsxs('div', { className: 'mpro-marks-head', children: [
      jsx('h3', { className: 'fim-label', children: 'Markers' }, 'h'),
      // w36-disabled GEM-204: off stays focusable (aria-disabled + guard) and names action + reason.
      jsx('button', { type: 'button', className: 'fim-btn mpro-btn', 'data-testid': 'mpro-marker-add', 'aria-keyshortcuts': 'M', 'aria-disabled': unavailable ? 'true' : undefined, title: unavailable ? `Add marker · ${unavailable}` : 'Marker at the playhead (M) · Shift+1–9 sets a cue, 1–9 jumps to it', onClick: event => { if (unavailable) { event.preventDefault(); return } onAdd(event) }, children: 'Add marker' }, 'a'),
      jsx('span', { className: 'mpro-grow' }, 'g'),
      jsxs('label', { className: 'mpro-jump', title: jumpReason || 'Ctrl+←/→ one bar · Alt+←/→ this many bars', children: [
        jsx('span', { children: 'Jump' }, 't'),
        jsx('select', { 'data-testid': 'mpro-jump-size', 'aria-label': 'Bars per Alt+arrow jump', value: String(jumpBars), onChange: event => setJumpBars(Number(event.target.value)), children: MUSIC_JUMP_SIZES.map(n => jsx('option', { value: String(n), children: `${n} ${n === 1 ? 'bar' : 'bars'}` }, n)) }, 's')
      ] }, 'j')
    ] }, 'head'),
    markers.length
      ? jsx('ul', { className: 'mpro-marks-list', 'data-testid': 'mpro-marker-list', children: markers.map(m => jsx('li', { children: jsxs('button', { type: 'button', className: 'mpro-mk-row', 'data-testid': 'mpro-marker-row', 'data-id': m.id, 'aria-label': `${m.cue ? `Hot cue ${m.cue}` : musicMarkerLabel(m)} at ${formatMusicTime(m.time, true)}`, title: `${musicMarkerTitle(m)} · go there`, onClick: () => onSeek(m.time), children: [
          jsx('span', { className: 'mpro-mk-n', 'data-testid': 'mpro-marker-name', children: musicMarkerLabel(m) }, 'n'), jsx('span', { className: 'mpro-mk-t', children: formatMusicTime(m.time, true) }, 't')
        ] }) }, m.id)) })
      : jsx('p', { className: 'mpro-note', 'data-testid': 'mpro-markers-empty', children: unavailable || 'No markers' }, 'e')
  ] })
}

// w17-ainspb item 3 (Tafel 2 D2.s2a `marksList`; reference: Logic's Marker List / Resolve's Index: one quiet list, the
// current row highlighted, click = go there): List Marks · Bars · Beats (starts on Marks = sections + markers by time),
// Jump n bars as the shared select. The '+' (M) sits in the section head (MusicMarkerAdd).
const MMK_MODES = [{ id: 'marks', text: 'Marks', title: 'List sections and markers' }, { id: 'bars', text: 'Bars', title: 'List bars' }, { id: 'beats', text: 'Beats', title: 'List beats' }]
function musicMarkerRows(mode, { markers = [], sections = [], bars = [], beats = [], barStarts = null }) {
  const at = (list, name) => (Array.isArray(list) ? list : []).map((v, i) => ({ time: musicEventTime(v), i })).filter(x => x.time !== null).map(x => ({ id: `${mode}:${x.i}`, time: x.time, name: name(x.i) }))
  // w25-audio2 item 3: counted from Bar 1 (the Bars lane's count); the downbeats before it are the pickup, never Bar 0 or -1.
  if (mode === 'bars' && Array.isArray(barStarts) && barStarts.length) { const one = barStarts[0], pick = at(bars, () => 'Pickup').filter(r => r.time < one - 1e-3).map((r, k) => ({ ...r, id: `pickup:${k}` })); return [...pick, ...at(barStarts, i => `Bar ${i + 1}`)] }
  if (mode === 'bars') return at(bars, i => `Bar ${i + 1}`)
  if (mode === 'beats') return at(beats, i => `Beat ${i + 1}`)
  const secs = (Array.isArray(sections) ? sections : []).map((v, i) => ({ id: `sec:${i}`, time: musicEventTime(v), name: (v && v.label) || `Section ${i + 1}`, kind: 'section' })).filter(x => x.time !== null)
  const marks = (markers || []).map(m => ({ id: m.id, time: m.time, name: musicMarkerLabel(m), kind: 'marker', m }))
  return [...secs, ...marks].sort((a, b) => a.time - b.time)
}
// w17-ainspc item 4 (Tafel 2 D2.s2a: Markers head `meta: o.marks` "4 sections", "none" when empty; the board's comment: the
// header count equals the rows): the head counts what the list shows on its current segment. Marks: sections + markers by
// kind ("4 sections", "2 markers", "4 sections · 2 markers"), Bars: "N bars", Beats: "N beats"; "none" when the list is empty.
// The segment is one value for the list and the head ($musicMarkerMode), so both read the same rows.
const $musicMarkerMode = atom('marks')
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`
function musicMarkerHead(mode, rows) {
  const list = Array.isArray(rows) ? rows : []
  if (!list.length) return 'none'
  if (mode === 'bars') { const n = list.filter(r => r.name !== 'Pickup').length; return n ? plural(n, 'bar') : 'none' }
  if (mode === 'beats') return plural(list.length, 'beat')
  const secs = list.filter(r => r.kind === 'section').length, marks = list.length - secs
  return [secs ? plural(secs, 'section') : '', marks ? plural(marks, 'marker') : ''].filter(Boolean).join(' · ')
}
function useMusicMarkerMode() { const v = useValue($musicMarkerMode); return v || 'marks' }
/** The Markers section head value for the current list segment (the inspector head, Hermes reads the same text). */
function musicMarkerHeadValue({ markers = [], sections = [], bars = [], beats = [], barStarts = null } = {}, mode = $musicMarkerMode.get() || 'marks') {
  return musicMarkerHead(mode, musicMarkerRows(mode, { markers, sections, bars, beats, barStarts }))
}
// w25-audio2 item 2 (Logic's Marker List: Position in bars): `barStarts` (counted from Bar 1) gives the Marks list a Bar column;
// a mark before Bar 1 (pickup) reads '–'.
const mmkBar = (t, starts) => { if (!Array.isArray(starts) || !starts.length || t < starts[0] - 1e-6) return '–'; let i = 0; while (i + 1 < starts.length && starts[i + 1] <= t + 1e-6) i += 1; return String(i + 1) }
function MusicMarkerSection({ kit, onSeek, playhead = 0, sections, bars, beats, barStarts = null, pickup = [] }) {
  const mode = useMusicMarkerMode()
  const setMode = next => $musicMarkerMode.set(next)
  if (!kit) return null
  const { markers, jumpBars, setJumpBars, jumpReason } = kit
  const rows = musicMarkerRows(mode, { markers, sections, bars: mode === 'bars' && pickup.length ? [...pickup, ...(bars || [])] : bars, beats, barStarts })
  const showBar = mode === 'marks' && Array.isArray(barStarts) && barStarts.length > 0
  let cur = -1
  rows.forEach((r, i) => { if (r.time <= (Number(playhead) || 0) + 1e-3) cur = i })
  const prow = (label, ctl, key, title) => jsxs('div', { className: 'fw-prow', title, children: [jsx('span', { className: 'fw-lbl', children: label }, 'l'), jsx('div', { className: 'fw-pctl', children: ctl }, 'c')] }, key)
  return jsxs('div', { className: 'mmk', 'data-testid': 'mpro-markers', 'data-mode': mode, 'aria-label': 'Markers', children: [
    prow('List', jsx('div', { className: 'fw-seg is-fill', role: 'group', 'aria-label': 'List', 'data-testid': 'mpro-marker-modes', children: MMK_MODES.map(o => jsx('button', { type: 'button', className: 'fw-seg-b', 'aria-pressed': mode === o.id, title: o.title, 'data-mode': o.id, onClick: () => setMode(o.id), children: o.text }, o.id)) }), 'list'),
    rows.length ? jsx('ul', { className: 'mmk-list', 'data-testid': 'mpro-marker-list', children: rows.map((r, i) => jsx('li', { children: jsxs('button', {
      type: 'button', className: `fw-b mpro-mmk mmk-row${showBar ? ' has-bar' : ''}${i === cur ? ' is-cur' : ''}${r.m && r.m.by === 'hermes' ? ' is-hermes' : ''}`, 'data-testid': r.kind === 'marker' ? 'mpro-marker-row' : 'mpro-list-row', 'data-id': r.id, 'aria-current': i === cur ? 'true' : undefined,
      'aria-label': `${r.m && r.m.cue ? `Hot cue ${r.m.cue}` : r.name} at ${formatMusicTime(r.time, true)}`, title: `${r.m ? musicMarkerTitle(r.m) : `${r.name} · ${formatMusicTime(r.time, true)}`} · go there`, onClick: () => onSeek(r.time),
      children: [jsxs('span', { className: 'mmk-n', 'data-testid': r.kind === 'marker' ? 'mpro-marker-name' : undefined, children: [r.m && r.m.by === 'hermes' ? jsx(HermesMark, { decorative: true, className: 'mpro-hmark', testid: 'mmk-hermes' }, 'h') : null, r.name] }, 'n'), showBar ? jsx('span', { className: 'mmk-b', 'data-testid': 'mmk-bar', title: 'Bar', children: mmkBar(r.time, barStarts) }, 'b') : null, jsx('span', { className: 'mmk-t', children: formatMusicTime(r.time, true) }, 't')] }) }, r.id)) }, 'ul') : null,
    // w32-fix5 AUD-151: with the meter unsure there are no bars; the jump goes by beats and says so.
    prow('Jump', jsx('select', { className: 'fw-select', 'data-testid': 'mpro-jump-size', 'data-unit': jumpReason ? 'beat' : 'bar', 'aria-label': jumpReason ? 'Beats per Alt+arrow jump' : 'Bars per Alt+arrow jump', title: jumpReason || 'Ctrl+←/→ one bar · Alt+←/→ this many bars', value: String(jumpBars), onChange: event => setJumpBars(Number(event.target.value)), children: MUSIC_JUMP_SIZES.map(n => jsx('option', { value: String(n), children: jumpReason ? `${n} ${n === 1 ? 'beat' : 'beats'}` : `${n} ${n === 1 ? 'bar' : 'bars'}` }, n)) }), 'jump')
  ] })
}
/** The Markers section head's '+': a marker at the playhead (M). */
function MusicMarkerAdd({ kit }) {
  if (!kit) return null
  // w36-disabled GEM-204: off stays focusable (aria-disabled + guard) and names action + reason.
  return jsx('button', { type: 'button', className: 'fw-btn fw-btn-ghost fw-btn-icon', 'data-testid': 'mpro-marker-add', 'aria-label': 'Add marker', 'aria-keyshortcuts': 'M', 'aria-disabled': kit.unavailable ? 'true' : undefined, title: kit.unavailable ? `Add marker (M) · ${kit.unavailable}` : 'Marker at the playhead (M) · Shift+1–9 sets a cue, 1–9 jumps to it', onClick: event => { if (kit.unavailable) { event.preventDefault(); return } kit.onAdd(event) }, children: jsx(FwIcon, { name: 'plus' }) })
}

export { MUSIC_JUMP_SIZES, MUSIC_MARKER_CSS, MusicMarkerAdd, MusicMarkerFlags, MusicMarkerLines, MusicMarkerList, MusicMarkerSection, musicFlagLayout, musicMarkerLabel, musicMarkerRows, $musicMarkerMode, musicMarkerHead, musicMarkerHeadValue, useMusicMarkerMode };
