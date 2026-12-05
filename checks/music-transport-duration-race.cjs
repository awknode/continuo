'use strict'

// Behaviour check: music transport duration race and the bounded media
// fallback. The transition runs through __filmSuiteTestHooks; the fallback is
// proven by mounting MusicTimeline in Chromium where the hermes-media stream
// cannot load. No source text is read, so the check is target-agnostic.

const assert = require('assert')
const { importCandidate, mount, runSuite } = require('./lib/mount.cjs')

const target = process.argv[2]
const { hooks } = importCandidate(target)

void runSuite('music transport duration race', async check => {
  const transition = hooks.musicTransportTransition
  const ownsSource = (state, token) => state.sourceToken === token
  const initial = { status: 'loading_metadata', sourceToken: 4, mediaDuration: null, logicalTransportTime: 0, ready: false, playing: false, errorCode: null }

  // Chromium/Electron may publish loadedmetadata before a valid duration is
  // available. That is loading, not a terminal invalid-media diagnosis.
  let pending
  await check('loadedmetadata with a zero duration stays loading', () => {
    pending = transition(initial, { type: 'loadedmetadata', sourceToken: 4, mediaDuration: 0, evidenceDuration: 158.788 }, { ownsSource })
    assert.strictEqual(pending.status, 'loading_metadata')
    assert.strictEqual(pending.errorCode, null)
    assert.strictEqual(pending.ready, false)
  })
  await check('canplay with the real duration becomes ready_paused', () => {
    const ready = transition(pending, { type: 'canplay', sourceToken: 4, mediaDuration: 158.788209, evidenceDuration: 158.788 }, { ownsSource })
    assert.strictEqual(ready.status, 'ready_paused')
    assert.strictEqual(ready.ready, true)
    assert.strictEqual(ready.mediaDuration, 158.788209)
  })
  await check('a duration far from the evidence is media_mismatch', () => {
    const mismatch = transition(initial, { type: 'canplay', sourceToken: 4, mediaDuration: 150, evidenceDuration: 158.788 }, { ownsSource })
    assert.strictEqual(mismatch.errorCode, 'media_mismatch')
  })

  const timeline = (dataUrl) => async () => {
    window.__fetches = []
    const realFetch = window.fetch
    window.fetch = (...a) => { window.__fetches.push(String(a[0])); return realFetch(...a) }
    // w39-p4-sdk / w39-p4-fix: the second try reads the proxy through the Hermes SDK (ctx.files.readDataUrl) when it
    // lies in a folder the artist granted Continuo; here C:/proxy is granted. The disk behind the door is the
    // fixture's readFileDataUrl; window.__readCalls records each read the door makes (absolute path).
    window.__readCalls = []
    window.__grants.push({ id: 'grant-proxy', name: 'proxy', path: 'C:/proxy' })
    // The host types pictures only: a sound reads as application/octet-stream (plugin-files-ops.ts), so the disk
    // answers that and the product must retype it by extension before <audio> gets it.
    window.hermesDesktop.readFileDataUrl = async p => { window.__readCalls.push(p); return dataUrl.replace(/^data:audio\/wav;/, 'data:application/octet-stream;') }
    const R = window.__React
    window.__renderTest(R.createElement(window.__hooks.MusicTimeline, {
      source: 'C:/private/fallback.wav',
      analysis: { proxy_path: 'C:/proxy/fallback.wav', decoded_audio: { duration_seconds: 20 }, beats: [], downbeats: [], sections: [], accents: [] },
      peaks: { peaks: [], buckets_per_sec: 1 }, selection: { start: 0, end: 10 }, approvedRoots: [],
      onPickTrack() {}, onAnalysis() {}, onPeaks() {}, onSelection() {}, onInsertTimestamp() {}, onAddKeyframe() {}
    }))
  }
  const audioSrc = m => m.page.evaluate(() => [...document.querySelectorAll('audio')].map(a => a.getAttribute('src') || ''))

  {
    const m = await mount(target, { classic: true })
    try {
      const dataUrl = 'data:audio/wav;base64,ZmFrZS13YXY='
      await m.page.evaluate(`(${timeline.toString()})(${JSON.stringify(dataUrl)})()`)
      await m.page.waitForFunction(() => window.__readCalls.length > 0, null, { timeout: 10000 })
      await check('an unplayable proxy falls back through the SDK folder door (ctx.files.readDataUrl in its granted folder)', async () => {
        assert.deepEqual(await m.page.evaluate(() => window.__readCalls), ['C:/proxy/fallback.wav'])
        assert.deepEqual(await m.page.evaluate(() => window.__fileReads), [{ folder: 'grant-proxy', rel: 'fallback.wav' }])
      })
      await check('the data URL becomes the one playback source', async () => {
        await m.page.waitForFunction(d => [...document.querySelectorAll('audio')].some(a => a.getAttribute('src') === d), dataUrl)
        assert.deepEqual(await audioSrc(m), [dataUrl])
      })
      await check('the fallback is attempted once per proxy and never fetches hermes-media', async () => {
        await m.page.waitForTimeout(800)
        assert.equal((await m.page.evaluate(() => window.__readCalls)).length, 1)
        assert.equal((await m.page.evaluate(() => window.__fileReads)).length, 1)
        assert.deepEqual(await m.page.evaluate(() => window.__fetches), [])
      })
      await check('no runtime errors', () => assert.deepEqual(m.errors, []))
    } finally { await m.close() }
  }
  {
    const m = await mount(target, { classic: true })
    try {
      await m.page.evaluate(`(${timeline.toString()})("data:text/html;base64,PGI+")()`)
      await m.page.waitForFunction(() => window.__readCalls.length > 0, null, { timeout: 10000 })
      await m.page.waitForTimeout(500)
      await check('a non-audio data URL is never used as playback source', async () => {
        assert.ok((await audioSrc(m)).every(src => !src.startsWith('data:')))
      })
    } finally { await m.close() }
  }
})
