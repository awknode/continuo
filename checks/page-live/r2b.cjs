'use strict'
// Film Suite page-live section R2B (run alone with --only R2B).
// Moved verbatim out of film-suite-page-live.cjs; harness names resolve through PL.
module.exports = PL => async () => {
    const IM = '[data-slot="image"] '
    for (const S of [{ tag: '1920', w: 1920, h: 1080 }, { tag: '1600', w: 1600, h: 1000 }, { tag: 'split', w: 496, h: 790, split: true }]) {
      PL.frame = S.split ? { w: S.w, h: S.h } : null
      await PL.page.setViewportSize(S.split ? { width: S.w + 960, height: S.h } : { width: S.w, height: S.h })
      await PL.page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
      PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = 'kj'
      await PL.install('full')
      await PL.page.waitForSelector(IM + '[data-testid="fim-model"][data-source="catalog"]', { timeout: 8000 }).catch(() => {})
      await PL.page.waitForTimeout(300)
      const at = 'R2 live ' + S.tag
      if (S.split) await PL.page.click(IM + '[data-testid="fw-sheet-btn-controls"]')
      await PL.page.selectOption(IM + 'select[aria-label="Format"]', '16:9')
      if (S.split) await PL.page.click(IM + '[data-testid="fw-sheet-insp-close"]')
      await PL.page.evaluate(() => { window.__fake.holdAll = true
        const seen = window.__liveSeen = { revs: [], lines: [] }
        new MutationObserver(() => { const img = document.querySelector('[data-slot="image"] [data-testid="fw-live-img"]'); const line = document.querySelector('[data-slot="image"] [data-testid="fw-live-line"]')
          if (img && seen.revs[seen.revs.length - 1] !== img.dataset.rev) seen.revs.push(img.dataset.rev)
          if (line && seen.lines[seen.lines.length - 1] !== line.textContent) seen.lines.push(line.textContent) }).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true }) })
      await PL.page.fill(IM + 'textarea[aria-label="Prompt"]', 'a harbour crane at dusk')
      await PL.page.click(IM + '[data-testid="fim-generate"]')
      await PL.page.waitForFunction(s => { const l = document.querySelector(s + '[data-testid="fw-live-line"]'); return l && /8\/8/.test(l.textContent) }, IM, { timeout: 15000 }).catch(() => {})
      await PL.page.waitForTimeout(300)
      const seen = await PL.page.evaluate(() => window.__liveSeen)
      const served = await PL.page.evaluate(() => Object.values(window.__fake.live.served)[0] || [])
      const revs = seen.revs.map(Number)
      PL.step(revs.length >= 6 && revs.every((r, i) => !i || r > revs[i - 1]) && served.join() === '0,1,2,3,4,5,6,7,8', at + ': the canvas shows the live frames in the order they came (' + revs.length + ' pictures, steps ' + served.join(',') + ')')
      const now = await PL.page.evaluate(s => { const q = x => document.querySelector(s + x); const pic = q('[data-testid="image-result"]').getBoundingClientRect(), cv = q('[data-testid="fim-stage"]').getBoundingClientRect()
        return { line: q('[data-testid="fw-live-line"]').textContent, live: q('[data-testid="image-result"]').dataset.live, ar: Math.round(pic.width / pic.height * 100) / 100, inside: pic.left >= cv.left - 1 && pic.right <= cv.right + 1 && pic.top >= cv.top - 1 && pic.bottom <= cv.bottom + 1, tab: getComputedStyle(q('[data-testid="fw-live-line"]')).fontVariantNumeric } }, IM)
      PL.step(now.live === 'picture' && Math.abs(now.ar - 1.77) < 0.03 && now.inside && /tabular-nums/.test(now.tab), at + ': the live picture is fitted at the take size, numbers are tabular ' + JSON.stringify(now))
      PL.step(now.line === 'Step 8/8 · Decoding…' && !/ETA 0/.test(now.line), at + ': at step 8/8 before the picture is home the overlay says Decoding…, not ETA 0.0 s (' + now.line + ')')
      PL.step(!/×|\d+x\d+/.test(now.line) && !/s\/step/.test(now.line), at + ': the overlay names no preview size and no s/step, only the step, the bar and the ETA (' + now.line + ')')
      PL.step(seen.lines.some(t => /^Step 3\/8 · ETA 17 s$/.test(t)), at + ': mid-run the overlay had step 3/8 with an ETA (' + JSON.stringify(seen.lines.slice(0, 5)) + ')')
      if (S.split) await PL.page.click(IM + '[data-testid="fw-sheet-btn-history"]'); else await PL.page.click(IM + '[data-testid="fw-dock-tab-history"]') // w4-image: Info is the top of History
      await PL.page.waitForTimeout(200)
      const gr = await PL.page.evaluate(s => { const q = x => document.querySelector(s + x); return { sigma: Number((q('[data-testid="fw-g-sigma"]') || {}).dataset ? q('[data-testid="fw-g-sigma"]').dataset.points : 0), delta: Number(q('[data-testid="fw-g-delta"]') ? q('[data-testid="fw-g-delta"]').dataset.points : 0), dash: q('[data-testid="fw-g-sigma"]') ? getComputedStyle(q('[data-testid="fw-g-sigma"]')).strokeDasharray : '', bars: document.querySelectorAll(s + '[data-testid="fw-g-bar"]').length, info: (q('[data-testid="fw-info-live"]') || {}).textContent } }, IM)
      const g2 = await PL.page.evaluate(s => { const q = x => document.querySelector(s + x); const num = (e, k) => (e ? Number(e.getAttribute(k)) : null)
        const sig = q('[data-testid="fw-g-sigma"]'), del = q('[data-testid="fw-g-delta"]'), atL = q('[data-testid="fw-g-at"], .fw-g-at'), ds = q('[data-testid="fw-g-dot-sigma"]'), dd = q('[data-testid="fw-g-dot-delta"]')
        const keys = [...document.querySelectorAll(s + '.fw-g-key')].map(e => { const l = e.querySelector('svg line'); const c = l ? getComputedStyle(l) : null; const kr = e.getBoundingClientRect(), fr = e.closest('figure').getBoundingClientRect(); return { k: e.textContent, dash: c ? c.strokeDasharray : '', color: c ? c.stroke : '', w: l ? Math.round(l.closest('svg').getBoundingClientRect().width) : 0, kw: Math.round(kr.width), inside: kr.right <= fr.right + 0.5, full: e.scrollWidth <= e.clientWidth + 1 } })
        const bars = [...document.querySelectorAll(s + '[data-testid="fw-g-bar"]')].map(e => ({ x: Number(e.getAttribute('x')), w: Number(e.getAttribute('width')), h: Number(e.getAttribute('height')), v: Number(e.dataset.ms) }))
        const pts = sig ? sig.getAttribute('d').split(/[ML]/).filter(Boolean).map(p => p.split(',').map(Number)) : []
        const caps = [...document.querySelectorAll(s + '.fw-graph figcaption .fw-num-t')].map(e => e.textContent)
        return { sStroke: sig ? getComputedStyle(sig).stroke : '', sDash: sig ? getComputedStyle(sig).strokeDasharray : '', dStroke: del ? getComputedStyle(del).stroke : '', dDash: del ? getComputedStyle(del).strokeDasharray : '', keys, bars, base: Boolean(q('[data-testid="fw-g-base"]')),
          tcap: (q('[data-testid="fw-g-times-cap"]') || {}).textContent || caps[1] || '', at: num(atL, 'x1'), sigPts: pts.map(p => p[0]),
          ds: ds ? { x: num(ds, 'x1'), y: num(ds, 'y1'), v: Number(ds.dataset.value) } : null, dd: dd ? { x: num(dd, 'x1'), v: Number(dd.dataset.value) } : null,
          onCurve: ds ? pts.some(p => Math.abs(p[0] - num(ds, 'x1')) < 0.11 && Math.abs(p[1] - num(ds, 'y1')) < 0.11) : false,
          readout: (q('[data-testid="fw-g-readout"]') || {}).textContent || caps[0] || '', info: (q('[data-testid="fw-info-live"]') || {}).textContent || '', overlay: (q('[data-testid="fw-live-line"]') || {}).textContent || '' } }, IM)
      PL.step(gr.sigma === 9 && gr.delta === 8 && /4/.test(gr.dash), at + ': Info shows the sigma (dashed, 9 points) and delta (8 points) graph ' + JSON.stringify({ s: gr.sigma, d: gr.delta, dash: gr.dash }))
      const hs = g2.bars.map(b => b.h), hMax = Math.max(0, ...hs), vMax = Math.max(0, ...g2.bars.map(b => b.v)), lastBar = g2.bars[g2.bars.length - 1]
      PL.step(g2.bars.length === 7 && Math.abs(g2.bars[0].x - 3) < 0.6 && Math.abs(lastBar.x + lastBar.w - 217) < 0.6 && new Set(hs.map(h => h.toFixed(1))).size > 3 && g2.bars.every(b => Math.abs(b.h / hMax - b.v / vMax) < 0.01) && g2.base && g2.tcap === 'last 3.20 s · avg 3.17 s', at + ': step time: one bar per timed step (7), no gutter, heights scale to the slowest step on a baseline, labelled last/avg ' + JSON.stringify({ n: g2.bars.length, x0: g2.bars[0] && g2.bars[0].x, end: lastBar && lastBar.x + lastBar.w, hs: hs.map(h => Math.round(h * 10) / 10), base: g2.base, cap: g2.tcap }))
      const kS = g2.keys.find(k => k.k === 'sigma') || {}, kD = g2.keys.find(k => k.k === 'delta') || {}
      PL.step(kS.dash === g2.sDash && /4/.test(kS.dash) && kS.color === g2.sStroke && kS.w >= 14 && kS.w <= 20 && kD.w >= 14 && kD.w <= 20 && kS.kw <= 80 && kS.inside && kD.inside && kD.dash === 'none' && kD.color === g2.dStroke && g2.dDash === 'none', at + ': the legend swatches are drawn with the same stroke as the lines (sigma dashed 4 3, delta solid accent) ' + JSON.stringify({ kS, kD, s: g2.sStroke, d: g2.dStroke, dDash: g2.dDash }))
      PL.step(g2.at != null && g2.ds && g2.dd && g2.ds.x === g2.at && g2.dd.x === g2.at && g2.onCurve && g2.readout === 'Step 8 · σ ' + g2.ds.v.toFixed(3) + ' · Δ ' + g2.dd.v.toFixed(3) && g2.readout === 'Step 8 · σ 0.125 · Δ 0.063', at + ': the sigma/delta graph marks the current step; its dots sit on the curves at the marker and the readout names those values ' + JSON.stringify({ at: g2.at, sigX: g2.sigPts, ds: g2.ds, dd: g2.dd, onCurve: g2.onCurve, readout: g2.readout }))
      const rd = await PL.page.evaluate(s => { const out = []; for (const e of document.querySelectorAll(s + '[data-testid="fw-g-readout"], ' + s + '[data-testid="fw-g-times-cap"]')) { const r = document.createRange(); r.selectNodeContents(e); const lines = new Set([...r.getClientRects()].map(x => Math.round(x.top))).size; const f = e.closest('figure').getBoundingClientRect(), b = e.getBoundingClientRect(); out.push({ t: e.textContent, lines, inside: b.left >= f.left - 0.5 && b.right <= f.right + 0.5 }) } return out }, IM)
      PL.step(rd.length === 2 && rd.every(x => x.lines === 1 && x.inside), at + ': both graph readouts stay on one line inside their card ' + JSON.stringify(rd))
      const segO = g2.overlay.split(' · '), segI = g2.info.split(' · ')
      PL.step(g2.info === 'Preview 768 × 432 · picture 1360 × 768' && !segO.some(x => segI.includes(x)), at + ': Info names the preview size as the preview beside the picture size and repeats nothing of the overlay ' + JSON.stringify({ overlay: g2.overlay, info: g2.info }))
      await PL.shot('r2-' + S.tag + '-live-preview')
      if (S.split) await PL.page.click(IM + '[data-testid="fw-sheet-insp-close"]'); else await PL.page.click(IM + '[data-testid="fw-dock-tab-controls"]')
      // Polling is cheap: unchanged answers after the last step, and it stops when done.
      const calls0 = await PL.page.evaluate(() => (window.__fake.liveCalls || []).length)
      await PL.page.waitForTimeout(600)
      const calls1 = await PL.page.evaluate(() => window.__fake.liveCalls.slice(-2))
      PL.step(calls1.every(c => c.method === 'GET' && c.since !== null), at + ': the renderer polls with GET and ?since=<rev> ' + JSON.stringify(calls1))
      await PL.page.evaluate(() => { window.__fake.holdAll = false })
      await PL.page.waitForSelector(IM + '[data-testid="image-result"] img:not([data-testid="fw-live-img"])', { timeout: 10000 }).catch(() => {})
      await PL.page.waitForTimeout(800)
      const fin = await PL.page.evaluate(s => ({ live: document.querySelectorAll(s + '[data-testid="fw-live-img"]').length, line: document.querySelectorAll(s + '[data-testid="fw-live-line"]').length, img: Boolean(document.querySelector(s + '[data-testid="image-result"] img')), n: window.__fake.liveCalls.length }), IM)
      await PL.page.waitForTimeout(700)
      const after = await PL.page.evaluate(() => window.__fake.liveCalls.length)
      PL.step(fin.live === 0 && fin.line === 0 && fin.img && after === fin.n, at + ': the final picture replaces the preview and polling stops ' + JSON.stringify({ ...fin, after, calls0 }))
    }
    // Node missing: steps only, one honest line why; a backend without the route: one line, no errors.
    PL.frame = null; await PL.page.setViewportSize({ width: 1600, height: 1000 })
    for (const [mode, rx] of [['node_missing', /Model Preview Override node \(KJNodes\) is not installed/], [null, /not available in this version/]]) { // WP3 T6: no restart note
      await PL.page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image' })
      PL.liveMode = mode; PL.v2Mode = 'v2'; await PL.install('full'); await PL.page.waitForSelector(IM + '[data-testid="fim-model"][data-source="catalog"]', { timeout: 8000 }).catch(() => {}); await PL.page.waitForTimeout(300)
      await PL.page.evaluate(() => { window.__fake.holdAll = true })
      await PL.page.fill(IM + 'textarea[aria-label="Prompt"]', 'a quiet pier')
      await PL.page.click(IM + '[data-testid="fim-generate"]')
      await PL.page.waitForFunction(s => { const w = document.querySelector(s + '[data-testid="fw-live-why"]'); return w && w.textContent }, IM, { timeout: 8000 }).catch(() => {})
      await PL.page.waitForTimeout(mode ? 2600 : 400)
      const r = await PL.page.evaluate(s => ({ why: (document.querySelector(s + '[data-testid="fw-live-why"]') || {}).textContent || '', img: document.querySelectorAll(s + '[data-testid="fw-live-img"]').length, line: (document.querySelector(s + '[data-testid="fw-live-line"]') || {}).textContent || '', calls: (window.__fake.liveCalls || []).length }), IM)
      PL.step(rx.test(r.why) && r.img === 0 && (mode ? /8\/8|\d\/8/.test(r.line) : r.calls === 1), 'R2 live ' + (mode || 'old backend') + ': no picture, one honest line why' + (mode ? ', steps still shown' : ', polled once') + ' ' + JSON.stringify(r))
      if (mode) await PL.shot('r2-1600-live-preview-steps-only')
      await PL.page.evaluate(() => { window.__fake.holdAll = false }); await PL.page.waitForTimeout(2500)
    }
    // w46-eg E-b (IMG-225): a catalog model gives the engine's own frames: the picture shows and no line explains
    // anything; a model that gives none says it once, in one quiet line, while the steps still count.
    for (const mode of ['native', 'none']) {
      await PL.page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image' })
      PL.liveMode = mode; PL.v2Mode = 'v2'; await PL.install('full'); await PL.page.waitForSelector(IM + '[data-testid="fim-model"][data-source="catalog"]', { timeout: 8000 }).catch(() => {})
      await PL.page.evaluate(() => { window.__fake.holdAll = true })
      await PL.page.fill(IM + 'textarea[aria-label="Prompt"]', 'a quiet pier')
      await PL.page.click(IM + '[data-testid="fim-generate"]')
      await PL.page.waitForFunction(([s, mode]) => { const l = document.querySelector(s + '[data-testid="fw-live-line"]'); const done = mode === 'native' ? document.querySelector(s + '[data-testid="fw-live-img"]') : document.querySelector(s + '[data-testid="fw-live-why"]'); return l && /[3-8]\/8/.test(l.textContent) && done }, [IM, mode], { timeout: 8000 }).catch(() => {})
      const r = await PL.page.evaluate(s => ({ whys: [...document.querySelectorAll(s + '[data-testid="fw-live-why"], ' + s + '[data-testid="fw-info"] .fw-faint')].filter(e => e.getClientRects().length).map(e => e.textContent).filter(t => /live picture|KJNodes/i.test(t)), img: document.querySelectorAll(s + '[data-testid="fw-live-img"]').length, line: (document.querySelector(s + '[data-testid="fw-live-line"]') || {}).textContent || '', kj: /KJNodes/.test(document.querySelector(s.trim()).textContent) }), IM)
      if (mode === 'native') PL.step(r.img === 1 && r.whys.length === 0 && !r.kj && /\d\/8/.test(r.line), 'R2 live native: the engine\'s own frames show on the canvas with no line about a missing picture or node ' + JSON.stringify(r))
      else PL.step(r.img === 0 && r.whys.length === 1 && r.whys[0] === 'No live picture for this model. Steps only.' && !r.kj && /\d\/8/.test(r.line), 'R2 live none: no picture, one quiet line "No live picture for this model. Steps only." (said once on screen), steps still counted ' + JSON.stringify(r))
      await PL.shot('r2-1600-live-' + mode)
      await PL.page.evaluate(() => { window.__fake.holdAll = false })
      await PL.page.waitForFunction(s => !document.querySelector(s + '[data-testid="fw-live-line"]'), IM, { timeout: 8000 }).catch(() => {})
    }
    PL.liveMode = null; PL.v2Mode = null
  }
