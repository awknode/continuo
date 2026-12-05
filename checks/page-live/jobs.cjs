'use strict'
// Film Suite page-live section Jobs (lane w1-frame, item 3; run alone with --only Jobs).
// The bar's right end and its popover (board E1v3-r2b "Take 5 · 1:23 / ~2:00 · 2 waiting"): the running job by
// name, elapsed and (measured) estimate; one popover with every running and recent job of every kind the
// backend knows (Image + Video from POST /jobs/list; the Cut's export and the Audio analysis this window runs),
// failures first, Stop where the backend supports it, and one GPU line read from GET /system/gpu.
// Measured at 1600 x 1000 and 496 x 790, dark and light.
const { FRAME_FAKE, frameData, seedScript } = require('../lib/frame-fake.cjs')
const { SIZES, audit, setSize, theme } = require('../lib/frame-measure.cjs')
module.exports = PL => async () => {
  const page = PL.page
  const at = 'Jobs'
  const PROJECT = { project_id: 'prj_' + '7'.repeat(32), name: 'Night Drive', revision: 1 }
  const T = '[data-testid="film-suite-jobs-toggle"]', POP = '[data-testid="film-suite-jobs"]'
  const fix = frameData()
  const ind = () => page.evaluate(t => { const b = document.querySelector(t); return b && { text: b.textContent.replace(/\s+/g, ' ').trim(), running: b.dataset.running, waiting: b.dataset.waiting, failed: b.dataset.failed, title: b.title, lead: (b.querySelector('[data-testid="frame-jobs-lead"]') || {}).textContent || '' } }, T)
  const rows = () => page.evaluate(p => [...document.querySelectorAll(p + ' [data-testid="film-suite-job"]')].map(r => ({ module: r.dataset.module, state: r.dataset.state, kind: (r.querySelector('.fsp-job-module') || {}).textContent, label: (r.querySelector('.fsp-job-label') || {}).textContent, stop: Boolean(r.querySelector('[data-testid="film-suite-job-cancel"]')) })), POP)

  for (const size of SIZES) {
    const W = size.tag
    await setSize(PL, size)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline' })
    PL.shootLive = false
    await PL.install('full', { before: [seedScript({ ...fix, timeline: fix.booth, exportHold: true }), FRAME_FAKE] })
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 91 }) }, PROJECT)
    await page.waitForSelector('[data-slot="timeline"] [data-testid="tl"][data-state="ready"]', { timeout: 8000 }).catch(() => {})
    await page.waitForTimeout(600)

    // 1. The bar names the running job (oldest running first) with its elapsed time; waiting and failed counts.
    const i0 = await ind()
    PL.step(i0 && i0.running === '2' && i0.waiting === '1' && i0.failed === '1' && /2 running · 1 waiting · 1 failed/.test(i0.title),
      `${at} ${W}: the indicator counts 2 running, 1 waiting, 1 failed (tooltip "${i0 && i0.title}")`)
    const wantLead = size.frame ? /^\d+:\d\d$/ : /^Night bus pan · \d+:\d\d$/
    PL.step(i0 && wantLead.test(i0.lead) && (size.frame ? /\+1/.test(i0.text) && /1$/.test(i0.text) && i0.text.indexOf('+1') < i0.text.lastIndexOf('1') - 1 :  /* lane p5c-frm: the failed count comes last (decision 3 order) */ /1 waiting/.test(i0.text) && /1 failed/.test(i0.text)),
      `${at} ${W}: the bar shows the running job ${size.frame ? 'as its elapsed time, +1 waiting and the failed count' : 'by name · elapsed (the oldest running: Night bus pan, started 75 s ago), 1 waiting, 1 failed'} "${i0 && i0.text}"`)

    // 2. Open: every kind, failures first; Stop only where the backend can stop.
    await page.click(T); await page.waitForSelector(POP); await page.waitForTimeout(400)
    // An export of the Cut (Deliver) and an Audio analysis run in this window too.
    // fs-inout (E18): opening a song does not analyse it; the analysis is a job started with Analyse and held here.
    await page.evaluate(() => { window.__fm.analyzeHold = false /* /music/open reads the stored analysis through this fake; holding it would hold the open */; window.__fake = window.__fake || {}; window.__fake.unanalysed = true; window.__fake.analyseHold = true })
    const ov = await page.evaluate(() => { const r = s => document.querySelector(s).getBoundingClientRect(); const mid = r('[data-testid="frame-bar"] .fsb-mid'), right = r('[data-testid="frame-bar"] .fsb-jobs'), left = r('[data-testid="frame-bar"] .fsb-left'), bar = r('[data-testid="frame-bar"]')
      return { gapLeft: Math.round(mid.left - left.right), gapRight: Math.round(right.left - mid.right), inBar: right.right <= bar.right + 0.5 && left.left >= bar.left - 0.5 } })
    PL.step(ov.gapLeft >= 0 && ov.gapRight >= 0 && ov.inBar, `${at} ${W}: with 2 running, 1 waiting and 1 failed the bar's three parts do not overlap (gaps ${ov.gapLeft} / ${ov.gapRight} px) and stay inside it ${JSON.stringify(ov)}`)
    await page.click('[data-testid="frame-page-deliver"]'); await page.waitForTimeout(700)
    await page.click('[data-slot="timeline"] [data-testid="tl-deliver-go"]').catch(e => console.log('note: Deliver go: ' + String(e).slice(0, 160)))
    await page.waitForFunction(() => window.__fm.exports.length > 0, null, { timeout: 4000 }).catch(() => {})
    await page.waitForTimeout(500)
    PL.step(await page.evaluate(() => window.__fm.exports.filter(e => e.url === '/projects/timeline/export').length) === 1, `${at} ${W}: the Deliver page starts one export (the existing sheet's request)`)
    await page.click('[data-testid="frame-page-music"]'); await page.waitForTimeout(400)
    await page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['C:/music/night-drive.wav'] })
    await require('./audio-edit-open-song.cjs')(page, '[data-slot="shoot"] ').catch(() => {})
    await page.waitForTimeout(700)
    await page.evaluate(() => { const b = document.querySelector('[data-slot="shoot"] [data-testid="mpro-analyse"]'); if (b) b.click(); else console.log('note: no Analyse button') }) // the open popover covers the page; a user closes it first
    await page.waitForTimeout(500)
    if (!(await page.locator(POP).count())) await page.click(T)
    await page.waitForTimeout(500)
    const r1 = await rows()
    const kinds = [...new Set(r1.map(r => r.kind))].sort()
    PL.step(JSON.stringify(kinds) === '["Audio","Export","Image","Video"]', `${at} ${W}: one popover lists jobs of every kind the backend runs: Image and Video (the ledger), the Cut's Export and the Audio analysis ${JSON.stringify(kinds)}`)
    PL.step(r1.length >= 10 && r1[0].state === 'failed' && r1.findIndex(r => r.state !== 'failed') > 0 && r1.slice(r1.findIndex(r => r.state !== 'failed')).every(r => r.state !== 'failed'), `${at} ${W}: failures first in the list ${JSON.stringify(r1.map(r => r.state))}`)
    const stops = r1.filter(r => r.stop).map(r => r.module + ':' + r.state).sort()
    PL.step(JSON.stringify(stops) === '["export:running","image:running"]', `${at} ${W}: Stop on the running Image run (E1) and the running export; none on Audio analysis (no stop route), Video takes this window does not hold, or finished rows ${JSON.stringify(stops)}`)
    const i1 = await ind()
    PL.step(i1.running === '4' && /4 running/.test(i1.title), `${at} ${W}: the indicator counts the export and the analysis too (${i1.running} running)`)
    // 3. The GPU line: GET /system/gpu, shown as used / total GB, refreshed while open.
    const gpu = await page.evaluate(p => { const g = document.querySelector(p + ' [data-testid="frame-gpu"]'); return g && { state: g.dataset.state, text: g.innerText.replace(/\s+/g, ' ').trim(), used: (g.querySelector('[data-used]') || { dataset: {} }).dataset.used, total: (g.querySelector('[data-total]') || { dataset: {} }).dataset.total, last: g === document.querySelector(p).lastElementChild } }, POP)
    const calls0 = await page.evaluate(() => window.__fm.gpuCalls)
    await page.waitForTimeout(2300)
    const calls1 = await page.evaluate(() => window.__fm.gpuCalls)
    PL.step(gpu && gpu.state === 'ok' && gpu.text === 'GPU 2.0 / 8.0 GB' && gpu.used === '2048' && gpu.total === '8192' && gpu.last && calls1 > calls0,
      `${at} ${W}: one GPU line at the foot of the popover reads the backend's VRAM (2048 / 8192 MB -> "2.0 / 8.0 GB"), refreshed every 2 s while open (${calls0} -> ${calls1} reads) ${JSON.stringify(gpu)}`)
    // 4. Stop works per kind: the export through /projects/timeline/export/cancel, an Image run through image-producer/cancel.
    await page.hover(POP + ' [data-testid="film-suite-job"][data-module="export"]').catch(() => {})
    await page.click(POP + ' [data-testid="film-suite-job"][data-module="export"] [data-testid="film-suite-job-cancel"]').catch(() => {})
    await page.waitForTimeout(1200)
    await page.hover(POP + ' [data-testid="film-suite-job"][data-module="image"][data-state="running"]').catch(() => {})
    await page.click(POP + ' [data-testid="film-suite-job"][data-module="image"][data-state="running"] [data-testid="film-suite-job-cancel"]').catch(() => {})
    await page.waitForTimeout(600)
    const st = await page.evaluate(() => ({ exp: window.__fm.exports.filter(e => e.url.endsWith('/cancel')).map(e => e.body), img: window.__fm.cancels }))
    const r2 = await rows()
    PL.step(st.exp.length === 1 && st.exp[0].job_id === 'tlexp_' + 'b'.repeat(32) && st.img.length === 1 && st.img[0].image_producer_job_id === 'imgjob_' + 'a'.repeat(32) && st.img[0].owner_scope === 'film_owner:' + PROJECT.project_id && r2.some(r => r.module === 'export' && r.state === 'cancelled'),
      `${at} ${W}: Stop on the export cancels it (export/cancel, the row says cancelled); Stop on the Image run sends image-producer/cancel for that job in the project's scope ${JSON.stringify(st)}`)
    // 5. Measured looks, both themes, with the popover inside the window above the bar.
    for (const mode of ['dark', 'light']) {
      await theme(page, mode); await page.waitForTimeout(150)
      if (!(await page.locator(POP).count())) await page.click(T)
      await page.waitForTimeout(150)
      const geo = await page.evaluate(([p, t]) => { const j = document.querySelector(p).getBoundingClientRect(), b = document.querySelector('[data-testid="frame-bar"]').getBoundingClientRect(), h = document.querySelector('#page').getBoundingClientRect(), tg = document.querySelector(t).getBoundingClientRect()
        return { above: j.bottom <= b.top + 1, inside: j.left >= h.left - 0.5 && j.right <= h.right + 0.5 && j.top >= h.top, right: Math.round(h.right - j.right), w: Math.round(j.width), h: Math.round(j.height), radius: parseFloat(getComputedStyle(document.querySelector(p)).borderTopLeftRadius), toggleRight: Math.round(h.right - tg.right) } }, [POP, T])
      // Nothing draws over the popover: the top element at a grid of points inside it is the popover (measured).
      const occ = await page.evaluate(p => { const j = document.querySelector(p); const r = j.getBoundingClientRect(); const bad = []
        for (let fx = 0.05; fx < 1; fx += 0.15) for (let fy = 0.03; fy < 1; fy += 0.06) { const x = r.left + r.width * fx, y = r.top + r.height * fy; const e = document.elementFromPoint(x, y); if (!e || !j.contains(e)) bad.push([Math.round(x), Math.round(y), e ? String(e.className || e.tagName).slice(0, 24) : null]) }
        return bad.slice(0, 6) }, POP)
      const bgA = await page.evaluate(p => { const c = getComputedStyle(document.querySelector(p)).backgroundColor; const m = /rgba?\(([^)]+)\)|color\(srgb [^/)]+(?:\/ ([\d.]+))?\)/.exec(c); return { c, a: m ? (m[1] ? (m[1].split(/[ ,/]+/).filter(Boolean)[3] === undefined ? 1 : Number(m[1].split(/[ ,/]+/).filter(Boolean)[3])) : (m[2] === undefined ? 1 : Number(m[2]))) : null } }, POP)
      PL.step(bgA.a === 1, `${at} ${W} ${mode}: the popover's own background is opaque (nothing shows through it) ${JSON.stringify(bgA)}`)
      PL.step(occ.length === 0, `${at} ${W} ${mode}: nothing is drawn over the jobs popover (sampled every 15 % x 6 % of it) ${JSON.stringify(occ)}`)
      const m = await audit(page, POP)
      PL.step(geo.above && geo.inside && geo.radius <= 4 && m && m.lowC.length === 0 && m.small.length === 0 && m.lowCtl.length === 0,
        `${at} ${W} ${mode}: the popover opens above the bar inside the plugin (${geo.w} x ${geo.h}, ${geo.right} px from the right, radius ${geo.radius}); text ${JSON.stringify(m && m.sizes)} px, contrast >= 4.5:1 (lowest ${m && m.minC}), controls >= 24 px ${JSON.stringify({ geo, low: m && m.lowC, ctl: m && m.lowCtl })}`)
      await PL.shot(`jobs-popover-${W}-${mode}`)
    }
    await theme(page, 'dark')
    // 6. Esc closes and gives the focus back to the indicator; no GPU reads while closed.
    await page.focus(POP + ' .fsb-x'); await page.keyboard.press('Escape'); await page.waitForTimeout(250)
    const closed = await page.evaluate(([p, t]) => ({ open: Boolean(document.querySelector(p)), focus: document.activeElement === document.querySelector(t) }), [POP, T])
    const c2 = await page.evaluate(() => window.__fm.gpuCalls); await page.waitForTimeout(2500); const c3 = await page.evaluate(() => window.__fm.gpuCalls)
    PL.step(!closed.open && closed.focus && c3 === c2, `${at} ${W}: Esc closes the popover, the focus returns to the indicator, the GPU line stops reading (${c2} -> ${c3}) ${JSON.stringify(closed)}`)
    await page.evaluate(() => { if (window.__fm.analyzeRelease) window.__fm.analyzeRelease(); if (window.__fake) window.__fake.analyseHold = false })
    await page.waitForTimeout(400)
  }
  // 7. No GPU: the line says so (backend available=false), not an error.
  await setSize(PL, SIZES[0])
  await PL.install('full', { before: [seedScript({ ...fix, gpu: { schema: 'studio.gpu-status/1', available: false, gpus: [], source: 'nvidia-smi', cached_seconds: 2 } }), FRAME_FAKE] })
  await page.click(T); await page.waitForSelector(POP); await page.waitForTimeout(500)
  const g0 = await page.evaluate(p => { const g = document.querySelector(p + ' [data-testid="frame-gpu"]'); return g && { state: g.dataset.state, text: g.innerText.replace(/\s+/g, ' ').trim() } }, POP)
  PL.step(g0 && g0.state === 'none' && g0.text === 'GPU Not available', `${at}: without a GPU the line reads "GPU Not available" ${JSON.stringify(g0)}`)
  PL.frame = null
}
