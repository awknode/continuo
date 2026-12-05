'use strict'
// Film Suite page-live section KF (lane fs-kf, run alone with --only KF): the keyframe track (UI review
// R-12, owner mockup vorlage/soll/shoot-*.png) for the models that use keyframes: H3 Frames, H3
// References and FLUX 3. Measured, not looked at: the ruler is its own row under the toolbar (no ruler
// label or pin overlaps toolbar text), the first / last labels and pictures sit fully inside the
// track, ruler labels are one line, every picture is >= 72 px tall and centred on its frame's x
// (+-1 px), a drag of keyframe 2 by N px moves it by the expected whole frames and /submit follows,
// a drop adds a keyframe at the drop frame, Delete removes the selected one, the remove control has
// a label and title, text >= the type floor and controls >= 24 px, at 1600x1000 and 496x790, in the
// dark and the light theme. /submit is the harness fake; nothing is rendered.
module.exports = PL => require('./paid-section.cjs')(PL, async () => { // lane p5-vid: kept FLUX/GMI logic on the paid fixture
  const SH = '[data-slot="shoot"] '
  const VUI = require('../lib/video-ui.cjs') // lane p5e-vid: keyframe lane selectors (icon buttons, no framed words)
  const W = SH + '[data-testid="fsh-work"] '
  const FR = 'minimax-h3-frames-v1', RF = 'minimax-h3-references-v1'
  const tap = sel => PL.page.click(sel, { timeout: 3000 }).catch(() => null)
  const choose = (sel, v) => require('./video-pick.cjs')(() => PL.page, '[data-slot="shoot"] ').choose(sel, v) // lane w10-video: Model + Mode
  const fillIn = (sel, v) => PL.page.fill(sel, v, { timeout: 3000 }).catch(() => null)
  const shot = async name => { await PL.vocabRecord(name); if (PL.SHOTS) { PL.fs.mkdirSync(PL.SHOTS, { recursive: true }); await PL.page.screenshot({ path: PL.path.join(PL.SHOTS, name + '.png') }) } }
  const frames = () => PL.page.evaluate(w => [...document.querySelectorAll(w + '[data-testid="fsh-kf-marker"]')].map(e => Number(e.dataset.frame)), W)
  const subs = () => PL.page.evaluate(() => window.__fake.shootSubmits.length)
  const errors0 = PL.errors.length

  await PL.page.setViewportSize({ width: 1600, height: 1000 })
  await PL.page.evaluate(() => {
    if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false }
    if (window.__fake) { window.__fake.shootJobs = {}; window.__fake.shootSubmits = [] }
  })
  PL.shootLive = true
  await PL.install('full')
  await PL.decideNoProject()
  await PL.page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
  await PL.page.evaluate(() => {
    window.__pickList = []
    window.hermesDesktop.selectPaths = async () => window.__pickList || []
    // Three distinct 16:9 stills, so a crop / the wrong picture shows in the measurements.
    const make = colour => { const c = document.createElement('canvas'); c.width = 160; c.height = 90; const g = c.getContext('2d'); g.fillStyle = colour; g.fillRect(0, 0, 160, 90); g.fillStyle = '#fff'; g.fillRect(70, 35, 20, 20); return c.toDataURL('image/png') }
    const urls = { open: make('#c0503a'), mid: make('#3a7fc0'), close: make('#5aa05a'), drop: make('#b08a2a') }
    window.hermesDesktop.readFileDataUrl = async p => urls[(String(p).match(/(open|mid|close|drop)/) || [])[1]] || urls.mid
    // w39-p4-sdk: previews read through ctx.files.readDataUrl inside a folder the person granted Continuo (Media ›
    // Add folder…); the person here granted D:/h3. A dropped picture has no location in the SDK: it is imported from
    // its bytes and staged for Video (the fake import answers a job per file name).
    window.__grants.push({ id: 'grant-h3', name: 'h3', path: 'D:/h3' })
    const S = window.__fake, prev = window.fakeRest
    S.kfImports = []
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}
      if (url === '/projects/image-producer/import') {
        S.kfImports.push({ file_name: body.file_name || null, path: body.path || null, bytes: body.data_b64 ? body.data_b64.length : 0 })
        const id = 'imgjob_' + (0xd0000 + S.kfImports.length).toString(16).padStart(32, '0')
        return { schema: 'studio.image-producer-operation/1', kind: 'image_import_result', owner_scope: body.owner_scope, operation_id: body.operation_id, image_producer_job_id: id, state: 'published', replayed: false, width: 160, height: 90, imported: { file_name: body.file_name }, render_spec: null }
      }
      return prev(url, opts)
    }
  })
  await choose(SH + '[data-testid="fsh-provider"]', 'comfyui-local'); await PL.page.waitForTimeout(500)
  await choose(SH + '[data-testid="fsh-target"]', FR); await PL.page.waitForTimeout(400)
  await fillIn(SH + '[data-testid="fsh-prompt-input"]', '[Shot 1] She turns from the window to the door.')
  await PL.page.evaluate(() => { window.__pickList = ['D:/h3/open.png', 'D:/h3/mid.png', 'D:/h3/close.png'] })
  await PL.page.locator(W + VUI.KF_ADD_IMAGES).first().click({ timeout: 3000 }).catch(() => null)
  await PL.page.waitForTimeout(700)
  PL.step(JSON.stringify(await frames()) === '[0,62,123]', `KF: three pictures spread over the 5 s take at frames 0 / 62 / 123 ${JSON.stringify(await frames())}`)

  // -- geometry, measured ------------------------------------------------------------------------
  const geo = () => PL.page.evaluate(w => {
    const q = s => document.querySelector(w + s), all = s => [...document.querySelectorAll(w + s)]
    const R = e => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height } }
    const hit = (a, b) => a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5
    const bar = q('[data-testid="fsh-kf-bar"]'), tl = q('[data-testid="fsh-kf-tl"]'), lane = q('[data-testid="fsh-kf-lane"]'), ruler = q('[data-testid="fsh-kf-ruler"]')
    if (!bar || !tl || !lane || !ruler) return null
    // Toolbar text boxes: every text node's own rect (Range), not the stretched flex boxes.
    const texts = []
    const walk = document.createTreeWalker(bar, NodeFilter.SHOW_TEXT)
    for (let n = walk.nextNode(); n; n = walk.nextNode()) if (n.textContent.trim()) { const rg = document.createRange(); rg.selectNodeContents(n); for (const r of rg.getClientRects()) texts.push({ t: n.textContent.trim(), l: r.left, r: r.right, t2: 0, b: r.bottom, ...{ t: r.top } }) }
    const labels = all('[data-testid="fsh-kf-rl"]').map(e => ({ text: e.textContent, ...R(e), lines: Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)), px: parseFloat(getComputedStyle(e).fontSize) }))
    const pins = all('.fsh-kf-pin').map(R)
    const T = R(tl), L = R(lane), RU = R(ruler)
    const overlaps = [...labels, ...pins].flatMap(m => texts.filter(x => hit(m, x)).map(x => x.t))
    const maxFrame = Number(q('input[aria-label$="position in frames"]').getAttribute('max'))
    const xOf = f => L.l + (f / maxFrame) * L.w
    // Owner mockup: a picture is centred on its frame, but never hangs outside the clip span
    // [lane left, lane right]: the first sits flush left at 0, the last flush right at the end.
    const placed = (f, w) => { const c = xOf(f); return c - w / 2 <= L.l ? { l: L.l, edge: 'start' } : c + w / 2 >= L.r ? { l: L.r - w, edge: 'end' } : { l: c - w / 2, edge: '' } }
    const cards = all('[data-testid="fsh-kf-marker"]').map(e => { const p = e.querySelector('.fsh-kf-pic img') || e.querySelector('.fsh-kf-pic'), c = e.querySelector('[data-testid="fsh-kf-cap"]'), img = e.querySelector('.fsh-kf-pic img'); const P = R(p); const want = placed(Number(e.dataset.frame), P.w); return { frame: Number(e.dataset.frame), cx: (P.l + P.r) / 2, h: P.h, w: P.w, P, want, dl: P.l - want.l, cap: c.textContent, capPx: parseFloat(getComputedStyle(c).fontSize), capCut: c.scrollWidth > c.clientWidth + 1, fit: img ? getComputedStyle(img).objectFit : null, title: e.title, inside: P.l >= T.l + 1 && P.r <= T.r - 1, inSpan: P.l >= L.l - 0.5 && P.r <= L.r + 0.5 } })
    const pinX = all('.fsh-kf-pin').map(e => { const r = e.getBoundingClientRect(); return (r.left + r.right) / 2 })
    const framesSorted = cards.map(c => c.frame).sort((a, b) => a - b)
    const slotEl = q('[data-testid="fsh-kf-slot"]')
    const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true })
    const rgba = c => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255] }
    const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
    const ratio = (fg, bg) => { const b = rgba(bg), f = rgba(fg), m = [0, 1, 2].map(i => f[i] * f[3] + b[i] * (1 - f[3])); const x = lum(m), y = lum(b); return Math.round(((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)) * 100) / 100 }
    const slot = slotEl ? (() => { const S = R(slotEl), cs = getComputedStyle(slotEl), icon = slotEl.querySelector('svg'); const air = Math.min(...cards.map(c => Math.max(c.P.l - S.r, S.l - c.P.r))); return { l: Math.round(S.l), r: Math.round(S.r), w: Math.round(S.w), h: Math.round(S.h), air: Math.round(air * 10) / 10, borderContrast: ratio(cs.borderLeftColor, cs.backgroundColor), solid: cs.borderLeftStyle === 'solid' && parseFloat(cs.borderLeftWidth) >= 1, border: cs.borderLeftColor, bg: cs.backgroundColor, iconColor: icon ? getComputedStyle(icon).color : null, iconW: icon ? Math.round(icon.getBoundingClientRect().width) : 0, inSpan: S.l >= L.l - 0.5 && S.r <= L.r + 0.5, hitsCard: cards.some(c => hit(S, c.P)), shown: cs.visibility !== 'hidden' && cs.display !== 'none' && parseFloat(cs.opacity) > 0.9 } })() : null
    const fi = q('input[aria-label$="position in frames"]'), fcs = getComputedStyle(fi)
    // Which style rules paint the Frame field's background (product .fw-input or the harness stub).
    const paint = []; for (const sh of document.styleSheets) { let rules; try { rules = sh.cssRules } catch { continue } for (const r of rules) { if (r.selectorText && r.style && r.style.background + r.style.backgroundColor && (() => { try { return fi.matches(r.selectorText) } catch { return false } })()) paint.push(r.selectorText.slice(0, 70) + ' => ' + (r.style.backgroundColor || r.style.background)) } }
    const frameField = { bg: fcs.backgroundColor, color: fcs.color, cls: fi.className, paint }
    const ctl = [...all('[data-testid="fsh-kf-bar"] button'), ...all('[data-testid="fsh-kf-chosen"] button'), ...all('[data-testid="fsh-kf-chosen"] input'), ...all('[data-testid="fsh-kf-slot"]')].filter(e => e.getClientRects().length).map(e => [e.getAttribute('aria-label') || e.textContent.trim(), Math.round(e.getBoundingClientRect().height)])
    const textPx = [...q('[data-testid="fsh-kf"]').querySelectorAll('*')].filter(e => e.tagName !== 'STYLE' && e.getClientRects().length && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())).map(e => [e.textContent.trim().slice(0, 20), parseFloat(getComputedStyle(e).fontSize)])
    const rm = q('[data-testid="fsh-kf-remove"]')
    return {
      rulerBelowBar: RU.t >= R(bar).b - 0.5, overlaps,
      firstLabelIn: labels.length ? labels[0].l >= T.l && labels[labels.length - 1].r <= T.r : false,
      labels: labels.map(x => [x.text, x.lines, Math.round(x.l), Math.round(x.r)]), oneLine: labels.every(x => x.lines === 1),
      cards: cards.map(c => ({ cap: c.cap, h: Math.round(c.h), edge: c.want.edge, dl: Math.round(c.dl * 10) / 10, inSpan: c.inSpan, inside: c.inside, cut: c.capCut, fit: c.fit })),
      minPic: Math.min(...cards.map(c => c.h)), maxDx: Math.max(...cards.map(c => Math.abs(c.dl))), allInside: cards.every(c => c.inside && c.inSpan), capCut: cards.some(c => c.capCut),
      firstFlush: cards.length ? Math.round((Math.min(...cards.map(c => c.P.l)) - L.l) * 10) / 10 : null, lastFlush: cards.length ? Math.round((L.r - Math.max(...cards.map(c => c.P.r))) * 10) / 10 : null,
      pinsOnFrames: pinX.length === framesSorted.length && framesSorted.every((f, i) => Math.abs(pinX[i] - xOf(f)) <= 1.5), slot, frameField,
      pinsAtFrames: pinX.length === framesSorted.length && framesSorted.every(f => pinX.some(x => Math.abs(x - xOf(f)) <= 1.5)),
      titles: cards.map(c => c.title.split('\n')[0]),
      remove: rm ? { label: rm.getAttribute('aria-label'), title: rm.title, text: rm.textContent.trim() } : null, removeIcon: Boolean(rm && rm.querySelector('svg')), removeGhost: Boolean(rm && rm.classList.contains('fw-btn-ghost') && rm.classList.contains('fw-btn-icon')),
      selected: all('[data-testid="fsh-kf-marker"]').findIndex(e => e.getAttribute('aria-pressed') === 'true') + 1,
      ctl, minCtl: Math.min(...ctl.map(c => c[1])), textPx: Math.min(...textPx.map(x => x[1])), smallText: textPx.filter(x => x[1] < window.__typeFloor),
      laneW: L.w, laneL: L.l, maxFrame, hscroll: document.documentElement.scrollWidth > innerWidth + 1
    }
  }, W)

  const LIGHT = ':root{--ui-base:#17171a;--ui-text-primary:#17171af0;--ui-text-secondary:#17171abd;--ui-text-tertiary:#17171a8a;--ui-text-quaternary:#17171a5c;--ui-stroke-primary:#b9bcc4;--ui-stroke-secondary:#cfd2d8;--ui-stroke-tertiary:#e1e3e8;--ui-bg-secondary:#eef0f4;--ui-bg-tertiary:#f3f4f7;--ui-bg-chrome:#f3f3f3;--ui-bg-sidebar:#fbfbfc;--ui-control-hover-background:#0053fd14;--ui-red:#cf2d56;--dt-primary-solid:#0053fd;--dt-ring:#0053fd}html,body,#root{background:#f3f3f3!important;color:#17171abd!important}'
  const theme = async light => {
    await PL.page.evaluate(([on, css]) => { let s = document.getElementById('kf-light'); if (on && !s) { s = document.createElement('style'); s.id = 'kf-light'; s.textContent = css; document.head.appendChild(s) } if (!on && s) s.remove() }, [light, LIGHT])
    await PL.page.waitForTimeout(150)
  }
  const sizes = [[1600, 1000, '1600'], [496, 790, '496']]
  const measured = {}
  for (const [w, h, size] of sizes) {
    await PL.page.setViewportSize({ width: w, height: h }); await PL.page.waitForTimeout(450)
    await PL.page.evaluate(w => { const e = document.querySelector(w + '[data-testid="fsh-kf"]'); if (e) e.scrollIntoView({ block: 'start' }) }, W); await PL.page.waitForTimeout(150)
    const g = await geo(); measured[size] = g
    console.log(`KF measure ${w}x${h}: ${JSON.stringify(g)}`)
    PL.step(g && g.rulerBelowBar && g.overlaps.length === 0, `KF ${w}x${h}: the ruler is its own row under the toolbar; no ruler label or pin overlaps toolbar text ${JSON.stringify(g && { below: g.rulerBelowBar, overlaps: g.overlaps })}`)
    PL.step(g && g.firstLabelIn && g.allInside && g.oneLine, `KF ${w}x${h}: first / last ruler labels and every picture sit fully inside the track; ruler labels are one line ${JSON.stringify(g && { labels: g.labels, inside: g.cards.map(c => c.inside) })}`)
    PL.step(g && g.minPic >= 72 && g.maxDx <= 1 && g.pinsOnFrames, `KF ${w}x${h}: every keyframe is its picture, >= 72 px tall, centred on its frame's x (+-1 px) unless that would hang outside the clip, and its ruler tick stays on its frame ${JSON.stringify(g && { cards: g.cards, pins: g.pinsOnFrames })}`)
    PL.step(g && g.firstFlush !== null && Math.abs(g.firstFlush) <= 1 && Math.abs(g.lastFlush) <= 1 && g.cards[0].edge === 'start' && g.cards[g.cards.length - 1].edge === 'end' && g.cards.every(c => c.inSpan), `KF ${w}x${h}: mockup: "First · 0" sits flush left at the clip start, "Last" flush right at its end; no picture hangs outside the clip span ${JSON.stringify(g && { firstGap: g.firstFlush, lastGap: g.lastFlush, edges: g.cards.map(c => c.edge) })}`)
    for (const light of [false, true]) {
      await theme(light)
      // lane p5e-vid (charter Video 11): the free cell is hidden at rest and shows while the pointer is over the lane.
      await PL.page.mouse.move(2, 2)
      const s0 = (await geo()).slot
      const tb = await PL.page.locator(W + '[data-testid="fsh-kf-track"]').boundingBox()
      await PL.page.mouse.move(tb.x + 2, tb.y + 2)
      const s = (await geo()).slot
      PL.step(s0 && !s0.shown, `KF ${w}x${h} ${light ? 'light' : 'dark'}: the "+" cell is hidden while the pointer is off the lane (no standing dashed box) ${JSON.stringify(s0)}`)
      PL.step(s && s.shown && s.solid && s.w >= 20 && s.h >= 72 && s.iconW >= 12 && s.inSpan && !s.hitsCard && s.air >= 6 && s.borderContrast >= 3, `KF ${w}x${h} ${light ? 'light' : 'dark'}: on hover the "+" picture cell is visible in the free stretch: >= 20 px wide, >= 72 px tall, solid (picture-shaped, p5e-vid), with its + icon, inside the clip span, >= 6 px clear of every picture (3 px past a selected one's outline), its dashes >= 3:1 on its background ${JSON.stringify(s)}`)
    }
    await theme(false)
    PL.step(g && JSON.stringify(g.cards.map(c => c.cap)) === '["First · 0","Guide · 62","Last · 123"]' && !g.capCut && g.cards.every(c => c.fit === 'cover'), `KF ${w}x${h}: the caption bar names the derived role and frame, uncut; the model crops, so the picture is cover-cropped ${JSON.stringify(g && g.cards.map(c => [c.cap, c.cut, c.fit]))}`)
    PL.step(g && g.titles.join('|') === 'D:/h3/open.png|D:/h3/mid.png|D:/h3/close.png', `KF ${w}x${h}: the path is only in the picture's tooltip ${JSON.stringify(g && g.titles)}`)
    PL.step(g && g.remove && g.remove.label === `Remove keyframe ${g.selected}` && g.remove.title === `Remove keyframe ${g.selected} (Delete)` && g.remove.text === '' && g.removeIcon && g.removeGhost, `KF ${w}x${h}: the remove control is a ghost icon button (no word, no red outline; p5e-vid) with a label and a title naming Delete ${JSON.stringify(g && g.remove)}`)
    PL.step(g && g.textPx >= __typeFloor && g.minCtl >= 24 && !g.hscroll, `KF ${w}x${h}: text >= ${__typeFloor} px, every control (frame field included) >= 24 px, no horizontal scroll ${JSON.stringify(g && { minText: g.textPx, small: g.smallText, minCtl: g.minCtl, ctl: g.ctl, hscroll: g.hscroll })}`)
    for (const light of [false, true]) { await theme(light); await shot(`kf-frames-${light ? 'light' : 'dark'}-${size}`) }
    await theme(false)
  }
  // Light theme: the same text keeps AA contrast against its own background (tokens, no fixed colours).
  await theme(true)
  const lightC = await PL.page.evaluate(w => {
    // Any computed colour (rgb, color(srgb), oklch, color-mix) through a 1x1 canvas, alpha kept.
    const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true })
    const parse = c => { if (!c || c === 'transparent') return [0, 0, 0, 0]; cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255] }
    const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
    const over = (t, u) => [0, 1, 2].map(i => t[i] * t[3] + u[i] * (1 - t[3]))
    const bgOf = el => { const layers = []; for (let n = el; n; n = n.parentElement) { const b = parse(getComputedStyle(n).backgroundColor); if (b && b[3] > 0) { layers.push(b); if (b[3] >= 1) break } } let base = [243, 243, 243]; for (const l of layers.reverse()) base = over(l, base); return base }
    const els = [...document.querySelectorAll(w + '[data-testid="fsh-kf"] *')].filter(e => e.tagName !== 'STYLE' && e.getClientRects().length && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && !(e.closest('button') && e.closest('button').disabled))
    return els.map(e => { const bg = bgOf(e), fg = over(parse(getComputedStyle(e).color), bg); const a = lum(fg), b = lum(bg); return [e.textContent.trim().slice(0, 18), Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100] }).filter(x => x[1] < 4.5)
  }, W)
  // The Frame field reads black in the light screenshots. That is the harness's stub input rule
  // (film-suite-page-live.cjs: #root input:not(.fw *:not(.fsh-work *)) {background:#1f2225}), which
  // outranks the product's .fw-input. Without that one stub rule the product paints the field from
  // its tokens: the light sidebar background, dark text, like the other light inputs.
  const field = await PL.page.evaluate(w => {
    const fi = document.querySelector(w + 'input[aria-label$="position in frames"]')
    const before = getComputedStyle(fi).backgroundColor
    let sheet = null, index = -1, text = ''
    for (const sh of document.styleSheets) { let rules; try { rules = sh.cssRules } catch { continue } for (let i = 0; i < rules.length; i += 1) { const r = rules[i]; if (r.selectorText && r.selectorText.startsWith('#root textarea:not(.fim-pwrap textarea)') && fi.matches(r.selectorText)) { sheet = sh; index = i; text = r.cssText } } }
    if (!sheet) return { before, stub: false }
    sheet.deleteRule(index)
    const cs = getComputedStyle(fi), product = { bg: cs.backgroundColor, color: cs.color }
    sheet.insertRule(text, index)
    return { before, stub: true, product, sidebar: getComputedStyle(document.querySelector(w + '[data-testid="fsh-kf-tl"]')).backgroundColor }
  }, W)
  await theme(false)
  PL.step(field.stub && field.before === 'rgb(31, 34, 37)' && field.product.bg === field.sidebar && field.product.bg === 'rgb(251, 251, 252)' && /^rgba?\(23, 23, 26/.test(field.product.color), `KF light theme: the black Frame field is the harness stub input rule; the product's .fw-input paints it light (the track's sidebar token) with dark text ${JSON.stringify(field)}`)
  PL.step(lightC.length === 0, `KF light theme: every track text keeps >= 4.5:1 contrast on its own background ${JSON.stringify(lightC.slice(0, 6))}`)

  // -- drag keyframe 2 by N px: whole frames, snap only near seconds / ends ------------------------
  await PL.page.setViewportSize({ width: 1600, height: 1000 }); await PL.page.waitForTimeout(400)
  const g0 = await geo()
  const pxPerFrame = g0.laneW / g0.maxFrame
  const card2 = PL.page.locator(W + '[data-testid="fsh-kf-marker"]').nth(1)
  const b2 = await card2.boundingBox()
  const N = Math.round(10 * pxPerFrame) // 10 frames: 62 -> 72 = 3 s exactly is a snap target, so aim at 62 + 10 = 72 -> 72
  const dragBy = async (dx, alt) => { const x = b2.x + b2.width / 2, y = b2.y + 20; await PL.page.mouse.move(x, y); await PL.page.mouse.down(); if (alt) await PL.page.keyboard.down('Alt'); for (let i = 1; i <= 6; i += 1) await PL.page.mouse.move(x + (dx * i) / 6, y); await PL.page.mouse.up(); if (alt) await PL.page.keyboard.up('Alt'); await PL.page.waitForTimeout(250) }
  const N2 = Math.round(-7 * pxPerFrame)
  await dragBy(N2, true)
  const f1 = await frames()
  const want1 = Math.round(62 + N2 / pxPerFrame)
  PL.step(f1[1] === want1 && Number.isInteger(f1[1]), `KF: dragging keyframe 2 by ${N2} px (Alt, ${pxPerFrame.toFixed(2)} px per frame) moves it to whole frame ${want1} ${JSON.stringify(f1)}`)
  await PL.page.keyboard.press('Control+z'); await PL.page.waitForTimeout(250)
  const fU = await frames()
  const b2u = await card2.boundingBox()
  Object.assign(b2, b2u)
  await dragBy(N, false)
  const f2 = await frames()
  PL.step(JSON.stringify(fU) === '[0,62,123]' && f2[1] === 72, `KF: Ctrl+Z puts it back at 62; dragging ${N} px without Alt lands on whole frame 72 (3 s, a snap point) ${JSON.stringify({ undo: fU, drag: f2 })}`)
  const n0 = await subs()
  await PL.page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, SH, { timeout: 5000 }).catch(() => {}) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
  await tap(SH + '[data-testid="fsh-generate"]')
  await PL.page.waitForFunction(k => window.__fake.shootSubmits.length > k, n0, { timeout: 8000 }).catch(() => {})
  const sent = await PL.page.evaluate(() => { const a = window.__fake.shootSubmits; return a[a.length - 1] || null })
  PL.step(sent && JSON.stringify(sent.args.keyframes) === JSON.stringify([{ source: 'D:/h3/open.png', frame: 0 }, { source: 'D:/h3/mid.png', frame: 72 }, { source: 'D:/h3/close.png', frame: 123 }]), `KF: the /submit keyframes follow the drag (frame 72) ${JSON.stringify(sent && sent.args.keyframes)}`)
  await PL.page.waitForTimeout(600)
  await tap(SH + '[data-testid="fsh-work-toggle"] [data-view="editor"]'); await PL.page.waitForTimeout(300)

  // -- drop a picture onto the track at a frame ---------------------------------------------------
  const g1 = await geo()
  const dropFrame = 96
  const dropX = g1.laneL + (dropFrame / g1.maxFrame) * g1.laneW
  const trackBox = await PL.page.locator(W + '[data-testid="fsh-kf-track"]').boundingBox()
  const dt = await PL.page.evaluateHandle(() => { const d = new DataTransfer(); d.items.add(new File([new Uint8Array([137, 80, 78, 71])], 'drop.png', { type: 'image/png' })); return d })
  for (const type of ['dragenter', 'dragover', 'drop']) await PL.page.dispatchEvent(W + '[data-testid="fsh-kf-track"]', type, { dataTransfer: dt, clientX: dropX, clientY: trackBox.y + trackBox.height - 6 })
  await PL.page.waitForTimeout(400)
  const f3 = await PL.page.evaluate(w => [...document.querySelectorAll(w + '[data-testid="fsh-kf-marker"]')].map(e => [Number(e.dataset.frame), e.dataset.source]), W)
  // w39-p4-sdk: the drop imports the picture's bytes once (no path) and stages it; the keyframe holds the staged path.
  const staged = sha => 'C:/Users/artist/AppData/Local/hermes/film-suite/prepared/opening-frames/' + sha + '.png'
  const kfJob = n => 'imgjob_' + (0xd0000 + n).toString(16).padStart(32, '0'), shaOf = id => (id.slice(7) + id.slice(7)).slice(0, 64)
  const imp3 = await PL.page.evaluate(() => window.__fake.kfImports.slice())
  PL.step(imp3.length === 1 && imp3[0].file_name === 'drop.png' && !imp3[0].path && imp3[0].bytes > 0 && JSON.stringify(f3) === JSON.stringify([[0, 'D:/h3/open.png'], [72, 'D:/h3/mid.png'], [96, staged(shaOf(kfJob(1)))], [123, 'D:/h3/close.png']]), `KF: dropping a picture on the track at x = frame ${dropFrame} imports it (bytes, once), stages it for Video and adds a keyframe there ${JSON.stringify({ imp3, f3 })}`)
  const sel3 = await PL.page.evaluate(w => { const e = document.querySelector(w + '[data-testid="fsh-kf-marker"][aria-pressed="true"]'); return e ? Number(e.dataset.frame) : null }, W)

  // -- Delete removes the selected keyframe -------------------------------------------------------
  await PL.page.locator(W + '[data-testid="fsh-kf-marker"]').nth(2).focus()
  await PL.page.keyboard.press('Delete'); await PL.page.waitForTimeout(250)
  const f4 = await frames()
  PL.step(sel3 === 96 && JSON.stringify(f4) === '[0,72,123]', `KF: the dropped keyframe is selected; Delete removes the selected keyframe ${JSON.stringify({ selected: sel3, after: f4 })}`)
  await PL.page.keyboard.press('Control+z'); await PL.page.waitForTimeout(250)
  PL.step(JSON.stringify(await frames()) === '[0,72,96,123]', `KF: Ctrl+Z brings the deleted keyframe back ${JSON.stringify(await frames())}`)

  // -- the "+" slot adds a keyframe at its frame ---------------------------------------------------
  const slot = await PL.page.evaluate(w => { const e = document.querySelector(w + '[data-testid="fsh-kf-slot"]'); return e ? { frame: Number(e.dataset.frame), label: e.getAttribute('aria-label'), title: e.title } : null }, W)
  await PL.page.evaluate(() => { window.__pickList = ['D:/h3/drop.png'] })
  await tap(W + '[data-testid="fsh-kf-slot"]'); await PL.page.waitForTimeout(400)
  const f5 = await frames()
  PL.step(slot && slot.frame > 0 && slot.frame < 72 && f5.includes(slot.frame) && f5.length === 5 && /^Add a keyframe at frame \d+/.test(slot.label), `KF: the empty "+" slot sits in the widest gap and adds a keyframe at its frame ${JSON.stringify({ slot, after: f5 })}`)

  // -- a drop on the frame of an empty keyframe fills it (no second keyframe beside it) --------------
  await PL.page.locator(W + VUI.KF_ADD).first().click({ timeout: 3000 }).catch(() => null); await PL.page.waitForTimeout(250)
  const empty = await PL.page.evaluate(w => { const e = [...document.querySelectorAll(w + '[data-testid="fsh-kf-marker"]')].find(x => !x.dataset.source); return e ? Number(e.dataset.frame) : null }, W)
  const n6 = (await frames()).length
  const g6 = await geo()
  const dt6 = await PL.page.evaluateHandle(() => { const d = new DataTransfer(); d.items.add(new File([new Uint8Array([137, 80, 78, 71])], 'drop.png', { type: 'image/png' })); return d })
  const tb6 = await PL.page.locator(W + '[data-testid="fsh-kf-track"]').boundingBox()
  for (const type of ['dragenter', 'dragover', 'drop']) await PL.page.dispatchEvent(W + '[data-testid="fsh-kf-track"]', type, { dataTransfer: dt6, clientX: g6.laneL + (empty / g6.maxFrame) * g6.laneW, clientY: tb6.y + tb6.height - 6 })
  await PL.page.waitForTimeout(400)
  const f6 = await PL.page.evaluate(w => [...document.querySelectorAll(w + '[data-testid="fsh-kf-marker"]')].map(e => [Number(e.dataset.frame), e.dataset.source]), W)
  const imp6 = await PL.page.evaluate(() => window.__fake.kfImports.length)
  PL.step(empty !== null && imp6 === 2 && f6.length === n6 && f6.some(([f, s]) => f === empty && s === staged(shaOf(kfJob(2)))) && f6.every(([, s]) => s), `KF: a picture dropped on an empty keyframe's frame fills that keyframe (no new one beside it) ${JSON.stringify({ empty, before: n6, imports: imp6, after: f6 })}`)

  // -- Bin hint names only this model's places -----------------------------------------------------
  // w3-video: the Bin is gone; the keyframe lane under the viewer carries the same hint as its tooltip.
  // Lane p6-vid (VID-092): the overview row is hidden while the editor is open; the open track carries the hint.
  const hint = await PL.page.evaluate(s => { const e = document.querySelector(s + '[data-testid="fsh-lane-keys"]') || document.querySelector(s + '[data-testid="fsh-work"]:not([hidden]) [data-testid="fsh-kf-track"]'); return e ? e.title : null }, SH)
  PL.step(hint === 'Pictures: the keyframe track', `KF: the keyframe lane's hint names only the Frames model's place for pictures ${JSON.stringify(hint)}`)

  // -- References: every picture is a guide --------------------------------------------------------
  await choose(SH + '[data-testid="fsh-target"]', RF); await PL.page.waitForTimeout(400)
  const caps = await PL.page.evaluate(w => [...document.querySelectorAll(w + '[data-testid="fsh-kf-cap"]')].map(e => e.textContent), W)
  PL.step(caps.length >= 4 && caps.every(c => /^Guide · \d+$/.test(c)), `KF References: every picture on the track is a guide ${JSON.stringify(caps)}`)
  for (const [w, h, size] of sizes) { await PL.page.setViewportSize({ width: w, height: h }); await PL.page.waitForTimeout(350); await shot(`kf-references-dark-${size}`) }

  // -- FLUX 3 uses the same track (ruler in its own row, numbered pictures, per-row fit) --------
  await PL.page.setViewportSize({ width: 1600, height: 1000 }); await PL.page.waitForTimeout(300)
  await choose(SH + '[data-testid="fsh-provider"]', 'flux3-managed'); await PL.page.waitForTimeout(500)
  await tap(SH + '[data-mode="keyframes_to_video"]'); await PL.page.waitForTimeout(400)
  await PL.page.evaluate(() => { window.__pickList = ['D:/h3/open.png', 'D:/h3/close.png'] })
  await PL.page.locator(W + VUI.KF_ADD_IMAGES).first().click({ timeout: 3000 }).catch(() => null)
  await PL.page.waitForTimeout(600)
  for (const [w, h, size] of sizes) {
    await PL.page.setViewportSize({ width: w, height: h }); await PL.page.waitForTimeout(400)
    await PL.page.evaluate(w => { const e = document.querySelector(w + '[data-testid="fsh-kf"]'); if (e) e.scrollIntoView({ block: 'start' }) }, W); await PL.page.waitForTimeout(150)
    const g = await geo()
    // Design change w35-ui item 8 (critic #1, not a weakened check): 8 pictures crowded on frames 96-123 used to lie on top of
    // each other (centred, overlapping, the top one stealing clicks); now they sit side by side, so a crowded card is
    // pushed off its frame's centre; W35Crit 8 proves no overlap and own-centre hits. (This step was red on install-139 by
    // maxDx 364: the cards sat on each other.)
    PL.step(g && g.rulerBelowBar && g.overlaps.length === 0 && g.firstLabelIn && g.allInside && g.oneLine && g.minPic >= 72 && g.minCtl >= 24 && g.textPx >= __typeFloor && !g.hscroll,
      `KF FLUX ${w}x${h}: the same track: ruler row, nothing overlaps or is cut, pictures >= 72 px on their frames, controls >= 24 px ${JSON.stringify(g && { caps: g.cards.map(c => c.cap), overlaps: g.overlaps, labels: g.labels, minPic: g.minPic, maxDx: g.maxDx, minCtl: g.minCtl, allInside: g.allInside, pins: g.pinsAtFrames, first: g.firstLabelIn, oneLine: g.oneLine, cards: g.cards.map(c => [c.inside, c.inSpan]) })}`)
    await shot(`kf-flux-dark-${size}`)
  }
  await PL.page.setViewportSize({ width: 1600, height: 1000 })

  // -- w39-p4-fix: Crop / Pad of a picture the page cannot read itself -------------------------------------------------
  // Without the desktop bridge the page reads a picture only inside a folder the artist granted (ctx.files, 16 MiB at
  // most). E:/elsewhere is in no granted folder; D:/h3/huge-square.png lies in the granted D:/h3 but is over the host's
  // 16 MiB (the host refuses the read). Both lie in the project's approved folders, which the plugin's own
  // POST /media/thumb reads: a 384 px preview, and with reframe the picture up to 2048 px (never scaled up; the fake
  // answers 400 px, the picture's own size). G:/broken/square.png previews but its reframe read fails.
  // A fresh Video page (the track above holds more keyframes than a 5 s FLUX take allows): FLUX 3, Keyframes, one 16:9
  // still in the granted D:/h3 and the two squares.
  await PL.page.evaluate(() => {
    if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false }
    if (window.__fake) { window.__fake.shootJobs = {}; window.__fake.shootSubmits = [] }
  })
  await PL.install('full')
  await PL.decideNoProject()
  await PL.page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
  await PL.page.evaluate(() => {
    const S = window.__fake, prev = window.fakeRest
    S.kfThumbs = []
    window.__pickList = []
    window.hermesDesktop.selectPaths = async () => window.__pickList || []
    const wide = () => { const c = document.createElement('canvas'); c.width = 160; c.height = 90; const g = c.getContext('2d'); g.fillStyle = '#c0503a'; g.fillRect(0, 0, 160, 90); return c.toDataURL('image/png') }
    window.hermesDesktop.readFileDataUrl = async p => (/open\.png$/.test(String(p)) ? wide() : '')
    if (!window.__grants.some(g => g.path === 'D:/h3')) window.__grants.push({ id: 'grant-h3', name: 'h3', path: 'D:/h3' })
    const square = n => { const c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d'); g.fillStyle = '#7a3ac0'; g.fillRect(0, 0, n, n); g.fillStyle = '#fff'; g.fillRect(n / 4, n / 4, n / 2, n / 2); return c.toDataURL('image/jpeg') }
    window.fakeRest = async (url, opts = {}) => {
      const b = opts.body || {}
      if (url === '/media/thumb' && /^(E:\/elsewhere\/|G:\/broken\/|D:\/h3\/huge-)/.test(String(b.path))) {
        S.kfThumbs.push({ path: b.path, size: b.size, reframe: Boolean(b.reframe), format: b.format })
        if (b.reframe && /^G:\/broken\//.test(b.path)) { const e = new Error('404: {"error":"thumbnail unavailable"}'); e.statusCode = 404; throw e }
        return { data_url: square(Math.min(400, b.size || 256)) }
      }
      return prev(url, opts)
    }
  })
  const dimsOf = url => PL.page.evaluate(u => new Promise(res => { if (!/^data:image\//.test(String(u))) return res(null); const i = new Image(); i.onload = () => res([i.naturalWidth, i.naturalHeight]); i.onerror = () => res(null); i.src = u }), url)
  const pickFit = async (source, label) => {
    await PL.page.locator(W + `[data-testid="fsh-kf-marker"][data-source="${source}"]`).first().click({ timeout: 3000 }).catch(() => null)
    // That keyframe is the selected one and its inspector offers the fit (lane w39-p4-fix2: conditions, not time).
    await PL.page.waitForFunction(([w, s, l]) => { const m = [...document.querySelectorAll(w + '[data-testid="fsh-kf-marker"]')].find(e => e.dataset.source === s); const c = document.querySelector(w + '[data-testid="fsh-kf-chosen"]'); return Boolean(m && m.getAttribute('aria-pressed') === 'true' && c && [...c.querySelectorAll('button')].some(b => b.textContent.trim() === l && !b.disabled)) }, [W, source, label], { timeout: 3000 }).catch(() => {})
    const opt = PL.page.locator(W + '[data-testid="fsh-kf-chosen"]').getByText(label, { exact: true }).first()
    const clicked = await opt.click({ timeout: 3000 }).then(() => true).catch(() => false)
    await PL.page.waitForFunction(([w, l]) => { const c = document.querySelector(w + '[data-testid="fsh-kf-chosen"]'); return Boolean(c && [...c.querySelectorAll('button')].some(b => b.textContent.trim() === l && b.getAttribute('aria-pressed') === 'true')) }, [W, label], { timeout: 3000 }).catch(() => {})
    const insp = await PL.page.evaluate(w => { const e = document.querySelector(w + '[data-testid="fsh-kf-chosen"]'); return e ? e.innerText.replace(/\s+/g, ' ') : null }, W)
    ;(PL.__kfFit = PL.__kfFit || []).push({ source, label, clicked, insp })
  }
  const genState = () => PL.page.evaluate(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); const w = document.querySelector(s + '[data-testid="fsh-generate-why"]'); return { off: Boolean(g && (g.disabled || g.getAttribute('aria-disabled') === 'true')), why: w ? w.textContent : '', title: g ? g.title : '' } }, SH)
  await choose(SH + '[data-testid="fsh-provider"]', 'flux3-managed')
  await PL.page.waitForSelector(SH + '[data-mode="keyframes_to_video"]', { timeout: 3000 }).catch(() => null)
  await tap(SH + '[data-mode="keyframes_to_video"]')
  await PL.page.waitForFunction(s => { const b = document.querySelector(s + '[data-mode="keyframes_to_video"]'); return Boolean(b && b.getAttribute('aria-pressed') === 'true' && document.querySelector(s + '[data-testid="fsh-kf"]')) }, SH, { timeout: 3000 }).catch(() => {})
  await fillIn(SH + '[data-testid="fsh-prompt-input"]', 'A wide still and two squares, slow push-in.')
  // The output frame the artist's way: the 16:9 still first, then the track's own suggestion "Use 16:9".
  await PL.page.evaluate(() => { window.__pickList = ['D:/h3/open.png'] })
  await PL.page.locator(W + VUI.KF_ADD_IMAGES).first().click({ timeout: 3000 }).catch(() => null)
  // The still is on the track and measured: the track offers its own ratio.
  await PL.page.waitForFunction(w => [...document.querySelectorAll(w + '[data-testid="fsh-kf-marker"]')].some(e => e.dataset.source === 'D:/h3/open.png') && [...document.querySelectorAll(w + 'button')].some(b => b.textContent.trim() === 'Use 16:9'), W, { timeout: 5000 }).catch(() => {})
  const use169 = await PL.page.locator(W).getByText('Use 16:9', { exact: true }).first().click({ timeout: 3000 }).then(() => true).catch(() => false)
  await PL.page.waitForFunction(w => ![...document.querySelectorAll(w + 'button')].some(b => b.textContent.trim() === 'Use 16:9'), W, { timeout: 3000 }).catch(() => {})
  await PL.page.evaluate(() => { window.__pickList = ['E:/elsewhere/square.png', 'D:/h3/huge-square.png'] })
  await PL.page.locator(W + VUI.KF_ADD_IMAGES).first().click({ timeout: 3000 }).catch(() => null)
  await PL.page.waitForFunction(w => { const s = [...document.querySelectorAll(w + '[data-testid="fsh-kf-marker"]')].map(e => e.dataset.source); return s.includes('E:/elsewhere/square.png') && s.includes('D:/h3/huge-square.png') }, W, { timeout: 5000 }).catch(() => {})
  await pickFit('E:/elsewhere/square.png', 'Crop')
  await pickFit('D:/h3/huge-square.png', 'Pad')
  await PL.page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, SH, { timeout: 8000 }).catch(() => {})
  const gs1 = await genState()
  const nR = await subs()
  await tap(SH + '[data-testid="fsh-generate"]')
  await PL.page.waitForFunction(k => window.__fake.shootSubmits.length > k, nR, { timeout: 8000 }).catch(() => {})
  const sentR = await PL.page.evaluate(k => { const a = window.__fake.shootSubmits; return a.length > k ? a[a.length - 1] : null }, nR)
  const kfR = sentR && sentR.args ? (sentR.args.input_images || []) : []
  const srcR = sentR ? (sentR.keyframeSources || sentR.keyframe_sources || null) : null
  const imgs = kfR.map(v => (/^data:/.test(String(v)) ? 'data:' : String(v)))
  // The two squares are the only stills that need a bake (the 16:9 pictures go as they are): Crop gives 400x225, Pad 711x400.
  const baked = []; for (const v of kfR) if (/^data:/.test(String(v))) baked.push(JSON.stringify(await dimsOf(v)))
  baked.sort()
  const dimE = baked.includes('[400,225]') ? [400, 225] : null, dimH = baked.includes('[711,400]') ? [711, 400] : null
  const thumbsR = await PL.page.evaluate(() => window.__fake.kfThumbs.filter(t => t.reframe).map(t => [t.path, t.size, t.format]))
  PL.step(sentR && kfR.length === 3 && kfR.includes('D:/h3/open.png') && !kfR.includes('E:/elsewhere/square.png') && !kfR.includes('D:/h3/huge-square.png') && kfR.filter(v => /^data:image\/jpeg;/.test(String(v))).length === 2
    && JSON.stringify(baked) === '["[400,225]","[711,400]"]'
    && JSON.stringify(thumbsR.map(t => t[0]).sort()) === '["D:/h3/huge-square.png","E:/elsewhere/square.png"]' && thumbsR.every(t => t[1] === 2048 && t[2] === 'data_url'),
  `KF w39-p4-fix: Crop on a picture outside every granted folder and Pad on one over 16 MiB are baked from the plugin's /media/thumb (reframe, 2048 px asked, the picture's own 400 px used): the submit sends two 16:9 JPEG stills (Crop 400x225, Pad 711x400), never the unframed paths ${JSON.stringify({ use169, gen: gs1, images: imgs, sources: srcR, baked, dimE, dimH, thumbs: thumbsR, picks: PL.__kfFit, allThumbs: await PL.page.evaluate(() => window.__fake.kfThumbs) })}`)
  // The take went out and Video shows it: the Show switch is there to go back to the editor.
  await PL.page.waitForSelector(SH + '[data-testid="fsh-work-toggle"] [data-view="editor"]', { timeout: 5000 }).catch(() => null)
  await tap(SH + '[data-testid="fsh-work-toggle"] [data-view="editor"]')
  await PL.page.waitForFunction(([s, w, a]) => { const b = document.querySelector(s + '[data-testid="fsh-work-toggle"] [data-view="editor"]'); return Boolean(b && b.getAttribute('aria-pressed') === 'true' && document.querySelector(w + a)) }, [SH, W, VUI.KF_ADD_IMAGES], { timeout: 3000 }).catch(() => {})
  // A picture whose framing cannot be made: Generate is off with the reason; nothing is sent; As-is sends the picture.
  await PL.page.evaluate(() => { window.__pickList = ['G:/broken/square.png'] })
  await PL.page.locator(W + VUI.KF_ADD_IMAGES).first().click({ timeout: 3000 }).catch(() => null)
  await PL.page.waitForFunction(w => [...document.querySelectorAll(w + '[data-testid="fsh-kf-marker"]')].some(e => e.dataset.source === 'G:/broken/square.png'), W, { timeout: 5000 }).catch(() => {})
  await pickFit('G:/broken/square.png', 'Crop')
  // The Crop's bake is answered: Generate's state is final (no longer "Reframing stills…"; the line is the block, or
  // Generate is on).
  await PL.page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); const w = document.querySelector(s + '[data-testid="fsh-generate-why"]'); const why = w ? w.textContent : ''; return Boolean(g) && why !== 'Reframing stills…' && (why !== '' || !(g.disabled || g.getAttribute('aria-disabled') === 'true')) }, SH, { timeout: 8000 }).catch(() => {})
  const order = await PL.page.evaluate(w => [...document.querySelectorAll(w + '[data-testid="fsh-kf-marker"]')].map(e => [Number(e.dataset.frame), e.dataset.source || '']).sort((a, b) => a[0] - b[0]).map(x => x[1]), W)
  const nth = order.indexOf('G:/broken/square.png') + 1
  const gs2 = await genState()
  const nB = await subs()
  // Settled after the click: either something went out (sent or queued), or the click reached a Generate that is off
  // (its handler swallows it) and two frames have painted since.
  const pB = await PL.page.evaluate(s => { window.__kfGenClicks = 0; const g = document.querySelector(s + '[data-testid="fsh-generate"]'); if (g && !g.__kfSeen) { g.__kfSeen = true; g.addEventListener('click', () => { window.__kfGenClicks++ }, true) } return ((window.__storage.console || {}).pending || []).length }, SH)
  await PL.page.click(SH + '[data-testid="fsh-generate"]', { timeout: 3000, force: true }).catch(() => null)
  await PL.page.waitForFunction(([s, k, p]) => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); const off = Boolean(g && (g.disabled || g.getAttribute('aria-disabled') === 'true')); return window.__fake.shootSubmits.length > k || ((window.__storage.console || {}).pending || []).length > p || (off && window.__kfGenClicks > 0) }, [SH, nB, pB], { timeout: 8000 }).catch(() => {})
  await PL.page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
  const nB2 = await subs()
  const want = `Keyframe ${nth} cannot be cropped to 16:9: its picture could not be read.`
  PL.step(nth > 0 && gs2.off && gs2.why === want && gs2.title === 'Generate · ' + want && nB2 === nB,
    `KF w39-p4-fix: a Crop that cannot be made (the picture's reframe read fails) turns Generate off with "${want}" and sends nothing ${JSON.stringify({ gen: gs2, sent: nB2 - nB, order })}`)
  await pickFit('G:/broken/square.png', 'As-is')
  await PL.page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, SH, { timeout: 8000 }).catch(() => {})
  const gs3 = await genState()
  await tap(SH + '[data-testid="fsh-generate"]')
  // The take waits in the queue while the one above still runs: the queued entry holds exactly the args it will send.
  await PL.page.waitForFunction(k => window.__fake.shootSubmits.length > k || ((window.__storage.console || {}).pending || []).length > 0, nB2, { timeout: 8000 }).catch(() => {})
  const sentB = await PL.page.evaluate(k => { const a = window.__fake.shootSubmits; if (a.length > k) return a[a.length - 1]; const q = (window.__storage.console || {}).pending || []; return q.length ? q[q.length - 1] : null }, nB2)
  PL.step(!gs3.off && sentB && (sentB.args.input_images || []).includes('G:/broken/square.png'), `KF w39-p4-fix: As-is on that keyframe lifts the block and sends its picture untouched ${JSON.stringify({ gen: gs3, images: sentB && (sentB.args.input_images || []).map(v => (/^data:/.test(String(v)) ? 'data:' : v)) })}`)
  // Settled before the error count: the page has painted twice after the last take was recorded.
  await PL.page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
  PL.step(PL.errors.length === errors0, `KF: no page errors ${JSON.stringify(PL.errors.slice(errors0, errors0 + 3))}`)
})
