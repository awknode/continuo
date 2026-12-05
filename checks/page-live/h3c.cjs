'use strict'
// Film Suite page-live, part of section H3 (lane fs-h3u3): the local H3 Frames and References
// targets in Shoot. Keyframe track (last frame from the take's real frame count: 123 at 5 s,
// 157 at 6 s; no per-row fit, the catalog's centre-crop line instead; frame 0 / last named as
// opening / closing frame), the exact /submit args per target, reference slots up to 9 pictures
// and 3 clips, the Motion guide with its line, and "This take barely moves" + New seed (seed + 1,
// every other arg unchanged) on the stage, the take card and the Jobs list for v1, v2, Frames
// and References takes. /submit, /poll and /jobs/list are the harness fakes, wrapped here only to
// let every take of this part finish and to mark chosen takes as barely moving (frozen: true,
// as the backend's poll receipt and jobs rows carry it). Nothing is rendered.
module.exports = PL => async () => {
  const SH = '[data-slot="shoot"] '
  const V1 = 'minimax-h3-t2v', V2 = 'minimax-h3-t2v-sampling-v2', FR = 'minimax-h3-frames-v1', RF = 'minimax-h3-references-v1'
  const tap = sel => PL.page.click(sel, { timeout: 3000 }).catch(() => null)
  const choose = (sel, v) => require('./video-pick.cjs')(() => PL.page, '[data-slot="shoot"] ').choose(sel, v) // lane w10-video: Model + Mode
  const fillIn = (sel, v) => PL.page.fill(sel, v, { timeout: 3000 }).catch(() => null)
  const hshot = async name => { await PL.vocabRecord(name); if (PL.SHOTS) { PL.fs.mkdirSync(PL.SHOTS, { recursive: true }); await PL.page.screenshot({ path: PL.path.join(PL.SHOTS, name + '.png') }) } }
  const target = async id => { await choose(SH + '[data-testid="fsh-target"]', id); await PL.page.waitForTimeout(400) }
  const why = () => PL.page.evaluate(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); const w = document.querySelector(s + '[data-testid="fsh-generate-why"]'); return { disabled: Boolean(g && (g.disabled || g.getAttribute('aria-disabled') === 'true')), why: w ? w.textContent : '' } }, SH) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
  const enabled = () => PL.page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, SH, { timeout: 5000 }).catch(() => {}) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
  const subs = () => PL.page.evaluate(() => window.__fake.shootSubmits.length)
  const lastSub = () => PL.page.evaluate(() => { const a = window.__fake.shootSubmits; return a[a.length - 1] || null })
  const generate = async () => { const n = await subs(); await enabled(); await tap(SH + '[data-testid="fsh-generate"]'); await PL.page.waitForFunction(k => window.__fake.shootSubmits.length > k, n, { timeout: 8000 }).catch(() => {}); return lastSub() }
  const done = () => PL.page.waitForFunction(s => { const b = document.querySelector(s + '[data-testid="fsh-box"]'); return Object.values(window.__fake.shootJobs).every(j => j.state !== 'running') && (!b || b.dataset.state === 'done') }, SH, { timeout: 25000 }).catch(() => {})
  // R-12 (lane fs-kf): the keyframes are pictures on the track (data-frame); only the selected one has a frame field.
  const kfInputs = () => PL.page.evaluate(s => { const f = document.querySelector(s + '[data-testid="fsh-work"] input[aria-label$="position in frames"]'); return [...document.querySelectorAll(s + '[data-testid="fsh-work"] [data-testid="fsh-kf-marker"]')].map(e => ({ v: e.dataset.frame, max: f ? f.getAttribute('max') : null })) }, SH)
  const setFrame = async (n, v) => { await PL.page.locator(SH + '[data-testid="fsh-work"] [data-testid="fsh-kf-marker"]').nth(n - 1).click({ timeout: 3000 }).catch(() => null); await fillIn(SH + `[data-testid="fsh-work"] input[aria-label="Keyframe ${n} position in frames"]`, v) }
  const workText = () => PL.page.evaluate(s => { const w = document.querySelector(s + '[data-testid="fsh-work"]'); return w && !w.hidden ? w.innerText : '' }, SH)
  const errors0 = PL.errors.length

  await PL.page.setViewportSize({ width: 1600, height: 1000 })
  await PL.page.evaluate(() => {
    if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false; window.__storage['filmSuite.shoot.sections'] = { generation: true } /* lane w10-video: sections start collapsed; this section works inside Generation */ }
    if (window.__fake) { window.__fake.shootJobs = {}; window.__fake.shootSubmits = [] }
  })
  PL.shootLive = true
  await PL.install('full')
  await PL.decideNoProject()
  await PL.page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
  await PL.page.evaluate(() => {
    window.__picks = []; window.__pickList = null
    window.hermesDesktop.selectPaths = async o => { window.__picks.push(o); return window.__pickList || [] }
    // Square stills (1:1) in a 16:9 take: a renderer with a per-row fit would ask how to fit them.
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); g.fillStyle = '#4a8'; g.fillRect(0, 0, 64, 64)
    const url = c.toDataURL('image/png'); window.hermesDesktop.readFileDataUrl = async () => url
    // Every take of this part finishes; a take whose id is in __barely comes back barely moving.
    window.__barely = new Set()
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const r = await base(url, opts)
      if (url === '/submit' && r && r.details && window.__fake.shootJobs[r.details.id]) window.__fake.shootJobs[r.details.id].fail = false
      if (url === '/poll' && r && r.details && r.details.saved_path && window.__barely.has(opts.body.id)) r.details = { ...r.details, motion_activity: 0.42, frozen: true }
      if (url === '/jobs/list' && r && Array.isArray(r.jobs)) r.jobs = r.jobs.map(j => (window.__barely.has(j.job_id) && j.state === 'done' ? { ...j, motion_activity: 0.42, frozen: true } : j))
      return r
    }
  })
  await choose(SH + '[data-testid="fsh-provider"]', 'comfyui-local'); await PL.page.waitForTimeout(500)

  // a) Frames: catalog defaults (0.5 MP, er_sde / beta / 12), the keyframe track in the stage.
  await target(FR)
  // Lane w10-video items 1-2: Model reads MiniMax H3, the pressed Mode reads Frames, its tooltip the catalog label.
  const t1 = await PL.page.evaluate(s => { const e = document.querySelector(s + '[data-testid="fsh-target"]'); const b = document.querySelector(s + '[data-testid="fsh-mode-switch"] button[aria-pressed="true"]'); return { text: e.options[e.selectedIndex].text, mode: b ? b.textContent : '', title: b ? b.title : '' } }, SH)
  // Lane p5b-vid (charter Video decision 1): the Frames target is the Mode Keyframes (keyframes_to_video).
  PL.step(t1.text === 'MiniMax H3' && t1.mode === 'Keyframes' && t1.title === 'Keyframes · MiniMax H3 · Frames', `H3C: Frames is chosen as Mode Keyframes, its tooltip the catalog label ${JSON.stringify(t1)}`)
  const v = await PL.page.evaluate(s => Object.fromEntries([...document.querySelectorAll(s + '[data-testid="fsh-settings"] [data-testid^="fsh-ctl-"]')].map(e => [e.dataset.testid.slice(8), e.value !== undefined ? e.value : e.textContent])), SH)
  PL.step(JSON.stringify(v) === JSON.stringify({ duration_seconds: '5', aspect_ratio: '16:9 (Widescreen)', megapixels: '0.5', steps: '12', sampler_name: 'er_sde', scheduler: 'beta', seed: '1' }), `H3C: Frames shows the catalog defaults (5 s, 16:9, 0.5 MP, 12 steps, er_sde, beta, seed 1) ${JSON.stringify(v)}`)
  // R-12: no explanatory line on the stage; the fit note is the track's title, the ends are named on the pictures (below).
  const note = await PL.page.evaluate(s => { const e = document.querySelector(s + '[data-testid="fsh-kf-note"]'); const t = document.querySelector(s + '[data-testid="fsh-kf-tl"]'); const f = document.querySelector(s + '[data-testid="fsh-kf-fps"]'); return { line: e ? e.textContent : null, title: t ? t.title : null, fps: f ? f.title : null } }, SH)
  PL.step(note.line === null && note.title === 'Stills and clips are cropped to the video frame from the centre.' && note.fps === 'Frames 0 to 123', `H3C: no note line; the track's title says how stills are fitted and the fps label its range (5 s = 124 frames) ${JSON.stringify(note)}`)
  const w0 = await why()
  PL.step(w0.disabled && w0.why === '', `H3C: Frames without a prompt cannot generate ${JSON.stringify(w0)}`)

  // b) Three stills through "Add images": spread over the whole take, 0 / 62 / 123.
  await PL.page.evaluate(() => { window.__picks = []; window.__pickList = ['D:/h3/open.png', 'D:/h3/mid.png', 'D:/h3/close.png'] })
  await PL.page.locator(SH + '[data-testid="fsh-work"] ' + require('../lib/video-ui.cjs').KF_ADD_IMAGES).first().click({ timeout: 3000 }).catch(() => null)
  await PL.page.waitForTimeout(700)
  const k1 = await kfInputs()
  const lastLeft = await PL.page.evaluate(s => { const m = [...document.querySelectorAll(s + '[data-testid="fsh-kf-marker"] .fsh-kf-pic')]; const l = document.querySelector(s + '[data-testid="fsh-kf-lane"]'); if (!l || m.length < 3) return null; const L = l.getBoundingClientRect(), r = m[2].getBoundingClientRect(); return Math.abs(r.right - L.right) <= 1 ? '100%' : [r.right, L.right] }, SH)
  PL.step(JSON.stringify(k1.map(x => x.v)) === '["0","62","123"]' && k1[0].max === '123' && lastLeft === '100%', `H3C: the track ends at frame 123 (align17k5(5 s x 24) - 1): three stills spread to 0 / 62 / 123, the last flush with the track's end (owner mockup: its right edge on the clip end) ${JSON.stringify({ k1, lastLeft })}`)
  const roles = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-kf-cap"]')].map(e => e.textContent), SH)
  PL.step(JSON.stringify(roles) === '["First · 0","Guide · 62","Last · 123"]', `H3C: each picture names its derived role and frame (First / Guide / Last) ${JSON.stringify(roles)}`)
  const fit = await PL.page.evaluate(s => { const w = document.querySelector(s + '[data-testid="fsh-work"]'); const words = [...w.querySelectorAll('button,[role="radio"]')].map(b => b.textContent.trim()); return { fit: words.filter(t => /^(As-is|Crop|Pad|Crop all|Pad all)$/.test(t)), shape: /in a 16:9 frame|Your stills are/.test(w.innerText) } }, SH)
  PL.step(fit.fit.length === 0 && !fit.shape, `H3C: square stills in a 16:9 take offer no per-row fit and no fit question (the catalog line says it) ${JSON.stringify(fit)}`)
  const markers = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-kf-marker"]')].map(e => e.getAttribute('aria-label')), SH)
  PL.step(markers[0] === 'Keyframe 1 · First · frame 0 (00:00:00:00)' && markers[2] === 'Keyframe 3 · Last · frame 123 (00:00:05:03)' && markers[1] === 'Keyframe 2 · Guide · frame 62 (00:00:02:14)', `H3C: the track handles name position and role ${JSON.stringify(markers)}`)
  await PL.page.waitForFunction(() => ((window.__storage.console || {}).approvedRoots || []).includes('D:/h3'), null, { timeout: 4000 }).catch(() => {})
  const roots = await PL.page.evaluate(() => (window.__storage.console || {}).approvedRoots || [])
  PL.step(roots.includes('D:/h3'), `H3C: the keyframe pictures' folder becomes one of your folders so Shoot can send them ${JSON.stringify(roots)}`)

  // c) Duration 6 s: the track ends at 157; a keyframe past the end blocks Generate with the range.
  await fillIn(SH + '[data-testid="fsh-ctl-duration_seconds"]', '6'); await PL.page.waitForTimeout(250)
  await fillIn(SH + '[data-testid="fsh-prompt-input"]', '[Shot 1] She turns from the window to the door.')
  await setFrame(3, '158'); await PL.page.waitForTimeout(250)
  const w158 = await why()
  await setFrame(3, '157'); await PL.page.waitForTimeout(250)
  const w157 = await why()
  PL.step(w158.why === 'Keyframe positions must be unique whole frames from 0 to 157' && !w157.why, `H3C: at 6 s the track ends at frame 157 (158 frames): 158 is refused, 157 is fine ${JSON.stringify({ w158, w157 })}`)
  await setFrame(3, '123')
  await fillIn(SH + '[data-testid="fsh-ctl-duration_seconds"]', '5'); await PL.page.waitForTimeout(250)
  await setFrame(3, '124'); await PL.page.waitForTimeout(250)
  const wBad = await why()
  PL.step(wBad.disabled && wBad.why === 'Keyframe positions must be unique whole frames from 0 to 123', `H3C: frame 124 (past the last frame) blocks Generate and says the range ${JSON.stringify(wBad)}`)
  await setFrame(3, '123'); await PL.page.waitForTimeout(250)

  // d) Measured screenshots of the Frames form, 1600x1000 and the 496x790 split pane.
  const look = () => PL.page.evaluate(s => {
    const vis = e => e && e.getClientRects().length > 0
    const px = e => parseFloat(getComputedStyle(e).fontSize)
    const pick = sel => [...document.querySelectorAll(s + sel)].filter(vis)
    const texts = pick('[data-testid="fsh-kf-cap"],[data-testid="fsh-kf-rl"],[data-testid="fsh-slot-note"],[data-testid="fsh-slot-count"],.fsh-slot-name,[data-testid="fsh-barely"],[data-testid="fsh-take-barely"]')
    const barely = pick('[data-testid="fsh-barely"]')[0], seedBtn = pick('[data-testid="fsh-new-seed"]')[0]
    const rect = e => { if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), inView: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight } }
    const ctl = pick('[data-testid="fsh-ctl-steps"],[data-testid="fsh-ctl-sampler_name"],[data-testid="fsh-ctl-scheduler"],[data-testid="fsh-ctl-megapixels"],[data-testid="fsh-new-seed"],[data-testid="fsh-slot-add"],[data-testid="fsh-work"] input[aria-label$="position in frames"]')
    const sel = document.querySelector(s + '[data-testid="fsh-target"]'), scs = sel && getComputedStyle(sel), c2d = document.createElement('canvas').getContext('2d')
    if (scs) c2d.font = `${scs.fontStyle} ${scs.fontWeight} ${scs.fontSize} ${scs.fontFamily}`
    const model = sel && vis(sel) ? { text: sel.options[sel.selectedIndex].text, need: Math.ceil(c2d.measureText(sel.options[sel.selectedIndex].text).width), room: Math.floor(sel.clientWidth - parseFloat(scs.paddingLeft) - 18) } : null
    const clipped = texts.filter(e => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).whiteSpace === 'nowrap').map(e => e.textContent.slice(0, 30))
    // Every button and line in the caption rows lies inside its row (nothing is clipped away).
    const actionsCut = [...document.querySelectorAll(s + '[data-testid="fsh-caption"] .fsh-actions')].flatMap(row => { const R = row.getBoundingClientRect(); return [...row.children].filter(c => { const b = c.getBoundingClientRect(); return b.right > R.right + 0.5 || b.left < R.left - 0.5 }).map(c => c.textContent.slice(0, 24)) })
    return { actionsCut, barely: rect(barely), seed: rect(seedBtn), texts: texts.map(e => [e.dataset.testid || e.className, px(e)]), minText: Math.min(...texts.map(px)), controls: ctl.map(e => [e.dataset.testid || e.getAttribute('aria-label'), Math.round(e.getBoundingClientRect().height)]), minCtl: Math.min(...ctl.map(e => e.getBoundingClientRect().height)), model, clipped, hscroll: document.documentElement.scrollWidth > innerWidth + 1 }
  }, SH)
  const lookOk = (lk, minCtl = 24) => lk && !lk.hscroll && lk.minText >= __typeFloor && lk.minCtl >= minCtl && lk.clipped.length === 0 && (!lk.model || lk.model.need <= lk.model.room)
  const sizes = [[1600, 1000, 'wide'], [496, 790, 'narrow']]
  const both = async (tag, scrollTo, minCtl) => {
    for (const [w, h, size] of sizes) {
      await PL.page.setViewportSize({ width: w, height: h }); await PL.page.waitForTimeout(400)
      const lks = []
      for (const sheet of size === 'narrow' ? ['', 'controls'] : ['']) {
        if (sheet) { await tap(SH + '[data-testid="fsh-sheet-btn-controls"]'); await PL.page.waitForTimeout(250) }
        await PL.page.evaluate(([s, t]) => { const e = document.querySelector(s + t); if (e) e.scrollIntoView({ block: 'start' }) }, [SH, scrollTo]); await PL.page.waitForTimeout(150)
        const lk = await look(); lks.push({ ...lk, sheet })
        console.log(`H3C measure ${tag} ${w}x${h}${sheet ? ' controls' : ''}: ${JSON.stringify(lk)}`)
        await hshot(`h3-${tag}-${size}${sheet ? '-controls' : ''}`)
        if (sheet) { await tap(SH + '[data-testid="fsh-sheet-btn-controls"]'); await PL.page.waitForTimeout(200) }
      }
      // The barely-moving card: the line and New seed sit in view on the stage (the Controls sheet covers it at 496).
      const stageLk = lks.find(lk => !lk.sheet)
      // Design change w35-ui GEM-222 (not a weakened check): the stage no longer says it or offers New seed; nothing is
      // pushed out of the take action row, and neither the line nor the button is on the stage.
      if (tag === 'barely') PL.step(!stageLk.barely && !stageLk.seed && stageLk.actionsCut.length === 0, `H3C barely ${w}x${h}: no "This take barely moves" and no New seed on the stage, and no take action is pushed out of its row ${JSON.stringify({ barely: stageLk.barely, seed: stageLk.seed, cut: stageLk.actionsCut })}`)
      PL.step(lks.every(lk => lookOk(lk, minCtl)), `H3C ${tag} ${w}x${h}: text >= ${__typeFloor} px, controls >= ${minCtl} px, nothing cut, the Model name fits, no horizontal scroll ${JSON.stringify(lks.map(lk => ({ minText: lk.minText, minCtl: lk.minCtl, model: lk.model, clipped: lk.clipped, hscroll: lk.hscroll })))}`)
    }
    await PL.page.setViewportSize({ width: 1600, height: 1000 }); await PL.page.waitForTimeout(300)
  }
  // R-12: the selected keyframe's frame field is a full-height control now (was 22 px).
  await both('frames', '[data-testid="fsh-settings"]', 24)

  // e) Frames take: the exact /submit args (catalog order, keyframes as [{source, frame}]).
  const b1 = await generate()
  const EXP1 = { prompt: '[Shot 1] She turns from the window to the door.', duration_seconds: 5, seed: 1, aspect_ratio: '16:9 (Widescreen)', megapixels: 0.5, steps: 12, sampler_name: 'er_sde', scheduler: 'beta', keyframes: [{ source: 'D:/h3/open.png', frame: 0 }, { source: 'D:/h3/mid.png', frame: 62 }, { source: 'D:/h3/close.png', frame: 123 }] }
  PL.step(b1 && b1.schema === 'studio.generation-request/1' && b1.provider_id === 'comfyui-local' && b1.target_id === FR && JSON.stringify(b1.args) === JSON.stringify(EXP1) && (b1.approved_roots || []).includes('D:/h3'), `H3C: Frames /submit args are exactly the catalog's, keyframes [{source, frame}] ${JSON.stringify(b1 && { t: b1.target_id, args: b1.args, roots: b1.approved_roots })}`)
  await done()
  const n0 = await PL.page.locator(SH + '[data-testid="fsh-barely"]').count()
  PL.step(n0 === 0 && (await PL.page.locator(SH + '[data-testid="fsh-new-seed"]').count()) === 0, `H3C: a take that moves shows no barely-moves line and no New seed ${n0}`)

  // f) Barely moving: each target's take shows the line, the card says it, New seed = seed + 1 only.
  const barelyRound = async (label, expectTarget, beforeSeed) => {
    const before = await subs()
    const sent = await generate()
    const id = await PL.page.evaluate(n => Object.keys(window.__fake.shootJobs)[n], before)
    await PL.page.evaluate(i => window.__barely.add(i), id)
    await done(); await PL.page.waitForTimeout(300)
    const st = await PL.page.evaluate(s => {
      const b = document.querySelector(s + '[data-testid="fsh-barely"]'), card = document.querySelector(s + '[data-testid="fsh-takes"] [data-testid="fsh-take"][aria-current="true"]')
      const probe = document.createElement('span'); probe.style.color = 'var(--fw-warn)'; document.querySelector(s + '.fw').appendChild(probe); const warn = getComputedStyle(probe).color; probe.remove()
      return { line: b ? b.textContent : null, color: b ? getComputedStyle(b).color : null, warn, cardMark: card ? card.dataset.barely || null : null, cardText: card ? card.innerText : null, seed: !!document.querySelector(s + '[data-testid="fsh-new-seed"]') }
    }, SH)
    // Design change w35-ui GEM-222 (not a weakened check): the stage neither says it nor offers New seed (maintainer review);
    // the card keeps its text-free mark, and Hermes reads the fact in continuo_suite_state video.take (W35Ui 2a2) and
    // re-rolls the seed with continuo_video_submit itself.
    PL.step(st.line === null && st.cardMark === 'true' && !/barely/i.test(st.cardText || '') && !st.seed && sent && sent.target_id === expectTarget, `H3C ${label}: the stage says nothing and offers no New seed; the take card carries the mark without text ${JSON.stringify(st)}`)
    if (beforeSeed) await beforeSeed()
    return { id, sent }
  }
  // The barely-moving take on the stage, measured at both sizes before New seed is pressed.
  const fr = await barelyRound('Frames', FR, () => both('barely', '[data-testid="fsh-caption"]', 24))

  // g) The Jobs list says it for the same take.
  await tap('[data-testid="film-suite-jobs-toggle"]'); await PL.page.waitForTimeout(400)
  await PL.page.waitForFunction(i => { const r = document.querySelector(`[data-testid="film-suite-job"][data-job-id="${i}"]`); return r && r.dataset.barely === 'true' }, fr.id, { timeout: 8000 }).catch(() => {})
  const row = await PL.page.evaluate(i => { const r = document.querySelector(`[data-testid="film-suite-job"][data-job-id="${i}"]`); const st = r && r.querySelector('.fsp-job-status'); const probe = document.createElement('span'); probe.style.color = 'var(--fw-warn, var(--ui-yellow))'; r && r.appendChild(probe); const warn = getComputedStyle(probe).color; probe.remove(); return r ? { barely: r.dataset.barely, status: st ? st.textContent : '', color: st ? getComputedStyle(st).color : '', warn, font: st ? parseFloat(getComputedStyle(st).fontSize) : 0 } : null }, fr.id)
  // w45-s15 item 4 (HER-011): "barely moves" is an internal mark: the Jobs row says nothing about it (was: "Done · This take
  // barely moves" in the warn tone); the row keeps the fact as data and Hermes reads it in suite_state (video.take.barely_moves).
  PL.step(row && row.barely === 'true' && /^Done\b/.test(row.status) && !/barely|moves/i.test(row.status) && row.color !== row.warn && row.font >= __typeFloor, `H3C HER-011: the Jobs list row of that take shows no "barely moves" and no warn tone ${JSON.stringify(row)}`)
  const others = await PL.page.evaluate(i => [...document.querySelectorAll('[data-testid="film-suite-job"][data-module="shoot"]')].filter(r => r.dataset.jobId !== i && r.dataset.state === 'done').map(r => r.dataset.barely || 'no'), fr.id)
  PL.step(others.length >= 1 && others.every(x => x === 'no'), `H3C: takes that move carry no barely-moves mark in the Jobs list ${JSON.stringify(others)}`)
  await tap('[data-testid="film-suite-jobs-toggle"]'); await PL.page.waitForTimeout(300)

  // h) References: 9 pictures / 3 clips, the Motion guide with its line, keyframes all guides.
  await target(RF)
  const slots = () => PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-slot"]')].map(e => ({ id: e.dataset.slotId, name: (e.querySelector('.fsh-slot-name') || {}).textContent || '', count: (e.querySelector('[data-testid="fsh-slot-count"]') || {}).textContent || '', items: [...e.querySelectorAll('[data-testid="fsh-slot-item"]')].map(i => i.dataset.path), note: (e.querySelector('[data-testid="fsh-slot-note"],.fsh-wnote') || {}).textContent || '', addTitle: (e.querySelector('[data-testid="fsh-slot-add"]') || {}).title || '', addOff: !!(e.querySelector('[data-testid="fsh-slot-add"]') || {}).disabled })), SH)
  const s0 = await slots()
  PL.step(JSON.stringify(s0.map(x => [x.id, x.name, x.count, x.note])) === JSON.stringify([['reference_images', 'References', '0 of 9 pictures', ''], ['reference_videos', 'Reference clips', '0 of 3 clips', ''], ['control_video', 'Motion guide', '', '']]) && (s0.find(x => x.id === 'control_video') || {}).addTitle === 'Choose a clip for Motion guide · click or drop an MP4',
    `H3C: References offers 9 pictures, 3 reference clips and one Motion guide; no slot shows its note as text (lane p9-vid, VID-115), the Motion guide's action says what it does in its tooltip (action + trigger) ${JSON.stringify(s0)}`)
  const rnote = await PL.page.evaluate(s => { const e = document.querySelector(s + '[data-testid="fsh-kf-tl"]'); return e ? e.title : null }, SH)
  const rroles = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-kf-cap"]')].map(e => e.textContent), SH)
  PL.step(rnote === 'Stills and clips are cropped to the video frame from the centre.' && JSON.stringify(rroles) === '["Guide · 0","Guide · 62","Guide · 123"]', `H3C: on References every keyframe is a guide: the track names no opening / closing frame ${JSON.stringify({ rnote, rroles })}`)
  await PL.page.evaluate(() => { window.__pickList = Array.from({ length: 10 }, (_, i) => `D:/h3/ref-${i + 1}.png`) })
  await tap(SH + '[data-testid="fsh-slot"][data-slot-id="reference_images"] [data-testid="fsh-slot-add"]'); await PL.page.waitForTimeout(500)
  await PL.page.evaluate(() => { window.__pickList = ['D:/h3/c1.mp4', 'D:/h3/c2.mp4', 'D:/h3/c3.mp4', 'D:/h3/c4.mp4'] })
  await tap(SH + '[data-testid="fsh-slot"][data-slot-id="reference_videos"] [data-testid="fsh-slot-add"]'); await PL.page.waitForTimeout(500)
  await PL.page.evaluate(() => { window.__pickList = ['D:/h3/pose.mp4'] })
  await tap(SH + '[data-testid="fsh-slot"][data-slot-id="control_video"] [data-testid="fsh-slot-add"]'); await PL.page.waitForTimeout(500)
  const s1 = await slots(), by = Object.fromEntries(s1.map(x => [x.id, x]))
  PL.step(by.reference_images.items.length === 9 && by.reference_images.count === '9 of 9 pictures' && by.reference_images.addOff && by.reference_videos.items.length === 3 && by.reference_videos.count === '3 of 3 clips' && by.reference_videos.addOff && JSON.stringify(by.control_video.items) === '["D:/h3/pose.mp4"]',
    `H3C: ten pictures keep 9, four clips keep 3 (Add is then off), the Motion guide holds one clip ${JSON.stringify(s1.map(x => [x.id, x.items.length, x.count, x.addOff]))}`)
  await tap(SH + '[data-testid="fsh-slot"][data-slot-id="reference_videos"] [data-testid="fsh-slot-item"] [data-testid="fsh-slot-menu"]'); await PL.page.waitForTimeout(150)
  const vroles = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-slot"][data-slot-id="reference_videos"] [data-testid="fsh-slot-role"] [data-role]')].filter(e => e.getClientRects().length).map(e => e.dataset.role + '=' + e.textContent), SH)
  await PL.page.keyboard.press('Escape'); await PL.page.waitForTimeout(150)
  PL.step(JSON.stringify(vroles) === '["reference_videos=Reference","control_video=Motion guide"]', `H3C: a clip's "Use as" menu offers Reference and Motion guide ${JSON.stringify(vroles)}`)
  await fillIn(SH + '[data-testid="fsh-prompt-input"]', '<Picture 1> walks like <Video 1>.')
  await both('references', '[data-testid="fsh-media"]', 24)
  const rf = await barelyRound('References', RF)
  const EXP2 = { prompt: '<Picture 1> walks like <Video 1>.', duration_seconds: 5, seed: 1, aspect_ratio: '16:9 (Widescreen)', megapixels: 0.5, steps: 12, sampler_name: 'er_sde', scheduler: 'beta', keyframes: EXP1.keyframes,
    reference_images: Array.from({ length: 9 }, (_, i) => `D:/h3/ref-${i + 1}.png`), reference_videos: ['D:/h3/c1.mp4', 'D:/h3/c2.mp4', 'D:/h3/c3.mp4'], control_video: 'D:/h3/pose.mp4' }
  PL.step(rf.sent.target_id === RF && JSON.stringify(rf.sent.args) === JSON.stringify(EXP2), `H3C: References /submit args are exactly the catalog's (lists for references, one path for the Motion guide) ${JSON.stringify(rf.sent.args)}`)

  // i) v1 and v2 takes: the same line and New seed (v1 keeps its exact five keys).
  await target(V1); await fillIn(SH + '[data-testid="fsh-prompt-input"]', 'v1 still take')
  const r1 = await barelyRound('v1', V1)
  PL.step(JSON.stringify(Object.keys(r1.sent.args)) === '["prompt","duration_seconds","seed","aspect_ratio","megapixels"]', `H3C v1: the take's args keep the five v1 keys ${JSON.stringify(r1.sent.args)}`)
  await target(V2); await fillIn(SH + '[data-testid="fsh-prompt-input"]', 'v2 still take')
  const r2 = await barelyRound('v2', V2)
  PL.step(JSON.stringify(Object.keys(r2.sent.args)) === '["prompt","duration_seconds","seed","aspect_ratio","megapixels","steps","sampler_name","scheduler"]', `H3C v2: the take's args keep the eight v2 keys ${JSON.stringify(r2.sent.args)}`)

  // j) Use these settings on the Frames take brings its keyframes back (the shared track was edited).
  await target(FR)
  await tap(SH + '[data-testid="fsh-work-toggle"] [data-view="editor"]'); await PL.page.waitForTimeout(250)
  await setFrame(2, '30'); await PL.page.waitForTimeout(250)
  const edited = (await kfInputs()).map(x => x.v)
  await PL.page.evaluate(i => { const c = document.querySelector(`[data-slot="shoot"] [data-testid="fsh-take"][data-job-id="${i}"]`); if (c) c.click() }, fr.id); await PL.page.waitForTimeout(300)
  await tap(SH + '[data-testid="fw-dock-tab-take"]'); await PL.page.waitForTimeout(200)
  await tap(SH + '[data-testid="fsh-reuse"]'); await PL.page.waitForTimeout(500)
  await tap(SH + '[data-testid="fw-dock-tab-shot"]'); await PL.page.waitForTimeout(200)
  const back = await PL.page.evaluate(s => ({ target: document.querySelector(s + '[data-testid="fsh-target"]').value, kf: [...document.querySelectorAll(s + '[data-testid="fsh-work"] [data-testid="fsh-kf-marker"]')].map(e => e.dataset.frame) }), SH)
  PL.step(JSON.stringify(edited) === '["0","30","123"]' && back.target === FR && JSON.stringify(back.kf) === '["0","62","123"]', `H3C: "Use these settings" on a Frames take restores its keyframes after an edit ${JSON.stringify({ edited, back })}`)
  PL.step(PL.errors.length === errors0, `H3C: no page errors ${JSON.stringify(PL.errors.slice(errors0, errors0 + 3))}`)
}
