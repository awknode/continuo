'use strict'
// Film Suite page-live section AudioEditTabs (run alone with --only AudioEditTabs): the Audio page's Edit half (lane
// w4-audio item 4, board E15 ② ⑥). The left tool column beside the waveform (Select · Range · Marker · Beat here) and
// the inspector Timing · Stems · History in the panel's one aside column: Timing holds "Beats and sections" before an
// analysis and Tempo & meter after it; Stems shows the model, the split and S / M per stem (the same functions as the
// stems panel's buttons); History lists what was done. Range drags IN-OUT on the waveform, Marker adds a marker where
// clicked, Beat here moves the grid to the playhead. 1600x1000 and the 496x790 pane, dark and light.
module.exports = PL => async () => {
  const page = PL.page
  const SH = '[data-slot="shoot"] '
  const THEMES = require('./music-themes.cjs')
  const paint = mode => page.evaluate(vars => { let st = document.getElementById('music-theme'); if (!vars) { if (st) st.remove(); return } if (!st) { st = document.createElement('style'); st.id = 'music-theme'; document.head.appendChild(st) } st.textContent = ':root{' + Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';') + '}html,body,#root{background:' + vars['--ui-bg-chrome'] + '!important}' }, mode ? THEMES[mode] : null)
  const PROJECT = { project_id: 'prj_' + '7'.repeat(32), name: 'Harbour', revision: 1, approved_roots: ['C:/music'], shoot: { revision: 1, state: {} } }
  const FAKE = () => {
    const base = window.fakeRest
    const S = window.__stems = { calls: [], tl: { revision: 1, state: { active: 'tl_1', slots: [], timelines: [{ id: 'tl_1', name: 'Cut 1', rate: { num: 24, den: 1 }, format: { width: 1280, height: 704, fit: 'fit' }, start_tc_frame: 86400, transitions: [], markers: [],
      tracks: [{ id: 'V1', kind: 'video', role: 'storyline', enabled: true, locked: false, items: [] }, { id: 'M1', kind: 'music', enabled: true, locked: false, music: null }] }] } } }
    const peaks = Array.from({ length: 64 }, (_, i) => { const a = Math.abs(Math.sin(i / 5)) * 0.6 + 0.05; return [-a, a] })
    const stems = ['vocals', 'drums', 'bass', 'other'].map(id => ({ id, label: id[0].toUpperCase() + id.slice(1), peaks }))
    window.fakeRest = async (url, opts = {}) => {
      const b = opts.body || {}
      if (url.startsWith('/audio/stems/')) {
        S.calls.push({ url, body: JSON.parse(JSON.stringify(b)) })
        if (url === '/audio/stems/read') return { ok: true, result: null, splits: { four: { ready: true, reasons: [] }, vocals_rest: { ready: true, reasons: [] } }, models: { four: 'HDEMUCS', vocals_rest: 'Mel-Band RoFormer' } }
        if (url === '/audio/stems/start') return { ok: true, status: 'done', result: { split: b.split, stems, measured: { lengths_equal: true, residual_db: -28.1 } } }
        if (url === '/audio/stems/to-media') return { ok: true, added: stems.map(s => ({ item_id: 'file:' + s.id })), folder: 'long-song' }
        return { ok: true }
      }
      if (url === '/media/probe' && /long-song\.wav$/.test(String(b.path || ''))) return { path: b.path, bytes: 5760044, kind: 'audio', seconds: 30, samples: 1440000, sample_rate: 48000, channels: 2, codec: 'pcm_s16le' }
      if (url === '/voice/history/read') return { entries: JSON.parse(JSON.stringify(S.hist || [])) }
      if (url === '/voice/history/add') { (S.hist = S.hist || []).unshift({ by: b.by, text: b.text, at: Date.now() / 1000 }); S.calls.push({ url, body: JSON.parse(JSON.stringify(b)) }); return { entry: S.hist[0] } }
      if (url === '/projects/timeline/read') return { exists: true, revision: S.tl.revision, updated_at: null, label: '', by: 'artist', state: S.tl.state }
      if (url === '/projects/timeline/apply') { S.calls.push({ url, body: JSON.parse(JSON.stringify(b)) }); S.tl.revision += 1; return { revision: S.tl.revision, created: [] } }
      return base(url, opts)
    }
  }
  const boot = async (vp, analysed) => {
    PL.frame = vp.width === 496 ? { w: 496, h: vp.height } : null
    await page.setViewportSize(vp.width === 496 ? { width: 496 + 960, height: vp.height } : vp)
    await page.evaluate(() => { if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false } }).catch(() => {})
    PL.shootLive = true
    PL.savedStorage = { 'filmSuite.page.module': 'shoot', 'filmSuite.page.jobsOpen': false }
    await PL.install('full', { before: FAKE })
    await page.evaluate(a => { window.__fake.unanalysed = !a; window.__fake.analyseMs = 400; window.__fake.tm = { calls: [], by: {}, conflict: false } }, analysed)
    // Open the project the way the artist does (markers live in its timeline), as music-polish does.
    await page.evaluate(p => {
      const session = new Map()
      Object.defineProperty(window, 'sessionStorage', { configurable: true, value: { getItem: k => session.has(k) ? session.get(k) : null, setItem: (k, v) => session.set(k, String(v)), removeItem: k => session.delete(k) } })
      const before = window.fakeRest
      window.fakeRest = (url, opts) => url === '/projects/open' ? Promise.resolve({ project: p, shoot: { revision: 1, state: { approvedRoots: p.approved_roots } } }) : before(url, opts)
      window.__pickList = ['D:/harbour']; window.hermesDesktop.selectPaths = async () => ['D:/harbour']
      window.__changeShootContext('open-project')
    }, PROJECT)
    const chooser = page.locator('[data-testid="project-start"] button', { hasText: /^Open folder…$/ })
    for (let i = 0; i < 20 && !(await chooser.count()); i++) { await page.waitForTimeout(250); await page.evaluate(() => window.__changeShootContext('open-project')) }
    await chooser.click(); await page.waitForTimeout(800)
    await page.click('[data-seg="music"]').catch(() => {}); await page.waitForTimeout(400)
    await page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['C:/music/long-song.wav'] })
    await require('./audio-edit-open-song.cjs')(page, SH)
    await page.waitForSelector(SH + '[data-testid="aud-toolrow"]', { timeout: 15000 }).catch(() => {})
    await page.waitForTimeout(1000)
  }
  const read = () => page.evaluate(s => {
    const q = x => document.querySelector(s + x), qa = x => [...document.querySelectorAll(s + x)]
    const R = e => { if (!e) return null; const b = e.getBoundingClientRect(); return { l: Math.round(b.left), t: Math.round(b.top), r: Math.round(b.right), b: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height) } }
    const vis = e => e && e.getClientRects().length
    // Changed by w16-tv item 1 (Tafel 2 MOVED "tool column -> tool group in the tool row"; was [aud-tools] buttons).
    const tools = qa('[data-testid="aud-toolrow"] [data-group="Tool"] button').map(b => ({ id: b.dataset.testid.replace('aud-tool-', ''), on: b.getAttribute('aria-pressed'), dis: b.disabled || b.getAttribute('aria-disabled') === 'true' /* Design change w36-disabled 1 Audio (not a weakened check): off = aria-disabled */, h: Math.round(b.getBoundingClientRect().height), w: Math.round(b.getBoundingClientRect().width), label: b.getAttribute('aria-label') }))
    const aside = q('[data-testid="fmu-aside"]'), insp = q('[data-testid="aud-insp-edit"]')
    const ctl = insp ? [...insp.querySelectorAll('button, select, input')].filter(vis) : []
    const small = insp ? [...insp.querySelectorAll('*')].filter(e => vis(e) && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < (window.__typeFloor || 11)).map(e => e.textContent.slice(0, 24)) : []
    return { tools, toolsBox: R(q('[data-testid="aud-toolrow"] [data-group="Tool"]')), wave: R(q('[data-testid="mpro-wave"]')), tl: R(q('[data-testid="mpro-tl"]')), aside: R(aside), asideLabel: aside ? aside.getAttribute('aria-label') : null,
      tabs: qa('[data-testid="fmu-aside"] .fw-tab').map( /* Changed by w17-ainsp item 1: the tab row sits above the body (Tafel 4) */t => `${t.textContent}${t.getAttribute('aria-selected') === 'true' ? '*' : ''}`),
      // Changed by w17-ainsp items 1-2 (Tafel 2 D2.s2a): the analyse box is the Analysis section, Tempo its own section.
      timingBox: !!q('[data-blk="analysis"] [data-testid="mpro-analyse-box"]') && !!q('[data-blk="analysis"] [data-testid="mpro-analyse"]'), tempo: !!q('[data-blk="tempo"] [data-testid="aud-insp-timing"] [data-part="tempo"]'),
      stemsModel: (q('[data-testid="aud-insp-stems-model"]') || {}).textContent || '', stemRows: qa('[data-testid="aud-insp-stem"]').map(r => `${r.dataset.id}:${(r.querySelector('button[data-field="solo"]') || { getAttribute: () => 'none' }).getAttribute('aria-pressed')}/${(r.querySelector('button[data-field="mute"]') || { getAttribute: () => 'none' }).getAttribute('aria-pressed')}`),
      // Design change w39-face 4 (not a weakened check): the shared MuteSoloPair renders M then S; rows are read and the
      // Solo is clicked by its field (solo/mute), not by position, and the clicked Solo must carry the title "Solo Vocals".
      stemOrder: qa('[data-testid="aud-insp-stem"]').map(r => [...r.querySelectorAll('button')].map(b => b.dataset.field).join('+')),
      lanes: qa('[data-testid="aud-stem"]').map(l => `${l.dataset.id}:${l.dataset.audible}`), hist: qa('.aei-hist-r').map(r => r.textContent), hist0by: (qa('.aei-hist-r')[0] || { dataset: {} }).dataset.by,
      tiny: ctl.filter(e => e.type !== 'checkbox' && e.getBoundingClientRect().height < 24).map(e => `${e.textContent || e.getAttribute('aria-label')} ${Math.round(e.getBoundingClientRect().height)}`),
      pills: ctl.filter(e => parseFloat(getComputedStyle(e).borderTopLeftRadius) > 4).map(e => e.textContent), small,
      inN: (q('[data-testid="mpro-in"]') || {}).value, outN: (q('[data-testid="mpro-out"]') || {}).value, ph: (q('[data-testid="mpro-playhead"]') || { dataset: {} }).dataset.time }
  }, SH)

  // w12 optics (section 9 "A"): a selected control = the Hermes SegmentedControl active option, measured against a
  // probe painted with the selection tokens (literal Hermes fallbacks) in the same place: same background, same
  // box-shadow, no border colour, text primary. TextTab: text primary + 2 px underline in currentColor at 40 % (w12-look2).
  const SELCSS = 'position:absolute;width:1px;height:1px;pointer-events:none;background:var(--fw-sel-bg,var(--background,var(--ui-bg-chrome)));box-shadow:var(--fw-sel-shadow,0 0 0 .0625rem color-mix(in srgb,var(--dt-foreground,var(--ui-base)) 6%,transparent),0 .125rem .5rem color-mix(in srgb,#000 4%,transparent));color:var(--ui-text-primary)'
  // w12 M-132: the Audio header + inspector surfaces (and the panels in it) paint --ui-bg-elevated like Image/Video/Cut.
  const surfaces = () => page.evaluate(s => {
    const p = document.createElement('span'); p.style.cssText = 'position:absolute;width:1px;height:1px;background:var(--ui-bg-elevated,var(--ui-bg-chrome))'; document.body.appendChild(p)
    const want = getComputedStyle(p).backgroundColor; p.remove()
    // Changed by w17-ainsp item 1 (DESIGN.md tokens: the inspector body is surface-raised --fw-s2 on Tafel 4, as Script and
    // Cut): the aside paints the same --fw-s2 a probe inside it paints.
    const ins = document.querySelector(s + '[data-testid="fmu-aside"]'); let raised = null
    if (ins) { const r = document.createElement('span'); r.style.cssText = 'position:absolute;width:1px;height:1px;background:var(--fw-s2)'; ins.appendChild(r); raised = getComputedStyle(r).backgroundColor; r.remove() }
    const paint = e => { for (let x = e; x; x = x.parentElement) { const c = getComputedStyle(x).backgroundColor; if (c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent') return c } return null }
    const out = { want }
    for (const [k, sel] of [['head', '[data-testid="fmu-controls"]'], ['aside', '[data-testid="fmu-aside"]'], ['timing', '[data-testid="fmu-aside"] .fmu-timing'], ['box', '[data-testid="fmu-aside"] .mpro-ab-in']]) { const e = document.querySelector(s + sel); if (e && e.getClientRects().length) out[k] = paint(e) }
    out.raised = raised
    return out
  }, SH)
  // w12 M-133/M-134 + w12-look2: a Hermes SegmentedControl track (the neutral --fw-track, never the Nous tier --ui-bg-tertiary; 2 px padding, radius 5/3, no border) and the
  // Hermes TextTab (text primary, 2 px inset underline in currentColor at 40 % (w12-look2; 25 % text-decoration measured Δ0-9 on the bench), no paint, never the accent).
  const track = sel => page.evaluate(([s, sel]) => {
    const e = document.querySelector(s + sel); if (!e) return null
    const p = document.createElement('span'); p.style.cssText = 'position:absolute;width:1px;height:1px;background:var(--fw-sel-track,var(--fw-track))'; e.appendChild(p)
    const a = getComputedStyle(e), want = getComputedStyle(p).backgroundColor; p.remove()
    const off = [...e.querySelectorAll('button[aria-pressed="false"]')].map(b => getComputedStyle(b)).map(c => c.backgroundColor + '|' + c.boxShadow)
    return { bg: a.backgroundColor, want, pad: a.paddingTop, r: a.borderTopLeftRadius, bw: a.borderTopWidth, opt: (getComputedStyle(e.querySelector('button')) || {}).borderTopLeftRadius, off }
  }, [SH, sel])
  const isTrack = t => Boolean(t && t.bg === t.want && t.pad === '2px' && t.r === '5px' && t.bw === '0px' && t.opt === '3px' && t.off.every(x => /^rgba\(0, 0, 0, 0\)\|none$/.test(x)))
  const textTab = sel => page.evaluate(([s, sel]) => {
    const e = document.querySelector(s + sel); if (!e) return null
    const p = document.createElement('span'); p.style.cssText = 'color:var(--ui-text-primary)'; e.parentElement.appendChild(p)
    const a = getComputedStyle(e), want = getComputedStyle(p).color; p.remove()
    const A = s => { const m = /\/\s*([\d.]+)\)$/.exec(s) || /^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)$/.exec(s); return m ? Number(m[1]) : /^(rgb|color)\(/.test(s) ? 1 : null }
    const u = /^(rgba?\([^)]*\)|color\([^)]*\)) 0px -2px 0px 0px inset$/.exec(a.boxShadow), m = u ? A(u[1]) : null, c = A(a.color)
    return { on: e.getAttribute('aria-selected'), color: a.color, want, line: a.textDecorationLine, deco: a.textDecorationColor, ratio: m !== null && c ? Math.round(m / c * 100) / 100 : null, bg: a.backgroundColor, sh: a.boxShadow }
  }, [SH, sel])
  const isTextTab = t => Boolean(t && t.on === 'true' && t.color === t.want && t.line === 'none' && t.ratio !== null && Math.abs(t.ratio - 0.40) < 0.02 && /^rgba\(0, 0, 0, 0\)$/.test(t.bg))
  // w12 M-140/M-141: the waveform lane on a neutral well (no accent tier); the type scale 12/11/14 (no 13 px "Jump");
  // every text on the Audio page on a Hermes tier (primary / secondary / tertiary) or a status hue.
  const tiers = () => page.evaluate(s => {
    const root = document.querySelector(s + '.fmu'); if (!root) return null
    const probe = css => { const p = document.createElement('span'); p.style.cssText = 'position:absolute;width:1px;height:1px;' + css; root.appendChild(p); const c = getComputedStyle(p); const o = { color: c.color, bg: c.backgroundColor }; p.remove(); return o }
    const ok = new Set(['--ui-text-primary', '--ui-text-secondary', '--ui-text-tertiary', '--ui-red', '--ui-green', '--ui-yellow', '--ui-cyan', '--ui-orange', '--dt-primary-solid-foreground'].map(v => probe(`color:var(${v})`).color))
    const well = probe('background:var(--ui-bg-editor,var(--ui-bg-chrome))').bg
    const vis = e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden'
    const texts = [...root.querySelectorAll('*')].filter(e => vis(e) && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && !e.closest('svg,canvas,.cm-editor') && !e.closest('button:not([class*="fw-"]):not([class*="mpro-"]):not([class*="fim-"]):not([class*="aet-"]):not([class*="aud-"])'))  // Hermes SDK Buttons (the harness stub paints them; Hermes owns their tiers)
    const off = texts.filter(e => !ok.has(getComputedStyle(e).color)).map(e => `${e.className || e.tagName}:${e.textContent.trim().slice(0, 14)}:${getComputedStyle(e).color}`)
    const sizes = [...new Set(texts.map(e => getComputedStyle(e).fontSize))]
    const jump = [...root.querySelectorAll('.mpro-jump span')].map(e => getComputedStyle(e).fontSize)
    const tl = root.querySelector('[data-testid="mpro-tl"]')
    return { well, tl: tl ? getComputedStyle(tl).backgroundColor : null, off: off.slice(0, 12), offN: off.length, sizes, jump }
  }, SH)
  const optic = (sel, probeCss) => page.evaluate(([s, sel, css]) => {
    const e = document.querySelector(s + sel); if (!e) return null
    const p = document.createElement('span'); p.style.cssText = css; e.parentElement.appendChild(p)
    const a = getComputedStyle(e), b = getComputedStyle(p)
    const o = { on: e.getAttribute('aria-pressed') || e.getAttribute('aria-selected'), bg: a.backgroundColor, want: b.backgroundColor, sh: a.boxShadow, wantSh: b.boxShadow, border: a.borderTopColor, color: a.color, wantColor: b.color }
    p.remove(); return o
  }, [SH, sel, probeCss || SELCSS])
  const isSel = o => Boolean(o && o.bg === o.want && o.sh === o.wantSh && /^(rgba\(0, 0, 0, 0\)|transparent)$/.test(o.border) && o.color === o.wantColor)

  for (const vp of [{ width: 1600, height: 1000 }, { width: 496, height: 790 }]) {
    const W = vp.width
    // 1. Before an analysis: tools beside the waveform, the inspector's Timing holds "Beats and sections".
    await boot(vp, false)
    const r0 = await read()
    PL.step(r0.tools.map(t => t.label).join() === 'Select,Range,Marker,Beat here' && r0.tools[0].on === 'true' && r0.tools[3].dis === true && r0.tools.every(t => t.h >= 24 && t.w >= 24) && r0.toolsBox && r0.tl && r0.toolsBox.b <= r0.tl.t + 0.5 && r0.toolsBox.l <= r0.tl.l /* Changed by w16-tv item 1: the tool group sits in the tool row above the lanes, at its left (was: a column left of the waveform) */,
      `AET ${W}: the tool group Select · Range · Marker · Beat here sits in the tool row above the waveform (tools ${JSON.stringify(r0.toolsBox)}, timeline x ${r0.tl && r0.tl.l}); Beat here waits for the analysis`)
    PL.step(JSON.stringify(r0.tabs) === '["Song*","History"]' && r0.timingBox && r0.asideLabel === 'Inspector', // Changed by w17-ainsp item 1 (was Timing · Stems · History)
      `AET ${W}: the inspector has Song · History; its Analysis section offers Analyse before the analysis ${JSON.stringify(r0.tabs)}`)
    await page.click(SH + '[data-testid="mpro-analyse"]')
    await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="mpro"]'); return e && e.dataset.analysis === 'done' }, SH, { timeout: 9000 }).catch(() => {})
    await page.waitForTimeout(800)
    for (const mode of ['dark', 'light']) {
      await paint(mode === 'light' ? 'light' : null); await page.waitForTimeout(200)
      const r = await read()
      if (mode === 'dark') PL.step(r.tempo && JSON.stringify(r.tabs) === '["Song*","History"]' /* Changed by w17-ainsp item 1 */ && r.tools[3].dis === false && (W === 496 || (r.aside && r.wave && r.aside.l >= r.wave.r && r.aside.w <= 340)),
        `AET ${W}: after the analysis the Tempo section holds the tempo editor (inspector ${JSON.stringify(r.aside)}), Beat here is on`)
      PL.step(r.tiny.length === 0 && r.pills.length === 0 && r.small.length === 0, `AET ${W} ${mode}: inspector controls >= 24 px, radius <= 4 px, nothing under the type floor ${JSON.stringify({ tiny: r.tiny, pills: r.pills, small: r.small })}`)
      await PL.shot(`audio-edit-tabs-timing-${W}-${mode}`)
      // Lane w39-p2-icons: the Audio tool row draws the same glyphs as Cut for the same tools, each tool its own glyph
      // (at 496 the row folds the rest into More: the tools still shown are checked).
      const gr = await require('../lib/glyph-row.cjs').glyphRow(page, SH + '[data-testid="aud-toolrow"]', 'testid', require('../lib/glyph-row.cjs').AUDIO, W === 1600 ? 11 : 4)
      PL.step(gr.ok, `AET ${W} ${mode}: Audio tool row, ${gr.text}`)
      // w12 M-131 + w12-look2: Snap on = the neutral pressed fill --fw-press (no accent border, no accent tint).
      const snapWas = await page.evaluate(s => (document.querySelector(s + '[data-testid="mpro-snap-toggle"]') || {}).getAttribute?.('aria-pressed') ?? null, SH)
      if (snapWas === 'false') await page.click(SH + '[data-testid="mpro-snap-toggle"]')
      await page.mouse.move(2, 2)
      await page.waitForFunction(s => (document.querySelector(s + '[data-testid="mpro-snap-toggle"]') || {}).getAttribute?.('aria-pressed') === 'true', SH, { timeout: 3000 }).catch(() => {})
      const snap = await optic('[data-testid="mpro-snap-toggle"]')
      const press = await optic('[data-testid="mpro-snap-toggle"]', 'position:absolute;width:1px;height:1px;background:var(--fw-press);color:var(--ui-text-primary)')
      PL.step(snap && snap.on === 'true' && press && snap.bg === press.want && snap.sh === 'none' && snap.color === press.wantColor && /^(rgba\(0, 0, 0, 0\)|transparent)$/.test(snap.border), `AET ${W} ${mode}: M-131 + w12-look2: Snap on = the neutral pressed fill --fw-press (no shadow, no accent border; the selection look on the strip measured Δ0) ${JSON.stringify(snap)}`)
      if (snapWas === 'false') await page.click(SH + '[data-testid="mpro-snap-toggle"]')
      if (W === 1600) await PL.shot(`audio-edit-tabs-m131-snap-${mode}`)
      const sf = await surfaces()
      const segs = { mode: await track('[data-testid="aud-mode"]'), tools: await track('[data-testid="aud-toolrow"] [data-group="Tool"]') }
      const segOn = { create: await optic('[data-testid="aud-mode"] button[aria-pressed="true"]'), select: await optic('[data-testid="aud-tool-select"]') }
      PL.step(isTrack(segs.mode) && isTrack(segs.tools) && segOn.create && segOn.create.on === 'true' && isSel(segOn.create) && segOn.select && segOn.select.on === 'true' && isSel(segOn.select),
        `AET ${W} ${mode}: M-133: Create/Edit and the tool column = a Hermes SegmentedControl (track ${JSON.stringify(segs)}; selected ${JSON.stringify(segOn)})`)
      const tr = await tiers()
      PL.step(tr && tr.tl === tr.well && tr.offN === 0 && tr.sizes.every(x => ['12px', '11px', '14px'].includes(x)) && tr.jump.every(x => x === '12px'), `AET ${W} ${mode}: M-140/M-141: waveform lane on the neutral well, Jump 12 px, every text on a Hermes tier, sizes 12/11/14 ${JSON.stringify(tr)}`)
      const tt = await textTab('[data-testid="aud-insp-tab-song"]') // Changed by w17-ainsp item 1 (the first tab is Song)
      PL.step(isTextTab(tt), `AET ${W} ${mode}: M-134: inspector tab Song selected = Hermes TextTab (text primary, 2 px underline currentColor 40 %) ${JSON.stringify(tt)}`)
      PL.step(sf.head === sf.want && Boolean(sf.raised) && sf.aside === sf.raised /* Changed by w17-ainsp item 1 (was --ui-bg-elevated) */ && (!('timing' in sf) || sf.timing === sf.want) && (!('box' in sf) || sf.box === sf.want), `AET ${W} ${mode}: M-132: the Audio header paints --ui-bg-elevated, the inspector --fw-s2 like the Tafel 4 inspectors ${JSON.stringify(sf)}`)
    }
    await paint(null)
    // 2. Range: a drag on the waveform sets IN-OUT (Select only seeks).
    const wb = (await read()).wave
    await page.mouse.move(wb.l + wb.w * 0.2, wb.t + wb.h / 2); await page.mouse.down(); await page.mouse.move(wb.l + wb.w * 0.4, wb.t + wb.h / 2, { steps: 4 }); await page.mouse.up(); await page.waitForTimeout(250)
    const sel = await read()
    await page.click(SH + '[data-testid="aud-tool-range"]')
    await page.mouse.move(wb.l + wb.w * 0.2, wb.t + wb.h / 2); await page.mouse.down(); await page.mouse.move(wb.l + wb.w * 0.4, wb.t + wb.h / 2, { steps: 4 }); await page.mouse.up(); await page.waitForTimeout(300)
    const rng = await read()
    const toSec = v => { const m = /^(\d+):(\d+(?:\.\d+)?)$/.exec(String(v || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : NaN }
    PL.step(sel.inN === '0:00.000' && rng.tools[1].on === 'true' && Math.abs(toSec(rng.inN) - 6) < 0.6 && Math.abs(toSec(rng.outN) - 12) < 0.6,
      `AET ${W}: Select only moves the playhead (IN ${sel.inN}); Range drags IN-OUT on the waveform (${rng.inN}-${rng.outN} for 20-40 % of 0:30)`)
    // 3. Marker: a click adds a marker there (one timeline apply, add_marker at the click time).
    await page.click(SH + '[data-testid="aud-tool-marker"]')
    await page.mouse.click(wb.l + wb.w * 0.5, wb.t + wb.h / 2); await page.waitForTimeout(600)
    const mk = await page.evaluate(() => window.__stems.calls.filter(c => c.url === '/projects/timeline/apply').slice(-1)[0])
    const op = mk && mk.body.ops[0]
    PL.step(op && op.op === 'add_marker' && op.kind === 'music' && Math.abs(op.frame / 24 - 15) < 0.7,
      `AET ${W}: Marker adds a marker where the waveform was clicked (${JSON.stringify(op && { op: op.op, frame: op.frame, s: op.frame / 24 })} for 50 % of 0:30)`)
    // 4. Beat here: the grid starts at the playhead (the same grid correction as the inspector's button).
    await page.click(SH + '[data-testid="aud-tool-select"]')
    await page.mouse.click(wb.l + wb.w * 0.3, wb.t + wb.h / 2); await page.waitForTimeout(250)
    const previews = await page.evaluate(() => (window.__fake.tm && window.__fake.tm.calls ? window.__fake.tm.calls.filter(c => c.url === '/music/map/preview').length : 0))
    await page.click(SH + '[data-testid="aud-tool-beat"]'); await page.waitForTimeout(900)
    const after = await page.evaluate(() => (window.__fake.tm && window.__fake.tm.calls ? window.__fake.tm.calls.filter(c => c.url === '/music/map/preview').length : 0))
    // Changed by w17-ainsp item 2 (charta audio decision 14: every timing edit is stored at once; was 'Unsaved changes').
    const state = await page.waitForFunction(s => (document.querySelector(s + '[data-testid="fmu-timing-state"]') || {}).textContent === 'Saved', SH, { timeout: 8000 }).then(() => 'Saved', () => page.evaluate(s => (document.querySelector(s + '[data-testid="fmu-timing-state"]') || {}).textContent, SH))
    PL.step(state === 'Saved' && after > previews, `AET ${W}: Beat here moves the grid to the playhead and is stored at once (timing: ${state}; previews ${previews} -> ${after})`)
    // 5. Stems tab: model, split, Separate; S / M here = the lanes under the waveform.
    // Changed by w17-ainsp item 3 (Tafel 2 D2.s2a: the Stems tab is the Stems section): open the section.
    if (!(await page.$(SH + '[data-blk="stems"] .fw-sec-b'))) await page.click(SH + '[data-blk="stems"] .fw-sec-h')
    await page.waitForSelector(SH + '[data-blk="stems"] [data-testid="aud-insp-separate"]', { timeout: 6000 })
    const s0 = await read()
    await page.click(SH + '[data-testid="aud-insp-separate"]'); await page.waitForTimeout(800)
    await page.click(SH + '[data-testid="aud-insp-stem"][data-id="vocals"] button[data-field="solo"][title="Solo Vocals"]'); await page.waitForTimeout(300)
    const s1 = await read()
    const start = await page.evaluate(() => window.__stems.calls.filter(c => c.url === '/audio/stems/start').slice(-1)[0])
    PL.step(s0.stemsModel === 'HDEMUCS · Local' && start && start.body.split === 'four' && s1.stemRows.join() === 'vocals:true/false,drums:false/false,bass:false/false,other:false/false' && s1.stemOrder.join() === 'mute+solo,mute+solo,mute+solo,mute+solo' && s1.lanes.join() === 'vocals:true,drums:false,bass:false,other:false',
      `AET ${W}: the Stems tab shows ${s0.stemsModel}, separates (split ${start && start.body.split}) and Solo Vocals there = the lanes (${s1.lanes.join(' ')})`)
    await PL.shot(`audio-edit-tabs-stems-${W}`)
    // 6. History lists what was done (you), newest first.
    await page.click(SH + '[data-testid="aud-insp-tab-history"]'); await page.waitForTimeout(300)
    const h = await read()
    const kept = await page.evaluate(() => window.__stems.calls.filter(c => c.url === '/voice/history/add' && c.body.project_ref.project_id === 'prj_' + '7'.repeat(32)).map(c => c.body.text))
    PL.step(h.hist.length >= 3 && h.hist.some(x => /Stems · 4/.test(x)) && h.hist.some(x => /Marker at/.test(x)) && h.hist.some(x => /Beat here at/.test(x)) && h.hist0by === 'artist' /* w33-design GEM-231: who = the shared row's icon, data-by */ && kept.length >= 3,
      `AET ${W}: History lists what was done (${h.hist.slice(0, 3).join(' | ')}) and keeps it with the project (/voice/history/add × ${kept.length})`)
    await PL.shot(`audio-edit-tabs-history-${W}`)
  }
  await page.evaluate(() => { window.__fake.unanalysed = false })
  PL.frame = null
  await page.setViewportSize({ width: 1600, height: 1000 })
}
