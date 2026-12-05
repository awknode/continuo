'use strict'
const MC = require('../lib/media-col.cjs') // w39-p2-chrome: the Media column's ONE toggle and ONE library button
// Page-live section W39Face (--only W39Face), lane w39-face: the artist's own notes that a rule already decides
// (a review report section 2). Items (W39_FACE_ITEMS, default all), each red on the base bundle:
// 1 Deliver Writes starts closed (row 2); 2 Video footer without place/time (row 7); 3 Video viewer bar = take name
// only (row 14); 4 one Mute/Solo pair for Cut and Audio (row 5); 5 a picture Hermes keeps is in the kept list at once
// (row 18); 8 Media column skeletons at final size (row 8); 9 Remove folder… on the library's folder rows (tester note). Measured from the DOM at 1456 and 496. No fixed waits.
const path = require('path')
module.exports = PL => async () => {
  const { page, fs } = PL
  const ITEMS = (process.env.W39_FACE_ITEMS || '1,2,3,4,5,6,8,9').split(',')
  const errors0 = PL.errors.length
  const guarded = async (name, fn) => { try { await fn() } catch (error) { PL.step(false, `W39Face ${name}: the item stopped: ${String(error && error.message || error).split(String.fromCharCode(10))[0]}`) } }

  // ---- Item 1: Deliver Writes: default collapsed, summary retained, disclosure still works.
  if (ITEMS.includes('1')) {
    const TL = '[data-slot="timeline"] ', D = TL + '[data-testid="tl-deliver"] '
    const state = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'timeline', 'sample-cut.json'), 'utf8')).state
    const project = { project_id: 'prj_' + '34'.repeat(16), name: 'Sample film', revision: 1, shoot: { revision: 1, state: {} } }
    const fake = () => {
      const base = window.fakeRest
      window.fakeRest = async (url, opts = {}) => {
        const t = window.__w39
        if (!t) return base(url, opts)
        if (url === '/projects/timeline/read') return { exists: true, revision: 1, state: t.state, sources: [] }
        if (url === '/projects/timeline/export/check') return { schema: 'studio.timeline-export-check/1', ok: true, blocking: 0, warnings: 0, rate: { num: 24, den: 1 }, items: [], package_name: 'Sample-film_20261109-102954', package_stamp: '20261109-102954' }
        if (url === '/projects/timeline/export/queue') return { schema: 'studio.timeline-export-queue/1', action: 'list', jobs: [], running: null, waiting: 0 }
        return base(url, opts)
      }
    }
    for (const w of [1456, 496]) {
      PL.frame = w === 496 ? { w: 496, h: 900 } : null
      await page.setViewportSize({ width: 1456, height: 900 })
      await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
      PL.shootLive = false
      await PL.install('full', { before: [fake] })
      await page.evaluate(s => { window.__w39 = { state: s } }, state)
      await page.evaluate(p => window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 3901 }), project)
      await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"]', { timeout: 10000 })
      await page.evaluate(s => document.querySelector(s + '[data-testid="tl"]').focus(), TL)
      await page.keyboard.press('Control+m')
      await page.waitForSelector(D + '[data-testid="tl-deliver-settings"]', { timeout: 10000 })
      const read = () => page.evaluate(s => { const sec = document.querySelector(s + '[data-testid="tl-deliver-writes-sec"]'), val = document.querySelector(s + '[data-testid="tl-deliver-writes-value"]'), body = document.querySelector(s + '[data-testid="tl-deliver-writes"]'); const b = sec && sec.querySelector('button'); const r = sec && sec.getBoundingClientRect(); return { exists: !!sec, expanded: b && b.getAttribute('aria-expanded'), summary: val && val.textContent, body: !!body, height: r && r.height } }, D)
      const closed = await read()
      if (w === 1456) {
        PL.step(closed.exists && closed.expanded === 'false' && /\d+ files?/.test(closed.summary || '') && !closed.body && closed.height > 0, `W39Face 1 ${w} default closed summary ${JSON.stringify(closed)}`)
        await PL.shot('w39-face-1-default-1456')
        await page.locator(D + '[data-testid="tl-deliver-writes-sec"] button').first().click()
        const open = await read()
        PL.step(open.expanded === 'true' && open.body && open.height > closed.height, `W39Face 1 ${w} disclosure opens list ${JSON.stringify(open)}`)
      } else {
        PL.step(!closed.exists, `W39Face 1 ${w} compact Deliver omits Writes ${JSON.stringify(closed)}`)
      }
    }
    PL.frame = null
  }

  // ---- Items 2 + 3: the Video page (local MiniMax H3, the default model of the real catalog).
  const SH = '[data-slot="shoot"] '
  const openVideo = async w => {
    PL.frame = null
    await page.setViewportSize({ width: w, height: 900 })
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false; window.__storage['filmSuite.shoot.dockTab'] = 'shot'; if (window.__fake) { window.__fake.shootJobs = {}; window.__fake.shootSubmits = [] } })
    PL.shootLive = true
    await PL.install('full')
    await PL.decideNoProject()
    await page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
    await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="fsh-target"]'); const o = e && e.options[e.selectedIndex]; return Boolean(o && o.dataset.provider) }, SH, { timeout: 8000 })
  }
  // Under 900 px the footer line lives in the Controls sheet (Generate alone shows in the compact footer).
  const exposeFoot = async () => {
    const shown = () => page.evaluate(s => { const e = document.querySelector(s + '[data-testid="fsh-foot-line"]'); return Boolean(e && e.getClientRects().length) }, SH)
    if (!(await shown()) && await page.$(SH + '[data-testid="fsh-sheet-btn-controls"]')) {
      const open = await page.evaluate(s => (document.querySelector(s + '[data-testid="fsh"]') || { dataset: {} }).dataset.sheet === 'controls', SH)
      if (!open) await page.click(SH + '[data-testid="fsh-sheet-btn-controls"]', { timeout: 3000 })
      await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="fsh-foot-line"]'); return Boolean(e && e.getClientRects().length) }, SH, { timeout: 3000 }).catch(() => {})
    }
  }
  const foot = () => page.evaluate(s => {
    const q = sel => document.querySelector(s + sel), R = e => e.getBoundingClientRect(), vis = e => Boolean(e && e.getClientRects().length)
    const line = q('[data-testid="fsh-foot-line"]'), g = q('[data-testid="fsh-generate"]')
    const text = line ? [...line.querySelectorAll('.fsh-nl-a')].filter(vis).map(e => e.textContent.trim()).join(' | ') : ''
    return { shown: vis(line), text, where: (q('[data-testid="fsh-foot-where"]') || {}).textContent || '', next: (q('[data-testid="fsh-foot-next"]') || {}).textContent || '', title: line ? line.title : '',
      takes: document.querySelectorAll(s + '[data-testid="fsh-strip"] [data-testid="fsh-take"]').length, under: vis(line) && vis(g) ? R(line).top >= R(g).bottom - 1 : false,
      place: /\bLocal\b|~\s*\d|\babout\b|\d+\s*min\b/.test(line ? line.innerText : '') }
  }, SH)
  if (ITEMS.includes('2')) for (const w of [1456, 496]) await guarded(`2 ${w}`, async () => {
    await openVideo(w)
    await exposeFoot()
    const f = await foot()
    // Image's footer (63fdd895, GEM-220): Generate × N, no "Local · about N s". Video: the take number stays (it exists
    // nowhere else before Generate), the usual time is the line's tooltip.
    PL.step(f.shown && !f.place && f.where === '' && f.next === `Take ${f.takes + 1}` && f.under && /Usually/.test(f.title),
      `W39Face 2 ${w}: the Video footer line has no place and no time (like Image's), only "Take N"; the usual time is its tooltip ${JSON.stringify(f)}`)
    if (w === 1456) await PL.shot('w39-face-2-footer-1456')
  })

  if (ITEMS.includes('3')) for (const w of [1456, 496]) await guarded(`3 ${w}`, async () => {
    await openVideo(w)
    await exposeFoot()
    await page.fill(SH + '[data-testid="fsh-prompt-input"]', '[Shot 1] The gull glides over the boats.')
    await page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, SH, { timeout: 5000 })
    await page.click(SH + '[data-testid="fsh-generate"]', { timeout: 3000 })
    await page.waitForSelector(SH + '[data-testid="fsh-strip"] [data-testid="fsh-take"][data-state="done"]', { timeout: 15000 })
    if (w < 900) { const open = await page.evaluate(s => (document.querySelector(s + '[data-testid="fsh"]') || { dataset: {} }).dataset.sheet === 'controls', SH); if (open) await page.click(SH + '[data-testid="fsh-sheet-btn-controls"]', { timeout: 3000 }) }
    await page.waitForSelector(SH + '[data-testid="fsh-showing"]', { timeout: 8000 })
    const bar = await page.evaluate(s => {
      const b = document.querySelector(s + '[data-testid="fsh-vbar"]'), n = document.querySelector(s + '[data-testid="fsh-showing"]')
      const vt = n && n.closest('.fsh-vtitle'), vis = e => Boolean(e && e.getClientRects().length)
      const rec = [...b.querySelectorAll('.fsh-recorded, [data-testid="fsh-recorded"]')].filter(vis).map(e => e.textContent)
      const segs = [...b.querySelectorAll('[data-testid="fsh-view"], [data-testid="fsh-work-toggle"]')].filter(vis).map(e => e.dataset.testid)
      return { name: n ? n.textContent : '', title: n ? n.title : '', vtitle: vt ? vt.innerText.trim() : '', rec, segs, h: Math.round(b.getBoundingClientRect().height) }
    }, SH)
    PL.step(bar.name === 'Take 1' && bar.vtitle === 'Take 1' && bar.rec.length === 0 && /^Take 1 · .*MiniMax H3/.test(bar.title) && bar.segs.includes('fsh-view'),
      `W39Face 3 ${w}: the viewer bar names the take only; the recorded line (model · length · took) is the name's tooltip; Player/Compare stays ${JSON.stringify(bar)}`)
    if (w === 1456) await PL.shot('w39-face-3-vbar-1456')
  })
  // ---- Item 4: ONE Mute / Solo pair in Cut's sound head and Audio's stem head: order M then S, 24 px, the same
  // paint, pressed = the neutral selection look (no accent). Measured on both pages.
  if (ITEMS.includes('4')) {
    const { SEL_LOOK, isSelLook } = require('../lib/sel-look.cjs')
    const TL = '[data-slot="timeline"] ', SH = '[data-slot="shoot"] '
    const DOCS = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'timeline', 'sound', 'docs.json'), 'utf8'))
    const pair = (scope, muteSel, soloSel) => page.evaluate(([s, m, o]) => {
      const a = document.querySelector(s + m), b = document.querySelector(s + o)
      if (!a || !b) return null
      const look = e => { const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return { w: Math.round(r.width), h: Math.round(r.height), cls: e.className, bw: cs.borderTopWidth, radius: cs.borderTopLeftRadius, weight: cs.fontWeight, bg: cs.backgroundColor, color: cs.color, text: e.textContent, title: e.title } }
      return { m: look(a), s: look(b), mFirst: a.getBoundingClientRect().left < b.getBoundingClientRect().left }
    }, [scope, muteSel, soloSel])
    const pressedLook = sel => page.evaluate(sel => window.__selLook(document.querySelector(sel)), sel)
    for (const w of [1456, 496]) await guarded(`4 ${w}`, async () => {
      // Cut: the sound tracks A1-A3 of the TlSound fixture.
      PL.frame = w === 496 ? { w: 496, h: 900 } : null
      await page.setViewportSize({ width: 1456, height: 900 })
      await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
      PL.shootLive = false
      const cutFake = () => { const base = window.fakeRest; window.fakeRest = async (url, opts = {}) => {
        const t = window.__w39c; if (!t) return base(url, opts)
        if (url === '/projects/timeline/read') return { exists: true, revision: t.rev, state: t.state, sources: [] }
        if (url === '/projects/timeline/peaks') return { error: { code: 'source_offline', message: 'offline', retryable: false, next: '' } }
        return base(url, opts) } }
      await PL.install('full', { before: [cutFake] })
      await page.evaluate(st => { st.timelines[0].tracks.find(x => x.id === 'A1').solo = true; window.__w39c = { state: st, rev: 1, applied: [] } }, JSON.parse(JSON.stringify(DOCS.mix)))
      await page.evaluate(p => window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 3904 }), { project_id: 'prj_' + '39'.repeat(16), name: 'Night Bus', revision: 1, shoot: { revision: 1, state: {} } })
      await page.waitForSelector(TL + '[data-testid="tl-mute-A1"]', { timeout: 10000 })
      // A2 released, A1 soloed in the fixture state (the page draws both from the track state).
      const cut = await pair(TL, '[data-testid="tl-mute-A2"]', '[data-testid="tl-solo-A2"]')
      await page.evaluate(SEL_LOOK)
      const cutOn = await pressedLook(TL + '[data-testid="tl-solo-A1"]')
      if (w === 1456) await PL.shot('w39-face-4-cut-ms-1456')
      // Audio: a song with four finished stems.
      const stems = () => { const base = window.fakeRest; const peaks = f => Array.from({ length: 400 }, (_, i) => { const a = 0.1 + 0.6 * Math.abs(Math.sin(i / f)); return [-a, a] })
        const result = { schema: 'studio.audio-stems/1', split: 'four', label: '4 stems', model_label: 'HDEMUCS', sample_rate: 44100, channels: 2, seconds: 30, took_seconds: 4, stems: [['vocals', 'Vocals', 7], ['drums', 'Drums', 3], ['bass', 'Bass', 11], ['other', 'Other', 5]].map(([id, label, f]) => ({ id, label, seconds: 30, peaks: peaks(f) })), measured: { mix_frames: 1, stem_frames: {}, lengths_equal: true, max_length_difference_ms: 0, residual_db: -28.1 } }
        window.fakeRest = async (url, opts = {}) => url === '/audio/stems/read' ? { ok: true, split: 'four', result, splits: { vocals_rest: { ready: true, reasons: [] }, four: { ready: true, reasons: [] } }, labels: { vocals_rest: 'Vocals + rest', four: '4 stems' }, models: { vocals_rest: 'Mel-Band RoFormer', four: 'HDEMUCS' } } : base(url, opts) }
      await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false })
      PL.shootLive = true
      await PL.install('full', { before: [stems] })
      await page.evaluate(() => { window.__fake.unanalysed = true })
      await page.evaluate(p => window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 3905 }), { project_id: 'prj_' + '6'.repeat(32), name: 'Harbour', revision: 1, approved_roots: ['C:/music'], shoot: { revision: 1, state: {} } })
      await page.click('[data-seg="music"]')
      await page.waitForSelector(SH + '[data-testid="fmu"]', { timeout: 8000 })
      await page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['C:/music/long-song.wav'] })
      await require('./audio-edit-open-song.cjs')(page, SH)
      const V = '[data-testid="aud-stem"][data-id="vocals"] '
      await page.waitForSelector(SH + V + '[data-testid="aud-stem-mute"]', { timeout: 20000 })
      const aud = await pair(SH, V + '[data-testid="aud-stem-mute"]', V + '[data-testid="aud-stem-solo"]')
      await page.click(SH + V + '[data-testid="aud-stem-solo"]')
      await page.waitForFunction(s => document.querySelector(s).getAttribute('aria-pressed') === 'true', SH + V + '[data-testid="aud-stem-solo"]', { timeout: 5000 }).catch(() => {})
      await page.evaluate(SEL_LOOK)
      const audOn = await pressedLook(SH + V + '[data-testid="aud-stem-solo"]')
      if (w === 1456) await PL.shot('w39-face-4-audio-ms-1456')
      const same = (a, b) => Boolean(a && b && a.cls === b.cls && a.w === b.w && a.h === b.h && a.bw === b.bw && a.radius === b.radius && a.weight === b.weight && a.bg === b.bg && a.color === b.color)
      const ok24 = p => Boolean(p && [p.m, p.s].every(x => x.w === 24 && x.h === 24) && p.mFirst && p.m.text === 'M' && p.s.text === 'S' && /^Mute /.test(p.m.title) && /^Solo /.test(p.s.title))
      PL.step(ok24(cut) && ok24(aud) && same(cut.m, aud.m) && same(cut.s, aud.s) && isSelLook(cutOn) && isSelLook(audOn),
        `W39Face 4 ${w}: Cut's sound heads (A2 released, A1 soloed) and Audio's stem head draw the same M / S pair (order M S, 24 px, same class and paint), pressed = the neutral selection look, no accent ${JSON.stringify({ cut, aud, cutOn: cutOn && [cutOn.bg, cutOn.color, cutOn.accent], audOn: audOn && [audOn.bg, audOn.color, audOn.accent] })}`)
    })
    PL.frame = null
  }

  // ---- Item 5: a picture Hermes keeps (continuo_image_keep -> /projects/image-producer/keep, then the backend's
  // jobs.changed reason "kept" + media.changed) is in the page's kept list at once and add_reference admits it, no reload.
  if (ITEMS.includes('5')) for (const w of [1456, 496]) await guarded(`5 ${w}`, async () => {
    const IM = '[data-slot="image"] '
    PL.frame = w === 496 ? { w: 496, h: 900 } : null
    await page.setViewportSize({ width: 1456, height: 900 })
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
    await PL.install('full')
    await page.waitForSelector(IM + '[data-testid="fim-model"][data-source="catalog"]', { timeout: 8000 })
    const agentOnce = (action, payload = {}) => page.evaluate(async ([action, payload]) => {
      const B = window.__fake.bridge
      const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
      const now = Date.now() / 1000
      B.pending.push({ schema: 'studio.image-ui-action/1', action_id: id, window_id: B.window, action, payload, expected_revision: B.revision, context_key: B.state.context_key, created_at: now, expires_at: now + 30 })
      for (let i = 0; i < 200; i += 1) { if (B.acks[id]) return B.acks[id]; await new Promise(r => setTimeout(r, 50)) }
      return null
    }, [action, payload])
    const agent = async (action, payload = {}) => { for (let n = 0; n < 4; n += 1) { const rev = await page.evaluate(() => window.__fake.bridge.revision); const a = await agentOnce(action, payload); if (!a || a.reason_code !== 'image_state_conflict') return a; await page.waitForFunction(r => window.__fake.bridge.revision > r, rev, { timeout: 8000 }) } return agentOnce(action, payload) }
    // A model with a reference strip (as W24Rest): Qwen Image 2.1 Create.
    await page.click(IM + '[data-testid="fim-family"]')
    await page.click(IM + '[data-family="qwen_image_2_1"]')
    await page.waitForFunction(() => { const st = window.__fake.bridge.state; return Boolean(st && st.references && st.references.length && st.kept) }, null, { timeout: 8000 })
    const kept0 = await page.evaluate(() => (window.__fake.bridge.state.kept || []).map(k => k.job_id))
    // Hermes keeps a published picture the page never kept: the backend route (fake) records it, then pushes its events.
    const JOB = 'imgjob_' + '3'.repeat(32)
    const scope = await page.evaluate(() => (window.__fake.lastJobsBody && window.__fake.lastJobsBody.owner_scope) || null)
    await page.evaluate(async ([id, scope]) => {
      await window.fakeRest('/projects/image-producer/keep', { method: 'POST', body: { schema: 'studio.image-producer-operation/1', kind: 'image_producer_keep', owner_scope: scope, image_producer_job_id: id, name: 'Hermes keep' } })
      window.__emit('jobs.changed', { job_ids: [id], reason: 'kept', ...(scope ? { owner_scope: scope } : {}) })
      window.__emit('media.changed', scope ? { owner_scope: scope } : {})
    }, [JOB, scope])
    const listed = await page.waitForFunction(id => (window.__fake.bridge.state.kept || []).some(k => k.job_id === id), JOB, { timeout: 6000 }).then(() => true, () => false)
    const add = await agent('add_reference', { job_id: JOB })
    const refs = await page.evaluate(() => (window.__fake.bridge.state.references[0] || { items: [] }).items.map(i => i.job_id))
    PL.step(listed && add && add.ok === true && !kept0.includes(JOB),
      `W39Face 5 ${w}: a picture Hermes kept is in the page's kept list at once (no reload) and add_reference admits it ${JSON.stringify({ listed, add, refs, kept0: kept0.length })}`)
    PL.modelMode = 'ready'; PL.v2Mode = null
  })

  // ---- Item 8: the Media column draws skeleton tiles at their final size while the feed reads the first time; when the
  // pictures arrive the cells keep their boxes (no layout jump). The feed is held by the fake until the step releases it.
  if (ITEMS.includes('8')) for (const w of [1456, 496]) await guarded(`8 ${w}`, async () => {
    const { FRAME_FAKE, frameData, scriptViews, seedScript } = require('../lib/frame-fake.cjs')
    const COL = '[data-testid="media-column"]'
    const PROJECT = { project_id: 'prj_' + '7'.repeat(32), name: 'Harbour film', revision: 1 }
    const HOLD = () => { const base = window.fakeRest; window.__w39hold = new Promise(r => { window.__w39release = r })
      window.fakeRest = async (url, opts = {}) => { if (url === '/media/feed' && !(opts.body || {}).mark && !((opts.body || {}).limit === 1)) await window.__w39hold; return base(url, opts) } }
    PL.frame = w === 496 ? { w: 496, h: 900 } : null
    await page.setViewportSize({ width: 1456, height: 900 })
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false
    await PL.install('full', { before: [seedScript(frameData({ views: scriptViews(PROJECT.name) })), FRAME_FAKE, HOLD] })
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 3908 }) }, PROJECT)
    // At 496 the column is a drawer: open it the artist's way (its frame-bar toggle) when it is not docked.
    const shownCol = () => page.evaluate(c => { const e = document.querySelector(c); return Boolean(e && e.getClientRects().length && e.getBoundingClientRect().width > 0) }, COL)
    await page.waitForSelector(COL, { timeout: 8000 }).catch(() => {})
    if (!(await shownCol())) await page.click(MC.SHOW_COL, { timeout: 3000 }).catch(() => {})
    const cells = sel => page.evaluate(([c, s]) => [...document.querySelectorAll(c + ' ' + s)].slice(0, 4).map(e => { const f = e.querySelector('.fmc-frame'), r = (f || e).getBoundingClientRect(), cr = e.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), ch: Math.round(cr.height) } }), [COL, sel])
    const sk = await page.waitForSelector(COL + ' [data-testid="media-col-skel"]', { timeout: 6000 }).then(() => true, () => false)
    const before = sk ? await cells('[data-testid="media-col-skel"]') : []
    const prose = await page.evaluate(c => { const s = document.querySelector(c + ' [data-testid="media-col-skeleton"]'); return s ? { hidden: s.getAttribute('aria-hidden'), anim: getComputedStyle(s.querySelector('.fmc-skel')).animationName } : null }, COL)
    if (w === 1456) await PL.shot('w39-face-8-column-skeleton-1456')
    await page.evaluate(() => window.__w39release && window.__w39release())
    await page.waitForSelector(COL + ' [data-testid="media-col-item"]', { timeout: 8000 })
    await page.waitForFunction(c => !document.querySelector(c + ' [data-testid="media-col-skel"]'), COL, { timeout: 4000 }).catch(() => {})
    const after = await cells('[data-testid="media-col-item"]')
    const same = before.length && after.length && before.slice(0, Math.min(before.length, after.length)).every((b, i) => Math.abs(b.w - after[i].w) <= 1 && Math.abs(b.h - after[i].h) <= 1 && Math.abs(b.x - after[i].x) <= 1 && Math.abs(b.y - after[i].y) <= 1 && Math.abs(b.ch - after[i].ch) <= 1)
    PL.step(sk && before.length >= 2 && Boolean(prose && prose.hidden === 'true') && same,
      `W39Face 8 ${w}: while the feed reads the column shows skeleton tiles at the final size (aria-hidden, no text); the pictures land in the same boxes (frame x/y/w/h and cell height within 1 px) ${JSON.stringify({ sk, before, after, prose })}`)
  })

  // ---- Item 9: every folder row in the library sidebar has a right-click menu (and the menu key) with "Remove folder…";
  // it asks with the folder bar's own confirm, removes through the same shootMediaApi.remove (approvedRoots + a
  // "removed" audit entry, no file call), Cancel leaves everything. At 496 the place select's folder shows its bar with
  // Stop using (measured, the compact path).
  if (ITEMS.includes('9')) for (const w of [1456, 496]) await guarded(`9 ${w}`, async () => {
    const MD = '[data-testid="film-suite-media"] '
    PL.frame = w === 496 ? { w: 496, h: 900 } : null
    await page.setViewportSize({ width: 1456, height: 900 })
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false; if (window.__fake) { window.__fake.shootJobs = {}; window.__fake.shootSubmits = [] } })
    PL.shootLive = true
    await PL.install('full')
    const now = Date.now() / 1000
    await page.evaluate(([now]) => {
      window.__fake.mediaFiles = { 'D:/footage': [{ path: 'D:/footage/a.png', name: 'a.png', kind: 'image', bytes: 210000, modified: now - 60 }], 'E:/stills': [{ path: 'E:/stills/s.png', name: 's.png', kind: 'image', bytes: 1000, modified: now - 60 }] }
      window.__w39rm = []
      const base = window.fakeRest
      window.fakeRest = async (url, opts = {}) => { if (/delete|trash|unlink|remove/i.test(url)) window.__w39rm.push(url); return base(url, opts) }
      window.hermesDesktop.selectPaths = async () => [window.__pickNext]
      window.hermesDesktop.readFileDataUrl = async () => ''
    }, [now])
    await PL.decideNoProject()
    await page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
    await page.click('[data-testid="film-suite-media-tab"]')
    await page.waitForSelector(MD, { timeout: 6000 })
    for (const root of ['D:/footage', 'E:/stills']) {
      await page.evaluate(r => { window.__pickNext = r }, root)
      if (w === 496) { await page.selectOption(MD + '[data-testid="media-lib-bin"]', '+folder') } else await page.click(MD + '[data-testid="media-add-folder"]')
      await page.waitForFunction(r => ((window.__storage.console || {}).approvedRoots || []).includes(r), root, { timeout: 6000 })
    }
    const roots = () => page.evaluate(() => [...((window.__storage.console || {}).approvedRoots || [])])
    const audit = () => page.evaluate(() => ((window.__storage.console || {}).mediaAudit || []).map(e => e.action + ' ' + e.root))
    if (w === 1456) {
      // Go to a bin (the folder bar with its ✕ is not on screen): only the row's menu can remove the folder here.
      await page.click(MD + '[data-testid="media-bin"][data-bin="all"]')
      const row = MD + '[data-folder="true"][data-root="E:/stills"]'
      await page.waitForSelector(row, { timeout: 6000 })
      const before = { roots: await roots(), bar: await page.locator(MD + '[data-testid="media-folder-remove"]').count() }
      // Cancel leaves everything.
      await page.click(row, { button: 'right' })
      await page.waitForSelector(MD + '[data-testid="media-col-menu-remove-folder"]', { timeout: 4000 })
      const menu = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="media-col-menu"] [role="menuitem"]')].map(b => b.textContent), MD)
      await page.click(MD + '[data-testid="media-col-menu-remove-folder"]')
      await page.waitForSelector(MD + '[data-testid="media-folder-confirm"]', { timeout: 4000 })
      const conf = await page.evaluate(s => { const c = document.querySelector(s + '[data-testid="media-folder-confirm"]'); return { text: c.textContent, root: c.dataset.root } }, MD)
      await page.click(MD + '[data-testid="media-folder-remove-no"]')
      await page.waitForFunction(s => !document.querySelector(s + '[data-testid="media-folder-confirm"]'), MD, { timeout: 4000 })
      const afterCancel = await roots()
      // Keyboard: focus the row, the menu key opens the same menu.
      await page.focus(row)
      await page.keyboard.press('Shift+F10')
      const keyMenu = await page.waitForSelector(MD + '[data-testid="media-col-menu-remove-folder"]', { timeout: 4000 }).then(() => true, () => false)
      const focused = await page.evaluate(() => (document.activeElement && document.activeElement.dataset.testid) || '')
      await page.keyboard.press('Enter')
      await page.waitForSelector(MD + '[data-testid="media-folder-confirm"]', { timeout: 4000 })
      await PL.shot('w39-face-9-remove-folder-1456')
      await page.click(MD + '[data-testid="media-folder-remove-yes"]')
      await page.waitForFunction(() => !((window.__storage.console || {}).approvedRoots || []).includes('E:/stills'), null, { timeout: 6000 })
      const gone = await page.locator(row).count()
      const after = { roots: await roots(), audit: await audit(), rm: await page.evaluate(() => window.__w39rm) }
      PL.step(before.bar === 0 && JSON.stringify(menu) === '["Remove folder…"]' && /^Stop using stills\? The files stay where they are; Continuo stops reading them\./.test(conf.text) && conf.root === 'E:/stills' &&
        JSON.stringify(afterCancel) === JSON.stringify(before.roots) && keyMenu && focused === 'media-col-menu-remove-folder' &&
        gone === 0 && JSON.stringify(after.roots) === '["D:/footage"]' && after.audit.filter(a => a.startsWith('removed')).join() === 'removed E:/stills' && after.rm.length === 0,
        `W39Face 9 ${w}: a folder row's right-click (and Shift+F10) menu offers "Remove folder…", asks with the same confirm, Cancel keeps it, Stop using removes exactly that root once, no file call ${JSON.stringify({ before, menu, conf, afterCancel, keyMenu, focused, gone, after })}`)
    } else {
      // 496: the place select picks the folder; its bar holds Stop using (the compact way to the same remove).
      await page.selectOption(MD + '[data-testid="media-lib-bin"]', 'folder:E:/stills')
      const x = MD + '[data-testid="media-folder"][data-root="E:/stills"] [data-testid="media-folder-remove"]'
      const shown = await page.waitForSelector(x, { timeout: 4000 }).then(() => true, () => false)
      const box = shown ? await page.evaluate(([s, m]) => { const r = document.querySelector(s).getBoundingClientRect(), p = document.querySelector(m.trim()).getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), inside: r.left >= p.left - 0.5 && r.right <= p.right + 0.5, pageW: Math.round(p.width) } }, [x, MD]) : null
      PL.step(shown && box.h >= 24 && box.inside && box.pageW <= 496, `W39Face 9 ${w}: at 496 (no sidebar) the place select shows the folder with its Stop using control inside the pane ${JSON.stringify({ shown, box })}`)
    }
  })

  PL.frame = null
  PL.step(PL.errors.length === errors0, `W39Face: no page errors ${JSON.stringify(PL.errors.slice(errors0, errors0 + 3))}`)
}
