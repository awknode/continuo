'use strict'
// Film Suite page-live section W22Cut (--only W22Cut), lane w22-cut.
// Item 1 (CUT-177; reference: DaVinci Resolve / Premiere show the linked original still in the viewer): a picture of
// the project's folders in the cut (source kind media, ref file:<sha256>, no stream_url: the resolver streams moving
// sources only) shows in the program monitor and on its clip tile. The page reads it through POST /media/thumb by ref
// with the project and at viewer size (1920); the backend resolves the path. Red on 042e516f: the monitor's still
// layer stays hidden (the poster read goes to the feed route, which has no file:<sha256> job).
const path = require('path')
const { opsBundle } = require('./timeline-fake.cjs')

module.exports = PL => async () => {
  const page = PL.page
  const at = 'W22Cut'
  const TL = '[data-slot="timeline"] '
  const ROOT = path.join(__dirname, '..', '..')
  const SAMPLE_CUT = JSON.parse(PL.fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'timeline', 'sample-cut.json'), 'utf8'))
  const PROJECT = { project_id: 'prj_' + '2'.repeat(32), name: 'Harbour Demo', revision: 1, shoot: { revision: 1, state: {} } }
  const STILL = 'file:' + 'a'.repeat(64)
  const INJECT = new Function(opsBundle(PL.NM, ROOT))
  const FAKE = () => {
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}, T = window.__tl
      if (T && url === '/projects/timeline/read') return { exists: true, revision: T.revision, updated_at: '2026-11-06T12:00:00Z', label: '', by: 'artist', state: T.state, sources: T.sources }
      if (T && url === '/projects/timeline/apply') return window.__tlApply(T, body)
      if (T && url.startsWith('/projects/timeline/export')) return url.endsWith('/queue') ? { schema: 'studio.timeline-export-queue/1', action: 'list', jobs: [], running: null, waiting: 0 } : { error: { code: 'invalid_op', message: 'not faked' } }
      if (T && url.startsWith('/projects/timeline/')) return { error: { code: 'invalid_op', message: 'not faked' } }
      if (T && url === '/media/thumb') {
        T.thumbs.push(JSON.parse(JSON.stringify(body)))
        // As routes/media/routes_1.py answers it: a ref only with its project, else 403 folder_not_approved.
        if (body.ref !== undefined && !(body.project_ref && body.project_ref.project_id)) return { ok: false, error: 'Folder not approved.', reason_code: 'folder_not_approved' }
        if (body.ref !== window.__w22still) return { error: 'thumbnail unavailable' }
        const c = document.createElement('canvas'); c.width = 1280; c.height = 720
        const g = c.getContext('2d'); g.fillStyle = 'rgb(200,40,30)'; g.fillRect(0, 0, 1280, 720)
        return { data_url: c.toDataURL('image/jpeg', 0.9) }
      }
      if (T && (url === '/media/feed/poster' || url === '/projects/image-producer/picture')) { T.feed.push(url); return { error: { code: 'not_found', message: 'no such job' } } }
      return base(url, opts)
    }
  }
  const state = JSON.parse(JSON.stringify(SAMPLE_CUT.state))
  const t = state.timelines[0]
  const v1 = t.tracks.find(x => x.id === 'V1')
  v1.items = [{ ...v1.items[0], id: 'c_s', duration_frames: 96, source: { kind: 'media', ref: STILL }, source_in_frame: 0, label: 'live107-kf0',
    media_info: { frames: null, width: 1280, height: 720, has_audio: false } }]
  t.tracks = t.tracks.filter(x => x.id === 'V1')
  const sources = [{ ref: STILL, kind: 'media', status: 'online', reason: null, source_rate: null, media_info: { frames: null, width: 1280, height: 720, has_audio: false }, footage: { name: 'live107-kf0.png', codec: 'png', vfr: false } }]

  PL.frame = { w: 1600, h: 1000 }
  await page.setViewportSize({ width: 1920 + 960, height: 1000 })
  await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
  PL.shootLive = false
  await PL.install('full', { before: [INJECT, FAKE] })
  await page.evaluate(([state, sources, still]) => { window.__w22still = still; window.__tl = { calls: [], revision: 1, state, sources, kept: {}, applied: [], thumbs: [], feed: [] } }, [state, sources, STILL])
  await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 2201 }) }, PROJECT)
  await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"]', { timeout: 8000 })
  await page.waitForFunction(s => { const f = document.querySelector(s + '[data-testid="tl-frame"]'); return f && f.__timelineEngine && f.__timelineEngine.model }, TL, { timeout: 5000 })
  // The still layer is shown once the poster read answered (or never, on the base): wait for the read to settle.
  await page.waitForFunction(() => window.__tl.thumbs.length + window.__tl.feed.length > 0, null, { timeout: 8000 })
  await page.waitForFunction(s => { const f = document.querySelector(s + '[data-testid="tl-frame"]'); const v = f.__timelineEngine.presentedState().find(x => x.track === 'V1'); const img = [...f.querySelectorAll('img')].find(i => i.dataset.shown === '1'); return v && v.still && img && img.complete && img.naturalWidth > 0 }, TL, { timeout: 8000 }).catch(() => {})
  const m = await page.evaluate(s => {
    const f = document.querySelector(s + '[data-testid="tl-frame"]')
    const v = f.__timelineEngine.presentedState().find(x => x.track === 'V1') || null
    const img = [...f.querySelectorAll('img')].find(i => i.dataset.shown === '1') || null
    let px = null
    if (img && img.complete && img.naturalWidth > 0) { const c = document.createElement('canvas'); c.width = 8; c.height = 8; const g = c.getContext('2d'); g.drawImage(img, 0, 0, 8, 8); px = [...g.getImageData(4, 4, 1, 1).data].slice(0, 3) }
    const box = img ? img.getBoundingClientRect() : null
    const canvas = document.querySelector(s + '[data-testid="tl-canvas"]')
    const tile = canvas ? JSON.parse(canvas.dataset.tiles || '[]').find(x => x.id === 'c_s') : null
    return { v, natural: img ? [img.naturalWidth, img.naturalHeight] : null, px, visible: img ? getComputedStyle(img).visibility : null, w: box ? Math.round(box.width) : 0, tile, thumbs: window.__tl.thumbs, feed: window.__tl.feed }
  }, TL)
  const ask = m.thumbs.find(b => b.ref === STILL) || null
  PL.step(Boolean(ask) && ask.size === 1920 && ask.project_ref && ask.project_ref.project_id === PROJECT.project_id && !ask.path,
    `${at} 1 CUT-177: a folder still of the cut is read by ref with its project at viewer size (POST /media/thumb {ref, project_ref, size 1920}, no path) ${JSON.stringify({ thumbs: m.thumbs, feed: m.feed })}`)
  PL.step(m.v && m.v.still && m.visible === 'visible' && m.natural && m.natural[0] === 1280 && m.px && m.px[0] > 150 && m.px[1] < 90 && m.w > 400,
    `${at} 1 CUT-177: the program monitor shows the folder still (still layer shown, 1280 px source, red centre pixel, ${m.w} px wide), never black ${JSON.stringify({ v: m.v, natural: m.natural, px: m.px, visible: m.visible, w: m.w })}`)
  PL.step(m.tile && m.tile.poster !== 'tile' && m.tile.filmstrip > 0,
    `${at} 1 CUT-177: the clip tile on V1 draws the still's picture, not the neutral tile ${JSON.stringify(m.tile)}`)
  await PL.shot('w22-cut-still-monitor-1600-dark')

  // Item 2 (PRJ-062; reference: Resolve / Premiere re-check offline media on access): Start remembered "Folder not found"
  // after the folder came back. A click on the missing tile, and Hermes' open_project, read Recent again
  // (GET /projects/recent) before refusing; when the folder is back the project opens (one /projects/open-recent);
  // while it is still gone nothing opens and the tile still says "Folder not found". Red on 042e516f (the tile is a
  // disabled button; open_project refuses from the cached list).
  const { FRAME_FAKE, frameData, seedScript } = require('../lib/frame-fake.cjs')
  const START = '[data-testid="project-start"]'
  const BACK = 'prj_' + '9'.repeat(32), HERE = 'prj_' + '7'.repeat(32)
  const RECENT = () => { const base = window.fakeRest; window.__w22 = { back: false, recent: 0, opens: [] }
    window.fakeRest = (u, o) => {
      if (u === '/projects/recent') { window.__w22.recent += 1; return Promise.resolve({ projects: [{ project_id: 'prj_' + '7'.repeat(32), name: 'Harbour film', available: true }, { project_id: 'prj_' + '9'.repeat(32), name: 'Moved reel', available: window.__w22.back }] }) }
      if (u === '/projects/open-recent') { window.__w22.opens.push(o.body.project_id); return Promise.resolve({ project: { project_id: o.body.project_id, name: 'Moved reel', revision: 1 }, shoot: { revision: 1, state: {} } }) }
      return base(u, o) } }
  const agent = (action, payload) => page.evaluate(async ([a, p]) => {
    const B = window.__fm.bridge
    const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
    const now = Date.now() / 1000
    B.pending.push({ schema: 'studio.suite-ui-action/1', action_id: id, window_id: B.window, action: a, payload: p, created_at: now, expires_at: now + 30 })
    if (window.__emit) window.__emit('bridge.action', { surface: 'suite', window_id: B.window, action_id: id })
    for (let i = 0; i < 160; i++) { const k = B.acks.find(x => x.action_id === id); if (k) return k.ack; await new Promise(r => setTimeout(r, 50)) }
    return null
  }, [action, payload])
  const tileOf = () => page.evaluate(([s, id]) => { const b = document.querySelector(s + ` [data-testid="project-recent"][data-project="${id}"]`); return b && { missing: b.dataset.missing || null, sub: (b.querySelector('.fss-sub') || {}).textContent || '', aria: b.getAttribute('aria-disabled'), disabled: b.disabled } }, [START, BACK])
  const boot = async () => {
    await page.setViewportSize({ width: 1600, height: 1000 })
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; if (window.__storage) window.__storage['filmSuite.page.module'] = 'image' })
    await PL.install('full', { keepChooser: true, session: null, before: [seedScript(frameData()), FRAME_FAKE, RECENT] })
    await page.waitForSelector(START + ` [data-testid="project-recent"][data-project="${BACK}"][data-missing="true"]`, { timeout: 8000 })
  }

  // a) the hand: a click while the folder is still gone re-reads Recent and opens nothing; once it is back, a click opens it.
  await boot()
  const n0 = await page.evaluate(() => window.__w22.recent)
  await page.click(START + ` [data-testid="project-recent"][data-project="${BACK}"]`, { force: true })
  await page.waitForFunction(n => window.__w22.recent > n, n0, { timeout: 4000 }).catch(() => {})
  const still = await tileOf(), opensStill = await page.evaluate(() => window.__w22.opens.length)
  PL.step(await page.evaluate(n => window.__w22.recent > n, n0) && opensStill === 0 && still && still.missing === 'true' && still.sub === 'Project unavailable' && still.aria === 'true',
    `${at} 2 PRJ-062: a click on a missing tile reads Recent again; the folder is still gone: nothing opens, the tile says "Folder not found" (aria-disabled) ${JSON.stringify({ still, opensStill })}`)
  await page.evaluate(() => { window.__w22.back = true })
  await page.click(START + ` [data-testid="project-recent"][data-project="${BACK}"]`, { force: true })
  await page.waitForFunction(id => window.__w22.opens.includes(id), BACK, { timeout: 4000 }).catch(() => {})
  const opened = await page.evaluate(() => window.__w22.opens)
  PL.step(JSON.stringify(opened) === JSON.stringify([BACK]), `${at} 2 PRJ-062: the folder came back: one click opens the project (one /projects/open-recent) ${JSON.stringify(opened)}`)

  // b) Hermes: open_project on the tile Recent called missing re-checks; still gone = project_folder_missing, back = opens.
  await boot()
  const h1 = await agent('open_project', { project_id: BACK })
  await page.evaluate(() => { window.__w22.back = true })
  const h2 = await agent('open_project', { project_id: BACK })
  await page.waitForFunction(id => window.__w22.opens.includes(id), BACK, { timeout: 4000 }).catch(() => {})
  const hopen = await page.evaluate(() => window.__w22.opens)
  PL.step(h1 && h1.ok === false && h1.reason_code === 'project_folder_missing' && h2 && h2.ok === true && JSON.stringify(hopen) === JSON.stringify([BACK]),
    `${at} 2 PRJ-062: Hermes' open_project re-checks a missing folder: refused project_folder_missing while gone, opened once it is back ${JSON.stringify({ h1, h2, hopen })}`)
  // Item 4 (CUT-006 polish, maintainer review; reference: Resolve's Render Queue card, offline files marked): a done job
  // whose files are gone (files_missing) shows Missing (warn), never Done, and offers no Show in folder; an EDL/OTIO card
  // never says "frames rendered"; the format/codec is whole; every closed card has ONE height (details behind a
  // disclosure; a running card's bar is its bottom edge). Measured at 1600, the 840 split and 496 (light). Red on 042e516f.
  const DL = TL + '[data-testid="tl-deliver"] '
  const qDone = (n, kind, quality, result, extra = {}) => ({ job_id: 'tlexp_' + String(n).padStart(32, 'f'), kind, number: n, state: 'done', progress: 1, stage: 'done', elapsed_ms: 1000,
    label: 'W22-' + kind + ' · ' + kind + (kind === 'film' ? ' · ' + quality : ''), position: null, settings: { kind, quality }, files_missing: false,
    result: { folder: 'output/W22-' + kind + n, files: {}, total_frames: 1047, warnings: [], audio: kind === 'film' ? { loudness: { before: { integrated_lufs: -18.9 }, after: { integrated_lufs: -14, true_peak_dbtp: -1.5, lra_lu: 7.9 } } } : null, ...result }, ...extra })
  const QJOBS = [qDone(1, 'film', 'review', {}), qDone(2, 'film', 'prores_4444xq', {}, { files_missing: true }), qDone(3, 'edl', null, {}), qDone(4, 'otio', null, {}),
    { job_id: 'tlexp_' + '5'.padStart(32, 'f'), kind: 'film', number: 5, state: 'running', progress: 0.4, stage: 'film', elapsed_ms: 4000, label: 'W22-run · film · review', position: null, settings: { kind: 'film' } },
    { job_id: 'tlexp_' + '6'.padStart(32, 'f'), kind: 'fcpxml', number: 6, state: 'waiting', progress: 0, stage: '', elapsed_ms: 0, label: 'W22-wait · fcpxml', position: 1, settings: { kind: 'fcpxml' } }]
  const QFAKE = () => {
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}, T = window.__w22q
      if (T && url === '/projects/timeline/read') return { exists: true, revision: 4, updated_at: '2026-11-06T12:00:00Z', label: '', by: 'artist', state: T.state, sources: [] }
      if (T && url === '/projects/timeline/export/check') return { schema: 'studio.timeline-export-check/1', ok: true, blocking: 0, warnings: 0, rate: { num: 24, den: 1 }, items: [] }
      if (T && url === '/projects/timeline/export/queue') return { schema: 'studio.timeline-export-queue/1', action: body.action || 'list', jobs: T.jobs, running: null, waiting: 1 }
      if (T && url === '/projects/timeline/export/reveal') { T.reveals.push(body.job_id); return { ok: true } }
      if (T && url === '/projects/timeline/qc') return { schema: 'studio.timeline-qc/1', ok: true, findings: [], loudness: { integrated_lufs: -14, true_peak_dbtp: -1.5 }, offset: { frames: 0 } }
      if (T && url === '/media/feed/poster') return { error: { code: 'no', message: 'no poster' } }
      return base(url, opts)
    }
  }
  const cardsOf = () => page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="tl-deliver-job"]')].map(j => {
    const f = j.querySelector('.tldq-fmt'), st = j.querySelector('[data-testid="tl-deliver-job-status"]'), line = j.querySelector('.tldq-status')
    return { n: j.dataset.number, h: Math.round(j.getBoundingClientRect().height), state: st ? st.dataset.state : '', word: st ? st.textContent : '', status: line ? line.textContent : st ? String(st.title || '').replace(/^[A-Za-z]+: /, '') : '' /* the compact queue names its status in the state's tooltip */,
      fmt: f ? f.textContent : (j.querySelector('.tldq-title') || {}).textContent, fmtCut: f ? f.scrollWidth > f.clientWidth + 0.5 : false,
      reveal: Boolean(j.querySelector('[data-testid="tl-deliver-reveal"]')), details: Boolean(j.querySelector('[data-testid="tl-deliver-details"]')),
      stateColor: st ? getComputedStyle(st).color : '', open: j.classList.contains('is-open'), stateRight: st ? Math.round(st.getBoundingClientRect().right) : 0 }
  }), DL)
  for (const [tag, w, h, frame] of [['1600', 1600, 1000, null], ['split840', 1456, 900, { w: 840, h: 900 }], ['496', 496, 790, { w: 496, h: 790 }]]) {
    PL.frame = frame
    await page.setViewportSize({ width: w, height: h })
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false
    await PL.install('full', { before: [QFAKE] })
    await page.evaluate(([state, jobs]) => { window.__w22q = { state, jobs, reveals: [] } }, [JSON.parse(JSON.stringify(SAMPLE_CUT.state)), QJOBS])
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 2204 }) }, { ...PROJECT, shoot: { revision: 1, state: {} } })
    await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"]', { timeout: 8000 })
    await page.click(TL + '[data-testid="tl-lanes"]', { position: { x: 30, y: 10 } })
    await page.keyboard.press('Control+m')
    await page.waitForSelector(DL + '[data-testid="tl-deliver-job"][data-number="6"]', { timeout: 8000 })
    await page.evaluate(() => Promise.all(document.getAnimations().filter(a => a instanceof CSSTransition).map(a => a.finished)))
    const c = await cardsOf()
    const by = Object.fromEntries(c.map(x => [x.n, x]))
    PL.step(by['2'] && by['2'].state === 'missing' && by['2'].word === 'Missing' && !by['2'].reveal && by['1'].state === 'done' && by['1'].reveal,
      `${at} 4 ${tag} CUT-006: a done job whose files are gone reads Missing (no Show in folder); a done job with its files reads Done ${JSON.stringify(c.map(x => [x.n, x.word, x.reveal]))}`)
    PL.step(c.every(x => !x.fmtCut) && by['2'].fmt === 'MOV · ProRes 4444 XQ' && by['3'].fmt === 'EDL (CMX 3600)',
      `${at} 4 ${tag} CUT-006: every card's format/codec is whole ${JSON.stringify(c.map(x => [x.fmt, x.fmtCut]))}`)
    if (!frame || frame.w === 840) {
      const hs = [...new Set(c.map(x => x.h))]
      PL.step(hs.length === 1 && !/rendered/.test(by['3'].status + by['4'].status) && by['2'].status === 'Files not found',
        `${at} 4 ${tag} CUT-006: every closed card has one height (${JSON.stringify(c.map(x => [x.n, x.state, x.h]))}); EDL/OTIO never say "rendered" (${by['3'].status} / ${by['4'].status})`)
      // The state word sits in one column on every card (actions in a fixed slot), whatever buttons a card has (wide queue).
      if (!frame) PL.step(new Set(c.map(x => x.stateRight)).size === 1, `${at} 4 ${tag} CUT-006: the state word keeps one place on every card ${JSON.stringify(c.map(x => [x.n, x.stateRight]))}`)
      // Details open on the chevron and close again; the opened card shows its folder and loudness (the wide queue; the
      // compact queue below 880 px is one line per job with its status in the state's tooltip, as before).
      if (!frame) {
      await page.click(DL + '[data-testid="tl-deliver-job"][data-number="1"] [data-testid="tl-deliver-details"]')
      await page.waitForSelector(DL + '[data-testid="tl-deliver-job"][data-number="1"] [data-testid="tl-deliver-out"]', { timeout: 4000 })
      const opened = await page.evaluate(s => { const j = document.querySelector(s + '[data-testid="tl-deliver-job"][data-number="1"]'); return { out: (j.querySelector('[data-testid="tl-deliver-out"]') || {}).textContent, loud: (j.querySelector('[data-testid="tl-deliver-loudness"]') || {}).textContent, exp: j.querySelector('[data-testid="tl-deliver-details"]').getAttribute('aria-expanded') } }, DL)
      PL.step(opened.out === 'output/W22-film1' && /−14\.0 LUFS/.test(opened.loud || '') && opened.exp === 'true',
        `${at} 4 ${tag} CUT-006: the chevron opens the card's details (folder, loudness) ${JSON.stringify(opened)}`)
      await PL.shot(`w22-cut-queue-${tag}-light`)
      await page.click(DL + '[data-testid="tl-deliver-job"][data-number="1"] [data-testid="tl-deliver-details"]')
      } else await PL.shot(`w22-cut-queue-${tag}-light`)
    } else {
      await PL.shot(`w22-cut-queue-${tag}-light`)
    }
  }
  PL.frame = null
}
