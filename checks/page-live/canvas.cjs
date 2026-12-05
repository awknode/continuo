'use strict'
// Film Suite page-live section Canvas (run alone with --only Canvas).
// Moved verbatim out of film-suite-page-live.cjs; harness names resolve through PL.
module.exports = PL => async () => {
    const IM = '[data-slot="image"] '
    const q = s => IM + s
    const H = require('../music-bridge.cjs').loadRuntime(PL.FILE).hooks
    // 1. The anchor math as a pure helper: the picture point under the cursor stays put.
    const pure = (() => {
      if (typeof H.navZoomAt !== 'function' || typeof H.navClampPan !== 'function' || typeof H.navWheelPan !== 'function' || typeof H.navWheelFactor !== 'function') return { missing: true }
      let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
      const box = { w: 1300, h: 900 }; let worst = 0, centreWorst = 0, clampOk = true
      for (let i = 0; i < 300; i++) {
        const v = { scale: 0.05 + rnd() * 8, x: (rnd() - 0.5) * 1000, y: (rnd() - 0.5) * 1000 }
        const cur = { x: rnd() * box.w, y: rnd() * box.h }, s = 0.05 + rnd() * 16
        const p = [(cur.x - box.w / 2 - v.x) / v.scale, (cur.y - box.h / 2 - v.y) / v.scale]
        const n = H.navZoomAt(v, s, cur, box)
        worst = Math.max(worst, Math.hypot(box.w / 2 + n.x + p[0] * n.scale - cur.x, box.h / 2 + n.y + p[1] * n.scale - cur.y))
        const c = H.navZoomAt(v, s, null, box), pc = [-v.x / v.scale, -v.y / v.scale]
        centreWorst = Math.max(centreWorst, Math.hypot(c.x + pc[0] * c.scale, c.y + pc[1] * c.scale))
        const k = H.navClampPan({ scale: v.scale, x: (rnd() - 0.5) * 20000, y: (rnd() - 0.5) * 20000 }, box, 600, 400)
        const L = box.w / 2 + k.x - 300 * v.scale, T = box.h / 2 + k.y - 200 * v.scale
        const onX = Math.min(L + 600 * v.scale, box.w) - Math.max(L, 0), onY = Math.min(T + 400 * v.scale, box.h) - Math.max(T, 0)
        if (onX < Math.min(48, 600 * v.scale) - 1e-6 || onY < Math.min(48, 400 * v.scale) - 1e-6) clampOk = false
      }
      const lim = [H.navZoomAt({ scale: 1, x: 0, y: 0 }, 1e-4, null, box).scale, H.navZoomAt({ scale: 1, x: 0, y: 0 }, 1e4, null, box).scale]
      const f = [H.navWheelFactor(-100), H.navWheelFactor(100), H.navWheelFactor(-4)]
      const big = { scale: 4, x: 0, y: 0 }, fit = { scale: 1, x: 0, y: 0 }
      const pans = [H.navWheelPan(big, 0, 100, false, box, 600, 400), H.navWheelPan(big, 0, 100, true, box, 600, 400), H.navWheelPan(fit, 0, 100, false, box, 600, 400)]
      return { worst, centreWorst, clampOk, lim, f, pans: pans.map(p => [p.x, p.y]) }
    })()
    PL.step(!pure.missing && pure.worst < 1e-6 && pure.centreWorst < 1e-6 && pure.clampOk && pure.lim[0] === 0.05 && pure.lim[1] === 32 && pure.f[0] > 1.2 && pure.f[0] < 1.3 && Math.abs(pure.f[0] * pure.f[1] - 1) < 1e-9 && pure.f[2] > 1 && pure.f[2] < 1.05 && JSON.stringify(pure.pans) === '[[0,-100],[-100,0],[0,0]]',
      'Canvas pure: navZoomAt keeps the picture point under the cursor (300 random views, max error ' + pure.worst + ' px) and the centre without a cursor; pan keeps 48 px on the canvas; zoom 5–3200 %; a wheel notch is ×1.26, a pinch tick is small; plain wheel pans y, Shift+wheel x, nothing moves when the picture fits ' + JSON.stringify(pure))
    // 1b. The zoom keys (L8-01): the app owns Ctrl/⌘+0, + and − (window zoom) and Ctrl/⌘+1 (tab or profile
    // slot), so the canvas uses Shift+1 Fit, Shift+0 100 %, + / − zoom, Ctrl/⌘+Alt+0 100 %. Read from the
    // physical key, so US and German keys give the action the tooltip names (German Shift+0 types '=').
    const zk = typeof H.navZoomKey === 'function' ? (key, code, m = {}) => H.navZoomKey({ key, code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...m }) : null
    const zkRows = zk ? {
      us: [zk('!', 'Digit1', { shiftKey: true }), zk(')', 'Digit0', { shiftKey: true }), zk('=', 'Equal'), zk('+', 'Equal', { shiftKey: true }), zk('-', 'Minus'), zk('+', 'NumpadAdd'), zk('-', 'NumpadSubtract'), zk('0', 'Digit0', { ctrlKey: true, altKey: true })],
      de: [zk('!', 'Digit1', { shiftKey: true }), zk('=', 'Digit0', { shiftKey: true }), zk('+', 'BracketRight'), zk('-', 'Slash'), zk('}', 'Digit0', { ctrlKey: true, altKey: true })],
      none: [zk('0', 'Digit0', { ctrlKey: true }), zk('1', 'Digit1', { ctrlKey: true }), zk('=', 'Equal', { ctrlKey: true }), zk('-', 'Minus', { ctrlKey: true }), zk('0', 'Digit0', { metaKey: true }), zk('1', 'Digit1'), zk('0', 'Digit0'), zk('_', 'Minus', { shiftKey: true }), zk('f', 'KeyF'), zk('?', 'Minus', { shiftKey: true })]
    } : null
    PL.step(zkRows && zkRows.us.join() === 'fit,100,in,in,out,in,out,100' && zkRows.de.join() === 'fit,100,in,out,100' && zkRows.none.every(v => v === null),
      'Canvas keys (L8-01): Shift+1 fits, Shift+0 is 100 %, + / − zoom, Ctrl+Alt+0 is 100 % on US and German keys; Ctrl/⌘+0 / 1 / = / − (the app\'s window zoom and tab slot) and bare digits are not canvas keys ' + JSON.stringify(zkRows))
    // 2. Generate view at 1920.
    PL.frame = null; await PL.page.setViewportSize({ width: /* w2-shell: + the docked Media column (256 px), so the page keeps the width measured here */ 256 + 1920 - 280 /* w4-image: minus the retired 280 px dock (G1), so the canvas keeps its measured width */, height: 1080 - 131 + 60 /* and the retired filmstrip's 131 px: the stage stays 831 px tall; w4-image: + the takes strip under the picture (E19 Create, 59 px) */ })
    await PL.page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
    await PL.install('full')
    await PL.page.waitForSelector(q('[data-testid="fim-model"][data-source="catalog"]'), { timeout: 8000 }).catch(() => {})
    // A synthetic 600 x 400 picture with detail (no private pictures in checks).
    await PL.page.evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.fillStyle = '#4d5b6a'; g.fillRect(0, 0, 600, 400)
      for (let i = 0; i < 12; i++) { g.fillStyle = `hsl(${i * 30} 60% 55%)`; g.beginPath(); g.arc(50 + (i % 6) * 100, 110 + Math.floor(i / 6) * 180, 38, 0, Math.PI * 2); g.fill() }
      g.strokeStyle = '#fff'; g.lineWidth = 2; for (let x = 0; x <= 600; x += 50) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 400); g.stroke() } for (let y = 0; y <= 400; y += 50) { g.beginPath(); g.moveTo(0, y); g.lineTo(600, y); g.stroke() }
      window.__fake.editPicture = { mime_type: 'image/png', width: 600, height: 400, data_base64: c.toDataURL('image/png').split(',')[1] } })
    await PL.page.fill(q('textarea[aria-label="Prompt"]'), 'a grid of coloured discs')
    await PL.page.click(q('[data-testid="fim-generate"]'))
    await PL.page.waitForFunction(s => { const i = document.querySelector(s + '[data-testid="image-result"] img'); return i && i.naturalWidth === 600 }, IM, { timeout: 15000 }).catch(() => {})
    await PL.page.waitForTimeout(250)
    await PL.page.evaluate(() => { window.__wheelSeen = []; window.addEventListener('wheel', e => window.__wheelSeen.push(e.defaultPrevented), { passive: true }) })
    const geo = () => PL.page.evaluate(s => { const p = document.querySelector(s + '[data-testid="image-result"]').getBoundingClientRect(), st = document.querySelector(s + '[data-testid="fim-stage"]'), c = st.getBoundingClientRect(), ro = document.querySelector(s + '[data-testid="fw-zoom-readout"]')
      return { x: p.left, y: p.top, w: p.width, h: p.height, s: p.width / 600, cx: c.left + st.clientLeft, cy: c.top + st.clientTop, cw: st.clientWidth, ch: st.clientHeight, text: ro ? ro.textContent : null, mode: ro ? ro.dataset.mode : null, scale: ro ? Number(ro.dataset.scale) : null } }, IM)
    const settle = () => PL.page.waitForTimeout(140)
    const focusStage = async () => { await PL.page.locator(q('[data-testid="fim-stage"]')).focus(); }
    const key = async k => { await focusStage(); await PL.page.keyboard.press(k); await settle() }
    // One wheel tick at a cursor with modifiers; the picture point under the cursor before and after.
    const wheelAt = async (mods, fx, fy, dy, dx = 0) => {
      const g0 = await geo(); const cx = g0.cx + g0.cw * fx, cy = g0.cy + g0.ch * fy
      const u = (cx - g0.x) / g0.s, v = (cy - g0.y) / g0.s
      await PL.page.mouse.move(cx, cy); for (const m of mods) await PL.page.keyboard.down(m)
      await PL.page.evaluate(() => { window.__wheelSeen = [] })
      await PL.page.mouse.wheel(dx, dy); await settle(); for (const m of mods.slice().reverse()) await PL.page.keyboard.up(m)
      const g1 = await geo(); const prevented = await PL.page.evaluate(() => window.__wheelSeen.slice())
      return { from: g0.text, to: g1.text, err: Math.round(Math.hypot(g1.x + u * g1.s - cx, g1.y + v * g1.s - cy) * 100) / 100, dx: Math.round(g1.x - g0.x), dy: Math.round(g1.y - g0.y), prevented: prevented.length > 0 && prevented.every(Boolean), g0, g1 }
    }
    await key('Shift+Digit0')
    const g100 = await geo()
    const aIn = await wheelAt(['Alt'], 0.3, 0.35, -100)
    const aIn2 = await wheelAt(['Alt'], 0.72, 0.6, -100)
    const aOut = await wheelAt(['Alt'], 0.55, 0.4, 100)
    const cIn = await wheelAt(['Control'], 0.62, 0.3, -100)
    const pinch = await wheelAt(['Control'], 0.4, 0.55, -6)
    PL.step(g100.text === '100%' && aIn.g1.scale > aIn.g0.scale * 1.2 && aIn2.g1.scale > aIn2.g0.scale * 1.2 && aOut.g1.scale < aOut.g0.scale && cIn.g1.scale > cIn.g0.scale * 1.2 && pinch.g1.scale > pinch.g0.scale && pinch.g1.scale < pinch.g0.scale * 1.08 && [aIn, aIn2, aOut, cIn, pinch].every(r => r.err <= 1.5),
      'Canvas Generate: Alt+wheel and Ctrl+wheel zoom around the cursor (the picture pixel under it stays within 1 px); a pinch-sized Ctrl+wheel zooms a little ' + JSON.stringify([aIn, aIn2, aOut, cIn, pinch].map(r => ({ from: r.from, to: r.to, err: r.err }))))
    PL.step(cIn.prevented && pinch.prevented && aIn.prevented, 'Canvas Ctrl+wheel (trackpad pinch) and Alt+wheel are taken by the canvas: the page never zooms ' + JSON.stringify({ c: cIn.prevented, p: pinch.prevented, a: aIn.prevented }))
    // Plain wheel pans vertically, Shift+wheel horizontally (the picture overflows at 400 %).
    await PL.page.click(q('[data-testid="fw-zoom-readout"]')); await settle()
    const menu = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fw-zoom-preset"]')].map(b => b.dataset.zoom + (b.getAttribute('aria-checked') === 'true' ? '*' : '') + '=' + b.querySelector('.fw-grow').textContent), IM)
    const menuFocus = await PL.page.evaluate(() => (document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.zoom : '') || '')
    await PL.page.keyboard.press('Escape'); await settle()
    const menuGone = await PL.page.locator(q('[data-testid="fw-zoom-menu"]')).count() === 0 && await PL.page.evaluate(s => document.activeElement === document.querySelector(s + '[data-testid="fw-zoom-readout"]'), IM)
    PL.step(menu.join() === 'fit=Fit,fill=Fill,25=25%,50=50%,100=100%,200=200%,400=400%' && menuGone, 'Canvas the zoom readout opens the presets Fit, Fill, 25/50/100/200/400 %; Esc closes it and focus goes back to the readout ' + JSON.stringify({ menu, menuFocus, menuGone }))
    const pick = async id => { await PL.page.click(q('[data-testid="fw-zoom-readout"]')); await PL.page.click(q(`[data-testid="fw-zoom-preset"][data-zoom="${id}"]`)); await settle(); return geo() }
    const p400 = await pick('400')
    const pv = await wheelAt([], 0.5, 0.5, 120)
    const ph = await wheelAt(['Shift'], 0.5, 0.5, 120)
    const p25 = await pick('25'); const pFit = await wheelAt([], 0.5, 0.5, 120)
    PL.step(p400.text === '400%' && pv.dy === -120 && pv.dx === 0 && pv.to === '400%' && ph.dx === -120 && ph.dy === 0 && pv.prevented && p25.text === '25%' && pFit.dx === 0 && pFit.dy === 0,
      'Canvas wheel: plain wheel pans up/down (−120 px), Shift+wheel left/right, the zoom stays; a picture that fits does not move ' + JSON.stringify({ p400: p400.text, v: [pv.dx, pv.dy], h: [ph.dx, ph.dy], fit: [pFit.dx, pFit.dy] }))
    // Fill covers the canvas; Fit shows the whole picture; 200 % via the menu.
    const pFill = await pick('fill')
    const fillOk = pFill.mode === 'fill' && pFill.w >= pFill.cw - 1 && pFill.h >= pFill.ch - 1 && (Math.abs(pFill.w - pFill.cw) <= 1 || Math.abs(pFill.h - pFill.ch) <= 1)
    const pFit2 = await pick('fit')
    const fitOk = pFit2.mode === 'fit' && pFit2.w <= pFit2.cw && pFit2.h <= pFit2.ch && (pFit2.cw - pFit2.w <= 49 || pFit2.ch - pFit2.h <= 49)
    PL.step(fillOk && fitOk, 'Canvas presets: Fill covers the canvas, Fit shows the whole picture ' + JSON.stringify({ fill: [Math.round(pFill.w), Math.round(pFill.h), pFill.cw, pFill.ch, pFill.text], fit: [Math.round(pFit2.w), Math.round(pFit2.h), pFit2.text] }))
    // -/+ buttons and Ctrl+= / Ctrl+- zoom around the view centre (after a pan).
    const centreOf = g => [(g.cx + g.cw / 2 - g.x) / g.s, (g.cy + g.ch / 2 - g.y) / g.s]
    const centreKept = (a, b) => { const p = centreOf(a); return Math.round(Math.hypot(b.x + p[0] * b.s - (b.cx + b.cw / 2), b.y + p[1] * b.s - (b.cy + b.ch / 2)) * 100) / 100 }
    await pick('200'); await wheelAt([], 0.5, 0.5, 90); await wheelAt(['Shift'], 0.5, 0.5, -70)
    const b0 = await geo(); await PL.page.click(q('[data-testid="fw-zoom-in"]')); await settle(); const b1 = await geo(); await PL.page.click(q('[data-testid="fw-zoom-out"]')); await settle(); const b2 = await geo()
    await key('Equal'); const k1 = await geo(); await key('Minus'); const k2 = await geo()
    PL.step(Math.abs(b1.scale / b0.scale - 1.25) < 1e-6 && Math.abs(b2.scale - b0.scale) < 1e-6 && centreKept(b0, b1) <= 1.5 && centreKept(b1, b2) <= 1.5 && Math.abs(k1.scale / b2.scale - 1.25) < 1e-6 && Math.abs(k2.scale - b2.scale) < 1e-6 && centreKept(b2, k1) <= 1.5 && centreKept(k1, k2) <= 1.5,
      'Canvas − / + buttons and the + / − keys zoom ×1.25 around the view centre ' + JSON.stringify({ btn: [b0.text, b1.text, b2.text, centreKept(b0, b1), centreKept(b1, b2)], keys: [k1.text, k2.text, centreKept(b2, k1), centreKept(k1, k2)] }))
    await key('Shift+Digit1'); const s0 = await geo(); await key('Control+Alt+0'); const s1 = await geo(); await key('Shift+Digit1'); await key('Shift+Digit0'); const s2 = await geo()
    await key('f'); const f1 = await geo(); await key('f'); const f2 = await geo(); await key('f'); const f3 = await geo()
    PL.step(s0.mode === 'fit' && s1.text === '100%' && s1.mode === 'scale' && s2.text === '100%' && f1.mode === 'fit' && f2.mode === 'fill' && f3.mode === 'fit',
      'Canvas keys: Shift+1 fits, Ctrl+Alt+0 and Shift+0 show 100 %, F toggles Fit / Fill ' + JSON.stringify([s0.mode, s1.text, s2.text, f1.mode, f2.mode, f3.mode]))
    // The app's own chords stay the app's (L8-01): Ctrl+0 / + / − zoom the window, Ctrl+1 picks a tab or
    // profile, Ctrl+D the default profile. The canvas must not ALSO act on them.
    await key('Shift+Digit0'); const w0 = await geo(); await PL.page.evaluate(() => { window.__appKeys = [] })
    await key('Control+0'); await key('Control+Equal'); await key('Control+Minus'); const w1 = await geo()
    await key('Shift+Digit1'); const w2 = await geo(); await key('Control+1'); const w3 = await geo()
    const appKeys = await PL.page.evaluate(() => window.__appKeys.slice())
    PL.step(w1.text === w0.text && w1.mode === w0.mode && w3.mode === w2.mode && w3.text === w2.text && appKeys.join() === 'window-zoom,window-zoom,window-zoom,view.tabSlot.1',
      'Canvas keys leave the app\'s chords alone: Ctrl+0 / Ctrl+= / Ctrl+− zoom the window, not the picture (' + w0.text + ' → ' + w1.text + '), Ctrl+1 is Hermes\' tab slot and the picture stays at Fit ' + JSON.stringify({ appKeys, w2: w2.mode, w3: [w3.mode, w3.text] }))
    // Never steal keys while typing.
    await PL.page.click(q('textarea[aria-label="Prompt"]')); await PL.page.keyboard.press('End')
    const t0 = await geo(); await PL.page.keyboard.press('f'); await PL.page.keyboard.press('Shift+Digit1'); await PL.page.keyboard.press('Equal'); await settle()
    const t1 = await geo(); const typed = await PL.page.inputValue(q('textarea[aria-label="Prompt"]'))
    for (let i = 0; i < 3; i++) await PL.page.keyboard.press('Backspace')
    PL.step(typed.endsWith('discsf!=') && t1.mode === t0.mode && t1.text === t0.text, 'Canvas keys stay in the prompt while typing: F, Shift+1 and = type, nothing zooms ' + JSON.stringify({ typed: typed.slice(-8), before: t0.mode, after: t1.mode }))
    // Navigator (E11): the minimap in the canvas corner: thumbnail, view frame, drag, click to centre.
    const navTab = await PL.page.evaluate(s => ({ tab: Boolean(document.querySelector(s + '[data-testid="fw-dock-tab-nav"]')) }), IM)
    const corner = () => PL.page.evaluate(s => { const t = document.querySelector(s + '[data-testid="fw-nav-thumb"]'), st = document.querySelector(s + '[data-testid="fim-stage"]'); if (!t) return null; const a = t.getBoundingClientRect(), c = st.getBoundingClientRect(); return { inStage: st.contains(t), right: Math.round(c.right - st.clientLeft - a.right), bottom: Math.round(c.bottom - st.clientTop - a.bottom), w: Math.round(a.width), h: Math.round(a.height) } }, IM)
    const nav = () => PL.page.evaluate(s => { const t = document.querySelector(s + '[data-testid="fw-nav-thumb"]'), f = document.querySelector(s + '[data-testid="fw-nav-view"]'); if (!t || !f) return null; const a = t.getBoundingClientRect(), b = f.getBoundingClientRect(); return { tx: a.left, ty: a.top, tw: a.width, th: a.height, fx: b.left, fy: b.top, fw: b.width, fh: b.height, pct: (document.querySelector(s + '[data-testid="fw-nav-pct"]') || {}).textContent } }, IM)
    const frameMatches = (n, g) => { const k = n.tw / 600; const x0 = Math.max(0, (g.cx - g.x) / g.s), x1 = Math.min(600, (g.cx + g.cw - g.x) / g.s), y0 = Math.max(0, (g.cy - g.y) / g.s), y1 = Math.min(400, (g.cy + g.ch - g.y) / g.s)
      return Math.max(Math.abs(n.fx - n.tx - x0 * k), Math.abs(n.fy - n.ty - y0 * k), Math.abs(n.fw - (x1 - x0) * k), Math.abs(n.fh - (y1 - y0) * k)) }
    await pick('400'); const n0 = await nav(); const g0 = await geo(); const mini = await corner()
    const m0 = n0 ? frameMatches(n0, g0) : 99
    // Drag the frame 20, 12 thumbnail px: the view follows by the same picture distance.
    await PL.page.mouse.move(n0.fx + n0.fw / 2, n0.fy + n0.fh / 2); await PL.page.mouse.down(); await PL.page.mouse.move(n0.fx + n0.fw / 2 + 20, n0.fy + n0.fh / 2 + 12, { steps: 5 }); await PL.page.mouse.up(); await settle()
    const g1 = await geo(); const n1 = await nav()
    const want = [-20 / (n0.tw / 600) * g0.s, -12 / (n0.tw / 600) * g0.s]
    const dragErr = Math.round(Math.max(Math.abs(g1.x - g0.x - want[0]), Math.abs(g1.y - g0.y - want[1])) * 100) / 100
    // Click outside the frame: the canvas centres on that picture point.
    await PL.page.mouse.click(n1.tx + n1.tw * 0.1, n1.ty + n1.th * 0.15); await settle()
    const g2 = await geo(); const cErr = Math.round(Math.hypot(g2.x + 60 * g2.s - (g2.cx + g2.cw / 2), g2.y + 60 * g2.s - (g2.cy + g2.ch / 2)) * 100) / 100
    const n2 = await nav(); const m2 = frameMatches(n2, g2)
    await key('Shift+Digit1'); const fitMini = await corner()
    PL.step(!navTab.tab && mini && mini.inStage && mini.right === 12 && mini.bottom === 12 && mini.w === 200 && m0 <= 1.5 && dragErr <= 1.5 && cErr <= 1.5 && m2 <= 1.5 && fitMini === null,
      'Canvas Navigator (E11): a minimap in the canvas corner, no dock tab; the frame shows the visible part (±' + m0 + ' px), dragging it moves the view (±' + dragErr + ' px), a click centres there (±' + cErr + ' px), hidden at Fit ' + JSON.stringify({ navTab, mini, fitMini, m2 }))
    await key('Shift+Digit0'); await PL.page.mouse.move(5, 5); await PL.page.click(q('[data-testid="fw-zoom-readout"]')); await PL.page.click(q('[data-testid="fw-zoom-preset"][data-zoom="200"]')); await PL.page.mouse.move(5, 5); await settle()
    // E11: at 200 % the 600 × 400 picture fits the canvas, so the minimap steps aside; at 400 % it is back with the frame.
    const navFit200 = await nav(); const gFit = await geo(); await pick('400'); await PL.page.mouse.move(5, 5); await settle()
    const navShot = await nav(); const gShot = await geo()
    PL.step(gFit.text === '200%' && gFit.w <= gFit.cw && gFit.h <= gFit.ch && navFit200 === null && gShot.text === '400%' && navShot && frameMatches(navShot, gShot) <= 1.5, 'Canvas Navigator: hidden while the picture fits (200 %), at 400 % it shows the view frame on the thumbnail ' + JSON.stringify({ fit: gFit.text, text: gShot.text }))
    await PL.shot('canvas-1920-nav-200')
    // On Generate a left drag pans (the hand is the tool); the pan keeps part of the picture on the canvas.
    const h0 = await geo()
    await PL.page.mouse.move(h0.cx + 300, h0.cy + 300); await PL.page.mouse.down(); await PL.page.mouse.move(h0.cx + 340, h0.cy + 325, { steps: 4 }); await PL.page.mouse.up(); await settle(); const h1 = await geo()
    await PL.page.mouse.move(h0.cx + 300, h0.cy + 300); await PL.page.mouse.down(); await PL.page.mouse.move(h0.cx + 5000, h0.cy + 4000, { steps: 4 }); await PL.page.mouse.up(); await settle(); const h2 = await geo()
    PL.step(Math.round(h1.x - h0.x) === 40 && Math.round(h1.y - h0.y) === 25 && h2.x <= h2.cx + h2.cw - 47 && h2.y <= h2.cy + h2.ch - 47, 'Canvas Hand drag pans by the drag; a far drag keeps 48 px of the picture on the canvas ' + JSON.stringify({ d: [Math.round(h1.x - h0.x), Math.round(h1.y - h0.y)], far: [Math.round(h2.cx + h2.cw - h2.x), Math.round(h2.cy + h2.ch - h2.y)] }))
    // 3. One picture opened from a batch grid zooms the same way.
    await PL.page.click(q('[data-testid="fw-dock-tab-controls"]')) // w4-image: Settings tab
    await PL.page.fill(q('input[aria-label="Batch"]'), '4'); await PL.page.waitForTimeout(100)
    await PL.page.click(q('[data-testid="fim-generate"]'))
    await PL.page.waitForFunction(s => document.querySelectorAll(s + '[data-testid="fw-grid-tile"][data-state="done"]').length === 4, IM, { timeout: 20000 }).catch(() => {})
    const gridZoom = await PL.page.evaluate(s => Boolean(document.querySelector(s + '[data-testid="fw-zoom-readout"]')), IM)
    await PL.page.focus(q('[data-testid="fw-grid-tile"]:nth-child(2)')); await PL.page.keyboard.press('Enter'); await PL.page.waitForTimeout(300)
    await PL.page.waitForFunction(s => { const i = document.querySelector(s + '[data-testid="image-result"] img'); return i && i.naturalWidth === 600 }, IM, { timeout: 6000 }).catch(() => {})
    await key('Shift+Digit0')
    const gIn = await wheelAt(['Alt'], 0.33, 0.66, -100); const gIn2 = await wheelAt(['Control'], 0.7, 0.25, -100)
    await key('f'); const gF = await geo()
    PL.step(!gridZoom && gIn.g1.scale > gIn.g0.scale * 1.2 && gIn.err <= 1.5 && gIn2.err <= 1.5 && gF.mode === 'fit', 'Canvas batch: the grid has no zoom; one picture opened from it zooms around the cursor (±' + gIn.err + ' / ' + gIn2.err + ' px) and F fits ' + JSON.stringify({ gridZoom, to: gIn2.to }))
    await PL.page.fill(q('input[aria-label="Batch"]'), '1').catch(() => {})
    // 4. Edit: the selection, tint and ants follow zoom and pan exactly.
    await PL.page.click(q('[data-ws="edit"]')); await PL.page.click(q('[data-testid="fw-emode-masks"]')).catch(() => {}); await PL.page.waitForTimeout(250)
    await PL.page.waitForSelector(q('[data-testid="fw-edit-img"]'), { timeout: 4000 }).catch(() => {})
    await key('Shift+Digit0'); await PL.page.click(q('.fw-tool[data-tool="rect"]')); await PL.page.click(q('[data-testid="fw-mode-new"]')).catch(() => {})
    const area = () => PL.page.evaluate(s => Number((document.querySelector(s + '[data-testid="fw-sel-area"]') || { dataset: {} }).dataset.area), IM)
    let G = await geo()
    const at = (x, y) => [G.x + x * G.s, G.y + y * G.s]
    const drag = async (a, b) => { await PL.page.mouse.move(...at(...a)); await PL.page.mouse.down(); await PL.page.mouse.move(...at(...b), { steps: 8 }); await PL.page.mouse.up(); await PL.page.waitForTimeout(80) }
    await key('Control+Shift+A'); await drag([200, 100], [400, 300]); const a0 = await area()
    // Alignment: the tint sits on the picture, the ants trace the selection's left edge at x = 200.
    const aligned = async () => { await PL.page.waitForTimeout(150); G = await geo()
      return PL.page.evaluate(([s, ex, g]) => { const pic = document.querySelector(s + '[data-testid="image-result"]').getBoundingClientRect(), tint = document.querySelector(s + '[data-testid="fw-sel-tint"]').getBoundingClientRect(), c = document.querySelector(s + '[data-testid="fw-ants"]'), r = c.getBoundingClientRect()
        const k = c.width / r.width, y = Math.max(r.top + 4, Math.min(r.bottom - 4, g.y + 200 * g.s)), cy = Math.round((y - r.top) * k)
        const hit = []; if (ex > r.left + 8 && ex < r.right - 8) { const cx = Math.round((ex - r.left) * k); const d = c.getContext('2d').getImageData(cx - 6, cy, 13, 1).data; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) hit.push((i - 3) / 4 - 6) }
        return { tint: Math.max(Math.abs(pic.left - tint.left), Math.abs(pic.top - tint.top), Math.abs(pic.width - tint.width), Math.abs(pic.height - tint.height)), ants: hit, edgeOn: ex > r.left + 8 && ex < r.right - 8 } }, [IM, G.x + 200 * G.s, G]) }
    const al0 = await aligned()
    const eIn = await wheelAt(['Alt'], 0.45, 0.45, -100); const al1 = await aligned()
    const eIn2 = await wheelAt(['Control'], 0.45, 0.5, -100); const al2 = await aligned()
    // Two more notches around the selection's left edge so the picture overflows the canvas, then pan.
    const fracOf = (g, u, v) => [(g.x + u * g.s - g.cx) / g.cw, (g.y + v * g.s - g.cy) / g.ch]
    const eIn3 = await wheelAt(['Alt'], ...fracOf(await geo(), 200, 200), -100); const eIn4 = await wheelAt(['Alt'], ...fracOf(await geo(), 200, 200), -100)
    const ePan = await wheelAt([], 0.5, 0.5, 80); const ePanX = await wheelAt(['Shift'], 0.5, 0.5, -60); const al3 = await aligned()
    const antsOk = a => a.tint <= 1 && a.edgeOn && a.ants.length >= 1 && a.ants.every(d => Math.abs(d) <= 2)
    PL.step(a0 === 40000 && [al0, al1, al2, al3].every(antsOk) && eIn.err <= 1.5 && eIn2.err <= 1.5 && eIn3.err <= 1.5 && eIn4.err <= 1.5 && ePan.dy === -80 && ePanX.dx === 60 && await area() === 40000,
      'Canvas Edit: Alt / Ctrl+wheel zoom around the cursor (±' + eIn.err + ' / ' + eIn2.err + ' px) and wheel pans; the tint stays on the picture and the ants on the selection edge (±2 px) at every step ' + JSON.stringify({ a0, al: [al0, al1, al2, al3].map(a => [a.tint, a.ants, a.edgeOn]), to: eIn4.to, pan: [ePan.dx, ePan.dy, ePanX.dx, ePanX.dy] }))
    // A new marquee at the zoomed, panned view selects the same picture pixels.
    await PL.page.click(q('[data-testid="fw-zoom-readout"]')); await PL.page.click(q('[data-testid="fw-zoom-preset"][data-zoom="200"]')); await PL.page.mouse.move(5, 5); await wheelAt([], 0.5, 0.5, 60); G = await geo()
    await key('Control+Shift+A'); await drag([250, 150], [350, 200]); const a1 = await area()
    // Space+drag and the middle button pan in Edit; the selection follows.
    const sp0 = await geo(); await focusStage(); await PL.page.mouse.move(sp0.cx + 200, sp0.cy + 200); await PL.page.keyboard.down(' '); await PL.page.mouse.down(); await PL.page.mouse.move(sp0.cx + 230, sp0.cy + 220, { steps: 4 }); await PL.page.mouse.up(); await PL.page.keyboard.up(' '); await settle(); const sp1 = await geo()
    await PL.page.mouse.move(sp1.cx + 200, sp1.cy + 200); await PL.page.mouse.down({ button: 'middle' }); await PL.page.mouse.move(sp1.cx + 180, sp1.cy + 190, { steps: 4 }); await PL.page.mouse.up({ button: 'middle' }); await settle(); const sp2 = await geo()
    const al4 = await PL.page.evaluate(([s, g]) => { const pic = document.querySelector(s + '[data-testid="image-result"]').getBoundingClientRect(), tint = document.querySelector(s + '[data-testid="fw-sel-tint"]').getBoundingClientRect(); return Math.max(Math.abs(pic.left - tint.left), Math.abs(pic.top - tint.top)) }, [IM, sp2])
    PL.step(Math.abs(a1 - 5000) <= 100 && Math.round(sp1.x - sp0.x) === 30 && Math.round(sp1.y - sp0.y) === 20 && Math.round(sp2.x - sp1.x) === -20 && Math.round(sp2.y - sp1.y) === -10 && al4 <= 1 && await area() === a1,
      'Canvas Edit: a 100 × 50 marquee at 200 % after a pan selects ' + a1 + ' px; Space+drag and the middle button pan and the selection follows ' + JSON.stringify({ sp: [Math.round(sp1.x - sp0.x), Math.round(sp1.y - sp0.y), Math.round(sp2.x - sp1.x), Math.round(sp2.y - sp1.y)], al4 }))
    // Edit keys: F is Fit / Fill here too; Ctrl+Shift+A deselects. Ctrl+D is Hermes' default-profile key
    // (L8-01): the selection must survive it, the app gets it.
    await PL.page.evaluate(() => { window.__appKeys = [] }); await key('Control+d'); const dk = await area(); const dApp = await PL.page.evaluate(() => window.__appKeys.slice())
    await key('Control+Shift+A'); const dz = await area(); await PL.page.keyboard.press('Control+z'); await settle()
    await pick('400'); await PL.page.mouse.move(5, 5); await PL.page.waitForTimeout(250)
    const nE = await nav(); const gE = await geo()
    PL.step(dk > 0 && dApp.join() === 'profile.default' && dz === 0 && nE && frameMatches(nE, gE) <= 1.5, 'Canvas Edit: Ctrl+D stays Hermes\' (the selection keeps ' + dk + ' px), Ctrl+Shift+A deselects; the Navigator works in Edit ' + JSON.stringify({ dk, dApp, dz, text: gE.text }))
    await PL.shot('canvas-1920-edit-zoomed')
    await PL.page.click(q('[data-testid="fw-dock-tab-layers"]')).catch(() => {})
    await key('Shift+Digit1')
    PL.v2Mode = null
  }
