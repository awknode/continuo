'use strict'
// Film Suite page-live section W35Ui (--only W35Ui): lane w35-ui, annotated review screenshots
// (the review sheets). W35_ITEMS picks items (default all). W35_SHOTS=<dir> writes one crop per item and size.
// Item 1 (review sheet "image"): GEM-218 no "Search commands" magnifier in the Image stage bar; GEM-219 "Guidance" reads
// CFG and every Generation label sits on one line beside its control at 1456 and 496 (a long catalog label gets a short
// word, its full meaning in the tooltip); GEM-220 no "Local · about N s" in the Generate footer.
// Conditions only, no fixed waits.
const path = require('path')
const { theme } = require('../lib/frame-measure.cjs')

module.exports = PL => async () => {
  const page = PL.page, at = 'W35Ui'
  const ITEMS = (process.env.W35_ITEMS || '1,2,3,4,5').split(',')
  const SHOTS = process.env.W35_SHOTS || null
  const TAG = process.env.W35_TAG || 'after'
  const crop = async (name, sel) => {
    if (!SHOTS) return
    PL.fs.mkdirSync(SHOTS, { recursive: true })
    const box = await page.evaluate(s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.max(0, r.left), y: Math.max(0, r.top), width: Math.min(innerWidth - Math.max(0, r.left), r.width), height: Math.min(innerHeight - Math.max(0, r.top), r.height) } }, sel)
    if (box && box.width > 2 && box.height > 2) await page.screenshot({ path: path.join(SHOTS, `${name}-${TAG}.png`), clip: box })
  }
  const SIZES = [{ tag: '1456', w: 1456, h: 900, frame: null }, { tag: '496', w: 496, h: 790, frame: { w: 496, h: 790 } }]
  const size = async s => { PL.frame = s.frame; await page.setViewportSize(s.frame ? { width: s.w + 960, height: s.h } : { width: s.w, height: s.h }) }
  const wait = (fn, arg, ms = 8000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false)

  if (ITEMS.includes('1')) {
    const IM = '[data-slot="image"] '
    for (const s of SIZES) {
      await size(s)
      await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
      PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
      await PL.install('full')
      await page.waitForSelector(IM + '[data-testid="fim-model"][data-source="catalog"]', { timeout: 8000 }).catch(() => {})
      // Measured runs exist (the old footer said "Local · about 12 s" from them).
      await page.evaluate(() => { const now = Date.now() / 1000; window.__fake.extraJobs = [12, 14, 9].map((d, i) => ({ module: 'image', job_id: 'imgjob_' + '9'.repeat(31) + i, state: 'done', raw_state: 'published', label: 'Timed ' + i, target_id: 'krea2-turbo', created_at: now - 600, started_at: now - 600 + i * 60, finished_at: now - 600 + i * 60 + d, error: null })) })
      const sheet = async () => { const on = await page.evaluate(q => { const f = document.querySelector(q + '[data-testid="fim"]'); const b = document.querySelector(q + '[data-testid="fw-sheet-btn-controls"]'); return { on: Boolean(f && f.dataset.sheet === 'controls'), btn: Boolean(b && b.getClientRects().length) } }, IM); if (!on.on && on.btn) await page.click(IM + '[data-testid="fw-sheet-btn-controls"]') }
      // a) GEM-218: the stage bar has no command-search button.
      const bar = await page.evaluate(q => { const b = document.querySelector(q + '[data-testid="fw-bar"]'); return { palette: Boolean(document.querySelector(q + '[data-testid="fw-palette-open"]')), search: b ? [...b.querySelectorAll('button')].filter(x => /search commands/i.test((x.getAttribute('aria-label') || '') + ' ' + (x.title || ''))).length : -1 } }, IM)
      PL.step(!bar.palette && bar.search === 0, `${at} 1a ${s.tag} (GEM-218): the Image stage bar has no "Search commands" button ${JSON.stringify(bar)}`)
      // c) GEM-220: the Generate footer holds no "Local · about N s" line.
      await wait(() => true, null, 10)
      const foot = await page.evaluate(q => { const g = document.querySelector(q + '[data-testid="fim-generate"]'); const f = g ? g.closest('.fw-insp-f') : null; const vis = e => e.getClientRects().length && !e.closest('[hidden]'); return f ? { text: [...f.querySelectorAll('*')].filter(e => vis(e) && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())).map(e => e.textContent.trim()), line: Boolean(f.querySelector('[data-testid="fim-run-line"]')) } : null }, IM)
      PL.step(Boolean(foot) && !foot.line && !foot.text.some(t => /^Local\b|about \d/.test(t)), `${at} 1c ${s.tag} (GEM-220): the Generate footer carries no "Local · about N s" line ${JSON.stringify(foot)}`)
      // b) GEM-219: per create model the Generation rows; Guidance reads CFG, every label one line beside its control.
      const fams = ['krea2', 'ideogram4', 'qwen_image_2_1', 'anima']
      const seen = []
      for (const fam of fams) {
        await sheet()
        if (!await page.$(IM + '[data-testid="fim-family-list"]')) await page.click(IM + '[data-testid="fim-family"]').catch(() => {})
        const ok = await page.click(IM + `[data-testid="fim-family-option"][data-family="${fam}"]`, { timeout: 3000 }).then(() => true, () => false)
        if (!ok) { seen.push({ fam, missing: true }); await page.keyboard.press('Escape'); continue }
        await wait(q => [...document.querySelectorAll(q + 'input[aria-label="Seed"]')].some(x => x.getClientRects().length), IM)
        await sheet()
        for (const id of ['fim-sampling', 'fim-generation']) {
          const closed = await page.evaluate(([q, t]) => { const e = document.querySelector(q + `[data-testid="${t}"]`); return Boolean(e && e.classList.contains('is-collapsed')) }, [IM, id])
          if (closed) await page.click(IM + `[data-testid="${id}"] .fw-sec-h`).catch(() => {})
        }
        await wait(q => document.querySelectorAll(q + '[data-testid="fim-sampling"] .fw-prow').length > 0, IM, 3000)
        const rows = await page.evaluate(q => [...document.querySelectorAll(q + '[data-testid="fim-sampling"] .fw-prow, ' + q + '[data-testid="fim-generation"] .fw-prow')].filter(r => r.getClientRects().length).map(r => {
          const l = r.querySelector(':scope > .fw-lbl'), c = r.querySelector(':scope > .fw-pctl, :scope > .fw-num')
          if (!l) return null
          const lb = l.getBoundingClientRect(), cb = c ? c.getBoundingClientRect() : null, lh = parseFloat(getComputedStyle(l).lineHeight) || 16
          const slider = Boolean(r.querySelector('.fw-slider, input[type="range"], [role="slider"]')) || Boolean(r.querySelector('input[inputmode], .fw-num'))
          return { text: l.textContent, title: l.title || r.title || '', lines: Math.round(lb.height / lh), cut: l.scrollWidth > l.clientWidth + 1, beside: !cb || (cb.left >= lb.right - 1 && lb.top < cb.bottom && lb.bottom > cb.top), numeric: slider, h: Math.round(lb.height) }
        }).filter(Boolean), IM)
        seen.push({ fam, rows })
        if (SHOTS && (fam === 'ideogram4')) await crop(`item1-generation-${s.tag}`, IM + '[data-testid="fim-sampling"]')
      }
      const all = seen.filter(x => x.rows).flatMap(x => x.rows.map(r => ({ fam: x.fam, ...r })))
      const bad = all.filter(r => r.numeric && (r.lines > 1 || r.cut || !r.beside))
      const ideo = (seen.find(x => x.fam === 'ideogram4') || {}).rows || []
      PL.step(seen.every(x => x.rows) && !all.some(r => /Guidance/.test(r.text)) && ideo.some(r => r.text === 'CFG') && bad.length === 0 && ideo.length >= 5 && ideo.every(r => r.lines === 1 && r.beside && !r.cut) && ideo.some(r => /^Schedule std/.test(r.title) && r.text !== 'Schedule std'),
        `${at} 1b ${s.tag} (GEM-219): CFG (never Guidance); every number label one line beside its control, "Schedule std" a short word with its meaning in the tooltip ${JSON.stringify({ bad, ideo: ideo.map(r => [r.text, r.lines, r.beside, r.cut, r.title.slice(0, 40)]), missing: seen.filter(x => x.missing).map(x => x.fam) })}`)
      // w41 img-b F12: Ideogram 4's Megapixels label states its side limit as a fact; models without a limit say nothing.
      const mpTip = /at most 2048 px per side/
      const others = seen.filter(x => x.fam !== 'ideogram4' && x.rows).flatMap(x => x.rows.filter(r => mpTip.test(r.title)).map(r => x.fam))
      PL.step(ideo.some(r => r.text === 'Megapixels' && mpTip.test(r.title)) && others.length === 0,
        `${at} 1d ${s.tag} (w41 F12): Ideogram 4 Megapixels tooltip names the 2048 px side limit, no other model's does ${JSON.stringify({ mp: (ideo.find(r => r.text === 'Megapixels') || {}).title, others })}`)
      await page.keyboard.press('Escape').catch(() => {})
      if (SHOTS) { await crop(`item1-bar-${s.tag}`, IM + '[data-testid="fw-bar"]'); await crop(`item1-footer-${s.tag}`, IM + '.fw-insp-f') }
    }
  }
  // Item 2 (review sheet "video"): GEM-222 "This take barely moves" + New seed leave the stage; Hermes reads the fact in
  // continuo_suite_state video.take {take_id, barely_moves, motion_activity}. GEM-224 sampler / scheduler / steps once
  // (the Generation fields), the Sampling row repeats none of them; Turbo | Raw is the shared preset control under the
  // model, as on Image. VID-171 the Sound track's range (start – end) fits the inspector at 1456 and 496.
  if (ITEMS.includes('2')) {
    const SH = '[data-slot="shoot"] ', FR = 'minimax-h3-frames-v1'
    const { FRAME_FAKE, seedScript, frameData } = require('../lib/frame-fake.cjs')
    const pick = require('./video-pick.cjs')(() => page, SH)
    const H3 = () => {
      window.__barely = new Set(); window.__picks = []; window.__pickList = []
      const hd = () => { if (window.hermesDesktop) window.hermesDesktop.selectPaths = async () => window.__pickList || []; else setTimeout(hd, 50) }; hd()
      const base = window.fakeRest
      // The backend's descriptor shape (h3_controls.descriptor), Turbo + Recipe only.
      const descriptor = { schema: 'studio.h3-controls/1', targets: ['minimax-h3-frames-v1', 'minimax-h3-references-v1'], engine: 'checked', count: { min: 1, max: 8, seed: 'seed + index', proof: 'rendered' }, controls: [
        { id: 'turbo', section: 'sampling', kind: 'boolean', label: 'Turbo', default: true, state: 'available', evidence: { state: 'rendered' }, proof: 'rendered' },
        { id: 'turbo_strength', section: 'sampling', kind: 'number', label: 'Turbo LoRA strength', default: 0.8, min: 0, max: 2, step: 0.05, state: 'available', evidence: { state: 'untested' }, proof: 'untested' },
        { id: 'recipe', section: 'sampling', kind: 'select', label: 'Recipe', default: 'native', options: [{ value: 'native', state: 'available', evidence: { state: 'untested' } }, { value: 'sandwich', state: 'available', evidence: { state: 'rendered' } }], proof: 'rendered' }] }
      window.fakeRest = async (url, opts = {}) => {
        if (url === '/generation/h3/controls') return JSON.parse(JSON.stringify(descriptor))
        if (url === '/generation/sound/check') return { limit_seconds: 15, min_seconds: 2, max_seconds: 15, items: (opts.body && opts.body.args && opts.body.args.sound_track) ? [{ key: 'sound_track/0', seconds: 7, used_seconds: 5.2, start: 0, role: 'sound_track' }] : [], total_seconds: 0, problem: null, shot_seconds: 5.2 }
        const r = await base(url, opts)
        if (url === '/submit' && r && r.details && window.__fake.shootJobs[r.details.id]) window.__fake.shootJobs[r.details.id].fail = false
        if (url === '/poll' && r && r.details && r.details.saved_path && window.__barely.has(opts.body.id)) r.details = { ...r.details, motion_activity: 0.42, frozen: true }
        if (url === '/jobs/list' && r && Array.isArray(r.jobs)) r.jobs = r.jobs.map(j => (window.__barely.has(j.job_id) && j.state === 'done' ? { ...j, motion_activity: 0.42, frozen: true } : j))
        return r
      }
    }
    const done = () => wait(s => { const b = document.querySelector(s + '[data-testid="fsh-box"]'); return Object.values(window.__fake.shootJobs).every(j => j.state !== 'running') && (!b || b.dataset.state === 'done') }, SH, 25000)
    const lastState = () => page.evaluate(() => { const s = window.__fm && window.__fm.bridge.states; return s && s.length ? s[s.length - 1] : null })
    const sheetOpen = async on => { const now = await page.evaluate(s => (document.querySelector(s + '[data-testid="fsh"]') || { dataset: {} }).dataset.sheet === 'controls', SH); const btn = await page.$(SH + '[data-testid="fsh-sheet-btn-controls"]'); if (btn && now !== on && await btn.isVisible()) { await btn.click(); await wait(([s, o]) => ((document.querySelector(s + '[data-testid="fsh"]') || { dataset: {} }).dataset.sheet === 'controls') === o, [SH, on], 3000) } }
    for (const s of SIZES) {
      await size(s)
      // As the artist works: Image was open before Video (every page's style is in the document then).
      await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false; window.__storage['filmSuite.shoot.sections'] = { generation: true, sampling: true }; if (window.__fake) { window.__fake.shootJobs = {}; window.__fake.shootSubmits = [] } })
      PL.shootLive = true
      await PL.install('full', { before: [seedScript(frameData()), FRAME_FAKE, H3] })
      await PL.decideNoProject()
      await page.waitForSelector('[data-slot="image"] [data-testid="fim"]', { timeout: 8000 }).catch(() => {})
      await page.click('[data-testid="frame-bar"] [data-testid="frame-page-shoot"]', { timeout: 3000 }).catch(() => page.click('[data-seg="shoot"]', { timeout: 3000 }).catch(() => {}))
      await page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 }).catch(() => {})
      await pick.pickProvider('comfyui-local').catch(() => {})
      await pick.pickTarget(FR).catch(() => {})
      await wait(s => Boolean(document.querySelector(s + '[data-testid="fsh-sections"][data-engine="checked"]')), SH, 6000)
      // b) GEM-224 (inspector state): one Sampler / Scheduler / Steps; the Sampling row repeats none; Turbo | Raw is the shared preset control.
      await sheetOpen(true)
      const insp = await page.evaluate(s => {
        const vis = e => e && e.getClientRects().length > 0
        const lbl = t => [...document.querySelectorAll(s + 'select[aria-label="' + t + '"], ' + s + 'input[aria-label="' + t + '"]')].filter(vis).length
        const samp = document.querySelector(s + '[data-testid="fsh-sec-sampling"]')
        const sum = samp ? ((samp.querySelector('.fw-sec-sum') || {}).textContent || '') : ''
        const turboSw = Boolean(samp && samp.querySelector('[data-testid="fsh-h3x-turbo"]'))
        const pre = document.querySelector(s + '[data-testid="fsh-presets"]')
        const img = { seg: pre ? pre.classList.contains('fw-seg') : false, items: pre ? [...pre.querySelectorAll('button')].map(b => [b.textContent, b.getAttribute('aria-pressed'), b.dataset.preset]) : [] }
        return { sampler: lbl('Sampler'), scheduler: lbl('Scheduler'), steps: lbl('Steps'), sum, turboSw, pre: img, sampText: samp ? samp.innerText : '' }
      }, SH)
      PL.step(insp.sampler === 1 && insp.scheduler === 1 && insp.steps === 1 && !/er_sde|beta|steps|Turbo/i.test(insp.sum) && !insp.turboSw && insp.pre.seg && JSON.stringify(insp.pre.items.map(x => x[0])) === '["Turbo","Raw"]' && insp.pre.items[0][1] === 'true',
        `${at} 2b ${s.tag} (GEM-224): Sampler, Scheduler and Steps appear once; the Sampling row repeats none of them; Turbo | Raw is the shared preset control (fw-seg, Turbo pressed) ${JSON.stringify(insp)}`)
      if (insp.pre.items.length === 2) {
        await page.click(SH + '[data-testid="fsh-presets"] [data-preset="raw"]').catch(() => {})
        const raw = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-presets"] button')].map(b => b.getAttribute('aria-pressed')), SH)
        await page.click(SH + '[data-testid="fsh-presets"] [data-preset="turbo"]').catch(() => {})
        PL.step(JSON.stringify(raw) === '["false","true"]', `${at} 2b2 ${s.tag} (GEM-224): Raw presses Raw (the take sends turbo false, the backend's own control) ${JSON.stringify(raw)}`)
      }
      if (SHOTS) await crop(`item2-sampling-${s.tag}`, SH + '[data-testid="fsh-sections"]')
      // c) VID-171: the Sound track's range fits.
      await page.evaluate(() => { window.__pickList = ['D:/snd/harbour-pad.mp3'] })
      await page.click(SH + '[data-testid="fsh-track-add"]').catch(() => {})
      await wait(s => Boolean(document.querySelector(s + '[data-testid="fsh-sound-track-item"]')), SH, 6000)
      // In the app another page's copy of the shared stylesheet (FW_CSS) can come after Shoot's own style element; equal
      // specificity then decides by order. Append that same shared style last (what the desktop's later-mounted page does).
      await page.evaluate(() => { const src = [...document.querySelectorAll('style')].find(x => x.textContent.includes('.fw-input,.fw-select{')); if (src && !document.getElementById('w35-late-fw')) { const st = document.createElement('style'); st.id = 'w35-late-fw'; st.textContent = src.textContent; document.body.appendChild(st) } })
      await page.evaluate(s => { const e = document.querySelector(s + '[data-testid="fsh-sound-track-item"]'); if (e) e.scrollIntoView({ block: 'center' }) }, SH)
      const fit = await page.evaluate(s => {
        const row = document.querySelector(s + '[data-testid="fsh-sound-track-item"]'); if (!row) return null
        const clip = e => { const r = e.getBoundingClientRect(); let l = r.left, rt = r.right; for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) { const cs = getComputedStyle(p); if (cs.overflowX !== 'visible') { const q = p.getBoundingClientRect(); l = Math.max(l, q.left); rt = Math.min(rt, q.right) } } return { l: Math.round(r.left), r: Math.round(r.right), vis: Math.round(rt - l), w: Math.round(r.width) } }
        const st = row.querySelector('[data-testid="fsh-sound-start"]'), en = row.querySelector('[data-testid="fsh-sound-end"]'), rr = row.getBoundingClientRect()
        return { row: { l: Math.round(rr.left), r: Math.round(rr.right) }, start: clip(st), end: clip(en) }
      }, SH)
      PL.step(Boolean(fit) && [fit.start, fit.end].every(f => f.vis >= f.w - 1 && f.r <= fit.row.r + 1 && f.w >= 40) && fit.start.w <= 120,
        `${at} 2c ${s.tag} (VID-171): the Sound track's start – end fields are whole inside the row (none cut at the right edge, start no wider than needed) ${JSON.stringify(fit)}`)
      if (SHOTS) await crop(`item2-sound-${s.tag}`, SH + '[data-testid="fsh-sound-track"]')
      await page.evaluate(() => { const st = document.getElementById('w35-late-fw'); if (st) st.remove() })
      await page.click(SH + '[data-testid="fsh-sound-track-remove"]').catch(() => {})
      await sheetOpen(false)
      // a) GEM-222: a take that barely moves; the stage says nothing, Hermes reads it.
      await page.fill(SH + '[data-testid="fsh-prompt-input"]', '[Shot 1] A man in a hat turns toward the sea.').catch(() => {})
      const n0 = await page.evaluate(() => window.__fake.shootSubmits.length)
      await wait(q => { const g = document.querySelector(q + '[data-testid="fsh-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, SH, 6000) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
      await page.click(SH + '[data-testid="fsh-generate"]').catch(() => {})
      await wait(k => window.__fake.shootSubmits.length > k, n0, 8000)
      const id = await page.evaluate(n => Object.keys(window.__fake.shootJobs)[n], n0)
      await page.evaluate(i => window.__barely.add(i), id)
      await done()
      await wait(i => { const st = window.__fm.bridge.states; const l = st[st.length - 1]; return Boolean(l && l.video && l.video.take && l.video.take.take_id === i && l.video.take.barely_moves === true) }, id, 20000)
      const stage = await page.evaluate(q => ({ line: Boolean(document.querySelector(q + '[data-testid="fsh-barely"]')), seed: Boolean(document.querySelector(q + '[data-testid="fsh-new-seed"]')), text: /barely moves/i.test((document.querySelector(q + '[data-testid="fsh-caption"]') || {}).textContent || '') }), SH)
      const st = await lastState()
      PL.step(!stage.line && !stage.seed && !stage.text, `${at} 2a ${s.tag} (GEM-222): the stage shows no "This take barely moves" and no New seed ${JSON.stringify(stage)}`)
      PL.step(Boolean(st && st.page === 'shoot' && st.video && st.video.take && st.video.take.take_id === id && st.video.take.barely_moves === true && st.video.take.motion_activity === 0.42),
        `${at} 2a2 ${s.tag} (GEM-222 agent parity): continuo_suite_state video.take names the shown take, barely_moves true, motion 0.42 ${JSON.stringify(st && { page: st.page, video: st.video })}`)
      if (SHOTS) await crop(`item2-stage-${s.tag}`, SH + '[data-testid="fsh-caption"]')
    }
  }

  // Item 3 (review sheet "cut", review sheet "deliver"): GEM-225 no "24 fps · 7 clips + song" in the Cut viewer tab bar and no
  // "24 fps · 1280 × 720 · 7 clips + song" in the Deliver head (the Inspector / Render settings name them). CUT-201 at 496
  // the V1 lane is no longer ~340 px tall and a narrow poster tile shows its whole 16:9 frame (the figure at its foot).
  if (ITEMS.includes('3')) {
    const TL = '[data-slot="timeline"] '
    const { FRAME_FAKE, seedScript, frameData } = require('../lib/frame-fake.cjs')
    const PROJECT = { project_id: 'prj_' + '3'.repeat(32), name: 'Harbour film', revision: 1, approved_roots: ['C:/music'], shoot: { revision: 1, state: { approvedRoots: ['C:/music'] } } }
    // A 16:9 poster: sky (blue) with the figure (red) in the middle of the frame, like "Ines on her suitcase": a tile that
    // shows only the frame's left slice shows sky alone.
    const POSTER = () => { const base = window.fakeRest
      window.fakeRest = async (url, opts = {}) => { if (url === '/media/feed/poster') { const c = document.createElement('canvas'); c.width = 64; c.height = 36; const g = c.getContext('2d'); g.fillStyle = '#2050e0'; g.fillRect(0, 0, 64, 36); g.fillStyle = '#ff2020'; g.fillRect(28, 18, 8, 18); return { mime_type: 'image/png', data_base64: c.toDataURL('image/png').split(',')[1] } } return base(url, opts) } }
    // The artist's window is tall (~1350 px): the 496 pane at that height is where V1 grew to ~340 px.
    for (const s of [...SIZES, { tag: '496tall', w: 496, h: 1300, frame: { w: 496, h: 1300 } }]) {
      await size(s)
      await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
      PL.shootLive = false
      await PL.install('full', { before: [seedScript(frameData({ timeline: frameData().booth })), FRAME_FAKE, POSTER] })
      await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 3501 }) }, PROJECT)
      await wait(q => Boolean(document.querySelector(q + '[data-testid="tl"][data-state="ready"]')), TL, 10000)
      // a) the viewer tab bar names no rate / count while it shows the timeline
      await wait(q => { const c = document.querySelector(q + '[data-testid="tl-canvas"]'); return c && JSON.parse(c.dataset.tiles || '[]').length > 0 }, TL)
      const head = await page.evaluate(q => { const h = document.querySelector(q + '.tlv-vhead'); const i = document.querySelector(q + '[data-testid="tl-viewer-info"]'); return { text: h ? h.innerText.replace(/\s+/g, ' ').trim() : null, info: i ? i.textContent : null } }, TL)
      PL.step(head.text !== null && !/\bfps\b|clips?\b|\bsong\b/.test(head.text), `${at} 3a ${s.tag} (GEM-225): the Cut viewer tab bar names no fps / clip count (the Inspector does) ${JSON.stringify(head)}`)
      if (SHOTS) await crop(`item3-viewerhead-${s.tag}`, TL + '.tlv-vhead')
      // b) CUT-201: V1's height and the poster tiles (at 496 only the compact lane is in question; at 1456 V1 keeps its look)
      await wait(q => { const cv = document.querySelector(q + '[data-testid="tl-canvas"]'); if (!cv) return false; const g = cv.getContext('2d'), d = g.getImageData(0, 0, cv.width, cv.height).data
        for (let i = 0; i < d.length; i += 16) if (d[i] > 200 && d[i + 1] < 80 && d[i + 2] < 80) return true; return false }, TL, 8000)
      const v1 = await page.evaluate(q => {
        const cv = document.querySelector(q + '[data-testid="tl-canvas"]'), cr = cv.getBoundingClientRect(), k = cv.width / cr.width, g = cv.getContext('2d')
        const l = document.querySelector(q + '[data-testid="tl-lanes"]').getBoundingClientRect()
        const head = [...document.querySelectorAll(q + '.tlv-head')].find(h => h.dataset.row === 'track:V1'), row = head.getBoundingClientRect()
        const tiles = JSON.parse(cv.dataset.tiles || '[]').filter(t => t.strip && t.y <= row.top - cr.top + 2 && t.y + t.h >= row.bottom - cr.top - 2 && t.x + t.w > 0 && t.x < l.width)
        const px = (x, y) => g.getImageData(Math.round((x + (l.left - cr.left)) * k), Math.round(y * k), 1, 1).data
        return { rowH: Math.round(row.height), tiles: tiles.map(t => { let red = 0, blue = 0
          // every pixel of the tile body inside the lanes (step 1 px across, 2 px down)
          for (let x = Math.max(t.x + 2, 1); x < Math.min(t.x + t.w - 2, l.width - 2); x += 1) for (let y = row.top - cr.top + 19; y < row.bottom - cr.top - 2; y += 2) { const d = px(x, y); if (d[0] > 200 && d[1] < 80 && d[2] < 80) red++; if (d[2] > 180 && d[0] < 80) blue++ }
          return { id: t.id, w: Math.round(t.w), red, blue, fit: t.fit || '' } }) }
      }, TL)
      const narrowTiles = v1.tiles.filter(t => t.blue > 0)
      if (s.tag !== '1456') PL.step(v1.rowH <= 160, `${at} 3b ${s.tag} (CUT-201): the V1 lane is not ~340 px tall (${v1.rowH} px, at most 160)`)
      // CUT-201 is about 496 (the compact lane); at 1456 the body-high filmstrip of cut decision 14 stays.
      if (s.tag !== '1456') PL.step(narrowTiles.length >= 1 && narrowTiles.every(t => t.red > 0), `${at} 3c ${s.tag} (CUT-201): every V1 poster tile shows the frame's foot (the figure band), not only sky ${JSON.stringify(v1.tiles)}`)
      if (SHOTS) await crop(`item3-v1-${s.tag}`, TL + '[data-testid="tl-lanes"]')
      // c) Deliver's head names no rate / size / count
      await page.evaluate(q => document.querySelector(q + '[data-testid="tl"]').focus(), TL)
      await page.keyboard.press('Control+m')
      await wait(() => Boolean(document.querySelector('[data-testid="tl-deliver"] .tldp-cuthead')), null, 6000)
      const dh = await page.evaluate(() => { const h = document.querySelector('[data-testid="tl-deliver"] .tldp-cuthead'); return { text: h ? h.innerText.replace(/\s+/g, ' ').trim() : null, info: Boolean(document.querySelector('[data-testid="tl-deliver-cutinfo"]')) } })
      PL.step(dh.text !== null && !dh.info && !/\bfps\b|\d+\s*×\s*\d+|clips?\b|\bsong\b/.test(dh.text), `${at} 3d ${s.tag} (GEM-225): the Deliver head names no fps / size / clip count (Render settings and the Cut inspector do) ${JSON.stringify(dh)}`)
      if (SHOTS) await crop(`item3-deliverhead-${s.tag}`, '[data-testid="tl-deliver"] .tldp-cuthead')
      await page.keyboard.press('Control+m').catch(() => {})
    }
  }

  // Item 4 (review sheet "script"): GEM-208 at 496 (and 1456), dark and light, in Write no shot badge box intersects a text
  // box of the page (the artist's script: long action lines); GEM-214 "1 page" leaves the Script header (Write / Board
  // stay where they are).
  if (ITEMS.includes('4')) {
    const SS = '[data-slot="script"] '
    const { FRAME_FAKE, seedScript, frameData } = require('../lib/frame-fake.cjs')
    const { spawnSync } = require('child_process')
    const ROOT = path.resolve(__dirname, '..', '..')
    const FERRY = ['Title: The Last Ferry', '', 'EXT. HARBOUR - DUSK', '', 'WIDE ON THE PIER', '', 'The sea is flat and orange. A small ferry sits at the end of the pier, lights off.', '',
      'CLOSE ON INES', '', 'INES (30s) sits on her suitcase.', '', 'INES', 'It always left at seven.', '', 'ON THE FERRYMAN', '', 'The FERRYMAN (70s) coils a rope without looking up.', '',
      'FERRYMAN', 'It left at seven for forty years.', '', 'EXT. LIGHTHOUSE - NIGHT', '', 'WIDE ON THE LIGHTHOUSE', '', 'The beam sweeps the water. Ines climbs the rocks, suitcase in hand.', '',
      'INES', "Then I'll wait for the light.", '', 'INT. FERRY CABIN - NIGHT', '', 'INSERT THE CABIN LAMP', '', 'A single lamp. The ferryman turns a brass key. The engine coughs, then holds.', '',
      'FERRYMAN', "One more crossing. Don't tell anyone.", '', 'Ines smiles for the first time.', '', 'WIDE ON THE FERRY', '', 'The ferry pulls away from the pier, one light on.', ''].join('\n')
    const python = process.env.HERMES_PYTHON || 'python'
    const code = 'import sys, json\nsys.path.insert(0, sys.argv[1])\nfrom dashboard.script import fountain, ops, schema\nst, _ = ops.import_state(fountain.parse(sys.stdin.read()), 1, "artist")\nprint(json.dumps({"derived": schema.derive(st, fountain.elements), "state": st, "fountain": fountain.write(st, ids=True)}))'
    const r = spawnSync(python, ['-c', code, path.join(ROOT, 'backend', 'film-suite')], { input: FERRY, encoding: 'utf8' })
    const view = r.status === 0 ? JSON.parse(r.stdout) : null
    PL.step(Boolean(view && view.derived.shots && view.derived.shots.length >= 6), `${at} 4 setup: the artist's script parsed by the real script modules (${view ? view.derived.shots.length : 'error ' + r.stderr.slice(0, 200)} shots)`)
    const PROJECT = { project_id: 'prj_' + '4'.repeat(32), name: 'Sample film 10', revision: 1 }
    for (const s of SIZES) for (const mode of ['dark', 'light']) {
      if (!view) break
      await size(s)
      await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'script'; window.__storage['filmSuite.page.jobsOpen'] = false })
      PL.shootLive = false
      await PL.install('full', { before: [seedScript(frameData({ views: { empty: view, created: view, imported: view, found: {} }, script: { [PROJECT.project_id]: { revision: 1, view } } })), FRAME_FAKE] })
      await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 3601 }) }, PROJECT)
      await wait(() => Boolean(document.querySelector('[data-testid="frame-bar"] [data-testid="frame-page-script"]')), null, 6000)
      await page.click('[data-testid="frame-bar"] [data-testid="frame-page-script"]').catch(() => {})
      await theme(page, mode)
      await wait(q => document.querySelectorAll(q + '[data-testid="script-shot"]').length >= 6 && Boolean(document.querySelector(q + '.cm-content .cm-line')), SS, 10000)
      await wait(() => new Promise(res => requestAnimationFrame(() => requestAnimationFrame(() => res(true)))), null, 2000)
      const hits = await page.evaluate(q => {
        const boxes = [...document.querySelectorAll(q + '[data-testid="script-shot"]')].map(e => ({ n: (e.querySelector('.fss2-shot-num') || {}).textContent, r: e.getBoundingClientRect() })).filter(b => b.r.width && b.r.height)
        const out = []
        for (const line of document.querySelectorAll(q + '.cm-line')) {
          const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT)
          for (let t = walker.nextNode(); t; t = walker.nextNode()) { const rg = document.createRange(); rg.selectNodeContents(t)
            for (const g of rg.getClientRects()) for (const b of boxes) if (g.width && g.left < b.r.right && g.right > b.r.left && g.top < b.r.bottom && g.bottom > b.r.top) out.push(`${b.n}: ${line.textContent.slice(0, 28)}`) }
        }
        // the gutter: the text column = .cm-content's box inside its padding (where wrapped text can reach)
        const c = document.querySelector(q + '.cm-content'), cs = getComputedStyle(c), cr = c.getBoundingClientRect()
        const col = { l: cr.left + parseFloat(cs.paddingLeft), r: cr.right - parseFloat(cs.paddingRight) }
        const gutter = boxes.filter(b => b.r.left < col.r - 0.5 && b.r.right > col.l).map(b => `${b.n} x ${Math.round(b.r.left)}-${Math.round(b.r.right)} vs text ${Math.round(col.l)}-${Math.round(col.r)}`)
        return { badges: boxes.length, hits: [...new Set(out)], gutter }
      }, SS)
      PL.step(hits.badges >= 4 && hits.hits.length === 0 && hits.gutter.length === 0, `${at} 4a ${s.tag} ${mode} (GEM-208): no shot badge box intersects a text box of the page, and every badge sits in a gutter outside the text column (${hits.badges} badges) ${JSON.stringify({ hits: hits.hits.slice(0, 4), gutter: hits.gutter.slice(0, 3) })}`)
      if (mode === 'dark') {
        const head = await page.evaluate(q => { const t = document.querySelector(q + '[data-testid="script-toolbar"]'); const lead = t && t.querySelector('.fss2-lead'); return { lead: lead ? lead.innerText.replace(/\s+/g, ' ').trim() : null, count: Boolean(t && t.querySelector('[data-testid="script-summary-line"]')), views: Boolean(t && t.querySelector('[data-testid="script-views"]')) } }, SS)
        PL.step(head.lead !== null && !head.count && !/\b\d+\s+pages?\b/.test(head.lead) && head.views, `${at} 4b ${s.tag} (GEM-214): the Script header names no page count; Write / Board stay ${JSON.stringify(head)}`)
        if (SHOTS) { await crop(`item4-head-${s.tag}`, SS + '[data-testid="script-toolbar"]'); await crop(`item4-page-${s.tag}`, SS + '.fss2-desk') }
      }
    }
  }

  // Item 5 (review sheet "home", review sheet "audio"): GEM-213 every Recent card caption has the same number of lines;
  // GEM-216 (part) "same length · residual" does not run into the lanes (a quiet fact in the inspector), the stem S / M
  // sit in the lane header (not over the lane), a silent stem says "silent".
  if (ITEMS.includes('5')) {
    const START = '[data-testid="project-start"]'
    const { FRAME_FAKE, frameData, seedScript } = require('../lib/frame-fake.cjs')
    const ROWS = [
      { project_id: 'prj_' + '1'.repeat(32), name: 'Sample film 10', available: true, item_count: 10, cover: null },
      { project_id: 'prj_' + '2'.repeat(32), name: 'Sample film', available: true, item_count: 29, cover: null, folder: 'Sample film 2' },
      { project_id: 'prj_' + '3'.repeat(32), name: 'Sample film', available: true, item_count: 7, cover: null, folder: 'Sample film 8' },
      { project_id: 'prj_' + '4'.repeat(32), name: 'One Sec', available: true, item_count: 58, cover: null }]
    const FAKE = `(() => { const base = window.fakeRest; const R = ${JSON.stringify(ROWS)}
      window.fakeRest = (u, o) => u === '/projects/recent' ? Promise.resolve({ projects: R }) : base(u, o) })()`
    for (const s of SIZES) {
      await size(s)
      await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k] })
      PL.shootLive = false
      await PL.install('full', { keepChooser: true, session: null, before: [seedScript(frameData()), FRAME_FAKE, FAKE] })
      await wait(q => document.querySelectorAll(q + ' [data-testid="project-recent"]').length === 4 && document.querySelector(q + ' [data-testid="project-loose"]'), START, 8000)
      await wait(q => [...document.querySelectorAll(q + ' [data-testid="project-recent"], ' + q + ' [data-testid="project-loose"]')].every(t => /item/.test(t.textContent)), START, 6000)
      const cards = await page.evaluate(q => [...document.querySelectorAll(q + ' [data-testid="project-recent"], ' + q + ' [data-testid="project-loose"]')].map(t => {
        const parts = [...t.children].filter(c => !c.classList.contains('fss-pic') && c.getClientRects().length)
        const lines = parts.reduce((n, c) => { const lh = parseFloat(getComputedStyle(c).lineHeight) || 16; return n + Math.round(c.getBoundingClientRect().height / lh) }, 0)
        return { name: (t.querySelector('.fss-name') || {}).textContent, lines, text: parts.map(c => c.textContent).join(' | ') } }), START)
      PL.step(cards.length >= 4 && new Set(cards.map(c => c.lines)).size === 1 && cards.some(c => /Sample film 2/.test(c.text)), `${at} 5a ${s.tag} (GEM-213): every Recent card caption has the same number of lines (the folder joins the count line) ${JSON.stringify(cards)}`)
      if (SHOTS) await crop(`item5-recent-${s.tag}`, START + ' [data-testid="project-recent"]')
    }
    // Audio: stems done (the four stems of audio-stems.cjs, Drums silent: all-zero peaks).
    const SH = '[data-slot="shoot"] '
    const STEMS = () => {
      const S = window.__stems = { calls: [] }
      const peaks = (f, z) => Array.from({ length: 400 }, (_, i) => { const a = z ? 0 : 0.1 + 0.6 * Math.abs(Math.sin(i / f)); return [-a, a] })
      const result = { schema: 'studio.audio-stems/1', split: 'four', label: '4 stems', model_label: 'HDEMUCS', sample_rate: 44100, channels: 2, seconds: 30, took_seconds: 4.3,
        stems: [['vocals', 'Vocals', 7, false], ['drums', 'Drums', 3, true], ['bass', 'Bass', 11, false], ['other', 'Other', 5, false]].map(([id, label, f, z]) => ({ id, label, seconds: 30, peaks: id === 'other' ? [] : peaks(f, z) })),
        measured: { mix_frames: 1323000, stem_frames: {}, lengths_equal: true, max_length_difference_ms: 0, residual_db: -7.7 } }
      const base = window.fakeRest
      window.fakeRest = async (url, opts = {}) => { const b = opts.body || {}
        if (url === '/audio/stems/read') return { ok: true, split: b.split, result, splits: { vocals_rest: { ready: true, reasons: [] }, four: { ready: true, reasons: [] } }, labels: { vocals_rest: 'Vocals + rest', four: '4 stems' }, models: { vocals_rest: 'Mel-Band RoFormer', four: 'HDEMUCS' } }
        if (url.startsWith('/audio/stems/')) return { error: { code: 'stems_missing', message: 'no sound in the harness' } }
        return base(url, opts) } }
    const PROJECT = { project_id: 'prj_' + '6'.repeat(32), name: 'Harbour', revision: 1, approved_roots: ['C:/music'], shoot: { revision: 1, state: {} } }
    for (const s of SIZES) {
      await size(s)
      await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false })
      PL.shootLive = true
      PL.savedStorage = { 'filmSuite.page.module': 'shoot', 'filmSuite.page.jobsOpen': false }
      await PL.install('full', { before: STEMS })
      await page.evaluate(() => { window.__fake.unanalysed = true })
      await page.evaluate(p => window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 3701 }), PROJECT)
      await page.click('[data-seg="music"]').catch(() => {})
      await page.evaluate(p => { window.hermesDesktop.selectPaths = async () => [p] }, 'C:/music/long-song.wav')
      await require('./audio-edit-open-song.cjs')(page, SH)
      await wait(q => { const e = document.querySelector(q + '[data-testid="aud-stems"]'); return e && e.dataset.state === 'done' && e.querySelectorAll('[data-testid="aud-stem"]').length === 4 }, SH, 20000)
      for (const mode of ['dark', 'light']) {
      await theme(page, mode)
      const a = await page.evaluate(q => {
        const lanes = [...document.querySelectorAll(q + '[data-testid="aud-stem"]')]
        const res = lanes.map(l => { const hd = l.querySelector('[data-testid="trk-head"]'), w = l.querySelector('.aud-stem-w'), hb = hd && hd.getBoundingClientRect(), wb = w && w.getBoundingClientRect()
          const btns = [...l.querySelectorAll('[data-testid="aud-stem-solo"], [data-testid="aud-stem-mute"]')].map(b => b.getBoundingClientRect())
          return { id: l.dataset.id, inHead: Boolean(hb) && btns.length === 2 && btns.every(b => b.left >= hb.left - 0.5 && b.right <= hb.right + 0.5), overLane: Boolean(wb) && btns.some(b => b.right > wb.left + 0.5 && b.left < wb.right), silent: /silent/i.test(l.textContent), w: hb ? Math.round(hb.width) : 0 } })
        const meas = document.querySelector(q + '[data-testid="aud-stems-measured"]'), mb = meas && meas.getBoundingClientRect()
        const lanesBox = (document.querySelector(q + '[data-testid="aud-stems-lanes"]') || document.body).getBoundingClientRect()
        const inLanes = Boolean(mb && mb.width && meas.textContent.trim() && mb.top < lanesBox.bottom && mb.bottom > lanesBox.top && mb.left < lanesBox.right && mb.right > lanesBox.left && !meas.closest('[data-testid="trk-head"]'))
        const insp = [...document.querySelectorAll(q + '[data-testid="aud-insp-stems"]')].map(e => e.textContent).join(' ')
        const buttons = [...document.querySelectorAll(q + '[data-testid="aud-toolrow"] button')].filter(e => e.getClientRects().length).map(e => ({ id: e.dataset.testid, h: e.getBoundingClientRect().height }))
        const ph = document.querySelector(q + '[data-testid="mpro-playhead"]'), pb = ph && ph.getBoundingClientRect()
        const overlaps = [...document.querySelectorAll(q + '[data-testid="aud-stem-solo"], ' + q + '[data-testid="aud-stem-mute"]')].filter(e => { const b = e.getBoundingClientRect(); return pb && b.left < pb.right && b.right > pb.left && b.top < pb.bottom && b.bottom > pb.top }).length
        return { res, inLanes, measured: meas ? meas.textContent : null, insp: /residual/.test(insp) || /same length/.test(insp), buttons, overlaps, playhead: Boolean(pb) }
      }, SH)
      PL.step(!a.inLanes, `${at} 5b ${s.tag} (GEM-216): "same length · residual" does not sit in the lanes ${JSON.stringify({ measured: a.measured, inLanes: a.inLanes, insp: a.insp })}`)
      PL.step(a.res.length === 4 && a.res.every(r => r.inHead && !r.overLane), `${at} 5c ${s.tag} (GEM-216): every stem's S / M sit in its lane header, none over the lane ${JSON.stringify(a.res)}`)
      // Design change w36-disabled 2 (not a weakened check): Other now exercises an empty peak list too.
      PL.step(a.res.filter(r => r.id === 'drums' || r.id === 'other').every(r => r.silent) && a.res.filter(r => r.id !== 'drums' && r.id !== 'other').every(r => !r.silent), `${at} 5d ${s.tag}: silent and empty stems say silent, sounding stems do not ${JSON.stringify(a.res.map(r => [r.id, r.silent]))}`)
      PL.step(a.buttons.length > 0 && a.buttons.every(b => Math.abs(b.h - 28) < 0.5), `${at} 5e ${s.tag} ${mode}: every visible Audio tool-row control is 28 px ${JSON.stringify(a.buttons)}`)
      PL.step(a.playhead && a.overlaps === 0, `${at} 5f ${s.tag} ${mode}: the playhead does not overlap stem buttons ${JSON.stringify({ playhead: a.playhead, overlaps: a.overlaps })}`)
      const zoomOff = await page.evaluate(q => {
        const button = document.querySelector(q + '[data-testid="mpro-zoom-out"]')
        const overview = document.querySelector(q + '[data-testid="mpro-overview"]')
        if (!button) return null
        const before = overview && overview.getAttribute('aria-valuetext')
        button.focus()
        const event = new MouseEvent('click', { bubbles: true, cancelable: true })
        button.dispatchEvent(event)
        return { disabled: button.disabled, aria: button.getAttribute('aria-disabled'), tip: button.title, focused: document.activeElement === button, prevented: event.defaultPrevented, before, after: overview && overview.getAttribute('aria-valuetext') }
      }, SH)
      PL.step(Boolean(zoomOff && !zoomOff.disabled && zoomOff.aria === 'true' && zoomOff.focused && zoomOff.prevented && zoomOff.before === zoomOff.after && zoomOff.tip === 'Zoom out · Whole song in view' /* w36-disabled-2: shortened to Music R-18's 8-word title limit */), `${at} Audio zoom out ${s.tag} ${mode}: focusable, explains the limit, guarded on activation ${JSON.stringify(zoomOff)}`)
      if (zoomOff && zoomOff.focused) {
        await page.keyboard.press('Enter')
        await page.keyboard.press('Space')
        const afterKeys = await page.getAttribute(SH + '[data-testid="mpro-overview"]', 'aria-valuetext')
        PL.step(afterKeys === zoomOff.before, `${at} Audio zoom out ${s.tag} ${mode}: Enter and Space do not change the view`)
      }
      }
      if (SHOTS) await crop(`item5-stems-${s.tag}`, SH + '[data-testid="aud-stems"]')
    }
  }
  PL.frame = null
}
