'use strict'
// Film Suite page-live section P13Project (run alone with --only P13Project), lane p13-prj item 2 (PRJ-001, VID-061,
// VID-057; project charter decisions 1, 2, 4). Reference: Resolve Project Settings > Working Folders and Deliver's
// Location defaulting to the project's render folder. The project's ONE output folder (POST /projects/state answers
// output_folder + project_folder, as routes/projects/settings_1.py _projects_state_with_output does) is what Deliver's
// Location shows when nothing is typed, and what Video shows instead of a folder field of its own. A change made in
// Project settings or by Hermes (shoot.changed) shows without a reload (item 2b; 2a = the Video step at the end). No fixed waits: each step waits for its DOM.
const path = require('path')
module.exports = PL => async () => {
  const at = 'P13Project'
  const fs = PL.fs, page = PL.page
  const TL = '[data-slot="timeline"] ', D = TL + '[data-testid="tl-deliver"] '
  const SAMPLE_CUT = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'timeline', 'sample-cut.json'), 'utf8'))
  const ROOT = 'C:\\Users\\artist\\Videos\\Continuo\\Night Drive'
  const PROJECT = { project_id: 'prj_' + '13'.repeat(16), name: 'Night Drive', revision: 1, approved_roots: ['D:/footage'], shoot: { revision: 1, state: { approvedRoots: ['D:/footage'], outputFolder: 'D:/footage/old-takes' } } }
  const FAKE = () => {
    const base = window.fakeRest
    window.__p13 = { out: 'C:\\Users\\artist\\Videos\\Continuo\\Night Drive\\output', reads: 0 }
    window.fakeRest = async (url, opts = {}) => {
      const T = window.__tl, P = window.__p13
      if (url === '/projects/state' && (!opts.method || opts.method === 'POST')) {
        P.reads += 1
        return { project_id: 'prj_' + '13'.repeat(16), revision: P.rev || 1, updated_at: '2026-11-01T10:00:00Z', state: { approvedRoots: ['D:/footage'], outputFolder: 'D:/footage/old-takes' },
          output_folder: P.out, output_folder_default: /Night Drive\\output$/.test(P.out), project_folder: 'C:\\Users\\artist\\Videos\\Continuo\\Night Drive', approved_roots: ['D:/footage'] }
      }
      if (url === '/projects/state' && opts.method === 'PUT') { P.rev = (P.rev || 1) + 1; return { project_id: 'prj_' + '13'.repeat(16), revision: P.rev, updated_at: '2026-11-01T10:00:00Z', state: (opts.body || {}).state } }
      if (T && url === '/projects/timeline/read') return { exists: true, revision: 1, updated_at: '2026-10-23T12:00:00Z', label: '', by: 'artist', state: T.state, sources: [] }
      if (T && url === '/projects/timeline/export/check') return { schema: 'studio.timeline-export-check/1', ok: true, blocking: 0, warnings: 0, rate: { num: 24, den: 1 }, items: [], package_name: 'Night-Drive_deliver_free_0001_20261101-100000', package_stamp: '20261101-100000' }
      if (T && url === '/projects/timeline/export/queue') return { schema: 'studio.timeline-export-queue/1', action: 'list', jobs: [], running: null, waiting: 0 }
      if (T && url === '/media/feed/poster') return { error: { code: 'no', message: 'no poster' } }
      return base(url, opts)
    }
  }
  const deliver = () => page.evaluate(s => {
    const f = document.querySelector(s + '[data-testid="tl-deliver-folder"]'), i = document.querySelector(s + '[data-testid="tl-deliver-into"]')
    return f ? { text: f.textContent, path: f.dataset.path, dflt: f.dataset.default, title: f.title, into: i ? i.title : null } : null
  }, D)
  for (const vp of [{ width: 1600, height: 1000 }, { width: 840, height: 1000 }, { width: 496, height: 790 }]) {
    const W = vp.width
    PL.frame = W === 496 ? { w: 496, h: vp.height } : null
    await page.setViewportSize(W === 496 ? { width: 496 + 960, height: vp.height } : vp)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false
    await PL.install('full', { before: [FAKE] })
    await page.evaluate(state => { window.__tl = { state } }, JSON.parse(JSON.stringify(SAMPLE_CUT.state)))
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 1313 }) }, PROJECT)
    await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"]', { timeout: 8000 })
    await page.click(TL + '[data-testid="tl-lanes"]', { position: { x: 30, y: 10 } })
    await page.keyboard.press('Control+m')
    await page.waitForSelector(D + '[data-testid="tl-deliver-folder"]', { timeout: 6000 }).catch(() => {})
    // Design change w39-face 1 (not a weakened check): expose the list for path measurement.
    if (W === 1600) await page.click(D + '[data-testid="tl-deliver-writes-sec"] button[aria-expanded="false"]')
    // 2b: Location (nothing typed) = the project's output folder, shown relative to the project, full path as tooltip.
    await page.waitForFunction(([s, w]) => { const f = document.querySelector(s + '[data-testid="tl-deliver-folder"]'), i = document.querySelector(s + '[data-testid="tl-deliver-into"]'); return f && f.dataset.path && (w !== 1600 || (i && i.title)) }, [D, W], { timeout: 6000 }).catch(() => {})
    const d0 = await deliver()
    await PL.shot(`p13-deliver-location-${W}`)
    PL.step(d0 && d0.text === '\u2039Night Drive\u203a\\output' && d0.path === ROOT + '\\output' && d0.dflt === 'true' && d0.title.startsWith(ROOT + '\\output') && (W !== 1600 || /^\u2039Night Drive\u203a\\output\//.test(d0.into || '')),
      `${at} ${W}: Deliver's Location defaults to the project's output folder and shows it (relative, full path as tooltip); Writes renders into it ${JSON.stringify(d0)}`)
    // The artist changes the folder in Project settings (or Hermes reads the new one): Deliver follows without a reload.
    await page.evaluate(id => { window.__p13.out = 'E:\\Renders\\Night Drive'; window.__emit('shoot.changed', { project_id: id, by: 'artist', v: 1, at: Date.now() }) }, PROJECT.project_id)
    await page.waitForFunction(s => { const f = document.querySelector(s + '[data-testid="tl-deliver-folder"]'); return f && f.dataset.path === 'E:\\Renders\\Night Drive' }, D, { timeout: 6000 }).catch(() => {})
    const d1 = await deliver()
    PL.step(d1 && d1.text === 'E:\\Renders\\Night Drive' && d1.path === 'E:\\Renders\\Night Drive' && d1.dflt === 'true',
      `${at} ${W}: a new project output folder (Project settings) shows in Deliver's Location at once (full path: outside the project) ${JSON.stringify(d1)}`)
  }
  {
    const W = 1600
    PL.frame = null
    await page.setViewportSize({ width: 1600, height: 1000 })
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = true
    await PL.install('full', { before: [FAKE] })
    await page.waitForSelector('[data-testid="project-start"]', { timeout: 8000 }).catch(() => {})
    // The project is opened through the real project path (lib/shoot-project.cjs), so Video runs in project context.
    await require('../lib/shoot-project.cjs')(page, '[data-slot="shoot"] ', { project: PROJECT, shoot: PROJECT.shoot, directory: ROOT })
    // 2a: Video (the classic pane, which still carried Output folder + Browse + File name) has no folder field of its
    // own in a project: it shows the project's folder, read-only, and a stale saved Video folder is never shown.
    await page.evaluate(() => { window.__p13.out = 'C:\\Users\\artist\\Videos\\Continuo\\Night Drive\\output' })
    // The side pane reads the page's work state once when it mounts: mount it after the page's first state save landed.
    await page.waitForFunction(() => (window.__p13.rev || 1) >= 2, null, { timeout: 8000 }).catch(() => {})
    await page.evaluate(() => window.__setWithPane(true))
    await page.waitForSelector('#side [data-testid="shoot-elsewhere"]', { timeout: 6000 }).catch(() => {})
    // The page owns Video; the side pane (classic Video) takes it over the way its own "Use Video here" does.
    // "Use Video here" is enabled once the page's Video has no work in flight (its first state save has landed).
    await page.waitForFunction(() => { const b = document.querySelector('#side [data-testid="shoot-elsewhere"] button'); return b && !b.disabled }, null, { timeout: 8000 }).catch(() => {})
    await page.click('#side [data-testid="shoot-elsewhere"] button', { timeout: 3000 }).catch(() => null)
    await page.waitForFunction(() => !document.querySelector('#side [data-testid="shoot-elsewhere"]'), null, { timeout: 6000 }).catch(() => {})
    await page.waitForSelector('#side [data-testid="film-suite-project-output"], #side #film-suite-folder', { timeout: 8000 }).catch(() => {})
    const v0 = await page.evaluate(() => {
      const o = document.querySelector('#side [data-testid="film-suite-project-output"]')
      return { field: document.querySelectorAll('#side #film-suite-folder, #side #film-suite-filename, #side input[aria-label="Output folder"], #side input[aria-label="File name"]').length, browse: [...document.querySelectorAll('#side button')].filter(b => /^Folder$/.test(b.textContent.trim())).length,
        text: o ? o.textContent : null, path: o ? o.dataset.path : null, stale: /old-takes|Saved to Downloads/.test((document.querySelector('#side') || {}).innerText || ''), side: ((document.querySelector('#side') || {}).innerText || '').slice(0, 300), dis: (document.querySelector('#side [data-testid="shoot-elsewhere"] button') || {}).disabled, owner: String(window.__shootOwner.get()), banner: [...document.querySelectorAll('#page [role="alert"], #page .fsh-banner')].map(e => e.textContent).join(' | ').slice(0, 300), puts: window.__p13.rev || 1 }
    })
    await PL.shot('p13-video-classic-output-1600')
    PL.step(v0.field === 0 && v0.browse === 0 && v0.text === '\u2039Night Drive\u203a\\output' && v0.path === ROOT + '\\output' && !v0.stale,
      `${at} 1600: Video has no output-folder field, Browse or file name of its own in a project; it shows the project's output folder ${JSON.stringify(v0)}`)
    await page.evaluate(() => window.__setWithPane(false))
  }
  PL.frame = null
  await page.setViewportSize({ width: 1600, height: 1000 })
}