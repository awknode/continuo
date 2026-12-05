'use strict'
// Film Suite page-live section W47Strip (--only W47Strip), lane w47-q4 item 5: the Video page's take strip.
//  a) the running tile says what it is in the same plain word style as a waiting tile ("Waiting · 1"): "Running" plus its
//     clock (the stage line's elapsedClock), not only a tiny ring;
//  b) when the tiles overflow the strip the cut edge carries the house fade (the Image builder strip's data-fade mask,
//     image-workbench-css.js .iwb-strip[data-fade]): right while more lies to the right, left once scrolled, none when
//     everything fits. One take running + five waiting in the shared line (fake /submit answers like video_line_1.py).
//  c) VID-210/211: a waiting tile reads its place of the line's length ("Waiting · 2 of 5", from the poll's line_total);
//     a take whose cancel is not settled (the poll's cancel_pending) reads "Will be cancelled" on its tile and the stage,
//     with no Cancel; measured whole inside the tile at both sizes.
// 1600x1000 and 496x790, dark and light (w47-strip-<size>-<theme>), screenshots looked at by the lane.
const fs = require('fs'), path = require('path')
module.exports = PL => async () => {
  const page = PL.page, at = 'W47Strip', SH = '[data-slot="shoot"] '
  const LIGHT = /const LIGHT = '([^']+)'/.exec(fs.readFileSync(path.join(__dirname, 'shoot-continue.cjs'), 'utf8'))[1]
  const frames = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
  const theme = async light => { await page.evaluate(([on, css]) => { let s = document.getElementById('w47s-light'); if (on && !s) { s = document.createElement('style'); s.id = 'w47s-light'; s.textContent = css; document.head.appendChild(s) } if (!on && s) s.remove() }, [light, LIGHT]); await frames() }
  PL.frame = null
  await page.setViewportSize({ width: 1600, height: 1000 })
  await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false; window.__storage['filmSuite.shoot.dockTab'] = 'shot' })
  PL.shootLive = true
  await PL.install('full', {})
  await PL.decideNoProject()
  await page.waitForSelector(SH + '[data-testid="fsh-prompt-input"]', { timeout: 10000 })
  await page.evaluate(() => { window.__fake.shootJobs = {}; window.__fake.shootSubmits = []; window.__fake.shootCancels = []; window.__fake.shootHold = true })
  await require('./video-pick.cjs')(() => page, SH).pickTarget('minimax-h3-t2v')
  // The line route's answers since VID-210/211 (video_line_1.py _vq_receipt): a waiting take's receipt and poll carry
  // line_total beside position, both counted over the takes that hold a place; a take whose cancel is kept but not
  // settled (window.__w49s.pending) answers cancel_pending with no place and is not counted in the others' line.
  await page.evaluate(() => {
    const base = window.fakeRest, W = window.__w49s = { pending: null }
    const line = () => Object.entries(window.__fake.shootJobs).filter(([id, j]) => j.state === 'waiting' && id !== W.pending).sort((a, b) => a[1].seq - b[1].seq).map(([id]) => id)
    window.fakeRest = async (url, opts = {}) => {
      const r = await base(url, opts)
      // The jobs list answers as jobs_1.py does: the take whose cancel is not settled carries cancel_pending, its sentence
      // and no place; every other waiting take its place on the same line and the line's length. The frame bar and the
      // Media column read this list, so the whole screen reads one line.
      if (url === '/jobs/list' && r && Array.isArray(r.jobs)) {
        const l = line()
        return { ...r, jobs: r.jobs.map(j => {
          if (j.module !== 'shoot' || j.raw_state !== 'waiting') return j
          if (W.pending && j.job_id === W.pending) return { ...j, position: null, cancel_pending: true, reason_text: 'This take is still being started; the cancel is kept: it will be cancelled on the engine once it has started.' }
          const at = l.indexOf(j.job_id) + 1
          return at ? { ...j, position: at, line_total: l.length } : j
        }) }
      }
      const d = r && r.details
      if ((url !== '/poll' && url !== '/submit') || !d || d.status !== 'waiting') return r
      const id = d.id || (opts.body || {}).id
      if (W.pending && id === W.pending) return { ...r, details: { ...d, position: null }, cancel_pending: true, reason_text: 'This take is still being started; the cancel is kept: it will be cancelled on the engine once it has started.' }
      const l = line(), at = l.indexOf(id) + 1
      return at ? { ...r, details: { ...d, position: at, line_total: l.length } } : r
    }
  })
  const gen = async (text, n) => {
    await page.fill(SH + '[data-testid="fsh-prompt-input"]', text)
    await page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, SH, { timeout: 6000 })
    await page.click(SH + '[data-testid="fsh-generate"]')
    await page.waitForFunction(n => window.__fake.shootSubmits.length >= n, n, { timeout: 8000 }).catch(() => {})
  }
  const read = () => page.evaluate(s => {
    const box = document.querySelector(s + '[data-testid="fsh-strip"] [data-testid="fsh-takes"]')
    if (!box) return { missing: true }
    const run = box.querySelector('[data-testid="fsh-take"][data-state="running"]')
    const word = run && run.querySelector('[data-testid="fsh-take-word"]')
    const wait = box.querySelector('[data-testid="fsh-take"][data-state="queued"] .fsh-st-plus')
    const fit = e => { if (!e) return null; const r = e.getBoundingClientRect(), t = e.closest('[data-testid="fsh-take"]').getBoundingClientRect(); return e.scrollWidth <= e.clientWidth + 1 && r.left >= t.left - 0.5 && r.right <= t.right + 0.5 && r.top >= t.top - 0.5 && r.bottom <= t.bottom + 0.5 && r.width > 0 }
    // every waiting tile's words, whole inside its tile (VID-210: the place of the line's length; VID-211: will be cancelled)
    const waits = [...box.querySelectorAll('[data-testid="fsh-take"][data-state="queued"], [data-testid="fsh-take"][data-cancel-pending="true"]')].map(t => { const w = t.querySelector('.fsh-st-plus'); return { id: t.dataset.jobId, label: t.dataset.label, word: w ? w.textContent : null, fits: fit(w), pending: t.dataset.cancelPending || null, prog: Boolean(t.querySelector('[data-testid="fsh-take-progress"]')), w: w ? Math.round(w.getBoundingClientRect().width) : 0, tw: Math.round(t.getBoundingClientRect().width) } })
    const style = e => e && (({ fontSize, color, fontVariantNumeric }) => ({ fontSize, color, fontVariantNumeric }))(getComputedStyle(e))
    const mask = getComputedStyle(box).webkitMaskImage || getComputedStyle(box).maskImage || 'none'
    return { word: word ? word.textContent : null, wordFits: fit(word), waitWord: wait ? wait.textContent : null, waits, sameStyle: JSON.stringify(style(word)) === JSON.stringify(style(wait)),
      label: run && run.getAttribute('aria-label'), overflow: box.scrollWidth > box.clientWidth + 1, scroll: Math.round(box.scrollLeft), fade: box.dataset.fade || 'none', masked: mask !== 'none',
      rect: (r => [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)])(box.getBoundingClientRect()), tiles: box.querySelectorAll('[data-testid="fsh-take"]').length, hscroll: document.documentElement.scrollWidth > innerWidth }
  }, SH)
  await gen('Harbour crane at dusk', 1)
  await page.waitForFunction(s => Boolean(document.querySelector(s + '[data-testid="fsh-take"][data-state="running"]')), SH, { timeout: 10000 }).catch(() => {})
  // the take reads Running once the line's poll says so (until then the engine holds it: "Waiting · clock", spinner)
  await page.waitForFunction(s => { const w = document.querySelector(s + '[data-testid="fsh-take"][data-state="running"] [data-testid="fsh-take-word"]'); return w && /^Running/.test(w.textContent) }, SH, { timeout: 20000 }).catch(() => {})
  // the running tile alone: the strip fits, no fade
  const alone = await read()
  PL.step(!alone.missing && !alone.overflow && alone.fade === 'none' && !alone.masked, `${at} a strip that fits shows no fade ${JSON.stringify(alone)}`)
  const prompts = ['Rain on the tram window', 'Gull over the pier', 'Night bus pulls away', 'Lighthouse beam sweeps', 'Fog on the quay']
  for (let i = 0; i < prompts.length; i += 1) await gen(prompts[i], i + 2)
  await page.waitForFunction(s => document.querySelectorAll(s + '[data-testid="fsh-take"][data-state="queued"]').length === 5, SH, { timeout: 8000 }).catch(() => {})
  // Each receipt counted the line at its own submit; a pushed jobs.changed (as the backend sends on submit) re-reads every
  // waiting take, so each tile then reads the line as it stands.
  await page.evaluate(() => { if (window.__emit) window.__emit('jobs.changed', { job_ids: Object.keys(window.__fake.shootJobs), reason: 'submitted' }) })
  await page.waitForFunction(s => { const l = [...document.querySelectorAll(s + '[data-testid="fsh-take"][data-state="queued"] .fsh-st-plus')].map(e => e.textContent); return l.length === 5 && l.every(x => / of 5$/.test(x)) }, SH, { timeout: 15000 }).catch(() => {})
  const seen = {}
  for (const [w, h] of [[1600, 1000], [496, 790]]) {
    await page.setViewportSize({ width: w, height: h }); await frames()
    for (const light of [false, true]) {
      await theme(light)
      // the strip keeps the running take in view; start from the far left so both edges can be read
      await page.evaluate(s => { const b = document.querySelector(s + '[data-testid="fsh-strip"] [data-testid="fsh-takes"]'); if (b) { b.scrollLeft = 0; b.dispatchEvent(new Event('scroll')) } }, SH); await frames()
      const r = await read()
      const key = `${w}-${light ? 'light' : 'dark'}`
      seen[key] = r
      // Changed by the jobs-surfaces lane (VID-210): the waiting tile reads its place of the line's length, "Waiting · 1 of 5"
      // (was /^Waiting · \d$/, the place alone); the poll answer now carries line_total.
      PL.step(r.tiles === 6 && /^Running · \d+:\d\d$/.test(r.word || '') && r.wordFits && r.sameStyle && /^Waiting · \d of 5$/.test(r.waitWord || '') && /running/.test(r.label || ''),
        `${at} ${key} the running tile says "Running" with its clock in the waiting tile's word style ${JSON.stringify({ word: r.word, fits: r.wordFits, same: r.sameStyle, wait: r.waitWord, label: r.label })}`)
      // VID-210: every waiting tile reads "Waiting · N of 5" (1..5 in submit order), whole inside its tile at this width
      PL.step(r.waits.length === 5 && r.waits.map(x => x.word).join('|') === [1, 2, 3, 4, 5].map(k => `Waiting · ${k} of 5`).join('|') && r.waits.every(x => x.fits),
        `${at} ${key} each waiting tile reads its place of the line's length and fits its tile ${JSON.stringify(r.waits.map(x => [x.label, x.word, x.fits, `${x.w}/${x.tw}px`]))}`)
      PL.step(r.overflow && r.scroll === 0 && r.fade === 'right' && r.masked && !r.hscroll, `${at} ${key} the cut right edge fades (house strip fade) ${JSON.stringify({ overflow: r.overflow, scroll: r.scroll, fade: r.fade, masked: r.masked, hscroll: r.hscroll })}`)
      await PL.shot(`w47-strip-${key}`)
    }
    await theme(false)
  }
  // scrolled to the end: the fade moves to the left edge
  await page.evaluate(s => { const b = document.querySelector(s + '[data-testid="fsh-strip"] [data-testid="fsh-takes"]'); b.scrollLeft = b.scrollWidth; b.dispatchEvent(new Event('scroll')) }, SH); await frames()
  const end = await read()
  PL.step(end.fade === 'left' && end.masked, `${at} scrolled to the end, the fade is on the left edge ${JSON.stringify({ fade: end.fade, scroll: end.scroll })}`)
  await PL.shot('w47-strip-496-dark-end')
  // VID-211: the first waiting take's cancel is kept but not settled (its poll answers cancel_pending): its tile reads
  // "Will be cancelled" (no place, no progress line), the takes behind it move up ("Waiting · 1 of 4" ...), and with it on
  // the stage there is no Cancel (it was already taken). 1600x1000 and 496x790, dark and light.
  const firstWait = await page.evaluate(s => { const t = [...document.querySelectorAll(s + '[data-testid="fsh-take"][data-state="queued"]')].find(e => e.dataset.label === 'Take 2'); return t ? t.dataset.jobId : null }, SH)
  await page.evaluate(id => { window.__w49s.pending = id; if (window.__emit) window.__emit('jobs.changed', { job_ids: Object.keys(window.__fake.shootJobs), reason: 'cancel' }) }, firstWait)
  await page.waitForFunction(([s, id]) => { const t = document.querySelector(`${s}[data-testid="fsh-take"][data-job-id="${id}"]`); const l = [...document.querySelectorAll(s + '[data-testid="fsh-take"][data-state="queued"]:not([data-cancel-pending]) .fsh-st-plus')].map(e => e.textContent)
    return t && t.dataset.cancelPending === 'true' && l.length === 4 && l.every(x => / of 4$/.test(x)) }, [SH, firstWait], { timeout: 20000 }).catch(() => {})
  await page.click(`${SH}[data-testid="fsh-take"][data-job-id="${firstWait}"]`); await frames()
  const pendSeen = {}
  for (const [w, h] of [[1600, 1000], [496, 790]]) {
    await page.setViewportSize({ width: w, height: h }); await frames()
    for (const light of [false, true]) {
      await theme(light)
      // the strip keeps the running take in view; bring the tile that will be cancelled into the strip's view as the artist
      // would scroll to it, so the picture shows it whole
      await page.evaluate(([s, id]) => { const b = document.querySelector(s + '[data-testid="fsh-strip"] [data-testid="fsh-takes"]'), t = b && b.querySelector(`[data-job-id="${id}"]`); if (t) { b.scrollLeft = Math.max(0, t.offsetLeft - b.offsetLeft - 8); b.dispatchEvent(new Event('scroll')) } }, [SH, firstWait]); await frames()
      const r = await read()
      const stage = await page.evaluate(s => ({ line: ((document.querySelector(s + '[data-testid="fsh-stage-line"]') || {}).textContent || ''), cancel: Boolean(document.querySelector(s + '[data-testid="fsh-cancel"]')) }), SH)
      const inView = await page.evaluate(([s, id]) => { const b = document.querySelector(s + '[data-testid="fsh-strip"] [data-testid="fsh-takes"]'), t = b && b.querySelector(`[data-job-id="${id}"]`); if (!t) return false; const x = b.getBoundingClientRect(), y = t.getBoundingClientRect(); return y.left >= x.left - 0.5 && y.right <= x.right + 0.5 }, [SH, firstWait])
      const key = `${w}-${light ? 'light' : 'dark'}`
      pendSeen[key] = { waits: r.waits.map(x => [x.label, x.word, x.fits, x.pending, x.prog, `${x.w}/${x.tw}px`]), stage, hscroll: r.hscroll }
      const pend = r.waits.find(x => x.id === firstWait), rest = r.waits.filter(x => x.id !== firstWait)
      PL.step(pend && pend.word === 'Will be cancelled' && pend.pending === 'true' && pend.fits && !pend.prog && inView && rest.map(x => x.word).join('|') === [1, 2, 3, 4].map(k => `Waiting · ${k} of 4`).join('|') && rest.every(x => x.fits) && !r.hscroll,
        `${at} ${key} the take whose cancel is not settled reads "Will be cancelled" whole in its tile (scrolled into the strip's view: ${inView}); the takes behind it read "Waiting · N of 4" ${JSON.stringify(pendSeen[key].waits)}`)
      PL.step(stage.line === 'Will be cancelled' && !stage.cancel, `${at} ${key} on the stage it reads "Will be cancelled" and has no Cancel ${JSON.stringify(stage)}`)
      // VID-211: every count on this screen leaves the take that will be cancelled out, read against the tiles: the Video
      // header beside the take name counts one running take and the four "Waiting · N of 4" tiles behind it; the bottom
      // bar's waiting count is those four; the Media column (when shown) marks the same take and its footer counts the
      // other tiles of its Running bin.
      const counts = await page.evaluate(s => {
        const bar = document.querySelector('[data-testid="film-suite-jobs-toggle"]'), col = document.querySelector('[data-testid="media-column"]')
        const tiles = col ? [...col.querySelectorAll('[data-testid="media-col-running"]')] : []
        return { header: ((document.querySelector(s + '[data-testid="fsh-live"]') || {}).textContent || ''),
          bar: bar ? { waiting: Number(bar.dataset.waiting), text: ((bar.querySelector('.fsb-jobs-w') || {}).textContent || '') } : null,
          media: col && col.getClientRects().length ? { tiles: tiles.length, pending: tiles.filter(t => t.dataset.cancelPending === 'true').map(t => t.dataset.jobId), footer: ((col.querySelector('[data-testid="media-col-count"]') || {}).textContent || '') } : null }
      }, SH)
      const colRunning = counts.media ? counts.media.tiles - counts.media.pending.length : 0
      PL.step(counts.header === '1 running · 4 waiting', `${at} ${key} the Video header counts no take that will be cancelled ${JSON.stringify(counts)}`)
      PL.step(counts.bar && counts.bar.waiting === 4 && /^(· 4 waiting|\+4)$/.test(counts.bar.text), `${at} ${key} the bottom bar counts the four waiting tiles, not the take that will be cancelled ${JSON.stringify(counts.bar)}`)
      PL.step(!counts.media || (counts.media.pending.length === 1 && counts.media.pending[0] === firstWait && new RegExp(`(^|· )${colRunning} running$`).test(counts.media.footer)),
        `${at} ${key} the Media column marks the same take and its footer counts the other ${colRunning} tiles ${JSON.stringify(counts.media)}`)
      await PL.shot(`w49-strip-will-be-cancelled-${key}`)
    }
    await theme(false)
  }
  await page.evaluate(() => { window.__w49s.pending = null })
  await page.setViewportSize({ width: 1600, height: 1000 }); await frames()
  await page.evaluate(() => { window.__fake.shootHold = false })
}
