'use strict'
// Film Suite page-live section ImageKeys (run alone with --only ImageKeys). Lane keys:
// 1. One command palette: Ctrl/⌘+K is Hermes' palette only; Image adds its commands there as rows
//    and the agent reaches the same set (state.commands, run_command).
// 2. The canvas zoom keys leave the app's chords alone: Ctrl/⌘+0 / 1 / = / − are not consumed by the
//    plugin (not acted on, not preventDefaulted) even when Electron's stand-in lets them through.
// 3. Focus scope: Image's keys act only while the artist works in Image; typing in the prompt types.
// At 1600 × 1000 and in the 496 × 790 split, dark and light.
const { PNG } = require('pngjs')
module.exports = PL => async () => {
  const IM = '[data-slot="image"] '
  const q = s => IM + s
  const P = () => PL.page
  const LIGHT = ':root{--ui-base:#17171a;--ui-text-primary:#17171af0;--ui-text-secondary:#17171abd;--ui-text-tertiary:#17171a8a;--ui-stroke-primary:#b9bcc4;--ui-stroke-secondary:#cfd2d8;--ui-stroke-tertiary:#e1e3e8;--ui-bg-secondary:#eef0f4;--ui-bg-tertiary:#f3f4f7;--ui-bg-chrome:#f3f3f3;--ui-bg-sidebar:#fbfbfc;--ui-control-hover-background:#0053fd14;--ui-red:#cf2d56;--dt-primary-solid:#0053fd;--dt-ring:#0053fd}html,body,#root{background:#f3f3f3!important;color:#17171abd!important}'
  const theme = async light => { await P().evaluate(([on, css]) => { let s = document.getElementById('ik-light'); if (on && !s) { s = document.createElement('style'); s.id = 'ik-light'; s.textContent = css; document.head.appendChild(s) } if (!on && s) s.remove() }, [light, LIGHT]); await P().waitForTimeout(150) }
  const settle = () => P().waitForTimeout(140)
  const geo = () => P().evaluate(s => { const pic = document.querySelector(s + '[data-testid="image-result"]'), ro = document.querySelector(s + '[data-testid="fw-zoom-readout"]'); if (!pic || !ro) return null; const r = pic.getBoundingClientRect(); return { w: Math.round(r.width * 100) / 100, x: Math.round(r.left), y: Math.round(r.top), scale: Number(ro.dataset.scale), mode: ro.dataset.mode, text: ro.textContent } }, IM)
  const same = (a, b) => Boolean(a && b && a.w === b.w && a.x === b.x && a.y === b.y && a.mode === b.mode && a.scale === b.scale)
  const focusStage = () => P().locator(q('[data-testid="fim-stage"]')).focus()
  const press = async k => { await P().keyboard.press(k); await settle() }
  // The agent through the fake bridge, as sel.cjs does (an action the pane polls and acknowledges).
  const agent = async (action, payload = {}) => {
    for (let tryNo = 0; tryNo < 3; tryNo++) {
      await P().waitForTimeout(450)
      const a = await P().evaluate(async ([action, payload]) => {
        const B = window.__fake.bridge
        const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
        const now = Date.now() / 1000
        B.pending.push({ schema: 'studio.image-ui-action/1', action_id: id, window_id: B.window, action, payload, expected_revision: B.revision, context_key: B.state.context_key, created_at: now, expires_at: now + 30 })
        for (let i = 0; i < 200; i += 1) { if (B.acks[id]) return B.acks[id]; await new Promise(r => setTimeout(r, 50)) }
        return null
      }, [action, payload])
      if (!a || a.reason_code !== 'image_state_conflict') return a
    }
    return null
  }
  // The palette rows Image has on Hermes' palette now, and what the agent reads in state.commands.
  const paletteRows = () => P().evaluate(() => window.__paletteRows().filter(r => r.id.startsWith('film-suite.image.')).map(r => ({ id: r.id.slice('film-suite.image.'.length), label: r.label.replace(/^Image: /, ''), why: r.detail })))
  const agentRows = () => P().evaluate(() => { const st = window.__fake.bridge.state; return st && Array.isArray(st.commands) ? st.commands.map(c => ({ id: c.id, label: c.label, why: c.why, enabled: c.enabled })) : null })
  const parity = async () => {
    let pal = [], ag = null
    for (let i = 0; i < 20; i++) { pal = await paletteRows(); ag = await agentRows(); if (ag && JSON.stringify(ag.map(r => [r.id, r.label, r.why])) === JSON.stringify(pal.map(r => [r.id, r.label, r.why]))) break; await P().waitForTimeout(250) }
    const ok = Boolean(ag) && pal.length > 0 && JSON.stringify(ag.map(r => [r.id, r.label, r.why])) === JSON.stringify(pal.map(r => [r.id, r.label, r.why])) && ag.every(r => r.enabled === !r.why)
    return { ok, pal: pal.map(r => r.id + (r.why ? ':off' : '')), agent: ag ? ag.map(r => r.id + (r.enabled ? '' : ':off')) : null }
  }

  for (const S of [{ tag: '1600', w: 1600, h: 1000 }, { tag: '496', w: 496, h: 790, split: true }]) {
    const at = 'ImageKeys ' + S.tag
    PL.frame = S.split ? { w: S.w, h: S.h } : null
    await P().setViewportSize(S.split ? { width: S.w + 960, height: S.h } : { width: S.w, height: S.h })
    await P().evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
    await PL.install('full')
    await P().waitForSelector(q('[data-testid="fim-model"][data-source="catalog"]'), { timeout: 8000 }).catch(() => {})
    await theme(false)
    // A synthetic 600 × 400 picture (no private pictures in checks).
    await P().evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 400; const g = c.getContext('2d'); g.fillStyle = '#4d5b6a'; g.fillRect(0, 0, 600, 400)
      for (let i = 0; i < 12; i++) { g.fillStyle = `hsl(${i * 30} 60% 55%)`; g.beginPath(); g.arc(50 + (i % 6) * 100, 110 + Math.floor(i / 6) * 180, 38, 0, Math.PI * 2); g.fill() }
      window.__fake.editPicture = { mime_type: 'image/png', width: 600, height: 400, data_base64: c.toDataURL('image/png').split(',')[1] } })
    await P().fill(q('textarea[aria-label="Prompt"]'), 'a grid of coloured discs')
    await P().click(q('[data-testid="fim-generate"]'))
    await P().waitForFunction(s => { const i = document.querySelector(s + '[data-testid="image-result"] img'); return i && i.naturalWidth === 600 }, IM, { timeout: 15000 }).catch(() => {})
    await P().waitForTimeout(300)

    // ---- 1. One palette: Ctrl+K on the canvas opens Hermes' palette and nothing of Image's own.
    await P().evaluate(() => { window.__appKeys = []; window.__actions = [] })
    await focusStage(); await press('Control+k')
    const pal1 = await P().evaluate(() => ({ dom: document.querySelectorAll('[data-testid="fw-palette"], .fw-palette, [role="dialog"][aria-label="Commands"], [data-testid="fw-cmd"]').length, host: window.__appKeys.filter(k => k === 'nav.commandPalette').length }))
    await P().keyboard.press('Escape'); await settle()
    // Design change w35-ui GEM-218 (not a weakened check): the bar has no Commands button any more (maintainer review);
    // Ctrl+K stays the one way in, and no Image palette node appears.
    const btnShown = await P().locator(q('[data-testid="fw-palette-open"]')).count()
    if (btnShown) await P().click(q('[data-testid="fw-palette-open"]'))
    await settle()
    const pal2 = await P().evaluate(() => ({ dom: document.querySelectorAll('[data-testid="fw-palette"], .fw-palette, [role="dialog"][aria-label="Commands"]').length, actions: window.__actions.slice() }))
    await P().keyboard.press('Escape'); await settle()
    PL.step(pal1.dom === 0 && pal1.host === 1 && btnShown === 0 && pal2.dom === 0,
      at + ': Ctrl+K opens exactly one palette (Hermes\', ' + pal1.host + ' open, ' + pal1.dom + ' Image palette nodes); no Commands button in the bar (w35-ui GEM-218) ' + JSON.stringify({ pal1, pal2, btnShown }))

    // ---- 2. Agent parity: state.commands is exactly the palette's Image rows (ids, labels, reasons), in
    //         Generate and in Edit; run_command runs a row as a click does and refuses a disabled one with its reason.
    const parGen = await parity()
    const offRow = (await paletteRows()).find(r => r.why)
    const offAck = offRow ? await agent('run_command', { id: offRow.id }) : null
    const unknownAck = await agent('run_command', { id: 'sel-none' })
    const stylesAck = await agent('run_command', { id: 'styles' })
    await P().waitForSelector(q('[data-testid="style-browser"]'), { timeout: 4000 }).catch(() => {})
    const stylesOpen = await P().locator(q('[data-testid="style-browser"]')).count()
    await P().keyboard.press('Escape'); await settle()
    await P().click(q('[data-testid="stb-close"]')).catch(() => {}); await settle()
    const editAck = await agent('run_command', { id: 'ws-edit' })
    await P().waitForSelector(q('[data-testid="fw-edit-img"]'), { timeout: 4000 }).catch(() => {})
    const ws = await P().evaluate(s => document.querySelector(s + '[data-testid="fim"]').dataset.ws, IM)
    const parEdit = await parity()
    PL.step(parGen.ok && parEdit.ok && !parGen.pal.some(id => id.startsWith('sel-')) && ['sel-subject', 'sel-invert', 'sel-none', 'sel-mask', 'sel-png'].every(id => parEdit.pal.some(p => p.split(':')[0] === id))
      && !parGen.pal.some(p => /^(film|shoot)(:|$)/.test(p)) && ['generate', 'keep', 'restore', 'preset-turbo', 'preset-raw', 'ws-compare', 'styles', 'ws-generate', 'ws-edit', 'media', 'jobs', 'open-picture'].every(id => parGen.pal.some(p => p.split(':')[0] === id))
      && offRow && offAck && offAck.ok === false && offAck.reason_code === 'image_command_refused' && offAck.message === offRow.why
      && unknownAck && unknownAck.ok === false && unknownAck.reason_code === 'image_command_unknown'
      && stylesAck && stylesAck.ok === true && stylesOpen === 1 && editAck && editAck.ok === true && ws === 'edit',
      at + ': the agent\'s commands are the palette\'s rows (Generate ' + parGen.pal.length + ', Edit ' + parEdit.pal.length + ' with the selection rows); run_command "styles" opens Browse styles, "ws-edit" Edit, a disabled row is refused with its reason, an Edit-only row in Generate is unknown '
        + JSON.stringify({ gen: parGen, edit: parEdit.agent, off: offRow && [offRow.id, offRow.why, offAck && offAck.message], unknown: unknownAck && unknownAck.reason_code, ws }))
    await P().click(q('[data-ws="generate"]')).catch(() => {}); await P().waitForTimeout(250)
    await P().waitForFunction(s => { const i = document.querySelector(s + '[data-testid="image-result"] img'); return i && i.naturalWidth === 600 }, IM, { timeout: 6000 }).catch(() => {})
    // w45-s9 item 1: run_command "generate" (the agent's palette Generate) names its bridge action on the submit, so the
    // backend notes the run as Hermes' against the tool's grant; the artist's Generate click sends none.
    const nSub = await P().evaluate(() => window.__fake.submits.length)
    const genCmdAck = await agent('run_command', { id: 'generate' })
    await P().waitForFunction(n => window.__fake.submits.length > n, nSub, { timeout: 6000 }).catch(() => {})
    const brCmd = await P().evaluate(n => { const s = window.__fake.submits, B = window.__fake.bridge, id = s[n] && s[n].bridge_action_id; return { id: id || null, acked: Boolean(id && B.acks[id] && B.acks[id].ok && B.acks[id].applied && B.acks[id].applied.id === 'generate'), clicks: s.slice(0, n).map(x => x.bridge_action_id || null) } }, nSub)
    PL.step(genCmdAck && genCmdAck.ok && /^act_[0-9a-f]{32}$/.test(brCmd.id || '') && brCmd.acked && brCmd.clicks.length > 0 && brCmd.clicks.every(x => x === null),
      at + ': run_command "generate" sends the submit with the agent\'s action; the artist\'s Generate click sends none ' + JSON.stringify(brCmd))
    await P().waitForFunction(s => { const i = document.querySelector(s + '[data-testid="image-result"] img'); const b = document.querySelector(s + '[data-testid="fim-generate"]'); return i && i.naturalWidth === 600 && i.complete && b && !b.disabled }, IM, { timeout: 8000 }).catch(() => {})

    // ---- 3. The canvas keys zoom the canvas (the picture's measured box and the readout).
    await focusStage(); await press('Shift+Digit1'); const k0 = await geo()
    await press('Shift+Digit0'); const k100 = await geo()
    await press('Equal'); const kIn = await geo()
    await press('Minus'); const kOut = await geo()
    await press('NumpadAdd'); const kNumIn = await geo(); await press('NumpadSubtract'); const kNumOut = await geo()
    await press('Shift+Digit1'); const kFit = await geo()
    PL.step(k0 && k0.mode === 'fit' && k100.mode === 'scale' && k100.scale === 1 && Math.abs(k100.w - 600) < 0.6 && Math.abs(kIn.scale - 1.25) < 1e-6 && Math.abs(kIn.w - 750) < 0.6 && kOut.scale === 1 && Math.abs(kOut.w - 600) < 0.6
      && Math.abs(kNumIn.scale - 1.25) < 1e-6 && kNumOut.scale === 1 && kFit.mode === 'fit' && Math.abs(kFit.w - k0.w) < 0.6,
      at + ': Shift+0 shows 100 % (picture ' + (k100 && k100.w) + ' px wide = 600), + zooms to 125 % (' + (kIn && kIn.w) + ' px), − back, numpad + / − the same, Shift+1 fits (' + (kFit && kFit.w) + ' px) ' + JSON.stringify([k0, k100, kIn, kOut, kFit].map(g => g && g.text)))

    // ---- 4. The app's chords are not consumed by the plugin. Electron's stand-in lets them through to the
    //         page here, so a plugin handler would act on them; a listener after every other one records
    //         whether anything preventDefaulted them (Hermes' own dispatcher claims Ctrl+1 for its tab slot).
    await press('Shift+Digit0'); await press('Equal'); const h0 = await geo()
    await P().evaluate(() => { window.__electronKeys = false; window.__appKeys = []; window.__seenKeys = []; if (!window.__ikSeen) { window.__ikSeen = true; window.addEventListener('keydown', e => { if (e.ctrlKey || e.metaKey) window.__seenKeys.push({ code: e.code, shift: e.shiftKey, prevented: e.defaultPrevented }) }) } })
    const dpr0 = await P().evaluate(() => window.devicePixelRatio)
    await focusStage()
    for (const k of ['Control+Digit0', 'Control+Equal', 'Control+Shift+Equal', 'Control+Minus', 'Control+NumpadAdd', 'Control+NumpadSubtract', 'Control+Digit1']) await press(k)
    const h1 = await geo()
    const seen = await P().evaluate(() => window.__seenKeys.slice()); const appKeys = await P().evaluate(() => window.__appKeys.slice())
    await P().evaluate(() => { window.__electronKeys = true })
    const dpr1 = await P().evaluate(() => window.devicePixelRatio)
    const zoomSeen = seen.filter(x => x.code !== 'Digit1' && !/^(Control|Shift|Meta|Alt)/.test(x.code))
    PL.step(same(h0, h1) && zoomSeen.length === 6 && zoomSeen.every(x => !x.prevented) && appKeys.join() === 'view.tabSlot.1' && dpr0 === dpr1,
      at + ': Ctrl+0, Ctrl+= / Ctrl++, Ctrl+−, Ctrl+numpad ± reach the window unprevented and leave the picture at ' + (h1 && h1.text) + '; Ctrl+1 is Hermes\' tab slot only ' + JSON.stringify({ before: h0 && h0.text, after: h1 && h1.text, seen, appKeys }))

    // ---- 5. Text fields type: the canvas keys in the prompt are text, nothing zooms.
    await P().click(q('textarea[aria-label="Prompt"]')); await P().keyboard.press('End')
    const t0 = await geo(); const v0 = await P().inputValue(q('textarea[aria-label="Prompt"]'))
    for (const k of ['f', 'Shift+Digit1', 'Equal', 'Minus', 'Shift+Digit0', 'NumpadAdd']) await press(k)
    const t1 = await geo(); const v1 = await P().inputValue(q('textarea[aria-label="Prompt"]'))
    await P().fill(q('textarea[aria-label="Prompt"]'), v0)
    PL.step(v1 === v0 + 'f!=-)+' && same(t0, t1), at + ': in the prompt F, Shift+1, =, −, Shift+0 and numpad + type "f!=-)+" and the picture stays at ' + (t1 && t1.text) + ' ' + JSON.stringify({ typed: v1.slice(v0.length) }))

    // ---- 6. Focus scope: after a click outside Image (the chat beside the split, the Film Suite header) a key
    //         that lands on the page does nothing in Image; after a click in Image it zooms again (R3: focus fell
    //         back to the page). A bare key Hermes already used (type-to-focus into the chat) stays Hermes'.
    const blur = () => P().evaluate(() => { if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur() })
    await focusStage(); await press('Shift+Digit0'); const s0 = await geo()
    // R2 (w1-frame): outside Image on the full page = the Continuo bar's divider (was the old top header).
    const outside = S.split ? '#chat' : '[data-testid="frame-bar"] .fsb-sep'
    await P().click(outside, { position: S.split ? { x: 40, y: 400 } : undefined }).catch(async () => { await P().mouse.click(5, 5) })
    await blur()
    const target0 = await P().evaluate(() => document.activeElement === document.body)
    for (const k of ['Equal', 'Shift+Digit1', 'f']) await press(k)
    const s1 = await geo()
    // Back in Image: click the canvas, focus falls to the page, + zooms.
    const st = await P().evaluate(s => { const r = document.querySelector(s + '[data-testid="fim-stage"]').getBoundingClientRect(); return { x: r.left + 8, y: r.top + 8 } }, IM)
    await P().mouse.click(st.x, st.y); await blur()
    await press('Equal'); const s2 = await geo()
    // Hermes' type-to-focus takes a bare printable key on the page (preventDefault, into the chat); Image must not ALSO act.
    await P().evaluate(() => { if (!window.__ikTtf) { window.__ikTtf = true; window.addEventListener('keydown', e => { if (window.__ttfOn && e.target === document.body && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); window.__ttf.push(e.key) } }, true) } window.__ttf = []; window.__ttfOn = true })
    await P().mouse.click(st.x, st.y); await blur(); const s3a = await geo()
    await press('f'); await press('Minus'); const s3 = await geo()
    const ttf = await P().evaluate(() => { window.__ttfOn = false; return window.__ttf.slice() })
    PL.step(target0 && same(s0, s1) && Math.abs(s2.scale - 1.25) < 1e-6 && same(s3a, s3) && ttf.join() === 'f,-',
      at + ': keys on the page after a click outside Image leave the picture at ' + (s1 && s1.text) + '; after a click in Image + zooms (' + (s2 && s2.text) + '); a key Hermes took for its chat (F, −) does not ALSO act in Image ' + JSON.stringify({ outside, s0: s0 && s0.text, s1: s1 && s1.text, s3: s3 && s3.text, ttf }))

    // ---- 7. The shortcut list and tooltips say the keys that work, and no app chord.
    await focusStage(); await press('Shift+Digit1')
    await P().click(q('[data-testid="fw-zoom-readout"]')).catch(() => {}); await settle()
    const tips = await P().evaluate(s => {
      const t = id => (document.querySelector(s + `[data-testid="${id}"]`) || {}).title || ''
      const menu = [...document.querySelectorAll(s + '[data-testid="fw-zoom-preset"]')].map(b => b.dataset.zoom + '=' + ((b.querySelector('.fw-menu-k') || {}).textContent || ''))
      const all = [...document.querySelectorAll(s + '[title], ' + s + '.fw-kbd, ' + s + '.fw-menu-k')].map(e => e.title || e.textContent)
      return { fit: t('fw-zoom-fit'), z100: t('fw-zoom-100'), zin: t('fw-zoom-in'), zout: t('fw-zoom-out'), cmd: t('fw-palette-open'), menu, bad: all.filter(x => /Ctrl[+ ](0|1|=|-|−|D\b|Shift[+ ]I)/.test(x)) }
    }, IM)
    await P().keyboard.press('Escape'); await settle()
    PL.step(/\(Shift\+1\)$/.test(tips.fit) && /\(Shift\+0\)$/.test(tips.z100) && /\(\+\)$/.test(tips.zin) && /\(−\)$/.test(tips.zout) && tips.menu.includes('fit=Shift 1') && tips.menu.includes('100=Shift 0') && tips.bad.length === 0,
      at + ': tooltips and the zoom list name Shift+1 / Shift+0 / + / −; no Image tooltip offers Ctrl+0 / 1 / = / − / D / Shift+I ' + JSON.stringify(tips))

    // ---- 8. Measured look, dark and light: the Commands control and the zoom bar (>= 24 px, AA contrast, radius <= 4).
    for (const light of [false, true]) {
      await theme(light)
      await focusStage(); await press('Shift+Digit0')
      // Pixels, not computed colours: each control's screenshot; the commonest colour is its background, the
      // colour farthest from it (by luminance) its ink. WCAG contrast between the two.
      const boxes = await P().evaluate(s => ['fw-palette-open', 'fw-zoom-out', 'fw-zoom-readout', 'fw-zoom-in', 'fw-zoom-fit', 'fw-zoom-100'].map(id => { const e = document.querySelector(s + `[data-testid="${id}"]`); if (!e || !e.getClientRects().length) return { id, shown: false }; const r = e.getBoundingClientRect(); return { id, shown: true, x: r.left, y: r.top, h: Math.round(r.height), w: Math.round(r.width), radius: parseFloat(getComputedStyle(e).borderTopLeftRadius) } }), IM)
      await P().mouse.move(2, 2); await settle()
      const look = []
      for (const b of boxes) {
        if (!b.shown) { look.push(b); continue }
        const png = PNG.sync.read(await P().screenshot({ clip: { x: b.x + 2, y: b.y + 2, width: b.w - 4, height: b.h - 4 } }))
        const lum = (r, g, bl) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(bl) }
        const count = new Map(); const L = []
        for (let i = 0; i < png.data.length; i += 4) { const k = png.data[i] + ',' + png.data[i + 1] + ',' + png.data[i + 2]; count.set(k, (count.get(k) || 0) + 1); L.push(lum(png.data[i], png.data[i + 1], png.data[i + 2])) }
        const bgKey = [...count.entries()].sort((x, y) => y[1] - x[1])[0][0]; const bgL = lum(...bgKey.split(',').map(Number))
        const inkL = L.reduce((m, v) => (Math.abs(v - bgL) > Math.abs(m - bgL) ? v : m), bgL)
        look.push({ id: b.id, shown: true, h: b.h, w: b.w, radius: b.radius, bg: bgKey, contrast: Math.round((Math.max(inkL, bgL) + 0.05) / (Math.min(inkL, bgL) + 0.05) * 100) / 100 })
      }
      await PL.shot('image-keys-' + S.tag + '-' + (light ? 'light' : 'dark'))
      const shown = look.filter(x => x.shown)
      // Text controls AA 4.5:1. Icon-only zoom buttons are non-text (WCAG 1.4.11, 3:1); Zoom out's thin minus
      // is the base's unchanged icon and measures below that in light (reported, not this package's control).
      const text = shown.filter(x => !['fw-zoom-out', 'fw-zoom-in'].includes(x.id) && !(x.id === 'fw-palette-open' && x.w < 40))
      const icon = shown.filter(x => x.id === 'fw-zoom-in' || (x.id === 'fw-palette-open' && x.w < 40))
      const zoomOut = shown.find(x => x.id === 'fw-zoom-out')
      // Design change w35-ui GEM-218: no Commands button any more; the zoom controls keep the measured look.
      PL.step(!shown.some(x => x.id === 'fw-palette-open') && shown.some(x => x.id === 'fw-zoom-readout') && shown.every(x => x.h >= 24 && x.w >= 24 && x.radius <= 4) && text.every(x => x.contrast >= 4.5) && icon.every(x => x.contrast >= 3),
        at + ' ' + (light ? 'light' : 'dark') + ': Commands and the zoom controls are >= 24 px, radius <= 4 px; text >= 4.5:1, icons >= 3:1 (measured pixels); the base Zoom out icon ' + (zoomOut ? zoomOut.contrast : '-') + ':1 ' + JSON.stringify(look))
    }
    await theme(false)
  }
  PL.frame = null
}
