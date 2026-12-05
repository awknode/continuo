'use strict'
// Film Suite page-live section TlHand (run alone with --only TlHand): the Timeline usable by hand
// (lane fs-t3c). 2b-1 the empty cut shows the editor (monitor, ruler, V2 / V1 / music) with the drop
// hint and "Add takes from Media" in V1; 2b-2 that button opens Media in pick-for-the-cut mode: every
// take and picture has "Add to cut" (tile + lightbox), the selection adds in the order picked, at the
// end of V1 or at the playhead inside the cut (the title says which), one apply = one undo step, back
// on the Timeline with the new clips selected; 2b-3 both take-id spellings (32 hex and dashed) drag and
// add; 2b-4 a file of the artist's folders says why it cannot go in (title + visible on focus).
// The fake /projects/timeline/apply runs the REAL ops twin (page-live/timeline-fake.cjs), with the
// resolver's media facts per ref. Op lists are pinned in checks/fixtures/timeline/artist-ops/add-*.json
// and replayed through the agent tool by tests/backend/test_timeline_artist_parity.py (P12).
const path = require('path')
const { opsBundle } = require('./timeline-fake.cjs')
module.exports = PL => async () => {
  const fs = PL.fs, page = PL.page
  const TL = '[data-slot="timeline"] ', MD = '[data-testid="film-suite-media"] '
  const ROOT = path.join(__dirname, '..', '..')
  const FIX = path.join(__dirname, '..', 'fixtures', 'timeline')
  const RECORD = process.env.TL_RECORD === '1'
  const PROJECT = { project_id: 'prj_' + '7'.repeat(32), name: 'Night Drive', revision: 1, shoot: { revision: 1, state: {} } }
  const DASHED = 'studio:11111111-2222-3333-4444-555555555555'
  const HEX = 'studio:' + 'a1b2c3d4'.repeat(4)
  const PIC = 'imgjob_' + 'b'.repeat(32), PIC2 = 'imgjob_' + 'c'.repeat(32)
  const INFO = frames => ({ media_info: { frames, width: 1280, height: 704, has_audio: true }, source_rate: { num: 24, den: 1 } })
  const STILL = { media_info: { frames: null, width: 1024, height: 1024, has_audio: false }, source_rate: null }
  const RESOLVE = { [DASHED]: INFO(72), [HEX]: INFO(48), [PIC]: STILL, [PIC2]: STILL }
  const EMPTY = { active: 'tl_1', slots: [], timelines: [{ id: 'tl_1', name: 'Cut 1', rate: { num: 24, den: 1 }, format: { width: 1280, height: 704, fit: 'fit' }, start_tc_frame: 86400, transitions: [], markers: [],
    tracks: [{ id: 'V1', kind: 'video', role: 'storyline', enabled: true, locked: false, items: [] }, { id: 'V2', kind: 'video', role: 'overlay', enabled: true, locked: false, items: [] }, { id: 'M1', kind: 'music', enabled: true, locked: false, music: null }] }] }
  const canon = v => JSON.stringify(sort(v))
  function sort(v) { if (Array.isArray(v)) return v.map(sort); if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map(k => [k, sort(v[k])])); return v }
  const INJECT = new Function(opsBundle(PL.NM, ROOT))
  const FAKE = () => {
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}, T = window.__tl
      if (T && url === '/projects/timeline/footage/add') {
        // The backend's answer shape (routes/projects/timeline_footage_1.py): id + probe facts, no path.
        const footage = (body.paths || []).map((p, i) => { const ref = 'file:' + String(i + 1).repeat(64).slice(0, 64); T.resolve[ref] = { media_info: { frames: 144, width: 1280, height: 720, has_audio: false }, source_rate: { num: 24, den: 1 } }; return { ref, name: p.split('/').pop(), kind: 'video', frames: 144, rate: { num: 24, den: 1 } } })
        return { footage, errors: [] }
      }
      if (T && url.startsWith('/projects/timeline/')) {
        T.calls.push({ url, body: JSON.parse(JSON.stringify(body)) })
        if (url === '/projects/timeline/read') return T.state ? { exists: true, revision: T.revision, updated_at: '2026-10-20T12:00:00Z', label: T.label || '', by: T.by || 'artist', state: T.state, sources: [] } : { exists: false, revision: 0, updated_at: null, label: '', by: 'artist', state: null, sources: [] }
        if (url === '/projects/timeline/revisions') { const kept = T.kept && T.kept[body.revision]; return kept ? { exists: true, revision: body.revision, updated_at: '2026-10-20T11:00:00Z', label: (T.labels || {})[body.revision] || '', by: 'artist', state: kept } : { error: { code: 'revision_unknown', message: `revision ${body.revision} is not kept`, retryable: false, next: '' } } }
        if (url === '/projects/timeline/write') {
          if (body.expected_revision !== T.revision) return { error: { code: 'timeline_conflict', message: 'the timeline is at revision ' + T.revision } }
          T.kept = T.kept || {}; T.kept[T.revision] = T.state; T.revision += 1; T.state = body.state; T.by = body.by; T.label = body.label
          ;(T.labels = T.labels || {})[T.revision] = body.label
          return { revision: T.revision, updated_at: '2026-10-20T12:00:00Z', created: [], removed: [], changed: [] }
        }
        if (url === '/projects/timeline/apply') { if (!T.state) T.state = window.__tlEmpty; const out = window.__tlApply(T, body); if (!out.error && !out.dry_run) (T.labels = T.labels || {})[T.revision] = out.label; return out }
        return { error: { code: 'invalid_op', message: 'not faked' } }
      }
      return base(url, opts)
    }
  }
  const boot = async (vp, state, { live = false } = {}) => {
    PL.frame = vp.width === 496 ? { w: 496, h: vp.height } : null
    await page.setViewportSize(vp.width === 496 ? { width: 496 + 960, height: vp.height } : vp)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = live
    await PL.install('full', { before: [INJECT, FAKE] })
    await page.evaluate(([state, empty, resolve, hex]) => {
      window.__tlEmpty = empty
      window.__tl = { calls: [], revision: state ? 1 : 0, state, kept: {}, applied: [], resolve }
      const now = Date.now() / 1000
      window.__fake.feedExtra = [{ kind: 'video', module: 'shoot', item_id: hex, label: 'Rain on the bus window', prompt: 'Rain on the bus window', settings: { duration_seconds: 2, seed: 9 }, target_id: 'comfy-wan-t2v', finished_at: now - 20, has_file: true, kept: false, kept_name: null, kept_at: null }]
    }, [state, EMPTY, RESOLVE, HEX])
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 921 }) }, PROJECT)
    await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"], ' + TL + '[data-testid="tl"][data-state="empty"]', { timeout: 8000 }).catch(() => {})
    await page.waitForTimeout(500)
  }
  const T = () => page.evaluate(() => { const t = window.__tl; return { revision: t.revision, state: t.state, label: t.label, applied: t.applied.length } })
  const v1 = st => (st ? st.timelines[0].tracks[0].items : [])
  const screen = () => page.evaluate(() => document.querySelector('[data-testid="film-suite-page"]').dataset.screen)
  const settle = async () => {
    await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="tl"]'); return e && e.dataset.revision === String(window.__tl.revision) && !e.dataset.busy }, TL, { timeout: 5000 }).catch(() => {})
    await page.waitForTimeout(150)
  }
  const once = async fn => { const n = (await T()).applied; await fn(); await page.waitForFunction(n => window.__tl.applied.length > n, n, { timeout: 4000 }).catch(() => {}); await settle(); return page.evaluate(n => window.__tl.applied.slice(n), n) }
  const pinOps = (name, ops, after, before) => {
    const file = path.join(FIX, 'artist-ops', name + '.json')
    const resolve = Object.fromEntries(Object.entries(RESOLVE).filter(([k]) => k.startsWith('studio:')))
    if (RECORD) fs.writeFileSync(file, JSON.stringify({ name, before: 'inline', before_state: before, resolve, ops, after }, null, 1) + '\n')
    const pinned = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null
    return Boolean(pinned) && canon(pinned.ops) === canon(ops) && canon(pinned.after) === canon(after) && canon(pinned.before_state) === canon(before)
  }
  const cellBtn = (id, testid = 'media-add-cut') => page.evaluate(([s, id, testid]) => {
    const tile = [...document.querySelectorAll(s + '[data-testid="media-tile"]')].find(t => t.dataset.id === id)
    const b = tile && tile.closest('li').querySelector(`[data-testid="${testid}"]`)
    if (!b) return null
    const r = b.getBoundingClientRect(), cs = getComputedStyle(b)
    return { text: b.textContent, off: b.getAttribute('aria-disabled') === 'true', title: b.title, ref: b.dataset.ref || '', w: Math.round(r.width), h: Math.round(r.height), font: parseFloat(cs.fontSize), radius: parseFloat(cs.borderTopLeftRadius), drag: tile.getAttribute('draggable') }
  }, [MD, id, testid])
  const clickCell = id => page.evaluate(([s, id]) => { const tile = [...document.querySelectorAll(s + '[data-testid="media-tile"]')].find(t => t.dataset.id === id); tile.closest('li').querySelector('[data-testid="media-add-cut"]').click() }, [MD, id])
  const SIZES = [{ width: 1600, height: 1000 }, { width: 496, height: 790 }]
  // TLH_ONLY=song / theme runs only that block (counter-checks against an old bundle that stops earlier).
  const ONLY_SONG = process.env.TLH_ONLY === 'song' || process.env.TLH_ONLY === 'theme'
  const SKIP_SONG = process.env.TLH_ONLY === 'theme'

  for (const vp of ONLY_SONG ? [] : SIZES) {
    const W = vp.width
    // --- 2b-1: no document yet, then an empty document: the editor, not a placeholder screen. ---
    for (const [what, state] of [['no document', null], ['empty cut', EMPTY]]) {
      await boot(vp, state)
      const g = await page.evaluate(s => {
        const q = x => document.querySelector(s + x), R = e => { if (!e) return null; const b = e.getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height), r: Math.round(b.right), b: Math.round(b.bottom) } }
        const v1h = [...document.querySelectorAll(s + '.tlv-head')].find(h => h.dataset.row === 'track:V1')
        const lanes = q('[data-testid="tl-lanes"]'), hint = q('[data-testid="tl-empty"]'), btn = q('[data-testid="tl-empty-action"]')
        const lr = lanes && lanes.getBoundingClientRect(), vr = v1h && v1h.getBoundingClientRect()
        return { state: q('[data-testid="tl"]').dataset.state, monitor: R(q('[data-testid="tl-monitor"]')), ruler: Boolean(q('.tlv-head[data-row="ruler"]')), rows: [...document.querySelectorAll(s + '.tlv-head')].map(h => h.dataset.row),
          v1: vr && lr ? { y: Math.round(vr.top), b: Math.round(vr.bottom), x: Math.round(lr.left), r: Math.round(lr.right) } : null, hint: R(hint), hintText: hint ? (hint.querySelector('.tlv-drophint-t') || {}).textContent : '',
          btn: btn ? { ...R(btn), text: btn.textContent, primary: btn.classList.contains('fw-btn-primary'), font: parseFloat(getComputedStyle(btn).fontSize), title: btn.title } : null,
          primaries: document.querySelectorAll(s + '.fw-btn-primary').length, deliver: Boolean(q('[data-testid="tl-deliver-open"]')), tc: (q('[data-testid="tl-tc"]') || {}).textContent }
      }, TL)
      const inV1 = g.hint && g.v1 && g.hint.y >= g.v1.y && g.hint.b <= g.v1.b + 1 && g.hint.x >= g.v1.x && g.hint.r <= g.v1.r + 1
      PL.step(g.monitor && g.monitor.h >= 100 && g.ruler && canon(g.rows) === canon(W === 496 ? ['ruler', 'markers', 'track:V1', 'music'] : ['ruler', 'markers', 'track:V2', 'track:V1', 'music']) && g.tc === '01:00:00:00', `TLH ${W} ${what}: the empty cut shows the editor: monitor ${g.monitor && g.monitor.w + 'x' + g.monitor.h}, rows ${JSON.stringify(g.rows)}, timecode ${g.tc} (state ${g.state})`)
      PL.step(inV1 && g.hintText === undefined && (W === 496 ? g.btn && g.btn.primary && g.btn.text === 'Add takes…' && g.btn.h >= 24 && g.btn.font >= __typeFloor && g.primaries === 1 : !g.btn && g.primaries === 0) /* lane w14-cut item 4 (GEM-003): with the Media column docked (1600) V1 carries no button; with the drawer closed (496) "Add takes…" shows the column */ && !g.deliver, `TLH ${W} ${what}: V1 holds the drop hint and the one primary action (hint ${JSON.stringify(g.hint)} in V1 ${JSON.stringify(g.v1)}; button ${g.btn && g.btn.w + 'x' + g.btn.h} ${g.btn && g.btn.font} px; ${g.primaries} primary; Deliver hidden ${!g.deliver})`)
    }
    const nh = await PL.noHScroll()
    PL.step(nh.scroll && nh.page && !nh.offenders.length, `TLH ${W}: no horizontal scroll on the empty cut ${JSON.stringify(nh.offenders)}`)
    await PL.shot(`timeline-empty-editor-${W}`)

    // --- 2b-2 / 2b-3: "Add takes from Media" -> pick for the cut; Add to cut on a 32-hex take. ---
    await page.click(TL + '[data-testid="tl-add-media"]') /* lane w14-cut item 4: pick mode = the head's + */
    await page.waitForSelector(MD + '[data-testid="media-tile"]', { timeout: 6000 }).catch(() => {})
    await page.waitForTimeout(400)
    const bar = await page.evaluate(s => { const b = document.querySelector(s + '[data-testid="media-cutbar"]'); return b ? { where: b.dataset.where, text: b.textContent, sel: Boolean(b.querySelector('[data-testid="media-add-cut-selection"]')), primaries: [...document.querySelectorAll(s + '.fsp-m-btn.is-cut, ' + s + '.fsp-m-btn.is-primary')].filter(e => e.getClientRects().length).length } : null }, MD)
    const hexBtn = await cellBtn(HEX), dashBtn = await cellBtn(DASHED), picBtn = await cellBtn(PIC)
    PL.step((await screen()) === 'media' && bar && bar.where === 'end' && /For the cut/.test(bar.text) && /Adds at the end of the picture track \(V1\) · a picture lands 3 s long/.test(bar.text) && /Ctrl\+click picks several/.test(bar.text) && bar.sel === false && bar.primaries === 0, `TLH ${W}: "Add takes from Media" opens Media in pick-for-the-cut mode ${JSON.stringify(bar)}`)
    PL.step([hexBtn, dashBtn, picBtn].every(b => b && b.text === 'Add to cut' && !b.off && b.title === 'Add to cut: append at the end of V1' && b.h >= 24 && b.font >= __typeFloor && b.radius >= 2 && b.radius <= 4) && hexBtn.ref === HEX && dashBtn.ref === DASHED && picBtn.ref === PIC, `TLH ${W}: every take (32 hex and dashed) and picture has a visible "Add to cut" whose title says where it lands ${JSON.stringify({ hexBtn, dashBtn, picBtn })}`)
    PL.step(hexBtn && hexBtn.drag === 'true' && dashBtn && dashBtn.drag === 'true', `TLH ${W}: both take-id spellings drag onto the Timeline (draggable ${hexBtn && hexBtn.drag} / ${dashBtn && dashBtn.drag})`)
    await PL.shot(`timeline-pick-media-${W}`)
    const cb = await page.evaluate(s => { const b = document.querySelector(s + '[data-testid="media-cutbar"]'), m = document.querySelector(s.trim()); const r = b.getBoundingClientRect(), p = m.getBoundingClientRect(), first = b.firstElementChild.getBoundingClientRect(), last = b.lastElementChild.getBoundingClientRect(); return { padL: Math.round(first.left - p.left), lastR: Math.round(p.right - last.right), barR: Math.round(p.right - r.right), h: Math.round(r.height) } }, MD)
    PL.step(cb.padL >= 8 && cb.lastR >= 8 && cb.barR >= 0, `TLH ${W}: the pick bar fits the pane with the page's inset (text ${cb.padL} px from the left, last control ${cb.lastR} px from the right, ${cb.h} px high)`)
    let a = await once(() => clickCell(HEX))
    let t = await T()
    const sel1 = await page.evaluate(s => (document.querySelector(s + '[data-testid="tl-selection"]') || {}).textContent || '', TL)
    const barBtns = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="tl-bar"] button')].map(b => { const t = b.querySelector('.fw-btn-t'); return { id: b.dataset.testid, text: t ? t.textContent : '', whole: !t || t.scrollWidth <= t.clientWidth + 1, w: Math.round(b.getBoundingClientRect().width), inBar: b.getBoundingClientRect().right <= document.querySelector(s + '[data-testid="tl-bar"]').getBoundingClientRect().right + 1 } }), TL)
    // w3-cut: zoom moved to the tool row (board E5-A); the bar keeps Add from Media, Cut, Deliver, the tool row the three zoom buttons.
    const zoomBtns = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="tl-tools"] button[data-testid^="tl-zoom"]')].filter(b => { const r = b.getBoundingClientRect(), t = document.querySelector(s + '[data-testid="tl-tools"]').getBoundingClientRect(); return r.width >= 24 && r.right <= t.right + 1 }).length, TL)
    // p5e-cut item 2 (cut decision 12): the three zoom actions are reachable at both sizes: square buttons in the row,
    // or held by the row's More menu when the row is narrower than 14 square buttons need.
    const zoomHeld = await page.evaluate(s => { const m = document.querySelector(s + '[data-testid="tl-tools-more"]'); return m ? (m.dataset.hidden || '').split(',').filter(id => /^zoom-/.test(id)).length : 0 }, TL)
    PL.step(barBtns.length >= 2 && zoomBtns + zoomHeld === 3 && barBtns.every(b => b.whole && b.inBar && b.w >= 24) && !barBtns.some(b => b.id === 'tl-deliver-open') && barBtns.some(b => b.id === 'tl-cut-select') && barBtns.some(b => b.id === 'tl-add-media') && (await page.evaluate(s => { const n = document.querySelector(s + '[data-testid="tl-cut-select"] .tlv-cutname-t'); return Boolean(n) && n.scrollWidth <= n.clientWidth + 1 }, TL)), `TLH ${W}: with a long clip name selected the bar keeps every button inside and the cut name whole (cut-name selector, Add from Media, zoom; no Deliver button, p5e-cut item 3) ${JSON.stringify(barBtns)}`)
    PL.step((await screen()) === 'module' && a.length === 1 && a[0].by === 'artist' && canon(a[0].ops) === canon([{ op: 'append', clip: { source: { kind: 'take', ref: HEX }, label: 'Rain on the bus window' }, track: 'V1' }]) && v1(t.state).length === 1 && v1(t.state)[0].duration_frames === 48 && /^Rain on the bus window · V1 · 48 f/.test(sel1), `TLH ${W}: Add to cut on the 32-hex take: one append on V1 (by artist), back on the Timeline with the new clip selected ("${sel1}"; ${JSON.stringify(a.map(x => x.ops))})`)
    await PL.shot(`timeline-after-add-${W}`)
    if (W !== 1600) continue

    // Multi-select: Ctrl+click the picture, then the dashed take: added in that order, one apply.
    const before2 = (await T()).state
    await page.click(TL + '[data-testid="tl-add-media"]'); await page.waitForTimeout(400)
    await page.click(MD + `[data-testid="media-tile"][data-id="${PIC}"]`, { modifiers: ['Control'] }); await page.waitForTimeout(80)
    await page.click(MD + `[data-testid="media-tile"][data-id="${DASHED}"]`, { modifiers: ['Control'] }); await page.waitForTimeout(150)
    const selBtn = await page.evaluate(s => { const b = document.querySelector(s + '[data-testid="media-add-cut-selection"]'); return { text: b.textContent, disabled: b.disabled, title: b.title, accent: getComputedStyle(b).backgroundColor } }, MD)
    a = await once(() => page.click(MD + '[data-testid="media-add-cut-selection"]'))
    t = await T()
    const sel2 = await page.evaluate(s => (document.querySelector(s + '[data-testid="tl-selection"]') || {}).textContent || '', TL)
    const refs2 = v1(t.state).map(i => i.source.ref)
    PL.step(selBtn.text === 'Add 2 to cut' && !selBtn.disabled && a.length === 1 && a[0].ops.map(o => o.op + ':' + o.clip.source.ref).join(',') === `append:${PIC},append:${DASHED}` && a[0].ops[0].clip.duration_frames === 72 && canon(refs2) === canon([HEX, PIC, DASHED]) && sel2 === '2 clips · 144 f', `TLH: two picked items go in the order picked, in ONE apply (a picture is a 3 s still); both selected after ("${selBtn.text}" → ${JSON.stringify(refs2)}, "${sel2}")`)
    // The same op list as the agent (only takes are pinned: the parity test resolves takes, not pictures).
    // Insert at the playhead: frame 10 is inside the cut; the title says so; the lightbox adds.
    await page.evaluate(() => document.querySelector('[data-slot="timeline"] [data-testid="tl-frame"]').__timelineEngine.seek(10)); await page.waitForTimeout(150)
    const addTitle = await page.evaluate(s => document.querySelector(s + '[data-testid="tl-add-media"]').title, TL)
    await page.click(TL + '[data-testid="tl-add-media"]'); await page.waitForTimeout(400)
    const bar3 = await page.evaluate(s => document.querySelector(s + '[data-testid="media-cutbar"]').dataset.where, MD)
    await page.dblclick(MD + `[data-testid="media-tile"][data-id="${DASHED}"]`)
    await page.waitForSelector('[data-testid="lightbox"] [data-testid="lb-add-cut"]', { timeout: 4000 }).catch(() => {})
    const lb = await page.evaluate(() => { const b = document.querySelector('[data-testid="lightbox"] [data-testid="lb-add-cut"]'); return b ? { title: b.title, off: b.getAttribute('aria-disabled') === 'true', ref: b.dataset.ref } : null })
    await PL.shot('timeline-pick-lightbox-1600')
    const before3 = (await T()).state
    a = await once(() => page.click('[data-testid="lightbox"] [data-testid="lb-add-cut"]')) // E3-A: Cut stays shown under the library and has its own Source-side button
    t = await T()
    const lbGone = await page.locator('[data-testid="lightbox"] [data-testid="lb-add-cut"]').count() === 0
    PL.step(/insert at the playhead 01:00:00:10 on V1/.test(addTitle) && bar3 === 'playhead' && lb && !lb.off && lb.title === 'Add to cut: insert at the playhead 01:00:00:10 on V1' && a.length === 1 && canon(a[0].ops) === canon([{ op: 'insert', clip: { source: { kind: 'take', ref: DASHED }, label: 'The diver turns to camera' }, at_frame: 10, track: 'V1' }]) && v1(t.state)[1].source.ref === DASHED && v1(t.state)[0].duration_frames === 10 && lbGone && (await screen()) === 'module', `TLH: with the playhead inside the cut, Add to cut inserts there (the bar title and the lightbox title say so: "${lb && lb.title}"); V1 ${JSON.stringify(v1(t.state).map(i => i.duration_frames))}`)
    PL.step(pinOps('add-insert-playhead', a[0] && a[0].ops, t.state, before3), 'TLH: Add to cut at the playhead equals the pinned agent-parity fixture artist-ops/add-insert-playhead.json')
    void before2
    // One undo step per add.
    await page.keyboard.press('Control+z'); await settle()
    t = await T()
    PL.step(canon(t.state) === canon(before3), `TLH: Ctrl+Z takes the whole add back in one step (${v1(t.state).length} clips)`)
    // An add from Media can be pinned from a known start: append both spellings at the end.
    await page.evaluate(() => document.querySelector('[data-slot="timeline"] [data-testid="tl-frame"]').__timelineEngine.seek(0)); await page.waitForTimeout(120)
    await boot(vp, EMPTY)
    await page.click(TL + '[data-testid="tl-add-media"]') /* lane w14-cut item 4: pick mode = the head's + */; await page.waitForTimeout(400)
    await page.click(MD + `[data-testid="media-tile"][data-id="${DASHED}"]`, { modifiers: ['Control'] }); await page.waitForTimeout(80)
    await page.click(MD + `[data-testid="media-tile"][data-id="${HEX}"]`, { modifiers: ['Control'] }); await page.waitForTimeout(120)
    a = await once(() => page.click(MD + '[data-testid="media-add-cut-selection"]'))
    t = await T()
    PL.step(a.length === 1 && canon(v1(t.state).map(i => i.source.ref)) === canon([DASHED, HEX]), `TLH: both spellings in one add land in the order picked ${JSON.stringify(v1(t.state).map(i => i.source.ref))}`)
    // Parity pin for a takes-only add, from the empty cut (dashed takes: the resolver of this branch).
    if (a[0]) {
      const dashOnly = a[0].ops.filter(o => o.clip.source.ref === DASHED)
      // The route adds the resolver's media facts before the algebra runs (as __tlApply does).
      const after = await page.evaluate(([empty, ops]) => window.__tlOps.applyOps(empty, ops.map(o => { const f = window.__tl.resolve[o.clip.source.ref]; return { ...o, clip: { ...o.clip, media_info: f.media_info, source_rate: f.source_rate } } })).state, [EMPTY, dashOnly])
      PL.step(pinOps('add-append-end', dashOnly, after, EMPTY), 'TLH: Add to cut at the end equals the pinned agent-parity fixture artist-ops/add-append-end.json')
    }
  }

  // --- 2b-4 (replaced by fs-t4 item 2): a file of the artist's folders now goes in (registered as
  // file:<sha256>, then appended). The full footage flow (picks, drag, source monitor) is section TlFoot. ---
  if (!ONLY_SONG) {
  await boot({ width: 1600, height: 1000 }, EMPTY, { live: true })
  await page.evaluate(() => {
    const now = Date.now() / 1000
    window.__fake.mediaFiles = { 'D:/footage': [{ path: 'D:/footage/street.mp4', name: 'street.mp4', kind: 'video', bytes: 3 * 1048576, modified: now - 10, duration: 6, fps: 24, frame_count: 144, stream_count: 1 }, { path: 'D:/footage/still.png', name: 'still.png', kind: 'image', bytes: 20000, modified: now - 20 }] }
    window.__pickNext = 'D:/footage'
    window.hermesDesktop = Object.assign(window.hermesDesktop || {}, { selectPaths: async () => [window.__pickNext], readFileDataUrl: async () => 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' })
  })
  await page.click(TL + '[data-testid="tl-add-media"]') /* lane w14-cut item 4: pick mode = the head's + */; await page.waitForTimeout(800)
  await page.click(MD + '[data-testid="media-add-folder"]'); await page.waitForTimeout(1200)
  if (await page.locator(MD + '[data-testid="media-show-files"]').count()) await page.click(MD + '[data-testid="media-show-files"]')
  await page.waitForSelector(MD + '[data-testid="media-file-add-cut"]', { timeout: 6000 }).catch(() => {})
  await page.waitForTimeout(300)
  const n0 = (await T()).applied
  const fileBtn = await page.evaluate(s => { const b = document.querySelector(s + '[data-testid="media-file-add-cut"]'); if (!b) return null; b.focus(); const w = b.parentElement.querySelector('[data-testid="media-file-add-cut-why"]'); const r = b.getBoundingClientRect(); return { text: b.textContent, off: b.getAttribute('aria-disabled'), title: b.title, why: w ? w.textContent : '', h: Math.round(r.height), font: parseFloat(getComputedStyle(b).fontSize) } }, MD)
  await PL.shot('timeline-pick-folder-file-1600')
  if (fileBtn) await page.evaluate(s => document.querySelector(s + '[data-testid="media-file-add-cut"]').click(), MD)
  await page.waitForFunction(n => window.__tl.applied.length > n, n0, { timeout: 5000 }).catch(() => {})
  await page.waitForTimeout(300)
  const after = await T()
  PL.step(fileBtn && fileBtn.text === 'Add to cut' && fileBtn.off === null && fileBtn.title === 'Add to cut: append at the end of V1' && fileBtn.why === '' && fileBtn.h >= 24 && fileBtn.font >= __typeFloor && after.applied === n0 + 1 && (await screen()) === 'module' && v1(after.state).length === 1 && v1(after.state)[0].source.kind === 'media' && /^file:[0-9a-f]{64}$/.test(v1(after.state)[0].source.ref), `TLH: a file of your folders has an enabled "Add to cut" that says where it lands; clicking adds it (one apply, kind media, file:<sha256>) ${JSON.stringify(fileBtn)}`)
  }

  // --- item 2: the song into the cut by hand. Music "Use in cut" / "Use IN–OUT" -> place_music, one
  // undo step; dragging the button onto the Timeline's music lane places it at the drop frame. ---
  const LONG = 'b'.repeat(64), MAP = 'd'.repeat(64)
  for (const vp of SKIP_SONG ? [] : SIZES) {
    const W = vp.width
    await boot(vp, EMPTY, { live: true })
    await page.evaluate(() => { window.__fake.tm = { calls: [], by: {}, conflict: false }; window.hermesDesktop.selectPaths = async () => ['C:/music/long-song.wav'] })
    await page.click('[data-seg="music"]'); await page.waitForTimeout(500)
    await require('./audio-edit-open-song.cjs')(page, '[data-slot="shoot"] ')
    // w10-audio item 1 (board E15 ⑦): ONE primary "Use in Cut" with its source select (Mix · IN–OUT | Mix · Whole file)
    // replaces the two header buttons. Same facts: enabled, draggable, >= 24 px, type floor, in view, and the title says
    // what goes where for each source (the 20 s range, then the whole song).
    const USE = '[data-slot="shoot"] [data-testid="aud-use-in-cut"]', SRC = '[data-slot="shoot"] [data-testid="aud-use-source"]'
    // p12-audb (consumer of p12-aud item 2, AUD-025): a song opens with no range (the 0-20 s preset is gone); the step sets
    // IN 0 -> OUT 20 the way Hermes does (bridge set_selection, the same as music.cjs setRange) and then measures as before.
    await page.waitForFunction(() => { const M = window.__fake.music; return Boolean(M && M.states.length && M.windows && [...M.windows].length) }, null, { timeout: 9000 })
    const selId = await page.evaluate(() => {
      const M = window.__fake.music, last = M.states[M.states.length - 1], W = [...M.windows], win = W[W.length - 1]
      const id = 'act_' + Math.random().toString(16).slice(2).padEnd(32, '0').slice(0, 32)
      window.__fake.musicActions = window.__fake.musicActions || { queue: [], acks: [] }
      window.__fake.musicActions.queue.push({ schema: 'studio.music-ui-action/1', window_id: win, action_id: id, action: 'set_selection', payload: { start: 0, end: 20 }, context_epoch: last.context_epoch, created_at: Date.now() / 1000 })
      if (!window.__fake.musicActionsHooked) { window.__fake.musicActionsHooked = true; const prev = window.fakeRest
        window.fakeRest = async (url, opts = {}) => { const A = window.__fake.musicActions
          if (url === '/music/bridge/actions') { const out = A.queue.splice(0); return { ok: true, actions: out } }
          if (url === '/music/bridge/ack') { A.acks.push(opts.body); return { ok: true } }
          return prev(url, opts) } }
      return id
    })
    await page.waitForFunction(i => (window.__fake.musicActions.acks || []).some(a => a.action_id === i), selId, { timeout: 6000 })
    await page.waitForFunction(s => { const b = document.querySelector(s); return b && !b.disabled && b.getAttribute('aria-disabled') !== 'true' && /0:00\.0–0:20\.0/.test(b.title) }, USE, { timeout: 9000 }).catch(() => {})
    const useNow = () => page.evaluate(([u, sr]) => [...document.querySelectorAll(u + ',' + sr)].map(b => { const r = b.getBoundingClientRect(); return { id: b.dataset.testid, text: b.tagName === 'SELECT' ? [...b.options].map(o => o.textContent).join('|') : b.textContent, value: b.value || null, off: b.disabled || b.getAttribute('aria-disabled') === 'true', title: b.title, drag: b.getAttribute('draggable'), h: Math.round(r.height), font: parseFloat(getComputedStyle(b).fontSize), inView: r.right <= (document.getElementById('page') || document.body).getBoundingClientRect().right + 1 } }), [USE, SRC])
    const mb = await useNow()
    await page.selectOption(SRC, 'mix-whole')
    await page.waitForFunction(s => /the whole song/.test((document.querySelector(s) || {}).title || ''), USE, { timeout: 4000 }).catch(() => {})
    const mw = await useNow()
    await page.selectOption(SRC, 'mix-range')
    await page.waitForFunction(s => /0:00\.0–0:20\.0/.test((document.querySelector(s) || {}).title || ''), USE, { timeout: 4000 }).catch(() => {})
    // Changed by w17-gatefix: the two controls are read by data-testid, not by position (Tafel 2 footer puts the source select before the button); same facts.
    const one = (l, id) => { const m = l.filter(b => b.id === id); return m.length === 1 ? m[0] : null }, bU = one(mb, 'aud-use-in-cut'), bS = one(mb, 'aud-use-source'), wU = one(mw, 'aud-use-in-cut'), wS = one(mw, 'aud-use-source')
    PL.step(mb.length === 2 && bU && bS && wU && wS && bU.text === 'Use in Cut' && bS.text === 'Mix · IN–OUT|Mix · Whole file' && bS.value === 'mix-range' && mb.every(b => !b.off && b.h >= 24 && b.font >= __typeFloor && b.inView) && bU.drag === 'true' && /0:00\.0–0:20\.0 of the song on the Cut's music lane/.test(bU.title)
      && mw.length === 2 && wS.value === 'mix-whole' && wU.drag === 'true' && !wU.off && /the whole song on the Cut's music lane/.test(wU.title),
      `TLS ${W}: Audio offers ONE "Use in Cut" with its source (Mix · IN–OUT = the 20 s range, Mix · Whole file = the whole song), draggable for both, the title says what goes where ${JSON.stringify({ range: mb, whole: mw.map(b => [b.value, b.title, b.drag]) })}`)
    await PL.shot(`music-use-in-cut-${W}`)
    // Use IN–OUT: place_music with the range, at the start of the cut.
    let a = await once(() => page.click(USE)) // source Mix · IN–OUT
    let t = await T()
    // Lane w11-cut M-99 (one representation): the song is ONE sound clip on the music-role track; M1 stays empty.
    const tracksNow = t.state ? t.state.timelines[0].tracks : []
    const songs = tracksNow.filter(x => x.kind === 'audio' && x.role === 'music').flatMap(x => x.items)
    const m1 = tracksNow.find(x => x.kind === 'music') && tracksNow.find(x => x.kind === 'music').music === null && songs.length === 1 && songs[0].source.ref === 'file:' + LONG && songs[0].map_id === MAP && songs[0].source_in_frame === 0 ? songs[0] : null
    PL.step((await page.evaluate(() => document.querySelector('[data-testid="film-suite-page"]').dataset.module)) === 'timeline' && a.length === 1 && a[0].by === 'artist' && canon(a[0].ops) === canon([{ op: 'place_music', track_sha256: LONG, map_id: MAP, record_start_frame: 0, source_in_frame: 0, duration_frames: 480 }]) && m1 && m1.duration_frames === 480, `TLS ${W}: "Use IN–OUT" places the 20 s range with the agent's place_music (one apply, by artist) and shows the Timeline ${JSON.stringify(a.map(x => x.ops))}`)
    const lane = await page.evaluate(s => { const l = document.querySelector(s + '[data-testid="tl-lanes"]'); return { len: (document.querySelector(s + '[data-testid="tl-length"]') || {}).textContent || '', music: (rows => !rows.includes('music') && rows.includes('track:A1'))([...document.querySelectorAll(s + '.tlv-head')].map(h => h.dataset.row)), w: l ? Math.round(l.getBoundingClientRect().width) : 0 } }, TL)
    await PL.shot(`timeline-song-placed-${W}`)
    if (W === 1600) PL.step(pinOps('song-in-out', a[0] && a[0].ops, t.state, EMPTY), 'TLS: "Use IN–OUT" equals the pinned agent-parity fixture artist-ops/song-in-out.json')
    // Undo: one step back to the empty cut.
    await page.click(TL + '[data-testid="tl-lanes"]', { position: { x: 30, y: 10 } }).catch(() => {})
    await page.keyboard.press('Control+z'); await settle()
    t = await T()
    PL.step(canon(t.state) === canon(EMPTY) && lane.music, `TLS ${W}: Ctrl+Z takes the song off again in one step (lane ${JSON.stringify(lane)})`)
    if (W !== 1600) continue
    // The whole song by drag: the Use-in-cut payload dropped on the music lane at frame 24.
    await page.click('[data-seg="music"]'); await page.waitForTimeout(300)
    await page.selectOption(SRC, 'mix-whole') // the whole song
    await page.waitForFunction(s => /the whole song/.test((document.querySelector(s) || {}).title || ''), USE, { timeout: 4000 })
    const payload = await page.evaluate(() => new Promise(res => { const b = document.querySelector('[data-slot="shoot"] [data-testid="aud-use-in-cut"]'), dt = new DataTransfer(); b.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt })); res(dt.getData('application/x-fs-song')) }))
    await page.click('[data-seg="timeline"]'); await page.waitForTimeout(400)
    const geo = await page.evaluate(s => { const l = document.querySelector(s + '[data-testid="tl-lanes"]'), r = l.getBoundingClientRect(), h = [...document.querySelectorAll(s + '.tlv-head')]; let y = r.top; const rows = {}; for (const e of h) { const hh = e.getBoundingClientRect().height; rows[e.dataset.row] = y + hh / 2; y += hh } return { x: r.left, ppf: Number(l.dataset.ppf), start: Number(l.dataset.start), music: rows.music, v1: rows['track:V1'] } }, TL)
    const dnd = (type, f, y) => page.evaluate(([s, type, cx, cy, data]) => { const l = document.querySelector(s + '[data-testid="tl-lanes"]'), dt = new DataTransfer(); dt.setData('application/x-fs-song', data); l.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, clientX: cx, clientY: cy, dataTransfer: dt })) }, [TL, type, geo.x + (f - geo.start) * geo.ppf + 0.5, y, payload])
    const n1 = (await T()).applied
    await dnd('dragover', 24, geo.v1); await dnd('drop', 24, geo.v1); await page.waitForTimeout(300)
    const v1Refused = (await T()).applied === n1
    await dnd('dragover', 24, geo.music); await page.waitForTimeout(80)
    const hl = await page.evaluate(s => document.querySelector(s + '[data-testid="tl-lanes"]').dataset.drop, TL)
    a = await once(() => dnd('drop', 24, geo.music))
    t = await T()
    PL.step(JSON.parse(payload || '{}').range === null && v1Refused && hl === '1' && a.length === 1 && canon(a[0].ops) === canon([{ op: 'place_music', track_sha256: LONG, map_id: MAP, record_start_frame: 24, source_in_frame: 0, duration_frames: 720 }]), `TLS: dragging "Use in Cut" (Mix · Whole file) onto the music lane places the whole song at the drop frame (24 f, 720 f long; highlight ${hl}); a drop on V1 places nothing (${v1Refused}) ${JSON.stringify(a.map(x => x.ops))}`)
  }

  // --- item 3 (L8-04): the canvas reads the theme. The harness host is dark; github-light and
  // nous-light are Hermes' own token formulas (apps/desktop/src/styles.css :root) over the preset
  // palettes (apps/shared/src/theme-presets.ts). Measured from canvas pixels: text >= 4.5:1 on its
  // lane, clip edges >= 3:1 against the lane, and a theme switch redraws without a reload. ---
  const light = (fg, primary, seed = '#ffffff', sidebar = '#f6f8fa') => `:root{--theme-fg:${fg};--ui-base:${fg};--ui-accent:${primary};--dt-primary-solid:${primary};--dt-ring:${primary};--dt-primary-solid-foreground:#fcfcfc;
    --ui-bg-chrome:color-mix(in srgb,${seed} 92%,#f3f3f3);--ui-bg-sidebar:${sidebar};--ui-bg-secondary:color-mix(in srgb,${primary} 11%,color-mix(in srgb,${fg} 7%,transparent));--ui-bg-tertiary:color-mix(in srgb,${primary} 8%,color-mix(in srgb,${fg} 5%,transparent));
    --ui-text-primary:color-mix(in srgb,${fg} 94%,transparent);--ui-text-secondary:color-mix(in srgb,${fg} 74%,transparent);--ui-text-tertiary:color-mix(in srgb,${fg} 54%,transparent);--ui-text-quaternary:color-mix(in srgb,${fg} 36%,transparent);
    --ui-stroke-primary:color-mix(in srgb,${primary} 24%,color-mix(in srgb,${fg} 10%,transparent));--ui-stroke-secondary:color-mix(in srgb,${primary} 16%,color-mix(in srgb,${fg} 7%,transparent));--ui-stroke-tertiary:color-mix(in srgb,${primary} 10%,color-mix(in srgb,${fg} 5%,transparent));
    --ui-red:#cf2d56;--ui-yellow:#c08532;--ui-green:#1f8a65;--ui-cyan:#4c7f8c;--ui-blue:#0053fd;--ui-purple:#9e94d5}html,body,#root{background:${seed};color:${fg}}`
  const THEMES = { dark: '', 'github-light': light('#1f2328', '#196d31'), 'nous-light': light('#1f2328', '#0053fd') }
  const TWO = { ...EMPTY, timelines: [{ ...EMPTY.timelines[0], tracks: [{ ...EMPTY.timelines[0].tracks[0], items: [
    { id: 'c_1', type: 'clip', duration_frames: 48, source: { kind: 'take', ref: DASHED }, source_in_frame: 0, source_rate: { num: 24, den: 1 }, media_info: { frames: 72, width: 1280, height: 704, has_audio: true }, audio: 'off', enabled: true, label: 'Night bus pan, wide', note: '', anchors: { in: null, out: null } },
    { id: 'c_2', type: 'clip', duration_frames: 48, source: { kind: 'picture', ref: PIC }, source_in_frame: 0, source_rate: { num: 24, den: 1 }, media_info: { frames: null, width: 1024, height: 1024, has_audio: false }, audio: 'off', enabled: true, label: 'Title card', note: '', anchors: { in: null, out: null } }] }, EMPTY.timelines[0].tracks[1], EMPTY.timelines[0].tracks[2]] }] }
  const measure = () => page.evaluate(s => {
    const c = document.querySelector(s + '[data-testid="tl-canvas"]'), k = c.width / c.getBoundingClientRect().width, g = c.getContext('2d'), l = document.querySelector(s + '[data-testid="tl-lanes"]')
    const lum = p => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) }; return 0.2126 * f(p[0]) + 0.7152 * f(p[1]) + 0.0722 * f(p[2]) }
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return Math.round((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) * 100) / 100 }
    const at = (x, y) => { const d = g.getImageData(Math.round(x * k), Math.round(y * k), 1, 1).data; return [d[0], d[1], d[2]] }
    // Text: the strongest pixel of a label strip against that strip's median (its background).
    const strip = (x, y, w, h) => { const d = g.getImageData(Math.round(x * k), Math.round(y * k), Math.round(w * k), Math.round(h * k)).data, px = []; for (let i = 0; i < d.length; i += 4) px.push([d[i], d[i + 1], d[i + 2]]); px.sort((a, b) => lum(a) - lum(b)); const bg = px[Math.floor(px.length / 2)]; const far = lum(px[0]) < lum(bg) && ratio(px[0], bg) > ratio(px[px.length - 1], bg) ? px[0] : px[px.length - 1]; return { bg, ink: far, ratio: ratio(far, bg) } }
    const rows = {}; let y = 0; for (const h of document.querySelectorAll(s + '.tlv-head')) { const hh = h.getBoundingClientRect().height; rows[h.dataset.row] = { y, h: hh }; y += hh }
    const ppf = Number(l.dataset.ppf), start = Number(l.dataset.start), X = f => (f - start) * ppf
    // w4-cutdel item 1 (board E5-A, replaced behaviour): V2 is hidden at 496; the lane is then the markers row
    // (the other empty lane row).
    const v1 = rows['track:V1'], v2 = rows['track:V2'] || rows.markers
    // The lane: the empty V2 row (V1 is all clips at fit). The edge: the strongest pixel within 4 px of
    // the cut against the take's fill 8 px left of it, and the tile's top line against the lane above.
    const lane = at(X(24), v2.y + v2.h / 2), laneAlt = lane
    const edgeTop = at(X(24), v1.y + 1), laneAbove = at(X(24), v1.y - 3)
    const yc = v1.y + v1.h - 10, fill = at(X(48) - 8, yc)
    let edgeCut = fill; for (let dx = -4; dx <= 4; dx++) { const p = at(X(48) + dx, yc); if (ratio(p, fill) > ratio(edgeCut, fill)) edgeCut = p }
    // Lane p8-fix (charter cut 14): the body-high filmstrip puts the posters against both sides of the cut, so the cut
    // is measured against the picture on each side (the second clip's fill 8 px right of it, same 4 px window).
    const fillR = at(X(48) + 8, yc); let edgeCutR = fillR; for (let dx = -4; dx <= 4; dx++) { const p = at(X(48) + dx, yc); if (ratio(p, fillR) > ratio(edgeCutR, fillR)) edgeCutR = p }
    return { bg: at(X(24), 4), lane, laneAlt, ruler: strip(X(0) + 12, 6, 80, 13), name: strip(X(0) + 4, v1.y + 3, Math.min(100, 48 * ppf - 8), 15),
      edge: { top: ratio(edgeTop, laneAbove), cut: ratio(edgeCut, fill), cutR: ratio(edgeCutR, fillR), lane: ratio(edgeTop, lane) }, laneLum: Math.round(lum(lane) * 1000) / 1000, draws: Number(c.dataset.draws), palette: JSON.parse(c.dataset.palette || 'null') }
  }, TL)
  for (const vp of SIZES) {
    const W = vp.width
    await boot(vp, TWO)
    const seen = {}
    for (const [name, sheet] of Object.entries(THEMES)) {
      await page.evaluate(([css, name]) => { document.querySelectorAll('style[data-tl-theme]').forEach(e => e.remove()); if (css) { const st = document.createElement('style'); st.dataset.tlTheme = name; st.textContent = css; document.head.appendChild(st) } }, [sheet, name])
      await page.waitForTimeout(250)
      const m = await measure()
      seen[name] = m
      const isLight = name !== 'dark'
      // The track header toggles (lock / hide): the product rule keeps them on the header's surface
      // (transparent); their icon reads >= 3:1 (non-text) on it. The harness paints every plain button with
      // a dark stub (film-suite-page-live.cjs:188, standing in for SDK chrome), so the screenshots show dark
      // toggles that Hermes does not draw: the declared product rule is measured, not the stub.
      const tog = await page.evaluate(s => {
        const b = document.querySelector(s + '[data-testid="tl-locked-V1"]'), head = b.closest('.tlv-head') || b.parentElement
        const rgb = t => (/rgba?\(([^)]+)\)/.exec(t) || [, '0,0,0,0'])[1].split(/[ ,/]+/).filter(Boolean).map(Number)
        const lum = p => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) }; return 0.2126 * f(p[0]) + 0.7152 * f(p[1]) + 0.0722 * f(p[2]) }
        const surface = e => { for (let n = e; n; n = n.parentElement) { const c = rgb(getComputedStyle(n).backgroundColor); if (c.length < 4 || c[3] > 0.5) return c.slice(0, 3) } return [255, 255, 255] }
        let own = '', inkExpr = ''; for (const sh of document.styleSheets) { let rs; try { rs = sh.cssRules } catch { continue } for (const r of rs) if (r.selectorText === '.tlv .tlv-tog') { own = r.style.backgroundColor || r.style.background; inkExpr = r.style.color } }
        // The product rule's icon colour resolved where the toggle lives (a probe in its header).
        const probe = document.createElement('span'); probe.style.color = inkExpr; head.appendChild(probe)
        // Any CSS colour (rgb(), color(srgb ...), with alpha) composited over the header through a 1x1 canvas.
        const hd = surface(head), cv = document.createElement('canvas'); cv.width = cv.height = 1
        const g2 = cv.getContext('2d'); g2.fillStyle = `rgb(${hd.join(',')})`; g2.fillRect(0, 0, 1, 1); g2.fillStyle = getComputedStyle(probe).color; g2.fillRect(0, 0, 1, 1)
        const ink = [...g2.getImageData(0, 0, 1, 1).data].slice(0, 3); probe.remove()
        const x = lum(ink.slice(0, 3)), y = lum(hd)
        return { bg: own, head: hd, ink: ink.slice(0, 3), icon: Math.round((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) * 100) / 100, same: own === 'transparent' }
      }, TL)
      PL.step(tog.same && tog.icon >= 3, `TLT ${W} ${name}: the V1 lock toggle sits on the header's own surface (product rule background ${tog.bg}, header ${tog.head}) and its icon ${tog.ink} reads ${tog.icon}:1 on it (>= 3)`)
      PL.step((isLight ? m.laneLum > 0.75 : m.laneLum < 0.05) && m.ruler.ratio >= 4.5 && m.name.ratio >= 4.5 && m.edge.top >= 3 && m.edge.cut >= 3 && m.edge.cutR >= 3, `TLT ${W} ${name}: the canvas follows the theme (lane luminance ${m.laneLum}); ruler text ${m.ruler.ratio}:1 and clip name ${m.name.ratio}:1 (>= 4.5), clip edge ${m.edge.top}:1 against the lane and ${m.edge.cut}:1 / ${m.edge.cutR}:1 at the cut against the picture left / right of it (>= 3) ${JSON.stringify({ lane: m.lane, ruler: m.ruler, name: m.name })}`)
      if (W === 1600 || name !== 'dark') await PL.shot(`timeline-theme-${name}-${W}`)
    }
    PL.step(seen['github-light'].draws > seen.dark.draws && seen['nous-light'].lane.join() === seen['github-light'].lane.join() && seen.dark.lane.join() !== seen['github-light'].lane.join(), `TLT ${W}: switching the theme redraws the canvas in place (draws ${seen.dark.draws} -> ${seen['github-light'].draws} -> ${seen['nous-light'].draws}; no reload)`)
    await page.evaluate(() => document.querySelectorAll('style[data-tl-theme]').forEach(e => e.remove()))
    // The light Media pick mode and the empty editor, for the record (no measure: chrome is Hermes' own tokens).
    if (W === 1600) {
      await page.evaluate(css => { const st = document.createElement('style'); st.dataset.tlTheme = 'nous-light'; st.textContent = css; document.head.appendChild(st) }, THEMES['nous-light'])
      await boot(vp, EMPTY)
      await page.evaluate(css => { const st = document.createElement('style'); st.dataset.tlTheme = 'nous-light'; st.textContent = css; document.head.appendChild(st) }, THEMES['nous-light'])
      await page.waitForTimeout(250)
      await PL.shot('timeline-empty-editor-light-1600')
      await page.click(TL + '[data-testid="tl-add-media"]') /* lane w14-cut item 4: pick mode = the head's + */; await page.waitForTimeout(500)
      await PL.shot('timeline-pick-media-light-1600')
      await page.evaluate(() => document.querySelectorAll('style[data-tl-theme]').forEach(e => e.remove()))
    }
  }
  PL.frame = null
}
