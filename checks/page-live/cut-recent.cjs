'use strict'
// Section W25CutfixRecentNames (lane w25-cutfix item 6, PRJ-063; --only W25CutfixRecentNames). Install 130: Start's
// Recent showed three tiles all named "Sample film" (7, 64, 18 items; folders Sample film / Sample film 2 / Sample
// film 8) and the artist opened the wrong one. Recent rows sharing a name carry their folder name (recent_cover_1.py);
// the tile shows it as a second line (Resolve's Project Manager lists the location). The fake /projects/recent answers
// like the backend after this lane. Conditions only.
const { FRAME_FAKE, frameData, seedScript } = require('../lib/frame-fake.cjs')

module.exports = PL => async () => {
  const page = PL.page, at = 'W25CutfixRecentNames'
  const START = '[data-testid="project-start"]'
  const ROWS = [
    { project_id: 'prj_' + '1'.repeat(32), name: 'Sample film', available: true, item_count: 7, cover: null, folder: 'Sample film' },
    { project_id: 'prj_' + '2'.repeat(32), name: 'Sample film', available: true, item_count: 64, cover: null, folder: 'Sample film 2' },
    { project_id: 'prj_' + '3'.repeat(32), name: 'Sample film', available: true, item_count: 18, cover: null, folder: 'Sample film 8' },
    { project_id: 'prj_' + '4'.repeat(32), name: 'Harbour Demo', available: true, item_count: 30, cover: null }
  ]
  const FAKE = `(() => { const base = window.fakeRest; const R = ${JSON.stringify(ROWS)}
    window.fakeRest = (u, o) => u === '/projects/recent' ? Promise.resolve({ projects: R }) : base(u, o) })()`
  await page.setViewportSize({ width: 1600, height: 1000 })
  PL.frame = null
  await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k] })
  PL.shootLive = false
  await PL.install('full', { keepChooser: true, session: null, before: [seedScript(frameData()), FRAME_FAKE, FAKE] })
  await page.waitForFunction(s => document.querySelectorAll(s + ' [data-testid="project-recent"]').length === 4, START, { timeout: 8000 })
  const tiles = await page.evaluate(s => [...document.querySelectorAll(s + ' [data-testid="project-recent"]')].map(t => {
    const f = t.querySelector('[data-testid="project-recent-folder"]'), r = f && f.getBoundingClientRect()
    return { id: t.dataset.project.slice(4, 5), name: (t.querySelector('.fss-name') || {}).textContent || '', folder: f ? f.textContent : '', cut: f ? f.scrollWidth > f.clientWidth + 1 : false, inside: r ? r.right <= t.getBoundingClientRect().right + 0.5 : true }
  }), START)
  const samples = tiles.filter(t => t.name === 'Sample film')
  const lines = samples.map(t => t.folder === 'Sample film' ? t.name : t.folder)
  PL.step(samples.length === 3 && new Set(samples.map(t => t.name + '|' + t.folder)).size === 3 && samples.filter(t => t.folder).length === 2 && samples.every(t => !t.cut && t.inside)
    && tiles.find(t => t.name === 'Harbour Demo').folder === '' && lines.includes('Sample film 2') && lines.includes('Sample film 8'),
    `${at}: three tiles named "Sample film" are told apart by their folder (second line where it differs from the name), a unique name shows none ${JSON.stringify(tiles)}`)
  await PL.shot('w25-cutfix-recent-names-1600')
}
