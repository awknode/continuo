'use strict'
// Lane p5e-vid: one helper for the Video page's selectors (fact line, transport, lanes, keyframe slots, Take-tab
// recipe restore). Consumer checks read through it so the next markup change migrates one place.
module.exports = (getPage, SH = '[data-slot="shoot"] ') => {
  const ev = (fn, arg) => getPage().evaluate(fn, arg)
  return {
    SH,
    KF_ADD_IMAGES: '[data-testid="fsh-kf-add-images"]',
    KF_ADD: '[data-testid="fsh-kf-add"]',
    /** The fact line under Generate: visible text (screen-reader text excluded), the parts, the take count. */
    factLine: () => ev(s => {
      const line = document.querySelector(s + '[data-testid="fsh-foot-line"]')
      const vis = node => { let t = ''; for (const c of node.childNodes) { if (c.nodeType === 3) t += c.textContent; else if (c.nodeType === 1 && !c.classList.contains('fw-sr')) t += vis(c) } return t }
      return { text: line ? vis(line).replace(/\s+/g, ' ').trim() : '', where: (document.querySelector(s + '[data-testid="fsh-foot-where"]') || {}).textContent || '',
        next: (document.querySelector(s + '[data-testid="fsh-foot-next"]') || {}).textContent || '',
        takes: document.querySelectorAll(s + '[data-testid="fsh-strip"] [data-testid="fsh-take"]').length }
    }, SH),
    /** The viewer without a take: box border, head (shot + spec), transport glyphs, timecode, and every page text node. */
    viewer: () => ev(s => {
      const q = sel => document.querySelector(s + sel), R = e => e.getBoundingClientRect(), vis = e => e && e.getClientRects().length > 0
      const box = q('[data-testid="fsh-box"]'), cs = box ? getComputedStyle(box) : null
      const bar = q('[data-testid="fsh-transport"]') || q('[data-testid="fsh-bar"]')
      const btns = bar ? [...bar.querySelectorAll('button')].filter(vis).map(b => ({ id: b.dataset.testid, w: Math.round(R(b).width), h: Math.round(R(b).height), text: b.textContent.trim(), svg: Boolean(b.querySelector('svg')), disabled: b.disabled || b.getAttribute('aria-disabled') === 'true', title: b.title })) /* Design change w36-disabled 1 Video (not a weakened check): an off control is aria-disabled, focusable, and names why */ : []
      const root = document.querySelector('[data-slot="shoot"]')
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); const words = []
      for (let n = walker.nextNode(); n; n = walker.nextNode()) if (/−1f|\+1f|0:00\.00/.test(n.textContent)) words.push(n.textContent.trim())
      // the transport's tooltips are action + shortcut only (the tools keep their disabled reason as a fact)
      const attrs = [...root.querySelectorAll('[title],[aria-label]')].map(e => (e.getAttribute('title') || '') + ' ' + (e.getAttribute('aria-label') || '')).filter(t => /−1f|\+1f|0:00\.00/.test(t))
        .concat(bar ? [...bar.querySelectorAll('[title]')].map(e => e.title).filter(t => /no take/.test(t)) : [])
      return { box: box ? { state: box.dataset.state, style: cs.borderTopStyle, width: parseFloat(cs.borderTopWidth), bg: cs.backgroundColor, w: Math.round(R(box).width), h: Math.round(R(box).height) } : null,
        head: (q('[data-testid="fsh-vhead"]') || {}).textContent || '', shot: (q('[data-testid="fsh-vhead-shot"]') || {}).textContent || '', spec: (q('[data-testid="fsh-vhead-spec"]') || {}).textContent || '',
        tc: (q('[data-testid="fsh-timecode"]') || {}).textContent || '', btns, words, attrs }
    }, SH),
    /** The strip's lanes and the keyframe lane's controls (framed text buttons, danger outlines, dashed boxes, cards). */
    lanes: () => ev(s => {
      const vis = e => e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden' && parseFloat(getComputedStyle(e).opacity) > 0.05
      const lanes = [...document.querySelectorAll(s + '[data-testid="fsh-strip"] .fsh-st-lane')].filter(vis).map(e => e.dataset.testid)
      const kf = document.querySelector(s + '[data-testid="fsh-kf"]')
      const all = kf ? [...kf.querySelectorAll('*')].filter(vis) : []
      const framedText = all.filter(e => e.tagName === 'BUTTON' && !e.classList.contains('fsh-kf-card') && e.textContent.trim() && getComputedStyle(e).borderTopStyle !== 'none' && parseFloat(getComputedStyle(e).borderTopWidth) > 0 && !/transparent|rgba\(0, 0, 0, 0\)/.test(getComputedStyle(e).borderTopColor)).map(e => e.textContent.trim())
      const danger = all.filter(e => e.classList.contains('fw-btn-danger')).length
      const dashed = all.filter(e => getComputedStyle(e).borderTopStyle === 'dashed').map(e => e.className)
      const cards = all.filter(e => e.dataset.testid === 'fsh-kf-marker').map(e => { const p = e.querySelector('.fsh-kf-pic').getBoundingClientRect(); return { frame: Number(e.dataset.frame), pic: Boolean(e.querySelector('.fsh-kf-pic')), cap: (e.querySelector('[data-testid="fsh-kf-cap"]') || {}).textContent || '', picW: Math.round(p.width), picH: Math.round(p.height) } })
      return { lanes, framedText, danger, dashed, cards }
    }, SH),
    /** The drop cell shown while a picture is dragged over the keyframe lane (null = none). */
    dropCell: () => ev(s => { const e = document.querySelector(s + '[data-testid="fsh-kf-dropcell"]'); if (!e) return null; const r = e.getBoundingClientRect(); return { frame: Number(e.dataset.frame), w: Math.round(r.width), h: Math.round(r.height) } }, SH),
    /** One width of the sweep: page scroll, clipped labels, transport overlaps, controls outside the stage. */
    sweep: () => ev(s => {
      const vis = e => e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden'
      const R = e => e.getBoundingClientRect()
      const hscroll = document.documentElement.scrollWidth > innerWidth + 1
      const texts = ['[data-testid="fsh-vhead-shot"]', '[data-testid="fsh-timecode"]', '[data-testid="fsh-foot-next"]', '[data-testid="fsh-kf-title"]', '[data-testid="fsh-kf-fps"]', '[data-testid="fsh-generate"] span']
        .flatMap(sel => [...document.querySelectorAll(s + sel)]).filter(vis)
      const clipped = texts.filter(e => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible').map(e => (e.dataset.testid || e.className) + ':' + e.textContent.slice(0, 20))
      const bar = document.querySelector(s + '[data-testid="fsh-transport"]') || document.querySelector(s + '[data-testid="fsh-bar"]')
      const kids = bar ? [...bar.children].filter(vis).map(e => ({ id: e.dataset.testid || e.className, r: R(e) })) : []
      const overlap = []
      for (let i = 0; i < kids.length; i++) for (let j = i + 1; j < kids.length; j++) { const a = kids[i].r, b = kids[j].r; if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlap.push(kids[i].id + '×' + kids[j].id) }
      const stage = document.querySelector(s + '[data-testid="fsh-stage"]'), SR = stage ? R(stage) : null
      const outside = SR ? [...document.querySelectorAll(s + '[data-testid="fsh-strip"] button, ' + s + '[data-testid="fsh-vbar"] button')].filter(vis).filter(e => { const r = R(e); return r.right > SR.right + 1 || r.left < SR.left - 1 }).map(e => e.dataset.testid || e.getAttribute('aria-label')) : []
      return { hscroll, clipped, overlap, outside }
    }, SH),
    /** The prompt's word counter text ('' = absent or empty). */
    wordCounter: () => ev(s => { const e = document.querySelector(s + '[data-testid="fsh-count"]'); return e && e.getClientRects().length ? e.textContent.trim() : '' }, SH),
  }
}
// Static selectors for checks that only need a selector (no page handle).
module.exports.KF_ADD_IMAGES = '[data-testid="fsh-kf-add-images"]'
module.exports.KF_ADD = '[data-testid="fsh-kf-add"]'
