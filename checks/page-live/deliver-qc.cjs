'use strict'
// Film Suite page-live section DeliverQc (run alone with --only DeliverQc), lane w5-review item 2: File QC of the
// written movie in Deliver's Render queue. The export routes are faked like TlDeliver (a film job runs and finishes);
// /projects/timeline/qc is faked with the answers of routes/projects/timeline_qc_1.py (studio.file-qc/1, pinned by
// tests/backend/test_timeline_qc.py with real ffmpeg files). Measured: a done film job gets ONE qc request (the
// agent's continuo_timeline_qc body: project_ref + job_id); a clean file reads a green "Checked"; a file with
// findings reads one line per finding with its timecode; clicking a finding jumps Deliver's viewer to that frame
// (+ the render range's IN); a non-film job gets no check; at 1600x1000 and 496x790, dark and light, lines >= 24 px.
const path = require('path')
module.exports = PL => async () => {
  const fs = PL.fs, page = PL.page
  const TL = '[data-slot="timeline"] ', D = TL + '[data-testid="tl-deliver"] '
  const SAMPLE_CUT = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'timeline', 'sample-cut.json'), 'utf8'))
  const PROJECT = { project_id: 'prj_' + '6'.repeat(32), name: 'Night Drive', revision: 1, shoot: { revision: 1, state: {} } }
  const FAKE = () => {
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}, T = window.__tl
      if (T && url === '/projects/timeline/read') return { exists: true, revision: 1, updated_at: '2026-10-23T12:00:00Z', label: '', by: 'artist', state: T.state, sources: [] }
      if (T && url === '/projects/timeline/export/check') return { schema: 'studio.timeline-export-check/1', ok: true, blocking: 0, warnings: 0, rate: { num: 24, den: 1 }, items: [] }
      if (T && url === '/projects/timeline/qc') {
        T.qc.push(JSON.parse(JSON.stringify(body)))
        const j = T.jobs.find(x => x.job_id === body.job_id)
        const th = { offset_max_frames: 0.5, freeze_min_s: 0.5, black_min_s: 0.25 }
        if (!j || !j.bad) return { schema: 'studio.file-qc/1', ok: true, fps: 24, offset: { ms: 0, frames: 0 }, duration: { video_s: 13.083, audio_s: 13.083, delta_frames: 0 }, loudness: { integrated_lufs: -14.0, true_peak_dbtp: -1.5 }, findings: [], thresholds: th, file: 'Cut-1.mp4', bytes: 1, job_id: body.job_id }
        return { schema: 'studio.file-qc/1', ok: false, fps: 24, offset: { ms: 83.3, frames: 2 }, duration: { video_s: 13.083, audio_s: 13.083, delta_frames: 0 }, loudness: { integrated_lufs: -14.0, true_peak_dbtp: -1.5 },
          findings: [{ code: 'av_offset', severity: 'warn', at_s: 0, frame: 0, timecode: '00:00:00:00', ms: 83.3, frames: 2, message: 'Sound starts 83 ms (2.0 frames) after the picture.' },
            { code: 'black', severity: 'warn', at_s: 2, frame: 48, timecode: '00:00:02:00', duration_s: 0.5, frames: 12, message: 'Black for 0.50 s.' },
            { code: 'freeze', severity: 'warn', at_s: 5, frame: 120, timecode: '00:00:05:00', duration_s: 1, frames: 24, message: 'Picture holds for 1.00 s.' }], thresholds: th, file: 'Cut-1.mp4', bytes: 1, job_id: body.job_id }
      }
      if (T && url.startsWith('/projects/timeline/export')) {
        const snap = j => ({ job_id: j.job_id, kind: j.kind, state: j.state, number: j.number, progress: j.progress, stage: j.state === 'done' ? 'done' : 'film', elapsed_ms: 1000, label: j.label, position: null, ...(j.result ? { result: j.result } : {}) })
        const tick = () => { for (const j of T.jobs) if (j.state === 'running') { j.progress = Math.min(1, j.progress + 0.5); if (j.progress >= 1) { j.state = 'done'; j.result = { folder: 'exports/timeline/x', files: j.kind === 'film' ? { film: 'Cut-1.mp4' } : { fcpxml: 'Cut-1.fcpxml' }, media_files: 0, total_frames: 314, verification: null, warnings: [], audio: null, master: null } } }
          if (!T.jobs.some(j => j.state === 'running')) { const n = T.jobs.find(j => j.state === 'waiting'); if (n) n.state = 'running' } }
        if (url === '/projects/timeline/export') { T.number += 1; const j = { job_id: 'tlexp_' + String(T.number).repeat(32).slice(0, 32), kind: body.kind, number: T.number, state: T.jobs.some(x => x.state !== 'done') ? 'waiting' : 'running', progress: 0, label: 'Cut 1 · ' + body.kind, bad: T.bad }; T.jobs.push(j); return { schema: 'studio.timeline-export-job/1', ...snap(j) } }
        if (url === '/projects/timeline/export/queue') { tick(); return { schema: 'studio.timeline-export-queue/1', action: body.action || 'list', jobs: T.jobs.map(snap), running: null, waiting: 0 } }
        if (url === '/projects/timeline/export/status') { const j = T.jobs.find(x => x.job_id === body.job_id); return j ? snap(j) : { error: { code: 'job_unknown', message: 'unknown' } } }
        return { ok: true }
      }
      if (T && url === '/media/feed/poster') return { error: { code: 'no', message: 'no poster' } }
      return base(url, opts)
    }
  }
  const errors0 = PL.errors.length
  const boot = async vp => {
    PL.frame = vp.width === 496 ? { w: 496, h: vp.height } : null
    await page.setViewportSize(vp.width === 496 ? { width: 496 + 960, height: vp.height } : vp)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false
    await PL.install('full', { before: [FAKE] })
    await page.evaluate(state => { window.__tl = { state, jobs: [], number: 0, qc: [], bad: false } }, JSON.parse(JSON.stringify(SAMPLE_CUT.state)))
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 913 }) }, PROJECT)
    await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"]', { timeout: 8000 })
    await page.waitForTimeout(400)
    await page.click(TL + '[data-testid="tl-lanes"]', { position: { x: 30, y: 10 } })
    await page.keyboard.press('Control+m')
    await page.waitForSelector(D + '[data-testid="tl-deliver-go"]', { timeout: 6000 }).catch(() => {})
    await page.waitForTimeout(300)
  }
  const render = async (bad, format = null) => {
    await page.evaluate(b => { window.__tl.bad = b }, bad)
    if (format) await page.selectOption(D + '[data-testid="tl-deliver-format"]', format).catch(() => {})
    await page.click(D + '[data-testid="tl-deliver-go"]'); await page.waitForTimeout(300)
    await page.waitForFunction(() => window.__tl.jobs.length && window.__tl.jobs.every(j => j.state === 'done'), null, { timeout: 10000 }).catch(() => {})
    await page.waitForTimeout(1500)
  }
  // Changed by w22-cut (CUT-006 polish): on the wide page a card's full file check is in its details (chevron); open them first.
  const rows = async () => { await page.$$eval(D + '[data-testid="tl-deliver-details"][aria-expanded="false"]', bs => bs.forEach(b => b.click())).catch(() => {}); return rowsRead() }
  const rowsRead = () => page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="tl-deliver-job"]')].map(j => {
    const q = j.querySelector('[data-testid="tl-deliver-qc"]')
    return { n: j.dataset.number, st: j.dataset.state, qc: q ? q.dataset.state : null, text: q ? q.innerText.replace(/\s+/g, ' ').trim() : '', color: q ? getComputedStyle(q).color : '',
      sum: (j.querySelector('[data-testid="tl-deliver-qc-sum"]') || {}).textContent || '', msgX: [...j.querySelectorAll('.tlqc-m')].map(m => Math.round(m.getBoundingClientRect().left)), clipped: [...j.querySelectorAll('.tlqc-m')].filter(m => m.scrollWidth > m.clientWidth + 1).length,
      findings: [...j.querySelectorAll('[data-testid="tl-deliver-qc-finding"]')].map(f => ({ code: f.dataset.code, frame: Number(f.dataset.frame), h: Math.round(f.getBoundingClientRect().height), tc: f.querySelector('.tlqc-tc').textContent })) }
  }), D)

  for (const vp of [{ width: 1600, height: 1000 }, { width: 496, height: 790 }]) {
    const W = vp.width
    await boot(vp)
    // 1) A clean film render: one QC request (the agent's body), a green Checked line.
    await render(false)
    let r = await rows()
    const qc1 = await page.evaluate(() => window.__tl.qc)
    const job1 = await page.evaluate(() => window.__tl.jobs[0] && window.__tl.jobs[0].job_id)
    const green = r[0] && /rgb\((\d+), (\d+), (\d+)\)/.exec(r[0].color)
    if (W === 1600) {
      PL.step(qc1.length === 1 && JSON.stringify(Object.keys(qc1[0]).sort()) === '["job_id","project_ref"]' && qc1[0].job_id === job1 && r[0] && r[0].qc === 'ok' && /^Checked · sync \+0 f · -14\.0 LUFS · -1\.5 dBTP$/.test(r[0].text) && green && Number(green[2]) > Number(green[1]) && Number(green[2]) > Number(green[3]),
        `DeliverQc ${W}: a finished film render is measured once (body = continuo_timeline_qc ${JSON.stringify(qc1)}) and reads "${r[0] && r[0].text}" in green (${r[0] && r[0].color})`)
      // 2) A render with findings: one line per finding with its timecode, >= 24 px.
      await render(true)
      r = await rows()
      const bad = r.find(x => x.qc === 'findings')
      PL.step(bad && bad.findings.map(f => f.code + '@' + f.tc).join(' ') === 'av_offset@01:00:00:00 black@01:00:02:00 freeze@01:00:05:00' && bad.findings.every(f => f.h >= 24) && bad.sum === '3 to check · sync +2 f · -14.0 LUFS · -1.5 dBTP' && bad.msgX.length === 3 && new Set(bad.msgX).size === 1 && bad.clipped === 0 && (await page.evaluate(() => window.__tl.qc.length)) === 2,
        `DeliverQc ${W}: findings read one line each with the time ${JSON.stringify(bad)}`)
      // 2b) lane w6-scene: the sync finding names its measure (the fake answers without source = the file's start times).
      const src = await page.evaluate(s => { const f = document.querySelector(s + '[data-testid="tl-deliver-qc-finding"][data-code="av_offset"]'); return f ? { source: f.dataset.source, title: f.title } : null }, D)
      PL.step(Boolean(src) && src.source === 'file_start' && /Measured by: file start times\./.test(src.title), `DeliverQc ${W}: the Sync finding names its source ${JSON.stringify(src)}`)
      // 3) Click a finding: the viewer jumps to its frame.
      await page.click(D + '[data-testid="tl-deliver-qc-finding"][data-code="freeze"]'); await page.waitForTimeout(400)
      const at = await page.evaluate(s => { const b = document.querySelector(s + '[data-testid="tl-frame"]'); return { engine: b && b.__timelineEngine ? b.__timelineEngine.current : null, tc: (document.querySelector(s + '[data-testid="tl-deliver-tc"]') || {}).textContent } }, D)
      // owner fix: the finding reads the cut's own clock (start 01:00:00:00), the same text the viewer shows after the jump.
      const freezeTc = bad && (bad.findings.find(f => f.code === 'freeze') || {}).tc
      PL.step(at.engine === 120 && at.tc === freezeTc, `DeliverQc ${W}: clicking the freeze line jumps the viewer to frame 120 and the viewer reads the finding's time (engine at ${at.engine}, viewer ${at.tc}, finding ${freezeTc})`)
      await PL.shot('deliver-qc-dark-1600')
      // 3b) The same in the light theme: the green line keeps contrast.
      await page.evaluate(() => { const s = document.createElement('style'); s.id = 'qc-light'; s.textContent = ':root{--ui-bg-chrome:#f3f3f3;--ui-bg-sidebar:#fbfbfc;--ui-text-primary:#17171af0;--ui-text-secondary:#17171abd;--ui-green:#1f8a65}'; document.head.appendChild(s) }); await page.waitForTimeout(200)
      await PL.shot('deliver-qc-light-1600')
      const lr = (await rows()).find(x => x.qc === 'ok')
      PL.step(lr && /rgb\(31, 138, 101\)/.test(lr.color), `DeliverQc ${W} light: Checked uses the theme green ${lr && lr.color}`)
      await page.evaluate(() => { const s = document.getElementById('qc-light'); if (s) s.remove() })
      // 4) A non-film package gets no file check.
      await render(false, 'fcpxml')
      r = await rows()
      const xml = r.find(x => x.qc === null && x.st === 'done')
      PL.step(Boolean(xml) && (await page.evaluate(() => window.__tl.qc.length)) === 2, `DeliverQc ${W}: an FCPXML package has no file check (${JSON.stringify(r.map(x => x.qc))})`)
    } else {
      await render(true)
      r = await rows()
      await PL.shot('deliver-qc-dark-496')
      const chip = await page.evaluate(s => { const e = document.querySelector(s + '[data-testid="tl-deliver-qc"]'); if (!e) return null; const b = e.getBoundingClientRect(), q = document.querySelector(s + '[data-testid="tl-deliver-queue"]').getBoundingClientRect(); return { text: e.textContent, title: e.title, inside: b.right <= q.right + 1 && b.left >= q.left - 1, fs: parseFloat(getComputedStyle(e).fontSize) } }, D)
      PL.step(r[0] && r[0].qc === 'findings' && chip && chip.text === '3 to check' && /01:00:05:00 Picture holds/.test(chip.title) && chip.inside && [11, 12].includes(chip.fs), `DeliverQc 496: the compact queue shows one chip "${chip && chip.text}" with the findings in its tooltip, inside the queue ${JSON.stringify(chip)}`)
    }
  }
  PL.frame = null
  await page.setViewportSize({ width: 1600, height: 1000 })
  PL.step(PL.errors.length === errors0, `DeliverQc: no page errors ${JSON.stringify(PL.errors.slice(errors0, errors0 + 3))}`)
}
