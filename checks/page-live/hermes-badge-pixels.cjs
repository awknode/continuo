'use strict'
// Lane w39-p2-mark: Hermes' clip badge on the Cut canvas is the Nous mark, never a flat box with a letter.
// The badge region of the canvas (screenshot, device pixels) is compared with the DOM mark (img.fw-hmark in the
// Hermes line, the same artwork at the same 14 px size) rendered by the browser in the same page.
// Pass rule (stated tolerance): mean |diff| <= 18 per channel (0..255) and >= 85 % of pixels within 60 (sum of
// R, G, B); and the region is no flat box: >= 16 distinct colours and <= 12 % of its pixels in the Hermes colour.
// The old badge (14 px box in the Hermes colour + a bold "H") has 2-6 colours and >= 60 % in the Hermes colour.
const { PNG } = require('pngjs')

module.exports = async function hermesBadgePixels(page, TL, tile, hermesCss, cdp = null) {
  const where = await page.evaluate(([s, t, css]) => {
    const cv = document.querySelector(s + '[data-testid="tl-canvas"]'), cr = cv.getBoundingClientRect()
    const dom = document.querySelector(s + '[data-testid="tl-hermes"] img.fw-hmark')
    const db = dom && dom.getBoundingClientRect()
    const p = document.createElement('span'); p.style.color = css; document.body.appendChild(p); const want = getComputedStyle(p).color.match(/\d+/g).slice(0, 3).map(Number); p.remove()
    return { canvas: { x: cr.left + t.bx, y: cr.top + t.by, w: 14, h: 14 }, dom: db ? { x: db.left, y: db.top, w: db.width, h: db.height, variant: dom.dataset.variant } : null, want, dpr: window.devicePixelRatio || 1 }
  }, [TL, tile, hermesCss])
  if (!where.dom) return { ok: false, why: 'no DOM mark in the Hermes line' }
  // Device pixels: under a CDP device-scale override Playwright's screenshot does not know the ratio, so CDP captures.
  const grab = async b => PNG.sync.read(cdp ? Buffer.from((await cdp.send('Page.captureScreenshot', { format: 'png', clip: { x: b.x, y: b.y, width: b.w, height: b.h, scale: 1 } })).data, 'base64') : await page.screenshot({ clip: { x: b.x, y: b.y, width: b.w, height: b.h } }))
  const a = await grab(where.canvas), d = await grab(where.dom)
  const n = Math.min(a.width, d.width) * Math.min(a.height, d.height)
  let sum = 0, near = 0, purple = 0
  const colours = new Set()
  for (let y = 0; y < Math.min(a.height, d.height); y++) for (let x = 0; x < Math.min(a.width, d.width); x++) {
    const i = (y * a.width + x) * 4, j = (y * d.width + x) * 4
    const df = Math.abs(a.data[i] - d.data[j]) + Math.abs(a.data[i + 1] - d.data[j + 1]) + Math.abs(a.data[i + 2] - d.data[j + 2])
    sum += df / 3; if (df <= 60) near++
    colours.add(a.data[i] + ',' + a.data[i + 1] + ',' + a.data[i + 2])
    if (Math.abs(a.data[i] - where.want[0]) + Math.abs(a.data[i + 1] - where.want[1]) + Math.abs(a.data[i + 2] - where.want[2]) <= 40) purple++
  }
  const r = { mean: +(sum / n).toFixed(1), near: +(near / n).toFixed(3), colours: colours.size, purple: +(purple / n).toFixed(3), px: [a.width, a.height], dpr: where.dpr, domVariant: where.dom.variant, tileVariant: tile.variant }
  r.ok = r.mean <= 18 && r.near >= 0.85 && r.colours >= 16 && r.purple <= 0.12 && a.width === Math.round(14 * where.dpr) && r.domVariant === r.tileVariant
  return r
}
