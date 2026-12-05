'use strict'
// Film Suite page-live section TlDeliver (run alone with --only TlDeliver): the Deliver page to the
// approved boards E7-pro (render settings) + E7-resolve (page, queue, states), lane w3-deliver.
// Fixture: the SAMPLE_CUT-like cut (checks/fixtures/timeline/sample-cut.json), Take 5 a 48 fps take; c_3 offline
// on demand. The backend is faked with its documented answers: /projects/timeline/export (job snapshot
// with number), /export/check (studio.timeline-export-check/1 items), /export/queue (list | remove |
// clear_finished, FIFO: one running, the rest waiting), /export/cancel, /export/reveal,
// /projects/timeline/footage/add + /projects/timeline/apply (Locate…). Every body the page sends is
// recorded and compared with the pinned agent requests checks/fixtures/timeline/deliver-requests.json,
// which tests/backend/test_timeline_export_deliver.py runs through continuo_timeline_export.
// Sizes: 1600x1000, 1280x800, 1024x768 and the 496x790 split tile; dark and light. TL_RECORD=1 rewrites the pin.
const path = require('path')
const { audit, theme } = require('../lib/frame-measure.cjs')
module.exports = PL => async () => {
  const fs = PL.fs, page = PL.page
  const TL = '[data-slot="timeline"] '
  const D = TL + '[data-testid="tl-deliver"] '
  const FIX = path.join(__dirname, '..', 'fixtures', 'timeline')
  const SAMPLE_CUT = JSON.parse(fs.readFileSync(path.join(FIX, 'sample-cut.json'), 'utf8'))
  const PINNED = path.join(FIX, 'deliver-requests.json')
  const RECORD = process.env.TL_RECORD === '1'
  const PROJECT = { project_id: 'prj_' + '7'.repeat(32), name: 'Night Drive', revision: 1, shoot: { revision: 1, state: {} } }
  const ST = JSON.parse(JSON.stringify(SAMPLE_CUT.state))
  ST.timelines[0].tracks[0].items[4].source_rate = { num: 48, den: 1 }
  const FAKE = () => {
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}, T = window.__tl
      // w39-regress: the suite state Hermes reads (cut.clip_count / sound_count / song) is kept for the head step; the answer stays the base fake's.
      if (url === '/suite/bridge/state' && body.state) { if (body.state.cut) window.__w39cut = JSON.parse(JSON.stringify(body.state.cut)); return { ok: true, schema: 'studio.suite-ui-state/1', window_id: body.window_id, revision: 1 } }
      if (url === '/suite/bridge/actions') return { ok: true, actions: [] }
      if (T && url === '/projects/timeline/read') return { exists: true, revision: T.revision, updated_at: '2026-10-20T12:00:00Z', label: '', by: 'artist', state: T.state, sources: T.offline ? [{ ref: T.offline, status: 'offline', reason: 'missing' }] : [] }
      if (T && url === '/projects/timeline/footage/add') { T.footage.push(JSON.parse(JSON.stringify(body))); return { footage: [{ ref: 'file:' + 'e'.repeat(64), name: 'Crossing.mp4', kind: 'video', frames: 120, rate: { num: 24, den: 1 }, width: 1280, height: 704, has_audio: false, vfr: false }], errors: [] } }
      if (T && url === '/projects/timeline/apply') { T.applies.push(JSON.parse(JSON.stringify(body))); T.offline = null; T.revision += 1; return { revision: T.revision, label: body.label, results: [] } }
      if (T && url === '/projects/timeline/export/check') {
        T.checks.push(JSON.parse(JSON.stringify(body)))
        const items = []
        if (T.offline) items.push({ code: 'offline', severity: 'block', clips: ['c_3'], fix: 'locate', message: 'Offline: 1 picture clip.', hint: 'Locate... the moved files' })
        items.push({ code: 'rate_mismatch', severity: 'warn', clips: ['c_5'], fix: 'retime', source_rate: { num: 48, den: 1 }, message: '1 clip at 48 fps on a 24 fps cut: plays at speed, every 2 source frames show as one.', hint: 'For slow motion set the speed to 50 %' })
        if (T.vfr) items.push({ code: 'variable_rate', severity: 'warn', clips: ['c_7'], fix: 'transcode', message: '1 clip with a variable frame rate, conformed by frame at 29.97 fps.', hint: 'Every recorded frame plays once' })
        return { schema: 'studio.timeline-export-check/1', ok: !T.offline, blocking: T.offline ? 1 : 0, warnings: items.length - (T.offline ? 1 : 0), rate: { num: 24, den: 1 }, items }
      }
      if (T && url.startsWith('/projects/timeline/export')) {
        T.exports.push({ url, body: JSON.parse(JSON.stringify(body)) })
        const snap = j => ({ job_id: j.job_id, kind: j.kind, state: j.state, number: j.number, progress: j.progress, stage: j.stage, elapsed_ms: j.elapsed, label: j.label, position: null, ...(j.result ? { result: j.result } : {}), ...(j.error ? { error: j.error } : {}) })
        const tick = () => { // FIFO: the first waiting job starts when nothing runs; a running job advances per read
          const run = T.jobs.find(j => j.state === 'running')
          if (run && run.stopAsked && !T.deferCancel) { run.state = 'cancelled'; run.error = { code: 'cancelled', message: 'The export was cancelled.' } }
          else if (run && !T.hold) { run.progress = Math.min(1, run.progress + (T.step || 0.25)); run.elapsed += 2000; run.stage = run.kind === 'film' ? 'film' : 'write'
            if (run.progress >= 1) { run.state = run.fail ? 'failed' : 'done'; run.stage = 'done'
              if (run.fail) run.error = { code: 'source_offline', message: 'Crossing.mp4 was offline' }
              else run.result = { folder: (run.folder ? run.folder + '/' : 'output/') /* maintainer review: the backend's default is the project output folder (p5d-frm) */ + run.name + '-' + run.kind + '-20261022-120000', files: run.kind === 'film' ? { film: run.name + '.mp4', 'audio:mix': 'audio/mix.wav' } : { [run.kind]: run.name + '.' + run.kind }, media_files: 9, total_frames: run.frames,
                verification: run.kind === 'film' || run.kind === 'edl' ? null : { ok: true, storyline_clips: 12, music_clips: 1, moving_media_checked: 9 }, warnings: [],
                audio: run.kind === 'film' ? { loudness: { before: { integrated_lufs: -18.9, true_peak_dbtp: -6.2 }, after: { integrated_lufs: run.lufs === null ? -18.9 : run.lufs, true_peak_dbtp: -1.5, lra_lu: 7.9 } } } : null,
                master: run.quality === 'prores_4444' ? { codec: 'prores', profile: '4444', pix_fmt: 'yuv444p12le', frames: run.frames } : null } } }
          if (!T.jobs.some(j => j.state === 'running')) { const next = T.jobs.find(j => j.state === 'waiting'); if (next) next.state = 'running' }
        }
        if (url === '/projects/timeline/export') {
          if (body.folder && !body.folder.startsWith('C:/Users/artist/renders')) return { error: { code: 'folder_outside_roots', message: "The folder is outside the project's approved folders.", retryable: false, next: '' } }
          const key = JSON.stringify([body.kind, body.quality, body.range, body.folder, body.name, body.loudness])
          const same = T.jobs.find(j => j.key === key && (j.state === 'waiting' || j.state === 'running'))
          if (same) return { schema: 'studio.timeline-export-job/1', ...snap(same) }
          T.number += 1
          const name = (body.name || 'Cut 1').replace(/[^A-Za-z0-9._-]+/g, '-')
          const j = { key, job_id: 'tlexp_' + String(T.number).repeat(32).slice(0, 32), kind: body.kind, quality: body.quality, number: T.number, state: T.jobs.some(x => x.state === 'running' || x.state === 'waiting') ? 'waiting' : 'running', progress: 0, stage: '', elapsed: 0,
            label: (body.name || 'Cut 1') + ' · ' + body.kind + (body.kind === 'film' ? ' · ' + body.quality : ''), name, folder: body.folder, frames: body.range ? body.range.out_frame - body.range.in_frame : 314, fail: Boolean(T.failNext), lufs: body.loudness ? body.loudness.target_lufs : null }
          T.failNext = false
          T.jobs.push(j)
          return { schema: 'studio.timeline-export-job/1', ...snap(j) }
        }
        if (url === '/projects/timeline/export/queue') {
          if (body.action === 'remove') { const j = T.jobs.find(x => x.job_id === body.job_id); if (!j || j.state !== 'waiting') return { error: { code: 'not_waiting', message: 'only a waiting job can be removed' } }; T.jobs = T.jobs.filter(x => x !== j) }
          if (body.action === 'clear_finished') T.jobs = T.jobs.filter(x => x.state === 'waiting' || x.state === 'running')
          tick()
          const waiting = T.jobs.filter(j => j.state === 'waiting')
          return { schema: 'studio.timeline-export-queue/1', action: body.action || 'list', jobs: T.jobs.map(j => ({ ...snap(j), position: j.state === 'waiting' ? waiting.indexOf(j) + 1 : null })), running: (T.jobs.find(j => j.state === 'running') || {}).job_id || null, waiting: waiting.length }
        }
        if (url === '/projects/timeline/export/cancel' && T.deferCancel) { const j = T.jobs.find(x => x.job_id === body.job_id); if (j) j.stopAsked = true; return { schema: 'studio.timeline-export-job/1', ...(j ? snap(j) : {}) } } // w28-fix CUT-181: the backend answers the snapshot (still running) and the job stops at its next cancel check
        if (url === '/projects/timeline/export/cancel') { const j = T.jobs.find(x => x.job_id === body.job_id); if (j) { j.state = 'cancelled'; j.error = { code: 'cancelled', message: 'The export was cancelled.' } }; return { schema: 'studio.timeline-export-job/1', ...(j ? snap(j) : {}) } }
        if (url === '/projects/timeline/export/reveal') { T.revealed.push(body.job_id); return { ok: true, job_id: body.job_id, shown: true } }
        if (url === '/projects/timeline/export/status') { const j = T.jobs.find(x => x.job_id === body.job_id); return j ? snap(j) : { error: { code: 'job_unknown', message: 'Export job is unknown' } } }
      }
      if (T && url === '/media/feed/poster') return { error: { code: 'no', message: 'no poster' } }
      return base(url, opts)
    }
  }
  const boot = async vp => {
    PL.frame = vp.width === 496 ? { w: 496, h: vp.height } : null
    await page.setViewportSize(vp.width === 496 ? { width: 496 + 960, height: vp.height } : vp)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false
    await PL.install('full', { before: [FAKE] })
    await page.evaluate(state => { window.__tl = { revision: 4, state, exports: [], checks: [], jobs: [], number: 0, revealed: [], footage: [], applies: [], offline: null }; window.__picked = ['C:/Users/artist/renders/deliveries']; window.hermesDesktop = Object.assign(window.hermesDesktop || {}, { selectPaths: async () => window.__picked }) }, ST)
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 912 }) }, PROJECT)
    await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"]', { timeout: 8000 })
    await page.waitForTimeout(400)
  }
  let cutCount = null, agentCut = null // w39-regress: the clip count as the Cut inspector head names it and as Hermes reads it (on the Cut page, before Deliver opens)
  const open = async () => {
    await page.waitForFunction(() => Boolean(window.__w39cut && 'clip_count' in window.__w39cut), null, { timeout: 6000 }).catch(() => {})
    cutCount = await page.evaluate(() => { const e = document.querySelector('[data-testid="tl-insp-cut-head"] .fw-ins-meta'); return e ? e.textContent : null })
    agentCut = await page.evaluate(() => { const cut = window.__w39cut; return cut ? { clip_count: cut.clip_count, sound_count: cut.sound_count, song: cut.song } : null })
    await page.click(TL + '[data-testid="tl-lanes"]', { position: { x: 30, y: 10 } })
    await page.keyboard.press('Control+m')
    await page.waitForSelector(D + '[data-testid="tl-deliver-check"][data-state]:not([data-state="running"])', { timeout: 5000 }).catch(() => {})
    await page.waitForTimeout(200)
  }
  const geo = () => page.evaluate(s => {
    const d = document.querySelector(s.trim()); if (!d) return null
    const r = e => { if (!e) return null; const b = e.getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height), r: Math.round(b.right), b: Math.round(b.bottom) } }
    const q = sel => d.querySelector(sel), t = sel => { const e = q(sel); return e ? e.textContent : '' }
    const shown = e => e && e.getClientRects().length > 0
    const btns = [...d.querySelectorAll('button,select,input')].filter(shown).map(b => ({ t: (b.getAttribute('aria-label') || b.textContent || '').trim().slice(0, 24), h: Math.round(b.getBoundingClientRect().height), radius: parseFloat(getComputedStyle(b).borderTopLeftRadius), primary: b.classList.contains('fw-btn-primary') }))
    const texts = [...d.querySelectorAll('*')].filter(e => e.tagName !== 'STYLE' && shown(e) && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()))
    const sizes = [...new Set(texts.map(e => parseFloat(getComputedStyle(e).fontSize)))].sort((a, b) => a - b)
    const words = d.innerText
    const jobs = [...d.querySelectorAll('[data-testid="tl-deliver-job"]')].map(j => ({ n: j.dataset.number, st: j.dataset.state, mark: j.dataset.mark === '1', title: (j.querySelector('.tldq-title') || {}).textContent, status: (j.querySelector('.tldq-status') || j.querySelector('.tldq-state') || {}).textContent || '', word: (j.querySelector('.tldq-state') || {}).textContent || '' /* w16-dlv CUT-070: one state word per row */, bar: (j.querySelector('[role="progressbar"]') || { getAttribute: () => null }).getAttribute('aria-valuenow'), btns: [...j.querySelectorAll('button')].map(b => b.dataset.testid), h: Math.round(j.getBoundingClientRect().height) }))
    const opts = [...(q('[data-testid="tl-deliver-format"]') || { querySelectorAll: () => [] }).querySelectorAll('optgroup')].map(g => g.label + ': ' + [...g.querySelectorAll('option')].map(o => o.textContent).join(' | '))
    const host = d.parentElement.getBoundingClientRect()
    return { layout: d.dataset.layout, box: r(d), host: { w: Math.round(host.width), h: Math.round(host.height) }, set: r(q('[data-testid="tl-deliver-settings"]')), mid: r(q('[data-testid="tl-deliver-mid"]')), queue: r(q('[data-testid="tl-deliver-queue"]')),
      viewer: r(q('.tldp-viewer')), renderbar: r(q('[data-testid="tl-deliver-renderbar"]')), tracks: r(q('[data-testid="tl-deliver-tracks"]')), go: r(q('[data-testid="tl-deliver-go"]')), folder: r(q('[data-testid="tl-deliver-folder"]')), summary: r(q('[data-testid="tl-deliver-summary"]')), tabs: r(q('[data-testid="tl-deliver-tabs"]')),
      goDisabled: q('[data-testid="tl-deliver-go"]') ? q('[data-testid="tl-deliver-go"]').disabled : null, format: q('[data-testid="tl-deliver-format"]') ? q('[data-testid="tl-deliver-format"]').value : '', opts, codecOpts: [...d.querySelectorAll('[data-testid="tl-deliver-codec"] option')].map(o => o.textContent), quality: [...d.querySelectorAll('[data-testid="tl-deliver-quality"] option')].map(o => o.textContent),
      res: t('[data-testid="tl-deliver-res"] .fw-ins-val-t'), fps: t('[data-testid="tl-deliver-fps-rate"] .fw-ins-val-t'), lockIcons: d.querySelectorAll('[data-locked="true"] .fw-ins-lock svg').length /* w16-dlv: PropValue locked */, check: [...d.querySelectorAll('[data-testid="tl-deliver-check"] li')].map(e => e.dataset.sev + ':' + e.textContent), /* w39-p2-wins item 3: a warning mark is the svg alert glyph, never a typed '!' */ marks: [...d.querySelectorAll('[data-testid="tl-deliver-check"] .tld-mark.is-warn, [data-testid="tl-deliver-check-open"] .tld-mark.is-warn')].map(m => (m.querySelector('svg.fw-ic') && m.querySelector('svg.fw-ic').innerHTML.includes('M10.3 4.2') ? 'alert' : 'none') + ':' + m.textContent), checkState: (q('[data-testid="tl-deliver-check"]') || { dataset: {} }).dataset.state, checkBtn: t('[data-testid="tl-deliver-check-open"]'),
      writes: /* w17-pcut CUT-107: Writes is a list (file rows, then the into row); the same text, comma-joined files */ [[...d.querySelectorAll('[data-testid="tl-deliver-wfile"]')].map(e => e.textContent).join(', '), ...[...d.querySelectorAll('[data-testid="tl-deliver-writes"] > span')].map(e => e.textContent)].filter(Boolean).join(' '), files: [...d.querySelectorAll('[data-testid="tl-deliver-files"] li')].map(e => e.textContent), range: t('[data-testid="tl-deliver-range-text"]'), dur: t('[data-testid="tl-deliver-dur"]'), cutinfo: t('[data-testid="tl-deliver-cutinfo"]'), cut: q('[data-testid="tl-deliver-cut"]') ? q('[data-testid="tl-deliver-cut"]').value : '',
      /* Design change w35-ui D (GEM-229): In / Out from the read-only line */ inTc: ((/^In (\S+)/.exec(t('[data-testid="tl-deliver-range-line"]') || '')) || [])[1] || null, outTc: ((/· Out (\S+)/.exec(t('[data-testid="tl-deliver-range-line"]') || '')) || [])[1] || null, note: t('[data-testid="tl-deliver-note"]'), blocked: t('[data-testid="tl-deliver-blocked"]'), count: t('[data-testid="tl-deliver-queue-count"]'),
      foot: t('.tldq-foot'), jobs, btns, sizes, primaries: btns.filter(b => b.primary).length, banned: /Generating|queued|\bpane\b/i.test(words), media: Boolean(document.querySelector('[data-testid="media-column"]:not([hidden])') && document.querySelector('[data-testid="media-column"]').getClientRects().length),
      dimL: r(q('[data-testid="tl-deliver-dim-l"]')), dimR: r(q('[data-testid="tl-deliver-dim-r"]')), inLine: r(q('[data-testid="tl-deliver-in-line"]')), outLine: r(q('[data-testid="tl-deliver-out-line"]')), lanes: r(q('[data-testid="tl-lanes"]')),
      heads: (q('[data-testid="tl-deliver-strip"] .tlv-tracks') || { dataset: {} }).dataset.rows ? q('[data-testid="tl-deliver-strip"] .tlv-tracks').dataset.rows.split(' ').filter(k => k !== 'ruler').map(k => k === 'markers' ? 'Markers' : k === 'music' ? 'Music' : k.replace(/^track:/, '')) : [], /* p12-cut: the read-only strip has no heads; its rows by key */ names: [...document.querySelectorAll('[data-slot="timeline"] [data-testid="tl-deliver-strip"] [data-testid="tl-ro-names"] .tlv-roname')].filter(e => e.dataset.row !== 'ruler').map(e => e.textContent), tiles: JSON.parse((q('[data-testid="tl-canvas"]') || { dataset: {} }).dataset.tiles || '[]') }
  }, D)
  const sent = () => page.evaluate(() => window.__tl.exports.filter(e => e.url === '/projects/timeline/export').map(e => e.body))
  const waitJobs = fn => page.waitForFunction(([s, f]) => { const js = [...document.querySelectorAll(s + '[data-testid="tl-deliver-job"]')].map(j => j.dataset.state); return new Function('js', 'return ' + f)(js) }, [D, fn], { timeout: 8000 }).catch(() => {})
  const strip = b => { const c = JSON.parse(JSON.stringify(b)); delete c.document; return c }
  const sel = async (testid, value) => { await page.selectOption(D + `[data-testid="${testid}"]`, value); await page.waitForTimeout(80) }
  const recorded = []
  let pageOk = true

  for (const vp of [{ width: 1600, height: 1000 }, { width: 496, height: 790 }]) {
    const W = vp.width
    await boot(vp)
    await open()
    // Design change w39-face 1 (not a weakened check): inspect list content only after disclosure.
    if (W === 1600) await page.click(D + '[data-testid="tl-deliver-writes-sec"] button[aria-expanded="false"]')
    let g = await geo()
    const isPage = Boolean(g && g.set && g.mid && g.queue)
    PL.step(isPage, `TLD ${W}: Ctrl+M opens the Deliver page with Render settings, the cut and the Render queue ${JSON.stringify(g && { layout: g.layout, set: g.set, mid: g.mid, queue: g.queue })}`)
    if (!isPage) { pageOk = false; break } // the old sheet: nothing further to measure
    // 0. The page: three columns at 1600 (settings · cut · queue), one column at 496; no Media column, no inspector.
    if (W === 1600) {
      PL.step(g && g.layout === 'wide' && g.set.x < g.mid.x && g.mid.r <= g.queue.x + 1 && g.set.w >= 260 && g.queue.w >= 260 && g.mid.w >= 600 && !g.media && Math.abs(g.box.w - g.host.w) <= 1 && Math.abs(g.box.h - g.host.h) <= 1,
        `TLD ${W}: Deliver is a page: Render settings left (${g && g.set.w} px), the cut in the middle (${g && g.mid.w} px), the Render queue right (${g && g.queue.w} px), filling the page (${g && g.box.w}x${g && g.box.h} of ${g && g.host.w}x${g && g.host.h}); no Media column`)
    } else {
      PL.step(g && g.layout === 'compact' && g.viewer.y < g.renderbar.y && g.renderbar.y < g.tracks.y && g.tracks.b <= g.summary.y + 1 && g.summary.b <= g.folder.y + 1 && g.folder.b <= g.go.y + 1 && g.go.b <= g.queue.y + 1 && JSON.stringify(g.heads) === '["V1","Music"]' && JSON.stringify(g.names) === JSON.stringify(g.heads) /* p12-cutb: no empty Markers band (the sample cut has no markers); the plain name column reads the same rows */,
        `TLD ${W}: one column in the board's order: viewer (y ${g && g.viewer.y}), range (${g && g.renderbar.y}), cut V1 + Music (${g && g.tracks.y}, rows ${JSON.stringify(g && g.heads)}), settings in one row (${g && g.summary.y}), folder (${g && g.folder.y}), button (${g && g.go.y}), queue (${g && g.queue.y})`)
    }
    // 1. Render settings (E7-pro): Format groups Movie · Timeline, Codec + Quality for movies, locked resolution and rate with origin.
    if (W === 1600) {
      PL.step(JSON.stringify(g.opts) === '["Movie: MP4 | Film master (MOV)","Timeline: FCPXML 1.9 | FCP 7 XML | OpenTimelineIO | EDL (CMX 3600)"]' && g.format === 'mp4' && JSON.stringify(g.codecOpts) === '["H.264"]' && JSON.stringify(g.quality) === '["CRF 18","Lossless (QP 0)"]' && g.res === '1280 × 704 · timeline' && g.fps === '24 fps · timeline' && g.lockIcons >= 2,
        `TLD ${W}: Format groups Movie / Timeline ${JSON.stringify(g.opts)}; MP4 with Codec ${JSON.stringify(g.codecOpts)} and Quality ${JSON.stringify(g.quality)}; Resolution "${g.res}" and Frame rate "${g.fps}" locked from the timeline (${g.lockIcons} locks)`)
      // Lane w7-export: each timeline format says what it keeps of a speed ramp or hold (as curve_warnings).
      const curveTips = await page.evaluate(s => Object.fromEntries([...document.querySelectorAll(s + '[data-testid="tl-deliver-format"] option')].map(o => [o.value, o.title])), D)
      PL.step(curveTips.fcpxml === 'Speed ramps and holds: exact' && curveTips.fcp7 === 'Speed ramps and holds: exact' && /^Speed ramps: average speed/.test(curveTips.otio) && curveTips.otio === curveTips.edl && !curveTips.mp4 && !curveTips.mov,
        `TLD ${W}: the timeline formats say what they keep of a speed ramp (FCPXML / FCP 7 exact, OTIO / EDL average) ${JSON.stringify(curveTips)}`)
      await sel('tl-deliver-format', 'mov'); g = await geo()
      // w14-dlv (BCK-036): the Apple ProRes family in Apple's order, each tooltip naming the encoder.
      const codecTips = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="tl-deliver-codec"] option')].map(o => o.title), D)
      PL.step(JSON.stringify(g.codecOpts) === '["Apple ProRes 422 Proxy","Apple ProRes 422 LT","Apple ProRes 422","Apple ProRes 422 HQ","Apple ProRes 4444","Apple ProRes 4444 XQ","Avid DNxHR HQX"]' && codecTips.slice(0, 6).every((t, i) => t === g.codecOpts[i] + ' · FFmpeg prores_ks') && g.quality.length === 0 && /Cut-1\.mov/.test(g.writes), `TLD ${W}: Film master offers the ProRes family + DNxHR HQX (${JSON.stringify(g.codecOpts)}, tips ${JSON.stringify(codecTips)}), no CRF, writes "${g.writes}"`)
      await sel('tl-deliver-format', 'fcpxml'); await page.click(D + '[data-testid="tl-deliver-tab-file"]'); await page.waitForTimeout(60); g = await geo()
      PL.step(JSON.stringify(g.files) === '["Cut-1.fcpxml","Cut-1.edl","Cut-1-V2.edl","Cut-1-clips.csv","Cut-1-markers.csv","media/ (13 takes)","README.txt","manifest.json"]' && g.check.some(c => /^warn:.*1 clip at 48 fps stays native/.test(c)),
        `TLD ${W}: FCPXML, tab File lists what the package writes ${JSON.stringify(g.files)}; the 48 fps take "stays native" ${JSON.stringify(g.check)}`)
      await page.click(D + '[data-testid="tl-deliver-tab-video"]'); await sel('tl-deliver-format', 'mp4'); await page.click(D + '[data-testid="tl-deliver-tab-audio"]'); await sel('tl-deliver-loud', 'custom')
      await page.fill(D + '[data-testid="tl-deliver-lufs"] input', '-20'); await page.fill(D + '[data-testid="tl-deliver-ceiling"] input', '-2'); await page.waitForTimeout(80)
      const au = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="tl-deliver-loud"] option')].map(o => o.textContent), D)
      PL.step(JSON.stringify(au) === '["Off","−14 LUFS","−16 LUFS","−23 LUFS","Custom"]', `TLD ${W}: Audio: loudness target off / −14 / −16 / −23 / custom ${JSON.stringify(au)}, true-peak ceiling`)
      // w14-dlv (CUT-069, EBU R128 LRA, Resolve Fairlight loudness): a Loudness range setting, 11 LU by default, Off keeps the mix's range.
      const lra = await page.evaluate(s => { const e = document.querySelector(s + '[data-testid="tl-deliver-lra"]'); const lab = e && e.closest('.fw-prow') && e.closest('.fw-prow').firstElementChild /* w16-dlv: PropRow */; return e ? { label: lab ? lab.textContent : '', clipped: lab ? lab.scrollWidth > lab.clientWidth : true, value: e.value, opts: [...e.options].map(o => o.textContent), disabled: e.disabled, h: Math.round(e.getBoundingClientRect().height) } : null }, D)
      PL.step(lra && lra.label === 'LRA' && !lra.clipped && lra.value === '11' && JSON.stringify(lra.opts) === '["Off","7 LU","11 LU","15 LU","20 LU"]' && !lra.disabled && lra.h >= 24, `TLD ${W}: Audio: Loudness range ${JSON.stringify(lra)}`)
      // Reset brings every setting back (resettable); then Name + Lossless for the next steps.
      const lufsSet = await page.evaluate(s => document.querySelector(s + '[data-testid="tl-deliver-lufs"] input').value, D)
      await page.click(D + '[data-testid="tl-deliver-reset"]'); await page.waitForTimeout(80)
      const loudAfter = await page.evaluate(s => document.querySelector(s + '[data-testid="tl-deliver-loud"]').value, D)
      await page.click(D + '[data-testid="tl-deliver-tab-video"]'); await page.waitForTimeout(60)
      const rs = { lufsSet, loud: loudAfter, fmt: await page.evaluate(s => document.querySelector(s + '[data-testid="tl-deliver-format"]').value, D) }
      PL.step(rs.lufsSet === '-20' && rs.loud === '-14' && rs.fmt === 'mp4', `TLD ${W}: Reset returns the settings to MP4 · −14 LUFS ${JSON.stringify(rs)}`)
      g = await geo()
      PL.step(g.check.length === 3 && g.marks.length === 2 && g.marks.every(m => m === 'alert:') && /^ok:All 14 sources online/.test(g.check[0]) && /^warn:1 clip at 48 fps on a 24 fps cut/.test(g.check[1]) && /^warn:Picture ends 01:00:13:01 · song 01:00:29:2316 s 22 f black after the pictureRange: picture$/ /* w17-pcut CUT-120: last frames, frame-exact length */.test(g.check[2]) /* p6-cut decision 13: the fixture's song outlasts the picture, so the black-tail fact row is the third row; p8-cut CUT-102: it names the black's length (720 - 314 = 406 f = 16.9 s, to the second 17 s) */ && /^Cut-1\.mp4, manifest\.json/.test(g.writes) && /into output\/Cut-1-film-\d{8}-\d{6}$/.test(g.writes) /* p5e-cut item 4: the resolved name (backend stamp), no <date-time> token */ /* maintainer review, spec change (Project decision 2, p5d-frm): Deliver's default Location is the project output folder (was: exports/timeline) */ && g.range === 'Entire timeline · 01:00:00:00 – 01:00:29:23' /* w17-pcut CUT-120: the last frame; the length once in the render bar */ /* p5e-cut item 3: the timeline end = the song's end (720 f), as Resolve */,
        `TLD ${W}: Check before render ${JSON.stringify(g.check)}, warning marks are the alert glyph ${JSON.stringify(g.marks)}; Writes "${g.writes}"; range "${g.range}"`)
    } else {
      PL.step(/^MP4 · H\.264 CRF 18 · 1280 × 704 · 24 fps/.test(await page.textContent(D + '[data-testid="tl-deliver-summary"]')) && /^2 warnings$/.test(g.checkBtn.trim()) && g.marks.length === 1 && g.marks.every(m => m === 'alert:') /* p6-cut decision 13: + the black-tail row */, `TLD ${W}: settings in one row "${await page.textContent(D + '[data-testid="tl-deliver-summary"]')}"; the check folds into "${g.checkBtn}" behind the alert glyph ${JSON.stringify(g.marks)}`)
    }
    // 2. Middle: cut selector, viewer, transport, render bar; IN / OUT typed or set with I / O; outside dimmed.
    await page.evaluate(() => document.querySelector('[data-slot="timeline"] [data-testid="tl-deliver"] [data-testid="tl-frame"]').__timelineEngine.seek(30)); await page.waitForTimeout(80)
    await page.click(D + '[data-testid="tl-deliver-tc"]'); await page.keyboard.press('i')
    await page.evaluate(() => document.querySelector('[data-slot="timeline"] [data-testid="tl-deliver"] [data-testid="tl-frame"]').__timelineEngine.seek(89)); await page.waitForTimeout(80)
    await page.keyboard.press('o'); await page.waitForTimeout(80)
    await /* Design change w35-ui D (GEM-229, not a weakened check): the render range is one select */ page.selectOption(D + '[data-testid="tl-deliver-range"]', 'marks'); await page.waitForTimeout(400)
    g = await geo()
    const lastCheck = await page.evaluate(() => window.__tl.checks[window.__tl.checks.length - 1])
    const headInfo = await page.evaluate(s => { const h = document.querySelector(s + '.tldp-cuthead'); const sum = document.querySelector(s + '[data-testid="tl-deliver-summary"]'); return { el: Boolean(document.querySelector(s + '[data-testid="tl-deliver-cutinfo"]')), text: h ? h.innerText.replace(/\s+/g, ' ').trim() : 'NO HEAD', summary: sum ? sum.textContent : '' } }, D)
    PL.step(g.cut === 'tl_1' && /* Changed by w39-regress: since 3256a2c1 (w35-ui item 3, GEM-225, maintainer review) the Deliver head no longer repeats "24 fps · 1280 × 704 · 13 clips + song". The head must not carry it (no cutinfo element, no fps / size / count text), and each fact is asserted where it now stands: rate and size in Render settings (read on the wide layout above: Resolution / Frame rate rows), the count in the Cut inspector head (wide) and in the state Hermes reads (cut.clip_count / sound_count / song, both widths); at 496 rate and size stand in the one-row settings summary. */ g.cutinfo === '' && !headInfo.el && !/\bfps\b|\d+\s*×\s*\d+|clips?\b|\bsong\b/.test(headInfo.text) && JSON.stringify(agentCut) === '{"clip_count":13,"sound_count":0,"song":true}' && (W === 496 ? /· 1280 × 704 · 24 fps/.test(headInfo.summary) : (cutCount === '13 clips + song' && g.res === '1280 × 704 · timeline' && g.fps === '24 fps · timeline')) && g.range === 'IN – OUT · 01:00:01:06 – 01:00:03:17' && g.dur === 'Duration 00:00:02:12' /* Design change w35-ui D (GEM-229): the length as timecode in the In–Out line */ /* w17-pcut CUT-120: OUT = last frame = the OUT field; length once, frame-exact */ && JSON.stringify(lastCheck.range) === '{"in_frame":30,"out_frame":90}' && (W === 496 || (g.inTc === '01:00:01:06' && g.outTc === '01:00:03:17')),
      `TLD ${W}: cut selector "${g.cut}", the Deliver head names no rate / size / count (${JSON.stringify(headInfo)}; the Cut inspector reads ${JSON.stringify(cutCount)}, Hermes reads ${JSON.stringify(agentCut)}, Render settings "${g.res}" / "${g.fps}"); I at 30 and O at 89 give "${g.range}" / "${g.dur}" and the check reads that range ${JSON.stringify(lastCheck.range)}${W === 496 ? '' : `; IN ${g.inTc} OUT ${g.outTc}`}`)
    const ex = await page.evaluate(s => { const c = document.querySelector(s + '[data-testid="tl-canvas"]'); const lanes = document.querySelector(s + '[data-testid="tl-lanes"]'); return { ppf: Number(lanes.dataset.ppf), start: Number(lanes.dataset.start) } }, D)
    const inX = g.lanes.x + (30 - ex.start) * ex.ppf, outX = g.lanes.x + (90 - ex.start) * ex.ppf
    PL.step(g.dimL && g.dimR && Math.abs(g.dimL.r - inX) <= 2 && Math.abs(g.dimR.x - outX) <= 2 && g.inLine && Math.abs(g.inLine.x - inX) <= 2 && g.outLine && Math.abs(g.outLine.r - outX) <= 2 && g.dimL.h >= g.lanes.h - 16,
      `TLD ${W}: outside IN – OUT is dimmed over every track: left shade ends at ${g.dimL && g.dimL.r} (IN at ${Math.round(inX)}), right starts at ${g.dimR && g.dimR.x} (OUT at ${Math.round(outX)}), ${g.dimL && g.dimL.h} px of ${g.lanes.h}`)
    // Typed IN (wide only): a timecode moves IN.
    if (W === 1600) {
      // Design change w35-ui D (GEM-229, not a weakened check): no typed IN field; IN moves with I at the playhead
      await page.evaluate(() => document.querySelector('[data-slot="timeline"] [data-testid="tl-deliver"] [data-testid="tl-frame"]').__timelineEngine.seek(24)); await page.waitForFunction(([q, t]) => (document.querySelector(q + '[data-testid="tl-deliver-tc"]') || {}).textContent === t, [D, '01:00:01:00'], { timeout: 3000 }).catch(() => {})
      await page.click(D + '[data-testid="tl-deliver-tc"]'); await page.keyboard.press('i'); await page.waitForTimeout(120)
      g = await geo()
      PL.step(g.range === 'IN – OUT · 01:00:01:00 – 01:00:03:17' /* w17-pcut CUT-120 */, `TLD ${W}: IN at 01:00:01:00 (I) sets the range "${g.range}"`)
      await page.evaluate(() => document.querySelector('[data-slot="timeline"] [data-testid="tl-deliver"] [data-testid="tl-frame"]').__timelineEngine.seek(30)); await page.waitForFunction(([q, t]) => (document.querySelector(q + '[data-testid="tl-deliver-tc"]') || {}).textContent === t, [D, '01:00:01:06'], { timeout: 3000 }).catch(() => {})
      await page.click(D + '[data-testid="tl-deliver-tc"]'); await page.keyboard.press('i'); await page.waitForTimeout(120)
      await PL.shot('w3-deliver-page-1600')
    }
    // 3. Queue: Add twice -> Job 1 renders, Job 2 waits ("Waits for Job 1", remove); same settings again -> "already Job 1".
    if (W === 1600) { await sel('tl-deliver-quality', 'lossless'); await page.fill(D + '[data-testid="tl-deliver-name"]', 'Harbour cut'); await page.waitForTimeout(60) }
    await page.evaluate(() => { window.__tl.hold = true })
    await page.click(D + '[data-testid="tl-deliver-go"]'); await page.waitForTimeout(300)
    if (W === 1600) { await sel('tl-deliver-format', 'fcp7') } else { await page.click(D + '[data-testid="tl-deliver-summary"]'); await sel('tl-deliver-format', 'fcp7') }
    await page.click(D + '[data-testid="tl-deliver-go"]'); await page.waitForTimeout(300)
    const goText = await page.textContent(D + '[data-testid="tl-deliver-go"]')
    await page.click(D + '[data-testid="tl-deliver-go"]'); await page.waitForTimeout(300)
    g = await geo()
    let bodies = await sent()
    const b1 = bodies[0], b2 = bodies[1]
    PL.step(g.jobs.length === 2 && g.jobs[0].n === '2' && g.jobs[0].st === 'waiting' && g.jobs[1].st === 'running' && g.jobs[1].btns.includes('tl-deliver-cancel') && g.jobs[0].btns.includes('tl-deliver-remove') && /Waits for Job 1|Waiting/.test(g.jobs[0].status) && /These settings already render as Job 2/.test(g.note) && goText === 'Show Job 2 in the queue' && g.jobs[0].mark && /^1 running · 1 waiting$/.test(g.count) /* w16-dlv CUT-070: the state's own word */ && g.jobs[0].word === 'Waiting' && g.jobs[1].word === 'Running' && (await sent()).length === 2,
      `TLD ${W}: Add to render queue twice: Job 1 renders (Stop), Job 2 waits ("${g.jobs[0] && g.jobs[0].status}", remove); with the same settings the button reads "${goText}" and marks it ("${g.note}", no third request) ${JSON.stringify(g.jobs.map(j => [j.n, j.st, j.title]))} "${g.count}"`)
    const wantTitle = W === 1600 ? 'Job 1 · MP4 · H.264 Lossless' : 'Job 1 · MP4 · H.264 CRF 18'
    PL.step(g.jobs[1].title === wantTitle && g.jobs[0].title === 'Job 2 · FCP 7 XML' && b1.kind === 'film' && b1.quality === (W === 1600 ? 'lossless' : 'review') && JSON.stringify(b1.loudness) === '{"target_lufs":-14,"ceiling_dbtp":-1,"lra_lu":11}' /* w14-dlv CUT-069: the loudness range, 11 LU by default */ && JSON.stringify(b1.range) === '{"in_frame":30,"out_frame":90}' && (W === 496 || b1.name === 'Harbour cut') && b2.kind === 'fcp7' && !('quality' in b2) && !('loudness' in b2) && !('sources' in b1) && b1.document.revision === 4 && JSON.stringify(b1.document.state) === JSON.stringify(ST) && b1.wait_ms === 0,
      `TLD ${W}: the queue names format and codec ("${g.jobs[1].title}", "${g.jobs[0].title}"); the requests are the agent's bodies ${JSON.stringify([strip(b1), strip(b2)])}`)
    if (W === 1600) { recorded.push({ name: 'film-lossless', body: strip(b1) }, { name: 'inout-fcp7', body: strip(b2) }); await PL.shot('w3-deliver-queue-1600') }
    // Remove the waiting job; then the running one finishes (done: check, LUFS / dBTP, Show in folder).
    await page.click(D + '[data-testid="tl-deliver-job"][data-state="waiting"] [data-testid="tl-deliver-remove"]'); await page.waitForTimeout(300)
    const afterRemove = (await geo()).jobs.length
    await page.evaluate(() => { window.__tl.hold = false })
    await waitJobs("js.length === 1 && js[0] === 'done'")
    g = await geo()
    const done = g.jobs[0]
    // Changed by w22-cut (CUT-006 polish): a card's details (loudness, folder, sound files, warnings, file check) open on its chevron.
    await page.$$eval(D + '[data-testid="tl-deliver-details"]', bs => bs.forEach(b => { if (b.getAttribute('aria-expanded') === 'false') b.click() })).catch(() => {})
    const dl = await page.evaluate(s => ({ loud: (document.querySelector(s + '[data-testid="tl-deliver-loudness"]') || {}).textContent || '', out: (document.querySelector(s + '[data-testid="tl-deliver-out"]') || {}).textContent || '', verified: (document.querySelector(s + '[data-testid="tl-deliver-verified"]') || {}).textContent || '' }), D)
    PL.step(afterRemove === 1 && done && done.st === 'done' && done.btns.includes('tl-deliver-reveal') && (W === 496 || (dl.loud === '−18.9 LUFS → −14.0 LUFS · −1.5 dBTP · LRA 7.9 LU' /* w14-dlv CUT-069: the measured LRA beside the loudness */ && /^60 frames, all counted$/.test(dl.verified) && (/^output\/Harbour-cut-film-/.test(dl.out)) /* maintainer review, spec change (p5d-frm): default = the project output folder */)),
      `TLD ${W}: remove takes the waiting job out (${afterRemove} left); the done job shows its check "${dl.verified}", measured "${dl.loud}", folder "${dl.out}" and Show in folder`)
    await page.click(D + '[data-testid="tl-deliver-reveal"]'); await page.waitForTimeout(150)
    const rv = await page.evaluate(() => window.__tl.revealed)
    PL.step(rv.length === 1 && rv[0] === 'tlexp_' + '1'.repeat(32), `TLD ${W}: Show in folder asks /export/reveal for the job (${JSON.stringify(rv)})`)
    // A failed job (offline during the render): reason, Render again, Locate…; Stop on a running one; Clear finished.
    await page.evaluate(() => { window.__tl.failNext = true })
    if (W === 1600) await sel('tl-deliver-format', 'otio'); else await sel('tl-deliver-format', 'otio')
    await page.click(D + '[data-testid="tl-deliver-go"]')
    await waitJobs("js.includes('failed')")
    g = await geo()
    const failed = g.jobs.find(j => j.st === 'failed')
    PL.step(failed && failed.word === 'Failed' /* w16-dlv CUT-070 */ && (W === 496 ? failed.status === 'Failed' : /^Crossing\.mp4 was offline/.test(failed.status) && failed.btns.includes('tl-deliver-again') && failed.btns.includes('tl-deliver-row-locate')) && failed.title === 'Job 3 · OpenTimelineIO',
      `TLD ${W}: a failed job says why "${failed && failed.status}" with ${JSON.stringify(failed && failed.btns)}`)
    if (W === 1600) {
      await page.evaluate(() => { window.__tl.hold = true })
      await page.click(D + '[data-testid="tl-deliver-again"]'); await page.waitForTimeout(400)
      const again = (await sent()).slice(-1)[0]
      await page.click(D + '[data-testid="tl-deliver-job"][data-state="running"] [data-testid="tl-deliver-cancel"]'); await page.waitForTimeout(400)
      g = await geo()
      PL.step(again.kind === 'otio' && g.jobs.some(j => j.st === 'cancelled' && j.word === 'Cancelled' && j.status === 'Nothing kept') /* p12-cut: GEM-058 state word Cancelled; w16-dlv CUT-070: the word once, the detail below */ && g.count === '1 done · 1 failed · 1 cancelled' /* each state counted apart, a cancelled job never as failed */ && (await page.evaluate(() => window.__tl.exports.filter(e => e.url.endsWith('/cancel')).length)) === 1,
        `TLD ${W}: Render again sends the job's own body (${again.kind}); Stop cancels the running job ${JSON.stringify(g.jobs.map(j => [j.n, j.st]))}`)
      await page.evaluate(() => { window.__tl.hold = false })
      await PL.shot('w3-deliver-states-1600')
    }
    await page.click(D + '[data-testid="tl-deliver-clear"]'); await page.waitForTimeout(300)
    g = await geo()
    PL.step(g.jobs.length === 0 && g.foot === '' /* p5e-cut item 4: no queue prose, Clear finished gone with nothing finished */ && !(await page.locator(D + '[data-testid="tl-deliver-clear"]').count()) && (await page.evaluate(() => window.__tl.exports.filter(e => e.url.endsWith('/queue') && e.body.action === 'clear_finished').length)) === 1,
      `TLD ${W}: Clear finished empties the finished jobs (${g.jobs.length} left); footer "${g.foot}"`)
    // A phone clip (variable frame rate) is named by the check, never hidden.
    await page.evaluate(() => { window.__tl.vfr = true; window.__tl.revision += 1 }); await page.evaluate(() => window.__emit && window.__emit('timeline.changed', {}))
    await page.waitForFunction(s => /variable frame rate/.test((document.querySelector(s + '[data-testid="tl-deliver-check"]') || {}).textContent || '') || /2 warnings/.test((document.querySelector(s + '[data-testid="tl-deliver-check"]') || {}).textContent || ''), D, { timeout: 9000 }).catch(() => {})
    g = await geo()
    PL.step(W === 496 ? /2 warnings/.test(g.checkBtn) : g.check.some(c => /^warn:1 clip with a variable frame rate, conformed by frame at 29\.97 fps\.$/.test(c)), `TLD ${W}: a phone clip with a variable frame rate is a warning of the check ${JSON.stringify(W === 496 ? g.checkBtn : g.check)}`)
    await page.evaluate(() => { window.__tl.vfr = false })
    if (W === 496) {
      // Item 4: the queue is one line per job at 496 (title left, state right).
      await page.evaluate(() => { window.__tl.hold = true })
      await sel('tl-deliver-format', 'edl'); await page.click(D + '[data-testid="tl-deliver-go"]'); await page.waitForTimeout(250)
      await sel('tl-deliver-format', 'fcpxml'); await page.click(D + '[data-testid="tl-deliver-go"]'); await page.waitForTimeout(400)
      g = await geo()
      PL.step(g.jobs.length === 2 && g.jobs.every(j => j.h <= 32) && JSON.stringify(g.jobs.map(j => j.status)) === '["Waiting","Running"]' && g.jobs[1].bar === '0' && g.jobs[0].bar === null /* w16-dlv CUT-070: the state word; the progress (0 %) is the running row's bar */, `TLD ${W}: the queue is one line per job (${JSON.stringify(g.jobs.map(j => [j.title, j.status, j.h + ' px']))})`)
      await PL.shot('w3-deliver-queue-496')
      await page.click(D + '[data-testid="tl-deliver-job"][data-state="running"] [data-testid="tl-deliver-cancel"]').catch(() => {})
      await page.click(D + '[data-testid="tl-deliver-job"][data-state="waiting"] [data-testid="tl-deliver-remove"]').catch(() => {})
      await page.evaluate(() => { window.__tl.hold = false }); await page.waitForTimeout(300)
      await page.click(D + '[data-testid="tl-deliver-clear"]').catch(() => {}); await page.waitForTimeout(300)
    }
    // 4. Offline: the clip is hatched red, the check blocks the button, Locate… relinks (footage/add + swap_take), then it is free.
    await page.evaluate(() => { window.__tl.offline = 'studio:00000003-0000-4000-8000-000000000003'; window.__tl.revision += 1 })
    await page.evaluate(() => window.__emit && window.__emit('timeline.changed', {}))
    await page.waitForFunction(s => { const c = document.querySelector(s + '[data-testid="tl-deliver-check"]'); return c && c.dataset.state === 'blocked' }, D, { timeout: 9000 }).catch(() => {})
    g = await geo()
    const offTile = g.tiles.find(t => t.id === 'c_3')
    const red = await page.evaluate(s => { const c = document.querySelector(s + '[data-testid="tl-canvas"]'); const t = JSON.parse(c.dataset.tiles).find(x => x.id === 'c_3'); const other = JSON.parse(c.dataset.tiles).find(x => x.id === 'c_2'); const ctx = c.getContext('2d'); const d = window.devicePixelRatio || 1
      const count = (tile, y) => { let n = 0; for (let i = 2; i < tile.w - 2; i++) { const p = ctx.getImageData(Math.round((tile.x + i) * d), Math.round(y * d), 1, 1).data; if (p[0] > 150 && p[0] > p[1] + 60) n++ } return n }
      const rows = [0.45, 0.6, 0.75].map(f => t.y + 4 + f * 40)
      return { off: rows.map(y => count(t, y)), online: rows.map(y => count(other, y)), w: t.w } }, D)
    // Changed by w24-rest (maintainer review: the strip keeps the whole cut in view, the 496 clip is ~24 px wide): the hatch is a
    // line every 10 px, so some row counts >= one hit per 10 px of the clip's inner width (= the old >= 3 at >= 40 px).
    const hatchMin = Math.max(2, Math.min(3, Math.floor((red.w - 4) / 10)))
    // Design change w35-ui 14 (not a weakened check): the offline row names its clip after the fact (" · Take 2", critic run 2 #11)
    PL.step(g.goDisabled === true && /^Offline: 1 picture clip\.( · [^·]+)?$/.test(g.blocked) && g.check.some(c => /^block:×Offline: 1 picture clip\.( · [^·]+)?Locate…$/.test(c)) && (await page.evaluate(s => { const b = [...document.querySelectorAll(s + '[data-testid="tl-deliver-blocked"]')], go = document.querySelector(s + '[data-testid="tl-deliver-go"]'); return b.length === 1 && Boolean(b[0].closest('[data-testid="tl-deliver-check"]')) && !b[0].classList.contains('fw-sr') && go.getAttribute('aria-describedby') === b[0].id && (s => s.split('Offline: 1 picture clip.').length - 1)(document.querySelector(s.trim()).textContent) === 1 }, D)) /* p12-cut (GEM-007): named once, in the check row; the button's description points at that row, no screen-reader copy */ && offTile && red.off.some(n => n >= hatchMin) && red.online.every(n => n === 0),
      `TLD ${W}: an offline clip blocks the button ("${g.blocked}") with Locate… in the check ${JSON.stringify(g.check)}; the clip is hatched red on the canvas (red hatch pixels per row ${JSON.stringify(red.off)} >= ${hatchMin} on ${red.w} px, an online clip ${JSON.stringify(red.online)})`)
    if (W === 1600) await PL.shot('w3-deliver-offline-1600')
    await page.evaluate(() => { window.__picked = ['C:/Users/artist/renders/Crossing.mp4'] })
    await page.click(D + '[data-testid="tl-deliver-locate"]').catch(() => page.click(D + '[data-testid="tl-deliver-check-open"]'))
    await page.waitForTimeout(500)
    const lc = await page.evaluate(() => ({ footage: window.__tl.footage, applies: window.__tl.applies.map(a => a.ops) }))
    await page.waitForFunction(s => { const b = document.querySelector(s + '[data-testid="tl-deliver-go"]'); return b && !b.disabled }, D, { timeout: 9000 }).catch(() => {})
    g = await geo()
    PL.step(lc.footage.length === 1 && JSON.stringify(lc.footage[0].paths) === '["C:/Users/artist/renders/Crossing.mp4"]' && lc.applies.length === 1 && lc.applies[0][0].op === 'swap_take' && lc.applies[0][0].clip === 'c_3' && lc.applies[0][0].ref === 'file:' + 'e'.repeat(64) && g.goDisabled === false,
      `TLD ${W}: Locate… registers the picked file (footage/add) and relinks the clip (apply ${JSON.stringify(lc.applies[0])}); the button is free again`)
    // 5. UI rules: one primary, controls >= 24 px, radius <= 4, type 11-14 px, no banned words, no horizontal scroll; dark and light contrast.
    g = await geo()
    PL.step(g.primaries === 1 && g.btns.every(b => b.h >= 24 && b.radius <= 4) && g.sizes.every(px => px >= 11 && px <= 14) && !g.banned,
      `TLD ${W}: one primary, every control >= 24 px with radius <= 4, type ${JSON.stringify(g.sizes)} px, none of the banned words ${JSON.stringify(g.btns.filter(b => b.h < 24 || b.radius > 4))}`)
    const nh = await PL.noHScroll()
    PL.step(nh.scroll && nh.page && !nh.offenders.length, `TLD ${W}: no horizontal scroll on the page ${JSON.stringify(nh.offenders)}`)
    for (const mode of ['dark', 'light']) {
      await theme(page, mode); await page.waitForTimeout(150)
      const a = await audit(page, D.trim(), { skipDisabled: true })
      const low = a && a.lowC.length ? await page.evaluate(([s, t]) => { const e = [...document.querySelectorAll(s + '*')].find(x => [...x.childNodes].some(n => n.nodeType === 3 && n.textContent.trim().startsWith(t))); if (!e) return null; const cs = getComputedStyle(e); return { cls: String(e.className), tag: e.tagName, color: cs.color, bg: getComputedStyle(e.parentElement).backgroundColor, own: cs.backgroundColor } }, [D, a.lowC[0].t.slice(0, 12)]) : null
      PL.step(a && a.lowC.length === 0 && a.lowCtl.length === 0 && a.roundCtl.length === 0, `TLD ${W} ${mode}: text contrast >= 4.5 (min ${a && a.minC}) ${JSON.stringify(a && a.lowC.slice(0, 4))} ${low ? JSON.stringify(low) : ''}`)
      await PL.shot(`w3-deliver-${mode}-${W}`)
    }
    await theme(page, 'dark')
    // Esc closes the page (back to Cut).
    await page.click(D + '[data-testid="tl-deliver-dur"]'); await page.keyboard.press('Escape'); await page.waitForTimeout(200)
    PL.step(await page.locator(TL + '[data-testid="tl-deliver"]').count() === 0, `TLD ${W}: Esc closes Deliver`)
  }
  // 6. The other widths of the brief: three columns at 1280 and 1024, one column at 496 (measured above).
  for (const vp of pageOk ? [{ width: 1280, height: 800 }, { width: 1024, height: 768 }] : []) {
    await boot(vp); await open()
    const g = await geo()
    const nh = await PL.noHScroll()
    PL.step(g && g.layout === 'wide' && g.set.w >= 260 && g.queue.w >= 260 && g.mid.w >= 300 && g.go.b <= g.set.b + 1 && nh.scroll && nh.page, `TLD ${vp.width}: three columns (${g && g.set.w} / ${g && g.mid.w} / ${g && g.queue.w} px), no horizontal scroll`)
    for (const mode of ['light', 'dark']) {
      await theme(page, mode); await page.waitForTimeout(150)
      const a = await audit(page, D.trim(), { skipDisabled: true })
      PL.step(a && a.lowC.length === 0 && a.lowCtl.length === 0 && a.roundCtl.length === 0, `TLD ${vp.width} ${mode}: text contrast >= 4.5 (min ${a && a.minC}), controls >= 24 px, radius <= 4 ${JSON.stringify(a && [...a.lowC, ...a.lowCtl, ...a.roundCtl].slice(0, 4))}`)
    }
    if (vp.width === 1280) {
      await sel('tl-deliver-format', 'fcpxml'); await page.click(D + '[data-testid="tl-deliver-go"]'); await page.waitForTimeout(300)
      const b = (await sent()).slice(-1)[0]
      PL.step(b && b.kind === 'fcpxml' && !('range' in b) && !('folder' in b) && !('name' in b) && !('quality' in b), `TLD ${vp.width}: Entire timeline as FCPXML 1.9: no range, no folder, no name ${JSON.stringify(b && strip(b))}`)
      recorded.unshift({ name: 'whole-fcpxml', body: strip(b) })
    }
    await PL.shot(`w3-deliver-${vp.width}`)
  }
  // w28-fix item 0 (P1 CUT-181, maintainer window): Stop on a RUNNING job, clicked by hand with the mouse while its
  // progress keeps arriving (the queue reads every second), sends export/cancel and the card reads Cancelled.
  // A real press: mouse down on the icon's centre, one progress update arrives, mouse up (the owner's click spans a poll).
  if (pageOk) {
    await boot({ width: 1600, height: 1000 }); await open()
    await page.evaluate(() => { window.__tl.step = 0.01 })
    await page.click(D + '[data-testid="tl-deliver-go"]')
    const RUN = D + '[data-testid="tl-deliver-job"][data-state="running"]'
    await page.waitForFunction(s => { const b = document.querySelector(s + ' [role="progressbar"]'); return b && Number(b.getAttribute('aria-valuenow')) >= 2 }, RUN, { timeout: 9000 }).catch(() => {})
    // The press point: Stop's centre, only once that point hits Stop itself and the page's layout has settled.
    const stopAt = () => page.waitForFunction(s => { if (document.getAnimations().some(a => a.playState === 'running')) return null; const b = document.querySelector(s + ' [data-testid="tl-deliver-cancel"]'); if (!b) return null; const r = b.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2, e = document.elementFromPoint(x, y); return e && b.contains(e) ? { x, y } : null }, RUN, { timeout: 5000 }).then(h => h.jsonValue()).catch(() => null)
    const hits = []
    for (const w of [1920, 1600, 1456, 1280, 1024, 840]) {
      await page.setViewportSize({ width: w, height: 1000 }); await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running'), null, { timeout: 3000 }).catch(() => {})
      hits.push(await page.evaluate(([s, w]) => { const b = document.querySelector(s + ' [data-testid="tl-deliver-cancel"]'); if (!b) return [w, 'none']; const r = b.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return [w, Math.round(r.width) + 'x' + Math.round(r.height), e && b.contains(e) ? 'hit' : e ? (e.dataset.testid || e.className && String(e.className.baseVal ?? e.className) || e.tagName) : 'nothing', getComputedStyle(b).pointerEvents] }, [RUN, w]))
    }
    console.log('CUT-181 hit test ' + JSON.stringify(hits))
    await page.setViewportSize({ width: 1600, height: 1000 })
    await page.waitForSelector(D.trim() + '[data-layout="wide"]', { timeout: 5000 }).catch(() => {})
    const stopBox = await stopAt()
    const before = await page.evaluate(s => Number((document.querySelector(s + ' [role="progressbar"]') || { getAttribute: () => -1 }).getAttribute('aria-valuenow')), RUN)
    if (stopBox) {
      await page.mouse.move(stopBox.x, stopBox.y); await page.mouse.down()
      await page.waitForFunction(([s, v]) => { const b = document.querySelector(s + ' [role="progressbar"]'); return !b || Number(b.getAttribute('aria-valuenow')) !== v }, [RUN, before], { timeout: 5000 }).catch(() => {})
      await page.mouse.up()
    }
    await page.waitForFunction(s => { const j = document.querySelector(s + '[data-testid="tl-deliver-job"]'); return j && j.dataset.state === 'cancelled' }, D, { timeout: 5000 }).catch(() => {})
    const stop = await page.evaluate(s => ({ cancels: window.__tl.exports.filter(e => e.url === '/projects/timeline/export/cancel').map(e => e.body.job_id), jobs: [...document.querySelectorAll(s + '[data-testid="tl-deliver-job"]')].map(j => [j.dataset.state, (j.querySelector('.tldq-state') || {}).textContent, (j.querySelector('.tldq-status') || {}).textContent]) }), D)
    PL.step(hits.every(h => h[2] === 'hit') && Boolean(stopBox) && before >= 2 && stop.cancels.length === 1 && stop.jobs.length === 1 && stop.jobs[0][0] === 'cancelled' && stop.jobs[0][1] === 'Cancelled' && stop.jobs[0][2] === 'Nothing kept',
      `TLD Stop by hand (CUT-181): a mouse press on Stop of a running job (progress ${before} % and moving) sends export/cancel and the card reads Cancelled; the icon's centre hits Stop at 1920-840 ${JSON.stringify({ hits, stopBox, ...stop })}`)
    // A job in its frame check after ffmpeg (stage checking, ~60 s on 7200 frames at 98 %): the backend answers Stop with
    // the running snapshot and stops at its next cancel check. The card says so at once (Stopping, Stop disabled), the
    // stage reads Checking frames, and the card reads Cancelled when the job stopped.
    await page.evaluate(() => { const T = window.__tl; T.hold = true; T.deferCancel = true; T.number = 1 })
    await page.click(D + '[data-testid="tl-deliver-go"]')
    await page.waitForSelector(RUN, { timeout: 5000 }).catch(() => {})
    await page.evaluate(() => { const r = window.__tl.jobs.find(j => j.state === 'running'); if (r) { r.progress = 0.98; r.stage = 'checking' } })
    await page.waitForFunction(s => /Checking frames/.test((document.querySelector(s + ' .tldq-status') || {}).textContent || ''), RUN, { timeout: 5000 }).catch(() => {})
    const checking = await page.evaluate(s => (document.querySelector(s + ' .tldq-status') || {}).textContent || '', RUN)
    const box2 = await stopAt()
    if (box2) { await page.mouse.move(box2.x, box2.y); await page.mouse.down(); await page.mouse.up() }
    await page.waitForFunction(s => /Stopping/.test((document.querySelector(s + ' .tldq-status') || {}).textContent || ''), RUN, { timeout: 4000 }).catch(() => {})
    const stopping = await page.evaluate(s => { const j = document.querySelector(s); const b = j && j.querySelector('[data-testid="tl-deliver-cancel"]'); return j ? { status: (j.querySelector('.tldq-status') || {}).textContent, disabled: b ? b.disabled : null, title: b ? b.title : null } : null }, RUN)
    await page.evaluate(() => { window.__tl.deferCancel = false })
    await page.waitForFunction(s => { const j = [...document.querySelectorAll(s + '[data-testid="tl-deliver-job"]')].find(x => x.dataset.number === '2'); return j && j.dataset.state === 'cancelled' }, D, { timeout: 6000 }).catch(() => {})
    const ended = await page.evaluate(s => { const j = [...document.querySelectorAll(s + '[data-testid="tl-deliver-job"]')].find(x => x.dataset.number === '2'); return j ? [j.dataset.state, (j.querySelector('.tldq-state') || {}).textContent, (j.querySelector('.tldq-status') || {}).textContent] : null }, D)
    PL.step(/^Checking frames · 98 %/.test(checking) && Boolean(box2) && stopping && /^Stopping/.test(stopping.status) && stopping.disabled === true && /stopping/i.test(stopping.title) && ended && ended[0] === 'cancelled' && ended[1] === 'Cancelled' && ended[2] === 'Nothing kept',
      `TLD Stop in the frame check (CUT-181/182): stage "${checking}"; a mouse press shows Stopping at once with Stop disabled, then Cancelled ${JSON.stringify({ stopping, ended })}`)
    await page.evaluate(() => { window.__tl.hold = false })
    await page.keyboard.press('Escape')
  }
  // P12: the bodies equal the pinned agent requests (the backend test sends them through the tool).
  if (RECORD) fs.writeFileSync(PINNED, JSON.stringify({ note: 'Recorded by checks/page-live/timeline-deliver.cjs (TL_RECORD=1); run through continuo_timeline_export by tests/backend/test_timeline_export_deliver.py.', requests: recorded }, null, 1) + '\n')
  const pinned = fs.existsSync(PINNED) ? JSON.parse(fs.readFileSync(PINNED, 'utf8')).requests : null
  PL.step(Boolean(pinned) && JSON.stringify(pinned) === JSON.stringify(recorded), `TLD: the page's request bodies equal the pinned agent requests deliver-requests.json (${recorded.map(r => r.name).join(', ')})`)
  PL.frame = null
  await page.setViewportSize({ width: 1600, height: 1000 })
  PL.step(PL.errors.length === 0, 'TLD: no page errors' + (PL.errors.length ? ': ' + PL.errors.slice(0, 2).join(' | ') : ''))
}
