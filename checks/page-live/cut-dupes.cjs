'use strict'
// Section W25CutfixDupes (lane w25-cutfix item 3; --only W25CutfixDupes). Install 130, Sample film 2 (made before
// w23-first): each drawn picture is an owned import AND a copy in <project>/pictures (same bytes), so every
// shot-0x.mp4 tile carried a stills badge "2" and the footer said "35 of 74". Lightroom skips suspected duplicates by
// content: the folder copy whose sha256 is an import's source_sha256 is that picture (one tile; the file stays).
// Fakes as W24Media (the fresh sample's feed + folder), plus the old copies; no fixed waits.
const { FRAME_FAKE, frameData, lastBridge, scriptViews, seedScript } = require('../lib/frame-fake.cjs')

module.exports = PL => async () => {
  const page = PL.page, at = 'W25CutfixDupes'
  const COL = '[data-testid="media-column"] ', BAR = '[data-testid="frame-bar"]'
  const FOLDER = 'D:/sample-film-2'
  const PROJECT = { project_id: 'prj_' + '25'.repeat(16), name: 'Sample film 2', revision: 1, approved_roots: [FOLDER], shoot: { revision: 1, state: { approvedRoots: [FOLDER] } } }
  const now = Date.now() / 1000
  const sha = n => String(n).repeat(64)
  const CLIPS = [1, 2, 3, 4, 5, 6].map(n => ({ path: `${FOLDER}/clips/shot-0${n}.mp4`, name: `shot-0${n}.mp4`, kind: 'video', bytes: 90000 + n, modified: now - 600 + n, duration: 4, fps: 24, frame_count: 96, stream_count: 1 }))
  const COPIES = [1, 2, 3, 4, 5, 6].map(n => ({ path: `${FOLDER}/pictures/shot-0${n}.png`, name: `shot-0${n}.png`, kind: 'image', bytes: 5000 + n, modified: now - 700 + n, sha256: sha(n) }))
  const PAD = { path: `${FOLDER}/sound/harbour-pad.mp3`, name: 'harbour-pad.mp3', kind: 'audio', bytes: 400000, modified: now - 590, duration: 24, sample_rate: 44100, channels: 2 }
  const STILLS = [1, 2, 3, 4, 5, 6].map(n => ({ kind: 'image', module: 'image', item_id: 'imgjob_' + String(n).repeat(32), label: `shot-0${n}.png`, prompt: `shot-0${n}.png`, render_spec: null, width: 1280, height: 720,
    target_id: 'filmsuite-import-v1', finished_at: now - 300 + n, kept: false, kept_name: null, kept_at: null, source_sha256: sha(n) }))
  const SEED = ([files, stills, folder]) => {
    window.__fake.mediaFiles = { [folder]: files }
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const b = opts.body || {}
      if (url === '/media/thumb' && String(b.path || '').startsWith(folder + '/')) {
        if (/[.]mp3$/i.test(b.path)) { const e = new Error('404: {"error":"thumbnail unavailable"}'); e.statusCode = 404; throw e }
        const c = document.createElement('canvas'); c.width = 64; c.height = 40; const g = c.getContext('2d'); g.fillStyle = '#357'; g.fillRect(0, 0, 64, 40)
        return { data_url: c.toDataURL('image/jpeg'), width: 64, height: 40 }
      }
      if (url === '/media/feed' && !b.mark) {
        const items = [...stills].sort((x, y) => y.finished_at - x.finished_at)
        return { schema: 'studio.media-feed/1', owner_scope: b.owner_scope, items: items.slice(0, b.limit || 500), sources: { image: 'ok', shoot: 'ok' },
          bin_counts: { all: items.length, kept: 0, imported: items.length, rejected: 0, running: 0, failed: 0 } }
      }
      return base(url, opts)
    }
  }
  PL.frame = null
  await page.setViewportSize({ width: 1600, height: 1000 })
  // A fresh Start (a section before may leave its storage, e.g. an open project): as W24Media's boot does.
  await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k] })
  PL.shootLive = true
  PL.savedStorage = { 'filmSuite.page.module': 'shoot', 'filmSuite.page.jobsOpen': false }
  await PL.install('full', { before: [seedScript(frameData({ views: scriptViews(PROJECT.name) })), FRAME_FAKE, `(${SEED})(${JSON.stringify([[...CLIPS, ...COPIES, PAD], STILLS, FOLDER])})`] })
  await page.evaluate(p => {
    const session = new Map()
    Object.defineProperty(window, 'sessionStorage', { configurable: true, value: { getItem: k => session.has(k) ? session.get(k) : null, setItem: (k, v) => session.set(k, String(v)), removeItem: k => session.delete(k) } })
    const before = window.fakeRest
    window.fakeRest = (url, opts) => url === '/projects/open' ? Promise.resolve({ project: p, shoot: { revision: 1, state: { approvedRoots: p.approved_roots } } }) : before(url, opts)
    window.__pickList = [p.approved_roots[0]]; window.hermesDesktop.selectPaths = async () => [p.approved_roots[0]]
    window.__changeShootContext('open-project')
  }, PROJECT)
  const chooser = page.locator('[data-testid="project-start"] button', { hasText: /^Open folder…$/ })
  await chooser.waitFor({ timeout: 8000 })
  await chooser.click()
  await page.waitForSelector(BAR, { timeout: 8000 })
  const onShoot = await page.evaluate(() => { const c = document.querySelector('[data-testid="media-column"]'); return Boolean(c && c.dataset.page === 'shoot') })
  if (!onShoot) await page.click(`${BAR} [data-testid="frame-page-shoot"]`)
  await page.waitForFunction(() => { const c = document.querySelector('[data-testid="media-column"]'); return c && c.dataset.page === 'shoot' }, null, { timeout: 6000 })
  await page.waitForFunction(c => document.querySelectorAll(c + '[data-testid="media-col-item"][data-kind="video"]').length === 6 && /items/.test((document.querySelector(c + '[data-testid="media-col-count"]') || {}).textContent || ''), COL, { timeout: 9000 })
  const items = await page.evaluate(c => [...document.querySelectorAll(c + '[data-testid="media-col-item"]')].map(e => ({ id: e.dataset.jobId.split('/').pop(), kind: e.dataset.kind, stills: Number(e.dataset.stills || 0), badge: (e.querySelector('[data-testid="media-col-stills"]') || {}).textContent || '' })), COL)
  const clips = items.filter(i => i.kind === 'video')
  PL.step(items.length === 6 && clips.length === 6 && clips.every(c => c.stills === 1 && c.badge === ''),
    `${at}: each shot shows once, carrying ONE still (the folder copy of the imported picture is the same picture): ${JSON.stringify(items.map(i => [i.id, i.stills, i.badge]))}`)
  const foot = await page.evaluate(c => (document.querySelector(c + '[data-testid="media-col-count"]') || {}).textContent || '', COL)
  const b = await lastBridge(page)
  const m = /^(\d+) of (\d+) items/.exec(foot) || /^(\d+) items/.exec(foot)
  const shownN = m ? Number(m[1]) : -1, allN = m ? Number(m[2] || m[1]) : -1
  PL.step(shownN === 12 && allN === 13 && b && b.media && b.media.count === shownN && b.media.total === allN,
    `${at}: the footer counts 6 clips + 6 pictures shown of 13 (pictures, clips, pad; never the copies twice) and Hermes reads the same ("${foot}", media ${b && b.media && b.media.count}/${b && b.media && b.media.total})`)
  await PL.shot('w25-cutfix-dupes-1600')
}
