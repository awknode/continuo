'use strict'
// Film Suite page-live section CanvasB (lane canvas; run alone with --only CanvasB).
// Generate tab canvas and app: the hand by default and right-button pan (20), no rail on
// Generate (18), the Navigator as a corner minimap (4 / E11), the full view (17) and set_canvas.
const { mediaBin, mediaType } = require('../lib/media-filter.cjs') // w32-fix5 GEM-202: the funnel menu
module.exports = PL => async () => {
  if (process.env.CB_PROBE) { PL.frame = null; await PL.page.setViewportSize({ width: 1600, height: 900 }); await PL.install('full'); await PL.page.waitForTimeout(800); return require(process.env.CB_PROBE)(PL)() }
  const IM = '[data-slot="image"] '
  const q = s => IM + s
  const settle = () => PL.page.waitForTimeout(140)
  const agent = (action, payload = {}) => PL.page.evaluate(async ([action, payload]) => {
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
  const geo = () => PL.page.evaluate(s => { const p = document.querySelector(s + '[data-testid="image-result"]').getBoundingClientRect(), st = document.querySelector(s + '[data-testid="fim-stage"]'), c = st.getBoundingClientRect(), ro = document.querySelector(s + '[data-testid="fw-zoom-readout"]')
    return { x: p.left, y: p.top, w: p.width, h: p.height, s: p.width / 600, cx: c.left + st.clientLeft, cy: c.top + st.clientTop, cw: st.clientWidth, ch: st.clientHeight, text: ro ? ro.textContent : null, mode: ro ? ro.dataset.mode : null, cursor: getComputedStyle(st).cursor } }, IM)
  const focusStage = () => PL.page.locator(q('[data-testid="fim-stage"]')).focus()
  const key = async k => { await focusStage(); await PL.page.keyboard.press(k); await settle() }
  const preset = async z => { await PL.page.click(q('[data-testid="fw-zoom-readout"]')); await PL.page.click(q(`[data-testid="fw-zoom-preset"][data-zoom="${z}"]`)); await PL.page.mouse.move(2, 2); await settle() }
  const dragBy = async (g, dx, dy, button = 'left') => { const x = g.cx + g.cw * 0.6, y = g.cy + g.ch * 0.55; await PL.page.mouse.move(x, y); await PL.page.mouse.down({ button }); await PL.page.mouse.move(x + dx, y + dy, { steps: 5 }); await PL.page.mouse.up({ button }); await settle(); return geo() }
  const shown = sel => PL.page.evaluate(s => { const e = document.querySelector(s); return Boolean(e && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden') }, sel)

  for (const [vw, vh] of [[1920, 1080], [1280, 800]]) {
    const at = 'CanvasB ' + vw
    PL.frame = null; await PL.page.setViewportSize({ width: vw, height: vh })
    await PL.page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
    await PL.install('full')
    await PL.page.waitForSelector(q('[data-testid="fim-model"][data-source="catalog"]'), { timeout: 8000 }).catch(() => {})
    await PL.page.evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.fillStyle = '#4d5b6a'; g.fillRect(0, 0, 600, 400)
      for (let i = 0; i < 12; i++) { g.fillStyle = `hsl(${i * 30} 60% 55%)`; g.beginPath(); g.arc(50 + (i % 6) * 100, 110 + Math.floor(i / 6) * 180, 38, 0, Math.PI * 2); g.fill() }
      g.strokeStyle = '#fff'; g.lineWidth = 2; for (let x = 0; x <= 600; x += 50) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 400); g.stroke() } for (let y = 0; y <= 400; y += 50) { g.beginPath(); g.moveTo(0, y); g.lineTo(600, y); g.stroke() }
      window.__fake.editPicture = { mime_type: 'image/png', width: 600, height: 400, data_base64: c.toDataURL('image/png').split(',')[1] } })
    await PL.page.fill(q('textarea[aria-label="Prompt"]'), 'a grid of coloured discs')
    await PL.page.click(q('[data-testid="fim-generate"]'))
    await PL.page.waitForFunction(s => { const i = document.querySelector(s + '[data-testid="image-result"] img'); return i && i.naturalWidth === 600 }, IM, { timeout: 15000 }).catch(() => {})
    await PL.page.waitForTimeout(250)

    // 18: Generate has no tool rail; the canvas starts at the panel edge. Edit keeps it.
    const railGen = await PL.page.evaluate(s => { const r = document.querySelector(s + '[data-testid="fw-rail"]'), st = document.querySelector(s + '[data-testid="fim-stage"]').getBoundingClientRect(), fim = document.querySelector(s + '[data-testid="fim"]').getBoundingClientRect() // w4-image (G1): no dock; the canvas starts at the module's left edge (the Media column beside it)
      return { rail: Boolean(r && r.getClientRects().length && r.getBoundingClientRect().width > 0), gap: Math.round(st.left - fim.left) } }, IM)

    // 20: the hand is the Generate tool: grab cursor, a left drag pans, a right drag pans and opens no menu.
    await preset('400')
    await PL.page.evaluate(() => { window.__cmenu = []; window.addEventListener('contextmenu', e => setTimeout(() => window.__cmenu.push(e.defaultPrevented)), true) })
    const p0 = await geo(); const p1 = await dragBy(p0, 40, 25); const p2 = await dragBy(p1, -30, -20, 'right')
    const cm = await PL.page.evaluate(() => window.__cmenu.slice())
    const panGen = { cursor: p0.cursor, left: [Math.round(p1.x - p0.x), Math.round(p1.y - p0.y)], right: [Math.round(p2.x - p1.x), Math.round(p2.y - p1.y)], menu: cm }
    PL.step(!railGen.rail && railGen.gap === 0 && panGen.cursor === 'grab' && panGen.left.join() === '40,25' && panGen.right.join() === '-30,-20' && cm.length === 1 && cm[0] === true,
      at + ': Generate has no tool rail (canvas at the panel edge, gap ' + railGen.gap + ' px); the hand is the tool: grab cursor, a left drag pans (40, 25), a right drag pans (-30, -20) without a menu ' + JSON.stringify({ railGen, panGen }))

    // 4 / E11: the Navigator is a minimap in the canvas corner while the picture overflows; no dock tab.
    const mini = await PL.page.evaluate(s => { const t = document.querySelector(s + '[data-testid="fw-nav-thumb"]'), f = document.querySelector(s + '[data-testid="fw-nav-view"]'), st = document.querySelector(s + '[data-testid="fim-stage"]'); if (!t || !f) return null
      const a = t.getBoundingClientRect(), c = st.getBoundingClientRect(), b = f.getBoundingClientRect(); return { inStage: st.contains(t), right: Math.round(c.right - st.clientLeft - a.right), bottom: Math.round(c.bottom - st.clientTop - a.bottom), w: Math.round(a.width), h: Math.round(a.height), fx: b.left - a.left, fy: b.top - a.top, fw: b.width, fh: b.height } }, IM)
    const g4 = await geo(); const k = mini ? mini.w / 600 : 0
    const frameErr = mini ? Math.round(Math.max(Math.abs(mini.fx - Math.max(0, (g4.cx - g4.x) / g4.s) * k), Math.abs(mini.fy - Math.max(0, (g4.cy - g4.y) / g4.s) * k), Math.abs(mini.fw - Math.min(g4.cw / g4.s, 600) * k), Math.abs(mini.fh - Math.min(g4.ch / g4.s, 400) * k)) * 100) / 100 : 99
    const tabNav = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fim-insp-tabs"] [role=tab]')].map(t => t.textContent).join(), IM) // w4-image: the inspector's tabs
    if (vw === 1920) await PL.shot('canvasb-1920-minimap')
    else await PL.shot('canvasb-1280-minimap')
    await key('Shift+Digit1'); const miniFit = await shown(q('[data-testid="fw-nav-thumb"]'))
    PL.step(mini && mini.inStage && mini.right === 12 && mini.bottom === 12 && mini.w <= 200 && mini.h <= 150 && frameErr <= 1.5 && !/Navigator/.test(tabNav) && !miniFit,
      at + ': the Navigator is a minimap 12 px from the canvas corner (' + (mini ? mini.w + ' × ' + mini.h : 'none') + '), its frame is the visible part (±' + frameErr + ' px), hidden at Fit; the dock has no Navigator tab ' + JSON.stringify({ tabNav, miniFit }))

    // 17: Full view: the picture alone on the plugin page, zoomable; Esc and Shift+F leave it.
    const before = await PL.page.evaluate(s => { const r = document.querySelector(s + '[data-testid="fim-stage"]').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] }, IM)
    await PL.page.click(q('[data-testid="fim-open-large"]'))
    await PL.page.waitForSelector(q('.fw.is-viewer'), { timeout: 3000 }).catch(() => {})
    await settle()
    const vwr = await PL.page.evaluate(s => { const q = x => document.querySelector(x); const vis = e => Boolean(e && e.getClientRects().length && e.getBoundingClientRect().width > 0)
      const st = q(s + '[data-testid="fim-stage"]').getBoundingClientRect(), page = q('[data-testid="film-suite-page"]').getBoundingClientRect()
      return { on: Boolean(q(s + '.fw.is-viewer')), lb: Boolean(q('.fsp-lb, [data-testid="media-lightbox"]')), fill: Math.max(Math.abs(st.left - page.left), Math.abs(st.top - page.top), Math.abs(st.right - page.right), Math.abs(st.bottom - page.bottom)),
        hidden: ['.fsp-head', '[data-testid="media-column"]', '[data-testid="media-col-show"]', s + '[data-testid="fim-controls"]', s + '[data-testid="fw-dock"]', s + '[data-testid="fw-bar"]', s + '[data-testid="fim-caption"]', s + '[data-testid="fw-rail"]'].filter(x => vis(q(x))),
        focus: document.activeElement && document.activeElement.dataset.testid, close: vis(q(s + '[data-testid="fw-viewer-close"]')), pic: vis(q(s + '[data-testid="image-result"] img')) } }, IM)
    await PL.shot(vw === 1920 ? 'canvasb-1920-fullview' : 'canvasb-1280-fullview')
    const z0 = await geo(); await PL.page.mouse.move(z0.cx + z0.cw * 0.4, z0.cy + z0.ch * 0.4); await PL.page.keyboard.down('Alt'); await PL.page.mouse.wheel(0, -100); await settle(); await PL.page.keyboard.up('Alt'); const z1 = await geo()
    await PL.shot(vw === 1920 ? 'canvasb-1920-fullview-zoom' : 'canvasb-1280-fullview-zoom')
    await PL.page.keyboard.press('Escape'); await settle()
    const after = await PL.page.evaluate(s => { const r = document.querySelector(s + '[data-testid="fim-stage"]').getBoundingClientRect(); return { on: Boolean(document.querySelector(s + '.fw.is-viewer')), box: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)], focus: document.activeElement && document.activeElement.dataset.testid, head: Boolean(document.querySelector('.fsp-head').getClientRects().length) } }, IM)
    await key('Shift+F'); const sf1 = await shown(q('.fw.is-viewer')); await key('Shift+F'); const sf2 = await shown(q('.fw.is-viewer'))
    PL.step(vwr.on && !vwr.lb && vwr.fill <= 1 && vwr.hidden.length === 0 && vwr.close && vwr.pic && vwr.focus === 'fim-stage' && z1.s > z0.s * 1.2 && !after.on && after.head && after.box.join() === before.join() && after.focus === 'fim-open-large' && sf1 && !sf2,
      at + ': Full view fills the plugin page with the picture alone (±' + vwr.fill + ' px; header, Recent, panels, bar and caption hidden), Alt+wheel zooms (' + z0.text + ' → ' + z1.text + '), Esc returns to the same layout and focus, Shift+F toggles ' + JSON.stringify({ vwr, after, sf: [sf1, sf2] }))

    // Agent: set_canvas zooms and centres like the controls; state.canvas reports what the canvas shows.
    const ack1 = await agent('set_canvas', { zoom: 4, center: [0.25, 0.3] }); await settle()
    const ga = await geo()
    const cen = [Math.round(((ga.cx + ga.cw / 2 - ga.x) / ga.s) * 100) / 100, Math.round(((ga.cy + ga.ch / 2 - ga.y) / ga.s) * 100) / 100]
    const vis = [Math.max(0, (ga.cx - ga.x) / ga.s) / 600, Math.max(0, (ga.cy - ga.y) / ga.s) / 400, Math.min(600, (ga.cx + ga.cw - ga.x) / ga.s) / 600, Math.min(400, (ga.cy + ga.ch - ga.y) / ga.s) / 400]
    await PL.page.waitForFunction(() => { const c = window.__fake.bridge.state && window.__fake.bridge.state.canvas; return c && c.zoom === 4 && c.mode === 'scale' }, null, { timeout: 4000 }).catch(() => {})
    const st1 = await PL.page.evaluate(() => window.__fake.bridge.state.canvas || null)
    const visErr = st1 ? Math.max(...st1.visible.map((v, i) => Math.abs(v - vis[i]))) : 1
    const ack2 = await agent('set_canvas', { viewer: true }); await settle(); const av = await shown(q('.fw.is-viewer'))
    await PL.page.waitForFunction(() => { const c = window.__fake.bridge.state && window.__fake.bridge.state.canvas; return c && c.viewer === true }, null, { timeout: 4000 }).catch(() => {})
    const stv = await PL.page.evaluate(() => (window.__fake.bridge.state.canvas || {}).viewer)
    const ack3 = await agent('set_canvas', { viewer: false }); await settle(); const av2 = await shown(q('.fw.is-viewer'))
    const ack4 = await agent('set_canvas', { zoom: 'fit', center: [0.5, 0.5] })
    const ack5 = await agent('set_canvas', { zoom: 'fit' }); await settle(); const gf = await geo()
    PL.step(ack1 && ack1.ok && ga.text === '400%' && Math.abs(cen[0] - 150) <= 1 && Math.abs(cen[1] - 120) <= 1 && st1 && visErr <= 0.002 && ack2 && ack2.ok && av && stv === true && ack3 && ack3.ok && !av2 && ack4 && ack4.ok === false && ack5 && ack5.ok && gf.mode === 'fit',
      at + ': agent set_canvas zooms to 400 % centred on (150, 120) px (' + cen.join(', ') + '), state.canvas.visible matches the canvas (±' + Math.round(visErr * 10000) / 10000 + '), viewer on/off, Fit with a centre is refused ' + JSON.stringify({ ack1, st1, ack4: ack4 && ack4.message }))

    // 20 in Edit: the right button pans; a right click without a drag still opens the Edit menu.
    await PL.page.click(q('[data-ws="edit"]')); await PL.page.click(q('[data-testid="fw-emode-masks"]')).catch(() => {}); await PL.page.waitForTimeout(250)
    await PL.page.waitForSelector(q('[data-testid="fw-edit-img"]'), { timeout: 4000 }).catch(() => {})
    const railEdit = await shown(q('[data-testid="fw-rail"]'))
    await PL.page.click(q('.fw-tool[data-tool="rect"]')).catch(() => {})
    await preset('400')
    const e0 = await geo(); const e1 = await dragBy(e0, -20, -10, 'right')
    const menuAfterPan = await shown(q('[data-testid="fw-menu"]'))
    const mx = e1.cx + e1.cw * 0.5, my = e1.cy + e1.ch * 0.5
    await PL.page.mouse.click(mx, my, { button: 'right' }); await settle()
    const menuClick = await shown(q('[data-testid="fw-menu"]'))
    await PL.page.keyboard.press('Escape'); await settle()
    PL.step(railEdit && Math.round(e1.x - e0.x) === -20 && Math.round(e1.y - e0.y) === -10 && !menuAfterPan && menuClick,
      at + ': Edit keeps the rail; a right drag pans (' + Math.round(e1.x - e0.x) + ', ' + Math.round(e1.y - e0.y) + ') without the menu; a right click opens the Edit menu ' + JSON.stringify({ railEdit, menuAfterPan, menuClick }))
    if (vw === 1920) await PL.shot('canvasb-1920-edit-rail')
    await PL.page.click(q('[data-ws="generate"]')).catch(() => {}); await settle()
  }
  // ---- Item 14: the Controls toggle and the options bar at every width ----
  {
    PL.frame = null; await PL.page.setViewportSize({ width: 1600, height: 900 })
    await PL.page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
    await PL.install('full')
    await PL.page.fill(q('textarea[aria-label="Prompt"]'), 'a quiet harbour'); await PL.page.click(q('[data-testid="fim-generate"]'))
    await PL.page.waitForFunction(s => { const i = document.querySelector(s + '[data-testid="image-result"] img'); return i && i.naturalWidth > 0 }, IM, { timeout: 15000 }).catch(() => {})
    const rows = []
    for (const w of [1920, 1600, 1400, 1280, 1100, 1000, 960, 920, 900]) {
      await PL.page.setViewportSize({ width: w, height: 900 }); await PL.page.waitForTimeout(220)
      rows.push(await PL.page.evaluate(([s, w]) => { const t = document.querySelector(s + '.fw-ctl-toggle'), bar = document.querySelector(s + '[data-testid="fw-bar"]'), b = bar.getBoundingClientRect()
        const r = t.getBoundingClientRect(), cs = getComputedStyle(t), ctl = parseFloat(getComputedStyle(bar).getPropertyValue('--fw-ctl-h')) || 28
        const out = [...bar.children].filter(e => e.getClientRects().length && e.getBoundingClientRect().width > 0 && !e.matches('.fim-sr')).filter(e => { const k = e.getBoundingClientRect(); return k.left < b.left - 0.5 || k.right > b.right + 0.5 }).map(e => e.className.split(' ').pop())
        return { w, tw: Math.round(r.width * 10) / 10, th: Math.round(r.height), ctl, border: cs.borderLeftWidth + '/' + cs.borderRightWidth, over: bar.scrollWidth - bar.clientWidth, out, readout: Boolean(document.querySelector(s + '[data-testid="fw-zoom-readout"]').getClientRects().length) } }, [IM, w]))
      if (w === 1100) await PL.shot('canvasb-1100-bar')
      if (w === 920) await PL.shot('canvasb-920-bar')
    }
    const bad = rows.filter(r => r.tw !== r.ctl || r.th !== r.ctl || r.border !== '1px/1px' || r.over > 0 || r.out.length || !r.readout)
    PL.step(rows.length === 9 && bad.length === 0, 'CanvasB bar 1920 → 900: the Controls toggle keeps its full ' + rows[0].ctl + ' × ' + rows[0].ctl + ' px box and border at every width, nothing in the bar is clipped and the zoom readout stays ' + JSON.stringify(bad.length ? bad : rows.map(r => [r.w, r.tw, r.over])))
  }
  // ---- Item 21: dock panels: one line with the options bar; Kept names under the pictures ----
  for (const [vw, vh] of [[1920, 1080], [1280, 800]]) {
    PL.frame = null; await PL.page.setViewportSize({ width: vw, height: vh })
    await PL.page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
    await PL.install('full')
    await PL.page.waitForSelector(q('[data-testid="fim-model"][data-source="catalog"]'), { timeout: 8000 }).catch(() => {})
    // w4-image (E19/G1): the kept picture opens from the Media column; the inspector's tab row (no dock) lines up with the options bar.
    const KEPT1 = '[data-testid="media-col-item"][data-kept="true"] button'
    await PL.page.waitForSelector(KEPT1, { timeout: 6000 }).catch(() => {})
    await PL.page.click(KEPT1).catch(() => {}); await PL.page.waitForSelector(q('[data-testid="image-result"] img'), { timeout: 6000 }).catch(() => {})
    await PL.page.waitForTimeout(300)
    const dk = await PL.page.evaluate(s => { const x = e => document.querySelector(s + e); const tabs = x('[data-testid="fim-insp-tabs"]'), bar = x('[data-testid="fw-bar"]')
      const cur = [...document.querySelectorAll('[data-testid="media-col-item"][aria-current="true"]')].map(e => ({ kept: e.dataset.kept, ring: getComputedStyle(e.querySelector('.fmc-tile') || e).boxShadow + ' ' + getComputedStyle(e.querySelector('.fmc-tile') || e).outlineStyle }))
      return { tabsBottom: Math.round(tabs.getBoundingClientRect().bottom), barBottom: Math.round(bar.getBoundingClientRect().bottom), tabsH: Math.round(tabs.getBoundingClientRect().height), barH: Math.round(bar.getBoundingClientRect().height), tabs: [...tabs.querySelectorAll('[role=tab]')].map(t => t.textContent), dock: Boolean(x('[data-testid="fw-dock"]')), cur } }, IM)
    await PL.shot(vw === 1920 ? 'canvasb-1920-inspector-tabs' : 'canvasb-1280-inspector-tabs')
    PL.step(dk.tabsBottom === dk.barBottom && dk.tabsH === dk.barH && JSON.stringify(dk.tabs) === '["Settings","History"]' && !dk.dock && dk.cur.length === 1 && dk.cur[0].kept === 'true',
      'CanvasB inspector ' + vw + ' (item 21, w4-image G1): the inspector tab row and the options bar end on one line (' + dk.tabsBottom + ' / ' + dk.barBottom + ' px, both ' + dk.barH + ' px tall); no dock, no Navigator tab; the opened kept picture is the current one in the Media column ' + JSON.stringify(dk))
  }
  // ---- Item 15: the steps graph reaches the final picture at its right end ----
  {
    PL.frame = null; await PL.page.setViewportSize({ width: 1600, height: 1000 })
    await PL.page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = 'kj'
    await PL.install('full')
    await PL.page.waitForSelector(q('[data-testid="fim-model"][data-source="catalog"]'), { timeout: 8000 }).catch(() => {})
    await PL.page.fill(q('textarea[aria-label="Prompt"]'), 'a lighthouse in fog'); await PL.page.click(q('[data-testid="fim-generate"]'))
    await PL.page.waitForSelector(q('[data-testid="fw-steps"][data-state="ok"]'), { timeout: 20000 }).catch(() => {})
    await PL.page.click(q('[data-testid="fw-dock-tab-history"]')).catch(() => {}) // w4-image: the steps graph is in the History tab (Info)
    await PL.page.waitForTimeout(300)
    const SV = q('[data-testid="fw-steps"] [data-testid="fw-scrub"] svg[role="img"]')
    const gb = await PL.page.locator(SV).first().boundingBox()
    const read = () => PL.page.evaluate(s => { const x = e => document.querySelector(s + e); const ov = x('[data-testid="fw-step-overlay"]'), at = x('[data-testid="fw-steps"] [data-testid="fw-g-at"]')
      return { step: ov ? Number(ov.dataset.step) : 'final', readout: (x('[data-testid="fw-steps"] [data-testid="fw-g-readout"]') || {}).textContent, at: at ? Number(at.getAttribute('x1')) : null, scrub: x('[data-testid="fw-scrub"]').dataset.step, sigEnd: (() => { const d = (x('[data-testid="fw-steps"] [data-testid="fw-g-sigma"]') || { getAttribute: () => '' }).getAttribute('d'); const m = /([\d.]+),[\d.]+$/.exec(d || ''); return m ? Number(m[1]) : null })() } }, IM)
    const idle = await read()
    const xs = { last: 3 + (7 / 8) * 214, end: 217 }
    await PL.page.mouse.move(gb.x + gb.width * (xs.last / 220), gb.y + gb.height / 2); await PL.page.waitForTimeout(250); const hLast = await read()
    await PL.page.mouse.move(gb.x + gb.width * (xs.end / 220), gb.y + gb.height / 2); await PL.page.waitForTimeout(250); const hEnd = await read()
    await PL.page.mouse.move(gb.x + gb.width * 0.999, gb.y + gb.height / 2); await PL.page.waitForTimeout(250); const hEdge = await read()
    await PL.shot('canvasb-1600-steps-final')
    await PL.page.mouse.move(gb.x + gb.width * (xs.last / 220), gb.y + gb.height / 2); await PL.page.waitForTimeout(250); const back = await read()
    await PL.page.mouse.move(1, 1); await PL.page.waitForTimeout(200)
    PL.step(idle.step === 'final' && idle.readout === 'Final' && idle.at === 217 && idle.sigEnd === 217 && hLast.step === 8 && /^Step 8 · σ/.test(hLast.readout) && hEnd.step === 'final' && hEnd.readout === 'Final' && hEnd.at === 217 && hEnd.scrub === '' && hEdge.step === 'final' && back.step === 8,
      'CanvasB steps (item 15): the last step (8) is shown where it is drawn; the right end of the sigma line is the final picture: marker at x 217 = the end of the sigma line, readout "Final" ' + JSON.stringify({ idle, hLast, hEnd, hEdge }))
    PL.liveMode = null
  }
  // ---- Recent (items 11, 12, 13) ----
  for (const [vw, vh] of [[1600, 1000], [1280, 800]]) {
    const at = 'CanvasB Recent ' + vw
    PL.frame = null; await PL.page.setViewportSize({ width: vw, height: vh })
    await PL.page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
    await PL.install('full')
    // 30 more pictures so the row overflows: portraits (2:3), landscapes (16:9) and squares.
    await PL.page.evaluate(() => { const now = Date.now() / 1000; const dims = [[832, 1248], [1344, 768], [1024, 1024]]
      window.__fake.feedExtra = Array.from({ length: 30 }, (_, i) => ({ kind: 'image', module: 'image', item_id: 'imgjob_' + (0xa000 + i).toString(16).padStart(32, '0'), label: 'Study ' + (i + 1), prompt: 'Study ' + (i + 1), render_spec: null, width: dims[i % 3][0], height: dims[i % 3][1], target_id: 'krea2-turbo-t2i-create', finished_at: now - 300 - i, kept: false, kept_name: null, kept_at: null }))
      window.__fake.mediaFeedBump = Date.now() })
    // A finished picture re-reads the feed (the same path as every Generate).
    await PL.page.waitForSelector(q('[data-testid="fim-model"][data-source="catalog"]'), { timeout: 8000 }).catch(() => {})
    await PL.page.fill(q('textarea[aria-label="Prompt"]'), 'a quiet harbour'); await PL.page.click(q('[data-testid="fim-generate"]'))
    await PL.page.waitForFunction(s => { const i = document.querySelector(s + '[data-testid="image-result"] img'); return i && i.naturalWidth > 0 }, IM, { timeout: 15000 }).catch(() => {})
    // w2-shell: Recent became the Media column (board E3-spalte). Same feed, same marks; the row
    // became a 2-column grid of equal frames, so 11 (sideways wheel) and 13 (aspect at one row height)
    // turn into the column's own shape: a wheel scrolls the grid down and never the page; equal frames, square corners.
    await PL.page.waitForFunction(() => document.querySelectorAll('[data-testid="media-col-item"]').length >= 24, null, { timeout: 15000 }).catch(() => {})
    await PL.page.waitForSelector('[data-testid="media-col-item"] img', { timeout: 6000 }).catch(() => {})
    await PL.page.waitForTimeout(300)
    const ROW = '[data-testid="media-col-grid"]'
    const shape = await PL.page.evaluate(() => { const li = [...document.querySelectorAll('[data-testid="media-col-item"]')]; const by = id => li.find(e => e.dataset.jobId === id)
      const fr = e => e && e.querySelector('[data-testid="media-col-frame"]'); const r = e => { const b = fr(e).getBoundingClientRect(); return [Math.round(b.width * 10) / 10, Math.round(b.height * 10) / 10] }
      const port = by('imgjob_' + (0xa000).toString(16).padStart(32, '0')), land = by('imgjob_' + (0xa001).toString(16).padStart(32, '0')), sq = by('imgjob_' + (0xa002).toString(16).padStart(32, '0'))
      const heights = new Set(li.filter(e => e.getClientRects().length).map(e => Math.round(fr(e).getBoundingClientRect().height)))
      return { port: port && r(port), land: land && r(land), sq: sq && r(sq), heights: [...heights], radius: getComputedStyle(fr(li[0])).borderTopLeftRadius, imgRadius: getComputedStyle(li[0].querySelector('img') || li[0]).borderTopLeftRadius, fit: getComputedStyle(li[0].querySelector('img') || li[0]).objectFit } })
    PL.step(shape.heights.length === 1 && JSON.stringify(shape.port) === JSON.stringify(shape.land) && JSON.stringify(shape.land) === JSON.stringify(shape.sq) && shape.radius === '0px' && shape.imgRadius === '0px' && shape.fit === 'cover',
      at + ': Media column frames are one size whatever the picture aspect (' + shape.heights.join() + ' px high, cover), square corners ' + JSON.stringify(shape))
    const rowBox = await PL.page.locator(ROW).boundingBox()
    const sc = () => PL.page.evaluate(s => { const r = document.querySelector(s); return { left: Math.round(r.scrollTop), max: r.scrollHeight - r.clientHeight, page: document.scrollingElement.scrollTop } }, ROW)
    await PL.page.mouse.move(rowBox.x + rowBox.width / 2, rowBox.y + rowBox.height / 2)
    const w0 = await sc(); await PL.page.mouse.wheel(0, 120); await PL.page.waitForTimeout(250); const w1 = await sc()
    await PL.page.mouse.wheel(0, -120); await PL.page.waitForTimeout(250); const w2 = await sc()
    PL.step(w0.max > 200 && w0.left === 0 && w1.left > 0 && w2.left === 0 && w1.page === 0,
      at + ': the mouse wheel over the Media column scrolls its grid (0 → ' + w1.left + ' → ' + w2.left + ' px of ' + w0.max + '); the page stays still')
    // 12: the picture on the Image canvas is marked in Recent and scrolled into view.
    const FAR = '[data-testid="media-col-item"][data-job-id="imgjob_' + (0xa000 + 12).toString(16).padStart(32, '0') + '"]'
    await PL.page.evaluate(s => { document.querySelector(s).scrollTop = 0 }, ROW)
    const r0 = await sc()
    const ack = await PL.page.evaluate(async id => { const B = window.__fake.bridge; const aid = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join(''); const now = Date.now() / 1000
      B.pending.push({ schema: 'studio.image-ui-action/1', action_id: aid, window_id: B.window, action: 'open_result', payload: { job_id: id }, expected_revision: B.revision, context_key: B.state.context_key, created_at: now, expires_at: now + 30 })
      for (let i = 0; i < 200; i += 1) { if (B.acks[aid]) return B.acks[aid]; await new Promise(r => setTimeout(r, 50)) } return null }, 'imgjob_' + (0xa000 + 12).toString(16).padStart(32, '0'))
    await PL.page.waitForFunction(s => { const e = document.querySelector(s); return e && e.getAttribute('aria-current') === 'true' }, FAR, { timeout: 6000 }).catch(() => {})
    await PL.page.waitForTimeout(200)
    const cur = await PL.page.evaluate(([s, row]) => { const e = document.querySelector(s), r = document.querySelector(row), a = e.getBoundingClientRect(), b = r.getBoundingClientRect(); const marked = [...document.querySelectorAll('[data-testid="media-col-item"][aria-current="true"]')].length, clear = Math.round(Math.min(a.top - b.top, b.bottom - a.bottom))
      const ring = getComputedStyle(e.querySelector('[data-testid="media-col-frame"]'), '::after').boxShadow; return { cur: e.getAttribute('aria-current'), marked, inView: a.top >= b.top - 0.5 && a.bottom <= b.bottom + 0.5, clear, ring, left: Math.round(r.scrollTop) } }, [FAR, ROW])
    const curPx = await PL.page.evaluate(s => { const e = document.querySelector(s).getBoundingClientRect(); return [Math.round(e.left + 1), Math.round(e.top + e.height / 2)] }, FAR)
    await PL.shot(vw === 1600 ? 'canvasb-1600-recent' : 'canvasb-1280-recent')
    PL.step(ack && ack.ok && ack.applied && ack.applied.source === 'recent' && cur.cur === 'true' && cur.marked === 1 && cur.inView && cur.clear >= 0 && cur.left > r0.left && /2px/.test(cur.ring),
      at + ': agent open_result opens a picture of the Media column; the column marks it (aria-current, 2 px ring) and scrolls it into view (' + r0.left + ' → ' + cur.left + ' px; was: clear of Recent\'s 48 px edge fade, the column has none) ' + JSON.stringify({ ack: ack && ack.applied, cur, curPx }))
    // 13: Left / Right on Recent move to the neighbour and open it in Image.
    await PL.page.focus(FAR + ' button', { timeout: 2000 }).catch(() => {}); await PL.page.keyboard.press('ArrowRight')
    const NEXT = '[data-testid="media-col-item"][data-job-id="imgjob_' + (0xa000 + 13).toString(16).padStart(32, '0') + '"]'
    await PL.page.waitForFunction(s => { const e = document.querySelector(s); return e && e.getAttribute('aria-current') === 'true' }, NEXT, { timeout: 6000 }).catch(() => {})
    const kb = await PL.page.evaluate(s => ({ cur: document.querySelector(s) ? document.querySelector(s).getAttribute('aria-current') : null, focus: document.activeElement && document.activeElement.closest('[data-testid="media-col-item"]') ? document.activeElement.closest('[data-testid="media-col-item"]').dataset.jobId.slice(-4) : null, prompt: (document.querySelector('[data-slot="image"] [data-testid="fw-info-prompt"]') || {}).textContent }), NEXT)
    // All / Starred filter.
    // w2-shell: Recent's All / ★ Kept filter is the column's bin (All media / Kept); the kept mark is the flag.
    // Changed by w32-fix5 GEM-202: the bin is the funnel menu's Show entry; its count is the column's data-bin-counts.
    const FB = '[data-testid="media-column"]'
    await mediaBin(PL.page, 'kept').catch(() => {}); await PL.page.waitForTimeout(150)
    const starredOnly = await PL.page.evaluate(() => [...document.querySelectorAll('[data-testid="media-col-item"]')].map(e => e.dataset.kept))
    const fbtn = await PL.page.evaluate(s => { const e = document.querySelector(s); if (!e) return [0, null, '', false]; const f = e.querySelector('[data-testid="media-col-filter"]'); const b = f.getBoundingClientRect(); const n = ((e.dataset.binCounts || '').split(',').find(x => x.startsWith('kept:')) || ':').split(':')[1]; return [Math.round(b.height), e.dataset.bin === 'kept' ? 'true' : 'false', `Kept ${n}`, [...document.querySelectorAll('[data-testid="media-col-item"]')].every(t => t.querySelector('[data-testid="media-col-kept"]'))] }, FB)
    await mediaBin(PL.page, 'all').catch(() => {}); await PL.page.waitForTimeout(150)
    const allBack = await PL.page.evaluate(() => document.querySelectorAll('[data-testid="media-col-item"]').length)
    // Item 19: one Close for an opened picture and for a take; the picture stays in Recent; agent start_fresh is the same Close.
    if (vw === 1600) {
      const capBtns = () => PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fim-caption"] button')].filter(b => b.getClientRects().length).map(b => b.textContent.trim() + (b.disabled ? ':off' : ':on')), IM)
      const opened = await capBtns()
      await PL.page.click(q('[data-testid="fim-clear"]'), { timeout: 2000 }).catch(() => {}); await PL.page.waitForTimeout(250)
      const after = await PL.page.evaluate(([s, n]) => ({ pic: Boolean(document.querySelector(s + '[data-testid="image-result"] img')), inRecent: Boolean(document.querySelector(n)), cur: document.querySelectorAll('[data-testid="media-col-item"][aria-current="true"]').length, prompt: document.querySelector(s + 'textarea[aria-label="Prompt"]').value }), [IM, NEXT])
      await PL.page.click(NEXT + ' button', { timeout: 2000 }).catch(() => {}); await PL.page.waitForSelector(q('[data-testid="image-result"] img'), { timeout: 5000 }).catch(() => {})
      const ackC = await agent('start_fresh'); await PL.page.waitForTimeout(250)
      const afterAgent = await PL.page.evaluate(s => Boolean(document.querySelector(s + '[data-testid="image-result"] img')), IM)
      await PL.shot('canvasb-1600-closed')
      PL.step(opened.filter(t => /^Close/.test(t)).length === 1 && opened.includes('Close:on') && !opened.some(t => /^Clear/.test(t)) && !after.pic && after.inRecent && after.cur === 0 && after.prompt === 'a quiet harbour' && ackC && ackC.ok && !afterAgent,
        at + ': one Close (no Clear) closes the opened picture; it stays in Recent, the prompt stays; agent start_fresh closes the same way (item 19) ' + JSON.stringify({ opened, after, ack: ackC && ackC.note }))
    }
    PL.step(kb.cur === 'true' && kb.focus === (0xa000 + 13).toString(16).slice(-4) && kb.prompt === 'Study 14' && starredOnly.length === 2 && starredOnly.every(k => k === 'true') && fbtn[0] >= 24 && fbtn[1] === 'true' && fbtn[2] === 'Kept 2' && fbtn[3] && allBack >= 24,
      at + ': Right arrow in the Media column opens the next picture in Image (' + kb.prompt + '); the Kept bin ("Kept 2", every tile flagged) shows only the 2 kept, All media brings back ' + allBack + ' ' + JSON.stringify({ kb, fbtn }))
  }
  PL.v2Mode = null
}
