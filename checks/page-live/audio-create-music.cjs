'use strict'
// Film Suite page-live section W17Acre (--only W17Acre), lane w17-acre. Audio Create for music after Tafel 2d (D2.s2d1-3):
// one Model select with the groups "Voice · Local" and "Music · Local" + Model files; each music model shows exactly the
// controls its target lists (/music/gen/targets controls, model-agnostic); takes are lanes on one time (head = name +
// duration, loudness caption in the lane, state in the head); transport To start · Play/Pause · Play all takes · Loop
// with the total at the right; one primary Generate + "× N"; YuE2 notes as a 32 px Notes lane and an editable Notes
// section whose ABC goes back as values.notes with stages song. Every step is red on the base bundle (f283fd01).
// The /music/gen routes are faked with the real backend's shapes (routes/music/generate_1.py, music_gen/targets.py).
module.exports = PL => async () => {
  const page = PL.page
  const SH = '[data-slot="shoot"] '
  const AU = SH + '[data-testid="fmu-create"] '
  const PROJECT = { project_id: 'prj_' + '7'.repeat(32), name: 'Harbour', revision: 1, approved_roots: ['C:/film'], shoot: { revision: 1, state: {} } }
  const THEMES = require('./music-themes.cjs')
  const paint = mode => page.evaluate(vars => { document.querySelectorAll('style[data-au-theme]').forEach(e => e.remove()); if (!vars) return; const st = document.createElement('style'); st.dataset.auTheme = 'x'; st.textContent = ':root{' + Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';') + '}html,body,#root{background:' + vars['--ui-bg-chrome'] + '!important}'; document.head.appendChild(st) }, mode ? THEMES[mode] : null)

  const FAKE = () => {
    const M = window.__music = { calls: [], generated: [] }
    const keys = ['C major', 'C# major', 'D major', 'D# major', 'E major', 'F major', 'F# major', 'G major', 'G# major', 'A major', 'A# major', 'B major', 'C minor', 'C# minor', 'D minor', 'D# minor', 'E minor', 'F minor', 'F# minor', 'G minor', 'G# minor', 'A minor', 'A# minor', 'B minor']
    const seed = d => ({ id: 'seed', label: 'Seed', kind: 'integer', default: d, min: 0, max: 2147483647, step: 1 })
    const ok = { ready: true, reasons: [] }
    M.targets = [
      { id: 'sa3-small-music-v1', label: 'Stable Audio 3 Small Music', engine: 'sa3', engine_label: 'Stable Audio 3', stages: [{ id: 'main', label: 'Music', output: 'audio' }], headroom_db: -6, media_label: 'Stable Audio 3 Small', health: ok,
        controls: [{ id: 'prompt', label: 'Prompt', kind: 'text', default: '', max_chars: 600, required: true }, { id: 'length', label: 'Length', kind: 'integer', default: 30, min: 1, max: 120, step: 1 },
          { id: 'bpm', label: 'BPM', kind: 'integer', default: 100, min: 40, max: 220, step: 1 }, { id: 'key', label: 'Key', kind: 'choice', default: '', options: ['', ...keys], hint: 'A hint in the prompt: the model does not always follow the key' },
          { id: 'track_type', label: 'Track', kind: 'choice', default: 'Music', options: ['Music', 'Instrument'] }, seed(1004)] },
      { id: 'yue2-song-v1', label: 'YuE2 Song', engine: 'yue2', engine_label: 'YuE2', stages: [{ id: 'notes', label: 'Notes', output: 'text' }, { id: 'song', label: 'Song', output: 'audio' }], headroom_db: -6, media_label: 'YuE2', health: ok,
        controls: [{ id: 'prompt', label: 'Style', kind: 'text', default: '', max_chars: 600, required: true }, { id: 'lyrics', label: 'Lyrics', kind: 'text', default: '', max_chars: 8000 }, // w41-audio F20: lyrics optional
          { id: 'notes', label: 'Notes', kind: 'text', default: '', max_chars: 40000 }, { id: 'stages', label: 'Stages', kind: 'choice', default: 'both', options: ['both', 'notes', 'song'] },
          { id: 'length', label: 'Length', kind: 'integer', default: 0, min: 0, max: 900, step: 1 }, { id: 'max_length', label: 'Max length', kind: 'number', default: 360.0, min: 1.0, max: 900.0, step: 0.04 }, seed(831054)] },
      { id: 'foundation1-loop-v1', label: 'Foundation-1 Loop', engine: 'foundation1', engine_label: 'Foundation-1', stages: [{ id: 'loop', label: 'Loop', output: 'audio' }, { id: 'keybed', label: 'Keybed', output: 'audio' }], headroom_db: -6, media_label: 'Foundation-1', health: ok,
        controls: [{ id: 'instrument', label: 'Instrument', kind: 'text', default: '', max_chars: 120, required: true }, { id: 'timbre', label: 'Timbre', kind: 'text', default: '', max_chars: 200 },
          { id: 'fx', label: 'FX', kind: 'text', default: '', max_chars: 200 }, { id: 'wet', label: 'Wet/Dry', kind: 'choice', default: 'Wet', options: ['Wet', 'Dry'] }, { id: 'key', label: 'Key', kind: 'choice', default: 'C minor', options: keys },
          { id: 'bpm', label: 'BPM', kind: 'integer', default: 100, min: 40, max: 200, step: 1, trained_min: 100, trained_max: 150 }, { id: 'bars', label: 'Bars', kind: 'choice', default: 4, options: [4, 8], trained_seconds: 20.0 }, { id: 'keybed', label: 'Keybed', kind: 'boolean', default: false },
          { id: 'notes', label: 'Notes', kind: 'text', default: '', max_chars: 200 }, seed(2002)] }]
    const ABC = 'X:1\nT:Harbour\nM:2/4\nL:1/8\nQ:1/4=96\nK:Dm\n"Dm"D2 F2|"A"E2 A2|"Bb"F2 d2|"C"c2 e2|"Dm"d4|]'
    M.abc = ABC
    const sj = n => 'studio:' + String(n).padStart(8, '0') + '-0000-4000-8000-' + String(n).padStart(12, '0')
    const row = (n, o) => ({ take_id: 'mtake_' + String(n).padStart(12, '0'), target_id: 'sa3-small-music-v1', state: 'ready', stage: 'main', progress: 1.0, seed: 1003 + n, by: 'artist', stages: ['main'], values: { prompt: 'harbour at dawn' }, notes: null,
      seconds: 12.0, expected_seconds: 12.0, length_exact: true, peak: 0.556, clipped_samples: 0, loudness: { integrated_lufs: -20.3 + n, true_peak_dbtp: -5.1, lra_lu: 3 }, sample_rate: 44100, channels: 2,
      file: 'C:/film/output/Music/Stable Audio 3 Small/take' + n + '.flac', took_seconds: 2.65, recipe: null, studio_job_id: sj(n), error: null, code: null, created_at: 1790000000 + n * 60, ...o })
    M.takes = [row(1), row(2), row(3, { state: 'running', progress: 0.35, seconds: null, loudness: {}, studio_job_id: null }), row(4, { state: 'failed', progress: null, seconds: null, loudness: {}, error: 'The engine made no sound', code: 'no_sound', studio_job_id: null }),
      row(5, { target_id: 'yue2-song-v1', stages: ['notes', 'song'], stage: 'song', seconds: 30.0, notes: ABC, values: { prompt: 'folk, female vocal', lyrics: '[verse]\nThe tide turns', notes: ABC } }),
      row(7, { target_id: 'yue2-song-v1', stages: ['notes'], stage: 'notes', seconds: null, loudness: {}, peak: null, studio_job_id: null, file: null, notes: ABC, created_at: 1789999000 }),
      row(6, { target_id: 'foundation1-loop-v1', stages: ['loop'], stage: 'loop', seconds: 9.6, warnings: [{ code: 'bpm_untrained', message: '90 BPM is outside the trained 100-150 BPM; the loop may lose its grid' }] })]
    const peaks = Array.from({ length: 96 }, (_, i) => { const a = Math.abs(Math.sin(i / 5)) * 0.6 + 0.05; return [-a, a] })
    const prev = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const b = opts.body || {}
      if (url.startsWith('/music/gen/')) {
        M.calls.push({ url, body: JSON.parse(JSON.stringify(b)) })
        if (url === '/music/gen/targets') return { schema: 'studio.music-targets/1', targets: JSON.parse(JSON.stringify(M.targets)) }
        if (!b.project_ref) return { detail: [{ msg: 'Field required', loc: ['body', 'project_ref'] }] }
        if (url === '/music/gen/takes') return { schema: 'studio.music-takes/1', takes: JSON.parse(JSON.stringify(M.takes)).sort((x, y) => (x.created_at || 0) - (y.created_at || 0)) } // sorted by created_at as _music_gen_takes
        if (url === '/music/gen/generate') {
          const t = M.targets.find(x => x.id === b.target_id)
          if (!t) return { error: { code: 'unknown_target', message: 'That music model is not in the catalog' } }
          const unknown = Object.keys(b.values || {}).filter(k => !t.controls.some(c => c.id === k))
          if (unknown.length) return { error: { code: 'unknown_setting', message: `${t.engine_label} has no setting ${unknown[0]}` } }
          if (!(b.count >= 1 && b.count <= 4)) return { detail: [{ msg: 'count', loc: ['body', 'count'] }] }
          M.generated.push(JSON.parse(JSON.stringify(b)))
          return { target_id: b.target_id, stages: ['main'], takes: [{ take_id: 'mtake_00000000aaaa', seed: 1, state: 'waiting' }], by: 'artist' }
        }
        return { error: { code: 'not_faked', message: 'not faked' } }
      }
      if (url.startsWith('/voice/')) {
        if (url === '/voice/targets') return { schema: 'studio.voice-targets/1', targets: [{ id: 'drama3-clone-v1', label: 'Drama 3 · Clip', engine: 'drama3', engine_label: 'Drama 3', voice_from: 'clip', words: { required: false }, cues: [], controls: [], media_label: 'Drama 3', health: ok }] }
        if (url === '/voice/state/read') return { schema: 'studio.voice-project/1', revision: 1, characters: {}, voices: [], lines: [{ id: 'line_0123456789ab', character: 'Fisher', text: 'The tide turns.', direction: '' }], takes: {} }
        if (url === '/voice/takes') return { takes: [], revision: 1 }
        if (url === '/voice/history/read') return { entries: [] }
        return { error: { code: 'invalid_voice_request', message: 'not faked' } }
      }
      if (url === '/media/peaks') return { schema: 'studio.media-peaks/1', buckets: 96, peaks, duration_seconds: 12, item_id: null }
      if (url === '/media/marks/read') return { schema: 'studio.media-marks/1', owner_scope: b.owner_scope, exists: true, revision: 1, updated_at: null, items: {} }
      return prev(url, opts)
    }
  }
  const boot = async vp => {
    PL.frame = vp.width === 496 ? { w: 496, h: vp.height } : null
    await page.setViewportSize(vp.width === 496 ? { width: 496 + 960, height: vp.height } : vp)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'music'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = true
    PL.savedStorage = { 'filmSuite.page.module': 'music', 'filmSuite.page.jobsOpen': false }
    await PL.install('full', { before: FAKE })
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 977 }) }, PROJECT)
        await page.click(SH + '[data-testid="aud-mode"] button:has-text("Create")', { timeout: 6000 })
    await page.waitForSelector(AU + '[data-testid="aud"][data-state="ready"]', { timeout: 6000 })
  }
  const pick = async id => {
    const ok = await page.waitForSelector(AU + `[data-testid="aud-model"] option[value="${id}"]`, { state: 'attached', timeout: 6000 }).then(() => true, () => false)
    if (!ok) return false
    await page.selectOption(AU + '[data-testid="aud-model"]', id)
    return page.waitForSelector(AU + `[data-testid="mus-create"][data-target="${id}"] [data-testid="mus-take"]`, { timeout: 6000 }).then(() => true, () => false)
  }
  const facts = () => page.evaluate(s => {
    const q = sel => document.querySelector(s + sel), all = sel => [...document.querySelectorAll(s + sel)]
    const r = e => { if (!e) return null; const b = e.getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height), r: Math.round(b.right) } }
    const vis = e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden'
    const sel = q('[data-testid="aud-model"]')
    const groups = sel ? [...sel.querySelectorAll('optgroup')].map(g => ({ label: g.label, options: [...g.querySelectorAll('option')].map(o => o.textContent) })) : []
    const root = q('[data-testid="aud"]'), box = root ? root.getBoundingClientRect() : null
    const ctl = root ? [...root.querySelectorAll('button, select, textarea, input')].filter(vis) : []
    return {
      groups, files: !!q('[data-testid="aud-model-files-btn"]'), select: sel ? sel.className : '',
      target: (q('[data-testid="mus-create"]') || { dataset: {} }).dataset.target || '',
      controls: all('[data-testid^="mus-ctl-"]').filter(vis).map(e => e.dataset.testid.slice(8)),
      voiceSections: all('[data-testid="aud-voice"]').length,
      takes: all('[data-testid="mus-take"]').map(t => ({ state: t.dataset.state, h: r(t).h, head: (t.querySelector('[data-testid="mus-take-head"]') || {}).textContent || '', headW: r(t.querySelector('[data-testid="mus-take-head"]')) ? r(t.querySelector('[data-testid="mus-take-head"]')).w : 0,
        dur: (t.querySelector('[data-testid="mus-take-dur"]') || {}).textContent || '', cap: (t.querySelector('[data-testid="mus-take-cap"]') || {}).textContent || '', title: (t.querySelector('[data-testid="mus-take-head"]') || { title: '' }).title })),
      tp: r(q('[data-testid="mus-transport"]')), tpBtns: all('[data-testid="mus-transport"] button').filter(vis).map(b => b.getAttribute('aria-label')), tpIO: all('[data-testid="mus-transport"] input').length,
      total: (q('[data-testid="mus-total"]') || {}).textContent || '', totalR: r(q('[data-testid="mus-total"]')),
      primaries: all('.fw-btn-primary').filter(vis).length, gen: (q('[data-testid="mus-generate"]') || {}).textContent || '',
      counts: q('[data-testid="mus-count"]') ? [...q('[data-testid="mus-count"]').options].map(o => o.textContent) : [],
      notesLane: r(q('[data-testid="mus-notes-lane"]')), noteDashes: all('[data-testid="mus-notes-lane"] .mus-note').length, chords: all('[data-testid="mus-notes-lane"] .mus-chord').map(c => c.textContent),
      notesText: (q('[data-testid="mus-ctl-notes"] textarea, textarea[data-testid="mus-ctl-notes"]') || {}).value || '', notesKey: (q('[data-testid="mus-notes-key"]') || {}).value || '', stagesSec: !!q('[data-testid="mus-sec-stages"]'),
      over: ctl.filter(e => { const b = e.getBoundingClientRect(); return b.right > box.right + 1 || b.left < box.left - 1 }).map(e => e.textContent || e.getAttribute('aria-label')),
      tiny: ctl.filter(e => e.type !== 'checkbox' && e.getBoundingClientRect().height < 24).map(e => `${e.textContent || e.getAttribute('aria-label')} ${Math.round(e.getBoundingClientRect().height)}`),
      hscroll: root ? root.scrollWidth > root.clientWidth + 1 : true
    }
  }, AU)
  const M = () => page.evaluate(() => window.__music)

  for (const vp of [{ width: 1600, height: 1000 }, { width: 496, height: 790 }]) {
    const W = vp.width
    await boot(vp)
    await paint(null)
    let f = await facts()
    // ---- Item 1: the model select has both groups (Tafel 2d modelSel) and the Model files button.
    PL.step(JSON.stringify(f.groups.map(g => g.label)) === '["Voice · Local","Music · Local"]' && JSON.stringify(f.groups[1] && f.groups[1].options) === '["Stable Audio 3","YuE2","Foundation-1"]' && f.groups[0].options.length >= 1 && f.files && /fw-select/.test(f.select),
      `W17Acre ${W}: Create's Model select has the groups Voice · Local and Music · Local (SA3, YuE2, Foundation-1) + Model files ${JSON.stringify(f.groups)} files=${f.files}`)
    // ---- SA3: exactly the controls its target lists; take lanes; transport; one Generate x N.
    const sa3 = await pick('sa3-small-music-v1')
    f = await facts()
    // Changed by w41-audio F18: SA3 also has Track (Music | Instrument); the key row's tooltip says it is a hint.
    const keyTip = await page.evaluate(s => (document.querySelector(s + '[data-testid="mus-ctl-key"] label') || {}).title || '', AU)
    PL.step(sa3 && f.target === 'sa3-small-music-v1' && JSON.stringify([...f.controls].sort()) === '["bpm","key","length","prompt","seed","track_type"]' && f.voiceSections === 0
      && keyTip === 'Key · double-click resets · A hint in the prompt: the model does not always follow the key',
      `W17Acre ${W}: Stable Audio 3 shows exactly prompt/length/BPM/key/track/seed from its target (no voice sections), key tooltip = hint ${JSON.stringify(f.controls)} ${keyTip}`)
    if (W === 1600 && PL.SHOTS) await page.screenshot({ path: PL.SHOTS + '/w41audio-sa3-track-1600-dark.png' })
    const sa3Takes = f.takes
    // Changed by w18-acre2: a take's length in its head is written as board 2c/2d writes it ("12.0 s"), exact string.
    PL.step(sa3Takes.length === 4 && sa3Takes.every(t => t.h === 52 && t.headW === 88) && /^Take 1/.test(sa3Takes[0].head) && sa3Takes[0].dur === '12.0 s' && /−?-?19\.3 LUFS/.test(sa3Takes[0].cap)
      && /Running 35 %/.test(sa3Takes[2].head) && /Failed/.test(sa3Takes[3].head) && sa3Takes[3].title === 'The engine made no sound',
      `W17Acre ${W}: SA3 takes are 52 px lanes on one time, head 88 = name + duration (0:12.000), loudness caption in the lane, state Running n % / Failed with reason in the head ${JSON.stringify(sa3Takes)}`)
    PL.step(f.tp && f.tp.h === 36 && JSON.stringify(f.tpBtns) === '["To start","Play","Play all takes in turn","Loop"]' && f.tpIO === 0 && f.total === '0:12.000' && f.totalR && f.tp.r - f.totalR.r <= 16,
      `W17Acre ${W}: transport 36 = To start · Play/Pause · Play all takes in turn · Loop, no IN–OUT, total 0:12.000 at the right ${JSON.stringify({ tp: f.tp, b: f.tpBtns, io: f.tpIO, total: f.total, tr: f.totalR })}`)
    PL.step(f.primaries === 1 && /^Generate/.test(f.gen) && JSON.stringify(f.counts) === '["× 1","× 2","× 3","× 4"]',
      `W17Acre ${W}: one primary Generate + "× N" (1–4, the backend's limit) ${f.primaries} ${f.gen} ${JSON.stringify(f.counts)}`)
    if (W === 1600 && sa3) {
      await page.fill(AU + '[data-testid="mus-ctl-prompt"] textarea', 'harbour at dawn, slow strings')
      await page.click(AU + '[data-testid="mus-generate"]')
      const sent = await page.waitForFunction(() => window.__music.generated.length >= 1, null, { timeout: 4000 }).then(() => true, () => false)
      const g = (await M()).generated[0] || {}
      PL.step(sent && g.target_id === 'sa3-small-music-v1' && g.values && g.values.prompt === 'harbour at dawn, slow strings' && Object.keys(g.values).every(k => ['prompt', 'length', 'bpm', 'key', 'track_type', 'seed'].includes(k)) && g.count === 1 && g.project_ref && g.project_ref.project_id === PROJECT.project_id,
        `W17Acre ${W}: Generate posts /music/gen/generate with the target's own controls only ${JSON.stringify(g)}`)
      if (PL.shots) await page.screenshot({ path: PL.shots + '/w17acre-sa3-1600-dark.png' })
      await paint('light'); if (PL.shots) await page.screenshot({ path: PL.shots + '/w17acre-sa3-1600-light.png' }); await paint(null)
    }
    // ---- Foundation-1: its ten controls, Kind Loop | Keybed.
    const f1 = await pick('foundation1-loop-v1')
    f = await facts()
    PL.step(f1 && JSON.stringify([...f.controls].sort()) === '["bars","bpm","fx","instrument","key","keybed","notes","seed","timbre","wet"]',
      `W17Acre ${W}: Foundation-1 shows exactly instrument/timbre/FX/wet/key/BPM/bars/keybed/notes/seed ${JSON.stringify(f.controls)}`)
    if (W === 1600 && PL.shots) await page.screenshot({ path: PL.shots + '/w17acre-f1-1600-dark.png' })
    if (W === 1600 && f1) {
      // w41-audio F9: BPM stays free (no clamp); outside the trained 100-150 the row's tooltip says so as a fact, and
      // 8 bars below 96 BPM name their length; the take carries the backend's warning in its head tooltip.
      const tip = () => page.evaluate(s => ({ bpm: document.querySelector(s + '[data-testid="mus-ctl-bpm"] label').title, bars: document.querySelector(s + '[data-testid="mus-ctl-bars"] label').title,
        val: document.querySelector(s + '#mus-in-bpm').value, take: ([...document.querySelectorAll(s + '[data-testid="mus-take"]')].find(e => e.dataset.id === 'mtake_000000000006') || { querySelector: () => ({ title: '' }) }).querySelector('[data-testid="mus-take-head"]').title }), AU)
      const t0 = await tip()
      await page.fill(AU + '#mus-in-bpm', '90')
      await page.selectOption(AU + '#mus-in-bars', '8')
      const t1 = await tip()
      PL.step(t0.bpm === 'BPM · double-click resets' && t0.bars === 'Bars · double-click resets' && t1.val === '90'
        && t1.bpm === 'BPM · double-click resets · 90 is outside the trained 100–150 BPM' && t1.bars === 'Bars · double-click resets · 8 bars last 21.3 s, longer than the trained 20 s'
        && /90 BPM is outside the trained 100-150 BPM/.test(t1.take),
        `W41Audio F9: BPM 90 stays (no clamp), its tooltip names the trained 100-150 range, 8 bars name 21.3 s > 20 s, the take carries its warning ${JSON.stringify({ t0, t1 })}`)
      if (PL.SHOTS) await page.screenshot({ path: PL.SHOTS + '/w41audio-f1-bpm90-1600-dark.png' })
    }
    // ---- YuE2: Notes lane (32 px, melody dashes + chords) and an editable Notes section sent back with stages song.
    const yue = await pick('yue2-song-v1')
    f = await facts()
    // w18-acre item 2 (board 2d): Stages is its own section, collapsed ("Notes, then song"), so its row shows when opened.
    PL.step(yue && JSON.stringify([...f.controls].sort()) === '["length","lyrics","max_length","notes","prompt","seed"]' && f.stagesSec,
      `W17Acre ${W}: YuE2 shows exactly style/lyrics/notes/length/max length/seed + the Stages section ${JSON.stringify(f.controls)}`)
    // Changed by w18-acre2 (owner review): a notes-only take is named "Take n · Notes" with the meta "Notes only" (its
    // notes are drawn across the row, W18Acre2), still never a 0:00 length.
    PL.step(f.takes.length === 2 && f.takes[0].dur === '' && /^Take 1 · Notes$/.test(f.takes[0].head) && f.takes[0].cap === 'Notes only' && f.takes[1].dur === '30.0 s', `W17Acre ${W}: a notes-only YuE2 take names Notes in its head, never 0:00 ${JSON.stringify(f.takes.map(x => [x.head, x.dur, x.cap]))}`)
    // w18-acre items 2/3: the chord labels thin by width (a label only where it fits, DESIGN grid thinning) and the
    // Notes section shows the plan as fields (Key = K:Dm); the raw ABC sits under "Edit notes" (W18Acre).
    PL.step(f.notesLane && f.notesLane.h === 32 && f.noteDashes === 9 && (W === 496 ? f.chords[0] === 'Dm' && f.chords.every(c => ['Dm', 'A', 'Bb', 'C'].includes(c)) : JSON.stringify(f.chords) === '["Dm","A","Bb","C","Dm"]') && f.notesKey === 'D minor',
      `W17Acre ${W}: YuE2 Notes lane 32 px with 9 melody dashes and the chords Dm A Bb C Dm, the plan's key in the Notes section ${JSON.stringify({ lane: f.notesLane, n: f.noteDashes, c: f.chords, k: f.notesKey })}`)
    if (W === 1600 && yue) {
      const edited = (await M()).abc.replace('"C"c2 e2', '"C"c2 g2')
      await page.click(AU + '[data-testid="mus-edit-notes"]')
      await page.fill(AU + '[data-testid="mus-ctl-notes"] textarea', edited)
      await page.fill(AU + '[data-testid="mus-ctl-prompt"] textarea', 'folk, female vocal')
      await page.fill(AU + '[data-testid="mus-ctl-lyrics"] textarea', '[verse]\nThe tide turns')
      const before = (await M()).generated.length
      await page.click(AU + '[data-testid="mus-generate"]')
      const sent = await page.waitForFunction(n => window.__music.generated.length > n, before, { timeout: 4000 }).then(() => true, () => false)
      const g = (await M()).generated[before] || {}
      PL.step(sent && g.target_id === 'yue2-song-v1' && g.values && g.values.notes === edited && g.values.stages === 'song',
        `W17Acre ${W}: edited notes go back as values.notes with stages song ${JSON.stringify(g.values || {}).slice(0, 200)}`)
      // Stages "song" alone (no edit): the notes the Notes section shows (the last take's) go with the request.
      await page.click(AU + '[data-testid="mus-sec-notes"] [aria-label="Write the notes again"]')
      await page.click(AU + '[data-testid="mus-sec-stages"] .fw-sec-h')
      await page.selectOption(AU + '#mus-in-stages', 'song')
      const before2 = (await M()).generated.length
      await page.click(AU + '[data-testid="mus-generate"]')
      const sent2 = await page.waitForFunction(n => window.__music.generated.length > n, before2, { timeout: 4000 }).then(() => true, () => false)
      const g2 = (await M()).generated[before2] || {}
      PL.step(sent2 && g2.values && g2.values.stages === 'song' && g2.values.notes === (await M()).abc,
        `W17Acre ${W}: Stages song without an edit sings the shown notes (values.notes = the take's ABC) ${JSON.stringify(g2.values || {}).slice(0, 160)}`)
      // w41-audio F20: empty lyrics = instrumental; Generate stays enabled with a style and sends lyrics "".
      await page.fill(AU + '[data-testid="mus-ctl-lyrics"] textarea', '')
      const genDis = await page.evaluate(s => document.querySelector(s + '[data-testid="mus-generate"]').disabled, AU)
      const before3 = (await M()).generated.length
      await page.click(AU + '[data-testid="mus-generate"]')
      const sent3 = await page.waitForFunction(n => window.__music.generated.length > n, before3, { timeout: 4000 }).then(() => true, () => false)
      const g3 = (await M()).generated[before3] || {}
      PL.step(!genDis && sent3 && g3.values && (g3.values.lyrics || '') === '' && g3.values.prompt === 'folk, female vocal',
        `W41Audio F20: YuE2 with a style and no lyrics (instrumental) can Generate ${JSON.stringify({ genDis, values: g3.values && { lyrics: g3.values.lyrics, prompt: g3.values.prompt } })}`)
      if (PL.shots) await page.screenshot({ path: PL.shots + '/w17acre-yue2-1600-dark.png' })
      await paint('light'); if (PL.shots) await page.screenshot({ path: PL.shots + '/w17acre-yue2-1600-light.png' }); await paint(null)
    }
    f = await facts()
    PL.step(f.over.length === 0 && f.tiny.length === 0 && !f.hscroll, `W17Acre ${W}: nothing outside the page, every control >= 24 px, no horizontal scroll ${JSON.stringify({ over: f.over, tiny: f.tiny, h: f.hscroll })}`)
    if (W === 496 && PL.shots) { await page.screenshot({ path: PL.shots + '/w17acre-yue2-496-dark.png' }); await paint('light'); await page.screenshot({ path: PL.shots + '/w17acre-yue2-496-light.png' }); await paint(null) }
  }
  PL.frame = null
}
