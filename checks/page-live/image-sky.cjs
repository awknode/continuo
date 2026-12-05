'use strict'
// Film Suite page-live section W25Sky (--only W25Sky), lane w25-sky (GEM-077). Reference: a design study.
// Item 3 (Photoshop Sky Replacement Lighting + Color Adjustment, Luminar Relight + Reflection Amount): a Restyle in a
// Sky mask shows one "Match light %" control (default 60 = the backend defaults, 0 = off); the hand's value is sent as
// options.sky {lighting, color, reflect}; Hermes sends sky.haze / sky.reflect through generate_edit. Red on b6630104.
module.exports = PL => async () => {
  const IM = '[data-slot="image"] '
  const q = s => IM + s
  const P = () => PL.page
  const wait = (fn, arg, ms = 8000) => P().waitForFunction(fn, arg, { timeout: ms })
  const WARN = 'Edit render matrix: the new object is cut off at the selection edge'
  PL.frame = null
  await P().setViewportSize({ width: 256 + 1600, height: 1000 })
  await P().evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false; if (window.__fake) window.__fake.edits = {} })
  PL.savedEdits = null; PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
  await PL.install('full')
  await P().waitForSelector(q('[data-testid="fim-model"][data-source="catalog"]'), { timeout: 8000 })
  await P().evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.fillStyle = '#d9a67a'; g.fillRect(0, 0, 600, 400); g.fillStyle = '#553'; g.fillRect(0, 200, 600, 200)
    window.__fake.editPicture = { mime_type: 'image/png', width: 600, height: 400, data_base64: c.toDataURL('image/png').split(',')[1] } })
  await P().evaluate(warn => {
    const S = window.__fake
    S.w25s = { edit: [] }
    const op = (available, extra = {}) => ({ available, ...extra })
    const all = { fill: op(true), replace: op(true), remove: op(true), restyle: op(true, { strength: true }), relight: op(true), outpaint: op(true) }
    // routes/image/edit_1.py capabilities after w24-edit2: FLUX.2 Klein Fill offered with the matrix reason as warning
    const caps = { schema: 'studio.image-edit-capabilities/1', families: [
      { family: 'flux2-klein', label: 'FLUX.2 Klein Edit', operations: { ...all, fill: op(true, { warning: warn }) } },
      { family: 'qwen-image-2.1', label: 'Qwen-Image 2.1 Edit', operations: { ...all } },
      { family: 'flux3-klein', label: 'FLUX.3 Klein Edit', operations: { ...all } }] }
    const png = draw => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 600, 400); g.fillStyle = '#fff'; draw(g); return c.toDataURL('image/png').split(',')[1] }
    const prev = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      if (url.startsWith('/image/edit/capabilities')) return JSON.parse(JSON.stringify(caps))
      if (url === '/image/mask-capabilities') return { schema: 'studio.image-mask-capabilities/1', engine: 'on', kinds: { subject: { ok: true }, background: { ok: true }, object: { ok: true }, words: { ok: true }, sky: { ok: true } } }
      if (url === '/image/mask-job') {
        const body = opts.body || {}
        return { schema: 'studio.image-mask-job/1', owner_scope: body.owner_scope, picture: { sha256: 'x', width: 600, height: 400 }, request: { mode: body.mode }, state: 'done', prompt_id: 'p', empty: false,
          mask: { png_b64: png(g => g.fillRect(0, 0, 600, 200)), width: 600, height: 400, bbox: [0, 0, 600, 200], coverage_pct: 50 } }
      }
      if (url === '/image/edit' && opts.method === 'POST') {
        const b = JSON.parse(JSON.stringify(opts.body || {})); S.w25s.edit.push({ operation: b.operation, model: b.model, options: b.options, strength: b.strength })
        return { error: { code: 'w25s_recorded', message: 'recorded' } }
      }
      return prev(url, opts)
    }
  }, WARN)
  await P().fill(q('textarea[aria-label="Prompt"]'), 'a harbour at sunset')
  await P().click(q('[data-testid="fim-generate"]'))
  await wait(s => { const i = document.querySelector(s + '[data-testid="image-result"] img'); return i && i.naturalWidth === 600 }, IM, 15000)
  await P().click(q('[data-ws="edit"]'))
  await wait(s => Boolean(document.querySelector(s + '[data-testid="fw-emode-generate"]')), IM)
  if (await P().locator(q('[data-testid="fw-dock-tab-controls"]')).count()) await P().click(q('[data-testid="fw-dock-tab-controls"]'))
  await P().click(q('[data-testid="fw-emode-generate"]'))
  await wait(s => Boolean(document.querySelector(s + '[data-testid="fw-gen-model"] select')), IM)
  await P().click(q('[data-testid="fw-sel-all"]'))
  const pickOp = async name => { await P().click(q(`[data-testid="fw-gen-op"] button:text-is("${name}")`)); await wait(([s, n]) => { const b = [...document.querySelectorAll(s + '[data-testid="fw-gen-op"] button')].find(x => x.textContent === n); return b && b.getAttribute('aria-pressed') === 'true' }, [IM, name]) }
  const modelRow = () => P().evaluate(s => { const r = document.querySelector(s + '[data-testid="fw-gen-model"]'); if (!r) return null; const sel = r.querySelector('select'); return { options: [...sel.options].map(o => o.value), labels: [...sel.options].map(o => o.textContent), value: sel.value, title: r.querySelector('.fw-pctl').title } }, IM)
  const agentOnce = (action, payload = {}) => P().evaluate(async ([action, payload]) => {
    const B = window.__fake.bridge
    const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
    const now = Date.now() / 1000
    B.pending.push({ schema: 'studio.image-ui-action/1', action_id: id, window_id: B.window, action, payload, expected_revision: B.revision, context_key: B.state.context_key, created_at: now, expires_at: now + 30 })
    for (let i = 0; i < 200; i += 1) { if (B.acks[id]) return B.acks[id]; await new Promise(r => setTimeout(r, 50)) }
    return null
  }, [action, payload])
  const agent = async (action, payload = {}) => { for (let n = 0; n < 4; n += 1) { const a = await agentOnce(action, payload); if (!a || a.reason_code !== 'image_state_conflict') return a; await new Promise(r => setTimeout(r, 300)) } return agentOnce(action, payload) }
  const edits = () => P().evaluate(() => window.__fake.w25s.edit.slice())
  const settleJob = () => wait(() => { const g = (window.__fake.bridge.state.develop || {}).generative; return g && (!g.job || g.job.state === 'failed') })

  await pickOp('Restyle')
  const m = await agent('set_develop_masks', { masks: [{ components: [{ kind: 'sky' }], local: { exposure: 0.01 } }] })
  await wait(() => { const ms = (window.__fake.bridge.state.develop || {}).masks; return ms && ms[0] && ms[0].components[0].status === 'found' })
  await P().selectOption(q('[data-testid="fw-gen-area"] select'), '1')
  await wait(s => Boolean(document.querySelector(s + '[data-testid="fw-gen-skymatch"]')), IM)
  const row = await P().evaluate(s => { const r = document.querySelector(s + '[data-testid="fw-gen-skymatch"]'); const b = r.getBoundingClientRect(); const v = r.querySelector('input'); return { label: r.querySelector('.fw-lbl').textContent, value: v && v.value, h: Math.round(b.height), title: r.title } }, IM)
  PL.step(m && m.ok && row.label === 'Match light %' && row.value === '60' && row.h >= 24 && /0 = off/.test(row.title),
    'W25Sky item 3: Restyle in a Sky mask shows Match light % (60, 0 = off) ' + JSON.stringify(row))
  await P().fill(q('[data-testid="fw-gen-prompt"]'), 'a stormy violet evening sky with heavy clouds')
  const b1 = (await edits()).length
  await P().click(q('[data-testid="fw-gen-run"]'))
  await wait(n => window.__fake.w25s.edit.length > n, b1)
  await settleJob()
  await P().fill(q('[data-testid="fw-gen-skymatch-value"] input'), '0')
  await P().press(q('[data-testid="fw-gen-skymatch-value"] input'), 'Tab')
  await wait(s => { const v = document.querySelector(s + '[data-testid="fw-gen-skymatch-value"] input'); return v && v.value === '0' }, IM)
  await P().click(q('[data-testid="fw-gen-run"]'))
  await wait(n => window.__fake.w25s.edit.length > n + 1, b1)
  await settleJob()
  const hand = (await edits()).slice(b1)
  PL.step(hand.length === 2 && JSON.stringify(hand[0].options.sky) === '{}' && JSON.stringify(hand[1].options.sky) === '{"lighting":0,"color":0,"reflect":0}',
    'W25Sky item 3: the hand\'s Match light goes with the Sky Restyle (60 = defaults, 0 = lighting/color/reflect off) ' + JSON.stringify(hand.map(h => h.options.sky)))
  const b2 = (await edits()).length
  const a = await agent('generate_edit', { operation: 'restyle', prompt: 'a stormy violet evening sky', mask: 1, model: 'qwen-image-2.1', sky: { reflect: 30, haze: 0 } })
  await wait(n => window.__fake.w25s.edit.length > n, b2)
  await settleJob()
  const bad = await agent('generate_edit', { operation: 'restyle', prompt: 'x', mask: 1, sky: { reflect: 101 } })
  const her = (await edits()).slice(b2)
  PL.step(a && a.ok && her.length === 1 && JSON.stringify(her[0].options.sky) === '{"reflect":30,"haze":0}' && bad && bad.ok === false,
    'W25Sky item 3 parity: Hermes sends sky.reflect / sky.haze through generate_edit; out of range is refused ' + JSON.stringify({ a: a && a.ok, sent: her.map(h => h.options.sky), bad: bad && (bad.reason_code || bad.ok) }))
  await PL.shot('w25sky-match-1600')
}
