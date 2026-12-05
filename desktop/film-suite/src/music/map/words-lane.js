// Words lane (lane w18-amap, AUD-135; picture by w18-amapb): the song map's words track drawn as Logic Pro draws regions
// and Premiere draws clips: every lyric line is a region spanning its time (neutral fill --fw-hover, 1 px --fw-line
// edge, --fw-r0 corners), its text inside at 12 px --fw-t1, as many whole words as fit and then "…" (DESIGN.md: cut at a
// word with an ellipsis). A region too narrow for its first word shows no text but stays drawn (no silent gap). Zoomed
// in, where every word of a line has room (its span >= text width + 6 px), the region shows its single words, each
// with a 1 px onset tick (board 2a: words as ticks at their onset); at line level there are no ticks. No bar grid
// through the lane. A press on a region or word moves the playhead to its start (the ruler's own click path); the
// tooltip names the full line and its time (a sung stretch the recognizer heard no word in is a region without
// text: "Sung · no words recognized"); the lane head's tooltip names the words' source. The data is what
// continuo_song_map_read answers: track.lines [{t, end, bar, text}] and track.data [{t, end, bar, word, value}].
import { jsx, jsxs } from "react/jsx-runtime";

const WORDS_PAD = 6          // a word shows alone when its span >= text width + 6 px
const WORDS_INSET = 4        // text starts 4 px inside its region and keeps 4 px to its right edge
const WORDS_REGION_GAP = 2   // 2 px between two regions that touch in time (the boundary reads as an edit)
const WORDS_MIN_REGION = 2   // a region is never drawn narrower than 2 px
const WORDS_FONT = '12px system-ui, sans-serif'
const WORDS_FIT_MARGIN = 1.1 // the canvas measure is the page font's; 10 % room for the host font's metrics

let wordsCanvas = null
let wordsFont = WORDS_FONT
function wordsMeasure(text) {
  if (typeof document === 'undefined') return String(text || '').length * 7
  if (!wordsCanvas) wordsCanvas = document.createElement('canvas').getContext('2d')
  if (!wordsCanvas) return String(text || '').length * 7
  wordsCanvas.font = wordsFont
  return wordsCanvas.measureText(String(text || '')).width
}

const wordsTime = t => { const s = Math.max(0, Number(t) || 0); return `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}` }

// A line that does not fit is cut after its last whole word with an ellipsis, never inside a glyph. Owner decision 2: a
// label holds at least the line's first content word ("I…", "Is it…" say nothing); a region too narrow for it shows
// no text (the region stays).
const WORDS_FUNCTION = new Set(('a an the and but or nor so yet to of in on at by for from with as if than that this these those ' +
  'i me my mine we us our you your he him his she her it its they them their is am are was were be been being do does did ' +
  "have has had will would shall should can could may might must not no oh ah yes just very when why what how who where " +
  "i'm i'll i've i'd it's that's you're we're they're don't can't won't isn't").split(' ').filter(Boolean))
const wordsBare = w => String(w).toLowerCase().replace(/^[^a-z0-9']+|[^a-z0-9']+$/g, '').replace(/’/g, "'")
function wordsFit(text, room, measure) {
  const fits = t => measure(t) * WORDS_FIT_MARGIN <= room
  const words = String(text || '').split(/\s+/).filter(Boolean)
  const content = words.findIndex(w => wordsBare(w) && !WORDS_FUNCTION.has(wordsBare(w)))
  const least = content < 0 ? words.length : content + 1
  if (fits(text)) return text
  for (let n = words.length - 1; n >= least; n--) {
    const cut = `${words.slice(0, n).join(' ').replace(/[,.;:!?]+$/, '')}…`
    if (fits(cut)) return cut
  }
  return ''
}

