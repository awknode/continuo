'use strict'
// Film Suite page-live section MusicLive (P3S-10 Audio; run alone with --only MusicLive).
// Measured in the real app (bench split98, build d81d5a49, maintainer review): with push events on (the gateway case),
// the Audio page published its bridge state only on mount and on the 15 s heartbeat. So (1) right after a Hermes
// action was acknowledged, continuo_music_state still showed the old state (seek 77 -> t 0 for ~5 s), (2) the ack
// carried the old revision and the next heartbeat bumped it, so an action queued in between was refused with
// music_state_conflict (3 of ~20 sequential actions), and (3) a hand change reached Hermes only on the heartbeat.
// The Image bridge already does it right (publish on change, publish before the ack). Steps, in event mode:
//   1 an action's ack carries the revision of a state that already shows the action (seek 8 -> logical_time 8);
//   2 a hand change (Loop) is published within 1.5 s, not on the heartbeat;
//   3 two actions in a row, each with the revision the previous ack returned: both applied, no conflict.
module.exports = PL => async () => {
  const SH = '[data-slot="shoot"] '
  const at = 'MusicLive'
  const boot = async () => {
    await PL.page.evaluate(() => {
      if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false }
      if (window.__fake) { window.__fake.shootJobs = {}; window.__fake.shootSubmits = [] }
    }).catch(() => {})
    PL.shootLive = true
    PL.pushEvents = true
    PL.savedStorage = { 'filmSuite.page.module': 'shoot', 'filmSuite.page.jobsOpen': false }
    await PL.install('full')
    await PL.page.waitForFunction(() => window.__fake.pings >= 1 && (window.__emitted || []).some(e => e.name === 'hello'), null, { timeout: 5000 }).catch(() => {})
    await PL.decideNoProject()
    await PL.page.click('[data-seg="music"]')
    await PL.page.waitForSelector(SH + '[data-testid="fmu-empty"]', { timeout: 5000 }).catch(() => {})
    await PL.page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['C:/music/long-song.wav'] })
    await require('./audio-edit-open-song.cjs')(PL.page, SH)
    await PL.page.waitForSelector(SH + '[data-testid="mpro-analyse"], ' + SH + '[data-testid="mpro-tl"]', { timeout: 6000 }).catch(() => {})
    if (await PL.page.locator(SH + '[data-testid="mpro-analyse"]').count() && !(await PL.page.locator(SH + '[data-testid="mpro-tl"]').count())) await PL.page.click(SH + '[data-testid="mpro-analyse"]').catch(() => {})
    await PL.page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="mpro-total"]'); return e && e.textContent === '0:30.000' }, SH, { timeout: 9000 }).catch(() => {})
  }
  // The fake /music/bridge routes: state posts are kept with their revision (= post count), actions are handed out
  // once, acks are kept with the number of state posts at that moment.
  const hook = () => PL.page.evaluate(() => {
    window.__fake.musicActions = { queue: [], acks: [] }
    const prev = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const A = window.__fake.musicActions, M = window.__fake.music
      if (url === '/music/bridge/actions') return { ok: true, actions: A.queue.splice(0) }
      if (url === '/music/bridge/ack') { A.acks.push({ ...opts.body, posts: M ? M.states.length : 0 }); return { ok: true } }
      return prev(url, opts)
    }
  })
  const send = (action, payload, expected) => PL.page.evaluate(([action, payload, expected]) => {
    const M = window.__fake.music, last = M.states[M.states.length - 1], win = [...M.windows].pop()
    const id = 'act_' + Math.random().toString(16).slice(2).padEnd(32, '0').slice(0, 32)
    window.__fake.musicActions.queue.push({ schema: 'studio.music-ui-action/1', window_id: win, action_id: id, action, payload, context_epoch: last.context_epoch, ...(expected ? { expected_revision: expected } : {}), created_at: Date.now() / 1000 })
    return id
  }, [action, payload, expected])
  const ackOf = id => PL.page.waitForFunction(i => window.__fake.musicActions.acks.some(a => a.action_id === i), id, { timeout: 5000 })
    .then(() => PL.page.evaluate(i => window.__fake.musicActions.acks.find(a => a.action_id === i), id)).catch(() => null)
  const posts = () => PL.page.evaluate(() => window.__fake.music.states.length)
  const stateAt = n => PL.page.evaluate(i => { const s = window.__fake.music.states[i - 1]; return s ? { t: s.transport && s.transport.logical_time, loop: s.music && s.music.editor && s.music.editor.loop, sel: s.selection } : null }, n)

  await PL.page.setViewportSize({ width: 1600, height: 1000 })
  PL.frame = null
  await boot()
  await hook()
  const mode = await PL.page.evaluate(() => (window.__emitted || []).some(e => e.name === 'hello'))
  // 1) seek 8: the ack names a revision whose state already shows logical_time 8.
  const a1 = await send('seek', { position: 8 })
  const k1 = await ackOf(a1)
  const s1 = k1 ? await stateAt(k1.ack.revision) : null
  PL.step(mode && k1 && k1.ack.ok && k1.ack.revision === k1.posts && s1 && Math.abs(s1.t - 8) < 0.01,
    `${at}: P3S-10 Audio: Hermes seek 8 s: the ack carries the revision of a published state that already shows 8 s (Hermes reads what it just did) ${JSON.stringify({ events: mode, ack: k1 && { ok: k1.ack.ok, revision: k1.ack.revision, posts: k1.posts }, state: s1 })}`)
  // 2) a hand change reaches Hermes at once, not on the 15 s heartbeat.
  const n2 = await posts()
  const loop0 = (await stateAt(n2) || {}).loop
  await PL.page.click(SH + '[data-testid="mpro-loop"]').catch(async () => { await PL.page.getByRole('button', { name: 'Loop' }).first().click().catch(() => {}) })
  const seen = await PL.page.waitForFunction(([n, l]) => { const S = window.__fake.music.states; for (let i = n; i < S.length; i++) if (S[i].music && S[i].music.editor && S[i].music.editor.loop !== l) return true; return false }, [n2, loop0], { timeout: 1500 }).then(() => true).catch(() => false)
  PL.step(seen, `${at}: P3S-10 Audio: Loop by hand is published to Hermes within 1.5 s (event mode, heartbeat 15 s) ${JSON.stringify({ loopBefore: loop0, posts: [n2, await posts()] })}`)
  // 3) two actions in a row, each on the revision the previous ack returned.
  const a3 = await send('set_loop', { enabled: false }, (await posts()) || undefined)
  const k3 = await ackOf(a3)
  const a4 = await send('seek', { position: 12 }, k3 ? k3.ack.revision : undefined)
  const k4 = await ackOf(a4)
  const a5 = await send('mark_in', {}, k4 ? k4.ack.revision : undefined)
  const k5 = await ackOf(a5)
  const s5 = k5 ? await stateAt(k5.ack.revision) : null
  PL.step([k3, k4, k5].every(k => k && k.ack.ok) && s5 && s5.sel && Math.abs(s5.sel.start - 12) < 0.01 && s5.loop === false,
    `${at}: P3S-10 Audio: set_loop, seek 12, mark_in in a row, each on the previous ack's revision: all applied, none refused as a conflict, the last ack's state shows IN 12 s and loop off ${JSON.stringify({ acks: [k3, k4, k5].map(k => k && { ok: k.ack.ok, reason: k.ack.reason_code, revision: k.ack.revision }), state: s5 })}`)
  await PL.shot('music-live-1600')
  PL.pushEvents = false
}
