'use strict'
// Film Suite page-live section W23Vsr (lane w23-vsr, VID-153; run with --only W23Vsr): Video page, Take tab, Upscale….
// RelayVSR is the default video upscaler and every setting is the artist's own: the box offers Model (Auto / 2× / 4×),
// Detail as a free slider plus a number (0.00–1.00), Size (Auto, As computed, 1080p, 1440p, 2160p, Custom W × H),
// Filter and Seed, read from POST /generation/take/upscale/settings (continuo_video_upscale_settings); Upscale posts
// /generation/take/upscale with exactly the agent's continuo_video_upscale body and the result is a new take; a
// memory refusal (vsr_memory) is shown with its reason. /submit, /poll and both upscale routes are fakes that answer
// like the backend; nothing is rendered. Measured at 1600x1000 and 496x790.
module.exports = PL => async () => {
  const SH = '[data-slot="shoot"] '
  const FR = 'minimax-h3-frames-v1'
  const choose = (sel, v) => require('./video-pick.cjs')(() => PL.page, SH).choose(sel, v)
  const shot = async name => { if (PL.SHOTS) { PL.fs.mkdirSync(PL.SHOTS, { recursive: true }); await PL.page.screenshot({ path: PL.path.join(PL.SHOTS, name + '.png') }) } }
  const has = (sel, timeout = 8000) => PL.page.waitForSelector(SH + sel, { timeout }).then(() => true, () => false)
  PL.frame = null
  await PL.page.setViewportSize({ width: 1600, height: 1000 })
  await PL.page.evaluate(() => {
    if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false; window.__storage['filmSuite.shoot.dockTab'] = 'shot' }
    if (window.__fake) { window.__fake.shootJobs = {}; window.__fake.shootSubmits = [] }
  })
  PL.shootLive = true
  await PL.install('full')
  await PL.decideNoProject()
  await has('[data-testid="fsh"]')
  // The backend's answers: options and defaults from video_upscale.settings_options / DEFAULTS; the plan as the backend
  // computes it for a 960x544 take of 124 frames (x4 -> 1080p is 1906x1080; native x4 3840x2176; x2 1920x1088).
  await PL.page.evaluate(() => {
    const U = window.__vsr = { settings: [], posts: [], refuse: false }
    const options = { model: ['auto', 'x2', 'x4'], detail: { min: 0, max: 1, step: 0.01 }, size: ['auto', 'native', '1080p', '1440p', '2160p', 'custom'], custom: { min: 64, max: 8192, even: true },
      filter: ['lanczos', 'bicubic', 'bilinear', 'area', 'nearest-exact'], seed: { min: 0, max: 4294967295 }, auto_rule: { x4_max_height: 576, x4_size: '1080p', x2_size: 'native' } }
    const defaults = { model: 'auto', detail: 0.5, size: 'auto', filter: 'lanczos', seed: 0 }
    const plan = s => {
      const model = s.model === 'auto' ? 'x4' : s.model, f = model === 'x4' ? 4 : 2
      const size = s.size === 'auto' ? (model === 'x4' ? '1080p' : 'native') : s.size
      const h = { '1080p': 1080, '1440p': 1440, '2160p': 2160 }[size]
      const canvas = size === 'native' ? { width: 960 * f, height: 544 * f } : size === 'custom' ? { width: s.width, height: s.height } : { width: Math.round(h * 960 / 544 / 2) * 2, height: h }
      return { model, size, filter: s.filter, detail: s.detail, seed: s.seed, native: { width: 960 * f, height: 544 * f }, canvas, frames: 124, fps: 24, audio: true, memory_bytes: 124 * 960 * f * 544 * f * 12 }
    }
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const b = JSON.parse(JSON.stringify(opts.body || {}))
      if (url === '/generation/take/upscale/settings') {
        U.settings.push(b)
        const s = { ...defaults, ...(b.settings || {}) }
        const p = plan(s)
        return { target_id: 'relayvsr-video-upscale-v1', options, defaults, remembered: {}, settings: s, source: { width: 960, height: 544, frames: 124, fps: 24, audio: true }, plan: p,
          memory: { need_bytes: p.memory_bytes, free_bytes: 20 * 1024 ** 3, fits: p.memory_bytes <= 20 * 1024 ** 3 } }
      }
      if (url === '/generation/take/upscale') {
        U.posts.push(b)
        if (U.refuse) return { error: 'Generation submission failed: This upscale needs 23.2 GB of memory for 124 frames at 3840x2176; 16.0 GB is free above the 4.0 GB reserve. (x2 or a shorter IN–OUT fits)', reason_code: 'vsr_memory' }
        const id = 'studio:' + 'a'.repeat(8) + '-0000-0000-0000-000000000000'
        window.__fake.shootJobs[id] = { polls: 0, fail: false, prompt: 'upscale', createdAt: Date.now() / 1000, finishedAt: null, state: 'running', error: null }
        return { details: { id, status: 'queued', target_id: 'relayvsr-video-upscale-v1', provider_id: 'comfyui-local', queued_at: Date.now() / 1000 } }
      }
      return base(url, opts)
    }
  })
  // One finished take to upscale.
  await choose(SH + '[data-testid="fsh-provider"]', 'comfyui-local')
  await choose(SH + '[data-testid="fsh-target"]', FR)
  await PL.page.fill(SH + '[data-testid="fsh-prompt-input"]', '[Shot 1] The red boat leaves the harbour at dawn.')
  await PL.page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, SH, { timeout: 8000 }) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
  await PL.page.click(SH + '[data-testid="fsh-generate"]')
  await PL.page.waitForFunction(s => document.querySelector(s + '[data-testid="fsh-strip"] [data-testid="fsh-take"][data-state="done"]'), SH, { timeout: 25000 })
  const takeId = await PL.page.evaluate(s => document.querySelector(s + '[data-testid="fsh-strip"] [data-testid="fsh-take"][data-state="done"]').dataset.jobId, SH)
  await PL.page.click(SH + `[data-testid="fsh-strip"] [data-testid="fsh-take"][data-job-id="${takeId}"]`)
  await PL.page.click(SH + '[data-testid="fw-dock-tab-take"]')
  const offered = await has('[data-testid="fsh-upscale"]')
  PL.step(offered, `W23Vsr: a done video take offers Upscale… on the Take tab (RelayVSR, the default video upscaler) ${JSON.stringify({ takeId, offered })}`)
  await PL.page.click(SH + '[data-testid="fsh-upscale"]', { timeout: 5000 })
  await PL.page.waitForFunction(s => { const p = document.querySelector(s + '[data-testid="fsh-upscale-plan"]'); return p && /1906×1080/.test(p.textContent) }, SH, { timeout: 8000 }).catch(() => null)
  const box = () => PL.page.evaluate(s => {
    const q = sel => document.querySelector(s + '[data-testid="fsh-upscale-box"] ' + sel)
    const selects = [...document.querySelectorAll(s + '[data-testid="fsh-upscale-box"] select')].map(e => [e.getAttribute('aria-label'), e.value, [...e.options].map(o => o.value)])
    const slider = q('[data-testid="fsh-upscale-detail"] input[type=range]')
    return { selects, slider: slider ? [slider.min, slider.max, slider.step, slider.value] : null, detail: (q('[data-testid="fsh-upscale-detail-value"]') || {}).value || null,
      seed: (q('[data-testid="fsh-upscale-seed"]') || {}).value || null, wh: Boolean(q('[data-testid="fsh-upscale-width"]')), plan: (q('[data-testid="fsh-upscale-plan"]') || {}).textContent || '' }
  }, SH)
  const b0 = await box()
  const sel = name => (b0.selects.find(x => x[0] === name) || [])
  PL.step(JSON.stringify(sel('Model').slice(1)) === JSON.stringify(['auto', ['auto', 'x2', 'x4']]) && JSON.stringify(sel('Size').slice(1)) === JSON.stringify(['auto', ['auto', 'native', '1080p', '1440p', '2160p', 'custom']])
    && JSON.stringify(sel('Filter').slice(1)) === JSON.stringify(['lanczos', ['lanczos', 'bicubic', 'bilinear', 'area', 'nearest-exact']]) && JSON.stringify(b0.slider) === '["0","1","0.01","0.5"]' && b0.detail === '0.50' && b0.seed === '0' && !b0.wh
    && /4× → 1906×1080 · 124 frames/.test(b0.plan),
  `W23Vsr: the box shows every setting from /generation/take/upscale/settings, nothing hidden: Model auto|x2|x4, Detail slider 0–1 step 0.01 at 0.50, Size with Custom, every Filter, Seed; the plan reads 4× → 1906×1080 · 124 frames ${JSON.stringify(b0)}`)
  await shot('w23-vsr-box-1600')
  // Change every setting by hand: 4×, detail 0.37, custom 1920×1080, bicubic, seed 77.
  const pick = (label, v) => PL.page.selectOption(SH + `[data-testid="fsh-upscale-box"] select[aria-label="${label}"]`, v)
  await pick('Model', 'x4')
  await PL.page.fill(SH + '[data-testid="fsh-upscale-detail-value"]', '0.37')
  await pick('Size', 'custom')
  await PL.page.waitForSelector(SH + '[data-testid="fsh-upscale-width"]', { timeout: 5000 })
  await PL.page.fill(SH + '[data-testid="fsh-upscale-width"]', '1920')
  await PL.page.fill(SH + '[data-testid="fsh-upscale-height"]', '1080')
  await pick('Filter', 'bicubic')
  await PL.page.fill(SH + '[data-testid="fsh-upscale-seed"]', '77')
  await PL.page.waitForFunction(s => { const p = document.querySelector(s + '[data-testid="fsh-upscale-plan"]'); return p && /1920×1080/.test(p.textContent) }, SH, { timeout: 8000 }).catch(() => null)
  const b1 = await box()
  const lastSettings = await PL.page.evaluate(() => { const a = window.__vsr.settings; return a[a.length - 1] })
  PL.step(/4× → 1920×1080 · 124 frames/.test(b1.plan) && b1.slider[3] === '0.37' && JSON.stringify(lastSettings.settings) === JSON.stringify({ model: 'x4', detail: 0.37, size: 'custom', filter: 'bicubic', seed: 77, width: 1920, height: 1080 }),
    `W23Vsr: a hand change moves the slider and re-reads the plan from the backend with the new settings (continuo_video_upscale_settings's body) ${JSON.stringify({ b1, lastSettings })}`)
  // w28-fix item 4b (VID-157): Detail typed key by key keeps what is typed, with either decimal separator ("0.3" and
  // "0,3" read 0.30; before, "0." snapped back to 0.00 and the rest of the typing was lost).
  const DV = SH + '[data-testid="fsh-upscale-detail-value"]'
  const typed = []
  for (const text of ['0.3', '0,3']) {
    await PL.page.click(DV, { clickCount: 3 }); await PL.page.keyboard.press('Backspace')
    await PL.page.keyboard.type(text)
    const during = await PL.page.inputValue(DV)
    await PL.page.keyboard.press('Tab')
    await PL.page.waitForFunction(() => { const a = window.__vsr.settings; return a.length && a[a.length - 1].settings.detail === 0.3 }, null, { timeout: 5000 }).catch(() => null)
    typed.push({ text, during, after: await PL.page.inputValue(DV), sent: await PL.page.evaluate(() => { const a = window.__vsr.settings; return a[a.length - 1].settings.detail }) })
    await PL.page.fill(DV, '0.37')
    await PL.page.waitForFunction(() => { const a = window.__vsr.settings; return a.length && a[a.length - 1].settings.detail === 0.37 }, null, { timeout: 5000 }).catch(() => null)
  }
  PL.step(typed.every(t => t.during === t.text && t.after === '0.30' && t.sent === 0.3),
    `W23Vsr Detail typed (VID-157): "0.3" and "0,3" typed key by key keep the text while typing and read 0.30 ${JSON.stringify(typed)}`)
  const n0 = await PL.page.evaluate(s => document.querySelectorAll(s + '[data-testid="fsh-strip"] [data-testid="fsh-take"]').length, SH)
  await PL.page.click(SH + '[data-testid="fsh-upscale-run"]')
  await PL.page.waitForFunction(k => window.__vsr.posts.length === 1 && document.querySelectorAll('[data-slot="shoot"] [data-testid="fsh-strip"] [data-testid="fsh-take"]').length === k + 1, n0, { timeout: 8000 }).catch(() => null)
  const post = await PL.page.evaluate(() => window.__vsr.posts[0] || null)
  const n1 = await PL.page.evaluate(s => document.querySelectorAll(s + '[data-testid="fsh-strip"] [data-testid="fsh-take"]').length, SH)
  const keys = post ? Object.keys(post).filter(k => !['client_request_id', 'approved_roots', 'save_to', 'requested_basename', 'project_id', 'project_ref'].includes(k)).sort().join() : ''
  PL.step(post && post.studio_job_id === takeId && keys === 'detail,filter,height,model,seed,size,studio_job_id,width' && post.detail === 0.37 && post.model === 'x4' && post.size === 'custom' && post.width === 1920 && post.height === 1080 && post.filter === 'bicubic' && post.seed === 77 && n1 === n0 + 1,
    `W23Vsr: Upscale posts /generation/take/upscale with the take's id and every chosen setting (continuo_video_upscale's body) and the result is a new take in the strip ${JSON.stringify({ post, n0, n1 })}`)
  // A memory refusal is shown with its reason and fix; no new take.
  await PL.page.evaluate(() => { window.__vsr.refuse = true })
  await PL.page.click(SH + `[data-testid="fsh-strip"] [data-testid="fsh-take"][data-job-id="${takeId}"]`)
  await PL.page.click(SH + '[data-testid="fw-dock-tab-take"]')
  await PL.page.click(SH + '[data-testid="fsh-upscale"]', { timeout: 5000 })
  await PL.page.waitForFunction(s => { const r = document.querySelector(s + '[data-testid="fsh-upscale-run"]'); return r && !r.disabled }, SH, { timeout: 8000 }).catch(() => null)
  await PL.page.click(SH + '[data-testid="fsh-upscale-run"]', { timeout: 5000 })
  await PL.page.waitForFunction(s => document.querySelector(s + '[data-testid="fsh-upscale-issue"]'), SH, { timeout: 8000 }).catch(() => null)
  const issue = await PL.page.evaluate(s => (document.querySelector(s + '[data-testid="fsh-upscale-issue"]') || {}).textContent || '', SH)
  const n2 = await PL.page.evaluate(s => document.querySelectorAll(s + '[data-testid="fsh-strip"] [data-testid="fsh-take"]').length, SH)
  PL.step(/memory/.test(issue) && /x2/.test(issue) && /IN–OUT/.test(issue) && n2 === n1, `W23Vsr: a vsr_memory refusal is shown with its numbers and the fix (x2 or a shorter IN–OUT); no take is added ${JSON.stringify({ issue, n1, n2 })}`)
  // 496 px: nothing in the box is clipped or overflows the column.
  await PL.page.setViewportSize({ width: 496, height: 790 })
  // At 496 the right column is a side sheet: the footer's Take button opens it, then Upscale….
  await PL.page.waitForSelector(SH + '[data-testid="fsh-sheet-btn-take"]', { timeout: 5000 })
  const visible = sel => PL.page.evaluate(q => { const e = document.querySelector(q); return Boolean(e && e.getBoundingClientRect().width > 0) }, SH + sel)
  if (!(await visible('[data-testid="fsh-upscale-box"]'))) {
    if ((await PL.page.getAttribute(SH + '[data-testid="fsh-sheet-btn-take"]', 'aria-pressed')) !== 'true') await PL.page.click(SH + '[data-testid="fsh-sheet-btn-take"]')
    await PL.page.waitForFunction(q => { const e = document.querySelector(q); return e && e.getBoundingClientRect().width > 0 }, SH + '[data-testid="fsh-upscale"],' + SH + '[data-testid="fsh-upscale-box"]', { timeout: 5000 })
    if (!(await visible('[data-testid="fsh-upscale-box"]'))) await PL.page.click(SH + '[data-testid="fsh-upscale"]', { timeout: 5000 })
  }
  await PL.page.waitForSelector(SH + '[data-testid="fsh-upscale-plan"]', { timeout: 8000 })
  await PL.page.evaluate(() => Promise.all(document.getAnimations().filter(a => a instanceof CSSTransition).map(a => a.finished)))
  const narrow = await PL.page.evaluate(s => {
    const boxEl = document.querySelector(s + '[data-testid="fsh-upscale-box"]')
    if (!boxEl) return { box: false }
    const r = boxEl.getBoundingClientRect()
    const out = [...boxEl.querySelectorAll('select,input,button')].filter(e => { const x = e.getBoundingClientRect(); return x.width > 0 && (x.left < r.left - 0.5 || x.right > r.right + 0.5) }).map(e => e.getAttribute('aria-label') || e.dataset.testid)
    const small = [...boxEl.querySelectorAll('select,button,input[type=number]')].filter(e => { const x = e.getBoundingClientRect(); return x.width > 0 && x.height < 24 }).map(e => e.getAttribute('aria-label') || e.dataset.testid)
    return { box: true, out, small, hscroll: document.documentElement.scrollWidth > window.innerWidth }
  }, SH)
  PL.step(narrow.box && !narrow.out.length && !narrow.small.length && !narrow.hscroll, `W23Vsr: at 496 px every Upscale control stays inside the box, controls are >= 24 px, the page does not scroll sideways ${JSON.stringify(narrow)}`)
  await shot('w23-vsr-box-496')
  await PL.page.setViewportSize({ width: 1600, height: 1000 })
}
