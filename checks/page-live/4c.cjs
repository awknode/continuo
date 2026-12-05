'use strict'
// Film Suite page-live section 4c (run alone with --only 4c).
// Moved verbatim out of film-suite-page-live.cjs; harness names resolve through PL.
module.exports = PL => require('./paid-section.cjs')(PL, async () => { // lane p5-vid: kept FLUX/GMI logic on the paid fixture
    const SH = '[data-slot="shoot"] '
    let twCss = ''
    try {
      const req = require('module').createRequire(PL.path.join(PL.NM, 'x.js'))
      const tw = req('@tailwindcss/node'), { Scanner } = req('@tailwindcss/oxide')
      const compiler = await tw.compile('@layer theme, base, components, utilities;\n@import "tailwindcss/theme.css" layer(theme);\n@import "tailwindcss/utilities.css" layer(utilities);\n', { base: PL.NM, onDependency() {} })
      twCss = compiler.build(new Scanner({ sources: [] }).scanFiles([{ content: await PL.page.evaluate(() => Array.from(document.querySelectorAll('[class]'), node => node.getAttribute('class')).join(' ')), extension: 'js' }]))
    } catch (e) { console.log('note: Tailwind utilities not compiled for the 4c screenshots: ' + (e && e.message)) }
    await PL.page.setViewportSize({ width: 1600, height: 1000 })
    const fresh = async () => {
      await PL.page.setViewportSize({ width: 1600, height: 1000 })
      await PL.page.evaluate(() => {
        if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false; window.__storage['filmSuite.shoot.sections'] = { generation: true } /* lane w10-video: sections start collapsed; this section works inside Generation */ }
        if (window.__fake) { window.__fake.shootJobs = {}; window.__fake.shootSubmits = [] }
      })
      PL.shootLive = true
      PL.savedStorage = { 'filmSuite.page.module': 'shoot', 'filmSuite.page.jobsOpen': false, 'filmSuite.shoot.sections': { generation: true } }
      await PL.install('full')
      if (twCss) await PL.page.addStyleTag({ content: twCss })
      await PL.decideNoProject() // project dialog is suite-level now (was the in-Shoot chooser)
      await PL.page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
      // M-18 (w11-video item 1): a fresh Video page is MiniMax H3 Local, no longer FLUX 3. This section is about FLUX's
      // Mode row, so it picks FLUX explicitly the artist's way (Model list) and waits for FLUX's Mode row.
      await require('./video-pick.cjs')(() => PL.page, SH).pickProvider('flux3-managed')
      await PL.page.waitForSelector(SH + '[data-testid="fsh-mode"] [data-mode="text_to_video"]', { timeout: 8000 })
    }
    await fresh()
    const both = async name => { await PL.shot(name + '-wide'); await PL.page.setViewportSize({ width: 560, height: 900 }); await PL.page.waitForTimeout(350)
      const nh = await PL.noHScroll(); await PL.shot(name + '-narrow'); await PL.page.setViewportSize({ width: 1600, height: 1000 }); await PL.page.waitForTimeout(250); return nh }
    // Design change w4-video / board E10 (not a weakened check): FLUX's Mode is the row under Model (Text | Picture | Keyframes | Continue).
    const modes = () => PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-mode"] [data-mode]')].map(b => b.dataset.mode + '=' + b.textContent), SH)
    // R-12 (lane fs-kf): keyframes are pictures on the track; their files are on the markers (data-source).
    const rows = where => PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-kf-marker"]')].map(i => i.dataset.source), where)
    const choosePic = async (n, path) => { await PL.page.evaluate(p => { window.__kfPick = [p]; window.hermesDesktop.selectPaths = async () => window.__kfPick }, path); await PL.page.locator(SH + '[data-testid="fsh-work"] [data-testid="fsh-kf-marker"]').nth(n - 1).click(); await PL.page.click(SH + '[data-testid="fsh-kf-pick"]'); await PL.page.waitForTimeout(150) }
    const geo = () => PL.page.evaluate(() => { const q = s => document.querySelector('[data-slot="shoot"] ' + s); const w = q('[data-testid="fsh-work"]'), st = q('[data-testid="fsh-stage"]'); if (!w || !st) return null
      const r = w.getBoundingClientRect(), s = st.getBoundingClientRect()
      const box = q('[data-testid="fsh-box"]'), strip = q('[data-testid="fsh-strip"]'), b = box && box.getBoundingClientRect()
      // Lane w10-video item 4 (board E12): the keyframe editor sits in the track under the viewer (inside fsh-strip, below the box), inside the stage.
      return { visible: !w.hidden && r.width > 0, inStage: r.left >= s.left - 1 && r.right <= s.right + 1 && r.top >= s.top - 1 && r.bottom <= s.bottom + 1, inTrack: Boolean(strip && strip.contains(w)) && Boolean(b) && r.top >= b.bottom - 1, w: Math.round(r.width), h: Math.round(r.height), heading: (w.innerText.match(/Keyframes · \d+\/10/) || [''])[0], boxes: document.querySelectorAll('[data-slot="shoot"] [data-testid="fsh-box"]').length, editors: document.querySelectorAll('[data-slot="shoot"] [aria-label="Keyframe timeline"]').length } })
    const smallText = sel => PL.page.evaluate(s => {
      const parse = c => { let m = c.match(/rgba?\(([^)]+)\)/); if (m) { const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1] }
        m = c.match(/color\(srgb ([^)]+)\)/); if (m) { const p = m[1].split(/[ /]+/).filter(Boolean).map(Number); return [p[0] * 255, p[1] * 255, p[2] * 255, p.length > 3 ? p[3] : 1] } return null }
      const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
      const over = (top, under) => [0, 1, 2].map(i => top[i] * top[3] + under[i] * (1 - top[3]))
      const contrast = el => { const layers = []; for (let n = el; n; n = n.parentElement) { const bg = parse(getComputedStyle(n).backgroundColor); if (bg && bg[3] > 0) { layers.push(bg); if (bg[3] >= 1) break } }
        let base = [23, 25, 27]; for (const l of layers.reverse()) base = over(l, base); const fg = over(parse(getComputedStyle(el).color), base); const a = lum(fg), b = lum(base); return Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100 }
      const root = document.querySelector(s); if (!root) return null
      const texts = [...root.querySelectorAll('*')].filter(e => !e.closest('[hidden], option, select, textarea, video') && e.getClientRects().length && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && !(e.closest('button') && e.closest('button').disabled))
      return { n: texts.length, bad: texts.map(e => ({ t: e.textContent.trim().slice(0, 24), px: parseFloat(getComputedStyle(e).fontSize), c: contrast(e) })).filter(x => x.px < __typeFloor || x.c < 4.5) } }, sel)

    // -- mode availability: only where the classic view offers it ------------
    const m0 = await modes()
    PL.step(m0.includes('text_to_video=Text') && m0.includes('image_to_video=Picture') && m0.includes('keyframes_to_video=Keyframes'), `the FLUX target offers the Keyframes mode next to Text / Picture ${JSON.stringify(m0)}`)
    // Lane w10-video items 1-2 (board E10): H3 is one model with Mode Frames | References | Text; Frames carries its own keyframe track.
    // The target this step always meant (H3 text to video, the old comfyui-local default) is picked by its Mode, same three facts.
    await require('./video-pick.cjs')(() => PL.page, '[data-slot="shoot"] ').pickTarget('minimax-h3-t2v'); await PL.page.waitForTimeout(500)
    PL.step((await modes()).length === 0 && await PL.page.locator(SH + '[data-testid="fsh-work"]').count() === 0 && await PL.page.locator(SH + '[data-testid="fsh-start"]').count() === 0, 'an H3 Text target has no Keyframes mode (the classic view hides the editor for H3 Text too)')
    await require('./video-pick.cjs')(() => PL.page, '[data-slot="shoot"] ').pickProvider('flux3-managed'); await PL.page.waitForTimeout(500)
    PL.step((await modes()).includes('keyframes_to_video=Keyframes'), 'back on FLUX the Keyframes mode is offered again')

    // -- the editor on the stage ---------------------------------------------
    await PL.page.click(SH + '[data-mode="keyframes_to_video"]'); await PL.page.waitForTimeout(400)
    const g0 = await geo()
    PL.step(g0 && g0.visible && g0.inTrack && g0.w > 500 && g0.heading === 'Keyframes · 1/10' && g0.boxes === 1 && g0.editors === 1, `Keyframes mode (E12): the classic KeyframeEditor sits in the track under the viewer (one viewer, exactly one editor mounted) ${JSON.stringify(g0)}`)
    PL.step((await PL.page.evaluate(() => document.querySelector('[data-slot="shoot"] [data-testid="fsh-work-toggle"]'))) === null, 'before a take exists there is no Editor / Latest take toggle')

    // -- add anchors IN THE PAGE ---------------------------------------------
    await PL.page.click(SH + '[data-testid="fsh-work"] ' + require('../lib/video-ui.cjs').KF_ADD); await PL.page.waitForTimeout(150)
    await choosePic(1, 'C:/stills/a.png')
    await choosePic(2, 'C:/stills/b.png')
    await PL.page.selectOption(SH + 'select[aria-label="Length"]', '5'); await PL.page.waitForTimeout(200)
    const PK = '  Two stills, slow push-in.\n  Keep "both" frames \u2014 35mm.  '
    await PL.page.fill(SH + '[data-testid="fsh-prompt-input"]', PK)
    await PL.page.waitForFunction(() => !(e => e.disabled || e.getAttribute('aria-disabled') === 'true')(document.querySelector('[data-slot="shoot"] [data-testid="fsh-generate"]')), null, { timeout: 8000 }).catch(() => {}) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
    const g1 = await geo()
    PL.step(g1.heading === 'Keyframes · 2/10' && JSON.stringify(await rows(SH)) === '["C:/stills/a.png","C:/stills/b.png"]', `two anchors added on the page stage ${JSON.stringify({ heading: g1.heading, rows: await rows(SH) })}`)
    PL.step((await PL.page.textContent(SH + '[data-testid="fsh-kf-line"]')).startsWith('2 of 10 keyframes have an image.'), 'the left column says how many keyframes carry an image')
    const kfSmall = await smallText(SH + '[data-testid="fsh-work"]')
    PL.step(kfSmall && kfSmall.n > 8 && kfSmall.bad.length === 0, `every visible text in the keyframe editor is at least 12 px and AA ${JSON.stringify(kfSmall && kfSmall.bad.slice(0, 6))}`)
    const kfNh = await both('shoot-keyframes')
    PL.step(kfNh.scroll && kfNh.page && !kfNh.offenders.length, `560x900 Keyframes: no horizontal scroll ${JSON.stringify(kfNh.offenders)}`)

    // -- step 4 (design change): the old layout is gone; Shoot -> More has no "Old layout" entry ---
    PL.step(await PL.page.locator(SH + '[data-testid="fsh-open-classic"]').count() === 0, 'the Shoot header has no "Open classic Shoot" button any more (step 4)')
    PL.step(await PL.page.locator(SH + '[data-testid="fsh-open-old"]').count() === 0 && await PL.page.locator(SH + '[data-testid="fsh-old"]').count() === 0, 'Shoot has no "Old layout" view any more (approved folders live in Media)')
    await PL.page.click(SH + '[data-testid="fsh-work"] ' + require('../lib/video-ui.cjs').KF_ADD); await PL.page.waitForTimeout(150)
    PL.step(JSON.stringify((await rows(SH)).length) === '3' && (await geo()).heading === 'Keyframes · 3/10', 'Add keyframe on the page stage adds a third keyframe')
    await PL.page.locator(SH + '[data-testid="fsh-work"] [data-testid="fsh-kf-marker"]').nth(2).click(); await PL.page.click(SH + 'button[aria-label="Remove keyframe 3"]'); await PL.page.waitForTimeout(150)
    PL.step((await rows(SH)).length === 2, 'removing it on the page leaves the two anchors')

    // -- Generate: exactly one stub submit with the keyframes + literal prompt
    await PL.page.evaluate(() => { window.__fake.shootHold = true })
    await PL.page.click(SH + '[data-testid="fsh-generate"]')
    await PL.page.waitForFunction(() => window.__fake.shootSubmits.length >= 1, null, { timeout: 10000 }).catch(() => {})
    await PL.page.waitForTimeout(1800)
    const subs = await PL.page.evaluate(() => window.__fake.shootSubmits)
    const s1 = subs[0]
    PL.step(subs.length === 1 && s1.mode === 'keyframes_to_video' && s1.args.prompt === PK.trim() && s1.args.prompt.includes('\n  Keep "both" frames \u2014 35mm.'), `Generate in keyframe mode issues exactly ONE stub submit with the literal prompt ${JSON.stringify({ n: subs.length, prompt: s1 && s1.args.prompt })}`)
    PL.step(s1 && JSON.stringify(s1.args.input_images) === '["C:/stills/a.png","C:/stills/b.png"]' && JSON.stringify(s1.args.keyframe_indices) === '[0,24]' && s1.args.duration === 5, `the submit carries both keyframes at their frames and the chosen length ${JSON.stringify(s1 && { i: s1.args.input_images, k: s1.args.keyframe_indices, d: s1.args.duration })}`)
    await PL.page.waitForTimeout(400)
    const after = await PL.page.evaluate(() => { const q = s => document.querySelector('[data-slot="shoot"] ' + s); const t = q('[data-testid="fsh-work-toggle"]'); return { toggle: t ? [...t.querySelectorAll('button')].map(b => b.dataset.view + ':' + b.getAttribute('aria-pressed')) : null, box: Boolean(q('[data-testid="fsh-box"]')), work: Boolean(q('[data-testid="fsh-work"]') && !q('[data-testid="fsh-work"]').hidden) } })
    PL.step(JSON.stringify(after.toggle) === '["editor:false","take:true"]' && after.box && !after.work, `after Generate the stage shows the take and offers Editor / Latest take ${JSON.stringify(after)}`)
    await PL.page.click(SH + '[data-testid="fsh-work-toggle"] [data-view="editor"]'); await PL.page.waitForTimeout(300)
    const g2 = await geo()
    // Lane w10-video item 4 (board E12): the editor returns in the track under the one viewer (was: instead of the player).
    PL.step(g2.visible && g2.inTrack && g2.boxes === 1 && g2.editors === 1 && g2.heading === 'Keyframes · 2/10' && (await rows(SH)).length === 2, `the toggle returns to the editor (in the track under the viewer) with the anchors intact ${JSON.stringify(g2)}`)
    await PL.page.click(SH + '[data-testid="fsh-work-toggle"] [data-view="take"]'); await PL.page.waitForTimeout(300)
    PL.step((await geo()).visible === false && await PL.page.locator(SH + '[data-testid="fsh-box"]').count() === 1, 'Latest take shows the take again')
    await PL.page.evaluate(() => { window.__fake.shootHold = false })
    // 4c-B: Continue a clip. Every call below is a stub; nothing reaches a provider.
    const cSH = SH + '[data-testid="fsh-work"] '
    const media = () => PL.page.evaluate(() => window.__fake.media.map(m => ({ u: m.url, b: m.body })))
    const cgeo = () => PL.page.evaluate(() => { const q = s => document.querySelector('[data-slot="shoot"] ' + s); const w = q('[data-testid="fsh-work"]'), st = q('[data-testid="fsh-stage"]'); if (!w || !st) return null
      const r = w.getBoundingClientRect(), s = st.getBoundingClientRect(); const t = w.innerText
      return { visible: !w.hidden && r.width > 0, inStage: r.left >= s.left - 1 && r.right <= s.right + 1, timeline: t.includes('Frame-accurate trim'), selection: (t.match(/Selection [\d.]+ s · [^\n]+/) || [''])[0], previews: w.querySelectorAll('video').length, inF: Number((w.querySelector('[aria-label="In frame"]') || { getAttribute: () => NaN }).getAttribute('aria-valuenow')), outF: Number((w.querySelector('[aria-label="Out frame"]') || { getAttribute: () => NaN }).getAttribute('aria-valuenow')), empty: Boolean(q('[data-testid="fsh-cont-empty"]')) } })
    const waitDone = () => PL.page.waitForFunction(() => [...document.querySelectorAll('[data-slot="shoot"] [data-testid="fsh-box"]')].some(b => b.dataset.state === 'done'), null, { timeout: 30000 }).catch(() => {})
    const generateEnabled = () => PL.page.waitForFunction(() => !(e => e.disabled || e.getAttribute('aria-disabled') === 'true')(document.querySelector('[data-slot="shoot"] [data-testid="fsh-generate"]')), null, { timeout: 8000 }).catch(() => {}) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
    const pressIn = async n => { await PL.page.focus(cSH + '[aria-label="In frame"]'); for (let i = 0; i < n; i += 1) await PL.page.keyboard.press('ArrowRight'); await PL.page.waitForTimeout(300) }

    // ---- session 1: a take of this workspace is the source ------------------
    await fresh()
    const offered = await PL.page.evaluate(() => [...document.querySelectorAll('[data-slot="shoot"] [data-testid="fsh-mode"] [data-mode]')].map(b => b.dataset.mode + '=' + b.textContent))
    PL.step(offered.includes('video_continuation=Continue'), `the FLUX target offers "Continue" next to the other modes ${JSON.stringify(offered)}`)
    await require('./video-pick.cjs')(() => PL.page, '[data-slot="shoot"] ').pickProvider('comfyui-local'); await PL.page.waitForTimeout(500)
    PL.step(await PL.page.locator(SH + '[data-testid="fsh-start"]').count() === 0 && await PL.page.locator(SH + '[data-testid="fsh-cont-src"]').count() === 0, 'an H3 target shows no Continue a clip mode (nor its source field)')
    await PL.page.fill(SH + '[data-testid="fsh-prompt-input"]', 'A take to continue from')
    await generateEnabled()
    await PL.page.click(SH + '[data-testid="fsh-generate"]')
    await PL.page.waitForFunction(() => window.__fake.shootSubmits.length === 1, null, { timeout: 8000 }).catch(() => {})
    await waitDone()
    await PL.page.waitForFunction(() => { const v = document.querySelector('[data-slot="shoot"] [data-testid="fsh-video"]'); return v && v.readyState >= 1 }, null, { timeout: 8000 }).catch(() => {})
    await PL.page.evaluate(() => { window.__shootProvider = (() => { const e = document.querySelector('[data-slot="shoot"] [data-testid="fsh-target"]'); const o = e && e.options[e.selectedIndex]; return o ? o.dataset.provider : '' })() }) // lane w10-video: the Model option names its provider
    await PL.page.click(SH + '[data-testid="fw-dock-tab-take"]', { timeout: 1500 }).catch(() => null); await PL.page.waitForTimeout(150) // w3-video: Continue sits in the Take tab
    const cont1 = await PL.page.evaluate(() => ({ state: (document.querySelector('[data-slot="shoot"] [data-testid="fsh-box"]') || { dataset: {} }).dataset.state, btn: Boolean(document.querySelector('[data-slot="shoot"] [data-testid="fsh-continue-take"]')), provider: (e => (e && e.options[e.selectedIndex] ? e.options[e.selectedIndex].dataset.provider : null))(document.querySelector('[data-slot="shoot"] [data-testid="fsh-target"]')) /* w10-video item 1: the Model option names its provider (no Runs on) */ || window.__shootProvider }))
    // P3S-1 SPEC CHANGE (VISION Never 5; was: "the classic view offers Continue for the FLUX target it switches to"):
    // a local H3 take has no continuation target of its own provider, so "Continue from this take" is absent and the
    // model never switches to another (paid) provider. Red on a5fcdb9b (button offered; clicking it selected FLUX 3).
    PL.step(cont1.state === 'done' && !cont1.btn && cont1.provider === 'comfyui-local' && await PL.page.evaluate(() => window.__shootProvider) === 'comfyui-local', `P3S-1: a finished local H3 take offers no "Continue from this take" (no target of its provider) and the model stays local ${JSON.stringify(cont1)}`)
    // The artist's explicit choice instead: pick the cloud continuation model, then the take's clip as the source.
    await PL.page.click(SH + '[data-testid="fw-dock-tab-shot"]', { timeout: 1500 }).catch(() => null)
    await require('./video-pick.cjs')(() => PL.page, '[data-slot="shoot"] ').pickProvider('flux3-managed')
    await PL.page.waitForSelector(SH + '[data-mode="video_continuation"]', { timeout: 3000 }).catch(() => {})
    await PL.page.click(SH + '[data-mode="video_continuation"]', { timeout: 3000 }).catch(() => null)
    await PL.page.waitForSelector(SH + '[data-testid="fsh-cont-src"] input[aria-label="Source clip"]', { timeout: 4000 }).catch(() => {})
    await PL.page.fill(SH + '[data-testid="fsh-cont-src"] input[aria-label="Source clip"]', 'C:/clips/11111111.mp4').catch(() => {})
    await PL.page.waitForFunction(() => document.querySelector('[data-slot="shoot"] [data-testid="fsh-work"]') && document.querySelector('[data-slot="shoot"] [data-testid="fsh-work"]').innerText.includes('Selection'), null, { timeout: 8000 }).catch(() => {})
    await PL.page.waitForTimeout(900)
    const pm = await media()
    const c1 = await cgeo()
    PL.step(pm.length === 1 && pm[0].u === '/media/probe' && pm[0].b.path === 'C:/clips/11111111.mp4', `picking the take as source called the stub /media/probe for that clip, once, and not /media/prepare yet ${JSON.stringify(pm)}`)
    PL.step(c1 && c1.visible && c1.inStage && c1.timeline && c1.previews === 2 && c1.inF === 0 && c1.outF === 119 && c1.selection.startsWith('Selection 5.000 s'), `the classic ContinuationTimeline renders on the stage with IN / OUT frame previews and the probed range ${JSON.stringify(c1)}`)
    PL.step(await PL.page.evaluate(() => document.querySelector('[data-slot="shoot"] [data-mode="video_continuation"]').getAttribute('aria-pressed')) === 'true' && await PL.page.evaluate(() => (e => (e && e.options[e.selectedIndex] ? e.options[e.selectedIndex].dataset.provider : null))(document.querySelector('[data-slot="shoot"] [data-testid="fsh-target"]')) /* w10-video item 1: the Model option names its provider (no Runs on) */) === 'flux3-managed', 'the take\'s clip continues on the FLUX continuation target the artist picked (P3S-1: explicit choice, no switch by Continue from this take)')
    const cSm = await smallText(SH + '[data-testid="fsh-work"]')
    PL.step(cSm && cSm.n > 6 && cSm.bad.length === 0, `every visible text in the continue timeline is at least 12 px and AA ${JSON.stringify(cSm && cSm.bad.slice(0, 6))}`)
    // Geometry of the classic timeline's own controls: the zoom row must not overlap (Fit, presets, slider) and the
    // IN / OUT handles must sit inside the track.
    const zoomRow = await PL.page.evaluate(() => { const w = document.querySelector('[data-slot="shoot"] [data-testid="fsh-work"]'); const fit = [...w.querySelectorAll('button')].find(b => b.textContent.trim() === 'Fit'); const sl = w.querySelector('#film-suite-detail-zoom, [aria-label="Detail window zoom"]')
      const a = fit && fit.getBoundingClientRect(), b = sl && sl.getBoundingClientRect(); const tk = w.querySelector('[aria-label="In frame"]'); const t = tk && tk.parentElement.getBoundingClientRect(); const i = tk && tk.getBoundingClientRect(), o = w.querySelector('[aria-label="Out frame"]').getBoundingClientRect()
      return { fit: a && [Math.round(a.left), Math.round(a.right)], slider: b && [Math.round(b.left), Math.round(b.right)], overlap: Boolean(a && b && a.right > b.left + 1 && b.right > a.left + 1), handlesInside: Boolean(t && i.left >= t.left - 14 && o.right <= t.right + 14) } })
    PL.step(zoomRow.fit && zoomRow.slider && !zoomRow.overlap && zoomRow.handlesInside, `the classic timeline's zoom row does not overlap (Fit vs slider) and its IN / OUT handles sit on the track ${JSON.stringify(zoomRow)}`)
    // fs-inout (E17): the Shoot trim's IN-OUT is the shared sign (was an accent bar + two 32 px pins): tint, dimmed outside, two
    // 12 px grab areas with the |◀ / ▶| cursors on a >= 24 px track, frames still in the sliders' values; the drag tooltip names OUT.
    const trim = await PL.page.evaluate(() => { const w = document.querySelector('[data-slot="shoot"] [data-testid="fsh-work"]'); const q = x => w.querySelector(x), R = e => { if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height } }
      const io = q('[data-testid="fsh-trim-io"]'), gi = q('[data-testid="fsh-trim-io-in"]'), go = q('[data-testid="fsh-trim-io-out"]'), track = io && io.parentElement
      return { state: io && io.dataset.state, band: R(q('[data-testid="fsh-trim-io-band"]')), gi: R(gi), go: R(go), track: R(track), ci: gi && getComputedStyle(gi).cursor, co: go && getComputedStyle(go).cursor, inNow: gi && gi.getAttribute('aria-valuenow'), outNow: go && go.getAttribute('aria-valuenow'), pins: w.querySelectorAll('span.h-8.w-px').length } })
    PL.step(trim.state === 'range' && trim.band && trim.gi && trim.go && Math.round(trim.gi.w) === 12 && Math.round(trim.go.w) === 12 && trim.track.h >= 24 && /^image-set\(.* 8 12, ew-resize$/.test(trim.ci) && /^image-set\(.* 16 12, ew-resize$/.test(trim.co) && trim.inNow === '0' && trim.outNow === '119' && trim.pins === 2,
      `fs-inout: the Shoot trim is the shared IN/OUT sign (${trim.state}; grabs ${trim.gi && Math.round(trim.gi.w)}/${trim.go && Math.round(trim.go.w)} px on a ${trim.track && Math.round(trim.track.h)} px track, |◀ ▶| cursors, frames ${trim.inNow}-${trim.outNow}; only the overview's two view pins remain: ${trim.pins})`)
    if (trim.go) {
      const x = trim.go.l + trim.go.w / 2, y = trim.track.t + trim.track.h / 2
      await PL.page.mouse.move(x, y); await PL.page.mouse.down(); await PL.page.mouse.move(x - 3, y, { steps: 2 }); await PL.page.mouse.move(x - trim.track.w * 0.25, y, { steps: 4 })
      const tip = await PL.page.evaluate(() => { const t = document.querySelector('[data-slot="shoot"] [data-testid="fsh-trim-io-tip"]'); return t ? t.textContent : null })
      await PL.page.mouse.up(); await PL.page.waitForTimeout(250)
      const after = await cgeo()
      PL.step(/^OUT 0:0\d\.\d{3} · \d\.\d{3} s$/.test(tip || '') && after.outF < 119 && after.outF > 60 && after.inF === 0, `fs-inout: dragging the trim's OUT edge shows "${tip}" and moves OUT to frame ${after.outF}`)
      await PL.page.focus(cSH + '[aria-label="Out frame"]'); for (let k = 0; k < 119 - after.outF; k++) await PL.page.keyboard.press('ArrowRight'); await PL.page.waitForTimeout(300)
    }
    await PL.page.fill(SH + '[data-testid="fsh-prompt-input"]', 'Carry on: the camera keeps pushing in')
    await generateEnabled()
    const cNh = await both('shoot-continue')
    PL.step(cNh.scroll && cNh.page && !cNh.offenders.length, `560x900 Continue: no horizontal scroll ${JSON.stringify(cNh.offenders)}`)
    await PL.page.setViewportSize({ width: 560, height: 900 }); await PL.page.waitForTimeout(400)
    const clip560 = await PL.page.evaluate(() => { const w = document.querySelector('[data-slot="shoot"] [data-testid="fsh-work"]'); return [...w.querySelectorAll('*')].filter(e => e.getClientRects().length && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== 'visible').map(e => e.textContent.trim().slice(0, 40)) })
    await PL.page.setViewportSize({ width: 1600, height: 1000 }); await PL.page.waitForTimeout(300)
    PL.step(clip560.length === 0, `560x900 Continue: no text in the timeline is cut off (the IN / OUT readouts wrap instead of truncating) ${JSON.stringify(clip560)}`)
    // The Continue timeline is tall: at 560 the prompt and Generate sit below it and must still be
    // reachable by scrolling and not be covered by the bottom bar (w2-shell: the filmstrip is gone) or the Jobs bar.
    await PL.page.setViewportSize({ width: 560, height: 900 }); await PL.page.waitForTimeout(400)
    const reach560 = await PL.page.evaluate(() => {
      const probe = sel => { const e = document.querySelector(sel); if (!e) return 'missing'; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2
        if (y < 0 || y > innerHeight) return 'off-screen'; const top = document.elementFromPoint(x, y); return top && (top === e || e.contains(top)) ? 'ok' : 'covered by ' + String(top ? (top.className || top.tagName) : 'nothing').slice(0, 40) }
      return { prompt: probe('[data-slot="shoot"] [data-testid="fsh-prompt-input"]'), generate: probe('[data-slot="shoot"] [data-testid="fsh-generate"]') }
    })
    await PL.page.setViewportSize({ width: 1600, height: 1000 }); await PL.page.waitForTimeout(300)
    PL.step(reach560.prompt === 'ok' && reach560.generate === 'ok', `560x900 Continue: the prompt and Generate scroll into view below the tall timeline and nothing covers them ${JSON.stringify(reach560)}`)
    await pressIn(24)
    const c2 = await cgeo()
    PL.step(c2.inF === 24 && c2.outF === 119 && c2.selection.startsWith('Selection 4.000 s'), `moving the IN flag 24 frames in (keyboard) shortens the selection to 4 s ${JSON.stringify(c2)}`)
    const subsA = await PL.page.evaluate(() => window.__fake.shootSubmits.length)
    await PL.page.click(SH + '[data-testid="fsh-generate"]')
    await PL.page.waitForFunction(() => window.__fake.media.some(m => m.url === '/media/prepare'), null, { timeout: 10000 }).catch(() => {})
    await PL.page.waitForTimeout(1200)
    const q1 = await PL.page.evaluate(() => ({ prep: window.__fake.media.filter(m => m.url === '/media/prepare').map(m => m.body), subs: window.__fake.shootSubmits.length, stored: ((window.__storage.console || {}).pending || []).map(e => ({ mode: e.mode, prompt: e.args && e.args.prompt, video: e.args && e.args.input_video, sha: e.parent && e.parent.prepared_sha256, sel: e.continuation_selection && { i: e.continuation_selection.inFrame, o: e.continuation_selection.outFrame } })) }))
    PL.step(q1.prep.length === 1 && q1.prep[0].src === 'C:/clips/11111111.mp4' && q1.prep[0].in_frame === 24 && q1.prep[0].out_frame === 119 && Math.abs(q1.prep[0].start - 1) < 1e-9 && Math.abs(q1.prep[0].end - 5) < 1e-9, `Generate prepared exactly the chosen range (frames 24-119, 1 s to 5 s) through the stub /media/prepare ${JSON.stringify(q1.prep)}`)
    PL.step(q1.subs === subsA, `the queued continuation waits for the FLUX submission interval: no provider submit went out yet ${JSON.stringify({ subs: q1.subs, before: subsA, stored: q1.stored })}`)
    PL.step(await PL.page.locator(SH + '[data-testid="fsh"]').count() === 1 && await PL.page.locator(SH + '[data-testid="fsh-old"]').count() === 0, 'the page module stays the only Shoot view (no old layout)')

    // ---- session 2: a pasted path (first FLUX submit goes out at once) --------
    await fresh()
    await PL.page.click(SH + '[data-mode="video_continuation"]'); await PL.page.waitForTimeout(300)
    PL.step((await cgeo()).empty && await PL.page.locator(SH + '[data-testid="fsh-work"] video').count() === 0, 'Continue with no source: the stage says so and offers no fake timeline')
    await PL.page.fill(SH + '[data-testid="fsh-cont-src"] input[aria-label="Source clip"]', 'C:/clips/src-one.mp4')
    await PL.page.fill(SH + '[data-testid="fsh-prompt-input"]', '  Hold the last look,\n  then push in — "literal".  ')
    await PL.page.waitForFunction(() => window.__fake.media.some(m => m.url === '/media/probe'), null, { timeout: 8000 }).catch(() => {})
    await PL.page.waitForTimeout(800)
    await pressIn(24)
    PL.step((await cgeo()).selection.startsWith('Selection 4.000 s'), 'a pasted path gets the same timeline; trimming the IN flag works')
    await PL.page.evaluate(() => { window.__fake.shootHold = true })
    await generateEnabled()
    await PL.page.click(SH + '[data-testid="fsh-generate"]')
    await PL.page.waitForFunction(() => window.__fake.shootSubmits.length >= 1, null, { timeout: 15000 }).catch(() => {})
    await PL.page.waitForTimeout(1200)
    const sb = await PL.page.evaluate(() => ({ subs: window.__fake.shootSubmits, media: window.__fake.media.map(m => m.url + ':' + (m.body.in_frame ?? '') + '-' + (m.body.out_frame ?? '')) }))
    const sc = sb.subs[0]
    PL.step(sb.subs.length === 1 && sc.mode === 'video_continuation' && sc.args.prompt === '  Hold the last look,\n  then push in — "literal".  '.trim() && sc.args.input_video === 'C:/prepared/src-one-f24-119.mp4' && sc.input_media_sha256 === 'c'.repeat(64) && sb.media.includes('/media/prepare:24-119'), `Generate sent exactly ONE /submit: literal prompt, the prepared clip (frames 24-119) and its hash ${JSON.stringify({ n: sb.subs.length, p: sc && sc.args.prompt, v: sc && sc.args.input_video, media: sb.media })}`)
    PL.step(sb.media.filter(m => m.startsWith('/media/probe')).length >= 1, `the stub /media/probe was used by the timeline and the enqueue guard ${JSON.stringify(sb.media)}`)
    // lease: one workbench, one poll loop while a second mount is open
    await PL.page.evaluate(() => { window.__fake.shootPolls.length = 0; window.__setWithPane(true) })
    await PL.page.waitForTimeout(9500)
    const ls = await PL.page.evaluate(() => { const by = {}; for (const p of window.__fake.shootPolls) (by[p.id] = by[p.id] || []).push(p.at); const gaps = Object.values(by).map(a => a.slice(1).map((t, i) => t - a[i])).flat(); return { polls: window.__fake.shootPolls.length, side: document.querySelectorAll('#side [data-testid="fsh"], #side form, #side [aria-label="In frame"]').length, note: document.querySelectorAll('#side [data-testid="shoot-elsewhere"]').length, gaps, timelines: document.querySelectorAll('[aria-label="In frame"]').length } })
    PL.step(ls.polls >= 1 && ls.side === 0 && ls.note === 1 && ls.timelines === 1 && ls.gaps.every(g => g >= 2000), `with a second Shoot mount open only the hand-off note renders there; one timeline, one poll loop (no job polled twice within a tick) ${JSON.stringify(ls)}`)
    await PL.page.evaluate(() => { window.__setWithPane(false); window.__fake.shootHold = false })
    await PL.page.waitForTimeout(400)

    // ---- session 3: the source is over the limits -----------------------------
    await fresh()
    await PL.page.click(SH + '[data-mode="video_continuation"]'); await PL.page.waitForTimeout(300)
    await PL.page.fill(SH + '[data-testid="fsh-cont-src"] input[aria-label="Source clip"]', 'C:/clips/long-source.mp4')
    await PL.page.fill(SH + '[data-testid="fsh-prompt-input"]', 'Long source test')
    await PL.page.waitForFunction(() => window.__fake.media.some(m => m.url === '/media/probe'), null, { timeout: 8000 }).catch(() => {})
    await PL.page.waitForTimeout(900)
    const lg = await cgeo()
    PL.step(lg.timeline && lg.selection.startsWith('Selection 15.000 s') && lg.inF === 120 && lg.outF === 479, `a 20 s source defaults the selection to its last 15 s ${JSON.stringify(lg)}`)
    await generateEnabled()
    await PL.page.click(SH + '[data-testid="fsh-generate"]')
    await PL.page.waitForSelector(SH + '[data-testid="fsh-preflight"]', { timeout: 8000 }).catch(() => {})
    await PL.page.waitForTimeout(800)
    const pf = await PL.page.evaluate(() => ({ banner: (document.querySelector('[data-slot="shoot"] [data-testid="fsh-preflight"]') || {}).innerText || '', subs: window.__fake.shootSubmits.length }))
    PL.step(/continuation caps at 15 s/.test(pf.banner) && /continuation caps at 50 MB/.test(pf.banner) && pf.banner.includes('Trim last 15 s'), `the classic preflight guard shows on the page for an over-limit source (length and size) with the same action ${JSON.stringify(pf.banner)}`)
    await PL.page.click(SH + '[data-testid="fsh-trim-last"]'); await PL.page.waitForTimeout(1200)
    const tr = await PL.page.evaluate(() => ({ prep: window.__fake.media.filter(m => m.url === '/media/prepare').map(m => m.body), video: document.querySelector('[data-slot="shoot"] [data-testid="fsh-cont-src"] input[aria-label="Source clip"]').value, banner: Boolean(document.querySelector('[data-slot="shoot"] [data-testid="fsh-preflight"]')) }))
    const lastPrep = tr.prep[tr.prep.length - 1]
    PL.step(lastPrep && lastPrep.src === 'C:/clips/long-source.mp4' && Math.abs(lastPrep.start - 5) < 1e-9 && Math.abs(lastPrep.end - 20) < 1e-9 && tr.video.includes('long-source-f') && !tr.banner, `Trim last 15 s calls the stub /media/prepare for the final 15 s; the source becomes the prepared clip and the notice clears ${JSON.stringify({ lastPrep, video: tr.video, banner: tr.banner })}`)

    // ---- session 4: Open in Shoot (Media) -------------------------------------
    await fresh()
    await PL.page.click('[data-testid="film-suite-media-tab"]'); await PL.page.waitForSelector('[data-testid="film-suite-media"] [data-testid="media-tile"][data-kind="video"]', { timeout: 8000 }).catch(() => {})
    await PL.page.click('[data-testid="film-suite-media"] [data-testid="media-tile"][data-kind="video"]'); await PL.page.waitForTimeout(300)
    await PL.page.click('[data-testid="film-suite-media"] [data-testid="media-open-shoot"]'); await PL.page.waitForTimeout(700)
    const om = await PL.page.evaluate(() => ({ state: (document.querySelector('[data-slot="shoot"] [data-testid="fsh-box"]') || { dataset: {} }).dataset.state, btn: document.querySelectorAll('[data-slot="shoot"] [data-testid="fsh-continue-take"]').length, showing: (document.querySelector('[data-slot="shoot"] [data-testid="fsh-showing"]') || {}).textContent || '' }))
    // Shoot P1b: the viewer bar names it "Video from Media".
    PL.step(om.state === 'media' && om.btn === 0 && /video from Media/i.test(om.showing), `Open in Shoot for a video this workspace holds no file for shows its poster and offers no dead Continue button ${JSON.stringify(om)}`)
    await PL.page.fill(SH + '[data-testid="fsh-prompt-input"]', 'seed a take for the Media step')
    await generateEnabled()
    await PL.page.click(SH + '[data-testid="fsh-generate"]')
    await waitDone()
    await PL.page.click('[data-testid="film-suite-media-tab"]'); await PL.page.waitForSelector('[data-testid="film-suite-media"] [data-testid="media-tile"][data-kind="video"]', { timeout: 8000 }).catch(() => {})
    await PL.page.click('[data-testid="film-suite-media"] [data-testid="media-tile"][data-kind="video"]'); await PL.page.waitForTimeout(300)
    await PL.page.click('[data-testid="film-suite-media"] [data-testid="media-open-shoot"]'); await PL.page.waitForTimeout(700)
    const provBefore = await PL.page.evaluate(() => (e => (e && e.options[e.selectedIndex] ? e.options[e.selectedIndex].dataset.provider : null))(document.querySelector('[data-slot="shoot"] [data-testid="fsh-target"]')))
    await PL.page.click(SH + '[data-testid="fw-dock-tab-take"]', { timeout: 1500 }).catch(() => null); await PL.page.waitForTimeout(150) // w3-video: Continue sits in the Take tab
    const om2 = await PL.page.evaluate(() => ({ state: (document.querySelector('[data-slot="shoot"] [data-testid="fsh-box"]') || { dataset: {} }).dataset.state, btn: document.querySelectorAll('[data-slot="shoot"] [data-testid="fsh-continue-take"]').length }))
    PL.step(om2.state === 'done' && om2.btn === 1, `Open in Shoot for a take this workspace holds plays it and offers "Continue from this take" ${JSON.stringify(om2)}`)
    await PL.page.evaluate(() => { window.__fake.media.length = 0 })
    await PL.page.click(SH + '[data-testid="fsh-continue-take"]'); await PL.page.click(SH + '[data-testid="fw-dock-tab-shot"]', { timeout: 1500 }).catch(() => null); await PL.page.waitForTimeout(1200)
    const provAfter = await PL.page.evaluate(() => (e => (e && e.options[e.selectedIndex] ? e.options[e.selectedIndex].dataset.provider : null))(document.querySelector('[data-slot="shoot"] [data-testid="fsh-target"]')))
    PL.step(provBefore && provAfter === provBefore, `P3S-1: Continue from this take keeps the take's own provider (${provBefore} -> ${provAfter})`)
    const om3 = await cgeo(), pr3 = await media()
    PL.step(om3 && om3.timeline && pr3.length >= 1 && pr3[0].u === '/media/probe' && /^C:\/clips\/1111/.test(pr3[0].b.path), `continuing from the Media-opened take probes it and renders the timeline ${JSON.stringify({ sel: om3 && om3.selection, probes: pr3.length })}`)
    await PL.page.click(SH + '[data-mode="text_to_video"]'); await PL.page.waitForTimeout(300)
    PL.step(await PL.page.locator(SH + '[data-testid="fsh-work"]').count() === 0 && await PL.page.locator(SH + '[data-testid="fsh-box"]').count() === 1, 'leaving Continue for Text restores the player stage (no stale editor)')
  })
