'use strict'
// Film Suite page-live section W24RestVid (--only W24RestVid), lane w24-rest, VID-030 / VID-035 (owner
// acceptance): an H3 take Hermes made (continuo_video_submit, Contract-4: /jobs/list row by hermes, /media/feed item
// has_file true, /poll answers its saved_path) selected in the Media column on the Video page is the page's take: the
// player loads and plays its file and the Take tab shows it (never "No take."). Reference: Resolve / Premiere - a
// clip picked in the bin opens in the viewer whoever rendered it. Red on 306caf0a.
const path = require('path')
module.exports = PL => async () => {
  const at = 'W24RestVid', page = PL.page, fs = PL.fs, SH = '[data-slot="shoot"] '
  const PROJECT = { project_id: 'prj_' + '24'.repeat(16), name: 'Sample film 2', revision: 1, shoot: { revision: 1, state: {} } }
  const ID = 'studio:b43ae1fa-0000-4000-8000-000000000001'
  const RX = /http:\/\/fsh\.local\/stream\/.*clips.*\.mp4/
  const clip = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'timeline', 'tl-green.mp4'))
  const fixture = route => {
    const m = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range || '')
    const h = { 'accept-ranges': 'bytes', 'access-control-allow-origin': '*' }
    if (!m) return route.fulfill({ status: 200, contentType: 'video/mp4', headers: h, body: clip })
    const st = Number(m[1]), en = m[2] ? Math.min(Number(m[2]), clip.length - 1) : clip.length - 1
    return route.fulfill({ status: 206, contentType: 'video/mp4', headers: { ...h, 'content-range': `bytes ${st}-${en}/${clip.length}` }, body: clip.subarray(st, en + 1) })
  }
  await page.setViewportSize({ width: 1600, height: 1000 })
  PL.frame = null
  await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false; window.__storage['filmSuite.shoot.dockTab'] = 'shot'; if (window.__fake) { window.__fake.shootJobs = {}; window.__fake.shootSubmits = [] } })
  PL.shootLive = true
  await PL.install('full', {})
  await page.unroute(RX).catch(() => {}); await page.route(RX, fixture)
  await PL.decideNoProject()
  // The take Hermes made in its own process: listed by the ledger (by hermes, done), in the feed with its file, and
  // /poll answers it ready with its saved file (the ledger's fake: polls >= 2 -> ready).
  await page.evaluate(id => {
    const S = window.__fake, now = Date.now() / 1000
    S.shootJobs[id] = { polls: 5, fail: false, prompt: 'The old ferry leaves the pier', createdAt: now - 120, finishedAt: now - 60, state: 'done', error: null }
    S.extraJobs = [{ module: 'shoot', job_id: id, state: 'done', raw_state: 'ready', label: 'The old ferry leaves the pier', target_id: 'minimax-h3-t2v', created_at: now - 120, started_at: now - 118, finished_at: now - 60, error: null, by: 'hermes', result_name: null }]
    S.feedExtra = [{ kind: 'video', module: 'shoot', item_id: id, label: 'The old ferry leaves the pier', prompt: 'The old ferry leaves the pier', settings: { duration_seconds: 5, seed: 7 }, target_id: 'minimax-h3-t2v', finished_at: now - 60, has_file: true, kept: false, kept_name: null, kept_at: null }]
  }, ID)
  await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 2430 }) }, PROJECT)
  await page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
  const TILE = `[data-testid="media-col-item"][data-job-id="${ID}"] button.fmc-tile`
  const shown = await page.waitForSelector(TILE, { timeout: 10000 }).then(() => true, () => false)
  PL.step(shown, `${at} 0: the Hermes take is a tile of the Media column on the Video page`)
  if (!shown) return
  await page.click(TILE)
  // The player loads THAT take's file and plays it.
  const loaded = await page.waitForFunction(s => { const v = document.querySelector(s + '[data-testid="fsh-video"]'); return Boolean(v && /b43ae1fa/.test(decodeURIComponent(v.currentSrc || v.src || '')) && v.readyState >= 2) }, SH, { timeout: 10000 }).then(() => true, () => false)
  const v0 = await page.evaluate(s => { const v = document.querySelector(s + '[data-testid="fsh-video"]'); return v ? { src: decodeURIComponent(v.currentSrc || v.src || ''), ready: v.readyState, duration: v.duration } : null }, SH)
  let played = false
  if (loaded) {
    await page.evaluate(s => { const v = document.querySelector(s + '[data-testid="fsh-video"]'); v.muted = true; return v.play() }, SH).catch(() => null)
    played = await page.waitForFunction(s => { const v = document.querySelector(s + '[data-testid="fsh-video"]'); return v && v.currentTime > 0 }, SH, { timeout: 8000 }).then(() => true, () => false)
  }
  PL.step(loaded && played, `${at} 1 play: selecting the Hermes take in Media loads its file in the Video player and it plays ${JSON.stringify({ loaded, played, v0 })}`)
  await PL.shot('w24-rest-vid-hermes-take-1600')
  // The Take tab shows it.
  await page.click(SH + '[data-testid="fw-dock-tab-take"]')
  await page.waitForFunction(s => { const d = document.querySelector(s + '[data-testid="fsh"]'); return d && d.querySelector('[aria-selected="true"][data-testid="fw-dock-tab-take"]') }, SH, { timeout: 4000 }).catch(() => {})
  const take = await page.evaluate(s => { const dock = document.querySelector(s + '.fw-dbody') || document.querySelector(s); const t = (dock && dock.innerText) || ''; return { none: /No take yet\./.test(document.querySelector(s + '[data-testid="fsh"]').innerText), current: (document.querySelector(s + '[data-testid="fsh-take"].is-current') || { dataset: {} }).dataset.jobId || null } }, SH)
  PL.step(!take.none && take.current === ID, `${at} 2 take tab: the Take tab shows the Hermes take (current take = it, no "No take.") ${JSON.stringify(take)}`)
  await PL.shot('w24-rest-vid-take-tab-1600')
  await page.click(SH + '[data-testid="fw-dock-tab-shot"]').catch(() => {})
}
