'use strict'
// Film Suite page-live section R2D (run alone with --only R2D).
// Moved verbatim out of film-suite-page-live.cjs; harness names resolve through PL.
module.exports = PL => async () => {
    const IM = '[data-slot="image"] '
    PL.frame = null; await PL.page.setViewportSize({ width: 1600, height: 1000 })
    await PL.page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = 'kj'
    await PL.install('full')
    await PL.page.waitForSelector(IM + '[data-testid="fim-model"][data-source="catalog"]', { timeout: 8000 }).catch(() => {})
    await PL.page.waitForTimeout(300)
    await PL.page.evaluate(() => { window.__fake.holdAll = true; window.__fake.pictureDelay = 700 })
    await PL.page.fill(IM + 'textarea[aria-label="Prompt"]', 'a lighthouse in fog')
    await PL.page.click(IM + '[data-testid="fim-generate"]')
    await PL.page.waitForFunction(s => { const l = document.querySelector(s + '[data-testid="fw-live-line"]'); return l && /8\/8/.test(l.textContent) }, IM, { timeout: 15000 }).catch(() => {})
    await PL.page.waitForTimeout(200)
    await PL.page.evaluate(s => { const out = window.__gap = { samples: [], timer: null }
      out.timer = setInterval(() => { const box = document.querySelector(s + '[data-testid="image-result"]'); const imgs = box ? [...box.querySelectorAll('img')] : []
        const vis = imgs.filter(i => i.complete && i.naturalWidth > 0 && Number(getComputedStyle(i).opacity) > 0.05 && i.getBoundingClientRect().width > 10)
        const stage = document.querySelector(s + '[data-testid="fim-stage"]')
        out.samples.push({ pic: vis.length > 0, kinds: imgs.map(i => i.dataset.testid || 'final').join('+'), empty: /Bringing the picture in/.test(stage ? stage.textContent : '') }) }, 30) }, IM)
    await PL.page.evaluate(() => { window.__fake.holdAll = false })
    await PL.page.waitForFunction(s => { const b = document.querySelector(s + '[data-testid="image-result"]'); return b && [...b.querySelectorAll('img')].some(i => !i.dataset.testid) && !b.querySelector('[data-testid="fw-hold-img"]') }, IM, { timeout: 10000 }).catch(() => {})
    await PL.page.waitForTimeout(300)
    const gap = await PL.page.evaluate(() => { clearInterval(window.__gap.timer); return window.__gap.samples })
    const holes = gap.filter(x => !x.pic).length, empties = gap.filter(x => x.empty).length, kinds = [...new Set(gap.map(x => x.kinds))], fade = gap.filter(x => x.kinds === 'final+fw-hold-img').length
    PL.step(gap.length >= 25 && holes === 0 && empties === 0 && kinds.includes('fw-hold-img') && gap[gap.length - 1].kinds === 'final' && fade <= 7, 'R2d no gap: sampled every 30 ms from the last live step to the final picture, every sample shows a picture (live, held last frame, crossfade, final), never the empty "Bringing the picture in…", crossfade at most ~150 ms ' + JSON.stringify({ n: gap.length, holes, empties, fade, kinds }))
    await PL.page.evaluate(() => { window.__fake.pictureDelay = 0 })
    // Info dock after the take: graphs from the stored steps + a scrubber.
    await PL.page.click(IM + '[data-testid="fw-dock-tab-history"]') // w4-image: Info is the top of History
    await PL.page.waitForSelector(IM + '[data-testid="fw-steps"][data-state="ok"]', { timeout: 6000 }).catch(() => {})
    const head = await PL.page.evaluate(s => { const q = x => document.querySelector(s + x); return { st: (q('[data-testid="fw-steps"]') || {}).dataset ? q('[data-testid="fw-steps"]').dataset.state : null, sigma: q('[data-testid="fw-steps"] [data-testid="fw-g-sigma"]') ? Number(q('[data-testid="fw-steps"] [data-testid="fw-g-sigma"]').dataset.points) : 0, bars: document.querySelectorAll(s + '[data-testid="fw-steps"] [data-testid="fw-g-bar"]').length, label: (q('[data-testid="fw-scrub-label"]') || {}).textContent || '', ov: Boolean(q('[data-testid="fw-step-overlay"]')) } }, IM)
    PL.step(head.st === 'ok' && head.sigma === 9 && head.bars === 7 && !head.label && !head.ov, 'R2d Info after the take: the stored steps draw the sigma/delta and step-time graphs, the scrubber starts at the final picture ' + JSON.stringify(head))
    await PL.page.locator(IM + '[data-testid="fw-scrub"]').focus(); await PL.page.keyboard.press('Home')
    const seq = []
    for (let i = 0; i <= 8; i++) {
      if (i) await PL.page.keyboard.press('ArrowRight')
      await PL.page.waitForFunction(([s, k]) => { const im = document.querySelector(s + '[data-testid="fw-step-img"]'); return im && im.dataset.step === String(k) && im.complete && im.naturalWidth > 0 }, [IM, i], { timeout: 4000 }).catch(() => {})
      seq.push(await PL.page.evaluate(s => { const q = x => document.querySelector(s + x); const im = q('[data-testid="fw-step-img"]'); let rgb = null
        if (im && im.naturalWidth) { const cv = document.createElement('canvas'); cv.width = cv.height = 4; const g = cv.getContext('2d'); g.drawImage(im, 0, 0, 4, 4); rgb = [...g.getImageData(1, 1, 1, 1).data.slice(0, 3)].join(',') }
        const at = q('[data-testid="fw-steps"] [data-testid="fw-g-at"]'), box = q('[data-testid="image-result"]').getBoundingClientRect(), r = im ? im.getBoundingClientRect() : null
        return { step: im ? Number(im.dataset.step) : null, label: (q('[data-testid="fw-step-label"]') || {}).textContent || '', at: at ? Number(at.getAttribute('x1')) : null, readout: (q('[data-testid="fw-steps"] [data-testid="fw-g-readout"]') || {}).textContent || '', rgb, onCanvas: Boolean(r && Math.abs(r.width - box.width) < 2 && Math.abs(r.left - box.left) < 2) } }, IM))
    }
    const sigOf = k => (1 - Math.max(0, k - 1) / 8).toFixed(2)
    PL.step(seq.map(x => x.step).join() === '0,1,2,3,4,5,6,7,8' && seq.every(x => x.onCanvas) && new Set(seq.map(x => x.rgb)).size === 9, 'R2d scrubber: Home then → shows each stored step frame on the canvas in order, each a different picture ' + JSON.stringify(seq.map(x => [x.step, x.rgb])))
    PL.step(seq.every((x, k) => x.label === `Step ${k} / 8 · σ ${sigOf(k)}`), 'R2d scrubber: the canvas label reads "Step k / 8 · σ s" ' + JSON.stringify(seq.map(x => x.label)))
    PL.step(seq[0].at === null && seq.slice(1).every((x, i) => x.at != null && (i === 0 || x.at > seq[i].at)) && seq.slice(1).every((x, i) => x.readout.startsWith(`Step ${i + 1} ·`)), 'R2d scrubber: the graph marker follows the scrubber and the readout names the same step ' + JSON.stringify(seq.map(x => [x.at, x.readout])))
    await PL.page.keyboard.press('ArrowLeft'); await PL.page.keyboard.press('ArrowLeft'); await PL.page.waitForTimeout(300)
    const back2 = await PL.page.evaluate(s => Number((document.querySelector(s + '[data-testid="fw-step-overlay"]') || { dataset: {} }).dataset.step), IM)
    const fit = await PL.page.evaluate(s => { const sec = document.querySelector(s + '[data-testid="fw-steps"]'); const body = document.querySelector(s + '[data-testid="fw-info"]'); if (!sec || !body) return { ok: false }; const b = body.getBoundingClientRect()
      const out = [...sec.querySelectorAll('*')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > b.right + 0.5 || r.left < b.left - 0.5) }).map(e => (e.dataset.testid || e.tagName) + ':' + Math.round(e.getBoundingClientRect().right))
      const clipped = [...sec.querySelectorAll('p, span, figcaption')].filter(e => e.children.length === 0 && e.scrollWidth > e.clientWidth + 1).map(e => e.textContent)
      const fin = sec.querySelector('[data-testid="fw-scrub"]'), fr = fin ? fin.getBoundingClientRect() : null
      return { ok: out.length === 0 && clipped.length === 0 && Boolean(fr && fr.width > 0 && fr.right <= b.right + 0.5), out: out.slice(0, 6), clipped, bodyRight: Math.round(b.right), w: Math.round(b.width), sw: sec.scrollWidth, cw: sec.clientWidth } }, IM)
    PL.step(fit.ok, 'R2d Steps in Info: graphs and label stay inside the dock, no text clipped ' + JSON.stringify(fit))
    await PL.shot('r2d-1600-step-scrubber')
    await PL.page.keyboard.press('Escape'); await PL.page.waitForTimeout(250)
    const esc = await PL.page.evaluate(s => { const q = x => document.querySelector(s + x); const b = q('[data-testid="image-result"]'); return { ov: Boolean(q('[data-testid="fw-step-overlay"]')), fin: b ? [...b.querySelectorAll('img')].filter(i => !i.dataset.testid && i.naturalWidth > 0).length : 0, label: (q('[data-testid="fw-scrub-label"]') || {}).textContent || '', val: (q('[data-testid="fw-scrub"]') || { dataset: {} }).dataset.step } }, IM)
    PL.step(back2 === 6 && !esc.ov && esc.fin === 1 && !esc.label && esc.val === '', 'R2d steps: ← goes back a step, Esc returns to the final picture ' + JSON.stringify({ back2, ...esc }))
    // Like KJNodes: hovering the graph shows that step, leaving it shows the final picture. No slider, no buttons.
    const gbox = await PL.page.locator(IM + '[data-testid="fw-steps"] [data-testid="fw-scrub"] svg[role="img"]').first().boundingBox()
    // E10: every step is reachable where it is drawn, on both graphs, over the whole graph width.
    const ov = () => PL.page.evaluate(s => Number((document.querySelector(s + '[data-testid="fw-step-overlay"]') || { dataset: {} }).dataset.step), IM)
    const sigHit = []
    for (let k = 1; k <= 8; k++) { await PL.page.mouse.move(gbox.x + gbox.width * ((3 + ((k - 1) / 8) * 214) / 220), gbox.y + gbox.height / 2); await PL.page.waitForTimeout(120); sigHit.push(await ov()) }
    const tbars = await PL.page.$$eval(IM + '[data-testid="fw-steps"] [data-testid="fw-g-bar"]', els => els.map(e => { const r = e.getBoundingClientRect(); return { step: Number(e.dataset.step), x: r.left + r.width / 2, y: r.bottom - 2 } }))
    const barHit = []
    for (const b of tbars) { await PL.page.mouse.move(b.x, b.y); await PL.page.waitForTimeout(120); barHit.push(await ov()) }
    PL.step(sigHit.join() === '1,2,3,4,5,6,7,8' && tbars.length === 7 && barHit.join() === tbars.map(b => b.step).join(), 'E10 steps: hovering the sigma graph at step k shows step k, hovering a step-time bar shows that bar\'s step ' + JSON.stringify({ sigHit, barHit, bars: tbars.map(b => b.step) }))
    PL.step(await PL.page.evaluate(s => !document.querySelector(s + '[data-testid="fw-scrub-label"]'), IM), 'E10 steps: no hint line under the graphs (the canvas label names the step)')
    await PL.page.mouse.move(gbox.x + gbox.width * 0.02, gbox.y + gbox.height / 2); await PL.page.waitForTimeout(300)
    const hFirst = await PL.page.evaluate(s => Number((document.querySelector(s + '[data-testid="fw-step-overlay"]') || { dataset: {} }).dataset.step), IM)
    await PL.page.mouse.move(gbox.x + gbox.width * 0.5, gbox.y + gbox.height / 2); await PL.page.waitForTimeout(300)
    const hMid = await PL.page.evaluate(s => Number((document.querySelector(s + '[data-testid="fw-step-overlay"]') || { dataset: {} }).dataset.step), IM)
    await PL.page.mouse.move(gbox.x + gbox.width * 0.99, gbox.y + gbox.height / 2); await PL.page.waitForTimeout(300)
    const hLast = await PL.page.evaluate(s => { const o = document.querySelector(s + '[data-testid="fw-step-overlay"]'); return o ? Number(o.dataset.step) : (document.querySelector(s + '[data-testid="fw-steps"] [data-testid="fw-g-readout"]') || {}).textContent }, IM)
    await PL.page.mouse.move(1, 1); await PL.page.waitForTimeout(250)
    const hOut = await PL.page.evaluate(s => Boolean(document.querySelector(s + '[data-testid="fw-step-overlay"]')), IM)
    const noCtl = await PL.page.evaluate(s => !document.querySelector(s + '[data-testid="fw-steps"] input[type=range], ' + s + '[data-testid="fw-scrub-final"], ' + s + '[data-testid="fw-scrub-prev"]'), IM)
    PL.step(hFirst <= 1 && hMid >= 4 && hMid <= 5 && hLast === 'Final' && sigHit[7] === 8 && !hOut && noCtl, 'R2d steps: hovering the graph shows that step (left = first, middle = middle, the last step where it is drawn, the right end = the final picture, item 15), moving away shows the final picture; no slider or buttons ' + JSON.stringify({ hFirst, hMid, hLast, hOut, noCtl }))
    // An older picture without stored steps says so.
    await PL.page.click(IM + '[data-testid="fim-clear"]').catch(() => {}); await PL.page.waitForTimeout(200)
    await PL.page.click('[data-testid="media-col-item"][data-job-id="imgjob_' + 'e'.repeat(32) + '"] .fmc-tile'); await PL.page.waitForTimeout(600) // w4-image: kept pictures open from the Media column
    await PL.page.click(IM + '[data-testid="fw-dock-tab-history"]'); await PL.page.waitForSelector(IM + '[data-testid="fw-steps-none"]', { timeout: 5000 }).catch(() => {})
    const none = await PL.page.evaluate(s => ({ t: (document.querySelector(s + '[data-testid="fw-steps-none"]') || {}).textContent || '', scrub: Boolean(document.querySelector(s + '[data-testid="fw-scrub"]')) }), IM)
    PL.step(none.t === 'No step history for this picture' && !none.scrub, 'R2d an older picture without stored steps: one line, no scrubber ' + JSON.stringify(none))
    await PL.shot('r2d-1600-no-step-history')
    await PL.page.click(IM + '[data-testid="fim-clear"]').catch(() => {}); await PL.page.click(IM + '[data-testid="fw-dock-tab-controls"]').catch(() => {}); await PL.page.waitForTimeout(200) // w4-image: back to Settings
    // A take of 3 pictures: each picture has its own steps (w4-image: read in the inspector's History tab).
    await PL.page.fill(IM + 'input[aria-label="Batch"]', '3'); await PL.page.waitForTimeout(100)
    await PL.page.click(IM + '[data-testid="fim-generate"]')
    await PL.page.waitForFunction(s => document.querySelectorAll(s + '[data-testid="fw-grid-tile"][data-state="done"]').length === 3, IM, { timeout: 25000 }).catch(() => {})
    await PL.page.waitForTimeout(600)
    await PL.page.click(IM + '[data-testid="fw-dock-tab-history"]').catch(() => {})
    const per = []
    for (const i of [1, 2]) {
      const tile = PL.page.locator(IM + '[data-testid="fw-grid-tile"]').nth(i)
      await tile.click(); await PL.page.waitForTimeout(200)
      await PL.page.waitForSelector(IM + '[data-testid="fw-steps"][data-state="ok"]', { timeout: 5000 }).catch(() => {})
      await PL.page.locator(IM + '[data-testid="fw-scrub"]').focus(); await PL.page.keyboard.press('Home'); await PL.page.keyboard.press('ArrowRight'); await PL.page.keyboard.press('ArrowRight'); await PL.page.keyboard.press('ArrowRight')
      await PL.page.waitForFunction(s => { const im = document.querySelector(s + '[data-testid="fw-step-img"]'); return im && im.dataset.step === '3' && im.naturalWidth > 0 }, IM, { timeout: 4000 }).catch(() => {})
      per.push(await PL.page.evaluate(([s, i]) => { const tile = document.querySelectorAll(s + '[data-testid="fw-grid-tile"]')[i]; const ov = document.querySelector(s + '[data-testid="fw-step-overlay"]'); const im = ov && ov.querySelector('img'); let rgb = null
        if (im && im.naturalWidth) { const cv = document.createElement('canvas'); cv.width = cv.height = 4; const g = cv.getContext('2d'); g.drawImage(im, 0, 0, 4, 4); rgb = [...g.getImageData(1, 1, 1, 1).data.slice(0, 3)].join(',') }
        return { job: tile.dataset.job, steps: (document.querySelector(s + '[data-testid="fw-steps"]') || { dataset: {} }).dataset.job, inTile: Boolean(ov && tile.contains(ov)), ovJob: ov ? ov.dataset.job : null, label: (document.querySelector(s + '[data-testid="fw-step-label"]') || {}).textContent || '', rgb, asked: (window.__fake.stepsCalls || []).some(c => c.job === tile.dataset.job && c.step === '3') } }, [IM, i]))
      if (i === 2) await PL.shot('r2d-1600-take-of-3-steps')
      await PL.page.keyboard.press('Escape'); await PL.page.waitForTimeout(150)
    }
    PL.step(per.length === 2 && per.every(p => p.job && p.steps === p.job && p.ovJob === p.job && p.inTile && p.asked && p.label === 'Step 3 / 8 · σ 0.75') && per[0].job !== per[1].job && per[0].rgb !== per[1].rgb, 'R2d take of 3: each picture has its own steps; the chosen step shows in that picture\u2019s tile ' + JSON.stringify(per))
    // Bench finding (real ComfyUI): a run that failed after live steps kept its last live step on
    // the stage like a finished picture, and the reason was the raw code. Now: no picture, plain reason, Retry.
    await PL.page.click(IM + '[data-testid="fim-clear"]').catch(() => {}); await PL.page.waitForTimeout(200)
    await PL.page.click(IM + '[data-testid="fw-dock-tab-controls"]').catch(() => {})
    await PL.page.fill(IM + 'input[aria-label="Batch"]', '1'); await PL.page.waitForTimeout(100)
    await PL.page.evaluate(() => { window.__fake.holdAll = true })
    await PL.page.click(IM + '[data-testid="fim-generate"]')
    await PL.page.waitForFunction(s => Boolean(document.querySelector(s + '[data-testid="fw-live-img"]')), IM, { timeout: 15000 }).catch(() => {})
    const liveBefore = await PL.page.evaluate(s => Boolean(document.querySelector(s + '[data-testid="fw-live-img"]')), IM)
    await PL.page.evaluate(() => { window.__fake.failRun = 'execution_failed'; window.__fake.holdAll = false })
    await PL.page.waitForFunction(s => Boolean(document.querySelector(s + '[data-testid="fim-stage-status"][data-stage="failed"]')) || Boolean(document.querySelector(s + '[data-testid="fw-hold-img"]')), IM, { timeout: 15000 }).catch(() => {})
    await PL.page.waitForTimeout(800)
    const fl = await PL.page.evaluate(s => { const q = x => document.querySelector(s + x), box = q('[data-testid="image-result"]')
      const imgs = box ? [...box.querySelectorAll('img')].filter(i => getComputedStyle(i).display !== 'none' && i.getBoundingClientRect().width > 10).map(i => i.dataset.testid || 'final') : []
      const st = q('[data-testid="fim-stage-status"]')
      // Design change w36-disabled 1 Image (not a weakened check): an off control is aria-disabled and focusable.
      const dis = ['fim-keep', 'fim-use-in-shoot', 'fim-open-large'].map(id => { const b = q('[data-testid="' + id + '"]'); return b ? ((b.disabled || b.getAttribute('aria-disabled') === 'true') ? 'off' : 'on') : '-' }).join(',')
      return { imgs, stage: st ? st.dataset.stage : null, text: st ? (st.querySelector('span') || st).textContent : null, retry: Boolean(q('[data-testid="fim-stage-retry"]')), dis } }, IM)
    await PL.shot('r2d-1600-failed-after-live')
    await PL.page.evaluate(() => { window.__fake.failRun = '' })
    PL.step(liveBefore && fl.stage === 'failed' && fl.imgs.length === 0 && fl.text === 'Failed — the image engine stopped with an error' && fl.retry && !/on/.test(fl.dis),
      'R2d a run that fails after live steps: the last live step leaves the stage, the reason is in plain words (no raw code), Retry is offered, the picture actions are off ' + JSON.stringify({ liveBefore, ...fl }))
    await PL.page.click(IM + '[data-testid="fim-clear"]').catch(() => {}); await PL.page.waitForTimeout(200)
    PL.liveMode = null; PL.v2Mode = null
  }
