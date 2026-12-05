'use strict'
// Continuo page-live section P13Cut (lane p13-cut; run alone with --only P13Cut). Fixture checks/fixtures/timeline/sample-cut.json;
// the fake apply runs the REAL ops twin (timeline-fake.cjs). Conditions only (DOM attributes, finished animations), never
// fixed waits. Items (P13_CUT_ITEMS, default all):
//   2 CUT-117 (Resolve Deliver: viewer and timeline never re-fit when the playhead reaches OUT): with IN-OUT set and the strip
//     fitted to it, the playhead landing on OUT (seek, then Go to end) leaves the strip's scrollLeft, view start and the IN /
//     OUT lines' x unchanged (±0 px), for Entire timeline and a long IN-OUT (one frame < 2 px); 1600 and 840 (split tile), dark
//   3 CUT-043 (Resolve/Fairlight track header toggles light up when on; GEM-032 non-text contrast; accent only for the primary
//     and focus): two music tracks, A1 ducking on (no duck record = on), A2 ducking off; screenshot pixels of both Duck keys:
//     the on key's fill differs from the off key by Δ ≥ 12 (max channel of the fill colours) and reaches ≥ 3:1 against the
//     track header; the on key carries no accent colour; 1600, dark and light
const path = require('path')
const { PNG } = require('pngjs')
const { opsBundle } = require('./timeline-fake.cjs')

