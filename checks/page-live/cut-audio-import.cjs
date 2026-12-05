'use strict'
// Section W25CutfixAudioImport (lane w25-cutfix item 5, AUD-150 P1; --only W25CutfixAudioImport). Install 130: on Audio
// the Media column lists only sounds, but its Import… opened the Windows dialog "Import picture" with the filter
// "Pictures (*.png;*.jpg;…)", so a song could not be imported by hand on Audio; and a sound copied into the project's
// sound/ folder did not show in Media. Reference: Resolve's Media Pool import offers the media the page works with and
// re-reads a watched folder when it is shown. Import follows the page (Audio: "Import sound", sound filter; the file
// opens in Audio through the same commit as Choose track…); the folder listing is read again when the page is shown
// again. The fake folder answers /media/list like routes_1.py; conditions only, no fixed waits.
const { FRAME_FAKE, frameData, scriptViews, seedScript } = require('../lib/frame-fake.cjs')

module.exports = PL => async () => {
  const page = PL.page, at = 'W25CutfixAudioImport'
  const COL = '[data-testid="media-column"] ', BAR = '[data-testid="frame-bar"]'
  const FOLDER = 'D:/sample-film-2'
  const PROJECT = { project_id: 'prj_' + '5a'.repeat(16), name: 'Sample film 2', revision: 1, approved_roots: [FOLDER], shoot: { revision: 1, state: { approvedRoots: [FOLDER] } } }
  const now = Date.now() / 1000
  const PAD = { path: `${FOLDER}/sound/harbour-pad.mp3`, name: 'harbour-pad.mp3', kind: 'audio', bytes: 400000, modified: now - 590, duration: 24, sample_rate: 44100, channels: 2 }
  const SONG = { path: `${FOLDER}/sound/song-a.mp3`, name: 'song-a.mp3', kind: 'audio', bytes: 6_400_000, modified: now - 5, duration: 264, sample_rate: 44100, channels: 2 }
  const SEED = ([files, folder]) => {
    window.__fake.mediaFiles = { [folder]: files }
  }
  PL.frame = null
  await page.setViewportSize({ width: 1600, height: 1000 })
  // A fresh Start (a section before may leave its storage, e.g. an open project): as W24Media's boot does.
  await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k] })
  PL.shootLive = true
  PL.savedStorage = { 'filmSuite.page.module': 'music', 'filmSuite.page.jobsOpen': false }
  await PL.install('full', { before: [seedScript(frameData({ views: scriptViews(PROJECT.name) })), FRAME_FAKE, `(${SEED})(${JSON.stringify([[PAD], FOLDER])})`] })
  await page.evaluate(p => {
    const session = new Map()
    Object.defineProperty(window, 'sessionStorage', { configurable: true, value: { getItem: k => session.has(k) ? session.get(k) : null, setItem: (k, v) => session.set(k, String(v)), removeItem: k => session.delete(k) } })
    const before = window.fakeRest
    window.fakeRest = (url, opts) => url === '/projects/open' ? Promise.resolve({ project: p, shoot: { revision: 1, state: { approvedRoots: p.approved_roots } } }) : before(url, opts)
    window.__pickList = [p.approved_roots[0]]
    window.__w25a = { picks: [] }
    window.hermesDesktop.selectPaths = async opts => { if (opts && opts.directories) return [p.approved_roots[0]]; window.__w25a.picks.push(JSON.parse(JSON.stringify(opts || {}))); return [] }
    window.__changeShootContext('open-project')
  }, PROJECT)
  const chooser = page.locator('[data-testid="project-start"] button', { hasText: /^Open folder…$/ })
  await chooser.waitFor({ timeout: 8000 })
  await chooser.click()
  await page.waitForSelector(BAR, { timeout: 8000 })
  const onMusic = await page.evaluate(() => { const c = document.querySelector('[data-testid="media-column"]'); return Boolean(c && c.dataset.page === 'music') })
  if (!onMusic) await page.click(`${BAR} [data-testid="frame-page-music"]`)
  await page.waitForFunction(() => { const c = document.querySelector('[data-testid="media-column"]'); return c && c.dataset.page === 'music' }, null, { timeout: 6000 })
  await page.waitForFunction(c => document.querySelectorAll(c + '[data-testid="media-col-item"][data-kind="audio"]').length === 1, COL, { timeout: 9000 })

  // a) Import… on Audio asks for a sound.
  await page.click(COL + '[data-testid="media-col-filter"]') // w36-media GEM-217: Import… is in the Filter menu (Ctrl+I too)
  await page.waitForSelector(COL + '[data-testid="media-col-import"]', { timeout: 3000 })
  const title = await page.getAttribute(COL + '[data-testid="media-col-import"]', 'title')
  await page.click(COL + '[data-testid="media-col-import"]')
  await page.waitForFunction(() => window.__w25a.picks.length >= 1, null, { timeout: 4000 })
  const pick = await page.evaluate(() => window.__w25a.picks[window.__w25a.picks.length - 1])
  const exts = pick.filters && pick.filters[0] ? pick.filters[0].extensions : []
  PL.step(pick.title === 'Import sound' && ['wav', 'mp3', 'flac', 'ogg', 'opus', 'm4a', 'aac'].every(e => exts.includes(e)) && !exts.some(e => /png|jpe?g|webp|tiff?/.test(e)) && /sound/i.test(title || ''),
    `${at}: Import… on Audio opens "Import sound" with the sound filter, never "Import picture" ${JSON.stringify({ title, pick })}`)

  // b) A sound copied into sound/ lists when Audio is shown again (Cut and back), without Read again.
  const calls0 = await page.evaluate(() => (window.__fake.mediaListCalls || []).length)
  await page.evaluate(([folder, song]) => { window.__fake.mediaFiles[folder] = [...window.__fake.mediaFiles[folder], song] }, [FOLDER, SONG])
  await page.click(`${BAR} [data-testid="frame-page-timeline"]`)
  await page.waitForFunction(() => { const c = document.querySelector('[data-testid="media-column"]'); return c && c.dataset.page === 'timeline' }, null, { timeout: 6000 })
  await page.click(`${BAR} [data-testid="frame-page-music"]`)
  await page.waitForFunction(() => { const c = document.querySelector('[data-testid="media-column"]'); return c && c.dataset.page === 'music' }, null, { timeout: 6000 })
  await page.waitForFunction(c => [...document.querySelectorAll(c + '[data-testid="media-col-item"][data-kind="audio"]')].some(e => /song-a/.test(e.dataset.jobId || e.textContent)), COL, { timeout: 9000 })
  const r = await page.evaluate(([c, n]) => ({ sounds: [...document.querySelectorAll(c + '[data-testid="media-col-item"][data-kind="audio"]')].map(e => (e.dataset.jobId || '').split('/').pop()), reads: (window.__fake.mediaListCalls || []).length - n }), [COL, calls0])
  PL.step(r.sounds.length === 2 && r.sounds.some(s => /song-a/.test(s)) && r.reads >= 1,
    `${at}: a sound copied into the project's sound/ folder lists when Audio is shown again (folder read ${r.reads}x) ${JSON.stringify(r)}`)
  await PL.shot('w25-cutfix-audio-import-1600')

  // The picked sound goes through openSoundInAudio, the path the column's Open in Audio / double-click uses (proven in
  // P5dMedia item 5 on its fixture; in the real app on the bench, report REFERENCE RUNS).
}
