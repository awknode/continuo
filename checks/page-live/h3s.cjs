'use strict'
// Film Suite page-live section H3S (lane fs-h3aud, run alone with --only H3S): H3 sound in Shoot,
// as measured in fs-h3audio (MEASURE.md §5). On MiniMax H3 References: "Voice & sound" with up to
// 3 voice/music files (role Voice of S1..S9 / Music & background, optional start/end, a file from
// the Music tab's IN-OUT selection), the running total "9.4 of 15 s" from the backend's sound check
// and Generate blocked above 15 s with the reason; per reference clip "Use this clip's sound" (off
// by default); one Sound track from frame 0, cut to the shot length. On MiniMax H3 Frames only the
// Sound track. The exact /submit args per role (and none without sound: the earlier bodies stay),
// the agent's check route gets the same request the page sent, and measured looks at 1600x1000 and
// 496x790, dark and light. /submit and /generation/sound/check are fakes (the latter mirrors the
// backend's rule: each file 2-15 s, together <= 15 s, needs a picture or clip); nothing is rendered.
module.exports = PL => async () => {
  const SH = '[data-slot="shoot"] '
  const FR = 'minimax-h3-frames-v1', RF = 'minimax-h3-references-v1'
  const tap = sel => PL.page.click(sel, { timeout: 3000 }).catch(() => null)
  const choose = (sel, v) => require('./video-pick.cjs')(() => PL.page, '[data-slot="shoot"] ').choose(sel, v) // lane w10-video: Model + Mode
  const fillIn = (sel, v) => PL.page.fill(sel, v, { timeout: 3000 }).catch(() => null)
  const shot = async name => { await PL.vocabRecord(name); if (PL.SHOTS) { PL.fs.mkdirSync(PL.SHOTS, { recursive: true }); await PL.page.screenshot({ path: PL.path.join(PL.SHOTS, name + '.png') }) } }
  const target = async id => { await choose(SH + '[data-testid="fsh-target"]', id); await PL.page.waitForTimeout(400) }
  const why = () => PL.page.evaluate(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); const w = document.querySelector(s + '[data-testid="fsh-generate-why"]'); return { disabled: Boolean(g && (g.disabled || g.getAttribute('aria-disabled') === 'true')), why: w ? w.textContent : '' } }, SH) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
  const subs = () => PL.page.evaluate(() => window.__fake.shootSubmits.length)
  const lastSub = () => PL.page.evaluate(() => { const a = window.__fake.shootSubmits; return a[a.length - 1] || null })
  const settle = () => PL.page.waitForTimeout(700)
  const done = () => PL.page.waitForFunction(() => Object.values(window.__fake.shootJobs).every(j => j.state !== 'running'), null, { timeout: 25000 }).catch(() => {})
  const generate = async () => { await done(); const n = await subs(); await PL.page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, SH, { timeout: 5000 }).catch(() => {}); await tap(SH + '[data-testid="fsh-generate"]'); await PL.page.waitForFunction(k => window.__fake.shootSubmits.length > k, n, { timeout: 8000 }).catch(() => {}); return lastSub() } /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
  const pick = list => PL.page.evaluate(l => { window.__pickList = l }, list)
  const sound = () => PL.page.evaluate(s => {
    const root = document.querySelector(s + '[data-testid="fsh-sound"]')
    if (!root) return null
    const q = (sel, e = root) => e.querySelector(sel), qa = (sel, e = root) => [...e.querySelectorAll(sel)]
    return {
      title: (q('.fw-sec-t') || {}).textContent || '',
      total: (q('[data-testid="fsh-sound-total"]') || {}).textContent || '',
      items: qa('[data-testid="fsh-sound-item"]').map(e => ({ path: e.dataset.path, role: q('[data-testid="fsh-sound-role"]', e).value, len: (q('[data-testid="fsh-sound-len"]', e) || {}).textContent || '', start: q('[data-testid="fsh-sound-start"]', e).value, end: q('[data-testid="fsh-sound-end"]', e).value })),
      clips: qa('[data-testid="fsh-sound-clip"]').map(e => { const sw = q('input[role="switch"]', e), nm = q('.fss-name', e); return { path: e.dataset.path, on: Boolean(sw && sw.checked), text: e.textContent, name: nm ? nm.textContent : '', inRow: Boolean(sw && nm && sw.closest('.fss-row') === nm.closest('.fss-row')), label: sw ? sw.getAttribute('aria-label') : '' } }),
      track: q('[data-testid="fsh-sound-track"]') ? { at: (q('[data-testid="fsh-sound-track-at"]') || {}).textContent || '', replaces: (q('[data-testid="fsh-sound-track-replaces"]') || {}).textContent || '', item: (q('[data-testid="fsh-sound-track-item"]') || {}).dataset ? (q('[data-testid="fsh-sound-track-item"]') || { dataset: {} }).dataset.path || null : null } : null,
      refs: Boolean(q('[data-testid="fsh-sound-refs"]')),
      addOff: Boolean((q('[data-testid="fsh-sound-add"]') || {}).disabled),
      problem: (q('[data-testid="fsh-sound-problem"]') || {}).textContent || '',
      over: (q('[data-testid="fsh-sound-over"]') || {}).textContent || '',
      ends: qa('[data-testid="fsh-sound-end"]').map(e => e.placeholder),
      dup: qa('[data-testid="fsh-sound-item"]').map(e => (q('[data-testid="fsh-sound-dup"]', e) || {}).textContent || '')
    }
  }, SH)
  const errors0 = PL.errors.length

  await PL.page.setViewportSize({ width: 1600, height: 1000 })
  await PL.page.evaluate(() => {
    if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false }
    if (window.__fake) { window.__fake.shootJobs = {}; window.__fake.shootSubmits = [] }
  })
  PL.shootLive = true
  await PL.install('full')
  await PL.decideNoProject()
  await PL.page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
  const fakes = () => PL.page.evaluate(() => {
    window.__picks = []; window.__pickList = []
    window.hermesDesktop.selectPaths = async o => { window.__picks.push(o); return window.__pickList || [] }
    // The backend's sound check, with the lengths of these fixture files (seconds). Same rules as
    // h3_media.check_audio_lengths / audio_span and h3_conditioning.validate_args.
    window.__soundLen = { 'D:/snd/voice.wav': 9.4, 'D:/snd/bed.mp3': 10, 'D:/snd/drums.wav': 5, 'D:/snd/line.wav': 7, 'D:/snd/song.wav': 180, 'D:/snd/short.wav': 1.5 }
    window.__soundChecks = []
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      if (url !== '/generation/sound/check') { const r = await base(url, opts); if (url === '/submit' && r && r.details && window.__fake.shootJobs[r.details.id]) window.__fake.shootJobs[r.details.id].fail = false; return r }
      const b = JSON.parse(JSON.stringify(opts.body || {})); window.__soundChecks.push(b)
      const a = b.args || {}, d = Number(a.duration_seconds) || 5, f0 = Math.max(5, Math.round(d * 24)), frames = f0 + (((5 - f0) % 17) + 17) % 17, shotS = frames / 24
      const out = { limit_seconds: 15, min_seconds: 2, max_seconds: 15, items: [], total_seconds: 0, problem: null, shot_seconds: Math.round(shotS * 1000) / 1000 }
      const audios = a.reference_audios || []
      if (audios.length && !((a.reference_images || []).length || (a.reference_videos || []).length)) return { ...out, problem: 'Voice and music need a reference picture or clip' }
      let n = 0
      for (const k of a.reference_video_sound || []) out.items.push({ key: 'reference_videos/' + k, label: `<Audio ${++n}>`, role: 'clip_sound', has_sound: true })
      audios.forEach((x, i) => { const len = window.__soundLen[x.source] || 4, s = x.start || 0, e = Math.min(x.end ?? len, len), used = Math.round((e - s) * 1000) / 1000
        out.items.push({ key: 'reference_audios/' + i, label: `<Audio ${++n}>`, seconds: len, used_seconds: used, start: s, role: x.role })
        if (used < 2 || used > 15) out.problem = out.problem || 'Each voice or music file must last 2 to 15 s'
        out.total_seconds = Math.round((out.total_seconds + used) * 1000) / 1000 })
      if (a.sound_track) { const x = a.sound_track, len = window.__soundLen[x.source] || 4, s = x.start || 0, e = Math.min(x.end ?? len, len, s + shotS); out.items.push({ key: 'sound_track/0', seconds: len, used_seconds: Math.round((e - s) * 1000) / 1000, start: s, role: 'sound_track' }) }
      if (out.total_seconds > 15) out.problem = out.problem || `Voice and music are ${(Math.round((out.total_seconds - 15) * 10) / 10).toFixed(1)} s too long`
      return out
    }
  })
  await fakes()
  await choose(SH + '[data-testid="fsh-provider"]', 'comfyui-local'); await PL.page.waitForTimeout(500)

  // a) Frames: only the Sound track (MEASURE §5.3: AddGuide works on both packages; no ref_audios there).
  await target(FR)
  const f0 = await sound()
  PL.step(f0 && f0.title === 'Voice & sound' && !f0.refs && f0.clips.length === 0 && f0.track && f0.track.at === 'From frame 0 · 5.2 s' && f0.track.replaces === '' && !f0.track.item, // lane w10-video item 7: label + value; the rule is the block's tooltip
    `H3S: Frames offers only the Sound track, "from the first frame · cut to the shot, 5.2 s" (124 frames at 24 fps) and says it replaces the shot's sound (measured in take d: silence after the file) ${JSON.stringify(f0)}`)
  await fillIn(SH + '[data-testid="fsh-prompt-input"]', '[Shot 1] She says, <d>[English] The tide is turning.</d>')
  const plain = await generate()
  PL.step(plain && plain.target_id === FR && !Object.keys(plain.args).some(k => /audio|sound/.test(k)), `H3S: a Frames take without sound sends no sound arg (the body stays as before) ${JSON.stringify(plain && Object.keys(plain.args))}`)
  await pick(['D:/snd/line.wav'])
  await tap(SH + '[data-testid="fsh-track-add"]'); await settle()
  const f1 = await sound()
  const ft = await generate()
  PL.step(f1.track.item === 'D:/snd/line.wav' && ft && JSON.stringify(ft.args.sound_track) === '{"source":"D:/snd/line.wav"}' && Object.keys(ft.args).at(-1) === 'sound_track',
    `H3S: the Sound track goes out as sound_track {source} after the other args ${JSON.stringify({ track: f1.track, args: ft && ft.args })}`)
  const len7 = await PL.page.evaluate(s => (document.querySelector(s + '[data-testid="fsh-sound-track-item"] [data-testid="fsh-sound-len"]') || {}).textContent, SH)
  PL.step(len7 === '5.2 s', `H3S: a 7 s sound track shows the 5.2 s that play (cut to the shot) ${len7}`)
  const tx = await PL.page.evaluate(s => { const b = document.querySelector(s + '[data-testid="fsh-sound-track-remove"]'); const r = b && b.getBoundingClientRect(); return b ? { text: b.textContent, w: Math.round(r.width), h: Math.round(r.height) } : null }, SH)
  PL.step(tx && tx.text === '✕' && tx.w >= 16 && tx.h >= 16, `H3S: the sound-track card has a visible remove ✕ ${JSON.stringify(tx)}`)
  const tEnds = await sound()
  PL.step(JSON.stringify(tEnds.ends) === '["7.0"]', `H3S: an empty End shows the file's real end in seconds (7.0), not "end" ${JSON.stringify(tEnds.ends)}`)
  await tap(SH + '[data-testid="fsh-sound-track-remove"]'); await settle()

  // b) References: the three parts; voice + music with the running total, the clip's own sound off by default.
  await target(RF)
  await fillIn(SH + '[data-testid="fsh-prompt-input"]', 'subject_definitions:\n<Subject 1> is the woman from <Picture 1>.\n\ndetailed_description:\n[Shot 1] (S1) says, <d>[English] I kept the record.</d>')
  const r0 = await sound()
  PL.step(r0 && r0.refs && r0.total === '0 of 3 files' && r0.clips.length === 0 && r0.track && r0.track.at.startsWith('From frame 0') /* lane w10-video item 7 */, `H3S: References offers Voice & music (0 of 3 files), no clip switch without a clip, and the Sound track ${JSON.stringify(r0)}`)
  await pick(['D:/snd/voice.wav'])
  await tap(SH + '[data-testid="fsh-sound-add"]'); await settle()
  const w0 = await why()
  PL.step(w0.disabled && w0.why === 'Voice and music need a reference picture or clip', `H3S: a voice without a reference picture or clip blocks Generate with the reason (AUD-15) ${JSON.stringify(w0)}`)
  await pick(['D:/h3/face.png'])
  await tap(SH + '[data-testid="fsh-slot"][data-slot-id="reference_images"] [data-testid="fsh-slot-add"]'); await settle()
  const r1 = await sound(), w1 = await why()
  PL.step(r1.items.length === 1 && r1.items[0].role === 'voice:1' && r1.items[0].len === '9.4 s' && r1.total === '9.4 of 15 s' && !w1.why, `H3S: one voice (Voice of S1) shows 9.4 s and the total "9.4 of 15 s"; Generate is free ${JSON.stringify({ r1, w1 })}`)
  PL.step(JSON.stringify(r1.ends) === '["9.4"]' && !r1.over, `H3S: the voice's empty End shows its real end 9.4; nothing is too long ${JSON.stringify({ ends: r1.ends, over: r1.over })}`)
  await pick(['D:/snd/bed.mp3'])
  await tap(SH + '[data-testid="fsh-sound-add"]'); await settle()
  const r2 = await sound(), w2 = await why()
  PL.step(r2.total === '19.4 of 15 s' && r2.over === '4.4 s too long' && w2.disabled && w2.why === 'Voice and music are 4.4 s too long' && r2.problem === w2.why,
    `H3S: a second 10 s file makes 19.4 of 15 s, "4.4 s too long": Generate is blocked and its reason names by how much ${JSON.stringify({ total: r2.total, over: r2.over, w2, problem: r2.problem })}`)
  const overColor = await PL.page.evaluate(s => { const t = document.querySelector(s + '[data-testid="fsh-sound-total"]'); const p = document.createElement('span'); p.style.color = 'var(--fw-err)'; t.parentNode.appendChild(p); const err = getComputedStyle(p).color; p.remove(); return { total: getComputedStyle(t).color, err } }, SH)
  PL.step(overColor.total === overColor.err, `H3S: the total above 15 s is in the error tone (token --fw-err) ${JSON.stringify(overColor)}`)
  // Role: Music & background; cut 2.0-7.6 -> 5.6 s, total 15.0.
  await PL.page.locator(SH + '[data-testid="fsh-sound-item"]').nth(1).locator('[data-testid="fsh-sound-role"]').selectOption('music_bed').catch(() => null)
  await PL.page.locator(SH + '[data-testid="fsh-sound-item"]').nth(1).locator('[data-testid="fsh-sound-start"]').fill('2').catch(() => null)
  await PL.page.locator(SH + '[data-testid="fsh-sound-item"]').nth(1).locator('[data-testid="fsh-sound-end"]').fill('7.6').catch(() => null)
  await settle()
  const r3 = await sound(), w3 = await why()
  PL.step(r3.items[1].role === 'music_bed' && r3.items[1].len === '5.6 s' && r3.total === '15.0 of 15 s' && !w3.why && !r3.over, `H3S: music cut to 2.0-7.6 s counts 5.6 s: "15.0 of 15 s", Generate is free again ${JSON.stringify({ items: r3.items, total: r3.total, w3 })}`)
  // The role's tooltip carries the measured one-liner.
  const tips = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-sound-role"]')].map(e => e.title), SH)
  PL.step(/voice is taken, not the words/.test(tips[0]) && /plays from the first frame under the dialogue/.test(tips[1]), `H3S: each role says in one line what it does (voice: not the words; music: from the first frame) ${JSON.stringify(tips)}`)
  // Double-click resets a start field.
  await PL.page.locator(SH + '[data-testid="fsh-sound-item"]').nth(1).locator('[data-testid="fsh-sound-start"]').dblclick().catch(() => null); await settle()
  const reset = await sound()
  PL.step(reset.items[1].start === '' && reset.total === '17.0 of 15 s', `H3S: double-clicking Start resets it (from 0: 7.6 s, total 9.4 + 7.6 = 17.0) ${JSON.stringify(reset.items[1])}`)
  await PL.page.locator(SH + '[data-testid="fsh-sound-item"]').nth(1).locator('[data-testid="fsh-sound-start"]').fill('2').catch(() => null); await settle()

  // c) A reference clip: "Use this clip's sound" is off; on, it is numbered before the standalone audio.
  await pick(['D:/h3/walk.mp4'])
  await tap(SH + '[data-testid="fsh-slot"][data-slot-id="reference_videos"] [data-testid="fsh-slot-add"]'); await settle()
  const c0 = await sound()
  PL.step(c0.clips.length === 1 && c0.clips[0].on === false && c0.clips[0].name === 'walk.mp4' && c0.clips[0].inRow && /Use this clip's sound/.test(c0.clips[0].text) && c0.clips[0].label === "Use this clip's sound: walk.mp4", `H3S: a reference clip brings its own row (name walk.mp4) with "Use this clip's sound" inside it, off by default ${JSON.stringify(c0.clips)}`)
  const order = await PL.page.evaluate(s => { const g = id => document.querySelector(s + `[data-testid="${id}"]`); const c = g('fsh-sound-clips'), r = g('fsh-sound-refs'), t = g('fsh-sound-track'); const after = (a, b) => Boolean(a && b && (b.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING)); return { afterRefs: after(c, r), afterTrack: after(c, t), head: c ? (c.querySelector('.fss-t') || {}).textContent : '' } }, SH)
  PL.step(order.afterRefs && order.afterTrack && order.head === 'Clip sound', `H3S: the clip rows are their own block "Clip sound" after both lists, not between them ${JSON.stringify(order)}`)
  const offSub = await generate()
  PL.step(offSub && !('reference_video_sound' in offSub.args), `H3S: with the switch off no clip sound is sent ${JSON.stringify(offSub && Object.keys(offSub.args))}`)
  await tap(SH + '[data-testid="fsh-sound-clip-switch"]'); await settle()
  const all = await generate()
  const EXP = { reference_audios: [{ source: 'D:/snd/voice.wav', role: 'voice_of', subject: 1 }, { source: 'D:/snd/bed.mp3', role: 'music_bed', start: 2, end: 7.6 }], reference_video_sound: [0] }
  const soundKeys = all ? Object.keys(all.args).filter(k => /^reference_|sound/.test(k)) : []
  PL.step(all && JSON.stringify(soundKeys) === '["reference_images","reference_videos","reference_audios","reference_video_sound"]' && JSON.stringify(all.args.reference_audios) === JSON.stringify(EXP.reference_audios) && JSON.stringify(all.args.reference_video_sound) === '[0]',
    `H3S: References /submit carries reference_audios [{source, role, subject|start/end}] and reference_video_sound [0] in catalog order ${JSON.stringify(all && all.args)}`)
  const check = await PL.page.evaluate(() => window.__soundChecks.at(-1))
  PL.step(check && check.target_id === RF && JSON.stringify(check.args.reference_audios) === JSON.stringify(all.args.reference_audios) && JSON.stringify(check.args.reference_video_sound) === '[0]' && check.args.duration_seconds === 5,
    `H3S: the sound check (the agent's continuo_h3_sound_check route) got the same sound args the take sent ${JSON.stringify(check)}`)
  const r4 = await sound()
  PL.step(r4.clips[0].on === true, `H3S: the clip switch is on after a click ${JSON.stringify(r4.clips)}`)

  // e) The Music tab's song and its IN-OUT become a voice/music file or the sound track with start/end.
  await PL.page.evaluate(() => { const st = window.__storage; st.console = { ...(st.console || {}), musicTrack: 'D:/snd/song.wav', musicSelection: { start: 12.25, end: 17.5 } } })
  await PL.install('full'); await PL.decideNoProject(); await PL.page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 }); await fakes(); await PL.page.waitForTimeout(500)
  await choose(SH + '[data-testid="fsh-provider"]', 'comfyui-local'); await PL.page.waitForTimeout(300); await target(RF)
  const hasMusic = await PL.page.evaluate(s => Boolean(document.querySelector(s + '[data-testid="fsh-track-from-music"]')), SH)
  if (hasMusic) { await tap(SH + '[data-testid="fsh-track-from-music"]'); await settle() }
  const mt = await PL.page.evaluate(s => { const e = document.querySelector(s + '[data-testid="fsh-sound-track-item"]'); return e ? { path: e.dataset.path, start: e.querySelector('[data-testid="fsh-sound-start"]').value, end: e.querySelector('[data-testid="fsh-sound-end"]').value, len: e.querySelector('[data-testid="fsh-sound-len"]').textContent } : null }, SH)
  PL.step(hasMusic && mt && mt.path === 'D:/snd/song.wav' && mt.start === '12.25' && mt.end === '17.5' && mt.len === '5.2 s', `H3S: "From Music" takes the Music song with its IN-OUT (12.25-17.5 s) as the sound track, cut to 5.2 s ${JSON.stringify({ hasMusic, mt })}`)
  const ms = await generate()
  PL.step(ms && JSON.stringify(ms.args.sound_track) === '{"source":"D:/snd/song.wav","start":12.25,"end":17.5}', `H3S: the sound track goes out with the IN-OUT as start/end ${JSON.stringify(ms && ms.args.sound_track)}`)
  await tap(SH + '[data-testid="fsh-sound-from-music"]'); await settle()
  const fm = await sound()
  const fmItem = fm.items.find(x => x.path === 'D:/snd/song.wav')
  PL.step(fmItem && fmItem.role === 'music_bed' && fmItem.start === '12.25' && fmItem.end === '17.5', `H3S: a file added through "From Music" is Music & background by default (with the IN-OUT) ${JSON.stringify(fm.items)}`)
  await PL.page.locator(SH + '[data-testid="fsh-sound-item"][data-path="D:/snd/song.wav"] [data-testid="fsh-sound-remove"]').click({ timeout: 3000 }).catch(() => null); await settle()

  // f) Measured looks: both sizes, dark and light; text >= floor, controls >= 24 px, nothing cut, no pill, no accent.
  const LIGHT = ':root{--ui-base:#17171a;--ui-text-primary:#17171af0;--ui-text-secondary:#17171abd;--ui-text-tertiary:#17171a8a;--ui-stroke-primary:#b9bcc4;--ui-stroke-secondary:#cfd2d8;--ui-stroke-tertiary:#e1e3e8;--ui-bg-secondary:#eef0f4;--ui-bg-tertiary:#f3f4f7;--ui-bg-chrome:#f3f3f3;--ui-bg-sidebar:#fbfbfc;--ui-control-hover-background:#0053fd14;--ui-red:#cf2d56;--dt-primary-solid:#0053fd;--dt-ring:#0053fd}html,body,#root{background:#f3f3f3!important;color:#17171abd!important}'
  const theme = async light => { await PL.page.evaluate(([on, css]) => { let s = document.getElementById('h3s-light'); if (on && !s) { s = document.createElement('style'); s.id = 'h3s-light'; s.textContent = css; document.head.appendChild(s) } if (!on && s) s.remove() }, [light, LIGHT]); await PL.page.waitForTimeout(150) }
  await pick(['D:/h3/face.png']); await tap(SH + '[data-testid="fsh-slot"][data-slot-id="reference_images"] [data-testid="fsh-slot-add"]'); await settle()
  await pick(['D:/snd/voice.wav', 'D:/snd/drums.wav']); await tap(SH + '[data-testid="fsh-sound-add"]'); await settle()
  const dup = await sound()
  PL.step(dup.items.filter(x => x.path === 'D:/snd/voice.wav').length === 1 && dup.items.at(-1).path === 'D:/snd/drums.wav' && dup.items.length === 3, `H3S: a file already placed is not added twice (voice.wav stays once, drums.wav joins the kept draft) ${JSON.stringify(dup.items.map(x => x.path))}`)
  PL.step(dup.items[2].role === 'voice:1' && dup.dup[2] === 'S1 already has a voice' && dup.dup[0] === '' && dup.dup[1] === '', `H3S: a second "Voice of S1" shows a quiet warning on the later file only ${JSON.stringify(dup.dup)}`)
  const dupTone = await PL.page.evaluate(s => { const e = document.querySelector(s + '[data-testid="fsh-sound-dup"]'); const p = document.createElement('span'); p.style.color = 'var(--fw-err)'; document.body.appendChild(p); const err = getComputedStyle(p).color; p.remove(); return e ? { color: getComputedStyle(e).color, err, role: e.getAttribute('role'), size: parseFloat(getComputedStyle(e).fontSize) } : null }, SH)
  PL.step(dupTone && dupTone.color !== dupTone.err && dupTone.role !== 'alert' && dupTone.size >= __typeFloor, `H3S: the duplicate-voice warning is quiet (not the error tone, no alert, readable size) ${JSON.stringify(dupTone)}`)
  await pick(['D:/h3/walk.mp4']); await tap(SH + '[data-testid="fsh-slot"][data-slot-id="reference_videos"] [data-testid="fsh-slot-add"]'); await settle()
  const look = () => PL.page.evaluate(s => {
    const root = document.querySelector(s + '[data-testid="fsh-sound"]'); if (!root) return null
    const vis = e => e.getClientRects().length > 0
    const texts = [...root.querySelectorAll('span,p,label,option')].filter(e => vis(e) && e.childNodes.length && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()))
    // A switch is measured by its row (the 30x18 knob sits in a 24 px label, as every Shoot switch).
    const ctl = [...root.querySelectorAll('button,select,input:not([type=checkbox]),label.fsh-switch')].filter(vis)
    const box = root.getBoundingClientRect()
    const cut = [...root.querySelectorAll('[data-testid]')].filter(vis).filter(e => { const r = e.getBoundingClientRect(); return r.right > box.right + 0.5 || r.left < box.left - 0.5 }).map(e => e.dataset.testid)
    const probe = document.createElement('span'); probe.style.color = 'var(--fw-accent)'; root.appendChild(probe); const accent = getComputedStyle(probe).color; probe.remove()
    const accented = [...root.querySelectorAll('button,select,input:not([type=checkbox])')].filter(vis).filter(e => [getComputedStyle(e).backgroundColor, getComputedStyle(e).color, getComputedStyle(e).borderTopColor].includes(accent)).map(e => e.dataset.testid)
    const pills = [...root.querySelectorAll('*')].filter(vis).filter(e => { const r = parseFloat(getComputedStyle(e).borderTopLeftRadius); const h = e.getBoundingClientRect().height; return r > 4 && e.type !== 'checkbox' && r >= h / 2 - 1 }).map(e => e.className || e.tagName)
    const ellipsized = [...root.querySelectorAll('.fss-name')].map(e => ({ full: e.scrollWidth <= e.clientWidth + 1, title: e.closest('[title]') ? e.closest('[title]').title : '' }))
    // Each file row: name, length and ✕ share the first line; the remove control never wraps away from its file.
    const rows = [...root.querySelectorAll('.fss-row')].filter(vis).filter(r => r.querySelector('.fss-x')).map(r => { const n = r.querySelector('.fss-name').getBoundingClientRect(), x = r.querySelector('.fss-x').getBoundingClientRect(), R = r.getBoundingClientRect(); return { sameLine: Math.abs((n.top + n.bottom) / 2 - (x.top + x.bottom) / 2) <= 3, xRight: Math.round(R.right - x.right) } })
    // appearance:textfield on a number input removes Chromium's spinner (it covered the value).
    const spin = [...root.querySelectorAll('.fss-sec')].filter(vis).map(e => getComputedStyle(e).appearance)
    return { rows, spin, w: Math.round(box.width), minText: Math.min(...texts.map(e => parseFloat(getComputedStyle(e).fontSize))), minCtl: Math.min(...ctl.map(e => e.getBoundingClientRect().height)), cut, accented, pills, ellipsized, hscroll: document.documentElement.scrollWidth > innerWidth + 1 }
  }, SH)
  for (const [w, h, size] of [[1600, 1000, '1600'], [496, 790, '496']]) {
    await PL.page.setViewportSize({ width: w, height: h }); await PL.page.waitForTimeout(400)
    for (const light of [false, true]) {
      await theme(light)
      if (size === '496') { await tap(SH + '[data-testid="fsh-sheet-btn-controls"]'); await PL.page.waitForTimeout(250) }
      await PL.page.evaluate(s => { const e = document.querySelector(s + '[data-testid="fsh-sound"]'); if (e) e.scrollIntoView({ block: 'start' }) }, SH); await PL.page.waitForTimeout(150)
      const lk = await look()
      console.log(`H3S measure ${w}x${h} ${light ? 'light' : 'dark'}: ${JSON.stringify(lk)}`)
      await shot(`h3s-references-${light ? 'light' : 'dark'}-${size}`)
      PL.step(lk && !lk.hscroll && lk.minText >= __typeFloor && lk.minCtl >= 24 && lk.cut.length === 0 && lk.accented.length === 0 && lk.pills.length === 0 && lk.ellipsized.every(x => x.title) && lk.rows.length >= 3 && lk.rows.every(r => r.sameLine && r.xRight <= 6) && lk.spin.length >= 2 && lk.spin.every(a => a === 'textfield'),
        `H3S ${w}x${h} ${light ? 'light' : 'dark'}: text >= ${__typeFloor} px, controls >= 24 px, nothing pushed out of the section, no accent and no pill in it, a shortened file name keeps its full path as tooltip, every file's ✕ on its name line at the row's end, no number spinner over a value ${JSON.stringify(lk)}`)
      if (size === '496') { await tap(SH + '[data-testid="fsh-sheet-btn-controls"]'); await PL.page.waitForTimeout(200) }
    }
    await theme(false)
  }
  await PL.page.setViewportSize({ width: 1600, height: 1000 }); await PL.page.waitForTimeout(300)
  PL.step(PL.errors.length === errors0, `H3S: no page errors ${JSON.stringify(PL.errors.slice(errors0, errors0 + 3))}`)
}
