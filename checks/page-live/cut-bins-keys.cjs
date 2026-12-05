'use strict'
// Film Suite page-live section W23BinsKeys (--only W23BinsKeys), lane w23-bins: CUT-027 and CUT-076 (setup shared in
// spirit with W23Bins, copied so each item has its own base result).
// CUT-180 (reference: Resolve's Media Pool timelines + nested timelines, Premiere's sequences in the Project panel +
// nested sequences; study a design study): every cut of the project is its own tile in the Media
// column's "Cuts" group (name, length, format, poster), in the order of Cut's head selector; double-click opens it in
// Cut; the menu has Open, Duplicate, Rename, Delete (asks first; off for the only cut and a cut inside another);
// a cut tile dragged onto another cut's V1 nests it as ONE clip that the monitor plays as the inner cut's clips.
// CUT-027: a Media column tile dropped behind V1's last clip lands on V1 at the cut's end (never V2).
// CUT-076: with the Source viewer open the arrows step the Source, not Cut.
// The fake apply runs the REAL ops twin (timeline-fake.cjs); /projects/timeline/read detail "cuts" answers the twin's
// cutsList, exactly as routes/projects/timeline_1.py answers nest.cuts_list. No fixed waits.
const path = require('path')
const { opsBundle } = require('./timeline-fake.cjs')

