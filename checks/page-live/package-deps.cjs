'use strict'
// Film Suite page-live section W21Pkg (--only W21Pkg), lane w21-pkg item 4 (BCK-212).
// Reference: DaVinci Resolve / Final Cut Pro offer their sample project on the start screen and open a copy. On the very
// first start (Recent empty) Start shows one tile "Sample film" between the project tiles and Loose work, in the
// Recent tile grammar (16:9 picture with the sample's first shot, radius 0, a name, a count line, no prose). A click
// POSTs /projects/sample/open once and opens the answered project like a Recent tile (/projects/open-recent); the
// decided project is the sample. With projects in Recent the tile is gone (Start stays the artist's list). Red on
// 66603d4d (no tile). Measured at 1600 x 1000 and 496 x 790, dark and light.
const { FRAME_FAKE, frameData, seedScript } = require('../lib/frame-fake.cjs')
const { SIZES, setSize, theme } = require('../lib/frame-measure.cjs')
module.exports = PL => async () => {
  const page = PL.page
  const at = 'W21Pkg'
  const START = '[data-testid="project-start"]'
  const SAMPLE_ID = 'prj_' + 'e'.repeat(32)
  const fake = list => `(() => { const base = window.fakeRest; const list = ${JSON.stringify(list)}; window.__w21 = { sample: [], open: [] }
    window.fakeRest = (u, o) => u === '/projects/recent' ? Promise.resolve({ projects: list.map(([c, name]) => ({ project_id: 'prj_' + c.repeat(32), name, available: true })) })
      : u === '/projects/sample/open' ? (window.__w21.sample.push(o && o.body), Promise.resolve({ project: { project_id: '${SAMPLE_ID}', name: 'Sample film', revision: 1 }, shoot: { revision: 1, state: {} }, sample: { scenes: 3, clips: 6, music: 1 } }))
      : u === '/projects/open-recent' ? (window.__w21.open.push(o.body.project_id), Promise.resolve({ project: { project_id: o.body.project_id, name: 'Sample film', revision: 1 }, shoot: { revision: 1, state: {} } }))
      : base(u, o) })()`
  const read = () => page.evaluate(s => {
    const root = document.querySelector(s); if (!root) return null
    const tiles = [...root.querySelectorAll('.fss-tile')].map(t => { const pic = t.querySelector('.fss-pic'); const pr = pic.getBoundingClientRect(), tr = t.getBoundingClientRect(), rr = root.getBoundingClientRect()
      const img = pic.querySelector('img')
      return { id: t.dataset.testid, name: (t.querySelector('.fss-name') || {}).textContent, sub: (t.querySelector('.fss-sub') || {}).textContent || '', ratio: Math.round(pr.width / pr.height * 100) / 100,
        rad: parseFloat(getComputedStyle(pic).borderTopLeftRadius), img: Boolean(img && img.complete && img.naturalWidth > 0), inside: tr.left >= rr.left - 0.5 && tr.right <= rr.right + 0.5, w: Math.round(pr.width) } })
    const prose = [...root.querySelectorAll('p')].filter(p => p.getClientRects().length && !p.closest('[data-testid="start-lockup"]')).map(p => p.textContent.trim())
    return { tiles, prose, hscroll: document.scrollingElement.scrollWidth > document.scrollingElement.clientWidth }
  }, START)

  for (const size of SIZES) {
    await setSize(PL, size)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k] })
    await PL.install('full', { keepChooser: true, session: null, before: [seedScript(frameData()), FRAME_FAKE, fake([])] })
    await page.waitForFunction(s => { const i = document.querySelector(s + ' [data-testid="start-sample"] img'); return i && i.complete && i.naturalWidth > 0 && document.getAnimations().length === 0 }, START, { timeout: 8000 })
    for (const mode of ['dark', 'light']) {
      await theme(page, mode)
      await page.waitForFunction(() => document.getAnimations().length === 0, null, { timeout: 4000 })
      const s = await read()
      const ids = s.tiles.map(t => t.id)
      const tile = s.tiles.find(t => t.id === 'start-sample')
      PL.step(ids.length === 2 && ids[0] === 'start-sample' && ids[1] === 'project-loose' && tile.name === 'Sample film' && tile.sub === '3 scenes · 6 shots'
        && Math.abs(tile.ratio - 16 / 9) < 0.03 && tile.rad === 0 && tile.img && s.tiles.every(t => t.inside) && !s.hscroll && s.prose.length === 0 && s.tiles[0].w === s.tiles[1].w,
        `${at} ${size.tag} ${mode} BCK-212: the very first Start offers Sample film (16:9 cover, radius 0, name + count, no prose) before Loose work, same width, nothing clipped ${JSON.stringify(s)}`)
      await PL.shot(`w21-start-sample-${size.tag}-${mode}`)
    }
    // One click: the copy is made once and opened like a Recent tile; the page decides on the sample project.
    await page.click(START + ' [data-testid="start-sample"]')
    await page.waitForFunction(() => window.__w21.open.length === 1, null, { timeout: 8000 })
    await page.waitForFunction(s => !document.querySelector(s) || document.querySelector(s).dataset.decided === 'true', START, { timeout: 8000 })
    const calls = await page.evaluate(() => ({ sample: window.__w21.sample, open: window.__w21.open }))
    PL.step(calls.sample.length === 1 && JSON.stringify(calls.sample[0]) === '{}' && calls.open.length === 1 && calls.open[0] === SAMPLE_ID,
      `${at} ${size.tag} BCK-212: a click makes one copy (POST /projects/sample/open {}) and opens that project (open-recent ${SAMPLE_ID}) ${JSON.stringify(calls)}`)
  }

  // With projects in Recent the sample tile is not offered: Start is the artist's list.
  await setSize(PL, SIZES[0])
  await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k] })
  await PL.install('full', { keepChooser: true, session: null, before: [seedScript(frameData()), FRAME_FAKE, fake([['7', 'Harbour film']])] })
  await page.waitForSelector(START + ' [data-testid="project-recent"]', { timeout: 8000 })
  const r = await read()
  PL.step(r.tiles.map(t => t.id).join(',') === 'project-recent,project-loose',
    `${at} BCK-212: with a project in Recent no Sample film tile (Recent + Loose work only) ${JSON.stringify(r.tiles.map(t => t.id))}`)
}
