'use strict'
// Shared Cut-page selectors and measuring for the timeline sections (lane p5e-cut). One place that knows how the
// tool row, the More menu, the cut-name selector and the head length are found, so the consumer checks migrate
// together. Every claim is DOM geometry or computed style, never a look at a picture.
// w33-design (DESIGN.md Shared components 2, approved): Undo / Redo left the tool row for the page bar (the shared pair).
const TOOL_IDS = ['select', 'trim', 'blade', 'slip', 'slide', 'snap', 'linked', 'beats', 'fit-beats', 'zoom-out', 'zoom-in', 'zoom-fit']

/** `[data-testid="tl-tool-<id>"]` (zoom buttons keep their old testids tl-zoom-*). */
const toolSel = id => (/^zoom-/.test(id) ? `[data-testid="tl-${id}"]` : `[data-testid="tl-tool-${id}"]`)

/** Opens the cut settings (the cut-name selector in the head). */
const CUT_OPEN = '[data-testid="tl-cut-select"]'
/** The one length readout (head). */
const LENGTH = '[data-testid="tl-length"]'
/** The tool row's More button and its menu. */
const MORE = '[data-testid="tl-tools-more"]'
const MORE_MENU = '[data-testid="tl-tools-menu"]'

/**
 * Tool row geometry inside `scope`: every visible button (square? label visible?), every separator box against
 * every text box (Range rects of text nodes), the row's overflow, the More button and which tools it holds.
 */
function toolRow(page, scope) {
  return page.evaluate(s => {
    const row = document.querySelector(s + '[data-testid="tl-tools"]')
    if (!row) return null
    const R = b => ({ x: Math.round(b.left * 10) / 10, y: Math.round(b.top * 10) / 10, w: Math.round(b.width * 10) / 10, h: Math.round(b.height * 10) / 10 })
    const rb = row.getBoundingClientRect()
    const shown = e => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden'
    const btns = [...row.querySelectorAll('button')].filter(shown).map(b => {
      const r = b.getBoundingClientRect(), cs = getComputedStyle(b)
      return { id: b.dataset.tool || b.dataset.testid, testid: b.dataset.testid, w: r.width, h: r.height, x: r.left, r: r.right, top: r.top, bottom: r.bottom, inRow: r.left >= rb.left - 0.5 && r.right <= rb.right + 0.5 && r.top >= rb.top - 0.5 && r.bottom <= rb.bottom + 0.5,
        border: cs.borderTopColor, borderW: parseFloat(cs.borderTopWidth), bg: cs.backgroundColor, pressed: b.getAttribute('aria-pressed'), title: b.title, label: b.getAttribute('aria-label'), popup: b.getAttribute('aria-haspopup'), disabled: b.disabled }
    })
    const texts = []
    const walk = document.createTreeWalker(row, NodeFilter.SHOW_TEXT)
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (!n.textContent.trim() || !shown(n.parentElement)) continue
      if (n.parentElement.closest('.fw-sr')) continue
      const rg = document.createRange(); rg.selectNodeContents(n)
      for (const b of rg.getClientRects()) if (b.width > 0) texts.push({ t: n.textContent.trim(), ...R(b), r: b.right, b: b.bottom })
    }
    const seps = [...row.querySelectorAll('.tlv-tsep,[role="separator"]')].filter(shown).map(e => { const b = e.getBoundingClientRect(); return { ...R(b), r: b.right, b: b.bottom } })
    const hits = []
    for (const sp of seps) for (const t of texts) if (sp.x < t.r && sp.r > t.x && sp.y < t.b && sp.b > t.y) hits.push({ sep: sp, text: t.t })
    // Text drawn outside its own button (a label overflowing under a neighbour or a separator).
    for (const b of row.querySelectorAll('button')) {
      if (!shown(b)) continue
      const bb = b.getBoundingClientRect()
      for (const t of texts) if (b.contains(document.elementFromPoint(t.x + 1, t.y + t.h / 2)) && (t.r > bb.right + 0.5 || t.x < bb.left - 0.5)) hits.push({ outside: b.dataset.testid, text: t.t })
    }
    const more = row.querySelector('[data-testid="tl-tools-more"]')
    return { row: R(rb), sw: row.scrollWidth, cw: row.clientWidth, btns, texts, seps, hits, more: more && shown(more) ? { hidden: (more.dataset.hidden || '').split(',').filter(Boolean) } : null, tool: row.dataset.tool }
  }, scope)
}

/** The page (Hermes' split tile) at w x h: #page resized in place; waits for two frames and the end of animations. */
async function paneTo(page, w, h) {
  await page.evaluate(([w, h]) => { const p = document.getElementById('page'); p.style.flex = `0 0 ${w}px`; p.style.width = w + 'px'; p.style.height = h + 'px' }, [w, h])
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))))
  await page.waitForFunction(() => document.getAnimations().filter(a => a.playState === 'running').length === 0, null, { timeout: 4000 }).catch(() => false)
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))))
}

/** 496..1920 in 40 px steps, 1920, and the artist's split width 840. */
function sweepWidths() {
  const w = []
  for (let x = 496; x <= 1920; x += 40) w.push(x)
  if (w[w.length - 1] !== 1920) w.push(1920)
  if (!w.includes(840)) w.push(840)
  return w.sort((a, b) => a - b)
}

module.exports = { TOOL_IDS, toolSel, CUT_OPEN, LENGTH, MORE, MORE_MENU, toolRow, paneTo, sweepWidths }
