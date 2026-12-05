'use strict'
// Film Suite page-live section P13Video (run alone with --only P13Video), lane p13-vid.
// Item 2 (VID-038/117): the inline IN window of Continue says IN: its frame chip, its set button and its refusal read
// IN (maintainer review), the picture is the frame the chip names.
// Item 3 (GEM-058): Running / Waiting / Cancelled from shared/jobs/job-state.js on strip, stage and footer.
// Item 4 (GEM-054): Show model / Open settings land on the field; path_refused names the refused file.
// Item 5 (VID-035): A/B icon toggles (A, B, split) and SMPTE current / last under the viewer.
// Scaffolding (fixture takes, review fake, boot, generate) copied from p12-video.cjs; no fixed waits.
const path = require('path')
module.exports = PL => async () => {
  const at = 'P13Video'
  const page = PL.page, fs = PL.fs, SH = '[data-slot="shoot"] '
  const FIX = path.join(__dirname, '..', 'fixtures', 'timeline')
  const PROJECT = { project_id: 'prj_' + '13'.repeat(16), name: 'Harbour', revision: 1, shoot: { revision: 1, state: {} } }
  const RX = /http:\/\/fsh\.local\/stream\/.*clips.*\.mp4/
  const fixture = route => {
    const url = decodeURIComponent(route.request().url())
    const body = fs.readFileSync(path.join(FIX, /11111111/.test(url) ? 'tl-red.mp4' : 'tl-green.mp4'))
    const m = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range || '')
    const h = { 'accept-ranges': 'bytes', 'access-control-allow-origin': '*' }
    if (!m) return route.fulfill({ status: 200, contentType: 'video/mp4', headers: h, body })
    const st = Number(m[1]), en = m[2] ? Math.min(Number(m[2]), body.length - 1) : body.length - 1
    return route.fulfill({ status: 206, contentType: 'video/mp4', headers: { ...h, 'content-range': `bytes ${st}-${en}/${body.length}` }, body: body.subarray(st, en + 1) })
  }
  const CORS = () => {
    const desc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'src')
    Object.defineProperty(HTMLMediaElement.prototype, 'src', { configurable: true, get() { return desc.get.call(this) }, set(v) { if (/clips/.test(decodeURIComponent(String(v)))) this.crossOrigin = 'anonymous'; desc.set.call(this, v) } })
    const set = Element.prototype.setAttribute
    Element.prototype.setAttribute = function (name, value) { if (name === 'src' && this instanceof HTMLMediaElement && /clips/.test(decodeURIComponent(String(value)))) this.crossOrigin = 'anonymous'; return set.call(this, name, value) }
  }
  // /projects/review/* exactly like routes/projects/review_1.py (pinned by tests/backend/test_take_review.py); the
  // list lives in node between page loads (the backend outlives a reload) and is handed to each fresh page.
  const store = { list: [] }
  const FAKE = () => {
    const base = window.fakeRest
    window.__rv = { calls: [], list: window.__rvSeed || [] }
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}, R = window.__rv
      if (url === '/poll' && window.__fake && window.__fake.shootJobs[body.id]) window.__fake.shootJobs[body.id].fail = false
      if (url.startsWith('/projects/review/')) {
        R.calls.push({ url, body: JSON.parse(JSON.stringify(body)) })
        const sha = id => (id.includes('1111') ? 'a' : 'b').repeat(64)
        if (url === '/projects/review/start') {
          const t = body.takes.map(x => ({ id: x.id, label: x.label, sha256: sha(x.id) }))
          const c = { schema: 'studio.take-review/1', kind: 'comparison', comparison_id: 'cmp_' + String(R.list.length + 1).repeat(32).slice(0, 32), shot: body.shot, blind: body.blind, by: body.by, at: 1, a: t[0], b: t[1], picked: body.takes.map(x => x.id), notes: [], decision: null }
          R.list.unshift(c); return JSON.parse(JSON.stringify({ comparison: c }))
        }
        if (url === '/projects/review/read') return JSON.parse(JSON.stringify({ schema: 'studio.take-review/1', project_id: body.project_ref.project_id, comparisons: R.list, open: R.list.filter(c => !c.decision).map(c => c.comparison_id), decisions: R.list.filter(c => c.decision).map(c => c.decision) }))
        const c = R.list.find(x => x.comparison_id === body.comparison_id)
        if (!c) return { error: { code: 'comparison_unknown', message: 'That comparison is not in this project.' } }
        if (url === '/projects/review/decide') { if (c.decision) return { error: { code: 'already_decided', message: 'decided' } }
          const k = c[body.chosen]; c.decision = { kind: 'decision', comparison_id: c.comparison_id, take_ids: [c.a.id, c.b.id], sha256: [c.a.sha256, c.b.sha256], blind: c.blind, chosen_slot: body.chosen, chosen: k.id, chosen_sha256: k.sha256, notes: [], by: body.by, at: 3 }; return { decision: c.decision } }
        return { error: { code: 'invalid_request', message: 'unknown review route' } }
      }
      return base(url, opts)
    }
  }
  const shot = async name => { await PL.vocabRecord(name); if (PL.SHOTS) { fs.mkdirSync(PL.SHOTS, { recursive: true }); await page.screenshot({ path: path.join(PL.SHOTS, name + '.png') }) } }
  const guarded = async (name, fn) => { try { await fn() } catch (error) { PL.step(false, `${at} ${name}: the item stopped: ${String(error && error.message || error).split(String.fromCharCode(10))[0]}`); await page.setViewportSize({ width: 1600, height: 1000 }) } }
  const errors0 = PL.errors.length
  const view = '[data-testid="review-view"]'
  const attr = (name) => page.evaluate(([v, n]) => { const e = document.querySelector(v); return e ? e.dataset[n] : null }, [view, name])
  const boot = async ({ fresh }) => {
    // Full width, never a split frame a section before this one left behind (P7Jobs/P5cFrame end at 840).
    PL.frame = null
    await page.setViewportSize({ width: 1600, height: 1000 })
    if (fresh) await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false; window.__storage['filmSuite.shoot.dockTab'] = 'shot'; if (window.__fake) { window.__fake.shootJobs = {}; window.__fake.shootSubmits = [] } })
    PL.shootLive = true
    await PL.install('full', { before: [CORS, `window.__rvSeed = ${JSON.stringify(store.list)}`, FAKE] })
    await page.unroute(RX); await page.route(RX, fixture)
    await PL.decideNoProject()
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 1313 }) }, PROJECT)
    await page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
  }
  const generate = async (n, text) => {
    await page.fill(SH + '[data-testid="fsh-prompt-input"]', text)
    await page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, SH, { timeout: 6000 }) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
    await page.click(SH + '[data-testid="fsh-generate"]')
    await page.waitForFunction(n => window.__fake.shootSubmits.length >= n, n, { timeout: 25000 })
    await page.waitForFunction(([s, n]) => document.querySelectorAll(s + '[data-testid="fsh-take"][data-state="done"]').length >= n, [SH, n], { timeout: 25000 })
  }

  const IN = SH + '[data-testid="fsh-in"]'
  const inBits = () => page.evaluate(s => {
    const v = document.querySelector(s + '[data-testid="fsh-in-video"]'); if (!v || v.readyState < 2) return null
    const c = window.__p13i || (window.__p13i = document.createElement('canvas')); c.width = 128; c.height = 72
    const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#000'; g.fillRect(0, 0, 128, 72); g.drawImage(v, 0, 0, 128, 72)
    const d = g.getImageData(0, 0, 128, 72).data
    let bits = 0; for (let k = 0; k < 8; k++) if (d[(12 * 128 + 16 * k + 8) * 4] > 128) bits |= 1 << k
    return { bits, pos: Number(v.closest('[data-testid="fsh-in"]').dataset.pos) }
  }, SH)
  const settledIn = frame => page.waitForFunction(([s, f]) => { const w = document.querySelector(s); const v = w && w.querySelector('video'); return Boolean(v && v.readyState >= 2 && !v.seeking && v.paused && Number(w.dataset.pos) === f) }, [IN, frame], { timeout: 6000 })
  const inLabels = () => page.evaluate(s => {
    const w = document.querySelector(s); if (!w) return null
    const visible = [...w.querySelectorAll('*')].filter(e => e.children.length === 0 && e.offsetParent !== null).map(e => e.textContent.trim()).filter(Boolean)
    const setBtn = w.querySelector('[data-testid="fsh-in-set-out"]')
    return { chip: (w.querySelector('[data-testid="fsh-in-out"]') || {}).textContent || '', visible, set: setBtn ? setBtn.getAttribute('aria-label') : null, aria: w.getAttribute('aria-label') }
  }, IN)
  // ---- Item 2 (VID-038/117): Continue -> the IN window says IN and its picture is the frame the chip names.
  await guarded('2 setup', async () => {
    await boot({ fresh: true })
    await page.evaluate(() => {
      const base = window.fakeRest
      window.fakeRest = async (url, opts = {}) => {
        const body = opts.body || {}
        if (url === '/submit' && body.provider_id === 'comfyui-local') { const r = await base(url, opts); if (r && r.details && window.__fake.shootJobs[r.details.id]) window.__fake.shootJobs[r.details.id].fail = false; return r }
        const r = await base(url, opts)
        if (url === '/poll' && r && r.details && r.details.status === 'ready') {
          const mctx = { self_id: 'c'.repeat(64), parent_id: '', parents: [], relation: 'root', pins: [], width: 128, height: 72, delivered_frames: 48, pinned_head_frames: 8, pinned_tail_frames: 0, seams: {} }
          return { ...r, details: { ...r.details, mctx_state: 'paired', mctx } }
        }
        return r
      }
    })
    await require('./video-pick.cjs')(() => PL.page, SH).pickProvider('comfyui-local')
    await generate(1, '[Shot 5] The gull lifts off the harbour wall.')
    await page.click(SH + '[data-testid="fw-dock-tab-take"]')
    await page.waitForSelector(SH + '[data-testid="fsh-continue-take"]:not([disabled])', { timeout: 6000 })
    await page.click(SH + '[data-testid="fsh-continue-take"]')
    await page.waitForSelector(IN + ' video', { timeout: 6000 })
  })
  await guarded('2 label', async () => {
    await settledIn(47)
    const p = await inBits(), l = await inLabels()
    PL.step(Boolean(l && l.chip === 'IN 00:00:01:23' && !l.visible.some(t => /\bOUT\b/.test(t)) && /^Set IN at the playhead \(I\)$/.test(l.set || '') && p && p.bits === 47),
      `${at} 2 label: the IN window says IN (chip "IN 00:00:01:23", no visible OUT, set button "Set IN … (I)") and shows that frame (bits ${p && p.bits}) ${JSON.stringify(l)}`)
    await shot('p13-video-2-in-window-1600')
  })
  await guarded('2 key', async () => {
    // I sets IN at the playhead (the window's own key, like a source monitor); the chip follows the frame used.
    await page.evaluate(s => { const r = document.querySelector(s + ' [data-testid="fsh-in-scrub"]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(r, '30'); r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })) }, IN)
    await page.waitForFunction(s => Number(document.querySelector(s).dataset.pos) === 30, IN, { timeout: 3000 })
    await page.focus(IN)
    await page.keyboard.press('i')
    await page.waitForFunction(s => Number(document.querySelector(s).dataset.out) === 30, IN, { timeout: 3000 })
    const l = await inLabels(), used = await page.evaluate(s => document.querySelector(s).dataset.used, IN)
    // Frame 30 of the 48-frame take: the chip names the frame the join uses (data-used), else the IN set (30 = 00:00:01:06).
    const named = used === '' ? 30 : Number(used), tc = f => `00:00:${String(Math.floor(f / 24)).padStart(2, '0')}:${String(f % 24).padStart(2, '0')}`
    PL.step(l.chip === `IN ${tc(named)}` && !l.visible.some(t => /\bOUT\b/.test(t)), `${at} 2 key: I sets IN at the playhead; the chip names that frame ${JSON.stringify({ chip: l.chip, used })}`)
  })
  // ---- Item 3 (GEM-058, shared/jobs/job-state.js): Video speaks the one job vocabulary. A held take reads Running on
  // the stage, the strip and the footer; a second take waits (Waiting); a stopped take reads Cancelled (never Failed /
  // Stopped); no surface of the page shows "Queued", "Generating", "In progress" or "Stopped".
  const words = () => page.evaluate(s => {
    const root = document.querySelector(s + '[data-testid="fsh"]'); if (!root) return null
    const vis = [...root.querySelectorAll('*')].filter(e => e.offsetParent !== null && e.children.length === 0).map(e => e.textContent.trim()).filter(Boolean)
    const attrs = [...root.querySelectorAll('[title],[aria-label]')].map(e => (e.getAttribute('title') || '') + ' ' + (e.getAttribute('aria-label') || ''))
    const takes = [...root.querySelectorAll('[data-testid="fsh-take"]')].map(e => [e.dataset.label, e.dataset.state, e.getAttribute('title')])
    return { text: vis.join(' | '), attrs: attrs.join(' | '), takes, stage: (root.querySelector('[data-testid="fsh-stage-line"]') || {}).textContent || '' }
  }, SH)
  const FORBIDDEN = /\b(queued|generating|in progress|stopped)\b/i
  await guarded('3 words', async () => {
    await boot({ fresh: true })
    await page.evaluate(() => { window.__fake.shootHold = true; window.__p13cancel = new Set()
      const base = window.fakeRest
      window.fakeRest = async (url, opts = {}) => {
        const body = opts.body || {}
        if (url === '/poll' && window.__p13cancel.has(body.id)) return { details: { id: body.id, status: 'cancelled', provider_job_id: 'p' } }
        return base(url, opts)
      } })
    await require('./video-pick.cjs')(() => PL.page, SH).pickProvider('comfyui-local')
    await page.fill(SH + '[data-testid="fsh-prompt-input"]', '[Shot 6] The crane swings over the quay.')
    await page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, SH, { timeout: 6000 }) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
    await page.click(SH + '[data-testid="fsh-generate"]')
    // The engine reports the job running after its first poll (before that it waits: Waiting).
    await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="fsh-take"][data-state="running"]'); return Boolean(e && /^Take \d+ · Running$/.test(e.title)) }, SH, { timeout: 10000 })
    await page.setViewportSize({ width: 496, height: 900 })
    await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="fsh-stage-line"]'); return e && /Running/.test(e.textContent) }, SH, { timeout: 8000 })
    await require('./stage-contrast.cjs')(PL, SH + '[data-testid="fsh-stage-line"]', SH + '[data-testid="fsh-box"]', 'w36 Video running 496')
    await page.setViewportSize({ width: 1600, height: 1000 })
    await page.click(SH + '[data-testid="fsh-generate"]')
    // The second take waits on the stage (the strip lists made and running takes only).
    await page.waitForFunction(s => Boolean(document.querySelector(s + '[data-testid="fsh-box"][data-state="queued"]')), SH, { timeout: 10000 })
    const w1 = await words()
    const run = w1.takes.find(t => t[1] === 'running')
    PL.step(Boolean(run && / · Running$/.test(run[2]) && /* w47-p2: was /^Waiting · 1st · / (the page's own queue); the shared line's place now */ w1.stage === 'Waiting · 1' && w1.takes.some(t => t[1] === 'queued' && / · Waiting · 1$/.test(t[2])) && !FORBIDDEN.test(w1.text) && !FORBIDDEN.test(w1.attrs)),
      `${at} 3 running/waiting: Running and Waiting from job-state.js on strip and stage; no Queued/Generating/Stopped ${JSON.stringify({ takes: w1.takes, stage: w1.stage, bad: (w1.text + ' ' + w1.attrs).match(FORBIDDEN) })}`)
    await shot('p13-video-3-running-waiting-1600')
    const id = await page.evaluate(s => document.querySelector(s + '[data-testid="fsh-take"][data-state="running"]').dataset.jobId, SH)
    await page.evaluate(id => { window.__p13cancel.add(id) }, id)
    await page.waitForFunction(([s, id]) => { const e = document.querySelector(s + `[data-testid="fsh-take"][data-job-id="${id}"]`); return Boolean(e && e.dataset.state === 'failed') }, [SH, id], { timeout: 15000 })
    const w2 = await words()
    const stopped = w2.takes.find(t => t[1] === 'failed')
    PL.step(Boolean(stopped && / · Cancelled$/.test(stopped[2]) && !FORBIDDEN.test(w2.text) && !FORBIDDEN.test(w2.attrs)),
      `${at} 3 cancelled: a stopped take reads Cancelled (job-state.js), never Failed or Stopped ${JSON.stringify({ takes: w2.takes, bad: (w2.text + ' ' + w2.attrs).match(FORBIDDEN) })}`)
    await page.evaluate(() => { window.__fake.shootHold = false })
  })
  // ---- Item 4 (GEM-054; reference: Finder / Resolve "Show in ..." select the item): a failed Video job's Show model /
  // Open settings opens Video with the field focused; a path_refused row names the refused folder or file.
  const TOGGLE = '[data-testid="film-suite-jobs-toggle"]', POP = '[data-testid="film-suite-jobs"]'
  const failedRow = (id, code, error) => ({ module: 'shoot', job_id: id, state: 'failed', raw_state: 'refused', label: 'Gull over the pier', target_id: 'minimax-h3-t2v', created_at: Date.now() / 1000 - 9, started_at: null, finished_at: Date.now() / 1000 - 9, error, reason_code: code, dismissed: false })
  const ROWS = [failedRow('refused_' + 'a'.repeat(32), 'missing_model', 'A model file is missing'), failedRow('refused_' + 'b'.repeat(32), 'settings_rejected', 'The model did not accept these settings'),
    failedRow('refused_' + 'c'.repeat(32), 'path_refused', 'media is outside approved roots: D:\\Harbour\\stills\\harbour_dawn_wide_establishing_v12_final.png')]
  const landOn = async (row, kind) => {
    await boot({ fresh: true })
    await page.evaluate(rows => { const base = window.fakeRest; window.fakeRest = async (url, opts = {}) => { if (url === '/jobs/list') { const out = await base(url, opts); return { ...out, jobs: [...rows, ...(out.jobs || [])] } } return base(url, opts) } }, ROWS)
    // Video first, then another page: the remedy must switch back and land on the field.
    await page.evaluate(() => document.activeElement && document.activeElement.blur())
    await page.click(TOGGLE)
    await page.waitForSelector(`${POP} [data-testid="film-suite-job-remedy"][data-job-id="${row.job_id}"]`, { timeout: 8000 })
    await page.click(`${POP} [data-testid="film-suite-job-remedy"][data-job-id="${row.job_id}"]`)
    await page.waitForFunction(([s, k]) => { const r = document.querySelector(s + '[data-testid="fsh"]'); return Boolean(r && r.dataset.fieldFocus === k) }, [SH, kind], { timeout: 8000 })
    return page.evaluate(s => { const a = document.activeElement; return { testid: a && a.dataset ? a.dataset.testid || '' : '', tag: a ? a.tagName : '', inShoot: Boolean(a && a.closest(s + '[data-testid="fsh"]')), pop: Boolean(document.querySelector('[data-testid="film-suite-jobs"]')) } }, SH)
  }
  await guarded('4 model', async () => {
    const f = await landOn(ROWS[0], 'model')
    PL.step(f.testid === 'fsh-target' && f.tag === 'SELECT' && f.inShoot && !f.pop, `${at} 4 model: Show model opens Video with the model menu focused ${JSON.stringify(f)}`)
    await shot('p13-video-4-show-model-1600')
  })
  await guarded('4 settings', async () => {
    const f = await landOn(ROWS[1], 'settings')
    const open = await page.evaluate(s => (document.querySelector(s + '[data-testid="fsh-sec-generation"] button[aria-expanded]') || {}).getAttribute && document.querySelector(s + '[data-testid="fsh-sec-generation"] button[aria-expanded]').getAttribute('aria-expanded'), SH)
    PL.step(/^fsh-ctl-/.test(f.testid) && f.inShoot && open === 'true' && !f.pop, `${at} 4 settings: Open settings opens Video with the Generation settings open and a setting focused ${JSON.stringify({ ...f, open })}`)
    await shot('p13-video-4-open-settings-1600')
  })
  await guarded('4 path', async () => {
    await page.keyboard.press('Escape')
    if (!(await page.$(POP))) await page.click(TOGGLE)
    await page.waitForSelector(`${POP} [data-testid="film-suite-job"][data-job-id="${ROWS[2].job_id}"]`, { state: 'attached', timeout: 8000 })
    const st = await page.evaluate(([p, id]) => (document.querySelector(`${p} [data-testid="film-suite-job"][data-job-id="${id}"] .fsp-job-status`) || {}).textContent || '', [POP, ROWS[2].job_id])
    // Changed by w24-rest (maintainer review): a refused row (raw_state refused) reads Refused; same exact name rule.
    PL.step(/^Refused · \u201charbour_dawn_wid\u2026g_v12_final\.png\u201d cannot be used here\.$/.test(st) && !/D:\\|stills/.test(st), `${at} 4 path: path_refused names the refused file, shortened in the middle, no folder path ${JSON.stringify(st)}`)
    await page.keyboard.press('Escape')
  })
  // ---- Item 5 (VID-035; Resolve viewer compare / Frame.io: icon toggles A, B, split; SMPTE timecode under the viewer).
  await guarded('5 ab', async () => {
    await boot({ fresh: true })
    await require('./video-pick.cjs')(() => PL.page, SH).pickProvider('comfyui-local')
    await generate(1, '[Shot 4] The ferry turns at the harbour light.')
    await generate(2, '[Shot 4] The ferry turns at the harbour light, wider.')
    await page.click(SH + '[data-testid="fw-dock-tab-take"]')
    await page.waitForSelector(SH + '[data-testid="review-compare"]:not([disabled])', { timeout: 6000 })
    await page.click(SH + '[data-testid="review-compare"]')
    await page.click(SH + '[data-testid="review-start"]')
    await page.waitForSelector(view, { timeout: 5000 })
    await page.waitForFunction(v => { const e = document.querySelector(v); return Boolean(e && e.__reviewClock && e.__reviewClock.total > 0) }, view, { timeout: 8000 })
    const look = () => page.evaluate(v => {
      const root = document.querySelector(v)
      const btns = [...root.querySelectorAll('.frv-head button, .frv-bar button')].filter(b => b.offsetParent !== null)
      const texty = btns.filter(b => !b.querySelector('svg') && b.textContent.trim().length > 1).map(b => b.dataset.testid)
      const tog = id => { const b = root.querySelector(`[data-testid="review-mode-${id}"]`); if (!b) return null; const r = b.getBoundingClientRect(); return { pressed: b.getAttribute('aria-pressed'), w: Math.round(r.width), h: Math.round(r.height), label: b.getAttribute('aria-label') } }
      return { a: tog('a'), b: tog('b'), split: tog('split'), texty, mode: root.dataset.mode, shown: root.dataset.shown, tc: (root.querySelector('[data-testid="review-tc"]') || {}).textContent || '' }
    }, view)
    const l0 = await look()
    const square = t => t && t.w === t.h && t.h >= 24
    PL.step(Boolean(square(l0.a) && square(l0.b) && square(l0.split) && l0.split.pressed === 'true' && l0.a.pressed === 'false' && !l0.texty.some(id => /^review-(mode|play|in|out|loop|flip)/.test(id || ''))),
      `${at} 5a icons: A, B and split are square icon toggles (split pressed), play / IN / OUT / loop carry no word ${JSON.stringify(l0)}`)
    await page.click('[data-testid="review-mode-b"]')
    await page.waitForFunction(v => { const e = document.querySelector(v); return e.dataset.mode === 'toggle' && e.dataset.shown === 'b' }, view, { timeout: 3000 })
    const l1 = await look()
    PL.step(l1.b.pressed === 'true' && l1.a.pressed === 'false' && l1.split.pressed === 'false', `${at} 5a toggle: B shows B alone and is the one pressed toggle ${JSON.stringify(l1)}`)
    await page.evaluate(v => document.querySelector(v).__reviewClock.seek(30), view)
    await page.waitForFunction(v => document.querySelector(v).dataset.frame === '30', view, { timeout: 4000 })
    const l2 = await look()
    PL.step(l2.tc === '00:00:01:06 / 00:00:01:23', `${at} 5b timecode: SMPTE current / last frame under the viewer at 24 fps ${JSON.stringify(l2.tc)}`)
    await shot('p13-video-5-ab-1600')
    await page.keyboard.press('Escape')
  })
  PL.step(PL.errors.length === errors0, `${at}: no page errors ${JSON.stringify(PL.errors.slice(errors0, errors0 + 3))}`)
}
