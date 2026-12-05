'use strict'

// Behaviour check: Music Map phase 2 (neutral evidence import + map resolve).
// musicProjectRef runs through __filmSuiteTestHooks; the load/identity/
// diagnostic flow is exercised on the mounted Shoot pane in Chromium with a
// fake rest that can hold individual responses. No source text is read, so
// the check is target-agnostic.

const assert = require('assert')
const { importCandidate, mount, enterShoot, runSuite } = require('./lib/mount.cjs')

const target = process.argv[2]
const { hooks } = importCandidate(target)
const HASH_A = 'a'.repeat(64)
const HASH_B = 'b'.repeat(64)
const HASH_C = 'c'.repeat(64)
const MAP_A = 'd'.repeat(64)
const PROJECT_ID = 'prj_' + '1'.repeat(32)
const TRACK_A = 'C:\\music\\track-A.wav'
const TRACK_B = 'C:\\music\\track-B.wav'

// window.__state: scope/revision of the resolved map, importFail, hold sets
// (analyze/resolve) and the per-track sha.
const musicRest = new Function('url', 'opts', `
  const S = window.__state
  const b = (opts && opts.body) || {}
  const hold = (name, value) => S.hold && S.hold[name] ? new Promise(res => { (S.held = S.held || []).push({ name, path: b.path, release: () => res(value) }) }) : value
  if (url === '/projects/open-recent') return { project: { project_id: '${PROJECT_ID}', name: 'Score', directory: 'C:\\\\private\\\\project', revision: 1, manifest: { project_id: '${PROJECT_ID}', name: 'Score', revision: 1 } }, shoot: { revision: 1, state: { musicTrack: '${TRACK_A.replace(/\\/g, '\\\\\\\\')}', approvedRoots: ['C:\\\\music'] } } }
  if (url === '/projects/state') return { revision: 2 }
  // fs-inout (E18): opening a song is /music/open (the stored analysis of this content comes with it; nothing is analysed).
  if (url === '/music/open') return hold('analyze', ((a) => ({ ok: true, track_sha256: a.source_sha256, duration: 30, proxy_path: a.proxy_path, peaks: [], buckets_per_sec: 1, analysed: true, analysis: a, engines: [], default_engine: 'librosa' }))({ source_sha256: /track-B/.test(b.path) ? '${HASH_C}' : '${HASH_A}', proxy_path: 'proxy/a.wav', decoded_audio: { duration_seconds: 30 }, beats: [], downbeats: [], sections: [], accents: [] }))
  if (url === '/music/peaks') return { peaks: [], buckets_per_sec: 1 }
  if (url === '/music/evidence/import-v6') return S.importFail ? { ok: false, reason_code: 'music_state_unavailable' } : { ok: true, evidence_id: '${HASH_B}' }
  if (url === '/music/map/resolve') return hold('resolve', { ok: true, map: { map_id: '${MAP_A}', interpretation: { scope: S.scope || { kind: 'scratch' }, revision: S.revision === undefined ? 3 : S.revision } } })
`)
const musicReqs = m => m.sentRequests().then(rs => rs.filter(r => r.url.startsWith('/music/') && !r.url.startsWith('/music/bridge')))
const diagnostic = m => m.page.evaluate(() => (document.body.innerText.match(/Evidence [^\n]*|Music Map unavailable/) || [''])[0])

async function openMusic(state, options = {}) {
  const m = await mount(target, { classic: true, seed: { console: { musicTrack: TRACK_A, approvedRoots: ['C:\\music'] } }, rest: musicRest, ...options })
  await m.page.evaluate(s => Object.assign(window.__state, s), state)
  if (!options.session) await enterShoot(m)
  else await m.page.waitForSelector('textarea', { timeout: 10000 })
  await m.page.getByRole('button', { name: 'Music', exact: true }).first().click()
  return m
}

