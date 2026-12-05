'use strict'
// Film Suite page-live section W11Cut (run alone with --only W11Cut): lane w11-cut.
// Items (W11C_ITEMS, default all): 3 = M-101 "Cut at playhead" on a chord that reaches the page.
// The stand-in host (film-suite-page-live.cjs) claims Ctrl+K; this section adds Hermes' Ctrl+B (view.toggleSidebar,
// apps/desktop/src/lib/keybinds/actions.ts) the same way (window, capture phase, preventDefault), so a shortcut the
// page advertises is proven to arrive. Fixture: checks/fixtures/timeline/sample-cut.json; the fake apply runs the REAL
// ops twin (timeline-fake.cjs). No fixed waits (wait ratchet: this file starts at 0).
const path = require('path')
const { opsBundle } = require('./timeline-fake.cjs')
module.exports = PL => async () => {
  const fs = PL.fs, page = PL.page
  const TL = '[data-slot="timeline"] '
  const ROOT = path.join(__dirname, '..', '..')
  const FIX = path.join(__dirname, '..', 'fixtures', 'timeline')
  const SAMPLE_CUT = JSON.parse(fs.readFileSync(path.join(FIX, 'sample-cut.json'), 'utf8'))
  const PROJECT = { project_id: 'prj_' + '8'.repeat(32), name: 'Night Drive', revision: 1, shoot: { revision: 1, state: {} } }
  const v1 = st => st.timelines[0].tracks[0].items
  const LENS = v1(SAMPLE_CUT.state).map(i => i.duration_frames)
  const STARTS = LENS.reduce((a, d, i) => (a.push(i ? a[i - 1] + LENS[i - 1] : 0), a), [])
  const INJECT = new Function(opsBundle(PL.NM, ROOT))
  const FAKE = () => {
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}, T = window.__tl
      if (T && body.track_sha256 === 'c'.repeat(64)) {
        if (url === '/music/evidence/import-v6') return { ok: true, evidence_id: 'e'.repeat(64) }
        if (url === '/music/waveform') return { ok: true, waveform: { schema: 'studio.music-waveform/1', track_sha256: body.track_sha256, estimated_effective_bucket_rate_hz: 50, requested_bucket_rate_hz: 50, bucket_count: 1500, duration_seconds: 30, buckets: Array.from({ length: 1500 }, (_, i) => { const a = 0.2 + 0.7 * Math.abs(Math.sin(i / 7)); return [-a, a] }) } }
        if (url === '/music/map/resolve') return { ok: true, map: window.__tlMap }
      }
      if (T && url === '/projects/timeline/footage/add') { (T.footage = T.footage || []).push(body.paths); return { footage: body.paths.map((p, i) => ({ ref: 'file:' + String(i + 1).repeat(64), name: p.split('/').pop(), kind: 'video', frames: 144, rate: { num: 24, den: 1 } })), errors: [] } }
      if (T && url.startsWith('/projects/timeline/')) {
        if (url === '/projects/timeline/read') return { exists: true, revision: T.revision, updated_at: '2026-10-25T12:00:00Z', label: T.label || '', by: T.by || 'artist', state: T.state, sources: T.sources || [] }
        if (url === '/projects/timeline/revisions') return { revisions: [] }
        if (url === '/projects/timeline/apply') { const out = window.__tlApply(T, body); if (out.error) (T.errors = T.errors || []).push(out.error); return out }
        return { error: { code: 'invalid_op', message: 'not faked' } }
      }
      return base(url, opts)
    }
    // Hermes' sidebar chord, as its dispatcher claims it (window, capture, preventDefault; the page never acts on it).
    window.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && String(e.key).toLowerCase() === 'b') { e.preventDefault(); window.__appKeys.push('view.toggleSidebar') } }, true)
  }
  const boot = async (vp, shootLive = false, state = SAMPLE_CUT.state) => {
    PL.frame = vp.width === 496 ? { w: 496, h: vp.height } : null
    await page.setViewportSize(vp.width === 496 ? { width: 496 + 960, height: vp.height } : vp)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = shootLive
    await PL.install('full', { before: [INJECT, FAKE] })
    await page.evaluate(map => { window.__tlMap = map }, SAMPLE_CUT.map)
    await page.evaluate(state => { window.__tl = { calls: [], revision: 1, state, sources: [], kept: {}, applied: [], resolve: { ['file:' + '1'.repeat(64)]: { media_info: { frames: 144, width: 1280, height: 720, has_audio: false }, source_rate: { num: 24, den: 1 } } } } }, state)
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 1110 }) }, PROJECT)
    await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"]', { timeout: 8000 })
    await page.waitForFunction(s => { const f = document.querySelector(s + '[data-testid="tl-frame"]'); return f && f.__timelineEngine && f.__timelineEngine.model }, TL, { timeout: 5000 }).catch(() => {})
  }
  const seek = async f => {
    await page.evaluate(([s, f]) => document.querySelector(s + '[data-testid="tl-frame"]').__timelineEngine.seek(f), [TL, f])
    await page.waitForFunction(([s, f]) => document.querySelector(s + '[data-testid="tl-frame"]').__timelineEngine.current === f, [TL, f], { timeout: 3000 }).catch(() => {})
  }
  const press = async chord => {
    const n = await page.evaluate(() => window.__tl.applied.length)
    const keys0 = await page.evaluate(() => window.__appKeys.length)
    await page.click(TL + '[data-testid="tl-frame"]', { position: { x: 4, y: 4 } }).catch(() => {})
    await page.keyboard.press(chord)
    await page.waitForFunction(n => window.__tl.applied.length > n, n, { timeout: 1500 }).catch(() => {})
    return page.evaluate(([n, k]) => ({ applied: window.__tl.applied.slice(n), host: window.__appKeys.slice(k), clips: window.__tl.state.timelines[0].tracks[0].items.length }), [n, keys0])
  }
  const ITEMS = process.env.W11C_ITEMS || '1,2,3'
  const SIZES = [{ width: 1600, height: 1000 }, { width: 496, height: 790 }]

  // ---- Item 1 (M-99): one representation of the song. The census cut: the song on A1 role music (audio/add, not
  // analysed when placed), M1 empty. A1 IS the Music lane: no empty Music row, Fit to beats works with it. ----
  const SONG = 'file:' + 'c'.repeat(64)
  const CENSUS = JSON.parse(JSON.stringify(SAMPLE_CUT.state))
  CENSUS.timelines[0].tracks.find(t => t.kind === 'music').music = null
  CENSUS.timelines[0].tracks.push({ id: 'A1', kind: 'audio', role: 'music', gain_db: 0, mute: false, solo: false, locked: false, items: [{ id: 'a1', type: 'clip', duration_frames: 720,
    source: { kind: 'media', ref: SONG }, source_in_frame: 0, source_rate: { num: 24, den: 1 }, media_info: { frames: 720, sample_rate: 48000, channels: 2 }, record_start_frame: 0, gain_db: 0,
    fade_in_frames: 0, fade_out_frames: 0, enabled: true, label: 'song-a.mp3', note: '' }] })
  if (ITEMS.includes('1')) for (const vp of SIZES) {
    const W = vp.width
    await boot(vp, false, CENSUS)
    await page.waitForFunction(s => document.querySelectorAll(s + '.tlv-head').length > 3, TL, { timeout: 4000 }).catch(() => {})
    const rows = await page.evaluate(s => [...document.querySelectorAll(s + '.tlv-head')].map(h => h.dataset.row), TL)
    PL.step(!rows.includes('music') && rows.includes('track:A1'),
      `W11C 1 ${W}: one song row: the music-role track A1 is the Music lane, no empty Music (M1) row (rows ${JSON.stringify(rows)})`)
    // Fit to beats on Take 7 from the clip menu: enabled and one fit_to_beats with the song's map.
    const g = await page.evaluate(s => {
      const l = document.querySelector(s + '[data-testid="tl-lanes"]'), r = l.getBoundingClientRect(), rows = {}
      let y = r.top
      for (const h of document.querySelectorAll(s + '.tlv-head')) { const hh = h.getBoundingClientRect().height; rows[h.dataset.row] = { mid: y + hh / 2 }; y += hh }
      return { x: r.left, ppf: Number(l.dataset.ppf), start: Number(l.dataset.start), rows }
    }, TL)
    const xs = f => g.x + (f - g.start) * g.ppf
    await page.mouse.click(xs(STARTS[6] + LENS[6] / 2), g.rows['track:V1'].mid)
    await page.mouse.click(xs(STARTS[6] + LENS[6] / 2), g.rows['track:V1'].mid, { button: 'right' })
    await page.waitForSelector(TL + '[data-testid="tl-menu"] [data-cmd="fit"]:not([aria-disabled="true"])', { timeout: 4000 }).catch(() => {})
    const fit = await page.evaluate(s => { const e = document.querySelector(s + '[data-testid="tl-menu"] [data-cmd="fit"]'); return e ? { dis: e.getAttribute('aria-disabled'), title: e.title || '', text: e.textContent } : null }, TL)
    const n = await page.evaluate(() => window.__tl.applied.length)
    if (fit && fit.dis !== 'true') await page.click(TL + '[data-testid="tl-menu"] [data-cmd="fit"]')
    else await page.keyboard.press('Escape')
    await page.waitForFunction(n => window.__tl.applied.length > n, n, { timeout: 3000 }).catch(() => {})
    const a = await page.evaluate(n => window.__tl.applied.slice(n).map(x => x.ops.map(o => ({ op: o.op, clips: o.clips, map: o.map && o.map.map_id }))), n)
    const after = await page.evaluate(() => window.__tl.state.timelines[0].tracks[0].items[6])
    PL.step(fit && fit.dis !== 'true' && a.length === 1 && a[0][0].op === 'fit_to_beats' && a[0][0].map === 'd'.repeat(64) && after.anchors && after.anchors.out && after.anchors.out.map_id === 'd'.repeat(64),
      `W11C 1 ${W}: Fit to beats with the song on A1: menu ${JSON.stringify(fit)}, sent ${JSON.stringify(a)}, Take 7 anchored ${JSON.stringify(after.anchors)}`)
    await PL.shot(`w11-cut-song-lane-${W}`)
  }

  // ---- Item 2 (M-100): a folder clip opened on Cut goes to the Source side (IN/OUT, Add IN–OUT to cut), not the lightbox ----
  const MD = '[data-testid="film-suite-media"] '
  const CLIP = 'D:/clips/harbour wide.mp4'
  if (ITEMS.includes('2')) for (const vp of SIZES) {
    const W = vp.width
    await boot(vp, true)
    await page.evaluate(clip => { const now = Date.now() / 1000; window.__fake.mediaFiles = { 'D:/clips': [{ path: clip, name: clip.split('/').pop(), kind: 'video', bytes: 2400000, modified: now - 60, duration: 6, fps: 24, frame_count: 144, width: 1280, height: 720 }] }; window.__pickNext = ['D:/clips']; window.hermesDesktop = Object.assign(window.hermesDesktop || {}, { selectPaths: async () => window.__pickNext }) }, CLIP)
    await page.click(TL + '[data-testid="tl-add-media"]').catch(() => {})
    await page.waitForSelector(MD, { timeout: 4000 }).catch(() => {})
    // Design change w36-media place select (not a weakened check): at 496 the sidebar is the one place select, where
    // Add folder… and the folder are options (was the media-add-folder / media-source-files buttons at every width).
    await require('../lib/media-filter.cjs').libToFolder(page, MD)
    if (await page.locator(MD + '[data-testid="media-show-files"]').count()) await page.click(MD + '[data-testid="media-show-files"]')
    const tile = MD + `[data-testid="media-file-tile"][data-id="${CLIP}"]`
    await page.waitForSelector(tile, { timeout: 6000 }).catch(() => {})
    const listed = await page.locator(tile).count()
    await page.dblclick(tile, { timeout: 2000 }).catch(() => {})
    await page.waitForFunction(s => document.querySelector(s + '[data-testid="tl-source"] [data-testid="src-monitor"]') || document.querySelector('[data-testid^="lb-"]'), TL, { timeout: 4000 }).catch(() => {})
    const got = await page.evaluate(s => {
      const src = document.querySelector(s + '[data-testid="tl-source"]'), add = src && src.querySelector('[data-testid="lb-add-cut"]')
      return { lightbox: Boolean(document.querySelector('.fsp-lb, [data-testid="lb-video"], [data-testid="lb-poster"]')), media: Boolean(document.querySelector('[data-testid="film-suite-media"]:not([hidden])')),
        ref: src ? src.dataset.ref : null, io: Boolean(src && src.querySelector('[data-testid="src-in"]')), add: add ? add.textContent : null, footage: window.__tl.footage || [] }
    }, TL)
    PL.step(listed === 1 && !got.lightbox && got.ref === 'file:' + '1'.repeat(64) && got.io && got.add === 'Add to cut' && JSON.stringify(got.footage) === JSON.stringify([[CLIP]]),
      `W11C 2 ${W}: double-click on the folder clip opens it on the Cut Source side (listed ${listed}, lightbox ${got.lightbox}, source ${got.ref}, IN/OUT ${got.io}, add ${JSON.stringify(got.add)}, footage/add ${JSON.stringify(got.footage)})`)
    if (got.ref) {
      // IN 0, OUT 23 and Add: one insert of the registered file, 24 f.
      const n = await page.evaluate(() => window.__tl.applied.length)
      await page.evaluate(s => document.querySelector(s + '[data-testid="tl"]').focus(), TL)
      const srcAt = (key, v) => page.waitForFunction(([s, key, v]) => (document.querySelector(s + '[data-testid="src-monitor"]') || { dataset: {} }).dataset[key] === v, [TL, key, v], { timeout: 2000 }).catch(() => {})
      await srcAt('frame', '0')
      await page.keyboard.press('i'); await srcAt('in', '0')
      for (let k = 1; k <= 23; k++) { await page.keyboard.press('.'); await srcAt('frame', String(k)) }
      await page.keyboard.press('o')
      await page.waitForFunction(s => (document.querySelector(s + '[data-testid="src-monitor"]') || { dataset: {} }).dataset.out === '23', TL, { timeout: 3000 }).catch(() => {})
      const label = await page.evaluate(s => { const b = document.querySelector(s + '[data-testid="tl-source"] [data-testid="lb-add-cut"]'); return b ? b.textContent : null }, TL)
      await page.click(TL + '[data-testid="tl-source"] [data-testid="lb-add-cut"]').catch(() => {})
      await page.waitForFunction(n => window.__tl.applied.length > n, n, { timeout: 3000 }).catch(() => {})
      const a = await page.evaluate(n => window.__tl.applied.slice(n).map(x => x.ops.map(o => ({ op: o.op, ref: o.clip && o.clip.source && o.clip.source.ref, dur: o.clip && o.clip.duration_frames, in: o.clip && o.clip.source_in_frame }))), n)
      PL.step(label === 'Add IN–OUT to cut' && a.length === 1 && a[0].length === 1 && a[0][0].ref === 'file:' + '1'.repeat(64) && a[0][0].dur === 24 && a[0][0].in === 0,
        `W11C 2 ${W}: IN–OUT 0–23 + "Add IN–OUT to cut" (${JSON.stringify(label)}) sends one add of the folder clip, 24 f (${JSON.stringify(a)}) errors ${JSON.stringify(await page.evaluate(() => window.__tl.errors || []))}`)
      await PL.shot(`w11-cut-source-file-${W}`)
    }
  }

  // ---- Item 3 (M-101): the razor's shortcut is a chord Hermes does not own, it reaches the page and the menu prints it ----
  if (ITEMS.includes('3')) for (const vp of SIZES) {
    const W = vp.width
    await boot(vp)
    // The menu of the clip under the playhead: what "Cut at playhead" says.
    await seek(STARTS[2] + 10)
    const g = await page.evaluate(s => {
      const l = document.querySelector(s + '[data-testid="tl-lanes"]'); if (!l) return null
      const r = l.getBoundingClientRect(), rows = {}
      let y = r.top
      for (const h of document.querySelectorAll(s + '.tlv-head')) { const hh = h.getBoundingClientRect().height; rows[h.dataset.row] = { y, h: hh, mid: y + hh / 2 }; y += hh }
      return { x: r.left, ppf: Number(l.dataset.ppf), start: Number(l.dataset.start), rows }
    }, TL)
    let menuKey = null
    if (g && g.rows && g.rows['track:V1']) {
      await page.mouse.click(g.x + (STARTS[2] + 18 - g.start) * g.ppf, g.rows['track:V1'].mid, { button: 'right' })
      await page.waitForSelector(TL + '[data-testid="tl-menu"] [data-cmd="razor"]', { timeout: 2000 }).catch(() => {})
      menuKey = await page.evaluate(s => { const e = document.querySelector(s + '[data-testid="tl-menu"] [data-cmd="razor"] .fw-menu-k'); return e ? e.textContent : null }, TL)
      await page.keyboard.press('Escape')
    }
    // Hermes-owned chords: Ctrl+K (palette) and Ctrl+B (sidebar) go to Hermes, the cut is untouched.
    const k = await press('Control+k')
    const b = await press('Control+b')
    const before = v1(SAMPLE_CUT.state).length
    PL.step(k.applied.length === 0 && k.host.join() === 'nav.commandPalette' && b.applied.length === 0 && b.host.join() === 'view.toggleSidebar' && b.clips === before,
      `W11C 3 ${W}: Ctrl+K / Ctrl+B stay Hermes' (${JSON.stringify(k.host)} / ${JSON.stringify(b.host)}), the page sends nothing (${k.applied.length + b.applied.length} applies)`)
    // The advertised chord: shown in the menu, arrives, cuts Take 3 at the playhead (the agent's split).
    const r = await press('Control+Shift+K')
    const ok = r.applied.length === 1 && r.applied[0].by === 'artist' && JSON.stringify(r.applied[0].ops) === JSON.stringify([{ op: 'split', at_frame: STARTS[2] + 10 }]) && r.clips === before + 1 && r.host.length === 0
    PL.step(ok && menuKey === 'Ctrl+Shift+K',
      `W11C 3 ${W}: "Cut at playhead" shows ${JSON.stringify(menuKey)} (want "Ctrl+Shift+K") and that chord reaches the page: ${r.applied.length} apply ${JSON.stringify(r.applied.map(a => a.ops))}, V1 ${before} -> ${r.clips} clips, host took ${JSON.stringify(r.host)}`)
    if (!g) PL.step(false, `W11C 3 ${W}: no lanes to open the clip menu on`)
  }
  PL.frame = null
  await page.setViewportSize({ width: 1600, height: 1000 })
  PL.step(PL.errors.length === 0, 'W11C: no page errors' + (PL.errors.length ? ': ' + PL.errors.slice(0, 2).join(' | ') : ''))
}
