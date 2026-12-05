'use strict'
// Film Suite page-live section PrjRef (lane p5b-prj, run alone with --only PrjRef). Charter Project decision 4:
// the backend reads approved folders from the project the request names (project_ref) and, without one, from
// the Loose-work list only. So every page request that sends approved_roots names its project while one is
// open, and sends no project_ref in Loose work. Measured on the request bodies the fake records, for Media list,
// a thumbnail, Audio open + Analyse, Image import and a Video submit. Conditions only, never fixed waits.
module.exports = PL => async () => {
  const page = PL.page
  const MD = '[data-testid="film-suite-media"] '
  const SH = '[data-slot="shoot"] '
  const PROJECT = { project_id: 'prj_' + '5'.repeat(32), name: 'Pier', revision: 1, approved_roots: ['D:/prj'], shoot: { revision: 1, state: {} } }
  // /music/open and /music/analyse/start are answered by the harness's music fake: /music/open reads /music/analyze with
  // the same body (recorded here), analyse/start bodies are in __fake.analyseStarts.
  const URLS = ['/media/list', '/media/thumb', '/music/analyze', '/projects/image-producer/import', '/submit']
  await page.setViewportSize({ width: 1600, height: 1000 })
  await page.evaluate(() => { if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false } })
  PL.shootLive = true
  // Start screen: one Recent project whose manifest approves D:/prj (the /projects/open-recent answer), faked before boot.
  const RECENT = () => {
    const PRJ = { project_id: 'prj_' + '5'.repeat(32), name: 'Pier', revision: 1, approved_roots: ['D:/prj'] }
    const prev = window.fakeRest
    window.fakeRest = async (url, opts = {}) => url === '/projects/recent' ? { projects: [{ project_id: PRJ.project_id, name: PRJ.name, available: true }] }
      : url === '/projects/open-recent' ? { project: { ...PRJ }, shoot: { revision: 1, state: { approvedRoots: ['D:/prj'], outputFolder: 'D:/prj/takes' } } }
      : url === '/projects/state' && opts.method === 'PUT' ? { shoot: { revision: ((opts.body || {}).expected_revision || 1) + 1, state: (opts.body || {}).state } }
      : prev(url, opts)
  }
  await PL.install('full', { before: RECENT, session: null }) // a browser-shaped session store, as Chooser seeds it
  await page.evaluate(urls => {
    const now = Date.now() / 1000
    const files = root => [
      { path: root + '/still.png', name: 'still.png', kind: 'image', bytes: 2e4, modified: now - 30, width: 64, height: 64 },
      { path: root + '/long-song-' + root.slice(3) + '.wav', name: 'long-song-' + root.slice(3) + '.wav', kind: 'audio', bytes: 5760044, modified: now - 60, duration: 30, sample_rate: 48000, channels: 2 }]
    window.__fake.mediaFiles = { 'D:/loose': files('D:/loose'), 'D:/prj': files('D:/prj') }
    window.__fake.unanalysed = true
    window.__fake.mediaGen = 'new' // /media/thumb answers a picture (otherwise the page marks the route absent)
    window.__bodies = []
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const u = url.split('?')[0]
      if (urls.includes(u)) window.__bodies.push({ url: u, body: JSON.parse(JSON.stringify(opts.body || {})) })
      // POST /projects/image-producer/import: the route's answer for a published picture (routes/image/import_1.py).
      if (u === '/projects/image-producer/import') return { state: 'published', image_producer_job_id: 'imgjob_' + 'e'.repeat(32), width: 64, height: 64, imported: { file_name: 'still.png' } }
      return base(url, opts)
    }
    window.__pickNext = null
    window.hermesDesktop.selectPaths = async () => (window.__pickNext ? [window.__pickNext] : [])
  }, URLS)
  const bodies = url => page.evaluate(u => u === '/music/analyse/start' ? (window.__fake.analyseStarts || []).slice(window.__startsSeen || 0) : window.__bodies.filter(b => b.url === u).map(b => b.body), url)
  const waitBody = url => page.waitForFunction(u => u === '/music/analyse/start' ? (window.__fake.analyseStarts || []).length > (window.__startsSeen || 0) : window.__bodies.some(b => b.url === u), url, { timeout: 10000 }).catch(() => {})
  // The music fake answers one content sha for every song: forget the earlier analysis so the next song offers Analyse.
  const clear = () => page.evaluate(() => { window.__bodies = []; window.__startsSeen = (window.__fake.analyseStarts || []).length; window.__fake.analysedSha = {} })
  // A body carries exactly the context's reference: the project's id with a project, no project_ref in Loose work.
  const named = (list, ref) => list.length > 0 && list.every(b => Array.isArray(b.approved_roots) && (ref ? b.project_ref && b.project_ref.project_id === ref : !('project_ref' in b)))
  const short = list => JSON.stringify(list.map(b => ({ roots: b.approved_roots, ref: b.project_ref || null })))

  const run = async (label, folder, ref) => {
    // Maintainer review (after p5d-med item 2): the Media column on Image now lists the folder files, so it may ask a folder
    // picture's thumbnail right after the project opens, before this run starts; the page caches it and Media asks no
    // second time. Those earlier requests of THIS folder count too (each must name the context like the later ones).
    const early = (await bodies('/media/thumb')).filter(b => (b.approved_roots || []).includes(folder))
    await clear()
    // Media: Your folders lists the approved folder; its picture asks for a thumbnail.
    await page.click('[data-testid="film-suite-media-tab"]')
    await page.waitForSelector(MD + '[data-testid="media-add-folder"]', { timeout: 8000 })
    // Loose work: the artist adds the folder by hand; in the project it is already in the manifest.
    if (!ref) { await page.evaluate(f => { window.__pickNext = f }, folder); await page.click(MD + '[data-testid="media-add-folder"]') }
    await page.waitForSelector(MD + '[data-testid="media-show-files"], ' + MD + '[data-testid="media-files-reread"]', { timeout: 8000 }).catch(() => {})
    await page.click(MD + '[data-testid="media-show-files"], ' + MD + '[data-testid="media-files-reread"]').catch(() => {})
    await page.waitForFunction(f => window.__bodies.some(b => b.url === '/media/list' && (b.body.approved_roots || []).includes(f)), folder, { timeout: 10000 }).catch(() => {})
    if (await page.locator(MD + '[data-testid="media-source-files"][aria-pressed="true"]').count() === 0) await page.click(MD + '[data-testid="media-source-files"]').catch(() => {})
    await waitBody('/media/thumb')
    const list = await bodies('/media/list'), thumb = [...early, ...(await bodies('/media/thumb'))]
    PL.step(named(list, ref) && list.some(b => b.approved_roots.includes(folder)), `${label}: Media list names ${ref ? 'the project' : 'no project'} ${short(list)}`)
    PL.step(named(thumb, ref), `${label}: a thumbnail names ${ref ? 'the project' : 'no project'} ${short(thumb)}`)
    // Audio: open a song of the folder, then Analyse.
    await page.click('[data-seg="music"]')
    await page.evaluate(p => { window.hermesDesktop.selectPaths = async () => [p] }, folder + '/long-song-' + folder.slice(3) + '.wav')
    await require('./audio-edit-open-song.cjs')(page, SH)
    await waitBody('/music/analyze')
    await page.waitForSelector(SH + '[data-testid="mpro-analyse"]:not([disabled])', { timeout: 10000 }).catch(() => {})
    await page.click(SH + '[data-testid="mpro-analyse"]').catch(() => {})
    await waitBody('/music/analyse/start')
    const open = await bodies('/music/analyze'), start = await bodies('/music/analyse/start')
    PL.step(named(open, ref) && named(start, ref), `${label}: Audio open and Analyse name ${ref ? 'the project' : 'no project'} ${short([...open, ...start])}`)
    await page.evaluate(() => { window.hermesDesktop.selectPaths = async () => (window.__pickNext ? [window.__pickNext] : []) })
    // Image: Import… of a picture of the folder.
    await page.click('[data-seg="image"]')
    await page.waitForSelector('[data-testid="media-col-filter"]', { timeout: 8000 }).catch(() => {})
    await page.click('[data-testid="media-col-filter"]').catch(() => {}) // w36-media GEM-217: Import… is in the Filter menu
    await page.waitForSelector('[data-testid="media-col-import"]', { timeout: 3000 }).catch(() => {})
    await page.evaluate(p => { window.__pickNext = p }, folder + '/still.png')
    await page.click('[data-testid="media-col-import"]').catch(() => {})
    await waitBody('/projects/image-producer/import')
    const imp = await bodies('/projects/image-producer/import')
    PL.step(named(imp, ref), `${label}: Image import names ${ref ? 'the project' : 'no project'} ${short(imp)}`)
    // Video: one local take (after any earlier one finished).
    await page.waitForFunction(() => Object.values(window.__fake.shootJobs || {}).every(j => j.state !== 'running'), null, { timeout: 25000 }).catch(() => {})
    await page.click('[data-seg="shoot"]').catch(() => {})
    await page.fill(SH + '[data-testid="fsh-prompt-input"]', '[Shot 1] The pier at dusk.', { timeout: 5000 }).catch(() => {})
    await page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, SH, { timeout: 8000 }).catch(() => {}) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
    await page.click(SH + '[data-testid="fsh-generate"]').catch(() => {})
    await waitBody('/submit')
    const sub = await bodies('/submit')
    PL.step(named(sub, ref), `${label}: Video submit names ${ref ? 'the project' : 'no project'} ${short(sub)}`)
  }

  await PL.decideNoProject()
  await run('Loose work', 'D:/loose', null)
  // The Loose-work take must finish first: running work holds the context (contextSwitchBlocked).
  await page.waitForFunction(() => Object.values(window.__fake.shootJobs || {}).every(j => j.state !== 'running'), null, { timeout: 25000 }).catch(() => {})
  await page.click('[data-testid="film-suite-project"]')
  await page.click('[data-testid="project-menu-all"]') // p5d-frm: the name opens the project menu; All projects = Start
  await page.click('[data-testid="project-start"] button[data-testid="project-recent"]:has-text("Pier")', { timeout: 8000 })
  await page.waitForFunction(id => { const c = window.__shootContext.get(); return c && c.project && c.project.project_id === id }, PROJECT.project_id, { timeout: 8000 })
    .catch(async e => { console.log('PrjRef: no project context', JSON.stringify(await page.evaluate(() => ({ ctx: window.__shootContext.get(), text: document.body.innerText.slice(0, 500), jobs: window.__fake.shootJobs })))); throw e })
  await page.waitForFunction(() => JSON.stringify(((window.__storage.console || {}).approvedRoots || [])) === '["D:/prj"]', null, { timeout: 8000 }).catch(() => {})
  await run('Project', 'D:/prj', PROJECT.project_id)
}
