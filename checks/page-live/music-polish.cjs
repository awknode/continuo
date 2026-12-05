'use strict'
// Page-live section Music part 13 (lane fs-music5): the orchestrator's review of fs-music4's light/dark shots.
//  1+2 marker flags have their own row (no flag box touches a time or bar label) and show the list's text
//  7   every marker is a thin line through section lane, flag strip and waveform, distinct from IN / OUT
//  3   light theme: the Tempo & meter header toggle is not a dark box, text after OUT >= 4.5:1, the waveform
//      >= 3:1 against its lane (screenshot pixels); dark measured first and cropped for a pixel diff vs 2662cfc
//  4   with "Use detected" the meter selects and the Bar 1 field show the detected values, greyed
//  5   half tempo reads x1/2 (the Fix row's family), not a 12 px division sign
//  6   the Bar 1 handle says "Bar 1" and its flag sits clear of the IN line
module.exports = (PL, { SH, MT, boot, pick, toBpm, setRange }) => async () => {
  const path = require('path')
  const { PNG } = require(path.join(require('../../tools/node-packages.cjs').checkModules(), 'pngjs'))
  const THEMES = require('./music-themes.cjs')
  const PRJ = { project_id: 'prj_' + '5'.repeat(32), name: 'Night Drive', revision: 1, approved_roots: ['C:/music'] }
  const MARKERS = [
    { id: 'music:bbbbbbbbbbbb:cue1', frame: 96, duration_frames: 0, name: 'Cue 1', note: '', kind: 'music', color: '', shot_id: null, by: 'artist' },
    { id: 'music:bbbbbbbbbbbb:m1', frame: 192, duration_frames: 0, name: 'Marker 1', note: '', kind: 'music', color: '', shot_id: null, by: 'artist' },
    { id: 'music:bbbbbbbbbbbb:m2', frame: 480, duration_frames: 0, name: 'Drop', note: '', kind: 'music', color: '', shot_id: null, by: 'hermes' },
    { id: 'music:bbbbbbbbbbbb:m3', frame: 624, duration_frames: 0, name: 'Second chorus build-up', note: '', kind: 'music', color: '', shot_id: null, by: 'artist' }]
  // Changed by w17-ainspb item 1: the stand-in for the host's SDK Button skips the suite's own fw- controls, as the harness's
  // THEME stand-in does (film-suite-page-live.cjs: :not([class*="fw-"])); the inspector's Tempo head is a .fw-sec-h, not an SDK Button.
  const paint = mode => PL.page.evaluate(vars => { let st = document.getElementById('music-theme'); if (!st) { st = document.createElement('style'); st.id = 'music-theme'; document.head.appendChild(st) }
    st.textContent = ':root{' + Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';') + '}html,body,#root{background:' + vars['--ui-bg-chrome'] + '!important;color:' + vars['--ui-text-secondary'] + '!important}' +
      '#root button:not([class*="fim-"]):not([class*="mpro-"]):not([class*="fmu-"]):not([class*="fw-"]),#root .seg button[aria-pressed=true],#root input:not([type=checkbox]):not([type=range]),#root select:not(.mti-select){background:var(--ui-bg-tertiary)!important;color:var(--ui-text-primary)!important;border-color:var(--ui-stroke-secondary)!important}' +
      '#root .seg{background:var(--ui-bg-secondary)!important}#root button[data-variant=ghost]{background:transparent!important}' }, THEMES[mode])
  // Contrast of every text against what is actually behind it: the composited backgrounds up the tree, and the
  // OUT shade when it is stacked above the text (a lower z) or below it (the text keeps its ink).
  const measure = () => PL.page.evaluate(s => {
    const parse = c => { if (!c || c === 'transparent') return { r: 0, g: 0, b: 0, a: 0 }
      let m = /rgba?\(([^)]+)\)/.exec(c); if (m) { const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 } }
      m = /color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.e-]+))?\)/.exec(c); if (m) return { r: m[1] * 255, g: m[2] * 255, b: m[3] * 255, a: m[4] === undefined ? 1 : Number(m[4]) }
      return null }
    const over = (t, u) => ({ r: t.r * t.a + u.r * (1 - t.a), g: t.g * t.a + u.g * (1 - t.a), b: t.b * t.a + u.b * (1 - t.a), a: 1 })
    const bgOf = el => { const layers = []; for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a > 0) layers.push(c); if (c && c.a >= 1) break }
      let acc = parse(getComputedStyle(document.body).backgroundColor); if (!acc || acc.a < 1) acc = { r: 255, g: 255, b: 255, a: 1 }
      for (let i = layers.length - 1; i >= 0; i--) acc = over(layers[i], acc); return acc }
    const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b) }
    const cr = (a, b) => Math.round(((Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05)) * 100) / 100
    const q = x => document.querySelector(s + x), qa = x => [...document.querySelectorAll(s + x)]
    const R = e => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height } }
    // z of an element inside the timeline's stacking context (the nearest positioned ancestor with a z-index below it).
    const tl = q('[data-testid="mpro-tl"]'), zIn = el => { let z = 0; for (let e = el; e && e !== tl; e = e.parentElement) { const v = getComputedStyle(e).zIndex; if (v !== 'auto') z = Number(v) } return z }
    const shade = q('[data-testid="mpro-shade-r"]'), shR = R(shade), shC = parse(getComputedStyle(shade).backgroundColor), shZ = Number(getComputedStyle(shade).zIndex)
    const textAfterOut = qa('[data-testid="mpro-rl"], [data-testid="aud-bar-n"], [data-testid="mpro-section"] span, [data-testid="mpro-mflag"] b').filter(e => e.getClientRects().length && e.textContent.trim() && R(e).l >= shR.l - 0.5).map(e => {
      const bg = bgOf(e), fg = parse(getComputedStyle(e).color), z = zIn(e)
      const ratio = z > shZ ? cr(over(fg, bg), over(shC, bg)) : cr(over(shC, over(fg, bg)), over(shC, bg))
      return { t: e.textContent.trim().slice(0, 14), ratio, z } })
    // Changed by w17-ainsp item 2: the Tempo & meter toggle is the inspector's Tempo section head (Tafel 4 .fw-sec-h).
    const tg = q('[data-blk="tempo"] .fw-sec-h') || q('[data-testid="fmu-timing-toggle"]'), tgBg = bgOf(tg), tgFg = over(parse(getComputedStyle(tg).color), tgBg), panelBg = bgOf(q('[data-testid="fmu-aside"]') || q('[data-testid="fmu-timing"]'))
    return { textAfterOut, toggle: { ratio: cr(tgFg, tgBg), bgLum: Math.round(lum(tgBg) * 1000) / 1000, panelLum: Math.round(lum(panelBg) * 1000) / 1000, bg: getComputedStyle(tg).backgroundColor },
      shadeBgLum: Math.round(lum(over(shC, bgOf(q('[data-testid="mpro-sections"]')))) * 1000) / 1000, wave: R(q('[data-testid="mpro-wave"]')), sel: R(q('[data-testid="mpro-sel"]')), dpr: devicePixelRatio }
  }, SH)
  // Waveform ink vs its lane from screenshot pixels: the median of the centre row (the body always covers it) against
  // the median of the row 3 px under the lane's top, over the columns inside the selection, away from the IN line.
  const waveContrast = async (m, file) => {
    const x0 = Math.ceil(m.sel.l + 8), x1 = Math.floor(Math.min(m.sel.r, m.wave.r) - 8), y0 = Math.ceil(m.wave.t), y1 = Math.floor(m.wave.b)
    const buf = await PL.page.screenshot({ clip: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } })
    if (file && PL.SHOTS) PL.fs.mkdirSync(PL.SHOTS, { recursive: true }), PL.fs.writeFileSync(path.join(PL.SHOTS, file + '.png'), buf)
    const png = PNG.sync.read(buf), at = (x, y) => { const i = (y * png.width + x) * 4; return [png.data[i], png.data[i + 1], png.data[i + 2]] }
    const med = row => { const px = []; for (let x = 0; x < png.width; x++) px.push(at(x, row)); return [0, 1, 2].map(k => px.map(p => p[k]).sort((a, b) => a - b)[px.length >> 1]) }
    const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]) }
    // 2 px under the centre: the body covers it, the 1 px zero line does not (w1-frame: with the bottom bar the lane is
    // 140 px, so its exact centre row is the zero line; at 139 px it fell between rows). Same ink as 2662cfc.
    const ink = med(Math.round(png.height / 2) + 2), lane = med(Math.round(3 * (png.height / (y1 - y0))))
    return { ink, lane, ratio: Math.round(((Math.max(lum(ink), lum(lane)) + 0.05) / (Math.min(lum(ink), lum(lane)) + 0.05)) * 100) / 100 }
  }
  const markerGeo = () => PL.page.evaluate(s => {
    const R = e => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height } }
    const qa = x => [...document.querySelectorAll(s + x)], q = x => document.querySelector(s + x)
    const labels = qa('[data-testid="mpro-rl"], [data-testid="aud-bar-n"]').map(e => ({ t: e.textContent, ...R(e) }))
    const flags = qa('[data-testid="mpro-mflag"]').map(e => { const b = e.querySelector('b'); return { id: e.dataset.id, text: b.textContent, box: R(b), clipped: b.scrollWidth > b.clientWidth + 1, ellipsis: getComputedStyle(b).textOverflow, fs: parseFloat(getComputedStyle(b).fontSize), title: e.title } })
    const rows = Object.fromEntries(qa('[data-testid="mpro-marker-row"]').map(e => [e.dataset.id, (e.querySelector('[data-testid="mpro-marker-name"]') || e.firstElementChild).textContent]))
    const hit = (a, b) => a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5
    const overlaps = []; for (const f of flags) for (const l of labels) if (hit(f.box, l)) overlaps.push(f.text + '/' + l.t)
    for (let i = 0; i < flags.length; i++) for (let j = i + 1; j < flags.length; j++) if (hit(flags[i].box, flags[j].box)) overlaps.push(flags[i].text + '/' + flags[j].text)
    const tl = R(q('[data-testid="mpro-tl"]')), sec = R(q('[data-testid="mpro-sections"]')), wave = R(q('[data-testid="mpro-wave"]'))
    const rgb = c => (String(c).match(/[\d.]+/g) || []).slice(0, 3).map(Number), dist = (a, b) => Math.round(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]))
    const hIn = q('[data-testid="mpro-h-in"]'), hOut = q('[data-testid="mpro-h-out"]')
    const inC = rgb(getComputedStyle(hIn, '::before').backgroundColor), outC = rgb(getComputedStyle(hOut, '::before').backgroundColor), inW = parseFloat(getComputedStyle(hIn, '::before').width)
    const lines = qa('[data-testid="mpro-mline"]').map(e => { const r = R(e), c = rgb(getComputedStyle(e).borderLeftColor); return { id: e.dataset.id, t: Number(e.dataset.t), top: r.t, bottom: r.b, w: parseFloat(getComputedStyle(e).borderLeftWidth), dIn: dist(c, inC), dOut: dist(c, outC) } })
    return { labels: labels.length, flags, rows, overlaps, lines, sec, wave, inW, x: tl.l, w: tl.w, viewEnd: Number(q('[data-testid="mpro-tl"]').dataset.viewEnd) }
  }, SH)
  const openProject = async () => {
    await PL.page.evaluate(([p, markers]) => {
      const session = new Map()
      Object.defineProperty(window, 'sessionStorage', { configurable: true, value: { getItem: k => session.has(k) ? session.get(k) : null, setItem: (k, v) => session.set(k, String(v)), removeItem: k => session.delete(k) } })
      const state = { active: 'tl_1', slots: [], timelines: [{ id: 'tl_1', name: 'Cut 1', rate: { num: 24, den: 1 }, format: { width: 1280, height: 704, fit: 'fit' }, start_tc_frame: 86400, transitions: [], markers,
        tracks: [{ id: 'V1', kind: 'video', role: 'storyline', enabled: true, locked: false, items: [] }, { id: 'V2', kind: 'video', role: 'overlay', enabled: true, locked: false, items: [] }, { id: 'M1', kind: 'music', enabled: true, locked: false, music: null }] }] }
      const before = window.fakeRest
      window.fakeRest = (url, opts) => url === '/projects/open' ? Promise.resolve({ project: p, shoot: { revision: 1, state: { approvedRoots: p.approved_roots } } })
        : url === '/projects/timeline/read' ? Promise.resolve({ exists: true, revision: 1, updated_at: null, label: '', by: 'artist', state }) : before(url, opts)
      window.__pickList = ['D:/night-drive']; window.hermesDesktop.selectPaths = async () => ['D:/night-drive']
      window.__changeShootContext('open-project')
    }, [PRJ, MARKERS])
    const chooser = PL.page.locator('[data-testid="project-start"] button', { hasText: /^Open folder…$/ })
    for (let i = 0; i < 20 && !(await chooser.count()); i++) { await PL.page.waitForTimeout(250); await PL.page.evaluate(() => window.__changeShootContext('open-project')) }
    await chooser.click(); await PL.page.waitForTimeout(800)
    await PL.page.click('[data-seg="music"]').catch(() => {}); await PL.page.waitForTimeout(300)
    await pick('long-song.wav')
    await setRange(0, 20) // p12-aud item 2 (AUD-025): a song opens with no range; the measured IN 0 -> OUT 20 is set as Hermes does
    await PL.page.waitForFunction(s => document.querySelectorAll(s + '[data-testid="mpro-marker-row"]').length === 4, SH, { timeout: 5000 }).catch(() => {})
  }
  for (const size of [{ w: 1600, h: 1000, frame: null }, { w: 496, h: 790, frame: { w: 496, h: 790 } }]) {
    PL.frame = size.frame; await PL.page.setViewportSize({ width: size.frame ? size.w + 960 : size.w, height: size.h })
    await boot(); await openProject()
    // ---- dark first: the values the fix must not change (also saved as a crop for the pixel diff against 2662cfc) ----
    await paint('dark'); await PL.page.waitForTimeout(400)
    const md = await measure(), wd = await waveContrast(md, `music5-dark-wave-${size.w}`)
    // The 2662cfc bundle measures this lane at ink 99,110,128 on 31,44,69 (counter-music5.log): the dark waveform stays within
    // 8 per channel of it. Text after OUT was 2.55:1 there too (the dark veil covered it); it must now read >= 4.5:1.
    const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 8)
    // w12 M-140: the lane is now the neutral well (--ui-bg-editor under the same IN-OUT veil), measured 20,26,41; the waveform
    // must read at least as well as on the 2662cfc lane (99,110,128 on 31,44,69 = 2.71:1 there).
    PL.step(near(wd.lane, [20, 26, 41]) && wd.ratio >= 2.71 && md.textAfterOut.length >= 3 && md.textAfterOut.every(x => x.ratio >= 4.5), `fs-music5 3 dark ${size.w}: waveform on the neutral well, ${wd.ratio}:1 (>= 2.71 of 2662cfc) against its lane (ink ${wd.ink} on ${wd.lane}); ${md.textAfterOut.length} texts after OUT, lowest ${Math.min(...md.textAfterOut.map(x => x.ratio))}:1; toggle ${JSON.stringify(md.toggle)}`)
    // ---- 1+2: flags in their own row, never over a ruler label, the same text as the Markers list ----
    const g = await markerGeo()
    const same = g.flags.length === 4 && g.flags.every(f => g.rows[f.id] === f.text)
    PL.step(g.labels >= 6 && g.overlaps.length === 0, `fs-music5 1 ${size.w}: no marker flag box overlaps a ruler time/bar label or another flag (${g.flags.length} flags vs ${g.labels} labels; overlaps ${JSON.stringify(g.overlaps)})`)
    PL.step(same && g.flags.find(f => /cue1$/.test(f.id)).text === '1' && g.flags.find(f => /:m2$/.test(f.id)).text === 'Drop' && g.flags.every(f => f.fs === 12 /* w12 M-141 (was >= 13) */ && (!f.clipped || f.ellipsis === 'ellipsis')) && /^Hot cue 1 · 0:04\.000$/.test(g.flags.find(f => /cue1$/.test(f.id)).title) && g.flags.every(f => f.title.trim().split(/\s+/).length <= 8),
      `fs-music5 2 ${size.w}: every flag shows the Markers list's text (cue = its number, marker = its name, ellipsized when long) ${JSON.stringify(g.flags.map(f => [f.text, g.rows[f.id], Math.round(f.box.w), f.clipped ? 'ellipsis' : 'full']))}`)
    // ---- 7: a line per marker through section lane, flag strip and waveform; 1 px in the marker colour, not IN / OUT ----
    const inView = g.flags.length
    PL.step(g.lines.length === inView && g.lines.every(l => l.top <= g.sec.t + 1 && l.bottom >= g.wave.b - 1 && l.w <= 1.01 && l.w < g.inW && l.dIn > 60 && l.dOut > 60),
      `fs-music5 7 ${size.w}: ${g.lines.length} marker lines run from the section lane (y ${Math.round(g.sec.t)}) through the waveform (to ${Math.round(g.wave.b)}), ${g.lines.map(l => l.w).join('/')} px vs IN ${g.inW} px, colour distance to IN / OUT ${g.lines.map(l => l.dIn + '/' + l.dOut).join(' ')}`)
    // ---- 6: the Bar 1 handle at 0:00 says Bar 1 and its flag is clear of the IN line ----
    const b1 = await PL.page.evaluate(s => { const q = x => document.querySelector(s + x); const f = q('[data-testid="mpro-bar1"] .mpro-b1-flag'), h = q('[data-testid="mpro-h-in"]'); if (!f || !h) return null
      const fr = f.getBoundingClientRect(), hr = h.getBoundingClientRect(), be = getComputedStyle(h, '::before'), inL = hr.left + parseFloat(be.left), inR = inL + parseFloat(be.width)
      const grid = getComputedStyle(q('[data-testid="mpro-tl"]').closest('.mpro')).getPropertyValue('--mp-grid').trim(), mk = getComputedStyle(q('[data-testid="mpro-tl"]').closest('.mpro')).getPropertyValue('--mp-mk').trim()
      return { text: f.textContent, title: q('[data-testid="mpro-bar1"]').title, edge: getComputedStyle(f).borderLeftColor, line: getComputedStyle(q('[data-testid="mpro-bar1"]'), '::before').backgroundColor, fs13: parseFloat(getComputedStyle(f).fontSize) === 12 /* w12 M-141 (was >= 13) */, aria: q('[data-testid="mpro-bar1"]').getAttribute('aria-label'), flagL: Math.round(fr.left * 10) / 10, inL: Math.round(inL * 10) / 10, inR: Math.round(inR * 10) / 10, fs: parseFloat(getComputedStyle(f).fontSize) } }, SH)
    PL.step(b1 && b1.text === 'Bar 1' && /^Bar 1 \(first downbeat\)/.test(b1.title) && b1.flagL >= b1.inR + 0.5 && b1.fs13 && b1.edge === b1.line, `fs-music5 6 ${size.w} (edge/line ${b1 && b1.edge}, the grid colour): the orange badge at 0:00 is the Bar 1 handle (title "${b1 && b1.title}"); it reads "${b1 && b1.text}" and starts at x ${b1 && b1.flagL}, right of the IN line ${b1 && b1.inL}-${b1 && b1.inR}`)
    // ---- 3 light: header toggle, text after OUT, waveform from pixels ----
    await paint('light'); await PL.page.waitForTimeout(400)
    await PL.page.mouse.move(0, 0) // Changed by w17-ainsp item 2: the resting look of the Tempo head, not its hover (the pointer rests where a step clicked)
    const ml = await measure(), wl = await waveContrast(ml, `music5-light-wave-${size.w}`)
    const lowL = ml.textAfterOut.filter(x => x.ratio < 4.5)
    PL.step(ml.toggle.ratio >= 4.5 && ml.toggle.bgLum >= 0.5 && Math.abs(ml.toggle.bgLum - ml.toggle.panelLum) < 0.15, `fs-music5 3 light ${size.w}: the Tempo & meter toggle is not a dark box: background luminance ${ml.toggle.bgLum} (panel ${ml.toggle.panelLum}, ${ml.toggle.bg}), text ${ml.toggle.ratio}:1`)
    PL.step(ml.textAfterOut.length >= 3 && lowL.length === 0 && ml.shadeBgLum >= 0.5, `fs-music5 3 light ${size.w}: after OUT the veil stays light (section lane under it at luminance ${ml.shadeBgLum}) and all ${ml.textAfterOut.length} texts read >= 4.5:1 (lowest ${Math.min(...ml.textAfterOut.map(x => x.ratio))}:1${lowL.length ? ' FAILING ' + JSON.stringify(lowL) : ''})`)
    PL.step(wl.ratio >= 3, `fs-music5 3 light ${size.w}: the waveform reads ${wl.ratio}:1 against its lane in screenshot pixels (ink ${wl.ink} on ${wl.lane})`)
    // ---- 4: what "Use detected" means, in the fields ----
    await toBpm()
    // Changed by w17-ainsp item 2: Meter and Bar 1 are their own inspector sections: open them; the meter mode is a segmented
    // value "Detected" (aria Meter mode inherit), the Bar 1 field has its detected value in the row's tooltip.
    for (const id of ['meter', 'bar1']) if (!(await PL.page.$(SH + `[data-blk="${id}"] .fw-sec-b`))) { await PL.page.click(SH + `[data-blk="${id}"] .fw-sec-h`); await PL.page.waitForSelector(SH + `[data-blk="${id}"] .fw-sec-b`, { timeout: 4000 }) }
    const ins = await PL.page.evaluate(s => { const q = x => document.querySelector(s + x); const n = q('select[aria-label="Beats per bar"]'), d = q('select[aria-label="Note value"]'), a = q('input[aria-label="Bar 1 song time in seconds"]'), bpm = q('input[aria-label="BPM in beats per minute"]')
      const opt = e => e.options[e.selectedIndex] ? e.options[e.selectedIndex].text : ''
      return { mode: [...document.querySelectorAll(s + '[aria-label="Meter mode inherit"]')].map(b => b.getAttribute('aria-pressed'))[0], num: n.value, numText: opt(n), numDetected: n.dataset.detected, numColor: getComputedStyle(n).color, den: opt(d), denTitle: d.title, bar1: a.value, bar1Ph: a.placeholder, bar1Title: (a.closest('label') || a.closest('.fw-prow')).title, bpmPh: bpm.placeholder, text2: getComputedStyle(document.documentElement).getPropertyValue('--ui-text-secondary').trim() } }, MT)
    PL.step(ins.mode === 'true' && ins.num === '4' && ins.numText === '4' && ins.numDetected === 'true' && ins.den === '–' /* Changed by w17-ainspb item 2: the one unsure mark is the tempo's ? tag; the undetected note value reads – with the reason in its title */ && /not detected/.test(ins.denTitle) && ins.numColor === ins.text2 && ins.bar1 === '' && ins.bar1Ph === '0:00.000' && /Detected: Bar 1 at 0:00\.000$/.test(ins.bar1Title) /* Changed by w17-ainspb item 2: Bar 1 in m:ss.mmm (DESIGN Time in text), was 0.000 / '0.000 s' */ && ins.bpmPh === '120',
      `fs-music5 4 ${size.w}: with Use detected the meter reads ${ins.numText} / ${ins.den} (greyed, ${ins.numColor}; the note value is not detected: "${ins.denTitle}") and Bar 1 shows ${ins.bar1Ph} s greyed like BPM ${ins.bpmPh} ${JSON.stringify(ins)}`)
    // ---- 5: half tempo legible ----
    // Changed by w17-ainsp item 2 (Tafel 2 tempoBody: ×½ and ×2 in the Fix row, ×2/3 … in its More menu): open the menu.
    if (!(await PL.page.$(MT + 'button[data-factor="2/3"]')) && await PL.page.$(MT + '[data-testid="mti-more"]')) await PL.page.click(MT + '[data-testid="mti-more"]')
    const hb = await PL.page.evaluate(s => { const b = document.querySelector(s + 'button[aria-label^="Half tempo"]'), f = document.querySelector(s + 'button[data-factor="2/3"]'); return { text: b.textContent, title: b.title, fs: parseFloat(getComputedStyle(b).fontSize), w: Math.round(b.getBoundingClientRect().width), fixFs: parseFloat(getComputedStyle(f).fontSize) } }, MT)
    PL.step(hb.text === '×½' /* Changed by w17-ainsp item 2 (Tafel 2 writes ×½) */ && /^Half tempo: 60 BPM \(Shift\+-\)$/.test(hb.title) && hb.fs === hb.fixFs && hb.w <= 48, `fs-music5 5 ${size.w}: half tempo reads "${hb.text}" (Rekordbox's x1/2, the family of the Fix row's ×2/3), title "${hb.title}", ${hb.w} px wide`)
    await PL.page.evaluate(() => { const p = document.getElementById('page'); for (const e of [p, ...p.querySelectorAll('*')]) if (e.scrollTop) e.scrollTop = 0 }); await PL.page.waitForTimeout(150)
    for (const mode of ['light', 'dark']) {
      await paint(mode); await PL.page.waitForTimeout(300); await PL.shot(`music5-${mode}-${size.w}`)
      await PL.page.evaluate(s => { const m = document.querySelector(s + '[data-testid="mpro-markers"]'); if (m) m.scrollIntoView({ block: 'end' }) }, SH); await PL.page.waitForTimeout(200)
      await PL.shot(`music5-${mode}-${size.w}-markers`)
      await PL.page.evaluate(() => { const p = document.getElementById('page'); for (const e of [p, ...p.querySelectorAll('*')]) if (e.scrollTop) e.scrollTop = 0 }); await PL.page.waitForTimeout(150)
    }
    await PL.page.evaluate(() => { const st = document.getElementById('music-theme'); if (st) st.remove() })
    await PL.page.evaluate(() => window.__changeShootContext('no-project')).catch(() => {}); await PL.page.waitForTimeout(300)
  }
  PL.frame = null; await PL.page.setViewportSize({ width: 1600, height: 1000 })
}