// w18-amapd D3: the first content word of a line (the first word not in WORDS_FUNCTION, else the first word).
// w25-audio2 item 1 (Audio board 2: lyric words whole, a word that does not fit is never cut; the region stays as the
// quiet mark): the word whole, else ''.
const WORDS_WHOLE_MIN = 28
function wordsFirstContent(text, room, measure) {
  const words = String(text || '').split(/\s+/).filter(Boolean)
  const k = words.findIndex(w => wordsBare(w) && !WORDS_FUNCTION.has(wordsBare(w)))
  const word = String(words[k < 0 ? 0 : k] || '').replace(/[,.;:!?]+$/, '')
  const fits = t => measure(t) * WORDS_FIT_MARGIN <= room
  if (!word) return ''
  return fits(word) ? word : ''
}

// Pure layout: one region per lyric line in [0, width], each with its text or its words. measure(text) -> px.
function wordsLaneLayout(track, viewStart, viewEnd, width, measure = wordsMeasure, whole = false) {
  const span = Math.max(0.001, viewEnd - viewStart)
  const xAt = t => ((Number(t) - viewStart) / span) * width
  const words = (Array.isArray(track?.data) ? track.data : []).filter(w => Number.isFinite(Number(w.t)))
  let lines = Array.isArray(track?.lines) && track.lines.length ? track.lines : null
  // A map without lines (pasted lyrics before w18): one line over the word run, so the lane never stays empty.
  if (!lines) lines = words.length ? [{ t: words[0].t, end: words[words.length - 1].end ?? words[words.length - 1].t, text: words.map(w => w.word).join(' ') }] : []
  lines = lines.filter(ln => Number.isFinite(Number(ln.t))).slice().sort((a, b) => Number(a.t) - Number(b.t))
  const regions = []
  lines.forEach((ln, i) => {
    const t = Number(ln.t), end = Math.max(t, Number(ln.end ?? ln.t))
    if (!(end >= viewStart) || !(t <= viewEnd)) return
    const next = i + 1 < lines.length ? Number(lines[i + 1].t) : Infinity
    const l = xAt(t)
    let r = xAt(end)
    if (Number.isFinite(next)) r = Math.min(r, xAt(next) - WORDS_REGION_GAP)
    const vl = Math.max(0, l), vr = Math.min(width, Math.max(r, l + WORDS_MIN_REGION))
    if (vr <= 0 || vl >= width) return
    const left = Math.min(vl, width - WORDS_MIN_REGION), w = Math.max(WORDS_MIN_REGION, vr - left)
    const text = String(ln.text || '').trim()
    const own = words.filter(x => Number(x.t) >= t - 1e-6 && Number(x.t) <= end + 1e-6 && Number(x.t) < next - 1e-6)
    // Word level: each word has room up to the next word (or the region's end).
    const until = k => (k + 1 < own.length ? xAt(own[k + 1].t) : l + Math.max(w, r - l))
    const roomy = own.length > 0 && own.every((x, k) => until(k) - xAt(x.t) >= measure(x.word) * WORDS_FIT_MARGIN + WORDS_PAD)
    const reg = { t, end, line: text, left, width: w, level: roomy ? 'word' : 'line', text: '', words: [], wts: own.map(x => Number(x.t)) }
    if (roomy) {
      own.forEach((x, k) => {
        const wl = xAt(x.t) - left, wr = Math.min(left + w, until(k) - 2) - left
        if (wl < -0.5 || wl > w) return   // a word outside the view draws no tick
        // Cut by the view's edge: a word is never shown in part (its tick stays).
        const fits = wl >= 0 && wr - wl >= measure(x.word) * WORDS_FIT_MARGIN
        reg.words.push({ t: Number(x.t), x: wl, text: fits ? String(x.word) : '', width: Math.max(0, wr - wl) })
      })
      // No word of the line inside the view (its region is cut by the view's edge): a plain region, no text, no tick.
      if (!reg.words.length) reg.level = 'line'
    } else {
      // Logic's region names: the text is the line's own start, pinned to the visible left edge of its region.
      reg.text = wordsFit(text, w - 2 * WORDS_INSET, measure)
      // w18-amapd D3 (owner decision, AUD-135/139): at whole song a region of >= 28 px that cannot hold its line's start
      // shows its first content word (cut with "…" where it must be), so regions never read as missing content.
      if (!reg.text && whole && w >= WORDS_WHOLE_MIN) { reg.text = wordsFirstContent(text, w - 2 * WORDS_INSET, measure); reg.kind = 'content' }
    }
    regions.push(reg)
  })
  return { regions }
}

