'use strict'
// Film Suite page-live section SplitTwo (P3S-8 / FRM-027; run alone with --only SplitTwo).
// Hermes mounts the Film Suite route twice when the suite is the main page and is also opened in a split tile
// (sidebar right-click > Open in split > Right): two instances in one document.
// Measured in the real app (bench split98 on install 98 = a7e57a51, maintainer review): with a project open and Deliver
// shown on the main page, opening the split crashes the main page with React #185 (maximum update depth). The
// component stack ends in the Cut module's Deliver mirror: both Cut modules wrote ONE module-global Deliver pair
// (page/frame/frame-pages.js $deliverState / $deliverRequest) in an effect without dependencies, each overwriting
// the other's open/available on every render. Steps: the same order with a real cut (fixtures/timeline/sample-cut.json),
// then each instance keeps its own page and its own Deliver state. No fixed waits.
const path = require('path')
module.exports = PL => async () => {
  const page = PL.page, fs = PL.fs
  const at = 'SplitTwo'
  const errs0 = PL.errors.length
  const FIX = path.join(__dirname, '..', 'fixtures', 'timeline')
  const SAMPLE_CUT = JSON.parse(fs.readFileSync(path.join(FIX, 'sample-cut.json'), 'utf8'))
  const PROJECT = { project_id: 'prj_' + '8'.repeat(32), name: 'Night Drive', revision: 1, shoot: { revision: 1, state: {} } }
  const FAKE = () => {
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const T = window.__tl
      if (T && url === '/projects/timeline/read') return { exists: true, revision: T.revision, updated_at: '2026-10-26T12:00:00Z', label: '', by: 'artist', state: T.state, sources: [] }
      if (T && url === '/projects/timeline/export/check') return { schema: 'studio.timeline-export-check/1', ok: true, blocking: 0, warnings: 0, rate: { num: 24, den: 1 }, items: [] }
      if (T && url === '/projects/timeline/export/queue') return { schema: 'studio.timeline-export-queue/1', action: 'list', jobs: [], running: null, waiting: 0 }
      if (T && url === '/media/feed/poster') return { error: { code: 'no', message: 'no poster' } }
      return base(url, opts)
    }
  }
  const roots = () => page.evaluate(() => [...document.querySelectorAll('[data-testid="film-suite-page"]')].map(r => ({ in: r.closest('#split') ? 'split' : 'main', page: r.dataset.page })))
  const pageIs = (where, id) => page.waitForFunction(([w, i]) => { const r = document.querySelector(w + ' [data-testid="film-suite-page"]'); return r && r.dataset.page === i }, [where, id], { timeout: 6000 }).catch(() => {})
  const react = from => PL.errors.slice(from).filter(e => /#185|Maximum update depth|Minified React error/i.test(e))
  try {
    await page.setViewportSize({ width: 1600, height: 1000 })
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false
    await PL.install('full', { before: [FAKE] })
    await page.evaluate(state => { window.__tl = { revision: 4, state } }, JSON.parse(JSON.stringify(SAMPLE_CUT.state)))
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 913 }) }, PROJECT)
    await page.waitForSelector('#page [data-slot="timeline"] [data-testid="tl"][data-state="ready"]', { timeout: 8000 }).catch(() => {})
    // 1) As measured: Deliver on the main page, then the split opens.
    await page.click('#page [data-testid="frame-page-deliver"]', { timeout: 5000 }).catch(() => {})
    await pageIs('#page', 'deliver')
    const e1 = PL.errors.length
    await page.evaluate(() => window.__setSplit({ w: 560 }))
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="film-suite-page"]').length === 2, null, { timeout: 8000 }).catch(() => {})
    await page.waitForSelector('#split [data-slot="timeline"] [data-testid="tl"][data-state="ready"]', { timeout: 8000 }).catch(() => {})
    const p1 = await roots(), r1 = react(e1)
    PL.step(r1.length === 0 && p1.length === 2 && p1.some(x => x.in === 'main' && x.page === 'deliver') && p1.some(x => x.in === 'split' && x.page === 'timeline'),
      `${at}: P3S-8: Deliver open on the main page, then the split opens on Cut: no React error (#185), the main page stays on Deliver, the split shows Cut ${JSON.stringify({ p1, react: r1.slice(0, 1).map(e => e.slice(0, 160)) })}`)
    // 2) Deliver in the split while the main page goes back to Cut: each instance its own Deliver state.
    const e2 = PL.errors.length
    await page.click('#split [data-testid="frame-page-deliver"]', { timeout: 5000 }).catch(() => {})
    await pageIs('#split', 'deliver')
    await page.click('#page [data-testid="frame-page-timeline"]', { timeout: 5000 }).catch(() => {})
    await pageIs('#page', 'timeline')
    const p2 = await roots(), r2 = react(e2)
    PL.step(r2.length === 0 && p2.some(x => x.in === 'main' && x.page === 'timeline') && p2.some(x => x.in === 'split' && x.page === 'deliver'),
      `${at}: P3S-8: Deliver in the split, Cut on the main page at the same time (each instance its own Deliver state), no React error ${JSON.stringify({ p2, react: r2.slice(0, 1).map(e => e.slice(0, 160)) })}`)
    // 3) Pages are per instance.
    await page.click('#split [data-testid="frame-page-image"]', { timeout: 5000 }).catch(() => {})
    await pageIs('#split', 'image')
    await page.click('#page [data-testid="frame-page-script"]', { timeout: 5000 }).catch(() => {})
    await pageIs('#page', 'script')
    const p3 = await roots()
    PL.step(p3.some(x => x.in === 'main' && x.page === 'script') && p3.some(x => x.in === 'split' && x.page === 'image') && react(errs0).length === 0,
      `${at}: P3S-8: each instance keeps its own page (main Script, split Image), no React error in the whole section ${JSON.stringify(p3)}`)
    await PL.shot('split-two-1600')
  } finally {
    await page.evaluate(() => { window.__split = null; if (window.__setSplit) window.__setSplit(null) }).catch(() => {})
  }
}
