'use strict'
// Film Suite page-live section MusicMap (run alone with --only MusicMap): the song map rows under the Music waveform
// (lane w6-song item 4). Analyse stays one action: when its job ends the map starts (POST /music/song-map/start, the
// agent's continuo_song_map_start) and the rows show the tracks of studio.song-map/1 on the waveform's clock: a Kick
// mark sits on the beat marker of the same time within 1 px, the hover value equals the map value, each row can be
// hidden and "Show all" brings it back (kept across a reload). The agent's read (GET /music/song-map,
// continuo_song_map_read) answers the same map the rows draw. /music/song-map* answers are the real backend's shapes
// (routes/music/song_map_1.py, pinned by tests/backend/test_song_map.py). 1600 and 496, dark and light.
// w7-spur: the track heads (KONZEPT-SPURKOEPFE-MUSIC): a fixed head column left of the data (96 px; 28 px with initials at
// 496), no name over data (bounding boxes 0), every row's data starts at the ruler's 0 (0 px), the sections once (the band;
// the map's Sections row is gone), bar lines through every track under the data (contrast >= 1.5:1 in pixels), "+ N hidden"
// at the foot of the head column, the waveform height unchanged by hide/show, ruler and waveform fixed while the rows
// scroll, and the agent's set_rows giving the same DOM as the eyes.
module.exports = PL => async () => {
  const page = PL.page
  const SH = '[data-slot="shoot"] '
  const THEMES = require('./music-themes.cjs')
  const paint = mode => page.evaluate(vars => { let st = document.getElementById('music-theme'); if (!vars) { if (st) st.remove(); return } if (!st) { st = document.createElement('style'); st.id = 'music-theme'; document.head.appendChild(st) } st.textContent = ':root{' + Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';') + '}html,body,#root{background:' + vars['--ui-bg-chrome'] + '!important}' }, mode ? THEMES[mode] : null)
  // The fake map of long-song.wav (30 s, beats every 0.5 s from 0.5, downbeats every 2 s): kick on beats 1 and 3,
  // snare on 2 and 4, words on the first bar, a riser, a silence, novelty per beat, levels per 100 ms, melody 10 ms.
  const MAP = () => {
    const S = window.__smap = { calls: [], polls: 0, get installed() { return (window.__storage || {}).__smap_installed !== false }, get done() { return (window.__storage || {}).__smap_done === true } }
    const bar = t => 1 + Math.floor(t / 2) + (t % 2) / 2
    const beats = Array.from({ length: 59 }, (_, i) => (i + 1) * 0.5)
    const ready = (id, name, kind, engine, version, confidence, data) => ({ id, name, kind, status: 'ready', status_label: 'Ready', reason: null, reason_text: null, engine: { id: engine, version }, confidence, data })
    const hits = list => list.map((t, i) => ({ t, bar: bar(t), value: Math.round((0.6 + 0.3 * ((i * 7) % 4) / 3) * 1000) / 1000 }))
    const kick = beats.filter(t => (t % 2) === 0 || (t % 2) === 1).filter((t, i) => i % 2 === 0)
    const snare = beats.filter(t => !kick.includes(t)).filter(t => Number.isInteger(t))
    const map = { schema: 'studio.song-map/1', track_sha256: 'b'.repeat(64), engine_sha256: 'e'.repeat(64), lyrics_sha256: 'f'.repeat(64), duration: 30,
      clock: { unit: 'seconds', beats, downbeats: Array.from({ length: 15 }, (_, i) => i * 2), bars: Array.from({ length: 15 }, (_, i) => ({ n: i + 1, t: i * 2 })), bar_rule: 'bar = 1-based bar number + fraction of the bar' },
      tracks: [
        ready('sections', 'Sections', 'spans', 'songformer-hx8', '5.20.2', 0.71, [{ start: 0, end: 8, bar: 1, label: 'intro', value: null }, { start: 8, end: 16, bar: 5, label: 'verse', value: 0.82 }, { start: 16, end: 24, bar: 9, label: 'chorus', value: 0.64 }, { start: 24, end: 30, bar: 13, label: 'outro', value: 0.66 }]),
        ready('loudness_mix', 'Level', 'curve', 'rms-librosa', '0.11.0', 1, { hop_s: 0.1, unit: 'dBFS', values: Array.from({ length: 300 }, (_, i) => Math.round((-30 + 18 * Math.sin(i / 40)) * 10) / 10) }),
        ready('loudness_instrumental', 'Level (instr.)', 'curve', 'rms-librosa', '0.11.0', 1, { hop_s: 0.1, unit: 'dBFS', values: Array.from({ length: 300 }, (_, i) => Math.round((-34 + 14 * Math.sin(i / 35)) * 10) / 10) }),
        ready('novelty', 'Novelty', 'curve', 'foote-beats-librosa', '0.11.0', 0.48, { points: [{ t: 0, bar: 1, value: 0 }, ...beats.map((t, i) => ({ t, bar: bar(t), value: Math.round(Math.abs(Math.sin(i / 5)) * 1000) / 1000 }))], peaks: [{ t: 8, bar: 5, value: 0.97 }], threshold: 0.4 }),
        ready('kick', 'Kick', 'events', 'adtof-frame-rnn', '85c192e', 0.78, hits(kick)),
        ready('snare', 'Snare', 'events', 'adtof-frame-rnn', '85c192e', 0.74, hits(snare)),
        ready('hat', 'Hat', 'events', 'adtof-frame-rnn', '85c192e', 0, []),
        ready('crash', 'Crash', 'events', 'adtof-frame-rnn', '85c192e', 0.6, [{ t: 8, bar: 5, value: 0.6 }]),
        ready('silence', 'Silence', 'spans', 'rms-librosa', '0.11.0', 1, [{ start: 29, end: 30, bar: 15.5, value: 1 }]),
        ready('risers', 'Risers', 'spans', 'rms-librosa', '0.11.0', 0.91, [{ start: 12, end: 16, bar: 7, value: 0.91 }]),
        ready('melody', 'Melody', 'curve', 'rmvpe-onnx', '1.23.2', 0.83, { hop_s: 0.01, unit: 'Hz', f0_hz: Array.from({ length: 3000 }, (_, i) => (i % 400 < 300 ? Math.round(220 * Math.pow(2, Math.floor(i / 100) % 5 / 12) * 10) / 10 : 0)), notes: [], peaks: [] }),
        ready('words', 'Words', 'events', 'qwen3-forcedaligner-0.6b', '5.20.2', 0.8, [{ t: 0.5, end: 0.9, bar: 1.25, word: 'never', value: 0.81 }, { t: 1.0, end: 1.3, bar: 1.5, word: 'let', value: 0.77 }, { t: 1.5, end: 1.9, bar: 1.75, word: 'go', value: 0.83 }])
      ], stems: { split: 'vocals_rest', source: 'stored', error: null }, job: { requested_device: 'cpu', exit_code: 0 }, made_at: 1, cached: false }
    const notInstalled = () => ({ ...map, engine_sha256: null, tracks: map.tracks.map(t => ({ ...t, status: 'not_installed', status_label: 'Not installed', reason: 'not_installed', reason_text: 'The song engine is not installed', engine: { id: null, version: null }, confidence: null, data: null })) })
    S.map = map
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      if (url.startsWith('/music/song-map')) {
        S.calls.push({ url, method: opts.method || 'POST', body: opts.body ? JSON.parse(JSON.stringify(opts.body)) : null })
        if (url === '/music/song-map/start') { S.job = { id: 'smap_' + '1'.repeat(32), t: 0 }; return { ok: true, job_id: S.job.id, track_sha256: map.track_sha256, status: 'running', progress: 0, stage: 'starting' } }
        if (url.startsWith('/music/song-map/status')) { S.polls++; S.job.t++
          if (S.job.t < 3) return { ok: true, job_id: S.job.id, track_sha256: map.track_sha256, status: 'running', progress: 0.3 * S.job.t, stage: 'analysing' }
          if (window.__storage) window.__storage.__smap_done = true; return { ok: true, job_id: S.job.id, track_sha256: map.track_sha256, status: 'done', progress: 1, stage: 'done', map: S.installed ? map : notInstalled() } }
        if (url.startsWith('/music/song-map?')) return { ok: true, schema: 'studio.song-map/1', track_sha256: map.track_sha256, map: S.installed ? (S.done ? map : null) : notInstalled(), engine: { installed: S.installed, engine_sha256: S.installed ? map.engine_sha256 : null }, job: null }
      }
      return base(url, opts)
    }
  }
  const boot = async (vp, unanalysed = true) => {
    PL.frame = vp.width === 496 ? { w: 496, h: vp.height } : null
    await page.setViewportSize(vp.width === 496 ? { width: 496 + 960, height: vp.height } : vp)
    await page.evaluate(() => { if (window.__storage) { for (const k of Object.keys(window.__storage)) if (!['filmSuite.music.mapRows.hidden', '__smap_done', '__smap_installed'].includes(k)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false } }).catch(() => {})
    PL.shootLive = true
    const kept = await page.evaluate(() => { const out = {}; for (const k of ['filmSuite.music.mapRows.hidden', '__smap_done', '__smap_installed']) if (window.__storage && k in window.__storage) out[k] = window.__storage[k]; return out }).catch(() => ({}))
    PL.savedStorage = { 'filmSuite.page.module': 'shoot', 'filmSuite.page.jobsOpen': false, 'filmSuite.audio.lanesNarrowDefault': true, ...kept } /* Changed by w16-tv item 2 (Tafel 2 MOVED "lane eyes and + N hidden -> Lanes menu"; DESIGN.md head column 88, event lanes 22, curves 32) */
    await PL.install('full', { before: MAP })
    await page.evaluate(u => { window.__fake.unanalysed = u }, unanalysed)
  }
  const PROJECT = { project_id: 'prj_' + '7'.repeat(32), name: 'Harbour', revision: 1, approved_roots: ['C:/music'], shoot: { revision: 1, state: {} } }
  const open = async () => {
    await page.evaluate(p => window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 979 }), PROJECT)
    await page.click('[data-seg="music"]'); await page.waitForTimeout(400)
    await page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['C:/music/long-song.wav'] })
    await require('./audio-edit-open-song.cjs')(page, SH)
    await page.waitForSelector(SH + '[data-testid="mpro-tl"]', { timeout: 20000 }).catch(() => {})
    await page.waitForTimeout(600)
  }
  const analyse = async () => {
    await page.click(SH + '[data-testid="mpro-analyse"]')
    await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="smap"]'); return e && e.dataset.state === 'done' }, SH, { timeout: 15000 }).catch(() => {})
    await page.waitForTimeout(400)
  }
  // w16-tv item 2: the Lanes menu at the tool row hides and shows lanes; the Lanes button names the hidden ones.
  const lanesHidden = () => page.evaluate(s => ((document.querySelector(s + '[data-testid="aud-lanes"]') || { dataset: {} }).dataset.hiddenLanes || ''), SH)
  const toggleLane = async id => { await page.click(SH + '[data-testid="aud-lanes"]'); await page.click(`[data-testid="aud-lane-${id}"]`); await page.keyboard.press('Escape'); await page.waitForSelector('[data-testid="aud-lanes-menu"]', { state: 'detached' }) }
  const showEvery = async () => { for (const id of (await lanesHidden()).split(',').filter(Boolean)) await toggleLane(id) }
  const read = () => page.evaluate(s => {
    const q = x => document.querySelector(s + x), qa = x => [...document.querySelectorAll(s + x)]
    const root = q('[data-testid="smap"]'), wave = q('[data-testid="mpro-wave"]'), tl = q('[data-testid="mpro-tl"]')
    const rows = qa('[data-testid="smap-row"]').map(r => {
      const b = r.getBoundingClientRect(), name = r.querySelector('[data-testid="smap-name"]'), hide = r.querySelector('[data-testid="smap-hide"]')
      return { id: r.dataset.id, name: name ? name.textContent : '', status: r.dataset.status, engine: r.dataset.engine, conf: r.dataset.confidence, h: Math.round(b.height), top: b.top, bottom: b.bottom,
        state: (r.querySelector('[data-testid="smap-state"]') || {}).textContent || '', marks: r.dataset.id === 'words' && r.querySelector('[data-testid="words-region"]') ? [...r.querySelectorAll('[data-testid="words-region"]')].flatMap(g => String(g.dataset.wts || '').split(',').filter(Boolean).map(Number)) : [...r.querySelectorAll('[data-testid="smap-mark"]')].map(m => Number(m.dataset.t)), /* Changed by w18-amapb (owner decision 2: no word ticks at line level): the Words row's event times are the word onsets its regions name (data-wts) */
        hideH: hide ? Math.round(hide.getBoundingClientRect().height) : 0, hideW: hide ? Math.round(hide.getBoundingClientRect().width) : 0, nameFs: name ? parseFloat(getComputedStyle(name).fontSize) : 0,
        nameColor: name ? getComputedStyle(name).color : '', rowBg: getComputedStyle(r).backgroundColor, text: r.textContent }
    })
    const wb = wave && wave.getBoundingClientRect(), tb = tl && tl.getBoundingClientRect()
    // w7-spur (replaces: the last row's bottom inside the timeline): the rows scroll in their own box, which is inside the timeline.
    const rb = q('[data-testid="smap-rows"]') && q('[data-testid="smap-rows"]').getBoundingClientRect()
    return { state: root ? root.dataset.state : null, project: root ? root.dataset.project : null, rows, below: rows.length && wb ? rows[0].top >= wb.bottom - 1 : false, inTl: rows.length && tb && rb ? rb.bottom <= tb.bottom + 1 && rb.top >= wb.bottom - 1 : false,
      showAll: (q('[data-testid="aud-lanes"]') || { dataset: {} }).dataset.hiddenLanes || '', run: (q('[data-testid="smap-run"]') || {}).textContent || '',
      calls: window.__smap ? window.__smap.calls.map(c => c.url.split('?')[0]) : [], analyseButtons: qa('[data-testid="mpro-analyse"]').filter(b => b.getClientRects().length).length,
      tlLeft: tb ? tb.left : 0 }
  }, SH)
  // Every Kick / Snare mark against the beat marker (mpro-mk is-beat) of the same time: max |dx| in px.
  const align = () => page.evaluate(s => {
    // Changed by w16-tv item 2 (AUD-064 grid thinning: beat lines are drawn only >= 12 px apart, so at 496 there are
    // none to compare with): each mark is compared with the x of its beat time on the waveform's own clock (was: with the
    // drawn beat marker), so every mark is still checked against its beat within 1 px and none may be missing.
    const tl = document.querySelector(s + '[data-testid="mpro-tl"]'), wv = document.querySelector(s + '[data-testid="mpro-wave"]').getBoundingClientRect()
    const vs = Number(tl.dataset.viewStart), ve = Number(tl.dataset.viewEnd)
    const beatTimes = Array.from({ length: 59 }, (_, i) => (i + 1) * 0.5)
    const beats = new Map(beatTimes.map(t => [t.toFixed(3), wv.left + ((t - vs) / (ve - vs)) * wv.width]))
    let worst = 0, n = 0, missing = 0
    // Changed by w18-amapb (owner decision 2: at line level the Words lane is regions, no ticks): a Words region's left edge
    // is its first word's onset and is checked against that beat the same way (1 px).
    for (const id of ['kick', 'snare', 'words']) for (const m of document.querySelectorAll(s + `[data-testid="smap-row"][data-id="${id}"] [data-testid="smap-mark"]` + (id === 'words' ? `, [data-testid="smap-row"][data-id="words"] [data-testid="words-region"]` : ''))) {
      const x = beats.get(Number(m.dataset.t).toFixed(3)); if (x == null) { missing++; continue }
      worst = Math.max(worst, Math.abs(m.getBoundingClientRect().left - x)); n++
    }
    return { worst: Math.round(worst * 100) / 100, n, missing }
  }, SH)
  const hover = async (id, t) => {
    const at = await page.evaluate(([s, id, t]) => {
      // w7-spur: x is measured from the row's data edge (its lane), not from the row (which now starts with its head).
      const r = document.querySelector(s + `[data-testid="smap-row"][data-id="${id}"] [data-testid="smap-lane"]`) || document.querySelector(s + `[data-testid="smap-row"][data-id="${id}"]`), tl = document.querySelector(s + '[data-testid="mpro-tl"]')
      r.scrollIntoView({ block: 'nearest' }) // w7-spur: the rows scroll in their own box
      const vs = Number(tl.dataset.viewStart), ve = Number(tl.dataset.viewEnd), b = r.getBoundingClientRect()
      return { x: b.left + ((t - vs) / (ve - vs)) * b.width + 0.5, y: b.top + b.height / 2 }
    }, [SH, id, t])
    await page.mouse.move(at.x, at.y); await page.waitForTimeout(150)
    return page.evaluate(s => (document.querySelector(s + '[data-testid="smap-tip"]') || {}).textContent || '', SH)
  }

  // ---- w7-spur: the track heads ----
  const sendAction = (action, payload) => page.evaluate(([action, payload]) => {
    const M = window.__fake.music, last = M.states[M.states.length - 1], Wn = [...M.windows], win = Wn[Wn.length - 1]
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
  const ackOf = id => page.waitForFunction(i => ((window.__fake.musicActions || {}).acks || []).some(a => a.action_id === i), id, { timeout: 5000 }).then(() => page.evaluate(i => window.__fake.musicActions.acks.find(a => a.action_id === i).ack, id)).catch(() => null)
  // Geometry of every track: head, name, its data (the head's next sibling), the ruler's 0, bar lines.
  const geo = () => page.evaluate(s => {
    const q = x => document.querySelector(s + x), qa = x => [...document.querySelectorAll(s + x)]
    const R = e => { if (!e) return null; const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height } }
    const cut = (a, b) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t))
    const tl = q('[data-testid="mpro-tl"]'), ruler = q('[data-testid="mpro-ruler"]'), rb = R(ruler), zero = rb ? rb.l + ruler.clientLeft : null
    const heads = qa('[data-testid="trk-head"]').filter(h => h.getClientRects().length && !(h.dataset.id === 'time' && !h.title && !h.textContent)) /* Changed by w18-aedit2 item 5 (board 2a: the ruler's gutter is blank, it names no lane; every named head is still measured) */.map(h => {
      const name = h.querySelector('[data-testid="trk-name"], [data-testid="smap-name"]'), data = h.nextElementSibling, eye = h.querySelector('button')
      // What the head shows: the name, or its initial (drawn by ::before) in a narrow pane. Its box: a Range over the text, or the name box.
      const before = name ? getComputedStyle(name, '::before').content : 'none', init = before && before !== 'none' && before !== 'normal' ? before.replace(/^"|"$/g, '') : null
      const range = document.createRange(); if (name) range.selectNodeContents(name)
      const nb = init ? R(name) : name ? (() => { const b = range.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom } })() : null
      const db = R(data)
      return { id: h.dataset.id, w: Math.round(R(h).w * 100) / 100, shown: init || (name ? name.textContent : ''), title: h.title, cut: nb && db ? cut(nb, db) : -1, dataL: db ? db.l : null, dataW: db ? db.w : null, dataT: data ? data.dataset.testid : null,
        eye: eye ? { w: Math.round(R(eye).w), h: Math.round(R(eye).h) } : null, fs: name ? parseFloat(getComputedStyle(name).fontSize) : 0, headL: R(h).l, headR: R(h).r }
    })
    const downs = qa('[data-testid="mpro-marks"] .mpro-mk.is-down').map(m => ({ t: Number(m.dataset.t), x: R(m).l, h: R(m).h }))
    const beatH = Math.max(0, ...qa('[data-testid="mpro-marks"] .mpro-mk.is-beat').map(m => R(m).h))
    const lanes = [...qa('[data-testid="smap-lane"]').map(l => ({ id: l.closest('[data-testid="smap-row"]').dataset.id, el: l })), ...qa('[data-testid="mpro-energy"]').map(l => ({ id: 'energy', el: l }))]
    const rowsBox = R(q('[data-testid="smap-rows"]'))
    const bars = lanes.map(({ id, el }) => {
      const lines = [...el.querySelectorAll('[data-testid="trk-bars"] .mpro-barline')], g = el.querySelector('[data-testid="trk-bars"]'), data = el.querySelector('.smap-data, canvas')
      const dx = lines.map(i => { const d = downs.find(x => Math.abs(x.t - Number(i.dataset.t)) < 1e-6); return d ? Math.abs(R(i).l - d.x) : 99 })
      return { id, n: lines.length, onDown: lines.every(i => downs.some(d => Math.abs(d.t - Number(i.dataset.t)) < 1e-6)), dx: Math.max(0, ...dx), under: g && data ? (Number(getComputedStyle(g).zIndex) || 0) < (Number(getComputedStyle(data).zIndex) || 0) : false, inView: rowsBox && id !== 'energy' ? R(el).b > rowsBox.t && R(el).t < rowsBox.b : true }
    })
    const foot = R(q('[data-testid="trk-foot"]')), footText = (q('[data-testid="smap-show-all"]') || {}).textContent || ''
    const text = (tl ? tl.textContent : '').toLowerCase(), count = w => text.split(w).length - 1
    const energy = R(q('[data-testid="mpro-energy"]')), firstRow = R(q('[data-testid="smap-row"]'))
    return { zero, rulerW: rb ? ruler.clientWidth : 0, heads, downs: downs.length, downH: Math.min(...downs.map(d => d.h)), beatH, bars, foot, footText, wave: R(q('[data-testid="mpro-wave"]')), ruler: rb, rowsBox, tlL: R(tl).l,
      secCount: ['intro', 'verse', 'chorus', 'outro'].map(count), oldStrip: qa('.smap-head').length, gap: energy && firstRow ? Math.round(firstRow.t - energy.b) : null, bandRow: qa('[data-testid="smap-row"][data-id="sections"]').length,
      chips: qa('[data-testid="mpro-ev-tag"]').length }
  }, SH)
  // Bar line contrast in pixels: the line's pixel against the row ground 3 px beside it, in an empty part of the Crash row.
  const PNG = (() => { try { return require('pngjs').PNG } catch { return null } })()
  const contrast = async () => {
    const at = await page.evaluate(s => { const row = document.querySelector(s + '[data-testid="smap-row"][data-id="crash"]'); if (row) row.scrollIntoView({ block: 'nearest' }); const l = document.querySelector(s + '[data-testid="smap-row"][data-id="crash"] .mpro-barline[data-t="4"]') || document.querySelector(s + '[data-testid="smap-row"][data-id="crash"] .mpro-barline'); if (!l) return null; const b = l.getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top + 4) } }, SH)
    if (!at || !PNG) return { ratio: 0, why: at ? 'no pngjs' : 'no bar line' }
    const buf = await page.screenshot({ clip: { x: at.x - 4, y: at.y, width: 9, height: 1 } }), img = PNG.sync.read(buf), dpr = img.width / 9
    const px = i => [0, 1, 2].map(k => img.data[(Math.floor(i * dpr) * 4) + k])
    const lum = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
    const line = px(4), ground = px(1), a = lum(line), b = lum(ground)
    await page.evaluate(s => { const b = document.querySelector(s + '[data-testid="smap-rows"]'); if (b) b.scrollTop = 0 }, SH)
    return { ratio: Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100, line, ground }
  }
  const trackHeads = async (W, mode, tag) => {
    const g = await geo(), HEAD = 104 /* Changed by w39-p2-wins (orchestrator item: full stem names beside M / S): 104, was 88. Changed by w16-tv item 2 (Tafel 2 MOVED "lane eyes and + N hidden -> Lanes menu"; DESIGN.md head column 88, event lanes 22, curves 32) */
    const shown = g.heads.map(h => h.id)
    PL.step(g.heads.length >= 6 && g.heads.every(h => Math.abs(h.w - HEAD) <= 0.5),
      `SPUR ${W} ${mode}${tag}: one head column ${HEAD} px wide left of the data for every track (${g.heads.map(h => `${h.id} ${h.w}`).join(', ')})`)
    PL.step(g.heads.length >= 6 && g.heads.every(h => h.cut === 0), `SPUR ${W} ${mode}${tag}: no name overlaps its own data (bounding-box intersection ${JSON.stringify(g.heads.filter(h => h.cut !== 0).map(h => [h.id, h.cut]))} px², all 0)`)
    const off = g.heads.map(h => ({ id: h.id, d: Math.round((h.dataL - g.zero) * 100) / 100, w: Math.round((h.dataW - g.rulerW) * 100) / 100 }))
    PL.step(off.length >= 6 && off.every(o => o.d === 0 && Math.abs(o.w) <= 1) && g.heads.every(h => Math.abs(h.headR - g.zero) <= 0.5), `SPUR ${W} ${mode}${tag}: every track's data starts at the ruler's 0 (offsets ${JSON.stringify(off.filter(o => o.d !== 0 || Math.abs(o.w) > 1))} ; ${off.length} tracks at 0 px)`)
    const eyes = g.heads.filter(h => h.eye)
    // Maintainer review: at 496 every initial names one track (two L and three S read the same before: Level / Level (instr.),
    // Sections / Snare / Silence).
    if (W === 496) { const shown = g.heads.map(h => h.shown); PL.step(shown.length >= 8 && new Set(shown).size === shown.length, `SPUR 496 ${mode}${tag}: every initial is unique (${g.heads.map(h => `${h.shown}=${h.title}`).join(', ')})`) }
    PL.step(eyes.length === 0 && g.heads.every(h => h.fs === 12 && (h.id === 'words' ? h.title === `${h.shown} · lyrics` : h.shown === h.title)), /* Changed by w18-amapb (owner decision 5): the Words head's tooltip names the source ("Words · lyrics"; the name shown stays "Words") */ /* Changed by w16-tv item 2 (Tafel 2 MOVED "lane eyes and + N hidden -> Lanes menu"; DESIGN.md head column 88, event lanes 22, curves 32) */
      `SPUR ${W} ${mode}${tag}: no eye per lane (${eyes.map(h => h.id).join(', ')}), names 12 px in full at every width (${g.heads.filter(h => h.fs !== 12 || h.shown !== h.title).map(h => `${h.shown}=${h.title} ${h.fs}`).join(', ')})`)
    return g
  }
  const SIZES = [{ width: 1600, height: 1000 }, { width: 496, height: 790 }]
  // w7-spur (replaces: 12 rows starting with Sections): the sections are the band under the ruler only.
  const NAMES = ['Level', 'Level (instr.)', 'Novelty', 'Kick', 'Snare', 'Hat', 'Crash', 'Silence', 'Risers', 'Melody', 'Words']
  for (const vp of SIZES) {
    const W = vp.width
    await page.evaluate(() => { if (window.__storage) for (const k of ['filmSuite.music.mapRows.hidden', '__smap_done', '__smap_installed']) delete window.__storage[k] }).catch(() => {})
    await boot(vp)
    await open()
    const r0 = await read()
    PL.step(!r0.rows.length && !r0.calls.includes('/music/song-map/start'), `MM ${W}: before Analyse no map rows and no map job (${JSON.stringify(r0.calls)})`)
    await analyse()
    // Changed by w16-tv item 2 (DESIGN.md Audio: below 900 px Audio starts with sections, bars/beats and markers; every
    // other lane is one click away in the Lanes menu): at 496 the map rows are shown by that click first.
    if (W === 496) await showEvery()
    const r1 = await read()
    const start = await page.evaluate(() => (window.__smap.calls.find(c => c.url === '/music/song-map/start') || {}).body)
    PL.step(r1.state === 'done' && JSON.stringify(r1.rows.map(r => r.name)) === JSON.stringify(NAMES) && start && start.song === 'C:/music/long-song.wav' && start.project_ref && start.project_ref.project_id === PROJECT.project_id && r1.analyseButtons <= 1,
      `MM ${W}: Analyse (one action) ends in one /music/song-map/start and ${r1.rows.length} rows named ${r1.rows.map(r => r.name).join(', ')} ${JSON.stringify({ state: r1.state, start, buttons: r1.analyseButtons, project: r1.project })}`)
    const extra = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="smap-row"]')].flatMap(r => [...r.querySelectorAll('p, label, h3, h4')].map(e => e.textContent)), SH)
    const CURVES = ['Level', 'Level (instr.)', 'Novelty', 'Melody']
    PL.step(r1.below && r1.inTl && r1.rows.every((r, i) => r.h === (CURVES.includes(NAMES[i]) ? 32 : 22) && r.name === NAMES[i]) && extra.length === 0, /* Changed by w16-tv item 2 (Tafel 2 MOVED "lane eyes and + N hidden -> Lanes menu"; DESIGN.md head column 88, event lanes 22, curves 32) */
      `MM ${W}: rows under the waveform inside the timeline, curves 32 px and events 22 px (${r1.rows.map(r => r.h).join(',')}), labelled with the track name only (no other text ${JSON.stringify(extra)})`)
    const al = await align()
    PL.step(al.n >= 30 && al.missing === 0 && al.worst <= 1, `MM ${W}: ${al.n} Kick/Snare/Words marks sit on their beat markers (max |dx| ${al.worst} px <= 1, ${al.missing} without a beat)`)
    // Hover values = map values.
    const map = await page.evaluate(() => window.__smap.map)
    const kick = map.tracks.find(t => t.id === 'kick').data[3], word = map.tracks.find(t => t.id === 'words').data[1]
    const lvl = map.tracks.find(t => t.id === 'loudness_mix').data, tLvl = 12.34, vLvl = lvl.values[Math.floor(tLvl / lvl.hop_s)]
    if (!(await page.$(SH + '[data-testid="smap-row"][data-id="kick"]'))) { PL.step(false, `MM ${W}: no Kick row to hover`); continue }
    const tipK = await hover('kick', kick.t), tipW = await hover('words', word.t), tipL = await hover('loudness_mix', tLvl)
    // w7-spur (replaces: hover on the Sections row): the section at 17 s is named by the band's own button.
    const tipS = await page.evaluate(([s, t]) => { const tl = document.querySelector(s + '[data-testid="mpro-tl"]'), lane = document.querySelector(s + '[data-testid="mpro-sections"]'); if (!lane) return ''; const b = lane.getBoundingClientRect(), x = b.left + ((t - Number(tl.dataset.viewStart)) / (Number(tl.dataset.viewEnd) - Number(tl.dataset.viewStart))) * b.width; const e = document.elementFromPoint(x, b.top + b.height / 2); const btn = e && e.closest('[data-testid="mpro-section"]'); return btn ? btn.title.toLowerCase() : '' }, [SH, 17])
    PL.step(tipK.includes(kick.value.toFixed(2)) && tipK.includes(`bar ${kick.bar.toFixed(2)}`) && tipW.startsWith(word.word) && tipL === `${vLvl.toFixed(1)} dB` && tipS.startsWith('chorus'),
      `MM ${W}: hover shows the map value: Kick "${tipK}" (map ${kick.value} at bar ${kick.bar}), Words "${tipW}", Level "${tipL}" (map ${vLvl}), Sections "${tipS}"`)
    await page.mouse.move(5, 5)
    // Agent read (continuo_song_map_read = GET /music/song-map) equals what the rows show.
    const agent = await page.evaluate(() => window.fakeRest('/music/song-map?song=' + encodeURIComponent('C:/music/long-song.wav') + '&approved_roots=C%3A%2Fmusic', { method: 'GET' }))
    const ui = (await read()).rows
    // w7-spur (replaces: all 12 tracks as rows): every track but Sections is a row; the Sections labels are the band's.
    const bandNames = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="mpro-section"]')].map(e => e.textContent.toLowerCase()), SH)
    const secTrack = agent.map.tracks.find(t => t.id === 'sections')
    const same = JSON.stringify(secTrack.data.map(x => x.label)) === JSON.stringify(bandNames) && agent.map.tracks.filter(t => t.id !== 'sections').every(t => { const r = ui.find(x => x.id === t.id); return r && r.name === t.name && r.status === t.status && r.engine === (t.engine.id || '') && String(r.conf) === String(t.confidence ?? '') && (!Array.isArray(t.data) || t.kind === 'spans' || JSON.stringify(r.marks) === JSON.stringify(t.data.map(e => e.t))) })
    PL.step(same && agent.map.tracks.length === ui.length + 1, `MM ${W}: agent read (GET /music/song-map) = UI rows: names, status, engine id, confidence and every event time of ${ui.length} rows; Sections = the band (${bandNames.join(', ')})`)
    // ---- w7-spur items 1-3 and 5, both themes ----
    for (const mode of ['dark', 'light']) {
      await paint(mode === 'light' ? 'light' : null); await page.waitForTimeout(250)
      const g = await trackHeads(W, mode, '')
      // Item 2: sections once (the band); the event list's chips stay.
      const menuNames = await page.evaluate(async s => { document.querySelector(s + '[data-testid="aud-lanes"]').click(); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); const n = [...document.querySelectorAll('[data-testid="aud-lanes-menu"] [role="menuitemcheckbox"]')].map(b => b.textContent.trim()); document.querySelector(s + '[data-testid="aud-lanes"]').click(); return n }, SH)
      PL.step(g.bandRow === 0 && g.secCount.every(n => n === 1) && g.heads.some(h => h.id === 'sections' && !h.eye) && menuNames.includes('Sections'), /* Changed by w16-tv item 2 (Tafel 2 MOVED "lane eyes and + N hidden -> Lanes menu"; DESIGN.md head column 88, event lanes 22, curves 32) */
        `SPUR ${W} ${mode}: each section name is in the timeline's text exactly once (intro, verse, chorus, outro: ${g.secCount.join(', ')}), no Sections row, the Lanes menu hides the band (${JSON.stringify(menuNames)})`)
      // Item 3: bar lines through every track, under the data, on the downbeats; downbeats stronger than beats; contrast in pixels.
      const c = await contrast()
      // Changed by w18-aedit item 4 (owner audit 5; board 2a / Pro Tools: the grid runs through Sections and Waveform only, never through a
      // map lane or its text): no bar line in any of the map's tracks, the bar lines of the Sections lane sit on the drawn downbeats.
      // Merged with w18-amap item 2: the Words track is probed on its own as well (asserted, not skipped).
      const wordsBars = await page.evaluate(s => ({ n: [...document.querySelectorAll(s + '[data-testid="smap-row"][data-id="words"] .mpro-barline')].filter(e => e.getClientRects().length).length }), SH)
      const secGrid = await page.evaluate(s => { const al = e => { const cs = e ? getComputedStyle(e) : null; const c = !cs ? '' : (/rgba?\(0, 0, 0, 0\)|transparent/.test(cs.backgroundColor) || cs.backgroundImage === 'none' && cs.backgroundColor === 'rgba(0, 0, 0, 0)' ? cs.borderLeftColor : cs.backgroundColor); const m = /\/\s*([\d.]+)\)$/.exec(c) || /rgba\([^)]*,\s*([\d.]+)\)$/.exec(c); return m ? Number(m[1]) : (c ? 1 : 0) }; const strong = al(document.querySelector(s + '[data-testid="mpro-marks"] .mpro-mk.is-down')) > al(document.querySelector(s + '[data-testid="mpro-marks"] .mpro-mk.is-beat')); const downs = [...document.querySelectorAll(s + '[data-testid="mpro-marks"] .mpro-mk.is-down')].map(e => e.getBoundingClientRect().left); const lines = [...document.querySelectorAll(s + '[data-testid="mpro-sections"] .mpro-barline')].map(e => e.getBoundingClientRect().left); return { n: lines.length, on: lines.every(x => downs.some(d => Math.abs(d - x) <= 1)), strong } }, SH)
      PL.step(g.bars.length >= 10 && g.bars.every(b => b.n === 0) && wordsBars.n === 0 && secGrid.n >= 4 && secGrid.on && g.downH >= g.beatH && secGrid.strong /* board 2a kit .d2-gl: beat and bar lines run the full height; the bar line is the stronger tone (--fw-line-2 over --fw-line) */,
        `SPUR ${W} ${mode}: Changed by w18-aedit: no bar lines in the ${g.bars.length} map tracks (${g.bars.map(b => b.n).join(',')}), Words ${wordsBars.n}; ${secGrid.n} bar lines in Sections on the downbeats (${secGrid.on}), bar tone stronger than beat ${secGrid.strong}, heights ${g.downH}/${g.beatH}; was: bar lines in all tracks (${g.bars.map(b => `${b.id} ${b.n}`).join(', ')}), on the downbeats (max |dx| ${Math.max(...g.bars.map(b => b.dx)).toFixed(2)} px), under the data; downbeat ${Math.round(g.downH)} px > beat ${Math.round(g.beatH)} px; line contrast ${c.ratio}:1 >= 1.5 (pixels ${JSON.stringify([c.line, c.ground])})`)
      PL.step(g.oldStrip === 0 && !g.foot && !g.footText, `SPUR ${W} ${mode}: nothing hidden: no "+ N hidden" and no strip between waveform and rows`)
      await PL.shot(`spur-${W}-${mode}`)
    }
    await paint(null); await page.waitForTimeout(150)
    {
      // Item 1: hiding and showing leave the waveform's height and place unchanged; "+ N hidden" is the head column's foot.
      const g0 = await geo()
      if (process.env.SPUR_DEBUG) console.log('DEBUG', JSON.stringify(await page.evaluate(s => { const out = []; for (let n = document.querySelector(s + '[data-testid="trk-head"][data-id="time"] .mpro-hd-full'); n; n = n.parentElement) { const c = getComputedStyle(n); out.push([String(n.className).slice(0, 20), c.color, c.backgroundColor]); if (out.length > 4) break } return out }, SH)))
      await toggleLane('kick'); await toggleLane('sections')
      const g1 = await geo(), hid1 = (await lanesHidden()).split(',').sort().join()
      PL.step(g1.wave && g0.wave && g1.wave.h >= g0.wave.h /* Changed by w25-audio2 item 1 (Audio board 2: the waveform fills the free lane height, >= 220 px; was a fixed 220): hiding lanes gives the waveform their room */ && Math.abs(g1.wave.t - g0.wave.t) <= 22.5 && !g1.heads.some(h => h.id === 'kick' || h.id === 'sections') && !g1.foot && hid1 === 'kick,sections', /* Changed by w16-tv item 2 (Tafel 2 MOVED "lane eyes and + N hidden -> Lanes menu"; DESIGN.md head column 88, event lanes 22, curves 32) */
        `SPUR ${W}: hiding Kick and the sections band (Lanes menu) keeps the waveform ${g0.wave.h} -> ${g1.wave.h} px; the Lanes button names them hidden (${hid1}), no foot in the head column (${g1.foot && Math.round(g1.foot.l - g1.tlL)}..${g1.foot && Math.round(g1.foot.r - g1.tlL)} px, right edge ${g1.foot && (g1.foot.r - g1.zero).toFixed(1)} px from the data edge, ${g1.foot && g1.foot.w.toFixed(1)} px wide; waveform top ${(g1.wave.t - g0.wave.t).toFixed(1)} px)`)
      await trackHeads(W, 'dark', ' (2 hidden)')
      await PL.shot(`spur-${W}-hidden`)
      const handDom = await page.evaluate(s => ({ rows: [...document.querySelectorAll(s + '[data-testid="smap-row"]')].map(r => r.dataset.id), band: !!document.querySelector(s + '[data-testid="mpro-sections"]'), foot: (document.querySelector(s + '[data-testid="smap-show-all"]') || {}).textContent || '', hidden: (document.querySelector(s + '[data-testid="smap"]') || { dataset: {} }).dataset.hidden }), SH)
      await showEvery()
      const g2 = await geo()
      PL.step(g2.heads.length >= 6 && g2.wave.h === g0.wave.h && g2.wave.t === g0.wave.t && g2.heads.length === g0.heads.length && !g2.foot, `SPUR ${W}: "+ 2 hidden" shows every track again; waveform ${g2.wave.h} px at the same place (${Math.round(g2.wave.t - g0.wave.t)} px)`)
      // Item 5: the agent's set_rows gives the same DOM as the eyes (and [] the same as "+ N hidden"); the order is the map's.
      const a1 = await sendAction('set_rows', { hidden: ['kick', 'sections'] }); const ack1 = await ackOf(a1); await page.waitForTimeout(250)
      const agentDom = await page.evaluate(s => ({ rows: [...document.querySelectorAll(s + '[data-testid="smap-row"]')].map(r => r.dataset.id), band: !!document.querySelector(s + '[data-testid="mpro-sections"]'), foot: (document.querySelector(s + '[data-testid="smap-show-all"]') || {}).textContent || '', hidden: (document.querySelector(s + '[data-testid="smap"]') || { dataset: {} }).dataset.hidden }), SH)
      const a2 = await sendAction('set_rows', { hidden: [] }); const ack2 = await ackOf(a2); await page.waitForTimeout(250)
      const g3 = await geo()
      PL.step(ack1 && ack1.ok === true && JSON.stringify(agentDom) === JSON.stringify(handDom) && ack2 && ack2.ok === true && JSON.stringify(ack2.applied) === JSON.stringify({ rows: { hidden: [] } }) && g3.heads.map(h => h.id).join() === g0.heads.map(h => h.id).join() && g3.wave.h === g0.wave.h,
        `SPUR ${W}: agent parity: set_rows {hidden: [kick, sections]} = the eyes' DOM ${JSON.stringify(agentDom)}; set_rows {hidden: []} = "+ N hidden" (order ${g3.heads.map(h => h.id).join(' ')})`)
      const bad = await sendAction('set_rows', { hidden: 'kick' }); const ackBad = await ackOf(bad)
      PL.step(ackBad && ackBad.ok === false && ackBad.reason_code === 'music_rows_invalid', `SPUR ${W}: set_rows with a malformed list is refused (${ackBad && ackBad.reason_code})`)
      // Item 1: the rows scroll below the fixed ruler and waveform; the head column scrolls with its rows.
      const vpSc = page.viewportSize(); await page.setViewportSize({ width: vpSc.width, height: 640 }); await page.waitForFunction(s => { const l = document.querySelector(s + '[data-testid="smap-rows"]'); return l && l.scrollHeight > l.clientHeight + 20 && !document.getAnimations().some(a => a.playState === 'running') }, SH, { timeout: 5000 }) /* Changed by w17-aedit item 2 (AUD-074: the lane list scrolls only when its lanes exceed the room; a 640 px high window makes them exceed it) */
      const g0s = await geo() /* Changed by w25-audio2 item 1 (Audio board 2: the waveform fills the free lane height, >= 220 px; was a fixed 220): the window is 640 px high now, so the fixed parts are compared with this window's own layout before the scroll */
      const sc = await page.evaluate(s => { const box = document.querySelector(s + '[data-testid="smap-rows"]'); if (!box) return null; const max = box.scrollHeight - box.clientHeight; box.scrollTop = Math.min(48, max); return { max, top: box.scrollTop } }, SH)
      await page.waitForTimeout(150)
      const g4 = await geo()
      const before = id => g0.heads.find(h => h.id === id), moved = g4.heads.filter(h => g0.heads.find(x => x.id === h.id))
      const rowShift = await page.evaluate(([s]) => { const r = document.querySelector(s + '[data-testid="smap-row"][data-id="words"]'); return r ? r.getBoundingClientRect().top : null }, [SH])
      const headWords = await page.evaluate(s => { const h = document.querySelector(s + '[data-testid="smap-row"][data-id="words"] [data-testid="trk-head"]'), d = document.querySelector(s + '[data-testid="smap-row"][data-id="words"] [data-testid="smap-lane"]'); return h && d ? Math.round(h.getBoundingClientRect().top - d.getBoundingClientRect().top) : null }, SH)
      PL.step(sc && sc.max > 0 && sc.top > 0 && g4.ruler.t === g0s.ruler.t && g4.wave.t === g0s.wave.t && g4.wave.h === g0s.wave.h && headWords === 0 && moved.length >= 6,
        `SPUR ${W}: rows scrolled ${sc && sc.top} of ${sc && sc.max} px: ruler (${Math.round(g4.ruler.t - g0s.ruler.t)} px) and waveform (${Math.round(g4.wave.t - g0s.wave.t)} px) stay; each head moves with its row (Words head - data ${headWords} px)`)
      await page.setViewportSize(vpSc) /* Changed by w17-aedit item 2: back to the section's window */
      await PL.shot(`spur-${W}-scrolled`)
      await page.evaluate(s => { const box = document.querySelector(s + '[data-testid="smap-rows"]'); if (box) box.scrollTop = 0 }, SH)
    }
    // Hide a row, show all (resettable), kept across a reload.
    await toggleLane('hat')
    const r2 = await read()
    // w7-spur (replaces: "Show all (1)" in its own strip): the eye hides Hat; "+ 1 hidden" is the head column's foot.
    PL.step(!r2.rows.some(r => r.id === 'hat') && r2.rows.length === 10 && r2.showAll === 'hat', `MM ${W}: the Lanes menu hides Hat (${r2.rows.length} rows, hidden "${r2.showAll}")`) /* Changed by w16-tv item 2 (Tafel 2 MOVED "lane eyes and + N hidden -> Lanes menu"; DESIGN.md head column 88, event lanes 22, curves 32) */
    for (const mode of ['dark', 'light']) {
      await paint(mode === 'light' ? 'light' : null); await page.mouse.move(5, 5); await page.waitForTimeout(200) // the eye shows on a hovered row (496: over the initial)
      const r = await read()
      PL.step(r.rows.every(x => x.hideH === 0 && x.nameFs === 12) && r.rows.every(x => x.nameColor !== x.rowBg), `MM ${W} ${mode}: no hide control on a row (Lanes menu), names 12 px and visible on the row`) /* Changed by w16-tv item 2 (Tafel 2 MOVED "lane eyes and + N hidden -> Lanes menu"; DESIGN.md head column 88, event lanes 22, curves 32) */
      // The name sits on its head's opaque plate: the topmost element at every point of the name text is the name
      // (w7-spur: the plate is the head, beside the lane, no longer a plate over it; the name's own text spans count).
      const plate = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="smap-name"]')].map(n => {
        n.scrollIntoView({ block: 'nearest' })
        const head = n.closest('[data-testid="trk-head"]') || n, b = n.getBoundingClientRect(), bg = getComputedStyle(head).backgroundColor, m = bg.match(/rgba?\(([^)]+)\)/), a = m && m[1].split(',').length === 4 ? Number(m[1].split(',')[3]) : bg === 'rgba(0, 0, 0, 0)' ? 0 : 1
        const pts = [0.2, 0.5, 0.8].map(f => document.elementFromPoint(b.left + 1 + f * Math.max(0, b.width - 2), b.top + b.height / 2))
        n.closest('[data-testid="smap-rows"]').scrollTop = 0
        return { name: n.textContent, alpha: a, top: pts.every(e => e && n.contains(e)), w: Math.round(b.width), on: pts.filter(e => !(e && n.contains(e))).map(e => e ? `${e.tagName}.${typeof e.className === 'string' ? e.className : ''}#${(e.dataset && e.dataset.testid) || ''}` : null).slice(0, 2) }
      }), SH)
      PL.step(plate.length && plate.every(p => p.alpha === 1 && p.top), `MM ${W} ${mode}: every row name is on an opaque plate, topmost ${JSON.stringify(plate.filter(p => !(p.alpha === 1 && p.top)))}`)
      await PL.shot(`music-map-${W}-${mode}`)
    }
    await paint(null)
    if (W === 1600) {
      await boot(vp, false); await open(); await page.waitForTimeout(800)
      const r3 = await read()
      const dbg = await page.evaluate(() => ({ st: Object.keys(window.__storage || {}), smap: window.__smap && { installed: window.__smap.installed, done: window.__smap.done, calls: window.__smap.calls.map(c => c.url.slice(0, 40)) } }))
      PL.step(!r3.rows.some(r => r.id === 'hat') && r3.rows.length === 10 && !r3.calls.includes('/music/song-map/start'), `MM ${W}: after a reload the song opens with the kept map (read only, no new job) and Hat stays hidden ${JSON.stringify({ n: r3.rows.length, dbg })}`)
      await toggleLane('hat')
      const r4 = await read()
      PL.step(r4.rows.length === 11 && !r4.showAll, `MM ${W}: the Lanes menu brings Hat back (${r4.rows.length})`) /* Changed by w16-tv item 2 (Tafel 2 MOVED "lane eyes and + N hidden -> Lanes menu"; DESIGN.md head column 88, event lanes 22, curves 32) */
      // Engine absent: every row is named "Not installed", never filled by another method.
      await page.evaluate(() => { window.__storage.__smap_installed = false; delete window.__storage.__smap_done })
      await boot(vp, false)
      await open(); await page.waitForTimeout(800)
      const r5 = await read()
      const need5 = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="smap-need-engine"]')].map(e => ({ n: e.dataset.count, text: e.textContent, title: e.title })), SH)
      PL.step(r5.rows.length === 0 && need5.length === 1 && need5[0].n === '11' && need5[0].text === 'Song engine' /* Changed by w39-p2-detail2 (decided, rule 8): no sentence on the lane, the count is a tooltip fact */ && need5[0].title.startsWith('Song engine (SongFormer) · Needed by 11 lanes: ') && need5[0].title.slice('Song engine (SongFormer) · Needed by 11 lanes: '.length).split(' · ').length === 11 && !/Install/.test(need5[0].text) /* Changed by w18-aedit2 item 5 (owner Q1: the tooltip names the engine, no Install… control) */, `MM ${W}: engine absent: Changed by w18-aedit item 4 (AUD-128; was 11 "Not installed" rows): ONE row names the 11 lanes the song engine fills, never filled by another method ${JSON.stringify(need5)}`)
      await PL.shot('music-map-not-installed-1600')
    }
  }
  await page.evaluate(() => { window.__fake.unanalysed = false; if (window.__storage) for (const k of ['filmSuite.music.mapRows.hidden', '__smap_done', '__smap_installed']) delete window.__storage[k] })
  // Leave the page as every section expects it (the 496 frame and its viewport leaked into the next section).
  PL.frame = null; await page.setViewportSize({ width: 1600, height: 1000 })
}
