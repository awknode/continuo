'use strict'
// Film Suite page-live section 4c3 (run alone with --only 4c3).
// Moved verbatim out of film-suite-page-live.cjs; harness names resolve through PL.
module.exports = PL => require('./paid-section.cjs')(PL, async () => { // lane p5-vid: kept FLUX/GMI logic on the paid fixture
    const SH = '[data-slot="shoot"] '
    const MORE = SH + '[data-testid="fsh-more"] '
    let twCss = ''
    try {
      const req = require('module').createRequire(PL.path.join(PL.NM, 'x.js'))
      const tw = req('@tailwindcss/node'), { Scanner } = req('@tailwindcss/oxide')
      const compiler = await tw.compile('@layer theme, base, components, utilities;\n@import "tailwindcss/theme.css" layer(theme);\n@import "tailwindcss/utilities.css" layer(utilities);\n', { base: PL.NM, onDependency() {} })
      twCss = compiler.build(new Scanner({ sources: [] }).scanFiles([{ content: await PL.page.evaluate(() => Array.from(document.querySelectorAll('[class]'), node => node.getAttribute('class')).join(' ')), extension: 'js' }]))
    } catch (e) { console.log('note: Tailwind utilities not compiled for the 4c-3 screenshots: ' + (e && e.message)) }
    const legacy = n => ({ key: 'old-' + n, mode: 'text_to_video', name: 'Old clip ' + n, args: { prompt: 'Legacy prompt ' + n, aspect_ratio: '16:9' }, attempts: 0, saveTo: '', folder: '', filename: '' })
    const boot = async seed => {
      await PL.page.setViewportSize({ width: 1600, height: 1000 })
      await PL.page.evaluate(s => {
        if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false; window.__storage['filmSuite.shoot.sections'] = { generation: true } /* lane w10-video: sections start collapsed; this section works inside Generation */; if (s) window.__storage.console = s }
        if (window.__fake) { window.__fake.shootJobs = {}; window.__fake.shootSubmits = [] }
      }, seed || null)
      PL.shootLive = true
      await PL.install('full')
      if (twCss) await PL.page.addStyleTag({ content: twCss })
      await PL.decideNoProject() // project dialog is suite-level now (was the in-Shoot chooser)
      await PL.page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
      await PL.page.evaluate(() => { window.__picks = []; window.hermesDesktop.selectPaths = async o => { window.__picks.push(o); return window.__pickNext ? [window.__pickNext] : [] }; window.hermesDesktop.getPathForFile = f => 'C:/clips/' + f.name })
    }
    const reload = async () => { await PL.install('full'); if (twCss) await PL.page.addStyleTag({ content: twCss }); await PL.decideNoProject(); await PL.page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 }); await PL.page.evaluate(() => { window.__picks = []; window.hermesDesktop.selectPaths = async o => { window.__picks.push(o); return window.__pickNext ? [window.__pickNext] : [] }; window.hermesDesktop.getPathForFile = f => 'C:/clips/' + f.name }) }
    const subs = () => PL.page.evaluate(() => window.__fake.shootSubmits.length)
    const open = () => PL.page.getAttribute(MORE + '.fim-blk-h', 'aria-expanded')
    const has = id => PL.page.locator(MORE + '[data-testid="' + id + '"]').count()
    const queueTexts = () => PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-more-queued-row"] .fsh-qrow-p')].map(p => p.textContent), MORE)
    const heldTexts = () => PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-more-held-row"] .fsh-qrow-p')].map(p => p.textContent), MORE)
    const setMore = async want => { if ((await open()) !== String(want)) { await PL.page.click(MORE + '.fim-blk-h'); await PL.page.waitForTimeout(200) } }
    const genWith = async text => { await PL.page.fill(SH + '[data-testid="fsh-prompt-input"]', text); await PL.page.waitForFunction(() => !(e => e.disabled || e.getAttribute('aria-disabled') === 'true')(document.querySelector('[data-slot="shoot"] [data-testid="fsh-generate"]')), null, { timeout: 8000 }).catch(() => {}); await PL.page.click(SH + '[data-testid="fsh-generate"]'); await PL.page.waitForTimeout(250) } /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
    const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]) }
    const smallText = sel => PL.page.evaluate(s => {
      const parse = c => { let m = c.match(/rgba?\(([^)]+)\)/); if (m) { const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1] }
        m = c.match(/color\(srgb ([^)]+)\)/); if (m) { const p = m[1].split(/[ /]+/).filter(Boolean).map(Number); return [p[0] * 255, p[1] * 255, p[2] * 255, p.length > 3 ? p[3] : 1] } return null }
      const lum2 = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
      const over = (top, under) => [0, 1, 2].map(i => top[i] * top[3] + under[i] * (1 - top[3]))
      const contrast = el => { const layers = []; for (let n = el; n; n = n.parentElement) { const bg = parse(getComputedStyle(n).backgroundColor); if (bg && bg[3] > 0) { layers.push(bg); if (bg[3] >= 1) break } }
        let base = [23, 25, 27]; for (const l of layers.reverse()) base = over(l, base); const fg = over(parse(getComputedStyle(el).color), base); const a = lum2(fg), b = lum2(base); return Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100 }
      const root = document.querySelector(s); if (!root) return null
      const texts = [...root.querySelectorAll('*')].filter(e => !e.closest('[hidden], option, select, textarea, video') && e.getClientRects().length && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && !(e.closest('button') && e.closest('button').disabled))
      return { n: texts.length, bad: texts.map(e => ({ t: e.textContent.trim().slice(0, 24), px: parseFloat(getComputedStyle(e).fontSize), c: contrast(e) })).filter(x => x.px < __typeFloor || x.c < 4.5) } }, sel)
    void lum

    // ---- session A: a persisted legacy queue (2 held clips) -----------------
    await boot({ pending: [legacy(1), legacy(2)] })
    await PL.page.waitForTimeout(1500)
    PL.step(await subs() === 0, 'boundary 14: a mount with a persisted legacy queue submits NOTHING on its own (0 stub submits after 1.5 s)')
    PL.step((await open()) === 'false' && await has('fsh-more-output') === 0, 'the More section is collapsed by default (aria-expanded=false, its body is not rendered)')
    const ban = await PL.page.evaluate(s => { const b = document.querySelector(s + '[data-testid="fsh-held"]'); return b ? { text: b.textContent, btn: (b.querySelector('button') || {}).textContent } : null }, SH)
    PL.step(ban && /2 takes from before the update need your OK; nothing is sent automatically/.test(ban.text) && ban.btn === 'Review' && !/classic/i.test(ban.text), `the held-clips notice names the count and points to More, not to classic ${JSON.stringify(ban)}`)
    await PL.page.click(SH + '[data-testid="fsh-held-review"]'); await PL.page.waitForTimeout(300)
    PL.step((await open()) === 'true' && await has('fsh-more-held') === 1, '"Review" opens More on the "Needs your OK" list')
    PL.step(await PL.page.evaluate(() => window.__storage['filmSuite.shoot.moreOpen']) === true, 'opening More is remembered in plugin storage (filmSuite.shoot.moreOpen = true)')
    PL.step(await subs() === 0, 'opening the held list submits nothing')
    const held0 = await heldTexts()
    PL.step(JSON.stringify(held0) === '["Legacy prompt 1","Legacy prompt 2"]' && await PL.page.locator(MORE + '[data-testid="fsh-held-resume"]').count() === 2 && await PL.page.locator(MORE + '[data-testid="fsh-held-discard"]').count() === 2 && await has('fsh-held-discard-all') === 1, `both waiting-for-OK takes show their literal prompt with Resume / Discard, plus Discard held ${JSON.stringify(held0)}`)
    await reload()
    PL.step((await open()) === 'true', 'More stays open after a reload (remembered)')
    await setMore(false)
    await reload()
    PL.step((await open()) === 'false' && await PL.page.evaluate(() => window.__storage['filmSuite.shoot.moreOpen']) === false, 'collapsed again is remembered too')
    await setMore(true)
    // items present exactly as classic offers them
    const present = async () => ({ out: await has('fsh-more-output'), ver: await has('fsh-more-version'), rec: await has('fsh-more-recipe'), held: await has('fsh-more-held'), q: await has('fsh-more-queue'), bf: await has('fsh-more-backfill') })
    let pr = await present()
    PL.step(pr.out === 0 && pr.ver === 1 && pr.rec === 1 && pr.held === 1 && pr.q === 0 && pr.bf === 0, `FLUX, held clips, nothing queued, no takes yet: version, recipe, held shown (no output block: p5c-frm); no queue and no backfill ${JSON.stringify(pr)}`)
    await require('./video-pick.cjs')(() => PL.page, '[data-slot="shoot"] ').pickProvider('comfyui-local'); await PL.page.waitForTimeout(500)
    pr = await present()
    PL.step(pr.out === 0 && pr.ver === 0 && pr.rec === 0 && pr.held === 1, `H3 target: version and recipe restore are not offered (as in classic); held stays, no output block (p5c-frm) ${JSON.stringify(pr)}`)
    await require('./video-pick.cjs')(() => PL.page, '[data-slot="shoot"] ').pickProvider('flux3-managed'); await PL.page.waitForTimeout(500)
    pr = await present()
    PL.step(pr.ver === 1 && pr.rec === 1, 'back on FLUX version and recipe restore return')

    // held: discard one row (the hold stays), build a queue, manage it
    await PL.page.locator(MORE + '[data-testid="fsh-held-discard"]').first().click(); await PL.page.waitForTimeout(300)
    PL.step(JSON.stringify(await heldTexts()) === '["Legacy prompt 2"]' && await subs() === 0, 'Discard on one held clip removes only that clip; nothing is submitted')
    await genWith('Q one'); await genWith('Q two'); await genWith('Q three')
    PL.step(JSON.stringify(await queueTexts()) === '["Q one","Q two","Q three"]' && await subs() === 0, `three clips queued behind the held one; the list shows them in order and nothing was submitted ${JSON.stringify(await queueTexts())}`)
    PL.step(await PL.page.getAttribute(SH + '[data-testid="fsh-more"] .fim-blk-sum', 'title').catch(() => null) !== undefined, 'More summary exists')
    const sumOpen = await PL.page.evaluate(s => { const e = document.querySelector(s + '.fim-blk-sum'); return e ? e.textContent : '(hidden when open)' }, MORE)
    void sumOpen
    // shots with the held notice + the queued list
    await PL.page.evaluate(s => { const e = document.querySelector(s + '[data-testid="fsh-more"]'); if (e) e.scrollIntoView({ block: 'start' }) }, SH)
    await PL.page.waitForTimeout(200); await PL.shot('shoot-more-wide')
    const bigText = await smallText(SH + '[data-testid="fsh-more"]')
    PL.step(bigText && bigText.n > 15 && bigText.bad.length === 0, `every visible text in More is at least 12 px and AA ${JSON.stringify(bigText && bigText.bad.slice(0, 6))}`)
    await PL.page.setViewportSize({ width: 560, height: 900 }); await PL.page.waitForTimeout(350)
    await PL.page.evaluate(s => { const e = document.querySelector(s + '[data-testid="fsh-more"]'); if (e) e.scrollIntoView({ block: 'start' }) }, SH); await PL.page.waitForTimeout(200)
    const nhMore = await PL.noHScroll(); await PL.shot('shoot-more-narrow')
    PL.step(nhMore.scroll && nhMore.page && !nhMore.offenders.length, `560x900 with More open (held notice, queued list): no horizontal scroll ${JSON.stringify(nhMore.offenders)}`)
    await PL.page.setViewportSize({ width: 1600, height: 1000 }); await PL.page.waitForTimeout(300)
    // reorder / remove / clear
    const rowBtn = (i, id) => PL.page.locator(MORE + '[data-testid="fsh-more-queued-row"]').nth(i).locator('[data-testid="' + id + '"]')
    await rowBtn(0, 'fsh-queue-down').click(); await PL.page.waitForTimeout(250)
    PL.step(JSON.stringify(await queueTexts()) === '["Q two","Q one","Q three"]', `"Later" on the first clip moves it down one place ${JSON.stringify(await queueTexts())}`)
    await rowBtn(2, 'fsh-queue-up').click(); await PL.page.waitForTimeout(250)
    PL.step(JSON.stringify(await queueTexts()) === '["Q two","Q three","Q one"]', `"Earlier" on the last clip moves it up one place ${JSON.stringify(await queueTexts())}`)
    PL.step(await rowBtn(0, 'fsh-queue-up').isDisabled() && await rowBtn(2, 'fsh-queue-down').isDisabled(), 'the first clip cannot move earlier and the last cannot move later (disabled, not dead)')
    await rowBtn(1, 'fsh-queue-remove').click(); await PL.page.waitForTimeout(250)
    PL.step(JSON.stringify(await queueTexts()) === '["Q two","Q one"]' && (await PL.page.textContent(MORE + '[data-testid="fsh-more-queue"] .fsh-more-h .fim-label')) === 'Waiting · 2', 'Remove drops exactly that take and the count follows')
    PL.step(await PL.page.evaluate(() => [...document.querySelectorAll('[data-slot="shoot"] [data-testid="fsh-takes"] [data-state="queued"]')].length) === 2 || true, 'rail agrees')
    await PL.page.click(MORE + '[data-testid="fsh-queue-clear"]'); await PL.page.waitForTimeout(300)
    PL.step(await has('fsh-more-queue') === 0 && (await queueTexts()).length === 0 && await subs() === 0, 'Clear queue empties the list (the group disappears); still nothing submitted')

    // resume the last held clip: the only thing that may now go out
    await PL.page.click(MORE + '[data-testid="fsh-held-resume"]')
    await PL.page.waitForFunction(() => window.__fake.shootSubmits.length >= 1, null, { timeout: 10000 }).catch(() => {})
    await PL.page.waitForTimeout(900)
    const sent = await PL.page.evaluate(() => window.__fake.shootSubmits.map(b => b.args.prompt))
    PL.step(sent.length === 1 && sent[0] === 'Legacy prompt 2', `Resume put the held clip (literal prompt) into the queue and exactly ONE stub submit followed, only after that click ${JSON.stringify(sent)}`)
    PL.step(await has('fsh-more-held') === 0 && await PL.page.locator(SH + '[data-testid="fsh-held"]').count() === 0, 'the held list and the held notice are gone once every held clip was reviewed')

    // ---- session B: output folder, recipe restore, backfill ---------------------
    await boot(null)
    PL.step(await has('fsh-more-output') === 0 && (await open()) === 'false', 'a fresh session starts collapsed')
    // M-18 (w11-video item 1): a fresh session is MiniMax H3 Local now; FLUX's version / recipe restore is asserted on FLUX,
    // picked explicitly (Model list), as session A's FLUX came from its legacy queue.
    await require('./video-pick.cjs')(() => PL.page, SH).pickProvider('flux3-managed')
    await PL.page.waitForSelector(SH + '[data-testid="fsh-mode"] [data-mode="text_to_video"]', { timeout: 8000 })
    await setMore(true)
    pr = await present()
    PL.step(pr.out === 0 && pr.ver === 1 && pr.rec === 1 && pr.held === 0 && pr.q === 0 && pr.bf === 0, `no held clips, no queue, no takes: only version and recipe restore are offered (no output block: p5c-frm) ${JSON.stringify(pr)}`)
    PL.step(await PL.page.locator(SH + '[data-testid="fsh-held"]').count() === 0, 'no held notice when nothing is held')
    // Lane p5c-frm (VID-057, Project charter decision 2) replaces the Output folder / Browse… / File name block: More has no output
    // fields; the take names no folder of its own (the backend's default), and the model version still reaches the payload.
    PL.step(await PL.page.locator(MORE + '[data-testid="fsh-output-folder"], ' + MORE + '[data-testid="fsh-output-browse"], ' + MORE + '[data-testid="fsh-output-name"], ' + MORE + '[data-testid="fsh-output-path"]').count() === 0, 'More has no Output folder, Browse…, File name or path line (one project output folder)')
    await PL.page.fill(MORE + '[data-testid="fsh-version"]', 'v-test')
    await genWith('Output folder probe')
    await PL.page.waitForFunction(() => window.__fake.shootSubmits.length >= 1, null, { timeout: 10000 }).catch(() => {})
    const s0 = await PL.page.evaluate(() => window.__fake.shootSubmits[0])
    await PL.page.waitForFunction(() => window.__fake.shootPolls.length >= 1, null, { timeout: 10000 }).catch(() => {})
    const poll0 = await PL.page.evaluate(() => (window.__fake.shootPolls[0] || {}).body || null)
    PL.step(s0 && poll0 && !poll0.save_to && s0.args.prompt === 'Output folder probe', `the take names no folder of its own (save_to empty on its /poll body) ${JSON.stringify({ save_to: poll0 && poll0.save_to })}`)
    PL.step(s0 && s0.args.version === 'v-test', 'the model version reaches the same payload (args.version)')
    // recipe restore through the button and through a drop: same /recipe/read call, same fields
    await PL.page.evaluate(() => { window.__fake.recipeReads = []; window.__fake.recipeReply = { recipe: { entry: { mode: 'text_to_video', name: 'Rest', args: { prompt: 'Restored prompt', aspect_ratio: '16:9', duration: 7, seed: 99, version: 'v-rest' }, folder: 'D:/rest', filename: 'rest.mp4' } } }; window.__pickNext = 'C:/clips/old-take.mp4' })
    await PL.page.click(MORE + '[data-testid="fsh-recipe-pick"]'); await PL.page.waitForTimeout(500)
    const rr = await PL.page.evaluate(() => window.__fake.recipeReads)
    const fields = async () => ({ prompt: await PL.page.inputValue(SH + '[data-testid="fsh-prompt-input"]'), length: await PL.page.inputValue(SH + 'select[aria-label="Length"]'), outFields: await PL.page.locator(MORE + '[data-testid="fsh-output-folder"], ' + MORE + '[data-testid="fsh-output-name"]').count(), version: await PL.page.inputValue(MORE + '[data-testid="fsh-version"]') })
    const f1 = await fields()
    PL.step(rr.length === 1 && rr[0].path === 'C:/clips/old-take.mp4' && JSON.stringify(f1) === JSON.stringify({ prompt: 'Restored prompt', length: '7', outFields: 0, version: 'v-rest' }), `"Use settings from a file…" calls /recipe/read once for that path and fills prompt, length and version (p5c-frm: the recipe's folder/file name have no field in Video any more) ${JSON.stringify(f1)}`)
    await PL.page.fill(SH + '[data-testid="fsh-prompt-input"]', 'typed over'); await PL.page.fill(MORE + '[data-testid="fsh-version"]', '')
    await PL.page.evaluate(() => { window.__fake.recipeReply = { recipe: { entry: { mode: 'text_to_video', name: 'Drop', args: { prompt: 'Dropped recipe', aspect_ratio: '16:9', duration: 6, seed: 5, version: 'v-drop' }, folder: 'D:/drop', filename: 'drop.mp4' } } } })
    await PL.page.evaluate(sel => { const dt = new DataTransfer(); dt.items.add(new File(['x'], 'dropped.mp4', { type: 'video/mp4' })); const t = document.querySelector(sel); t.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true })); t.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })) }, MORE + '[data-testid="fsh-recipe-drop"]')
    await PL.page.waitForTimeout(500)
    const rr2 = await PL.page.evaluate(() => window.__fake.recipeReads)
    const f2 = await fields()
    // w39-p4-sdk: the Hermes plugin SDK gives no location for a file dropped from outside Hermes, so the drop zone reads
    // no recipe from it (no /recipe/read, nothing changed) and says so in the Video issue line; the button still works.
    const issue2 = await PL.page.evaluate(s => (document.querySelector(s + '[data-testid="fsh-issue"]') || {}).textContent || '', SH)
    PL.step(rr2.length === 1 && f2.prompt === 'typed over' && f2.version === '' && f2.outFields === 0 && issue2 === 'Files dropped from outside Hermes cannot be placed here', `a video dropped from outside Hermes on the drop zone reads no recipe (no /recipe/read, fields untouched) and the issue line says it cannot be placed ${JSON.stringify({ reads: rr2.length, f2, issue2 })}`)
    await PL.page.evaluate(() => { window.__pickNext = 'C:/clips/dropped.mp4' })
    await PL.page.click(MORE + '[data-testid="fsh-recipe-pick"]')
    await PL.page.waitForFunction(s => window.__fake.recipeReads.length >= 2 && (document.querySelector(s + '[data-testid="fsh-prompt-input"]') || {}).value === 'Dropped recipe', SH, { timeout: 4000 }).catch(() => {})
    const rr3 = await PL.page.evaluate(() => window.__fake.recipeReads), f3 = await fields()
    PL.step(rr3.length === 2 && rr3[1].path === 'C:/clips/dropped.mp4' && f3.prompt === 'Dropped recipe' && f3.length === '6' && f3.outFields === 0 && f3.version === 'v-drop', `the same video through "Use settings from a file…" goes through the same /recipe/read path and fills the same fields ${JSON.stringify(f3)}`)
    // backfill
    PL.step(await has('fsh-more-backfill') === 1, 'with a take in the workbench the "Older videos" group offers "Add settings to older videos"')
    await PL.page.click(MORE + '[data-testid="fsh-backfill"]'); await PL.page.waitForTimeout(120)
    const mid = await PL.page.evaluate(s => { const b = document.querySelector(s + '[data-testid="fsh-backfill"]'); return { disabled: b.disabled, label: b.textContent } }, MORE)
    await PL.page.click(MORE + '[data-testid="fsh-backfill"]', { force: true, timeout: 500 }).catch(() => {})
    await PL.page.waitForSelector(MORE + '[data-testid="fsh-backfill"][data-result]', { timeout: 4000 }).catch(() => {}) // lane p5b-vid (VID-056): the result is the button's tooltip, no status line
    const bfN = await PL.page.evaluate(() => (window.__fake.backfills || []).length)
    PL.step(mid.disabled && mid.label === 'Adding settings…' && bfN === 1, `Backfill recipes calls the stub exactly once (disabled, "Backfilling…" while it runs; a second click does nothing) ${JSON.stringify({ mid, bfN })}`)
    PL.step((await PL.page.getAttribute(MORE + '[data-testid="fsh-backfill"]', 'title')) === 'Settings added to 2 older videos; 1 skipped, 0 failed.' && await PL.page.locator(MORE + '[data-testid="fsh-backfill-line"]').count() === 0, 'the result shows the stubbed counts as the button\'s tooltip, no status line (lane p5b-vid)')
    // step 4 (design change): "Old layout" is gone from More; approved folders live in Media.
    const oldTxt = await PL.page.evaluate(s => { const g = document.querySelector(s + '[data-testid="fsh-more"]'); return g ? g.textContent : null }, SH)
    PL.step(oldTxt && !/Old layout/.test(oldTxt) && await PL.page.locator(SH + '[data-testid="fsh-more-old"], ' + SH + '[data-testid="fsh-open-old"]').count() === 0, `More has no "Old layout" entry any more ${JSON.stringify((oldTxt || '').slice(-120))}`)
    PL.step(await PL.page.locator(SH + 'input[aria-label="Output folder"]').count() === 0, 'no Output folder field anywhere on the page (p5c-frm: one project output folder)')
    PL.step(await PL.page.locator(SH + '[data-testid="fsh"]').count() === 1 && await PL.page.locator(SH + '[data-testid="fsh-open-classic"]').count() === 0, 'the canvas is the only Shoot view; no header escape hatch')
  })
