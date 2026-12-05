'use strict'
// Film Suite page-live section W17IMG073 (--only W17Img073), lane w17-img073, register row IMG-073 (P1).
// The artist's rule (A-3192): a prompt upsampler exists only as a manual checkbox, never automatic. Every step is red on
// the f283fd01 bundle (Box enhance state true, Edit sent prompt_enhancer unless explicitly false, no Generative checkbox).
// Edit > Generative and Edit > Box open with "Enhance prompt" unticked; an Edit Replace without touching the box sends
// options.prompt_enhancer false (read from the request body in the fake); ticking it sends true; Box's run_edit_boxes the
// same. Measured at 1600 and 496, dark and light.
module.exports = PL => async () => {
  const IM = '[data-slot="image"] '
  const q = s => IM + s
  const P = () => PL.page
  const TIP = 'Enhance prompt: a local model rewrites your prompt before the run (slower)'
  const wait = (fn, arg, ms = 8000) => P().waitForFunction(fn, arg, { timeout: ms })
  const LIGHT = ':root{--ui-base:#17171a;--ui-text-primary:#17171af0;--ui-text-secondary:#17171abd;--ui-text-tertiary:#17171a8a;--ui-stroke-primary:#b9bcc4;--ui-stroke-secondary:#cfd2d8;--ui-stroke-tertiary:#e1e3e8;--ui-bg-secondary:#eef0f4;--ui-bg-tertiary:#f3f4f7;--ui-bg-chrome:#f3f3f3;--ui-bg-sidebar:#fbfbfc;--ui-control-hover-background:#0053fd14;--ui-red:#cf2d56;--dt-primary-solid:#0053fd;--dt-ring:#0053fd}html,body,#root{background:#f3f3f3!important;color:#17171abd!important}'
  const theme = light => P().evaluate(([on, css]) => { let s = document.getElementById('w17img073-light'); if (on && !s) { s = document.createElement('style'); s.id = 'w17img073-light'; s.textContent = css; document.head.appendChild(s) } if (!on && s) s.remove(); return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))) }, [light, LIGHT])
  const agent = (action, payload = {}) => P().evaluate(async ([action, payload]) => {
    const B = window.__fake.bridge
    let ack = null
    for (let tries = 0; tries < 3; tries += 1) {
      const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
      const now = Date.now() / 1000
      B.pending.push({ schema: 'studio.image-ui-action/1', action_id: id, window_id: B.window, action, payload, expected_revision: B.revision, context_key: B.state.context_key, created_at: now, expires_at: now + 30 })
      ack = null
      for (let i = 0; i < 200 && !ack; i += 1) { if (B.acks[id]) ack = B.acks[id]; else await new Promise(r => setTimeout(r, 50)) }
      if (!ack || ack.reason_code !== 'image_state_conflict') return ack
      await new Promise(r => setTimeout(r, 150))
    }
    return ack
  }, [action, payload])

  const fresh = async size => {
    PL.frame = null
    await P().setViewportSize(size)
    await P().evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false; if (window.__fake) window.__fake.edits = {} })
    PL.savedEdits = null; PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
    await PL.install('full')
    await P().waitForSelector(q('[data-testid="fim-model"][data-source="catalog"]'), { timeout: 8000 })
    await P().evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.fillStyle = '#777'; g.fillRect(0, 0, 600, 400); g.fillStyle = '#c33'; g.beginPath(); g.arc(300, 200, 100, 0, Math.PI * 2); g.fill()
      window.__fake.editPicture = { mime_type: 'image/png', width: 600, height: 400, data_base64: c.toDataURL('image/png').split(',')[1] } })
    // The fake /image/edit routes record every body; options.prompt_enhancer must be a boolean (image_edit_contract
    // normalize_request answers 422 "Options are invalid" otherwise), exactly like the backend.
    await P().evaluate(() => {
      const S = window.__fake
      S.w17pe = { calls: [], refused: [], records: {} }
      const hex = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), x => x.toString(16).padStart(2, '0')).join('')
      const disc = () => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.fillStyle = 'rgb(0,200,0)'; g.beginPath(); g.arc(300, 200, 60, 0, Math.PI * 2); g.fill(); return c.toDataURL('image/png').split(',')[1] }
      const op = { available: true, strength: true }
      const caps = { schema: 'studio.image-edit-capabilities/1', families: [
        { family: 'qwen-image-2.1', variant: 'edit-pe-v3', label: 'Qwen-Image 2.1 Edit', operations: { fill: op, replace: op, remove: op, restyle: op, relight: { available: true, strength: false }, outpaint: op } },
        { family: 'flux3-klein', variant: 'edit-distilled', label: 'FLUX.3 Klein Edit', operations: { fill: op, replace: op, remove: op, restyle: op, relight: { available: true, strength: false }, outpaint: op, box: { available: true, method: 'native_boxes', move: false, variants_max: 4 } } }] }
      const view = rec => ({ schema: 'studio.image-edit-operation/1', kind: 'image_edit_status', owner_scope: rec.scope, edit_id: rec.id, operation_id: rec.op_id, operation: rec.operation, state: 'done',
        variants: rec.jobs.map((id, i) => ({ variant_index: i, seed: rec.seed + i, image_producer_job_id: id, state: 'done', raw_state: 'published', result: 'available' })) })
      const prev = window.fakeRest
      window.fakeRest = async (url, opts = {}) => {
        if (!url.startsWith('/image/edit') || url.startsWith('/image/edits/')) return prev(url, opts)
        if (url.startsWith('/image/edit/capabilities')) return JSON.parse(JSON.stringify(caps))
        if (url === '/image/edit' && opts.method === 'POST') {
          const b = JSON.parse(JSON.stringify(opts.body || {}))
          const o = b.options || {}
          if ('prompt_enhancer' in o && typeof o.prompt_enhancer !== 'boolean') {
            S.w17pe.refused.push(b); const e = new Error('422: {"error":{"code":"invalid_edit_request","message":"Options are invalid"}}'); e.statusCode = 422; throw e
          }
          S.w17pe.calls.push(b)
          const rec = { id: 'imgedit_' + hex(16), op_id: b.operation_id, scope: b.owner_scope, operation: b.operation, seed: b.seed, jobs: Array.from({ length: b.variants || 1 }, () => 'imgjob_' + hex(16)) }
          S.w17pe.records[rec.id] = rec
          return view(rec)
        }
        const u = new URL(url, 'http://x'), rec = S.w17pe.records[u.searchParams.get('edit')]
        if (!rec) return prev(url, opts)
        if (u.pathname === '/image/edit/status') return view(rec)
        if (u.pathname === '/image/edit/result') return { schema: 'studio.image-edit-result/1', edit_id: rec.id, variant_index: Number(u.searchParams.get('variant')), patch: { mime: 'image/png', png_b64: disc(), width: 600, height: 400, alpha: 'soft_mask' }, placement: { x: 0, y: 0, w: 600, h: 400 } }
        return prev(url, opts)
      }
    })
    await P().fill(q('textarea[aria-label="Prompt"]'), 'a red apple on grey')
    await P().click(q('[data-testid="fim-generate"]'))
    await wait(s => { const i = document.querySelector(s + '[data-testid="image-result"] img'); return i && i.naturalWidth === 600 }, IM, 15000)
    await P().click(q('[data-ws="edit"]'))
    await wait(s => Boolean(document.querySelector(s + '[data-testid="fw-emode-generate"]')), IM)
    if (await P().locator(q('[data-testid="fw-dock-tab-controls"]')).count()) await P().click(q('[data-testid="fw-dock-tab-controls"]'))
    await P().click(q('[data-testid="fw-emode-generate"]'))
    await wait(s => Boolean(document.querySelector(s + '[data-testid="fw-gen-model"] select')), IM)
    await P().click(q('[data-testid="fw-sel-all"]'))
  }
  const calls = () => P().evaluate(() => window.__fake.w17pe.calls.length)
  const lastCall = () => P().evaluate(() => { const c = window.__fake.w17pe.calls.slice(-1)[0]; return c ? { operation: c.operation, options: c.options || null } : null })
  const idle = n => wait(n => { const g = (window.__fake.bridge.state.develop || {}).generative; return window.__fake.w17pe.calls.length === n && g && !g.job && g.layers.every(l => l.ready) }, n, 15000)
  const genCheck = () => P().evaluate(s => {
    const i = document.querySelector(s + '[data-testid="fw-gen-enhance"]'); if (!i) return null
    const lab = i.closest('label'), r = lab.getBoundingClientRect(), row = i.closest('.fw-prow').getBoundingClientRect()
    return { checked: i.checked, label: lab.textContent.trim(), title: lab.title, w: Math.round(r.width), h: Math.round(row.height), inView: r.right <= window.innerWidth + 0.5 && r.left >= -0.5 }
  }, IM)
  // The section summary shows while the section is collapsed (FwSection): fold it, read, unfold.
  const boxSummary = async () => {
    const sec = q('[data-testid="fw-box-sec-enhance"]')
    const open = await P().locator(sec + ' [data-testid="fw-box-enhance"]').isVisible()
    if (open) await P().click(sec + ' .fw-sec-h')
    const sum = await P().evaluate(s => ((document.querySelector(s + '[data-testid="fw-box-sec-enhance"] .fw-sec-sum') || {}).textContent || '').trim(), IM)
    if (open) await P().click(sec + ' .fw-sec-h')
    return sum
  }
  const boxCheck = () => P().evaluate(s => {
    const sec = document.querySelector(s + '[data-testid="fw-box-sec-enhance"]'); if (!sec) return null
    const i = sec.querySelector('[data-testid="fw-box-enhance"]'), lab = i && i.closest('label')
    return { summary: ((sec.querySelector('.fw-sec-sum') || {}).textContent || '').trim(), checked: i ? i.checked : null, label: lab ? lab.textContent.trim() : null, title: lab ? lab.title : null, reset: Boolean(sec.querySelector('[data-testid="fw-box-reset-enhance"]')) }
  }, IM)

  for (const size of [{ width: 256 + 1600, height: 1000 }, { width: 496, height: 790 }]) {
    await fresh(size)
    for (const light of [false, true]) {
      await theme(light)
      const tag = `${size.width === 496 ? 496 : 1600} ${light ? 'light' : 'dark'}`
      // 1. Edit > Generative: the checkbox exists, unticked, named "Enhance prompt", tooltip = action + effect.
      await P().click(q('[data-testid="fw-gen-op"] button:text-is("Replace")'))
      await wait(s => { const b = [...document.querySelectorAll(s + '[data-testid="fw-gen-op"] button')].find(x => x.textContent === 'Replace'); return b && b.getAttribute('aria-pressed') === 'true' }, IM)
      const g0 = await genCheck()
      PL.step(Boolean(g0) && g0.checked === false && g0.label === 'Enhance prompt' && g0.title === TIP && g0.h >= 24 && g0.inView,
        `W17IMG073 ${tag}: Edit > Generative shows "Enhance prompt" unticked with the tooltip "${TIP}" ${JSON.stringify(g0)}`)
      await PL.shot(`w17img073-gen-${tag.replace(' ', '-')}`)
      // 2. A Replace without touching the box sends options.prompt_enhancer false.
      await P().fill(q('[data-testid="fw-gen-target"]'), 'the red disc')
      await P().fill(q('[data-testid="fw-gen-prompt"]'), 'a small blue boat')
      let n = await calls()
      await P().click(q('[data-testid="fw-gen-run"]'))
      await idle(n + 1)
      const c1 = await lastCall()
      PL.step(Boolean(c1) && c1.operation === 'replace' && c1.options && c1.options.prompt_enhancer === false && c1.options.target === 'the red disc',
        `W17IMG073 ${tag}: an Edit Replace with the box untouched sends options.prompt_enhancer false ${JSON.stringify(c1)}`)
      // 3. Ticking the box sends true; unticking it again sends false.
      // Without the checkbox (the f283fd01 bundle) there is nothing to tick: c2 stays null and the step fails.
      let c2 = null
      if (g0) {
        await P().check(q('[data-testid="fw-gen-enhance"]'))
        n = await calls()
        await P().click(q('[data-testid="fw-gen-run"]'))
        await idle(n + 1)
        c2 = await lastCall()
        await P().uncheck(q('[data-testid="fw-gen-enhance"]'))
      }
      PL.step(Boolean(c2) && c2.operation === 'replace' && c2.options && c2.options.prompt_enhancer === true,
        `W17IMG073 ${tag}: with "Enhance prompt" ticked the Replace sends options.prompt_enhancer true ${JSON.stringify(c2)}`)
      // 4. Box: the Enhance section reads "Off" with the box unticked; run_edit_boxes sends false; ticked sends true.
      await P().click(q('.fw-tool[data-tool="box"]'))
      await wait(s => Boolean(document.querySelector(s + '[data-testid="fw-box-sec-enhance"]')), IM)
      const b0 = await boxCheck(); if (b0) b0.summary = await boxSummary()
      const sec = q('[data-testid="fw-box-sec-enhance"]')
      if (!(await P().locator(sec + ' [data-testid="fw-box-enhance"]').isVisible())) await P().click(sec + ' .fw-sec-h')
      const b1 = await boxCheck()
      PL.step(Boolean(b0) && b0.summary === 'Off' && b0.reset === false && Boolean(b1) && b1.checked === false && b1.label === 'Enhance prompt' && b1.title === TIP,
        `W17IMG073 ${tag}: Box opens with "Enhance prompt" unticked, its section summary "Off", no reset ${JSON.stringify({ b0, b1 })}`)
      await PL.shot(`w17img073-box-${tag.replace(' ', '-')}`)
      const set = await agent('set_edit_boxes', { boxes: [{ id: 'disc', intent: 'remove', desc: 'red disc', bbox: [200, 100, 200, 200] }], prompt: 'Remove <disc>.' })
      n = await calls()
      const r1 = await agent('run_edit_boxes', {})
      await idle(n + 1)
      const c3 = await lastCall()
      await P().check(sec + ' [data-testid="fw-box-enhance"]')
      const b2 = await boxCheck(); if (b2) b2.summary = await boxSummary()
      n = await calls()
      const r2 = await agent('run_edit_boxes', {})
      await idle(n + 1)
      const c4 = await lastCall()
      PL.step(Boolean(set && set.ok && r1 && r1.ok && r2 && r2.ok) && c3 && c3.operation === 'box' && c3.options.prompt_enhancer === false
        && b2 && b2.checked === true && b2.summary === 'Enhance prompt' && b2.reset === true && c4 && c4.operation === 'box' && c4.options.prompt_enhancer === true,
        `W17IMG073 ${tag}: Box run_edit_boxes sends prompt_enhancer false untouched and true once ticked (summary "Enhance prompt", reset shown) ${JSON.stringify({ c3, b2, c4 })}`)
      // Back to the untouched state for the next theme: reset Enhance, Generative mode.
      await P().click(sec + ' [data-testid="fw-box-reset-enhance"]')
      const b3 = await boxCheck(); if (b3) b3.summary = await boxSummary()
      PL.step(Boolean(b3) && b3.checked === false && b3.summary === 'Off', `W17IMG073 ${tag}: Box reset Enhance unticks it ${JSON.stringify(b3)}`)
      await P().click(q('[data-testid="fw-emode-generate"]'))
      await wait(s => Boolean(document.querySelector(s + '[data-testid="fw-gen-enhance"]')), IM)
    }
    await theme(false)
  }
}
