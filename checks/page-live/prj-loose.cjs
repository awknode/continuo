'use strict'
// Film Suite page-live section PrjLoose (lane p5-prj, run alone with --only PrjLoose).
// Without a project, a folder the artist adds with the native picker is written to the backend's
// Loose-work list (PUT /projects/loose/folders, the page-only writer) and only then shown; a refusal
// by the backend leaves the folders unchanged. Conditions only, never fixed waits.
module.exports = PL => async () => {
  const MD = '[data-testid="film-suite-media"] '
  await PL.page.setViewportSize({ width: 1600, height: 1000 })
  await PL.page.evaluate(() => {
    if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot' }
  })
  PL.shootLive = true
  await PL.install('full')
  await PL.page.evaluate(() => {
    window.__fake.mediaFiles = { 'D:/loose': [] }
    window.__pickNext = null
    window.hermesDesktop.selectPaths = async () => window.__pickNext ? [window.__pickNext] : []
  })
  await PL.decideNoProject()
  await PL.page.click('[data-testid="film-suite-media-tab"]')
  await PL.page.waitForSelector(MD + '[data-testid="media-add-folder"]', { timeout: 8000 })
  const puts = () => PL.page.evaluate(() => window.__fake.calls.filter(u => u === '/projects/loose/folders').length)
  const roots = () => PL.page.evaluate(() => ((window.__storage.console || {}).approvedRoots || []))

  // a) the artist adds a folder: one PUT with exactly that list, then the folder is approved.
  await PL.page.evaluate(() => { window.__pickNext = 'D:/loose' })
  await PL.page.click(MD + '[data-testid="media-add-folder"]')
  await PL.page.waitForFunction(() => ((window.__storage.console || {}).approvedRoots || []).includes('D:/loose'), null, { timeout: 6000 })
  const loose = await PL.page.evaluate(() => window.__fake.loose || null)
  PL.step(await puts() === 1 && loose && loose.revision === 1 && JSON.stringify(loose.roots) === '["D:/loose"]',
    `no project: Add folder writes the backend's Loose-work list once ${JSON.stringify(loose)}`)

  // b) the backend refuses (e.g. not a folder): nothing changes in the page.
  await PL.page.evaluate(() => {
    const prev = window.fakeRest
    window.fakeRest = async (url, opts = {}) => url === '/projects/loose/folders'
      ? (window.__fake.calls.push(url), { error: { code: 'invalid_project', message: 'Project request is invalid' } })
      : prev(url, opts)
    window.__pickNext = 'D:/second'
  })
  await PL.page.click(MD + '[data-testid="media-add-folder"]')
  await PL.page.waitForFunction(() => window.__fake.calls.filter(u => u === '/projects/loose/folders').length === 2, null, { timeout: 6000 })
  const after = await roots()
  PL.step(JSON.stringify(after) === '["D:/loose"]', `a refused write leaves the approved folders as they were ${JSON.stringify(after)}`)
}
