const { libOption, libToFolder } = require('../lib/media-filter.cjs') // w36-media: Layers sits in View options
'use strict'
// Film Suite page-live section MediaControl (run alone with --only MediaControl): control layers in Media
// (lane fs-ctrl). Every /media/control answer is the REAL route's (checks/fixtures/media-control/route.json,
// recorded from /media/control/list | extract | use over the live ComfyUI layers of dancer-clip.mp4, a real H3
// take and two pictures). The UI's requests are checked against the route models' fields.
// Covered: Extract chips, progress and Stop; layers grouped under their source (tile badge, detail list);
// the Layers filter; the large viewer (Overlay with opacity, Side by side, Source, Layer, synced scrub for
// clips, keys); marks on a layer; the camera sentence with Copy; "Use as camera" into the Shoot prompt (twice:
// one camera part); "Use as motion guide" (refused without a project in the route's words; with a project it
// lands in the References Motion guide slot); a layer dragged onto that slot in the Shoot side pane. Both
// first-class sizes (1600x1000, the 496x790 pane), dark and light, measured.
const path = require('path')
module.exports = PL => async () => {
  const fs = PL.fs, page = PL.page
  const MD = '[data-testid="film-suite-media"] ', SH = '[data-slot="shoot"] '
  // The recorded sources sat in the lane's input folder; here they live in D:/footage (the folder name of the
  // recording is an install path the page would show in titles).
  const REC = /^C:[\\/]Users[\\/]artist[\\/]Documents[\\/]ComfyUI-Easy-Install[\\/]ComfyUI[\\/]input/
  // The layers were recorded in the lane's own profile folder; a project keeps them in <project>/media/control.
  const REC_LAYERS = /^C:\\Users\\artist\\AppData\\Local\\hermes\\plugin-data\\film-suite\\control-layers/
  const moved = v => typeof v === 'string' ? v.replace(REC, m => (m.includes('/') ? 'D:/footage' : 'D:\\footage')).replace(REC_LAYERS, 'D:\\films\\Night\\media\\control')
    : Array.isArray(v) ? v.map(moved) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, moved(x)])) : v
  const FIX = moved(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'media-control', 'route.json'), 'utf8')))
  const groups = FIX.list.groups
  const DANCER = groups.find(g => g.source_label === 'dancer-clip.mp4')
  const STAND = groups.find(g => g.source_label === 'standing-figure.png')
  const TAKE = groups.find(g => g.derived_from.startsWith('studio:'))
  const D_PATH = DANCER.items[0].source_path, S_PATH = STAND.items[0].source_path
  const ROOT = 'D:/footage'
  const POSE = DANCER.items.find(i => i.layer === 'pose'), D_CAM = DANCER.items.find(i => i.layer === 'camera'), T_CAM = TAKE.items.find(i => i.layer === 'camera')
  const RF = 'minimax-h3-references-v1'
  const SIZES = [{ width: 1600, height: 1000 }, { width: 496, height: 790 }]
  const fg = '#1f2328', primary = '#0053fd', seed = '#ffffff'
  const LIGHT = `:root{--theme-fg:${fg};--ui-base:${fg};--ui-accent:${primary};--dt-primary-solid:${primary};--dt-ring:${primary};--dt-primary-solid-foreground:#fcfcfc;--ui-bg-chrome:color-mix(in srgb,${seed} 92%,#f3f3f3);--ui-bg-sidebar:#f6f8fa;--ui-bg-secondary:color-mix(in srgb,${primary} 11%,color-mix(in srgb,${fg} 7%,transparent));--ui-bg-tertiary:color-mix(in srgb,${primary} 8%,color-mix(in srgb,${fg} 5%,transparent));--ui-text-primary:color-mix(in srgb,${fg} 94%,transparent);--ui-text-secondary:color-mix(in srgb,${fg} 74%,transparent);--ui-text-tertiary:color-mix(in srgb,${fg} 54%,transparent);--ui-stroke-primary:color-mix(in srgb,${primary} 24%,color-mix(in srgb,${fg} 10%,transparent));--ui-stroke-secondary:color-mix(in srgb,${primary} 16%,color-mix(in srgb,${fg} 7%,transparent));--ui-stroke-tertiary:color-mix(in srgb,${primary} 10%,color-mix(in srgb,${fg} 5%,transparent));--ui-red:#cf2d56;--ui-yellow:#c08532;--ui-green:#1f8a65}html,body,#root{background:${seed};color:${fg}}`
  const theme = css => page.evaluate(c => { document.querySelectorAll('style[data-mc-theme]').forEach(e => e.remove()); if (c) { const st = document.createElement('style'); st.dataset.mcTheme = 'x'; st.textContent = c; document.head.appendChild(st) } }, css)
  // The fields each route model takes (dashboard/routes/media/control_1.py); a UI body with any other key is refused there.
  const FIELDS = { extract: ['schema', 'owner_scope', 'source_id', 'path', 'approved_roots', 'layers', 'range_in', 'range_out', 'wait_ms'], status: ['schema', 'owner_scope', 'job_id', 'wait_ms'], stop: ['schema', 'owner_scope', 'job_id'], list: ['schema', 'owner_scope', 'derived_from'], use: ['schema', 'owner_scope', 'item_id', 'use'] }

  const FAKE = ([fix, dPath, sPath, root, take]) => {
    const now = Date.now() / 1000
    const S = window.__fake
    const C = window.__mc = { calls: [], marks: {}, revision: 0, writes: [], copied: [], project: false, statusQueue: [] }
    S.feedExtra = [{ kind: 'video', module: 'shoot', item_id: take.derived_from, label: 'Tracking shot (H3)', prompt: 'Tracking shot', settings: { duration_seconds: 6, seed: 3, fps: 24 }, target_id: 'minimax-h3-t2v', finished_at: now - 20, has_file: true, kept: false, kept_name: null, kept_at: null }]
    const files = [{ path: dPath, name: 'dancer-clip.mp4', kind: 'video', bytes: 4200000, modified: now - 30, duration: 8, fps: 24, frame_count: 192, stream_count: 1 },
      { path: sPath, name: 'standing-figure.png', kind: 'image', bytes: 900000, modified: now - 40 },
      { path: root.replace(/\//g, '\\') + '\\NoLayers.png', name: 'NoLayers.png', kind: 'image', bytes: 800000, modified: now - 50 }]
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async t => { C.copied.push(t) } } })
    HTMLMediaElement.prototype.play = function () { this.dispatchEvent(new Event('play')); return Promise.resolve() }
    const prev = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const b = JSON.parse(JSON.stringify(opts.body || {}))
      if (url.startsWith('/media/control/')) C.calls.push({ url, body: b })
      if (url === '/media/list') return { assets: (b.approved_roots || []).includes(root) ? JSON.parse(JSON.stringify(files)) : [], errors: [], summary: { files_found: files.length, files_returned: files.length } }
      if (url === '/media/control/list') return JSON.parse(JSON.stringify(fix.list))
      if (url === '/media/control/extract') return { schema: 'studio.control-layers/1', job_id: 'ctrljob_' + 'a'.repeat(32), owner_scope: b.owner_scope, source_id: fix.extract_cached.source_id, layers: b.layers, state: 'running', current: b.layers[0], done: [], items: [], problems: [] }
      if (url === '/media/control/status') { await new Promise(r => setTimeout(r, 120)); return C.statusQueue.length > 1 ? C.statusQueue.shift() : C.statusQueue[0] }
      if (url === '/media/control/stop') { C.stopped = true; return { schema: 'studio.control-layers/1', job_id: b.job_id, state: 'running' } }
      if (url === '/media/control/use') {
        // The route's model needs item_id (^file:[0-9a-f]{64}$): without it FastAPI answers 422.
        if (!/^file:[0-9a-f]{64}$/.test(b.item_id || '')) { const e = new Error('422: item_id missing'); e.statusCode = 422; throw e }
        if (b.use === 'camera') { const it = fix.list.groups.flatMap(g => g.items).find(i => i.item_id === b.item_id); return { ...fix.use.camera, text: it.sentence, item_id: it.item_id, reliable: it.camera.reliable } }
        if (b.use === 'motion_guide') return C.project ? fix.use.guide_project : fix.use.guide_no_project
      }
      if (url === '/media/marks/read') return { schema: 'studio.media-marks/1', owner_scope: b.owner_scope, exists: C.revision > 0, revision: C.revision, updated_at: null, items: JSON.parse(JSON.stringify(C.marks)) }
      if (url === '/media/marks/write') {
        C.writes.push(b)
        if (b.expected_revision !== C.revision) return { error: { code: 'media_marks_conflict', message: 'changed' } }
        for (const c of b.changes) { const m = { ...(C.marks[c.item_id] || {}) }; for (const k of ['rating', 'rejected', 'kept', 'tags']) if (k in c) m[k] = c[k]; C.marks[c.item_id] = m }
        C.revision += 1
        return { schema: 'studio.media-marks/1', owner_scope: b.owner_scope, exists: true, revision: C.revision, updated_at: null, items: JSON.parse(JSON.stringify(C.marks)) }
      }
      return prev(url, opts)
    }
  }
  // Shoot on H3 References (local): the select's own change event (at 496 it sits in the Controls sheet).
  const pickTarget = async scope => { // lane w10-video: Model + Mode through the shared picker; no Runs on select
    await require('./video-pick.cjs')(() => page, scope).pickTarget(RF)
    return require('./video-pick.cjs')(() => page, scope).current() // lane p5b-vid: the Model option's value is the selected target
  }
  const boot = async vp => {
    PL.frame = vp.width === 496 ? { w: 496, h: vp.height } : null
    await page.setViewportSize(vp.width === 496 ? { width: 496 + 960, height: vp.height } : vp)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = true
    await PL.install('full')
    await page.evaluate(FAKE, [FIX, D_PATH, S_PATH, ROOT, TAKE])
    await page.evaluate(root => { window.__pickNext = root; window.hermesDesktop.selectPaths = async () => (window.__pickNext ? [window.__pickNext] : []) }, ROOT)
    await PL.decideNoProject()
    await page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
    // Shoot on H3 References (local), the target with a Motion guide.
    await pickTarget(SH)
    await page.fill(SH + '[data-testid="fsh-prompt-input"]', 'She dances alone in the hall.').catch(() => null)
    await page.click('[data-testid="film-suite-media-tab"]')
    await page.waitForSelector(MD, { timeout: 5000 }); await page.waitForTimeout(300)
  }
  const toFiles = async () => {
    await libToFolder(page, MD, 600) // w36-media: the sidebar's folder row (at 496 the place select)
    if (await page.locator(MD + '[data-testid="media-show-files"]').count()) await page.click(MD + '[data-testid="media-show-files"]')
    await page.waitForSelector(MD + '[data-testid="media-file-tile"]', { timeout: 6000 }).catch(() => {})
    await page.waitForTimeout(300)
  }
  const tile = id => `[data-testid="media-file-tile"][data-id="${id.replace(/\\/g, '\\\\')}"]`
  const calls = url => page.evaluate(u => window.__mc.calls.filter(c => c.url === u).map(c => c.body), url)
  const onlyFields = (bodies, kind) => bodies.every(b => Object.keys(b).every(k => FIELDS[kind].includes(k)))
  // Geometry of what is on screen inside the page (the pane at 496): text sizes, control heights, overflow.
  const measure = rootSel => page.evaluate(([sel, floor]) => {
    const root = document.querySelector(sel); if (!root) return null
    const pageBox = document.getElementById('page').getBoundingClientRect()
    const vis = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' }
    const texts = [...root.querySelectorAll('*')].filter(e => vis(e) && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()))
    const small = texts.filter(e => parseFloat(getComputedStyle(e).fontSize) < floor).map(e => `${e.textContent.trim().slice(0, 24)} ${getComputedStyle(e).fontSize}`)
    const ctl = [...root.querySelectorAll('button,select,input[type=range]')].filter(vis)
    const low = ctl.filter(e => e.getBoundingClientRect().height < 24 - 0.5).map(e => `${(e.textContent || e.getAttribute('aria-label') || e.tagName).trim().slice(0, 20)} ${Math.round(e.getBoundingClientRect().height)}`)
    const out = [...root.querySelectorAll('*')].filter(vis).filter(e => { const r = e.getBoundingClientRect(); return r.right > pageBox.right + 1 || r.left < pageBox.left - 1 }).map(e => (e.dataset.testid || e.className || e.tagName).toString().slice(0, 30))
    const radius = ctl.filter(e => e.tagName === 'BUTTON').map(e => parseFloat(getComputedStyle(e).borderTopLeftRadius)).filter(v => v > 4)
    const r = root.getBoundingClientRect()
    return { small, low, out: out.slice(0, 6), radius, box: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }, page: { x: Math.round(pageBox.left), w: Math.round(pageBox.width), h: Math.round(pageBox.height) } }
  }, [rootSel, __typeFloor])
  const clean = m => m && !m.small.length && !m.low.length && !m.out.length && !m.radius.length

  for (const vp of SIZES) {
    const W = vp.width
    await boot(vp)
    await toFiles()
    // --- 1. Layers sit under their source: a badge on the tile, no loose layer tiles. ---
    const badges = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="media-file-tile"]')].map(t => [t.dataset.id.split('\\').pop(), (t.querySelector('[data-testid="media-tile-layers"]') || {}).textContent || '']), MD)
    PL.step(JSON.stringify(badges) === JSON.stringify([['dancer-clip.mp4', '◧ 5'], ['standing-figure.png', '◧ 4'], ['NoLayers.png', '']]),
      `MCTL ${W}: the real layers group under their source file (badge = count of /media/control/list items), none shows as a loose tile ${JSON.stringify(badges)}`)
    // --- 2. Layers filter: Pose keeps the two sources with a pose layer, Camera move only the clip; double-click resets. ---
    const shown = () => page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="media-file-tile"]')].map(t => t.dataset.id.split('\\').pop()), MD)
    // Design change w36-media (board v2): Layers is a row of View options (the bar keeps one row); "All" resets
    // (was a labelled select in the bar, reset by double-click).
    const LF = 'select[data-testid="media-layer-filter"], [data-testid="media-layer-filter"] select'
    const layer = v => libOption(page, MD, 'media-layer-filter', async () => { await page.selectOption(MD + `:is(${LF})`, v); await page.waitForTimeout(150) })
    await layer('pose')
    const fPose = await shown()
    await layer('camera')
    const fCam = await shown()
    await layer('')
    const fAll = await shown()
    const fH = await libOption(page, MD, 'media-layer-filter', () => page.evaluate(([s, q]) => Math.round(document.querySelector(s + `:is(${q})`).getBoundingClientRect().height), [MD, LF]))
    PL.step(JSON.stringify(fPose) === '["dancer-clip.mp4","standing-figure.png"]' && JSON.stringify(fCam) === '["dancer-clip.mp4"]' && fAll.length === 3 && fH >= 24,
      `MCTL ${W}: the Layers filter narrows to sources with that layer (Pose ${fPose.length}, Camera move ${fCam.length}) and All resets (${fAll.length}); select ${fH} px`)
    // --- 3. The detail of the clip: Extract chips (5 for a clip, made ones ticked), the layers listed under it. ---
    await page.click(MD + tile(D_PATH)); await page.waitForTimeout(400)
    const det = await page.evaluate(s => {
      const p = document.querySelector(s + '[data-testid="media-control"]'); if (!p) return null
      return { chips: [...p.querySelectorAll('[data-testid="media-control-extract-layer"]')].map(b => b.textContent + (b.getAttribute('aria-pressed') === 'true' ? '*' : '')),
        layers: [...p.querySelectorAll('[data-testid="media-layer"]')].map(r => r.dataset.layer + ':' + r.dataset.kind), source: (p.querySelector('[data-testid="media-control-layers"]') || {}).dataset?.source || '',
        head: (p.querySelector('[data-testid="media-control-layers"] .fsp-m-dlabel') || {}).textContent }
    }, MD)
    PL.step(det && JSON.stringify(det.chips) === JSON.stringify(['Pose ✓*', 'Depth ✓*', 'Edges ✓', 'Line art ✓', 'Camera move ✓']) && JSON.stringify(det.layers) === '["pose:video","depth:video","edges:video","lineart:video","camera:text"]' && det.source === D_PATH && det.head === 'Layers · 5',
      `MCTL ${W}: the clip's detail offers Extract ▸ Pose · Depth · Edges · Line art · Camera move (made ones ticked) and lists its 5 layers under it ${JSON.stringify(det)}`)
    const pic = async () => { await page.click(MD + tile(S_PATH)); await page.waitForTimeout(300); const c = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="media-control-extract-layer"]')].map(b => b.dataset.layer), MD); await page.click(MD + tile(D_PATH)); await page.waitForTimeout(300); return c }
    const picChips = await pic()
    PL.step(JSON.stringify(picChips) === '["pose","depth","edges","lineart"]', `MCTL ${W}: a picture offers no Camera move ${JSON.stringify(picChips)}`)
    const mDet = await measure(MD + '[data-testid="media-control"]')
    PL.step(clean(mDet), `MCTL ${W} dark: Extract and the layer list: text >= ${__typeFloor} px, controls >= 24 px, radius <= 4 px, nothing outside the page ${JSON.stringify(mDet)}`)
    // The block sits inside the detail column: the detail's own padding, same background, the
    // buttons keep the detail's right inset.
    const inset = await page.evaluate(s => {
      const p = document.querySelector(s + '[data-testid="media-control"]'), name = document.querySelector(s + '[data-testid="media-detail"][data-source="file"] .fsp-m-title, ' + s + '[data-testid="media-detail"][data-source="file"] h3')
      const col = p && (p.closest('.fsp-ctl-fdetail') || p.closest('[data-testid="media-inspector"]')) /* w36-media: the inspector */; if (!p || !col) return null
      const cr = col.getBoundingClientRect(), chips = p.querySelector('[data-testid="media-control-extract"] .fsp-m-dlabel').getBoundingClientRect()
      const right = Math.max(...[...p.querySelectorAll('button')].map(b => b.getBoundingClientRect().right))
      return { left: Math.round(chips.left - cr.left), right: Math.round(cr.right - right), pad: Math.round(parseFloat(getComputedStyle(document.querySelector(s + '[data-testid="media-detail"][data-source="file"]')).paddingLeft)) || Math.round(document.querySelector(s + '[data-testid="media-insp-head"]') ? document.querySelector(s + '[data-testid="media-insp-head"]').firstElementChild.getBoundingClientRect().left - cr.left : 0), bg: getComputedStyle(col).backgroundColor, detailBg: getComputedStyle(document.querySelector(s + '[data-testid="media-detail"][data-source="file"]')).backgroundColor }
    }, MD)
    PL.step(inset && inset.left >= 10 && Math.abs(inset.left - inset.pad) <= 1 && inset.right >= 10 && (inset.bg === inset.detailBg || /^rgba\(0, 0, 0, 0\)$/.test(inset.detailBg)) /* w36-media: the detail is transparent on the inspector: one background */,
      `MCTL ${W}: Extract and Layers sit inside the detail column (inset ${inset && inset.left} px = the detail's padding ${inset && inset.pad}, ${inset && inset.right} px to the right edge, one background) ${JSON.stringify(inset)}`)
    await page.evaluate(s => { const e = document.querySelector(s + '[data-testid="media-control"]'); if (e) e.scrollIntoView({ block: 'center' }) }, MD)
    await PL.shot('mctl-detail-' + W)
    // w12-fix: every Extract chip is the element under its own centre (nothing of the detail, e.g. Continue, lies over it).
    const hit = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="media-control-extract-layer"]')].map(b => { b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(), t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) ; const o = t && !b.contains(t) ? t.closest('[data-testid]') : null; return { layer: b.dataset.layer, ok: !!t && b.contains(t), top: o ? o.dataset.testid : (t ? t.tagName : null), y: Math.round(r.top), h: Math.round(r.height), oy: o ? Math.round(o.getBoundingClientRect().top) : null, oh: o ? Math.round(o.getBoundingClientRect().height) : null } }), MD)
    PL.step(hit.length >= 4 && hit.every(h => h.ok), `MCTL ${W}: every Extract chip is clickable: nothing else lies over its centre ${JSON.stringify(hit)}`)
    // --- 4. Extract: one request with the picked layers, progress while it runs, Stop asks the route and the job ends stopped. ---
    await page.click(MD + '[data-testid="media-control-extract-layer"][data-layer="depth"]'); await page.click(MD + '[data-testid="media-control-extract-layer"][data-layer="camera"]'); await page.waitForTimeout(100)
    await page.evaluate(() => { const J = 'ctrljob_' + 'a'.repeat(32); const base = { schema: 'studio.control-layers/1', job_id: J, owner_scope: 'film_owner:scratch', layers: ['pose', 'camera'], items: [], problems: [] }
      window.__mc.statusQueue = [{ ...base, state: 'running', current: 'pose', done: [] }, { ...base, state: 'running', current: 'camera', done: ['pose'] }, { ...base, state: 'running', current: 'camera', done: ['pose'] }, { ...base, state: 'running', current: 'camera', done: ['pose'] }, { ...base, state: 'running', current: 'camera', done: ['pose'] }] })
    await page.click(MD + '[data-testid="media-control-extract-go"]')
    await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="media-control-extract-status"]'); return e && /Camera move… 1 of 2/.test(e.textContent) }, MD, { timeout: 4000 }).catch(() => {})
    const run = await page.evaluate(s => { const st = document.querySelector(s + '[data-testid="media-control-extract-status"]'), stop = document.querySelector(s + '[data-testid="media-control-extract-stop"]'), bar = st && st.querySelector('.fsp-ctl-bar i')
      return { text: st ? st.querySelector('.fsp-ctl-ptext').textContent : '', state: st ? st.dataset.state : '', stop: stop ? { h: Math.round(stop.getBoundingClientRect().height), text: stop.textContent } : null, bar: bar ? bar.style.width : '', chipsOff: [...document.querySelectorAll(s + '[data-testid="media-control-extract-layer"]')].every(b => b.disabled) } }, MD)
    const ex = await calls('/media/control/extract')
    PL.step(ex.length === 1 && JSON.stringify(ex[0]) === JSON.stringify({ schema: 'studio.control-layers/1', owner_scope: 'film_owner:scratch', path: D_PATH, approved_roots: [ROOT], layers: ['pose', 'camera'] }) && onlyFields(ex, 'extract') &&
      run.text === 'Camera move… 1 of 2' && run.state === 'running' && run.bar === '50%' && run.stop && run.stop.text === 'Stop' && run.stop.h >= 24 && run.chipsOff,
      `MCTL ${W}: Extract sends the picked layers of this file in one /media/control/extract (the route's fields only); while it runs the line says the layer and the count, a bar, Stop ${JSON.stringify({ body: ex[0], run })}`)
    await page.evaluate(() => { const J = 'ctrljob_' + 'a'.repeat(32); window.__mc.statusQueue = [{ schema: 'studio.control-layers/1', job_id: J, owner_scope: 'film_owner:scratch', layers: ['pose', 'camera'], items: [], problems: [], state: 'stopped', current: null, done: ['pose'] }] })
    await page.click(MD + '[data-testid="media-control-extract-stop"]')
    await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="media-control-extract-status"]'); return e && e.dataset.state === 'stopped' }, MD, { timeout: 5000 }).catch(() => {})
    const stopped = await page.evaluate(s => ({ text: (document.querySelector(s + '[data-testid="media-control-extract-status"] .fsp-ctl-ptext') || {}).textContent, go: Boolean(document.querySelector(s + '[data-testid="media-control-extract-go"]')) }), MD)
    const st = await calls('/media/control/stop'), stat = await calls('/media/control/status')
    PL.step(st.length === 1 && st[0].job_id === 'ctrljob_' + 'a'.repeat(32) && onlyFields(st, 'stop') && onlyFields(stat, 'status') && stat.every(b => b.wait_ms === 15000) && stopped.text === 'Stopped · 1 of 2 made' && stopped.go,
      `MCTL ${W}: Stop asks /media/control/stop for that job (nothing is cancelled in ComfyUI: the route ends after the running layer); the line says "${stopped.text}" and Extract is back ${JSON.stringify({ stop: st, polls: stat.length })}`)
    // --- 5. The large view of the pose layer: Overlay with opacity, Side by side, Source, Layer; synced scrub. ---
    await page.click(MD + '[data-testid="media-layer"][data-layer="pose"] [data-testid="media-layer-open"]')
    await page.waitForSelector('[data-testid="ctl-viewer"]', { timeout: 3000 }).catch(() => {})
    await page.evaluate(() => { const r = document.querySelector('[data-testid="ctl-viewer"] [data-mode="overlay"]'); if (r) r.click() })
    await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="ctl-viewer"] video')].every(v => v.readyState >= 1) && document.querySelectorAll('[data-testid="ctl-viewer"] video').length === 2, null, { timeout: 5000 }).catch(() => {})
    const view = () => page.evaluate(() => {
      const v = document.querySelector('[data-testid="ctl-viewer"]'); if (!v) return null
      const st = v.querySelector('[data-testid="ctl-view-stage"]'), src = v.querySelector('[data-testid="ctl-view-source"]'), lay = v.querySelector('[data-testid="ctl-view-layer"]')
      const box = e => { if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) } }
      const pageBox = document.getElementById('page').getBoundingClientRect(), vr = v.getBoundingClientRect()
      return { mode: st ? st.dataset.mode : '', pressed: [...v.querySelectorAll('[data-testid="ctl-view-modes"] button')].filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.dataset.mode),
        src: box(src), lay: box(lay), opacity: lay ? Number(getComputedStyle(lay).opacity) : null, srcTag: src ? src.tagName : '', layTag: lay ? lay.tagName : '', layPath: lay ? decodeURIComponent(lay.currentSrc || lay.src) : '',
        inPage: vr.left >= pageBox.left - 1 && vr.right <= pageBox.right + 1 && vr.top >= pageBox.top - 1 && vr.bottom <= pageBox.bottom + 1, vbox: box(v), pbox: { x: Math.round(pageBox.left), w: Math.round(pageBox.width) },
        times: src && lay && src.tagName === 'VIDEO' ? [src.currentTime, lay.currentTime] : null, clock: (v.querySelector('[data-testid="ctl-view-clock"]') || {}).textContent }
    })
    const ov = await view()
    PL.step(ov && ov.mode === 'overlay' && JSON.stringify(ov.pressed) === '["overlay"]' && ov.srcTag === 'VIDEO' && ov.layTag === 'VIDEO' && Math.abs(ov.opacity - 0.6) < 0.01 && ov.src && ov.lay && ov.src.w >= ov.vbox.w - 40 && Math.abs(ov.src.x - ov.lay.x) <= 1 && Math.abs(ov.src.w - ov.lay.w) <= 1 && Math.abs(ov.src.h - ov.lay.h) <= 1 && ov.layPath.endsWith(POSE.path.replace(/\\/g, '/').split('/').pop()),
      `MCTL ${W}: Overlay lays the pose clip exactly over the source clip at 60 % opacity, both fitted to the view's width ${JSON.stringify({ src: ov && ov.src, lay: ov && ov.lay, opacity: ov && ov.opacity })}`)
    PL.step(ov && ov.inPage, `MCTL ${W}: the large view stays inside the page (in the 496 pane it does not cover the chat) ${JSON.stringify(ov && { v: ov.vbox, page: ov.pbox })}`)
    await page.fill('[data-testid="ctl-view-opacity"] input', '25'); await page.waitForTimeout(100)
    const op = await view()
    await page.dblclick('[data-testid="ctl-view-opacity"] span:first-child'); await page.waitForTimeout(100)
    const opReset = await view()
    PL.step(op && Math.abs(op.opacity - 0.25) < 0.01 && Math.abs(opReset.opacity - 0.6) < 0.01, `MCTL ${W}: the opacity slider sets the layer's opacity (25 % -> ${op && op.opacity}); double-click on its label resets to 60 % (${opReset && opReset.opacity})`)
    // Synced scrub: the source is the clock, the layer follows.
    await page.evaluate(() => { const s = document.querySelector('[data-testid="ctl-view-scrub"]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(s, '0.5'); s.dispatchEvent(new Event('input', { bubbles: true })) })
    await page.waitForTimeout(250)
    const sc = await view()
    await page.keyboard.press('.'); await page.waitForTimeout(200)
    const sc2 = await view()
    PL.step(sc && sc.times && Math.abs(sc.times[0] - 0.5) < 0.02 && Math.abs(sc.times[1] - 0.5) < 0.02 && sc2.times && Math.abs(sc2.times[0] - sc2.times[1]) < 0.02 && sc2.times[0] > sc.times[0],
      `MCTL ${W}: scrubbing moves source and layer together (${JSON.stringify(sc && sc.times)}), "." steps both one frame (${JSON.stringify(sc2 && sc2.times)})`)
    await page.keyboard.press('s'); await page.waitForTimeout(250)
    const side = await view()
    PL.step(side && side.mode === 'side' && side.src && side.lay && (W === 496 ? side.src.y + side.src.h <= side.lay.y + 1 && side.src.w >= 440 : side.src.x + side.src.w <= side.lay.x + 1) && side.inPage,
      `MCTL ${W}: S shows source and layer next to each other without overlap (in the 496 pane one above the other, each the pane's width) ${JSON.stringify(side && { src: side.src, lay: side.lay })}`)
    const opaque = await page.evaluate(() => { const c = getComputedStyle(document.querySelector('[data-testid="ctl-viewer"]')).backgroundColor; const a = c.match(/\/ ([\d.]+)\)|rgba\([^)]*, ([\d.]+)\)/); return { c, alpha: a ? Number(a[1] || a[2]) : 1 } })
    PL.step(opaque.alpha === 1, `MCTL ${W}: the large view's backdrop is opaque (Media does not show through) ${JSON.stringify(opaque)}`)
    await PL.shot('mctl-side-' + W)
    await page.keyboard.press('1'); await page.waitForTimeout(150)
    const only1 = await view()
    await page.keyboard.press('2'); await page.waitForTimeout(150)
    const only2 = await view()
    await page.keyboard.press('o'); await page.waitForTimeout(150)
    PL.step(only1.mode === 'source' && only1.src && !only1.lay && only2.mode === 'layer' && only2.lay && !only2.src, `MCTL ${W}: 1 shows only the source, 2 only the layer ${JSON.stringify([only1.mode, Boolean(only1.lay), only2.mode, Boolean(only2.src)])}`)
    const mView = await measure('[data-testid="ctl-viewer"]')
    PL.step(clean(mView), `MCTL ${W} dark: the large view: text >= ${__typeFloor} px, controls >= 24 px, nothing outside the page ${JSON.stringify(mView)}`)
    await PL.shot('mctl-overlay-' + W)
    // --- 6. Marks on a layer: K keeps it, through the same marks store with the layer's own id. ---
    await page.keyboard.press('k'); await page.waitForTimeout(300)
    const kw = await page.evaluate(() => window.__mc.writes.map(w => w.changes))
    const kept = await page.evaluate(() => { const b = document.querySelector('[data-testid="ctl-view-keep"]'); return b ? { pressed: b.getAttribute('aria-pressed'), text: b.textContent } : null })
    PL.step(JSON.stringify(kw) === JSON.stringify([[{ item_id: POSE.item_id, kept: true }]]) && kept && kept.pressed === 'true' && /Kept/.test(kept.text),
      `MCTL ${W}: K in the large view keeps the layer: one /media/marks/write for its own id (${POSE.item_id.slice(0, 16)}…), the button says Kept ${JSON.stringify({ kw, kept })}`)
    await page.keyboard.press('Escape'); await page.waitForTimeout(200)
    const closed = await page.evaluate(() => ({ open: Boolean(document.querySelector('[data-testid="ctl-viewer"]')), focus: (document.activeElement && document.activeElement.dataset.testid) || '' }))
    PL.step(!closed.open && closed.focus === 'media-layer-open', `MCTL ${W}: Esc closes the large view and gives focus back to the layer row ${JSON.stringify(closed)}`)
    // --- 7. The camera sentence: shown as text, Copy copies the route's sentence. ---
    const camRow = await page.evaluate(s => { const r = document.querySelector(s + '[data-testid="media-layer"][data-layer="camera"]'); return r ? { say: (r.querySelector('[data-user-text="camera"]') || {}).textContent, buttons: [...r.querySelectorAll('button')].map(b => b.textContent) } : null }, MD)
    await page.click(MD + '[data-testid="media-layer"][data-layer="camera"] [data-testid="media-layer-use-copy"]'); await page.waitForTimeout(200)
    const copied = await page.evaluate(() => window.__mc.copied)
    PL.step(camRow && camRow.say === D_CAM.sentence && JSON.stringify(camRow.buttons.slice(1)) === '["Use as camera","Copy"]' && JSON.stringify(copied) === JSON.stringify([D_CAM.sentence]),
      `MCTL ${W}: the camera move reads as the route's sentence ("${camRow && camRow.say}"); Copy puts exactly that on the clipboard`)
    // --- 8. Use as motion guide without a project: refused in the route's words, Shoot untouched. ---
    await page.click(MD + '[data-testid="media-layer"][data-layer="pose"] [data-testid="media-layer-use-guide"]'); await page.waitForTimeout(300)
    const refused = await page.evaluate(s => ({ note: (document.querySelector(s + '[data-testid="media-layer"][data-layer="pose"] [data-testid="media-layer-use-note"]') || {}).textContent, screen: document.querySelector('[data-testid="film-suite-page"]').dataset.screen }), MD)
    PL.step(refused.note === FIX.use.guide_no_project.error.message && refused.screen === 'media', `MCTL ${W}: without a project "Use as motion guide" says the route's refusal and stays in Media ${JSON.stringify(refused)}`)
    // --- 9. Use as camera twice (the take's two-sentence move, then the dancer's): ONE camera part in the Shoot prompt. ---
    await page.click(MD + '[data-testid="media-layer"][data-layer="camera"] [data-testid="media-layer-use-camera"]'); await page.waitForTimeout(500)
    const prompt = () => page.evaluate(s => { const t = document.querySelector(s + '[data-testid="fsh-prompt-input"]'); return { text: t ? t.value : null, screen: document.querySelector('[data-testid="film-suite-page"]').dataset.screen, visible: t ? t.getBoundingClientRect().height > 0 : false } }, SH)
    const p1 = await prompt()
    await page.click('[data-testid="film-suite-media-tab"]'); await page.waitForTimeout(300)
    await page.click(MD + '[data-testid="media-bin"][data-bin="all"]').catch(() => page.selectOption(MD + 'select[data-testid="media-lib-bin"]', 'all')); await page.waitForTimeout(400) // w36-media: the All bin (was the Results switch)
    await page.click(MD + `[data-testid="media-tile"][data-id="${TAKE.derived_from}"]`).catch(() => null); await page.waitForTimeout(300)
    await page.click(MD + '[data-testid="media-layer"][data-layer="camera"] [data-testid="media-layer-use-camera"]').catch(() => null); await page.waitForTimeout(500)
    const p2 = await prompt()
    await page.click('[data-testid="film-suite-media-tab"]'); await page.waitForTimeout(300)
    await toFiles(); await page.click(MD + tile(D_PATH)); await page.waitForTimeout(300)
    await page.click(MD + '[data-testid="media-layer"][data-layer="camera"] [data-testid="media-layer-use-camera"]'); await page.waitForTimeout(500)
    const p3 = await prompt()
    const useBodies = await calls('/media/control/use')
    const camLine = s => `Camera: ${s.replace(/^The camera\s+/i, '')}`
    PL.step(p1.screen === 'module' && p1.text === 'She dances alone in the hall.\n' + camLine(D_CAM.sentence) && p2.text === 'She dances alone in the hall.\n' + camLine(T_CAM.sentence) && p3.text === p1.text && onlyFields(useBodies, 'use') && useBodies.filter(b => b.use === 'camera').map(b => b.item_id).join() === [D_CAM.item_id, T_CAM.item_id, D_CAM.item_id].join(),
      `MCTL ${W}: "Use as camera" opens Shoot and puts the sentence in ONE camera line under the typed prompt; the take's two-sentence move replaces it whole, the dancer's again restores it ${JSON.stringify({ p1: p1.text, p2: p2.text, p3: p3.text })}`)
    // --- 10. With a project: Use as motion guide lands the pose clip in the References Motion guide slot. ---
    await page.click('[data-testid="film-suite-media-tab"]'); await page.waitForTimeout(300)
    await page.evaluate(() => { window.__mc.project = true })
    await toFiles(); await page.click(MD + tile(D_PATH)); await page.waitForTimeout(300)
    await page.click(MD + '[data-testid="media-layer"][data-layer="pose"] [data-testid="media-layer-use-guide"]'); await page.waitForTimeout(600)
    const slot = () => page.evaluate(s => { const e = document.querySelector(s + '[data-testid="fsh-slot"][data-slot-id="control_video"]'); return e ? [...e.querySelectorAll('[data-testid="fsh-slot-item"]')].map(i => i.dataset.path) : null }, SH)
    const g1 = await slot(), gScreen = await page.evaluate(() => document.querySelector('[data-testid="film-suite-page"]').dataset.screen)
    PL.step(gScreen === 'module' && JSON.stringify(g1) === JSON.stringify([FIX.use.guide_project.path]), `MCTL ${W}: with a project "Use as motion guide" opens Shoot with the layer clip in the References Motion guide (the route's path) ${JSON.stringify({ gScreen, g1 })}`)
    await PL.shot('mctl-shoot-guide-' + W)
    // --- 11. Light theme: the detail and the large view keep their measures. ---
    await page.click('[data-testid="film-suite-media-tab"]'); await page.waitForTimeout(300)
    await toFiles(); await page.click(MD + tile(D_PATH)); await page.waitForTimeout(300)
    await theme(LIGHT); await page.waitForTimeout(200)
    const lDet = await measure(MD + '[data-testid="media-control"]')
    await page.click(MD + '[data-testid="media-layer"][data-layer="depth"] [data-testid="media-layer-open"]'); await page.waitForTimeout(500)
    const lView = await measure('[data-testid="ctl-viewer"]')
    const lBg = await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid="ctl-viewer"]')).backgroundColor)
    const light = (c => { const m = c.match(/color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)/); if (m) return [m[1], m[2], m[3]].every(v => Number(v) > 0.8); const r = c.match(/rgba?\((\d+), (\d+), (\d+)/); return Boolean(r) && [r[1], r[2], r[3]].every(v => Number(v) > 200) })(lBg)
    PL.step(clean(lDet) && clean(lView) && light, `MCTL ${W} light: detail and large view keep text, control and bounds measures on the light theme (bg ${lBg}) ${JSON.stringify({ lDet, lView })}`)
    await PL.shot('mctl-light-' + W)
    await page.keyboard.press('Escape'); await theme('')
  }
  PL.frame = null

  // --- 12. Drag a layer from Media onto the Motion guide slot of the Shoot side pane (1600). ---
  await boot({ width: 1600, height: 1000 })
  await toFiles()
  await page.evaluate(() => window.__setWithPane(true)); await page.waitForTimeout(800)
  const side = '#side [data-testid="fsh-slot"][data-slot-id="control_video"]'
  // Shoot runs in one view at a time: the side pane takes it over, as the artist would.
  // Wait for the hand-over offer (a condition, not a delay), take Video over, wait for its slots.
  // ... and for it to be offered (enabled: the folder just added is saved, no Video work in flight).
  await page.waitForFunction(() => document.querySelector('#side [data-testid="fsh"]') || [...document.querySelectorAll('#side button')].some(b => b.textContent.trim() === 'Use Video here' && !b.disabled), null, { timeout: 12000 }).catch(() => {})
  if (!(await page.locator('#side [data-testid="fsh"]').count())) await page.locator('#side button', { hasText: 'Use Video here' }).click({ timeout: 3000 }).catch(() => null)
  await page.waitForSelector('#side [data-testid="fsh-slot"]', { timeout: 8000 }).catch(() => {})
  await page.evaluate(v => { const e = [...document.querySelectorAll(document.querySelector('#side [data-testid="fsh-target"]') ? '#side [data-testid="fsh-target"]' : '#side select')].find(s => [...s.options].some(o => o.value === v)); if (!e || e.value === v) return; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(e, v); e.dispatchEvent(new Event('change', { bubbles: true })) }, RF); await page.waitForTimeout(400)
  if (!(await page.locator(MD).count())) await page.click('[data-testid="film-suite-media-tab"]').catch(() => null)
  await toFiles(); await page.click(MD + tile(D_PATH)); await page.waitForTimeout(400)
  const dropped = await page.evaluate(([s, side]) => {
    const row = document.querySelector(s + '[data-testid="media-layer"][data-layer="depth"]'), slot = document.querySelector(side)
    if (!row || !slot) return { row: Boolean(row), slot: Boolean(slot) }
    const dt = new DataTransfer()
    row.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }))
    const over = new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt })
    const zone = slot.querySelector('.fsm-clip,.fsm-line') || slot
    zone.dispatchEvent(over)
    zone.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }))
    return { types: [...dt.types], accepted: over.defaultPrevented, draggable: row.draggable }
  }, [MD, side])
  await page.waitForTimeout(600)
  const dSlot = await page.evaluate(side => { const e = document.querySelector(side); return e ? [...e.querySelectorAll('[data-testid="fsh-slot-item"]')].map(i => i.dataset.path) : null }, side)
  const depth = DANCER.items.find(i => i.layer === 'depth')
  PL.step(dropped.types && dropped.types.includes('application/x-fs-control') && dropped.accepted && dropped.draggable && JSON.stringify(dSlot) === JSON.stringify([depth.path]),
    `MCTL drag: a layer clip dragged from Media onto the Shoot pane's Motion guide is accepted and placed (the layer's own file) ${JSON.stringify({ dropped, dSlot })}`)
  await PL.shot('mctl-drag-1600')
  await page.evaluate(() => window.__setWithPane(false))
}
