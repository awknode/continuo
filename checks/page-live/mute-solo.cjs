'use strict'
// Page-live section W39Ms (--only W39Ms), lane w39-p2-icons3 item 1 (maintainer review). Every place with Mute / Solo is measured in the DOM, dark
// and light: Cut's sound track heads (A1-A3), Audio's stem lane heads and Audio's inspector stem rows. Per button: box,
// gap, order M then S, font, radius, border, paint idle / hover / pressed for Mute and for Solo, and the tooltip form.
// One step per theme: every place equals Cut's numbers. W39MS_OUT=<dir> also writes real-pixel crops (the board's input).
const path = require('path')
module.exports = PL => async () => {
  const { page, fs } = PL
  const OUT = process.env.W39MS_OUT || ''
  const THEMES = require('./music-themes.cjs')
  const TL = '[data-slot="timeline"] ', SH = '[data-slot="shoot"] '
  const DOCS = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'timeline', 'sound', 'docs.json'), 'utf8'))
  const paint = mode => page.evaluate(vars => { let st = document.getElementById('music-theme'); if (!vars) { if (st) st.remove(); return } if (!st) { st = document.createElement('style'); st.id = 'music-theme'; document.head.appendChild(st) } st.textContent = ':root{' + Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';') + '}html,body,#root{background:' + vars['--ui-bg-chrome'] + '!important}' }, mode ? THEMES[mode] : null)
  const guarded = async (name, fn) => { try { await fn() } catch (error) { PL.step(false, `W39Ms ${name}: the item stopped: ${String(error && error.message || error).split(String.fromCharCode(10))[0]}`) } }
  // One button's look; `hover` = the mouse rests on it (transitions off for a settled read).
  const look = sel => page.evaluate(s => {
    const e = document.querySelector(s); if (!e) return null
    const r = e.getBoundingClientRect(), cs = getComputedStyle(e)
    return { w: +r.width.toFixed(2), h: +r.height.toFixed(2), radius: cs.borderTopLeftRadius, bw: cs.borderTopWidth, bc: cs.borderTopStyle === 'none' || cs.borderTopWidth === '0px' ? 'none' : cs.borderTopColor,
      family: cs.fontFamily, size: cs.fontSize, weight: cs.fontWeight, lh: cs.lineHeight, ls: cs.letterSpacing, bg: cs.backgroundColor, color: cs.color, shadow: cs.boxShadow, opacity: cs.opacity, text: e.textContent, title: e.title }
  }, sel)
  const pairGeo = (m, s) => page.evaluate(([m, s]) => { const a = document.querySelector(m), b = document.querySelector(s); if (!a || !b) return null; const A = a.getBoundingClientRect(), B = b.getBoundingClientRect(); return { mFirst: A.left < B.left, gap: +(B.left - A.right).toFixed(2), dy: +(B.top - A.top).toFixed(2) } }, [m, s])
  // Two frames after the condition: the hover / theme paint is in the computed style (transitions are off).
  const frames = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
  const pointer = (sel, type) => page.evaluate(([s, t]) => { window.__w39msPointer = false; const e = document.querySelector(s); if (e) e.addEventListener(t, () => { window.__w39msPointer = true }, { once: true }) }, [sel, type])
  const delivered = () => page.waitForFunction(() => window.__w39msPointer === true, null, { timeout: 5000 })
  const hovered = async sel => { await pointer(sel, 'mouseover'); await page.hover(sel); await delivered(); await frames(); const v = await look(sel); await pointer(sel, 'mouseout'); await page.mouse.move(2, 2); await delivered(); await frames(); return v }
  const painted = async mode => { await paint(mode === 'light' ? 'light' : null); await NOTRANS(); await page.waitForFunction(light => Boolean(document.getElementById('music-theme')) === light, mode === 'light', { timeout: 5000 }); await frames() }
  const crop = async (sel, name, pad = 6) => {
    if (!OUT) return
    const b = await page.evaluate(s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height } }, sel)
    if (!b) return
    fs.mkdirSync(OUT, { recursive: true })
    await page.screenshot({ path: path.join(OUT, name + '.png'), clip: { x: Math.max(0, Math.floor(b.x - pad)), y: Math.max(0, Math.floor(b.y - pad)), width: Math.ceil(b.w + 2 * pad), height: Math.ceil(b.h + 2 * pad) } })
  }
  const NOTRANS = () => page.addStyleTag({ content: '*,*::before,*::after{transition:none!important;animation:none!important}' })
  // A place = { idleM, idleS, onM, onS (selectors), hoverM, hoverS }: measured into { idle:{m,s}, hover:{m,s}, on:{m,s}, geo }.
  const measure = async p => ({ idle: { m: await look(p.idleM), s: await look(p.idleS) }, on: { m: await look(p.onM), s: await look(p.onS) },
    hover: { m: await hovered(p.idleM), s: await hovered(p.idleS) }, geo: await pairGeo(p.idleM, p.idleS) })
  const KEYS = ['w', 'h', 'radius', 'bw', 'bc', 'family', 'size', 'weight', 'lh', 'ls', 'bg', 'color', 'shadow', 'opacity', 'text']
  const diff = (a, b, where) => { const out = []; for (const st of ['idle', 'hover', 'on']) for (const side of ['m', 's']) { const x = a[st][side], y = b[st][side]; if (!x || !y) { out.push(`${where} ${st}.${side} missing`); continue } for (const k of KEYS) if (x[k] !== y[k]) out.push(`${where} ${st}.${side}.${k}: ${x[k]} vs ${y[k]}`) }
    for (const k of ['mFirst', 'gap', 'dy']) if (!a.geo || !b.geo || a.geo[k] !== b.geo[k]) out.push(`${where} geo.${k}: ${a.geo && a.geo[k]} vs ${b.geo && b.geo[k]}`); return out }
  // Tooltip form (one for every place): "Mute <name>" / "Solo <name>" in both states (aria-pressed carries the state).
  const tipsOk = (p, name) => p.idle.m.title === `Mute ${name.idle}` && p.idle.s.title === `Solo ${name.idle}` && p.on.m.title === `Mute ${name.onM}` && p.on.s.title === `Solo ${name.onS}`
  for (const mode of ['dark', 'light']) await guarded(mode, async () => {
    PL.frame = null
    await page.setViewportSize({ width: 1456, height: 900 })
    // ---- Cut: A1 soloed, A3 muted, A2 released (the TlSound fixture).
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false
    const cutFake = () => { const base = window.fakeRest; window.fakeRest = async (url, opts = {}) => {
      const t = window.__w39m; if (!t) return base(url, opts)
      if (url === '/projects/timeline/read') return { exists: true, revision: t.rev, state: t.state, sources: [] }
      if (url === '/projects/timeline/peaks') return { error: { code: 'source_offline', message: 'offline', retryable: false, next: '' } }
      return base(url, opts) } }
    await PL.install('full', { before: [cutFake] })
    await page.evaluate(st => { const tr = st.timelines[0].tracks; tr.find(x => x.id === 'A1').solo = true; tr.find(x => x.id === 'A3').mute = true; window.__w39m = { state: st, rev: 1 } }, JSON.parse(JSON.stringify(DOCS.mix)))
    await page.evaluate(p => window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 3911 }), { project_id: 'prj_' + '3a'.repeat(16), name: 'Night Bus', revision: 1, shoot: { revision: 1, state: {} } })
    await page.waitForSelector(TL + '[data-testid="tl-mute-A3"]', { timeout: 10000 })
    await painted(mode)
    const cut = await measure({ idleM: TL + '[data-testid="tl-mute-A2"]', idleS: TL + '[data-testid="tl-solo-A2"]', onM: TL + '[data-testid="tl-mute-A3"]', onS: TL + '[data-testid="tl-solo-A1"]' })
    for (const id of ['A1', 'A2', 'A3']) await crop(TL + `[data-testid="tl-shead-${id}"]`, `ms-${mode}-cut-${id}`, 4)
    // ---- Audio: a song with four finished stems; Vocals soloed, Drums muted, Bass released.
    const stems = () => { const base = window.fakeRest; const peaks = f => Array.from({ length: 400 }, (_, i) => { const a = 0.1 + 0.6 * Math.abs(Math.sin(i / f)); return [-a, a] })
      const result = { schema: 'studio.audio-stems/1', split: 'four', label: '4 stems', model_label: 'HDEMUCS', sample_rate: 44100, channels: 2, seconds: 30, took_seconds: 4, stems: [['vocals', 'Vocals', 7], ['drums', 'Drums', 3], ['bass', 'Bass', 11], ['other', 'Other', 5]].map(([id, label, f]) => ({ id, label, seconds: 30, peaks: peaks(f) })), measured: { mix_frames: 1, stem_frames: {}, lengths_equal: true, max_length_difference_ms: 0, residual_db: -28.1 } }
      window.fakeRest = async (url, opts = {}) => url === '/audio/stems/read' ? { ok: true, split: 'four', result, splits: { vocals_rest: { ready: true, reasons: [] }, four: { ready: true, reasons: [] } }, labels: { vocals_rest: 'Vocals + rest', four: '4 stems' }, models: { vocals_rest: 'Mel-Band RoFormer', four: 'HDEMUCS' } } : base(url, opts) }
    await paint(null)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = true
    await PL.install('full', { before: [stems] })
    await page.evaluate(() => { window.__fake.unanalysed = true })
    await page.evaluate(p => window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 3912 }), { project_id: 'prj_' + '7'.repeat(32), name: 'Harbour', revision: 1, approved_roots: ['C:/music'], shoot: { revision: 1, state: {} } })
    await page.click('[data-seg="music"]')
    await page.waitForSelector(SH + '[data-testid="fmu"]', { timeout: 8000 })
    await page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['C:/music/long-song.wav'] })
    await require('./audio-edit-open-song.cjs')(page, SH)
    const L = id => SH + `[data-testid="aud-stem"][data-id="${id}"] `
    await page.waitForSelector(L('bass') + '[data-testid="aud-stem-mute"]', { timeout: 20000 })
    await page.click(L('vocals') + '[data-testid="aud-stem-solo"]')
    await page.click(L('drums') + '[data-testid="aud-stem-mute"]')
    await page.waitForFunction(s => (document.querySelector(s) || {}).getAttribute && document.querySelector(s).getAttribute('aria-pressed') === 'true', L('drums') + '[data-testid="aud-stem-mute"]', { timeout: 5000 })
    await page.waitForSelector(SH + '[data-blk="stems"] .fw-sec-h', { timeout: 20000 })
    if (!(await page.$(SH + '[data-blk="stems"] .fw-sec-b'))) await page.click(SH + '[data-blk="stems"] .fw-sec-h')
    const I = id => SH + `[data-testid="aud-insp-stem"][data-id="${id}"] `
    await page.waitForSelector(I('bass') + 'button[data-field="mute"]', { timeout: 8000 })
    await painted(mode)
    const lane = await measure({ idleM: L('bass') + '[data-testid="aud-stem-mute"]', idleS: L('bass') + '[data-testid="aud-stem-solo"]', onM: L('drums') + '[data-testid="aud-stem-mute"]', onS: L('vocals') + '[data-testid="aud-stem-solo"]' })
    const insp = await measure({ idleM: I('bass') + 'button[data-field="mute"]', idleS: I('bass') + 'button[data-field="solo"]', onM: I('drums') + 'button[data-field="mute"]', onS: I('vocals') + 'button[data-field="solo"]' })
    // Orchestrator item (demo film): no stem name in its lane head is cut short ("Vo…", "Dr…", "Ot…") at 1600 and 1456;
    // head width, M / S pair and the room left for the name are measured; M / S stay 24 x 24.
    if (mode === 'dark') for (const W of [1600, 1456]) {
      await page.setViewportSize({ width: W, height: 900 })
      await page.waitForFunction(w => window.innerWidth === w && new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))), W, { timeout: 5000 })
      const names = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="aud-stem"] .mpro-hd')].map(h => { const n = h.querySelector('.mpro-hd-name'), p = h.querySelector('.aud-stem-sm'), m = h.querySelector('[data-testid="aud-stem-mute"]'), cs = getComputedStyle(h)
        const hb = h.getBoundingClientRect(), pb = p && p.getBoundingClientRect(), mb = m && m.getBoundingClientRect()
        return { id: h.dataset.id, name: n.textContent, head: Math.round(hb.width), pad: cs.paddingLeft, pair: pb ? Math.round(pb.width) : null, m: mb ? `${Math.round(mb.width)}x${Math.round(mb.height)}` : null, room: n.clientWidth, need: n.scrollWidth, text: Math.ceil(n.firstElementChild.getBoundingClientRect().width), air: mb ? Math.round(mb.left - n.firstElementChild.getBoundingClientRect().right) : null } }), SH)
      if (OUT) fs.writeFileSync(path.join(OUT, `stem-names-${W}.json`), JSON.stringify(names, null, 1))
      await PL.shot(`w39ms-stem-heads-${W}`)
      PL.step(names.length === 4 && names.every(n => n.need <= n.room && n.m === '24x24') && names.every(n => n.air >= 4) /* every name keeps >= 4 px air before its M */, `W39Ms ${W}: every stem name fits its lane head in full (scrollWidth <= clientWidth), M / S stay 24 x 24 ${JSON.stringify(names)}`)
    }
    await page.setViewportSize({ width: 1456, height: 900 })
    for (const id of ['vocals', 'drums', 'bass']) await crop(L(id) + '.mpro-hd', `ms-${mode}-lane-${id}`, 4)
    for (const id of ['vocals', 'drums', 'bass']) await crop(I(id).trim(), `ms-${mode}-insp-${id}`, 4)
    await paint(null)
    const bad = [...diff(cut, lane, 'lane'), ...diff(cut, insp, 'insp')]
    const tips = { cut: tipsOk(cut, { idle: 'A2', onM: 'A3', onS: 'A1' }), lane: tipsOk(lane, { idle: 'Bass', onM: 'Drums', onS: 'Vocals' }), insp: tipsOk(insp, { idle: 'Bass', onM: 'Drums', onS: 'Vocals' }) }
    const box = p => p && p.idle.m && `${p.idle.m.w}x${p.idle.m.h} gap ${p.geo && p.geo.gap}`
    if (OUT) fs.writeFileSync(path.join(OUT, `ms-${mode}.json`), JSON.stringify({ cut, lane, insp, bad, tips }, null, 1))
    PL.step(bad.length === 0 && tips.cut && tips.lane && tips.insp && cut.geo.mFirst && cut.idle.m.text === 'M' && cut.idle.s.text === 'S',
      `W39Ms ${mode}: Mute / Solo on Cut's sound heads, Audio's stem lane heads and Audio's inspector stem rows are one look (box, gap, order M S, font, radius, paint idle / hover / pressed) and one tooltip form ${JSON.stringify({ cut: box(cut), lane: box(lane), insp: box(insp), tips, bad: bad.slice(0, 12) })}`)
  })
  PL.frame = null
}
