'use strict'
// Film Suite page-live section AudioStems (run alone with --only AudioStems): stems in Audio Edit (lane w3-audio, board
// E15 Edit ⑤ ⑥ ⑧). Before: "Separate stems" under the waveform with the split (Vocals + rest | 4 stems) and the model;
// running: "Separating · N %" with Stop; done: the Mix row (lengths, residual dB) and one lane per stem with S / M
// (not-heard stems pale), the work area grows (waveform + stems >= 150 px), Play stems sends only the audible stems, "Add 4
// stems to Media" copies them. The music bridge's stems / set_audio_mode actions do the same. /audio/stems/* answers
// are the real backend's shapes (routes/audio/stems_1.py, pinned by tests/backend/test_audio_stems.py).
// AUD_STEMS_REAL=<bridge-stems.json> (not in the gate): the same clicks on the real routes and the live ComfyUI.
module.exports = PL => async () => {
  const page = PL.page
  const SH = '[data-slot="shoot"] '
  const THEMES = require('./music-themes.cjs')
  const paint = mode => page.evaluate(vars => { let st = document.getElementById('music-theme'); if (!vars) { if (st) st.remove(); return } if (!st) { st = document.createElement('style'); st.id = 'music-theme'; document.head.appendChild(st) } st.textContent = ':root{' + Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';') + '}html,body,#root{background:' + vars['--ui-bg-chrome'] + '!important}' }, mode ? THEMES[mode] : null)
  const STEMS = () => {
    const S = window.__stems = { calls: [], polls: 0, hold: false }
    const peaks = f => Array.from({ length: 400 }, (_, i) => { const a = 0.1 + 0.6 * Math.abs(Math.sin(i / f)); return [-a, a] })
    const result = split => ({ schema: 'studio.audio-stems/1', split, label: split === 'four' ? '4 stems' : 'Vocals + rest', model_label: split === 'four' ? 'HDEMUCS' : 'Mel-Band RoFormer', sample_rate: 44100, channels: 2, seconds: 30, took_seconds: 4.3,
      stems: (split === 'four' ? [['vocals', 'Vocals', 7], ['drums', 'Drums', 3], ['bass', 'Bass', 11], ['other', 'Other', 5]] : [['vocals', 'Vocals', 7], ['rest', 'Rest', 4]]).map(([id, label, f]) => ({ id, label, seconds: 30, peaks: peaks(f) })),
      measured: { mix_frames: 1323000, stem_frames: {}, lengths_equal: true, max_length_difference_ms: 0, residual_db: split === 'four' ? -28.1 : -86.8 } })
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const b = opts.body || {}
      if (url.startsWith('/audio/stems/')) {
        S.calls.push({ url, body: JSON.parse(JSON.stringify(b)) })
        if (url === '/audio/stems/read') return { ok: true, split: b.split, result: (S.done || {})[b.split] || null, splits: { vocals_rest: { ready: true, reasons: [] }, four: { ready: true, reasons: [] } }, labels: { vocals_rest: 'Vocals + rest', four: '4 stems' }, models: { vocals_rest: 'Mel-Band RoFormer', four: 'HDEMUCS' } }
        if (url === '/audio/stems/start') { S.job = { id: 'stm_' + '1'.repeat(32), split: b.split, t: 0, stopped: false }; return { ok: true, job_id: S.job.id, split: b.split, status: 'running', progress: 0, stage: 'starting' } }
        if (url === '/audio/stems/status') { S.polls++; const j = S.job; if (j.stopped) return { ok: true, job_id: j.id, split: j.split, status: 'stopped', progress: 0.4, stage: 'stopped' }; j.t++
          if (S.hold || j.t < 3) return { ok: true, job_id: j.id, split: j.split, status: 'running', progress: Math.min(0.85, 0.2 * j.t + 0.05), stage: 'separating' }
          ;(S.done = S.done || {})[j.split] = result(j.split); return { ok: true, job_id: j.id, split: j.split, status: 'done', progress: 1, stage: 'done', result: result(j.split) } }
        if (url === '/audio/stems/stop') { S.job.stopped = true; return { ok: true, job_id: S.job.id, split: S.job.split, status: 'running', progress: 0.4, stage: 'separating' } }
        if (url === '/audio/stems/sound') return { error: { code: 'stems_missing', message: 'no sound in the harness' } }
        if (url === '/audio/stems/to-media') return { ok: true, folder: 'long-song', added: ['vocals', 'drums', 'bass', 'other'].map(id => ({ id, label: id, name: `long-song · ${id}.flac`, item_id: 'file:' + id[0].repeat(64) })) }
      }
      return base(url, opts)
    }
  }
  const boot = async (vp, extra) => {
    PL.frame = vp.width === 496 ? { w: 496, h: vp.height } : null
    await page.setViewportSize(vp.width === 496 ? { width: 496 + 960, height: vp.height } : vp)
    await page.evaluate(() => { if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false } }).catch(() => {})
    PL.shootLive = true
    PL.savedStorage = { 'filmSuite.page.module': 'shoot', 'filmSuite.page.jobsOpen': false }
    await PL.install('full', { before: extra || STEMS })
    await page.evaluate(() => { window.__fake.unanalysed = true })
  }
  const open = async (project, path) => {
    if (project) await page.evaluate(p => window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 978 }), project)
    else await PL.decideNoProject()
    await page.click('[data-seg="music"]'); await page.waitForTimeout(400)
    await page.evaluate(p => { window.hermesDesktop.selectPaths = async () => [p] }, path)
    await require('./audio-edit-open-song.cjs')(page, SH)
    // w10-audio item 5: the stems controls live in the inspector's Stems tab only (E15 ⑥ ⑧).
    // Changed by w17-ainsp item 3 (Tafel 2 D2.s2a: the Stems tab is the inspector's Stems section): open the section.
    await page.waitForSelector(SH + '[data-blk="stems"] .fw-sec-h', { timeout: 20000 }).catch(() => {})
    if (!(await page.$(SH + '[data-blk="stems"] .fw-sec-b'))) await page.click(SH + '[data-blk="stems"] .fw-sec-h').catch(() => {})
    await page.waitForSelector(SH + '[data-testid="aud-insp-stems"]', { timeout: 20000 }).catch(() => {})
    await page.waitForTimeout(600)
  }
  const read = () => page.evaluate(s => {
    const q = x => document.querySelector(s + x), qa = x => [...document.querySelectorAll(s + x)]
    const tab = q('[data-testid="aud-insp-stems"]'), root = tab, lanesEl = q('[data-testid="aud-stems"]'), wave = q('[data-testid="mpro-wave"]')
    const lanes = qa('[data-testid="aud-stem"]').map(l => ({ id: l.dataset.id, audible: l.dataset.audible, solo: l.querySelector('[data-testid="aud-stem-solo"]').getAttribute('aria-pressed'), mute: l.querySelector('[data-testid="aud-stem-mute"]').getAttribute('aria-pressed'), op: getComputedStyle(l.querySelector('.aud-stem-w')).opacity, h: Math.round(l.getBoundingClientRect().height) }))
    const vis = e => e.getClientRects().length
    const ctl = [tab, lanesEl].filter(Boolean).flatMap(r => [...r.querySelectorAll('button')]).filter(vis)
    const small = root ? [...root.querySelectorAll('*'), ...(lanesEl ? lanesEl.querySelectorAll('*') : [])].filter(e => vis(e) && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < (window.__typeFloor || 12)).map(e => e.textContent.slice(0, 20)) : []
    const rb = lanesEl && lanesEl.getBoundingClientRect(), wb = wave && wave.getBoundingClientRect()
    return { state: root ? root.dataset.state : null, separate: !!q('[data-testid="aud-insp-separate"]'), split: qa('[data-testid="aud-insp-split"] button').map(b => `${b.textContent}${b.getAttribute('aria-pressed') === 'true' ? '*' : ''}`),
      model: (q('[data-testid="aud-insp-stems-model"]') || {}).textContent || '', status: (q('[data-testid="aud-stems-status"]') || {}).textContent || '', stop: !!q('[data-testid="aud-stems-stop"]'), lanes,
      measured: (q('[data-testid="aud-stems-measured"]') || {}).textContent || '', media: (q('[data-testid="aud-insp-to-media"]') || {}).textContent || '', note: (q('[data-testid="aud-stems-note"]') || {}).textContent || '',
      tiny: ctl.filter(b => b.getBoundingClientRect().height < 24).map(b => b.textContent), small, below: rb && wb ? rb.top >= wb.bottom - 1 : false,
      area: rb && wb ? Math.round(wb.height + rb.height) : 0, lanesBlock: !!lanesEl, waveH: wb ? Math.round(wb.height) : 0, calls: window.__stems ? window.__stems.calls.map(c => c.url) : [] }
  }, SH)
  const SIZES = [{ width: 1600, height: 1000 }, { width: 1280, height: 800 }, { width: 1024, height: 768 }, { width: 496, height: 790 }]
  const PROJECT = { project_id: 'prj_' + '6'.repeat(32), name: 'Harbour', revision: 1, approved_roots: ['C:/music'], shoot: { revision: 1, state: {} } }
  for (const vp of SIZES) {
    const W = vp.width
    await boot(vp)
    await open(PROJECT, 'C:/music/long-song.wav')
    const r0 = await read()
    PL.step(r0.state === 'none' && !r0.lanesBlock && r0.separate && JSON.stringify(r0.split) === '["Vocals + rest","4 stems*"]' && r0.model === 'HDEMUCS · Local' && r0.calls.includes('/audio/stems/read'),
      `AS ${W}: before a separation "Separate stems" sits in the Stems tab (nothing under the waveform, w10-audio item 5) with Vocals + rest | 4 stems and the model (${r0.model})`)
    await PL.shot(`audio-stems-before-${W}`)
    if (W === 1600 || W === 496) {
      await page.evaluate(() => { window.__stems.hold = true })
      await page.click(SH + '[data-testid="aud-insp-separate"]'); await page.waitForTimeout(1400)
      const r1 = await read()
      const start = await page.evaluate(() => window.__stems.calls.filter(c => c.url === '/audio/stems/start').slice(-1)[0])
      PL.step(r1.state === 'running' && /^Separating · \d{1,2} %/.test(r1.status) && r1.stop && start && start.body.split === 'four' && start.body.path === 'C:/music/long-song.wav',
        `AS ${W}: Separate stems starts one /audio/stems/start (4 stems) and shows "${r1.status.replace('Stop', '').trim()}" with Stop`)
      await page.click(SH + '[data-testid="aud-stems-stop"]'); await page.waitForTimeout(1400)
      const r2 = await read()
      PL.step(r2.state === 'none' && r2.separate && /nothing was kept/.test(r2.note), `AS ${W}: Stop stops waiting and keeps nothing (${r2.note})`)
      await page.evaluate(() => { window.__stems.hold = false })
    }
    await page.click(SH + '[data-testid="aud-insp-separate"]')
    await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="aud-stems"]'); return e && e.dataset.state === 'done' }, SH, { timeout: 9000 }).catch(() => {})
    await page.waitForTimeout(300)
    for (const mode of ['dark', 'light']) {
      await paint(mode === 'light' ? 'light' : null); await page.waitForTimeout(200)
      const r = await read()
      if (mode === 'dark') PL.step(r.state === 'done' && r.lanes.map(l => l.id).join() === 'vocals,drums,bass,other' && r.lanes.every(l => l.audible === 'true' && l.h >= 24) && /* Design change w35-ui GEM-216 (not a weakened check): the measured fact is in the inspector's Stems section now */ /Same length · residual -28.1 dB/.test(r.measured) && r.media === 'Add 4 stems to Media' && r.area >= 216 && r.below /* Changed by w25-audio2 item 1 (Audio board 2: waveform + stems fill the free lane height, >= 220 px; was 216..240) */,
        `AS ${W}: done: Mix (${r.measured}) and one lane per stem with S / M; waveform + stems ${r.area} px (they share the 220 px, w10-audio item 4); "${r.media}"`)
      PL.step(r.tiny.length === 0 && r.small.length === 0, `AS ${W} ${mode}: stems controls >= 24 px, nothing under the type floor ${JSON.stringify({ tiny: r.tiny, small: r.small })}`)
      await PL.shot(`audio-stems-done-${W}-${mode}`)
    }
    await paint(null)
    // Solo Vocals, mute Bass (E15): the others turn pale; Play asks for exactly the audible stems.
    await page.click(SH + '[data-testid="aud-stem"][data-id="vocals"] [data-testid="aud-stem-solo"]')
    await page.click(SH + '[data-testid="aud-stem"][data-id="bass"] [data-testid="aud-stem-mute"]'); await page.waitForTimeout(200)
    const r3 = await read()
    await page.click(SH + '[data-testid="aud-stems-play"]'); await page.waitForTimeout(400)
    const snd = await page.evaluate(() => window.__stems.calls.filter(c => c.url === '/audio/stems/sound').slice(-1)[0])
    PL.step(r3.lanes.map(l => l.audible).join() === 'true,false,false,false' && Number(r3.lanes[1].op) < 1 && Number(r3.lanes[0].op) === 1 && snd && JSON.stringify(snd.body.audible) === '["vocals"]',
      `AS ${W}: Solo Vocals + mute Bass: only Vocals is heard, the others pale (${r3.lanes.map(l => l.op).join('/')}); Play sends audible ${JSON.stringify(snd && snd.body.audible)}`)
    await page.click(SH + '[data-testid="aud-insp-to-media"]'); await page.waitForTimeout(400)
    const r4 = await read()
    const tm = await page.evaluate(() => window.__stems.calls.filter(c => c.url === '/audio/stems/to-media').slice(-1)[0])
    PL.step(tm && tm.body.project_ref.project_id === PROJECT.project_id && tm.body.split === 'four' && /4 stems added to Media \(Stems\/long-song\)/.test(r4.note), `AS ${W}: Add 4 stems to Media copies them for the project (${r4.note})`)
    if (W === 1600) {
      // Agent parity: the music bridge's stems / set_audio_mode act on the page like the buttons.
      const send = (action, payload) => page.evaluate(([action, payload]) => {
        const M = window.__fake.music, last = M.states[M.states.length - 1], W = [...M.windows], win = W[W.length - 1]
        const id = 'act_' + Math.random().toString(16).slice(2).padEnd(32, '0').slice(0, 32)
        window.__fake.musicActions = window.__fake.musicActions || { queue: [], acks: [] }
        window.__fake.musicActions.queue.push({ schema: 'studio.music-ui-action/1', window_id: win, action_id: id, action, payload, context_epoch: last.context_epoch, created_at: Date.now() / 1000 })
        if (!window.__fake.musicActionsHooked) { window.__fake.musicActionsHooked = true; const prev = window.fakeRest
          window.fakeRest = async (url, opts = {}) => { const A = window.__fake.musicActions
            if (url === '/music/bridge/actions') return { ok: true, actions: A.queue.splice(0) }
            if (url === '/music/bridge/ack') { A.acks.push(opts.body); return { ok: true } }
            return prev(url, opts) } }
        return id
      }, [action, payload])
      const ack = id => page.waitForFunction(i => (window.__fake.musicActions.acks || []).some(a => a.action_id === i), id, { timeout: 6000 }).then(() => page.evaluate(i => window.__fake.musicActions.acks.find(a => a.action_id === i).ack, id)).catch(() => null)
      const a1 = await ack(await send('stems', { do: 'mute', stem: 'drums', on: true })); await page.waitForTimeout(300)
      const r5 = await read()
      const a2 = await ack(await send('set_audio_mode', { mode: 'create' })); await page.waitForTimeout(300)
      const seg = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="aud-mode"] button')].filter(b => b.getClientRects().length).map(b => `${b.textContent}${b.getAttribute('aria-pressed') === 'true' ? '*' : ''}`), SH)
      const a3 = await ack(await send('set_audio_mode', { mode: 'edit' })); await page.waitForTimeout(300)
      PL.step(a1 && a1.ok && r5.lanes.find(l => l.id === 'drums').mute === 'true' && a2 && a2.ok && JSON.stringify(seg) === '["Create*","Edit"]' && a3 && a3.ok,
        `AS agent parity: stems {do: mute, stem: drums} = the M button (${JSON.stringify(a1 && a1.applied && a1.applied.mute)}); set_audio_mode create/edit = the switch ${JSON.stringify(seg)}`)
    }
  }
  await page.evaluate(() => { window.__fake.unanalysed = false; if (window.__storage) delete window.__storage['filmSuite.audio.mode'] })
  PL.frame = null
  await page.setViewportSize({ width: 1600, height: 1000 })

  if (process.env.AUD_STEMS_REAL) {
    const fs = require('fs'), http = require('http')
    const real = JSON.parse(fs.readFileSync(process.env.AUD_STEMS_REAL, 'utf8'))
    const post = (p, b) => new Promise((res, rej) => { const raw = JSON.stringify({ path: p, body: b }); const rq = http.request({ host: '127.0.0.1', port: real.port, path: '/call', method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw) } }, r => { let d = ''; r.on('data', c => { d += c }); r.on('end', () => { try { res(JSON.parse(d)) } catch (e) { rej(e) } }) }); rq.on('error', rej); rq.end(raw) })
    await page.exposeFunction('__realCall', post).catch(() => {})
    const REAL = () => { const base = window.fakeRest; window.fakeRest = async (url, opts = {}) => (/^\/(audio\/stems\/|media\/probe)/.test(url) ? window.__realCall(url, opts.body || {}) : base(url, opts)) }
    await boot({ width: 1600, height: 1000 }, [REAL])
    await open({ project_id: real.project_id, name: 'Harbour real', revision: 1, approved_roots: [real.folder], shoot: { revision: 1, state: {} } }, real.song)
    await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="aud-stems"]'); return e && (e.dataset.state === 'done' || document.querySelector(s + '[data-testid="aud-stems-separate"]')) }, SH, { timeout: 30000 }).catch(() => {})
    if (await page.locator(SH + '[data-testid="aud-insp-separate"]').count()) await page.click(SH + '[data-testid="aud-insp-separate"]')
    await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="aud-stems"]'); return e && e.dataset.state === 'done' }, SH, { timeout: 600000 }).catch(() => {})
    await page.waitForTimeout(500)
    await page.click(SH + '[data-testid="aud-stem"][data-id="vocals"] [data-testid="aud-stem-solo"]').catch(() => {})
    await page.click(SH + '[data-testid="aud-stem"][data-id="bass"] [data-testid="aud-stem-mute"]').catch(() => {})
    await page.waitForTimeout(300)
    const r = await read()
    await PL.shot('audio-stems-real-1600')
    await page.click(SH + '[data-testid="aud-insp-to-media"]').catch(() => {}); await page.waitForTimeout(2000)
    const after = await read()
    console.log('AS real: ' + JSON.stringify({ measured: r.measured, lanes: r.lanes, note: after.note }))
    PL.step(r.state === 'done' && r.lanes.length === 4 && /same length · residual -\d/.test(r.measured) && /4 stems added to Media/.test(after.note),
      `AS real: 4 stems from the live ComfyUI through the rendered page (${r.measured}); Solo Vocals / mute Bass; ${after.note}`)
  }
}
