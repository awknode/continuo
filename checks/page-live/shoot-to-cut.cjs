'use strict'
// Film Suite page-live section W12ShootCut (lane w12-o-shoot-cut, run with --only W12ShootCut): optics stage, section 9.
// Items: M-115 Cut inspector Clip tab = Hermes TextTab; M-116 Cut tools on = the one selection look (bg-background +
// shadow-sm); M-92 Video idle transport icons >= 3:1 in light; M-96 no dead band under an empty player; M-203 Continue
// from this video on a Local model is disabled with its reason, never switched to a paid model; a cloud continuation
// model chosen by the artist works as before. Themes: the Hermes Nous skin light + dark (music-themes.cjs), with
// Hermes' own --background / --dt-foreground. No fixed waits: every step waits for its own condition.
const path = require('path')
const { opsBundle } = require('./timeline-fake.cjs')
module.exports = PL => require('./paid-section.cjs')(PL, async () => { // lane p5-vid: kept FLUX/GMI logic on the paid fixture
  const fs = PL.fs, page = PL.page
  const TL = '[data-slot="timeline"] ', SH = '[data-slot="shoot"] ', MD = '[data-testid="film-suite-media"] '
  const THEMES = require('./music-themes.cjs')
  const ROOT = path.join(__dirname, '..', '..')
  const SAMPLE_CUT = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'timeline', 'sample-cut.json'), 'utf8'))
  const PROJECT = { project_id: 'prj_' + '4'.repeat(32), name: 'Night Drive', revision: 1, shoot: { revision: 1, state: {} } }
  const errors0 = PL.errors.length
  const paint = mode => page.evaluate(vars => { document.querySelectorAll('style[data-w12-theme]').forEach(e => e.remove()); const st = document.createElement('style'); st.dataset.w12Theme = 'x'
    st.textContent = ':root{' + Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';') + `;--dt-background:${vars['--ui-bg-chrome']};--background:${vars['--ui-bg-chrome']};--dt-foreground:${vars['--ui-text-primary']}}html,body,#root{background:${vars['--ui-bg-chrome']}!important}`; document.head.appendChild(st) }, THEMES[mode])
  const frame2 = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
  const shot = async name => { if (PL.SHOTS) { fs.mkdirSync(PL.SHOTS, { recursive: true }); await page.screenshot({ path: path.join(PL.SHOTS, name + '.png') }) } }
  // Computed look of one element + what the Hermes tokens resolve to on this page.
  const LOOK = sel => page.evaluate(sel => {
    const e = document.querySelector(sel); if (!e) return null
    const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true })
    const rgba = c => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); return [...cx.getImageData(0, 0, 1, 1).data] }
    const probe = css => { const p = document.createElement('div'); p.style.cssText = css; e.parentElement.appendChild(p); const cs = getComputedStyle(p); const out = { bg: cs.backgroundColor, color: cs.color }; p.remove(); return out }
    const cs = getComputedStyle(e), sib = [...e.closest('[role=tablist],[data-testid="tl-tools"]').querySelectorAll(e.tagName)].find(k => k !== e && k.getAttribute('aria-pressed') !== 'true' && k.getAttribute('aria-selected') !== 'true')
    const accent = rgba(getComputedStyle(document.documentElement).getPropertyValue('--ui-accent').trim() || '#0053fd')
    return { bg: cs.backgroundColor, shadow: cs.boxShadow, color: cs.color, weight: cs.fontWeight, offWeight: sib ? getComputedStyle(sib).fontWeight : null,
      bb: `${cs.borderBottomWidth} ${cs.borderBottomStyle} ${cs.borderBottomColor}`, deco: `${cs.textDecorationLine} ${cs.textDecorationColor}`, line: (u => u ? Math.round(rgba(u[1])[3] / rgba(cs.color)[3] * 100) / 100 : null)(/^(rgba?\([^)]*\)|color\([^)]*\)) 0px -2px 0px 0px inset$/.exec(cs.boxShadow)),
      want: { bg: probe('background:var(--background)').bg, sel: probe('background:var(--fw-sel-bg,var(--background))').bg, text: probe('color:var(--ui-text-primary)').color }, accent: accent.slice(0, 3).join(','),
      hasAccent: [cs.backgroundColor, cs.borderBottomColor, cs.textDecorationColor, cs.boxShadow, cs.color].some(v => { const m = String(v).match(/rgba?\([^)]*\)/g) || []; return m.some(c => rgba(c).slice(0, 3).join(',') === accent.slice(0, 3).join(',')) }) }
  }, sel)
  const SHADOW_SM = / 0px 0px 0px 1px, .* 0px 2px 8px 0px$/
  const INJECT = new Function(opsBundle(PL.NM, ROOT))
  const FAKE = () => { const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => { const T = window.__tl
      if (T && url === '/projects/timeline/read') return { exists: true, revision: T.revision, updated_at: '2026-10-25T12:00:00Z', label: '', by: 'artist', state: T.state, sources: [] }
      if (T && url === '/projects/timeline/revisions') return { revisions: [] }
      if (T && url === '/projects/timeline/apply') return window.__tlApply(T, opts.body || {})
      return base(url, opts) } }

  // ---- Cut: M-115 (inspector Clip tab) + M-116 (tools on) ----
  for (const mode of ['light', 'dark']) {
    await page.setViewportSize({ width: 1600, height: 1000 })
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false
    await PL.install('full', { before: [INJECT, FAKE] })
    await page.evaluate(state => { window.__tl = { calls: [], revision: 1, state, sources: [], kept: {}, applied: [], resolve: {} } }, SAMPLE_CUT.state)
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 1212 }) }, PROJECT)
    await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"]', { timeout: 8000 })
    await paint(mode)
    // w16-cut (Tafel 4 D4.cutNoneProps): with nothing selected the inspector's selected tab is Cut (Cut · History).
    if (!(await page.locator(TL + '[data-testid="tl-insp-tab-cut"]').count())) await page.keyboard.press('i').catch(() => {})
    await page.waitForSelector(TL + '[data-testid="tl-insp-tab-cut"]', { timeout: 3000 }).catch(() => {})
    if (await page.locator(TL + '[data-testid="tl-insp-tab-cut"][aria-selected="false"]').count()) await page.click(TL + '[data-testid="tl-insp-tab-cut"]')
    const snapOn = await page.locator(TL + '[data-testid="tl-tool-snap"][aria-pressed="true"]').count()
    if (!snapOn) await page.click(TL + '[data-testid="tl-tool-snap"]')
    await page.waitForSelector(TL + '[data-testid="tl-tool-snap"][aria-pressed="true"]', { timeout: 3000 }).catch(() => {})
    await page.mouse.move(2, 2); await frame2()
    const tab = await LOOK(TL + '[data-testid="tl-insp-tab-cut"]')
    console.log(`W12SC M-115 ${mode} measure: ${JSON.stringify(tab)}`)
    PL.step(tab && !tab.hasAccent && /^0px|none/.test(tab.bb) && /^none /.test(tab.deco) && tab.line !== null && Math.abs(tab.line - 0.40) < 0.03 && tab.color === tab.want.text && tab.weight === tab.offWeight,
      `W12SC M-115 ${mode}: the Cut inspector's selected tab (Cut) is a Hermes TextTab (text primary, 2 px inset underline in currentColor 40 % (w12-look2), no accent border, weight unchanged) ${JSON.stringify(tab && { bb: tab.bb, deco: tab.deco, line: tab.line, color: tab.color, weight: tab.weight })}`)
    const tool = await LOOK(TL + '[data-testid="tl-tool-snap"]')
    console.log(`W12SC M-116 ${mode} measure: ${JSON.stringify(tool)}`)
    // bg = the shared selection token (lane o-shared maps --fw-sel-bg to Hermes --background; unmapped it falls back to it).
    PL.step(tool && !tool.hasAccent && tool.bg === tool.want.sel && SHADOW_SM.test(tool.shadow) && tool.color === tool.want.text && tool.weight === tool.offWeight,
      `W12SC M-116 ${mode}: Cut tool Snap on = the one selection look (bg = --fw-sel-bg ${tool && tool.want.sel}, Hermes --background ${tool && tool.want.bg}, Hermes shadow-sm, text primary, weight unchanged) ${JSON.stringify(tool && { bg: tool.bg, shadow: tool.shadow, weight: tool.weight, off: tool.offWeight })}`)
    await shot(`w12sc-cut-1600-${mode}`)
  }

  // ---- Video: M-92 (idle transport contrast) + M-96 (no dead band) + M-203 (Continue from this video) ----
  const FILES = { 'D:/footage': [{ path: 'D:/footage/short.mp4', name: 'short.mp4', kind: 'video', bytes: 2 * 1048576, modified: Date.now() / 1000 - 30, duration: 5, fps: 24, frame_count: 120, stream_count: 1 }] }
  await page.setViewportSize({ width: 1600, height: 1000 })
  await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false; if (window.__fake) { window.__fake.shootJobs = {}; window.__fake.shootSubmits = [] } })
  PL.shootLive = true
  await PL.install('full')
  await page.evaluate(files => { window.__fake.mediaFiles = files; window.__pickNext = 'D:/footage'; window.hermesDesktop.selectPaths = async () => [window.__pickNext] }, FILES)
  await PL.decideNoProject()
  await page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
  await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="fsh-target"]'); const o = e && e.options[e.selectedIndex]; return Boolean(o && o.dataset.provider === 'comfyui-local') }, SH, { timeout: 6000 }).catch(() => {})
  const model = () => page.evaluate(s => { const e = document.querySelector(s + '[data-testid="fsh-target"]'); const o = e && e.options[e.selectedIndex]; return o ? { provider: o.dataset.provider, value: e.value } : null }, SH)
  const modeNow = () => page.evaluate(s => { const b = document.querySelector(s + '.fsh-modes button[aria-pressed="true"]'); return b ? b.dataset.mode : '' }, SH)
  for (const mode of ['light', 'dark']) {
    await paint(mode); await page.mouse.move(2, 2); await frame2()
    // w39-p2-green3: since 4e9dfd27 the idle glyphs are .fw-btn ghosts, whose ink eases over 0.12 s (house transition);
    // after a repaint the measure waits until no idle glyph has a running animation, so it reads the resting ink.
    await page.waitForFunction(s => { const g = [...document.querySelectorAll(s + '[data-testid^="fsh-idle-"]')]; return g.length > 0 && g.every(b => b.getAnimations().length === 0) }, SH, { timeout: 3000 })
    const idle = await page.evaluate(s => {
      const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true })
      const rgba = c => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255] }
      const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
      const over = (top, under) => { const a = top[3]; return [0, 1, 2].map(i => top[i] * a + under[i] * (1 - a)).concat(1) }
      const behind = e => { const layers = []; for (let n = e; n; n = n.parentElement) { const c = rgba(getComputedStyle(n).backgroundColor); if (c[3] > 0) { layers.push(c); if (c[3] === 1) break } } let base = [255, 255, 255, 1]; if (layers.length && layers[layers.length - 1][3] === 1) base = layers.pop(); for (const l of layers.reverse()) base = over(l, base); return base }
      return [...document.querySelectorAll(s + '[data-testid^="fsh-idle-"]')].map(b => { const cs = getComputedStyle(b); let op = 1; for (let n = b; n; n = n.parentElement) op *= Number(getComputedStyle(n).opacity); const bg = behind(b); const fg = over([...rgba(cs.color).slice(0, 3), rgba(cs.color)[3] * op], bg)
        const L1 = lum(fg), L2 = lum(bg); return [b.dataset.testid, Math.round(((Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05)) * 100) / 100, { op: Math.round(op * 100) / 100, off: b.disabled || b.getAttribute('aria-disabled') === 'true', tab: !b.disabled && b.tabIndex >= 0, tip: b.title }] })
    }, SH)
    console.log(`W12SC M-92 ${mode} measure: ${JSON.stringify(idle)}`)
    // Changed by w39-regress: the idle transport is a DISABLED control group (no take to play). Since 6c3e1846 (w33-design
    // item 2, GEM-201 point 12; DESIGN.md Controls "Disabled", approved Q7 A, which names fsh-idle-play) and
    // 871b2219 (w36-disabled) a disabled control keeps its place at 40 % ink, stays in the Tab order and says
    // "action · reason"; its ink measures 1.5:1 to 2.5:1 against its ground, so that it never reads as a resting icon
    // (>= 3:1). The old ">= 4.5:1" was the rule for a resting glyph. Each of the 4 glyphs: aria-disabled, opacity 0.4,
    // tabbable, tooltip "<action> · No take to play", ink within 1.5-2.5:1 (both bounds).
    // w39-p2-video 4e9dfd27 added Go to start / Go to end (fsh-idle-start, fsh-idle-end): the idle transport is 6 disabled
    // glyphs (start, back, play, forward, end, full screen), each held to the same 1.5-2.5:1 band.
    PL.step(idle.length === 6 && JSON.stringify(idle.map(([id]) => id)) === JSON.stringify(['fsh-idle-start', 'fsh-idle-back', 'fsh-idle-play', 'fsh-idle-fwd', 'fsh-idle-end', 'fsh-idle-full']) && idle.every(([, r, x]) => x.off && Math.abs(x.op - 0.4) <= 0.02 && x.tab && / · No take to play$/.test(x.tip) && r >= 1.5 && r <= 2.5),
      `W12SC M-92 ${mode}: the 6 idle transport glyphs are disabled controls: 40 % ink at 1.5-2.5:1 against their bar (never a resting icon's >= 3:1), in the Tab order, tooltip action · reason ${JSON.stringify(idle)}`)
    const band = await page.evaluate(s => { const q = x => document.querySelector(s + x), R = e => e.getBoundingClientRect(), vis = e => e && e.getClientRects().length > 0
      const box = q('[data-testid="fsh-box"]'), stage = q('[data-testid="fsh-stage"]'), strip = q('[data-testid="fsh-strip"]')
      const rows = [...document.querySelectorAll(s + '[data-testid="fsh-strip"] .fsh-st-lane')].filter(vis).map(e => [e.dataset.testid, Math.round(R(e).height)])
      const kids = [box, q('[data-testid="fsh-transport"]'), ...(strip ? [...strip.children].filter(vis) : [])].filter(Boolean).map(R).sort((a, b) => a.top - b.top)
      let hole = 0, low = kids.length ? kids[0].bottom : 0; for (const r of kids.slice(1)) { hole = Math.max(hole, Math.round(r.top - low)); low = Math.max(low, r.bottom) }
      const last = kids.length ? Math.max(...kids.map(r => r.bottom)) : 0
      return { box: box ? [Math.round(R(box).width), Math.round(R(box).height)] : null, stageH: stage ? Math.round(R(stage).height) : 0, tail: stage ? Math.round(R(stage).bottom - last) : null, hole, rows } }, SH)
    console.log(`W12SC M-96 ${mode} measure: ${JSON.stringify(band)}`)
    PL.step(band.box && band.hole <= 12 && band.tail !== null && band.tail <= 24 && band.rows.every(([, h]) => h <= 32),
      `W12SC M-96 ${mode}: no dead band without a take (largest gap ${band.hole} px <= 12, ${band.tail} px left under the strip <= 24, empty rows <= 32 px) ${JSON.stringify(band)}`)
    await shot(`w12sc-video-empty-1600-${mode}`)
  }
  await paint('light')
  // M-203: the Local default (MiniMax H3) cannot continue a foreign clip: the action is disabled with the reason.
  const m0 = await model()
  await page.click('[data-testid="film-suite-media-tab"]')
  await page.waitForSelector(MD, { timeout: 4000 })
  if (await page.locator(MD + '[data-testid="media-source-files"]').count() === 0) { await page.click(MD + '[data-testid="media-add-folder"]'); await page.waitForSelector(MD + '[data-testid="media-source-files"]', { timeout: 6000 }).catch(() => {}) }
  if (await page.locator(MD + '[data-testid="media-source-files"][aria-pressed="true"]').count() === 0) await page.click(MD + '[data-testid="media-source-files"]').catch(() => {})
  if (await page.locator(MD + '[data-testid="media-show-files"]').count()) await page.click(MD + '[data-testid="media-show-files"]')
  await page.waitForSelector(MD + '[data-testid="media-file-tile"][data-id="D:/footage/short.mp4"]', { timeout: 6000 })
  await page.click(MD + '[data-testid="media-file-tile"][data-id="D:/footage/short.mp4"]')
  await page.waitForSelector(MD + '[data-testid="media-file-continue"]', { timeout: 4000 })
  const c1 = await page.evaluate(s => { const b = document.querySelector(s + '[data-testid="media-file-continue"]'); const w = document.querySelector(s + '[data-testid="media-file-continue-why"]'); return { disabled: b.disabled, title: b.title, why: w ? w.textContent : null } }, MD)
  await page.click(MD + '[data-testid="media-file-continue"]', { force: true, timeout: 2000 }).catch(() => {})
  await page.waitForFunction(() => document.querySelector('[data-testid="film-suite-page"]').dataset.module === 'shoot', null, { timeout: 1500 }).catch(() => {})
  await frame2()
  const m1 = await model(), mode1 = await modeNow()
  await shot('w12sc-m203-local-continue-1600-light')
  console.log(`W12SC M-203 local measure: ${JSON.stringify({ m0, c1, m1, mode1 })}`)
  PL.step(m0 && m0.provider === 'comfyui-local' && c1.disabled === true && c1.title === 'Local models continue their own takes' && c1.why === 'Local models continue their own takes.',
    `W12SC M-203: on the Local default "Continue from this video" is disabled; title and Details say "Local models continue their own takes" ${JSON.stringify({ m0, c1 })}`)
  PL.step(m1 && m1.provider === 'comfyui-local' && m1.value === m0.value && mode1 !== 'video_continuation',
    `W12SC M-203: the hand-over never switches silently to a paid model (model stays ${m0 && m0.value}; old: FLUX, Continue a clip) ${JSON.stringify({ m1, mode1 })}`)
  // A cloud continuation model the artist chose: works as today (lands in Continue a clip with that source).
  if ((await page.evaluate(() => document.querySelector('[data-testid="film-suite-page"]').dataset.screen)) === 'media') await page.keyboard.press('Escape')
  const vp = require('./video-pick.cjs')(() => page, SH)
  await vp.pickProvider('flux3-managed')
  await page.click('[data-testid="film-suite-media-tab"]')
  await page.waitForSelector(MD + '[data-testid="media-file-tile"][data-id="D:/footage/short.mp4"]', { timeout: 6000 })
  await page.click(MD + '[data-testid="media-file-tile"][data-id="D:/footage/short.mp4"]')
  await page.waitForSelector(MD + '[data-testid="media-file-continue"]:not([disabled])', { timeout: 4000 }).catch(() => {})
  await page.click(MD + '[data-testid="media-file-continue"]', { timeout: 2000 }).catch(() => {})
  await page.waitForFunction(s => { const b = document.querySelector(s + '.fsh-modes button[aria-pressed="true"]'); return b && b.dataset.mode === 'video_continuation' }, SH, { timeout: 4000 }).catch(() => {})
  const src = await page.evaluate(s => [...document.querySelectorAll(s + 'input[aria-label="Source clip"]')].map(i => i.value), SH)
  const m2 = await model()
  PL.step(m2 && m2.provider === 'flux3-managed' && await modeNow() === 'video_continuation' && JSON.stringify(src) === '["D:/footage/short.mp4"]',
    `W12SC M-203: with a cloud continuation model chosen by the artist Continue works as before ${JSON.stringify({ m2, src })}`)
  await shot('w12sc-m203-cloud-continue-1600-light')
  PL.step(PL.errors.length === errors0, 'W12SC: no page errors' + (PL.errors.length > errors0 ? ': ' + PL.errors.slice(errors0, errors0 + 2).join(' | ') : ''))
})
