'use strict'
// Film Suite page-live section W17Pcut (lane w17-pcut; run alone with --only W17Pcut). Cut and Deliver rows of wave 17.
// Items (W17P_ITEMS, default all):
// 1. CUT-120 (DESIGN.md "Time in text"; Premiere's Out mark names the last frame included): the Cut inspector's
//    Timing End, Deliver's OUT field, the footer range and the Deliver transport end name the SAME last frame (the one
//    Go to end lands on); Deliver writes the length once, as "30 s 00 f", never also decimal seconds or a bare "720 f".
// 2. CUT-121 (DESIGN.md §2 Inspector 1; Image's Ctrl+[ and its collapsed-controls icon): the docked Cut inspector hides
//    by its ✕ (end of the tab row) and by Ctrl+[, a ghost icon in the bar brings it back, the lanes widen by the inspector's
//    width; hidden survives a page switch; Hermes does the same through continuo_suite_action cut_inspector, and the
//    published state cut.inspector_visible follows every way. 1024 and 1600, light and dark.
// 3. CUT-122 (Tafel 4 D4.cutClip Speed): the Speed section of a picture clip, plain and retimed (a ramp with a hold):
//    curve, Hold and Interpolation as property rows on the one value edge, Interpolation ONE segmented group, no Keys row
//    repeating the head value, the reset only as the section's reset icon (and only while retimed); assertInspector clean.
// 3b. CUT-124 (maintainer review): "clips" = picture clips on every Cut/Deliver surface, sounds and the song named apart:
//    the viewer head, the inspector head (nothing selected) and the Deliver head name the same "13 clips · 1 sound + song"
//    for the sample cut plus one sound clip; the agent state names clip_count 13, sound_count 1, song true.
// 4. CUT-107 / CUT-115 / CUT-090 / CUT-008 (maintainer review, Tafel 4c Files/Into): Writes lists one row per written file,
//    the name cut in the MIDDLE (number, stamp and extension stay painted), then once "into <folder>" cut at its START
//    (the stamp stays); full paths in the tooltips; nothing on Deliver is cut hard (a clipped text always ends in an
//    ellipsis) at the narrowest settings column (220 px, the artist's 195 px value column), the default and at 840; the
//    empty queue is an empty list without Clear finished; Clear finished (ghost, no frame) only with a finished job.
// Fixture: checks/fixtures/timeline/sample-cut.json; the fake apply runs the REAL ops twin (timeline-fake.cjs). No fixed
// waits: every step waits for a DOM attribute, the fake document or a published state.
const path = require('path')
const { opsBundle } = require('./timeline-fake.cjs')
const { theme } = require('../lib/frame-measure.cjs')
const { assertInspector } = require('../lib/design-grammar.cjs')
const { FRAME_FAKE, lastBridge } = require('../lib/frame-fake.cjs')
module.exports = PL => async () => {
  const fs = PL.fs, page = PL.page
  const TL = '[data-slot="timeline"] '
  const INSP = TL + '[data-testid="tl-inspector"]'
  const D = TL + '[data-testid="tl-deliver"] '
  const ROOT = path.join(__dirname, '..', '..')
  const FIX = path.join(__dirname, '..', 'fixtures', 'timeline')
  const SAMPLE_CUT = JSON.parse(fs.readFileSync(path.join(FIX, 'sample-cut.json'), 'utf8'))
  const STATE = JSON.parse(JSON.stringify(SAMPLE_CUT.state))
  const PROJECT = { project_id: 'prj_' + '5'.repeat(32), name: 'Harbour', revision: 1, shoot: { revision: 1, state: {} } }
  const INJECT = new Function(opsBundle(PL.NM, ROOT))
  const FAKE = () => {
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}, T = window.__tl
      if (T && url === '/projects/timeline/refs') return { refs: [] }
      if (T && url === '/projects/timeline/export/check') return { schema: 'studio.timeline-export-check/1', ok: true, blocking: 0, warnings: 0, rate: { num: 24, den: 1 }, items: [], ...(T.pkg ? { package_name: T.pkg, package_stamp: T.pkg.slice(-15) } : {}) }
      if (T && url === '/projects/timeline/export/queue') { if (body.action === 'clear_finished') T.jobs = []; return { schema: 'studio.timeline-export-queue/1', action: body.action || 'list', jobs: T.jobs || [], running: null, waiting: 0 } }
      if (T && url === '/projects/timeline/export') { const j = { job_id: 'tlexp_' + String((T.jobs || []).length + 1).padStart(32, 'b'), kind: body.kind, quality: body.quality, number: (T.jobs || []).length + 1, state: 'done', progress: 1, stage: 'done', elapsed_ms: 900, label: 'Cut 1 · film', position: null, result: { folder: 'output/' + (T.pkg || 'Cut-1-film-20261104-120000'), files: {}, media_files: 3, total_frames: 720, warnings: [] } }; (T.jobs = T.jobs || []).push(j); return { schema: 'studio.timeline-export-job/1', ...j } }
      if (T && url === '/projects/timeline/export/status') { const j = (T.jobs || []).find(x => x.job_id === body.job_id); return j ? { ...j } : { error: { code: 'job_unknown', message: 'Export job is unknown' } } }
      if (T && url.startsWith('/projects/timeline/')) {
        if (url === '/projects/timeline/read') return { exists: true, revision: T.revision, updated_at: '2026-11-04T12:00:00Z', label: T.label || '', by: T.by || 'artist', state: T.state, sources: [] }
        if (url === '/projects/timeline/revisions') return { revisions: (T.hist || []).slice() }
        if (url === '/projects/timeline/apply') return window.__tlApply(T, body)
        return { error: { code: 'invalid_op', message: 'not faked' } }
      }
      return base(url, opts)
    }
  }
  const ITEMS = process.env.W17P_ITEMS || '1,2,3,4'
  const boot = async vp => {
    PL.frame = null
    await page.setViewportSize(vp)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
    await PL.install('full', { before: [INJECT, FRAME_FAKE, FAKE] })
    await page.evaluate(state => { window.__tl = { calls: [], revision: 1, state, sources: [], kept: {}, applied: [], hist: [], jobs: [] } }, STATE)
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 1704 }) }, PROJECT)
    await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"]', { timeout: 8000 })
  }
  const txt = sel => page.evaluate(s => { const e = document.querySelector(s); return e ? (e.value !== undefined && e.tagName === 'INPUT' ? e.value : e.textContent) : null }, sel)
  // The last frame: where Go to end lands (the transport's own readout), the anchor every other end must name.
  const lastFrameTc = async (tcSel) => {
    await page.evaluate(s => document.querySelector(s + '[data-testid="tl"]').focus(), TL)
    await page.keyboard.press('End')
    await page.waitForFunction(([s, t]) => { const e = document.querySelector(s + `[data-testid="${t}"]`); return e && /^\d\d:\d\d:\d\d:\d\d$/.test(e.textContent.trim()) && e.textContent.trim() !== '01:00:00:00' }, [TL, tcSel], { timeout: 3000 }).catch(() => {})
    return ((await txt(TL + `[data-testid="${tcSel}"]`)) || '').trim()
  }

  // ---- Item 1 (CUT-120): one time notation ----
  if (ITEMS.includes('1')) for (const vp of [{ width: 1600, height: 1000 }, { width: 1024, height: 768 }]) for (const mode of ['dark', 'light']) {
    const at = `W17P 1 ${vp.width} ${mode}`
    await boot(vp); await theme(page, mode)
    const last = await lastFrameTc('tl-tc')
    await page.waitForSelector(INSP + ' [data-testid="tl-insp-cut-end"]', { timeout: 3000 }).catch(() => {})
    const end = ((await txt(INSP + ' [data-testid="tl-insp-cut-end"]')) || '').trim()
    PL.step(/^01:00:\d\d:\d\d$/.test(last) && end === last, `${at}: the Cut inspector's Timing End names the last frame included, the frame Go to end shows ${JSON.stringify({ end, last })}`)
    await page.keyboard.press('Control+m')
    await page.waitForSelector(D + '[data-testid="tl-deliver-check"][data-state="ok"]', { timeout: 8000 }).catch(() => {})
    const g = await page.evaluate(s => {
      const d = document.querySelector(s + '[data-testid="tl-deliver"]')
      const t = q => { const e = d.querySelector(q); return e ? (e.tagName === 'INPUT' ? e.value : e.textContent) : null }
      const texts = [...d.querySelectorAll('*')].filter(e => e.getClientRects().length && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())).map(e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim())
      const inputs = [...d.querySelectorAll('input')].filter(e => e.getClientRects().length).map(e => e.value)
      // Design change w35-ui D (GEM-229, not a weakened check): Entire timeline has no OUT field; the footer range's end is OUT
      return { out: (/ – (\S+)$/.exec(t('[data-testid="tl-deliver-range-text"]') || '') || [])[1] || null, range: t('[data-testid="tl-deliver-range-text"]'), tEnd: t('[data-testid="tl-deliver-transport"] .tlt-end'), dur: t('[data-testid="tl-deliver-dur"]'), durTitle: (d.querySelector('[data-testid="tl-deliver-dur"]') || {}).title || '', texts: [...texts, ...inputs] }
    }, TL)
    const rangeEnd = ((/ – (\d\d:\d\d:\d\d:\d\d)/.exec(g.range || '') || [])[1]) || ''
    PL.step(g.out === last && rangeEnd === last && (g.tEnd || '').trim() === last, `${at}: Deliver OUT, the footer range and the transport end name the same last frame ${last} ${JSON.stringify({ out: g.out, range: g.range, tEnd: g.tEnd })}`)
    const all = g.texts.join(' | ')
    const lengths = g.texts.filter(x => x.includes((g.dur || '').trim()))  // the render length, wherever it stands
    // Design change w35-ui D (GEM-229, not a weakened check): Entire timeline shows no Duration line (the length is the
    // footer range; In–Out shows "Duration hh:mm:ss:ff", W35Crit D); still no decimal seconds and no bare frame count
    PL.step(!/\b\d+\.\d s\b/.test(all) && !/(^|[^\w:])\d{3,} f\b/.test(all) && g.dur === null,
      `${at}: Deliver writes the length once as "m min ss s ff f" (frames only in the tooltip), no decimal seconds, no bare frame count ${JSON.stringify({ dur: g.dur, durTitle: g.durTitle, lengths, dec: all.match(/\b\d+\.\d s\b/g), bare: all.match(/(^|[^\w:])\d{3,} f\b/g) })}`)
    if (vp.width === 1600) await PL.shot(`w17-pcut-1-deliver-1600-${mode}`)
  }

  // ---- Item 2 (CUT-121): hide / show the docked Cut inspector ----
  const agent = (action, payload) => page.evaluate(async ([a, p]) => {
    const B = window.__fm.bridge
    const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
    const now = Date.now() / 1000
    B.pending.push({ schema: 'studio.suite-ui-action/1', action_id: id, window_id: B.window, action: a, payload: p, created_at: now, expires_at: now + 30 })
    if (window.__emit) window.__emit('bridge.action', { surface: 'suite', window_id: B.window, action_id: id })
    for (let i = 0; i < 160; i++) { const x = B.acks.find(y => y.action_id === id); if (x) return x.ack; await new Promise(r => setTimeout(r, 50)) }
    return null
  }, [action, payload])
  const shownState = want => page.waitForFunction(w => { const s = window.__fm.bridge.states; const l = s[s.length - 1]; return l && l.cut && l.cut.inspector_visible === w }, want, { timeout: 4000 }).then(() => true, () => false)
  const lay = () => page.evaluate(([s, i]) => {
    const r = e => e ? e.getBoundingClientRect() : null
    const lanes = r(document.querySelector(s + '[data-testid="tl-lanes"]')), insp = document.querySelector(i), hide = insp ? insp.querySelector('[data-testid="tl-insp-hide"]') : null
    const row = insp ? insp.querySelector('.fw-dtabs') : null, show = document.querySelector(s + '[data-testid="tl-insp-show"]'), bar = document.querySelector(s + '[data-testid="tl-bar"]')
    const hr = r(hide), rr = r(row), sr = r(show), br = r(bar)
    const sb = show ? getComputedStyle(show) : null
    return { lanesW: lanes ? Math.round(lanes.width) : 0, insp: Boolean(insp), inspW: insp ? Math.round(r(insp).width) : 0,
      hide: hide ? { atEnd: Math.abs(hr.right - rr.right) <= 8, inRow: hr.top >= rr.top - 0.5 && hr.bottom <= rr.bottom + 0.5, title: hide.title } : null,
      show: show ? { title: show.title, label: show.getAttribute('aria-label'), sq: Math.abs(sr.width - sr.height) <= 1, h: Math.round(sr.height), inBar: sr.top >= br.top - 0.5 && sr.bottom <= br.bottom + 0.5, ghost: show.classList.contains('fw-btn-icon') || show.classList.contains('fw-btn-ghost'), frame: sb.borderTopWidth === '0px' || /rgba\(\d+, \d+, \d+, 0\)/.test(sb.borderTopColor) } : null }
  }, [TL, INSP])
  const press = async () => { await page.evaluate(s => document.querySelector(s + '[data-testid="tl"]').focus(), TL); await page.keyboard.press('Control+BracketLeft') }
  if (ITEMS.includes('2')) for (const vp of [{ width: 1600, height: 1000 }, { width: 1024, height: 768 }]) for (const mode of ['dark', 'light']) {
    const at = `W17P 2 ${vp.width} ${mode}`
    await boot(vp); await theme(page, mode)
    await page.waitForSelector(INSP + ' [data-testid="tl-insp-hide"]', { timeout: 3000 }).catch(() => {})
    const a = await lay()
    PL.step(a.insp && a.hide && a.hide.atEnd && a.hide.inRow && /Ctrl\+\[/.test(a.hide.title) && !a.show && await shownState(true), `${at}: the docked inspector has a ✕ at the end of its tab row (tooltip names Ctrl+[); no show icon while it is shown; state cut.inspector_visible true ${JSON.stringify(a)}`)
    if (!a.hide) { PL.step(false, `${at}: no ✕ to hide the docked inspector; nothing else of item 2 can be driven`); continue }
    await page.click(INSP + ' [data-testid="tl-insp-hide"]')
    await page.waitForSelector(TL + '[data-testid="tl-insp-show"]', { timeout: 3000 }).catch(() => {})
    const b = await lay()
    PL.step(!b.insp && b.show && b.show.sq && b.show.h >= 24 && b.show.inBar && b.show.ghost && b.show.frame && /Ctrl\+\[/.test(b.show.title) && b.lanesW >= a.lanesW + a.inspW - 8 && await shownState(false),
      `${at}: ✕ hides it: the lanes widen by its width (${a.lanesW} -> ${b.lanesW}, inspector ${a.inspW}), a square ghost icon in the bar brings it back; state false ${JSON.stringify(b)}`)
    await page.click(TL + '[data-testid="tl-insp-show"]')
    await page.waitForSelector(INSP, { timeout: 3000 }).catch(() => {})
    const c = await lay()
    await press()
    await page.waitForFunction(i => !document.querySelector(i), INSP, { timeout: 3000 }).catch(() => {})
    const d = await lay()
    await press()
    await page.waitForSelector(INSP, { timeout: 3000 }).catch(() => {})
    const e = await lay()
    PL.step(c.insp && Math.abs(c.lanesW - a.lanesW) <= 1 && !d.insp && d.show && e.insp && !e.show && await shownState(true), `${at}: the bar icon shows it again; Ctrl+[ hides and shows it ${JSON.stringify({ c: c.lanesW, d: [d.insp, Boolean(d.show)], e: e.insp })}`)
    // Hermes: the same through the bridge, refusals with a reason code.
    const h1 = await agent('cut_inspector', { visible: false })
    await page.waitForFunction(i => !document.querySelector(i), INSP, { timeout: 3000 }).catch(() => {})
    const f = await lay()
    const ok1 = await shownState(false)
    // A page switch (Script and back) keeps it hidden.
    await page.click('.fsb-tab[data-page="script"]')
    await page.waitForFunction(() => { const s = window.__fm.bridge.states; const l = s[s.length - 1]; return l && l.page === 'script' && l.cut === null }, null, { timeout: 4000 }).catch(() => {})
    const onScript = await lastBridge(page)
    const h3 = await agent('cut_inspector', { visible: true })
    await page.click('.fsb-tab[data-page="timeline"]')
    await page.waitForSelector(TL + '[data-testid="tl-insp-show"]', { timeout: 4000 }).catch(() => {})
    const g = await lay()
    const h2 = await agent('cut_inspector', { visible: true })
    await page.waitForSelector(INSP, { timeout: 3000 }).catch(() => {})
    const k = await lay()
    PL.step(h1 && h1.ok && !f.insp && ok1 && onScript && onScript.cut === null && h3 && !h3.ok && h3.reason_code === 'cut_unavailable' && !g.insp && g.show && h2 && h2.ok && k.insp && await shownState(true),
      `${at}: Hermes hides and shows it (cut_inspector), the published state follows; off Cut it refuses with cut_unavailable; hidden stays hidden across a page switch ${JSON.stringify({ h1, h2, h3, f: f.insp, g: [g.insp, Boolean(g.show)], k: k.insp, script: onScript && onScript.cut })}`)
    if (mode === 'dark') { await page.click(INSP + ' [data-testid="tl-insp-hide"]'); await page.waitForSelector(TL + '[data-testid="tl-insp-show"]'); await PL.shot(`w17-pcut-2-hidden-${vp.width}-${mode}`) }
  }

  // ---- Item 3a (CUT-122): the Speed section after Tafel 4 ----
  const geoL = () => page.evaluate(s => {
    const l = document.querySelector(s + '[data-testid="tl-lanes"]'), r = l.getBoundingClientRect(), rows = {}
    let y = r.top
    for (const h of document.querySelectorAll(s + '.tlv-head')) { const hh = h.getBoundingClientRect().height; rows[h.dataset.row] = { y, h: hh, mid: y + hh / 2 }; y += hh }
    return { x: r.left, ppf: Number(l.dataset.ppf), start: Number(l.dataset.start), rows }
  }, TL)
  const speedSec = () => page.evaluate(i => {
    const sec = document.querySelector(i + ' .fw-sec[data-blk="speed"]'); if (!sec) return null
    const head = (sec.querySelector('.fw-sec-h .fw-sec-sum') || {}).textContent || ''
    const rows = [...sec.querySelectorAll('.fw-prow')].map(r => ({ label: (r.querySelector('.fw-lbl') || {}).textContent || '', text: r.textContent }))
    const labelsCut = [...sec.querySelectorAll('.fw-prow .fw-lbl')].filter(l => l.scrollWidth > l.clientWidth + 1).length
    const texts = [...sec.querySelectorAll('*')].filter(e => e.getClientRects().length && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())).map(e => e.textContent.trim())
    const segs = [...sec.querySelectorAll('.fw-seg')].map(g => [...g.querySelectorAll('button')].map(b => b.textContent))
    const textButtons = [...sec.querySelectorAll('button')].filter(b => b.getClientRects().length && /^Reset$/i.test(b.textContent.trim()))
    const reset = sec.querySelector('.fw-sec-reset')
    return { head, rows, labelsCut, keysRow: texts.some(t => /^Keys$/.test(t)), repeats: head ? texts.filter(t => t === head).length : 0, segs, resetText: textButtons.length, resetIcon: Boolean(reset && reset.classList.contains('fw-btn-icon')) }
  }, INSP)
  if (ITEMS.includes('3')) for (const vp of [{ width: 1600, height: 1000 }, { width: 1024, height: 768 }]) for (const mode of ['dark', 'light']) {
    const at = `W17P 3 ${vp.width} ${mode}`
    await boot(vp); await theme(page, mode)
    const clip0 = STATE.timelines[0].tracks[0].items[0]
    const g = await geoL()
    await page.mouse.click(g.x + (6 - g.start) * g.ppf, g.rows['track:V1'].mid)
    await page.waitForSelector(INSP + ' .fw-sec[data-blk="speed"] [data-testid="tl-speed-lane"]', { timeout: 3000 }).catch(() => {})
    const p = await speedSec()
    PL.step(p && !p.keysRow && p.repeats === 1 && JSON.stringify(p.rows.map(r => r.label)) === '["Hold","Shape"]' && p.labelsCut === 0 && p.segs.length === 1 && JSON.stringify(p.segs[0]) === '["Linear","Smooth","Step"]' && p.resetText === 0 && !p.resetIcon,
      `${at} plain: Speed = curve, Hold and Shape (interpolation, one segmented group) rows, no label cut, no Keys row, the head value once, no reset at 100 % ${JSON.stringify(p)}`)
    await assertInspector(PL, page, INSP, `${at} speed plain`)
    // A ramp with a hold, by hand: Alt+click adds a key (add_speed_key), Hold adds a hold at the playhead (add_hold).
    const ln = await page.evaluate(i => { const r = document.querySelector(i + ' [data-testid="tl-speed-lane"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } }, INSP)
    await page.keyboard.down('Alt'); await page.mouse.click(ln.x, ln.y); await page.keyboard.up('Alt')
    await page.waitForFunction(i => /keys/.test((document.querySelector(i + ' [data-testid="tl-speed-readout"]') || {}).textContent || ''), INSP, { timeout: 4000 }).catch(() => {})
    await page.click(INSP + ' [data-testid="tl-speed-hold-add"]')
    await page.waitForFunction(i => /hold/.test((document.querySelector(i + ' [data-testid="tl-speed-readout"]') || {}).textContent || ''), INSP, { timeout: 4000 }).catch(() => {})
    const q = await speedSec()
    PL.step(q && !q.keysRow && /keys/.test(q.head) && q.repeats === 1 && q.resetText === 0 && q.resetIcon, `${at} retimed: the head names keys and holds once; the reset is the section's icon ${JSON.stringify(q)}`)
    await assertInspector(PL, page, INSP, `${at} speed retimed`)
    if (vp.width === 1600) await PL.shot(`w17-pcut-3-speed-1600-${mode}`)
  }

  // ---- Item 3b (CUT-124): one clip count ----
  if (ITEMS.includes('3')) for (const vp of [{ width: 1600, height: 1000 }, { width: 1024, height: 768 }]) for (const mode of ['dark', 'light']) {
    const at = `W17P 3b ${vp.width} ${mode}`
    const WITH = JSON.parse(JSON.stringify(STATE))
    WITH.timelines[0].tracks.push({ id: 'A1', kind: 'audio', role: 'effects', gain_db: 0, mute: false, solo: false, locked: false, items: [
      { id: 's_1', type: 'clip', duration_frames: 48, source: { kind: 'media', ref: 'D:/sound/rain bed.wav' }, source_in_frame: 0, source_rate: { num: 24, den: 1 }, media_info: { frames: 240, sample_rate: 48000, channels: 2 }, record_start_frame: 12, gain_db: 0, fade_in_frames: 0, fade_out_frames: 0, enabled: true, label: 'Rain bed', note: '' }] })
    await boot(vp); await theme(page, mode)
    await page.evaluate(st => { const T = window.__tl; T.kept[T.revision] = T.state; T.revision += 1; T.state = st; T.by = 'artist'; T.label = 'Add Rain bed' }, WITH)
    await page.evaluate(() => window.__emit && window.__emit('timeline.changed', {}))
    await page.waitForFunction(i => /sound/.test(((document.querySelector(i + ' [data-testid="tl-insp-cut-head"] .fw-ins-meta')) || {}).textContent || ''), INSP, { timeout: 6000 }).catch(() => {})
    const c = await page.evaluate(([s, i]) => ({ viewer: (document.querySelector(s + '[data-testid="tl-viewer-info"]') || {}).textContent || '', insp: ((document.querySelector(i + ' [data-testid="tl-insp-cut-head"] .fw-ins-meta')) || {}).textContent || '' }), [TL, INSP])
    const st = await lastBridge(page)
    await page.evaluate(s => document.querySelector(s + '[data-testid="tl"]').focus(), TL)
    await page.keyboard.press('Control+m')
    await page.waitForSelector(D + '.tldp-cuthead', { timeout: 6000 }).catch(() => {})
    const dl = await txt(D + '[data-testid="tl-deliver-cutinfo"]')
    const want = '13 clips · 1 sound + song'
    // Design change w35-ui GEM-225 (not a weakened check): the count is named ONCE, in the inspector head; the viewer tab bar
    // and the Deliver head no longer repeat it (maintainer review).
    PL.step(c.viewer === '' && c.insp === want && !dl, `${at}: the inspector head names the count \"${want}\" once; the viewer head and Deliver do not repeat it ${JSON.stringify({ ...c, deliver: dl })}`)
    PL.step(st && st.cut && st.cut.clip_count === 13 && st.cut.sound_count === 1 && st.cut.song === true, `${at}: the agent state names the same counts ${JSON.stringify(st && st.cut)}`)
  }

  // ---- Item 4 (CUT-107/115/090/008): Writes as a list, no hard cut; the queue's empty state ----
  const PKG = 'Harbour-Demo_deliver_free_1_20261030-184030'
  const writesGeo = () => page.evaluate(s => {
    const d = document.querySelector(s.trim())
    // Painted: the range's glyph boxes lie inside every clipping ancestor up to Deliver.
    const painted = (node, a, b) => { const rg = document.createRange(); rg.setStart(node, a); rg.setEnd(node, b); const rs = [...rg.getClientRects()]; if (!rs.length) return false
      return rs.every(r => { if (r.width <= 0) return false; for (let el = node.parentElement; el && el !== d; el = el.parentElement) { const cs = getComputedStyle(el); if (cs.overflow !== 'visible') { const bx = el.getBoundingClientRect(); if (r.left < bx.left - 0.5 || r.right > bx.right + 0.5) return false } } return true }) }
    const tailOf = (el, n) => { const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); const nodes = []; let x; while ((x = w.nextNode())) nodes.push(x); const last = nodes.filter(t => t.data.length).pop(); if (!last) return false; return painted(last, Math.max(0, last.length - Math.min(n, last.length)), last.length) }
    const files = [...d.querySelectorAll('[data-testid="tl-deliver-wfile"]')].map(li => ({ text: li.textContent, title: li.title, tail: tailOf(li, /_\d{8}-\d{6}\.\w+$/.test(li.textContent) ? (/_\d+_\d{8}-\d{6}\.\w+$/.exec(li.textContent) || [''])[0].length : 4), tailCut: [...li.querySelectorAll('.tld-mid-b,.tld-mid-c')].some(x => x.scrollWidth > x.clientWidth + 1), w: Math.round(li.getBoundingClientRect().width) }))
    const into = d.querySelector('[data-testid="tl-deliver-into"]')
    const intos = d.querySelectorAll('[data-testid="tl-deliver-into"]').length
    const hard = [...d.querySelectorAll('*')].filter(el => el.getClientRects().length && !el.closest('.fw-sr') && [...el.childNodes].some(c => c.nodeType === 3 && c.data.trim()) && getComputedStyle(el).overflow !== 'visible' && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).textOverflow !== 'ellipsis').map(el => (el.getAttribute('data-testid') || el.className) + ':' + el.textContent.slice(0, 40))
    const inputs = [...d.querySelectorAll('input.fw-input[data-testid="tl-deliver-name"]')].filter(e => e.getClientRects().length).map(e => ({ id: e.dataset.testid, ell: getComputedStyle(e).textOverflow === 'ellipsis' })).filter(x => !x.ell)
    const set = d.querySelector('[data-testid="tl-deliver-settings"]')
    const rng = d.querySelector('[data-testid="tl-deliver-range-text"]')
    return { range: rng ? { text: rng.textContent, end: tailOf(rng, 11), cut: rng.scrollWidth > rng.clientWidth + 1, ws: getComputedStyle(rng).whiteSpace, w: rng.clientWidth, sw: rng.scrollWidth, kids: rng.children.length } : null, files, into: into ? { text: into.textContent, title: into.title, stamp: tailOf(into, 15), word: /^into /.test(into.textContent) } : null, intos, hard, inputs, setW: set ? Math.round(set.getBoundingClientRect().width) : 0, writes: Boolean(d.querySelector('[data-testid="tl-deliver-writes"]')) }
  }, D)
  if (ITEMS.includes('4')) for (const [w, h, setW] of [[1600, 1000, 220], [1600, 1000, 0], [840, 900, 0]]) for (const mode of ['dark', 'light']) {
    const at = `W17P 4 ${w}${setW ? ' col ' + setW : ''} ${mode}`
    const WITH = JSON.parse(JSON.stringify(STATE))
    WITH.timelines[0].tracks.push({ id: 'A1', kind: 'audio', role: 'dialogue', gain_db: 0, mute: false, solo: false, locked: false, items: [] })
    PL.frame = null
    await page.setViewportSize({ width: w, height: h })
    await page.evaluate(sw => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false; if (sw) window.__storage['filmSuite.deliver.settingsWidth'] = sw }, setW)
    await PL.install('full', { before: [INJECT, FRAME_FAKE, FAKE] })
    await page.evaluate(([state, pkg]) => { window.__tl = { calls: [], revision: 1, state, sources: [], kept: {}, applied: [], hist: [], jobs: [], pkg } }, [WITH, PKG])
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 1704 }) }, PROJECT)
    await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"]', { timeout: 8000 })
    await theme(page, mode)
    await page.evaluate(s => document.querySelector(s + '[data-testid="tl"]').focus(), TL)
    await page.keyboard.press('Control+m')
    await page.waitForSelector(D + '[data-testid="tl-deliver-check"][data-state="ok"]', { timeout: 8000 }).catch(() => {})
    await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running'), null, { timeout: 3000 }).catch(() => {})
    // Design change w39-face 1 (not a weakened check): inspect the disclosed list at wide widths.
    if (w !== 840) await page.click(D + '[data-testid="tl-deliver-writes-sec"] button[aria-expanded="false"]')
    const g = await writesGeo()
    if (w !== 840) {
      // The rule's stamp is the live time (rulePackageName), so the name is matched with any stamp.
      const pkg = ((/^into output\/(Harbour-Demo_deliver_free_1_\d{8}-\d{6})$/.exec((g.into || {}).text || '')) || [])[1] || ''
      const film = g.files.find(f => /\.mp4$/.test(f.text))
      PL.step(pkg && g.files.length >= 3 && film && film.text === pkg + '.mp4' && film.tail && film.title === `output/${pkg}/${pkg}.mp4` && g.files.every(f => f.tail && !f.tailCut && f.title.startsWith(`output/${pkg}/`)),
        `${at}: Writes lists one row per file; each keeps its tail (stamp + extension) painted; the full path in its tooltip (column ${g.setW} px) ${JSON.stringify(g.files)}`)
      PL.step(g.intos === 1 && g.into && g.into.word && g.into.stamp && /^output\/Harbour-Demo_deliver_free_1_\d{8}-\d{6}$/.test(g.into.title) && g.into.text === 'into ' + g.into.title,
        `${at}: below them once \"into <folder>\", cut at its start so the stamp stays; the full folder in the tooltip ${JSON.stringify(g.into)}`)
    }
    PL.step(g.range && g.range.end && !g.range.cut && /01:00:29:23$/.test(g.range.text), `${at}: the footer range names its last frame whole (no ellipsis over the end timecode) ${JSON.stringify(g.range)}`)
    PL.step(g.hard.length === 0 && g.inputs.length === 0, `${at}: nothing on Deliver is cut hard: every clipped text ends in an ellipsis, also the Name field ${JSON.stringify({ hard: g.hard, inputs: g.inputs })}`)
    // CUT-090: the empty queue is an empty list, no Clear finished; one finished job brings Clear finished (ghost, no frame).
    const q0 = await page.evaluate(s => { const n = document.querySelector(s + '[data-testid="tl-deliver-queue"]'); const list = n.querySelector('ol'); const btns = list ? [...list.querySelectorAll('button')] : []; return { items: list ? list.children.length : -1, texts: [...list.querySelectorAll('*')].filter(e => e.textContent.trim()).length, clear: Boolean(n.querySelector('[data-testid="tl-deliver-clear"]')),
      well: Boolean(list && list.dataset.testid === 'tl-deliver-queue-empty' && list.dataset.empty === 'true'), jobs: n.querySelectorAll('[data-testid="tl-deliver-job"], li').length, icons: list ? list.querySelectorAll(':scope > svg.fw-empty-ic').length : 0,
      buttons: btns.map(b => ({ t: b.textContent.trim(), id: b.dataset.testid, primary: b.classList.contains('fw-btn-primary') })), words: list ? list.innerText.replace(/\s+/g, ' ').trim() : null } }, D)
    await page.click(D + '[data-testid="tl-deliver-go"]')
    await page.waitForSelector(D + '[data-testid="tl-deliver-clear"]', { timeout: 6000 }).catch(() => {})
    const q1 = await page.evaluate(s => { const b = document.querySelector(s + '[data-testid="tl-deliver-clear"]'); if (!b) return null; const cs = getComputedStyle(b); return { ghost: b.classList.contains('fw-btn-ghost'), frame: !(cs.borderTopWidth === '0px' || /rgba\(\d+, \d+, \d+, 0\)/.test(cs.borderTopColor) || cs.borderTopColor === 'transparent'), done: document.querySelectorAll(s + '[data-testid="tl-deliver-job"][data-state="done"]').length } }, D)
    // Changed by w39-regress: since 6c3e1846 (w33-design item 2, GEM-201 slice B; DESIGN.md Shared components 11) the empty
    // queue is the shared quiet well: a list with no job row and no sentence, holding exactly one faint icon and one
    // secondary Render button (was: a list with no children at all). Every part is pinned; Clear finished as before.
    PL.step(q0.well && q0.jobs === 0 && q0.items === 2 && q0.icons === 1 && q0.words === 'Render' && JSON.stringify(q0.buttons) === '[{"t":"Render","id":"tl-deliver-queue-render","primary":false}]' && !q0.clear && q1 && q1.ghost && !q1.frame && q1.done === 1,
      `${at}: an empty queue is an empty list (the shared well: one icon, one secondary Render button, no job row, no sentence) without Clear finished; a finished job brings Clear finished as a ghost button ${JSON.stringify({ q0, q1 })}`)
    if (mode === 'dark') await PL.shot(`w17-pcut-4-writes-${w}${setW ? '-col' + setW : ''}-${mode}`)
  }
}
