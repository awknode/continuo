'use strict'
// Film Suite page-live section Layout (run alone with --only Layout).
// Moved verbatim out of film-suite-page-live.cjs; harness names resolve through PL.
module.exports = PL => async () => {
    const IM = '[data-slot="image"] '
    const all = []
    for (const S of PL.LAYOUT_SIZES) {
      PL.frame = S.page ? null : { w: S.w, h: S.h }
      await PL.page.setViewportSize(S.page ? { width: S.w, height: S.h } : { width: S.w + 960, height: S.h })
      await PL.page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = true })
      PL.shootLive = false; PL.modelMode = 'ready'
      await PL.install('full')
      await PL.page.waitForSelector(IM + '[data-testid="fim"]', { timeout: 8000 }).catch(() => {})
      await PL.page.waitForTimeout(500)
      const narrowSize = S.w < 980
      const check = async (mod, label) => {
        const m = await PL.layoutMeasure(mod)
        all.push({ size: S.tag, mod: label, m })
        console.log(`layout ${S.tag} ${label}: ${JSON.stringify(m)}`)
        const at = `${S.tag} ${label}`
        PL.step(!m.hscroll && m.nClipped === 0, `LAYOUT ${at}: no text is cut at the left/right edge of the pane or of its box ${JSON.stringify(m.clipped)}`)
        PL.step(m.trunc.length === 0 && m.headTrunc.length === 0, `LAYOUT ${at}: no truncated text without a tooltip, and nothing truncated in the top bar ${JSON.stringify({ t: m.trunc, head: m.headTrunc })}`)
        PL.step(m.gap < 48, `LAYOUT ${at}: no dead empty band inside the module (largest ${m.gap} px at ${m.gapAt}; must be < 48)`)
        PL.step(m.nSmall === 0, `LAYOUT ${at}: every text >= 12 px (badges >= 12 px bold) (min ${m.minPx}) ${JSON.stringify(m.small)}`)
        if (m.thumb) PL.step(m.thumb[0] >= (narrowSize ? 56 : 72) && m.thumb[1] >= (narrowSize ? 56 : 72), `LAYOUT ${at}: Media column thumbnails are readable (was: filmstrip) (${m.thumb.join('x')}, need >= ${narrowSize ? 56 : 72})`)
        if (!narrowSize && mod !== 'media') PL.step(m.share >= 55 && (m.voidWH[0] < 400 || m.voidWH[1] < 300), `LAYOUT ${at}: the work surface dominates (${m.share}% of the module, need >= 55) and no void >= 400x300 (${m.voidWH.join('x')})`)
        return m
      }
      // Image: the empty stage first, then with a picture.
      const e = await check('image', 'image-' + ((await PL.layoutMeasure('image')).state || 'empty'))
      if (narrowSize) PL.step(e.stagePct >= 45, `LAYOUT ${S.tag} image: the picture area is a real area, >= 45% of the pane height (${e.stageH} px = ${e.stagePct}%)`)
      else PL.step(e.ctlSide === true, `LAYOUT ${S.tag} image: the controls sit in a side column right of the stage (mockup v3)`)
      await PL.shot(`layout-image-${S.tag}`)
      // The prompt and Generate stay in view without scrolling the controls
      // (measured at rest, before anything is clicked).
      const genAt = () => PL.page.evaluate(s => { const g = document.querySelector(s + '[data-testid="fim-generate"]'), t = document.querySelector(s + 'textarea[aria-label="Prompt"]'), c = document.querySelector(s + '[data-testid="image-workbench-body"]'); const cr = c.getBoundingClientRect(), gr = g.getBoundingClientRect(), tr = t.getBoundingClientRect()
        // R1: Generate is pinned at the foot of the inspector, outside the scrolling body: it must sit inside the controls and the window.
        const ir = document.querySelector(s + '[data-testid="fim-controls"]').getBoundingClientRect()
        return { gen: gr.top >= ir.top - 1 && gr.bottom <= Math.min(ir.bottom, window.innerHeight) + 1 && gr.height >= 32 && (gr.top >= cr.bottom - 1 || gr.bottom <= cr.top + 1), prompt: tr.top >= cr.top - 1 && tr.bottom <= cr.bottom + 1, scrolled: c.scrollTop, box: [Math.round(cr.top), Math.round(cr.bottom)], g: [Math.round(gr.top), Math.round(gr.bottom)], kids: [...t.closest('.fim-prompt').children].map(k => Math.round(k.getBoundingClientRect().height)) } }, IM)
      const gen = await genAt()
      PL.step(gen.gen && gen.prompt && gen.scrolled === 0, `LAYOUT ${S.tag} image: the prompt and Generate are visible without scrolling ${JSON.stringify(gen)}`)
      await PL.page.fill(IM + 'textarea[aria-label="Prompt"]', 'layout check')
      await PL.page.click(IM + '[data-testid="fim-generate"]')
      await PL.page.waitForSelector(IM + '[data-testid="image-result"] img', { timeout: 10000 }).catch(() => {})
      await PL.page.waitForTimeout(400)
      const p = await check('image', 'image-picture')
      if (narrowSize) PL.step(p.stagePct >= 45, `LAYOUT ${S.tag} image with a picture: the picture is >= 45% of the pane height (${p.stageH} px = ${p.stagePct}%)`)
      await PL.shot(`layout-image-picture-${S.tag}`)
      await PL.page.click('[data-seg="shoot"]'); await PL.page.waitForTimeout(400)
      await PL.decideNoProject() // project dialog is suite-level now (was the in-Shoot chooser)
      await PL.page.waitForSelector('[data-slot="shoot"] [data-testid="fsh"]', { timeout: 8000 }).catch(() => {})
      await PL.page.waitForTimeout(300)
      await check('shoot', 'shoot'); await PL.shot(`layout-shoot-${S.tag}`)
      await PL.page.click('[data-seg="music"]'); await PL.page.waitForSelector('[data-slot="shoot"] [data-testid="fmu"]', { timeout: 8000 }).catch(() => {}); await PL.page.waitForTimeout(400)
      await check('music', 'music'); await PL.shot(`layout-music-${S.tag}`)
      await PL.page.click('[data-testid="film-suite-media-tab"]'); await PL.page.waitForSelector('[data-testid="film-suite-media"]', { timeout: 8000 }).catch(() => {}); await PL.page.waitForTimeout(500)
      // E3-A: the library opens as the column was on the page it came from (Audio: Sound only; the fixture has none).
      // Measure the library with content: the empty result offers Show all, which must bring the tiles back.
      const showAll = await PL.page.locator('[data-testid="film-suite-media"] [data-testid="media-show-all"]').count()
      if (showAll) { await PL.page.click('[data-testid="film-suite-media"] [data-testid="media-show-all"]'); await PL.page.waitForTimeout(300) }
      const tilesNow = await PL.page.locator('[data-testid="film-suite-media"] [data-testid="media-grid"] > li').count()
      PL.step(tilesNow > 0, `LAYOUT ${S.tag} media: the library shows tiles (an empty filter result offers Show all: ${showAll}; tiles ${tilesNow})`)
      await check('media', 'media'); await PL.shot(`layout-media-${S.tag}`)
    }
    PL.frame = null
    await PL.page.setViewportSize({ width: 1600, height: 1000 })
    return all
  }
