'use strict'
// Film Suite page-live section W18Amapc (run alone with --only W18Amapc): lane w18-amapc.
// Item 1 (AUD-139): a song map stored before word recognition (install 121: no words_transcriber, Words "No lyrics").
// The read (GET /music/song-map, the agent's continuo_song_map_read) answers the stored map at once with the words job
// it started (kind "words", stage "words", progress); the Words lane shows "Reading words…" and the progress (no "No
// lyrics", monochrome, no other prose), then the regions when the job is done, without a reload and without a click.
// The fake answers exactly the real route's shapes (routes/music/song_map_1.py). Every wait waits for a signal.
module.exports = PL => async () => {
  const page = PL.page
  const SH = '[data-slot="shoot"] '
  const THEMES = require('./music-themes.cjs')
  const paint = mode => page.evaluate(vars => { let st = document.getElementById('music-theme'); if (!vars) { if (st) st.remove(); return } if (!st) { st = document.createElement('style'); st.id = 'music-theme'; document.head.appendChild(st) } st.textContent = ':root{' + Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';') + '}' }, mode === 'light' ? THEMES.light : null)
  const settled = () => page.waitForFunction(() => !document.getAnimations().some(a => a.playState === 'running'), null, { timeout: 5000 })
  const OLD = () => {
    const base = window.fakeRest
    const dur = 30, spb = 2
    const downbeats = Array.from({ length: 15 }, (_, i) => i * spb)
    const beats = downbeats.flatMap(t => [t, t + 0.5, t + 1, t + 1.5])
    const row = (id, name, kind, data, extra = {}) => ({ id, name, kind, status: 'ready', status_label: 'Ready', reason: null, reason_text: null, engine: { id: 'x', version: '1' }, confidence: 0.8, data, ...extra })
    const keep = [
      row('sections', 'Sections', 'spans', [{ start: 0, end: 2.2, label: 'Intro' }, { start: 2.2, end: 12, label: 'Verse' }, { start: 12, end: 24, label: 'Chorus' }, { start: 24, end: 30, label: 'Outro' }]),
      row('loudness_mix', 'Level', 'curve', { hop_s: 1, unit: 'dBFS', values: Array.from({ length: dur }, (_, i) => -30 + 12 * Math.sin(i / 7)) }),
      row('kick', 'Kick', 'events', Array.from({ length: 15 }, (_, i) => ({ t: i * 2, bar: i + 1, value: 0.8 })))
    ]
    // The install-121 words track (song_map.assemble without lyrics, before the recognizer).
    const noLyrics = { id: 'words', name: 'Words', kind: 'events', status: 'no_lyrics', status_label: 'No lyrics', reason: 'no_lyrics', reason_text: 'The project has no lyrics for this song', engine: { id: 'qwen3-forced-aligner', version: null }, confidence: null, data: null }
    // Invented lines (no lyric of a real song in the repo).
    const text = ['Harbour lights are calling me home', 'over the water slow and low', 'every wave a word I never said', 'hold the line']
    const starts = [3.1, 8.2, 14.5, 21.0]
    const words = [], lines = []
    text.forEach((ln, i) => { const ws = ln.split(' '); ws.forEach((w, k) => words.push({ t: +(starts[i] + 0.4 * k).toFixed(2), end: +(starts[i] + 0.4 * k + 0.34).toFixed(2), bar: 1, word: w, value: 0.9 })); lines.push({ t: starts[i], end: +(starts[i] + 0.4 * ws.length).toFixed(2), bar: 1, text: ln }) })
    const done = { ...noLyrics, status: 'ready', status_label: 'Ready', reason: null, reason_text: null, engine: { id: 'faster-whisper-large-v3', version: '1.2.1' }, source: 'transcribed', data: words, lines }
    const map = w => ({ schema: 'studio.song-map/1', track_sha256: 'f'.repeat(64), engine_sha256: 'e'.repeat(64), lyrics_sha256: null, duration: dur, tracks: [...keep, w] })
    const S = window.__amapc = { reads: 0, polls: 0, release: false, jobId: 'smap_' + 'c'.repeat(32), calls: [] }
    const job = () => ({ ok: true, job_id: S.jobId, track_sha256: 'f'.repeat(64), status: 'running', progress: Math.min(0.9, 0.05 + 0.1 * S.polls), stage: 'words', kind: 'words' })
    window.fakeRest = async (url, opts = {}) => {
      const b = opts.body || {}
      if (url === '/music/analyze' && /long-song-c/.test(String(b.path || ''))) return { proxy_path: 'C:/proxy/long-song-amapc.wav', source_sha256: 'f'.repeat(64), decoded_audio: { duration_seconds: dur },
        beats, downbeats, sections: [{ time: 0, label: 'Intro' }, { time: 2.2, label: 'Verse' }], accents: [], tempo_global: { bpm: 120, confidence: 0.9, status: 'fixed' }, meter: { value: 4, status: 'fixed' } }
      if (url === '/music/peaks' && /long-song-c/.test(String(b.path || ''))) return { peaks: Array.from({ length: dur * 20 }, (_, i) => { const a = 0.3 + 0.4 * Math.abs(Math.sin(i / 17)); return [-a, a] }), buckets_per_sec: 20 }
      if (url.startsWith('/music/song-map')) S.calls.push(url.split('?')[0])
      if (url.startsWith('/music/song-map?')) { S.reads++; return { ok: true, schema: 'studio.song-map/1', track_sha256: 'f'.repeat(64), map: S.done ? map(done) : map(noLyrics), engine: { installed: true, engine_sha256: 'e'.repeat(64) }, job: S.done ? null : job() } }
      if (url.startsWith('/music/song-map/status')) { S.polls++; if (S.release) { S.done = true; return { ok: true, job_id: S.jobId, track_sha256: 'f'.repeat(64), status: 'done', progress: 1, stage: 'done', kind: 'words', map: map(done) } } return job() }
      return base(url, opts)
    }
  }
  const boot = async (vp, mode) => {
    PL.frame = vp.width === 496 ? { w: 496, h: vp.height } : null
    await page.setViewportSize(vp.width === 496 ? { width: 496 + 960, height: vp.height } : vp)
    await page.evaluate(() => { if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false; window.__storage['filmSuite.audio.lanesNarrowDefault'] = true } })
    await page.goto('about:blank') // w18-amapd (D5 cause, same race as W18Amap): leave the previous page so its debounced Shoot context save cannot write the old track back into the storage PL.install seeds from
    PL.savedStorage = { 'filmSuite.page.module': 'shoot', 'filmSuite.page.jobsOpen': false, 'filmSuite.audio.lanesNarrowDefault': true }
    await PL.install('full', { before: OLD })
    await page.evaluate(p => window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 1819 }), { project_id: 'prj_' + '9'.repeat(32), name: 'Harbour', revision: 1, approved_roots: ['C:/music'], shoot: { revision: 1, state: {} } })
    await page.click('[data-seg="music"]')
    await page.waitForSelector(SH + '[data-testid="fmu"]')
    await page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['C:/music/long-song-c.mp3'] })
    await require('./audio-edit-open-song.cjs')(page, SH) /* AUD-055: no picker on empty Audio; the song arrives as from Media */
    await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="mpro"]'); return e && e.dataset.analysis === 'done' && document.querySelector(s + '.smap-row[data-id="words"]') }, SH, { timeout: 15000 })
    await paint(mode)
    await settled()
  }
  const wordsRow = () => page.evaluate(s => {
    const row = document.querySelector(s + '.smap-row[data-id="words"]')
    if (row) row.scrollIntoView({ block: 'nearest' })
    const run = row && row.querySelector('[data-testid="words-running"]')
    const state = row && row.querySelector('[data-testid="smap-state"]')
    const rgb = v => (String(v).match(/[\d.]+/g) || []).slice(0, 3).map(Number)
    const c = run ? rgb(getComputedStyle(run).color) : null
    return { row: Boolean(row), running: run ? [...run.querySelectorAll('span')].map(e => e.textContent).join('|') : null, progress: run ? Number(run.dataset.progress) : null, job: run ? run.dataset.job : null,
      mono: c ? Math.max(...c) - Math.min(...c) <= 12 : null, size: run ? getComputedStyle(run).fontSize : null,
      state: state ? state.textContent : null, regions: row ? row.querySelectorAll('[data-testid="words-region"]').length : 0,
      lines: row ? [...row.querySelectorAll('[data-testid="words-line"]')].map(e => e.textContent) : [],
      smapRun: Boolean(document.querySelector(s + '[data-testid="smap-run"]')) }
  }, SH)

  for (const [vp, mode] of [[{ width: 1600, height: 1000 }, 'light'], [{ width: 496, height: 790 }, 'dark']]) {
    const W = `${vp.width} ${mode}`
    await boot(vp, mode)
    // The read answers the stored map with the running words job: the lane names it and its progress, never "No lyrics".
    await page.waitForFunction(s => document.querySelector(s + '[data-testid="words-running"]') && window.__amapc.polls >= 2, SH, { timeout: 8000 })
    // w22-words (Words job entry, DESIGN Job row: Job · state): the read's words job is a row of the Jobs popover named
    // "Words" with a state word; its row ends Done when the job ends. Reads the popover's row, opened and closed by its toggle.
    const jobsRow = async want => {
      await page.click('[data-testid="film-suite-jobs-toggle"]')
      await page.waitForSelector('[data-testid="film-suite-jobs"]')
      if (want) await page.waitForFunction(w => [...document.querySelectorAll('[data-testid="film-suite-jobs"] .fsb-jobrow')].some(r => /\bWords\b/.test(r.innerText) && r.innerText.includes(w)), want, { timeout: 8000 })
      const rows = await page.evaluate(() => [...document.querySelectorAll('[data-testid="film-suite-jobs"] .fsb-jobrow')].map(r => r.innerText.replace(/\s+/g, ' ').trim()).filter(t => /\bWords\b/.test(t)))
      await page.click('[data-testid="film-suite-jobs-toggle"]')
      await page.waitForSelector('[data-testid="film-suite-jobs"]', { state: 'detached' })
      return rows
    }
    const jr = await jobsRow('Running')
    PL.step(jr.length === 1 && /^◌ Audio Words Running \d+:\d\d$/.test(jr[0]),
      `W18Amapc ${W}: w22-words the read's words job is one row of the Jobs popover, named "Words" with its state (${JSON.stringify(jr)})`)
    const a = await wordsRow()
    PL.step(a.row && /^Reading words…\|\d+ %$/.test(a.running || '') && a.progress > 0 && a.job === 'smap_' + 'c'.repeat(32) && a.state === null && a.mono && a.size === '12px' && !a.smapRun,
      `W18Amapc ${W}: item 1 a stored map without words_transcriber opens with "Reading words… N %" in the Words lane (the read's words job, polled), no "No lyrics" ${JSON.stringify(a)}`)
    await PL.shot(`w18amapc-1-running-${vp.width}-${mode}`)
    // The job ends: the regions arrive without a reload and without a click.
    await page.evaluate(() => { window.__amapc.release = true })
    await page.waitForFunction(s => document.querySelectorAll(s + '.smap-row[data-id="words"] [data-testid="words-region"]').length >= 4, SH, { timeout: 8000 })
    await settled()
    const b = await wordsRow()
    const reads = await page.evaluate(() => window.__amapc.reads)
    PL.step(b.regions >= 4 && b.running === null && b.state === null && reads === 1,
      `W18Amapc ${W}: item 1 the words job ends and the Words lane draws ${b.regions} regions (no reload: ${reads} read) ${JSON.stringify(b)}`)
    await PL.shot(`w18amapc-1-words-${vp.width}-${mode}`)
    const jd = jr.length ? await jobsRow('Done') : []
    PL.step(jd.length === 1 && /^Audio Words Done\b/.test(jd[0]),
      `W18Amapc ${W}: w22-words when the words job ends its Jobs row reads Done, still one row (${JSON.stringify(jd)})`)
  }

  // Item 2 (AUD-140; Logic's Arrangement track: name -> initial, never unnamed): at whole-song zoom on song A and song B (their real parts, audio-edit-songs.json) at 1456 and 1600 px every part with >= 12 px room shows text
  // (full name, >= 3 letters + "…", or its initial), the text never wider than its part; Intro of song B shows "I".
  {
    const SONGS = JSON.parse(JSON.stringify(require('./audio-edit-songs.json')))
    // Irregular interval next to the real ones (brief 5a): song B with a 2.2 s pick-up part (~14 px whole song).
    SONGS.short = { ...SONGS.songB, sections: [{ start: 0, end: 2.2, label: 'intro' }, ...SONGS.songB.sections.map((x, i) => (i === 0 ? { ...x, start: 2.2, label: 'verse' } : x))] }
    const PARTS = () => {
      const { songs } = window.__w18Amapc2
      const base = window.fakeRest
      const pick = p => (/song-a/i.test(String(p || '')) ? songs.songA : /short-intro/i.test(String(p || '')) ? songs.short : /song-b/i.test(String(p || '')) ? songs.songB : null)
      window.fakeRest = async (url, opts = {}) => {
        const b = opts.body || {}
        if (url === '/music/analyze' && pick(b.path)) { const s = pick(b.path); const db = s.downbeats, spb = (db[db.length - 1] - db[0]) / (db.length - 1)
          return { proxy_path: null, source_sha256: (s === songs.songA ? 'a' : 'b').repeat(64), decoded_audio: { duration_seconds: s.duration }, beats: db.flatMap(t => [t, t + spb / 4, t + spb / 2, t + 3 * spb / 4]), downbeats: db,
            sections: s.basic_sections, accents: [], key: s.key, mode: s.mode, key_confidence: s.key_confidence, tempo_global: { bpm: s.bpm, confidence: 0.9, status: 'fixed' }, meter: { value: 4, status: 'fixed' } } }
        if (url === '/music/peaks' && pick(b.path)) { const s = pick(b.path); return { peaks: Array.from({ length: Math.ceil(s.duration * 20) }, (_, i) => { const a = 0.35 + 0.45 * Math.abs(Math.sin(i / 37)); return [-a, a] }), buckets_per_sec: 20 } }
        if (url.startsWith('/music/song-map?')) { const u = decodeURIComponent(url); const s = /song-a/i.test(u) ? songs.songA : /short-intro/i.test(u) ? songs.short : /song-b/i.test(u) ? songs.songB : null
          if (s) { const ready = (id, name, kind, data) => ({ id, name, kind, status: 'ready', status_label: 'Ready', reason: null, reason_text: null, engine: { id: 'x', version: '1' }, confidence: 0.8, data })
            return { ok: true, schema: 'studio.song-map/1', track_sha256: 'c'.repeat(64), map: { schema: 'studio.song-map/1', track_sha256: 'c'.repeat(64), duration: s.duration, tracks: [ready('sections', 'Sections', 'spans', s.sections.map(x => ({ ...x, bar: 1, value: null }))), ready('hat', 'Hat', 'events', s.hat.map(h => ({ t: h.t, bar: 1, value: h.value })))] }, engine: { installed: true, engine_sha256: 'e'.repeat(64) }, job: null } } }
        return base(url, opts)
      }
    }
    const FILES = { songA: 'C:/music/song-a.mp3', songB: "C:/music/song-b.mp3", short: "C:/music/song-b short-intro.mp3" }
    for (const song of ['songB', 'songA', 'short']) {
      for (const w of [1456, 1600]) {
        PL.frame = null
        await page.setViewportSize({ width: w, height: 1000 })
        await page.evaluate(() => { if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false; window.__storage['filmSuite.audio.lanesNarrowDefault'] = true } })
        await page.goto('about:blank') // w18-amapd (D5 cause, same race as W18Amap): leave the previous page so its debounced Shoot context save cannot write the old track back into the storage PL.install seeds from
        PL.savedStorage = { 'filmSuite.page.module': 'shoot', 'filmSuite.page.jobsOpen': false, 'filmSuite.audio.lanesNarrowDefault': true }
        await PL.install('full', { before: [new Function(`window.__w18Amapc2 = ${JSON.stringify({ songs: SONGS })}`), PARTS] })
        await page.evaluate(p => window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 1820 }), { project_id: 'prj_' + '7'.repeat(32), name: 'Harbour', revision: 1, approved_roots: ['C:/music'], shoot: { revision: 1, state: {} } })
        await page.click('[data-seg="music"]')
        await page.waitForSelector(SH + '[data-testid="fmu"]')
        await page.evaluate(f => { window.hermesDesktop.selectPaths = async () => [f] }, FILES[song])
        await require('./audio-edit-open-song.cjs')(page, SH) /* AUD-055: no picker on empty Audio; the song arrives as from Media */
        await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="mpro"]'); return e && e.dataset.analysis === 'done' && (document.querySelector(s + '[data-testid="mpro-sections"]') || {}).dataset?.source === 'song-map' }, SH, { timeout: 15000 })
        await settled()
        const g = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="mpro-section"]')].filter(e => e.getClientRects().length).map(e => { const b = e.getBoundingClientRect(), sp = e.firstChild, sb = sp ? sp.getBoundingClientRect() : null
          return { name: e.dataset.label, text: e.textContent, room: Math.round(b.width * 10) / 10, inside: !sb || sb.width === 0 || (sb.left >= b.left - 0.5 && sb.right <= b.right + 0.5), clipped: sp ? sp.scrollWidth > sp.clientWidth + 0.5 : false,
            need: (() => { const c = document.createElement('canvas').getContext('2d'); c.font = `${getComputedStyle(e).fontSize} ${getComputedStyle(e).fontFamily}`; return c.measureText(String(e.dataset.label).slice(0, 2)).width + 2 + 4 })() } }), SH)
        // Changed by w18-amapd D2 (owner: a lone initial reads like a divider): the two-letter short form, no text only below the chip's measured width + 4 px.
        const bad = g.filter(x => (x.room >= Math.max(12, x.need) && !x.text) || !x.inside || x.clipped || !(x.text === '' || x.text === x.name || /^.{3,}…$/.test(x.text) || (x.text.length === 2 && x.text === { Intro: 'In', Verse: 'Ve', Chorus: 'Ch', Bridge: 'Br', Outro: 'Ou', Solo: 'So', Instrumental: 'Is' }[x.name])))
        const intro = g[0]
        PL.step(g.length >= 4 && bad.length === 0 && (song === 'songA' || (intro.name === 'Intro' && (intro.text.length >= 2 || intro.room < intro.need))) /* Changed by w18-amapd D2: >= 2 letters (was >= 1) */ && (song !== 'short' || intro.text === (intro.room >= intro.need ? 'In' : '')) /* Changed by w18-amapd D2 (was 'I') */,
          `W18Amapc ${song} ${w}: item 2 every song part with >= 12 px room shows text (${JSON.stringify(g.map(x => `${x.text || '·'}@${x.room}`))}; bad ${JSON.stringify(bad)})`)
        if (w === 1456) await PL.shot(`w18amapc-2-parts-${song}-${w}-dark`)
      }
    }
  }

  // Item 3 (AUD-141; Ableton / Logic overviews: a smoothed envelope of dense events): song-a whole song at 1456 px (the
  // artist's window) and 1600: Kick/Snare/Hat each draw ONE filled area (one path, --fw-t3 family, no ticks) whose top
  // edge changes by <= 3 px between neighbouring columns in >= 95 % of columns; zoomed to <= 8 s single 1 px ticks again,
  // one per hit in view. Pixel proof: the Hat lane's top ink edge per column read from a screenshot.
  {
    const SONGS = JSON.parse(JSON.stringify(require('./audio-edit-songs.json')))
    const DRUMS = () => {
      const { s } = window.__w18Amapc3
      const base = window.fakeRest
      window.fakeRest = async (url, opts = {}) => {
        const b = opts.body || {}
        if (url === '/music/analyze' && /song-a/i.test(String(b.path || ''))) { const db = s.downbeats, spb = (db[db.length - 1] - db[0]) / (db.length - 1)
          return { proxy_path: null, source_sha256: 'a'.repeat(64), decoded_audio: { duration_seconds: s.duration }, beats: db.flatMap(t => [t, t + spb / 4, t + spb / 2, t + 3 * spb / 4]), downbeats: db,
            sections: s.basic_sections, accents: [], key: s.key, mode: s.mode, key_confidence: s.key_confidence, tempo_global: { bpm: s.bpm, confidence: 0.9, status: 'fixed' }, meter: { value: 4, status: 'fixed' } } }
        if (url === '/music/peaks' && /song-a/i.test(String(b.path || ''))) return { peaks: Array.from({ length: Math.ceil(s.duration * 20) }, (_, i) => { const a = 0.35 + 0.45 * Math.abs(Math.sin(i / 37)); return [-a, a] }), buckets_per_sec: 20 }
        if (url.startsWith('/music/song-map?') && /song-a/i.test(decodeURIComponent(url))) {
          const ready = (id, name, kind, data) => ({ id, name, kind, status: 'ready', status_label: 'Ready', reason: null, reason_text: null, engine: { id: 'x', version: '1' }, confidence: 0.8, data })
          const db = s.downbeats, spb = (db[db.length - 1] - db[0]) / (db.length - 1)
          const tracks = [ready('sections', 'Sections', 'spans', s.sections.map(x => ({ ...x, bar: 1, value: null }))),
            ready('kick', 'Kick', 'events', s.hat.filter((_, i) => i % 4 === 0).map(h => ({ t: h.t, bar: 1, value: h.value }))), ready('snare', 'Snare', 'events', s.hat.filter((_, i) => i % 4 === 2).map(h => ({ t: h.t, bar: 1, value: h.value }))),
            ready('hat', 'Hat', 'events', s.hat.map(h => ({ t: h.t, bar: 1, value: h.value })))]
          return { ok: true, schema: 'studio.song-map/1', track_sha256: 'c'.repeat(64), map: { schema: 'studio.song-map/1', track_sha256: 'c'.repeat(64), duration: s.duration, clock: { beats: db.flatMap(t => [t, t + spb / 4, t + spb / 2, t + 3 * spb / 4]), downbeats: db }, tracks }, engine: { installed: true, engine_sha256: 'e'.repeat(64) }, job: null }
        }
        return base(url, opts)
      }
    }
    for (const [w, mode] of [[1456, 'dark'], [1600, 'light']]) {
      PL.frame = null
      await page.setViewportSize({ width: w, height: 1000 })
      await page.evaluate(() => { if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false; window.__storage['filmSuite.audio.lanesNarrowDefault'] = true } })
      await page.goto('about:blank') // w18-amapd (D5 cause, same race as W18Amap): leave the previous page so its debounced Shoot context save cannot write the old track back into the storage PL.install seeds from
      PL.savedStorage = { 'filmSuite.page.module': 'shoot', 'filmSuite.page.jobsOpen': false, 'filmSuite.audio.lanesNarrowDefault': true }
      await PL.install('full', { before: [new Function(`window.__w18Amapc3 = ${JSON.stringify({ s: SONGS.songA })}`), DRUMS] })
      await page.evaluate(p => window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 1821 }), { project_id: 'prj_' + '6'.repeat(32), name: 'Harbour', revision: 1, approved_roots: ['C:/music'], shoot: { revision: 1, state: {} } })
      await page.click('[data-seg="music"]')
      await page.waitForSelector(SH + '[data-testid="fmu"]')
      await page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['C:/music/song-a.mp3'] })
      await require('./audio-edit-open-song.cjs')(page, SH) /* AUD-055: no picker on empty Audio; the song arrives as from Media */
      await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="mpro"]'); return e && e.dataset.analysis === 'done' && document.querySelector(s + '.smap-row[data-id="hat"]') }, SH, { timeout: 15000 })
      await paint(mode)
      await settled()
      const g = await page.evaluate(s => ['kick', 'snare', 'hat'].map(id => { const r = document.querySelector(s + '.smap-row[data-id="' + id + '"]'); if (r) r.scrollIntoView({ block: 'nearest' }); const d = r && r.querySelector('[data-testid="smap-dens"]'); const p = d && d.querySelector('path'); const lane = r && r.querySelector('[data-testid="smap-lane"]')
        const ys = d ? String(d.dataset.ys || '').split(',').filter(Boolean).map(Number) : []
        let ok = 0; for (let i = 1; i < ys.length; i++) if (Math.abs(ys[i] - ys[i - 1]) <= 3) ok++
        const fill = p ? getComputedStyle(p).fill : null, rgb = (String(fill).match(/[\d.]+/g) || []).slice(0, 3).map(Number)
        const lb = lane ? lane.getBoundingClientRect() : null, sb = d && d.querySelector('svg') ? d.querySelector('svg').getBoundingClientRect() : null
        return { id, paths: d ? d.querySelectorAll('path').length : 0, ticks: r ? r.querySelectorAll('.smap-tick').length : 0, cols: ys.length, calm: ys.length > 1 ? Math.round(ok / (ys.length - 1) * 1000) / 10 : 0,
          range: ys.length ? [Math.min(...ys), Math.max(...ys)] : null, mono: rgb.length === 3 && Math.max(...rgb) - Math.min(...rgb) <= 12, base: lb && sb ? Math.round((lb.bottom - sb.bottom) * 10) / 10 : null,
          clip: lane ? { x: Math.ceil(lb.left) + 2, y: Math.ceil(lb.top) + 1, width: Math.floor(lb.width) - 4, height: Math.floor(lb.height) - 2 } : null } }), SH)
      PL.step(g.every(d => d.paths === 1 && d.ticks === 0 && d.cols > 100 && d.calm >= 95 && d.mono && d.range[0] < d.range[1] && d.base !== null && d.base <= 4),
        `W18Amapc song-a ${w} ${mode}: item 3 Kick/Snare/Hat each one filled envelope, top edge calm (${JSON.stringify(g.map(d => ({ id: d.id, paths: d.paths, ticks: d.ticks, cols: d.cols, calm: d.calm, mono: d.mono, base: d.base })))})`)
      // Pixel proof on the Hat lane: the top ink row per column (ink = differs from the lane's most frequent colour by >= 16).
      const hat = g[2]
      await page.evaluate(s => document.querySelector(s + '.smap-row[data-id="hat"]').scrollIntoView({ block: 'nearest' }), SH)
      const clip = await page.evaluate(s => { const b = document.querySelector(s + '.smap-row[data-id="hat"] [data-testid="smap-lane"]').getBoundingClientRect(); return { x: Math.ceil(b.left) + 2, y: Math.ceil(b.top) + 1, width: Math.floor(b.width) - 4, height: Math.floor(b.height) - 2 } }, SH)
      const buf = await page.screenshot({ clip })
      const px = await page.evaluate(async b64 => {
        const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode()
        const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x2 = c.getContext('2d'); x2.drawImage(img, 0, 0)
        const d = x2.getImageData(0, 0, c.width, c.height).data, at = (x, y) => { const i = (y * c.width + x) * 4; return [d[i], d[i + 1], d[i + 2]] }
        const cnt = {}; for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) { const k = at(x, y).join(','); cnt[k] = (cnt[k] || 0) + 1 }
        const ground = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0][0].split(',').map(Number)
        const tops = []; for (let x = 0; x < c.width; x++) { let t = c.height; for (let y = 0; y < c.height; y++) { const p = at(x, y); if (Math.max(...p.map((v, k) => Math.abs(v - ground[k]))) >= 16) { t = y; break } } tops.push(t) }
        let ok = 0; for (let i = 1; i < tops.length; i++) if (Math.abs(tops[i] - tops[i - 1]) <= 3) ok++
        return { cols: tops.length, calm: Math.round(ok / (tops.length - 1) * 1000) / 10, inked: tops.filter(t => t < c.height).length }
      }, buf.toString('base64'))
      PL.step(px.calm >= 95 && px.inked > px.cols * 0.5, `W18Amapc song-a ${w} ${mode}: item 3 Hat lane pixels: top ink edge calm in ${px.calm} % of ${px.cols} columns (inked ${px.inked})`)
      await PL.shot(`w18amapc-3-drums-song-a-${w}-${mode}`)
      // Zoomed in to <= 8 s: single 1 px ticks, one per hit in view (merged only when < 2 px apart, as w18-aedit).
      for (let i = 0; i < 12; i++) { const v = await page.evaluate(s => { const t = document.querySelector(s + '[data-testid="mpro-tl"]'); return t ? Number(t.dataset.viewEnd) - Number(t.dataset.viewStart) : 0 }, SH); if (v <= 8 || (await page.getAttribute(SH + '[data-testid="mpro-zoom-in"]', 'aria-disabled')) === 'true' /* Design change w36-disabled 1 Audio (not a weakened check): an off tool is aria-disabled, not disabled */) break; await page.click(SH + '[data-testid="mpro-zoom-in"]'); await settled() }
      const z = await page.evaluate(s => { const t = document.querySelector(s + '[data-testid="mpro-tl"]'); const vs = Number(t.dataset.viewStart), ve = Number(t.dataset.viewEnd); const r = document.querySelector(s + '.smap-row[data-id="kick"]')
        const ticks = [...r.querySelectorAll('.smap-tick')].filter(e => e.getClientRects().length).map(e => ({ t: Number(e.dataset.t), w: e.getBoundingClientRect().width }))
        return { span: Math.round((ve - vs) * 100) / 100, dens: !!r.querySelector('[data-testid="smap-dens"]'), ticks: ticks.length, w1: ticks.every(x => x.w <= 1.01), vs, ve } }, SH)
      const hitsIn = SONGS.songA.hat.filter((_, i) => i % 4 === 0).filter(h => h.t >= z.vs && h.t <= z.ve).length
      PL.step(z.span <= 8 && !z.dens && z.ticks === hitsIn && z.ticks > 0 && z.w1, `W18Amapc song-a ${w} ${mode}: item 3 zoomed to ${z.span} s the Kick lane draws ${z.ticks} single 1 px ticks for ${hitsIn} hits (no envelope)`)
    }
  }

  // Item 5 (AUD-142; board 2c): voice Create without a line: no transport length (was "0:02.000"), Pauses shows its
  // summary in its head like Delivery, every section head has its icon. 1600 and 496, dark and light.
  {
    const AU = '[data-slot="shoot"] '
    const VOICE = () => {
      const ok = { ready: true, reasons: [] }
      const V = window.__v18c = { calls: [], state: { revision: 1, characters: {}, voices: [], lines: [], takes: {} } }
      const prev = window.fakeRest
      window.fakeRest = async (url, opts = {}) => {
        const b = opts.body || {}
        if (url.startsWith('/voice/')) V.calls.push(url)
        if (url === '/voice/targets') return { schema: 'studio.voice-targets/1', targets: [{ id: 'omnivoice-clone-v1', label: 'OmniVoice · Clip', engine: 'omnivoice', engine_label: 'OmniVoice', voice_from: 'clip', words: { required: false }, cues: [], controls: [{ id: 'seed', label: 'Seed', section: 'delivery', kind: 'integer', default: 4711, min: 1, max: 2147483647, step: 1 }], media_label: 'OmniVoice', health: ok }] }
        if (url === '/voice/state/read') return { schema: 'studio.voice-project/1', ...JSON.parse(JSON.stringify(V.state)) }
        if (url === '/voice/takes') return { takes: [], revision: 1 }
        if (url === '/voice/history/read') return { entries: [] }
        if (url.startsWith('/voice/')) return { error: { code: 'invalid_voice_request', message: 'not faked' } }
        if (url === '/music/gen/targets') return { schema: 'studio.music-targets/1', targets: [] }
        if (url === '/music/gen/takes') return { schema: 'studio.music-takes/1', takes: [] }
        return prev(url, opts)
      }
    }
    for (const [vp, mode] of [[{ width: 1600, height: 1000 }, 'dark'], [{ width: 496, height: 790 }, 'light']]) {
      PL.frame = vp.width === 496 ? { w: 496, h: vp.height } : null
      await page.setViewportSize(vp.width === 496 ? { width: 496 + 960, height: vp.height } : vp)
      await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'music'; window.__storage['filmSuite.page.jobsOpen'] = false })
      PL.shootLive = true
      await page.goto('about:blank') // w18-amapd (D5 cause, same race as W18Amap): leave the previous page so its debounced Shoot context save cannot write the old track back into the storage PL.install seeds from
      PL.savedStorage = { 'filmSuite.page.module': 'music', 'filmSuite.page.jobsOpen': false }
      await PL.install('full', { before: VOICE })
      await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 979 }) }, { project_id: 'prj_' + '5'.repeat(32), name: 'Harbour', revision: 1, approved_roots: ['C:/film'], shoot: { revision: 1, state: {} } })
      await page.click(SH + '[data-testid="aud-mode"] button:has-text("Create")', { timeout: 6000 })
      await page.waitForSelector(AU + '[data-testid="aud"][data-state="ready"]', { timeout: 6000 })
      await page.waitForSelector(AU + '[data-testid="aud-model"] option[value="omnivoice-clone-v1"]', { state: 'attached', timeout: 6000 })
      await page.selectOption(AU + '[data-testid="aud-model"]', 'omnivoice-clone-v1')
      await page.waitForSelector(AU + '[data-testid="aud-sec-delivery"]', { timeout: 6000 })
      await paint(mode)
      await settled()
      const f = await page.evaluate(s => {
        const q = x => document.querySelector(s + x)
        // The Model block is board 2c's headless model row (select + files), not a section head.
        const heads = [...document.querySelectorAll(s + '[data-testid="aud-insp"] .fw-sec')].filter(e => e.getClientRects().length && e.querySelector('.fw-sec-h')).map(e => { const h = e.querySelector('.fw-sec-h'); return { id: e.dataset.testid || '', title: (h.querySelector('.fw-sec-t, .fw-sec-title') || h).textContent.trim().slice(0, 30), icon: !!h.querySelector('.fw-sec-ic'), sum: (e.querySelector('.fw-sec-sum') || {}).textContent || '' } })
        return { total: (q('[data-testid="aud-total"]') || {}).textContent ?? null, clock: (q('[data-testid="aud-clock"]') || {}).textContent || null, lines: (q('[data-testid="aud-line"] select') || { options: [] }).options.length, heads }
      }, AU)
      const pauses = f.heads.find(h => h.id === 'aud-sec-pauses'), delivery = f.heads.find(h => h.id === 'aud-sec-delivery')
      PL.step(f.total === '' && f.clock === '0:00.000', `W18Amapc voice-create ${vp.width} ${mode}: item 5 no line, no take: no transport length (${JSON.stringify(f.total)}), clock ${f.clock}`)
      PL.step(pauses && /^Inside .+ · End .+$/.test(pauses.sum) && delivery && delivery.sum !== '', `W18Amapc voice-create ${vp.width} ${mode}: item 5 Pauses shows its summary like Delivery (${JSON.stringify({ pauses: pauses && pauses.sum, delivery: delivery && delivery.sum })})`)
      PL.step(f.heads.length >= 4 && ['aud-sec-text', 'aud-sec-voice', 'aud-sec-delivery', 'aud-sec-pauses'].every(id => f.heads.some(h => h.id === id)) && f.heads.every(h => h.icon), `W18Amapc voice-create ${vp.width} ${mode}: item 5 every section head has its icon (${JSON.stringify(f.heads.map(h => `${h.id}:${h.icon}`))})`)
      await PL.shot(`w18amapc-5-voice-empty-${vp.width}-${mode}`)
    }
    PL.shootLive = false
  }

  PL.frame = null
  await page.setViewportSize({ width: 1600, height: 1000 })
}
