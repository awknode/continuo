'use strict'
// Film Suite page-live section PUSH (run alone with --only push).
// Weg A1 (the push-event design section 3b): plugin push events, the
// safety-net polling in event mode, no polling in hidden modules, and the
// automatic fallback to today's polling. Every claim is a counted request on
// the fake backend (window.__fake.calls / callAt, per route, 20 s windows).
// Baseline (before Weg A1, same harness, 20 s): Image open 231 req/min,
// Shoot open 498 req/min.
module.exports = PL => async () => {
  const IM = '[data-slot="image"] '
  const WINDOW_MS = 20_000
  const route = url => String(url).split('?')[0]
  const mark = () => PL.page.evaluate(() => Date.now())
  const callsSince = (t0, t1) => PL.page.evaluate(([t0, t1]) => {
    const S = window.__fake, out = {}
    S.calls.forEach((url, i) => { const at = S.callAt[i]; if (at >= t0 && (t1 == null || at < t1)) { const r = String(url).split('?')[0]; out[r] = (out[r] || 0) + 1 } })
    return out
  }, [t0, t1 == null ? null : t1])
  const firstCallAfter = (name, t0) => PL.page.evaluate(([name, t0]) => {
    const S = window.__fake
    for (let i = 0; i < S.calls.length; i += 1) if (S.callAt[i] >= t0 && String(S.calls[i]).split('?')[0] === name) return S.callAt[i] - t0
    return null
  }, [name, t0])
  const total = counts => Object.values(counts).reduce((a, b) => a + b, 0)
  const perMin = n => Math.round(n * 60_000 / WINDOW_MS)
  const measure = async () => { await PL.page.waitForTimeout(2000); const t0 = await mark(); await PL.page.waitForTimeout(WINDOW_MS); return callsSince(t0, t0 + WINDOW_MS) }
  const within = (n, expected, tol = 0.2) => n >= expected * (1 - tol) && n <= expected * (1 + tol)
  const open = async (events, liveMode = null) => {
    PL.frame = null
    await PL.page.setViewportSize({ width: 1600, height: 1000 })
    await PL.page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = liveMode; PL.pushEvents = events
    await PL.install('full')
    await PL.page.waitForSelector(IM + '[data-testid="fim-model"][data-source="catalog"]', { timeout: 8000 }).catch(() => {})
    if (events) await PL.page.waitForFunction(() => window.__fake.pings >= 1 && (window.__emitted || []).some(e => e.name === 'hello'), null, { timeout: 5000 }).catch(() => {})
  }
  const toModule = async name => { await PL.page.click(`[data-seg="${name}"]`); await PL.page.waitForTimeout(300) }

  // (a) A backend before the restart: /events/ping answers 404, every poller
  // keeps today's rate, the hidden Image module still polls.
  await open(false)
  const oldImage = await measure()
  const pings = await PL.page.evaluate(() => window.__fake.pings)
  PL.step(pings === 1 && !oldImage['/events/ping'], `PUSH a: an old backend is asked once (/events/ping 404) and never again (${pings} pings)`)
  // Designed rates of today's pollers in 20 s: actions every 350 ms, state every
  // 1.5 s (+ a publish after renders), jobs every 4 s, media every 20 s.
  PL.step(within(oldImage['/image/bridge/actions'] || 0, WINDOW_MS / 350) && (oldImage['/image/bridge/state'] || 0) >= Math.floor(WINDOW_MS / 1500 * 0.8) && within(oldImage['/jobs/list'] || 0, WINDOW_MS / 4000, 0.4) && (oldImage['/media/feed'] || 0) >= 1,
    `PUSH a: old backend, Image open: every route at today's rate ${JSON.stringify(oldImage)}`)
  PL.step(within(perMin(total(oldImage)), 231), `PUSH a: old backend, Image open: ${perMin(total(oldImage))} req/min (before Weg A1: 231, ±20 %)`)
  await toModule('shoot')
  const oldShoot = await measure()
  PL.step(within(oldShoot['/image/bridge/actions'] || 0, WINDOW_MS / 350) && within(oldShoot['/music/bridge/actions'] || 0, WINDOW_MS / 350) && (oldShoot['/music/bridge/state'] || 0) >= Math.floor(WINDOW_MS / 750 * 0.8),
    `PUSH a: old backend, Shoot open: the hidden Image and Music bridges poll as today ${JSON.stringify(oldShoot)}`)
  PL.step(within(perMin(total(oldShoot)), 498), `PUSH a: old backend, Shoot open: ${perMin(total(oldShoot))} req/min (before Weg A1: 498, ±20 %)`)

  // (b) Event mode, Image open and idle.
  await open(true, 'kj')
  const evImage = await measure()
  console.log(`note: PUSH req/min: old backend Image ${perMin(total(oldImage))}, Shoot ${perMin(total(oldShoot))}; event mode Image ${perMin(total(evImage))} ${JSON.stringify(evImage)}`)
  // Contract (section 3b, revised): heartbeat 15 s (agent freshness 20 s),
  // jobs 30 s, media 60 s; < 15 req/min besides the action net. Lane w11-fixb M-202 (the suite
  // bridge's rule): the action net is 2 s (the agent waits 4 s for the ack; 10 s withdrew actions).
  const hb = evImage['/image/bridge/state'] || 0
  const besides = (counts, nets) => total(counts) - nets.reduce((a, r) => a + (counts[r] || 0), 0)
  PL.step(hb <= Math.ceil(WINDOW_MS / 15_000) + 1 && within(evImage['/image/bridge/actions'] || 0, WINDOW_MS / 2_000) && (evImage['/jobs/list'] || 0) <= 2 && (evImage['/media/feed'] || 0) <= 1 && !evImage['/events/ping'],
    `PUSH b: event mode, Image idle: heartbeat 15 s, actions 2 s, jobs 30 s, media 60 s ${JSON.stringify(evImage)}`)
  PL.step(perMin(besides(evImage, ['/image/bridge/actions'])) < 15, `PUSH b: event mode, Image idle: ${perMin(besides(evImage, ['/image/bridge/actions']))} req/min besides the 2 s action net (< 15)`)

  // (c) Event mode, Shoot open: the hidden Image and Music modules keep the
  // 15 s heartbeat that lets the agent see them as connected (backend
  // freshness 20 s) and, since M-202 (lane w11-fixb), the 2 s action net
  // (an action whose push never arrives was withdrawn after 4 s / 3 s).
  await toModule('shoot')
  const evShoot = await measure()
  console.log(`note: PUSH req/min: event mode Shoot ${perMin(total(evShoot))} ${JSON.stringify(evShoot)}`)
  const beats = [evShoot['/image/bridge/state'] || 0, evShoot['/music/bridge/state'] || 0]
  const nets = ['/image/bridge/actions', '/music/bridge/actions']
  PL.step(nets.every(r => within(evShoot[r] || 0, WINDOW_MS / 2_000)) && beats[0] >= 1 && beats.every(n => n <= Math.ceil(WINDOW_MS / 15_000) + 1) && perMin(besides(evShoot, nets)) < 15,
    `PUSH c: event mode, Shoot open: hidden Image and Music poll actions every 2 s and keep the 15 s heartbeat; ${perMin(besides(evShoot, nets))} req/min besides the action nets ${JSON.stringify(evShoot)}`)

  // (d) An agent action for the hidden Image pane: the push hint reads it at once.
  const seedAck = await PL.page.evaluate(async () => {
    const B = window.__fake.bridge
    const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
    const now = Date.now() / 1000
    B.pending.push({ schema: 'studio.image-ui-action/1', action_id: id, window_id: B.window, action: 'set_seed', payload: { seed: 4242 }, expected_revision: null, context_key: B.state.context_key, created_at: now, expires_at: now + 30 })
    const t0 = Date.now()
    window.__emit('bridge.action', { surface: 'image', window_id: B.window, action_id: id })
    for (let i = 0; i < 60; i += 1) { if (B.acks[id]) return { t0, ack: B.acks[id], ms: Date.now() - t0 }; await new Promise(r => setTimeout(r, 50)) }
    return { t0, ack: null }
  })
  const readMs = await firstCallAfter('/image/bridge/actions', seedAck.t0)
  PL.step(readMs != null && readMs <= 300 && seedAck.ack && seedAck.ack.ok === true, `PUSH d: bridge.action for the hidden Image pane: actions read after ${readMs} ms (<= 300), acknowledged ok after ${seedAck.ms} ms`)

  // (e) jobs.changed re-reads the jobs list at once.
  const tJobs = await PL.page.evaluate(() => { const t0 = Date.now(); window.__emit('jobs.changed', { job_ids: ['studio:clip-running'], reason: 'state' }); return t0 })
  await PL.page.waitForTimeout(400)
  const jobsMs = await firstCallAfter('/jobs/list', tJobs)
  PL.step(jobsMs != null && jobsMs <= 300, `PUSH e: jobs.changed re-reads the jobs list after ${jobsMs} ms (<= 300)`)

  // (f) A running image job: preview reads follow preview.frame; 2 s without
  // one, the timer reads every 1 s.
  await toModule('image')
  await PL.page.evaluate(() => { window.__fake.holdAll = true })
  await PL.page.fill(IM + 'textarea[aria-label="Prompt"]', 'a harbour crane at dusk')
  await PL.page.click(IM + '[data-testid="fim-generate"]')
  await PL.page.waitForFunction(() => (window.__fake.liveCalls || []).length >= 1, null, { timeout: 8000 }).catch(() => {})
  const jobId = await PL.page.evaluate(() => Object.keys(window.__fake.runs).pop())
  await PL.page.waitForTimeout(600)
  const frames = []
  for (let i = 0; i < 4; i += 1) {
    const t = await PL.page.evaluate(job => { const t0 = Date.now(); window.__emit('preview.frame', { image_producer_job_id: job, prompt_id: 'p', rev: 16, state: 'running' }); return t0 }, jobId)
    await PL.page.waitForTimeout(400)
    frames.push(await firstCallAfter('/image/preview/live', t))
  }
  PL.step(frames.every(ms => ms != null && ms <= 300), `PUSH f: every preview.frame reads the live picture within 300 ms ${JSON.stringify(frames)}`)
  const quiet0 = await mark()
  await PL.page.waitForTimeout(5200)
  const quietReads = await PL.page.evaluate(t0 => window.__fake.calls.map((u, i) => [String(u).split('?')[0], window.__fake.callAt[i]]).filter(([u, at]) => u === '/image/preview/live' && at >= t0).map(([, at]) => at - t0), quiet0)
  const gaps = quietReads.slice(1).map((v, i) => v - quietReads[i])
  PL.step(quietReads.length >= 3 && quietReads.length <= 6 && quietReads[0] >= 1200 && gaps.every(g => g >= 800 && g <= 1400),
    `PUSH f: no frame event for 2 s while running: preview reads resume every 1 s ${JSON.stringify(quietReads)}`)

  // (g) No event at all for 10 s while a job runs: push counts as lost and
  // every poller falls back to today's rate.
  const lastEvent = await PL.page.evaluate(() => Math.max(...(window.__emitted || []).map(e => e.at)))
  const now = await mark()
  await PL.page.waitForTimeout(Math.max(0, lastEvent + 11_500 - now))
  const lost0 = await mark()
  await PL.page.waitForTimeout(3000)
  const lost = await callsSince(lost0, lost0 + 3000)
  PL.step((lost['/image/bridge/actions'] || 0) >= 6 && (lost['/image/preview/live'] || 0) >= 7, `PUSH g: 10 s without an event during a run: fast polling again (3 s) ${JSON.stringify(lost)}`)

  await PL.page.evaluate(() => { window.__fake.holdAll = false })
  await PL.page.waitForTimeout(500)
  PL.pushEvents = false; PL.liveMode = null
}
