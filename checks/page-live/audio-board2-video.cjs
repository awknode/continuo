'use strict'
// Film Suite page-live section W25Audio2Vid (--only W25Audio2Vid), lane w25-audio2 item 6 (P1 VID-154, judge-visible): a
// FRESH Sample film (shoot state as continuo_project_sample leaves it: one empty First keyframe, the pad as musicTrack,
// H3 Frames 5 s) opened on Video. Merely showing Video wrote shoot.json rev 5 with musicSelection 0-20 s and 10 empty
// keyframes at 0,2,36,82,124,288,289,371,386,450 ('6 keyframes past the 5 s end'). Opening Video is a read: no PUT changes
// keyframes, the length or the music selection; beat slots only come from the artist's own IN–OUT, inside the shot
// (w24-rest). Reference: Resolve / Premiere never add markers to a clip because a bin was opened.
const { FRAME_FAKE, frameData, scriptViews, seedScript } = require('../lib/frame-fake.cjs')

module.exports = PL => async () => {
  const at = 'W25Audio2Vid'
  const page = PL.page
  const SH = '[data-slot="shoot"] '
  const ROOT = 'D:/Sample film 8'
  const PAD = ROOT + '/sound/harbour-pad.mp3'
  const PROJECT = { project_id: 'prj_' + '25'.repeat(16), name: 'Sample film 8', revision: 3, approved_roots: [ROOT] }
  const FRESH = { approvedRoots: [ROOT], musicTrack: PAD, keyframes: [{ id: 'kf-first', source: '', frame: 0, fit: 'original' }] }
  const SEED = () => {
    const base = window.fakeRest
    const P = window.__w25v = { rev: 2, state: null, puts: [] }
    // The pad as the analysis reads it: 24 s, a beat every 0.5 s (120 BPM), downbeats every 2 s, two sections.
    const beats = Array.from({ length: 47 }, (_, i) => (i + 1) * 0.5), downbeats = Array.from({ length: 12 }, (_, i) => i * 2)
    window.fakeRest = async (url, opts = {}) => {
      const b = opts.body || {}
      ;(P.urls = P.urls || []).push(url + (b.path ? ' ' + String(b.path).slice(-16) : ''))
      if (url === '/music/analyze' && /harbour-pad/.test(String(b.path || ''))) return { proxy_path: 'C:/proxy/harbour-pad.webm', source_sha256: 'f'.repeat(64), decoded_audio: { duration_seconds: 24 }, beats, downbeats,
        sections: [{ time: 0, label: 'A' }, { time: 12, label: 'B' }], accents: [], tempo_global: { bpm: 120, confidence: 0.9, status: 'fixed' }, meter: { value: 4, status: 'fixed' } }
      if (url === '/music/peaks' && /harbour-pad/.test(String(b.path || ''))) return { peaks: Array.from({ length: 1200 }, (_, i) => { const a = 0.3 + 0.3 * Math.abs(Math.sin(i / 17)); return [-a, a] }), buckets_per_sec: 50 }
      if (url === '/projects/state' && opts.method === 'PUT') {
        const st = JSON.parse(JSON.stringify(b.state || {}))
        P.puts.push({ rev: b.expected_revision, keyframes: (st.keyframes || []).map(k => k.frame), musicTrack: st.musicTrack, musicSelection: st.musicSelection || null, duration: st.h3Duration || st.durationText || null })
        if (b.expected_revision !== P.rev) return { error: { code: 'project_conflict', message: 'Project changed since this revision' } }
        P.rev += 1; P.state = st
        return { project_id: b.project_ref && b.project_ref.project_id, revision: P.rev, updated_at: '2026-11-07T18:00:00Z', state: st }
      }
      if (url === '/projects/state' && (!opts.method || opts.method === 'POST')) return { project_id: b.project_ref && b.project_ref.project_id, revision: P.rev, updated_at: '2026-11-07T18:00:00Z', state: JSON.parse(JSON.stringify(P.state || {})) }
      if (url === '/projects/metadata' && opts.method === 'PUT') return { revision: (b.expected_revision || 3) + 1 }
      return base(url, opts)
    }
  }
  for (const W of [1600, 496]) {
    PL.frame = W === 496 ? { w: 496, h: 790 } : null
    await page.goto('about:blank')
    await page.setViewportSize(W === 496 ? { width: 496 + 960, height: 790 } : { width: 1600, height: 1000 })
    PL.shootLive = true
    PL.savedStorage = { 'filmSuite.page.module': 'timeline', 'filmSuite.page.jobsOpen': false }
    await PL.install('full', { before: [seedScript(frameData({ views: scriptViews(PROJECT.name) })), FRAME_FAKE, `(${SEED})()`] })
    const shoot = { revision: 2, state: FRESH }
    await page.evaluate(([p, shoot]) => {
      window.__w25v.state = JSON.parse(JSON.stringify(shoot.state))
      const session = new Map()
      Object.defineProperty(window, 'sessionStorage', { configurable: true, value: { getItem: k => session.has(k) ? session.get(k) : null, setItem: (k, v) => session.set(k, String(v)), removeItem: k => session.delete(k) } })
      const before = window.fakeRest
      window.fakeRest = (url, opts) => url === '/projects/open' ? Promise.resolve({ project: { ...p, shoot }, shoot }) : before(url, opts)
      window.__pickList = [p.approved_roots[0]]; window.hermesDesktop.selectPaths = async () => [p.approved_roots[0]]
      window.__changeShootContext('open-project')
    }, [PROJECT, shoot])
    const chooser = page.locator('[data-testid="project-start"] button', { hasText: /^Open folder…$/ })
    await chooser.waitFor({ timeout: 8000 })
    await chooser.click()
    await page.waitForSelector('[data-testid="frame-bar"]', { timeout: 8000 })
    // The judge's path: the fresh sample's song is looked at on Audio (it opens the project's musicTrack there), then Video.
    await page.click('[data-testid="frame-bar"] [data-testid="frame-page-music"]')
    const opened = await page.waitForFunction(() => (window.__w25v.urls || []).some(u => /^\/music\/(open|analyze) .*harbour-pad/.test(u)), null, { timeout: 15000 }).then(() => true, () => false)
    await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="mpro"]'); return e && e.dataset.analysis === 'done' }, SH, { timeout: 15000 }).catch(() => {})
    await page.click('[data-testid="frame-bar"] [data-testid="frame-page-shoot"]')
    await page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
    await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="fsh-target"]'); const o = e && e.options[e.selectedIndex]; return Boolean(o && o.dataset.provider) }, SH, { timeout: 8000 })
    // A real edit by the artist afterwards (the prompt) makes the page save once, so a write the open made is seen too.
    await page.fill(SH + '[data-testid="fsh-prompt-input"]', 'Ferry at dusk')
    await page.waitForFunction(() => window.__w25v.puts.length > 0 && window.__w25v.state && window.__w25v.state.h3Prompt === 'Ferry at dusk', null, { timeout: 8000 })
    const r = await page.evaluate(s => ({ state: { keyframes: (window.__w25v.state.keyframes || []).map(k => [k.frame, k.source]), musicTrack: window.__w25v.state.musicTrack, musicSelection: window.__w25v.state.musicSelection || null }, puts: window.__w25v.puts,
      markers: [...document.querySelectorAll(s + '[data-testid="fsh-kf-marker"]')].map(e => Number(e.dataset.frame)), past: (document.querySelector(s + '[data-testid="fsh-work"]') || { innerText: '' }).innerText.match(/\d+ keyframes? past the/) }), SH)
    PL.step(opened && r.state.keyframes.length === 1 && r.state.keyframes[0][0] === 0 && r.markers.length === 1 && !r.past,
      `${at} ${W}: opening Video on a fresh Sample film writes no keyframes (stored ${JSON.stringify(r.state.keyframes)}, shown ${JSON.stringify(r.markers)}, warning ${JSON.stringify(r.past && r.past[0])})`)
    PL.step(r.state.musicTrack === PAD && r.state.musicSelection === null && r.puts.every(p => p.musicTrack === PAD && p.musicSelection === null),
      `${at} ${W}: no music selection written on open, the music track unchanged (${JSON.stringify({ track: r.state.musicTrack, sel: r.state.musicSelection, puts: r.puts.map(p => p.musicSelection) })})`)
    if (PL.SHOTS) { PL.fs.mkdirSync(PL.SHOTS, { recursive: true }); await page.screenshot({ path: PL.path.join(PL.SHOTS, `w25-audio2-vid154-${W}.png`) }) }
  }
}
