'use strict'
// Film Suite page-live section Cmp (lane compare; run alone with --only Cmp).
// Item 1: Compare view (side by side and wipe slider, linked zoom and pan, swap, Esc, labels that
// name only what differs, agent compare). Item 2: Survey view (2-12 pictures in one fitted grid,
// remove, pick, arrow keys, Esc, agent survey). Measured at 1920 and 1280 widths.
module.exports = PL => async () => {
  const IM = '[data-slot="image"] '
  const q = s => IM + s
  const { PNG } = require(PL.path.join(require('../../tools/node-packages.cjs').checkModules(), 'pngjs'))
  const settle = () => PL.page.waitForTimeout(160)
  const agent = (action, payload = {}) => PL.page.evaluate(async ([action, payload]) => {
    const B = window.__fake.bridge
    let ack = null
    for (let tries = 0; tries < 3; tries += 1) {
      const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
      const now = Date.now() / 1000
      B.pending.push({ schema: 'studio.image-ui-action/1', action_id: id, window_id: B.window, action, payload, expected_revision: B.revision, context_key: B.state.context_key, created_at: now, expires_at: now + 30 })
      ack = null
      for (let i = 0; i < 240 && !ack; i += 1) { if (B.acks[id]) ack = B.acks[id]; else await new Promise(r => setTimeout(r, 50)) }
      if (!ack || ack.reason_code !== 'image_state_conflict') return ack
      await new Promise(r => setTimeout(r, 150))
    }
    return ack
  }, [action, payload])
  const bstate = () => PL.page.evaluate(() => window.__fake.bridge.state)
  const waitState = (fn, arg) => PL.page.waitForFunction(([src, arg]) => { const s = window.__fake.bridge.state; return Boolean(s && new Function('s', 'arg', 'return ' + src)(s, arg)) }, [fn, arg], { timeout: 6000 }).catch(() => {})
  const pixel = async (x, y) => { const buf = await PL.page.screenshot({ clip: { x: Math.round(x), y: Math.round(y), width: 1, height: 1 } }); const p = PNG.sync.read(buf); return [p.data[0], p.data[1], p.data[2]] }
  const dist = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])))
  // Compare geometry: per pane its box and the picture's box (viewport px).
  const cgeo = () => PL.page.evaluate(s => { const root = document.querySelector(s + '[data-testid="fim-compare"]'); if (!root) return null
    const r = e => { const b = e.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height, r: b.right, b: b.bottom } }
    const panes = [...root.querySelectorAll('[data-testid="fcmp-pane"]')].map(p => ({ side: p.dataset.side, box: r(p), pics: [...p.querySelectorAll('[data-testid="fcmp-pic"]')].map(x => ({ side: x.dataset.side, job: x.dataset.job, ...r(x) })) }))
    const labels = [...root.querySelectorAll('[data-testid="fcmp-label"]')].map(l => ({ side: l.dataset.side, text: l.textContent, title: l.title, font: parseFloat(getComputedStyle(l).fontSize), ...r(l) }))
    const stage = r(document.querySelector(s + '[data-testid="fim-stage"]'))
    const z = document.querySelector(s + '[data-testid="fcmp-zoom"]'), wipe = root.querySelector('[data-testid="fcmp-wipe"]')
    return { mode: root.dataset.mode, linked: root.dataset.linked, a: root.dataset.a, b: root.dataset.b, root: r(root), stage, panes, labels, zoom: z ? z.textContent : null, wipe: wipe ? { now: Number(wipe.getAttribute('aria-valuenow')), ...r(wipe) } : null,
      clip: (root.querySelector('.fcmp-wipe-b') || { style: {} }).style.clipPath || null } }, IM)
  const sgeo = () => PL.page.evaluate(s => { const g = document.querySelector(s + '[data-testid="fim-survey"]'); if (!g) return null
    const r = e => { const b = e.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height, r: b.right, b: b.bottom } }
    const cells = [...g.querySelectorAll('[data-testid="fsv-cell"]')].map(c => { const img = c.querySelector('img'), lab = c.querySelector('[data-testid="fsv-label"]'), x = c.querySelector('[data-testid="fsv-remove"]')
      return { job: c.dataset.job, active: c.classList.contains('is-active'), focus: document.activeElement === c, img: img ? img.naturalWidth : 0, label: lab ? lab.textContent : '', labelFont: lab ? parseFloat(getComputedStyle(lab).fontSize) : 0, labelIn: lab ? lab.getBoundingClientRect().right <= c.getBoundingClientRect().right + 0.5 : true, xOff: x ? (x.disabled || x.getAttribute('aria-disabled') === 'true') /* Design change w36-disabled 1 Image (not a weakened check): an off control is aria-disabled, not disabled */ : null, xH: x ? Math.round(x.getBoundingClientRect().height) : 0, radius: getComputedStyle(c).borderTopLeftRadius, ...r(c) } })
    return { n: Number(g.dataset.n), cols: Number(g.dataset.cols), stage: r(document.querySelector(s + '[data-testid="fim-stage"]')), cells } }, IM)
  const focusIn = sel => PL.page.locator(sel).first().focus()

  for (const [vw, vh] of [[1920, 1080], [1280, 800]]) {
    const at = 'Cmp ' + vw
    PL.frame = null; await PL.page.setViewportSize({ width: /* w2-shell: + the docked Media column (256 px), so the page keeps the width measured here */ 256 + vw, height: vh })
    await PL.page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
    await PL.install('full')
    await PL.page.waitForSelector(q('[data-testid="fim-model"][data-source="catalog"]'), { timeout: 8000 }).catch(() => {})
    // A take of 5 pictures (seeds differ, one colour each).
    await PL.page.click(q('[data-testid="fw-dock-tab-controls"]')).catch(() => {}) /* w4-image: Settings tab */
    await PL.page.fill(q('textarea[aria-label="Prompt"]'), 'a red bicycle against a wall')
    await PL.page.fill(q('input[aria-label="Batch"]'), '5'); await PL.page.waitForTimeout(100)
    await PL.page.click(q('[data-testid="fim-generate"]'))
    await PL.page.waitForFunction(s => document.querySelectorAll(s + '[data-testid="fw-grid-tile"][data-state="done"]').length === 5, IM, { timeout: 20000 }).catch(() => {})
    await settle()
    const ids = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fw-grid-tile"]')].map(t => t.dataset.job), IM)
    const seeds = await PL.page.evaluate(() => Object.values(window.__fake.runs).slice(-5).map(r => r.render_spec.seed))

    // ---------------- Item 2: Survey ----------------
    try {
    const sBtn = await PL.page.evaluate(s => { const b = document.querySelector(s + '[data-testid="fim-survey-open"]'); return b ? { on: !b.disabled, h: Math.round(b.getBoundingClientRect().height), text: b.textContent } : null }, IM)
    await PL.page.click(q('[data-testid="fim-survey-open"]')).catch(() => {})
    await PL.page.waitForFunction(s => document.querySelectorAll(s + '[data-testid="fsv-cell"] img').length === 5, IM, { timeout: 6000 }).catch(() => {})
    await settle()
    const s1 = await sgeo()
    await PL.shot(`cmp-${vw}-survey-5`)
    const ok1 = s1 && s1.cells.length === 5
    const sizes = ok1 ? new Set(s1.cells.map(c => Math.round(c.w) + 'x' + Math.round(c.h))) : new Set()
    const inside = ok1 && s1.cells.every(c => c.x >= s1.stage.x + 11 && c.r <= s1.stage.r - 11 && c.y >= s1.stage.y + 11 && c.b <= s1.stage.b - 11)
    const row0 = ok1 ? s1.cells.filter(c => Math.abs(c.y - s1.cells[0].y) < 1) : []
    const gap = row0.length > 1 ? Math.round(row0[1].x - row0[0].r) : -1
    const gutters = ok1 ? [Math.round(Math.min(...s1.cells.map(c => c.x)) - s1.stage.x), Math.round(s1.stage.r - Math.max(...s1.cells.map(c => c.r)))] : [0, 0]
    // Best fit: no other column count gives larger square cells.
    const bestCols = ok1 ? (() => { let best = [0, 0]; for (let c = 1; c <= 5; c++) { const rows = Math.ceil(5 / c); const w = Math.min((s1.stage.w - 24 - 8 * (c - 1)) / c, (s1.stage.h - 24 - 8 * (rows - 1)) / rows); if (w > best[1]) best = [c, w] } return best } )() : [0, 0]
    const labels1 = ok1 ? s1.cells.map(c => c.label) : []
    PL.step(sBtn && sBtn.on && sBtn.h >= 24 && ok1 && s1.n === 5 && sizes.size === 1 && inside && gap === 8 && Math.abs(gutters[0] - gutters[1]) <= 1 && s1.cols === bestCols[0] && Math.abs(s1.cells[0].w - Math.floor(bestCols[1])) <= 1 && s1.cells.every(c => c.img > 0 && c.radius === '0px') && labels1.join('|') === seeds.map(x => 'seed ' + x).join('|') && s1.cells.every(c => c.labelFont >= __typeFloor && c.labelIn),
      at + ': Survey (take grid → Survey) shows the 5 pictures in one fitted grid: ' + s1.cols + ' columns (best fit), equal cells ' + [...sizes].join() + ', 8 px gaps (' + gap + '), centred (' + gutters.join(' / ') + ' px), square corners; each label names only what differs (' + labels1.join(', ') + ') ' + JSON.stringify({ sBtn, bestCols }))

    // Arrow keys step the active picture; Delete and the X remove; never below two.
    const active = async () => { const g = await sgeo(); const c = g ? g.cells.find(x => x.active) : null; return c ? { job: c.job, focus: c.focus, n: g.cells.length } : null }
    const a0 = await active()
    await PL.page.keyboard.press('ArrowRight'); await settle(); const a1 = await active()
    await PL.page.keyboard.press('ArrowDown'); await settle(); const a2 = await active()
    await PL.page.keyboard.press('ArrowLeft'); await settle(); const a3 = await active()
    const cols = s1 ? s1.cols : 1
    const expect2 = ids[Math.min(4, 1 + cols)]
    await PL.page.keyboard.press('Delete'); await settle(); const a4 = await active()
    const s2 = await sgeo()
    PL.step(a0 && a0.job === ids[0] && a0.focus && a1 && a1.job === ids[1] && a1.focus && a2 && a2.job === expect2 && a3 && a3.job === ids[Math.min(4, cols)] && a4 && a4.n === 4 && s2 && !s2.cells.some(c => c.job === a3.job) && a4.job === ids[ids.indexOf(a3.job) + 1] && a4.focus && s2.cells.every(c => c.xH >= 24),
      at + ': Survey keys: → / ↓ / ← step the active picture (ringed, focused: ' + [a0, a1, a2, a3].map(a => a ? ids.indexOf(a.job) + 1 : '-').join(' → ') + '), Delete removes it (4 left) and the next one becomes active ' + JSON.stringify({ cols }))
    const sCells = s2 ? s2.cells : []
    await PL.page.hover(q(`[data-testid="fsv-cell"][data-job="${sCells[0] && sCells[0].job}"]`)).catch(() => {})
    const xErr = await PL.page.click(q(`[data-testid="fsv-cell"][data-job="${sCells[0] && sCells[0].job}"] [data-testid="fsv-remove"]`), { timeout: 3000 }).then(() => null, e => String(e.message).split(String.fromCharCode(10)).slice(0, 6).join(' / '))
    await settle()
    await PL.page.click(q(`[data-testid="fsv-cell"][data-job="${sCells[1] && sCells[1].job}"] [data-testid="fsv-remove"]`), { force: true }).catch(() => {})
    await settle()
    const s3 = await sgeo()
    await PL.shot(`cmp-${vw}-survey-2`)
    PL.step(s3 && s3.cells.length === 2 && s3.cells.every(c => c.xOff === true) && !s3.cells.some(c => c.job === sCells[0].job || c.job === sCells[1].job) && s3.cols === (vw / vh > 1.3 ? 2 : s3.cols),
      at + ': the X removes a picture (4 → 3 → 2); at 2 the X is disabled, the grid refits (' + (s3 ? s3.cols : 0) + ' columns) ' + JSON.stringify({ cells: s3 && s3.cells.map(c => [ids.indexOf(c.job) + 1, c.xOff]), xErr }))
    // Enter opens the active picture on the canvas with its own settings; Survey closes.
    const pickJob = s3 && s3.cells.find(c => c.active) ? s3.cells.find(c => c.active).job : ''
    await focusIn(q('[data-testid="fsv-cell"].is-active')).catch(() => {})
    await PL.page.keyboard.press('Enter'); await settle()
    await waitState('s.job && s.job.job_id === arg', pickJob)
    const picked = await PL.page.evaluate(s => ({ survey: Boolean(document.querySelector(s + '[data-testid="fim-survey"]')), pic: Boolean(document.querySelector(s + '[data-testid="image-result"] img')), grid: Boolean(document.querySelector(s + '[data-testid="fw-grid"]')) }), IM)
    const pj = (await bstate()).job
    PL.step(!picked.survey && picked.pic && !picked.grid && pj && pj.job_id === pickJob,
      at + ': Enter opens the active survey picture on the canvas (picture ' + (ids.indexOf(pickJob) + 1) + ') and closes Survey ' + JSON.stringify(picked))
    // Double-click picks; Esc closes and the take grid is back.
    await PL.page.click(q('[data-testid="fim-back-to-grid"]')).catch(() => {}); await settle()
    await PL.page.click(q('[data-testid="fim-survey-open"]')).catch(() => {}); await settle()
    await PL.page.keyboard.press('Escape'); await settle()
    const esc = await PL.page.evaluate(s => ({ survey: Boolean(document.querySelector(s + '[data-testid="fim-survey"]')), grid: document.querySelectorAll(s + '[data-testid="fw-grid-tile"]').length }), IM)
    await PL.page.click(q('[data-testid="fim-survey-open"]')).catch(() => {}); await settle()
    await PL.page.dblclick(q(`[data-testid="fsv-cell"][data-job="${ids[2]}"]`)).catch(() => {}); await settle()
    await waitState('s.job && s.job.job_id === arg', ids[2])
    const dbl = await PL.page.evaluate(s => Boolean(document.querySelector(s + '[data-testid="fim-survey"]')), IM)
    PL.step(!esc.survey && esc.grid === 5 && !dbl && (await bstate()).job.job_id === ids[2],
      at + ': Esc closes Survey (the take grid of ' + esc.grid + ' is back); a double-click opens that picture ' + JSON.stringify({ esc, dbl }))

    // Agent survey: open, active, remove, pick, close; refusals; the pane state matches the UI.
    const ag1 = await agent('survey', { ids: [ids[4], ids[1], ids[3]] })
    await waitState('s.survey && s.survey.ids.length === 3 && !s.survey.loading')
    const st1 = (await bstate()).survey
    const ui1 = await sgeo()
    const ag2 = await agent('survey', { active: ids[3] }); await waitState('s.survey && s.survey.active === arg', ids[3])
    const ui2 = await active()
    const ag3 = await agent('survey', { remove: ids[1] }); await waitState('s.survey && s.survey.ids.length === 2')
    const st3 = (await bstate()).survey
    const ag4 = await agent('survey', { remove: ids[4] })
    const ag5 = await agent('survey', { ids: [ids[0]] })
    const ag6 = await agent('survey', { pick: ids[0] })
    const ag7 = await agent('survey', { pick: ids[3] }); await waitState('!s.survey && s.job && s.job.job_id === arg', ids[3])
    const st7 = await bstate()
    const ag8 = await agent('survey', { ids: [ids[0], ids[1]] }); await waitState('s.survey && s.survey.ids.length === 2')
    const ag9 = await agent('survey', { close: true }); await waitState('!s.survey')
    const ui9 = await sgeo()
    PL.step(ag1 && ag1.ok && st1 && st1.ids.join() === [ids[4], ids[1], ids[3]].join() && st1.active === ids[4] && st1.differs.join() === 'Seed' && ui1 && ui1.cells.map(c => c.job).join() === st1.ids.join() && st1.labels.join('|') === ui1.cells.map((c, i) => (i + 1) + ' · ' + c.label).join('|')
      && ag2 && ag2.ok && ui2 && ui2.job === ids[3] && ag3 && ag3.ok && st3.ids.join() === [ids[4], ids[3]].join() && ag4 && ag4.ok === false && ag4.reason_code === 'image_survey_refused' && ag5 && ag5.ok === false && ag6 && ag6.ok === false
      && ag7 && ag7.ok && !st7.survey && st7.job.job_id === ids[3] && ag8 && ag8.ok && ag9 && ag9.ok && !ui9,
      at + ': agent survey {ids} opens the same grid (state.survey ' + JSON.stringify(st1 && st1.labels) + '), {active} rings it, {remove} drops one, refuses below 2, a single id and a picture outside the survey, {pick} opens it, {close} closes ' + JSON.stringify({ ag4: ag4 && ag4.message, ag5: ag5 && ag5.message, ag6: ag6 && ag6.message }))

    } catch (error) { PL.step(false, at + ': Survey: ' + String(error && error.message).split(String.fromCharCode(10))[0]) }
    // ---------------- Item 1: Compare ----------------
    try {
    const before = await PL.page.evaluate(s => ({ pic: Boolean(document.querySelector(s + '[data-testid="image-result"] img')), grid: document.querySelectorAll(s + '[data-testid="fw-grid-tile"]').length }), IM)
    const ac1 = await agent('compare', { a: ids[0], b: ids[1], mode: 'side' })
    await waitState('s.compare && !s.compare.loading')
    await settle()
    const c1 = await cgeo(); const cs1 = (await bstate()).compare
    await PL.shot(`cmp-${vw}-side`)
    const pa = c1 && c1.panes.find(p => p.side === 'a'), pb = c1 && c1.panes.find(p => p.side === 'b')
    const fitted = p => p && p.pics[0] && Math.abs((p.pics[0].x - p.box.x) - (p.box.r - p.pics[0].r)) <= 1 && Math.abs((p.pics[0].y - p.box.y) - (p.box.b - p.pics[0].b)) <= 1 && Math.min(p.pics[0].x - p.box.x, p.pics[0].y - p.box.y) >= 11.5
    const la = c1 && c1.labels.find(l => l.side === 'a'), lb = c1 && c1.labels.find(l => l.side === 'b')
    PL.step(ac1 && ac1.ok && c1 && c1.mode === 'side' && c1.a === ids[0] && c1.b === ids[1] && pa && pb && Math.abs(pa.box.w - pb.box.w) <= 1 && Math.round(pb.box.x - pa.box.r) === 8 && Math.abs(pa.pics[0].w - pb.pics[0].w) < 0.5 && fitted(pa) && fitted(pb) && Math.abs(c1.root.w - c1.stage.w) <= 2
      && la && lb && la.text === 'A · seed ' + seeds[0] && lb.text === 'B · seed ' + seeds[1] && la.font >= __typeFloor && /Seed|seed|·/.test(la.title) && cs1 && cs1.differs.join() === 'Seed' && cs1.a_label === la.text && cs1.mode === 'side' && cs1.linked === true,
      at + ': agent compare {a, b, mode: side} shows A and B side by side in two equal panes (8 px apart), each picture fitted and centred; labels name only what differs: "' + (la && la.text) + '" / "' + (lb && lb.text) + '" ' + JSON.stringify({ pane: pa && Math.round(pa.box.w), pic: pa && pa.pics[0] && Math.round(pa.pics[0].w), cs1 }))

    // Linked zoom around the cursor (Alt+wheel) and linked pan (drag); unlinked pans one only.
    const rel = p => [Math.round((p.pics[0].x - p.box.x) * 10) / 10, Math.round((p.pics[0].y - p.box.y) * 10) / 10, Math.round(p.pics[0].w * 10) / 10]
    const cur = { x: pa.box.x + pa.box.w * 0.46, y: pa.box.y + pa.box.h * 0.47 }
    // A picture that fits stays centred (like Lightroom); the cursor anchor is measured once both axes overflow.
    const wheel = async n => { await PL.page.mouse.move(cur.x, cur.y); await PL.page.keyboard.down('Alt'); for (let i = 0; i < n; i++) { await PL.page.mouse.wheel(0, -100); await PL.page.waitForTimeout(40) } await settle(); await PL.page.keyboard.up('Alt') }
    await wheel(3)
    const cz = await cgeo(); const paz = cz.panes.find(p => p.side === 'a')
    const u0 = [(cur.x - paz.pics[0].x) / paz.pics[0].w, (cur.y - paz.pics[0].y) / paz.pics[0].h]
    await wheel(1)
    const c2 = await cgeo(); const pa2 = c2.panes.find(p => p.side === 'a'), pb2 = c2.panes.find(p => p.side === 'b')
    const u1 = [(cur.x - pa2.pics[0].x) / pa2.pics[0].w, (cur.y - pa2.pics[0].y) / pa2.pics[0].h]
    const anchorErr = Math.round(Math.max(Math.abs(u1[0] - u0[0]) * pa2.pics[0].w, Math.abs(u1[1] - u0[1]) * pa2.pics[0].h) * 100) / 100
    await PL.page.mouse.move(cur.x, cur.y); await PL.page.mouse.down(); await PL.page.mouse.move(cur.x + 40, cur.y + 25, { steps: 5 }); await PL.page.mouse.up(); await settle()
    const c3 = await cgeo(); const pa3 = c3.panes.find(p => p.side === 'a'), pb3 = c3.panes.find(p => p.side === 'b')
    await PL.shot(`cmp-${vw}-side-zoomed`)
    await PL.page.click(q('[data-testid="fcmp-link"]')); await settle()
    const unl = (await cgeo()).linked
    await PL.page.mouse.move(cur.x, cur.y); await PL.page.mouse.down(); await PL.page.mouse.move(cur.x - 30, cur.y - 20, { steps: 5 }); await PL.page.mouse.up(); await settle()
    const c4 = await cgeo(); const pa4 = c4.panes.find(p => p.side === 'a'), pb4 = c4.panes.find(p => p.side === 'b')
    await PL.page.click(q('[data-testid="fcmp-link"]')); await settle()
    const c5 = await cgeo(); const pa5 = c5.panes.find(p => p.side === 'a'), pb5 = c5.panes.find(p => p.side === 'b')
    PL.step(pa2.pics[0].w > pa.pics[0].w * 1.3 && rel(pa2).join() === rel(pb2).join() && anchorErr <= 1.5
      && Math.round(pa3.pics[0].x - pa2.pics[0].x) === 40 && Math.round(pa3.pics[0].y - pa2.pics[0].y) === 25 && rel(pa3).join() === rel(pb3).join()
      && unl === 'false' && Math.round(pa4.pics[0].x - pa3.pics[0].x) === -30 && rel(pb4).join() === rel(pb3).join() && c5.linked === 'true' && rel(pa5).join() === rel(pb5).join(),
      at + ': linked zoom and pan: Alt+wheel zooms A around the cursor (±' + anchorErr + ' px, ' + c1.zoom + ' → ' + c2.zoom + ') and B follows to the same place ' + JSON.stringify([rel(pa2), rel(pb2)]) + '; a drag pans both by (40, 25); unlinked a drag moves A only; linking again matches B to A')
    // Keys: Shift+0 = 100 % of the active picture, Shift+1 = Fit (the app owns Ctrl/⌘+0 / 1, L8-01).
    await focusIn(q('[data-testid="fim-compare"]'))
    await PL.page.keyboard.press('Shift+Digit0'); await settle(); const k1 = await cgeo()
    const natW = await PL.page.evaluate(s => document.querySelector(s + '[data-testid="fcmp-pic"] img').naturalWidth, IM)
    await PL.page.keyboard.press('Shift+Digit1'); await settle(); const k0 = await cgeo()
    const ka = k1.panes.find(p => p.side === 'a'), k0a = k0.panes.find(p => p.side === 'a')
    PL.step(k1.zoom === '100%' && Math.abs(ka.pics[0].w - natW) < 0.6 && rel(ka).join() === rel(k1.panes.find(p => p.side === 'b')).join() && Math.abs(k0a.pics[0].w - pa.pics[0].w) < 0.6,
      at + ': Shift+0 shows the active picture at 100 % (' + Math.round(ka.pics[0].w) + ' px = ' + natW + ' px, B follows), Shift+1 fits again ' + JSON.stringify({ z1: k1.zoom, z0: k0.zoom }))

    // Swap keeps the view; the labels and the agent state follow.
    await PL.page.click(q('[data-testid="fcmp-swap"]')); await settle()
    await waitState('s.compare && s.compare.a === arg', ids[1])
    const sw = await cgeo(); const csw = (await bstate()).compare
    PL.step(sw.a === ids[1] && sw.b === ids[0] && sw.labels.find(l => l.side === 'a').text === 'A · seed ' + seeds[1] && csw.a === ids[1] && csw.b === ids[0] && csw.a_label === 'A · seed ' + seeds[1],
      at + ': Swap exchanges A and B (labels "' + sw.labels.map(l => l.text).join('" / "') + '"), state.compare follows')

    // Slider: one pane, A left of the line, B right; drag and arrow keys move the line.
    const colA = await pixel(sw.panes.find(p => p.side === 'a').pics[0].x + sw.panes.find(p => p.side === 'a').pics[0].w / 2, sw.panes.find(p => p.side === 'a').pics[0].y + sw.panes.find(p => p.side === 'a').pics[0].h / 2)
    const colB = await pixel(sw.panes.find(p => p.side === 'b').pics[0].x + sw.panes.find(p => p.side === 'b').pics[0].w / 2, sw.panes.find(p => p.side === 'b').pics[0].y + sw.panes.find(p => p.side === 'b').pics[0].h / 2)
    await PL.page.click(q('[data-testid="fcmp-mode"] [data-mode="slider"]')); await settle()
    const w1 = await cgeo()
    await PL.shot(`cmp-${vw}-slider`)
    const wp = w1.panes[0], pic = wp ? wp.pics[0] : null
    const lineX = w1.root.x + w1.root.w * 0.5
    const yMid = pic ? pic.y + pic.h / 2 : 0
    const left = pic ? await pixel(Math.max(pic.x + 2, lineX - 30), yMid) : [0, 0, 0], right = pic ? await pixel(Math.min(pic.r - 2, lineX + 30), yMid) : [0, 0, 0]
    const h = w1.wipe
    await PL.page.mouse.move(h.x + h.w / 2, h.y + h.h / 2); await PL.page.mouse.down(); await PL.page.mouse.move(w1.root.x + w1.root.w * 0.25, h.y + h.h / 2, { steps: 6 }); await PL.page.mouse.up(); await settle()
    const w2 = await cgeo()
    const mid = await pixel(w1.root.x + w1.root.w * 0.375, yMid)
    await PL.page.keyboard.press('ArrowRight'); await PL.page.keyboard.press('Shift+ArrowRight'); await settle()
    const w3 = await cgeo()
    await waitState('s.compare && s.compare.mode === "slider" && Math.abs(s.compare.wipe - 0.36) < 0.006')
    const cw3 = (await bstate()).compare
    PL.step(w1.mode === 'slider' && w1.panes.length === 1 && wp.pics.length === 2 && Math.abs(wp.pics[0].w - wp.pics[1].w) < 0.5 && Math.abs(wp.pics[0].x - wp.pics[1].x) < 0.5 && h.now === 50 && h.w >= 24 && h.h >= 24
      && dist(left, colA) <= 6 && dist(right, colB) <= 6 && dist(colA, colB) > 30 && w2.wipe.now === 25 && dist(mid, colB) <= 6 && w3.wipe.now === 36 && Math.abs(cw3.wipe - 0.36) < 0.006 && cw3.linked === true && w1.linked === 'true' && w1.labels.length === 2,
      at + ': Slider: one pane, A and B on top of each other; left of the line is A ' + JSON.stringify(left) + ' (A ' + JSON.stringify(colA) + '), right is B ' + JSON.stringify(right) + ' (B ' + JSON.stringify(colB) + '); dragging the handle moves the line to 25 %, → and Shift+→ to 36 % (state.compare.wipe ' + cw3.wipe + ')')
    // Esc closes Compare; the take grid is back.
    await PL.page.mouse.click(w1.root.x + 20, w1.root.y + 20); await settle()
    await PL.page.keyboard.press('Escape'); await settle()
    const ce = await PL.page.evaluate(s => ({ cmp: Boolean(document.querySelector(s + '[data-testid="fim-compare"]')), pic: Boolean(document.querySelector(s + '[data-testid="image-result"] img')), grid: document.querySelectorAll(s + '[data-testid="fw-grid-tile"]').length }), IM)
    await waitState('!s.compare')
    PL.step(!ce.cmp && before.pic && ce.pic === before.pic && ce.grid === before.grid && !(await bstate()).compare, at + ': Esc closes Compare and the canvas shows what it showed before (the opened picture); state.compare is gone ' + JSON.stringify({ ce, before }))

    // Agent: mode, wipe, zoom, swap and close equal the UI.
    const ac2 = await agent('compare', { a: ids[2], b: ids[3], mode: 'slider', wipe: 0.3, zoom: 400 })
    await waitState('s.compare && s.compare.zoom === 400 && !s.compare.loading')
    const g2 = await cgeo(); const cs2 = (await bstate()).compare
    const ac3 = await agent('compare', { swap: true }); await waitState('s.compare && s.compare.a === arg', ids[3])
    const ac4 = await agent('compare', { mode: 'side', linked: false, zoom: 'fit' }); await waitState('s.compare && s.compare.mode === "side" && s.compare.linked === false')
    const g4 = await cgeo()
    const ac5 = await agent('compare', { a: ids[2], b: ids[2] })
    const ac6 = await agent('compare', { a: ids[2], b: 'imgjob_' + 'f'.repeat(32) })
    const ac7 = await agent('compare', { close: true }); await waitState('!s.compare')
    const ac8 = await agent('compare', { mode: 'slider' })
    const g8 = await cgeo()
    PL.step(ac2 && ac2.ok && g2 && g2.mode === 'slider' && g2.wipe.now === 30 && g2.zoom === '400%' && cs2.zoom === 400 && Math.abs(cs2.wipe - 0.3) < 0.001 && g2.a === ids[2] && g2.b === ids[3]
      && ac3 && ac3.ok && ac3.applied.a === ids[3] && ac4 && ac4.ok && g4.mode === 'side' && g4.linked === 'false' && g4.zoom === '100%' === false && /%$/.test(g4.zoom)
      && ac5 && ac5.ok === false && ac5.reason_code === 'image_compare_refused' && ac6 && ac6.ok === false && ac7 && ac7.ok && ac8 && ac8.ok === false && !g8,
      at + ': agent compare sets mode slider, wipe 0.3 and zoom 400 % like the controls (' + JSON.stringify({ wipe: g2 && g2.wipe.now, zoom: g2 && g2.zoom }) + '), swap, side + unlinked + Fit; refuses the same picture twice and an unknown one; close closes; a change without an open Compare is refused ' + JSON.stringify({ ac5: ac5 && ac5.message, ac6: ac6 && ac6.message, ac8: ac8 && ac8.message }))

    // Click-to-compare from History still opens this view, with the bar.
    {
      const ac9 = await agent('compare', { a: ids[0], b: ids[4] }); await waitState('s.compare && !s.compare.loading')
      const bar = await PL.page.evaluate(s => { const cap = document.querySelector(s + '[data-testid="fim-caption"]'); const els = ['fcmp-mode', 'fcmp-link', 'fcmp-swap', 'fcmp-zoom', 'fim-close-compare'].map(id => cap.querySelector(`[data-testid="${id}"]`)); const rs = els.map(e => e && e.getBoundingClientRect())
        const kids = [...cap.children].filter(e => e.getClientRects().length && !e.matches('.fim-sum.is-empty')).map(e => e.getBoundingClientRect())
        const seg = [...cap.querySelectorAll('[data-testid="fcmp-mode"] button')].map(b => { const t = b.querySelector('.fw-btn-t') || b; const range = document.createRange(); range.selectNodeContents(t); const tr = range.getBoundingClientRect(), br = b.getBoundingClientRect(); return Math.round(Math.min(tr.left - br.left, br.right - tr.right)) })
        return { all: els.every(Boolean), h: rs.slice(0, 3).map(r => r && Math.round(r.height)), oneRow: (cs => cs.sort((a, b) => a - b).filter((c, i, a) => i === 0 || c - a[i - 1] > 1.5).length)(kids.map(r => r.top + r.height / 2)) /* one row = centres within 1.5 px; rounding a .5 centre split one row in two */, over: cap.scrollWidth - cap.clientWidth, seg, closes: [...cap.querySelectorAll('button')].filter(b => /Close/.test(b.textContent)).map(b => b.textContent.trim()) } }, IM)
      await PL.shot(`cmp-${vw}-bar`)
      await agent('compare', { close: true })
      PL.step(ac9 && ac9.ok && bar.all && bar.h.every(x => x >= 24) && bar.oneRow === 1 && bar.over <= 0 && bar.seg.every(x => x >= 8) && bar.closes.join() === 'Close compare', at + ': the caption bar holds Side by side / Slider, Link, Swap, zoom and the one Close compare on one row (every child), controls ≥ 24 px, segment text ≥ 8 px from its edges ' + JSON.stringify(bar))
    }
    } catch (error) { PL.step(false, at + ': Compare: ' + String(error && error.message).split(String.fromCharCode(10))[0]) }
  }
  // Every snapshot the pane published passes the real backend validator.
  const PY = process.env.HERMES_PYTHON || 'python'
  const dumpFile = PL.path.join(PL.work, 'cmp-bridge-dump.json')
  PL.fs.writeFileSync(dumpFile, JSON.stringify(await PL.page.evaluate(() => ({ states: window.__fake.bridge.states, acks: window.__fake.bridge.ackLog }))))
  const py = require('child_process').spawnSync(PY, ['-c', `
import importlib.util, json, sys
spec = importlib.util.spec_from_file_location('ib', sys.argv[1]); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
d = json.load(open(sys.argv[2], encoding='utf-8')); bad = []
n = {'compare': 0, 'survey': 0}
for i, s in enumerate(d['states']):
    n['compare'] += 'compare' in s; n['survey'] += 'survey' in s
    try: m._validate_state(s)
    except Exception as e: bad.append(f'state {i}: {e}')
for i, a in enumerate(d['acks']):
    try: m._validate_ack(a)
    except Exception as e: bad.append(f'ack {i}: {e}')
print(json.dumps({'states': len(d['states']), 'with': n, 'bad': bad[:5]}))
`, PL.path.join(PL.builderRoot, 'backend/film-suite/dashboard/image_bridge.py'), dumpFile], { encoding: 'utf8' })
  let res = null; try { res = JSON.parse(py.stdout.trim().split('\n').pop()) } catch { res = null }
  PL.step(res && res.bad.length === 0 && res.with.compare > 0 && res.with.survey > 0, 'Cmp: the real image_bridge validator accepts every snapshot and ack, including state.compare and state.survey ' + (res ? JSON.stringify(res) : py.stderr.slice(0, 300)))
  PL.step(PL.errors.length === 0, 'Cmp: no page errors' + (PL.errors.length ? ': ' + PL.errors.slice(0, 2).join(' | ') : ''))
  PL.v2Mode = null
}
