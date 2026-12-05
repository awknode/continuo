'use strict'
// Film Suite page-live section W22Dlv (--only W22Dlv), lane w22-dlv.
// BCK-214 (reference: Resolve opens a sample project on its Edit page, the playable cut): a click on Start's Sample
// film tile lands on Cut, whatever page was open last; a project opened from Recent keeps its last page.
// BCK-213 (reference: Resolve / Premiere name a missing component): without ffmpeg the tile's answer names the tool
// ("ffmpeg not found", the backend's preflight), never "Sample media unreadable", and the tile stays for the retry.
// Red on 042e516f (lands on Image; the missing tool reads "Sample film not opened").
const { FRAME_FAKE, frameData, seedScript } = require('../lib/frame-fake.cjs')
const { SIZES, setSize } = require('../lib/frame-measure.cjs')
module.exports = PL => async () => {
  const page = PL.page
  const at = 'W22Dlv'
  const START = '[data-testid="project-start"]'
  const SAMPLE_ID = 'prj_' + 'd'.repeat(32)
  const fake = (list, answer) => `(() => { const base = window.fakeRest; const list = ${JSON.stringify(list)}; window.__w22 = { sample: 0 }
    window.fakeRest = (u, o) => u === '/projects/recent' ? Promise.resolve({ projects: list.map(([c, name]) => ({ project_id: 'prj_' + c.repeat(32), name, available: true })) })
      : u === '/projects/sample/open' ? (window.__w22.sample += 1, Promise.resolve(${JSON.stringify(answer)}))
      : u === '/projects/open-recent' ? Promise.resolve({ project: { project_id: o.body.project_id, name: 'Sample film', revision: 1 }, shoot: { revision: 1, state: {} } })
      : base(u, o) })()`
  const selected = () => page.evaluate(() => { const t = document.querySelector('[data-testid^="frame-page-"][aria-selected="true"]'); return t ? t.dataset.page : null })
  const opened = { project: { project_id: SAMPLE_ID, name: 'Sample film', revision: 1 }, shoot: { revision: 1, state: {} }, sample: { scenes: 3, clips: 6, music: 1 } }

  for (const size of SIZES) {
    await setSize(PL, size)
    // The last page of the window was Image (the default a judge met): the new sample still lands on Cut.
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k] })
    await PL.install('full', { keepChooser: true, session: null, before: [seedScript(frameData()), FRAME_FAKE, fake([], opened)] })
    await page.waitForSelector(START + ' [data-testid="start-sample"]', { timeout: 8000 })
    await page.click(START + ' [data-testid="start-sample"]')
    // Signal: Start decided and Cut selected (the page request applies after the decision; on 042e516f this wait
    // times out on Image, counter log counter-bck214-old.log).
    await page.waitForFunction(s => (!document.querySelector(s) || document.querySelector(s).dataset.decided === 'true') && document.querySelector('[data-testid="frame-page-timeline"][aria-selected="true"]'), START, { timeout: 8000 })
    const landed = await selected()
    PL.step(landed === 'timeline', `${at} ${size.tag} BCK-214: a new Sample film lands on Cut (selected page ${landed})`)
    await PL.shot(`w22-sample-lands-${size.tag}`)
  }

  // A project from Recent keeps its last page (Image here): only a NEW sample is routed.
  await setSize(PL, SIZES[0])
  await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k] })
  await PL.install('full', { keepChooser: true, session: null, before: [seedScript(frameData()), FRAME_FAKE, fake([['7', 'Harbour film']], opened)] })
  await page.waitForSelector(START + ' [data-testid="project-recent"]', { timeout: 8000 })
  await page.click(START + ' [data-testid="project-recent"]')
  await page.waitForFunction(s => (!document.querySelector(s) || document.querySelector(s).dataset.decided === 'true') && document.querySelector('[data-testid^="frame-page-"][aria-selected="true"]'), START, { timeout: 8000 })
  const kept = await selected()
  PL.step(kept === 'image', `${at} BCK-214: a Recent project keeps its last page (Image), not Cut (selected ${kept})`)

  // BCK-213: the backend's preflight answer names the tool; the tile stays for the retry.
  await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k] })
  const missing = { error: { code: 'ffmpeg_missing', message: 'ffmpeg not found', missing: ['ffmpeg'], fix: { setting: 'FFMPEG_PATH', download: 'https://ffmpeg.org/download.html' }, retryable: true, next: null } }
  await PL.install('full', { keepChooser: true, session: null, before: [seedScript(frameData()), FRAME_FAKE, fake([], missing)] })
  await page.waitForSelector(START + ' [data-testid="start-sample"]', { timeout: 8000 })
  await page.click(START + ' [data-testid="start-sample"]')
  await page.waitForSelector(START + ' [data-testid="start-drop-note"]', { timeout: 8000 })
  const note = await page.evaluate(s => ({ text: document.querySelector(s + ' [data-testid="start-drop-note"]').textContent, tile: Boolean(document.querySelector(s + ' [data-testid="start-sample"]:not([disabled])')), calls: window.__w22.sample }), START)
  PL.step(note.text === 'ffmpeg not found' && note.tile && note.calls === 1,
    `${at} BCK-213: without ffmpeg the tile names the tool and stays for the retry ${JSON.stringify(note)}`)
  await PL.shot('w22-sample-ffmpeg-missing')
}
