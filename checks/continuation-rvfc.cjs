'use strict'

// Behaviour check: continuation presented-frame feedback via
// requestVideoFrameCallback. Helpers run through __filmSuiteTestHooks; the
// preview/timeline wiring is proven by mounting ContinuationTimeline in
// Chromium with a fake rest and an instrumented HTMLVideoElement. No source
// text is read, so the check is target-agnostic.

const assert = require('assert')
const { importCandidate, mount, runSuite } = require('./lib/mount.cjs')

const target = process.argv[2]
const { hooks } = importCandidate(target)

void runSuite('continuation RVFC behavior', async check => {
  const { continuationSeekTime, continuationPresentedFrame, requestContinuationPresentedFrame, createContinuationFrameRequester } = hooks

  await check('seek lands mid-frame and clamps to [0, maxFrame]', () => {
    assert.strictEqual(continuationSeekTime(0, 24, 239), 0.5 / 24)
    assert.strictEqual(continuationSeekTime(10, 24, 239), 10.5 / 24)
    assert.strictEqual(continuationSeekTime(999, 24, 239), 239.5 / 24)
    assert.strictEqual(continuationSeekTime(-5, 24, 239), 0.5 / 24)
  })
  await check('presented frame rounds media time and clamps', () => {
    assert.strictEqual(continuationPresentedFrame(10 / 24, 24, 239), 10)
    assert.strictEqual(continuationPresentedFrame(9.999999999 / 24, 24, 239), 10)
    assert.strictEqual(continuationPresentedFrame(999, 24, 239), 239)
  })
  await check('request seeks first, then registers RVFC and reports metadata.mediaTime', () => {
    const events = []
    let callback = null
    const video = {
      _t: 0,
      set currentTime(v) { events.push('currentTime'); this._t = v },
      get currentTime() { return this._t },
      requestVideoFrameCallback(fn) { events.push('requestVideoFrameCallback'); callback = fn; return 73 }
    }
    let presented = null
    assert.strictEqual(requestContinuationPresentedFrame(video, 10, 24, 239, v => { presented = v }), 73)
    assert.deepStrictEqual(events, ['currentTime', 'requestVideoFrameCallback'])
    assert.strictEqual(video.currentTime, 10.5 / 24)
    callback(0, { mediaTime: 12 / 24 })
    assert.deepStrictEqual(presented, { frame: 12, mediaTime: 0.5 })
  })
  await check('without RVFC the seek still happens and the request reports null', () => {
    const video = { currentTime: 0 }
    assert.strictEqual(requestContinuationPresentedFrame(video, 2, 24, 239, () => {}), null)
    assert.strictEqual(video.currentTime, 2.5 / 24)
  })
  const makeVideo = () => {
    let nextId = 1
    const callbacks = new Map(), cancelled = []
    return { currentTime: 0, callbacks, cancelled, requestVideoFrameCallback(cb) { const id = nextId++; callbacks.set(id, cb); return id }, cancelVideoFrameCallback(id) { cancelled.push(id) } }
  }
  await check('requester cancels the superseded callback and drops stale deliveries', () => {
    const requester = createContinuationFrameRequester()
    const video = makeVideo(), delivered = []
    const firstId = requester.request(video, 'source-a.mp4', 4, 24, 239, v => delivered.push(['a', v]))
    const first = video.callbacks.get(firstId)
    const secondId = requester.request(video, 'source-b.mp4', 8, 24, 239, v => delivered.push(['b', v]))
    const second = video.callbacks.get(secondId)
    assert.deepStrictEqual(video.cancelled, [firstId])
    first(0, { mediaTime: 4 / 24 })
    assert.deepStrictEqual(delivered, [])
    second(0, { mediaTime: 9 / 24 })
    assert.deepStrictEqual(delivered, [['b', { frame: 9, mediaTime: 9 / 24 }]])
    requester.cancel()
    assert.deepStrictEqual(video.cancelled, [firstId, secondId])
    second(0, { mediaTime: 10 / 24 })
    assert.strictEqual(delivered.length, 1)
  })
  await check('same-source re-requests also supersede the older callback', () => {
    const requester = createContinuationFrameRequester()
    const video = makeVideo(), delivered = []
    const older = video.callbacks.get(requester.request(video, 'same.mp4', 12, 24, 239, v => delivered.push(['older', v])))
    const newer = video.callbacks.get(requester.request(video, 'same.mp4', 18, 24, 239, v => delivered.push(['newer', v])))
    older(0, { mediaTime: 12 / 24 })
    assert.deepStrictEqual(delivered, [])
    newer(0, { mediaTime: 19 / 24 })
    assert.deepStrictEqual(delivered, [['newer', { frame: 19, mediaTime: 19 / 24 }]])
    requester.cancel()
  })

  // ---- mounted timeline ----------------------------------------------------
  const m = await mount(target, { classic: true })
  try {
    await m.page.evaluate(() => {
      window.__state.probe = { fps: 24, frame_count: 240, duration: 10, bytes: 1000 }
      window.__restOverride = async url => (url === '/media/probe' ? window.__state.probe : undefined)
      // Instrument every <video>: record seeks, RVFC registrations and cancellations.
      const times = new WeakMap()
      window.__seeks = []; window.__rvfc = []; window.__cancelled = []
      Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', {
        configurable: true,
        get() { return times.get(this) || 0 },
        set(v) { times.set(this, v); window.__seeks.push({ label: this.getAttribute('aria-label'), t: v }) }
      })
      let id = 0
      HTMLVideoElement.prototype.requestVideoFrameCallback = function (cb) { id += 1; window.__rvfc.push({ id, label: this.getAttribute('aria-label'), cb }); return id }
      HTMLVideoElement.prototype.cancelVideoFrameCallback = function (cid) { window.__cancelled.push(cid) }
      const R = window.__React
      window.__renderTest(R.createElement(window.__hooks.ContinuationTimeline, {
        source: 'C:/clips/a.mp4', approvedRoots: ['C:/clips'], preparing: false, playing: false,
        onPrepare() {}, onPlay() {}, onRangeChange() {}
      }))
    })
    await m.page.waitForSelector('video[aria-label="OUT presented-frame preview"]', { timeout: 10000 })
    const frames = () => m.page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[role="slider"][aria-label$="frame"]')].map(s => [s.getAttribute('aria-label'), Number(s.getAttribute('aria-valuenow'))])))

    await check('the timeline probes metadata via /media/probe and never asks for /media/frame', async () => {
      const urls = (await m.sentRequests()).map(r => r.url)
      assert.ok(urls.includes('/media/probe'))
      assert.ok(!urls.some(u => u.startsWith('/media/frame')))
      assert.equal((await m.sentRequests()).find(r => r.url === '/media/probe').body.path, 'C:/clips/a.mp4')
    })
    await check('IN and OUT previews are muted, preloaded videos of the source stream', async () => {
      const videos = await m.page.evaluate(() => [...document.querySelectorAll('video')].map(v => ({ label: v.getAttribute('aria-label'), src: v.getAttribute('src'), preload: v.getAttribute('preload'), muted: v.muted })))
      const stream = hooks.mediaStreamUrl('C:/clips/a.mp4')
      assert.deepEqual(videos.map(v => v.label), ['IN presented-frame preview', 'OUT presented-frame preview'])
      for (const v of videos) {
        assert.equal(v.src, stream)
        assert.equal(v.preload, 'auto')
        assert.equal(v.muted, true)
      }
    })
    await check('each preview seeks to the mid-frame of its requested frame and registers RVFC', async () => {
      const f = await frames()
      const seeks = await m.page.evaluate(() => window.__seeks)
      const rvfc = await m.page.evaluate(() => window.__rvfc.map(({ id, label }) => ({ id, label })))
      for (const [label, frame] of [['IN', f['In frame']], ['OUT', f['Out frame']]]) {
        const name = `${label} presented-frame preview`
        assert.ok(seeks.some(s => s.label === name && s.t === continuationSeekTime(frame, 24, 239)), `${label} seek`)
        assert.ok(rvfc.some(r => r.label === name), `${label} RVFC`)
      }
      assert.match(await m.renderedText(), new RegExp(`Requested ${f['Out frame']} `))
    })
    await check('the presented frame from metadata.mediaTime replaces the requested label', async () => {
      await m.page.evaluate(() => { const r = window.__rvfc.filter(x => x.label === 'OUT presented-frame preview').at(-1); r.cb(0, { mediaTime: 200 / 24 }) })
      await m.page.waitForFunction(() => /Presented 200 /.test(document.body.innerText))
      assert.match(await m.renderedText(), /Presented 200 · .* · 8\.333333 s/)
    })
    await check('moving the IN handle re-requests and cancels the superseded callback', async () => {
      const before = await m.page.evaluate(() => ({ rvfc: window.__rvfc.length, cancelled: window.__cancelled.length }))
      const inFrame = (await frames())['In frame']
      await m.page.locator('[role="slider"][aria-label="In frame"]').focus()
      await m.page.keyboard.press('ArrowRight')
      await m.page.waitForFunction(n => window.__rvfc.length > n, before.rvfc)
      const after = await m.page.evaluate(() => ({ seeks: window.__seeks, cancelled: window.__cancelled.length }))
      const next = (await frames())['In frame']
      assert.equal(next, inFrame + 1)
      assert.ok(after.seeks.some(s => s.label === 'IN presented-frame preview' && s.t === continuationSeekTime(next, 24, 239)))
      assert.ok(after.cancelled > before.cancelled, 'cleanup cancels the previous RVFC')
    })
    await check('no runtime errors', () => assert.deepEqual(m.errors, []))
  } finally { await m.close() }
})
