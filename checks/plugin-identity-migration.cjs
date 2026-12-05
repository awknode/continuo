'use strict'
const assert = require('node:assert')
const { mount, enterShoot, runSuite } = require('./lib/mount.cjs')
const old = 'hermes.plugin.flux3-console.'
const now = 'hermes.plugin.film-suite.'
void runSuite('plugin-identity-migration', async check => {
  const legacy = {
    console: { selectedProviderId: 'comfyui-local', selectedTargetId: 'minimax-h3-t2v', h3Prompt: 'Legacy artist prompt', queue: [], jobs: [] },
    'filmSuite.page.module': 'shoot',
    'filmSuite.media.approvedRoots': ['D:/artist/work'],
    'filmSuite.image.savedSelections': { sha: { mask: [0, 255, 128] } },
    'future.key': { unknown: 'preserve too' }
  }
  const raw = Object.fromEntries(Object.entries(legacy).map(([k,v]) => [old+k, JSON.stringify(v)]))
  raw[now+'future.key'] = JSON.stringify({ new: 'preferred' })
  const m = await mount(process.argv[2], { hostStorage: true, rawStorage: raw })
  try {
    await enterShoot(m)
    await check('new plugin identity mounts old settings without losing queue/selection/unknown data', async () => {
      assert.equal(await m.page.evaluate(() => window.__plugin.id), 'film-suite')
      assert.equal(await m.page.locator('[data-testid="fsh-prompt"] textarea').inputValue(), legacy.console.h3Prompt)
      const values = await m.page.evaluate(() => Object.fromEntries(Object.entries(localStorage)))
      for (const [key,value] of Object.entries(raw)) assert.equal(values[key], value, 'old and existing new bytes remain unchanged')
      for (const key of Object.keys(legacy).filter(k => k !== 'console' && k !== 'future.key')) assert.equal(values[now+key], JSON.stringify(legacy[key]))
      assert.equal(values[now+'future.key'], raw[now+'future.key'])
      assert.ok(!(await m.sentRequests()).some(r => r.url.includes('submit')), 'migration never drains queue')
    })
    await check('prepared references accept both legacy and new roots but not lookalike names', async () => {
      const values = await m.page.evaluate(() => [
        'C:/state/flux3-console/prepared/a.mp4',
        'C:/state/film-suite/prepared/a.mp4',
        'C:/state/not-flux3-console/prepared/a.mp4',
        'C:/state/film-suite/other/a.mp4'
      ].map(window.__hooks.isPreparedPath))
      assert.deepEqual(values, [true, true, false, false])
    })
    await check('session keys copy once without changing the already-neutral Shoot context', async () => {
      const answer = await m.page.evaluate(({ old, now }) => {
        sessionStorage.setItem(old+'queue', JSON.stringify({ pending: ['keep'] }))
        sessionStorage.setItem('hermes.film-suite.shoot-context/v1', 'no-project')
        window.__hooks.migrateStorage(sessionStorage)
        const first = sessionStorage.getItem(now+'queue')
        sessionStorage.setItem(old+'queue', 'changed later')
        window.__hooks.migrateStorage(sessionStorage)
        return { first, second: sessionStorage.getItem(now+'queue'), old: sessionStorage.getItem(old+'queue'), context: sessionStorage.getItem('hermes.film-suite.shoot-context/v1') }
      }, { old, now })
      assert.equal(answer.first, JSON.stringify({ pending: ['keep'] }))
      assert.equal(answer.second, answer.first)
      assert.equal(answer.old, 'changed later')
      assert.equal(answer.context, 'no-project')
    })
    await check('completed migration never resurrects a deliberately removed new preference', async () => {
      const answer = await m.page.evaluate(({ old, now }) => {
        localStorage.removeItem(now+'filmSuite.image.savedSelections')
        window.__hooks.migrateStorage(localStorage)
        const wrapped = window.__hooks.scopedStore({ get: (k,f) => f, set: () => {}, remove: () => {} })
        return { current: localStorage.getItem(now+'filmSuite.image.savedSelections'), legacy: localStorage.getItem(old+'filmSuite.image.savedSelections'), read: wrapped.get('filmSuite.image.savedSelections', 'removed') }
      }, { old, now })
      assert.equal(answer.current, null)
      assert.ok(answer.legacy)
      assert.equal(answer.read, 'removed')
    })
    await check('quota failure keeps legacy readable; malformed JSON and restricted stores fail safely', async () => {
      const answer = await m.page.evaluate(({ old, now }) => {
        // Simulate a fresh migration whose writes cannot complete.
        localStorage.removeItem('hermes.migrations.film-suite.storage/v1')
        localStorage.setItem(old+'quota-setting', JSON.stringify({ artist: 'keep' }))
        localStorage.setItem(old+'bad-json', 'not json')
        const unavailable = { get: (k,f) => f, set: () => { throw Error('quota') }, remove: () => {} }
        const wrapped = window.__hooks.scopedStore(unavailable)
        const denied = { length: 1, key: () => old+'quota-setting', getItem: k => localStorage.getItem(k), setItem: () => { throw Error('quota') } }
        window.__hooks.migrateStorage(denied)
        return { value: wrapped.get('quota-setting', null), malformed: wrapped.get('bad-json', 'fallback'), copied: localStorage.getItem(now+'quota-setting') }
      }, { old, now })
      assert.deepEqual(answer.value, { artist: 'keep' })
      assert.equal(answer.malformed, 'fallback')
      assert.equal(answer.copied, null)
    })
    await check('fresh renderer reads migrated state with original legacy keys absent', async () => {
      const migrated = await m.page.evaluate(prefix => Object.fromEntries(Object.entries(localStorage).filter(([k]) => k.startsWith(prefix))), now)
      const second = await mount(process.argv[2], { hostStorage: true, rawStorage: migrated })
      try {
        await enterShoot(second)
        assert.equal(await second.page.locator('[data-testid="fsh-prompt"] textarea').inputValue(), legacy.console.h3Prompt)
        assert.deepEqual(second.errors, [])
      } finally { await second.close() }
    })
  } finally { await m.close() }
})
