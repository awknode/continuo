'use strict'
// Film Suite page-live section AudioEffects (run alone with --only AudioEffects): the Audio Edit inspector's Effects
// section. A saved VST3 chain (comfyui-vst-chain on the local engine) chosen by name, loudness Off / −14 / −16 / −23 (the
// chain's own target added when it is none of these, and pressed as "chain default"), the fixed −1.0 dBTP ceiling, Apply
// with % and Stop, the result row with Play / Source (A/B) and its measured check, Add to Media. Refusals stay visible:
// a not-ready engine names its reason on the disabled Apply, a chain edited between the list and Apply is refused and the
// list read again. The music bridge's `effects` action does what the buttons do. /audio/effects/* answers are the real
// backend's shapes (routes/audio/effects_1.py, pinned by tests/backend/test_audio_effects.py). Waits are conditions only.
module.exports = PL => async () => {
  const page = PL.page
  const SH = '[data-slot="shoot"] '
  const FX = () => {
    const S = window.__fx = { calls: [], hold: false, changed: false, ready: true, done: {} }
    const rev = (name, n) => `r1-${name.length.toString(16).padStart(2, '0')}${String(n).repeat(30)}`
    const chains = () => [
      { name: 'warm-master', description: 'Gentle warmth.', stages: ['LowShelfFilter', 'Compressor'], defaults: { target_lufs: -14 }, revision: rev('warm-master', S.changed ? 2 : 1), runnable: true, reason: null },
      { name: 'big-room', description: 'A large room.', stages: ['Reverb'], defaults: { target_lufs: -18 }, revision: rev('big-room', 1), runnable: true, reason: null },
      { name: 'plugin-example', description: 'Template.', stages: ['YourSaturator'], defaults: { target_lufs: -16 }, revision: rev('plugin-example', 1), runnable: false, reason: "YourSaturator: plugin 'YourSaturator' is not installed in a VST3 folder" }]
    const readiness = () => S.ready ? { ready: true, state: 'ready', reason: null } : { ready: false, state: 'pack_missing', reason: 'The VST chain node pack is not installed on the engine' }
    const key = b => `${b.chain}|${b.loudness}|${b.target_lufs ?? ''}`
    const result = b => ({ result_id: (b.chain === 'big-room' ? 'b' : 'a').repeat(64), chain: b.chain, revision: chains().find(c => c.name === b.chain).revision,
      settings: { loudness: b.loudness, target_lufs: b.target_lufs ?? null, ceiling_dbtp: -1 },
      measured: { lufs: b.loudness === 'off' ? -19.4 : (b.target_lufs ?? chains().find(c => c.name === b.chain).defaults.target_lufs), true_peak_dbtp: -1.2, channels: 2, seconds: 30, longer_by_seconds: b.chain === 'big-room' ? 2.4 : 0, loudness_status: b.loudness === 'off' ? 'off' : 'target_met', ceiling_held: true } })
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const b = opts.body || {}
      if (!url.startsWith('/audio/effects/')) return base(url, opts)
      S.calls.push({ url, body: JSON.parse(JSON.stringify(b)) })
      if (url === '/audio/effects/read' && S.refuse) return { ok: false, reason_code: 'folder_not_approved', error: 'Folder not approved.' }
      if (url === '/audio/effects/read') return { ok: true, engine: { label: 'VST chain', local: true }, readiness: readiness(), chains: chains(), result: b.chain ? S.done[key(b)] || null : null, contract: { loudness_targets: [-14, -16, -23], ceiling_dbtp: -1, max_channels: 2 } }
      if (url === '/audio/effects/start') {
        const row = chains().find(c => c.name === b.chain)
        if (!S.ready) return { error: { code: 'effects_not_ready', message: readiness().reason } }
        if (!row || row.revision !== b.revision) return { error: { code: 'effects_chain_changed', message: 'The chain changed since it was listed; it was read again.' } }
        S.job = { id: 'fx_' + '1'.repeat(32), body: b, t: 0, stopped: false }
        return { ok: true, job_id: S.job.id, chain: b.chain, status: 'running', progress: 0, stage: 'starting' }
      }
      if (url === '/audio/effects/status') {
        const j = S.job
        if (j.stopped) return { ok: true, job_id: j.id, chain: j.body.chain, status: 'stopped', progress: 0.4, stage: 'stopped' }
        j.t++
        if (S.hold || j.t < 2) return { ok: true, job_id: j.id, chain: j.body.chain, status: 'running', progress: Math.min(0.8, 0.3 * j.t), stage: 'rendering' }
        S.done[key(j.body)] = result(j.body)
        return { ok: true, job_id: j.id, chain: j.body.chain, status: 'done', progress: 1, stage: 'done', result: S.done[key(j.body)] }
      }
      if (url === '/audio/effects/stop') { S.job.stopped = true; return { ok: true, job_id: S.job.id, chain: S.job.body.chain, status: 'running', progress: 0.4, stage: 'rendering' } }
      if (url === '/audio/effects/sound') return { ok: true, mime: 'audio/flac', which: b.which, result_id: b.result_id, data_b64: 'ZkxhQw==' }
      if (url === '/audio/effects/to-media') return { ok: true, folder: 'long-song', added: { name: 'long-song_audio_free_1_20261207-120000 · warm-master.flac', chain: 'warm-master', result_id: b.result_id, item_id: 'file:' + 'c'.repeat(64) } }
      return { error: { code: 'effects_unknown', message: url } }
    }
  }
  const PROJECT = { project_id: 'prj_' + '7'.repeat(32), name: 'Harbour', revision: 1, approved_roots: ['C:/music'], shoot: { revision: 1, state: {} } }
  const until = (fn, arg, timeout = 9000) => page.waitForFunction(fn, arg, { timeout }).then(() => true).catch(() => false)
  const boot = async vp => {
    PL.frame = vp.width === 496 ? { w: 496, h: vp.height } : null
    await page.setViewportSize(vp.width === 496 ? { width: 496 + 960, height: vp.height } : vp)
    await page.evaluate(() => { if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false } }).catch(() => {})
    PL.shootLive = true
    PL.savedStorage = { 'filmSuite.page.module': 'shoot', 'filmSuite.page.jobsOpen': false }
    await PL.install('full', { before: FX })
    await page.evaluate(() => { window.__fake.unanalysed = true })
    await page.evaluate(p => window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 979 }), PROJECT)
    await page.click('[data-seg="music"]')
    await page.waitForSelector(SH + '[data-testid="fmu"]', { timeout: 20000 }).catch(() => {})
    await page.evaluate(p => { window.hermesDesktop.selectPaths = async () => [p] }, 'C:/music/long-song.wav')
    await require('./audio-edit-open-song.cjs')(page, SH)
    await page.waitForSelector(SH + '[data-blk="effects"] .fw-sec-h', { timeout: 20000 }).catch(() => {})
    if (!(await page.$(SH + '[data-blk="effects"] .fw-sec-b'))) await page.click(SH + '[data-blk="effects"] .fw-sec-h').catch(() => {})
    await until(s => { const e = document.querySelector(s + '[data-testid="aud-insp-effects"]'); return e && e.dataset.ready !== 'reading' }, SH, 20000)
  }
  const read = () => page.evaluate(s => {
    const q = x => document.querySelector(s + x), qa = x => [...document.querySelectorAll(s + x)]
    const root = q('[data-testid="aud-insp-effects"]'), vis = e => e.getClientRects().length
    const apply = q('[data-testid="aud-fx-apply"]')
    const text = x => ((q(x) || {}).textContent || '').trim()
    const inside = root ? [...root.querySelectorAll('*')].filter(vis) : []
    return { state: root ? root.dataset.state : null, ready: root ? root.dataset.ready : null, head: text('[data-testid="aud-sec-effects-v"]'),
      engine: text('[data-testid="aud-fx-engine"]'), reason: text('[data-testid="aud-fx-reason"]'), chain: (q('[data-testid="aud-fx-chain"] select') || {}).value || '',
      options: qa('[data-testid="aud-fx-chain"] option').map(o => o.value), about: text('[data-testid="aud-fx-about"]'),
      loud: qa('[data-testid="aud-fx-loudness"] button').filter(vis).map(b => `${b.textContent}${b.getAttribute('aria-pressed') === 'true' ? '*' : ''}${b.dataset.chain ? '^' : ''}`),
      ceiling: text('[data-testid="aud-fx-ceiling"]'), status: text('[data-testid="aud-fx-status"]'), stop: !!q('[data-testid="aud-fx-stop"]'),
      result: text('[data-testid="aud-fx-result"]'), measured: text('[data-testid="aud-fx-measured"]'), note: text('[data-testid="aud-fx-note"]'),
      apply: apply ? { label: apply.textContent, off: apply.getAttribute('aria-disabled') === 'true', focusable: apply.tabIndex >= 0 && !apply.disabled } : null,
      media: !!q('[data-testid="aud-fx-to-media"]'),
      // No native title tooltip on the section's own chrome (DESIGN.md §1.5: the Hermes tooltip only; a disabled
      // control's "action · reason" is the shared button's own).
      titles: inside.filter(e => e.title && !(e === apply && apply.getAttribute('aria-disabled') === 'true')).map(e => e.title),
      wide: inside.filter(e => e.getBoundingClientRect().right > root.getBoundingClientRect().right + 1).map(e => e.className || e.tagName).slice(0, 4),
      calls: window.__fx.calls.map(c => c.url) }
  }, SH)
  const last = url => page.evaluate(u => window.__fx.calls.filter(c => c.url === u).slice(-1)[0] || null, url)
  const state = want => until(([s, w]) => { const e = document.querySelector(s + '[data-testid="aud-insp-effects"]'); return e && e.dataset.state === w }, [SH, want])
  const noteIs = re => until(([s, r]) => new RegExp(r).test(((document.querySelector(s + '[data-testid="aud-fx-note"]') || {}).textContent) || ''), [SH, re.source])

  for (const vp of [{ width: 1600, height: 1000 }, { width: 496, height: 790 }]) {
    const W = vp.width
    await boot(vp)
    const r0 = await read()
    PL.step(r0.ready === 'ready' && r0.state === 'none' && r0.head === 'none' && r0.engine === 'VST chain · Local' && r0.chain === 'warm-master'
      && JSON.stringify(r0.options) === '["warm-master","big-room","plugin-example"]' && r0.about === 'warm-master · Gentle warmth. · LowShelfFilter → Compressor'
      && JSON.stringify(r0.loud) === '["Off","−14*^","−16","−23"]' && r0.ceiling === '−1.0 dBTP' && r0.apply && !r0.apply.off && r0.apply.label === 'Apply chain',
      `AE ${W}: the chain by name with what it does and its stages, loudness Off · −14 (chain default, pressed) · −16 · −23, ceiling −1.0 dBTP (${JSON.stringify(r0.loud)})`)
    PL.step(r0.titles.length === 0 && r0.wide.length === 0, `AE ${W}: no native tooltips and nothing past the inspector's edge ${JSON.stringify({ titles: r0.titles, wide: r0.wide })}`)
    await PL.shot(`audio-effects-before-${W}`)

    // A chain whose own target is not a listed one: it is added and pressed as chain default.
    await page.selectOption(SH + '[data-testid="aud-fx-chain"] select', 'big-room')
    await until(s => /big-room/.test((document.querySelector(s + '[data-testid="aud-fx-about"]') || {}).textContent || ''), SH)
    const r1 = await read()
    PL.step(JSON.stringify(r1.loud) === '["Off","−14","−16","−18*^","−23"]', `AE ${W}: big-room's own −18 joins the choices in loudness order, as chain default (${JSON.stringify(r1.loud)})`)

    // Apply, held: % and Stop; Stop keeps nothing.
    await page.evaluate(() => { window.__fx.hold = true })
    await page.click(SH + '[data-testid="aud-fx-apply"]')
    await state('running')
    const r2 = await read()
    const s2 = await last('/audio/effects/start')
    // A new choice mid-run would leave the run unseen: it is refused, the chain and the run stay.
    await page.selectOption(SH + '[data-testid="aud-fx-chain"] select', 'warm-master')
    await until(s => !!document.querySelector(s + '[data-testid="aud-fx-status"]'), SH)
    const mid = await read()
    PL.step(mid.chain === 'big-room' && mid.state === 'running' && mid.stop, `AE ${W}: choosing another chain mid-run is refused; the run stays in view (${mid.chain}, ${mid.state})`)
    PL.step(/^Applying · \d{1,2} %/.test(r2.status) && r2.stop && /^\d{1,2} %$/.test(r2.head) && s2 && s2.body.chain === 'big-room' && s2.body.loudness === 'chain' && !('target_lufs' in s2.body) && /^r1-/.test(s2.body.revision) && s2.body.path === 'C:/music/long-song.wav',
      `AE ${W}: Apply sends the chain by name with the revision it was listed at, chain default (${r2.status.replace('Stop', '').trim()}; head ${r2.head})`)
    await page.click(SH + '[data-testid="aud-fx-stop"]')
    await noteIs(/nothing was kept/)
    const r3 = await read()
    PL.step(r3.state === 'none' && !r3.result && /nothing was kept/.test(r3.note), `AE ${W}: Stop keeps nothing (${r3.note})`)
    await page.evaluate(() => { window.__fx.hold = false })

    // Apply to the end: the result row, its check, Play / Source, Add to Media.
    await page.click(SH + '[data-testid="aud-fx-apply"]')
    await state('done')
    const r4 = await read()
    PL.step(/long-song · big-room/.test(r4.result) && r4.measured === '−18.0\u00a0LUFS · −1.2\u00a0dBTP · stereo · +2.4\u00a0s' && r4.head === 'big-room' && r4.apply.label === 'Apply again' && r4.media,
      `AE ${W}: done: "${r4.measured}" (a reverb tail is longer and says so; each number keeps its unit on its line); head ${r4.head}`)
    await PL.shot(`audio-effects-done-${W}`)
    await page.click(SH + '[data-testid="aud-fx-play"]')
    await until(() => window.__fx.calls.some(c => c.url === '/audio/effects/sound' && c.body.which === 'result'))
    await page.click(SH + '[data-testid="aud-fx-source"]')
    await until(() => window.__fx.calls.some(c => c.url === '/audio/effects/sound' && c.body.which === 'source'))
    const sounds = await page.evaluate(() => window.__fx.calls.filter(c => c.url === '/audio/effects/sound').map(c => `${c.body.which}:${c.body.result_id[0]}`))
    PL.step(JSON.stringify(sounds.slice(0, 2)) === '["result:b","source:b"]', `AE ${W}: Play and Source ask for the auditioned result and its source (A/B) ${JSON.stringify(sounds)}`)
    await page.click(SH + '[data-testid="aud-fx-to-media"]')
    await noteIs(/In Media/)
    const r5 = await read()
    const m5 = await last('/audio/effects/to-media')
    PL.step(m5 && m5.body.result_id === 'b'.repeat(64) && m5.body.project_ref.project_id === PROJECT.project_id && r5.note === 'In Media · Effects/long-song',
      `AE ${W}: Add to Media adds the result that was heard (${r5.note})`)

    if (W === 1600) {
      // A chain edited between the list and Apply: refused, the reason shown, the list read again.
      await page.selectOption(SH + '[data-testid="aud-fx-chain"] select', 'warm-master')
      await until(s => /warm-master/.test((document.querySelector(s + '[data-testid="aud-fx-about"]') || {}).textContent || ''), SH)
      const readsBefore = await page.evaluate(() => window.__fx.calls.filter(c => c.url === '/audio/effects/read').length)
      await page.evaluate(() => { window.__fx.changed = true })
      await page.click(SH + '[data-testid="aud-fx-apply"]')
      await noteIs(/changed since it was listed/)
      const reread = await until(n => window.__fx.calls.filter(c => c.url === '/audio/effects/read').length > n, readsBefore)
      const r6 = await read()
      PL.step(reread && r6.state === 'none' && /changed since it was listed/.test(r6.note), `AE: a chain edited after the list is refused and read again (${r6.note})`)

      // Agent parity: the bridge's effects action = the buttons (choose, then apply at a loudness in one call).
      const send = (action, payload) => page.evaluate(([action, payload]) => {
        const M = window.__fake.music, lastState = M.states[M.states.length - 1], ws = [...M.windows], win = ws[ws.length - 1]
        const id = 'act_' + Math.random().toString(16).slice(2).padEnd(32, '0').slice(0, 32)
        window.__fake.musicActions = window.__fake.musicActions || { queue: [], acks: [] }
        window.__fake.musicActions.queue.push({ schema: 'studio.music-ui-action/1', window_id: win, action_id: id, action, payload, context_epoch: lastState.context_epoch, created_at: Date.now() / 1000 })
        if (!window.__fake.musicActionsHooked) { window.__fake.musicActionsHooked = true; const prev = window.fakeRest
          window.fakeRest = async (url, opts = {}) => { const A = window.__fake.musicActions
            if (url === '/music/bridge/actions') return { ok: true, actions: A.queue.splice(0) }
            if (url === '/music/bridge/ack') { A.acks.push(opts.body); return { ok: true } }
            return prev(url, opts) } }
        return id
      }, [action, payload])
      const ack = id => page.waitForFunction(i => (window.__fake.musicActions.acks || []).some(a => a.action_id === i), id, { timeout: 9000 }).then(() => page.evaluate(i => window.__fake.musicActions.acks.find(a => a.action_id === i).ack, id)).catch(() => null)
      const a1 = await ack(await send('effects', { do: 'apply', chain: 'warm-master', loudness: '-16' }))
      const s7 = await last('/audio/effects/start')
      await state('done')
      const a2 = await ack(await send('effects', { do: 'chain', chain: 'no-such-chain' }))
      PL.step(a1 && a1.ok && s7 && s7.body.chain === 'warm-master' && s7.body.loudness === 'target' && s7.body.target_lufs === -16 && a2 && !a2.ok,
        `AE agent parity: effects {do: apply, chain, loudness: -16} = choose + Apply (${JSON.stringify(s7 && { chain: s7.body.chain, loudness: s7.body.loudness, target: s7.body.target_lufs })}); an unknown chain is refused`)

      // A refused read (here the folder): the reason stays on the disabled Apply, never an endless "reading".
      await page.evaluate(() => { window.__fx.refuse = true })
      await page.selectOption(SH + '[data-testid="aud-fx-chain"] select', 'big-room')
      await until(s => { const e = document.querySelector(s + '[data-testid="aud-insp-effects"]'); return e && e.dataset.ready === 'refused' }, SH)
      const r9 = await read()
      PL.step(r9.apply && r9.apply.off && r9.note === 'Folder not approved.', `AE: a refused read names its reason and Apply stays disabled (${r9.note})`)
      await page.evaluate(() => { window.__fx.refuse = false })

      // Not ready: Apply stays in place, disabled with its reason in words, reachable by Tab.
      await page.evaluate(() => { window.__fx.ready = false })
      await page.selectOption(SH + '[data-testid="aud-fx-chain"] select', 'warm-master')
      await until(s => { const e = document.querySelector(s + '[data-testid="aud-insp-effects"]'); return e && e.dataset.ready === 'pack_missing' }, SH)
      const r8 = await read()
      PL.step(r8.apply && r8.apply.off && r8.apply.focusable && /not installed/.test(r8.reason) && /not ready/.test(r8.engine),
        `AE: a missing node pack: Apply disabled in place and reachable, the reason in words (${r8.reason})`)
      await PL.shot('audio-effects-not-ready-1600')
    }
  }
  await page.evaluate(() => { window.__fake.unanalysed = false; if (window.__storage) delete window.__storage['filmSuite.audio.mode'] })
  PL.frame = null
  await page.setViewportSize({ width: 1600, height: 1000 })
}
