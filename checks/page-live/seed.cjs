'use strict'
const { SEL_LOOK, isSelLook } = require('../lib/sel-look.cjs')
// Film Suite page-live section Seed (run alone with --only Seed).
// Moved verbatim out of film-suite-page-live.cjs; harness names resolve through PL.
module.exports = PL => async () => {
    const IM = '[data-slot="image"] '
    PL.frame = null; await PL.page.setViewportSize({ width: 1600, height: 1000 })
    await PL.page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
    await PL.install('full')
    await PL.page.waitForSelector(IM + '[data-testid="fim-model"][data-source="catalog"]', { timeout: 8000 }).catch(() => {})
    await PL.page.waitForTimeout(300)
    const at = 'WP4'
    // Item 7 (lane panel): the seed mode is a menu button beside New seed; the button carries the current mode.
    const mode = () => PL.page.evaluate(s => { const b = document.querySelector(s + '[data-testid="fw-seed-mode"]'); return b ? b.dataset.mode : null }, IM)
    const seedNow = () => PL.page.inputValue(IM + 'input[aria-label="Seed"]')
    // P3S-6 (spec change): after a run the field shows the shown picture's seed; the next run's seed is data-next (and the tooltip).
    const seedNext = () => PL.page.getAttribute(IM + 'input[aria-label="Seed"]', 'data-next')
    const setSeedTo = async n => { await PL.page.fill(IM + 'input[aria-label="Seed"]', String(n)); await PL.page.waitForTimeout(60) }
    const pick = async m => { await PL.page.click(IM + '[data-testid="fw-seed-mode"]'); await PL.page.click('[data-testid="fw-seed-menu"] [data-mode="' + m + '"]'); await PL.page.waitForTimeout(60) }
    const gen = async () => {
      const n = await PL.page.evaluate(() => window.__fake.submits.length)
      await PL.page.click(IM + '[data-testid="fim-generate"]')
      await PL.page.waitForFunction(k => window.__fake.submits.length > k, n, { timeout: 5000 }).catch(() => {})
      await PL.page.waitForFunction(s => { const b = document.querySelector(s + '[data-testid="fim-generate"]'); return b && b.dataset.stop !== 'true' && !(b.disabled || b.getAttribute('aria-disabled') === 'true') }, IM, { timeout: 20000 }).catch(() => {}) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
      return PL.page.evaluate(() => window.__fake.submits[window.__fake.submits.length - 1] || null)
    }
    const runs = async k => { const out = []; for (let i = 0; i < k; i++) { const b = await gen(); out.push(b ? b.seed : null) } return out }
    // P3S-6: the field follows the shown picture, so wait until the last run's picture is the one shown (condition, not time).
    const shownIs = n => PL.page.waitForFunction(([s, v]) => { const i = document.querySelector(s + 'input[aria-label="Seed"]'); return i && i.value === v }, [IM, String(n)], { timeout: 8000 }).catch(() => {})
    await PL.page.fill(IM + 'textarea[aria-label="Prompt"]', 'a seed study')
    await PL.page.click(IM + '[data-testid="fw-seed-mode"]'); await PL.page.waitForTimeout(60)
    const ctl = await PL.page.evaluate(s => { const b = document.querySelector(s + '[data-testid="fw-seed-mode"]'); return { btn: { t: b.title, a: b.getAttribute('aria-label') || '', text: b.textContent.trim(), icon: b.querySelectorAll('svg').length }, items: [...document.querySelectorAll('[data-testid="fw-seed-menu"] [role=menuitemradio]')].map(e => ({ m: e.dataset.mode, t: e.title, text: e.textContent.trim(), icon: e.querySelectorAll('svg').length })) } }, IM)
    PL.step(JSON.stringify(ctl.items.map(c => c.m)) === '["fixed","increment","decrement","random"]' && ctl.items.every(c => c.t && c.text && c.icon >= 1) && ctl.btn.t && ctl.btn.a && !ctl.btn.text && ctl.btn.icon >= 1, at + ': the seed mode menu offers Fixed, Increment, Decrement and Random with icons, names and tooltips; its button is an icon with a label and tooltip ' + JSON.stringify(ctl))
    PL.step(await mode() === 'random', at + ': a fresh project starts in Random (' + await mode() + ')')
    // Design review: the chosen seed mode is filled with the accent colour, the others are not.
    // Item 7: the chosen mode is the one checked item (check mark) and its icon is the button's icon.
    const fill = await PL.page.evaluate(s => { const b = document.querySelector(s + '[data-testid="fw-seed-mode"]'); const use = e => (e.querySelector('svg') || {}).innerHTML || ''
      return { btn: b.dataset.mode, items: [...document.querySelectorAll('[data-testid="fw-seed-menu"] [role=menuitemradio]')].map(e => ({ m: e.dataset.mode, on: e.getAttribute('aria-checked') === 'true', chk: Boolean(e.querySelector('.fw-zoom-chk svg')), same: use(e) === use(b) })) } }, IM)
    await PL.page.keyboard.press('Escape'); await PL.page.waitForTimeout(60)
    PL.step(fill.items.every(f => f.on === f.chk && f.on === (f.m === fill.btn) && f.on === f.same) && fill.items.filter(f => f.on).length === 1, at + ': the chosen seed mode is the one checked item and the button shows its icon ' + JSON.stringify(fill))
    const dice = await PL.page.evaluate(s => { const b = document.querySelector(s + '[data-testid="fw-seed-roll"]'); return { a: b.getAttribute('aria-label'), t: b.title, dots: b.querySelectorAll('svg circle').length } }, IM)
    const before = await seedNow(); await PL.page.click(IM + '[data-testid="fw-seed-roll"]'); await PL.page.waitForTimeout(60)
    // Design review: the dice is labelled and tooltipped "New seed" (was "New random seed").
    PL.step(dice.a === 'New seed' && dice.t === 'New seed' && dice.dots === 5 && await seedNow() !== before, at + ': the dice reads as randomize (five pips) and rolls a new seed ' + JSON.stringify(dice))
    // Random: three runs, three seeds, each one the value the field showed before the run.
    const shownR = await seedNow()
    const rnd = await runs(3)
    PL.step(new Set(rnd).size === 3 && rnd.every(n => Number.isInteger(n) && n >= 0 && n <= 4294967295) && String(rnd[0]) === shownR && String(rnd[2]) !== await seedNext(), at + ': Random: 3 runs carry 3 different 32-bit seeds; the first is the shown seed ' + JSON.stringify({ rnd, shownR }))
    await PL.page.waitForSelector(IM + '[data-testid="image-result"] img', { timeout: 10000 }).catch(() => {})
    // P3S-6 (IMG-058): with seed mode Random the field shows the seed of the shown take, never the next random seed;
    // picking another take in the strip changes it to that take's seed. Red on a5fcdb9b (field = next random seed).
    {
      await PL.page.waitForFunction(s => document.querySelectorAll(s + '[data-testid="fim-tk"]').length >= 3, IM, { timeout: 8000 }).catch(() => {})
      const shown = async () => PL.page.evaluate(s => { const i = document.querySelector(s + 'input[aria-label="Seed"]'); const cur = document.querySelector(s + '[data-testid="fim-tk"][aria-current="true"]'); return { field: i.value, next: i.dataset.next || '', title: i.title, cur: cur ? cur.dataset.job : '', sum: ((document.querySelector(s + '[data-testid="fim-generation"] .fw-sec-sum, ' + s + '[data-testid="fim-generation"] [data-testid="fw-sec-summary"]') || {}).textContent || '') } }, IM)
      const a = await shown()
      const tks = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fim-tk"]')].map(e => e.dataset.job), IM)
      const other = tks.find(j => j && j !== a.cur)
      if (other) { await PL.page.click(IM + '[data-testid="fim-tk"][data-job="' + other + '"]'); await PL.page.waitForFunction(([s, j]) => { const c = document.querySelector(s + '[data-testid="fim-tk"][aria-current="true"]'); return c && c.dataset.job === j }, [IM, other], { timeout: 4000 }).catch(() => {}) }
      const b = await shown()
      const runSeeds = await PL.page.evaluate(([x, y]) => [x, y].map(j => (window.__fake.runs || {})[j] ? window.__fake.runs[j].seed : null), [a.cur, b.cur])
      PL.step(a.cur && b.cur && a.cur !== b.cur && a.field === String(runSeeds[0]) && b.field === String(runSeeds[1]) && a.field !== b.field && a.field !== a.next && rnd.map(String).includes(a.field) && rnd.map(String).includes(b.field), at + ': P3S-6 Random: the Seed field equals the seed of the selected take, and selecting the other take changes it ' + JSON.stringify({ a, b, runSeeds, rnd }))
      if (a.cur && other) { await PL.page.click(IM + '[data-testid="fim-tk"][data-job="' + a.cur + '"]'); await PL.page.waitForFunction(([s, j]) => { const c = document.querySelector(s + '[data-testid="fim-tk"][aria-current="true"]'); return c && c.dataset.job === j }, [IM, a.cur], { timeout: 4000 }).catch(() => {}) }
    }
    await PL.page.click(IM + '[data-testid="fw-dock-tab-history"]').catch(() => {}) /* w4-image: Info is the top of History */; await PL.page.waitForTimeout(150)
    const offered = await PL.page.evaluate(s => ({ restore: document.querySelectorAll(s + '[data-testid="fim-restore"], ' + s + '[data-testid="fim-caption-restore"]').length, cap: (document.querySelector(s + '[data-testid="fim-caption"]') || {}).textContent || '' }), IM)
    PL.step(offered.restore === 0 && !/Settings differ/.test(offered.cap), at + ': a seed moved on by the seed mode does not count as changed settings (no Use these settings) ' + JSON.stringify(offered))
    // UX review L4-01: Vary is about the picture on screen. After a Random run the field already holds the
    // NEXT seed; the sweep must still be built on the seed of the picture (the last run), and send it.
    {
      const pictureSeed = rnd[2], nextSeed = await seedNext()
      await PL.page.click(IM + '[data-view="vary"]').catch(() => {}); await PL.page.waitForTimeout(200)
      await PL.page.selectOption(IM + '[aria-label="Setting to vary"]', 'cfg').catch(() => {}); await PL.page.waitForTimeout(150)
      const frozen = await PL.page.textContent(IM + '[data-testid="vary-frozen"]').catch(() => '')
      PL.step(String(pictureSeed) !== nextSeed && frozen.includes('seed ' + pictureSeed + ' ') && !frozen.includes('seed ' + nextSeed + ' '), at + ': Vary is built on the picture\'s seed, not the next run\'s ' + JSON.stringify({ pictureSeed, nextSeed, frozen: frozen.slice(0, 60) }))
      await PL.page.click(IM + '[data-view="generate"]').catch(() => {}); await PL.page.waitForTimeout(150)
      await PL.page.click(IM + '[data-testid="fw-dock-tab-controls"]').catch(() => {}) // w4-image: back to Settings
    }
    await pick('increment'); await setSeedTo(42)
    const inc = await runs(3); await shownIs(44)
    PL.step(inc.join() === '42,43,44' && await seedNext() === '45' && await seedNow() === '44', at + ': Increment: 42, 43, 44; the next run is 45, the field shows the picture seed 44 (P3S-6) ' + JSON.stringify({ inc, field: await seedNow(), next: await seedNext() }))
    await pick('decrement'); await setSeedTo(10)
    const dec = await runs(3); await shownIs(8)
    PL.step(dec.join() === '10,9,8' && await seedNext() === '7' && await seedNow() === '8', at + ': Decrement: 10, 9, 8; the next run is 7, the field shows the picture seed 8 (P3S-6) ' + JSON.stringify(dec))
    await pick('fixed'); await setSeedTo(7)
    const fix = await runs(3); await shownIs(7)
    PL.step(fix.join() === '7,7,7' && await seedNow() === '7' && await seedNext() === '7', at + ': Fixed: 7, 7, 7 ' + JSON.stringify(fix))
    await pick('increment'); await setSeedTo(100)
    await PL.page.fill(IM + 'input[aria-label="Batch"]', '4'); await PL.page.waitForTimeout(80)
    const b4 = await gen()
    const after4 = await seedNext()
    const b5 = await gen()
    PL.step(b4 && b4.seed === 100 && b4.render_spec.batch_size === 4 && after4 === '104' && b5 && b5.seed === 104, at + ': a batch of 4 uses 100–103 and Increment advances by 4 (next run 104) ' + JSON.stringify({ a: b4 && b4.seed, n: after4, b: b5 && b5.seed }))
    await PL.page.fill(IM + 'input[aria-label="Batch"]', '1'); await PL.page.waitForTimeout(80)
    // The mode and the next seed survive a reload, per project scope.
    await pick('decrement'); await setSeedTo(321)
    await PL.install('full'); await PL.page.waitForSelector(IM + '[data-testid="fim-model"][data-source="catalog"]', { timeout: 8000 }).catch(() => {}); await PL.page.waitForTimeout(300)
    const saved = await PL.page.evaluate(() => { const all = window.__storage['filmSuite.image.seed'] || {}; const k = Object.keys(all); return k.length === 1 ? { scope: k[0], ...all[k[0]] } : { keys: k } })
    PL.step(await mode() === 'decrement' && await seedNow() === '321' && saved && saved.mode === 'decrement' && saved.seed === 321, at + ': seed mode and seed survive a reload ' + JSON.stringify(saved))
    // ---- size ----
    await PL.page.fill(IM + 'textarea[aria-label="Prompt"]', 'a size study')
    const size = () => PL.page.evaluate(s => { const r = document.querySelector(s + '[data-testid="fw-size-readout"]'); const f = document.querySelector(s + 'select[aria-label="Format"]'); return { w: r.querySelector('input[aria-label="Width"]').value, h: r.querySelector('input[aria-label="Height"]').value, fmt: f.value, label: f.selectedOptions[0] ? f.selectedOptions[0].textContent : '' } }, IM)
    await PL.page.selectOption(IM + 'select[aria-label="Format"]', '1:1'); await PL.page.waitForTimeout(80)
    const s0 = await size()
    PL.step(s0.w === '1024' && s0.h === '1024' && s0.fmt === '1:1' && await PL.page.locator(IM + '[data-testid="fw-size-readout"] input:disabled').count() === 0, at + ': W and H are visible and editable with a preset format ' + JSON.stringify(s0))
    await PL.page.fill(IM + '[data-testid="fw-size-readout"] input[aria-label="Width"]', '1344'); await PL.page.waitForTimeout(60)
    await PL.page.fill(IM + '[data-testid="fw-size-readout"] input[aria-label="Height"]', '768'); await PL.page.waitForTimeout(60)
    await PL.page.click(IM + 'textarea[aria-label="Prompt"]'); await PL.page.waitForTimeout(60)
    const s1 = await size()
    const sub = await gen()
    PL.step(s1.w === '1344' && s1.h === '768' && s1.fmt === 'custom' && s1.label === 'Custom' && sub && sub.width === 1344 && sub.height === 768 && sub.render_spec.width === 1344 && sub.render_spec.height === 768, at + ': typing 1344 × 768 without touching Format works, Format reads Custom, the run uses it ' + JSON.stringify({ s1, w: sub && sub.width, h: sub && sub.height }))
    await PL.page.click(IM + '[data-testid="fw-size-swap"]'); await PL.page.waitForTimeout(60)
    const s2 = await size()
    PL.step(s2.w === '768' && s2.h === '1344' && s2.fmt === 'custom', at + ': swap turns 1344 × 768 into 768 × 1344 ' + JSON.stringify(s2))
    await PL.page.selectOption(IM + 'select[aria-label="Format"]', '16:9'); await PL.page.waitForTimeout(60)
    const s3 = await size()
    await PL.page.click(IM + '[data-testid="fw-size-swap"]'); await PL.page.waitForTimeout(60)
    const s4 = await size()
    PL.step(s3.w === '1360' && s3.h === '768' && s3.fmt === '16:9' && s4.w === '768' && s4.h === '1360' && s4.fmt === '9:16', at + ': picking 16:9 fills 1360 × 768; swap gives 768 × 1360 and Format follows to 9:16 ' + JSON.stringify({ s3, s4 }))
    await PL.page.selectOption(IM + 'select[aria-label="Format"]', '1:1'); await PL.page.waitForTimeout(60)
    await PL.page.click(IM + '[data-testid="fw-aspect-lock"]'); await PL.page.waitForTimeout(60)
    await PL.page.fill(IM + '[data-testid="fw-size-readout"] input[aria-label="Width"]', '1280'); await PL.page.waitForTimeout(60)
    await PL.page.click(IM + 'textarea[aria-label="Prompt"]'); await PL.page.waitForTimeout(60)
    const s5 = await size()
    const lk = await PL.page.getAttribute(IM + '[data-testid="fw-aspect-lock"]', 'aria-pressed')
    PL.step(lk === 'true' && s5.w === '1280' && s5.h === '1280' && s5.fmt === 'custom', at + ': with the aspect lock on, width 1280 sets height 1280 ' + JSON.stringify({ lk, s5 }))
    await PL.page.click(IM + '[data-testid="fw-aspect-lock"]'); await PL.page.selectOption(IM + 'select[aria-label="Format"]', '1:1'); await PL.page.waitForTimeout(60)
    // Design review: swap and the aspect lock sit between W and H, both one tool look; Format spans
    // the row like Sampler; W/H show a faint letter; Steps, CFG, W/H, Batch end on one right edge.
    // w10-image item 6 (board order): Sampler/Steps/CFG live in Sampling, which starts collapsed; open it to measure the shared edges.
    if (await PL.page.locator(IM + '[data-blk="sampling"].is-collapsed').count()) { await PL.page.click(IM + '[data-blk="sampling"] .fw-sec-h'); await PL.page.waitForSelector(IM + '[data-blk="sampling"] select[aria-label="Sampler"]', { timeout: 4000 }) }
    const lay = await PL.page.evaluate(s => { const q = x => document.querySelector(s + x); const r = e => e.getBoundingClientRect()
      const ro = q('[data-testid="fw-size-readout"]'); const kids = [...ro.querySelector('.fw-wh').children]
      const order = kids.map(e => e.dataset.testid || (e.querySelector('input') || {}).getAttribute?.('aria-label') || e.className)
      const sw = q('[data-testid="fw-size-swap"]'), lk = q('[data-testid="fw-aspect-lock"]')
      const cs = e => { const c = getComputedStyle(e); return [c.width, c.height, c.borderTopWidth, c.borderRadius].join() }
      const fmt = r(q('select[aria-label="Format"]')), smp = r(q('select[aria-label="Sampler"]'))
      const pre = [...ro.querySelectorAll('.fw-num-pre')].map(e => e.textContent)
      // Item 8 (lane panel): Steps | CFG and MP | Batch are two columns: CFG, Batch, the lock and Sampler end on one edge, Steps and MP on another.
      const right = ['CFG', 'Batch'].map(l => Math.round(r(q('input[aria-label="' + l + '"]').closest('.fw-num')).right)).concat([Math.round(r(lk).right), Math.round(smp.right)])
      const left = ['Steps', 'Megapixels'].map(l => Math.round(r(q('input[aria-label="' + l + '"]').closest('.fw-num')).right))
      return { order, same: cs(sw) === cs(lk), fmt: [Math.round(fmt.left), Math.round(fmt.right)], smp: [Math.round(smp.left), Math.round(smp.right)], pre, right, left, tools: !!q('.fw-size-tools') } }, IM)
    // Item 9 (lane panel): Keep aspect ends the row; Swap alone sits between W and H.
    PL.step(lay.order.join() === 'Width,fw-size-swap,Height,fw-aspect-lock' && lay.same && !lay.tools, at + ': swap sits between W and H, the aspect lock ends the row, both alike ' + JSON.stringify(lay))
    PL.step(lay.fmt.join() === lay.smp.join() && lay.pre.join() === 'W,H' && new Set(lay.right).size === 1 && new Set(lay.left).size === 1, at + ': Format is as wide as Sampler; W and H prefixes; CFG, Batch, the lock and Sampler share one right edge, Steps and MP another ' + JSON.stringify(lay))
    await PL.page.click(IM + '[data-testid="fw-aspect-lock"]'); await PL.page.mouse.move(0, 0); await PL.page.waitForTimeout(300)  // off hover, past the .12s colour fade
    // w12-fix (M-40, section 9 rule A): on = the selection look (--fw-sel-bg + --fw-sel-shadow, text primary, no border, no accent by sentinel); off = the size tool's resting well (not the selection fill), no shadow, text secondary, no accent; the two differ in fill, shadow and text.
    await PL.page.evaluate(SEL_LOOK)
    const lockOn = await PL.page.evaluate(s => { const b = document.querySelector(s + '[data-testid="fw-aspect-lock"]'); return { p: b.getAttribute('aria-pressed'), look: window.__selLook(b), t: b.title } }, IM)
    await PL.page.click(IM + '[data-testid="fw-aspect-lock"]'); await PL.page.mouse.move(0, 0); await PL.page.waitForTimeout(300)
    const lockOff = await PL.page.evaluate(s => { const b = document.querySelector(s + '[data-testid="fw-aspect-lock"]'); return { p: b.getAttribute('aria-pressed'), look: window.__selLook(b), t: b.title } }, IM)
    PL.step(lockOn.p === 'true' && isSelLook(lockOn.look) && lockOff.p === 'false' && lockOff.look.shadow === 'none' && lockOff.look.color === lockOff.look.want.secondary && lockOff.look.bg !== lockOff.look.want.bg && lockOff.look.armed && lockOff.look.accent === 0 && lockOn.look.bg !== lockOff.look.bg && lockOn.look.shadow !== lockOff.look.shadow && lockOn.look.color !== lockOff.look.color, at + ': the aspect lock shows on (selection look, no accent; M-40) and off clearly ' + JSON.stringify({ lockOn, lockOff }))
    await PL.page.selectOption(IM + 'select[aria-label="Format"]', '1:1'); await PL.page.waitForTimeout(60)
    const bt = await PL.page.locator(IM + 'input[aria-label="Batch"]').count()
    PL.step(bt === 1, at + ': Batch is shown when the backend takes render spec v2 (' + bt + ')')
    // Fit: every control of the Seed, Format and Size rows stays inside the inspector at 1600, 1920 and 900.
    for (const [W, H] of [[1600, 1000], [1920, 1080], [900, 900]]) {
      await PL.page.setViewportSize({ width: W, height: H }); await PL.page.waitForTimeout(250)
      // w10-image item 6: the seed and size rows moved from Sampling into Generation (fim-generation); all 8 controls must be found there.
      const fit = await PL.page.evaluate(s => { const sec = document.querySelector(s + '[data-testid="fim-generation"]'); const sr = sec.getBoundingClientRect(); const out = []; let n = 0
        for (const e of sec.querySelectorAll('[data-testid="fw-seed-mode"], [data-testid="fw-seed-roll"], [data-testid="fw-size-swap"], [data-testid="fw-aspect-lock"], [data-testid="fw-size-readout"] input, input[aria-label="Seed"], select[aria-label="Format"]')) { n += 1; const r = e.getBoundingClientRect(); if (r.left < sr.left - 0.5 || r.right > sr.right + 0.5 || r.width < 20) out.push((e.dataset.mode || e.getAttribute('aria-label') || e.dataset.testid) + ':' + Math.round(r.left) + '-' + Math.round(r.right) + '/' + Math.round(sr.right)) }
        const fs = [...sec.querySelectorAll('input, select')].map(e => parseFloat(getComputedStyle(e).fontSize)).filter(n => n < __typeFloor)
        // Design review: W/H with their prefix still show all four digits (no clipped value).
        const clip = [...sec.querySelectorAll('[data-testid="fw-size-readout"] input, input[aria-label="Seed"]')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.getAttribute('aria-label') + ':' + e.scrollWidth + '>' + e.clientWidth)
        out.push(...clip)
        return { out, small: fs.length, n } }, IM)
      PL.step(fit.n === 8 && fit.out.length === 0 && fit.small === 0, at + ' ' + W + ': seed and size controls fit the inspector, text >= 12 px ' + JSON.stringify(fit))
      if (PL.SHOTS) { PL.fs.mkdirSync(PL.SHOTS, { recursive: true }); await PL.page.locator(IM + '[data-testid="fim-generation"]').screenshot({ path: PL.path.join(PL.SHOTS, 'wp4-generation-' + W + '.png') }).catch(() => {}) }
    }
    await PL.page.setViewportSize({ width: 1600, height: 1000 })
  }
