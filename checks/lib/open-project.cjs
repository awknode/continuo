'use strict'
// Lane w41-safe2: open a project in the page-live harness the way the artist does, with folders the person granted
// Continuo in Hermes (ctx.files grants). Modelled on checks/page-live/p5d-media.cjs boot() and checks/lib/sdk-doors.cjs.
//
// Start > "Open folder…" goes through the host's folder door (ctx.files.requestFolder). The fake door answers it
// through window.hermesDesktop.selectPaths (the person's choice in the app's folder dialog) and keeps the grants in
// window.__grants; the project folder chosen there becomes a grant too, as on the host. The page keeps the chosen
// project in sessionStorage (about:blank has none, so a browser-shaped one is seeded; without it the open fails with
// "Continuo's backend is not answering", the round-one stall).
//
// openProject(PL, {
//   project,            // the /projects/open answer's project ({ project_id, name, revision, approved_roots, ... })
//   directory,          // the folder picked in "Open folder…" (default: project.approved_roots[0])
//   granted = [],       // folders granted before the page starts (paths), besides the project folder
//   module = 'image',   // the page the window opens on (filmSuite.page.module)
//   size,               // viewport ({ width, height }, default 1600 x 1000)
//   before = [],        // more scripts for install's `before` (fake backend layers), run after the grants are set
//   after = [],         // scripts run once the harness is up (window.hermesDesktop exists), before Open folder…
// }) -> { grants }      // window.__grants once the project is open
const { FRAME_FAKE, frameData, scriptViews, seedScript } = require('./frame-fake.cjs')

const leaf = p => String(p).replace(/\\/g, '/').replace(/\/+$/, '').split('/').pop()

async function openProject(PL, { project, directory, granted = [], module = 'image', size = { width: 1600, height: 1000 }, before = [], after = [] } = {}) {
  const page = PL.page
  const dir = directory || (project.approved_roots || [])[0]
  if (!dir) throw new Error('openProject: no folder to open')
  const grants = granted.map((p, i) => ({ id: 'grant-' + (i + 1), name: leaf(p), path: p }))
  PL.frame = null
  await page.setViewportSize(size)
  // A fresh window: no storage of an earlier section, no grants carried over by install() (it restores the page's).
  await page.evaluate(([m, g]) => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage = window.__storage || {}; window.__storage['filmSuite.page.module'] = m; window.__storage['filmSuite.page.jobsOpen'] = false; window.__grants = g }, [module, grants]).catch(() => {})
  PL.shootLive = true
  PL.savedStorage = { 'filmSuite.page.module': module, 'filmSuite.page.jobsOpen': false }
  const seedGrants = `window.__grants = ${JSON.stringify(grants)}`
  await PL.install('full', { session: null, before: [seedGrants, seedScript(frameData({ views: scriptViews(project.name) })), FRAME_FAKE, ...[].concat(before)] })
  for (const fn of [].concat(after)) await page.evaluate(fn)
  await page.evaluate(([p, d]) => {
    const prior = window.fakeRest
    window.__fake.opened = []
    // /projects/open as the backend answers it: the project and the Shoot workbench state with its approved folders.
    window.fakeRest = (url, opts = {}) => {
      if (url === '/projects/open') { window.__fake.calls.push(url); window.__fake.opened.push((opts.body || {}).directory); return Promise.resolve({ project: window.__openProject, shoot: { revision: 1, state: { approvedRoots: window.__openProject.approved_roots } } }) }
      return prior(url, opts)
    }
    window.__openProject = p
    // The person picks the project folder in the app's folder dialog (ctx.files.requestFolder).
    window.__pickList = [d]
    window.hermesDesktop.selectPaths = async () => [d]
    window.__changeShootContext('open-project')
  }, [project, dir])
  const chooser = page.locator('[data-testid="project-start"] button', { hasText: /^Open folder…$/ })
  await chooser.waitFor({ timeout: 8000 })
  await chooser.click()
  await page.waitForSelector('[data-testid="frame-bar"]', { timeout: 8000 }).catch(async e => {
    console.error('openProject:', JSON.stringify(await page.evaluate(() => ({ text: document.body.innerText.slice(0, 400), reqs: window.__folderRequests, opened: window.__fake.opened, calls: (window.__fake.calls || []).slice(-10) }))))
    throw e
  })
  return { grants: await page.evaluate(() => JSON.parse(JSON.stringify(window.__grants))) }
}

module.exports = { openProject }
