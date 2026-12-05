'use strict'
// Lane p7-vid (charter Video decision 12, maintainer review: function first; F3 gaps), run with --only P7Video.
//  1. VID-101: with no take the transport reads the SET shot length at the model's fps in every mode (Text included),
//     never the model's maximum (MAX_FRAME, 20 s). 5 s H3 -> 00:00:05:03 (124 f), 10 s -> 00:00:10:02 (243 f).
//  2. VID-098: a Hermes write of the keyframes (shoot.changed by hermes) wins over the page's own not-yet-saved copy:
//     the lane shows Hermes' frames, the stored shot equals them, the page's own edit is one undo step.
//  3. VID-096: Continue names what it does: the source slot is the take (picture + name), the Generate line names
//     take and frame ("Extend Take 1 from 00:00:05:03 · +6 s", "Lead into Take 1 at 00:00:00:00").
//  4. VID-097: Set OUT (O) in the IN window -> args.source_frame; OUT and the line show the frame actually used.
// No waits for time: every step waits for its result (DOM attribute, stored state, the published bridge state).
const { FRAME_FAKE, frameData, scriptViews, seedScript } = require('../lib/frame-fake.cjs')

module.exports = PL => async () => {
  const page = PL.page
  const at = 'P7Video'
  const SH = '[data-slot="shoot"] '
  const ROOT = 'D:/demo-project'
  const PROJECT = { project_id: 'prj_' + '7a'.repeat(16), name: 'Harbour Demo', revision: 3, approved_roots: [ROOT], shoot: { revision: 1, state: { approvedRoots: [ROOT] } } }
  const BAR = '[data-testid="frame-bar"]'
  const SEED = () => {
    window.__fake.mediaFiles = { 'D:/demo-project': [] }
    const base = window.fakeRest
    // The project's shot state exactly like routes/projects/state_1.py: a stale expected_revision is a project_conflict.
    const P = window.__p7 = { rev: 1, state: null, puts: [] }
    window.fakeRest = async (url, opts = {}) => {
      const b = opts.body || {}
      if (url === '/media/thumb' && String(b.path || '').startsWith('D:/demo-project/')) {
        const c = document.createElement('canvas'); c.width = 64; c.height = 40; const g = c.getContext('2d'); g.fillStyle = '#a73'; g.fillRect(0, 0, 64, 40)
        return { data_url: c.toDataURL('image/jpeg'), width: 64, height: 40 }
      }
      if (url === '/projects/state' && opts.method === 'PUT') {
        const st = JSON.parse(JSON.stringify(b.state || {}))
        P.puts.push({ rev: b.expected_revision, keyframes: (st.keyframes || []).map(k => [Number(k.frame), k.source]) })
        if (b.expected_revision !== P.rev) return { error: { code: 'project_conflict', message: 'Project changed since this revision' } }
        P.rev += 1; P.state = st; window.__fake.p7States = (window.__fake.p7States || []).concat([st])
        return { project_id: b.project_ref && b.project_ref.project_id, revision: P.rev, updated_at: '2026-10-29T10:00:00Z', state: st }
      }
      if (url === '/projects/state' && (!opts.method || opts.method === 'POST')) return { project_id: b.project_ref && b.project_ref.project_id, revision: P.rev, updated_at: '2026-10-29T10:00:00Z', state: JSON.parse(JSON.stringify(P.state || {})) }
      if (url === '/projects/metadata' && opts.method === 'PUT') return { revision: (b.expected_revision || 3) + 1 }
      // Media marks like routes/media/marks_1.py: a stale expected_revision is media_marks_conflict.
      if (url === '/media/marks/read' || url === '/media/marks/write') {
        const M = P.marks = P.marks || { revision: 1, items: {}, writes: [] }
        if (url === '/media/marks/write') {
          if (b.expected_revision !== M.revision) return { error: { code: 'media_marks_conflict', message: 'Marks changed since this revision' } }
          M.writes.push(JSON.parse(JSON.stringify(b.changes || [])))
          for (const c of b.changes || []) { const m = { ...(M.items[c.item_id] || {}) }; for (const k of ['rating', 'rejected', 'kept', 'tags']) if (k in c) m[k] = c[k]; if (m.kept) m.kept_at = 1761730000; M.items[c.item_id] = m }
          M.revision += 1
        }
        return { schema: 'studio.media-marks/1', owner_scope: b.owner_scope, exists: true, revision: M.revision, updated_at: null, items: JSON.parse(JSON.stringify(M.items)) }
      }
      return base(url, opts)
    }
  }
  const shot = async name => { if (PL.SHOTS) { PL.fs.mkdirSync(PL.SHOTS, { recursive: true }); await page.screenshot({ path: PL.path.join(PL.SHOTS, name + '.png') }) } }
  const pick = require('./video-pick.cjs')(() => PL.page, SH)
  const boot = async (shootState = null) => {
    PL.frame = null
    await page.setViewportSize({ width: 1600, height: 1000 })
    await page.goto('about:blank')
    PL.shootLive = true
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k] }).catch(() => {})
    PL.savedStorage = { 'filmSuite.page.module': 'image', 'filmSuite.page.jobsOpen': false, 'filmSuite.shoot.dockTab': 'shot' }
    await PL.install('full', { before: [seedScript(frameData({ views: scriptViews(PROJECT.name) })), FRAME_FAKE, `(${SEED})()`] })
    const shoot = { revision: 1, state: { approvedRoots: [ROOT], ...(shootState || {}) } }
    await page.evaluate(([p, shoot]) => {
      window.__p7.state = JSON.parse(JSON.stringify(shoot.state))
      const session = new Map()
      Object.defineProperty(window, 'sessionStorage', { configurable: true, value: { getItem: k => session.has(k) ? session.get(k) : null, setItem: (k, v) => session.set(k, String(v)), removeItem: k => session.delete(k) } })
      const before = window.fakeRest
      window.fakeRest = (url, opts) => url === '/projects/open' ? Promise.resolve({ project: p, shoot }) : before(url, opts)
      window.__pickList = ['D:/demo-project']; window.hermesDesktop.selectPaths = async () => ['D:/demo-project']
      window.__changeShootContext('open-project')
    }, [PROJECT, shoot])
    const chooser = page.locator('[data-testid="project-start"] button', { hasText: /^Open folder…$/ })
    await chooser.waitFor({ timeout: 8000 })
    await chooser.click()
    await page.waitForSelector(BAR, { timeout: 8000 })
    await page.click(`${BAR} [data-testid="frame-page-shoot"]`)
    await page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
    await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="fsh-target"]'); const o = e && e.options[e.selectedIndex]; return Boolean(o && o.dataset.provider) }, SH, { timeout: 8000 })
  }
  const tc = () => page.evaluate(s => (document.querySelector(s + '[data-testid="fsh-timecode"]') || {}).textContent || '', SH)
  const pressMode = async mode => {
    const btn = SH + `[data-testid="fsh-mode-switch"] [data-mode="${mode}"]`
    await page.waitForSelector(btn, { timeout: 4000 })
    if (await page.getAttribute(btn, 'aria-pressed') !== 'true') await page.click(btn, { timeout: 3000 })
    await page.waitForFunction(b => { const e = document.querySelector(b); return e && e.getAttribute('aria-pressed') === 'true' }, btn, { timeout: 3000 })
  }
  const setDuration = async seconds => {
    const ctl = SH + '[data-testid="fsh-ctl-duration_seconds"]'
    if (!(await page.evaluate(c => { const e = document.querySelector(c); return Boolean(e && e.getClientRects().length) }, ctl))) { await page.click(SH + '[data-testid="fsh-sec-generation"] .fw-sec-h', { timeout: 3000 }); await page.waitForSelector(ctl, { timeout: 3000 }) }
    await page.fill(ctl, String(seconds), { timeout: 3000 })
    await page.waitForFunction(([s, v]) => ((document.querySelector(s + '[data-testid="fsh-vhead-spec"]') || {}).textContent || '').startsWith(`${v} s`), [SH, seconds], { timeout: 3000 })
  }

  await boot()
  await pick.pickTarget('minimax-h3-frames-v1')
  // ---- Item 1 (VID-101): the set shot length, every mode, 840 and 1600.
  const EXPECT = { 5: '00:00:00:00 / 5 s 04 f', 10: '00:00:00:00 / 10 s 03 f' } // Design change w39-p2-video (not a weakened check): the transport's total is the take's LENGTH (frames as "4 s 11 f"), the position stays SMPTE: 124 and 243 frames
  for (const mode of ['text', 'keyframes']) {
    await page.setViewportSize({ width: 1600, height: 1000 })
    await page.waitForFunction(() => Math.abs(window.innerWidth - 1600) < 2, null, { timeout: 3000 })
    await pressMode(mode)
    for (const seconds of [5, 10]) {
      // the Generation section sits in the right column at 1600 (under 900 px it moves into the Controls sheet)
      await page.setViewportSize({ width: 1600, height: 1000 })
      await page.waitForFunction(() => Math.abs(window.innerWidth - 1600) < 2, null, { timeout: 3000 })
      await setDuration(seconds)
      for (const w of [1600, 840]) {
        await page.setViewportSize({ width: w, height: 1000 })
        await page.waitForFunction(ww => Math.abs(window.innerWidth - ww) < 2, w, { timeout: 3000 })
        await page.waitForFunction(([s, want]) => ((document.querySelector(s + '[data-testid="fsh-timecode"]') || {}).textContent || '') === want, [SH, EXPECT[seconds]], { timeout: 3000 }).catch(() => {})
        const got = await tc()
        const target = await pick.current()
        PL.step(got === EXPECT[seconds], `${at} 1 ${mode} ${seconds} s ${w}: the empty transport reads the set shot length at 24 fps (${EXPECT[seconds]}), never the model's 20 s maximum ${JSON.stringify({ got, target })}`)
        if (seconds === 5) await shot(`p7-video-1-transport-${mode}-${w}`)
      }
    }
    await page.setViewportSize({ width: 1600, height: 1000 })
    await page.waitForFunction(() => Math.abs(window.innerWidth - 1600) < 2, null, { timeout: 3000 })
    await setDuration(5)
  }
  await page.setViewportSize({ width: 1600, height: 1000 })

  // ---- Item 2 (VID-098): Hermes' keyframes land on the open page; the page's own pending save never overwrites them.
  const A = `${ROOT}/pictures/still 1.png`, B = `${ROOT}/pictures/still 2.png`, C = `${ROOT}/pictures/still 3.png`, D = `${ROOT}/pictures/still 4.png`
  const kf = (id, frame, source) => ({ id, frame, source, fit: 'original' })
  await boot({ selectedProviderId: 'comfyui-local', selectedTargetId: 'minimax-h3-frames-v1', keyframes: [kf('k1', 0, A), kf('k2', 60, B)] })
  await pick.pickTarget('minimax-h3-frames-v1')
  if (!(await page.evaluate(s => Boolean(document.querySelector(s + '[data-testid="fsh-work"]:not([hidden])')), SH))) await page.click(SH + '[data-testid="fsh-tool-editor"]', { timeout: 3000 })
  const marks = () => page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-work"] [data-testid="fsh-kf-marker"]')].map(e => [Number(e.dataset.frame), e.dataset.source]).sort((a, b) => a[0] - b[0]), SH)
  await page.waitForFunction(s => document.querySelectorAll(s + '[data-testid="fsh-work"] [data-testid="fsh-kf-marker"]').length === 2, SH, { timeout: 6000 }).catch(() => {})
  // settled: whatever the page saved on open is answered
  await page.waitForFunction(() => { const P = window.__p7; const l = P.puts[P.puts.length - 1]; return !l || l.rev === P.rev - 1 }, null, { timeout: 6000 }).catch(() => {})
  const m0 = await marks()
  // the page's own edit: keyframe 2 moves 60 -> 72 (a save is now pending, 400 ms debounce) ...
  await page.locator(SH + '[data-testid="fsh-work"] [data-testid="fsh-kf-marker"]').nth(1).click({ timeout: 3000 }).catch(() => {})
  const putsBefore = await page.evaluate(() => window.__p7.puts.length)
  await page.fill(SH + '[data-testid="fsh-work"] input[aria-label="Keyframe 2 position in frames"]', '72', { timeout: 3000 })
  // ... and before it is saved Hermes writes two other keyframes (continuo_project_state_write -> shoot.changed by hermes).
  const HERMES = [kf('h1', 10, C), kf('h2', 100, D)]
  const pendingAtWrite = await page.evaluate(([pid, rows, n]) => { const P = window.__p7; const pending = P.puts.length === n; P.state = { ...P.state, keyframes: rows }; P.rev += 1; window.__emit('shoot.changed', { v: 1, at: Date.now(), project_id: pid, by: 'hermes' }); return pending }, [PROJECT.project_id, HERMES, putsBefore])
  const want = JSON.stringify([[10, C], [100, D]])
  await page.waitForFunction(([s, w]) => JSON.stringify([...document.querySelectorAll(s + '[data-testid="fsh-work"] [data-testid="fsh-kf-marker"]')].map(e => [Number(e.dataset.frame), e.dataset.source]).sort((a, b) => a[0] - b[0])) === w, [SH, want], { timeout: 6000 }).catch(() => {})
  // settled: the page's last save is answered on the latest revision
  await page.waitForFunction(() => { const P = window.__p7; const l = P.puts[P.puts.length - 1]; return Boolean(l && l.rev === P.rev - 1) }, null, { timeout: 6000 }).catch(() => {})
  const m1 = await marks()
  const st = await page.evaluate(() => ((window.__p7.state || {}).keyframes || []).map(k => [Number(k.frame), k.source]).sort((a, b) => a[0] - b[0]))
  const banner = await page.evaluate(s => (document.querySelector(s + '.fsh-banner[role="alert"]') || {}).textContent || '', SH)
  PL.step(JSON.stringify(m0) === JSON.stringify([[0, A], [60, B]]) && pendingAtWrite && JSON.stringify(m1) === want, `${at} 2: Hermes' keyframes (shoot.changed by hermes) replace the page's own not-yet-saved keyframes on the open lane ${JSON.stringify({ m0, pendingAtWrite, m1 })}`)
  PL.step(JSON.stringify(st) === want && !banner, `${at} 2: the stored shot equals Hermes' keyframes (the page's pending save did not overwrite them), no banner ${JSON.stringify({ st, banner, puts: await page.evaluate(() => window.__p7.puts) })}`)
  await shot('p7-video-2-hermes-keyframes-1600')
  // the page's own edit is one undo step away (the editor's Undo, Ctrl+Z)
  const undoBtn = SH + '[data-testid="fsh-work"] button[title="Undo (Ctrl+Z)"]'
  await page.waitForSelector(undoBtn, { timeout: 3000 }).catch(() => {})
  await page.click(undoBtn, { timeout: 3000 })
  await page.waitForFunction(s => [...document.querySelectorAll(s + '[data-testid="fsh-work"] [data-testid="fsh-kf-marker"]')].some(e => Number(e.dataset.frame) === 72), SH, { timeout: 3000 }).catch(() => {})
  const m2 = await marks()
  PL.step(JSON.stringify(m2) === JSON.stringify([[0, A], [72, B]]), `${at} 2: Undo brings back the page's own edit (keyframe 2 at 72) as one step ${JSON.stringify(m2)}`)

  // ---- Items 3 + 4 (VID-096/097): Continue says what it does and continues from the frame the artist picks.
  // A paired local H3 take (the fake poll answers its .mctx facts, 124 delivered frames, like a real 5 s take).
  await boot()
  await pick.pickTarget('minimax-h3-frames-v1')
  await page.evaluate(() => {
    window.__p7c = { bySub: {} }
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}
      if (url === '/submit' && body.provider_id === 'comfyui-local') {
        const r = await base(url, opts)
        if (r && r.details && window.__fake.shootJobs[r.details.id]) { window.__fake.shootJobs[r.details.id].fail = false; window.__p7c.bySub[r.details.id] = JSON.parse(JSON.stringify(body)) }
        return r
      }
      const r = await base(url, opts)
      if (url === '/poll' && r && r.details && r.details.status === 'ready' && window.__p7c.bySub[body.id]) {
        const mctx = { self_id: 'a'.repeat(64), parent_id: '', parents: [], relation: 'root', pins: [], width: 960, height: 544, delivered_frames: 124, pinned_head_frames: 0, pinned_tail_frames: 0, seams: {} }
        return { ...r, details: { ...r.details, mctx_state: 'paired', mctx, motion_activity: 4.3, frozen: false } }
      }
      return r
    }
  })
  await page.fill(SH + '[data-testid="fsh-prompt-input"]', '[Shot 1] The gull lifts off the harbour wall.')
  await page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, SH, { timeout: 5000 }) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
  const n0 = await page.evaluate(() => window.__fake.shootSubmits.length)
  await page.click(SH + '[data-testid="fsh-generate"]')
  await page.waitForFunction(n => window.__fake.shootSubmits.length > n && Object.values(window.__fake.shootJobs).every(j => j.state !== 'running'), n0, { timeout: 25000 })
  await page.click(SH + '[data-testid="fw-dock-tab-take"]', { timeout: 3000 })
  await page.waitForSelector(SH + '[data-testid="fsh-continue-take"]', { timeout: 6000 })
  await page.click(SH + '[data-testid="fsh-continue-take"]', { timeout: 3000 })
  await page.waitForSelector(SH + '[data-testid="fsh-in"] video', { timeout: 5000 })
  await page.click(SH + '[data-testid="fw-dock-tab-shot"]', { timeout: 3000 })
  await page.waitForFunction(s => (document.querySelector(s + '[data-testid="fsh-target"]') || {}).value === 'minimax-h3-extend-mctx-v1', SH, { timeout: 4000 })
  const cont = () => page.evaluate(s => {
    const q = sel => document.querySelector(s + sel)
    const slot = q('[data-testid="fsh-slot"][data-slot-id="source"]')
    const w = q('[data-testid="fsh-in"]')
    return { slotText: slot ? slot.innerText.replace(/\s+/g, ' ').trim() : null, take: (q('[data-testid="fsh-slot-take-name"]') || {}).textContent || '',
      poster: Boolean(q('[data-testid="fsh-slot-take-poster"]')), posterSrc: (q('[data-testid="fsh-slot-take-poster"]') || { getAttribute: () => '' }).getAttribute('src') || '',
      line: (q('[data-testid="fsh-foot-next"]') || {}).textContent || '', out: w ? Number(w.dataset.out) : null, used: w ? w.dataset.used : null, outText: (q('[data-testid="fsh-in-out"]') || {}).textContent || '',
      target: (q('[data-testid="fsh-target"]') || {}).value || '' }
  }, SH)
  const c1 = await cont()
  PL.step(c1.take === 'Take 1' && c1.poster && /fsh\.local/.test(c1.posterSrc) && !/optional/i.test(c1.slotText || 'optional'), `${at} 3: in Continue the source slot shows the take with its picture and name, never "optional" ${JSON.stringify(c1)}`)
  PL.step(/^Extend Take 1 from 00:00:05:03 · \+\d+ s$/.test(c1.line), `${at} 3: the line under Generate names the source take and the frame it continues from ("Extend Take 1 from 00:00:05:03 · +N s") ${JSON.stringify(c1.line)}`)
  await shot('p7-video-3-continue-names-1600')
  // Item 4: the playhead to frame 60, Set OUT (O): OUT moves there, the line follows with the frame actually used
  // (Extend snaps down onto the 17-frame grid: after frame 60 -> the parent plays to 55 = 00:00:02:07).
  await page.evaluate(s => { const r = document.querySelector(s + '[data-testid="fsh-in-scrub"]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(r, '60'); r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })) }, SH)
  await page.waitForFunction(s => { const w = document.querySelector(s + '[data-testid="fsh-in"]'); return w && Number(w.dataset.pos) === 60 }, SH, { timeout: 3000 })
  await page.focus(SH + '[data-testid="fsh-in"]')
  await page.keyboard.press('i')
  await page.waitForFunction(s => { const w = document.querySelector(s + '[data-testid="fsh-in"]'); return w && Number(w.dataset.out) === 60 }, SH, { timeout: 3000 })
  const c2 = await cont()
  PL.step(c2.out === 60 && c2.used === '55' && c2.outText === 'IN 00:00:02:07' && /^Extend Take 1 from 00:00:02:07 · \+\d+ s$/.test(c2.line), `${at} 4: Set OUT (O) at frame 60: OUT and the Generate line name the frame actually used (grid snap down: 55 = 00:00:02:07) ${JSON.stringify(c2)}`)
  await shot('p7-video-4-continue-from-frame-1600')
  for (const w of [840]) {
    await page.setViewportSize({ width: w, height: 1000 })
    await page.waitForFunction(ww => Math.abs(window.innerWidth - ww) < 2, w, { timeout: 3000 })
    await shot(`p7-video-4-continue-from-frame-${w}`)
    await page.setViewportSize({ width: 1600, height: 1000 })
    await page.waitForFunction(() => Math.abs(window.innerWidth - 1600) < 2, null, { timeout: 3000 })
  }
  await page.fill(SH + '[data-testid="fsh-prompt-input"]', '[Shot 1] The gull glides over the boats.')
  await page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, SH, { timeout: 5000 }) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
  const n1 = await page.evaluate(() => window.__fake.shootSubmits.length)
  await page.click(SH + '[data-testid="fsh-generate"]', { timeout: 3000 })
  await page.waitForFunction(n => window.__fake.shootSubmits.length > n, n1, { timeout: 8000 })
  const sub = await page.evaluate(() => { const a = window.__fake.shootSubmits; return a[a.length - 1] || null })
  PL.step(Boolean(sub && sub.target_id === 'minimax-h3-extend-mctx-v1' && sub.args && sub.args.source_frame === 60 && /\.mp4$/.test(sub.args.source || '') && c2.line.endsWith(` · +${sub.args.duration_seconds} s`)), `${at} 4: Generate sends the OUT frame as args.source_frame (60) with the take as source; the line's +N s is the length sent ${JSON.stringify(sub && { t: sub.target_id, args: sub.args })}`)
  // Prepend: the take stays, OUT = its first frame, the line reads "Lead into Take 1 at 00:00:00:00".
  await page.click(SH + '[data-testid="fsh-direction"] [data-direction="prepend"]', { timeout: 3000 })
  await page.waitForFunction(s => (document.querySelector(s + '[data-testid="fsh-target"]') || {}).value === 'minimax-h3-prepend-mctx-v1', SH, { timeout: 3000 })
  const c3 = await cont()
  PL.step(c3.take === 'Take 1' && c3.out === 0 && /^Lead into Take 1 at 00:00:00:00( · \+\d+ s)?$/.test(c3.line), `${at} 3: Prepend names the take it leads into and the frame ("Lead into Take 1 at 00:00:00:00") ${JSON.stringify(c3)}`)

  // ---- Item 5 (VID-100): Keep through the Media tile. The take's tile selected + K marks it kept: the marks store
  // answers kept:true, the tile shows the flag, the Take tab's Keep reads Kept; K again unkeeps.
  const TAKE1 = 'studio:11111111-2222-3333-4444-555555555555'
  const COL = '[data-testid="media-column"]'
  await page.waitForSelector(`${COL} [data-testid="media-col-item"][data-job-id="${TAKE1}"] .fmc-tile`, { timeout: 8000 })
  await page.click(`${COL} [data-testid="media-col-item"][data-job-id="${TAKE1}"] .fmc-tile`, { timeout: 3000 })
  await page.waitForFunction(([c, id]) => { const t = document.querySelector(`${c} [data-testid="media-col-item"][data-job-id="${id}"] .fmc-tile`); return t && t.getAttribute('aria-pressed') === 'true' && document.activeElement === t }, [COL, TAKE1], { timeout: 3000 })
  await page.keyboard.press('k')
  await page.waitForFunction(([c, id]) => (document.querySelector(`${c} [data-testid="media-col-item"][data-job-id="${id}"]`) || {}).dataset?.kept === 'true', [COL, TAKE1], { timeout: 5000 })
  const k1 = await page.evaluate(([c, id]) => ({ stored: ((window.__p7.marks || { items: {} }).items[id] || {}).kept === true, writes: (window.__p7.marks || {}).writes || [],
    tile: (document.querySelector(`${c} [data-testid="media-col-item"][data-job-id="${id}"]`) || {}).dataset?.kept, flag: Boolean(document.querySelector(`${c} [data-testid="media-col-item"][data-job-id="${id}"] [data-testid="media-col-kept"]`)) }), [COL, TAKE1])
  PL.step(k1.stored && k1.tile === 'true' && k1.flag && k1.writes.length === 1 && JSON.stringify(k1.writes[0]) === JSON.stringify([{ item_id: TAKE1, kept: true }]), `${at} 5: the take's Media tile selected + K writes kept:true (one /media/marks/write), the store answers kept:true and the tile shows the flag ${JSON.stringify(k1)}`)
  await page.click(`${SH}[data-testid="fsh-take"][data-job-id="${TAKE1}"]`, { timeout: 3000 })
  await page.click(SH + '[data-testid="fw-dock-tab-take"]', { timeout: 3000 })
  await page.waitForSelector(SH + '[data-testid="fsh-take-kept"]', { timeout: 5000 })
  const k2 = await page.evaluate(s => (document.querySelector(s + '[data-testid="fsh-take-kept"]') || { getAttribute: () => null }).getAttribute('aria-pressed'), SH)
  PL.step(k2 === 'true', `${at} 5: the Take tab shows the take kept (Keep pressed) ${JSON.stringify(k2)}`)
  await shot('p7-video-5-keep-by-tile-1600')
  await page.focus(`${COL} [data-testid="media-col-item"][data-job-id="${TAKE1}"] .fmc-tile`)
  await page.keyboard.press('k')
  await page.waitForFunction(([c, id]) => (document.querySelector(`${c} [data-testid="media-col-item"][data-job-id="${id}"]`) || {}).dataset?.kept === 'false', [COL, TAKE1], { timeout: 5000 })
  const k3 = await page.evaluate(id => ((window.__p7.marks || { items: {} }).items[id] || {}).kept, TAKE1)
  PL.step(k3 === false, `${at} 5: K again on the tile unkeeps it (store kept:false) ${JSON.stringify(k3)}`)

  // ---- Item 6 (VID-032): Generate × N on the main action. × 3 sends one request with count 3 (the backend fans out
  // seeds n, n+1, n+2, h3_controls_1._h3k_submit_batch); the strip shows the two takes still waiting and the line
  // under Generate names the three takes.
  await boot()
  await pick.pickTarget('minimax-h3-frames-v1')
  await page.evaluate(() => {
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}
      const r = await base(url, opts)
      if (url === '/submit' && body.args && Number.isInteger(body.args.count) && r && r.details) {
        const seed = body.args.seed
        return { ...r, batch: { id: 'h3b_' + 'c'.repeat(16), count: body.args.count, seed: 'seed + index', takes: Array.from({ length: body.args.count }, (_, i) => (i ? { index: i, seed: seed + i, id: null, status: 'waiting' } : { index: 0, seed, id: r.details.id, status: 'queued' })) } }
      }
      return r
    }
  })
  await page.selectOption(SH + '[data-testid="fsh-count-n"]', '3')
  await page.waitForFunction(s => (document.querySelector(s + '[data-testid="fsh-count-n"]') || {}).value === '3', SH, { timeout: 3000 })
  await page.fill(SH + '[data-testid="fsh-prompt-input"]', '[Shot 1] The gull lifts off the harbour wall.')
  await page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, SH, { timeout: 5000 }) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
  const n6 = await page.evaluate(() => window.__fake.shootSubmits.length)
  const before6 = await page.evaluate(s => ({ next: (document.querySelector(s + '[data-testid="fsh-foot-next"]') || {}).textContent || '', gen: (document.querySelector(s + '[data-testid="fsh-generate"]') || {}).getAttribute('title') || '' }), SH)
  PL.step(before6.next === 'Takes 1–3' && /3 takes/.test(before6.gen), `${at} 6: with × 3 the line under Generate names the three takes and Generate's tooltip says it makes 3 takes ${JSON.stringify(before6)}`)
  await page.click(SH + '[data-testid="fsh-generate"]')
  await page.waitForFunction(n => window.__fake.shootSubmits.length > n, n6, { timeout: 8000 })
  const sub6 = await page.evaluate(n => window.__fake.shootSubmits.slice(n), n6)
  await page.waitForFunction(s => Number((document.querySelector(s + '[data-testid="fsh-take-waiting"]') || { dataset: {} }).dataset.count) === 2, SH, { timeout: 6000 })
  const w6 = await page.evaluate(s => ({ waiting: Number((document.querySelector(s + '[data-testid="fsh-take-waiting"]') || { dataset: {} }).dataset.count), takes: document.querySelectorAll(s + '[data-testid="fsh-strip"] [data-testid="fsh-take"]').length }), SH)
  PL.step(sub6.length === 1 && sub6[0].args.count === 3 && Number.isInteger(sub6[0].args.seed) && w6.waiting === 2 && w6.takes === 1,
    `${at} 6: Generate × 3 sends one request (count 3, seed n; the backend makes n, n+1, n+2) and the strip shows take 1 plus 2 waiting ${JSON.stringify({ subs: sub6.map(s => ({ count: s.args.count, seed: s.args.seed })), w6 })}`)
  await shot('p7-video-6-generate-x3-1600')
}