void runSuite('music map phase 2', async check => {
  await check('musicProjectRef sends only the project id', () => {
    assert.deepEqual(JSON.parse(JSON.stringify(hooks.musicProjectRef({ project_id: PROJECT_ID, directory: 'C:\\private' }))), { project_id: PROJECT_ID })
    assert.strictEqual(hooks.musicProjectRef({ project_id: '' }), null)
    assert.strictEqual(hooks.musicProjectRef(null), null)
  })

  for (const [label, scope, revision, expected] of [
    ['Scratch', { kind: 'scratch' }, 3, 'Scratch r3'],
    ['Default', { kind: 'default' }, 0, 'Default']
  ]) {
    const m = await openMusic({ scope, revision })
    try {
      await m.page.waitForFunction(() => /Evidence |Music Map unavailable/.test(document.body.innerText), null, { timeout: 10000 })
      await check(`${label} scope: identity line shows evidence, interpretation and map ids only`, async () => {
        assert.equal(await diagnostic(m), `Evidence ${HASH_B.slice(0, 8)} · Interpretation ${expected} · Map ${MAP_A.slice(0, 8)}`)
      })
      if (label === 'Scratch') {
        await check('analysis result drives one import (by source_sha256) then one resolve (by evidence_id)', async () => {
          const reqs = await musicReqs(m)
          const urls = reqs.map(r => r.url)
          assert.equal(urls.filter(u => u === '/music/evidence/import-v6').length, 1)
          assert.equal(urls.filter(u => u === '/music/map/resolve').length, 1)
          // fs-inout: the stored analysis comes with /music/open (was /music/analyze); never an analysis job on open.
          assert.ok(urls.indexOf('/music/open') >= 0 && urls.indexOf('/music/open') < urls.indexOf('/music/evidence/import-v6'))
          assert.equal(urls.filter(u => u === '/music/analyze' || u === '/music/analyse/start').length, 0)
          assert.ok(urls.indexOf('/music/evidence/import-v6') < urls.indexOf('/music/map/resolve'))
          assert.deepEqual(reqs.find(r => r.url === '/music/evidence/import-v6').body, { track_sha256: HASH_A })
          assert.deepEqual(reqs.find(r => r.url === '/music/map/resolve').body, { track_sha256: HASH_A, evidence_id: HASH_B })
        })
        await check('the diagnostic never renders a path, directory or provider detail', async () => {
          const line = await diagnostic(m)
          assert.doesNotMatch(line, /[A-Z]:\\|\/|directory|provider|model|catalog|route|proxy/i)
        })
      }
      await check(`${label}: no runtime errors`, () => assert.deepEqual(m.errors, []))
    } finally { await m.close() }
  }

  {
    const m = await openMusic({ scope: { kind: 'default' }, revision: 1 })
    try {
      await check('an invalid map (default scope with a revision) is reported as Music Map unavailable', async () => {
        await m.page.waitForFunction(() => /Music Map unavailable/.test(document.body.innerText), null, { timeout: 10000 })
      })
    } finally { await m.close() }
  }

  {
    const m = await openMusic({ scope: { kind: 'project', project_id: PROJECT_ID }, revision: 4 }, { session: JSON.stringify({ kind: 'project', project_id: PROJECT_ID }) })
    try {
      await m.page.waitForFunction(() => /Evidence /.test(document.body.innerText), null, { timeout: 10000 })
      await check('project scope: resolve carries an id-only project_ref; nothing private is sent', async () => {
        const resolve = (await musicReqs(m)).find(r => r.url === '/music/map/resolve').body
        assert.deepEqual(resolve.project_ref, { project_id: PROJECT_ID })
        assert.ok(!JSON.stringify(resolve).includes('private'))
        assert.match(await diagnostic(m), /Interpretation Project r4/)
      })
    } finally { await m.close() }
  }

  {
    const m = await openMusic({ importFail: true })
    try {
      await m.page.waitForFunction(() => /Music Map unavailable/.test(document.body.innerText), null, { timeout: 10000 })
      await check('a neutral-route failure leaves the analysed timeline intact', async () => {
        // Changed by w25-audio2 item 6 (P1 VID-154): opening a song writes no range (it gave a fresh Sample film 0-20 s and
        // 10 keyframes); the analysed timeline stays intact, its selection stays the artist's (none here).
        await m.page.waitForFunction(() => window.__storage.console && 'musicSelection' in window.__storage.console, null, { timeout: 10000 })
        const s = (await m.storage()).console
        assert.equal(s.musicSelection, null)
        assert.match(await m.renderedText(), /track-A\.wav/)
        assert.ok(!(await musicReqs(m)).some(r => r.url === '/music/map/resolve'))
      })
    } finally { await m.close() }
  }

  {
    const m = await openMusic({ hold: { resolve: true } })
    try {
      await m.page.waitForFunction(() => (window.__state.held || []).some(h => h.name === 'resolve'), null, { timeout: 10000 })
      await m.page.evaluate(() => { window.__state.hold = { analyze: true }; window.__picked = ['C:\\music\\track-B.wav'] })
      await m.page.getByRole('button', { name: 'Change track', exact: true }).click()
      await m.page.waitForFunction(() => (window.__state.held || []).some(h => h.name === 'analyze' && /track-B/.test(h.path)), null, { timeout: 10000 })
      await check('choosing a track sends no neutral-map request by itself', async () => {
        const reqs = await musicReqs(m)
        assert.equal(reqs.filter(r => r.url === '/music/evidence/import-v6').length, 1, 'only the original track was imported')
      })
      await check('a late map for the previous track is dropped after a track switch', async () => {
        await m.page.evaluate(() => window.__state.held.find(h => h.name === 'resolve').release())
        await m.page.waitForTimeout(600)
        assert.equal(await diagnostic(m), '')
      })
      await check('the new track imports with its own hash once its analysis lands', async () => {
        await m.page.evaluate(() => { window.__state.hold = {}; window.__state.held.find(h => h.name === 'analyze').release() })
        await m.page.waitForFunction(() => /Evidence /.test(document.body.innerText), null, { timeout: 10000 })
        const imports = (await musicReqs(m)).filter(r => r.url === '/music/evidence/import-v6').map(r => r.body.track_sha256)
        assert.deepEqual(imports, [HASH_A, HASH_C])
      })
    } finally { await m.close() }
  }

  {
    const m = await openMusic({})
    try {
      await m.page.waitForFunction(() => /Evidence /.test(document.body.innerText), null, { timeout: 10000 })
      await m.page.evaluate(() => { window.__picked = ['C:\\music\\track-B.wav'] })
      await m.page.getByRole('button', { name: /Change track|Choose track/ }).first().click()
      await m.page.waitForFunction(() => window.__requests.filter(r => r.url === '/music/evidence/import-v6').length === 2, null, { timeout: 10000 })
      await m.page.waitForTimeout(500)
      await check('the current analysis/peaks handlers ignore a result for the previous track', async () => {
        const before = await m.page.evaluate(() => JSON.stringify([window.__storage.console.musicTrack, window.__storage.console.musicSelection, window.__storage.console.durationText, document.body.innerText.match(/Selection [0-9.]+ s|Evidence [^\n]*/g)]))
        const called = await m.page.evaluate(trackA => {
          // The live MusicTimeline props are the Shoot handlers of the current render.
          const audio = document.querySelector('audio[aria-label="Music playback"]')
          const key = Object.keys(audio).find(k => k.startsWith('__reactFiber$'))
          let fiber = audio[key]
          while (fiber && !(fiber.memoizedProps && typeof fiber.memoizedProps.onAnalysis === 'function')) fiber = fiber.return
          if (!fiber) return false
          fiber.memoizedProps.onAnalysis({ source_sha256: 'e'.repeat(64), duration: 8, decoded_audio: { duration_seconds: 8 }, beats: [], downbeats: [], sections: [], accents: [] }, trackA)
          fiber.memoizedProps.onPeaks({ peaks: [1], buckets_per_sec: 1 }, trackA)
          return true
        }, TRACK_A)
        assert.ok(called, 'MusicTimeline handlers found')
        await m.page.waitForTimeout(800)
        const after = await m.page.evaluate(() => JSON.stringify([window.__storage.console.musicTrack, window.__storage.console.musicSelection, window.__storage.console.durationText, document.body.innerText.match(/Selection [0-9.]+ s|Evidence [^\n]*/g)]))
        assert.equal(after, before)
        assert.ok(!(await musicReqs(m)).some(r => r.url === '/music/evidence/import-v6' && r.body.track_sha256 === 'e'.repeat(64)), 'no neutral load for the stale track')
      })
    } finally { await m.close() }
  }

  // KNOWN PRODUCT ISSUE (expected failure, reported, not fixed in Stage 1 which
  // must not change product behaviour): MusicTimeline's in-flight analyze()
  // calls the onAnalysis closure of the render that started it, so a late
  // analysis of track A still lands after the artist switched to track B.
  // This block FAILS if the issue gets fixed, so the xfail is removed then.
  {
    const m = await openMusic({ hold: { analyze: true } })
    try {
      await m.page.waitForFunction(() => (window.__state.held || []).some(h => h.name === 'analyze'), null, { timeout: 10000 })
      await m.page.evaluate(() => { window.__state.hold = {}; window.__picked = ['C:\\music\\track-B.wav'] })
      await m.page.getByRole('button', { name: /Change track|Choose track/ }).first().click()
      await m.page.waitForFunction(() => /Evidence /.test(document.body.innerText), null, { timeout: 10000 })
      await m.page.evaluate(() => window.__state.held[0].release())
      await m.page.waitForTimeout(800)
      const imports = (await musicReqs(m)).filter(r => r.url === '/music/evidence/import-v6').map(r => r.body.track_sha256)
      const fixed = imports.length === 1 && imports[0] === HASH_C
      if (fixed) await check('xfail resolved: late previous-track analysis is now ignored end-to-end; remove the xfail', () => assert.fail('known issue no longer reproduces'))
      else console.log('xfail: late analysis of the previous track still lands after a track switch (stale onAnalysis closure in MusicTimeline.analyze)')
      assert.equal((await m.storage()).console.musicTrack, TRACK_B)
    } finally { await m.close() }
  }

  {
    const m = await openMusic({ hold: { resolve: true } }, { session: JSON.stringify({ kind: 'project', project_id: PROJECT_ID }) })
    try {
      await m.page.waitForFunction(() => (window.__state.held || []).some(h => h.name === 'resolve'), null, { timeout: 10000 })
      await check('a late map after a context switch never reaches the new context', async () => {
        await m.page.getByRole('button', { name: 'Change project' }).click()
        await m.page.locator('[data-testid="project-loose"]').or(m.page.getByRole('button', { name: 'Continue without a project', exact: true })).click()
        await m.page.waitForSelector('textarea', { timeout: 10000 })
        await m.page.evaluate(() => window.__state.held.find(h => h.name === 'resolve').release())
        await m.page.waitForTimeout(800)
        assert.doesNotMatch(await m.renderedText(), /Interpretation /)
        assert.deepEqual(m.errors, [])
      })
    } finally { await m.close() }
  }
})
