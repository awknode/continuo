'use strict'
// Film Suite page-live section W23Img (--only W23Img), lane w23-img. Reference: a design study.
// IMG-007 (Photoshop / Krita selection parity): the Magic wand is its own rail tool (PS W group, Krita Contiguous
// Selection) that Hermes can pick; Shift / Alt / Shift+Alt add, subtract and intersect on marquee and wand; Reselect
// in the inspector and for Hermes; Hermes Quick mask, Transform selection, Save and Load selection on the page's own
// handlers; one menu on a right-click (IMG-204 holds). IMG-010: the Box bar has a labelled Find… action (the field alone
// counted as no control). IMG-129: Replace edits exactly the selection, with no hint line and no reflection control
// (Changed by w24-edit, maintainer review). Red on e7756461.
module.exports = PL => async () => {
  const IM = '[data-slot="image"] '
  const q = s => IM + s
  const P = () => PL.page
  const wait = (fn, arg, ms = 8000) => P().waitForFunction(fn, arg, { timeout: ms })
  PL.frame = null
  await P().setViewportSize({ width: 256 + 1600, height: 1000 })
  await P().evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false; if (window.__fake) window.__fake.edits = {} })
  PL.savedEdits = null; PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
  await PL.install('full')
  await P().waitForSelector(q('[data-testid="fim-model"][data-source="catalog"]'), { timeout: 8000 })
  // A 600 x 400 picture: grey, a red disc (wand target) and a blue square apart from it.
  await P().evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.fillStyle = '#777'; g.fillRect(0, 0, 600, 400); g.fillStyle = '#c33'; g.beginPath(); g.arc(300, 200, 100, 0, Math.PI * 2); g.fill(); g.fillStyle = '#33c'; g.fillRect(500, 20, 60, 60)
    window.__fake.editPicture = { mime_type: 'image/png', width: 600, height: 400, data_base64: c.toDataURL('image/png').split(',')[1] } })
  // Fakes: /image/box/find answers one box at once; /image/edit records the Replace bodies.
  await P().evaluate(() => {
    const S = window.__fake
    S.w23 = { find: [], edit: [] }
    const prev = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const b = (opts && opts.body) || {}
      if (url === '/image/box/find') { S.w23.find.push(JSON.parse(JSON.stringify(b))); return { schema: 'studio.image-box-find/1', state: 'done', boxes: [{ id: 'boat_1', label: b.query, score: 0.88, bbox: [500, 20, 60, 60] }] } }
      if (url === '/image/edit' && opts.method === 'POST' && b.operation === 'replace') { S.w23.edit.push(JSON.parse(JSON.stringify(b))); return { error: { code: 'w23_recorded', message: 'recorded' } } }
      return prev(url, opts)
    }
  })
  await P().fill(q('textarea[aria-label="Prompt"]'), 'a red apple on grey')
  await P().click(q('[data-testid="fim-generate"]'))
  await wait(s => { const i = document.querySelector(s + '[data-testid="image-result"] img'); return i && i.naturalWidth === 600 }, IM, 15000)
  await P().click(q('[data-ws="edit"]'))
  await wait(s => Boolean(document.querySelector(s + '[data-testid="fw-edit-hit"]')), IM)
  await P().click(q('[data-testid="fw-zoom-100"]'))
  await wait(s => /100/.test((document.querySelector(s + '[data-testid="fw-zoom-readout"]') || {}).textContent || ''), IM)
  await P().click(q('[data-testid="fw-emode-masks"]'))
  if (await P().locator(q('[data-testid="fw-dock-tab-controls"]')).count()) await P().click(q('[data-testid="fw-dock-tab-controls"]'))
  await wait(s => Boolean(document.querySelector(s + '[data-testid="fw-sel-area"]')), IM)
  const G = await P().evaluate(s => { const r = document.querySelector(s + '[data-testid="image-result"]').getBoundingClientRect(); return { x: r.left, y: r.top, s: r.width / 600 } }, IM)
  const at = (x, y) => [G.x + x * G.s, G.y + y * G.s]
  const area = () => P().evaluate(s => Number((document.querySelector(s + '[data-testid="fw-sel-area"]') || { dataset: {} }).dataset.area), IM)
  const rows = () => P().evaluate(s => document.querySelectorAll(s + '[data-testid="fw-sel-hist-row"]').length, IM)
  const lastRow = () => P().evaluate(s => { const r = [...document.querySelectorAll(s + '[data-testid="fw-sel-hist-row"]')]; return r.length ? r[r.length - 1].textContent : '' }, IM)
  const afterRow = n => wait(([s, n]) => document.querySelectorAll(s + '[data-testid="fw-sel-hist-row"]').length === n, [IM, n])
  // A real agent re-reads the state and retries when the page answers image_state_conflict (a hand click just published a newer revision).
  const agent = async (action, payload = {}) => { for (let n = 0; n < 4; n += 1) { const a = await agentOnce(action, payload); if (!a || a.reason_code !== 'image_state_conflict') return a; await new Promise(r => setTimeout(r, 300)) } return agentOnce(action, payload) }
  const agentOnce = (action, payload = {}) => P().evaluate(async ([action, payload]) => {
    const B = window.__fake.bridge
    const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
    const now = Date.now() / 1000
    B.pending.push({ schema: 'studio.image-ui-action/1', action_id: id, window_id: B.window, action, payload, expected_revision: B.revision, context_key: B.state.context_key, created_at: now, expires_at: now + 30 })
    for (let i = 0; i < 200; i += 1) { if (B.acks[id]) return B.acks[id]; await new Promise(r => setTimeout(r, 50)) }
    return null
  }, [action, payload])
  // A real agent reads the published state first: wait until the bridge shows the page's selection.
  const published = () => wait(s => { const e = document.querySelector(s + '[data-testid="fw-sel-area"]'), st = window.__fake.bridge.state; return e && st && st.edit && st.edit.selection && st.edit.selection.area_px === Number(e.dataset.area) }, IM)
  const drag = async (from, to, mod) => { if (mod) for (const k of mod) await P().keyboard.down(k); await P().mouse.move(...at(...from)); await P().mouse.down(); await P().mouse.move(...at(...to), { steps: 8 }); await P().mouse.up(); if (mod) for (const k of [...mod].reverse()) await P().keyboard.up(k) }
  const click = async (pt, mod) => { if (mod) for (const k of mod) await P().keyboard.down(k); await P().mouse.click(...at(...pt)); if (mod) for (const k of [...mod].reverse()) await P().keyboard.up(k) }

  // 1. The Magic wand is a rail tool; W picks it after Shift+W cycled to it, and Hermes picks it too.
  const rail = await P().evaluate(s => { const b = document.querySelector(s + '.fw-tool[data-tool="wand"]'); return b ? { label: b.getAttribute('aria-label'), title: b.title } : null }, IM)
  let wandHit = false, wandAck = null
  if (rail) {
    await P().click(q('.fw-tool[data-tool="wand"]'))
    wandHit = await P().evaluate(s => document.querySelector(s + '[data-testid="fw-edit-hit"]').dataset.tool === 'wand', IM)
    await P().click(q('.fw-tool[data-tool="rect"]'))
    // A real agent re-reads the state when the page answers image_state_conflict (the rect click above publishes a new revision).
    wandAck = await agent('set_edit_tool', { tool: 'wand' })
    if (wandAck && wandAck.reason_code === 'image_state_conflict') { await new Promise(r => setTimeout(r, 400)); wandAck = await agent('set_edit_tool', { tool: 'wand' }) }
    await wait(s => document.querySelector(s + '.fw-tool[data-tool="wand"]').getAttribute('aria-pressed') === 'true', IM).catch(() => {})
  }
  const wandPressed = rail ? await P().evaluate(s => document.querySelector(s + '.fw-tool[data-tool="wand"]').getAttribute('aria-pressed'), IM) : null
  PL.step(Boolean(rail) && rail.label === 'Magic wand' && wandHit && wandAck && wandAck.ok === true && wandPressed === 'true',
    'W23Img IMG-007: the Magic wand is its own rail tool (Photoshop W group / Krita Contiguous Selection), picked by click and by Hermes set_edit_tool {tool: wand} ' + JSON.stringify({ rail, wandHit, wandAck: wandAck && { ok: wandAck.ok, reason: wandAck.reason_code }, wandPressed }))

  // 2. Modifiers on the marquee and the wand: Shift adds, Alt subtracts, Shift+Alt intersects (area arithmetic).
  const mods = {}
  if (rail) {
    await P().click(q('.fw-tool[data-tool="rect"]')); await P().click(q('[data-testid="fw-mode-new"]'))
    let n = await rows()
    await drag([50, 50], [150, 150]); await afterRow(n + 1); mods.base = await area() // 100 x 100
    n = await rows(); await drag([100, 100], [200, 200], ['Shift']); await afterRow(n + 1); mods.add = await area() // + 7500
    n = await rows(); await drag([50, 50], [100, 100], ['Alt']); await afterRow(n + 1); mods.sub = await area() // - 2500
    n = await rows(); await drag([75, 75], [175, 175], ['Shift', 'Alt']); await afterRow(n + 1); mods.int = await area()
    // wand: new on the disc, Shift on the square adds it, Alt on the disc leaves the square
    await P().click(q('.fw-tool[data-tool="wand"]'))
    n = await rows(); await click([300, 200]); await afterRow(n + 1); mods.wDisc = await area()
    n = await rows(); await click([530, 50], ['Shift']); await afterRow(n + 1); mods.wAdd = await area()
    n = await rows(); await click([300, 200], ['Alt']); await afterRow(n + 1); mods.wSub = await area()
    n = await rows(); await click([530, 50], ['Shift', 'Alt']); await afterRow(n + 1); mods.wInt = await area()
  }
  const near = (a, b, tol) => Math.abs(a - b) <= tol
  PL.step(mods.base === 10000 && mods.add === 17500 && mods.sub === 15000 && mods.int === 8125 && near(mods.wDisc, 31416, 400) && near(mods.wAdd, mods.wDisc + 3600, 120) && near(mods.wSub, 3600, 120) && near(mods.wInt, 3600, 120),
    'W23Img IMG-007: Shift adds, Alt subtracts, Shift+Alt intersects on the marquee (10000 → 17500 → 15000 → ∩ 100² at 75,75 = 8125 px) and on the magic wand (disc, + square, − disc, ∩ square) ' + JSON.stringify(mods))

  // 3. Reselect: an inspector button, and Hermes op reselect on the same handler (Photoshop / Krita Ctrl+Shift+D).
  await published()
  const keepArea = await area()
  let n = await rows(); await P().keyboard.press('Control+Shift+A'); await afterRow(n + 1)
  const reselBtn = await P().evaluate(s => { const b = document.querySelector(s + '[data-testid="fw-sel-reselect"]'); return b ? { disabled: b.disabled, text: b.textContent } : null }, IM)
  let reselUi = null, reselAgent = null, reselNone = null
  if (reselBtn) {
    n = await rows(); await P().click(q('[data-testid="fw-sel-reselect"]')); await afterRow(n + 1); reselUi = { area: await area(), row: await lastRow() }
    n = await rows(); await P().keyboard.press('Control+Shift+A'); await afterRow(n + 1); await published()
    reselAgent = await agent('set_edit_selection', { op: 'reselect' }); await published()
    reselAgent = { ok: reselAgent && reselAgent.ok, area: await area(), row: await lastRow() }
  }
  PL.step(Boolean(reselBtn) && reselBtn.disabled === false && reselUi.area === keepArea && reselUi.row === 'Reselect' && reselAgent.ok === true && reselAgent.area === keepArea && reselAgent.row === 'Reselect',
    'W23Img IMG-007: Reselect brings back the deselected selection from the inspector button and for Hermes set_edit_selection {op: reselect}, History "Reselect" ' + JSON.stringify({ keepArea, reselBtn, reselUi, reselAgent }))

  // 4. Hermes: Quick mask on, Transform 200 %, Save "harbour", Deselect, Load "harbour" (the page's own handlers).
  const qm = await agent('set_edit_selection', { op: 'quick_mask', on: true })
  const qmOn = await wait(s => document.querySelector(s + '[data-testid="fw-rail-quick"]').getAttribute('aria-pressed') === 'true', IM).then(() => true, () => false)
  await agent('set_edit_selection', { op: 'quick_mask', on: false })
  await published()
  const a0 = await area()
  const xf = await agent('set_edit_selection', { op: 'transform', scale: 200 }); await published()
  const a1 = await area()
  const sv = await agent('set_edit_selection', { op: 'save', name: 'harbour' })
  await P().keyboard.press('Control+Shift+A'); await published()
  const ld = await agent('set_edit_selection', { op: 'load', name: 'harbour' }); await published()
  const a2 = await area()
  const bad = await agent('set_edit_selection', { op: 'load', name: 'nope' })
  const stored = await P().evaluate(() => Object.values(window.__storage['filmSuite.image.savedSelections'] || {}).flatMap(e => (e.items || []).map(i => i.name)))
  PL.step(Boolean(qm && qm.ok) && qmOn && xf && xf.ok && near(a1, 120 * 110, 60) && sv && sv.ok && ld && ld.ok && a2 === a1 && bad && bad.ok === false && bad.reason_code === 'image_saved_selection_unknown' && stored.includes('harbour'),
    'W23Img IMG-007: Hermes turns Quick mask on, transforms the 60 px square 200 % about its centre (120 × 110, clipped at the top edge of the picture), saves it as "harbour" into plugin storage, loads it back after Deselect, and a missing name is refused with a reason ' + JSON.stringify({ qm: qm && qm.ok, qmOn, a0, a1, a2, xf: xf && xf.ok, sv: sv && sv.applied && sv.applied.name, ld: ld && ld.ok, bad: bad && bad.reason_code, stored }))

  // 5. IMG-204 holds at this base: a right-click on the selection reaches no host trigger and offers Select inverse.
  await P().evaluate(() => { window.__w23host = []; window.addEventListener('contextmenu', e => { const t = e.target instanceof Element ? e.target : null; if (t && t.closest('[data-slot="image"]') && !e.defaultPrevented) window.__w23host.push(t.tagName) }) })
  await P().click(q('.fw-tool[data-tool="rect"]'))
  await P().mouse.click(...at(120, 120), { button: 'right' })
  const menu = await wait(s => Boolean(document.querySelector(s + '[data-testid="fw-menu"] [data-cmd="inverse"]')), IM).then(() => true, () => false)
  const host = await P().evaluate(() => window.__w23host.length)
  await P().keyboard.press('Escape')
  PL.step(menu && host === 0, 'W23Img IMG-204: one menu on a right-click on the selection (no unprevented contextmenu reaches the host) ' + JSON.stringify({ menu, host }))

  // 6. IMG-129 (Changed by w24-edit, maintainer review): Replace edits exactly the selection (Photoshop Generative Fill)
  // and the panel stays quiet (DESIGN rule 5): no size hint line, no Room for reflection control, neither key reaches
  // Hermes, and the request carries no reflection option. Same exact checks as before, inverted to the owner's decision.
  await P().click(q('[data-testid="fw-emode-generate"]'))
  await wait(s => Boolean(document.querySelector(s + '[data-testid="fw-gen-op"]')), IM)
  await P().evaluate(s => { const b = [...document.querySelectorAll(s + '[data-testid="fw-gen-op"] button')].find(x => /Replace/.test(x.textContent)); if (b) b.click() }, IM)
  const hasTarget = await wait(s => Boolean(document.querySelector(s + '[data-testid="fw-gen-target"]')), IM).then(() => true, () => false)
  let quiet = null, st = null, body = null
  if (hasTarget) {
    await P().fill(q('[data-testid="fw-gen-target"]'), 'the disc')
    await P().fill(q('[data-testid="fw-gen-prompt"]'), 'a small red boat')
    // the agent state follows the typed With text first, so the panel below is the one for this prompt
    st = await wait(() => { const g = ((window.__fake.bridge.state || {}).develop || {}).generative; return g && g.operation === 'replace' ? g : null }).then(h => h.jsonValue(), () => null)
    quiet = await P().evaluate(s => ({ hint: Boolean(document.querySelector(s + '[data-testid="fw-gen-size-hint"]')), refl: Boolean(document.querySelector(s + '[data-testid="fw-gen-reflection"]')),
      prose: [...document.querySelectorAll(s + '[data-testid="fw-gen"] p')].map(p => p.textContent).filter(x => /selection/i.test(x)), room: /Room for reflection/.test((document.querySelector(s + '[data-testid="fw-gen"]') || {}).textContent || '') }), IM)
    const ack = await agent('generate_edit', { operation: 'replace', prompt: 'a small red boat', target: 'the disc' })
    body = await wait(() => window.__fake.w23.edit.length > 0).then(() => P().evaluate(() => window.__fake.w23.edit[0].options), () => null)
    body = { ack: ack && ack.ok, options: body }
  }
  PL.step(quiet && !quiet.hint && !quiet.refl && !quiet.room && quiet.prose.length === 0 && st && !('hint' in st) && !('reflection' in st) && body && body.ack === true && body.options && !('reflection' in body.options),
    'W23Img IMG-129 (Changed by w24-edit): Replace shows no size hint and no Room for reflection; state.develop.generative has neither key; generate_edit from the agent reaches the request without a reflection option (the backend refuses the key: test_w24_edit_cleanup) ' + JSON.stringify({ quiet, st: st && Object.keys(st), body }))
  await PL.shot('w23img-replace-hint-1600')

  // 7. IMG-010: the Box bar's labelled Find… adds a box by hand and by Hermes find_edit_boxes.
  await P().click(q('.fw-tool[data-tool="box"]'))
  await wait(s => Boolean(document.querySelector(s + '[data-testid="fw-box-find"]')), IM)
  const findBtn = await P().evaluate(s => { const b = document.querySelector(s + '[data-testid="fw-box-find-run"]'); return b ? { text: b.textContent, disabled: b.disabled } : null }, IM)
  let byHand = null, byAgent = null
  if (findBtn) {
    await P().fill(q('[data-testid="fw-box-find"]'), 'boat')
    await P().click(q('[data-testid="fw-box-find-run"]'))
    byHand = await wait(s => document.querySelectorAll(s + '[data-testid="fw-box"]').length === 1, IM).then(() => P().evaluate(s => document.querySelector(s + '[data-testid="fw-box"]').dataset.bbox, IM), () => null)
    const ack = await agent('find_edit_boxes', { query: 'boat' })
    byAgent = { ok: ack && ack.ok, added: ack && ack.applied && ack.applied.added, finds: await P().evaluate(() => window.__fake.w23.find.length) }
  }
  await PL.shot('w23img-box-find-1600')
  PL.step(Boolean(findBtn) && findBtn.text === 'Find…' && findBtn.disabled === true && byHand === '500,20,60,60' && byAgent && byAgent.ok === true && byAgent.finds === 2,
    'W23Img IMG-010: the Box bar has a labelled Find… action (disabled until words are typed); Find… "boat" adds the detector box by hand, and Hermes find_edit_boxes runs the same find ' + JSON.stringify({ findBtn, byHand, byAgent }))
  PL.frame = null; PL.v2Mode = null
}