// Press = the ruler's click at the word's x (music-bridge-snapshot's begin('mark') + onUp without a move = onSeek).
function wordsSeek(from, t, viewStart, viewEnd, width) {
  const tl = from && from.closest ? from.closest('[data-testid="mpro-tl"]') : null
  const ruler = tl ? tl.querySelector('[data-testid="mpro-ruler"]') : null
  if (!ruler || typeof PointerEvent !== 'function') return false
  const box = tl.getBoundingClientRect(), rb = ruler.getBoundingClientRect()
  const x = box.left + (tl.clientLeft || 0) + ((t - viewStart) / Math.max(0.001, viewEnd - viewStart)) * width
  const init = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: rb.top + rb.height / 2, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: 1 }
  ruler.dispatchEvent(new PointerEvent('pointerdown', init))
  ruler.dispatchEvent(new PointerEvent('pointerup', { ...init, buttons: 0 }))
  return true
}

// w18-amapd D3: the Words head at whole song names the line count ("21 lines" after the name: "Words · 21 lines") so the lane never looks empty.
const wordsHeadName = (track, whole) => {
  const n = Array.isArray(track?.lines) && track.lines.length ? track.lines.length : (Array.isArray(track?.data) && track.data.length ? 1 : 0)
  return whole && track && track.status === 'ready' && n ? `${n} ${n === 1 ? 'line' : 'lines'}` : null
}

// Decision 5: the Words head's tooltip names where the words came from ("Words · transcribed" / "Words · lyrics").
function wordsHeadTitle(el, source) {
  const head = el && el.closest ? el.closest('.smap-row')?.querySelector('[data-testid="trk-head"]') : null
  if (head) head.setAttribute('title', `Words · ${source}`)
}

// The Words row's body (null when the track has nothing to draw: its state label stays as it is).
function wordsLaneBody({ track, viewStart, viewEnd, width, height = 21, whole = false }) {
  if (!track || track.id !== 'words' || track.status !== 'ready' || !Array.isArray(track.data) || !width) return null
  if (typeof document !== 'undefined' && document.body) {
    const cs = getComputedStyle(document.body)
    wordsFont = `12px ${cs.fontFamily || 'system-ui, sans-serif'}`
  }
  const source = track.source || 'lyrics'
  const lay = wordsLaneLayout(track, viewStart, viewEnd, width, wordsMeasure, whole)
  const onDown = event => {
    const el = event.target && event.target.closest ? event.target.closest('[data-wt]') : null
    if (!el) return
    event.preventDefault()
    event.stopPropagation()
    wordsSeek(el, Number(el.dataset.wt), viewStart, viewEnd, width)
  }
  // w22-words: data-width = the timeline width this layout was computed for (the clock the regions are placed on), so a
  // reader after a resize can wait for the render that used the new width instead of reading the previous width's layout.
  return jsxs('div', { className: 'wl', 'data-testid': 'words-lane', 'data-source': source, 'data-lines': (track.lines || []).length, 'data-words': track.data.length, 'data-width': Math.round(width),
    ref: el => wordsHeadTitle(el, source), onPointerDown: onDown, children: [
    jsx('style', { children: WORDS_CSS }, 'css'),
    ...lay.regions.map((g, i) => jsxs('div', {
      className: `wl-region is-${g.level}`, 'data-testid': 'words-region', 'data-level': g.level, 'data-wt': g.t, 'data-t': g.t, 'data-end': g.end, 'data-wts': g.wts.join(','),
      title: `${g.line || 'Sung · no words recognized'} · ${wordsTime(g.t)}`, style: { left: `${g.left.toFixed(1)}px`, width: `${g.width.toFixed(1)}px` },
      children: g.level === 'line'
        ? (g.text ? [jsx('span', { className: 'wl-line', 'data-testid': 'words-line', 'data-wt': g.t, 'data-t': g.t, 'data-kind': g.kind || 'start', children: g.text }, 't')] : [])
        : g.words.flatMap((x, k) => [
          // Each onset tick is a song-map mark (smap-mark, data-t) like every event lane's, so checks and hover read it the same way.
          jsx('i', { className: 'wl-tick', 'data-testid': 'smap-mark', 'data-t': x.t, 'aria-hidden': 'true', style: { left: `${x.x.toFixed(1)}px` } }, `k${k}`),
          x.text ? jsx('span', { className: 'wl-word', 'data-testid': 'words-word', 'data-wt': x.t, 'data-t': x.t, style: { left: `${(x.x + 2).toFixed(1)}px`, maxWidth: `${Math.max(0, x.width - 2).toFixed(1)}px` }, children: x.text }, `w${k}`) : null
        ])
    }, `r${i}`))
  ] }, 'words')
}

