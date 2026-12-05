'use strict'
// Film Suite page-live section ADJ (lane adjust): Edit > Adjust > Grading 3-Way view at wide panel
// widths. Runs in the R3 set-up like DEV, on its synthetic 600 x 400 picture (red disc on #777 grey).
module.exports = PL => async ({ IM, b64 }) => {
  const q = s => IM + s, P = PL.page
  await P.setViewportSize({ width: /* w2-shell: + the docked Media column (256 px), so the page keeps the width measured here */ 256 + 1920, height: 1080 }); await P.waitForTimeout(200)
  await P.click(q('[data-testid="fw-emode-adjust"]')); await P.waitForTimeout(150)
  await P.click(q('[data-testid="fw-dock-tab-controls"]')).catch(() => {}) /* w4-image: one inspector; History is a tab beside Properties, read in place */
  const stageKey = async k => { await P.locator(q('[data-testid="fim-stage"]')).focus(); await P.keyboard.press(k); await P.waitForTimeout(120) }
  const lastRows = n => P.evaluate(([s, n]) => [...document.querySelectorAll(s + '[data-testid="fw-sel-hist-row"]')].slice(-n).map(r => (r.className.includes('is-undone') ? '~' : '') + r.textContent + (r.getAttribute('aria-current') === 'true' ? '*' : '')), [IM, n])
  const bh = () => P.evaluate(() => window.__fake.bridge.state.develop.history.at)
  const gst = () => P.evaluate(() => ({ ...((window.__fake.bridge.state.develop || {}).grading || {}) }))
  const settle = () => P.waitForTimeout(700)
  const agent = (action, payload = {}) => P.evaluate(async ([action, payload]) => {
    const B = window.__fake.bridge
    const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
    const now = Date.now() / 1000
    B.pending.push({ schema: 'studio.image-ui-action/1', action_id: id, window_id: B.window, action, payload, expected_revision: B.revision, context_key: B.state.context_key, created_at: now, expires_at: now + 30 })
    for (let i = 0; i < 200; i += 1) { if (B.acks[id]) return B.acks[id]; await new Promise(r => setTimeout(r, 50)) }
    return null
  }, [action, payload])
  await settle()
  const at0 = await bh()

  // ---- 1. Grading 3-Way view: the panel resizer decides between one wheel in tabs and three wheels ----
  const split = q('[data-testid="fw-split-insp"]')
  const inspW = () => P.evaluate(s => Math.round(document.querySelector(s + '[data-testid="fim-controls"]').getBoundingClientRect().width), IM)
  // Drag the existing panel resizer (pointer) to `to` px of inspector width.
  const dragInsp = async to => {
    const b = await P.locator(split).boundingBox(), side = await P.getAttribute(split, 'data-side'), w = await inspW()
    const x = b.x + b.width / 2, y = b.y + b.height / 2, dx = (to - w) * (side === 'left' ? 1 : -1)
    await P.mouse.move(x, y); await P.mouse.down()
    for (let i = 1; i <= 8; i++) await P.mouse.move(x + dx * i / 8, y)
    await P.mouse.up(); await P.waitForTimeout(250)
  }
  const geo = () => P.evaluate(s => {
    const sec = document.querySelector(s + '[data-testid="fw-dev-grading"]'), g = sec && sec.querySelector('[data-testid="fw-dev-grade"]')
    if (!g) return { view: null }
    const R = e => e.getBoundingClientRect()
    const wheels = [...g.querySelectorAll('.fw-dev-wheel')].map(R), lums = [...g.querySelectorAll('.fw-grade3-lum input[type=range]')].map(R), labs = [...g.querySelectorAll('.fw-grade3-head .fw-lbl')]
    const bl = sec.querySelector('[data-control="blending"] input[type=range]'), blr = bl ? R(bl) : null
    return { view: g.dataset.view || null, cw: g.clientWidth, insp: Math.round(R(document.querySelector(s + '[data-testid="fim-controls"]')).width),
      tabs: [...g.querySelectorAll('[data-testid="fw-dev-grade-tabs"] button')].map(t => t.textContent + (t.getAttribute('aria-pressed') === 'true' ? '*' : '')).join(),
      rows: [...sec.querySelectorAll('.fw-devrow')].map(r => r.dataset.control).join(), n: wheels.length, d: wheels.map(w => Math.round(w.width * 10) / 10), round: wheels.every(w => Math.abs(w.width - w.height) < 0.5),
      gaps: wheels.slice(1).map((w, i) => Math.round((w.left - wheels[i].right) * 10) / 10), lumW: lums.map((l, i) => Math.round((l.width - wheels[i].width) * 10) / 10), lumBelow: lums.length === wheels.length && lums.every((l, i) => l.top >= wheels[i].bottom),
      clipped: labs.filter(l => l.scrollWidth > l.clientWidth + 0.5).map(l => l.textContent), labels: labs.map(l => l.textContent).join(), secTop: (() => { const sc = sec.closest('.fw-insp-b'); return Math.round(R(sec).top - R(sc).top + sc.scrollTop) })(),
      edges: blr && wheels.length ? [Math.round(wheels[0].left - blr.left), Math.round(wheels[wheels.length - 1].right - blr.right)] : null,
      nums: [...g.querySelectorAll('.fw-grade3-col>.fw-num input')].map(i => i.dataset.v).join(),
      labC: labs.map((l, i) => { const r = document.createRange(); r.selectNodeContents(l); const t = r.getBoundingClientRect(); return wheels[i] ? Math.round(t.left + t.width / 2 - (wheels[i].left + wheels[i].width / 2)) : null }),
      numC: [...g.querySelectorAll('.fw-grade3-col')].map(c => { const i = c.querySelector('.fw-num input'), l = c.querySelector('.fw-grade3-lum input'); if (!i || !l) return null; const r = document.createRange(); r.selectNodeContents(i); const t = R(i), lr = R(l), tw = i.value.length * 7.5; return Math.round(t.left + t.width / 2 - (lr.left + lr.width / 2)) }),
      align: getComputedStyle(g.querySelector('.fw-grade3-col>.fw-num input') || document.body).textAlign }
  }, IM)
  const toGrading = () => P.evaluate(s => { const e = document.querySelector(s + '[data-testid="fw-dev-grading"]'), sc = e.closest('.fw-insp-b'), h = document.querySelector(s + '.fw-dev-hist'); sc.scrollTop += e.getBoundingClientRect().top - sc.getBoundingClientRect().top - (h ? h.getBoundingClientRect().height + 8 : 0) }, IM)
  await toGrading(); await P.waitForTimeout(150)
  const g0 = await geo()
  await P.click(q('[data-testid="fw-dev-grade-tabs"] button:nth-child(2)')); await P.waitForTimeout(120)
  // The threshold: three wheels of at least WHEEL_MIN_D (112 px) and two 16 px gutters beside the 24 px reset column.
  const thr = g0.insp - g0.cw + 3 * 112 + 2 * 16 + 24
  await dragInsp(thr - 8)
  const g1 = await geo()
  await dragInsp(thr)
  await P.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fw-dev-grade"]'); return g && g.dataset.view === '3way' }, IM, { timeout: 3000 }).catch(() => {})
  const g2 = await geo()
  await PL.shot('adj-1920-grading-3way-min')
  PL.step(g0.view === 'single' && g0.tabs === 'Shadows*,Midtones,Highlights,Global' && g0.n === 1 && g0.rows === 'shadowsLum,blending,balance' &&
    g1.view === 'single' && g1.insp === thr - 8 && g1.tabs === 'Shadows,Midtones*,Highlights,Global' && (g1.cw - 24 - 2 * 16) / 3 < 112 &&
    g2.view === '3way' && g2.insp === thr && g2.n === 3 && g2.d.every(v => Math.abs(v - 112) <= 1),
    'ADJ Grading 3-Way threshold: one wheel in four tabs below it (' + (thr - 8) + ' px panel: three wheels would be under 112 px), three 112 px wheels at it (' + thr + ' px) ' + JSON.stringify({ g0, g1, g2 }))
  // Wide: the three range wheels side by side, a Luminance strip at wheel width under each, Blending and Balance as full rows.
  await dragInsp(520)
  const g3 = await geo()
  PL.step(g3.view === '3way' && g3.tabs === '3-Way*,Global' && g3.n === 3 && g3.round && Math.max(...g3.d) - Math.min(...g3.d) <= 0.5 && g3.d[0] > 112 &&
    g3.gaps.every(v => Math.abs(v - 16) <= 0.5) && g3.lumW.every(v => Math.abs(v) <= 0.5) && g3.lumBelow && g3.clipped.length === 0 && g3.labels === 'Shadows,Midtones,Highlights' &&
    g3.rows === 'blending,balance' && g3.edges && g3.edges.every(v => Math.abs(v) <= 1) && g3.secTop === g0.secTop && g3.nums === '0,0,0' && g3.numC.every(v => v !== null && Math.abs(v) <= 1) && g3.align === 'center' && g3.labC.every(v => v !== null && Math.abs(v) <= 1),
    'ADJ Grading 3-Way at a wide panel: three equal round wheels 16 px apart, labels centred over them, a Luminance strip at wheel width under each, labels whole, Blending/Balance as full rows on the same edges, the Grading header does not move ' + JSON.stringify(g3))
  try {
  // The wheels work as in the single view: relative drag (100 px = 38 at 257°), one row, double-click reset.
  await P.evaluate(s => { const e = document.querySelector(s + '[data-testid="fw-dev-grade-3way"]'); if (e) e.scrollIntoView({ block: 'center' }) }, IM); await P.waitForTimeout(150)
  const hw = await P.locator(q('[data-testid="fw-dev-wheel-highlights"]')).boundingBox({ timeout: 3000 }), cx = hw.x + hw.width / 2, cy = hw.y + hw.height / 2
  await P.mouse.move(cx + 20, cy - 15); await P.mouse.down(); await P.waitForTimeout(80)
  const dj = await gst()
  for (let i = 1; i <= 10; i++) await P.mouse.move(cx + 20 + i * 10, cy - 15)
  await P.mouse.up(); await settle()
  const dd = await gst(), dr = await lastRows(1)
  await P.mouse.dblclick(cx, cy); await settle()
  const dz = await gst()
  PL.step(dj.highlightsSat === 0 && dd.highlightsSat === 38 && dd.highlightsHue === 257 && JSON.stringify(dr) === '["Highlights Tint*"]' && dz.highlightsSat === 0,
    'ADJ 3-Way wheel drag: no jump on grab, 100 px right = Highlights 38 at 257°, one "Highlights Tint" row, double-click resets ' + JSON.stringify({ dj: dj.highlightsSat, dd: [dd.highlightsSat, dd.highlightsHue], dr, dz: dz.highlightsSat }))
  // Keyboard: Tab from the Midtones value lands on the Highlights wheel with the accent ring; arrows are one row; Home centres.
  await P.focus(q('[data-zone="midtones"]>.fw-num input')); await P.keyboard.press('Tab'); await P.waitForTimeout(120)
  const kr = await P.evaluate(() => { const w = document.activeElement, cs = getComputedStyle(w); return { zone: w.dataset.zone || null, vis: w.matches(':focus-visible'), style: cs.outlineStyle, width: parseFloat(cs.outlineWidth), offset: parseFloat(cs.outlineOffset) } })
  const kh0 = await bh()
  for (let k = 0; k < 3; k++) { await P.keyboard.press('ArrowRight'); await P.waitForTimeout(100) }
  await settle()
  const ks1 = await gst(), kh1 = await bh()
  await P.keyboard.press('Home'); await settle()
  const ks2 = await gst()
  PL.step(kr.zone === 'highlights' && kr.vis && kr.style === 'solid' && kr.width >= 2 && kr.offset >= 3 && ks1.highlightsSat === 3 && kh1 === kh0 + 1 && ks2.highlightsSat === 0,
    'ADJ 3-Way wheel by keyboard: Tab reaches the Highlights wheel with the focus ring, three arrows = strength 3 in one History row, Home centres ' + JSON.stringify({ kr, ks1: ks1.highlightsSat, kh0, kh1, ks2: ks2.highlightsSat }))
  // The Luminance strip under a wheel: a drag is one row; its value shows under it; double-click resets.
  const lb = await P.locator(q('[data-testid="fw-dev-grade-lum-shadows"] input')).boundingBox({ timeout: 3000 })
  await P.mouse.move(lb.x + lb.width / 2, lb.y + lb.height / 2); await P.mouse.down()
  for (let i = 1; i <= 10; i++) await P.mouse.move(lb.x + lb.width / 2 + i * 3, lb.y + lb.height / 2)
  await P.mouse.up(); await settle()
  const ls = await gst(), lr = await lastRows(1), lg = await geo()
  await P.dblclick(q('[data-testid="fw-dev-grade-lum-shadows"]')); await settle()
  const lz = await gst(), lzr = await lastRows(1)
  PL.step(ls.shadowsLum > 10 && lg.nums.split(',')[0] === String(ls.shadowsLum) && JSON.stringify(lr) === '["Shadows Luminance*"]' && lz.shadowsLum === 0 && JSON.stringify(lzr) === '["Shadows Luminance*"]',
    'ADJ 3-Way Luminance strip: dragging the Shadows strip is one "Shadows Luminance" row and its value shows under it; double-click resets ' + JSON.stringify({ lum: ls.shadowsLum, nums: lg.nums, lr, lz: lz.shadowsLum }))
  // The agent sets the same values; the 3-Way view shows them (strip, value, puck off centre).
  const a1 = await agent('set_develop', { grading: { midtonesLum: 20, midtonesSat: 30, midtonesHue: 200 } }); await settle()
  const au = await P.evaluate(s => { const c = document.querySelector(s + '.fw-grade3-col[data-zone="midtones"]'), w = c.querySelector('.fw-dev-wheel').getBoundingClientRect(), p = c.querySelector('[data-testid="fw-dev-wheel-puck"]').getBoundingClientRect()
    return { strip: c.querySelector('.fw-grade3-lum input').value, num: c.querySelector('.fw-num input').dataset.v, off: Math.round(Math.hypot(p.left + p.width / 2 - w.left - w.width / 2, p.top + p.height / 2 - w.top - w.height / 2) / (w.width / 2 * 0.88) * 100), changed: c.classList.contains('is-changed') } }, IM)
  const as = await gst()
  await toGrading(); await PL.shot('adj-1920-grading-3way')
  PL.step(a1 && a1.ok && as.midtonesLum === 20 && au.strip === '20' && au.num === '20' && Math.abs(au.off - 30) <= 2 && au.changed,
    'ADJ agent: set_develop {grading} shows in the 3-Way view exactly like the UI (Midtones strip 20, value 20, puck at strength 30) ' + JSON.stringify({ a1: a1 && a1.applied && a1.applied.grading && a1.applied.grading.midtonesLum, au }))
  // Global stays its own view (Lightroom: not part of 3-Way); the region stays chosen across the switch back to one wheel.
  await toGrading(); await P.waitForTimeout(100)
  await P.click(q('[data-testid="fw-dev-grade-tabs"] button:nth-child(2)')); await P.waitForTimeout(150)
  const gg = await geo()
  await P.click(q('[data-testid="fw-dev-grade-tabs"] button:nth-child(1)')); await P.waitForTimeout(150)
  await P.click(q('.fw-grade3-col[data-zone="highlights"] .fw-grade3-head .fw-lbl')); await P.waitForTimeout(100)
  const g4 = await geo()
  await dragInsp(g0.insp)
  const g5 = await geo()
  await toGrading(); await PL.shot('adj-1920-grading-single')
  PL.step(gg.view === 'single' && gg.tabs === '3-Way,Global*' && gg.n === 1 && gg.rows === 'globalLum,blending,balance' && g4.view === '3way' && g5.view === 'single' && g5.insp === g0.insp &&
    g5.tabs === 'Shadows,Midtones,Highlights*,Global' && g5.n === 1 && Math.abs(g5.d[0] - g0.d[0]) <= 0.5 && g5.rows === 'highlightsLum,blending,balance' && g5.secTop === g0.secTop,
    'ADJ Grading: Global is its own view beside 3-Way; back at the narrow panel the single wheel returns unchanged with the region chosen in 3-Way (Highlights) ' + JSON.stringify({ gg, g5 }))
  } catch (e) { PL.step(false, 'ADJ 3-Way wheels, strips and switch: ' + String(e && e.message).split('\n')[0]) }
  for (let k = 0; k < 20 && (await bh()) > at0; k++) { await stageKey('Control+z'); await P.waitForTimeout(250) }

  // ---- 2. Grading polish: even tab spacing, wheel size follows the panel, one right gutter ----
  const pol = () => P.evaluate(s => {
    const sec = document.querySelector(s + '[data-testid="fw-dev-grading"]'), g = sec.querySelector('[data-testid="fw-dev-grade"]'), R = e => e.getBoundingClientRect()
    const tabs = [...g.querySelectorAll('[data-testid="fw-dev-grade-tabs"] button')], tx = tabs.map(b => { const r = document.createRange(); r.selectNodeContents(b); return r.getBoundingClientRect() })
    const right = sel => { const e = document.querySelector(s + sel); return e ? Math.round(R(e).right) : null }
    const w = g.querySelector('.fw-dev-wheel')
    return { insp: Math.round(R(document.querySelector(s + '[data-testid="fim-controls"]')).width), view: g.dataset.view, names: tabs.map(b => b.getAttribute('aria-label') || b.textContent).join(), need: g.querySelector('[data-testid="fw-dev-grade-tabs"]').dataset.need, barW: g.querySelector('[data-testid="fw-dev-grade-tabs"]').clientWidth, sel: tabs.findIndex(b => b.getAttribute('aria-pressed') === 'true'), strips: g.querySelectorAll('.fw-grade3-lum').length,
      gaps: tx.slice(1).map((r, i) => Math.round(r.left - tx[i].right)), clipped: tabs.filter((b, i) => b.scrollWidth > b.clientWidth + 0.5 || tx[i].left < R(b).left - 0.5 || tx[i].right > R(b).right + 0.5).map(b => b.textContent),
      d: w ? Math.round(R(w).width * 10) / 10 : null, col: Math.round((g.clientWidth - 24) * 10) / 10,
      r: { tabs: Math.round(R(g.querySelector('[data-testid="fw-dev-grade-tabs"]')).right), blend: right('[data-testid="fw-dev-grading"] [data-control="blending"] input[type=range]'), expo: right('[data-testid="fw-dev-light"] [data-control="exposure"] input[type=range]'),
        read: (() => { const e = g.querySelector('.fw-dev-wheel-read') || g.querySelector('.fw-grade3'); return e ? Math.round(R(e).right) : null })() },
      // Every slider track of the Adjust panel, and every full-width bar (tabs, selects, the curve graph), by its right edge.
      tracks: (() => { const m = {}; for (const i of document.querySelectorAll(s + '[data-testid="fim-controls"] .fw-dev-sec input[type=range]')) { if (!i.getClientRects().length || i.closest('.fw-grade3-col:not(:last-child)')) continue; const k = Math.round(R(i).right); const sec = i.closest('.fw-dev-sec').dataset.blk + (Math.round(R(i).right) !== Math.round(R(document.querySelector(s + '[data-testid="fw-dev-light"] input[type=range]')).right) ? ':' + i.getAttribute('aria-label') + ':' + Math.round(R(i).width) + ':' + Math.round(R(i.closest('.fw-devrow') || i.parentElement).right) : ''); m[k] = m[k] || []; if (!m[k].includes(sec)) m[k].push(sec) } return m })(),
      bars: (() => { const m = {}; for (const e of document.querySelectorAll(s + '[data-testid="fim-controls"] .fw-dev-sec .fw-seg, ' + s + '[data-testid="fim-controls"] .fw-dev-sec select, ' + s + '[data-testid="fim-controls"] .fw-dev-sec svg.fw-curve-svg, ' + s + '[data-testid="fim-controls"] .fw-dev-sec [data-testid="fw-dev-curve-plot"]')) { if (!e.getClientRects().length) continue; const k = Math.round(R(e).right); m[k] = m[k] || []; m[k].push((e.closest('.fw-dev-sec').dataset.blk) + ':' + (e.dataset.testid || e.tagName.toLowerCase())) } return m })(),
      edge: Math.round(R(document.querySelector(s + '[data-testid="fw-dev-exposure-reset"]')).right),
      mixTabs: [...document.querySelectorAll(s + '[data-testid="fw-dev-mixer-tabs"] button')].map(b => b.textContent + '|' + (b.title || '')).join(), mixFit: (bar => !bar ? null : { need: +bar.dataset.need, room: (b => b.clientWidth - parseFloat(getComputedStyle(b).paddingLeft) - parseFloat(getComputedStyle(b).paddingRight))(bar.closest('.fw-sec-b') || bar.parentElement), clipped: [...bar.querySelectorAll('button')].some(b => b.scrollWidth > b.clientWidth + 1) || bar.scrollWidth > bar.clientWidth + 1 })(document.querySelector(s + '[data-testid="fw-dev-mixer-tabs"]')) }
  }, IM)
  const pw = {}
  await P.click(q('[data-testid="fw-dev-grade-tabs"] button:nth-child(3)')); await P.waitForTimeout(120)
  for (const w of [220, 256, 288, 330, 411, 520]) { await dragInsp(w); pw[w] = await pol() }
  await dragInsp(411); await toGrading(); await PL.shot('adj-1920-grading-411')
  await dragInsp(220); await toGrading(); await PL.shot('adj-1920-grading-220')
  const ws = [220, 256, 288, 330, 411].map(w => pw[w])
  PL.step(ws.every(p => p.view === 'single' && p.clipped.length === 0 && Math.min(...p.gaps) >= 8 && Math.max(...p.gaps) - Math.min(...p.gaps) <= 2 && p.names === 'Shadows,Midtones,Highlights,Global' && p.sel === 2),
    'ADJ Grading tabs: never clipped, even gaps (within 2 px, at least 8 px) and named at every panel width 220..411 px (tone circles where the names do not fit); the region stays selected ' + JSON.stringify(ws.map(p => ({ insp: p.insp, gaps: p.gaps, clipped: p.clipped, names: p.names, sel: p.sel, need: p.need, barW: p.barW }))))
  PL.step(ws.every((p, i) => Math.abs(p.d - Math.min(p.col, 280)) <= 0.5 && (i === 0 || p.d >= ws[i - 1].d)) && pw[411].d === 280 && pw[288].d > 208,
    'ADJ Grading wheel follows the panel: the wheel fills its column up to 280 px (220..411 px panel) ' + JSON.stringify(ws.map(p => [p.insp, p.d, p.col])))
  const wa = [...ws, pw[520]]
  PL.step(wa.every(p => Object.keys(p.tracks).length === 1 && Number(Object.keys(p.tracks)[0]) === p.r.blend && p.r.expo === p.r.blend && Math.abs(p.r.read - p.r.blend) <= 1 && p.r.tabs === p.edge) && pw[520].view === '3way' && pw[520].strips === 3,
    'ADJ one gutter: every slider track of every Adjust group (at 520 px the last 3-Way Luminance strip) and the wheel readout end on one x, the region tabs on the panel edge, at every panel width ' + JSON.stringify(wa.map(p => [p.insp, p.view, p.tracks, p.r, p.edge])))
  // Integration (tat All tab + adjust gutter): at 220 px the four Color Mixer names do not fit, so the
  // tabs read Hue / Sat / Lum / All with the full name as tooltip; from 411 px they read in full.
  // 12 px type (design pass, package 2): the four names fit at 220 px now, so assert the rule, not the width:
  // short (full name as tooltip) exactly when the measured need exceeds the room, never clipped; full at 411.
  PL.step(pw[220].mixFit && !pw[220].mixFit.clipped && (pw[220].mixFit.need > pw[220].mixFit.room ? pw[220].mixTabs === 'Hue|Hue,Sat|Saturation,Lum|Luminance,All|All' : pw[220].mixTabs === 'Hue|,Saturation|,Luminance|,All|') && pw[411].mixTabs === 'Hue|,Saturation|,Luminance|,All|',
    'ADJ Color Mixer tabs: short names with the full name as tooltip only when the full names do not fit (220 px), never clipped; full names at 411 px ' + JSON.stringify([pw[220].mixTabs, pw[220].mixFit, pw[411].mixTabs]))
  await P.dblclick(split); await P.waitForTimeout(200)

  // ---- 3. Auto tone (Light > Auto, Ctrl+U, Shift+double-click a Light label, the agent's auto_tone) ----
  const lv = () => P.evaluate(() => ({ ...((window.__fake.bridge.state.develop || {}).light || {}) }))
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  // The shown picture (view_edit, 300 px): Rec.709 luma mean and 1st / 99th percentile; the panel's
  // histogram (state.develop.histogram): mean and the clipped shares at black and white (%).
  const meas = async () => {
    await settle(); await P.waitForTimeout(500)
    const v = await agent('view_edit', { edge: 300 })
    return P.evaluate(async ok => {
      const B = window.__fake.bridge, last = Object.values(B.views).slice(-1)[0], h = (B.state.develop || {}).histogram || {}
      if (!ok || !last) return { ok: false, hmean: h.mean, low: h.shadows_clipped, high: h.highlights_clipped }
      const img = new Image(); img.src = last.data_url; await img.decode()
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0)
      const d = g.getImageData(0, 0, c.width, c.height).data, L = []
      let s = 0
      for (let j = 0; j < d.length; j += 4) { const y = 0.2126 * d[j] + 0.7152 * d[j + 1] + 0.0722 * d[j + 2]; L.push(y); s += y }
      L.sort((a, b) => a - b)
      const n = L.length
      return { ok: true, mean: Math.round(s / n * 10) / 10, p1: Math.round(L[Math.floor(n * 0.01)]), p99: Math.round(L[Math.floor(n * 0.99)]), hmean: h.mean, low: h.shadows_clipped, high: h.highlights_clipped }
    }, Boolean(v && v.ok))
  }
  const autoBtn = q('[data-testid="fw-dev-auto"]')
  const clickAuto = async () => { await P.evaluate(s => { const e = document.querySelector(s); if (e) e.scrollIntoView({ block: 'center' }) }, autoBtn); await P.click(autoBtn, { timeout: 3000 }); await settle() }
  const undoTo = async at => { for (let k = 0; k < 20 && (await bh()) > at; k++) { await stageKey('Control+z'); await P.waitForTimeout(250) } await settle() }
  const ZERO = { exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0 }
  const shots = {}
  // One picture: Auto once (one row), again (no row, same values), measured before and after.
  const autoOn = async name => {
    const b0 = await meas(), h0 = await bh(), l0 = await lv()
    await clickAuto()
    const l1 = await lv(), h1 = await bh(), rows1 = await lastRows(1), b1 = await meas()
    await PL.shot('adj-1920-auto-' + name)
    await clickAuto()
    const l2 = await lv(), h2 = await bh()
    return { name, l0, l1, rows1, one: h1 === h0 + 1, idem: h2 === h1 && same(l2, l1), b0, b1, h0 }
  }
  let disc = null, ui = null
  try {
    // The R3 picture (red disc on #777 grey): the UI, Ctrl+U, the agent and one slider agree.
    const geo = await P.evaluate(s => {
      const r = e => (e ? e.getBoundingClientRect() : null), sec = document.querySelector(s + '[data-testid="fw-dev-light"]')
      const b = r(sec.querySelector('[data-testid="fw-dev-auto"]')), t = r(sec.querySelector('[data-control="exposure"] input[type=range]')), l = r(sec.querySelector('.fw-autorow .fw-lbl'))
      return b && t && l ? { right: Math.round(b.right) - Math.round(t.right), h: Math.round(b.height), mid: Math.round(b.top + b.height / 2 - (l.top + l.height / 2)), title: sec.querySelector('[data-testid="fw-dev-auto"]').title.slice(0, 40) } : null
    }, IM)
    PL.step(Boolean(geo) && geo.right === 0 && geo.h >= 24 && Math.abs(geo.mid) <= 1 && /Ctrl\+U/.test(geo.title),
      'ADJ Auto button: "Tone  Auto" heads Light, the button ends on the slider gutter, at least 24 px high, centred on its label, its tooltip names Ctrl+U ' + JSON.stringify(geo))
    disc = await autoOn('disc')
    PL.step(disc.one && disc.idem && disc.rows1[0] === 'Auto Tone*' && same(disc.l0, ZERO) && !same(disc.l1, ZERO) && disc.b1.high <= Math.max(disc.b0.high, 0.5) && disc.b1.low <= Math.max(disc.b0.low, 0.5),
      'ADJ Auto on the red disc picture: one "Auto Tone" row sets the Light sliders, a second press adds no row and changes nothing, no new clipping ' + JSON.stringify(disc))
    await undoTo(disc.h0)
    await stageKey('Control+u'); await settle()
    const lu = await lv(), ru = await lastRows(1)
    await undoTo(disc.h0)
    const a1 = await agent('auto_tone', {}); await settle()
    const la = await lv(), ra = await lastRows(1), ha = await bh()
    const a2 = await agent('auto_tone', {}); await settle()
    const hb = await bh()
    await undoTo(disc.h0)
    await P.locator(q('[data-testid="fw-dev-light"] [data-control="exposure"] .fw-lbl')).dblclick({ modifiers: ['Shift'], timeout: 3000 }); await settle()
    const ls = await lv(), rs = await lastRows(1)
    await undoTo(disc.h0)
    const a3 = await agent('auto_tone', { sliders: ['exposure'] }); await settle()
    const la3 = await lv()
    await undoTo(disc.h0)
    ui = disc.l1
    PL.step(same(lu, ui) && ru[0] === 'Auto Tone*' && a1 && a1.ok && same(a1.applied.light, ui) && same(la, ui) && ra[0] === 'Auto Tone*' && a2 && a2.ok && a2.applied.changed === false && hb === ha,
      'ADJ Auto: Ctrl+U and the agent\'s auto_tone set exactly the values of the Auto button, one "Auto Tone" row each; a second auto_tone reports changed false and adds no row ' + JSON.stringify({ ui, lu, ru, a1: a1 && a1.applied, ra, a2: a2 && a2.applied, ha, hb }))
    PL.step(same(ls, { ...ZERO, exposure: ui.exposure }) && rs[0] === 'Auto Exposure*' && a3 && a3.ok && same(la3, ls),
      'ADJ Auto one slider: Shift+double-click on the Exposure label sets only Exposure to its Auto value, one "Auto Exposure" row; auto_tone {sliders: [exposure]} does the same ' + JSON.stringify({ ls, rs, a3: a3 && a3.applied }))
  } catch (e) { PL.step(false, 'ADJ Auto on the red disc picture: ' + String(e && e.message).split('\n')[0]) }

  // A dark and a bright picture (gradients with a fine texture): the tonal scale widens, without clipping.
  const openPic = async kind => {
    await PL.install('full'); await P.setViewportSize({ width: /* w2-shell: + the docked Media column (256 px), so the page keeps the width measured here */ 256 + 1920, height: 1080 })
    await P.evaluate(kind => {
      const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'), d = g.createImageData(600, 400)
      for (let y = 0; y < 400; y++) for (let x = 0; x < 600; x++) {
        const t = x / 600, s = ((x * 7 + y * 13) % 17) / 17, j = (y * 600 + x) * 4
        const v = kind === 'dark' ? 4 + 52 * t + 10 * s : Math.min(255, 170 + 80 * t + 8 * s)
        d.data[j] = v; d.data[j + 1] = v * 0.97; d.data[j + 2] = v * 0.93; d.data[j + 3] = 255
      }
      g.putImageData(d, 0, 0)
      window.__fake.editPicture = { mime_type: 'image/png', width: 600, height: 400, data_base64: c.toDataURL('image/png').split(',')[1] }
    }, kind)
    await P.fill(q('textarea[aria-label="Prompt"]'), `a ${kind} test picture`)
    await P.click(q('[data-testid="fim-generate"]'))
    await P.waitForFunction(s => { const i = document.querySelector(s + '[data-testid="image-result"] img'); return i && i.naturalWidth === 600 }, IM, { timeout: 15000 }).catch(() => {})
    await P.click(q('[data-ws="edit"]')); await P.click(q('[data-testid="fw-emode-adjust"]')).catch(() => {}); await P.waitForTimeout(400)
    await P.click(q('[data-testid="fw-dock-tab-controls"]')).catch(() => {}) /* w4-image: one inspector; History is a tab beside Properties, read in place */
    await settle()
  }
  const res = {}
  for (const kind of ['dark', 'bright']) {
    try {
      await openPic(kind)
      const r = res[kind] = await autoOn(kind)
      const w0 = r.b0.p99 - r.b0.p1, w1 = r.b1.p99 - r.b1.p1
      PL.step(r.b0.ok && r.b1.ok && r.one && r.idem && r.rows1[0] === 'Auto Tone*' && w1 >= w0 * 1.05 && r.b1.high <= Math.max(r.b0.high, 0.5) && r.b1.low <= Math.max(r.b0.low, 0.5),
        `ADJ Auto on a ${kind} picture: the tonal scale (1st..99th percentile of the shown luma) widens by at least 5 % (the Light curves reach about 9 % on the high-key one without clipping) without new clipping, one "Auto Tone" row, a second press changes nothing ` + JSON.stringify({ w0, w1, ...r }))
    } catch (e) { PL.step(false, `ADJ Auto on a ${kind} picture: ` + String(e && e.message).split('\n')[0]) }
  }
  console.log('ADJ AUTO MEASURE ' + JSON.stringify({ disc: disc && { light: disc.l1, before: disc.b0, after: disc.b1 }, dark: res.dark && { light: res.dark.l1, before: res.dark.b0, after: res.dark.b1 }, bright: res.bright && { light: res.bright.l1, before: res.bright.b0, after: res.bright.b1 } }))
  // ---- 4. White-balance presets (Color > WB): Daylight / Cloudy / Shade / Flash as relative Temp, Tint 0 ----
  const wbs = () => P.evaluate(s => {
    const r = document.querySelector(s + '[data-testid="fw-dev-wb"]'), sel = r && r.querySelector('select'), d = window.__fake.bridge.state.develop || {}
    const sb = sel && sel.getBoundingClientRect(), tr = document.querySelector(s + '[data-testid="fw-dev-color"] [data-control="temp"] input[type=range]')
    return { mode: r ? r.dataset.mode : null, sel: sel ? sel.value : null, opts: sel ? [...sel.options].map(o => o.textContent).join() : '', temp: (d.color || {}).temp, tint: (d.color || {}).tint, st: (d.white_balance || {}).mode,
      h: sb ? Math.round(sb.height) : 0, right: (pk => (pk && tr ? Math.round(pk.getBoundingClientRect().right) - Math.round(tr.getBoundingClientRect().right) : null))(r && r.querySelector('[data-testid="fw-dev-wb-pick"]')) }
  }, IM)
  // The grey of the shown picture (view_edit, its centre row): red minus blue.
  const cast = async () => { await settle(); const v = await agent('view_edit', { edge: 300 }); return P.evaluate(async ok => {
    const last = Object.values(window.__fake.bridge.views).slice(-1)[0]; if (!ok || !last) return null
    const img = new Image(); img.src = last.data_url; await img.decode(); const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0)
    const d = g.getImageData(0, Math.floor(img.height / 2), img.width, 1).data; let rb = 0, n = 0; for (let j = 0; j < d.length; j += 4) { rb += d[j] - d[j + 2]; n++ } return Math.round(rb / n * 10) / 10 }, Boolean(v && v.ok)) }
  try {
    await P.evaluate(s => { const e = document.querySelector(s + '[data-testid="fw-dev-wb"]'); if (e) e.scrollIntoView({ block: 'center' }) }, IM)
    const w0 = await wbs(), c0 = await cast(), h0 = await bh()
    await P.selectOption(q('[data-testid="fw-dev-wb"] select'), 'daylight', { timeout: 3000 }); await settle()
    const w1 = await wbs(), r1 = await lastRows(1), c1 = await cast(), h1 = await bh()
    await PL.shot('adj-1920-wb-daylight')
    await P.selectOption(q('[data-testid="fw-dev-wb"] select'), 'shade', { timeout: 3000 }); await settle()
    const w2 = await wbs(), r2 = await lastRows(1), c2 = await cast()
    PL.step(w0.opts === 'As Shot,Auto,Daylight,Cloudy,Shade,Flash' && w0.h >= 24 && w0.right === 0 && w1.mode === 'daylight' && w1.sel === 'daylight' && w1.temp === -44 && w1.tint === 0 && w1.st === 'daylight' && r1[0] === 'White Balance: Daylight*' && h1 === h0 + 1 &&
      w2.mode === 'shade' && w2.temp === 28 && w2.tint === 0 && r2[0] === 'White Balance: Shade*' && c0 !== null && c1 < c0 - 2 && c2 > c0 + 2,
      'ADJ WB presets: the WB list offers As Shot, Auto, Daylight, Cloudy, Shade, Flash (the picker beside it ends on the slider gutter); Daylight sets Temp -44 / Tint 0 (5300 K from the 6500 K render) and cools the picture, Shade +28 warms it, one "White Balance: <preset>" row each ' + JSON.stringify({ w0, w1, w2, r1, r2, cast: [c0, c1, c2] }))
    await undoTo(h0)
    const a1 = await agent('set_develop_white_balance', { mode: 'shade' }); await settle()
    const wa = await wbs(), ra = await lastRows(1)
    const a2 = await agent('set_develop_white_balance', { mode: 'cloudy' }); await settle()
    const wc = await wbs()
    const a3 = await agent('set_develop_white_balance', { mode: 'flash' }); await settle()
    const wf = await wbs()
    const a4 = await agent('set_develop_white_balance', { mode: 'flash' }); await settle()
    const wf2 = await wbs(), hf = await bh()
    await undoTo(h0)
    PL.step(a1 && a1.ok && a1.applied.temp === w2.temp && a1.applied.tint === 0 && wa.temp === w2.temp && wa.mode === 'shade' && wa.st === 'shade' && ra[0] === 'White Balance: Shade*' &&
      a2 && a2.ok && wc.temp === -9 && wc.st === 'cloudy' && a3 && a3.ok && wf.temp === -35 && wf.st === 'flash' && a4 && a4.ok && a4.applied.changed === false && wf2.temp === -35,
      'ADJ WB presets agent: set_develop_white_balance {mode: shade} sets what the list does (+28, one row, state mode shade); cloudy -9, flash -35; a second flash changes nothing ' + JSON.stringify({ a1: a1 && a1.applied, wa, a2: a2 && a2.applied, a3: a3 && a3.applied, a4: a4 && a4.applied }))
  } catch (e) { PL.step(false, 'ADJ WB presets: ' + String(e && e.message).split('\n')[0]) }
  // Later sections open the R3 picture again.
  if (b64) await P.evaluate(d => { window.__fake.editPicture = { mime_type: 'image/png', width: 600, height: 400, data_base64: d } }, b64)
}
