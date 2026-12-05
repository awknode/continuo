'use strict'
const { SEL_LOOK } = require('../lib/sel-look.cjs')
// Film Suite page-live section AudioCreate (run alone with --only AudioCreate): the Audio page's Create half on the
// Continuo frame (lane w3-audio, board E15). The /voice routes are faked with the real backend's shapes
// (routes/voice/voice_1.py; the same answers its agent tools return, pinned by tests/backend/test_voice_routes.py).
// Checked at 1600x1000, 1280x800, 1024x768 and in the 496x790 pane, dark and light: Create | Edit in the Audio page
// header, the line selector (Line n · Character), the seconds ruler, the words lane, the takes stacked on one time
// (selected = bar left, kept = flag, running = fill with %, waiting = flat), the drop zone, the transport with
// "All takes", the inspector Settings (Model + Model files, Text with [direction], Voice popover Clip/Description/Seed,
// only the sections the engine has, Generate x N with "Takes 7–9") · Take (kept, stars, text, recipe, Use these
// settings, Save as voice, Add to Cut) · History; controls >= 24 px, nothing under the type floor, nothing outside.
module.exports = PL => async () => {
  const page = PL.page
  const SH = '[data-slot="shoot"] '
  const AU = SH + '[data-testid="fmu-create"] '
  const PROJECT = { project_id: 'prj_' + '5'.repeat(32), name: 'Harbour', revision: 1, approved_roots: ['C:/film'], shoot: { revision: 1, state: {} } }
  const SIZES = [{ width: 1600, height: 1000 }, { width: 1280, height: 800 }, { width: 1024, height: 768 }, { width: 496, height: 790 }]
  const THEMES = require('./music-themes.cjs')
  const paint = mode => page.evaluate(vars => { document.querySelectorAll('style[data-au-theme]').forEach(e => e.remove()); if (!vars) return; const st = document.createElement('style'); st.dataset.auTheme = 'x'; st.textContent = ':root{' + Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';') + '}html,body,#root{background:' + vars['--ui-bg-chrome'] + '!important}'; document.head.appendChild(st) }, mode ? THEMES[mode] : null)

  const FAKE = () => {
    const take = n => 'studio:' + String(n).padStart(8, '0') + '-0000-4000-8000-' + String(n).padStart(12, '0')
    const V = window.__voice = { calls: [], generated: [], marks: {}, cut: [], hist: [{ by: 'hermes', text: 'Markers on both drops', at: 1790000400 }] }
    const ctl = (id, label, section, kind, def, extra = {}) => ({ id, label, section, kind, default: def, ...extra })
    V.targets = [
      { id: 'drama3-clone-v1', label: 'Drama 3 · Clip', engine: 'drama3', engine_label: 'Drama 3', operation: 'speak_clone', voice_from: 'clip', direction: 'inline', words: { required: true }, cues: ['laugh', 'sigh'], sample_rate: 44100,
        controls: [ctl('seed', 'Seed', 'delivery', 'integer', 4711, { min: 0, max: 2147483647, step: 1 }), ctl('temperature', 'Temperature', 'delivery', 'number', 1, { min: 0, max: 2, step: 0.05 }), ctl('top_p', 'Top p', 'delivery', 'number', 0.9, { min: 0.05, max: 1, step: 0.05 }), ctl('shorten_long_pauses', 'Shorten long pauses', 'pauses', 'boolean', true)],
        media_label: 'Drama 3', health: { ready: true, reasons: [] } },
      { id: 'omnivoice-clone-v1', label: 'OmniVoice · Clip', engine: 'omnivoice', engine_label: 'OmniVoice', operation: 'clone', voice_from: 'clip', direction: 'cues_only', words: { required: false }, cues: ['laugh', 'sigh'], sample_rate: 24000,
        controls: [ctl('seed', 'Seed', 'delivery', 'integer', 4711, { min: 1, max: 2147483647, step: 1 }), ctl('speed', 'Speed', 'delivery', 'number', 0.9, { min: 0.5, max: 2, step: 0.05 }), ctl('guidance_scale', 'Guidance', 'performance', 'number', 2, { min: 0, max: 10, step: 0.1 }),
          ctl('trait_gender', 'Gender', 'performance', 'choice', '', { options: ['', 'male', 'female'] }), ctl('trait_style', 'Style', 'performance', 'choice', '', { options: ['', 'whisper'] })],
        media_label: 'OmniVoice', health: { ready: true, reasons: [] } },
      { id: 'omnivoice-design-v1', label: 'OmniVoice · Description', engine: 'omnivoice', engine_label: 'OmniVoice', operation: 'design', voice_from: 'description', direction: 'cues_only', words: null, cues: [], sample_rate: 24000, controls: [], media_label: 'OmniVoice', health: { ready: true, reasons: [] } }]
    V.state = { revision: 3, characters: { Fisher: 'voice_aaaaaaaaaaaa' },
      voices: [{ id: 'voice_aaaaaaaaaaaa', name: 'Fisher Ref', source: 'clip', clip: { ref: 'file:' + 'f'.repeat(64), name: 'fisher_ref.wav', in: 0, out: null }, words: "The tide's turning. Get the ropes.", description: '', seed: null, profile: {} },
        { id: 'voice_bbbbbbbbbbbb', name: 'Long Narrator', source: 'clip', clip: { ref: 'file:' + 'e'.repeat(64), name: 'Long_Narrator.wav', in: 0, out: 15 }, words: '', description: '', seed: null, profile: {} }],
      lines: [{ id: 'line_0123456789ab', character: 'Fisher', text: 'Your mother used to say the gulls know first. {cue:sigh}', direction: 'softer, to himself' },
        { id: 'line_0123456789ac', character: 'Mara', text: 'I stay here.', direction: '' }], takes: {} }
    const row = (n, o) => ({ studio_job_id: take(n), request_id: null, line_id: 'line_0123456789ab', state: 'ready', progress: null, selected: false, gain_db: 0, kept: false, rating: 0, target_id: 'drama3-clone-v1', seed: 4710 + n, seconds: 2.4 + n * 0.1, loudness: { integrated_lufs: -18 - n, true_peak_dbtp: -2.5, lra_lu: 1 }, took_seconds: 14, warnings: [], error: null, created_at: 1790000000 + n * 60, ...o })
    const W1 = [{ w: 'Your', start: 0.1, end: 0.3 }, { w: 'mother', start: 0.32, end: 0.7 }, { w: 'used', start: 1.3, end: 1.55 }, { w: 'first.', start: 2.1, end: 2.4 }]
    V.takes = [row(1, { words: W1 }), row(2, { kept: true }), row(3, { selected: true }), row(4, { state: 'running', progress: 0.35, seconds: null, loudness: {}, took_seconds: null }),
      row(5, { studio_job_id: null, request_id: 'voice-x5', state: 'waiting', seconds: null, loudness: {}, took_seconds: null, created_at: null }), row(6, { studio_job_id: null, request_id: 'voice-x6', state: 'waiting', seconds: null, loudness: {}, took_seconds: null, created_at: null })]
    const peaks = Array.from({ length: 96 }, (_, i) => { const a = Math.abs(Math.sin(i / 7)) * 0.7 + 0.05; return [-a, a] })
    const prev = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const b = opts.body || {}
      if (url.startsWith('/voice/')) {
        V.calls.push({ url, body: JSON.parse(JSON.stringify(b)) })
        if (!b.project_ref && url !== '/voice/targets') return { detail: [{ msg: 'Field required', loc: ['body', 'project_ref'] }] }
        if (url === '/voice/state/read') return { schema: 'studio.voice-project/1', ...JSON.parse(JSON.stringify(V.state)) }
        if (url === '/voice/state/write') {
          if (b.expected_revision !== V.state.revision) return { error: { code: 'voice_state_conflict', message: 'changed' } }
          V.state = { ...b.state, revision: V.state.revision + 1 }; return { schema: 'studio.voice-project/1', ...JSON.parse(JSON.stringify(V.state)) }
        }
        if (url === '/voice/targets') return { schema: 'studio.voice-targets/1', targets: JSON.parse(JSON.stringify(V.targets)) }
        if (url === '/voice/takes') return { takes: JSON.parse(JSON.stringify(V.takes.filter(t => !b.line_id || t.line_id === b.line_id))), revision: V.state.revision }
        if (url === '/voice/generate') { V.generated.push(b); return { line_id: b.line_id, target_id: b.target_id, batch: 'b1', planned: Array.from({ length: b.count }, (_, i) => ({ seed: 4711 + i, request_id: 'voice-n' + i })), warnings: [] } }
        if (url === '/voice/take/set') { for (const t of V.takes) if (t.line_id === 'line_0123456789ab' && b.selected) t.selected = t.studio_job_id === b.studio_job_id; return { studio_job_id: b.studio_job_id, revision: V.state.revision } }
        if (url === '/voice/match') { for (const t of V.takes) if (t.state === 'ready') t.gain_db = b.reset ? 0 : Math.round((-20 - t.loudness.integrated_lufs) * 10) / 10; return { line_id: b.line_id, target_lufs: -20, gains: {}, revision: V.state.revision } }
        if (url === '/voice/take/to-cut') { V.cut.push(b); return { track: 'A1', revision: 2, created: ['c_1'], ref: 'file:' + 'a'.repeat(64), gain_db: 0 } }
        if (url === '/voice/take/sound') return { error: { code: 'take_not_ready', message: 'That take has no sound yet' } }
        if (url === '/voice/take/words') { const t = V.takes.find(x => x.studio_job_id === b.studio_job_id); t.words = [{ w: 'Your', start: 0.2, end: 0.4 }, { w: 'mother', start: 0.5, end: 0.9 }]; return { studio_job_id: b.studio_job_id, words: t.words, language: 'en', revision: V.state.revision } }
        if (url === '/voice/take/recut') { V.recuts = (V.recuts || []).concat([b]); const id = take(60 + V.takes.length); V.takes.push(row(8, { studio_job_id: id, target_id: 'voice-recut-v1', seconds: 2.1, source: 'recut', recut_of: b.studio_job_id, words: W1.map((w, i) => ({ ...w, start: w.start - i * 0.1, end: w.end - i * 0.1 })) })); V.hist.unshift({ by: 'artist', text: 'Re-cut pauses · 0.30 s shorter', at: Date.now() / 1000 }); return { studio_job_id: id, seconds: 2.1, seconds_before: 2.4, pauses: {}, words: [], recut_of: b.studio_job_id } }
        if (url === '/voice/history/read') return { entries: JSON.parse(JSON.stringify(V.hist)) }
        if (url === '/voice/history/add') { V.hist.unshift({ by: b.by, text: b.text, at: Date.now() / 1000 }); return { entry: V.hist[0] } }
        if (url === '/voice/take/import') { const id = take(40 + V.takes.length); V.takes.push(row(7, { studio_job_id: id, target_id: 'voice-recording-v1', seed: null, seconds: 2.5, loudness: { integrated_lufs: -19.5, true_peak_dbtp: -3 } })); return { studio_job_id: id, line_id: b.line_id, seconds: 2.5, loudness: { integrated_lufs: -19.5 }, sha256: 'a'.repeat(64), name: 'line-take.wav', revision: V.state.revision } }
        return { error: { code: 'invalid_voice_request', message: 'not faked' } }
      }
      if (url === '/media/peaks' && b.studio_job_id) return { schema: 'studio.media-peaks/1', buckets: 96, peaks, duration_seconds: 2.5, item_id: null }
      if (url === '/media/marks/read') return { schema: 'studio.media-marks/1', owner_scope: b.owner_scope, exists: true, revision: 1, updated_at: null, items: JSON.parse(JSON.stringify(V.marks)) }
      if (url === '/media/marks/write') { for (const c of b.changes) V.marks[c.item_id] = { ...(V.marks[c.item_id] || {}), ...c }; return { schema: 'studio.media-marks/1', owner_scope: b.owner_scope, exists: true, revision: b.expected_revision + 1, updated_at: null, items: JSON.parse(JSON.stringify(V.marks)) } }
      if (url === '/projects/timeline/read') return { exists: true, revision: 1, updated_at: null, label: '', by: 'artist', state: {}, sources: [] }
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
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 951 }) }, PROJECT)
    await page.waitForTimeout(400)
    await page.click('[data-seg="music"]', { timeout: 3000 }).catch(() => {})
    await page.waitForTimeout(300)
    await page.click(SH + '[data-testid="aud-mode"] button:has-text("Create")', { timeout: 4000 })
    await page.waitForSelector(AU + '[data-testid="aud-take"]', { timeout: 6000 })
    await page.waitForTimeout(400)
  }
  const facts = () => page.evaluate(s => {
    const q = sel => document.querySelector(s + sel), all = sel => [...document.querySelectorAll(s + sel)]
    const r = e => { if (!e) return null; const b = e.getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height) } }
    const takes = all('[data-testid="aud-take"]').map(t => ({ state: t.dataset.state, selected: t.dataset.selected, kept: t.dataset.kept, shadow: getComputedStyle(t).boxShadow, bg: getComputedStyle(t).backgroundColor, label: t.querySelector('.aud-lbl').textContent, wave: t.querySelector('[data-testid="aud-take-wave"]') ? t.querySelector('[data-testid="aud-take-wave"]').dataset.state : '', pct: (t.querySelector('[data-testid="aud-take-pct"]') || {}).textContent || '', facts: t.querySelector('[data-testid="aud-take-facts"]').textContent }))
    const root = q('[data-testid="aud"]')
    const vis = e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden'
    const small = all('*').filter(e => vis(e) && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < (window.__typeFloor || 11)).map(e => e.textContent.slice(0, 30))
    const box = root ? root.getBoundingClientRect() : null
    const ctl = root ? [...root.querySelectorAll('button, select, textarea, input')].filter(vis) : []
    const over = ctl.filter(e => { const b = e.getBoundingClientRect(); return b.right > box.right + 1 || b.left < box.left - 1 }).map(e => e.textContent || e.getAttribute('aria-label'))
    const tiny = ctl.filter(e => e.type !== 'checkbox' && e.getBoundingClientRect().height < 24).map(e => `${e.textContent || e.getAttribute('aria-label')} ${Math.round(e.getBoundingClientRect().height)}`)
    const pills = ctl.filter(e => parseFloat(getComputedStyle(e).borderTopLeftRadius) > 4).map(e => `${e.textContent} ${getComputedStyle(e).borderTopLeftRadius}`)
    const seg = [...document.querySelectorAll(s.replace('[data-testid="fmu-create"] ', '') + '[data-testid="aud-mode"] button')].filter(vis).map(b => `${b.textContent}${b.getAttribute('aria-pressed') === 'true' ? '*' : ''}`)
    return { root: r(root), insp: r(q('[data-testid="aud-insp"]')), takes, words: all('.aud-word').map(w => w.textContent), cues: all('.aud-cue').map(w => w.textContent), seg,
      lineText: q('[data-testid="aud-line"] select') ? q('[data-testid="aud-line"] select').selectedOptions[0].textContent : '', text: (q('[data-testid="aud-text"]') || {}).value, status: (q('[data-testid="aud-status"]') || {}).textContent,
      sections: all('.fw-sec .fw-sec-t').map(e => e.textContent), why: (q('[data-testid="aud-why"]') || {}).textContent || '', gen: q('[data-testid="aud-generate"]') ? (q('[data-testid="aud-generate"]').disabled || q('[data-testid="aud-generate"]').getAttribute('aria-disabled') === 'true') /* Design change w36-disabled 1 Audio (not a weakened check) */ : null, small, over, tiny, pills,
      ticks: all('.aud-tick').length, files: (q('[data-testid="aud-model-files"]') || {}).textContent || '', filesBtn: (q('[data-testid="aud-model-files-btn"]') || { title: '' }).title, next: (q('[data-testid="aud-next-takes"]') || {}).textContent || '', drop: (q('[data-testid="aud-drop"]') || {}).textContent || '',
      all: !!q('[data-testid="aud-all-takes"]'), tabs: all('.aud-insp .fw-tab').map(t => t.textContent), voiceBtn: (q('[data-testid="aud-sec-voice"] .fw-sec-sum') || {}).textContent || '',
      model: q('.fw-sec[data-blk="model"] select') ? q('.fw-sec[data-blk="model"] select').selectedOptions[0].textContent : '', edit: !!document.querySelector(s.replace('[data-testid="fmu-create"] ', '') + '[data-testid="fmu-main"]:not([hidden])') }
  }, AU)

  for (const vp of SIZES) {
    const W = vp.width
    await boot(vp)
    for (const mode of ['dark', 'light']) {
      await paint(mode === 'light' ? 'light' : null)
      await page.waitForTimeout(250)
      const f = await facts()
      if (mode === 'dark' && (W === 1600 || W === 496)) {
        PL.step(JSON.stringify(f.seg) === '["Create*","Edit"]' && f.edit === false && f.root && f.root.w > 300,
          `AU ${W}: the Audio page header has Create | Edit (Create on, the song surface hidden, not unmounted) ${JSON.stringify(f.seg)}`)
        const reads = await page.evaluate(() => window.__voice.calls.filter(c => c.url === '/voice/state/read').map(c => c.body.project_ref))
        PL.step(reads.length >= 1 && reads[0].project_id === 'prj_' + '5'.repeat(32), `AU ${W}: the page reads the project's voices through /voice/state/read ${JSON.stringify(reads[0])}`)
        PL.step(f.lineText === 'Line 1 · Fisher' && f.text === '[softer, to himself] Your mother used to say the gulls know first. {cue:sigh}' && f.words.join(' ') === 'Your mother used to say the gulls know first.' && f.cues.join() === '(sigh)' && f.ticks >= 5,
          `AU ${W}: line selector "Line 1 · Fisher", text with [direction], words lane with the cue, a seconds ruler (${JSON.stringify({ line: f.lineText, words: f.words.length, cues: f.cues, ticks: f.ticks })})`)
        const st = f.takes.map(t => t.state).join()
        await page.evaluate(SEL_LOOK)
        const rowLook = await page.evaluate(s => { const rows = [...document.querySelectorAll(s + '[data-testid="aud-take"]')]; return { sel: window.__selLook(rows[2]), wave: window.__selLook(rows[2].querySelector('.fsp-snd-wave')), off: [rows[0], rows[1]].map(r => window.__selLook(r)) } }, AU)
        PL.step(st === 'ready,ready,ready,running,waiting,waiting' && f.takes[2].selected === 'true' && rowLook.sel.bg === rowLook.sel.want.row && rowLook.sel.shadow === 'none' && rowLook.sel.armed && rowLook.sel.accent === 0 && rowLook.sel.bw === rowLook.off[0].bw && rowLook.sel.border === rowLook.off[0].border && rowLook.wave && rowLook.wave.armed && rowLook.wave.accent === 0 && rowLook.off.every(l => /rgba\([^)]*,\s*0\)$|transparent/.test(l.bg) && l.shadow === 'none' && l.armed && l.accent === 0) && f.takes[1].kept === 'true' && /⚑/.test(f.takes[1].label) && f.takes[3].pct === '35 %' && f.takes[0].wave === 'ready' && f.takes[4].wave === '' && f.status === '6 takes',
          `AU ${W}: takes stacked on one time (selected = neutral row fill, no accent bar (p0-fix item 3), kept flag, running 35 %, waiting flat, waveforms from /media/peaks) ${JSON.stringify(f.takes.map(t => [t.state, t.selected, t.kept, t.pct, t.wave]))} ${f.status} sel=${JSON.stringify(rowLook.sel && { bg: rowLook.sel.bg === rowLook.sel.want.row, accent: rowLook.sel.accent, border: rowLook.sel.border === rowLook.off[0].border, wave: rowLook.wave && rowLook.wave.accentBy })}`)
        PL.step(/LUFS/.test(f.takes[0].facts) && /2\.5 s/.test(f.takes[0].facts) && f.drop === '' && f.all,
          `AU ${W}: each finished take shows length and loudness (${f.takes[0].facts}); the drop zone (no resting text) and "All takes" are there`)
        // Changed by w18-acre2 (owner review, board 2c): the Model dropdown has no heading and the files row shows only when
        // files are missing; the installed state is still asserted (folder button tooltip) and the row must be absent.
        PL.step(f.model === 'Drama 3 · Clip · Local' && JSON.stringify(f.sections) === '["Text","Voice","Delivery","Pauses"]' && f.files === '' && f.filesBtn === 'Model files · Installed' && JSON.stringify(f.tabs) === '["Settings","Take","History"]' && f.voiceBtn === 'Fisher · Clip' && f.next === 'Takes 7–9',
          `AU ${W}: inspector Settings | Take | History; bare Model dropdown + Model files (Installed in its tooltip, no row), Text, Voice (${f.voiceBtn}), only Drama 3's sections; footer ${f.next} ${JSON.stringify(f.sections)} ${f.files} ${f.filesBtn}`)
      }
      if (mode === 'dark' && (W === 1600 || W === 496)) {
        // w10-audio item 7 (E15 ⑭, as Image / Video): the footer time line and Generate × N.
        const ft = await page.evaluate(s => { const q = x => document.querySelector(s + x), g = q('[data-testid="aud-generate"]'), line = q('[data-testid="aud-time-line"]'), foot = q('.aud-foot')
          return { time: (q('[data-testid="aud-time"]') || {}).textContent || null, gen: g ? g.textContent : null, inFoot: !!(foot && line && foot.contains(line) && foot.contains(g)), sel: (q('.aud-gen select') || { selectedOptions: [{}] }).selectedOptions[0].textContent || null } }, AU)
        PL.step(ft.inFoot && /^Local · about 0:14( · \+\d+ waiting)?$/.test(ft.time || '') && ft.gen === 'Generate' && ft.sel === '× 3',
          `AU ${W}: the footer reads "${ft.time}" (time from the takes' measured 14 s) and "${ft.gen}" with its × N choice (${ft.sel}) (w10-audio item 7; w18-acre board 2c: one "Generate" + "× 3")`)
      }
      PL.step(f.small.length === 0 && f.over.length === 0 && f.tiny.length === 0 && f.pills.length === 0,
        `AU ${W} ${mode}: nothing under the type floor, no control outside the page, controls >= 24 px, radius <= 4 px ${JSON.stringify({ small: f.small.slice(0, 4), over: f.over.slice(0, 4), tiny: f.tiny.slice(0, 4), pills: f.pills.slice(0, 3) })}`)
      await PL.shot(`audio-create-${W}-${mode}`)
    }
    await paint(null)
    if (W !== 1600 && W !== 496) continue
    // Voice section (w18-acre, board 2c: rows instead of a popover): From Clip | Text | Seed, the clip and its words.
    const pop = await page.evaluate(s => { const p = document.querySelector(s + '[data-testid="aud-voice"]'); if (!p) return null; const b = p.getBoundingClientRect(), root = document.querySelector(s + '[data-testid="aud"]').getBoundingClientRect(); return { from: [...p.querySelectorAll('[data-testid="aud-voice-source"] button')].map(x => x.textContent), clip: (p.querySelector('[data-testid="aud-voice-clip"]') || {}).textContent, words: (p.querySelector('[data-testid="aud-voice-words"]') || {}).value, inside: b.right <= root.right + 1 && b.left >= root.left - 1 } }, AU)
    PL.step(pop && JSON.stringify(pop.from) === '["Clip","Text","Seed"]' && pop.clip === 'fisher_ref.wav' && /tide/.test(pop.words) && pop.inside, `AU ${W}: the Voice section offers Clip / Text / Seed with the clip and its words ${JSON.stringify(pop)}`)
    await PL.shot(`audio-create-${W}-voice`)
    await page.click(AU + '[data-testid="aud-voice-source"] button:has-text("Seed")')
    await page.fill(AU + '[data-testid="aud-voice-seed"]', '2026102001'); await page.press(AU + '[data-testid="aud-voice-seed"]', 'Tab'); await page.waitForTimeout(300)
    const seedWrite = await page.evaluate(() => { const w = window.__voice.calls.filter(c => c.url === '/voice/state/write').slice(-1)[0]; return w && w.body.state.voices.find(v => v.id === 'voice_aaaaaaaaaaaa').seed })
    PL.step(seedWrite === 2026102001, `AU ${W}: the voice's seed is saved with the voice document (${seedWrite})`)
    await page.click(AU + '[data-testid="aud-voice-source"] button:has-text("Clip")')
    // Generate x 3: one /voice/generate with the line, the target and the engine's values.
    await page.selectOption(AU + '.aud-gen select', '3')
    await page.click(AU + '[data-testid="aud-generate"]')
    await page.waitForTimeout(300)
    const gen = await page.evaluate(() => window.__voice.generated.slice(-1)[0])
    PL.step(gen && gen.line_id === 'line_0123456789ab' && gen.target_id === 'drama3-clone-v1' && gen.count === 3 && gen.by === 'artist' && gen.project_ref.project_id === 'prj_' + '5'.repeat(32),
      `AU ${W}: Generate × 3 sends one /voice/generate (line, target, count, by artist) ${JSON.stringify(gen && { line: gen.line_id, target: gen.target_id, count: gen.count })}`)
    await page.selectOption(AU + '.fw-sec[data-blk="model"] select', 'omnivoice-clone-v1')
    await page.waitForTimeout(200)
    const om = await facts()
    // Changed by w18-acre2: the Model dropdown has no section heading (board 2c); the sections after it are unchanged.
    PL.step(JSON.stringify(om.sections) === '["Text","Voice","Delivery","Performance","Pauses"]' && om.model === 'OmniVoice · Clip · Local', `AU ${W}: OmniVoice shows only its own sections plus Pauses (Re-cut pauses, w4-audio item 5) ${JSON.stringify(om.sections)} ${om.model}`)
    if (W === 1600) {
      // w41-audio F17: the clone's voice traits (OmniVoice instruct) are optional choices in Performance; empty reads Any
      // and is not sent as a value; a chosen trait (whisper) is sent with the take.
      await page.click(AU + '[data-testid="aud-sec-performance"] .fw-sec-h').catch(() => {})
      await page.waitForSelector(AU + '[data-testid="aud-ctl-trait_style"] select', { timeout: 5000 }).catch(() => {})
      const tr = await page.evaluate(s => ['trait_gender', 'trait_style'].map(id => { const e = document.querySelector(s + `[data-testid="aud-ctl-${id}"]`); const sel = e && e.querySelector('select'); return e ? { label: e.querySelector('label').textContent, value: sel.value, shown: sel.selectedOptions[0].textContent, opts: [...sel.options].map(o => o.textContent) } : null }), AU)
      await page.selectOption(AU + '[data-testid="aud-ctl-trait_style"] select', 'whisper')
      const head = await page.evaluate(s => (document.querySelector(s + '[data-testid="aud-sec-performance"] .fw-sec-h') || {}).textContent || '', AU)
      const sentBefore = await page.evaluate(() => window.__voice.generated.length)
      await page.click(AU + '[data-testid="aud-generate"]')
      await page.waitForFunction(n => window.__voice.generated.length > n, sentBefore, { timeout: 5000 }).catch(() => {})
      const g2 = await page.evaluate(() => window.__voice.generated.slice(-1)[0])
      PL.step(tr[0] && tr[1] && tr[0].label === 'Gender' && tr[0].shown === 'Any' && JSON.stringify(tr[1].opts) === '["Any","whisper"]' && head.startsWith('Performance')
        && g2 && g2.target_id === 'omnivoice-clone-v1' && g2.values.trait_style === 'whisper' && !('trait_gender' in g2.values),
        `W41Audio F17: OmniVoice Clip offers Gender/Style traits in Performance (empty = Any), whisper is sent with the take ${JSON.stringify({ tr, head, values: g2 && g2.values })}`)
      if (PL.SHOTS) await page.screenshot({ path: PL.SHOTS + '/w41audio-omni-traits-1600-dark.png' })
    }
    await page.selectOption(AU + '.fw-sec[data-blk="model"] select', 'drama3-clone-v1')
    await page.selectOption(AU + '[data-testid="aud-line"] select', 'line_0123456789ac')
    await page.waitForTimeout(300)
    const m2 = await facts()
    const m2mark = await page.evaluate(s => ({ title: document.querySelector(s + '[data-testid="aud-generate"]').title, marked: (document.querySelector(s + '[data-testid="aud-voice-select"]') || {}).getAttribute?.('aria-invalid') || '' }), AU)
    PL.step(m2.gen === true && m2.why === '' && m2mark.title === 'Generate · No voice for Mara' && m2mark.marked === 'true' && m2.lineText === 'Line 2 · Mara', `AU ${W}: a line whose character has no voice disables Generate, marks the Voice field and names why in the tooltip, no footer prose (w18-acre board 2c) ${JSON.stringify(m2mark)}`)
    await page.selectOption(AU + '[data-testid="aud-line"] select', 'line_0123456789ab')
    await page.waitForTimeout(300)
    // Take tab: kept, stars, text, recipe, Use these settings, Save as voice, Add to Cut.
    await page.locator(AU + '[data-testid="aud-take"][data-state="ready"]').first().click()
    await page.click(AU + '[data-testid="aud-tab-take"]')
    await page.waitForTimeout(300)
    const tk = await page.evaluate(s => ({ lufs: (document.querySelector(s + '[data-testid="aud-take-lufs"]') || {}).textContent, text: (document.querySelector(s + '[data-testid="aud-take-text"]') || {}).textContent, seed: (document.querySelector(s + '[data-testid="aud-take-seed"]') || {}).textContent, kv: (document.querySelector(s + '[data-testid="aud-take-kv"]') || {}).textContent, stars: document.querySelectorAll(s + '.aud-stars button').length }), AU)
    await page.click(AU + '[data-testid="aud-keep"]')
    await page.waitForTimeout(300)
    const marks = await page.evaluate(() => window.__voice.marks)
    const sel = await page.evaluate(() => window.__voice.calls.filter(c => c.url === '/voice/take/set').slice(-1)[0])
    PL.step(/LUFS · peak/.test(tk.lufs) && tk.seed === '4711' && /^\[softer, to himself\]/.test(tk.text) && /Model\s*Drama 3/.test(tk.kv) && /Voice\s*Fisher · Fisher Ref/.test(tk.kv) && tk.stars === 5 && Object.values(marks).some(m => m.kept === true) && sel && sel.body.selected === true,
      `AU ${W}: clicking a take selects it; the Take tab shows text, recipe (${tk.kv.slice(0, 80)}…) and 5 stars; Keep writes the Media mark ${JSON.stringify(marks)}`)
    await page.click(AU + '[data-testid="aud-save-voice"]'); await page.waitForTimeout(300)
    const sv = await page.evaluate(() => { const w = window.__voice.calls.filter(c => c.url === '/voice/state/write').slice(-1)[0]; return w && w.body.state.voices.find(v => v.id === 'voice_aaaaaaaaaaaa').seed })
    await page.click(AU + '[data-testid="aud-use-settings"]'); await page.waitForTimeout(300)
    await page.click(AU + '[data-testid="aud-sec-delivery"] .fw-sec-h').catch(() => {}); await page.waitForTimeout(200)
    const seedField = await page.inputValue(AU + '[data-testid="aud-ctl-seed"]').catch(() => '')
    PL.step(sv === 4711 && seedField === '4711', `AU ${W}: Save as voice keeps the take's seed on the character's voice (${sv}); Use these settings puts it back into Delivery (${seedField})`)
    await page.click(AU + '[data-testid="aud-tab-take"]'); await page.waitForTimeout(200)
    await page.click(AU + '[data-testid="aud-to-cut"]')
    await page.waitForTimeout(300)
    const cut = await page.evaluate(() => window.__voice.cut.slice(-1)[0])
    const note = await page.locator(AU + '[data-testid="aud-note"]').textContent().catch(() => '')
    PL.step(cut && cut.role === 'dialogue' && cut.expected_revision === 1 && /Dialogue \(A1\)/.test(note), `AU ${W}: "Add to Cut" places the take on A1 against the timeline revision (${note})`)
    await PL.shot(`audio-create-${W}-take-tab`)
    await page.click(AU + '[data-testid="aud-tab-history"]'); await page.waitForTimeout(200)
    const hist = await page.evaluate(s => [...document.querySelectorAll(s + '.aud-hist-r')].map(r => r.textContent), AU)
    PL.step(hist.some(h => /Generate × 3/.test(h)) && hist.some(h => /added to Cut/.test(h)) && hist.some(h => /^Take/.test(h)), `AU ${W}: History lists what you did and the takes (${hist.length} rows: ${hist.slice(0, 3).join(' | ')})`)
    // w4-audio item 3: the words lane places the focused take's words on the time axis (x = start / scale of the lane).
    {
      await page.locator(AU + '[data-testid="aud-take"]').nth(0).click(); await page.waitForTimeout(300)
      const g = await page.evaluate(s => { const lane = document.querySelector(s + '[data-testid="aud-words"] .aud-words'); const row = document.querySelector(s + '[data-testid="aud-words"]'); const lb = lane.getBoundingClientRect()
        const scale = Math.max(2, ...[...document.querySelectorAll(s + '[data-testid="aud-take"][data-state="ready"] [data-testid="aud-take-facts"] b')].map(b => parseFloat(b.textContent) || 0))
        return { timed: row.dataset.timed, label: row.querySelector('.aud-lbl').textContent, scale, words: [...lane.querySelectorAll('.aud-word')].map(w => { const b = w.getBoundingClientRect(); return { w: w.textContent, start: +w.dataset.start, dx: Math.round((b.left - lb.left) * 10) / 10, want: Math.round((+w.dataset.start / scale) * lb.width * 10) / 10, wpx: Math.round(b.width), h: Math.round(b.height) } }), lane: Math.round(lb.width) } }, AU)
      const ok = g.timed === 'true' && g.words.length === 4 && g.words.every(w => Math.abs(w.dx - w.want) <= 1.5) && g.words[2].dx - g.words[1].dx > 0 && g.words.every(w => w.h >= 12)
      PL.step(ok, `AU ${W}: the words lane places take 1's words on the time axis (${g.label}; lane ${g.lane} px, scale ${g.scale} s; ${g.words.map(w => `${w.w}@${w.start}s x=${w.dx}/${w.want}`).join(', ')})`)
      await PL.shot(`audio-create-${W}-words-timed`)
      await page.locator(AU + '[data-testid="aud-take"]').nth(1).click(); await page.waitForTimeout(300)
      const btn = await page.locator(AU + '[data-testid="aud-take-words"]').count()
      await page.click(AU + '[data-testid="aud-take-words"]').catch(() => {}); await page.waitForTimeout(500)
      const call = await page.evaluate(() => window.__voice.calls.filter(c => c.url === '/voice/take/words').slice(-1)[0])
      const after = await page.evaluate(s => ({ timed: document.querySelector(s + '[data-testid="aud-words"]').dataset.timed, n: document.querySelectorAll(s + '[data-testid="aud-words"] .aud-word').length }), AU)
      PL.step(btn === 1 && call && /^studio:/.test(call.body.studio_job_id) && after.timed === 'true' && after.n === 2, `AU ${W}: "Read words" on a take without timings calls /voice/take/words and the lane places them (${JSON.stringify(after)})`)
    }
    // w4-audio item 5 (E15 ⑭): Re-cut pauses on the focused take with word timings: one /voice/take/recut, a new take.
    if (W === 1600) {
      await page.locator(AU + '[data-testid="aud-take"]').nth(0).click(); await page.waitForTimeout(250)
      await page.click(AU + '[data-testid="aud-tab-settings"]'); await page.waitForTimeout(150)
      await page.click(AU + '[data-testid="aud-sec-pauses"] .fw-sec-h').catch(() => {}); await page.waitForTimeout(200)
      const why0 = await page.getAttribute(AU + '[data-testid="aud-recut-go"]', 'title').catch(() => '')
      await page.fill(AU + '[data-testid="aud-pause-max"]', '0.4'); await page.fill(AU + '[data-testid="aud-pause-end"]', '0.5'); await page.waitForTimeout(150)
      const n0 = await page.locator(AU + '[data-testid="aud-take"]').count()
      await PL.shot(`audio-create-${W}-recut`)
      await page.click(AU + '[data-testid="aud-recut-go"]'); await page.waitForTimeout(600)
      const rc = await page.evaluate(() => (window.__voice.recuts || []).slice(-1)[0])
      const n1 = await page.locator(AU + '[data-testid="aud-take"]').count()
      const rn = await page.locator(AU + '[data-testid="aud-note"]').textContent().catch(() => '')
      PL.step(/Inside and End empty/.test(why0 || '') && rc && /^studio:/.test(rc.studio_job_id) && rc.max_pause === 0.4 && rc.end_pause === 0.5 && rc.by === 'artist' && n1 === n0 + 1 && /New take · 0\.30 s shorter/.test(rn),
        `AU ${W}: Re-cut pauses (Pauses: Inside 0.4 s, End 0.5 s) sends one /voice/take/recut and a new take appears (${n0} -> ${n1}, "${rn}")`)
      // History is kept with the project: Hermes's line and the re-cut come back from /voice/history/read.
      await page.click(AU + '[data-testid="aud-tab-history"]'); await page.waitForTimeout(300)
      const kh = await page.evaluate(s => [...document.querySelectorAll(s + '.aud-hist-r')].map(r => (r.querySelector('.fw-hrow-what') || r).textContent), AU) // w33-design GEM-231: who is the shared row's mark/icon
      const adds = await page.evaluate(() => window.__voice.calls.filter(c => c.url === '/voice/history/add').map(c => c.body.text))
      const khWho = await page.evaluate(s => [...document.querySelectorAll(s + '.aud-hist-r')].map(r => `${r.dataset.by}:${r.querySelector('.fw-hmark') ? 'mark' : r.querySelector('.fw-hrow-user') ? 'icon' : '-'}`), AU)
      PL.step(khWho.includes('hermes:mark') && khWho.includes('artist:icon') /* w33-design GEM-231 */ && kh.some(h => /^Markers on both drops/.test(h)) && kh.some(h => /^Re-cut pauses/.test(h)) && adds.some(t => /Generate × 3/.test(t)),
        `AU ${W}: History is kept with the project (you and Hermes; the shared row with Hermes' mark ${JSON.stringify(khWho.slice(0, 3))}): ${kh.slice(0, 3).join(' | ')}; written: ${adds.slice(-2).join(', ')}`)
      await page.click(AU + '[data-testid="aud-tab-settings"]'); await page.waitForTimeout(150)
    }
    // w4-audio item 2: a dropped recording becomes a take of THIS line through /voice/take/import (not a reference voice).
    if (W === 1600) {
      // w39-p4-sdk: the Hermes plugin SDK gives no location for a file dropped from outside Hermes, so the drop adds
      // nothing and says so; "Add recording" (Enter on the drop row) chooses the same file through ctx.os.pickOpenPath.
      const n0 = await page.locator(AU + '[data-testid="aud-take"]').count()
      const takes0 = await page.evaluate(() => window.__voice.calls.filter(c => c.url === '/voice/take/import').length)
      await page.evaluate(s => { const el = document.querySelector(s + '[data-testid="aud-drop"]'); const dt = new DataTransfer(); dt.items.add(new File(['x'], 'line-take.wav', { type: 'audio/wav' })); el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt })) }, AU)
      await page.waitForTimeout(500)
      const dropped = await page.evaluate(() => window.__voice.calls.filter(c => c.url === '/voice/take/import').length)
      const dn0 = await page.locator(AU + '[data-testid="aud-note"]').textContent().catch(() => '')
      PL.step(dropped === takes0 && (await page.locator(AU + '[data-testid="aud-take"]').count()) === n0 && dn0 === 'Files dropped from outside Hermes cannot be placed here',
        `AU ${W}: a recording dropped from outside Hermes adds no take and the note says it cannot be placed (${dropped - takes0} imports, "${dn0}")`)
      await page.evaluate(() => { window.__sdkPicks = []; window.hermesDesktop.selectPaths = async () => ['C:/takes/line-take.wav'] })
      await page.focus(AU + '[data-testid="aud-drop"]'); await page.keyboard.press('Enter')
      await page.waitForFunction(([s, n]) => window.__voice.calls.filter(c => c.url === '/voice/take/import').length > n && document.querySelectorAll(s + '[data-testid="aud-take"]').length > 0 && /recording added/.test((document.querySelector(s + '[data-testid="aud-note"]') || {}).textContent || ''), [AU, takes0], { timeout: 4000 }).catch(() => {})
      const imp = await page.evaluate(() => ({ take: window.__voice.calls.filter(c => c.url === '/voice/take/import').slice(-1)[0], refs: window.__voice.calls.filter(c => c.url === '/voice/import').length, asks: window.__sdkPicks.map(p => p.title) }))
      const n1 = await page.locator(AU + '[data-testid="aud-take"]').count()
      const dn = await page.locator(AU + '[data-testid="aud-note"]').textContent().catch(() => '')
      PL.step(imp.take && imp.take.body.line_id === 'line_0123456789ab' && imp.take.body.path === 'C:/takes/line-take.wav' && JSON.stringify(imp.take.body.source_roots) === '["C:/takes"]' && imp.refs === 0 && n1 === n0 + 1 && /1 recording added as take/.test(dn) && imp.asks[0] === 'Choose recordings',
        `AU ${W}: "Add recording" chooses the recording (ctx.os.pickOpenPath, one file per dialog) and it becomes a take of the line via /voice/take/import (${JSON.stringify(imp.take && imp.take.body.path)}, rows ${n0} -> ${n1}, "${dn}", asks ${JSON.stringify(imp.asks)})`)
    }
    await page.click(AU + '[data-testid="aud-match"]')
    await page.waitForTimeout(400)
    const after = await facts()
    PL.step(/dB/.test(after.takes[0].facts) && (await page.evaluate(() => window.__voice.calls.filter(c => c.url === '/voice/match').length)) >= 1, `AU ${W}: Match level gives each take a gain, shown beside its loudness (${after.takes[0].facts})`)
    // Back to Edit: the song surface returns (same mount).
    await page.click(SH + '[data-testid="aud-mode"] button:has-text("Edit")'); await page.waitForTimeout(250)
    const back = await page.evaluate(s => ({ create: !!document.querySelector(s + '[data-testid="fmu-create"]'), edit: !!document.querySelector(s + '[data-testid="fmu-main"]:not([hidden])') }), SH)
    PL.step(!back.create && back.edit, `AU ${W}: Edit shows the song surface again ${JSON.stringify(back)}`)
  }
  await page.evaluate(() => { if (window.__storage) delete window.__storage['filmSuite.audio.mode'] })
  PL.frame = null
  await page.setViewportSize({ width: 1600, height: 1000 })

  // --- Record (AUD_REAL=<bridge-voice.json>, not part of the gate: real routes + the live local ComfyUI). The page's
  // /voice/*, /media/* and /projects/timeline/* calls go to the REAL routes (scratch bridge = the agent tools' in-process
  // dispatch). One take (Drama 3 or OmniVoice, the model the page offers) is spoken through the rendered Create UI (Generate x 1), waits for ready and is measured.
  if (process.env.AUD_REAL) {
    const fs = require('fs'), http = require('http')
    const real = JSON.parse(fs.readFileSync(process.env.AUD_REAL, 'utf8'))
    const post = (p, b) => new Promise((res, rej) => { const raw = JSON.stringify({ path: p, body: b }); const rq = http.request({ host: '127.0.0.1', port: real.port, path: '/call', method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw) } }, r => { let d = ''; r.on('data', c => { d += c }); r.on('end', () => { try { res(JSON.parse(d)) } catch (e) { rej(e) } }) }); rq.on('error', rej); rq.end(raw) })
    await page.exposeFunction('__realCall', post).catch(() => {})
    const REAL = () => { const base = window.fakeRest; window.fakeRest = async (url, opts = {}) => (/^\/(voice\/|media\/(peaks|marks\/)|projects\/timeline\/)/.test(url) ? window.__realCall(url, opts.body || {}) : base(url, opts)) }
    const P = { project_id: real.project_id, name: 'Harbour real', revision: 1, approved_roots: [real.folder], shoot: { revision: 1, state: {} } }
    await page.setViewportSize({ width: 1600, height: 1000 })
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'music'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = true
    await PL.install('full', { before: [REAL] })
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 977 }) }, P)
    await page.waitForTimeout(500)
    await page.click('[data-seg="music"]').catch(() => {})
    await page.click(SH + '[data-testid="aud-mode"] button:has-text("Create")', { timeout: 6000 })
    await page.waitForSelector(AU + '[data-testid="aud-generate"]:not([disabled]):not([aria-disabled="true"])' /* Design change w36-disabled 1 Audio (not a weakened check) */, { timeout: 90000 }).catch(() => {})
    // AUD_TARGET=<target id> picks that model in Settings first (w4-audio item 1: Drama 3), as the artist would.
    const want = process.env.AUD_TARGET || ''
    if (want) { await page.selectOption(AU + '.fw-sec[data-blk="model"] select', want); await page.waitForTimeout(300) }
    const pre = await facts()
    await page.selectOption(AU + '.aud-gen select', '1')
    const seed = 100000 + (Date.now() % 900000)
    await page.click(AU + '[data-testid="aud-sec-delivery"] .fw-sec-h').catch(() => {})
    await page.fill(AU + '[data-testid="aud-ctl-seed"]', String(seed)).catch(() => {})
    const before = pre.takes.filter(t => t.state === 'ready').length
    const t0 = Date.now()
    await page.click(AU + '[data-testid="aud-generate"]')
    await page.waitForSelector(AU + '[data-testid="aud-take"][data-state="running"], ' + AU + '[data-testid="aud-take"][data-state="waiting"]', { timeout: 60000 }).catch(() => {})
    await PL.shot('audio-create-real-running')
    await page.waitForFunction(([s, n]) => document.querySelectorAll(s + '[data-testid="aud-take"][data-state="ready"] [data-testid="aud-take-wave"][data-state="ready"]').length > n, [AU, before], { timeout: want ? 1500000 : 540000 }).catch(() => {})
    const took = Math.round((Date.now() - t0) / 1000)
    await page.waitForTimeout(800)
    const f = await facts()
    const listed = await post('/voice/takes', { project_ref: { project_id: real.project_id }, line_id: real.line_id })
    await PL.shot('audio-create-real-ready')
    const tk = (listed.takes || []).slice(-1)[0] || {}
    console.log('AUD real: ' + JSON.stringify({ pre: { why: pre.why, model: pre.model, files: pre.files }, took, rows: f.takes.map(t => [t.state, t.wave, t.facts]), take: tk }))
    const last = f.takes[f.takes.length - 1] || {}
    PL.step(tk.state === 'ready' && tk.seed === seed && (want ? tk.target_id === want : /^(drama3|omnivoice)-clone-v1$/.test(tk.target_id)) && tk.seconds > 0.5 && tk.loudness && Number.isFinite(tk.loudness.integrated_lufs) && last.state === 'ready' && last.wave === 'ready',
      `AUD real: one ${tk.target_id} take spoken through the rendered Create UI on the live ComfyUI: ${tk.seconds} s, ${tk.loudness && tk.loudness.integrated_lufs} LUFS, seed ${tk.seed}, took ${tk.took_seconds} s (page ${took} s); the lane draws its real waveform (${f.takes.map(t => t.facts).join(' | ')})`)
  }
}