// w18-amapc (AUD-139): the Words lane while the read's words migration runs (a map stored before word recognition):
// "Reading words…" and the job's progress, monochrome (--fw-t2), no other text; the regions follow when it ends.
function wordsRunning(job) {
  const pct = Math.round((Number(job && job.progress) || 0) * 100)
  return jsxs('span', { className: 'wl-run', 'data-testid': 'words-running', role: 'status', 'data-job': (job && job.job_id) || '', 'data-progress': pct, children: [
    jsx('style', { children: WORDS_CSS }, 'css'),
    jsx('span', { children: 'Reading words…' }, 't'),
    jsx('span', { className: 'wl-run-p', children: `${pct} %` }, 'p')
  ] }, 'run')
}

// DESIGN.md Time view: "Lane heights: event lanes (markers, bars, sections, onsets, words, spans) 22 px"; radius:
// "control: --fw-r0 2px" (a region is a lane element the hand presses, not a picture and not a segmented track).
// Board 2a: no bar grid through the Words lane; monochrome.
const WORDS_CSS = `
.smap-row[data-id="words"] .mpro-barlines{display:none}
.wl{position:absolute;inset:0;overflow:hidden}
.wl-region{position:absolute;top:1px;bottom:1px;overflow:hidden;background:var(--fw-hover);box-shadow:inset 0 0 0 1px var(--fw-line);border-radius:var(--fw-r0,2px);cursor:pointer}
.wl-region:hover{background:var(--fw-row-sel,var(--fw-hover))}
.wl-line,.wl-word{position:absolute;top:1px;white-space:nowrap;overflow:hidden;text-overflow:clip;font-size:var(--fw-fs,.75rem);font-style:normal;line-height:var(--fw-lh,1rem);color:var(--fw-t1,var(--ui-text-primary))}
.wl-line{left:${WORDS_INSET}px;right:${WORDS_INSET}px}
.wl-tick{position:absolute;top:calc(100% - 3px);bottom:0;width:1px;background:var(--fw-t2,var(--ui-text-secondary))}
.wl-run{position:absolute;left:4px;top:0;bottom:0;display:flex;align-items:center;gap:8px;white-space:nowrap;font-size:var(--fw-fs,.75rem);line-height:var(--fw-lh,1rem);color:var(--fw-t2,var(--ui-text-secondary))}
.wl-run-p{font-variant-numeric:tabular-nums}
`

export { WORDS_CSS, WORDS_FUNCTION, WORDS_WHOLE_MIN, wordsFirstContent, wordsFit, wordsHeadName, wordsLaneBody, wordsLaneLayout, wordsRunning, wordsSeek };
