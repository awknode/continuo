'use strict'
// Film Suite page-live section W24RestSong (--only W24RestSong), lane w24-rest, song lane split (owner
// acceptance): "Use in Cut" from Audio places the song on A1 (role music, map pinned) while M1 stays empty (music: null).
// One song, one place: the A1 song IS the Music lane (w11-cut M-99, ops songOf / model.music), so Beats snapping and
// Fit to beats read it. Proven with a song that has beats (the song-a map: a beat every 12 f, a downbeat every 48 f):
// Beats on, a dragged edge lands on the beat; Fit to beats moves every cut onto a beat; no empty Music row is drawn.
// Reference: Resolve / Premiere - a music clip on an audio track carries its beat markers; there is no second copy.
const path = require('path')
const { opsBundle } = require('./timeline-fake.cjs')
module.exports = PL => async () => {
  const fs = PL.fs, page = PL.page, at = 'W24RestSong'
  const TL = '[data-slot="timeline"] '
  const ROOT = path.join(__dirname, '..', '..')
  const SAMPLE_CUT = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'timeline', 'sample-cut.json'), 'utf8'))
  const SHA = 'c'.repeat(64), MAP = 'd'.repeat(64)
  // The document as Use in Cut (use_in_cut_1.py -> place_music) leaves it: M1 empty, the song on A1 with its map pinned.
  const STATE = JSON.parse(JSON.stringify(SAMPLE_CUT.state))
  STATE.timelines[0].tracks.find(t => t.kind === 'music').music = null
  STATE.timelines[0].tracks.push({ id: 'A1', kind: 'audio', role: 'music', gain_db: 0, mute: false, solo: false, locked: false, items: [{ id: 'a_1', type: 'clip', duration_frames: 720,
    source: { kind: 'media', ref: 'file:' + SHA }, source_in_frame: 0, source_rate: { num: 24, den: 1 }, media_info: { frames: 720, sample_rate: null, channels: null }, record_start_frame: 0,
    gain_db: 0, fade_in_frames: 0, fade_out_frames: 0, enabled: true, label: 'Song', note: '', map_id: MAP }] })
  const LENS = STATE.timelines[0].tracks[0].items.map(i => i.duration_frames)
  const STARTS = LENS.reduce((a, d, i) => (a.push(i ? a[i - 1] + LENS[i - 1] : 0), a), [])
  const BEATS = new Set(SAMPLE_CUT.map.beats.map(b => Math.round(b.time_seconds * 24)))
  const PROJECT = { project_id: 'prj_' + 'a'.repeat(32), name: 'Night Drive', revision: 1, shoot: { revision: 1, state: {} } }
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
      if (url.startsWith('/projects/subtitles/')) return { ok: false, reason_code: 'not_faked', message: 'not faked' }
      if (T && url.startsWith('/projects/timeline/')) {
        if (url === '/projects/timeline/read') return { exists: true, revision: T.revision, updated_at: '2026-11-07T12:00:00Z', label: '', by: 'artist', state: T.state, sources: [] }
        if (url === '/projects/timeline/apply') return window.__tlApply(T, body)
        if (url === '/projects/timeline/revisions') return { revisions: [] }
        return { error: { code: 'invalid_op', message: 'not faked' } }
      }
      return base(url, opts)
    }
  }
  const boot = async () => {
    PL.frame = null
    await page.setViewportSize({ width: 1600, height: 1000 })
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false
    await PL.install('full', { before: [INJECT, FAKE] })
    await page.evaluate(map => { window.__tlMap = map }, SAMPLE_CUT.map)
    await page.evaluate(state => { window.__tl = { calls: [], revision: 1, state, sources: [], kept: {}, applied: [], jobs: [], exports: [] } }, STATE)
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 2601 }) }, PROJECT)
    await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"]', { timeout: 8000 })
    await page.waitForSelector(TL + '[data-testid="tl-tool-fit-beats"]:not([disabled]):not([aria-disabled="true"])' /* Design change w36-disabled 1 Cut (not a weakened check): an off tool is aria-disabled, focusable, and names why */, { timeout: 8000 }).catch(() => {})
    for (const id of ['snap', 'beats']) { const b = TL + `[data-testid="tl-tool-${id}"]`; if ((await page.getAttribute(b, 'aria-pressed')) !== 'true') await page.click(b) }
  }
  const geo = () => page.evaluate(s => {
    const l = document.querySelector(s + '[data-testid="tl-lanes"]'), r = l.getBoundingClientRect(), rows = {}
    let y = r.top
    for (const h of document.querySelectorAll(s + '.tlv-head')) { const hh = h.getBoundingClientRect().height; rows[h.dataset.row] = { mid: y + hh / 2 }; y += hh }
    return { x: r.left, ppf: Number(l.dataset.ppf), start: Number(l.dataset.start), rows }
  }, TL)
  await boot()
  const rows = await page.evaluate(s => [...document.querySelectorAll(s + '.tlv-head')].map(h => h.dataset.row), TL)
  PL.step(!rows.includes('music') && rows.includes('track:A1'), `${at}: one song row - the A1 song is the Music lane, no empty M1 row (rows ${JSON.stringify(rows)})`)
  // 1. Beats on: Take 3's tail (ends at 72 = a beat... pick a tail that is NOT on a beat) dragged to 1 f past a beat lands on it.
  const k = STARTS.findIndex((s, i) => i > 0 && !BEATS.has(s) && LENS[i - 1] >= 18)
  const end0 = STARTS[k], beat = [...BEATS].filter(b => b > end0 - 6 && b < end0 + 12 && b !== end0).sort((a, b) => Math.abs(a - end0) - Math.abs(b - end0))[0]
  let g = await geo()
  const xf = f => g.x + (f - g.start) * g.ppf
  const off = (2.5 + Math.min(7, LENS[k - 1] * g.ppf / 3)) / 2 + 0.25
  const x0 = xf(end0) - off, y = g.rows['track:V1'].mid
  const n = await page.evaluate(() => window.__tl.applied.length)
  await page.mouse.move(x0, y); await page.mouse.down()
  for (const x of [x0 + (beat + 1 - end0) * g.ppf]) await page.mouse.move(x, y, { steps: 4 })
  await page.waitForFunction(s => { const l = document.querySelector(s + '[data-testid="tl-lanes"]'); return l && l.dataset.drag === '1' && l.dataset.snap !== '' }, TL, { timeout: 4000 }).catch(() => {})
  const during = await page.evaluate(s => { const l = document.querySelector(s + '[data-testid="tl-lanes"]'); return { snap: l.dataset.snap, text: document.querySelector(s + '[data-testid="tl-selection"]').textContent } }, TL)
  await page.mouse.up()
  await page.waitForFunction(n => window.__tl.applied.length > n, n, { timeout: 4000 }).catch(() => {})
  const endAfter = await page.evaluate(k => { const it = window.__tl.state.timelines[0].tracks[0].items; let a = 0; for (let i = 0; i < k; i++) a += it[i].duration_frames; return a }, k)
  PL.step(endAfter === beat && during.snap === String(beat) && /beat/.test(during.text), `${at}: Beats on, Take ${k}'s tail dragged to ${beat + 1} lands on the song's beat ${beat} (end ${end0} -> ${endAfter}; mid-drag ${JSON.stringify(during)})`)
  // 2. Fit to beats (tool row) moves every cut onto a beat of the A1 song.
  await boot()
  const m = await page.evaluate(() => window.__tl.applied.length)
  await page.click(TL + '[data-testid="tl-tool-fit-beats"]')
  await page.waitForFunction(n => window.__tl.applied.length > n, m, { timeout: 6000 }).catch(() => {})
  const r = await page.evaluate(([m, beats]) => {
    const sent = window.__tl.applied.slice(m).map(x => x.ops.map(o => ({ op: o.op, grid: o.grid, map: o.map && o.map.map_id, clips: (o.clips || []).length })))
    const items = window.__tl.state.timelines[0].tracks[0].items, B = new Set(beats)
    let a = 0; const cuts = []
    for (const it of items) { a += it.duration_frames; if (it.anchors && it.anchors.out) cuts.push(a) }
    return { sent, cuts, off: cuts.filter(c => !B.has(c)) }
  }, [m, [...BEATS]])
  PL.step(r.sent.length === 1 && r.sent[0][0].op === 'fit_to_beats' && r.sent[0][0].map === MAP && r.cuts.length > 0 && r.off.length === 0,
    `${at}: Fit to beats with the song on A1 fits ${r.cuts.length} cuts, every one on a beat (off ${JSON.stringify(r.off)}; sent ${JSON.stringify(r.sent)})`)
  PL.step(PL.errors.length === 0, `${at}: no page errors` + (PL.errors.length ? ': ' + PL.errors.slice(0, 2).join(' | ') : ''))
}