module.exports = PL => async () => {
  const page = PL.page, fs = PL.fs
  const at = 'W23Bins'  // step names stay W23Bins 7 / 8
  const TL = '[data-slot="timeline"] '
  const COL = '[data-testid="media-column"] '
  const ROOT = path.join(__dirname, '..', '..')
  const SAMPLE_CUT = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'timeline', 'sample-cut.json'), 'utf8'))
  const PROJECT = { project_id: 'prj_' + '3'.repeat(32), name: 'Harbour Demo', revision: 1, shoot: { revision: 1, state: {} } }
  const INJECT = new Function(opsBundle(PL.NM, ROOT))
  const FAKE = () => {
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}, T = window.__tl
      if (T && url === '/projects/timeline/read') {
        T.reads = (T.reads || 0) + 1
        if (body.detail === 'cuts') return { detail: 'cuts', exists: true, revision: T.revision, active: T.state.active, cuts: window.__tlOps.cutsList(T.state) }
        return { exists: true, revision: T.revision, updated_at: '2026-11-06T12:00:00Z', label: T.label || '', by: T.by || 'artist', state: T.state, sources: T.sources || [] }
      }
      if (T && url === '/projects/timeline/apply') {
        // routes/projects/timeline_1.py _timeline_enrich: a nested cut's media_info / source_rate from the document.
        const ops = (body.ops || []).map(o => { const op = JSON.parse(JSON.stringify(o)); const c = ['append', 'insert', 'overwrite'].includes(op.op) ? op.clip : null
          if (c && c.source && c.source.kind === 'cut' && !('media_info' in c)) { try { const outer = T.state.timelines.find(t => t.id === (op.timeline || T.state.active)); const f = window.__tlOps.nestInfo(T.state, c.source.ref, outer); c.media_info = f.media_info; c.source_rate = f.source_rate } catch (e) { return { __error: { code: e.code || 'invalid_op', message: String(e.message || e) } } } }
          return op })
        const bad = ops.find(o => o.__error)
        const out = bad ? { error: bad.__error } : window.__tlApply(T, { ...body, ops })
        if (out.error) (T.errors = T.errors || []).push(out.error)
        // As the route does (film_events.timeline_changed after every write).
        else if (!body.dry_run) setTimeout(() => window.__emit('timeline.changed', { project_id: body.project_ref && body.project_ref.project_id, revision: T.revision }), 0)
        return out
      }
      if (T && url === '/projects/timeline/revisions') return { revisions: [] }
      if (T && url === '/projects/timeline/footage/add') return { footage: body.paths.map((p, i) => ({ ref: 'file:' + String(i + 1).repeat(64), name: p.split('/').pop(), kind: 'video', frames: 144, rate: { num: 24, den: 1 } })), errors: [] }
      if (T && url.startsWith('/projects/timeline/')) return { error: { code: 'invalid_op', message: 'not faked' } }
      return base(url, opts)
    }
  }
  const twoCuts = () => {
    const s = JSON.parse(JSON.stringify(SAMPLE_CUT.state))
    const scene = s.timelines[0]
    scene.name = 'Harbour scene'
    const film = JSON.parse(JSON.stringify(scene))
    film.id = 'tl_2'; film.name = 'Film'; film.markers = []; film.transitions = []
    for (const t of film.tracks) { if (Array.isArray(t.items)) t.items = []; if (t.kind === 'music') t.music = null }
    s.timelines.push(film)
    return s
  }
  const boot = async (state, width = 1600) => {
    PL.frame = null
    await page.setViewportSize({ width, height: 1000 })
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = true
    await PL.install('full', { before: [INJECT, FAKE] })
    await page.evaluate(state => { window.__tl = { revision: 1, state, sources: [], kept: {}, applied: [], resolve: {} } }, state)
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 2301 }) }, PROJECT)
    await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"], ' + TL + '[data-testid="tl"][data-state="empty"]', { timeout: 8000 })
  }
  const tiles = () => page.evaluate(c => [...document.querySelectorAll(c + '[data-testid="media-cut"]')].map(e => ({ id: e.dataset.cutId, active: e.dataset.active, frames: Number(e.dataset.frames), format: e.dataset.format,
    name: (e.querySelector('[data-testid="media-cut-name"]') || {}).textContent || '', len: (e.querySelector('[data-testid="media-cut-length"]') || {}).textContent || '', nested: Boolean(e.querySelector('[data-testid="media-cut-nested"]')),
    ring: getComputedStyle(e.querySelector('.fmc-frame'), '::after').boxShadow !== 'none', poster: Boolean(e.querySelector('.fmc-frame img, .fmc-frame .fsp-thumb-empty')) })), COL)
  const picks = () => page.evaluate(s => { const sel = document.querySelector(s + '[data-testid="tl-cut-pick"]'); return sel ? [...sel.options].map(o => [o.value, o.textContent]) : null }, TL)
  const openSheet = async () => { if (!(await page.locator(TL + '[data-testid="tl-cut"]').count())) await page.click(TL + '[data-testid="tl-cut-select"]'); await page.waitForSelector(TL + '[data-testid="tl-cut-pick"]', { timeout: 4000 }) }
  const applied = n => page.waitForFunction(k => window.__tl.applied.length > k, n, { timeout: 6000 }).then(() => true, () => false)
  const nApplied = () => page.evaluate(() => window.__tl.applied.length)
  const lastOps = n => page.evaluate(k => window.__tl.applied.slice(k).map(a => a.ops), n)
  const tile = id => COL + `[data-testid="media-cut"][data-cut-id="${id}"] .fmc-tile`
  const menu = async (id, item) => { await page.click(tile(id), { button: 'right' }); await page.waitForSelector(`[data-testid="media-cut-menu-${item}"]`, { timeout: 3000 }) }

  await boot(SAMPLE_CUT.state)
  const sceneV1 = SAMPLE_CUT.state.timelines[0].tracks[0].items.reduce((a, i) => a + i.duration_frames, 0)
  let n, sent
  // W23B-7 (CUT-027): a Media column take tile dropped on V1 behind the last clip lands on V1 at the cut's end.
  {
    const TAKE = 'studio:11111111-2222-3333-4444-555555555555'
    const cell = COL + `[data-testid="media-col-item"][data-kind="video"][data-job-id="${TAKE}"] .fmc-tile`
    await page.waitForSelector(cell, { timeout: 8000 }).catch(() => {})
    await page.evaluate(() => { window.__tl.resolve['studio:11111111-2222-3333-4444-555555555555'] = { media_info: { frames: 144, width: 1280, height: 704, has_audio: false }, source_rate: { num: 24, den: 1 } } })
    const g = await page.evaluate(s => { const l = document.querySelector(s + '[data-testid="tl-lanes"]'), r = l.getBoundingClientRect(); let y = r.top; const rows = {}; for (const e of document.querySelectorAll(s + '.tlv-head')) { const hh = e.getBoundingClientRect().height; rows[e.dataset.row] = { mid: y + hh / 2 }; y += hh } return { x: r.left, w: r.width, ppf: Number(l.dataset.ppf), start: Number(l.dataset.start), rows } }, TL)
    const end = sceneV1
    const fx = Math.min(g.x + g.w - 40, g.x + (end + 20 - g.start) * g.ppf)
    n = await nApplied()
    // A real pointer drag from the column tile (the artist's gesture), not a synthesised event.
    const box = await page.locator(cell).boundingBox().catch(() => null)
    await page.evaluate(s => { window.__w23dnd = []; const l = document.querySelector(s + '[data-testid="tl-lanes"]'); for (const k of ['dragenter', 'dragover', 'drop']) l.addEventListener(k, e => window.__w23dnd.push([k, [...e.dataTransfer.types].join(','), e.defaultPrevented, Math.round(e.clientX), Math.round(e.clientY)]), true); document.addEventListener('dragstart', e => window.__w23dnd.push(['start', [...e.dataTransfer.types].join(','), e.target.className]), true) }, TL)
    if (box && g.rows['track:V1']) await page.dragAndDrop(cell, TL + '[data-testid="tl-lanes"]', { targetPosition: { x: fx - g.x, y: g.rows['track:V1'].mid - (await page.locator(TL + '[data-testid="tl-lanes"]').boundingBox()).y }, timeout: 5000 }).catch(e => page.evaluate(m => window.__w23dnd.push(['error', m]), String(e.message).slice(-500)))
    sent = await applied(n)
    const o7 = await lastOps(n)
    const v7 = await page.evaluate(() => window.__tl.state.timelines[0].tracks.map(t => ({ id: t.id, n: (t.items || []).length, last: ((t.items || []).slice(-1)[0] || { source: {} }).source.ref })))
    PL.step(sent && o7.length === 1 && o7[0].length === 1 && o7[0][0].track === 'V1' && o7[0][0].at_frame === end && v7[0].last === TAKE && v7[1].n === SAMPLE_CUT.state.timelines[0].tracks[1].items.length,
      `${at} 7 CUT-027: a column tile dragged (real pointer) behind V1's last clip lands on V1 at ${end}, nothing on V2 (${JSON.stringify(o7)}; ${JSON.stringify(v7)}; box ${JSON.stringify(box)}; events ${JSON.stringify(await page.evaluate(() => (window.__w23dnd || []).filter((e, i, a) => e[0] !== 'dragover' || i === a.length - 1 || a[i + 1][0] !== 'dragover')))})`)
  }
  // W23B-8 (CUT-076; Resolve/Premiere: keys go to the viewer that is active): a Media column clip opened on Source
  // (click), then ArrowRight x12, I, ArrowRight x6, O: the Source marks 12..18, Cut's playhead never moves.
  {
    await boot(SAMPLE_CUT.state)
    // A folder clip of the project (144 f), opened on Source the way Media's folder tile opens it (openFileInCut).
    await page.evaluate(s => { const r = document.querySelector(s + '[data-testid="tl"]'); const a = r && r.__cutSourceRequest; if (a) a.set({ path: 'D:/clips/harbour wide.mp4', label: 'harbour wide.mp4', still: false, n: Date.now() }) }, TL)
    const opened = await page.waitForSelector(TL + '[data-testid="tl-source"] [data-testid="src-monitor"]', { timeout: 6000 }).then(() => true, () => false)
    // The artist's next step: a click on the Source picture (focus leaves the Media grid, where arrows browse Media).
    if (opened) await page.click(TL + '[data-testid="src-monitor"]', { position: { x: 40, y: 40 } }).catch(() => {})
    const cut0 = await page.evaluate(s => { const f = document.querySelector(s + '[data-testid="tl-frame"]'); return f && f.__timelineEngine ? f.__timelineEngine.current : null }, TL)
    const srcAt = (key, v) => page.waitForFunction(([s, key, v]) => (document.querySelector(s + '[data-testid="src-monitor"]') || { dataset: {} }).dataset[key] === v, [TL, key, v], { timeout: 2000 }).then(() => true, () => false)
    let ok = opened && await srcAt('frame', '0')
    for (let k = 1; ok && k <= 12; k++) { await page.keyboard.press('ArrowRight'); ok = await srcAt('frame', String(k)) }
    if (ok) { await page.keyboard.press('i'); ok = await srcAt('in', '12') }
    for (let k = 13; ok && k <= 18; k++) { await page.keyboard.press('ArrowRight'); ok = await srcAt('frame', String(k)) }
    if (ok) { await page.keyboard.press('o'); ok = await srcAt('out', '18') }
    const r = await page.evaluate(s => { const m = document.querySelector(s + '[data-testid="src-monitor"]'); const f = document.querySelector(s + '[data-testid="tl-frame"]'); return { frame: m && m.dataset.frame, in: m && m.dataset.in, out: m && m.dataset.out, cut: f && f.__timelineEngine ? f.__timelineEngine.current : null } }, TL)
    PL.step(opened && ok && r.in === '12' && r.out === '18' && r.cut === cut0,
      `${at} 8 CUT-076: with the Source open (from the Media column) the arrows step the Source; IN 12, OUT 18 (${JSON.stringify(r)}), Cut stays at ${cut0}`)
  }
  PL.frame = null
  await page.setViewportSize({ width: 1600, height: 1000 })
}
