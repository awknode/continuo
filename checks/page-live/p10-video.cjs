'use strict'
// Lane p10-vid (charter Video decisions 12, 13; rows VID-063, VID-025), run with --only P10Video.
//  3. VID-063: a typed prompt is kept in the project's shot state and is there after a reload. In a project (the
//     real project path: /projects/open, the page's own PUT /projects/state with CAS), type a prompt on the local
//     default (MiniMax H3 Frames), wait for the saved revision that holds it (h3Prompt, a RELOAD_KEYS field), then
//     reload the page (a fresh page booted from the stored state only): the prompt field shows it byte for byte.
//  4. VID-025: Use in Shoot to MiniMax H3 keeps keyframe 1. A picture handed over from Media/Image (Use as opening
//     frame, the page's twin of continuo_use_in_shoot) on every local Mode of the model (Keyframes, Text, References),
//     then the target switched to MiniMax H3 Frames: keyframe 1 (frame 0) holds that picture with its thumbnail.
//     4b: the same for a picture file of the project's folder (Media › Your folders › Use in Video on References).
// No waits for time: every step waits for its result.
const { FRAME_FAKE, frameData, scriptViews, seedScript } = require('../lib/frame-fake.cjs')

module.exports = PL => async () => {
  const at = 'P10Video'
  const page = PL.page
  const SH = '[data-slot="shoot"] '
  const ROOT = 'D:/demo-project'
  const PROJECT = { project_id: 'prj_' + '10'.repeat(16), name: 'Harbour Demo', revision: 3, approved_roots: [ROOT], shoot: { revision: 1, state: { approvedRoots: [ROOT] } } }
  const BAR = '[data-testid="frame-bar"]'
  const PROMPT = SH + '[data-testid="fsh-prompt-input"]'
  // The shot state exactly like routes/projects/state_1.py (CAS on expected_revision); it lives in node between page
  // loads (the backend outlives a reload), handed to each fresh page.
  const store = { rev: 1, state: { approvedRoots: [ROOT] } }
  const SEED = () => {
    window.__fake.mediaFiles = { 'D:/demo-project': [{ path: 'D:/demo-project/pictures/harbour.png', name: 'harbour.png', kind: 'image', bytes: 210000, modified: Date.now() / 1000 - 60 }] }
    const base = window.fakeRest
    const P = window.__p10 = { rev: 1, state: null, puts: [] }
    window.fakeRest = async (url, opts = {}) => {
      const b = opts.body || {}
      if (url === '/media/thumb' && String(b.path || '').startsWith('D:/demo-project/')) {
        const c = document.createElement('canvas'); c.width = 64; c.height = 40; const g = c.getContext('2d'); g.fillStyle = '#3a7'; g.fillRect(0, 0, 64, 40)
        return { data_url: c.toDataURL('image/jpeg'), width: 64, height: 40 }
      }
      if (url === '/projects/state' && opts.method === 'PUT') {
        const st = JSON.parse(JSON.stringify(b.state || {}))
        P.puts.push({ rev: b.expected_revision, stored: P.rev, h3Prompt: st.h3Prompt })
        if (b.expected_revision !== P.rev) return { error: { code: 'project_conflict', message: 'Project changed since this revision' } }
        P.rev += 1; P.state = st
        return { project_id: b.project_ref && b.project_ref.project_id, revision: P.rev, updated_at: '2026-10-30T10:00:00Z', state: st }
      }
      if (url === '/projects/state' && (!opts.method || opts.method === 'POST')) return { project_id: b.project_ref && b.project_ref.project_id, revision: P.rev, updated_at: '2026-10-30T10:00:00Z', state: JSON.parse(JSON.stringify(P.state || {})) }
      if (url === '/projects/metadata' && opts.method === 'PUT') return { revision: (b.expected_revision || 3) + 1 }
      return base(url, opts)
    }
  }
  const shot = async name => { if (PL.SHOTS) { PL.fs.mkdirSync(PL.SHOTS, { recursive: true }); await page.screenshot({ path: PL.path.join(PL.SHOTS, name + '.png') }) } }
  // A page load: a blank page, the bundle installed fresh, the project opened from the stored shot state.
  const boot = async () => {
    PL.frame = null
    await page.setViewportSize({ width: 1600, height: 1000 })
    await page.goto('about:blank')
    PL.shootLive = true
    PL.savedStorage = { 'filmSuite.page.module': 'image', 'filmSuite.page.jobsOpen': false, 'filmSuite.shoot.dockTab': 'shot' }
    await PL.install('full', { before: [seedScript(frameData({ views: scriptViews(PROJECT.name) })), FRAME_FAKE, `(${SEED})()`] })
    const shoot = { revision: store.rev, state: JSON.parse(JSON.stringify(store.state)) }
    await page.evaluate(([p, shoot]) => {
      window.__p10.rev = shoot.revision; window.__p10.state = JSON.parse(JSON.stringify(shoot.state))
      const session = new Map()
      Object.defineProperty(window, 'sessionStorage', { configurable: true, value: { getItem: k => session.has(k) ? session.get(k) : null, setItem: (k, v) => session.set(k, String(v)), removeItem: k => session.delete(k) } })
      const before = window.fakeRest
      window.fakeRest = (url, opts) => url === '/projects/open' ? Promise.resolve({ project: { ...p, shoot }, shoot }) : before(url, opts)
      window.__pickList = ['D:/demo-project']; window.hermesDesktop.selectPaths = async () => ['D:/demo-project']
      window.__changeShootContext('open-project')
    }, [PROJECT, shoot])
    const chooser = page.locator('[data-testid="project-start"] button', { hasText: /^Open folder…$/ })
    await chooser.waitFor({ timeout: 8000 })
    await chooser.click()
    await page.waitForSelector(BAR, { timeout: 8000 })
    await page.click(`${BAR} [data-testid="frame-page-shoot"]`)
    await page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
    await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="fsh-target"]'); const o = e && e.options[e.selectedIndex]; return Boolean(o && o.dataset.provider) }, SH, { timeout: 8000 })
  }
  const keep = () => page.evaluate(() => ({ rev: window.__p10.rev, state: JSON.parse(JSON.stringify(window.__p10.state || {})), puts: window.__p10.puts.length }))
  const guarded = async (name, fn) => { try { await fn() } catch (error) { PL.step(false, `${at} ${name}: the item stopped: ${String(error && error.message || error).split(String.fromCharCode(10))[0]}`); await page.setViewportSize({ width: 1600, height: 1000 }) } }

  // ---- Item 3 (VID-063): the typed prompt survives a reload.
  await guarded('3', async () => {
    await boot()
    const target = await page.evaluate(s => (document.querySelector(s + '[data-testid="fsh-target"]') || {}).value || '', SH)
    const TEXT = '[Shot 3] The ferry slides past the harbour light; gulls  lift — "slowly".'
    await page.fill(PROMPT, TEXT)
    await page.waitForFunction(t => window.__p10.state && window.__p10.state.h3Prompt === t && window.__p10.puts.some(p => p.h3Prompt === t), TEXT, { timeout: 6000 })
    const saved = await keep()
    PL.step(target === 'minimax-h3-frames-v1' && saved.state.h3Prompt === TEXT && saved.rev > 1, `${at} 3: the typed prompt is in the saved revision of the shot state (h3Prompt, revision ${saved.rev}) ${JSON.stringify({ target, rev: saved.rev, h3Prompt: saved.state.h3Prompt })}`)
    store.rev = saved.rev; store.state = saved.state
    await boot() // the reload: a fresh page from the stored state only
    await page.waitForFunction(([s, t]) => { const e = document.querySelector(s + '[data-testid="fsh-prompt-input"]'); return Boolean(e && e.value === t) }, [SH, TEXT], { timeout: 6000 })
    const back = await page.evaluate(s => document.querySelector(s + '[data-testid="fsh-prompt-input"]').value, SH)
    const after = await keep()
    await shot('p10-video-3-prompt-after-reload')
    PL.step(back === TEXT && after.state.h3Prompt === TEXT, `${at} 3: after the reload the prompt field shows the saved prompt byte for byte, and the stored state still holds it ${JSON.stringify({ back, stored: after.state.h3Prompt })}`)
  })

  // ---- Item 4 (VID-025): the handed-over picture sits in keyframe 1 after switching to MiniMax H3 Frames.
  const MD = '[data-testid="film-suite-media"] '
  const pick = require('./video-pick.cjs')(() => PL.page, SH)
  const kf1 = () => page.evaluate(s => { const ks = [...document.querySelectorAll(s + '[data-testid="fsh-kf-marker"]')]; const k = ks.find(x => x.dataset.frame === '0'); const i = k && k.querySelector('img')
    return { n: ks.length, source: k ? k.dataset.source || '' : null, frame: k ? k.dataset.frame : null, thumb: Boolean(i && i.naturalWidth > 0), label: k ? k.getAttribute('aria-label') || '' : '' } }, SH)
  const handOver = async id => {
    const n = await page.evaluate(() => (window.__fake.frameCalls || []).length)
    await page.click('[data-testid="film-suite-media-tab"]', { timeout: 4000 })
    await page.click(MD + `[data-testid="media-tile"][data-id="${id}"]`, { timeout: 5000 })
    await page.waitForFunction(s => { const b = document.querySelector(s + '[data-testid="media-opening-frame"]'); return b && !b.disabled }, MD, { timeout: 5000 })
    await page.click(MD + '[data-testid="media-opening-frame"]', { timeout: 4000 })
    await page.waitForFunction(n => (window.__fake.frameCalls || []).length > n, n, { timeout: 5000 })
    await page.waitForFunction(() => document.querySelector('[data-testid="film-suite-page"]').dataset.module === 'shoot', null, { timeout: 5000 })
    const c = await page.evaluate(() => { const c = window.__fake.frameCalls; return c[c.length - 1] })
    return (id.slice(7) + id.slice(7)).slice(0, 64) + '.png' + (c && c.image_producer_job_id === id ? '' : ' (no stage call)')
  }
  await guarded('4', async () => {
    await page.setViewportSize({ width: 1600, height: 1000 })
    await page.goto('about:blank')
    PL.frame = null
    PL.savedStorage = { 'filmSuite.page.module': 'shoot', 'filmSuite.page.jobsOpen': false, 'filmSuite.shoot.dockTab': 'shot' }
    PL.shootLive = true
    await PL.install('full')
    await PL.decideNoProject()
    await page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
    await page.evaluate(() => { window.__fake.frameCalls = window.__fake.frameCalls || [] })
    const modes = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-mode-switch"] button')].map(b => [b.dataset.mode, b.dataset.targets]), SH)
    const FR = 'minimax-h3-frames-v1'
    const cases = [['Keyframes', FR, 'imgjob_' + 'b'.repeat(32)], ['Text', 'minimax-h3-t2v', 'imgjob_' + 'c'.repeat(32)], ['References', 'minimax-h3-references-v1', 'imgjob_' + '9'.repeat(32)]]
    for (const [mode, from, id] of cases) {
      const on = await pick.pickTarget(from)
      const before = await pick.current()
      const want = await handOver(id)
      if (await pick.current() !== FR) await pick.pickTarget(FR)
      await page.waitForFunction(([s, w]) => { const k = [...document.querySelectorAll(s + '[data-testid="fsh-kf-marker"]')].find(x => x.dataset.frame === '0'); const i = k && k.querySelector('img'); return Boolean(k && (k.dataset.source || '').endsWith(w) && i && i.naturalWidth > 0) }, [SH, want], { timeout: 4000 }).catch(() => {})
      const k = await kf1(), now = await pick.current()
      await shot(`p10-video-4-${mode.toLowerCase()}-to-h3`)
      PL.step(on === from && before === from && now === FR && k.source !== null && k.source.endsWith(want) && k.frame === '0' && k.thumb && /^Keyframe 1\b/.test(k.label), `${at} 4 ${mode}: Use as opening frame on ${from}, then MiniMax H3 Frames: keyframe 1 (frame 0) holds the picture with its thumbnail ${JSON.stringify({ on, before, now, want, k, modes })}`)
    }
  })

  // ---- Item 4b (VID-025): a folder picture handed over on References is keyframe 1 on MiniMax H3 Frames.
  await guarded('4b', async () => {
    store.rev = 1; store.state = { approvedRoots: [ROOT] }
    await boot()
    await pick.pickTarget('minimax-h3-references-v1')
    const on = await pick.current()
    await page.click('[data-testid="film-suite-media-tab"]', { timeout: 4000 })
    if (await page.$(MD + '[data-testid="media-bin-files"]')) await page.click(MD + '[data-testid="media-bin-files"]', { timeout: 4000 })
    const FILE = 'D:/demo-project/pictures/harbour.png'
    await page.click(MD + `[data-testid="media-file-tile"][data-id="${FILE}"]`, { timeout: 6000 })
    await page.waitForSelector(MD + '[data-testid="media-file-opening-frame"]', { timeout: 4000 })
    const label = await page.evaluate(m => document.querySelector(m + '[data-testid="media-file-opening-frame"]').textContent, MD)
    await page.click(MD + '[data-testid="media-file-opening-frame"]', { timeout: 4000 })
    await page.waitForFunction(() => document.querySelector('[data-testid="film-suite-page"]').dataset.module === 'shoot', null, { timeout: 5000 })
    await pick.pickTarget('minimax-h3-frames-v1')
    await page.waitForFunction(([s, w]) => { const k = [...document.querySelectorAll(s + '[data-testid="fsh-kf-marker"]')].find(x => x.dataset.frame === '0'); return Boolean(k && k.dataset.source === w) }, [SH, FILE], { timeout: 4000 }).catch(() => {})
    const k = await kf1(), now = await pick.current()
    await shot('p10-video-4b-folder-references-to-h3')
    PL.step(on === 'minimax-h3-references-v1' && label === 'Use in Video' && now === 'minimax-h3-frames-v1' && k.source === FILE && k.frame === '0' && /^Keyframe 1\b/.test(k.label), `${at} 4b: a folder picture, Use in Video on References, then MiniMax H3 Frames: keyframe 1 (frame 0) holds it ${JSON.stringify({ on, label, now, k })}`)
  })
}
