'use strict'
// Film Suite page-live section ENTRY (lane entry, --only Entry), item 2 of the entry task:
// picking a picture while in Edit must not throw the user back. Opening a picture never
// changes the workspace when the current one can show it: in Edit a Recent click, the filmstrip's
// "Open … in Image" (keyboard), the agent's open_result and a Kept take click open the picture on the
// Edit stage; Generate and Compare still switch to the result. A -> B -> A brings A's develop values
// back exactly (they are kept per picture, keyed by the Original's sha256).
// Synthetic pictures only: A is the generated 600 x 400 red disc on grey, the Recent / Kept items are
// the harness's 128 x 128 flat-colour pictures.
module.exports = PL => async () => {
  const IM = '[data-slot="image"] '
  const q = s => IM + s
  const P = PL.page
  PL.frame = null; await P.setViewportSize({ width: 1600, height: 1000 })
  await P.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
  PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
  await PL.install('full')
  await P.waitForSelector(q('[data-testid="fim-model"][data-source="catalog"]'), { timeout: 8000 }).catch(() => {})
  const b64 = await P.evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.fillStyle = '#777'; g.fillRect(0, 0, 600, 400); g.fillStyle = '#c33'; g.beginPath(); g.arc(300, 200, 100, 0, Math.PI * 2); g.fill()
    const data = c.toDataURL('image/png').split(',')[1]; window.__fake.editPicture = { mime_type: 'image/png', width: 600, height: 400, data_base64: data }; return data })
  const shaA = require('crypto').createHash('sha256').update(Buffer.from(b64, 'base64')).digest('hex')
  await P.fill(q('textarea[aria-label="Prompt"]'), 'a red apple on grey')
  await P.click(q('[data-testid="fim-generate"]'))
  await P.waitForFunction(s => { const i = document.querySelector(s + '[data-testid="image-result"] img'); return i && i.naturalWidth === 600 }, IM, { timeout: 15000 }).catch(() => {})
  const jobA = await P.evaluate(() => Object.keys(window.__fake.runs).find(id => window.__fake.runs[id].polls >= 2) || '')
  const VEND = 'imgjob_' + 'b'.repeat(32), APPLE9 = 'imgjob_' + '9'.repeat(32), KEPT = 'imgjob_' + 'e'.repeat(32)
  const strip = id => '[data-testid="media-col-item"][data-job-id="' + id + '"] button' // w2-shell: the Recent strip became the Media column (same tile, new selector)
  await P.waitForSelector(strip(jobA), { timeout: 8000 }).catch(() => {})

  // What is on screen: workspace, the stage picture (size, Original sha), compare, develop values.
  const now = () => P.evaluate(s => { const q1 = x => document.querySelector(s + x)
    const ws = q1('[data-testid="fw-workspace"] button[aria-pressed="true"]'), img = q1('[data-testid="image-result"] img'), orig = q1('[data-testid="fw-layer-original"]')
    const d = (window.__fake.bridge && window.__fake.bridge.state && window.__fake.bridge.state.develop) || null
    const cmpT = q1('[data-testid="fw-bar"] [data-testid="fw-view-compare"]'), fim = q1('[data-testid="fim"]')
    return { ws: ws ? ws.dataset.ws : null, view: fim ? fim.dataset.ws || null : null, cmpOn: cmpT ? cmpT.getAttribute('aria-pressed') : null, w: img ? img.naturalWidth : 0, sha: orig ? orig.dataset.sha || '' : null, compare: Boolean(q1('[data-testid="fim-compare"]')), current: (document.querySelector('[data-testid="media-col-item"][aria-current="true"]') || { dataset: {} }).dataset.jobId || '',
      light: d && d.light ? JSON.stringify(d.light) : null, color: d && d.color ? JSON.stringify(d.color) : null } }, IM)
  // The stage holds a picture `w` px wide whose Original sha is known (not the one before).
  const landed = (w, notSha) => P.waitForFunction(([s, w, notSha]) => { const img = document.querySelector(s + '[data-testid="image-result"] img'), o = document.querySelector(s + '[data-testid="fw-layer-original"]')
    return img && img.naturalWidth === w && (!o || (o.dataset.sha && o.dataset.sha !== notSha)) }, [IM, w, notSha], { timeout: 6000 }).catch(() => {})
  const agent1 = (action, payload = {}) => P.evaluate(async ([action, payload]) => {
    const B = window.__fake.bridge
    const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
    const t = Date.now() / 1000
    B.pending.push({ schema: 'studio.image-ui-action/1', action_id: id, window_id: B.window, action, payload, expected_revision: B.revision, context_key: B.state.context_key, created_at: t, expires_at: t + 30 })
    for (let i = 0; i < 200; i += 1) { if (B.acks[id]) return B.acks[id]; await new Promise(r => setTimeout(r, 50)) }
    return null
  }, [action, payload])
  const agent = async (action, payload = {}) => { await P.waitForTimeout(700); for (let i = 0; ; i++) { const a = await agent1(action, payload); if (!a || a.reason_code !== 'image_state_conflict' || i === 3) return a; await P.waitForTimeout(400) } }
  // The develop state of the bridge has caught up with an expected light value.
  const devIs = (key, v) => P.waitForFunction(([key, v]) => { const d = window.__fake.bridge.state && window.__fake.bridge.state.develop; return d && d.light && d.light[key] === v }, [key, v], { timeout: 6000 }).catch(() => {})
  const layers = () => P.click(q('[data-testid="fw-dock-tab-layers"]')).catch(() => {})

  // ---- Edit on A, develop it (agent path; same values as the sliders) ----
  await P.click(q('[data-ws="edit"]')); await P.click(q('[data-testid="fw-emode-adjust"]')).catch(() => {}); await layers()
  await P.waitForFunction(([s, h]) => { const o = document.querySelector(s + '[data-testid="fw-layer-original"]'); return o && o.dataset.sha === h }, [IM, shaA], { timeout: 6000 }).catch(() => {})
  const setA = await agent('set_develop', { light: { exposure: 0.5, shadows: 30 }, color: { vibrance: 20 } }); await devIs('shadows', 30)
  await P.waitForTimeout(700) // the per-picture store writes 400 ms after the last change
  const a0 = await now()
  const lightA = a0.light, colorA = a0.color

  // ---- 1. Edit + a Recent click: stays Edit, the picture on the Edit stage ----
  await P.click(strip(VEND)); await landed(128, shaA); await P.waitForTimeout(300); await layers()
  const r1 = await now()
  await PL.shot('entry-edit-recent-1600')
  PL.step(setA && setA.ok && a0.ws === 'edit' && a0.sha === shaA && r1.ws === 'edit' && r1.w === 128 && r1.sha && r1.sha !== shaA && !r1.compare && r1.current === VEND,
    'ENTRY Edit + Recent click: the workspace stays Edit and the picture opens on the Edit stage (its own Original, Recent marks it), no jump to Generate ' + JSON.stringify({ before: { ws: a0.ws, sha: (a0.sha || '').slice(0, 8) }, after: { ws: r1.ws, w: r1.w, sha: (r1.sha || '').slice(0, 8), compare: r1.compare, current: r1.current.slice(0, 9) } }))

  // B gets its own develop values.
  const setB = await agent('set_develop', { light: { exposure: -0.3, contrast: 20 } }); await devIs('contrast', 20); await P.waitForTimeout(700)
  const b0 = await now()

  // ---- 2. Edit + the filmstrip's "Open … in Image" (keyboard: Left / Right open the neighbour) ----
  const lbl = await P.getAttribute(strip(VEND), 'aria-label').catch(() => '')
  await P.focus(strip(VEND))
  const order = await P.evaluate(() => [...document.querySelectorAll('[data-testid="media-col-item"]')].map(e => e.dataset.jobId))
  const at = order.indexOf(VEND), nb = order[at + 1], nbKind = await P.getAttribute('[data-testid="media-col-item"][data-job-id="' + nb + '"]', 'data-kind').catch(() => '')
  const key = nbKind === 'image' ? 'ArrowRight' : 'ArrowLeft', target = nbKind === 'image' ? nb : order[at - 1]
  await P.keyboard.press(key); await P.waitForFunction(([s, id]) => { const c = document.querySelector('[data-testid="media-col-item"][aria-current="true"]'); return c && c.dataset.jobId === id }, [IM, target], { timeout: 6000 }).catch(() => {})
  await P.waitForTimeout(300); await layers()
  const r2 = await now()
  PL.step(/ in Image$/.test(lbl || '') && r2.ws === 'edit' && r2.current === target && r2.sha && r2.sha !== b0.sha && !r2.compare,
    'ENTRY Edit + filmstrip "Open … in Image" (' + key + '): stays Edit, the neighbour opens on the Edit stage ' + JSON.stringify({ lbl, ws: r2.ws, current: r2.current.slice(0, 9), target: (target || '').slice(0, 9), sha: (r2.sha || '').slice(0, 8) }))

  // ---- 3. Edit + the agent's open_result (Recent path): stays Edit ----
  const ag = await agent('open_result', { job_id: APPLE9 })
  await P.waitForFunction(id => { const c = document.querySelector('[data-testid="media-col-item"][aria-current="true"]'); return c && c.dataset.jobId === id }, APPLE9, { timeout: 6000 }).catch(() => {})
  await P.waitForTimeout(300); await layers()
  const r3 = await now()
  PL.step(ag && ag.ok && r3.ws === 'edit' && r3.current === APPLE9 && r3.sha && !r3.compare,
    'ENTRY Edit + agent open_result: stays Edit, the picture opens on the Edit stage like a Recent click ' + JSON.stringify({ ok: ag && ag.ok, source: ag && ag.applied && ag.applied.source, ws: r3.ws, current: r3.current.slice(0, 9) }))

  // ---- 4. Edit + a Kept picture click: opens for editing (not an A/B compare) ----
  // w4-image (G1): kept pictures live in the Media column (flagged), not in a Kept dock tab.
  const tk = '[data-testid="media-col-item"][data-job-id="' + KEPT + '"][data-kept="true"] button'
  await P.waitForSelector(tk, { timeout: 5000 }).catch(() => {})
  const tkTitle = await P.getAttribute(tk, 'aria-label').catch(() => '')
  await P.click(tk)
  await P.waitForFunction(id => { const c = document.querySelector('[data-testid="media-col-item"][aria-current="true"]'); return c && c.dataset.jobId === id }, KEPT, { timeout: 6000 }).catch(() => {})
  await P.waitForTimeout(300); await layers()
  const r4 = await now()
  await PL.shot('entry-edit-kept-1600')
  PL.step(/^Open Kept apple in Image$/.test(tkTitle || '') && r4.ws === 'edit' && r4.current === KEPT && r4.sha && r4.sha !== r3.sha && !r4.compare,
    'ENTRY Edit + Kept take click: the take opens on the Edit stage for editing, not as compare B ' + JSON.stringify({ tkTitle, ws: r4.ws, current: r4.current.slice(0, 9), compare: r4.compare }))

  // ---- 5. A -> B -> A: each picture brings back its own develop values exactly ----
  await P.click(strip(jobA)); await landed(600, r4.sha); await layers(); await devIs('shadows', 30); await P.waitForTimeout(400)
  const back = await now()
  await P.click(strip(VEND)); await landed(128, shaA); await layers(); await devIs('contrast', 20); await P.waitForTimeout(400)
  const backB = await now()
  await P.click(strip(jobA)); await landed(600, backB.sha); await layers(); await devIs('shadows', 30); await P.waitForTimeout(400)
  const back2 = await now()
  const exA = await P.evaluate(s => (document.querySelector(s + '[data-testid="fw-dev-exposure"] input') || { dataset: {} }).dataset.v, IM)
  await PL.shot('entry-edit-back-to-a-1600')
  PL.step(setB && setB.ok && back.ws === 'edit' && back.sha === shaA && back.light === lightA && back.color === colorA && backB.light === b0.light && backB.sha === b0.sha && back2.light === lightA && back2.color === colorA && exA === '0.5' && JSON.parse(lightA).exposure === 0.5 && JSON.parse(b0.light).exposure === -0.3,
    'ENTRY A -> B -> A in Edit: A comes back with exactly its develop values, B with its own ' + JSON.stringify({ A: lightA, back: back.light, B: b0.light, backB: backB.light, exA }))

  // ---- 6. The rule per workspace: Edit stays, Create stays Create; the Compare VIEW (w10-image item 1, G1 approval:
  // Compare is a view toggle beside the zoom, not a workspace) switches to the result in Create, toggle off ----
  await P.click(q('[data-ws="generate"]')); await P.waitForTimeout(200)
  await P.click(strip(VEND)); await landed(128, shaA); await P.waitForTimeout(300)
  const g1 = await now()
  await P.click(q('[data-testid="fw-view-compare"]')).catch(() => {}); await P.waitForTimeout(300)
  const c0 = await now()
  await P.click(strip(jobA)); await landed(600, ''); await P.waitForTimeout(300)
  const c1 = await now()
  await P.click(q('[data-ws="edit"]')); await P.waitForTimeout(200)
  await P.click(strip(VEND)); await landed(128, shaA); await P.waitForTimeout(300)
  const e1 = await now()
  PL.step(g1.ws === 'generate' && g1.w === 128 && g1.current === VEND && c0.view === 'compare' && c0.cmpOn === 'true' && c1.ws === 'generate' && c1.view === 'generate' && c1.cmpOn === 'false' && c1.w === 600 && e1.ws === 'edit' && e1.current === VEND,
    'ENTRY workspace rule: opening a picture keeps Edit; Create stays Create and the Compare view switches to the result in Create (toggle off) ' + JSON.stringify({ generate: g1.ws, compareBefore: [c0.view, c0.cmpOn], compareAfter: [c1.ws, c1.view, c1.cmpOn], edit: e1.ws }))
  await P.click(q('[data-ws="generate"]')).catch(() => {})
  PL.frame = null; PL.v2Mode = null
}
