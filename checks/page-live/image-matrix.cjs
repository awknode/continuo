'use strict'
// Film Suite page-live section ImageMatrix (--only ImageMatrix), lane w4-image item 3: the Image page (board E19 / G1)
// measured at 1600x1000, 1280x800, 1156x800, 1024x768 and in the 496x790 pane, dark and light, in Create and Edit:
// stage width, inspector width, no clipped label (scrollWidth <= clientWidth), every control >= 24 px, text contrast AA
// (4.5:1 against the colour behind it). Screenshots image-matrix-<w>-<theme>-<ws>.png; numbers in the step text.
module.exports = PL => async () => {
  const page = PL.page
  const IM = '[data-slot="image"] '
  const THEMES = require('./music-themes.cjs')
  const SIZES = [{ width: 1600, height: 1000 }, { width: 1280, height: 800 }, { width: 1156, height: 800 }, { width: 1024, height: 768 }, { width: 496, height: 790 }]
  const paint = mode => page.evaluate(vars => { document.querySelectorAll('style[data-im-theme]').forEach(e => e.remove()); if (!vars) return; const st = document.createElement('style'); st.dataset.imTheme = 'x'; st.textContent = ':root{' + Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';') + '}html,body,#root{background:' + vars['--ui-bg-chrome'] + '!important}'; document.head.appendChild(st) }, mode ? THEMES[mode] : null)
  const measure = () => page.evaluate(s => {
    const root = document.querySelector(s + '[data-testid="fim"]'); const vis = e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && !e.closest('[hidden]')
    const box = e => { const r = e && vis(e) ? e.getBoundingClientRect() : null; return r ? Math.round(r.width) : 0 }
    const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true })
    const rgba = c => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); return [...cx.getImageData(0, 0, 1, 1).data] }
    const bgOf = e => { const layers = []; for (let n = e; n; n = n.parentElement) { const c = rgba(getComputedStyle(n).backgroundColor); if (c[3] > 0) { layers.push(c); if (c[3] === 255) break } }
      let out = [255, 255, 255]; if (!layers.length || layers[layers.length - 1][3] < 255) out = rgba(getComputedStyle(document.body).backgroundColor).slice(0, 3)
      for (const c of layers.reverse()) { const a = c[3] / 255; out = out.map((v, i) => v * (1 - a) + c[i] * a) } return out }
    const lum = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
    const clipped = [], small = [], lowC = []
    for (const e of root.querySelectorAll('*')) {
      if (!vis(e) || e.closest('style, select, option, svg, .fw-sr, .fim-sr, [title]')) continue
      const own = [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())
      if (own && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== 'visible') clipped.push(e.textContent.trim().slice(0, 30))
      if (own && !e.disabled && !e.closest('[disabled], [aria-disabled="true"], img')) { const cs = getComputedStyle(e); const fg = rgba(cs.color); if (fg[3] > 200 && parseFloat(cs.opacity) === 1) { const r = ratio(fg.slice(0, 3), bgOf(e)); if (r < 4.5) lowC.push(e.textContent.trim().slice(0, 20) + ':' + r.toFixed(2)) } }
    }
    for (const b of root.querySelectorAll('button, select, input:not([type=checkbox]):not([type=radio]), [role=tab], [role=separator]')) {
      if (!vis(b) || b.closest('.fw-split')) continue; const r = b.getBoundingClientRect(); if (Math.min(r.width, r.height) < 24 - 0.5) small.push((b.getAttribute('aria-label') || b.textContent.trim() || b.dataset.testid || b.tagName).slice(0, 24) + ':' + Math.round(r.width) + 'x' + Math.round(r.height))
    }
    return { stage: box(root.querySelector('[data-testid="fim-stage"]')), insp: box(root.querySelector('[data-testid="fim-controls"]')), tabs: [...root.querySelectorAll('[data-testid="fim-insp-tabs"] [role=tab]')].filter(vis).map(t => t.textContent).join('·'),
      clipped: [...new Set(clipped)], small: [...new Set(small)], lowC: [...new Set(lowC)] }
  }, IM)
  const rows = []
  for (const vp of SIZES) {
    PL.frame = vp.width === 496 ? { w: 496, h: vp.height } : null
    await page.setViewportSize(vp.width === 496 ? { width: 496 + 960, height: vp.height } : vp)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
    await PL.install('full')
    await page.waitForSelector(IM + '[data-testid="fim-model"][data-source="catalog"]', { timeout: 8000 }).catch(() => {})
    await page.fill(IM + 'textarea[aria-label="Prompt"]', 'a quiet harbour at dawn'); await page.click(IM + '[data-testid="fim-generate"]')
    await page.waitForSelector(IM + '[data-testid="image-result"] img', { timeout: 10000 }).catch(() => {}); await page.waitForTimeout(400)
    for (const ws of ['create', 'edit']) {
      if (ws === 'edit') { await page.click(IM + '[data-ws="edit"]'); await page.waitForTimeout(400) }
      for (const mode of ['dark', 'light']) {
        await paint(mode === 'light' ? 'light' : null); await page.mouse.move(1, 1); await page.waitForTimeout(250)
        const m = await measure(); const tag = `${vp.width}-${mode}-${ws}`
        await PL.shot('image-matrix-' + tag)
        rows.push({ tag, ...m })
        const wide = vp.width !== 496
        PL.step(m.stage > 0 && (wide ? m.insp >= 240 && m.insp <= 300 && m.tabs === (ws === 'edit' ? 'Properties·Layers·History' : 'Settings·History') : m.insp > 0) && !m.clipped.length && !m.small.length && !m.lowC.length,
          `IMAGE MATRIX ${tag}: stage ${m.stage} px, inspector ${m.insp} px${wide ? ' (300 or clamped by the canvas share)' : ''}, tabs ${m.tabs || '(compact)'}; clipped ${m.clipped.length}, controls < 24 px ${m.small.length}, text under 4.5:1 ${m.lowC.length} ` + JSON.stringify({ clipped: m.clipped.slice(0, 6), small: m.small.slice(0, 40), lowC: m.lowC.slice(0, 6) }))
      }
      await paint(null)
    }
  }
  console.log('IMAGE MATRIX TABLE ' + JSON.stringify(rows.map(r => [r.tag, r.stage, r.insp, r.clipped.length, r.small.length, r.lowC.length])))
  PL.frame = null
}
