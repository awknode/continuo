'use strict'
// Film Suite page-live section W27RowsVid (--only W27RowsVid), lane w27-rows item 1 (P1 VID-154 rest). A check
// in the real window: a fresh Sample film (continuo_project_sample: shoot.json rev 1-3, the pad as
// musicTrack) shown on Video was rev 4 afterwards, with no edit by the artist or Hermes. W25Audio2Vid proved it on a
// three-key state; this step opens the EXACT shoot state the sample route leaves (every key the backend stores) and
// counts the writes: opening Audio and Video writes nothing; the first artist edit (the prompt) is the first and only
// PUT and it changes only that field. Reference: Resolve / Premiere never save a project because a page was opened.
const { FRAME_FAKE, frameData, scriptViews, seedScript } = require('../lib/frame-fake.cjs')

const ROOT = 'D:\\Sample film 9'
const PAD = ROOT + '\\sound\\harbour-pad.mp3'
const FRESH = {"mode": "text_to_video", "aspectRatio": "auto", "durationText": "", "audio": true, "grounding": true, "outputFolder": "", "filename": "", "prompt": "", "seed": "", "version": "", "image": "", "video": "", "parent": null, "mediaAudit": [], "musicSelection": null, "keyframes": [{"id": "8baf59ef2cc020c1a0dea4a6c8c36959", "source": "", "frame": 0, "fit": "original"}], "jobs": [], "pending": [], "outgoing": null, "lastSubmitAt": 0, "sequence": 1, "selectedProviderId": "comfyui-local", "selectedTargetId": "minimax-h3-frames-v1", "heldQueue": [], "queueSchemaVersion": 2, "drafts": {}, "h3Prompt": "", "h3Duration": 5, "h3Seed": "", "h3Aspect": "", "h3Megapixels": ""}

module.exports = PL => async () => {
  const at = 'W27RowsVid'
  const page = PL.page
  const SH = '[data-slot="shoot"] '
  const PROJECT = { project_id: 'prj_' + '27'.repeat(16), name: 'Sample film 9', revision: 2, approved_roots: [ROOT] }
  const fresh = { ...JSON.parse(JSON.stringify(FRESH)), approvedRoots: [ROOT], musicTrack: PAD }
  const SEED = () => {
    const base = window.fakeRest
    const P = window.__w27v = { rev: 3, state: null, puts: [] }
    const beats = Array.from({ length: 47 }, (_, i) => (i + 1) * 0.5), downbeats = Array.from({ length: 12 }, (_, i) => i * 2)
    window.fakeRest = async (url, opts = {}) => {
      const b = opts.body || {}
      ;(P.urls = P.urls || []).push(url + (b.path ? ' ' + String(b.path).slice(-16) : ''))
      if (url === '/music/analyze' && /harbour-pad/.test(String(b.path || ''))) return { proxy_path: 'C:/proxy/harbour-pad.webm', source_sha256: 'f'.repeat(64), decoded_audio: { duration_seconds: 24 }, beats, downbeats,
        sections: [{ time: 0, label: 'A' }, { time: 12, label: 'B' }], accents: [], tempo_global: { bpm: 120, confidence: 0.9, status: 'fixed' }, meter: { value: 4, status: 'fixed' } }
      if (url === '/music/peaks' && /harbour-pad/.test(String(b.path || ''))) return { peaks: Array.from({ length: 1200 }, (_, i) => { const a = 0.3 + 0.3 * Math.abs(Math.sin(i / 17)); return [-a, a] }), buckets_per_sec: 50 }
      if (url === '/projects/state' && opts.method === 'PUT') {
        const st = JSON.parse(JSON.stringify(b.state || {}))
        P.puts.push({ rev: b.expected_revision, state: st })
        if (b.expected_revision !== P.rev) return { error: { code: 'project_conflict', message: 'Project changed since this revision' } }
        P.rev += 1; P.state = st
        return { project_id: b.project_ref && b.project_ref.project_id, revision: P.rev, updated_at: '2026-11-08T08:20:00Z', state: st }
      }
      if (url === '/projects/state' && (!opts.method || opts.method === 'POST')) return { project_id: b.project_ref && b.project_ref.project_id, revision: P.rev, updated_at: '2026-11-08T08:20:00Z', state: JSON.parse(JSON.stringify(P.state || {})) }
      if (url === '/projects/metadata' && opts.method === 'PUT') { (P.meta = P.meta || []).push(b); return { revision: (b.expected_revision || 2) + 1 } }
      return base(url, opts)
    }
  }
  PL.frame = null
  await page.goto('about:blank')
  await page.setViewportSize({ width: 1600, height: 1000 })
  PL.shootLive = true
  PL.savedStorage = { 'filmSuite.page.module': 'timeline', 'filmSuite.page.jobsOpen': false }
  await PL.install('full', { before: [seedScript(frameData({ views: scriptViews(PROJECT.name) })), FRAME_FAKE, `(${SEED})()`] })
  const shoot = { revision: 3, state: fresh }
  await page.evaluate(([p, shoot]) => {
    window.__w27v.state = JSON.parse(JSON.stringify(shoot.state))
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
  await page.click('[data-testid="frame-bar"] [data-testid="frame-page-music"]')
  const opened = await page.waitForFunction(() => (window.__w27v.urls || []).some(u => /^\/music\/(open|analyze) .*harbour-pad/.test(u)), null, { timeout: 15000 }).then(() => true, () => false)
  await page.click('[data-testid="frame-bar"] [data-testid="frame-page-shoot"]')
  await page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
  await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="fsh-target"]'); const o = e && e.options[e.selectedIndex]; return Boolean(o && o.dataset.provider) }, SH, { timeout: 8000 })
  // The artist's first edit: the page saves once; every write before it (or folded into it) is seen in the diff.
  await page.fill(SH + '[data-testid="fsh-prompt-input"]', 'Ferry at dusk')
  await page.waitForFunction(() => window.__w27v.state && window.__w27v.state.h3Prompt === 'Ferry at dusk', null, { timeout: 8000 })
  const r = await page.evaluate(() => ({ puts: window.__w27v.puts, rev: window.__w27v.rev, meta: (window.__w27v.meta || []).length }))
  const diff = put => Object.keys({ ...fresh, ...put.state }).filter(k => JSON.stringify(fresh[k] ?? null) !== JSON.stringify(put.state[k] ?? null))
  const firstDiff = r.puts.length ? diff(r.puts[0]) : null
  const last = r.puts.length ? r.puts[r.puts.length - 1].state : {}
  PL.step(opened && r.puts.length === 1 && r.rev === 4 && r.meta === 0 && JSON.stringify(firstDiff) === JSON.stringify(['h3Prompt']),
    `${at}: opening Audio and Video on a fresh Sample film writes nothing; the artist's first edit is the one PUT and changes only h3Prompt (puts ${r.puts.length}, revision ${r.rev}, metadata writes ${r.meta}, changed ${JSON.stringify(r.puts.map(diff))})`)
  PL.step(last.musicTrack === PAD && last.musicSelection === null,
    `${at}: the music track and selection stay as stored (${JSON.stringify({ track: last.musicTrack, sel: last.musicSelection })})`)
  if (PL.SHOTS) { PL.fs.mkdirSync(PL.SHOTS, { recursive: true }); await page.screenshot({ path: PL.path.join(PL.SHOTS, 'w27-rows-vid154-1600.png') }) }
}
