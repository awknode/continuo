// Film Suite page-live section VideoE12 (lane w4-video, run with --only VideoE12): the rest of board
// E12 / E10 on the Video page. (1) "Frame at playhead → Keyframe": the shown take's frame under the
// playhead becomes a keyframe at the same frame of the shot's keyframe track, through the agent's own
// chain (/media/frame or the player's frame -> /projects/image-producer/import -> stage-opening-frame).
// (2) "Add to cut" is the Take tab's one primary: ONE /projects/timeline/apply append of the take (the
// agent's continuo_timeline_apply body; the fake runs the REAL ops twin). (3) History lists your
// and Hermes' work (a ledger take this page never sent = Hermes) and settings changes with Undo, kept
// per project in the plugin store. (4) FLUX (directed) reads Model (one list) + Mode (Text | Picture |
// Keyframes | Continue) like every model. (5) No empty band between transport and tools: measured at
// 1600x1000, 1280x800, 1024x768 and 496x790, dark and light. /submit, /poll and the routes are fakes.
const path = require('path')
const { opsBundle } = require('./timeline-fake.cjs')
module.exports = PL => require('./paid-section.cjs')(PL, async () => { // lane p5-vid: kept FLUX/GMI logic on the paid fixture
  const page = PL.page, SH = '[data-slot="shoot"] '
  const ROOT = path.join(__dirname, '..', '..')
  const PROJECT = { project_id: 'prj_' + '7'.repeat(32), name: 'Harbour', revision: 1, shoot: { revision: 1, state: {} } }
  const SCOPE = 'film_owner:' + PROJECT.project_id
  const FR = 'minimax-h3-frames-v1'
  const EMPTY = { active: 'tl_1', slots: [], timelines: [{ id: 'tl_1', name: 'Cut 1', rate: { num: 24, den: 1 }, format: { width: 960, height: 544, fit: 'fit' }, start_tc_frame: 86400, transitions: [], markers: [],
    tracks: [{ id: 'V1', kind: 'video', role: 'storyline', enabled: true, locked: false, items: [] }, { id: 'V2', kind: 'video', role: 'overlay', enabled: true, locked: false, items: [] }, { id: 'M1', kind: 'music', enabled: true, locked: false, music: null }] }] }
  const INJECT = new Function(opsBundle(PL.NM, ROOT))
  const toTab = async t => { await page.click(SH + '[data-testid="fw-dock-tab-' + t + '"]', { timeout: 1500 }).catch(() => null); await page.waitForTimeout(150) }
  const tap = sel => page.click(sel, { timeout: 3000 }).catch(() => null)
  const choose = (sel, v) => require('./video-pick.cjs')(() => page, '[data-slot="shoot"] ').choose(sel, v) // lane w10-video: Model + Mode
  const settle = () => page.waitForTimeout(500)
  const shot = async name => { await PL.vocabRecord(name); if (PL.SHOTS) { PL.fs.mkdirSync(PL.SHOTS, { recursive: true }); await page.screenshot({ path: PL.path.join(PL.SHOTS, name + '.png') }) } }
  const done = () => page.waitForFunction(() => Object.values(window.__fake.shootJobs).every(j => j.state !== 'running'), null, { timeout: 25000 }).catch(() => {})
  const errors0 = PL.errors.length

  await page.setViewportSize({ width: 1600, height: 1000 })
  await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false; window.__storage['filmSuite.shoot.dockTab'] = 'shot'; if (window.__fake) { window.__fake.shootJobs = {}; window.__fake.shootSubmits = [] } })
  PL.shootLive = true
  const FAKE = () => {
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}, T = window.__tl
      if (T && url.startsWith('/projects/timeline/')) {
        T.calls.push({ url, body: JSON.parse(JSON.stringify(body)) })
        if (url === '/projects/timeline/read') return T.state ? { exists: true, revision: T.revision, updated_at: '2026-10-23T12:00:00Z', label: '', by: 'artist', state: T.state, sources: [] } : { exists: false, revision: 0, updated_at: null, label: '', by: 'artist', state: null, sources: [] }
        if (url === '/projects/timeline/apply') { if (!T.state) T.state = window.__tlEmpty; return window.__tlApply(T, body) }
        return { error: { code: 'invalid_op', message: 'not faked' } }
      }
      const V = window.__e12
      if (V && url === '/projects/state' && (!opts.method || opts.method === 'POST')) return { schema: 'studio.shoot-state/1', revision: V.stateRev || 1, state: V.state || {} }
      if (V && url === '/media/frame') { V.frames.push(body); const c = document.createElement('canvas'); c.width = 64; c.height = 36; const g = c.getContext('2d'); g.fillStyle = '#c63'; g.fillRect(0, 0, 64, 36); return { path: body.path, frame: body.frame, fps: body.fps, width: 64, media_time: body.frame / body.fps, data_url: c.toDataURL('image/jpeg') } }
      if (V && url === '/projects/image-producer/import') { V.imports.push({ ...body, data_b64: body.data_b64 ? body.data_b64.length : 0 }); const id = 'imgjob_' + String(V.imports.length).repeat(32).slice(0, 32); return { state: 'published', image_producer_job_id: id, width: 320, height: 180, imported: { file_name: body.file_name } } }
      return base(url, opts)
    }
  }
  await PL.install('full', { before: [INJECT, FAKE] })
  await PL.decideNoProject()
  await page.evaluate(([empty]) => { window.__tlEmpty = empty; window.__tl = { calls: [], writes: [], revision: 0, state: null, kept: {}, applied: [], resolve: {} }; window.__e12 = { frames: [], imports: [] } }, [EMPTY])
  await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 977 }) }, PROJECT); await page.waitForTimeout(900)
  await page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 }).catch(() => {})

  // 4) FLUX (directed): Model is the same one list, Mode the same row under it: Text | Picture | Keyframes | Continue.
  await choose(SH + '[data-testid="fsh-provider"]', 'flux3-managed'); await settle()
  const head = () => page.evaluate(s => {
    const q = sel => document.querySelector(s + sel)
    const model = q('[data-testid="fsh-model"]'), row = model ? model.nextElementSibling : null
    const seg = row ? row.querySelector('.fw-seg') : null
    return { select: (q('[data-testid="fsh-target"]') || {}).tagName || '', value: (q('[data-testid="fsh-target"]') || {}).value || '', name: Boolean(q('.fsh-model-name')),
      rowClass: row ? row.className : '', mode: seg ? [...seg.querySelectorAll('button')].map(b => [b.textContent, b.dataset.mode, b.getAttribute('aria-pressed'), Math.round(b.getBoundingClientRect().height), b.title]) : [] }
  }, SH)
  const f0 = await head()
  PL.step(f0.select === 'SELECT' && !f0.name && /fsh-cmode/.test(f0.rowClass) && JSON.stringify(f0.mode.map(m => m[0])) === '["Text","Picture","Keyframes","Continue"]' && f0.mode.every(m => m[3] >= 24 && m[4]),
    `VideoE12 FLUX: Model is the one list (no name-only head) and Mode is the row right under it, Text | Picture | Keyframes | Continue, >= 24 px, each with a tooltip ${JSON.stringify(f0)}`)
  await tap(SH + '[data-testid="fsh-mode"] [data-mode="image_to_video"]'); await settle()
  const f1 = await page.evaluate(s => ({ pressed: (document.querySelector(s + '[data-testid="fsh-mode"] button[aria-pressed="true"]') || { dataset: {} }).dataset.mode, field: (document.querySelector(s + '[data-testid="fsh-start"] .fw-sec-t') || {}).textContent || '' }), SH)
  await choose(SH + '[data-testid="fsh-provider"]', 'comfyui-local'); await settle()
  await choose(SH + '[data-testid="fsh-target"]', FR); await page.waitForTimeout(1800)
  const h0 = await head()
  PL.step(f1.pressed === 'image_to_video' && f1.field === 'Picture' && h0.select === 'SELECT' && /fsh-cmode/.test(h0.rowClass) && JSON.stringify(h0.mode.map(m => m[0])) === '["Text","Keyframes","References","Continue"]', // lane p5b-vid (charter Video decision 1): the one Mode switch from H3's declared modes
    `VideoE12: FLUX Picture keeps its own field (Picture); MiniMax H3 reads the same Model + Mode pattern (Text | Keyframes | References | Continue) ${JSON.stringify({ f1, h0: h0.mode.map(m => m[0]) })}`)
  await shot('video-e12-flux-mode-1600')

  // 3a) History: a settings change (Generate × 3) is a row by You with Undo; Undo puts × 1 back.
  await choose(SH + '[data-testid="fsh-count-n"]', '3'); await page.waitForTimeout(1500)
  await toTab('history')
  const hist = () => page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-history-row"]')].map(r => ({ who: r.dataset.who, kind: r.dataset.kind, text: ((r.querySelector('.fw-hrow-who .fw-hmark') ? 'Hermes ' : '') + r.innerText).replace(/\s+/g, ' ').trim() /* w33-design GEM-231: who is the shared row's mark */, undo: (r.querySelector('[data-testid="fsh-history-undo"]') || {}).textContent || '', h: Math.round(r.getBoundingClientRect().height) })), SH)
  const hs0 = await hist()
  PL.step(hs0.length >= 1 && hs0[0].who === 'you' && hs0[0].kind === 'settings' && /Generate × 1 → × 3/.test(hs0[0].text) && hs0[0].undo === 'Undo', `VideoE12 History: a settings change is a row by You with Undo ${JSON.stringify(hs0)}`)
  await tap(SH + '[data-testid="fsh-history-undo"]'); await page.waitForTimeout(1300)
  const count = await page.evaluate(s => (document.querySelector(s + '[data-testid="fsh-count-n"]') || {}).value, SH)
  const hs1 = await hist()
  const stored = await page.evaluate(sc => { const all = window.__storage['filmSuite.shoot.history'] || {}; return { scopes: Object.keys(all), n: (all[sc] || []).length, undone: (all[sc] || []).map(r => r.undone) } }, SCOPE)
  PL.step(count === '1' && hs1.length === hs0.length && hs1[0].undo === 'Undone' && stored.scopes.includes(SCOPE) && stored.n === hs1.filter(r => r.kind === 'settings').length && stored.undone[0] === true,
    `VideoE12 History: Undo puts × 1 back (no new row for the undo), the row reads Undone; the rows are kept per project in the plugin store ${JSON.stringify({ count, hs1, stored })}`)
  await toTab('shot')

  // Generate one take (Frames, no keyframe), wait for it and its player.
  await page.fill(SH + '[data-testid="fsh-prompt-input"]', '[Shot 3] The red boat slips out of the harbour at dawn.').catch(() => null)
  await page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, SH, { timeout: 6000 }).catch(() => {}) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
  await tap(SH + '[data-testid="fsh-generate"]')
  await page.waitForFunction(() => window.__fake.shootSubmits.length >= 1, null, { timeout: 8000 }).catch(() => {}); await done()
  await page.waitForFunction(s => { const v = document.querySelector(s + '[data-testid="fsh-video"]'); return v && v.readyState >= 1 }, SH, { timeout: 8000 }).catch(() => {})
  await page.waitForTimeout(600)

  // 5) The band between transport and tools, measured.
  const band = () => page.evaluate(s => {
    const q = sel => document.querySelector(s + sel)
    const bar = q('[data-testid="fsh-bar"]'), tools = q('[data-testid="fsh-tools"]'), box = q('[data-testid="fsh-box"]'), stage = q('[data-testid="fsh-stage"]'), strip = q('[data-testid="fsh-strip"]')
    if (!bar || !tools || !box) return null
    const b = bar.getBoundingClientRect(), t = tools.getBoundingClientRect(), x = box.getBoundingClientRect(), st = stage.getBoundingClientRect(), sp = strip.getBoundingClientRect()
    return { gap: Math.round(t.top - b.bottom), viewer: [Math.round(x.width), Math.round(x.height)], barUnder: b.top >= x.bottom - 1, stripInside: sp.bottom <= st.bottom + 1, ratio: Math.round(x.width / x.height * 100) / 100 }
  }, SH)
  const b0 = await band()
  PL.step(b0 && b0.gap >= 0 && b0.gap <= 16 && b0.barUnder && b0.stripInside && b0.viewer[0] >= 900, `VideoE12 1600x1000: the tools follow the transport (gap <= 16 px, was ~150), the viewer keeps its width and the strip stays inside the stage ${JSON.stringify(b0)}`)
  await shot('video-e12-band-dark-1600')

  // 1) Frame at playhead -> Keyframe: frame 60 (2.5 s at 24 fps) becomes the keyframe at frame 60.
  const takeId = await page.evaluate(s => (document.querySelector(s + '[data-testid="fsh-showing"]') || { dataset: {} }).dataset.jobId, SH)
  await page.evaluate(s => { const v = document.querySelector(s + '[data-testid="fsh-video"]'); if (v) v.currentTime = 2.5 }, SH); await page.waitForTimeout(500)
  const kfBtn = await page.evaluate(s => { const b = document.querySelector(s + '[data-testid="fsh-frame-kf"]'); if (!b) return null; const r = b.getBoundingClientRect(); return { label: b.getAttribute('aria-label'), title: b.title, h: Math.round(r.height), disabled: b.disabled || b.getAttribute('aria-disabled') === 'true' /* Design change w36-disabled 1 Video (not a weakened check): an off control is aria-disabled, focusable, and names why */, inTools: Boolean(b.closest('[data-testid="fsh-tools"]')) } }, SH)
  await tap(SH + '[data-testid="fsh-frame-kf"]')
  await page.waitForFunction(s => document.querySelectorAll(s + '[data-testid="fsh-lane-kf"]').length >= 1, SH, { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(400)
  const kf = await page.evaluate(([s]) => ({ lane: [...document.querySelectorAll(s + '[data-testid="fsh-lane-kf"]')].map(e => [e.dataset.frame, e.title]), frames: window.__e12.frames.map(f => [f.frame, f.fps, f.path]), imports: window.__e12.imports.map(i => [i.file_name, i.owner_scope]), staged: (window.__fake.frameCalls || []).map(c => c.image_producer_job_id), note: (document.querySelector(s + '[data-testid="fsh-done-note"]') || {}).textContent || '' }), [SH])
  PL.step(kfBtn && kfBtn.label === 'Frame at playhead → Keyframe' && /\(K\)/.test(kfBtn.title) && kfBtn.h >= 24 && !kfBtn.disabled && kfBtn.inTools, `VideoE12: the viewer tools hold "Frame at playhead → Keyframe" (icon, tooltip with K) ${JSON.stringify(kfBtn)}`)
  PL.step(kf.lane.length === 1 && kf.lane[0][0] === '60' && /frame 60$/.test(kf.lane[0][1]) && kf.imports.length === 1 && kf.imports[0][1] === SCOPE && /frame 60\./.test(kf.imports[0][0]) && kf.staged.length === 1 && kf.staged[0] === 'imgjob_' + '1'.repeat(32) && (kf.frames.length === 0 || (kf.frames[0][0] === 60 && kf.frames[0][1] === 24)) && /frame 60 is the keyframe at frame 60/.test(kf.note),
    `VideoE12: frame 60 of the take becomes the keyframe at frame 60 through the agent's chain (frame -> continuo_image_import -> continuo_use_in_shoot) ${JSON.stringify(kf)}`)

  // 2) Add to cut: the Take tab's one primary; one append of this take, the page stays on Video.
  await toTab('take')
  const foot = () => page.evaluate(s => { const f = document.querySelector(s + '[data-testid="fsh-foot"]'); return { primaries: [...f.querySelectorAll('.fw-btn-primary')].map(b => b.dataset.testid), cut: (() => { const b = f.querySelector('[data-testid="fsh-add-cut"]'); if (!b) return null; const r = b.getBoundingClientRect(); return { text: b.textContent, h: Math.round(r.height), w: Math.round(r.width), disabled: (b.disabled || b.getAttribute('aria-disabled') === 'true'), title: b.title } })(), genPrimary: f.querySelector('[data-testid="fsh-generate"]').classList.contains('fw-btn-primary') } }, SH) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
  const c0 = await foot()
  PL.step(c0.cut && c0.cut.text === 'Add to cut' && !c0.cut.disabled && c0.cut.h >= 24 && JSON.stringify(c0.primaries) === '["fsh-add-cut"]' && !c0.genPrimary, `VideoE12 Take: Add to cut is the one primary (Generate steps back) ${JSON.stringify(c0)}`)
  await shot('video-e12-take-dark-1600')
  // The route's resolver fills the take's media facts (routes/projects/timeline_1.py _timeline_enrich); the fake reads them here.
  await page.evaluate(id => { window.__tl.resolve[id] = { media_info: { frames: 120, width: 320, height: 180, has_audio: false }, source_rate: { num: 24, den: 1 } } }, takeId)
  await tap(SH + '[data-testid="fsh-add-cut"]')
  await page.waitForFunction(() => window.__tl.applied.length >= 1, null, { timeout: 6000 }).catch(() => {}); await page.waitForTimeout(500)
  const cut = await page.evaluate(([s]) => ({ applied: window.__tl.applied.map(a => a.ops), bodies: window.__tl.calls.filter(c => c.url === '/projects/timeline/apply').map(c => ({ by: c.body.by, rev: c.body.expected_revision, ref: c.body.project_ref && c.body.project_ref.project_id })),
    v1: window.__tl.state ? window.__tl.state.timelines[0].tracks[0].items.map(i => i.source.ref) : [], module: document.querySelector('[data-testid="film-suite-page"]').dataset.module, note: (document.querySelector(s + '[data-testid="fsh-done-note"]') || {}).textContent || '', issue: (document.querySelector(s + '[data-testid="fsh-issue"]') || {}).textContent || '' }), [SH])
  PL.step(cut.applied.length === 1 && JSON.stringify(cut.applied[0]) === JSON.stringify([{ op: 'append', clip: { source: { kind: 'take', ref: takeId }, label: 'Take 1' } }]) && cut.bodies[0].by === 'artist' && cut.bodies[0].rev === 0 && cut.bodies[0].ref === PROJECT.project_id && JSON.stringify(cut.v1) === JSON.stringify([takeId]) && cut.module === 'shoot' && /Take 1 is in the cut/.test(cut.note),
    `VideoE12 Take: Add to cut appends this take to V1 in ONE /projects/timeline/apply (continuo_timeline_apply's body), the page stays on Video and says so ${JSON.stringify(cut)}`)

  // 3b) Who sent a take is the ledger's word (/jobs/list `by`, lane w5-backend item 1): Hermes' take reads
  // Hermes; a take the artist sent from another window (in the ledger, by artist, never sent by THIS page)
  // reads You - the old guess ("a take this page did not send = Hermes") called it Hermes.
  // Changed by w24-rest (VID-030): the page now adopts a take the ledger lists and reads it through /poll; the fake answers
  // these two finished takes as the backend does (ready, saved file), not 'running' for an id it never registered.
  await page.evaluate(() => { const base = window.fakeRest; window.fakeRest = async (url, opts = {}) => { const id = String((opts.body || {}).id || ''); if (url === '/poll' && /^studio:(e{32}|f{32})$/.test(id)) return { details: { status: 'ready', saved_path: 'C:/clips/' + id.slice(7, 15) + '.mp4', saved_bytes: 50664, completed_at: Date.now() / 1000 } }; return base(url, opts) } })
  await page.evaluate(() => { const now = Date.now() / 1000; window.__fake.extraJobs.push({ module: 'shoot', job_id: 'studio:' + 'e'.repeat(32), state: 'done', raw_state: 'ready', label: 'Gulls lift off the quay', target_id: 'minimax-h3-frames-v1', created_at: now, started_at: now, finished_at: now, error: null, by: 'hermes' },
    { module: 'shoot', job_id: 'studio:' + 'f'.repeat(32), state: 'done', raw_state: 'ready', label: 'Nets dry on the wall', target_id: 'minimax-h3-frames-v1', created_at: now, started_at: now, finished_at: now, error: null, by: 'artist' }) })
  await page.waitForTimeout(5200)
  await toTab('history')
  const hs2 = await hist()
  PL.step(hs2.some(r => r.who === 'hermes' && /^Hermes Generate · Gulls lift off the quay/.test(r.text)) && hs2.some(r => r.who === 'you' && /Generate · Take 1/.test(r.text)) && !hs2.some(r => r.who === 'hermes' && /Take 1|Shot 3/.test(r.text)) && hs2.every(r => r.h >= 24),
    `VideoE12 History: Hermes' take from the job ledger reads Hermes, yours read You (rows >= 24 px) ${JSON.stringify(hs2)}`)
  PL.step(!hs2.some(r => r.who === 'hermes' && /Nets dry on the wall/.test(r.text)),
    `VideoE12 History: a ledger take by the artist that this page did not send is not called Hermes (the ledger's by, not a guess) ${JSON.stringify(hs2)}`)
  await shot('video-e12-history-dark-1600')
  // 3c) shoot.changed (lane w5-backend item 2): Hermes writes the shot's settings (continuo_project_state_write);
  // the route announces shoot.changed {project_id, by}; History lists it as a row by Hermes naming what changed.
  // The artist's own save (by artist) adds no row.
  const before3 = (await hist()).length
  await page.evaluate(pid => { window.__e12.state = { ...(window.__e12.state || {}), h3Seed: '41', h3Duration: '8' }; window.__e12.stateRev = 3; window.__emit('shoot.changed', { v: 1, at: Date.now(), project_id: pid, by: 'artist' }) }, PROJECT.project_id)
  await page.waitForTimeout(700)
  const own3 = (await hist()).length
  await page.evaluate(pid => { window.__e12.state = { ...(window.__e12.state || {}), h3Seed: '7', h3Duration: '10' }; window.__e12.stateRev = 4; window.__emit('shoot.changed', { v: 1, at: Date.now(), project_id: pid, by: 'hermes' }) }, PROJECT.project_id)
  await page.waitForTimeout(900)
  const hs3 = await hist()
  PL.step(own3 === before3 && hs3.length === before3 + 1 && hs3[0].who === 'hermes' && hs3[0].kind === 'settings' && /^Hermes Settings · Seed, Duration/.test(hs3[0].text) && hs3[0].h >= 24,
    `VideoE12 History: shoot.changed by Hermes is a settings row by Hermes naming what changed; the artist's own save adds none ${JSON.stringify({ before3, own3, top: hs3[0] })}`)
  await shot('video-e12-history-hermes-settings-1600')
  await toTab('shot')

  // 5b) Measured at four sizes, dark and light: band, controls, nothing outside.
  const LIGHT = ':root{--ui-base:#17171a;--ui-text-primary:#17171af0;--ui-text-secondary:#17171abd;--ui-text-tertiary:#17171a8a;--ui-stroke-primary:#b9bcc4;--ui-stroke-secondary:#cfd2d8;--ui-stroke-tertiary:#e1e3e8;--ui-bg-secondary:#eef0f4;--ui-bg-tertiary:#f3f4f7;--ui-bg-chrome:#f3f3f3;--ui-bg-sidebar:#fbfbfc;--ui-control-hover-background:#0053fd14;--ui-red:#cf2d56;--dt-primary-solid:#0053fd;--dt-ring:#0053fd}html,body,#root{background:#f3f3f3!important;color:#17171abd!important}'
  const theme = async light => { await page.evaluate(([on, css]) => { let s = document.getElementById('e12-light'); if (on && !s) { s = document.createElement('style'); s.id = 'e12-light'; s.textContent = css; document.head.appendChild(s) } if (!on && s) s.remove() }, [light, LIGHT]); await page.waitForTimeout(200) }
  for (const [w, h] of [[1600, 1000], [1280, 800], [1024, 768], [496, 790]]) {
    await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(600)
    for (const light of [false, true]) {
      await theme(light)
      const m = await band()
      const ctl = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-tools"] button,' + s + '[data-testid="fsh-bar"] button')].filter(e => e.getClientRects().length).map(e => Math.round(e.getBoundingClientRect().height)).filter(x => x < 24), SH)
      console.log(`VideoE12 measure ${w}x${h} ${light ? 'light' : 'dark'}: ${JSON.stringify({ ...m, small: ctl })}`)
      await shot(`video-e12-${light ? 'light' : 'dark'}-${w}`)
      PL.step(m && m.gap >= 0 && m.gap <= 16 && m.barUnder && m.stripInside && Math.abs(m.ratio - 1.78) < 0.03 && ctl.length === 0 && m.viewer[0] >= (w === 496 ? 200 : 360),
        `VideoE12 ${w}x${h} ${light ? 'light' : 'dark'}: transport -> tools gap ${m && m.gap} px (<= 16), viewer ${m && m.viewer.join('x')} keeps 16:9, strip inside the stage, tools >= 24 px ${JSON.stringify(m)}`)
    }
    await theme(false)
  }
  await page.setViewportSize({ width: 1600, height: 1000 }); await page.waitForTimeout(300)
  PL.step(PL.errors.length === errors0, `VideoE12: no page errors ${JSON.stringify(PL.errors.slice(errors0, errors0 + 3))}`)
})
