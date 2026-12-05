'use strict'
// Continuo page-live section P13bCut (lane p13b-cut; run alone with --only P13bCut). Fixture checks/fixtures/timeline/sample-cut.json;
// the fake apply runs the REAL ops twin (timeline-fake.cjs). Conditions only (DOM attributes, finished animations), never
// fixed waits. Items (P13B_CUT_ITEMS, default all):
//   1 CUT-117 (Resolve "Zoom to fit" / Premiere "Zoom to sequence" keep a pad at both ends): Deliver's strip fitted to its
//     render range keeps the playhead on OUT whole (line + head inside the lanes, >= the ruler edge keep-out to the right),
//     the OUT and IN lines >= the fit pad from the lanes' edges, and every painted ruler label whole inside the lanes;
//     Entire timeline and IN-OUT 48..600; 1600 and 496, dark and light
//   2 CUT-043 (Fairlight / Logic lit track buttons: on = the strongest neutral fill with an inverted glyph; never the accent):
//     on vs off fill luma delta >= 60, glyph vs its own fill >= 4.5:1, on fill vs header >= 3:1, also with the pointer over
//     each key; 1600, dark and light
//   3 Width sweep (brief 4a.6): Deliver and the Cut track header with the Duck key at 496..1920 step 40 and 840: no page
//     horizontal scroll, the strip, its playhead and the Duck keys inside their containers
const path = require('path')
const { PNG } = require('pngjs')
const { opsBundle } = require('./timeline-fake.cjs')

