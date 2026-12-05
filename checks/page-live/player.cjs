'use strict'
// Film Suite page-live section W26Player (--only W26Player), lane w26-player, VID-030 (maintainer acceptance,
// accept128/60): Sample film 2, Video page, two finished MiniMax H3 takes (Take 1 121 f, Take 2 Extend 106 f = 4.42 s),
// the default local H3 Frames model (it has a keyframe track, so the page opens with the editor shown). Take 2 is the
// stage take (the Take tab and the strip name it), so the viewer must show and play THAT take: its first frame is drawn,
// Play and Space advance it, the end timecode is the take's own length (00:00:04:09), never the shot's 00:00:05:03 on a
// black box. Then Take 1 (00:00:05:00) and a take generated on the page. Reference: Resolve / Premiere - the viewer
// always shows the clip selected in the bin; the timeline (here: the keyframe track) sits under the viewer, never
// instead of it (board E12: "the editor in the track under the one viewer"). Red on c1be1eae. No fixed waits.
const path = require('path')
module.exports = PL => async () => {
  const at = 'W26Player', page = PL.page, fs = PL.fs, SH = '[data-slot="shoot"] '
  const PROJECT = { project_id: 'prj_' + '26'.repeat(16), name: 'Sample film 2', revision: 1, shoot: { revision: 1, state: {} } }
  const T1 = 'studio:1c974ab0-0000-4000-8000-000000000001', T2 = 'studio:b43ae1fa-0000-4000-8000-000000000002'
  const FIX = path.join(__dirname, '..', 'fixtures', 'video')
  const clips = { '1c974ab0': fs.readFileSync(path.join(FIX, 'h3-take-121f.mp4')), b43ae1fa: fs.readFileSync(path.join(FIX, 'h3-take-106f.mp4')), '11111111': fs.readFileSync(path.join(FIX, 'h3-take-106f.mp4')) }
  const RX = /http:\/\/fsh\.local\/stream\/.*clips.*(1c974ab0|b43ae1fa|11111111)\.mp4/
  const serve = route => {
    const key = (RX.exec(decodeURIComponent(route.request().url())) || [])[1], clip = clips[key]
    const m = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range || '')
    const h = { 'accept-ranges': 'bytes', 'access-control-allow-origin': '*' }
    if (!m) return route.fulfill({ status: 200, contentType: 'video/mp4', headers: h, body: clip })
    const st = Number(m[1]), en = m[2] ? Math.min(Number(m[2]), clip.length - 1) : clip.length - 1
    return route.fulfill({ status: 206, contentType: 'video/mp4', headers: { ...h, 'content-range': `bytes ${st}-${en}/${clip.length}` }, body: clip.subarray(st, en + 1) })
  }
  const errors0 = PL.errors.length
  await page.setViewportSize({ width: 1600, height: 1000 })
  PL.frame = null
  await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false; window.__storage['filmSuite.shoot.dockTab'] = 'take'; if (window.__fake) { window.__fake.shootJobs = {}; window.__fake.shootSubmits = [] } })
  PL.shootLive = true
  await PL.install('full', {})
  await page.unroute(RX).catch(() => {}); await page.route(RX, serve)
  await PL.decideNoProject()
  // Two takes Hermes made (continuo_video_submit): listed by the ledger, in the feed with their files; /poll answers
  // each ready with its saved file (fake: polls >= 2 -> ready, saved_path C:/clips/<id8>.mp4).
  await page.evaluate(([t1, t2]) => {
    const S = window.__fake, now = Date.now() / 1000
    const row = (id, label, created, target) => ({ module: 'shoot', job_id: id, state: 'done', raw_state: 'ready', label, target_id: target, created_at: created, started_at: created + 2, finished_at: created + 130, error: null, by: 'hermes', result_name: null })
    S.shootJobs[t1] = { polls: 5, fail: false, prompt: 'He coils the rope on the pier', createdAt: now - 900, finishedAt: now - 770, state: 'done', error: null }
    S.shootJobs[t2] = { polls: 5, fail: false, prompt: 'He lays the rope down on the planks', createdAt: now - 600, finishedAt: now - 470, state: 'done', error: null }
    S.extraJobs = [row(t1, 'He coils the rope on the pier', now - 900, 'minimax-h3-t2v'), row(t2, 'He lays the rope down on the planks', now - 600, 'minimax-h3-t2v')]
    S.feedExtra = [t1, t2].map((id, i) => ({ kind: 'video', module: 'shoot', item_id: id, label: S.shootJobs[id].prompt, prompt: S.shootJobs[id].prompt, settings: { duration_seconds: 5, seed: 7 + i }, target_id: 'minimax-h3-t2v', finished_at: S.shootJobs[id].finishedAt, has_file: true, kept: false, kept_name: null, kept_at: null }))
  }, [T1, T2])
  await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 2601 }) }, PROJECT)
  await page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
  // Both takes adopted into the strip (the page's own wait signal), Take 2 the stage take.
  const strip = await page.waitForFunction(s => document.querySelectorAll(s + '[data-testid="fsh-strip"] [data-testid="fsh-take"][data-state="done"]').length === 2, SH, { timeout: 10000 }).then(() => true, () => false)
  const view = () => page.evaluate(s => {
    const q = sel => document.querySelector(s + sel)
    const v = q('[data-testid="fsh-video"]')
    const tcs = [...document.querySelectorAll(s + '[data-testid="fsh-timecode"]')].filter(e => e.getClientRects().length).map(e => e.textContent)
    return { showing: (q('[data-testid="fsh-showing"]') || { dataset: {} }).dataset.take || null, current: (q('[data-testid="fsh-take"].is-current') || { dataset: {} }).dataset.take || null,
      video: v ? { src: decodeURIComponent(v.currentSrc || v.src || ''), ready: v.readyState, t: v.currentTime, paused: v.paused, w: Math.round(v.getBoundingClientRect().width) } : null,
      tc: tcs, idle: Boolean(q('[data-testid="fsh-transport"]')), work: Boolean(q('[data-testid="fsh-work"]') && !q('[data-testid="fsh-work"]').hidden),
      toggle: q('[data-testid="fsh-work-toggle"]') ? [...q('[data-testid="fsh-work-toggle"]').querySelectorAll('button')].filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.dataset.view) : null }
  }, SH)
  // The first frame is drawn: the viewer's pixels (testsrc colour bars), not a black box.
  const firstFrame = async () => {
    const box = await page.$(SH + '[data-testid="fsh-video"]')
    if (!box) return null
    const { PNG } = require(require('module').createRequire(path.join(PL.NM, 'x.js')).resolve('pngjs'))
    const img = PNG.sync.read(await box.screenshot())
    let lit = 0, sum = 0
    for (let i = 0; i < img.data.length; i += 4) { const y = (img.data[i] + img.data[i + 1] + img.data[i + 2]) / 3; sum += y; if (y > 40) lit += 1 }
    const n = img.data.length / 4
    return { lit: Math.round(lit / n * 100), mean: Math.round(sum / n), w: img.width, h: img.height }
  }
  const ready = id8 => page.waitForFunction(([s, k]) => { const v = document.querySelector(s + '[data-testid="fsh-video"]'); return Boolean(v && decodeURIComponent(v.currentSrc || v.src || '').includes(k) && v.readyState >= 2 && Number.isFinite(v.duration) && v.duration > 0) }, [SH, id8], { timeout: 10000 }).then(() => true, () => false)

  const loaded2 = strip && await ready('b43ae1fa')
  const v0 = await view(), f0 = await firstFrame()
  PL.step(strip && v0.showing === 'Take 2' && v0.current === 'Take 2' && loaded2 && v0.video && v0.video.w > 400 && !v0.idle,
    `${at} 1 source: the page opens with the editor shown and Take 2 the stage take; the viewer holds Take 2's file, loaded ${JSON.stringify({ strip, loaded2, v0 })}`)
  PL.step(Boolean(f0 && f0.lit >= 50 && f0.mean > 40), `${at} 2 first frame: Take 2's first frame is drawn in the viewer (lit pixels >= 50 %), not black ${JSON.stringify(f0)}`)
  PL.step(JSON.stringify(v0.tc) === '["00:00:00:00 / 4 s 10 f"]', `${at} 3 duration: the total is Take 2's own length (106 f -> 4 s 10 f), not the shot's 5 s 04 f (Design change w39-p2-video (not a weakened check): the transport's total is the take's LENGTH (frames as "4 s 11 f"), the position stays SMPTE) ${JSON.stringify(v0.tc)}`)
  PL.step(v0.work && JSON.stringify(v0.toggle) === '["editor"]', `${at} 4 editor: the keyframe track stays open under the viewer (Show: Editor) ${JSON.stringify({ work: v0.work, toggle: v0.toggle })}`)
  await PL.shot('w26-player-take2-editor-1600')

  // Play (button) advances; Space on the player pauses and plays.
  let played = false, spaced = false
  if (loaded2) {
    await page.evaluate(s => { const v = document.querySelector(s + '[data-testid="fsh-video"]'); v.muted = true }, SH)
    await page.click(SH + '[data-testid="fsh-play"]')
    played = await page.waitForFunction(s => { const v = document.querySelector(s + '[data-testid="fsh-video"]'); const tc = document.querySelector(s + '[data-testid="fsh-timecode"]'); return v && !v.paused && v.currentTime > 0.2 && tc && !/^00:00:00:00 /.test(tc.textContent) }, SH, { timeout: 8000 }).then(() => true, () => false)
    await page.focus(SH + '[data-testid="fsh-player"]')
    await page.keyboard.press('Space')
    const paused = await page.waitForFunction(s => document.querySelector(s + '[data-testid="fsh-video"]').paused, SH, { timeout: 4000 }).then(() => true, () => false)
    const t0 = await page.evaluate(s => document.querySelector(s + '[data-testid="fsh-video"]').currentTime, SH)
    await page.keyboard.press('Space')
    spaced = paused && await page.waitForFunction(([s, t]) => { const v = document.querySelector(s + '[data-testid="fsh-video"]'); return !v.paused && v.currentTime !== t }, [SH, t0], { timeout: 6000 }).then(() => true, () => false)
    await page.keyboard.press('Space')
  }
  PL.step(played && spaced, `${at} 5 play: Play advances Take 2 (time and timecode move), Space pauses and plays it again ${JSON.stringify({ played, spaced, v: (await view()).video })}`)

  // Take 1 from the strip: its own file and length.
  await page.click(SH + `[data-testid="fsh-strip"] [data-testid="fsh-take"][data-job-id="${T1}"]`)
  const loaded1 = await ready('1c974ab0')
  const v1 = await view(), f1 = await firstFrame()
  PL.step(loaded1 && v1.showing === 'Take 1' && Boolean(f1 && f1.lit >= 50) && JSON.stringify(v1.tc) === '["00:00:00:00 / 5 s 01 f"]',
    `${at} 6 take 1: Take 1 picked in the strip shows its first frame and its own length (121 f -> 5 s 01 f) ${JSON.stringify({ loaded1, v1, f1 })}`)

  // Back to the editor with Take 1 on the stage: the viewer still holds Take 1 (Resolve: opening the timeline never
  // empties the viewer).
  await page.click(SH + '[data-testid="fsh-work-toggle"] [data-view="editor"]')
  await page.waitForFunction(s => { const w = document.querySelector(s + '[data-testid="fsh-work"]'); return w && !w.hidden }, SH, { timeout: 4000 }).catch(() => {})
  const v2 = await view()
  PL.step(v2.work && v2.video && /1c974ab0/.test(v2.video.src) && !v2.idle, `${at} 7 editor again: with the keyframe track open the viewer keeps Take 1 ${JSON.stringify(v2)}`)

  // A take generated on the page (MiniMax H3 Text, same viewer): it plays once done.
  const vp = require('./video-pick.cjs')(() => PL.page, SH)
  await page.click(SH + '[data-testid="fw-dock-tab-shot"]')
  await page.waitForSelector(SH + '[data-testid="fsh-prompt-input"]', { timeout: 4000 }).catch(() => {})
  await vp.pickTarget('minimax-h3-t2v')
  await page.fill(SH + '[data-testid="fsh-prompt-input"]', 'The ferry leaves the pier at dusk')
  await page.waitForFunction(s => !(e => e.disabled || e.getAttribute('aria-disabled') === 'true')(document.querySelector(s + '[data-testid="fsh-generate"]')), SH, { timeout: 8000 }).catch(() => {}) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
  await page.click(SH + '[data-testid="fsh-generate"]')
  const fresh = await page.waitForFunction(s => document.querySelectorAll(s + '[data-testid="fsh-strip"] [data-testid="fsh-take"][data-state="done"]').length === 3, SH, { timeout: 15000 }).then(() => true, () => false)
  const loaded3 = fresh && await ready('11111111')
  const v3 = await view(), f3 = await firstFrame()
  PL.step(fresh && loaded3 && v3.showing === 'Take 3' && Boolean(f3 && f3.lit >= 50) && JSON.stringify(v3.tc) === '["00:00:00:00 / 4 s 10 f"]', /* w39-p2-video: total = length (106 f) */
    `${at} 8 fresh take: a take generated on the page shows its first frame and its length once done ${JSON.stringify({ fresh, loaded3, v3, f3 })}`)
  await PL.shot('w26-player-fresh-take-1600')
  PL.step(PL.errors.length === errors0, `${at} 9: no page errors ${JSON.stringify(PL.errors.slice(errors0, errors0 + 3))}`)
  await page.unroute(RX).catch(() => {})
}
