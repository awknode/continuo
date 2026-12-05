'use strict'
// Film Suite page-live section W31Fix4 (--only W31Fix4): lane w31-fix4.
// Item 0 (P1 IMG-217, maintainer review): a picture Hermes submits directly (continuo_image_workflow_submit, not through the page) landed
// in Media and Jobs, but the open Image page showed nothing. Reference: Resolve's render queue and Lightroom's activity
// bar show every job of the session, whoever started it. The backend announces the submit as jobs.changed
// {reason: submitted, by: hermes} (events_1.py, test_w31_fix4_hermes_jobs.py); the fake emits exactly that.
// Wanted: within 2 s an empty stage shows the run on the hand run's running line with origin Hermes, and its picture
// when done; a stage that shows a picture keeps it (never replaced without the artist), the run sits in the takes strip
// as a running Hermes tile and opens on a click once done. Conditions only, no fixed waits.
module.exports = PL => async () => {
  const page = PL.page, at = 'W31Fix4', IM = '[data-slot="image"] '
  const ITEMS = (process.env.W31F_ITEMS || '0,1,2,3').split(',')
  if (ITEMS.includes('0')) {
    await page.setViewportSize({ width: 1600, height: 1000 })
    PL.frame = null
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null; PL.pushEvents = true
    await PL.install('full')
    await page.waitForSelector(IM + '[data-testid="fim-model"][data-source="catalog"]', { timeout: 8000 })
    await page.waitForFunction(() => window.__fake.pings > 0 && (window.__emitted || []).some(e => e.name === 'hello'), null, { timeout: 8000 })
    await page.waitForFunction(() => Boolean(window.__fake.lastJobsBody && window.__fake.lastJobsBody.owner_scope), null, { timeout: 8000 })
    // Hermes' submit: the job exists in the backend (status / picture answer it) and is announced; nothing went through the page.
    const hermesSubmit = (id, hue) => page.evaluate(([id, hue]) => {
      const S = window.__fake
      S.runs[id] = { prompt: 'a lighthouse at dusk, film still', seed: 7, render_spec: null, polls: 0, hue }
      S.hold = id
      window.__w31at = performance.now()
      window.__emit('jobs.changed', { job_ids: [id], reason: 'submitted', by: 'hermes', owner_scope: S.lastJobsBody.owner_scope })
    }, [id, hue])
    const before = await page.evaluate(() => window.__fake.submits.length)
    const ID1 = 'imgjob_' + '31a'.padEnd(32, '0'), ID2 = 'imgjob_' + '31b'.padEnd(32, '0')
    await hermesSubmit(ID1, 40)
    const ok1 = await page.waitForFunction(s => { const l = document.querySelector(s + '[data-testid="fw-live-line"]'), by = document.querySelector(s + '[data-testid="fw-live-by"]')
      return l && by && /Hermes/.test(by.textContent) ? performance.now() - window.__w31at : false }, IM, { timeout: 2000 }).then(h => h.jsonValue()).catch(() => null)
    const line1 = await page.evaluate(s => { const l = document.querySelector(s + '[data-testid="fw-live-line"]'); return l ? l.textContent : null }, IM)
    PL.step(ok1 != null && /Running|Step/.test(line1 || ''), `${at} 0a: within 2 s of Hermes' direct submit the empty Image stage shows the run on the running line with origin Hermes ${JSON.stringify({ ms: ok1, line1 })}`)
    await PL.shot('w31-fix4-hermes-running-1600')
    await page.evaluate(id => { window.__fake.hold = null; window.__emit('jobs.changed', { job_ids: [id], reason: 'published', owner_scope: window.__fake.lastJobsBody.owner_scope }) }, ID1)
    const pic1 = await page.waitForFunction(s => { const i = document.querySelector(s + '[data-testid="image-result"] img:not(.fw-hmark)'); return i && i.naturalWidth > 0 }, IM, { timeout: 8000 }).then(() => true).catch(() => false)
    const tile1 = await page.waitForSelector(`${IM}[data-testid="fim-tk"][data-job="${ID1}"][data-by="hermes"]`, { timeout: 8000 }).then(() => true).catch(() => false)
    PL.step(pic1 && tile1, `${at} 0b: when Hermes' run is done its picture is on the stage and in the takes strip with Hermes' mark ${JSON.stringify({ pic1, tile1 })}`)
    // A second Hermes run while the stage shows a picture: the stage keeps it; the strip shows the run running, then done.
    const shownBefore = await page.evaluate(s => (document.querySelector(s + '[data-testid="image-result"] img:not(.fw-hmark)') || {}).src || '', IM)
    await hermesSubmit(ID2, 200)
    const run2 = await page.waitForSelector(`${IM}[data-testid="fim-tk"][data-job="${ID2}"][data-by="hermes"][data-state="running"]`, { timeout: 2000 }).then(() => true).catch(() => false)
    const shownNow = await page.evaluate(s => (document.querySelector(s + '[data-testid="image-result"] img:not(.fw-hmark)') || {}).src || '', IM)
    PL.step(run2 && shownNow === shownBefore && Boolean(shownBefore), `${at} 0c: a second Hermes run joins the strip as a running Hermes tile within 2 s; the picture on the stage stays ${JSON.stringify({ run2, same: shownNow === shownBefore })}`)
    await page.evaluate(id => { window.__fake.hold = null; window.__emit('jobs.changed', { job_ids: [id], reason: 'published', owner_scope: window.__fake.lastJobsBody.owner_scope }) }, ID2)
    const done2 = await page.waitForSelector(`${IM}[data-testid="fim-tk"][data-job="${ID2}"][data-state="done"] img`, { timeout: 12000 }).then(() => true).catch(() => false)
    const still = await page.evaluate(s => (document.querySelector(s + '[data-testid="image-result"] img:not(.fw-hmark)') || {}).src || '', IM)
    PL.step(done2 && still === shownBefore, `${at} 0d: the finished Hermes picture shows in its tile, the stage still shows the artist's picture ${JSON.stringify({ done2, same: still === shownBefore })}`)
    // w33-design GEM-230: the Hermes mark in a Hermes take tile is a corner mark (< 20 % of the tile, <= 20 px), the
    // picture fills the tile (the tile rule .fim-tk img drew the mark full-tile over the picture).
    const marks = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fim-tk"][data-by="hermes"]')].map(t => {
      const tb = t.getBoundingClientRect(), m = t.querySelector('.fw-hmark'), p = t.querySelector('img:not(.fw-hmark)')
      const mb = m ? m.getBoundingClientRect() : null, pb = p ? p.getBoundingClientRect() : null
      return { tile: [Math.round(tb.width), Math.round(tb.height)], mark: mb ? [Math.round(mb.width), Math.round(mb.height)] : null, share: mb ? Math.round(100 * mb.width * mb.height / (tb.width * tb.height)) : null, pic: pb ? Math.round(100 * pb.width * pb.height / (tb.width * tb.height)) : null }
    }), IM)
    PL.step(marks.length >= 2 && marks.every(k => k.mark && k.share < 20 && k.mark[0] <= 20 && k.mark[1] <= 20 && k.pic >= 90),
      `${at} GEM-230: every Hermes take tile shows its picture (>= 90 % of the tile) with a corner mark < 20 % of the tile, <= 20 px ${JSON.stringify(marks)}`)
    await page.click(`${IM}[data-testid="fim-tk"][data-job="${ID2}"]`)
    const opened = await page.waitForFunction(([s, prev]) => { const i = document.querySelector(s + '[data-testid="image-result"] img:not(.fw-hmark)'); return i && i.naturalWidth > 0 && i.src !== prev }, [IM, shownBefore], { timeout: 8000 }).then(() => true).catch(() => false)
    const after = await page.evaluate(() => window.__fake.submits.length)
    PL.step(opened && after === before, `${at} 0e: a click on the Hermes tile opens its picture on the stage; the page itself submitted nothing ${JSON.stringify({ opened, submits: after - before })}`)
    await PL.shot('w31-fix4-hermes-strip-1600')
    PL.pushEvents = false
  }

  // ---- item 1 (P1 MED-100, owner's window Install 136): Media named a P-H3-Image / Ideogram 4 / Qwen picture "Krea 2 Turbo"
  // with "Steps undefined, CFG undefined": its render spec is studio.image-workflow-settings/1 (target_id + the descriptor's
  // controls), and Media read only the Krea fields. Reference: Lightroom's Metadata panel / Resolve's clip attributes show
  // only the fields the source carries. The fake /media/feed answers like routes/media/feed_1.py after this lane
  // (model_label from the Jobs namer, reference_count, loras).
  if (ITEMS.includes('1')) {
    await page.setViewportSize({ width: 1600, height: 1000 })
    PL.frame = null
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) if (k.startsWith('filmSuite.media')) delete window.__storage[k] })
    PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
    const now = Date.now() / 1000
    const PH3 = 'imgjob_' + 'ph3'.padEnd(32, '0').replace(/[^0-9a-f]/g, 'a'), IDEO = 'imgjob_' + 'ide'.padEnd(32, '0').replace(/[^0-9a-f]/g, 'b')
    const ITEMS1 = [
      { kind: 'image', module: 'image', item_id: PH3, label: 'Harbour at dusk', prompt: 'Harbour at dusk, a ferry, film still', target_id: 'p-h3-image-lora-edit-v1', width: 2048, height: 2048, finished_at: now - 30, kept: false, kept_name: null, kept_at: null,
        render_spec: { schema: 'studio.image-workflow-settings/1', target_id: 'p-h3-image-lora-edit-v1', controls: { seed: 4711, megapixels: 4, lora_strength: 0.8, sampler: 'euler', steps: 12 }, width: 2048, height: 2048 },
        model_label: 'P-H3-Image Edit', reference_count: 2 },
      { kind: 'image', module: 'image', item_id: IDEO, label: 'Poster', prompt: '{"high_level_description": "a poster"}', target_id: 'ideogram4-create-v1', width: 1024, height: 1024, finished_at: now - 60, kept: false, kept_name: null, kept_at: null,
        render_spec: { schema: 'studio.image-workflow-settings/1', target_id: 'ideogram4-create-v1', controls: { seed: 3, steps: 20, cfg: 7, mu: 0, std: 1.75, aspect_ratio: '1:1 (Square)', megapixels: 1 }, width: 1024, height: 1024 },
        model_label: 'Ideogram 4', reference_count: 0 }]
    const FEED = items => { const base = window.fakeRest; window.fakeRest = async (url, opts = {}) => url === '/media/feed' ? { schema: 'studio.media-feed/1', owner_scope: (opts.body || {}).owner_scope, items, sources: { image: 'ok', shoot: 'ok' } } : base(url, opts) }
    await PL.install('full', { before: [`(${FEED})(${JSON.stringify(ITEMS1)})`] })
    await page.click('[data-testid="film-suite-media-tab"]')
    const MD = '[data-testid="film-suite-media"] '
    await page.waitForSelector(`${MD}[data-testid="media-tile"][data-id="${PH3}"]`, { timeout: 10000 })
    const sub = await page.evaluate(([s, ids]) => ids.map(id => (document.querySelector(`${s}[data-testid="media-tile"][data-id="${id}"] [data-testid="media-tile-sub"]`) || {}).textContent || null), [MD, [PH3, IDEO]])
    // Design change w36-media HANDWRITING-7 (not a weakened check): the tile's one sub line is "Type · source" (the model
    // that made it); seed and steps moved off the tile into the inspector (checked in 1b). Was "P-H3-Image Edit · 12 steps ·
    // seed 4711". The intent stays: the tile names the real model, never Krea or undefined.
    PL.step(sub[0] === 'Picture · P-H3-Image Edit' && sub[1] === 'Picture · Ideogram 4' && !sub.some(t => /Krea|undefined|CFG/.test(t || '')),
      `${at} 1a: the tile names the model the picture was made with and its real values, never Krea or undefined ${JSON.stringify(sub)}`)
    await page.click(`${MD}[data-testid="media-tile"][data-id="${PH3}"]`)
    await page.waitForFunction(s => { const d = document.querySelector('[data-testid="media-settings"]'); return d && /P-H3/.test(d.innerText) }, MD, { timeout: 8000 }).catch(() => {})
    // Design change w36-media HANDWRITING-17: the inspector's Settings section is PropRows (label | value), was a <dl>.
    const det = await page.evaluate(() => { const d = document.querySelector('[data-testid="media-settings"]'); if (!d) return null; const rows = [...d.querySelectorAll('.fw-prow')]; return rows.length ? Object.fromEntries(rows.map(r => [(r.querySelector('.fw-lbl') || {}).textContent, (r.querySelector('.fw-ins-val') || {}).textContent])) : Object.fromEntries([...d.querySelectorAll('dt')].map((n, i) => [n.textContent, (d.querySelectorAll('dd')[i] || {}).textContent])) })
    PL.step(Boolean(det) && det.Model === 'P-H3-Image Edit' && det.Seed === '4711' && det.Steps === '12' && det.Megapixels === '4 MP' && det['LoRA strength'] === '0.8' && det.Sampler === 'euler' && det.Size === '2048 × 2048' && det.References === '2'
      && !('CFG' in det) && !Object.values(det).some(v => /undefined|Krea/.test(v)),
      `${at} 1b: the detail lists the picture's model, seed, steps, megapixels, LoRA strength, sampler, size and references; no Krea row, nothing undefined ${JSON.stringify(det)}`)
    await page.dblclick(`${MD}[data-testid="media-tile"][data-id="${IDEO}"]`)
    const lb = await page.waitForSelector('[data-testid="lightbox"] [data-testid="lb-settings"]', { timeout: 8000 }).then(() => page.evaluate(() => document.querySelector('[data-testid="lb-settings"]').innerText)).catch(() => null)
    PL.step(Boolean(lb) && /Ideogram 4/.test(lb) && /CFG\s*7/.test(lb) /* Design change w35-ui GEM-219 (not a weakened check): the row reads CFG */ && /Steps\s*20/.test(lb) && !/Krea|undefined/.test(lb),
      `${at} 1c: the large view's settings name Ideogram 4 with its own controls ${JSON.stringify(lb)}`)
    await PL.shot('w31-fix4-media-workflow-1600')
    await page.keyboard.press('Escape')
  }

  // ---- item 2 (P2 IMG-216): P-H3-Image Create had no Steps (seed, format, megapixels, LoRA strength, sampler only). The
  // harness serves the REAL catalog projection (model_catalog.public_catalog), so the descriptor's new Steps control shows
  // on Image like every other control, Hermes sets it with set_model + the visible field, and Generate sends it.
  if (ITEMS.includes('2')) {
    await page.setViewportSize({ width: 1600, height: 1000 })
    PL.frame = null
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
    const SENT = () => { const base = window.fakeRest; const D = window.__w31s = { bodies: [] }; window.fakeRest = async (url, opts = {}) => {
      if (url === '/projects/image-producer/workflow-health') { D.health = (D.health || 0) + 1; return { state: 'ready_static', missing_classes: [], missing_files: [], schema_mismatches: [], inference_tested: false } }
      if (url === '/projects/image-producer/workflow-submit') { D.bodies.push(JSON.parse(JSON.stringify(opts.body || {}))); return { error: { code: 'w31_probe', message: 'probe' } } }
      return base(url, opts) } }
    await PL.install('full', { before: [`(${SENT})()`] })
    await page.waitForSelector(IM + '[data-testid="fim-model"][data-source="catalog"]', { timeout: 8000 })
    await page.waitForFunction(() => { const st = window.__fake.bridge && window.__fake.bridge.state; return Boolean(st && st.context_key && st.model) }, null, { timeout: 8000 })
    const agentOnce = (action, payload = {}) => page.evaluate(async ([action, payload]) => {
      const B = window.__fake.bridge, id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join(''), now = Date.now() / 1000
      B.pending.push({ schema: 'studio.image-ui-action/1', action_id: id, window_id: B.window, action, payload, expected_revision: B.revision, context_key: B.state.context_key, created_at: now, expires_at: now + 30 })
      for (let i = 0; i < 200; i += 1) { if (B.acks[id]) return B.acks[id]; await new Promise(r => setTimeout(r, 50)) }
      return null }, [action, payload])
    const agent = async (action, payload = {}) => { for (let n = 0; n < 4; n += 1) { const rev = await page.evaluate(() => window.__fake.bridge.revision); const a = await agentOnce(action, payload); if (!a || a.reason_code !== 'image_state_conflict') return a; await page.waitForFunction(r => window.__fake.bridge.revision > r, rev, { timeout: 8000 }) } return agentOnce(action, payload) }
    const a = await agent('set_model', { family: 'p_h3_image', variant: 'create' })
    await page.waitForFunction(s => { const h = document.querySelector(s + '[data-testid="fim-model-line"]'); return h && h.textContent === 'P-H3-Image' }, IM, { timeout: 8000 }).catch(() => {})
    const field = () => page.evaluate(s => { const e = [...document.querySelectorAll(s + 'input[aria-label="Steps"]')].find(x => x.getClientRects().length); return e ? e.value : null }, IM)
    const steps0 = await field()
    const model = await page.evaluate(() => { const st = window.__fake.bridge.state; return st && st.model ? (st.model.fields || []).find(f => f.id === 'steps') || null : null })
    PL.step(Boolean(a && a.ok) && steps0 === '8' && Boolean(model) && model.value === 8, `${at} 2a: P-H3-Image shows Steps (default 8, the card's) on Image and in Hermes' state.model ${JSON.stringify({ ok: a && a.ok, steps0, model })}`)
    // The hand sets 12 in the visible field, then Generate sends it in the workflow's controls.
    const input = await page.evaluateHandle(s => [...document.querySelectorAll(s + 'input[aria-label="Steps"]')].find(x => x.getClientRects().length), IM)
    if (input.asElement()) { await input.asElement().click({ clickCount: 3 }); await page.keyboard.type('12'); await page.keyboard.press('Enter') }
    await page.waitForFunction(s => { const e = [...document.querySelectorAll(s + 'input[aria-label="Steps"]')].find(x => x.getClientRects().length); return e && e.value === '12' }, IM, { timeout: 4000 }).catch(() => {})
    await page.fill(IM + 'textarea[aria-label="Prompt"]', 'A red boat at a stone quay.')
    await page.waitForSelector(IM + '[data-testid="fim-generate"]:not([disabled]):not([aria-disabled="true"])', { timeout: 6000 }).catch(() => {}) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
    await page.click(IM + '[data-testid="fim-generate"]').catch(() => {})
    const sent = await page.waitForFunction(() => window.__w31s.bodies.length > 0 ? window.__w31s.bodies[0] : null, null, { timeout: 6000 }).then(h => h.jsonValue()).catch(() => null)
    PL.step(Boolean(sent) && sent.target_id === 'p-h3-image-lora-t2i-v1' && sent.controls && sent.controls.steps === 12, `${at} 2b: Generate sends steps 12 in the P-H3-Image workflow's controls ${JSON.stringify(sent && { target: sent.target_id, controls: sent.controls })}`)
    await PL.shot('w31-fix4-ph3-steps-1600')
  }

  // ---- item 3 (P1 IMG-223): Ideogram 4 from the page. Its prompt node reads a JSON caption; the page sent the artist's
  // plain words and the backend refused them ("prompt must be a JSON object", the fake refuses exactly so). Real renders
  // (report) showed a thin caption makes the model draw "Image blocked by safety filter", so the page sends the full
  // caption shape of the model card: summary, style, background and one framed element.
  if (ITEMS.includes('3')) {
    await page.setViewportSize({ width: 1600, height: 1000 })
    PL.frame = null
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
    const SENT3 = () => { const base = window.fakeRest; const D = window.__w31i = { bodies: [] }; window.fakeRest = async (url, opts = {}) => {
      if (url === '/projects/image-producer/workflow-health') return { state: 'ready_static', missing_classes: [], missing_files: [], schema_mismatches: [], inference_tested: false }
      if (url === '/projects/image-producer/workflow-submit') {
        const b = JSON.parse(JSON.stringify(opts.body || {})); D.bodies.push(b)
        let obj = null; try { obj = JSON.parse(b.prompt) } catch { obj = null }
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { error: { code: 'invalid_image_request', message: 'Refused: prompt must be a JSON object', reason: 'prompt must be a JSON object', problem_field: 'prompt' } }
        return { error: { code: 'w31_probe', message: 'probe' } } }
      return base(url, opts) } }
    await PL.install('full', { before: [`(${SENT3})()`] })
    await page.waitForSelector(IM + '[data-testid="fim-model"][data-source="catalog"]', { timeout: 8000 })
    await page.waitForFunction(() => { const st = window.__fake.bridge && window.__fake.bridge.state; return Boolean(st && st.context_key && st.model) }, null, { timeout: 8000 })
    const a3 = await page.evaluate(async () => {
      const Bg = window.__fake.bridge, id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join(''), now = Date.now() / 1000
      Bg.pending.push({ schema: 'studio.image-ui-action/1', action_id: id, window_id: Bg.window, action: 'set_model', payload: { family: 'ideogram4', variant: 'create' }, expected_revision: Bg.revision, context_key: Bg.state.context_key, created_at: now, expires_at: now + 30 })
      for (let i = 0; i < 200; i += 1) { if (Bg.acks[id]) return Bg.acks[id]; await new Promise(r => setTimeout(r, 50)) }
      return null })
    await page.waitForFunction(s => { const h = document.querySelector(s + '[data-testid="fim-model-line"]'); return h && h.textContent === 'Ideogram 4' }, IM, { timeout: 8000 })
    const words = 'A red wooden fishing boat moored at a stone quay at dawn.'
    await page.fill(IM + 'textarea[aria-label="Prompt"]', words)
    await page.waitForSelector(IM + '[data-testid="fim-generate"]:not([disabled]):not([aria-disabled="true"])', { timeout: 6000 }) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
    await page.click(IM + '[data-testid="fim-generate"]')
    const sent = await page.waitForFunction(() => window.__w31i.bodies.length > 0 ? window.__w31i.bodies[0] : null, null, { timeout: 6000 }).then(h => h.jsonValue())
    let cap = null; try { cap = JSON.parse(sent.prompt) } catch { cap = null }
    const note = await page.evaluate(s => (document.querySelector(s + '[data-testid="fim-prompt-note"]') || {}).textContent || '', IM)
    const els = cap && cap.compositional_deconstruction && cap.compositional_deconstruction.elements
    // Design change w35-ui MOD-006 (not a weakened check): the summary is one full sentence (>= 20 words) holding every
    // content word of the artist's input, never the terse words verbatim (they drew the model's blocked-card text).
    const hlw = cap && typeof cap.high_level_description === 'string' ? cap.high_level_description.toLowerCase().match(/[a-z0-9'-]+/g) || [] : []
    const hlOk = hlw.length >= 20 && words.toLowerCase().match(/[a-z0-9'-]+/g).filter(w => !['a', 'at', 'the', 'on', 'in', 'of'].includes(w)).every(w => hlw.includes(w)) && cap.high_level_description !== words
    PL.step(Boolean(a3 && a3.ok) && sent.target_id === 'ideogram4-create-v1' && Boolean(cap) && hlOk && Boolean(cap.style_description) && Array.isArray(cap.style_description.color_palette) && typeof cap.compositional_deconstruction.background === 'string' && cap.compositional_deconstruction.background !== words && Array.isArray(els) && els.length === 1 && Array.isArray(els[0].bbox) && /boat/i.test(els[0].desc) && els[0].desc !== words && note === 'Reads JSON captions · plain words go out as a built caption', /* Changed by w34-fix item 5 (MOD-006): the caption no longer repeats the words in background and element (found live: the thin duplicated caption still drew the blocked card); shape in checks/caption-json.cjs; the Prompt note names the JSON caption */
      `${at} 3a: Ideogram 4 sends the artist's plain words as the model card's full JSON caption (summary, style, background, one framed element), never plain text ${JSON.stringify({ ok: a3 && a3.ok, target: sent && sent.target_id, prompt: sent && String(sent.prompt).slice(0, 160) })}`)
    await PL.shot('w31-fix4-ideogram-1600')
  }
}
