'use strict'
// Lane w39-p2-icons (a design study): one glyph, one meaning. For a tool row on the page, every
// visible button draws the FW_ICONS glyph its tool is pinned to (the names an editor recognises: Select = pointer,
// Trim = trim, ...), and no two visible buttons with different labels draw the same glyph. Run against the base
// bundle (6c5dc76f) it fails: Video's Safe area and Keyframe track draw one dashed frame, and the pinned names differ.
const fs = require('fs')
const path = require('path')

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', 'desktop', 'film-suite', 'src', 'shared', 'ui', 'icons.js'), 'utf8')
const FW = Object.fromEntries([...SRC.matchAll(/^\s*"([\w-]+)":"(.*)",?\s*$/gm)].map(m => [m[1], m[2].replace(/\\"/g, '"')]))

// The pinned glyph per tool, keyed by the button's data-tool (Cut) or data-testid (Video, Audio).
const CUT = { select: 'pointer', trim: 'trim', blade: 'blade', slip: 'slip', slide: 'slide', snap: 'magnet', linked: 'link', beats: 'metronome', 'fit-beats': 'fit-beats', 'zoom-out': 'zoom-out', 'zoom-in': 'zoom-in', 'zoom-fit': 'whole' }
const VIDEO = { 'fsh-safe': 'safe', 'fsh-tool-editor': 'kf-track', 'fsh-reveal': 'reveal', 'fsh-open-large': 'expand', 'fsh-open-media': 'library', 'fsh-frame-kf': 'kf' }
const AUDIO = { 'aud-tool-select': 'pointer', 'aud-tool-range': 'range', 'aud-tool-marker': 'marker', 'aud-tool-beat': 'beat-here', 'mpro-snap-toggle': 'magnet', 'aud-snap-beats': 'metronome', 'aud-lanes': 'lanes', 'mpro-zoom-out': 'zoom-out', 'mpro-zoom-in': 'zoom-in', 'mpro-fit': 'zoom-range', 'mpro-whole': 'whole' }

/**
 * rowSel: CSS selector of the row; key: 'tool' (data-tool) or 'testid'; pins: { key: glyph name }; need: how many
 * pinned buttons must be visible (all of them at 1600). Returns { ok, text } for PL.step.
 */
async function glyphRow (page, rowSel, key, pins, need) {
  const want = Object.fromEntries(Object.entries(pins).map(([k, n]) => [k, FW[n] === undefined ? null : FW[n]]))
  const r = await page.evaluate(([sel, key, want]) => {
    const norm = html => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.innerHTML = html; return s.innerHTML }
    const row = document.querySelector(sel)
    if (!row) return { missing: true }
    const vis = e => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden'
    const btns = [...row.querySelectorAll('button')].filter(b => vis(b) && b.querySelector('svg') && (key === 'tool' ? b.dataset.tool : b.dataset.testid))
    const rows = btns.map(b => ({ id: key === 'tool' ? b.dataset.tool : b.dataset.testid, label: b.getAttribute('aria-label') || b.title, svg: b.querySelector('svg').innerHTML }))
    const wrong = rows.filter(x => x.id in want).filter(x => want[x.id] === null || norm(want[x.id]) !== x.svg).map(x => x.id)
    const seen = {}, shared = []
    for (const x of rows) { if (seen[x.svg] && seen[x.svg] !== x.label) shared.push([seen[x.svg], x.label]); else seen[x.svg] = x.label }
    return { ids: rows.map(x => x.id), pinned: rows.filter(x => x.id in want).length, wrong, shared }
  }, [rowSel, key, want])
  const ok = !r.missing && r.pinned >= need && r.wrong.length === 0 && r.shared.length === 0
  return { ok, text: `one glyph, one meaning: ${r.missing ? 'row missing' : `${r.pinned}/${need} pinned tools visible, wrong glyph ${JSON.stringify(r.wrong)}, two tools on one glyph ${JSON.stringify(r.shared)}`}` }
}

module.exports = { glyphRow, CUT, VIDEO, AUDIO, FW }
