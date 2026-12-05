'use strict'
// Shared measuring for the Continuo frame sections (lane w1-frame): FrameBar, Start, Jobs, ScriptShell.
// Every claim is DOM geometry or computed colour, never a look at a picture.
// - theme(page, 'light' | 'dark'): the Hermes light tokens over the harness' dark ones (as image-models.cjs).
// - audit(page, rootSelector): every visible text node's size and its contrast against the composited
//   background up the tree; every visible button's height and radius.
// - sizes: the two sizes of the brief (1600 x 1000 page, 496 x 790 split tile beside a stand-in chat).
const fg = '#1f2328', primary = '#0053fd', seed = '#ffffff'
const LIGHT = `:root{--theme-fg:${fg};--ui-base:${fg};--ui-accent:${primary};--dt-primary-solid:${primary};--dt-ring:${primary};--dt-primary-solid-foreground:#fcfcfc;--ui-bg-chrome:color-mix(in srgb,${seed} 92%,#f3f3f3);--ui-bg-sidebar:#f6f8fa;--ui-bg-secondary:color-mix(in srgb,${primary} 11%,color-mix(in srgb,${fg} 7%,transparent));--ui-bg-tertiary:color-mix(in srgb,${primary} 8%,color-mix(in srgb,${fg} 5%,transparent));--ui-text-primary:color-mix(in srgb,${fg} 94%,transparent);--ui-text-secondary:color-mix(in srgb,${fg} 74%,transparent);--ui-text-tertiary:color-mix(in srgb,${fg} 54%,transparent);--ui-text-quaternary:color-mix(in srgb,${fg} 36%,transparent);--ui-stroke-primary:color-mix(in srgb,${primary} 24%,color-mix(in srgb,${fg} 10%,transparent));--ui-stroke-secondary:color-mix(in srgb,${primary} 16%,color-mix(in srgb,${fg} 7%,transparent));--ui-stroke-tertiary:color-mix(in srgb,${primary} 10%,color-mix(in srgb,${fg} 5%,transparent));--ui-control-hover-background:color-mix(in srgb,${primary} 8%,transparent);--ui-control-active-background:color-mix(in srgb,${primary} 12%,transparent);--ui-red:#cf2d56;--ui-yellow:#c08532;--ui-green:#1f8a65;--ui-cyan:#4c7f8c;--ui-blue:#0053fd;--ui-purple:#9e94d5}html,body,#root,#page{background:${seed}!important;color:${fg}}`

const SIZES = [{ tag: '1600', w: 1600, h: 1000, frame: null }, { tag: '496', w: 496, h: 790, frame: { w: 496, h: 790 } }]

async function setSize(PL, size) {
  PL.frame = size.frame
  await PL.page.setViewportSize(size.frame ? { width: size.w + 960, height: size.h } : { width: size.w, height: size.h })
}

function theme(page, mode) {
  return page.evaluate(([on, css]) => {
    let s = document.getElementById('fm-light')
    if (on && !s) { s = document.createElement('style'); s.id = 'fm-light'; s.textContent = css; document.head.appendChild(s) }
    if (!on && s) s.remove()
  }, [mode === 'light', LIGHT])
}

// In-page audit of one root. Text: size and contrast (composited over the backgrounds up the tree, the
// page's own background last). Buttons: rendered height and the largest corner radius.
function audit(page, root, opts = {}) {
  return page.evaluate(([sel, o]) => {
    const r0 = document.querySelector(sel)
    if (!r0) return null
    const parse = c => { if (!c || c === 'transparent') return null
      let m = /rgba?\(([^)]+)\)/.exec(c); if (m) { const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1] }
      m = /color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.e-]+))?\)/.exec(c); if (m) return [m[1] * 255, m[2] * 255, m[3] * 255, m[4] === undefined ? 1 : Number(m[4])]
      return null }
    const over = (t, u) => [0, 1, 2].map(i => t[i] * t[3] + u[i] * (1 - t[3])).concat(1)
    const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]) }
    const ratio = (a, b) => Math.round(((Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05)) * 100) / 100
    const baseOf = () => { for (const s of ['#page', '#root', 'body']) { const c = parse(getComputedStyle(document.querySelector(s) || document.body).backgroundColor); if (c && c[3] >= 1) return c } return [255, 255, 255, 1] }
    const bgOf = el => { const layers = []; for (let n = el; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c && c[3] > 0) { layers.push(c); if (c[3] >= 1) break } }
      let acc = baseOf(); for (let i = layers.length - 1; i >= 0; i--) acc = over(layers[i], acc); return acc }
    const shown = e => e.getClientRects().length && !e.closest('[hidden]') && getComputedStyle(e).visibility !== 'hidden'
    const texts = [...r0.querySelectorAll('*')].filter(e => e.tagName !== 'STYLE' && shown(e) && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()))
      .filter(e => !(o.skipDisabled && e.closest('button:disabled')))
    const rows = texts.map(e => { const bg = bgOf(e), fgc = parse(getComputedStyle(e).color) || [0, 0, 0, 1]; return { t: e.textContent.trim().slice(0, 28), px: parseFloat(getComputedStyle(e).fontSize), c: ratio(over(fgc, bg), bg) } })
    const ctl = [...r0.querySelectorAll('button')].filter(shown).filter(b => !(o.ownOnly && b.dataset.variant)).map(b => { const r = b.getBoundingClientRect(), cs = getComputedStyle(b)
      return { t: (b.getAttribute('aria-label') || b.textContent).trim().slice(0, 24), h: Math.round(r.height), w: Math.round(r.width), rad: Math.max(...['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomLeftRadius', 'borderBottomRightRadius'].map(k => parseFloat(cs[k]) || 0)) } })
    const sizes = [...new Set(rows.map(x => x.px))].sort((a, b) => a - b)
    return { n: rows.length, sizes, minC: rows.length ? Math.min(...rows.map(x => x.c)) : null, lowC: rows.filter(x => x.c < (o.minContrast || 4.5)), small: rows.filter(x => x.px < 11), nCtl: ctl.length, lowCtl: ctl.filter(x => x.h < 24), roundCtl: ctl.filter(x => x.rad > 4) }
  }, [root, opts])
}

const noHScroll = page => page.evaluate(() => {
  const host = document.querySelector('#page') || document.documentElement
  const right = host.getBoundingClientRect().right
  const off = [...document.querySelectorAll('[data-testid="film-suite-page"] *')].filter(e => e.getClientRects().length && !e.closest('[hidden]') && !e.closest('[style*="overflow"]'))
    .filter(e => { let p = e.parentElement; while (p) { const ox = getComputedStyle(p).overflowX; if (ox !== 'visible') return false; p = p.parentElement } return e.getBoundingClientRect().right > right + 1 })
    .map(e => String(e.className || e.tagName).slice(0, 30))
  return { ok: document.documentElement.scrollWidth <= window.innerWidth && off.length === 0, off: off.slice(0, 5) }
})

module.exports = { LIGHT, SIZES, audit, noHScroll, setSize, theme }
