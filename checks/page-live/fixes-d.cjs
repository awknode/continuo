'use strict'
const MC = require('../lib/media-col.cjs') // w39-p2-chrome: the Media column's ONE toggle and ONE library button
// Film Suite page-live section W32Fix5 (--only W32Fix5): lane w32-fix5.
// Item 0 (P1 IMG-216b, maintainer review): P-H3-Image Edit had no Steps (Create got
// it in w31-fix4). The harness serves the REAL catalog projection (model_catalog.public_catalog), so the edit descriptor's
// new Steps control shows on Image like Create's, Hermes reads it in state.model and sets it with set_sampling.
// Media shows a P-H3 Edit picture's steps through the MED-100 path (W31Fix4 1a/1b, render spec of p-h3-image-lora-edit-v1).
// Item 1 (P2 AUD-151): the meter-unsure note on Audio Edit readable in its own place, no bar-only controls.
// Item 2 (P1 GEM-203): both side panels with the shared grip and remembered width; no Image gutter.
// Item 3 (P1 GEM-202): the Media column header: one title row, one funnel filter, a quiet filter line, a count-only footer.
// Item 4 (lane w39-p2-chrome, the artist's mark 3): the Media foot and the page's bottom row meet in one line (W32F_ITEMS=4).
module.exports = PL => async () => {
  const page = PL.page, at = 'W32Fix5', IM = '[data-slot="image"] '
  const ITEMS = (process.env.W32F_ITEMS || '0,1,2,3,4').split(',')
  const agentOnce = (action, payload = {}) => page.evaluate(async ([action, payload]) => {
    const B = window.__fake.bridge, id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join(''), now = Date.now() / 1000
    B.pending.push({ schema: 'studio.image-ui-action/1', action_id: id, window_id: B.window, action, payload, expected_revision: B.revision, context_key: B.state.context_key, created_at: now, expires_at: now + 30 })
    for (let i = 0; i < 200; i += 1) { if (B.acks[id]) return B.acks[id]; await new Promise(r => setTimeout(r, 50)) }
    return null }, [action, payload])
  const agent = async (action, payload = {}) => { for (let n = 0; n < 4; n += 1) { const rev = await page.evaluate(() => window.__fake.bridge.revision); const a = await agentOnce(action, payload); if (!a || a.reason_code !== 'image_state_conflict') return a; await page.waitForFunction(r => window.__fake.bridge.revision > r, rev, { timeout: 8000 }) } return agentOnce(action, payload) }

  if (ITEMS.includes('0')) {
    await page.setViewportSize({ width: 1600, height: 1000 })
    PL.frame = null
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
    await PL.install('full')
    await page.waitForSelector(IM + '[data-testid="fim-model"][data-source="catalog"]', { timeout: 8000 })
    await page.waitForFunction(() => { const st = window.__fake.bridge && window.__fake.bridge.state; return Boolean(st && st.context_key && st.model) }, null, { timeout: 8000 })
    const emptyGenerate = await page.evaluate(s => {
      const b = document.querySelector(s + '[data-testid="fim-generate"]'), n = window.__fake.submits.length
      b.focus(); const e = new MouseEvent('click', { bubbles: true, cancelable: true }); b.dispatchEvent(e)
      return { disabled: b.disabled, aria: b.getAttribute('aria-disabled'), focus: document.activeElement === b, title: b.title, prevented: e.defaultPrevented, unchanged: window.__fake.submits.length === n }
    }, IM)
    PL.step(!emptyGenerate.disabled && emptyGenerate.aria === 'true' && emptyGenerate.focus && emptyGenerate.title === 'Generate · No prompt' /* Changed by w39-p2-detail2 (decided: the form Compare · No prompt uses) */ && emptyGenerate.prevented && emptyGenerate.unchanged, `${at} empty Image Generate is reachable, explains why and is guarded ${JSON.stringify(emptyGenerate)}`)
    const a = await agent('set_model', { family: 'p_h3_image', variant: 'edit' })
    await page.waitForFunction(() => { const st = window.__fake.bridge.state; return Boolean(st && st.model && st.model.target_id === 'p-h3-image-lora-edit-v1') }, null, { timeout: 8000 }).catch(() => {})
    await page.fill(IM + 'textarea[aria-label="Prompt"]', 'A quiet harbour')
    const preset = await page.evaluate(s => {
      const group = document.querySelector(s + '[data-testid="fim-presets"]')
      const buttons = [...group.querySelectorAll('button')]
      const rects = buttons.map(b => { const r = b.getBoundingClientRect(); const range = document.createRange(); range.selectNodeContents(b); return { x: r.x, right: r.right, width: r.width, text: range.getBoundingClientRect().width, segmented: b.classList.contains('fw-seg-b') } })
      const gen = document.querySelector(s + '[data-testid="fim-generate"]')
      return { segmented: group.classList.contains('fw-seg'), rects, title: gen.title }
    }, IM)
    PL.step(preset.segmented && preset.rects.length === 2 && preset.rects.every(r => r.segmented && r.width >= r.text + 12) && preset.rects[0].right <= preset.rects[1].x && preset.title === 'Generate · No reference picture', `${at}: preset segments have padded, separate labels and Edit names the missing reference ${JSON.stringify(preset)}`)
    const field = () => page.evaluate(s => { const e = [...document.querySelectorAll(s + 'input[aria-label="Steps"]')].find(x => x.getClientRects().length); return e ? e.value : null }, IM)
    const steps0 = await field()
    const model0 = await page.evaluate(() => { const st = window.__fake.bridge.state; return st && st.model ? { target: st.model.target_id, steps: (st.model.fields || []).find(f => f.id === 'steps') || null } : null })
    PL.step(Boolean(a && a.ok) && steps0 === '8' && Boolean(model0) && model0.target === 'p-h3-image-lora-edit-v1' && Boolean(model0.steps) && model0.steps.value === 8 && model0.steps.min === 4 && model0.steps.max === 16,
      `${at} 0a: P-H3-Image Edit shows Steps (default 8, 4-16 like Create) on Image and in Hermes' state.model ${JSON.stringify({ ok: a && a.ok, steps0, model0 })}`)
    const b = await agent('set_sampling', { steps: 12 })
    await page.waitForFunction(s => { const e = [...document.querySelectorAll(s + 'input[aria-label="Steps"]')].find(x => x.getClientRects().length); return e && e.value === '12' }, IM, { timeout: 4000 }).catch(() => {})
    const steps1 = await field()
    const model1 = await page.evaluate(() => { const st = window.__fake.bridge.state; const f = st && st.model ? (st.model.fields || []).find(x => x.id === 'steps') : null; return f ? f.value : null })
    const c = await agent('set_sampling', { steps: 17 })
    PL.step(Boolean(b && b.ok) && steps1 === '12' && model1 === 12 && Boolean(c) && !c.ok && c.reason_code === 'image_control_invalid',
      `${at} 0b: Hermes sets P-H3 Edit Steps 12 (the visible field and its published state follow); 17 is refused with the range ${JSON.stringify({ b: b && b.ok, steps1, model1, c })}`)
    await PL.shot('w32-fix5-ph3-edit-steps-1600')
  }

  // ---- Item 1 (P2 AUD-151): beat120-sample on Audio Edit, meter unsure. "Beats only · meter unsure" sat bottom-right in the
  // 28 px ruler and the Markers row cut it to its top quarter; a "Bar 1" flag stood on the waveform and the inspector
  // offered "Jump: 4 bars" for bars that do not exist. Reference: Logic shows no bar ruler numbers and no bar jumps without a
  // time signature. Wanted: the note fully inside its own place (the empty Bars lane) at 1456 and 496, dark and light; no
  // Bar 1 flag; Jump offers beats and Hermes' jump_bars goes by beats.
  if (ITEMS.includes('1')) {
    const SH = '[data-slot="shoot"] '
    const THEMES = require('./music-themes.cjs')
    const paint = mode => page.evaluate(vars => { let st = document.getElementById('music-theme'); if (!vars) { if (st) st.remove(); return } if (!st) { st = document.createElement('style'); st.id = 'music-theme'; document.head.appendChild(st) } st.textContent = ':root{' + Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';') + '}' }, mode === 'light' ? THEMES.light : null)
    const PROJECT = { project_id: 'prj_' + '56'.repeat(16), name: 'Sample film 3', revision: 1, approved_roots: ['C:/music'], shoot: { revision: 1, state: {} } }
    const FAKE = `(${(() => {
      const base = window.fakeRest
      const beats = Array.from({ length: 59 }, (_, i) => i * 0.5 + 0.26)
      const downs = beats.filter(t => t >= 14.26)
      const map = { schema: 'studio.music-map/1', map_id: 'd'.repeat(64), interpretation: { scope: { kind: 'default' }, revision: 0 }, tempo: { grid_source: 'detected_beats', bpm: 120 },
        beats: beats.map(t => ({ time_seconds: t })), downbeats: downs.map(t => ({ time_seconds: t })), bars: [], meter: { status: 'ambiguous', beats_per_bar: null } }
      window.fakeRest = async (url, opts = {}) => {
        const b = opts.body || {}
        if (url === '/music/analyze' && String(b.path || '').includes('long-song')) {
          const a = await base(url, opts)
          return a && !a.error ? { ...a, beats, downbeats: downs, meter: { status: 'ambiguous', candidates: [{ value: 4 }] }, tempo_global: { bpm: 120, confidence: 0.4, status: 'fixed' } } : a
        }
        if (url === '/music/evidence/import-v6') return { ok: true, evidence_id: 'e'.repeat(64) }
        if (url === '/music/evidence/read') return { ok: true, evidence: { schema: 'studio.music-evidence/1', families: { tempo: { candidates: [{ candidate_id: 'cand1', bpm: 120, source: 'beat tracker', relation: 'none', confidence: 0.4 }] }, meter: { status: 'ambiguous', candidates: [] }, downbeats: { status: 'available', events: downs.map(t => ({ time_seconds: t })) } } } }
        if (url === '/music/interpretation/read') return { ok: true, exists: false }
        if (url === '/music/map/resolve') return { ok: true, map }
        return base(url, opts)
      }
    }).toString()})()`
    const boot = async size => {
      PL.frame = size.frame
      await page.setViewportSize({ width: size.frame ? size.w + 960 : size.w, height: size.h })
      await page.evaluate(() => { if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false } }).catch(() => {})
      PL.shootLive = true
      PL.savedStorage = { 'filmSuite.page.module': 'shoot', 'filmSuite.page.jobsOpen': false }
      await PL.install('full', { before: [FAKE] })
      await page.evaluate(() => { window.__fake.unanalysed = false; window.__fake.analyseMs = 100 })
      await page.evaluate(p => {
        const session = new Map()
        Object.defineProperty(window, 'sessionStorage', { configurable: true, value: { getItem: k => session.has(k) ? session.get(k) : null, setItem: (k, v) => session.set(k, String(v)), removeItem: k => session.delete(k) } })
        const before = window.fakeRest
        window.fakeRest = (url, opts) => url === '/projects/open' ? Promise.resolve({ project: p, shoot: { revision: 1, state: { approvedRoots: p.approved_roots } } }) : before(url, opts)
        window.__pickList = ['D:/harbour']; window.hermesDesktop.selectPaths = async () => ['D:/harbour']
        window.__changeShootContext('open-project')
      }, PROJECT)
      const chooser = page.locator('[data-testid="project-start"] button', { hasText: /^Open folder…$/ })
      for (let i = 0; i < 20 && !(await chooser.count()); i++) { await page.waitForSelector('[data-testid="project-start"]', { timeout: 250 }).catch(() => {}); await page.evaluate(() => window.__changeShootContext('open-project')) }
      await chooser.click()
      await page.waitForSelector('[data-seg="music"]', { timeout: 6000 })
      await page.click('[data-seg="music"]')
      await page.waitForSelector(SH + '[data-testid="fmu-empty"]', { timeout: 8000 })
      await page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['C:/music/long-song.wav'] })
      await require('./audio-edit-open-song.cjs')(page, SH)
      await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="mpro"]'); return e && e.dataset.analysis === 'done' }, SH, { timeout: 15000 })
      await page.waitForFunction(() => { const M = window.__fake.music; const st = M && M.states.length ? M.states[M.states.length - 1] : null; return Boolean(st && st.music && st.music.timing) }, null, { timeout: 8000 })
    }
    const measure = () => page.evaluate(s => {
      const q = x => document.querySelector(s + x)
      const nb = q('[data-testid="mpro-nobars"]'), R = e => { const r = e.getBoundingClientRect(); return { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) } }
      const pickup = Boolean(q('[data-testid="aud-pickup"]'))
      if (!nb) return { nb: null, flag: Boolean(q('[data-testid="mpro-bar1"]')), pickup }
      const parent = nb.parentElement, pr = parent.getBoundingClientRect(), r = nb.getBoundingClientRect()
      // Every ancestor that clips (overflow not visible) must hold the whole note.
      let clipped = false
      for (let e = parent; e && e !== document.body; e = e.parentElement) {
        const cs = getComputedStyle(e)
        if (cs.display === 'contents' || (cs.overflowX === 'visible' && cs.overflowY === 'visible')) continue
        const er = e.getBoundingClientRect()
        if (r.left < er.left - 0.5 || r.right > er.right + 0.5 || r.top < er.top - 0.5 || r.bottom > er.bottom + 0.5) clipped = (e.getAttribute('data-testid') || e.className || e.tagName) + ' ' + JSON.stringify(R(e))
      }
      const cx = (Math.max(r.left, pr.left) + Math.min(r.right, pr.right)) / 2, hits = [r.top + 2, (r.top + r.bottom) / 2, r.bottom - 2].map(y => { const h = document.elementFromPoint(cx, y); return Boolean(h && (h === nb || nb.contains(h))) })
      const cs = getComputedStyle(nb)
      return { pickup, nb: { ...R(nb), text: nb.textContent, cut: nb.scrollWidth > nb.clientWidth + 1 }, parent: { ...R(parent), testid: parent.getAttribute('data-testid') }, clipped, hits, color: cs.color, flag: Boolean(q('[data-testid="mpro-bar1"]')) }
    }, SH)
    for (const size of [{ w: 1456, h: 1000, frame: null }, { w: 496, h: 790, frame: { w: 496, h: 790 } }]) {
      await boot(size)
      for (const mode of ['dark', 'light']) {
        await paint(mode)
        await page.waitForFunction(() => !document.getAnimations().some(a => a.playState === 'running'), null, { timeout: 5000 }).catch(() => {})
        const m = await measure()
        const inside = Boolean(m.nb) && m.nb.t >= m.parent.t && m.nb.b <= m.parent.b && m.nb.l >= m.parent.l && m.nb.r <= m.parent.r && m.nb.h >= 14
        PL.step(inside && !m.clipped && !m.nb.cut && m.hits.every(Boolean) && m.nb.text === 'Beats only · meter unsure',
          `${at} 1a ${size.w} ${mode}: "Beats only · meter unsure" is fully readable inside its own place (box ${JSON.stringify(m.nb)} in ${JSON.stringify(m.parent)}, clipped ${m && m.clipped}, on top ${JSON.stringify(m && m.hits)})`)
        PL.step(!m.flag && !m.pickup, `${at} 1b ${size.w} ${mode}: no "Bar 1" flag and no "Pickup before Bar 1" hatch while the meter is unsure (flag ${m.flag}, pickup ${m.pickup})`)
        await PL.shot(`w32-fix5-aud151-${size.w}-${mode}`)
      }
      await paint('dark')
      if (!size.frame) {
        // The inspector's Markers section: Jump offers beats; Hermes' jump_bars goes by beats too (the same function).
        const open = async () => { if (!(await page.$(SH + '[data-blk="markers"] .fw-sec-b'))) { await page.click(SH + '[data-blk="markers"] .fw-sec-h'); await page.waitForSelector(SH + '[data-blk="markers"] .fw-sec-b', { timeout: 4000 }) } }
        await open().catch(() => {})
        const jump = await page.evaluate(s => { const e = document.querySelector(s + '[data-testid="mpro-jump-size"]'); return e ? { label: e.getAttribute('aria-label'), options: [...e.options].map(o => o.textContent), shown: e.options[e.selectedIndex] ? e.options[e.selectedIndex].textContent : null } : null }, SH)
        const sendAction = (action, payload) => page.evaluate(([action, payload]) => {
          const M = window.__fake.music, last = M.states[M.states.length - 1], Wn = [...M.windows], win = Wn[Wn.length - 1]
          const id = 'act_' + Math.random().toString(16).slice(2).padEnd(32, '0').slice(0, 32)
          window.__fake.musicActions = window.__fake.musicActions || { queue: [], acks: [] }
          window.__fake.musicActions.queue.push({ schema: 'studio.music-ui-action/1', window_id: win, action_id: id, action, payload, context_epoch: last.context_epoch, created_at: Date.now() / 1000 })
          if (!window.__fake.musicActionsHooked) { window.__fake.musicActionsHooked = true; const prev = window.fakeRest
            window.fakeRest = async (url, opts = {}) => { const A = window.__fake.musicActions
              if (url === '/music/bridge/actions') return { ok: true, actions: A.queue.splice(0) }
              if (url === '/music/bridge/ack') { A.acks.push(opts.body); return { ok: true } }
              return prev(url, opts) } }
          return id }, [action, payload])
        const ackOf = id => page.waitForFunction(i => (window.__fake.musicActions.acks || []).some(a => a.action_id === i), id, { timeout: 6000 }).then(() => page.evaluate(i => window.__fake.musicActions.acks.find(a => a.action_id === i).ack, id), () => null)
        const s1 = await sendAction('seek', { position: 20.1 }); await ackOf(s1)
        const j = await ackOf(await sendAction('jump_bars', { direction: 1, count: 2 }))
        PL.step(Boolean(jump) && jump.shown === '4 beats' && jump.options.every(o => /beats?$/.test(o)) && jump.label === 'Beats per Alt+arrow jump' && Boolean(j) && j.ok === true && j.applied.unit === 'beat' && Math.abs(j.applied.logical_time - 20.76) < 1e-3,
          `${at} 1c 1456: Jump offers beats, never bars that do not exist (${JSON.stringify(jump)}); Hermes jump_bars {2} from 20.1 s goes 2 beats (20.26, 20.76) to 20.76 s (${JSON.stringify(j && j.applied)})`)
      }
    }
    PL.frame = null
  }

  // ---- Item 2 (P1 GEM-203, DESIGN.md Shared components 5; model: Cut's media-col-split + tl-split-insp): both side panels
  // carry the shared drag grip with a remembered width on Image, Video and Audio; the 37 px strip between the Media column
  // and the Image stage is gone. Measured: a grip on each side at the panel edge (<= 4 px), the gap Media -> work <= 1 px,
  // a drag changes the width inside 200-480 / 220-520, and the width survives a reload.
  if (ITEMS.includes('2')) {
    const PROJECT = { project_id: 'prj_' + '58'.repeat(16), name: 'Harbour', revision: 1, approved_roots: ['C:/music'], shoot: { revision: 1, state: {} } }
    const PAGES = [
      { id: 'image', slot: '[data-slot="image"] ', work: '[data-testid="fim-stage"]', panel: '[data-testid="fim-controls"]', grip: '[data-testid="fw-split-insp"]', key: 'filmSuite.image.mediaWidth' },
      { id: 'shoot', slot: '[data-slot="shoot"] ', work: '[data-testid="fsh-stage"], .fsh .fw-canvas', panel: '[data-testid="fsh-controls"]', grip: '[data-testid="fw-split-insp"]', key: 'filmSuite.shoot.mediaWidth' },
      { id: 'music', slot: '[data-slot="shoot"] ', work: '[data-testid="fmu-main"]', panel: '.aei', grip: '[data-testid="aud-split-insp"]', key: 'filmSuite.music.mediaWidth', song: true }
    ]
    const boot = async (pg, keep) => {
      PL.frame = null
      await page.setViewportSize({ width: 1456, height: 1000 })
      await page.evaluate(([m, keep]) => { if (!keep) for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = m; window.__storage['filmSuite.page.jobsOpen'] = false }, [pg.id, keep])
      PL.shootLive = true; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
      PL.savedStorage = null
      await PL.install('full')
      await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 3201 }) }, PROJECT)
      await page.waitForSelector('[data-testid="frame-bar"]', { timeout: 8000 })
      await page.click(`[data-testid="frame-bar"] [data-testid="frame-page-${pg.id === 'shoot' ? 'shoot' : pg.id}"]`).catch(() => {})
      if (await page.locator(MC.SHOW_COL).count()) await page.click(MC.SHOW_COL)
      if (pg.song) {
        // A reload with the kept storage reopens the song itself; a fresh page shows the chooser.
        await page.waitForSelector(pg.slot + '[data-testid="fmu-empty"], ' + pg.slot + '[data-testid="mpro"]', { timeout: 8000 }) /* AUD-055 */
        if (await page.locator(pg.slot + '[data-testid="fmu-empty"]').count()) {
          await page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['C:/music/long-song.wav'] })
          await require('./audio-edit-open-song.cjs')(page, pg.slot)
        }
        await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="mpro"]'); return e && e.dataset.analysis === 'done' }, pg.slot, { timeout: 15000 })
      }
      await page.waitForSelector('[data-testid="media-column"] [data-testid="media-col-split"]', { timeout: 8000 }).catch(() => {})
      await page.waitForSelector(pg.slot + pg.panel, { timeout: 8000 }).catch(() => {})
      await page.waitForFunction(() => !document.getAnimations().some(a => a.playState === 'running'), null, { timeout: 5000 }).catch(() => {})
    }
    const measure = pg => page.evaluate(pg => {
      const vis = e => e && e.getClientRects().length
      const one = s => [...document.querySelectorAll(s)].find(vis) || null
      const R = e => { if (!e) return null; const r = e.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width) } }
      const col = one('[data-testid="media-column"]'), grid = one('[data-testid="media-col-grid"]'), work = one(pg.slot + pg.work.split(', ').join(', ' + pg.slot)), panel = one(pg.slot + pg.panel)
      const mg = one('[data-testid="media-column"] [data-testid="media-col-split"]'), ig = one(pg.slot + pg.grip)
      const mid = e => { const r = e.getBoundingClientRect(); return r.left + r.width / 2 }
      return { col: R(col), grid: R(grid), work: R(work), panel: R(panel),
        mediaGrip: mg ? { mid: Math.round(mid(mg)), min: mg.getAttribute('aria-valuemin'), max: mg.getAttribute('aria-valuemax'), now: Number(mg.getAttribute('aria-valuenow')) } : null,
        inspGrip: ig ? { mid: Math.round(mid(ig)), min: ig.getAttribute('aria-valuemin'), max: ig.getAttribute('aria-valuemax'), now: Number(ig.getAttribute('aria-valuenow')) } : null,
        stored: window.__storage[pg.key] }
    }, pg)
    const drag = async (sel, dx) => {
      const b = await page.evaluate(s => { const e = [...document.querySelectorAll(s)].find(x => x.getClientRects().length); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 240 } }, sel)
      if (!b) return
      await page.mouse.move(b.x, b.y); await page.mouse.down(); await page.mouse.move(b.x + dx / 2, b.y); await page.mouse.move(b.x + dx, b.y); await page.mouse.up()
    }
    // Maintainer run 137: the column was sized from the MEASURED right panel; a wide column
    // pushed Image under its 900 px container query, the panel moved under the picture, the column shrank, the panel came
    // back - an endless loop. At widths around that edge, with the widest stored column, the layout holds still.
    {
      const pg = PAGES[0], flick = []
      for (const vw of [1000, 1100, 1200, 1300, 1456]) {
        await page.setViewportSize({ width: vw, height: 1000 })
        await page.evaluate(k => { window.__storage[k] = 480 }, pg.key)
        await boot(pg, true)
        await page.setViewportSize({ width: vw, height: 1000 })
        // Wait for the column and the controls to be laid out (a condition, not a fixed time; wait-ratchet).
        await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="media-column"]')].some(e => e.getClientRects().length) && [...document.querySelectorAll('[data-slot="image"] [data-testid="fim-controls"]')].some(e => e.getClientRects().length), null, { timeout: 8000 }).catch(() => {})
        // The layout answers a resize one frame later: the first read could still show the previous layout (red alone in
        // 2 of 3 runs, always one sample, never a loop). Wait until it has held for 12 frames; a loop never holds, the
        // wait then runs out and the samples below report it.
        await page.waitForFunction(() => { const c = [...document.querySelectorAll('[data-testid="media-column"]')].find(e => e.getClientRects().length); const p = [...document.querySelectorAll('[data-slot="image"] [data-testid="fim-controls"]')].find(e => e.getClientRects().length); const v = (c ? Math.round(c.getBoundingClientRect().width) : 0) + '/' + (p ? Math.round(p.getBoundingClientRect().left) : 0); const h = window.__w32hold && window.__w32hold.vw === window.innerWidth ? window.__w32hold : (window.__w32hold = { vw: window.innerWidth, v: null, n: 0 }); if (h.v === v) h.n += 1; else { h.v = v; h.n = 1 } return h.n >= 12 }, null, { polling: 'raf', timeout: 8000 }).catch(() => {})
        const seen = await page.evaluate(async () => { const out = new Set(); for (let i = 0; i < 30; i += 1) { const c = [...document.querySelectorAll('[data-testid="media-column"]')].find(e => e.getClientRects().length); const p = [...document.querySelectorAll('[data-slot="image"] [data-testid="fim-controls"]')].find(e => e.getClientRects().length); out.add((c ? Math.round(c.getBoundingClientRect().width) : 0) + '/' + (p ? Math.round(p.getBoundingClientRect().left) : 0)); await new Promise(r => setTimeout(r, 50)) } return [...out] })
        flick.push({ vw, states: seen })
      }
      PL.step(flick.every(f => f.states.length === 1), `${at} 2f image: the layout holds still with the widest column at 1000-1456 px (one column width / panel position over 1.5 s each, never a loop) ${JSON.stringify(flick)}`)
      await page.evaluate(k => { delete window.__storage[k] }, pg.key)
      await page.setViewportSize({ width: 1456, height: 1000 })
    }
    for (const pg of PAGES) {
      await boot(pg, false)
      const m0 = await measure(pg)
      const gap = m0.grid && m0.work ? m0.work.l - m0.grid.r : null
      PL.step(Boolean(m0.mediaGrip) && Boolean(m0.inspGrip) && Math.abs(m0.mediaGrip.mid - m0.col.r) <= 4 && Math.abs(m0.inspGrip.mid - m0.panel.l) <= 4 && m0.mediaGrip.min === '200' && m0.inspGrip.min === '220' && gap !== null && gap <= 1,
        `${at} 2a ${pg.id} 1456: a grip on both side panels at their edges, Media -> work gap ${gap} px (<= 1) ${JSON.stringify(m0)}`)
      await drag('[data-testid="media-column"] [data-testid="media-col-split"]', 60)
      await page.waitForFunction(([k, w]) => window.__storage[k] === w, [pg.key, m0.col.w + 60], { timeout: 3000 }).catch(() => {})
      await drag(pg.slot + pg.grip, -40)
      await page.waitForFunction(() => !document.getAnimations().some(a => a.playState === 'running'), null, { timeout: 5000 }).catch(() => {})
      const m1 = await measure(pg)
      PL.step(m1.col.w === m0.col.w + 60 && m1.stored === m1.col.w && m1.col.w >= 200 && m1.col.w <= 480 && m1.panel.w === m0.panel.w + 40 && m1.panel.w >= 220 && m1.panel.w <= 520,
        `${at} 2b ${pg.id} 1456: dragging the grips widens Media by 60 (${m0.col.w} -> ${m1.col.w}, stored ${m1.stored}) and the right panel by 40 (${m0.panel.w} -> ${m1.panel.w})`)
      await boot(pg, true)
      const m2 = await measure(pg)
      PL.step(m2.col.w === m1.col.w && m2.panel.w === m1.panel.w && m2.work && m2.grid && m2.work.l - m2.grid.r <= 1,
        `${at} 2c ${pg.id} 1456: after a reload both widths are kept (Media ${m2.col.w}, panel ${m2.panel.w}) and the work still starts at the column (${m2.work && m2.grid ? m2.work.l - m2.grid.r : null} px)`)
      await PL.shot(`w32-fix5-gem203-${pg.id}-1456`)
    }
  }

  // ---- Item 3 (P1 GEM-202, DESIGN.md Shared components 4; model: block 3 title row, the Image bar's ghost icons, Cut's
  // .fw-menu): ONE 36 px title row "Media" + ghost icons Import · Search · Filter · View · Enlarge · Hide; ONE funnel whose
  // menu holds Show (single choice) + Type (ticks) + rating; an active filter = pressed funnel + one quiet line
  // "Kept · Pictures · N"; footer = count + running only. No <select>, no loose type toggles, no footer Import. Hermes'
  // media_filter still sets the filter and the state reports it. 1456 and 496, dark and light.
  if (ITEMS.includes('3')) {
    const THEMES = require('./music-themes.cjs')
    const paint = mode => page.evaluate(vars => { let st = document.getElementById('music-theme'); if (!vars) { if (st) st.remove(); return } if (!st) { st = document.createElement('style'); st.id = 'music-theme'; document.head.appendChild(st) } st.textContent = ':root{' + Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';') + '}' }, mode === 'light' ? THEMES.light : null)
    const COL = '[data-testid="media-column"]'
    const head = () => page.evaluate(c => {
      const col = [...document.querySelectorAll(c)].find(e => e.getClientRects().length); if (!col) return null
      const h = col.querySelector('.fmc-head'), hr = h.getBoundingClientRect()
      const btns = [...h.querySelectorAll('button')].filter(b => b.getClientRects().length)
      const framed = btns.filter(b => { const cs = getComputedStyle(b); return cs.borderTopStyle !== 'none' && parseFloat(cs.borderTopWidth) > 0 && cs.borderTopColor !== 'rgba(0, 0, 0, 0)' && cs.borderTopColor !== 'transparent' })
      const foot = col.querySelector('.fmc-foot')
      return { h: Math.round(hr.height), title: (h.querySelector('.fmc-title') || {}).textContent, labels: btns.map(b => b.getAttribute('aria-label')), framed: framed.map(b => b.getAttribute('aria-label')),
        inside: btns.every(b => { const r = b.getBoundingClientRect(); return r.top >= hr.top - 0.5 && r.bottom <= hr.bottom + 0.5 && r.right <= hr.right + 0.5 }),
        selects: col.querySelectorAll('select').length, types: col.querySelectorAll('.fmc-types, [data-testid^="media-col-type-"]').length, filters: col.querySelectorAll('[data-testid="media-col-filter"]').length,
        footText: foot ? foot.textContent : null, footButtons: foot ? foot.querySelectorAll('button').length : null, line: (col.querySelector('[data-testid="media-col-filter-line"]') || {}).textContent || null,
        pressed: (col.querySelector('[data-testid="media-col-filter"]') || { getAttribute: () => null }).getAttribute('aria-pressed') }
    }, COL)
    // The suite bridge fake of checks/lib/frame-fake.cjs (as MediaColumn's agent steps use it).
    const { FRAME_FAKE, frameData, scriptViews, seedScript } = require('../lib/frame-fake.cjs')
    const agent = (action, payload) => page.evaluate(async ([a, p]) => {
      const B = window.__fm.bridge
      const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
      const now = Date.now() / 1000
      B.pending.push({ schema: 'studio.suite-ui-action/1', action_id: id, window_id: B.window, action: a, payload: p, created_at: now, expires_at: now + 30 })
      if (window.__emit) window.__emit('bridge.action', { surface: 'suite', window_id: B.window, action_id: id })
      for (let i = 0; i < 160; i++) { const x = B.acks.find(y => y.action_id === id); if (x) return x.ack; await new Promise(r => setTimeout(r, 50)) }
      return null }, [action, payload])
    const VIEWS = scriptViews('Harbour')
    const state = () => page.evaluate(() => { const s = window.__fm && window.__fm.bridge.states; const st = s && s.length ? s[s.length - 1] : null; return st ? st.media || null : null })
    for (const size of [{ w: 1456, h: 1000, frame: null }, { w: 496, h: 790, frame: { w: 496, h: 790 } }]) {
      PL.frame = size.frame
      await page.setViewportSize({ width: size.frame ? size.w + 960 : size.w, height: size.h })
      await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
      PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
      await PL.install('full', { before: [seedScript(frameData({ views: VIEWS })), FRAME_FAKE] })
      await page.waitForSelector('[data-slot="image"] [data-testid="fim-stage"]', { timeout: 8000 })
      if (size.frame) { await page.waitForSelector(MC.SHOW_COL, { timeout: 6000 }).catch(() => {}); await page.click(MC.SHOW_COL).catch(() => {}) }
      await page.waitForSelector(COL + ' .fmc-head', { timeout: 8000 })
      for (const mode of ['dark', 'light']) {
        await paint(mode)
        const h0 = await head()
        // Design change w36-media GEM-217 (not a weakened check): the approved head is Media · Filter (search inside) ·
        // Open library · Hide; Import…, Search and View moved into the one funnel menu (checked in 3b). Was Import… ·
        // Search · Filter · View · Enlarge · Hide. Still: one 36 px row, ghost, inside, no <select>, one funnel, footer only.
        // Design change w39-p2-chrome (maintainer review): Open library and Hide left the head for the bar (one toggle, one
        // library button, checked in 4c); the drawer keeps Close (Esc). Was Filter · Open library · Hide|Close.
        const want = size.frame ? ['Filter', 'Close Media'] : ['Filter']
        PL.step(Boolean(h0) && h0.h === 36 && h0.title === 'Media' && JSON.stringify(h0.labels) === JSON.stringify(want) && h0.framed.length === 0 && h0.inside && h0.selects === 0 && h0.types === 0 && h0.filters === 1 && h0.footButtons === 0 && /^\d+( of \d+)? \w+( · \d+ running)?$/.test(h0.footText || '') && !h0.line,
          `${at} 3a ${size.w} ${mode}: one 36 px title row "Media" + ${want.join(' · ')} (ghost, inside), no <select>, no type toggles, one funnel, footer "${h0 && h0.footText}" only ${JSON.stringify(h0)}`)
      }
      await paint('dark')
      // The funnel's menu: Show (radio) + Type (ticks) + rating; Kept + Pictures = pressed funnel + one quiet line.
      await page.click(COL + ' [data-testid="media-col-filter"]')
      await page.waitForSelector(COL + ' [data-testid="media-col-filter-menu"]', { timeout: 4000 })
      const menu = await page.evaluate(c => { const m = document.querySelector(c + ' [data-testid="media-col-filter-menu"]'); return { search: Boolean(m.querySelector('[data-testid="media-col-search"]')), imp: (m.querySelector('[data-testid="media-col-import"]') || {}).textContent || '', heads: [...m.querySelectorAll('.fw-menu-h')].map(e => e.textContent), radios: [...m.querySelectorAll('[role="menuitemradio"]')].map(e => e.textContent.replace(/\s+\d+$/, '')), ticks: [...m.querySelectorAll('[role="menuitemcheckbox"]')].map(e => e.textContent), rating: Boolean(m.querySelector('[data-testid="media-col-min-rating"]')), cls: m.className } }, COL)
      await page.click(COL + ' [data-testid="media-col-bin-kept"]')
      await page.waitForFunction(c => /^Kept · Pictures · \d+$/.test((document.querySelector(c + ' [data-testid="media-col-filter-line"]') || {}).textContent || ''), COL, { timeout: 4000 }).catch(() => {})
      const h1 = await head(), st1 = await state()
      // Type: the page's own type (Pictures on Image) is ticked; ticking Videos adds it.
      await page.click(COL + ' [data-testid="media-col-type-video"]')
      await page.keyboard.press('Escape')
      await page.waitForFunction(c => !document.querySelector(c + ' [data-testid="media-col-filter-menu"]') && /Videos/.test((document.querySelector(c + ' [data-testid="media-col-filter-line"]') || {}).textContent || ''), COL, { timeout: 4000 }).catch(() => {})
      const h1b = await head(), st1b = await state()
      // Design change w36-media GEM-217: the menu also holds Search (top), View (heading) and Import… (last); was Show · Type only.
      PL.step(JSON.stringify(menu.heads) === '["Show","Type","View"]' && menu.search && menu.imp === 'Import…' && menu.radios[0] === 'All media' && menu.radios.includes('Kept') && JSON.stringify(menu.ticks) === '["Pictures","Videos","Sound"]' && menu.rating && /\bfw-menu\b/.test(menu.cls)
        && h1.pressed === 'true' && /^Kept · Pictures · \d+$/.test(h1.line || '') && Boolean(st1) && st1.bin === 'kept' && JSON.stringify(st1.types) === '["image"]'
        && /^Kept · Pictures, Videos · \d+$/.test(h1b.line || '') && Boolean(st1b) && JSON.stringify(st1b.types) === '["image","video"]',
        `${at} 3b ${size.w}: one funnel menu (Search ${menu.search}, heads ${JSON.stringify(menu.heads)}, Import ${JSON.stringify(menu.imp)}, Show ${JSON.stringify(menu.radios)}, Type ${JSON.stringify(menu.ticks)}, rating ${menu.rating}); Kept = pressed funnel + "${h1.line}", + Videos = "${h1b.line}"; Hermes reads ${JSON.stringify(st1 && { bin: st1.bin, types: st1.types })} then ${JSON.stringify(st1b && st1b.types)}`)
      await PL.shot(`w32-fix5-gem202-${size.w}-filtered`)
      if (!size.frame) {
        // Hermes parity: media_filter sets the same filter; the line and the state follow.
        const a = await agent('media_filter', { bin: 'all', types: ['image'] })
        await page.waitForFunction(c => !document.querySelector(c + ' [data-testid="media-col-filter-line"]'), COL, { timeout: 4000 }).catch(() => {})
        const h2 = await head(), st2 = await state()
        PL.step(Boolean(a && a.ok) && !h2.line && h2.pressed === 'false' && Boolean(st2) && st2.bin === 'all',
          `${at} 3c 1456: Hermes media_filter {all, Pictures} (the Image default) clears the filter: no line, funnel not pressed, state bin ${st2 && st2.bin} (${JSON.stringify(a)})`)
      }
    }
    PL.frame = null
  }

  // ---- Item 4 (lane w39-p2-chrome, maintainer note 3): where the Media column's foot meets the
  // page's bottom rows. Measured on Image (1600, 1456), Video, Cut, Audio, Script, Deliver, dark and light: every horizontal
  // line on both sides of the divider in the bottom zone, row heights, text bottoms (same font size = same baseline),
  // backgrounds, the divider and the insets. Base 6c5dc76f: foot line y 934.81, caption line y 920 (14.8 px apart).
  if (ITEMS.includes('4')) {
    const { FRAME_FAKE, frameData, scriptViews, seedScript } = require('../lib/frame-fake.cjs')
    const THEMES = require('./music-themes.cjs')
    const paint = mode => page.evaluate(vars => { let st = document.getElementById('music-theme'); if (!vars) { if (st) st.remove(); return } if (!st) { st = document.createElement('style'); st.id = 'music-theme'; document.head.appendChild(st) } st.textContent = ':root{' + Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';') + '}' }, mode === 'light' ? THEMES.light : null)
    const VIEWS = scriptViews('Harbour')
    const frames = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
    const seam = () => page.evaluate(() => {
      const vis = e => e && e.getClientRects().length
      const col = [...document.querySelectorAll('[data-testid="media-column"]')].find(vis)
      if (!col) return null
      const cr = col.getBoundingClientRect(), foot = col.querySelector('.fmc-foot'), fr = foot.getBoundingClientRect()
      const zoneT = fr.top - 160, zoneB = cr.bottom + 0.5
      const lines = []
      const cssOf = e => getComputedStyle(e)
      for (const e of document.querySelectorAll('#page *')) {
        if (!vis(e)) continue
        const r = e.getBoundingClientRect(); if (r.width < 8 || r.bottom < zoneT || r.top > zoneB) continue
        const inCol = col.contains(e), nearR = r.left >= cr.right - 1.5 && r.left <= cr.right + 48
        if (!inCol && !nearR) continue
        if (inCol && r.right < cr.right - 40) continue
        const cs = cssOf(e)
        for (const side of ['Top', 'Bottom']) {
          const w = parseFloat(cs['border' + side + 'Width']), st = cs['border' + side + 'Style'], c = cs['border' + side + 'Color']
          if (w > 0 && st !== 'none' && !/rgba\(\d+, \d+, \d+, 0\)|transparent/.test(c)) lines.push({ side: inCol ? 'col' : 'page', y: Math.round((side === 'Top' ? r.top : r.bottom - w) * 100) / 100, w, c, cls: (e.className && e.className.baseVal === undefined ? e.className : '').toString().slice(0, 60), tid: e.dataset.testid || '', at: side, l: Math.round(r.left) })
        }
      }
      const textBox = el => { if (!el) return null; const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { if (!n.textContent.trim()) continue; const rg = document.createRange(); rg.selectNodeContents(n); const b = rg.getBoundingClientRect(); if (!b.width) continue; return { t: Math.round(b.top * 100) / 100, b: Math.round(b.bottom * 100) / 100, text: n.textContent.trim().slice(0, 40), fs: getComputedStyle(n.parentElement).fontSize } } return null }
      // The page's lowest row that starts at the divider: the deepest element whose left edge is at the column's edge.
      const rows = [...document.querySelectorAll('#page *')].filter(e => vis(e) && !col.contains(e)).map(e => ({ e, r: e.getBoundingClientRect() })).filter(x => x.r.left >= cr.right - 1.5 && x.r.left <= cr.right + 1.5 && x.r.bottom <= cr.bottom + 0.5 && x.r.bottom >= cr.bottom - 0.5 && x.r.height <= 80 && x.r.height >= 20)
      const row = rows.sort((a, b) => a.r.height - b.r.height)[0]
      const rowText = row ? textBox(row.e) : null
      const firstIn = row ? [...row.e.querySelectorAll('*')].filter(vis).map(e => e.getBoundingClientRect()).filter(b => b.width > 2 && b.height > 2).reduce((m, b) => Math.min(m, b.left), 1e9) : null
      const ccs = getComputedStyle(col)
      return { col: { r: cr.right, b: cr.bottom, divider: ccs.borderRightWidth + ' ' + ccs.borderRightColor, bg: ccs.backgroundColor },
        foot: { t: fr.top, h: fr.height, text: textBox(foot), padL: getComputedStyle(foot).paddingLeft, bg: getComputedStyle(foot).backgroundColor, firstX: Math.round(textBox(foot) ? (() => { const rg = document.createRange(); rg.selectNodeContents(foot); return rg.getBoundingClientRect().left - cr.left })() : -1) },
        row: row ? { cls: String(row.e.className).slice(0, 60), tid: row.e.dataset.testid || '', t: row.r.top, h: row.r.height, bg: getComputedStyle(row.e).backgroundColor, text: rowText, firstInset: firstIn < 1e9 ? Math.round((firstIn - cr.right) * 100) / 100 : null } : null,
        lines: lines.sort((a, b) => a.y - b.y) }
    })
    const PAGES = [['image', 1600], ['image', 1456], ['shoot', 1600], ['timeline', 1600], ['music', 1600], ['script', 1600], ['deliver', 1600]]
    for (const [pg, vw] of PAGES) {
      PL.frame = null
      await page.setViewportSize({ width: vw, height: 1000 })
      await page.evaluate(m => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = m === 'deliver' ? 'timeline' : m; window.__storage['filmSuite.page.jobsOpen'] = false }, pg)
      PL.shootLive = pg !== 'image'; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null; PL.savedStorage = null
      await PL.install('full', { before: [seedScript(frameData({ views: VIEWS })), FRAME_FAKE] })
      await page.waitForSelector('[data-testid="frame-bar"]', { timeout: 8000 }).catch(() => {})
      await page.click(`[data-testid="frame-bar"] [data-testid="frame-page-${pg}"]`).catch(() => {})
      // The page is the bar's current tab, then two frames for its first paint.
      await page.waitForSelector(`[data-testid="frame-bar"] [data-testid="frame-page-${pg}"][aria-selected="true"]`, { timeout: 8000 }).catch(() => {}); await frames()
      if (await page.locator(MC.SHOW_COL).count()) await page.click(MC.SHOW_COL).catch(() => {})
      if (pg === 'image') {
        await page.waitForSelector('[data-testid="media-column"] [data-testid="media-col-item"] button', { timeout: 8000 }).catch(() => {})
        await page.click('[data-testid="media-column"] [data-testid="media-col-item"] button').catch(() => {})
        await page.waitForSelector(IM + '[data-testid="fim-caption"]', { timeout: 6000 }).catch(() => {})
      }
      // The column is shown with its foot laid out (seam() measures it), then two frames.
      await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="media-column"]')].some(c => c.getClientRects().length && c.querySelector('.fmc-foot') && c.querySelector('.fmc-foot').getBoundingClientRect().height > 0), null, { timeout: 8000 }).catch(() => {}); await frames()
      for (const mode of ['dark', 'light']) {
        await paint(mode)
        const m = await seam()
        console.log(`note: SEAM ${pg} ${vw} ${mode} ${JSON.stringify(m)}`)
        await PL.shot(`seam-${pg}-${vw}-${mode}`)
        if (!m) { PL.step(false, `${at} 4 ${pg} ${vw} ${mode}: the Media column is shown`); continue }
        const footLine = m.lines.find(l => l.side === 'col' && l.cls.includes('fmc-foot'))
        // Every page line within the foot's height band either meets the foot's line (<= 0.5 px) or is >= 4 px away:
        // a 1-3 px miss is the fault class of the mark; a line further off is a different row, not a seam.
        const near = m.lines.filter(l => l.side === 'page' && Math.abs(l.y - m.foot.t) > 0.5 && Math.abs(l.y - m.foot.t) < 4)
        const common = Boolean(footLine) && m.foot.h >= 43.5 && m.foot.h <= 44.5 && near.length === 0 && /^1px /.test(m.col.divider)
        if (pg === 'image') {
          // The Image page's bottom row (fim-caption, "Settings differ · picture W × H") sits at the divider: one line, one baseline.
          const capLine = m.lines.find(l => l.side === 'page' && l.tid === 'fim-caption' && l.at === 'Top')
          const ok = common && Boolean(m.row) && m.row.tid === 'fim-caption' && Boolean(capLine) && Math.abs(capLine.y - footLine.y) <= 0.5 && capLine.c === footLine.c && capLine.w === footLine.w
            && Boolean(m.foot.text) && Boolean(m.row.text) && m.foot.text.fs === m.row.text.fs && Math.abs(m.foot.text.b - m.row.text.b) <= 0.5 && m.row.firstInset >= 8 && m.foot.firstX >= 8 && m.row.bg === m.col.bg
          PL.step(ok, `${at} 4 image ${vw} ${mode}: the Media foot meets the caption row across the divider: lines y ${footLine && footLine.y} / ${capLine && capLine.y} (<= 0.5), same colour ${capLine && capLine.c === (footLine && footLine.c)}, text bottoms ${m.foot.text && m.foot.text.b} / ${m.row && m.row.text && m.row.text.b} (<= 0.5), foot ${m.foot.h} px, page content ${m.row && m.row.firstInset} px off the divider ${JSON.stringify({ foot: m.foot, row: m.row, near })}`)
        } else {
          PL.step(common, `${at} 4 ${pg} ${vw} ${mode}: the Media foot is the 44 px bottom row (${m.foot.h}), one 1 px divider (${m.col.divider}), no page line misses its line by 1-3 px ${JSON.stringify({ footY: footLine && footLine.y, near, lines: m.lines.filter(l => l.side === 'page').map(l => [l.y, l.tid || l.cls]) })}`)
        }
      }
      await paint('dark')
      // 4c (w39-p2-chrome, the artist's marks 1 and 2, his complaint as a test): the bar holds the library AND ONE column
      // toggle on every page with the column, at the same x with the column shown and hidden; the head is Media · Filter.
      {
        const bar = () => page.evaluate(() => {
          const one = s => [...document.querySelectorAll('[data-testid="frame-bar"] ' + s)].filter(e => e.getClientRects().length)
          const R = e => { const r = e.getBoundingClientRect(); return { x: Math.round(r.left * 100) / 100, y: Math.round(r.top * 100) / 100 } }
          const lib = one('[data-testid="film-suite-media-tab"]'), tog = one('[data-testid="media-col-show"]')
          const col = [...document.querySelectorAll('[data-testid="media-column"]')].find(e => e.getClientRects().length)
          const head = col ? [...col.querySelectorAll('.fmc-head button')].filter(b => b.getClientRects().length).map(b => b.getAttribute('aria-label')) : null
          return { libs: lib.length, togs: tog.length, lib: lib[0] ? R(lib[0]) : null, tog: tog[0] ? { ...R(tog[0]), pressed: tog[0].getAttribute('aria-pressed'), tip: tog[0].title, glyph: tog[0].innerHTML, look: getComputedStyle(tog[0]).backgroundColor + ' | ' + getComputedStyle(tog[0]).boxShadow } : null, libGlyph: lib[0] ? lib[0].innerHTML : '', shown: Boolean(col), head,
            /* w39-p2-wins item 9: the pressed look = fw-ctl-toggle's pressed tokens (--fw-press fill, no shadow) */ press: (() => { const t = tog[0]; if (!t) return null; const p = document.createElement('i'); p.style.cssText = 'position:absolute;width:1px;height:1px;background:var(--fw-press);color:var(--ui-text-primary)'; t.parentElement.appendChild(p); const w = { bg: getComputedStyle(p).backgroundColor, color: getComputedStyle(p).color }; p.remove(); const c = getComputedStyle(t); return { want: w, bg: c.backgroundColor, color: c.color, shadow: c.boxShadow } })(),
            elsewhere: document.querySelectorAll('[data-testid="media-col-hide"], [data-testid="media-col-enlarge"]').length }
        })
        await page.mouse.move(800, 400)
        const b0 = await bar()
        await page.click(MC.HIDE_COL).catch(() => {})
        await page.mouse.move(800, 400)
        await page.waitForFunction(() => ![...document.querySelectorAll('[data-testid="media-column"]')].some(e => e.getClientRects().length), null, { timeout: 4000 }).catch(() => {})
        const b1 = await bar()
        await PL.shot(`controls-${pg}-${vw}-hidden`)
        await page.click(MC.SHOW_COL).catch(() => {})
        await page.mouse.move(800, 400)
        await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="media-column"]')].some(e => e.getClientRects().length), null, { timeout: 4000 }).catch(() => {})
        const b2 = await bar()
        const same = (a, b) => a && b && Math.abs(a.x - b.x) <= 0.5 && Math.abs(a.y - b.y) <= 0.5
        PL.step(b0.libs === 1 && b0.togs === 1 && b1.libs === 1 && b1.togs === 1 && b0.shown && !b1.shown && b2.shown
          && b0.tog.pressed === 'true' && b0.tog.tip === 'Hide the Media column' && b1.tog.pressed === 'false' && b1.tog.tip === 'Show the Media column'
          && same(b0.tog, b1.tog) && same(b0.lib, b1.lib) && same(b0.tog, b2.tog) && b0.libGlyph !== b0.tog.glyph && b0.tog.look !== b1.tog.look && b2.tog.look === b0.tog.look
          && b0.press && b0.press.bg === b0.press.want.bg && b0.press.color === b0.press.want.color && b0.press.shadow === 'none' && b1.press.bg !== b0.press.want.bg
          && JSON.stringify(b0.head) === '["Filter"]' && b0.elsewhere === 0 && b1.elsewhere === 0,
          `${at} 4c ${pg} ${vw}: ONE library button and ONE column toggle in the bar, pressed = the --fw-press fill of fw-ctl-toggle, no shadow ${JSON.stringify(b0.press)}; shown -> hidden -> shown they keep x/y (toggle ${JSON.stringify(b0.tog && [b0.tog.x, b0.tog.y])} / ${JSON.stringify(b1.tog && [b1.tog.x, b1.tog.y])} / ${JSON.stringify(b2.tog && [b2.tog.x, b2.tog.y])}, library ${JSON.stringify(b0.lib)} / ${JSON.stringify(b1.lib)}), pressed look while shown (${b0.tog && b0.tog.look}) vs hidden (${b1.tog && b1.tog.look}), tooltips Hide/Show, different glyphs; head ${JSON.stringify(b0.head)}`)
        await PL.shot(`controls-${pg}-${vw}-shown`)
      }
    }
  }
}
