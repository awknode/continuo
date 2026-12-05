'use strict'
// Film Suite page-live section W24RestLinked (--only W24RestLinked), lane w24-rest, Cut Linked toggle (owner
// acceptance): with Linked off, Lift / Extract IN-OUT leave the song that "Use in Cut" put on A1 (role music) whole - the
// tooltip's promise, Resolve's linked selection off / Premiere's untargeted audio track. With Linked on they cut it.
// And the pressed state of Snap / Linked / Beats reads apart from off: pressed draws its underline, off draws none.
const path = require('path')
const { opsBundle } = require('./timeline-fake.cjs')
module.exports = PL => async () => {
  const fs = PL.fs, page = PL.page, at = 'W24RestLinked'
  const TL = '[data-slot="timeline"] '
  const ROOT = path.join(__dirname, '..', '..')
  const SAMPLE_CUT = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'timeline', 'sample-cut.json'), 'utf8'))
  const STATE = JSON.parse(JSON.stringify(SAMPLE_CUT.state))
  // The song as place_music / Use in Cut writes it (ops.py songOf: the A1 track with role music IS the song).
  const SHA = 'b'.repeat(64)
  STATE.timelines[0].tracks.push({ id: 'A1', kind: 'audio', role: 'music', gain_db: 0, mute: false, solo: false, locked: false, items: [{ id: 'a_1', type: 'clip', duration_frames: 300,
    source: { kind: 'media', ref: 'file:' + SHA }, source_in_frame: 0, source_rate: { num: 24, den: 1 }, media_info: { frames: 300, sample_rate: null, channels: null }, record_start_frame: 0,
    gain_db: 0, fade_in_frames: 0, fade_out_frames: 0, enabled: true, label: 'Song', note: '', map_id: 'a'.repeat(64) }] })
  const PROJECT = { project_id: 'prj_' + '9'.repeat(32), name: 'Harbour', revision: 1, shoot: { revision: 1, state: {} } }
  const INJECT = new Function(opsBundle(PL.NM, ROOT))
  const FAKE = () => {
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}, T = window.__tl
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
  const boot = async linked => {
    PL.frame = null
    await page.setViewportSize({ width: 1600, height: 1000 })
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false
    await PL.install('full', { before: [INJECT, FAKE] })
    await page.evaluate(state => { window.__tl = { calls: [], revision: 1, state, sources: [], kept: {}, applied: [], jobs: [], exports: [] } }, STATE)
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 2501 }) }, PROJECT)
    await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"]', { timeout: 8000 })
    const btn = TL + '[data-testid="tl-tool-linked"]'
    await page.waitForSelector(btn, { timeout: 4000 })
    if ((await page.getAttribute(btn, 'aria-pressed')) !== String(linked)) await page.click(btn)
    await page.waitForSelector(btn + `[aria-pressed="${linked}"]`, { timeout: 3000 })
  }
  const seek = async f => { await page.evaluate(f => document.querySelector('[data-slot="timeline"] [data-testid="tl-frame"]').__timelineEngine.seek(f), f); await page.waitForFunction(f => document.querySelector('[data-slot="timeline"] [data-testid="tl-frame"]').__timelineEngine.current === f, f, { timeout: 4000 }) }
  const song = () => page.evaluate(() => { const a1 = window.__tl.state.timelines[0].tracks.find(t => t.id === 'A1'); return a1 ? a1.items.map(i => [i.id, i.record_start_frame, i.duration_frames]) : null })
  const v1len = () => page.evaluate(() => window.__tl.state.timelines[0].tracks.find(t => t.id === 'V1').items.reduce((k, i) => k + i.duration_frames, 0))
  const edit = async key => {
    await page.evaluate(s => document.querySelector(s + '[data-testid="tl"]').focus(), TL)
    await seek(24); await page.keyboard.press('i'); await seek(71); await page.keyboard.press('o')
    await page.waitForFunction(s => { const l = document.querySelector(s + '[data-testid="tl-lanes"]'); return l && l.dataset.in === '24' && l.dataset.out !== '' }, TL, { timeout: 4000 })
    const n = await page.evaluate(() => window.__tl.applied.length)
    await page.keyboard.press(key)
    await page.waitForFunction(n => window.__tl.applied.length > n && window.__tl.applied.slice(n).every(a => Array.isArray(a.ops) && a.ops.length), n, { timeout: 4000 }).catch(() => {})
    return page.evaluate(n => window.__tl.applied.slice(n).map(a => a.ops), n)
  }
  const WHOLE = JSON.stringify([['a_1', 0, 300]])
  // Linked off: Lift (;) and Extract (') take V1/V2 only; the song stays whole and in place.
  for (const [key, name] of [[';', 'Lift'], ["'", 'Extract']]) {
    await boot(false)
    const len0 = await v1len()
    const ops = await edit(key)
    const s = await song(), len = await v1len()
    PL.step(ops.length === 1 && JSON.stringify(s) === WHOLE && (name === 'Lift' ? len === len0 : len === len0 - 48),
      `${at}: Linked off, ${name} IN-OUT cuts the picture only; the song on A1 stays whole ${JSON.stringify({ ops, song: s, v1: [len0, len] })}`)
  }
  // Linked on: Lift cuts the song too (counter-proof that the range reaches A1).
  await boot(true)
  const onOps = await edit(';')
  const onSong = await song()
  PL.step(onOps.length === 1 && JSON.stringify(onSong) !== WHOLE && onSong.length === 2, `${at}: Linked on, Lift IN-OUT cuts the song on A1 as well ${JSON.stringify({ ops: onOps, song: onSong })}`)
  // The pressed look: on draws a mark that off does not (maintainer review).
  const look = await page.evaluate(s => ['snap', 'linked', 'beats'].map(id => { const b = document.querySelector(s + `[data-testid="tl-tool-${id}"]`); const a = getComputedStyle(b, '::after'); return { id, pressed: b.getAttribute('aria-pressed'), mark: a.content !== 'none' && a.content !== '' && parseFloat(a.height) + parseFloat(a.borderBottomWidth) >= 2 /* painted thickness: the mark is a 2 px rule */ } }), TL)
  await page.click(TL + '[data-testid="tl-tool-linked"]')
  await page.waitForSelector(TL + '[data-testid="tl-tool-linked"][aria-pressed="false"]', { timeout: 3000 })
  const off = await page.evaluate(s => { const b = document.querySelector(s + '[data-testid="tl-tool-linked"]'); const a = getComputedStyle(b, '::after'); return a.content !== 'none' && a.content !== '' && parseFloat(a.height) + parseFloat(a.borderBottomWidth) >= 2 /* painted thickness: the mark is a 2 px rule */ }, TL)
  PL.step(look.every(l => l.pressed !== 'true' || l.mark) && look.find(l => l.id === 'linked').mark && !off,
    `${at}: a pressed Snap / Linked / Beats carries its underline, off carries none ${JSON.stringify({ look, linkedOffMark: off })}`)
  if (PL.SHOTS) await page.screenshot({ path: path.join(PL.SHOTS, 'w24-rest-linked-1600-dark.png'), clip: await page.evaluate(s => { const r = document.querySelector(s + '[data-testid="tl-tool-linked"]').closest('.tlv-tgroup').getBoundingClientRect(); return { x: r.x - 8, y: r.y - 8, width: r.width + 16, height: r.height + 16 } }, TL) }).catch(() => {})
}