module.exports = PL => async () => {
  const fs = PL.fs, page = PL.page
  const at = 'P13bCut'
  const TL = '[data-slot="timeline"] '
  const ROOT = path.join(__dirname, '..', '..')
  const FIX = path.join(__dirname, '..', 'fixtures', 'timeline')
  const SAMPLE_CUT = JSON.parse(fs.readFileSync(path.join(FIX, 'sample-cut.json'), 'utf8'))
  const PROJECT = { project_id: 'prj_' + '13'.repeat(16), name: 'Harbour Demo', revision: 1, shoot: { revision: 1, state: {} } }
  const INJECT = new Function(opsBundle(PL.NM, ROOT))
  const ITEMS = (process.env.P13B_CUT_ITEMS || '1,2,3').split(',')
  const clone = o => JSON.parse(JSON.stringify(o))
  const sourcesOf = state => state.timelines[0].tracks.flatMap(t => t.items || []).filter(i => i.source)
    .map(i => ({ ref: i.source.ref, status: 'online', stream_url: 'hermes-media://stream/' + encodeURIComponent('C:\\Users\\artist\\renders\\' + i.id + '.webm') }))
  const FAKE = () => {
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}, T = window.__tl
      if (T && url.startsWith('/projects/timeline/export')) {
        if (url === '/projects/timeline/export/queue') return { schema: 'studio.timeline-export-queue/1', action: body.action || 'list', jobs: [], running: null, waiting: 0 }
        if (url === '/projects/timeline/export/check') return { schema: 'studio.timeline-export-check/1', ok: true, blocking: 0, warnings: 0, rate: { num: 24, den: 1 }, items: [], package_name: 'Harbour-Demo_deliver_free_1_20261101-120000', package_stamp: '20261101-120000' }
        return { error: { code: 'invalid_op', message: 'not faked' } }
      }
      if (T && url.startsWith('/projects/timeline/')) {
        if (url === '/projects/timeline/read') return { exists: true, revision: T.revision, updated_at: '2026-11-01T12:00:00Z', label: '', by: 'artist', state: T.state, sources: T.sources || [] }
        if (url === '/projects/timeline/revisions') return { revisions: [{ revision: T.revision, label: '', by: 'artist', updated_at: '2026-11-01T12:00:00Z' }] }
        if (url === '/projects/timeline/apply') { T.applied.push(body); return window.__tlApply(T, body) }
        return { error: { code: 'invalid_op', message: 'not faked' } }
      }
      if (T && body.track_sha256 === 'c'.repeat(64)) {
        if (url === '/music/evidence/import-v6') return { ok: true, evidence_id: 'e'.repeat(64) }
        if (url === '/music/map/resolve') return { ok: true, map: window.__tlMap }
      }
      return base(url, opts)
    }
  }
  const fg = '#1f2328', primary = '#0053fd'
  const LIGHT = `:root{--theme-fg:${fg};--ui-base:${fg};--ui-accent:${primary};--dt-primary-solid:${primary};--ui-bg-chrome:#f3f3f3;--ui-bg-sidebar:#f6f8fa;--ui-bg-secondary:#eef1f6;--ui-bg-tertiary:#f2f4f8;--ui-text-primary:${fg};--ui-text-secondary:#4b5057;--ui-text-tertiary:#62676e;--ui-stroke-primary:#d0d6e0;--ui-stroke-secondary:#dde2ea;--ui-stroke-tertiary:#e7ebf0;--ui-bg-elevated:#ffffff;--ui-bg-primary:#ffffff}`
  const THEMES = [['dark', ''], ['light', LIGHT]]
  const theme = css => page.evaluate(c => { document.querySelectorAll('style[data-tl-theme]').forEach(e => e.remove()); if (c) { const st = document.createElement('style'); st.dataset.tlTheme = 'x'; st.textContent = c; document.head.appendChild(st) } }, css)
  const boot = async (w, h, state) => {
    PL.frame = { w, h }
    await page.setViewportSize({ width: Math.max(w, 1920) + 960, height: h })
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false
    await PL.install('full', { before: [INJECT, FAKE] })
    await page.evaluate(([state, sources, map]) => { window.__tlMap = map; window.__tl = { revision: 1, state, sources, kept: {}, applied: [] } }, [state, sourcesOf(state), SAMPLE_CUT.map])
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 13131 }) }, PROJECT)
    await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"]', { timeout: 8000 })
    await page.waitForFunction(s => { const f = document.querySelector(s + '[data-testid="tl-frame"]'); return f && f.__timelineEngine && f.__timelineEngine.model }, TL, { timeout: 5000 })
  }
  const settle = () => page.evaluate(() => Promise.all(document.getAnimations().filter(a => a.effect && a.effect.getComputedTiming().iterations !== Infinity).map(a => a.finished)).then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))))
  // the sample cut (V1 314 f, V2, the song on M1 to frame 720) + a music clip on A1 (a black tail past the picture).
  const cut = () => { const st = clone(SAMPLE_CUT.state); st.timelines[0].tracks.push({ id: 'A1', kind: 'audio', role: 'music', gain_db: 0, mute: false, solo: false, locked: false, items: [
    { id: 'mu1', type: 'clip', duration_frames: 400, source: { kind: 'media', ref: 'file:' + 'e'.repeat(64) }, source_in_frame: 0, source_rate: { num: 24, den: 1 }, media_info: { frames: 960, sample_rate: 48000, channels: 2 },
      record_start_frame: 0, gain_db: 0, fade_in_frames: 0, fade_out_frames: 0, enabled: true, label: 'Song', note: '' }] }); return st }
  const D = TL + '[data-testid="tl-deliver"] '
  const openDeliver = async () => {
    await page.evaluate(s => document.querySelector(s + '[data-testid="tl"]').focus(), TL)
    await page.keyboard.press('Control+m')
    await page.waitForSelector(D + '[data-testid="tl-deliver-check"][data-state]:not([data-state="running"])', { timeout: 6000 })
    await settle()
  }

  // ---- item 1: Deliver fits its render range with a pad at both ends (CUT-117) ----
  // The pad the fit must keep: the ruler's label offset (half the playhead head + air) + its right-edge keep-out
  // (timeline-draw.js RULER_LABEL_DX 12 + RULER_EDGE 8). The playhead box must keep RULER_EDGE to the right edge.
  const FIT_PAD = 20, EDGE = 8
  const geo1 = () => page.evaluate(s => {
    const st = document.querySelector(s + '[data-testid="tl-deliver-strip"]'), lanes = st.querySelector('[data-testid="tl-lanes"]'), cv = lanes.querySelector('canvas')
    const L = lanes.getBoundingClientRect(), r = sel => { const e = st.querySelector(sel); if (!e) return null; const b = e.getBoundingClientRect(); return { l: Math.round((b.left - L.left) * 100) / 100, r: Math.round((b.right - L.left) * 100) / 100 } }
    let ruler = null; try { ruler = cv.dataset.ruler ? JSON.parse(cv.dataset.ruler) : null } catch (e) { ruler = null }
    return { w: Math.round(L.width * 100) / 100, ph: r('.tlv-ph'), inL: r('[data-testid="tl-deliver-in-line"]'), outL: r('[data-testid="tl-deliver-out-line"]'), ruler, fit: st.querySelector('.tlv-tracks').dataset.fit }
  }, D)
  const whole = g => Array.isArray(g.ruler) && g.ruler.length > 0 && g.ruler.every(l => l.x >= 0 && l.x + l.w <= g.w && /^\d\d:\d\d:\d\d[:;]\d\d$/.test(l.text))
  if (ITEMS.includes('1')) for (const [w, h] of [[1600, 1000], [496, 790]]) for (const [name, css] of THEMES) {
    await boot(w, h, cut()); await theme(css)
    await openDeliver()
    const DT = D + '[data-testid="tl-frame"]'
    const tcNow = () => page.evaluate(s => document.querySelector(s + '[data-testid="tl-deliver-tc"]').textContent, D)
    const seek = async f => { const t = await tcNow(); await page.evaluate(([s, f]) => document.querySelector(s).__timelineEngine.seek(f), [DT, f]); await page.waitForFunction(([s, t]) => document.querySelector(s + '[data-testid="tl-deliver-tc"]').textContent !== t, [D, t], { timeout: 3000 }); await settle() }
    const goEnd = async last => { await page.click(D + '[data-testid="tl-deliver-transport"] button[aria-label="Go to end"]'); await page.waitForFunction(([s, f]) => document.querySelector(s).dataset.frame === String(f), [DT, last], { timeout: 3000 }); await settle() }
    // a) Entire timeline 0..720, Go to end = frame 719.
    await page.waitForFunction(s => { const t = document.querySelector(s + '[data-testid="tl-deliver-strip"] .tlv-tracks'); return t && t.dataset.fit === '0-720' }, D, { timeout: 4000 })
    await seek(300); await goEnd(719)
    const a = await geo1()
    PL.step(a.fit === '0-720' && a.ph && a.ph.l >= 0 && a.ph.r <= a.w - EDGE && whole(a) && a.ruler[0].x <= FIT_PAD + 12 + 1,
      `${at} 1 ${w} ${name}: Entire timeline, playhead on the last frame (719): the playhead (line + head) ${JSON.stringify(a.ph)} lies inside the lanes (0..${a.w}) with >= ${EDGE} px to the right edge; the ruler labels are whole and the first sits at the start (${JSON.stringify(a.ruler && a.ruler.slice(0, 2))})`)
    // b) IN-OUT 48..600, the playhead on OUT (599) by Go to end.
    await seek(48); await page.click(D + '[data-testid="tl-deliver-tc"]'); await page.keyboard.press('i')
    await seek(599); await page.keyboard.press('o')
    await /* Design change w35-ui D (GEM-229, not a weakened check): the render range is one select */ page.selectOption(D + '[data-testid="tl-deliver-range"]', 'marks')
    await page.waitForFunction(s => { const t = document.querySelector(s + '[data-testid="tl-deliver-strip"] .tlv-tracks'); return t && t.dataset.fit === '0-720' && Boolean(document.querySelector(s + '[data-testid="tl-deliver-in-line"]')) } /* Changed by w24-rest (maintainer review): IN–OUT keeps the whole cut */, D, { timeout: 4000 })
    await seek(300); await goEnd(599)
    const b = await geo1()
    PL.step(b.fit === '0-720' /* Changed by w24-rest */ && b.ph && b.inL && b.outL && b.ph.l >= 0 && b.ph.r <= b.w - EDGE && b.outL.r <= b.w - FIT_PAD && b.inL.l >= FIT_PAD && whole(b),
      `${at} 1 ${w} ${name}: IN–OUT 48..600, playhead on OUT (599): playhead ${JSON.stringify(b.ph)} inside 0..${b.w} with >= ${EDGE} px right; OUT line ${JSON.stringify(b.outL)} >= ${FIT_PAD} px from the right edge; IN line ${JSON.stringify(b.inL)} >= ${FIT_PAD} px from the left; every painted ruler label whole inside the lanes (${JSON.stringify(b.ruler && b.ruler.slice(0, 2))})`)
    await PL.shot(`p13b-cut-deliver-out-${w}-${name}`)
  }

  // ---- item 2: the Duck key reads "on" in both themes (CUT-043) ----
  const lum = ([r, g, b]) => { const f = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
  const luma = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b
  // A crop's fill (its most frequent colour) and its glyph (the pixel of the crop that contrasts most with the fill).
  const fillGlyph = async box => {
    const png = PNG.sync.read(await page.screenshot({ clip: box }))
    const n = new Map(); let best = null, top = 0
    for (let i = 0; i < png.data.length; i += 4) { const k = png.data[i] + ',' + png.data[i + 1] + ',' + png.data[i + 2]; const c = (n.get(k) || 0) + 1; n.set(k, c); if (c > top) { top = c; best = k } }
    const fill = best.split(',').map(Number); let glyph = fill, gr = 1
    for (const k of n.keys()) { const c = k.split(',').map(Number), r = ratio(c, fill); if (r > gr) { gr = r; glyph = c } }
    return { fill, glyph }
  }
  const OFF = { key_role: 'dialogue', depth_db: 12, attack_ms: 250, release_ms: 600, lookahead_ms: 250, hold_ms: 500, on: false }
  const two = () => { const st = clone(SAMPLE_CUT.state), music = id => ({ id, kind: 'audio', role: 'music', gain_db: 0, mute: false, solo: false, locked: false, items: [] })
    st.timelines[0].tracks.push(music('A1'), { ...music('A2'), duck: OFF }); return st }
  const keyBoxes = () => page.evaluate(s => {
    const r = id => { const b = document.querySelector(s + `[data-testid="tl-duck-${id}"]`); if (!b) return null; const x = b.getBoundingClientRect(), h = b.closest('.tlv-head').getBoundingClientRect()
      return { pressed: b.getAttribute('aria-pressed'), c: { x: x.left + x.width / 2, y: x.top + x.height / 2 }, box: { x: x.left + 2, y: x.top + 2, width: x.width - 4, height: x.height - 4 }, head: { x: h.left + 1, y: h.top + 1, width: Math.max(4, x.left - h.left - 2), height: h.height - 2 } } }
    return { on: r('A1'), off: r('A2') }
  }, TL)
  if (ITEMS.includes('2')) for (const [name, css] of THEMES) {
    await boot(1600, 1000, two()); await theme(css); await settle()
    const g = await keyBoxes()
    if (!g.on || !g.off) { PL.step(false, `${at} 2 ${name}: both Duck keys are drawn (A1 ${Boolean(g.on)}, A2 ${Boolean(g.off)})`); continue }
    const head = (await fillGlyph(g.on.head)).fill
    const measure = async hover => {
      if (hover) { await page.mouse.move(g.on.c.x, g.on.c.y); await settle() }
      const on = await fillGlyph(g.on.box)
      if (hover) { await page.mouse.move(g.off.c.x, g.off.c.y); await settle() }
      const off = await fillGlyph(g.off.box)
      await page.mouse.move(2, 2); await settle()
      return { on, off }
    }
    for (const hover of [false, true]) {
      const { on, off } = await measure(hover)
      const d = Math.round(Math.abs(luma(on.fill) - luma(off.fill))), gl = ratio(on.glyph, on.fill), hd = ratio(on.fill, head)
      PL.step(g.on.pressed === 'true' && g.off.pressed === 'false' && d >= 60 && gl >= 4.5 && hd >= 3,
        `${at} 2 1600 ${name}${hover ? ' hover' : ''}: the Duck key on is lit: on fill rgb(${on.fill}) vs off fill rgb(${off.fill}) luma Δ ${d} (≥ 60), glyph rgb(${on.glyph}) on its fill ${gl.toFixed(2)}:1 (≥ 4.5), on fill vs header rgb(${head}) ${hd.toFixed(2)}:1 (≥ 3), pressed ${g.on.pressed}/${g.off.pressed}`)
    }
    await PL.shot(`p13b-cut-duck-keys-1600-${name}`)
  }

  // ---- item 3: width sweep (brief 4a.6): Deliver and the Cut track header with the Duck key, 496..1920 step 40 + 840 ----
  // One boot per page at 1920 in the split-tile frame (#page in the host's #pane-body, overflow auto); each width resizes
  // #page in place like dragging the Hermes split, then waits for the lanes to report that width (ResizeObserver: the
  // strip re-fits, data-ppf moves) and for the animations to end. Asserts per width: no horizontal scroll of the host's
  // page body, the strip inside Deliver, no clipped control, the playhead on the last frame whole inside the lanes, every
  // ruler label whole; on Cut both Duck keys inside their track head, square and the same size.
  const SWEEP = []; for (let w = 496; w <= 1920; w += 40) SWEEP.push(w); SWEEP.push(840); SWEEP.sort((a, b) => a - b)
  const sizeTo = async (w, lanesSel) => {
    const before = await page.evaluate(sel => { const l = document.querySelector(sel); return l ? l.getBoundingClientRect().width : null }, lanesSel)
    await page.evaluate(w => { const pg = document.getElementById('page'); pg.style.flex = '0 0 ' + w + 'px'; pg.style.width = w + 'px' }, w)
    await page.waitForFunction(([w, sel, before]) => { const pg = document.getElementById('page'), l = document.querySelector(sel); return pg.getBoundingClientRect().width === w && l && (before === null || Math.abs(l.getBoundingClientRect().width - before) > 0.5 || w === 1920) }, [w, lanesSel, before], { timeout: 4000 })
    // A resize cancels running CSS transitions (their finished promise rejects): wait until none runs, then two frames.
    await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running' || (a.effect && a.effect.getComputedTiming().iterations === Infinity)), null, { timeout: 4000 })
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))))
  }
  const bodyScroll = () => page.evaluate(() => { const b = document.getElementById('pane-body'); return b ? b.scrollWidth > b.clientWidth : true })
  if (ITEMS.includes('3')) {
    await boot(1920, 1000, cut()); await theme('')
    await openDeliver()
    const DT = D + '[data-testid="tl-frame"]'
    await page.waitForFunction(s => { const t = document.querySelector(s + '[data-testid="tl-deliver-strip"] .tlv-tracks'); return t && t.dataset.fit === '0-720' }, D, { timeout: 4000 })
    await page.click(D + '[data-testid="tl-deliver-transport"] button[aria-label="Go to end"]')
    await page.waitForFunction(s => document.querySelector(s).dataset.frame === '719', DT, { timeout: 3000 })
    await settle()
    // The Deliver timecode readout at frame 719 (the viewer remounts below 860 px; the readout is the transport's).
    const tcEnd = await page.evaluate(s => document.querySelector(s + '[data-testid="tl-deliver-tc"]').textContent, D)
    for (const w of [...SWEEP].reverse()) {
      await sizeTo(w, D + '[data-testid="tl-deliver-strip"] [data-testid="tl-lanes"]')
      await page.waitForFunction(s => { const l = document.querySelector(s + '[data-testid="tl-deliver-strip"] [data-testid="tl-lanes"]'), c = l && l.querySelector('canvas'); return c && Math.abs(parseFloat(c.style.width) - l.getBoundingClientRect().width) < 1 }, D, { timeout: 3000 })
      const g = await geo1(), hs = await bodyScroll(), at719 = await page.evaluate(s => document.querySelector(s + '[data-testid="tl-deliver-tc"]').textContent, D)
      const box = await page.evaluate(s => {
        const st = document.querySelector(s + '[data-testid="tl-deliver-strip"]').getBoundingClientRect(), dv = document.querySelector(s.trim()).getBoundingClientRect()
        const clipped = [...document.querySelectorAll(s + 'button, ' + s + '[role="tab"], ' + s + 'label')].filter(e => { const b = e.getBoundingClientRect(); return b.width > 0 && getComputedStyle(e).visibility !== 'hidden' && (e.scrollWidth > e.clientWidth + 1 || b.right > dv.right + 0.5 || b.left < dv.left - 0.5) }).map(e => (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 24))
        return { dv: [Math.round(dv.left), Math.round(dv.right)], st: [Math.round(st.left), Math.round(st.right)], clipped }
      }, D)
      PL.step(!hs && box.st[0] >= box.dv[0] && box.st[1] <= box.dv[1] && box.clipped.length === 0 && at719 === tcEnd && g.ph && g.ph.l >= 0 && g.ph.r <= g.w - EDGE && whole(g),
        `${at} 3 Deliver ${w}: no page-body scroll (${hs}), the strip ${JSON.stringify(box.st)} inside Deliver ${JSON.stringify(box.dv)}, no clipped control (${JSON.stringify(box.clipped)}), the playhead on the last frame (${at719} = ${tcEnd}) ${JSON.stringify(g.ph)} inside 0..${g.w} with >= ${EDGE} px right, ruler labels whole (${g.ruler ? g.ruler.length : 0})`)
      if (w === 840) await PL.shot('p13b-cut-deliver-out-840-dark')
    }
    await boot(1920, 1000, two()); await theme(''); await settle()
    for (const w of [...SWEEP].reverse()) {
      await sizeTo(w, TL + '[data-testid="tl-lanes"]')
      const hs = await bodyScroll()
      const k = await page.evaluate(s => {
        const one = id => { const b = document.querySelector(s + `[data-testid="tl-duck-${id}"]`); if (!b) return null; const x = b.getBoundingClientRect(), h = b.closest('.tlv-head').getBoundingClientRect(); return { inside: x.left >= h.left - 0.5 && x.right <= h.right + 0.5 && x.top >= h.top - 0.5 && x.bottom <= h.bottom + 0.5, w: Math.round(x.width), h: Math.round(x.height) } }
        const out = [...document.querySelectorAll(s + '.tlv-head[data-sound="1"]')].map(h => { const r = h.getBoundingClientRect(); return [...h.querySelectorAll('button')].filter(b => { const x = b.getBoundingClientRect(); return x.width > 0 && (x.right > r.right + 0.5 || x.left < r.left - 0.5) }).length }).reduce((a, b) => a + b, 0)
        return { a1: one('A1'), a2: one('A2'), out }
      }, TL)
      PL.step(!hs && k.a1 && k.a2 && k.a1.inside && k.a2.inside && k.out === 0 && k.a1.w === k.a2.w && k.a1.w === k.a1.h && k.a1.w >= 24,
        `${at} 3 Cut head ${w}: no page-body scroll (${hs}), both Duck keys inside their track head, square (${JSON.stringify([k.a1, k.a2])}), sound-head buttons outside their head ${k.out}`)
      if (w === 840 || w === 496) await PL.shot(`p13b-cut-duck-head-${w}-dark`)
    }
  }
}
