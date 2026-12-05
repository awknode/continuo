'use strict'
// Film Suite page-live section W10Audio (run alone with --only W10Audio): lane w10-audio, the Audio page brought to its
// approved boards (E15 / E17 / E18). One step per audit row; each fails on the base bundle with the measured value.
// 1600x1000 and the 496x790 pane, dark and light where the row is about look.
module.exports = PL => async () => {
  const page = PL.page
  const SH = '[data-slot="shoot"] '
  const THEMES = require('./music-themes.cjs')
  const paint = mode => page.evaluate(vars => { let st = document.getElementById('music-theme'); if (!vars) { if (st) st.remove(); return } if (!st) { st = document.createElement('style'); st.id = 'music-theme'; document.head.appendChild(st) } st.textContent = ':root{' + Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';') + '}html,body,#root{background:' + vars['--ui-bg-chrome'] + '!important}' }, mode ? THEMES[mode] : null)
  const PROJECT = { project_id: 'prj_' + '8'.repeat(32), name: 'Harbour', revision: 1, approved_roots: ['C:/music'], shoot: { revision: 1, state: {} } }
  const FAKE = () => {
    const base = window.fakeRest
    const S = window.__w10 = { calls: [], tl: { revision: 1, state: { active: 'tl_1', slots: [], timelines: [{ id: 'tl_1', name: 'Cut 1', rate: { num: 24, den: 1 }, format: { width: 1280, height: 704, fit: 'fit' }, start_tc_frame: 86400, transitions: [], markers: [],
      tracks: [{ id: 'V1', kind: 'video', role: 'storyline', enabled: true, locked: false, items: [] }, { id: 'M1', kind: 'music', enabled: true, locked: false, music: null }] }] } } }
    window.fakeRest = async (url, opts = {}) => {
      const b = opts.body || {}
      if (url.startsWith('/audio/stems/')) {
        if (url === '/audio/stems/read') return { ok: true, result: null, splits: { four: { ready: true, reasons: [] }, vocals_rest: { ready: true, reasons: [] } }, models: { four: 'HDEMUCS', vocals_rest: 'Mel-Band RoFormer' } }
        if (url === '/audio/stems/start') { const peaks = Array.from({ length: 64 }, (_, i) => { const a = Math.abs(Math.sin(i / 5)) * 0.6 + 0.05; return [-a, a] }); return { ok: true, status: 'done', result: { split: b.split, stems: ['vocals', 'drums', 'bass', 'other'].map(id => ({ id, label: id[0].toUpperCase() + id.slice(1), peaks })), measured: { lengths_equal: true, residual_db: -28.1 } } } }
        return { ok: true }
      }
      if (url === '/media/probe' && /long-song\.wav$/.test(String(b.path || ''))) return { path: b.path, bytes: 5760044, kind: 'audio', seconds: 30, samples: 1440000, sample_rate: 48000, channels: 2, codec: 'pcm_s16le' }
      if (url === '/voice/history/read') return { entries: [] }
      if (url === '/voice/history/add') return { entry: { by: 'artist', text: b.text, at: Date.now() / 1000 } }
      if (url === '/projects/timeline/read') return { exists: true, revision: S.tl.revision, updated_at: null, label: '', by: 'artist', state: S.tl.state }
      if (url === '/projects/timeline/apply') { S.calls.push({ url, body: JSON.parse(JSON.stringify(b)) }); S.tl.revision += 1; return { revision: S.tl.revision, created: [] } }
      return base(url, opts)
    }
  }
  let extraBefore = null
  const boot = async (vp, analysed, opened = false) => {
    PL.frame = vp.width === 496 ? { w: 496, h: vp.height } : null
    await page.setViewportSize(vp.width === 496 ? { width: 496 + 960, height: vp.height } : vp)
    await page.evaluate(() => { if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false } }).catch(() => {})
    PL.shootLive = true
    PL.savedStorage = { 'filmSuite.page.module': 'shoot', 'filmSuite.page.jobsOpen': false }
    await PL.install('full', { before: [FAKE].concat(extraBefore || []) })
    await page.evaluate(a => { window.__fake.unanalysed = !a; window.__fake.analyseMs = 400; window.__fake.tm = { calls: [], by: {}, conflict: false } }, analysed)
    if (!opened) await page.evaluate(p => window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 1010 }), PROJECT)
    else {
      // Open the project the way the artist does (markers live in its timeline), as audio-edit-tabs does.
      await page.evaluate(p => {
        const session = new Map()
        Object.defineProperty(window, 'sessionStorage', { configurable: true, value: { getItem: k => session.has(k) ? session.get(k) : null, setItem: (k, v) => session.set(k, String(v)), removeItem: k => session.delete(k) } })
        const before = window.fakeRest
        window.fakeRest = (url, opts) => url === '/projects/open' ? Promise.resolve({ project: p, shoot: { revision: 1, state: { approvedRoots: p.approved_roots } } }) : before(url, opts)
        window.__pickList = ['D:/harbour']; window.hermesDesktop.selectPaths = async () => ['D:/harbour']
        window.__changeShootContext('open-project')
      }, PROJECT)
      const chooser = page.locator('[data-testid="project-start"] button', { hasText: /^Open folder…$/ })
      for (let i = 0; i < 20 && !(await chooser.count()); i++) { await page.waitForSelector('[data-testid="project-start"]', { timeout: 250 }).catch(() => {}); await page.evaluate(() => window.__changeShootContext('open-project')) }
      await chooser.click()
      await page.waitForSelector('[data-seg="music"]', { timeout: 6000 }).catch(() => {})
    }
    await page.click('[data-seg="music"]').catch(() => {})
    await page.waitForSelector(SH + '[data-testid="fmu-empty"]', { timeout: 8000 }).catch(() => {})
    await page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['C:/music/long-song.wav'] })
    await require('./audio-edit-open-song.cjs')(page, SH)
    await page.waitForSelector(SH + '[data-testid="aud-tools"]', { timeout: 15000 }).catch(() => {})
    await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="mpro"]'); return e && e.dataset.analysis }, SH, { timeout: 9000 }).catch(() => {})
  }
  const analyse = async () => {
    await page.click(SH + '[data-testid="mpro-analyse"]')
    await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="mpro"]'); return e && e.dataset.analysis === 'done' }, SH, { timeout: 9000 }).catch(() => {})
  }
  // Item 1: the one (enabled) primary of Edit is "Use in Cut" in the inspector footer (at its bottom at 1600) with the source "Mix · IN–OUT".
  const useInCut = () => page.evaluate(s => {
    const q = x => document.querySelector(s + x), vis = e => e && e.getClientRects().length && !e.closest('[hidden]')
    const edit = q('[data-testid="fmu"]'), head = q('[data-testid="fmu-controls"]'), insp = q('[data-testid="fmu-aside"]') /* Changed by w17-ainsp item 1: the footer is the frame's (Tafel 4), below the body aud-insp-edit */, foot = q('[data-testid="aud-insp-foot"]')
    const prim = edit ? [...edit.querySelectorAll('.fw-btn-primary, [data-primary="true"]')].filter(vis).filter(b => !b.disabled) : []
    const go = q('[data-testid="aud-use-in-cut"]'), src = q('[data-testid="aud-use-source"]')
    const R = e => { if (!e) return null; const b = e.getBoundingClientRect(); return { t: Math.round(b.top), b: Math.round(b.bottom), l: Math.round(b.left), r: Math.round(b.right), h: Math.round(b.height) } }
    return { headUse: head ? [...head.querySelectorAll('button')].filter(vis).map(b => b.textContent).filter(t => /Use/.test(t)) : [], prim: prim.map(b => b.textContent),
      go: go ? { text: go.textContent, dis: go.disabled || go.getAttribute('aria-disabled') === 'true', h: R(go).h, inFoot: !!(foot && foot.contains(go)) } : null,
      src: src ? { value: src.selectedOptions[0] && src.selectedOptions[0].textContent, opts: [...src.options].map(o => o.textContent), h: R(src).h } : null,
      foot: R(foot), insp: R(insp), aside: R(q('[data-testid="fmu-aside"]')) }
  }, SH)

  for (const vp of [{ width: 1600, height: 1000 }, { width: 496, height: 790 }]) {
    const W = vp.width
    await boot(vp, true)
    await page.waitForFunction(s => { const b = document.querySelector(s + '[data-testid="aud-use-in-cut"]'); return b && !b.disabled }, SH, { timeout: 6000 }).catch(() => {})
    for (const mode of ['dark', 'light']) {
      await paint(mode === 'light' ? 'light' : null)
      const u = await useInCut()
      PL.step(u.headUse.length === 0 && u.prim.length === 1 && u.prim[0] === 'Use in Cut' && u.go && u.go.inFoot && !u.go.dis && u.go.h >= 24 && u.src && u.src.h >= 24 && u.src.value === 'Mix · IN–OUT' && u.src.opts.includes('Mix · Whole file') && u.foot && u.insp && u.foot.b <= u.insp.b + 1 && (W === 496 || (u.aside && Math.abs(u.foot.b - u.aside.b) <= 2)),
        `W10A-1 ${W} ${mode}: the one (enabled) primary of Edit is "Use in Cut" in the inspector footer (at its bottom at 1600) with the source "Mix · IN–OUT"; nothing "Use" in the header ${JSON.stringify(u)}`)
      await PL.shot(`w10-audio-use-in-cut-${W}-${mode}`)
    }
    await paint(null)
    if (W === 1600) {
      const before = await page.evaluate(() => window.__w10.calls.length)
      await page.selectOption(SH + '[data-testid="aud-use-source"]', 'mix-whole').catch(() => {})
      await page.click(SH + '[data-testid="aud-use-in-cut"]').catch(() => {})
      await page.waitForFunction(n => window.__w10.calls.length > n, before, { timeout: 6000 }).catch(() => {})
      const a = await page.evaluate(() => window.__w10.calls.filter(c => c.url === '/projects/timeline/apply').slice(-1)[0])
      const op = a && a.body.ops && a.body.ops[0]
      const mod = await page.evaluate(() => (document.querySelector('[data-testid="film-suite-page"]') || { dataset: {} }).dataset.module)
      PL.step(op && op.op === 'place_music' && op.duration_frames === 720 && mod === 'timeline', `W10A-1 1600: Use in Cut with "Mix · Whole file" places the whole song (place_music ${JSON.stringify(op && { op: op.op, frames: op.duration_frames })}) and shows Cut (${mod})`)
    }
  }
  // Item 2: Undo / Redo in the header, wired to what Edit does (IN-OUT, markers); Ctrl+Z / Ctrl+Shift+Z.
  const hdr = () => page.evaluate(s => { const head = document.querySelector(s + '[data-testid="fmu-controls"]'); const b = id => { const e = head && head.querySelector(`[data-testid="${id}"]`); if (!e) return null; const r = e.getBoundingClientRect(); return { dis: e.disabled || e.getAttribute('aria-disabled') === 'true', h: Math.round(r.height), w: Math.round(r.width), title: e.title, inHead: r.top >= head.getBoundingClientRect().top - 1 && r.bottom <= head.getBoundingClientRect().bottom + 1 } }
    return { u: b('aud-undo-b'), r: b('aud-redo-b'), inT: (document.querySelector(s + '[data-testid="mpro-in"]') || {}).value } }, SH)
  const setIn = async v => { await page.fill(SH + '[data-testid="mpro-in"]', v); await page.press(SH + '[data-testid="mpro-in"]', 'Enter') }
  for (const vp of [{ width: 1600, height: 1000 }, { width: 496, height: 790 }]) {
    const W = vp.width
    await boot(vp, true)
    await page.waitForSelector(SH + '[data-testid="aud-undo-b"]', { timeout: 6000 }).catch(() => {})
    const h0 = await hdr()
    await setIn('0:10')
    // The committed IN is published by the field's own formatted value (one render after Undo turns on, measured 1-2 ms).
    await page.waitForFunction(s => { const b = document.querySelector(s + '[data-testid="aud-undo-b"]'); return b && !b.disabled && b.getAttribute('aria-disabled') !== 'true' && (document.querySelector(s + '[data-testid="mpro-in"]') || {}).value === '0:10.000' }, SH, { timeout: 3000 }).catch(() => {})
    const h1 = await hdr()
    await page.click(SH + '[data-testid="aud-undo-b"]').catch(() => {})
    await page.waitForFunction(s => (document.querySelector(s + '[data-testid="mpro-in"]') || {}).value === '0:00.000', SH, { timeout: 3000 }).catch(() => {})
    const h2 = await hdr()
    await page.evaluate(() => document.activeElement && document.activeElement.blur())
    await page.keyboard.press('Control+Shift+z')
    await page.waitForFunction(s => (document.querySelector(s + '[data-testid="mpro-in"]') || {}).value === '0:10.000', SH, { timeout: 3000 }).catch(() => {})
    const h3 = await hdr()
    PL.step(h0.u && h0.r && h0.u.dis && h0.r.dis && h0.u.inHead && h0.u.h >= 24 && h0.u.w >= 24 && h1.inT === '0:10.000' && !h1.u.dis && /IN–OUT 0:10\.0/.test(h1.u.title) && h2.inT === '0:00.000' && !h2.r.dis && h3.inT === '0:10.000',
      `W10A-2 ${W}: Undo / Redo in the header (off at first ${JSON.stringify(h0.u)}); IN 0:10 -> Undo (${h1.u && h1.u.title}) back to ${h2.inT}; Ctrl+Shift+Z redoes (${h3.inT})`)
    await PL.shot(`w10-audio-undo-${W}`)
    if (W === 1600) {
      await boot(vp, true, true)
      await page.waitForSelector(SH + '[data-testid="aud-tool-marker"]', { timeout: 6000 }).catch(() => {})
      await page.click(SH + '[data-testid="aud-tool-marker"]')
      const wb = await page.evaluate(s => { const b = document.querySelector(s + '[data-testid="mpro-wave"]').getBoundingClientRect(); return { l: b.left, t: b.top, w: b.width, h: b.height } }, SH)
      await page.mouse.click(wb.l + wb.w * 0.5, wb.t + wb.h / 2)
      await page.waitForFunction(() => window.__w10.calls.filter(c => c.url === '/projects/timeline/apply').length >= 1, null, { timeout: 4000 }).catch(() => {})
      await page.click(SH + '[data-testid="aud-tool-select"]')
      await page.waitForFunction(s => /Marker at/.test((document.querySelector(s + '[data-testid="aud-undo-b"]') || {}).title || ''), SH, { timeout: 3000 }).catch(() => {})
      await page.click(SH + '[data-testid="aud-undo-b"]').catch(() => {})
      await page.waitForFunction(() => window.__w10.calls.filter(c => c.url === '/projects/timeline/apply').length >= 2, null, { timeout: 4000 }).catch(() => {})
      const ops = await page.evaluate(() => window.__w10.calls.filter(c => c.url === '/projects/timeline/apply').map(c => c.body.ops[0]))
      const why = await page.evaluate(s => ({ empty: (document.querySelector(s + '[data-testid="mpro-markers-empty"]') || {}).textContent, title: (document.querySelector(s + '[data-testid="aud-undo-b"]') || {}).title, urls: (window.__fake.calls || []).map(c => typeof c === 'string' ? c : c.url).filter(u => /timeline/.test(u)).slice(-6) }), SH)
      PL.step(ops.length === 2 && ops[0].op === 'add_marker' && ops[1].op === 'remove_marker' && ops[1].id === ops[0].id, `W10A-2 1600: Undo of a marker removes it with the timeline's own verb ${JSON.stringify(ops.map(o => o && [o.op, o.id]))} ${JSON.stringify(why)}`)
    }
  }
  // Item 3: the overview strip with its viewport is above the waveform at every zoom; dragging it scrolls, wheel zooms.
  for (const vp of [{ width: 1600, height: 1000 }, { width: 496, height: 790 }]) {
    const W = vp.width
    await boot(vp, false)
    const ov = () => page.evaluate(s => { const o = document.querySelector(s + '[data-testid="mpro-overview"]'), w = document.querySelector(s + '[data-testid="mpro-ov-window"]'), wave = document.querySelector(s + '[data-testid="mpro-wave"]'), tl = document.querySelector(s + '[data-testid="mpro-tl"]')
      if (!o) return null; const b = o.getBoundingClientRect(), wb = w.getBoundingClientRect(), vb = wave.getBoundingClientRect()
      return { t: Math.round(b.top), b: Math.round(b.bottom), l: b.left, w: b.width, h: Math.round(b.height), win: Math.round(wb.width), above: b.bottom <= vb.top, vs: Number(tl.dataset.viewStart), ve: Number(tl.dataset.viewEnd) } }, SH)
    const o0 = await ov()
    if (o0) { await page.mouse.move(o0.l + o0.w * 0.5, o0.t + o0.h / 2); for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -100) }
    await page.waitForFunction(s => { const t = document.querySelector(s + '[data-testid="mpro-tl"]'); return t && Number(t.dataset.viewEnd) - Number(t.dataset.viewStart) < 25 }, SH, { timeout: 3000 }).catch(() => {})
    const o1 = await ov()
    if (o1) { await page.mouse.move(o1.l + o1.w * 0.5, o1.t + o1.h / 2); await page.mouse.down(); await page.mouse.move(o1.l + o1.w * 0.85, o1.t + o1.h / 2, { steps: 5 }); await page.mouse.up() }
    await page.waitForFunction(([s, v]) => { const t = document.querySelector(s + '[data-testid="mpro-tl"]'); return t && Number(t.dataset.viewStart) > v + 3 }, [SH, o1 ? o1.vs : 0], { timeout: 3000 }).catch(() => {})
    const o2 = await ov()
    PL.step(o0 && o0.above && o0.h >= 24 && o0.ve - o0.vs > 29 && o1 && o1.ve - o1.vs < 25 && o1.win < o0.win && o2 && o2.vs > o1.vs + 3,
      `W10A-3 ${W}: the overview strip sits above the waveform in the whole view too (${JSON.stringify(o0)}); wheel zooms (span ${o1 && (o1.ve - o1.vs).toFixed(1)} s), drag scrolls (start ${o1 && o1.vs.toFixed(1)} -> ${o2 && o2.vs.toFixed(1)} s)`)
    await PL.shot(`w10-audio-overview-${W}`)
  }
  // Items 4 + 5: the waveform is 220 px before stems; the stems controls are only in the Stems tab (nothing in the main
  // column before a separation); after one, the lanes sit right under the waveform and share the 220 px.
  const wv = () => page.evaluate(s => { const q = x => document.querySelector(s + x), w = q('[data-testid="mpro-wave"]'), c = q('[data-testid="mpro-wave"] [data-testid="mpro-canvas"]'), lanes = q('[data-testid="aud-stems"]'), insp = q('[data-testid="aud-insp-edit"]'), work = q('[data-testid="fmu-work"]')
    const wb = w && w.getBoundingClientRect(), lb = lanes && lanes.getBoundingClientRect()
    const outside = [...document.querySelectorAll(s + '[data-testid^="aud-stems-separate"], ' + s + '[data-testid="aud-stems-split"], ' + s + '[data-testid="aud-stems-model"], ' + s + '[data-testid="aud-insp-separate"]')].filter(e => e.getClientRects().length && !(insp && insp.contains(e))).map(e => e.dataset.testid)
    return { wave: wb ? Math.round(wb.height) : 0, canvas: c ? Math.round(c.getBoundingClientRect().height) : 0, lanes: lb ? Math.round(lb.height) : 0, gap: lb && wb ? Math.round(lb.top - wb.bottom) : null, outside, inWork: !!(lanes && work && work.contains(lanes)),
      align: (() => { const sv = q('[data-testid="aud-stem"] svg'); if (!sv || !wb) return null; const b = sv.getBoundingClientRect(); return { dl: Math.round(b.left - wb.left), dr: Math.round(b.right - wb.right) } })() } }, SH)
  for (const vp of [{ width: 1600, height: 1000 }, { width: 496, height: 790 }]) {
    const W = vp.width
    await boot(vp, false)
    const w0 = await wv()
    PL.step(w0.wave >= 216 && Math.abs(w0.canvas - w0.wave) <= 4 /* Changed by w25-audio2 item 1 (Audio board 2: the waveform fills the free lane height, >= 220 px; was a fixed 220) */ && w0.lanes === 0 && w0.outside.length === 0,
      `W10A-4/5 ${W}: before stems the waveform is >= 220 px (wave ${w0.wave}, canvas ${w0.canvas}) and no stems control sits outside the inspector ${JSON.stringify(w0.outside)}`)
    // Changed by w17-ainsp item 3 (Tafel 2 D2.s2a: the Stems tab is the inspector's Stems section): open the section.
    if (!(await page.$(SH + '[data-blk="stems"] .fw-sec-b'))) await page.click(SH + '[data-blk="stems"] .fw-sec-h').catch(() => {})
    await page.waitForSelector(SH + '[data-testid="aud-insp-separate"]', { timeout: 4000 }).catch(() => {})
    const tab = await page.evaluate(s => ({ sep: (document.querySelector(s + '[data-testid="aud-insp-separate"]') || {}).textContent || '', model: (document.querySelector(s + '[data-testid="aud-insp-stems-model"]') || {}).textContent || '' }), SH)
    await page.click(SH + '[data-testid="aud-insp-separate"]').catch(() => {})
    await page.waitForSelector(SH + '[data-testid="aud-stems"]', { timeout: 6000 }).catch(() => {})
    const w1 = await wv()
    PL.step(tab.sep === 'Separate stems' && tab.model === 'HDEMUCS · Local' && w1.lanes > 0 && Math.abs(w1.wave + w1.lanes - w0.wave) <= 6 /* Changed by w25-audio2 item 1 (Audio board 2: the waveform fills the free lane height, >= 220 px; was a fixed 220): the stems share the waveform's room */ && w1.gap !== null && w1.gap >= 0 && w1.gap <= 4 && w1.align && Math.abs(w1.align.dl) <= 1 && Math.abs(w1.align.dr) <= 1,
      `W10A-4/5 ${W}: the Stems tab offers "${tab.sep}" (${tab.model}); after it the lanes sit right under the waveform (gap ${w1.gap} px) and share the waveform's ${w0.wave} px (wave ${w1.wave} + lanes ${w1.lanes}); each stem envelope spans the waveform's x range ${JSON.stringify(w1.align)}`)
    await PL.shot(`w10-audio-stems-${W}`)
  }
  // Item 6 (E18): "Beats and sections" before an analysis: the engine select follows the engine list's default (Beat
  // This! when installed, librosa when not: never hard-coded), is >= 24 px; the hint is facts only ("Local", the time
  // only from an estimate). The fake answers the list with librosa as the default once (Beat This! not installed).
  for (const vp of [{ width: 1600, height: 1000 }, { width: 496, height: 790 }]) {
    const W = vp.width
    await boot(vp, false)
    const ab = () => page.evaluate(s => { const sel = document.querySelector(s + '[data-testid="mpro-analyse-box"] select'), hint = document.querySelector(s + '[data-testid="mpro-analyse-hint"]'), t = document.querySelector(s + '[data-blk="analysis"] .fw-sec-t') /* Changed by w17-ainsp item 1: the box is the Analysis section (was .mpro-ab-title) */
      return sel ? { value: sel.value, h: Math.round(sel.getBoundingClientRect().height), hint: hint && hint.textContent, title: t && parseFloat(getComputedStyle(t).fontSize) } : null }, SH)
    const a0 = await ab()
    PL.step(a0 && a0.value === 'beat_this' && a0.h >= 24 && /^Local( · about \d+ s)?$/.test(a0.hint) && [11, 12, 14].includes(a0.title),
      `W10A-6 ${W}: Analyse offers the list's default (${a0 && a0.value}), select ${a0 && a0.h} px, hint "${a0 && a0.hint}", title ${a0 && a0.title} px`)
    if (W === 1600) {
      // The same rule without Beat This! installed (the list then says librosa is the default) and with an estimate.
      // The pure rule straight from the source module (esbuild, no network), as the page uses it.
      const path = require('path'), esb = require(path.join(process.env.NODE_PATH || '', 'esbuild'))
      const src = path.join(__dirname, '../../desktop/film-suite/src/music/pro/music-bridge-snapshot.js')
      const code = require('fs').readFileSync(src, 'utf8'), body = code.slice(code.indexOf('function musicAnalyseChoice'), code.indexOf('// Heights of the ruler'))
      const choice = new Function(esb.transformSync(body, { loader: 'js' }).code + '; return musicAnalyseChoice')()
      const off = [{ id: 'beat_this', label: 'Beat This!', installed: false, default: false }, { id: 'librosa', label: 'librosa', installed: true, default: true, seconds_estimate: 19.6 }]
      const c1 = choice ? choice(off, 'beat_this') : null, c2 = choice ? choice([{ id: 'beat_this', installed: true, default: true }, { id: 'librosa', installed: true }], '') : null
      PL.step(c1 && c1.engine === 'librosa' && c1.hint === 'Local · about 20 s' && c2 && c2.engine === 'beat_this' && c2.hint === 'Local',
        `W10A-6: the engine comes from the list (not installed Beat This! -> ${c1 && c1.engine}, "${c1 && c1.hint}"; installed -> ${c2 && c2.engine}, "${c2 && c2.hint}")`)
    }
  }
  // Item 8: polish. The folder note is short (no prose, never "Music" on Audio) with Undo; AA >= 3:1 for every text of
  // the Edit surface (disabled ones included) in both themes; one BPM style ("120 BPM").
  const FM = require('../lib/frame-measure.cjs')
  for (const vp of [{ width: 1600, height: 1000 }, { width: 496, height: 790 }]) {
    const W = vp.width
    await boot(vp, false)
    for (const mode of ['dark', 'light']) {
      // The Hermes light tokens of the frame lanes (frame-measure LIGHT), so the shared buttons are re-skinned too.
      await FM.theme(page, mode)
      const a = await FM.audit(page, SH + '[data-testid="fmu"]', { minContrast: 3 })
      PL.step(a && a.lowC.length === 0, `W10A-8 ${W} ${mode}: every text of Audio Edit (before the analysis, disabled ones too) reads >= 3:1 (min ${a && a.minC}; low ${JSON.stringify(a && a.lowC.slice(0, 6))})`)
      await PL.shot(`w10-audio-aa-${W}-${mode}`)
    }
    await FM.theme(page, 'dark')
    if (W !== 1600) continue
    await analyse()
    const bpm = await page.evaluate(s => { const t = (document.querySelector(s + '[data-testid="fmu"]') || {}).innerText || ''; return { upper: (t.match(/\d+(?:\.\d)?\?? BPM/g) || []).length /* Changed by p13-aud item 3: the unsure mark "120? BPM" */, lower: (t.match(/\d+(?:\.\d)? ?bpm/g) || []).length, tempo: (document.querySelector(s + '[data-testid="aud-tempo"]') || {}).textContent, toolbar: document.querySelector(s + '[data-testid="mpro-tempo"]') !== null } }, SH) // p12-audb (AUD-019): the one tempo readout is the header's
    PL.step(bpm.upper >= 1 && bpm.lower === 0 && bpm.tempo === '120? BPM' /* Changed by p13-aud item 3 (was '120 BPM') */ && !bpm.toolbar, `W10A-8 1600: one BPM style on Audio ("120 BPM" ×${bpm.upper}, "bpm" ×${bpm.lower}; tempo fact "${bpm.tempo}")`)
    // A song outside the project's folders: the folder is approved with a short note and Undo (an opened project, so
    // the folder change is the project's metadata PUT).
    await boot(vp, true, true)
    await page.evaluate(() => { window.__fake.metaPuts = []; const prev = window.fakeRest; window.fakeRest = async (url, opts = {}) => { if (url === '/projects/metadata' && opts.body && opts.body.approved_roots) { window.__fake.metaPuts.push(opts.body.approved_roots); return { revision: (Number(opts.body.expected_revision) || 1) + 1, project: { project_id: opts.body.project_ref.project_id, name: 'Harbour', approved_roots: opts.body.approved_roots } } }; return prev(url, opts) }; window.hermesDesktop.selectPaths = async () => ['C:/songs/long-song.wav'] })
    await require('./audio-edit-open-song.cjs')(page, SH)
    await page.waitForSelector(SH + '[data-testid="fmu-folder-note"]', { timeout: 6000 }).catch(() => {})
    const note = await page.evaluate(s => { const n = document.querySelector(s + '[data-testid="fmu-folder-note"]'); if (!n) return null; const r = n.getBoundingClientRect(), h = document.querySelector(s + '[data-testid="fmu-controls"]').getBoundingClientRect(); return { text: n.textContent, undo: !!n.querySelector('[data-testid="fmu-folder-note-undo"]'), h: Math.round(r.height), inHead: r.bottom <= h.bottom + 1 } }, SH)
    await PL.shot('w10-audio-folder-note-1600')
    await page.click(SH + '[data-testid="fmu-folder-note-undo"]').catch(() => {})
    await page.waitForFunction(() => window.__fake.metaPuts.length >= 2, null, { timeout: 4000 }).catch(() => {})
    const puts = await page.evaluate(() => window.__fake.metaPuts)
    const gone = await page.evaluate(s => !document.querySelector(s + '[data-testid="fmu-folder-note"]'), SH)
    PL.step(note && /^Folder added · songs/.test(note.text) && !/Music|your folders/.test(note.text) && note.undo && note.h <= 32 && gone && puts.length >= 2 && !puts[puts.length - 1].includes('C:/songs'),
      `W10A-8 1600: the folder note is short with Undo (${JSON.stringify(note)}); Undo takes the folder off again (${JSON.stringify(puts)})`)
  }
  // Item 9 (OPEN QUESTION, src/media/** is not this lane's): on Audio the Media column is filtered to sound and must list
  // the song that is open. Today it lists the result feed only (studio jobs), never the folder's sound files, so it says
  // "0 of N" with long-song.wav open. Expected to stay red until the column lane adds folder sounds.
  // W10A-9 (owner decision, board E15 "no second collection", E3-spalte): on Audio the column lists the sound files of the
  // approved folders (here C:/music: the open song and a second sound; a picture there is not listed), filtered to sound,
  // the open song marked; the count says what it counts and equals the agent's media state.
  {
    extraBefore = () => { window.__fake.mediaFiles = { 'C:/music': [
      { path: 'C:/music/long-song.wav', name: 'long-song.wav', kind: 'audio', bytes: 5760044, modified: Date.now() / 1000 - 60, duration: 30, sample_rate: 48000, channels: 2 },
      { path: 'C:/music/room-tone.wav', name: 'room-tone.wav', kind: 'audio', bytes: 960044, modified: Date.now() / 1000 - 120, duration: 5, sample_rate: 48000, channels: 2 },
      { path: 'C:/music/cover.png', name: 'cover.png', kind: 'image', bytes: 20000, modified: Date.now() / 1000 - 30 }] } }
    await boot({ width: 1600, height: 1000 }, false)
    extraBefore = null
    await page.waitForFunction(() => { const c = document.querySelector('[data-testid="media-column"]'); return c && c.querySelectorAll('[data-testid="media-col-item"]').length >= 2 }, null, { timeout: 9000 }).catch(() => {})
    const mc = await page.evaluate(() => { const c = document.querySelector('[data-testid="media-column"]'); if (!c) return null
      const items = [...c.querySelectorAll('[data-testid="media-col-item"]')]
      return { types: c.dataset.types, count: (c.querySelector('[data-testid="media-col-count"]') || {}).textContent || '', kinds: [...new Set(items.map(i => i.dataset.kind))], names: items.map(i => i.title),
        current: items.filter(i => i.getAttribute('aria-current') === 'true').map(i => i.title), media: ((window.__fm && window.__fm.bridge && window.__fm.bridge.states) || []).map(s => s.media).filter(Boolean).slice(-1)[0] || null } })
    const n = mc ? mc.names.length : -1
    PL.step(mc && mc.types === 'audio' && JSON.stringify(mc.kinds) === '["audio"]' && mc.names.includes('long-song.wav') && mc.names.includes('room-tone.wav') && !mc.names.includes('cover.png') && JSON.stringify(mc.current) === '["long-song.wav"]' && mc.count === `${n} of ${n} sounds`,
      `W10A-9: on Audio the column (types ${mc && mc.types}) lists the folder sounds (long-song.wav, room-tone.wav; not cover.png), the open song marked, the count says what it counts ("${mc && mc.count}") ${JSON.stringify(mc)}`)
    await PL.shot('w10-audio-media-column-1600')
  }
  await page.evaluate(() => { window.__fake.unanalysed = false })
  PL.frame = null
  await page.setViewportSize({ width: 1600, height: 1000 })
}
