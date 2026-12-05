'use strict'
// Continuo page-live section P7Cut (lane p7-cut; run alone with --only P7Cut). F5 gaps (charter cut decisions 12, 13).
// Fixture checks/fixtures/timeline/sample-cut.json, reshaped per case; the fake apply runs the REAL ops twin
// (timeline-fake.cjs). Conditions only (DOM attributes, published state, recorded requests), never fixed waits.
// Items (P7_CUT_ITEMS, default all):
//   1 CUT-100: Cut opens readable. 7 picture clips (0:32 of picture) under a 4:24 song on the music track: the OPENING
//     view fits the picture end plus a margin (every V1 clip >= 40 px wide, the picture's end inside the lanes) at 840
//     and 1600; Fit the cut (Shift+Z) on that picture-fitted view shows the whole timeline (the song's end inside the
//     lanes), a second Shift+Z fits the picture again; End still goes to the timeline end.
//   4 PRJ-015 (owner after p7-cut): with no typed name Deliver's Writes line previews the project rule's package
//     (the check's package_name, its date-time live) and the film inside <rule>.mp4; a typed name wins.
const path = require('path')
const { opsBundle } = require('./timeline-fake.cjs')

module.exports = PL => async () => {
  const fs = PL.fs, page = PL.page
  const at = 'P7Cut'
  const TL = '[data-slot="timeline"] '
  const ROOT = path.join(__dirname, '..', '..')
  const FIX = path.join(__dirname, '..', 'fixtures', 'timeline')
  const SAMPLE_CUT = JSON.parse(fs.readFileSync(path.join(FIX, 'sample-cut.json'), 'utf8'))
  const PROJECT = { project_id: 'prj_' + '7'.repeat(32), name: 'Harbour Demo', revision: 1, shoot: { revision: 1, state: {} } }
  const INJECT = new Function(opsBundle(PL.NM, ROOT))
  const ITEMS = (process.env.P7_CUT_ITEMS || '1,4').split(',')
  const clone = o => JSON.parse(JSON.stringify(o))
  const sourcesOf = state => state.timelines[0].tracks.flatMap(t => t.items || []).filter(i => i.source).map(i => ({ ref: i.source.ref, status: 'online', stream_url: 'hermes-media://stream/' + encodeURIComponent('C:\\Users\\artist\\footage\\' + i.id + '.mp4') }))
  const FAKE = () => {
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}, T = window.__tl
      if (T && url.startsWith('/projects/timeline/')) {
        ;(T.calls = T.calls || []).push({ url, body: JSON.parse(JSON.stringify(body)) })
        if (url === '/projects/timeline/read') return { exists: true, revision: T.revision, updated_at: '2026-10-29T12:00:00Z', label: '', by: 'artist', state: T.state, sources: T.sources || [] }
        if (url === '/projects/timeline/revisions' && body.revision === undefined) return { revisions: [{ revision: T.revision, label: '', by: 'artist', updated_at: '2026-10-29T12:00:00Z' }] }
        if (url === '/projects/timeline/apply') return window.__tlApply(T, body)
        if (url === '/projects/timeline/export/check') return { schema: 'studio.timeline-export-check/1', ok: true, blocking: 0, warnings: 0, rate: { num: 24, den: 1 }, items: [], ...(T.rule ? { package_name: T.rule, package_stamp: '20261029-201500' } : {}) }
        if (url === '/projects/timeline/export/queue') return { schema: 'studio.timeline-export-queue/1', action: body.action || 'list', jobs: [], running: null, waiting: 0 }
        if (url === '/projects/timeline/peaks') { const n = 50 * 270; return { ref: body.ref, buckets_per_second: 50, samples: n * 960, sample_rate: 48000, channels: 2, loudness: null, peaks: Array.from({ length: n }, (_, i) => { const a = 0.2 + 0.7 * Math.abs(Math.sin(i / 9)); return [-a, a] }) } }
        return { error: { code: 'invalid_op', message: 'not faked' } }
      }
      if (T && url === '/media/feed/poster') return { error: { code: 'not_found', message: 'no poster' } }
      if (T && url === '/media/thumb') return { error: 'thumbnail unavailable' }
      return base(url, opts)
    }
  }
  const boot = async (w, h, state, epoch) => {
    PL.frame = { w, h }
    await page.setViewportSize({ width: Math.max(w, 1920) + 960, height: h })
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false
    await PL.install('full', { before: [INJECT, FAKE] })
    await page.evaluate(([state, sources, map]) => { window.__tlMap = map; window.__tl = { calls: [], exports: [], revision: 1, state, sources, kept: {}, applied: [], jobs: [] } }, [state, sourcesOf(state), SAMPLE_CUT.map])
    await page.evaluate(([p, e]) => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: e }) }, [PROJECT, epoch])
    await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"]', { timeout: 8000 })
    await page.waitForFunction(s => { const f = document.querySelector(s + '[data-testid="tl-frame"]'); const c = document.querySelector(s + '[data-testid="tl-canvas"]'); return f && f.__timelineEngine && f.__timelineEngine.model && c && JSON.parse(c.dataset.tiles || '[]').length > 0 }, TL, { timeout: 5000 })
  }
  // The lanes' geometry from the DOM (data-ppf / data-start) and the clips' drawn widths (canvas data-tiles).
  const geo = () => page.evaluate(s => {
    const lanes = document.querySelector(s + '[data-testid="tl-lanes"]'), c = document.querySelector(s + '[data-testid="tl-canvas"]')
    const box = lanes.getBoundingClientRect()
    return { w: Math.round(box.width), ppf: Number(lanes.dataset.ppf), start: Number(lanes.dataset.start), tiles: JSON.parse(c.dataset.tiles || '[]').map(t => ({ id: t.id, x: t.x, w: t.w })) }
  }, TL)
  // A settled view: two frames after the key, and the lanes' data-ppf no longer changing.
  const settle = () => page.evaluate(s => new Promise(r => { let last = null, same = 0; const tick = () => { const v = document.querySelector(s + '[data-testid="tl-lanes"]').dataset.ppf; same = v === last ? same + 1 : 0; last = v; if (same >= 2) r(true); else requestAnimationFrame(tick) }; requestAnimationFrame(tick) }), TL)

  // Case A (the demo project's shape): 7 folder clips, 0:32 of picture (783 f) on V1, the song (4:24 09 f = 6345 f) on
  // the music track A1 (file:<sha256>, map pinned), as Use in Cut places it.
  const SONG = 6345, LENS = [107, 107, 124, 107, 124, 107, 107], PIC = LENS.reduce((a, b) => a + b, 0)
  const caseA = () => {
    const s = clone(SAMPLE_CUT.state), t = s.timelines[0]
    const v1 = t.tracks.find(x => x.id === 'V1'), proto = v1.items[0]
    v1.items = LENS.map((n, i) => ({ ...clone(proto), id: 'c_' + (i + 1), label: 'frames_0000' + (i + 1), duration_frames: n, source_in_frame: 0, source: { kind: 'media', ref: 'file:' + String(i + 1).repeat(64) }, media_info: { frames: n, width: 1280, height: 704, has_audio: false } }))
    t.tracks = t.tracks.filter(x => x.id !== 'V2')
    t.tracks.find(x => x.id === 'M1').music = null
    t.markers = []
    t.tracks.push({ id: 'A1', kind: 'audio', role: 'music', gain_db: 0, mute: false, solo: false, locked: false, items: [{ id: 'a_1', type: 'clip', duration_frames: SONG, source: { kind: 'media', ref: 'file:' + 'c'.repeat(64) }, source_in_frame: 0, source_rate: { num: 24, den: 1 }, media_info: { frames: SONG + 10, sample_rate: 48000, channels: 2 }, record_start_frame: 0, gain_db: 0, fade_in_frames: 0, fade_out_frames: 0, enabled: true, label: 'songA', note: '', map_id: 'd'.repeat(64) }] })
    return s
  }

  // ---- item 1: Cut opens readable (CUT-100) ----
  if (ITEMS.includes('1')) {
    let epoch = 7100
    for (const w of [840, 1600]) {
      await boot(w, 1000, caseA(), epoch++)
      await settle()
      const g = await geo()
      const v1 = g.tiles.filter(t => /^c_\d$/.test(t.id))
      const narrow = v1.filter(t => t.w < 40)
      const picEndX = (PIC - g.start) * g.ppf
      PL.step(v1.length === 7 && narrow.length === 0 && picEndX > 0 && picEndX <= g.w,
        `${at} 1 ${w}: on open (0:32 picture under a 4:24 song) every V1 clip is >= 40 px wide and the picture's end is inside the lanes (${Math.round(picEndX)} of ${g.w} px) ${JSON.stringify({ ppf: g.ppf, start: g.start, widths: v1.map(t => t.w) })}`)
      PL.step(picEndX >= g.w * 0.6 && g.w - picEndX >= 6,
        `${at} 1 ${w}: the opening view is the picture's end plus a margin (picture end at ${Math.round(picEndX)} px, >= 60 % of ${g.w} and >= 6 px before the edge)`)
      await PL.shot(`p7-cut-open-${w}-dark`)
      // Fit the cut (Shift+Z): the whole timeline, the song's end inside the lanes.
      await page.evaluate(s => document.querySelector(s + '[data-testid="tl"]').focus(), TL)
      await page.keyboard.press('Shift+Z')
      await settle()
      const f = await geo()
      const songEndX = (SONG - f.start) * f.ppf
      PL.step(f.start === 0 && songEndX > f.w * 0.8 && songEndX <= f.w,
        `${at} 1 ${w}: Fit the cut (Shift+Z) shows the whole timeline: the song's end at ${Math.round(songEndX)} of ${f.w} px ${JSON.stringify({ ppf: f.ppf, start: f.start })}`)
      await page.keyboard.press('Shift+Z')
      await settle()
      const p = await geo()
      PL.step(p.start === 0 && Math.abs(p.ppf - g.ppf) < 1e-3, `${at} 1 ${w}: a second Shift+Z fits the picture again (${p.ppf} = ${g.ppf} px/f)`)
      // End still goes to the timeline end (decision 13).
      await page.keyboard.press('End')
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))))
      const end = await page.evaluate(s => document.querySelector(s + '[data-testid="tl-frame"]').__timelineEngine.current, TL)
      PL.step(end === SONG - 1, `${at} 1 ${w}: End still lands on the timeline's last frame ${SONG - 1} (${end})`)
    }
  }

  // ---- item 4: Deliver previews the project rule's name (PRJ-015) ----
  if (ITEMS.includes('4')) {
    const D = TL + '[data-testid="tl-deliver"] '
    await boot(1600, 1000, caseA(), 7400)
    await page.evaluate(() => { window.__tl.rule = 'Harbour-Demo_deliver_free_3_20261029-201500' })
    await page.evaluate(s => document.querySelector(s + '[data-testid="tl"]').focus(), TL)
    await page.keyboard.press('Control+m')
    await page.waitForSelector(D + '[data-testid="tl-deliver-check"][data-state]:not([data-state="running"])', { timeout: 6000 })
    // Design change w39-face 1 (not a weakened check): open Writes before measuring its list.
    await page.click(D + '[data-testid="tl-deliver-writes-sec"] button[aria-expanded="false"]')
    const read = () => page.evaluate(s => { const d = document.querySelector(s.trim()); return { into: (d.querySelector('[data-testid="tl-deliver-into"]') || {}).textContent || '', files: /* w17-pcut CUT-107: Writes is a list; its title holds every file */ ((d.querySelector('[data-testid="tl-deliver-wfiles"]') || {}).title || '').split('\n') } }, D)
    const r = await read()
    const m = /^into output\/Harbour-Demo_deliver_free_3_(\d{8}-\d{6})$/.exec(r.into)
    PL.step(m && r.files[0] === `Harbour-Demo_deliver_free_3_${m[1]}.mp4`, `${at} 4: no typed name, Writes previews the project rule's package and film ${JSON.stringify(r)}`)
    await PL.shot('p7-cut-deliver-rule-1600-dark')
    await page.fill(D + '[data-testid="tl-deliver-name"]', 'Festival cut')
    await page.waitForFunction(s => /Festival-cut-film-/.test((document.querySelector(s + '[data-testid="tl-deliver-into"]') || {}).textContent || ''), D, { timeout: 3000 })
    const t = await read()
    PL.step(/^into output\/Festival-cut-film-\d{8}-\d{6}$/.test(t.into) && t.files[0] === 'Festival-cut.mp4', `${at} 4: a typed name wins ${JSON.stringify(t)}`)
  }
}