module.exports = PL => async () => {
  const fs = PL.fs, page = PL.page
  const at = 'P13Cut'
  const TL = '[data-slot="timeline"] '
  const ROOT = path.join(__dirname, '..', '..')
  const FIX = path.join(__dirname, '..', 'fixtures', 'timeline')
  const SAMPLE_CUT = JSON.parse(fs.readFileSync(path.join(FIX, 'sample-cut.json'), 'utf8'))
  const PROJECT = { project_id: 'prj_' + '13'.repeat(16), name: 'Harbour Demo', revision: 1, shoot: { revision: 1, state: {} } }
  const INJECT = new Function(opsBundle(PL.NM, ROOT))
  const ITEMS = (process.env.P13_CUT_ITEMS || '2,3').split(',')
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

  // ---- item 2: Deliver holds still when the playhead lands on OUT (CUT-117) ----
  // Two ranges per width: Entire timeline (0..720, the song's black tail) and IN-OUT 48..600 (OUT on frame 599). Both are
  // long enough that one frame is narrower than 2 px in the strip, where base 7f0fdac5 page-turned at the range end.
  const geo = () => page.evaluate(s => {
    const st = document.querySelector(s + '[data-testid="tl-deliver-strip"]'), lanes = st.querySelector('[data-testid="tl-lanes"]'), sc = st.querySelector('.tlv-scroll')
    const x = sel => { const e = st.querySelector(sel); return e ? Math.round(e.getBoundingClientRect().left * 100) / 100 : null }
    const dim = sel => { const e = st.querySelector(sel); return e ? Math.round(e.getBoundingClientRect().width * 100) / 100 : null }
    return { scroll: sc ? sc.scrollLeft : null, start: lanes.dataset.start, ppf: lanes.dataset.ppf, inX: x('[data-testid="tl-deliver-in-line"]'), outX: x('[data-testid="tl-deliver-out-line"]'),
      dimL: dim('[data-testid="tl-deliver-dim-l"]'), dimR: x('[data-testid="tl-deliver-dim-r"]'), fit: st.querySelector('.tlv-tracks').dataset.fit }
  }, D)
  const same = (a, b) => ['scroll', 'start', 'ppf', 'inX', 'outX', 'dimL', 'dimR', 'fit'].every(k => a[k] === b[k])
  if (ITEMS.includes('2')) for (const [w, h] of [[1600, 1000], [840, 1000]]) {
    await boot(w, h, cut()); await theme('')
    await openDeliver()
    const tcNow = () => page.evaluate(s => document.querySelector(s + '[data-testid="tl-deliver-tc"]').textContent, D)
    const seek = async f => { const t = await tcNow(); await page.evaluate(([s, f]) => document.querySelector(s + '[data-testid="tl-frame"]').__timelineEngine.seek(f), [D, f]); await page.waitForFunction(([s, t]) => document.querySelector(s + '[data-testid="tl-deliver-tc"]').textContent !== t, [D, t], { timeout: 3000 }); await settle() }
    const goEnd = async last => {
      await page.click(D + '[data-testid="tl-deliver-transport"] button[aria-label="Go to end"]')
      await page.waitForFunction(([s, f]) => document.querySelector(s + '[data-testid="tl-frame"]').dataset.frame === String(f), [D, last], { timeout: 3000 })
      await settle()
    }
    // a) Entire timeline: the strip fits 0..720; Go to end puts the playhead on 719.
    await page.waitForFunction(s => { const t = document.querySelector(s + '[data-testid="tl-deliver-strip"] .tlv-tracks'); return t && t.dataset.fit === '0-720' }, D, { timeout: 4000 })
    await seek(300)
    const a0 = await geo()
    await goEnd(719)
    const a1 = await geo()
    PL.step(a0.fit === '0-720' && same(a0, a1), `${at} 2 ${w} dark: Entire timeline: Go to end (frame 719) leaves the strip still: before ${JSON.stringify(a0)}, at the end ${JSON.stringify(a1)}`)
    // b) IN-OUT 48..600: IN at 48, OUT on 599, the IN – OUT render range; the playhead on OUT by seek and by Go to end.
    await seek(48); await page.click(D + '[data-testid="tl-deliver-tc"]'); await page.keyboard.press('i')
    await seek(599); await page.keyboard.press('o')
    await /* Design change w35-ui D (GEM-229, not a weakened check): the render range is one select */ page.selectOption(D + '[data-testid="tl-deliver-range"]', 'marks')
    await page.waitForFunction(s => { const t = document.querySelector(s + '[data-testid="tl-deliver-strip"] .tlv-tracks'); return t && t.dataset.fit === '0-720' && Boolean(document.querySelector(s + '[data-testid="tl-deliver-in-line"]')) } /* Changed by w24-rest (maintainer review): IN–OUT keeps the whole cut */, D, { timeout: 4000 })
    await seek(300)
    const b0 = await geo()
    await seek(599)
    const b1 = await geo()
    await seek(300); await goEnd(599)
    const b2 = await geo()
    PL.step(b0.fit === '0-720' /* Changed by w24-rest */ && b0.inX !== null && b0.outX !== null && same(b0, b1) && same(b0, b2),
      `${at} 2 ${w} dark: IN–OUT 48..600: the playhead on OUT (seek 599, Go to end) leaves the strip, IN and OUT lines still (±0 px): before ${JSON.stringify(b0)}, at OUT ${JSON.stringify(b1)}, after Go to end ${JSON.stringify(b2)}`)
    await PL.shot(`p13-cut-deliver-out-${w}-dark`)
  }

  // ---- item 3: the Duck key reads "on" at a glance (CUT-043) ----
  const lum = ([r, g, b]) => { const f = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
  // The most frequent colour of a screenshot crop (the fill, not the icon strokes).
  const mode = async box => {
    const png = PNG.sync.read(await page.screenshot({ clip: box }))
    const n = new Map(); let best = null, top = 0
    for (let i = 0; i < png.data.length; i += 4) { const k = png.data[i] + ',' + png.data[i + 1] + ',' + png.data[i + 2]; const c = (n.get(k) || 0) + 1; n.set(k, c); if (c > top) { top = c; best = k } }
    return best.split(',').map(Number)
  }
  const OFF = { key_role: 'dialogue', depth_db: 12, attack_ms: 250, release_ms: 600, lookahead_ms: 250, hold_ms: 500, on: false }
  const two = () => { const st = clone(SAMPLE_CUT.state), music = id => ({ id, kind: 'audio', role: 'music', gain_db: 0, mute: false, solo: false, locked: false, items: [] })
    st.timelines[0].tracks.push(music('A1'), { ...music('A2'), duck: OFF }); return st }
  if (ITEMS.includes('3')) for (const [name, css] of THEMES) {
    await boot(1600, 1000, two()); await theme(css); await settle()
    const g = await page.evaluate(s => {
      const r = id => { const b = document.querySelector(s + `[data-testid="tl-duck-${id}"]`); if (!b) return null; const x = b.getBoundingClientRect(), h = b.closest('.tlv-head').getBoundingClientRect()
        return { pressed: b.getAttribute('aria-pressed'), box: { x: x.left + 3, y: x.top + 3, width: x.width - 6, height: x.height - 6 }, head: { x: h.left + 1, y: h.top + 1, width: Math.max(4, x.left - h.left - 2), height: h.height - 2 } } }
      return { on: r('A1'), off: r('A2'), accent: getComputedStyle(document.documentElement).getPropertyValue('--dt-primary-solid').trim() || '#0053fd' }
    }, TL)
    if (!g.on || !g.off) { PL.step(false, `${at} 3 ${name}: both Duck keys are drawn (A1 ${Boolean(g.on)}, A2 ${Boolean(g.off)})`); continue }
    const on = await mode(g.on.box), off = await mode(g.off.box), head = await mode(g.on.head)
    const delta = Math.max(...on.map((c, i) => Math.abs(c - off[i])))
    const hex = g.accent.replace('#', ''), acc = hex.length === 6 ? [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16)) : null
    const accentish = acc ? Math.max(...on.map((c, i) => Math.abs(c - acc[i]))) < 24 : false
    PL.step(g.on.pressed === 'true' && g.off.pressed === 'false' && delta >= 12 && ratio(on, head) >= 3 && !accentish,
      `${at} 3 1600 ${name}: the Duck key reads on at a glance: on fill rgb(${on}) vs off fill rgb(${off}) Δ ${delta} (≥ 12), on vs header rgb(${head}) ${ratio(on, head).toFixed(2)}:1 (≥ 3), accent-like ${accentish}, pressed ${g.on.pressed}/${g.off.pressed}`)
    await PL.shot(`p13-cut-duck-keys-1600-${name}`)
  }
}
