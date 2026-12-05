'use strict'
// Film Suite page-live section Wan (run alone with --only Wan).
// Moved verbatim out of film-suite-page-live.cjs; harness names resolve through PL.
module.exports = PL => async () => {
    const SH = '[data-slot="shoot"] ', IM = '[data-slot="image"] ', MD = '[data-testid="film-suite-media"] '
    const WSHOTS = process.env.WAN_SHOTS || PL.SHOTS
    const wshot = async name => { await PL.vocabRecord(name); if (WSHOTS) { PL.fs.mkdirSync(WSHOTS, { recursive: true }); await PL.page.screenshot({ path: PL.path.join(WSHOTS, name + '.png') }) } }
    const tap = sel => PL.page.click(sel, { timeout: 3000 }).catch(() => null)
    const fillIn = (sel, v) => PL.page.fill(sel, v, { timeout: 3000 }).catch(() => null)
    const choose = (sel, v) => require('./video-pick.cjs')(() => PL.page, '[data-slot="shoot"] ').choose(sel, v) // lane w10-video: Model + Mode
    await PL.page.setViewportSize({ width: 1600, height: 1000 })
    await PL.page.evaluate(() => {
      if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false; window.__storage['filmSuite.shoot.sections'] = { generation: true } /* lane w10-video: sections start collapsed; this section works inside Generation */ }
      if (window.__fake) { window.__fake.shootJobs = {}; window.__fake.shootSubmits = [] }
    })
    PL.shootLive = true
    // Lane p5-vid (VID-020, class c): on the REAL catalog Wan 3.0 is not offered: no Cloud · paid group, no GMI option.
    PL.paidCatalog = false
    await PL.install('full')
    await PL.decideNoProject()
    await PL.page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
    const realProvs = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-target"] optgroup')].map(g => g.label + ':' + [...g.querySelectorAll('option')].map(o => o.dataset.provider + '=' + o.textContent).join('|')), SH)
    PL.step(realProvs.length === 1 && /^Local:/.test(realProvs[0]) && !realProvs.join(' ').includes('gmi-cloud') && !realProvs.join(' ').includes('Wan 3.0') && !realProvs.join(' ').includes('Cloud · paid'), `WAN (p5-vid): the real catalog offers no Wan 3.0 and no Cloud · paid group ${JSON.stringify(realProvs)}`)
    // The kept GMI form logic below runs on the test-only paid fixture (checks/lib/paid-fixture.cjs).
    PL.paidCatalog = true
    await PL.install('full')
    await PL.decideNoProject() // project dialog is suite-level now (was the in-Shoot chooser)
    await PL.page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
    await PL.page.evaluate(() => {
      window.__picks = []; window.__pickList = null
      window.hermesDesktop.selectPaths = async o => { window.__picks.push(o); return window.__pickList || [] }
      const c = document.createElement('canvas'); c.width = 96; c.height = 64; const g = c.getContext('2d'); g.fillStyle = '#4a8'; g.fillRect(0, 0, 96, 64)
      const url = c.toDataURL('image/png'); window.hermesDesktop.readFileDataUrl = async () => url
      // w39-p4-sdk: a picked picture outside the folders granted to Continuo (ctx.files) is previewed through the
      // plugin's own POST /media/thumb, which reads only inside the approved folders the request names.
      const S = window.__fake, prev = window.fakeRest
      S.wanThumbs = []
      window.fakeRest = async (u, opts = {}) => {
        const body = opts.body || {}
        if (u === '/media/thumb' && String(body.path || '').startsWith('D:/wan/')) {
          S.wanThumbs.push(body.path)
          if (!(body.approved_roots || []).includes('D:/wan')) { const e = new Error('403: {"error":"outside every approved root"}'); e.statusCode = 403; throw e }
          return { data_url: url }
        }
        return prev(u, opts)
      }
    })
    const why = () => PL.page.evaluate(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return { disabled: (g.disabled || g.getAttribute('aria-disabled') === 'true'), why: document.querySelector(s + '[data-testid="fsh-generate-why"]').textContent } }, SH) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
    const slots = () => PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-slot"]')].map(e => ({ id: e.dataset.slotId, name: (e.querySelector('.fsh-slot-name') || {}).textContent || '', count: (e.querySelector('[data-testid="fsh-slot-count"]') || {}).textContent || '', items: [...e.querySelectorAll('[data-testid="fsh-slot-item"]')].map(i => i.dataset.path) })), SH)
    const items = async id => ((await slots()).find(x => x.id === id) || { items: [] }).items
    const slotSel = id => SH + `[data-testid="fsh-slot"][data-slot-id="${id}"] `
    const itemSel = (id, p) => slotSel(id) + `[data-testid="fsh-slot-item"][data-path="${p}"] `
    // F3b M-A: reference tiles carry one ⋯ button (Remove lives in it); frames and lines keep their ✕.
    const removeItem = async (id, p) => { const sel = itemSel(id, p); if (await PL.page.locator(sel + '[data-testid="fsh-slot-remove"]').count()) return tap(sel + '[data-testid="fsh-slot-remove"]'); await tap(sel + '[data-testid="fsh-slot-menu"]'); await PL.page.waitForTimeout(120); await tap(sel + '[data-testid="fsh-slot-drop"]') }
    const subs = () => PL.page.evaluate(() => window.__fake.shootSubmits.length)
    const lastSub = () => PL.page.evaluate(() => { const a = window.__fake.shootSubmits; return a[a.length - 1] || null })
    const settings = () => PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-settings"] [data-testid^="fsh-ctl-"]')].map(e => ({ id: e.dataset.testid.slice(8), tag: e.tagName.toLowerCase(), type: e.type || '', label: e.getAttribute('aria-label'), value: e.type === 'checkbox' ? e.checked : e.value, min: e.getAttribute('min'), max: e.getAttribute('max'), options: e.tagName === 'SELECT' ? [...e.options].map(o => o.value + '=' + o.textContent) : null, placeholder: e.getAttribute('placeholder') || '' })), SH)
    const ctl = id => SH + `[data-testid="fsh-ctl-${id}"]`
    // Lane w10-video items 1-2 (board E10): no Runs on select. comfyui-local here always meant H3 text to video (its first target before
    // H3 became one model with Mode Frames | References | Text), so it is picked by that target; the cloud providers by their Model entry.
    const provider = async id => { if (id === 'comfyui-local') await require('./video-pick.cjs')(() => PL.page, SH).pickTarget('minimax-h3-t2v'); else await choose(SH + '[data-testid="fsh-provider"]', id); await PL.page.waitForTimeout(600) }
    const enabled = () => PL.page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, SH, { timeout: 5000 }).catch(() => {}) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
    const stored = () => PL.page.evaluate(() => { const c = window.__storage.console || {}; return { roots: c.approvedRoots || [], audit: (c.mediaAudit || []).map(e => e.action + ' ' + e.root), provider: c.selectedProviderId } })
    const wanLook = () => PL.page.evaluate(s => {
      const parse = c => { let m = c.match(/rgba?\(([^)]+)\)/); if (m) { const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1] }
        m = c.match(/color\(srgb ([^)]+)\)/); if (m) { const p = m[1].split(/[ /]+/).filter(Boolean).map(Number); return [p[0] * 255, p[1] * 255, p[2] * 255, p.length > 3 ? p[3] : 1] } return null }
      const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
      const over = (t, u) => [0, 1, 2].map(i => t[i] * t[3] + u[i] * (1 - t[3]))
      const ratio = el => { const layers = []; for (let n = el; n; n = n.parentElement) { const bg = parse(getComputedStyle(n).backgroundColor); if (bg && bg[3] > 0) { layers.push(bg); if (bg[3] >= 1) break } }
        let base = [23, 25, 27]; for (const l of layers.reverse()) base = over(l, base); const fgc = parse(getComputedStyle(el).color); if (!fgc) return 0; const fg = over(fgc, base); const a = lum(fg), b = lum(base); return Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100 }
      const ctx = document.createElement('canvas').getContext('2d')
      const secs = ['[data-testid="fsh-media"]', '[data-testid="fsh-settings"]', '[data-testid="fsh-prompt"]'].map(x => document.querySelector(s + x)).filter(Boolean)
      const bad = [], clipped = [], small = [], selects = []; let n = 0
      for (const sec of secs) { const R = sec.getBoundingClientRect()
        for (const e of sec.querySelectorAll('*')) {
          if (e.closest('[hidden], style, option') || !e.getClientRects().length) continue
          const r = e.getBoundingClientRect(), cs = getComputedStyle(e)
          const hasText = [...e.childNodes].some(t => t.nodeType === 3 && t.textContent.trim())
          if ((hasText || /^(INPUT|SELECT|TEXTAREA|BUTTON|IMG)$/.test(e.tagName)) && (r.left < R.left - 1 || r.right > R.right + 1)) clipped.push({ t: (e.textContent || e.getAttribute('aria-label') || e.tagName).trim().slice(0, 30), why: 'outside its section', l: Math.round(r.left), r: Math.round(r.right), sec: [Math.round(R.left), Math.round(R.right)] })
          if (hasText && e.tagName !== 'TEXTAREA') {
            n += 1
            if (e.scrollWidth > e.clientWidth + 1 && cs.overflowX !== 'visible') clipped.push({ t: e.textContent.trim().slice(0, 30), why: 'cut', sw: e.scrollWidth, cw: e.clientWidth })
            const px = parseFloat(cs.fontSize), c = ratio(e)
            if (!(e.closest('button') && e.closest('button').disabled) && (px < __typeFloor || c < 4.5)) bad.push({ t: e.textContent.trim().slice(0, 20), px, c })
          }
          if (e.tagName === 'BUTTON' && (r.width < 24 || r.height < 24)) small.push({ t: (e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 16), w: Math.round(r.width), h: Math.round(r.height) })
          if (e.tagName === 'SELECT') { ctx.font = cs.font; const text = e.options[e.selectedIndex] ? e.options[e.selectedIndex].text : ''; const need = Math.ceil(ctx.measureText(text).width), room = Math.floor(e.clientWidth - parseFloat(cs.paddingLeft) - 18); if (need > room) selects.push({ text, need, room }) }
        }
      }
      return { n, bad: bad.slice(0, 6), clipped: clipped.slice(0, 6), small: small.slice(0, 6), selects }
    }, SH)

    // a) E10 (lane w10-video): no Runs on; the Model list has Local first and Cloud · paid, names only, and Wan 3.0 runs on GMI Cloud.
    const provs = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-target"] optgroup')].map(g => g.label + ':' + [...g.querySelectorAll('option')].map(o => o.dataset.provider + '=' + o.textContent).join('|')), SH)
    const noRunsOn = await PL.page.locator(SH + '[data-testid="fsh-provider"]').count() === 0
    PL.step(noRunsOn && /^Local:/.test(provs[0] || '') && provs.some(g => /^Cloud · paid:/.test(g) && g.includes('gmi-cloud=Wan 3.0')) && !provs.join(' ').includes('This PC'), `WAN: no Runs on; Model groups Local first and Cloud · paid with Wan 3.0 on GMI Cloud ${JSON.stringify(provs)}`)

    // b) H3 through the same renderer: its 4 controls, no media slots, the same args as before.
    await provider('comfyui-local')
    const h3f = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-settings"] input, ' + s + '[data-testid="fsh-settings"] select, ' + s + '[data-testid="fsh-settings"] textarea')].map(e => e.getAttribute('aria-label') + '=' + (e.type === 'checkbox' ? e.checked : e.value)), SH)
    // Shoot P1a: settings render grouped as chips (numbers/lists), then the seed row, switches, text fields; catalog order within each group.
    // F3b correction 1: Megapixels has one catalog option, so it is model-fixed: lock + full text, no select.
    // p12-vid VID-005 (src/shoot/parts/size-tier-label.js): the fixed size is shown by its official name, Native · 0.98 MP (the sent value stays megapixels: 1).
    const h3fixed = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-settings"] .fw-fixed')].map(e => e.dataset.testid + '=' + e.textContent + (e.querySelector('svg') ? '+lock' : '')), SH)
    PL.step(JSON.stringify(h3f) === '["Duration (s)=5","Aspect=16:9 (Widescreen)","Seed=1"]' && JSON.stringify(h3fixed) === '["fsh-ctl-megapixels=Native · 0.98 MP+lock"]', `WAN: H3 still renders exactly its 4 catalog controls with their defaults (Megapixels fixed) ${JSON.stringify([h3f, h3fixed])}`)
    PL.step(await PL.page.locator(SH + '[data-testid="fsh-slots"]').count() === 0 && await PL.page.locator(SH + '[data-testid="fsh-privacy"]').count() === 0, 'WAN: H3 shows no picture or clip slots and no upload line')
    const H3P = '  H3 regression take  '
    await fillIn(SH + '[data-testid="fsh-prompt-input"]', H3P)
    await enabled()
    await tap(SH + '[data-testid="fsh-generate"]')
    await PL.page.waitForFunction(() => window.__fake.shootSubmits.length === 1, null, { timeout: 8000 }).catch(() => {})
    const h3b = await lastSub()
    PL.step(h3b && h3b.provider_id === 'comfyui-local' && h3b.target_id === 'minimax-h3-t2v' && JSON.stringify(h3b.args) === JSON.stringify({ prompt: 'H3 regression take', duration_seconds: 5, seed: 1, aspect_ratio: '16:9 (Widescreen)', megapixels: 1 }), `WAN: H3 sends exactly the args it sent before (keys, order, values) ${JSON.stringify(h3b && h3b.args)}`)
    await PL.page.waitForFunction(() => Object.values(window.__fake.shootJobs).every(j => j.state !== 'running'), null, { timeout: 20000 }).catch(() => {})

    // c) GMI Cloud: Wan 3.0, health copy.
    await provider('gmi-cloud')
    const model = await PL.page.evaluate(s => { const t = document.querySelector(s + '[data-testid="fsh-target"]'); const h = document.querySelector(s + '[data-testid="fsh-health"]'); return { value: t && t.value, text: t && t.options[t.selectedIndex] ? t.options[t.selectedIndex].text : '', health: h && h.textContent, title: h && h.title } }, SH)
    PL.step(model.value === 'wan3-video' && model.text === 'Wan 3.0', `WAN: Model shows Wan 3.0 ${JSON.stringify(model)}`)
    PL.step(model.health === '' && model.title === 'GMI Cloud answered · not rendered', `WAN: health says what was checked and that nothing was rendered ${JSON.stringify(model)}`)
    PL.step((await PL.page.inputValue(SH + '[data-testid="fsh-prompt-input"]')) === '', 'WAN: Wan has its own prompt draft (the H3 prompt is not carried over)')
    PL.step(await PL.page.locator(SH + '[data-testid="fsh-start"]').count() === 0, 'WAN: no FLUX mode switch for Wan')

    // d) Settings from the catalog: labels, limits, defaults, order.
    const s1 = await settings()
    const byId = Object.fromEntries(s1.map(x => [x.id, x]))
    // Shoot P1a: grouped chip order (chips, seed row, switches, Avoid); catalog order within each group.
    // Shoot P1b: the switch reads as in the sketch ("Rewrite prompt for the model").
    PL.step(s1.map(x => x.id).join() === 'duration_seconds,resolution,ratio,seed,prompt_extend,negative_prompt' && s1.map(x => x.label).join('|') === 'Duration (s)|Resolution|Aspect|Seed|Rewrite prompt for the model|Avoid', `WAN: the settings are the catalog's controls, in its order, with the artist's labels ${JSON.stringify(s1.map(x => x.id + '=' + x.label))}`)
    PL.step(byId.duration_seconds && byId.duration_seconds.type === 'number' && byId.duration_seconds.min === '2' && byId.duration_seconds.max === '30' && byId.duration_seconds.value === '5', `WAN: Duration is a number 2..30, default 5 ${JSON.stringify(byId.duration_seconds)}`)
    PL.step(byId.resolution && JSON.stringify(byId.resolution.options) === '["480P=480P","720P=720P","1080P=1080P"]' && byId.resolution.value === '720P', `WAN: Resolution 480P/720P/1080P, default 720P ${JSON.stringify(byId.resolution)}`)
    // F-A + correction 1: the six catalog ratios, grouped Landscape / Square / Portrait / Other (catalog order inside a group).
    const ratioGroups = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-ctl-ratio"] optgroup')].map(g => g.label + ':' + [...g.children].map(o => o.value).join(',')), SH)
    PL.step(byId.ratio && byId.ratio.options.length === 6 && JSON.stringify(byId.ratio.options) === '["16:9=16:9","4:3=4:3","1:1=1:1","9:16=9:16","3:4=3:4","adaptive=Adaptive"]' && JSON.stringify(ratioGroups) === '["Landscape:16:9,4:3","Square:1:1","Portrait:9:16,3:4","Other:adaptive"]' && byId.ratio.value === 'adaptive', `WAN: Aspect offers the six ratios grouped by shape, default Adaptive ${JSON.stringify([byId.ratio, ratioGroups])}`)
    PL.step(byId.seed && byId.seed.min === '0' && byId.seed.max === '2147483647' && byId.seed.value === '' && byId.seed.placeholder === 'Random', `WAN: Seed 0..2147483647, empty = random ${JSON.stringify(byId.seed)}`)
    PL.step(byId.prompt_extend && byId.prompt_extend.type === 'checkbox' && byId.prompt_extend.value === false && byId.negative_prompt && byId.negative_prompt.tag === 'textarea', `WAN: "Let Wan rewrite the prompt" is off by default; Avoid is a text box ${JSON.stringify([byId.prompt_extend, byId.negative_prompt])}`)

    // e) Media slots from the catalog, only for Wan; the upload line.
    const sl = await slots()
    // Shoot P1b: the clip slot uses the sketch's words ("Clip to continue or edit").
    PL.step(JSON.stringify(sl.map(x => x.id + '=' + x.name)) === JSON.stringify(['first_frame=Opening frame', 'last_frame=Closing frame', 'reference_images=References', 'reference_videos=Reference clips', 'input_video=Clip to continue or edit', 'audio=Sound']), `WAN: six slots from the catalog, named for the artist ${JSON.stringify(sl.map(x => x.id + '=' + x.name))}`)
    // Shoot P1b: References and Reference clips share one row with the counter "x of 10 pictures · y of 5 clips".
    PL.step(sl.length === 6 && sl[2].count === '0 of 10 pictures' && sl[3].count === '0 of 5 clips' && sl[0].count === '' && sl[5].count === '', `WAN: References count to 10, Reference clips to 5 ${JSON.stringify(sl.map(x => x.count))}`)
    const priv = await PL.page.evaluate(s => { const p = document.querySelector(s + '[data-testid="fsh-privacy"]'); const m = document.querySelector(s + '[data-testid="fsh-media"]'); return p ? { text: p.textContent, visible: p.getClientRects().length > 0, inMedia: Boolean(m && m.contains(p)) } : null }, SH)
    // Shoot P1b: the upload note is said once at the head of the section, in the sketch's words.
    PL.step(priv && priv.text === 'Uploaded to GMI Cloud for each take' && priv.visible && priv.inMedia, `WAN: the upload line sits with the media slots ${JSON.stringify(priv)}`)

    // f) Generate off with a named reason: no prompt and no media.
    const w0 = await why()
    PL.step(w0.disabled && w0.why === '', `WAN: Generate is off and says why (no prompt, no media) ${JSON.stringify(w0)}`)

    // g) References: native picker, three pictures, their folder approved.
    await PL.page.evaluate(() => { window.__picks = []; window.__pickList = ['D:/wan/ref-a.png', 'D:/wan/ref-b.png', 'D:/wan/ref-c.png'] })
    await tap(slotSel('reference_images') + '[data-testid="fsh-slot-add"]')
    await PL.page.waitForTimeout(600)
    const pk = await PL.page.evaluate(() => window.__picks)
    // w39-p4-sdk: the SDK's open dialog (ctx.os.pickOpenPath) takes one file; "Add…" opens it again after each pick
    // (title "· N chosen") until the person cancels: three pictures = three dialogs and the cancelled fourth.
    PL.step(pk.length === 4 && pk.every(p => p.multiple === false && JSON.stringify(p.filters[0].extensions) === '["png","jpg","jpeg","webp"]') && JSON.stringify(pk.map(p => p.title)) === JSON.stringify(['Choose files for References', 'Choose files for References · 1 chosen', 'Choose files for References · 2 chosen', 'Choose files for References · 3 chosen']), `WAN: "Add…" on References opens the one-file picker again after each picture until cancelled ${JSON.stringify(pk.map(p => p.title))}`)
    PL.step(JSON.stringify(await items('reference_images')) === '["D:/wan/ref-a.png","D:/wan/ref-b.png","D:/wan/ref-c.png"]' && (await slots())[2].count === '3 of 10 pictures', `WAN: the three pictures are References, in pick order ${JSON.stringify(await items('reference_images'))}`)
    // Shoot P1b: references are compact numbered tiles (sketch: ~44-52 px) so the inspector fits; the >= 100 px rule now
    // applies to the opening / closing pair (measured in i), References need a real picture of at least 48 px.
    const thumbs = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-slot"][data-slot-id="reference_images"] [data-testid="fsh-slot-item"] img')].map(i => i.naturalWidth > 0 && i.getBoundingClientRect().width >= 48), SH)
    PL.step(thumbs.length === 3 && thumbs.every(Boolean), `WAN: each reference shows its picture as a thumbnail ${JSON.stringify(thumbs)}`)
    await PL.page.waitForFunction(() => ((window.__storage.console || {}).approvedRoots || []).includes('D:/wan'), null, { timeout: 4000 }).catch(() => {})
    const st1 = await stored()
    PL.step(st1.roots.includes('D:/wan') && st1.audit.includes('added D:/wan'), `WAN: the pictures' folder becomes one of your folders (like Music does), with an "added" entry ${JSON.stringify(st1)}`)
    await enabled()
    const w1 = await why()
    PL.step(!w1.disabled && w1.why === '', `WAN: pictures alone are enough to Generate ${JSON.stringify(w1)}`)

    // h) Reorder, remove. Shoot P1b: Move earlier / later live in each item's ⋯ menu, so the menu is opened first.
    const viaMenu = async (sel, testid) => { await tap(sel + '[data-testid="fsh-slot-menu"]'); await PL.page.waitForTimeout(120); await tap(sel + '[data-testid="' + testid + '"]'); await PL.page.waitForTimeout(150) }
    await viaMenu(itemSel('reference_images', 'D:/wan/ref-a.png'), 'fsh-slot-down')
    PL.step(JSON.stringify(await items('reference_images')) === '["D:/wan/ref-b.png","D:/wan/ref-a.png","D:/wan/ref-c.png"]', `WAN: › moves a reference later ${JSON.stringify(await items('reference_images'))}`)
    await viaMenu(itemSel('reference_images', 'D:/wan/ref-c.png'), 'fsh-slot-up')
    PL.step(JSON.stringify(await items('reference_images')) === '["D:/wan/ref-b.png","D:/wan/ref-c.png","D:/wan/ref-a.png"]', `WAN: ‹ moves a reference earlier ${JSON.stringify(await items('reference_images'))}`)
    const ends = await PL.page.evaluate(s => { const it = [...document.querySelectorAll(s + '[data-testid="fsh-slot"][data-slot-id="reference_images"] [data-testid="fsh-slot-item"]')]; return it.length ? { firstUp: it[0].querySelector('[data-testid="fsh-slot-up"]').disabled, lastDown: it[it.length - 1].querySelector('[data-testid="fsh-slot-down"]').disabled } : null }, SH)
    PL.step(ends && ends.firstUp && ends.lastDown, `WAN: the first cannot move earlier, the last cannot move later ${JSON.stringify(ends)}`)
    await removeItem('reference_images', 'D:/wan/ref-a.png')
    PL.step(JSON.stringify(await items('reference_images')) === '["D:/wan/ref-b.png","D:/wan/ref-c.png"]' && (await slots())[2].count === '2 of 10 pictures', `WAN: Remove (⋯ menu, M-A) removes that reference only ${JSON.stringify(await items('reference_images'))}`)

    // i) Role menu: a reference becomes the opening / closing frame.
    // Shoot P1b: no native select for roles; "Use as" is a group of menu items inside the ⋯ menu (value = data-role).
    const roleOpts = await PL.page.evaluate(s => { const r = document.querySelector(s + '[data-testid="fsh-slot"][data-slot-id="reference_images"] [data-testid="fsh-slot-role"]'); return r ? [...r.querySelectorAll('[data-role]')].map(o => o.dataset.role + '=' + o.textContent) : null }, SH)
    const useAs = async (sel, role) => { await tap(sel + '[data-testid="fsh-slot-menu"]'); await PL.page.waitForTimeout(120); await tap(sel + '[data-testid="fsh-slot-role"] [data-role="' + role + '"]') }
    PL.step(JSON.stringify(roleOpts) === '["first_frame=Opening frame","last_frame=Closing frame","reference_images=Reference"]', `WAN: a picture's role menu offers Opening frame, Closing frame, Reference ${JSON.stringify(roleOpts)}`)
    await useAs(itemSel('reference_images', 'D:/wan/ref-c.png'), 'first_frame'); await PL.page.waitForTimeout(200)
    // Shoot P1b: the pair thumbnails keep the >= 100 px rule of the old slot thumbnails.
    const pairW = await PL.page.evaluate(s => { const i = document.querySelector(s + '[data-testid="fsh-slot"][data-slot-id="first_frame"] [data-testid="fsh-slot-item"]'); return i ? Math.round(i.getBoundingClientRect().width) : 0 }, SH)
    PL.step(pairW >= 100, `WAN: the opening frame shows as a thumbnail of at least 100 px ${pairW}`)
    PL.step(JSON.stringify(await items('first_frame')) === '["D:/wan/ref-c.png"]' && JSON.stringify(await items('reference_images')) === '["D:/wan/ref-b.png"]', `WAN: "Opening frame" moves the picture out of References ${JSON.stringify([await items('first_frame'), await items('reference_images')])}`)
    await useAs(itemSel('reference_images', 'D:/wan/ref-b.png'), 'first_frame'); await PL.page.waitForTimeout(200)
    PL.step(JSON.stringify(await items('first_frame')) === '["D:/wan/ref-b.png"]' && JSON.stringify(await items('reference_images')) === '["D:/wan/ref-c.png"]', `WAN: a taken opening frame hands its picture back to References (nothing is lost) ${JSON.stringify([await items('first_frame'), await items('reference_images')])}`)
    await useAs(itemSel('reference_images', 'D:/wan/ref-c.png'), 'last_frame'); await PL.page.waitForTimeout(200)
    PL.step(JSON.stringify(await items('last_frame')) === '["D:/wan/ref-c.png"]' && JSON.stringify(await items('reference_images')) === '[]', `WAN: "Closing frame" works the same way ${JSON.stringify([await items('last_frame'), await items('reference_images')])}`)

    // j) Pasted paths; a file of the wrong kind is refused by name.
    // Shoot P1b: path fields are hidden until "Paths…" is pressed (they are not always shown).
    PL.step(await PL.page.locator(SH + '[data-testid="fsh-slot-path"]').count() === 0, 'WAN: no path fields until Paths… is pressed')
    await tap(SH + '[data-testid="fsh-paths"]'); await PL.page.waitForTimeout(150)
    await fillIn(slotSel('reference_videos') + '[data-testid="fsh-slot-path"]', 'D:/wan/move.mp4'); await PL.page.press(slotSel('reference_videos') + '[data-testid="fsh-slot-path"]', 'Enter').catch(() => {}); await PL.page.waitForTimeout(300)
    PL.step(JSON.stringify(await items('reference_videos')) === '["D:/wan/move.mp4"]', `WAN: a pasted path lands in Reference clips ${JSON.stringify(await items('reference_videos'))}`)
    await fillIn(slotSel('audio') + '[data-testid="fsh-slot-path"]', 'D:/wan/x.png'); await PL.page.press(slotSel('audio') + '[data-testid="fsh-slot-path"]', 'Enter').catch(() => {}); await PL.page.waitForTimeout(300)
    const refused = await PL.page.evaluate(s => (document.querySelector(s + '[data-testid="fsh-issue"]') || {}).textContent || '', SH)
    PL.step(JSON.stringify(await items('audio')) === '[]' && refused === 'x.png is not an MP3 or WAV file.', `WAN: a picture is refused for Sound, by name ${JSON.stringify(refused)}`)
    await fillIn(slotSel('audio') + '[data-testid="fsh-slot-path"]', 'D:/wan/song.wav'); await PL.page.press(slotSel('audio') + '[data-testid="fsh-slot-path"]', 'Enter').catch(() => {}); await PL.page.waitForTimeout(300)
    PL.step(JSON.stringify(await items('audio')) === '["D:/wan/song.wav"]', `WAN: a WAV is accepted for Sound ${JSON.stringify(await items('audio'))}`)

    // k) "Rewrite prompt for the model" changes the promise under the prompt.
    // F3b correction 4: no "Sent word for word" copy any more. Literal is the quiet default
    // (the promise is the counter's tooltip); a rewrite is a real state and shows on the counter row.
    const litT = () => PL.page.getAttribute(SH + '[data-testid="fsh-literal"]', 'title').catch(() => '')
    const cntT = () => PL.page.getAttribute(SH + '[data-testid="fsh-count"]', 'title').catch(() => '')
    const lit0 = await PL.page.textContent(SH + '[data-testid="fsh-literal"]', { timeout: 500 }).catch(() => ''); const lit0c = await cntT()
    await tap(ctl('prompt_extend')); await PL.page.waitForTimeout(150)
    const lit1 = await PL.page.textContent(SH + '[data-testid="fsh-literal"]').catch(() => ''); const lit1t = await litT(); const lit1c = await cntT()
    await tap(ctl('prompt_extend')); await PL.page.waitForTimeout(150)
    const lit2 = await PL.page.textContent(SH + '[data-testid="fsh-literal"]', { timeout: 500 }).catch(() => '')
    const prose = await PL.page.evaluate(s => /Sent word for word/.test(document.querySelector(s + '[data-testid="fsh-settings"]')?.closest('.fsh')?.innerText || ''), SH)
    PL.step(lit0 === '' && lit0c === 'Sent word for word' && lit1 === 'GMI Cloud may rewrite it' && /^GMI Cloud may rewrite this prompt/.test(lit1t) && !lit1c && lit2 === '' && !prose, `WAN: no literal-prompt copy; the rewrite state shows only while "Let Wan rewrite the prompt" is on ${JSON.stringify([lit0, lit0c, lit1, lit2, prose])}`)

    // l) A limit: Duration 31 is refused with a reason.
    await fillIn(ctl('duration_seconds'), '31'); await PL.page.waitForTimeout(200)
    const w2 = await why(), inv = await PL.page.getAttribute(ctl('duration_seconds'), 'aria-invalid').catch(() => null)
    PL.step(w2.disabled && w2.why === 'Duration (s) must be a whole number from 2 to 30' && inv === 'true', `WAN: 31 s is over the limit: Generate is off and says so ${JSON.stringify({ ...w2, inv })}`)
    await fillIn(ctl('duration_seconds'), '8'); await PL.page.waitForTimeout(200)
    PL.step(!(await why()).disabled, 'WAN: 8 s is fine again')

    // m) Health not ready -> named reason; switching models keeps the Wan draft.
    await PL.page.evaluate(() => { window.__fake.healthBad = 'gmi-cloud' })
    await provider('flux3-managed')
    PL.step((await PL.page.inputValue(SH + '[data-testid="fsh-prompt-input"]')) === '' && await PL.page.locator(SH + '[data-testid="fsh-slots"]').count() === 0, 'WAN: Nous shows its own (empty) prompt and no media slots')
    await provider('gmi-cloud')
    await PL.page.waitForTimeout(500)
    const w3 = await why()
    PL.step(w3.disabled && w3.why === 'Provider unavailable', `WAN: when GMI Cloud does not answer, Generate is off and says so ${JSON.stringify(w3)}`)
    const kept = { refs: await items('first_frame'), clip: await items('reference_videos'), dur: await PL.page.inputValue(ctl('duration_seconds')).catch(() => '') }
    PL.step(JSON.stringify(kept) === JSON.stringify({ refs: ['D:/wan/ref-b.png'], clip: ['D:/wan/move.mp4'], dur: '8' }), `WAN: the Wan draft (media and settings) survives switching models ${JSON.stringify(kept)}`)
    await PL.page.evaluate(() => { window.__fake.healthBad = null })
    await provider('comfyui-local')
    PL.step((await PL.page.inputValue(SH + '[data-testid="fsh-prompt-input"]')) === H3P, 'WAN: H3 keeps its own prompt draft')
    await provider('gmi-cloud')
    await enabled()

    // n) Fill the rest, measure, screenshots, submit: the exact contract shape.
    const WP = '  A paper boat drifts on a dark canal — "literal".  '
    await fillIn(SH + '[data-testid="fsh-prompt-input"]', WP)
    await fillIn(ctl('negative_prompt'), 'text, watermark')
    await fillIn(ctl('seed'), '42')
    await choose(ctl('resolution'), '480P')
    await choose(ctl('ratio'), '16:9')
    await PL.page.waitForTimeout(300)
    const drafts = await PL.page.evaluate(() => ((window.__storage['filmSuite.shoot.targetDrafts'] || {})['gmi-cloud|wan3-video'] || null))
    PL.step(drafts && drafts.prompt === WP && drafts.values && drafts.values.seed === '42' && JSON.stringify(drafts.media.audio) === '["D:/wan/song.wav"]', `WAN: the Wan draft lives in plugin storage per model ${JSON.stringify(drafts && { prompt: drafts.prompt, seed: drafts.values && drafts.values.seed })}`)
    for (const [w, h, tag] of [[1600, 1000, 'wide'], [560, 900, 'narrow']]) {
      await PL.page.setViewportSize({ width: w, height: h }); await PL.page.waitForTimeout(400)
      const nh = await PL.noHScroll()
      PL.step(nh.scroll && nh.page && !nh.offenders.length, `WAN ${w}x${h}: no horizontal scroll ${JSON.stringify(nh.offenders)}`)
      // Shoot P1a: a narrow pane shows only prompt + Generate under the take (as Image); settings and media live in the Controls sheet.
      if (tag === 'narrow') { await tap(SH + '[data-testid="fsh-sheet-btn-controls"]'); await PL.page.waitForTimeout(250) }
      const lk = await wanLook()
      PL.step(lk.n > 20 && lk.clipped.length === 0 && lk.selects.length === 0, `WAN ${w}x${h}: no text is cut or outside its section in Prompt, Pictures and clips, Settings (selects show their whole value) ${JSON.stringify({ n: lk.n, clipped: lk.clipped, selects: lk.selects })}`)
      PL.step(lk.bad.length === 0 && lk.small.length === 0, `WAN ${w}x${h}: every text is >= 12 px and AA, every button >= 24x24 ${JSON.stringify({ bad: lk.bad, small: lk.small })}`)
      await PL.page.evaluate(s => { const e = document.querySelector(s + '[data-testid="fsh-media"]'); if (e) e.scrollIntoView({ block: 'start' }) }, SH); await PL.page.waitForTimeout(150)
      await wshot('wan3-media-' + tag)
      await PL.page.evaluate(s => { const e = document.querySelector(s + '[data-testid="fsh-settings"]'); if (e) e.scrollIntoView({ block: 'start' }) }, SH); await PL.page.waitForTimeout(150)
      await wshot('wan3-settings-' + tag)
      // Shoot P1a: close the Controls sheet again (see above).
      if (tag === 'narrow') { await tap(SH + '[data-testid="fsh-sheet-btn-controls"]').catch(() => {}); await PL.page.waitForTimeout(200) }
    }
    // Shoot P1a: opt-in layout measurement (WAN_MEASURE=1) for the frame review; no step, the gate is unchanged.
    if (process.env.WAN_MEASURE) {
      // Shoot P1b: measure the sketch's full case (2 frames + 3 references + clip + sound); the references are removed again below.
      await PL.page.setViewportSize({ width: 1600, height: 1000 }); await PL.page.waitForTimeout(300)
      await PL.page.evaluate(() => { window.__picks = []; window.__pickList = ['D:/wan/m-1.png', 'D:/wan/m-2.png', 'D:/wan/m-3.png'] })
      const mt = await PL.page.click(slotSel('reference_images') + '[data-testid="fsh-slot-add"]', { timeout: 3000 }).then(() => 'ok', e => String(e).slice(0, 160)); await PL.page.waitForTimeout(600)
      console.log('measure pick: ' + mt + ' ' + JSON.stringify({ picks: await PL.page.evaluate(() => window.__picks.length), refs: await items('reference_images') }))
      for (const [w, h] of [[1920, 1080], [1600, 1000], [496, 790]]) {
        await PL.page.setViewportSize({ width: w, height: h }); await PL.page.waitForTimeout(500)
        const m = await PL.page.evaluate(s => {
          const q = x => document.querySelector(s + x), R = e => e && e.getBoundingClientRect()
          const root = R(q('[data-testid="fsh"]')) || R(document.querySelector(s.trim())), cv = R(q('.fsh-canvas')), g = R(q('[data-testid="fsh-generate"]')), body = q('[data-testid="fsh-body"]')
          const ins = id => { const e = q('[data-testid="' + id + '"]'); if (!e) return 'missing'; const r = R(e), b = R(body); return r.width && r.top >= b.top - 1 && r.bottom <= b.bottom + 1 ? 'visible' : 'needs scroll' }
          const ids = [...document.querySelectorAll(s + '[data-testid^="fsh-ctl-"]')].map(e => e.dataset.testid)
          return { root: root && [Math.round(root.width), Math.round(root.height)], viewerShare: cv && root ? Math.round(cv.width * cv.height / (root.width * root.height) * 100) : null,
            generate: g ? (g.bottom <= innerHeight && g.top >= 0 ? 'visible' : 'off') : 'missing', bodyScroll: body ? body.scrollHeight - body.clientHeight : null, settings: Object.fromEntries(ids.map(id => [id.replace('fsh-ctl-', ''), ins(id)])),
            mediaScroll: (e => e ? e.scrollHeight - e.clientHeight : null)(q('[data-testid="fsh-slots"]')),
            blocks: Object.fromEntries(['fsh-model', 'fsh-prompt', 'fsh-settings', 'fsh-media', 'fsh-more', 'fsh-foot'].map(id => { const e = q('[data-testid="' + id + '"]'); return [id, e ? Math.round(R(e).height) : 0] })),
            footLines: (e => e ? Math.round(R(e).height / parseFloat(getComputedStyle(e).lineHeight || '18')) : 0)(q('[data-testid="fsh-foot-line"]')) } }, SH)
        console.log('measure ' + w + 'x' + h + ': ' + JSON.stringify(m))
        await wshot('measure-wan-' + w + 'x' + h)
      }
      await PL.page.setViewportSize({ width: 1600, height: 1000 }); await PL.page.waitForTimeout(300)
      for (const p of ['D:/wan/m-1.png', 'D:/wan/m-2.png', 'D:/wan/m-3.png']) await removeItem('reference_images', p)
    }
    await PL.page.setViewportSize({ width: 1600, height: 1000 }); await PL.page.waitForTimeout(300)
    await PL.page.evaluate(() => { window.__fake.shootHold = true })
    await enabled()
    await tap(SH + '[data-testid="fsh-generate"]')
    await PL.page.waitForFunction(() => window.__fake.shootSubmits.length === 2, null, { timeout: 8000 }).catch(() => {})
    const b1 = await lastSub()
    const EXP = { prompt: WP.trim(), negative_prompt: 'text, watermark', first_frame: 'D:/wan/ref-b.png', last_frame: 'D:/wan/ref-c.png', reference_videos: ['D:/wan/move.mp4'], audio: 'D:/wan/song.wav', duration_seconds: 8, resolution: '480P', ratio: '16:9', seed: 42, prompt_extend: false }
    const keysOf = o => JSON.stringify(Object.keys(o || {}).sort())
    PL.step(b1 && b1.schema === 'studio.generation-request/1' && b1.provider_id === 'gmi-cloud' && b1.target_id === 'wan3-video' && typeof b1.client_request_id === 'string' && b1.client_request_id.length >= 16 && Array.isArray(b1.approved_roots) && b1.approved_roots.includes('D:/wan'), `WAN: /submit is the V4 request for gmi-cloud / wan3-video with the pictures' folder approved ${JSON.stringify(b1 && { schema: b1.schema, provider: b1.provider_id, target: b1.target_id, roots: b1.approved_roots })}`)
    PL.step(b1 && keysOf(b1.args) === keysOf(EXP) && Object.entries(EXP).every(([k, v]) => JSON.stringify(b1.args[k]) === JSON.stringify(v)), `WAN: the args are exactly the contract shape (numbers as numbers, prompt trimmed, prompt_extend false) ${JSON.stringify(b1 && b1.args)}`)
    PL.step(b1 && !('reference_images' in b1.args) && !('input_video' in b1.args), 'WAN: empty optional slots are left out of the args')

    // o) A running Wan take: elapsed + expected time, no Cancel.
    await PL.page.waitForTimeout(800)
    const run = await PL.page.evaluate(s => ({ state: (document.querySelector(s + '[data-testid="fsh-box"]') || {}).dataset ? document.querySelector(s + '[data-testid="fsh-box"]').dataset.state : '', line: (document.querySelector(s + '[data-testid="fsh-stage-line"]') || {}).textContent || '', cancel: document.querySelectorAll(s + '[data-testid="fsh-cancel"]').length, note: (document.querySelector(s + '[data-testid="fsh-no-cancel"]') || {}).textContent || '', noteAria: (document.querySelector(s + '[data-testid="fsh-no-cancel"]') || { getAttribute: () => '' }).getAttribute('aria-label') || '' }), SH)
    PL.step(run.state === 'running' && /^(Waiting|Running) · \d+:\d\d · usually about 3-6 min$/.test(run.line), `WAN: a running take shows its clock and the usual time ${JSON.stringify(run)}`)
    // Shoot P1b: the footer note is one short line ("Can't be stopped once started"); the full sentence is its aria-label / title.
    PL.step(run.cancel === 0 && run.note === 'Can’t be stopped once started' && run.noteAria === 'GMI Cloud cannot stop a take once it has started', `WAN: no Cancel on a Wan take; a line says why ${JSON.stringify(run)}`)
    await wshot('wan3-running-wide')
    // F3b G-B, moved by lane w10-video item 5 (board E12 footer): cost, time and the no-stop lock sit on ONE fixed meta line, now UNDER
    // Generate × N (provider · time · lock · next take). Same four facts: height, position against Generate, lock, no wrap.
    const metaLine = ([sel, scope, gen]) => { const e = document.querySelector(scope + sel), g = document.querySelector(scope + gen); if (!e || !g) return null; const r = e.getBoundingClientRect(), gr = g.getBoundingClientRect(); return { h: Math.round(r.height), under: r.top >= gr.bottom - 1, lock: Boolean(e.querySelector('.fw-meta-lock')), text: e.textContent.trim(), whole: [e, ...e.querySelectorAll('span:not(.fw-sr)')].filter(x => x.getClientRects().length && getComputedStyle(x).display !== 'inline').every(x => x.scrollWidth <= x.clientWidth && !(getComputedStyle(x).textOverflow === 'ellipsis' && x.scrollWidth > x.clientWidth)) } }
    const shootMeta = await PL.page.evaluate(metaLine, ['[data-testid="fsh-foot-line"]', SH, '[data-testid="fsh-generate"]'])
    PL.step(shootMeta && shootMeta.h <= 20 && shootMeta.under && shootMeta.lock && shootMeta.whole, 'WAN (G-B, E12 footer): one meta line under Generate holds cost, time and the no-stop lock, no part of it clipped (lane p8-vid VID-109: the line breaks instead of cutting) ' + JSON.stringify(shootMeta))

    // p) Use in Shoot (Image stage, Media detail) -> References, prompt untouched.
    await PL.page.click('[data-seg="image"]').catch(() => {}); await PL.page.waitForTimeout(300)
    await fillIn(IM + 'textarea[aria-label="Prompt"]', 'a lighthouse at dawn, 35mm')
    await PL.page.waitForSelector(IM + '[data-testid="fim-generate"]', { timeout: 4000 }).catch(() => {}) // WP3 T1: Image has no meta line to wait for
    const imageMeta = await PL.page.evaluate(metaLine, ['[data-testid="fim-meta-line"]', IM, '[data-testid="fim-generate"]'])
        // WP3 T1: Image runs locally, so the shared runs-on chip renders nothing (no "This PC · free").
    PL.step(imageMeta === null && shootMeta && /GMI Cloud/.test(shootMeta.text) && !/free/i.test(shootMeta.text), 'Image (WP3 T1): no runs-on chip for a local run; Shoot names the remote provider and never says free ' + JSON.stringify({ imageMeta, shoot: shootMeta && shootMeta.h }))
    await tap(IM + '[data-testid="fim-generate"]')
    // Lane w14-img item 1 (IMG-083, Image owner decision 8): Image has no Use in Video; the first reference comes from
    // the Media detail (picture c), the second from Media as before (picture b). Same assertions on the landing.
    await PL.page.waitForSelector(IM + '[data-testid="image-result"] img', { timeout: 10000 })
    PL.step(await PL.page.locator(IM + '[data-testid="fim-use-in-shoot"]').count() === 0, 'WAN: the finished Image picture carries no Use in Video (Image never assigns)')
    const fc0 = await PL.page.evaluate(() => (window.__fake.frameCalls || []).length)
    const C0 = 'imgjob_' + 'c'.repeat(32)
    await PL.page.click('[data-testid="film-suite-media-tab"]')
    await PL.page.waitForSelector(MD + `[data-testid="media-tile"][data-id="${C0}"]`, { timeout: 6000 })
    await tap(MD + `[data-testid="media-tile"][data-id="${C0}"]`)
    await PL.page.waitForFunction(s => { const b = document.querySelector(s + '[data-testid="media-opening-frame"]'); return b && !b.disabled }, MD, { timeout: 5000 })
    await tap(MD + '[data-testid="media-opening-frame"]')
    await PL.page.waitForFunction(() => document.querySelector('[data-testid="film-suite-page"]').dataset.module === 'shoot', null, { timeout: 4000 }).catch(() => {})
    await PL.page.waitForTimeout(500)
    const r1 = await items('reference_images')
    const land = await PL.page.evaluate(s => ({ module: document.querySelector('[data-testid="film-suite-page"]').dataset.module, provider: (() => { const e = document.querySelector(s + '[data-testid="fsh-target"]'); const o = e && e.options[e.selectedIndex]; return o ? o.dataset.provider : '' })(), modes: document.querySelectorAll(s + '[data-testid="fsh-start"]').length, prompt: document.querySelector(s + '[data-testid="fsh-prompt-input"]').value, thumb: (() => { const i = document.querySelector(s + '[data-testid="fsh-slot"][data-slot-id="reference_images"] img'); return Boolean(i && i.naturalWidth > 0) })(), frames: window.__fake.frameCalls.length }), SH)
    PL.step(land.frames === fc0 + 1 && r1.length === 1 && /\/prepared\/opening-frames\/[0-9a-f]+\.png$/.test(r1[0]) && land.thumb, `WAN: Use in Video (Media, first picture) adds the picture to References, with its thumbnail ${JSON.stringify({ r1, ...land })}`)
    PL.step(land.module === 'shoot' && land.provider === 'gmi-cloud' && land.modes === 0 && land.prompt === WP, `WAN: Shoot stays on Wan 3.0 (no switch to FLUX), the prompt is unchanged byte for byte ${JSON.stringify(land)}`)
    PL.step(!(await stored()).roots.some(r => /prepared/.test(r)), 'WAN: a picture of Image needs no new approved folder')
    const B = 'imgjob_' + 'b'.repeat(32)
    await PL.page.click('[data-testid="film-suite-media-tab"]').catch(() => {})
    await PL.page.waitForSelector(MD + `[data-testid="media-tile"][data-id="${B}"]`, { timeout: 6000 }).catch(() => {})
    await tap(MD + `[data-testid="media-tile"][data-id="${B}"]`)
    await PL.page.waitForFunction(s => { const b = document.querySelector(s + '[data-testid="media-opening-frame"]'); return b && !b.disabled }, MD, { timeout: 5000 }).catch(() => {})
    await tap(MD + '[data-testid="media-opening-frame"]')
    await PL.page.waitForFunction(() => document.querySelector('[data-testid="film-suite-page"]').dataset.module === 'shoot' && document.querySelector('[data-testid="film-suite-page"]').dataset.screen === 'module', null, { timeout: 4000 }).catch(() => {})
    await PL.page.waitForTimeout(400)
    const r2 = await items('reference_images')
    PL.step(r2.length === 2 && r2[0] === r1[0] && r2[1] !== r1[0] && /\/prepared\/opening-frames\//.test(r2[1]), `WAN: Use in Shoot (Media) adds a second reference after the first ${JSON.stringify(r2)}`)
    PL.step(await subs() === 2, `WAN: handing pictures to Shoot submits nothing (${await subs()})`)

    // q) Second take: prompt + the two references; empty fields are left out.
    await fillIn(ctl('negative_prompt'), '')
    await fillIn(ctl('seed'), '')
    for (const id of ['first_frame', 'last_frame', 'reference_videos', 'audio']) {
      for (const p of await items(id)) await removeItem(id, p)
    }
    await PL.page.waitForTimeout(300)
    await enabled()
    await tap(SH + '[data-testid="fsh-generate"]')
    await PL.page.evaluate(() => { window.__fake.shootHold = false })
    await PL.page.waitForFunction(() => window.__fake.shootSubmits.length === 3, null, { timeout: 25000 }).catch(() => {})
    const b2 = await lastSub()
    const EXP2 = { prompt: WP.trim(), reference_images: r2, duration_seconds: 8, resolution: '480P', ratio: '16:9', prompt_extend: false }
    PL.step(b2 && b2.provider_id === 'gmi-cloud' && keysOf(b2.args) === keysOf(EXP2) && Object.entries(EXP2).every(([k, v]) => JSON.stringify(b2.args[k]) === JSON.stringify(v)), `WAN: with no Avoid, no seed and only References, the args hold exactly prompt, reference_images, duration, resolution, ratio, prompt_extend ${JSON.stringify(b2 && b2.args)}`)

    // r) Use in Shoot for a model without References keeps the opening frame (FLUX).
    await provider('flux3-managed')
    await PL.page.click('[data-testid="film-suite-media-tab"]').catch(() => {})
    await PL.page.waitForSelector(MD + `[data-testid="media-tile"][data-id="${B}"]`, { timeout: 6000 }).catch(() => {})
    await tap(MD + `[data-testid="media-tile"][data-id="${B}"]`)
    await PL.page.waitForFunction(s => { const b = document.querySelector(s + '[data-testid="media-opening-frame"]'); return b && !b.disabled }, MD, { timeout: 5000 }).catch(() => {})
    await tap(MD + '[data-testid="media-opening-frame"]')
    await PL.page.waitForFunction(s => { const b = document.querySelector(s + '.fsh-modes button[aria-pressed="true"]'); return b && b.dataset.mode === 'image_to_video' }, SH, { timeout: 4000 }).catch(() => {})
    const fl = await PL.page.evaluate(s => ({ mode: (document.querySelector(s + '.fsh-modes button[aria-pressed="true"]') || {}).dataset ? document.querySelector(s + '.fsh-modes button[aria-pressed="true"]').dataset.mode : '', provider: (e => (e && e.options[e.selectedIndex] ? e.options[e.selectedIndex].dataset.provider : ''))(document.querySelector(s + '[data-testid="fsh-target"]')) /* w10-video: the Model option names its provider */ }), SH)
    PL.step(fl.mode === 'image_to_video' && fl.provider === 'flux3-managed', `WAN: on Nous, Use in Shoot still sets the opening frame ${JSON.stringify(fl)}`)
    await provider('gmi-cloud')
    PL.step(JSON.stringify(await items('reference_images')) === JSON.stringify(r2), 'WAN: back on Wan, its References are untouched')
    // s) An open project never silently defaults its output to Downloads.
    const PROJECT = { project_id: 'prj_' + '6'.repeat(32), name: 'Wan project', revision: 1, approved_roots: ['D:\\clips'] }
    await PL.page.waitForFunction(() => Object.values(window.__fake.shootJobs).every(j => !['queued', 'running'].includes(j.state)), null, { timeout: 15000 })
    await PL.page.evaluate(p => {
      // about:blank has an opaque origin: supply browser-shaped session storage
      // so the REAL chooser can persist/resolve its project id. Changing only
      // $shootContext would leave the mounted workbench in No Project.
      const session = new Map()
      Object.defineProperty(window, 'sessionStorage', { configurable: true, value: {
        getItem: key => session.has(key) ? session.get(key) : null,
        setItem: (key, value) => session.set(key, String(value)),
        removeItem: key => session.delete(key)
      } })
      const before = window.fakeRest
      window.fakeRest = (url, opts) => url === '/projects/open'
        ? Promise.resolve({ project: p, shoot: { revision: 1, state: { approvedRoots: p.approved_roots } } })
        : before(url, opts)
      window.__pickList = ['D:/project']
      window.__changeShootContext('open-project')
    }, PROJECT)
    // The finished takes' last status update starts the 400 ms state save, and a
    // context switch is (correctly) refused while it is pending. Ask again until
    // the chooser is there instead of racing that save.
    const chooser = PL.page.locator('[data-testid="project-start"] button', { hasText: /^Open folder…$/ }) // page start screen (was the suite dialog, before that the in-Shoot chooser's Open Project)
    for (let i = 0; i < 20 && !(await chooser.count()); i++) { await PL.page.waitForTimeout(250); await PL.page.evaluate(() => window.__changeShootContext('open-project')) }
    await chooser.click()
    await PL.page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
    await PL.page.waitForTimeout(700)
    await provider('gmi-cloud')
    await fillIn(SH + '[data-testid="fsh-prompt-input"]', WP)
    await PL.page.waitForTimeout(300)
    const beforeProject = await subs()
    const projectGate = await why()
    // Lane p5b-vid (VID-056, charter Video decision 4): a project needs no output folder of its own; a blank folder means the
    // project's own folder (its first approved root, D:\\clips here), silently: Generate is on, no "No output folder" anywhere.
    const projectText = await PL.page.evaluate(s => { const r = document.querySelector(s + '[data-testid="fsh"]'); const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return (r ? r.innerText : '') + ' ' + (g ? g.title : '') }, SH)
    PL.step(!projectGate.disabled && projectGate.why === '', `WAN: a project without an own output folder keeps Generate on (the project's folder) ${JSON.stringify(projectGate)}`)
    PL.step(await subs() === beforeProject && !/No output folder/.test(projectText), 'WAN: no "No output folder" line or tooltip in a project, and nothing was sent by itself')
    if (await PL.page.getAttribute(SH + '[data-testid="fsh-more"] .fim-blk-h', 'aria-expanded') !== 'true') await tap(SH + '[data-testid="fsh-more"] .fim-blk-h')
    // Lane p5c-frm (Project charter decision 2, replaced behaviour): Video has no output folder of its own any more; the project
    // submit sends no save_to / basename and the backend writes into the project's output folder with the project's name rule.
    PL.step(await PL.page.locator(SH + '[data-testid="fsh-output-folder"], ' + SH + '[data-testid="fsh-output-name"], ' + SH + '[data-testid="fsh-output-browse"]').count() === 0, 'WAN: Video has no Output folder / File name / Browse… of its own (the project output folder)')
    await enabled()
    PL.step(!(await why()).disabled, 'WAN: a project Generate is on without any folder of its own')
    await tap(SH + '[data-testid="fsh-generate"]')
    await PL.page.waitForFunction(n => window.__fake.shootSubmits.length === n + 1, beforeProject, { timeout: 25000 }).catch(() => {})
    const projectSub = await lastSub()
    PL.step(projectSub && projectSub.project_id === PROJECT.project_id && projectSub.project_ref.project_id === PROJECT.project_id && projectSub.save_to === '' && projectSub.requested_basename === '', `WAN: a project submit names no folder and no file (the backend's project output folder and name rule) ${JSON.stringify(projectSub)}`)
    await PL.page.waitForFunction(() => Object.values(window.__fake.shootJobs).every(j => !['queued', 'running'].includes(j.state)), null, { timeout: 15000 })
    await PL.page.evaluate(() => window.__changeShootContext('no-project'))
    await PL.page.waitForTimeout(300)
    const inval = await PL.page.evaluate(() => window.__fake.wanInvalid || [])
    PL.step(inval.length === 0, `WAN: every Wan /submit matched the backend's rules (no unknown keys such as model or watermark; reference lists are arrays, other media single paths; file names end in .mp4) ${JSON.stringify(inval.slice(0, 2))}`)
    PL.paidCatalog = false // lane p5-vid
}
