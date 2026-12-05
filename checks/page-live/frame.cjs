'use strict'
// Film Suite page-live section Frame (run alone with --only Frame).
// Moved verbatim out of film-suite-page-live.cjs; harness names resolve through PL.
module.exports = PL => require('./paid-section.cjs')(PL, async () => { // lane p5-vid: kept FLUX/GMI logic on the paid fixture
    const SH = '[data-slot="shoot"] ', IM = '[data-slot="image"] ', MD = '[data-testid="film-suite-media"] '
    let twCss = ''
    try {
      const req = require('module').createRequire(PL.path.join(PL.NM, 'x.js'))
      const tw = req('@tailwindcss/node'), { Scanner } = req('@tailwindcss/oxide')
      const compiler = await tw.compile('@layer theme, base, components, utilities;\n@import "tailwindcss/theme.css" layer(theme);\n@import "tailwindcss/utilities.css" layer(utilities);\n', { base: PL.NM, onDependency() {} })
      twCss = compiler.build(new Scanner({ sources: [] }).scanFiles([{ content: await PL.page.evaluate(() => Array.from(document.querySelectorAll('[class]'), node => node.getAttribute('class')).join(' ')), extension: 'js' }]))
    } catch (e) { console.log('note: Tailwind utilities not compiled for the opening-frame screenshots: ' + (e && e.message)) }
    await PL.page.setViewportSize({ width: 1600, height: 1000 })
    await PL.page.evaluate(() => {
      if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false }
      if (window.__fake) { window.__fake.shootJobs = {}; window.__fake.shootSubmits = [] }
    })
    PL.shootLive = true
    await PL.install('full')
    if (twCss) await PL.page.addStyleTag({ content: twCss })
    await PL.decideNoProject() // project dialog is suite-level now (was the in-Shoot chooser)
    await PL.page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
    // M-18 (w11-video item 1): a fresh Video page is MiniMax H3 Local, where the picture becomes keyframe 1 (W11Video item 3,
    // Folders f0). This section asserts FLUX's opening-frame field from every entry point, so FLUX is picked explicitly.
    await require('./video-pick.cjs')(() => PL.page, SH).pickProvider('flux3-managed')
    await PL.page.waitForSelector(SH + '[data-testid="fsh-mode"] [data-mode="text_to_video"]', { timeout: 8000 })
    const SHOOT_PROMPT = '  The camera holds, then drifts left — "literal".  '
    await PL.page.fill(SH + '[data-testid="fsh-prompt-input"]', SHOOT_PROMPT)
    const calls = () => PL.page.evaluate(() => (window.__fake.frameCalls || []).length)
    const lastCall = () => PL.page.evaluate(() => { const c = window.__fake.frameCalls || []; return c[c.length - 1] || null })
    const subs = () => PL.page.evaluate(() => window.__fake.shootSubmits.length)
    const pageState = () => PL.page.evaluate(() => { const p = document.querySelector('[data-testid="film-suite-page"]'); return { module: p.dataset.module, screen: p.dataset.screen } })
    const shootFrame = () => PL.page.evaluate(s => {
      const pressed = document.querySelector(s + '.fsh-modes button[aria-pressed="true"]')
      const field = document.querySelector(s + '[data-testid="fsh-start"]')
      const img = field ? field.querySelector('img') : null
      const input = field ? field.querySelector('input') : null, nameEl = field ? field.querySelector('[data-testid="fsh-image-name"]') : null, body = document.querySelector(s + '[data-testid="fsh-body"]')
      return { mode: pressed ? pressed.dataset.mode : '', label: pressed ? pressed.textContent : '', text: field ? field.textContent : '', value: input ? input.value : '', shown: nameEl ? nameEl.textContent.trim() : '', over: field ? field.scrollWidth - field.clientWidth : 0, chain: field ? [field.querySelector('.fw-sec-b'), field.querySelector('.fw-asset-drop') && field.querySelector('.fw-asset-drop').parentElement, field.querySelector('.fw-asset-drop'), field.querySelector('.fw-asset-drop > :first-child'), field.querySelector('.fw-asset-body'), field.querySelector('.fw-asset-name-row'), field.querySelector('.fw-asset-name'), field.querySelector('input')].map(e => e ? `${String(e.className).split(' ')[0]}:${Math.round(e.getBoundingClientRect().width)}/${getComputedStyle(e).minWidth}/${getComputedStyle(e).gridTemplateColumns || ''}` : '-').join(' > ') + ' tip:' + document.querySelectorAll('[data-radix-popper-content-wrapper]').length : '', widest: field ? [...field.querySelectorAll('*')].map(e => ({ e, w: e.getBoundingClientRect().right - field.getBoundingClientRect().right })).filter(x => x.w > 1).sort((a, b) => b.w - a.w).slice(0, 2).map(x => `${x.e.tagName.toLowerCase()}.${String(x.e.className).split(' ').slice(0, 3).join('.')} +${Math.round(x.w)} "${(x.e.textContent || '').trim().slice(0, 40)}"`) : [], bodyOver: body ? body.scrollWidth - body.clientWidth : 0, thumb: Boolean(img && img.naturalWidth > 0 && img.getBoundingClientRect().width > 20), prompt: document.querySelector(s + '[data-testid="fsh-prompt-input"]').value }
    }, SH)
    let landedBefore = ''
    const landed = async (jobId, where) => {
      await PL.page.waitForFunction(() => document.querySelector('[data-testid="film-suite-page"]').dataset.module === 'shoot', null, { timeout: 4000 }).catch(() => {})
      await PL.page.waitForFunction(s => { const b = document.querySelector(s + '.fsh-modes button[aria-pressed="true"]'); return b && b.dataset.mode === 'image_to_video' }, SH, { timeout: 4000 }).catch(() => {})
      await PL.page.waitForTimeout(300)
      const st = await pageState(), fr = await shootFrame()
      const name = (jobId.slice(7) + jobId.slice(7)).slice(0, 64) + '.png'
      PL.step(where === 'Image stage' || fr.value !== landedBefore, `${where}: the opening frame changed from the previous entry point`)
      landedBefore = fr.value
      PL.step(st.module === 'shoot' && st.screen === 'module', `${where}: lands in Shoot ${JSON.stringify(st)}`)
      // Design change w4-video / board E10 (not a weakened check): the Mode row's word for an opening frame is "Picture".
      PL.step(fr.mode === 'image_to_video' && fr.label === 'Picture', `${where}: Shoot mode is "Picture" (${fr.mode})`)
      PL.step(fr.value.endsWith(name), `${where}: the opening-frame field holds the returned path (${name.slice(0, 12)}….png)`)
      PL.step(fr.shown !== '' && !/^[0-9a-f]{64}\.png$/i.test(fr.shown), `${where}: the field names the picture, not its hash file (${JSON.stringify(fr.shown.slice(0, 40))})`)
      PL.step(fr.over <= 1 && fr.bodyOver <= 1, `${where}: the 288 px Shoot column does not overflow sideways (field +${fr.over} px, column +${fr.bodyOver} px${fr.over > 1 || fr.bodyOver > 1 ? ', widest: ' + fr.widest.join(' | ') + ' chain: ' + fr.chain : ''})`)
      PL.step(fr.thumb, `${where}: the opening-frame field shows the picture as a thumbnail`)
      PL.step(fr.prompt === SHOOT_PROMPT, `${where}: the Shoot prompt is unchanged, byte for byte`)
      return fr
    }
    const backToImage = async () => { await PL.page.click('[data-seg="image"]'); await PL.page.waitForTimeout(300) }

    // a) Image stage (lane w14-img item 1, IMG-083/GEM-049, Image owner decision 8): Image makes and keeps, it never
    // assigns. A running, a published and every kept picture offer no "Use in Video"; the picture reaches Video from
    // Media (c, d, e below) and Video itself. Replaces the Image-stage and kept-picture hand-off steps (same strictness:
    // the word "opening frame" stays absent too).
    await backToImage()
    await PL.page.fill(IM + 'textarea[aria-label="Prompt"]', 'a lighthouse at dawn, 35mm')
    await PL.page.evaluate(() => { window.__fake.hold = 'imgjob_' + '1'.padStart(32, '0') })
    await PL.page.click(IM + '[data-testid="fim-generate"]')
    await PL.page.waitForFunction(() => window.__fake.submits.length === 1, null, { timeout: 4000 })
    const assignNow = () => PL.page.evaluate(s => { const root = document.querySelector(s + '[data-testid="fim"]'); const t = [root.innerText, ...[...root.querySelectorAll('[title],[aria-label]')].map(e => (e.title || '') + ' ' + (e.getAttribute('aria-label') || ''))].join(' '); return { btn: root.querySelectorAll('[data-testid="fim-use-in-shoot"], [data-testid="fw-grid-shoot"]').length, words: (t.match(/use in (video|shoot)|use as /gi) || []).length } }, IM)
    const running = await assignNow()
    await PL.page.evaluate(() => { window.__fake.hold = null })
    await PL.page.waitForSelector(IM + '[data-testid="image-result"] img', { timeout: 10000 })
    // Design change w36-disabled 1 Image (not a weakened check): an off control is aria-disabled and focusable.
    await PL.page.waitForFunction(s => { const k = document.querySelector(s + '[data-testid="fim-keep"]'); return k && !(k.disabled || k.getAttribute('aria-disabled') === 'true') }, IM, { timeout: 5000 })
    const published = await assignNow()
    const ofWords = await PL.page.evaluate(s => { const root = document.querySelector(s + '[data-testid="fim"]'); const t = [root.innerText, ...[...root.querySelectorAll('[title],[aria-label],[placeholder]')].map(e => [e.title, e.getAttribute('aria-label'), e.getAttribute('placeholder')].join(' '))].join(' '); return (t.match(/opening[ -]frame/gi) || []).length }, IM)
    PL.step(running.btn === 0 && running.words === 0 && published.btn === 0 && published.words === 0, `Image: neither a running nor a published picture offers "Use in Video" ${JSON.stringify({ running, published })}`)
    PL.step(ofWords === 0, `Image says "opening frame" nowhere (text, titles, labels): ${ofWords}`)
    await PL.shot('image-stage-with-action-wide')
    await PL.page.waitForSelector('[data-testid="media-col-item"][data-kept="true"]', { timeout: 5000 })
    const railIds = await PL.page.evaluate(() => [...document.querySelectorAll('[data-testid="media-col-item"][data-kept="true"]')].map(b => b.dataset.jobId))
    const offers = []
    for (const id of railIds) {
      await PL.page.click(`[data-testid="media-col-item"][data-job-id="${id}"] button`)
      await PL.page.waitForFunction(s => Boolean(document.querySelector(s + '[data-testid="image-result"] img, ' + s + '[data-testid="fim-caption"]')), IM, { timeout: 4000 })
      offers.push(await assignNow())
    }
    PL.step(railIds.length >= 1 && railIds.every(id => /^imgjob_[0-9a-f]{32}$/.test(id)) && offers.length === railIds.length && offers.every(o => o.btn === 0 && o.words === 0) && (await calls()) === 0, `Kept (Media column): no kept picture, opened in Image, offers "Use in Video"; nothing was staged ${JSON.stringify({ railIds, offers })}`)
    // The Media entry points below start from Video, where the Image-stage hand-off used to land.
    await PL.page.click('[data-seg="shoot"]')
    await PL.page.waitForFunction(() => document.querySelector('[data-testid="film-suite-page"]').dataset.module === 'shoot', null, { timeout: 4000 })

    // c) Media detail: images made by Image only; never for a clip.
    await PL.page.click('[data-testid="film-suite-media-tab"]')
    await PL.page.waitForSelector(MD + '[data-testid="media-tile"][data-kind="video"]', { timeout: 8000 }).catch(() => {})
    await PL.page.click(MD + '[data-testid="media-tile"][data-kind="video"]'); await PL.page.waitForTimeout(300)
    PL.step(await PL.page.locator(MD + '[data-testid="media-opening-frame"]').count() === 0, 'Media: a clip has no "Use as opening frame" (no dead button)')
    const B = 'imgjob_' + 'b'.repeat(32), C = 'imgjob_' + 'c'.repeat(32)
    await PL.page.click(MD + `[data-testid="media-tile"][data-id="${B}"]`)
    await PL.page.waitForFunction(s => { const b = document.querySelector(s + '[data-testid="media-opening-frame"]'); return b && !b.disabled }, MD, { timeout: 5000 }).catch(() => {})
    const b3 = await calls()
    await PL.page.click(MD + '[data-testid="media-opening-frame"]')
    await PL.page.waitForFunction(n => (window.__fake.frameCalls || []).length > n, b3, { timeout: 4000 }).catch(() => {})
    const c3 = await lastCall()
    PL.step((await calls()) === b3 + 1 && c3 && c3.image_producer_job_id === B, `Media detail: one stage call with the selected picture's job id (${c3 && c3.image_producer_job_id})`)
    await landed(B, 'Media detail')
    // (moved from the Image-stage entry, lane w14-img: the Media detail is now the first hand-off)
    await PL.shot('shoot-opening-frame-set-wide')
    await PL.page.setViewportSize({ width: 560, height: 900 }); await PL.page.waitForTimeout(350)
    await PL.page.evaluate(s => { const f = document.querySelector(s + '[data-testid="fsh-start"]'); if (f) f.scrollIntoView({ block: 'center' }) }, SH)
    const narrowField = await PL.page.evaluate(s => { const f = document.querySelector(s + '[data-testid="fsh-start"]'); const r = f.getBoundingClientRect(); return { right: Math.round(r.right), vw: window.innerWidth, img: Boolean(f.querySelector('img')) } }, SH)
    PL.step(narrowField.right <= narrowField.vw && narrowField.img, `560x900: the opening-frame field with its thumbnail fits the width ${JSON.stringify(narrowField)}`)
    await PL.page.waitForTimeout(150); await PL.shot('shoot-opening-frame-set-narrow')
    await PL.page.setViewportSize({ width: 1600, height: 1000 }); await PL.page.waitForTimeout(250)

    // d) Lightbox: the same action; the lightbox closes on success.
    await PL.page.click('[data-testid="film-suite-media-tab"]')
    await PL.page.waitForSelector(MD + `[data-testid="media-tile"][data-id="${C}"]`, { timeout: 5000 }).catch(() => {})
    await PL.page.click(MD + `[data-testid="media-tile"][data-id="${C}"]`); await PL.page.waitForTimeout(250)
    await PL.page.click(MD + '[data-testid="media-open-large"]')
    await PL.page.waitForFunction(() => { const b = document.querySelector('[data-testid="lb-opening-frame"]'); return b && !b.disabled }, null, { timeout: 5000 }).catch(() => {})
    const b4 = await calls()
    await PL.page.click('[data-testid="lb-opening-frame"]')
    await PL.page.waitForFunction(n => (window.__fake.frameCalls || []).length > n, b4, { timeout: 4000 }).catch(() => {})
    const c4 = await lastCall()
    PL.step((await calls()) === b4 + 1 && c4 && c4.image_producer_job_id === C, `lightbox: one stage call with the shown picture's job id (${c4 && c4.image_producer_job_id})`)
    await landed(C, 'Lightbox')
    PL.step(await PL.page.locator('[data-testid="lb-stage"]').count() === 0, 'lightbox: closed after the picture became the opening frame')

    // e) A fast double click stages once.
    await PL.page.click('[data-testid="film-suite-media-tab"]')
    await PL.page.waitForSelector(MD + `[data-testid="media-tile"][data-id="${B}"]`, { timeout: 5000 }).catch(() => {})
    await PL.page.click(MD + `[data-testid="media-tile"][data-id="${B}"]`)
    await PL.page.waitForFunction(s => { const b = document.querySelector(s + '[data-testid="media-opening-frame"]'); return b && !b.disabled }, MD, { timeout: 5000 }).catch(() => {})
    await PL.page.evaluate(() => { window.__fake.frameDelay = 500 })
    const b5 = await calls()
    await PL.page.evaluate(s => { const b = document.querySelector(s + '[data-testid="media-opening-frame"]'); b.click(); b.click() }, MD)
    await PL.page.waitForTimeout(150)
    const busyText = await PL.page.textContent(MD + '[data-testid="media-opening-frame"]').catch(() => '')
    await PL.page.waitForTimeout(900)
    PL.step((await calls()) === b5 + 1, `double click: exactly one stage call (${(await calls()) - b5})`)
    PL.step(busyText === 'Preparing…', `while staging the button says "Preparing…" (${busyText})`)
    await PL.page.evaluate(() => { window.__fake.frameDelay = 0 })
    await landed(B, 'Double click')

    // f) An older running backend (404): an honest message, no move, no frame.
    await PL.page.click('[data-testid="film-suite-media-tab"]')
    await PL.page.waitForSelector(MD + `[data-testid="media-tile"][data-id="${C}"]`, { timeout: 5000 }).catch(() => {})
    await PL.page.click(MD + `[data-testid="media-tile"][data-id="${C}"]`)
    await PL.page.waitForFunction(s => { const b = document.querySelector(s + '[data-testid="media-opening-frame"]'); return b && !b.disabled }, MD, { timeout: 5000 }).catch(() => {})
    const imageBefore = (await shootFrame()).text
    await PL.page.evaluate(() => { window.__fake.frameMode = '404' })
    const b6 = await calls()
    await PL.page.click(MD + '[data-testid="media-opening-frame"]')
    await PL.page.waitForSelector(MD + '[data-testid="media-opening-frame-issue"]', { timeout: 4000 }).catch(() => {})
    const msg = await PL.page.textContent(MD + '[data-testid="media-opening-frame-issue"]').catch(() => '')
    // WP3 T6: no "restart Hermes" developer note; the old backend still says, briefly, that this is unavailable.
    PL.step(msg === 'Not available in this version', `404 (older backend): says "${msg}"`)
    PL.step((await pageState()).screen === 'media' && (await calls()) === b6 + 1, '404: stays in Media after one call (no silent jump)')
    PL.step((await shootFrame()).text === imageBefore, '404: the Shoot opening frame is not changed')
    await PL.page.evaluate(() => { window.__fake.frameMode = null })

    PL.step((await subs()) === 0, `nothing was submitted to Shoot by any of these steps (${await subs()})`)
    PL.step(await PL.page.inputValue(SH + '[data-testid="fsh-prompt-input"]') === SHOOT_PROMPT, 'after every entry point the Shoot prompt is still exactly what was typed')
  })
