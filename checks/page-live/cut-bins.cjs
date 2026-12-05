'use strict'
// Film Suite page-live section W23Bins (--only W23Bins), lane w23-bins.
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
  const at = 'W23Bins'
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
    name: (e.querySelector('[data-testid="media-cut-name"]') || {}).textContent || '', fmtText: (e.querySelector('[data-testid="media-cut-format"]') || {}).textContent || '', len: (e.querySelector('[data-testid="media-cut-length"]') || {}).textContent || '', nested: Boolean(e.querySelector('[data-testid="media-cut-nested"]')),
    ring: getComputedStyle(e.querySelector('.fmc-frame'), '::after').boxShadow !== 'none', poster: Boolean(e.querySelector('.fmc-frame img, .fmc-frame .fsp-thumb-empty')) })), COL)
  const picks = () => page.evaluate(s => { const sel = document.querySelector(s + '[data-testid="tl-cut-pick"]'); return sel ? [...sel.options].map(o => [o.value, o.textContent]) : null }, TL)
  const openSheet = async () => { if (!(await page.locator(TL + '[data-testid="tl-cut"]').count())) await page.click(TL + '[data-testid="tl-cut-select"]'); await page.waitForSelector(TL + '[data-testid="tl-cut-pick"]', { timeout: 4000 }) }
  const applied = n => page.waitForFunction(k => window.__tl.applied.length > k, n, { timeout: 6000 }).then(() => true, () => false)
  const nApplied = () => page.evaluate(() => window.__tl.applied.length)
  const lastOps = n => page.evaluate(k => window.__tl.applied.slice(k).map(a => a.ops), n)
  const tile = id => COL + `[data-testid="media-cut"][data-cut-id="${id}"] .fmc-tile`
  const menu = async (id, item) => { await page.click(tile(id), { button: 'right' }); await page.waitForSelector(`[data-testid="media-cut-menu-${item}"]`, { timeout: 3000 }) }

  // W23B-1: the Cuts group lists every cut with Media's facts, in the head selector's order; the active cut is ringed.
  await boot(twoCuts())
  await page.waitForSelector(COL + '[data-testid="media-cuts"]', { timeout: 8000 }).catch(() => {})
  await page.waitForFunction(c => document.querySelectorAll(c + '[data-testid="media-cut"]').length === 2, COL, { timeout: 6000 }).catch(() => {})
  const t1 = await tiles()
  await openSheet()
  const p1 = await picks()
  // The cut's length as Cut counts it (the end of its last item on any track), and its V1 clips.
  const sceneLen = await page.evaluate(s => document.querySelector(s + '[data-testid="tl-frame"]').__timelineEngine.model.length, TL)
  const sceneClips = SAMPLE_CUT.state.timelines[0].tracks[0].items.filter(i => i.type === 'clip').length
  const sceneV1 = SAMPLE_CUT.state.timelines[0].tracks[0].items.reduce((a, i) => a + i.duration_frames, 0)
  PL.step(t1.length === 2 && t1[0].id === 'tl_1' && t1[0].name === 'Harbour scene' && t1[0].frames === sceneLen && t1[0].len === `${Math.floor(sceneLen / 24)} s ${String(sceneLen % 24).padStart(2, '0')} f` /* Changed by w24-media: Cut's length notation (DESIGN Time in text), was 0:SS; frame-exact, so stricter */
    && t1[0].format === '1280×704 · 24 fps' && t1[0].fmtText === '1280×704 · 24 fps' && t1[0].active === 'true' && t1[0].ring && t1[1].active === 'false' && !t1[1].ring && t1.every(t => t.poster)
    && JSON.stringify(p1) === JSON.stringify(t1.map(t => [t.id, t.name])),
  `${at} 1 CUT-180: Media lists every cut as a tile with name, length, format and poster, the active one ringed, in the head selector's order ${JSON.stringify({ t1, p1 })}`)
  await PL.shot('w23-bins-cuts-1600')
  await page.click(TL + '[data-testid="tl-cut-close"]').catch(() => {})

  // W23B-2: double-click opens the cut in Cut (set_active, one apply); Media and the head agree.
  let n = await nApplied()
  await page.dblclick(tile('tl_2'))
  let sent = await applied(n)
  await page.waitForFunction(s => { const f = document.querySelector(s + '[data-testid="tl-frame"]'); return f && f.__timelineEngine && f.__timelineEngine.model && f.__timelineEngine.model.id === 'tl_2' }, TL, { timeout: 6000 }).catch(() => {})
  await page.waitForFunction(c => (document.querySelector(c + '[data-testid="media-cut"][data-cut-id="tl_2"]') || { dataset: {} }).dataset.active === 'true', COL, { timeout: 6000 }).catch(() => {})
  const o2 = await lastOps(n)
  const shown2 = await page.evaluate(s => { const f = document.querySelector(s + '[data-testid="tl-frame"]'); return f && f.__timelineEngine && f.__timelineEngine.model ? f.__timelineEngine.model.id : null }, TL)
  const t2 = await tiles()
  PL.step(sent && o2.length === 1 && o2[0].length === 1 && o2[0][0].op === 'set_active' && o2[0][0].id === 'tl_2' && shown2 === 'tl_2' && t2.find(t => t.id === 'tl_2').active === 'true',
    `${at} 2 CUT-180: double-click on a cut tile opens it in Cut (${JSON.stringify(o2)}, Cut shows ${shown2})`)

  // W23B-3: a cut tile dragged onto the Film's V1 nests it as one clip; the monitor plays the inner cut's clips.
  const geo = await page.evaluate(s => { const l = document.querySelector(s + '[data-testid="tl-lanes"]'), r = l.getBoundingClientRect(); let y = r.top; const rows = {}; for (const e of document.querySelectorAll(s + '.tlv-head')) { const hh = e.getBoundingClientRect().height; rows[e.dataset.row] = { mid: y + hh / 2 }; y += hh } return { x: r.left, w: r.width, rows } }, TL)
  const v1 = geo.rows['track:V1']
  const dnd = (type, cx, cy) => page.evaluate(([s, type, cx, cy]) => { const l = document.querySelector(s + '[data-testid="tl-lanes"]'); const dt = new DataTransfer(); dt.setData('application/x-fs-cut', JSON.stringify({ id: 'tl_1', name: 'Harbour scene' })); (document.elementFromPoint(cx, cy) || l).dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, clientX: cx, clientY: cy, dataTransfer: dt })) }, [TL, type, cx, cy])
  n = await nApplied()
  if (v1) { await dnd('dragover', geo.x + geo.w * 0.4, v1.mid); await dnd('drop', geo.x + geo.w * 0.4, v1.mid) }
  sent = v1 && await applied(n)
  await page.waitForFunction(s => { const f = document.querySelector(s + '[data-testid="tl-frame"]'); const m = f && f.__timelineEngine && f.__timelineEngine.model; return m && m.id === 'tl_2' && m.tracks.some(t => t.items.some(i => i.id && i.id.includes('~'))) }, TL, { timeout: 6000 }).catch(() => {})
  const o3 = await lastOps(n)
  const r3 = await page.evaluate(s => {
    const film = window.__tl.state.timelines.find(t => t.id === 'tl_2'), v1 = film.tracks.find(t => t.id === 'V1').items
    const f = document.querySelector(s + '[data-testid="tl-frame"]'), m = f.__timelineEngine.model
    return { items: v1.map(i => ({ kind: i.source && i.source.kind, ref: i.source && i.source.ref, d: i.duration_frames })), playV1: m.tracks.find(t => t.id === 'V1').items.filter(i => i.type === 'clip').map(i => i.id), playV2: m.tracks.find(t => t.id === 'V2').items.map(i => i.id), total: m.total }
  }, TL)
  PL.step(sent && o3.length === 1 && o3[0][0].clip && o3[0][0].clip.source.kind === 'cut' && o3[0][0].clip.source.ref === 'tl_1' && o3[0][0].track === 'V1'
    && r3.items.length === 1 && r3.items[0].kind === 'cut' && r3.items[0].d === sceneLen
    && r3.playV1.length === sceneClips && r3.playV1.every(id => id.startsWith(r3.playV1[0].split('~')[0] + '~')) && r3.playV2.length === 1 && r3.total === sceneLen,
  `${at} 3 CUT-180: a cut tile dropped on V1 nests the cut as one clip (${JSON.stringify(o3)}; ${JSON.stringify(r3)})`)
  await PL.shot('w23-bins-nested-1600')

  // W23B-4: the nested cut is marked in Media and cannot be deleted (reason in the item); Duplicate adds "copy".
  await page.waitForFunction(c => document.querySelector(c + '[data-testid="media-cut"][data-cut-id="tl_1"] [data-testid="media-cut-nested"]'), COL, { timeout: 6000 }).catch(() => {})
  await menu('tl_1', 'delete')
  const del4 = await page.evaluate(() => { const b = document.querySelector('[data-testid="media-cut-menu-delete"]'); return { off: b.getAttribute('aria-disabled'), title: b.title } })
  n = await nApplied()
  await page.click('[data-testid="media-cut-menu-duplicate"]')
  sent = await applied(n)
  await page.waitForFunction(c => document.querySelectorAll(c + '[data-testid="media-cut"]').length === 3, COL, { timeout: 6000 }).catch(() => {})
  const o4 = await lastOps(n), t4 = await tiles()
  PL.step(del4.off === 'true' && del4.title === 'Inside Film' && sent && o4[0][0].op === 'duplicate_timeline' && o4[0][0].source === 'tl_1' && o4[0][0].activate === false
    && t4.map(t => t.name).join('|') === 'Harbour scene|Film|Harbour scene copy' && t4[0].nested && t4.find(t => t.id === 'tl_2').active === 'true',
  `${at} 4 CUT-180: a nested cut is marked and Delete is off with its reason (${JSON.stringify(del4)}); Duplicate adds the copy, the active cut stays (${JSON.stringify(o4)}; ${JSON.stringify(t4.map(t => [t.id, t.name, t.active, t.nested]))})`)

  // W23B-5: Rename in place (F2 / menu): rename_timeline by id; the head selector shows the new name.
  const copyId = t4[2].id
  await menu(copyId, 'rename')
  await page.click('[data-testid="media-cut-menu-rename"]')
  await page.waitForSelector(COL + '[data-testid="media-cut-rename"]', { timeout: 3000 })
  await page.fill(COL + '[data-testid="media-cut-rename"]', 'Harbour alt')
  n = await nApplied()
  await page.keyboard.press('Enter')
  sent = await applied(n)
  await page.waitForFunction(([c, id]) => ((document.querySelector(c + `[data-testid="media-cut"][data-cut-id="${id}"] [data-testid="media-cut-name"]`) || {}).textContent || '') === 'Harbour alt', [COL, copyId], { timeout: 6000 }).catch(() => {})
  await openSheet()
  await page.waitForFunction(s => [...document.querySelector(s + '[data-testid="tl-cut-pick"]').options].some(o => o.textContent === 'Harbour alt'), TL, { timeout: 6000 }).catch(() => {})
  const o5 = await lastOps(n), p5 = await picks(), t5 = await tiles()
  PL.step(sent && o5[0][0].op === 'rename_timeline' && o5[0][0].timeline === copyId && o5[0][0].name === 'Harbour alt' && JSON.stringify(p5) === JSON.stringify(t5.map(t => [t.id, t.name])),
    `${at} 5 CUT-180: Rename in Media renames that cut (${JSON.stringify(o5)}); head and Media agree ${JSON.stringify(p5)}`)
  await page.click(TL + '[data-testid="tl-cut-close"]').catch(() => {})

  // W23B-6: Delete asks first; Cancel sends nothing; Delete sends delete_timeline; the only cut cannot go.
  await menu(copyId, 'delete')
  await page.click('[data-testid="media-cut-menu-delete"]')
  await page.waitForSelector('[data-testid="media-cut-delete"]', { timeout: 3000 })
  n = await nApplied()
  await page.click('[data-testid="media-cut-delete-no"]')
  const cancelled = (await nApplied()) === n && !(await page.locator('[data-testid="media-cut-delete"]').count())
  await menu(copyId, 'delete')
  await page.click('[data-testid="media-cut-menu-delete"]')
  await page.waitForSelector('[data-testid="media-cut-delete"]', { timeout: 3000 })
  const ask = await page.evaluate(() => document.querySelector('[data-testid="media-cut-delete"]').textContent)
  // The question stays inside the Media column (it never covers the viewer).
  const inside = await page.evaluate(() => { const p = document.querySelector('[data-testid="media-cut-delete"]').getBoundingClientRect(), c = document.querySelector('[data-testid="media-column"]').getBoundingClientRect(); return p.left >= c.left && p.right <= c.right && p.top >= c.top && p.bottom <= c.bottom })
  await page.click('[data-testid="media-cut-delete-yes"]')
  sent = await applied(n)
  await page.waitForFunction(c => document.querySelectorAll(c + '[data-testid="media-cut"]').length === 2, COL, { timeout: 6000 }).catch(() => {})
  const o6 = await lastOps(n), t6 = await tiles()
  PL.step(cancelled && /^Delete Harbour alt\?/.test(ask) && inside && sent && o6.length === 1 && o6[0][0].op === 'delete_timeline' && o6[0][0].id === copyId && t6.length === 2,
    `${at} 6 CUT-180: Delete asks first ("${ask}", inside the column: ${inside}), Cancel sends nothing (${cancelled}), Delete removes the cut (${JSON.stringify(o6)})`)
  await boot(SAMPLE_CUT.state)
  await page.waitForFunction(c => document.querySelectorAll(c + '[data-testid="media-cut"]').length === 1, COL, { timeout: 8000 }).catch(() => {})
  await menu('tl_1', 'delete')
  const only = await page.evaluate(() => { const b = document.querySelector('[data-testid="media-cut-menu-delete"]'); return { off: b.getAttribute('aria-disabled'), title: b.title } })
  await page.keyboard.press('Escape')
  PL.step(only.off === 'true' && only.title === 'The project keeps at least one cut', `${at} 6b CUT-180: the only cut cannot be deleted (${JSON.stringify(only)})`)

  PL.frame = null
  await page.setViewportSize({ width: 1600, height: 1000 })
}
