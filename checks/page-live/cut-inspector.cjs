'use strict'
// Film Suite page-live section W16Cut (run alone with --only W16Cut): lane w16-cut, the Cut inspector on the
// D-1 Tafel 4 blocks (approved; kit tafel4-kit/variants.js D4.cutClip / cutAudio / cutSound / cutNoneProps).
// Items (W16C_ITEMS, default all): 1 = Clip and Audio tabs (GEM-088 Cut part), 2 = nothing selected shows the cut's
// properties (DESIGN.md §2 Inspector 7), 3 = History rows on one text edge and one time edge (CUT-118), 4 = the width
// sweep 496-1920 (+840) of every docked inspector state, 5 = a clip's Frame (lane w46-d, issue #4): set_frame from the
// inspector, the document, and the program monitor's object-fit / transform / pixels on a playable fixture clip.
// Fixture: checks/fixtures/timeline/sample-cut.json plus one sound clip on A1; the fake apply runs the REAL ops twin
// (timeline-fake.cjs). No fixed waits: every step waits for a DOM attribute, the fake document or a published state.
const path = require('path')
const { opsBundle } = require('./timeline-fake.cjs')
const { assertInspector } = require('../lib/design-grammar.cjs')
const { theme } = require('../lib/frame-measure.cjs')
const { PNG } = require(require('path').join(process.env.NODE_PATH || process.env.HERMES_NODE_MODULES || '', 'pngjs'))
module.exports = PL => async () => {
  const fs = PL.fs, page = PL.page
  const TL = '[data-slot="timeline"] '
  const INSP = TL + '[data-testid="tl-inspector"]'
  const ROOT = path.join(__dirname, '..', '..')
  const FIX = path.join(__dirname, '..', 'fixtures', 'timeline')
  const SAMPLE_CUT = JSON.parse(fs.readFileSync(path.join(FIX, 'sample-cut.json'), 'utf8'))
  const STATE = JSON.parse(JSON.stringify(SAMPLE_CUT.state))
  // One sound clip on A1 (effects): level -3 dB, fades 6 f / 12 f, so the Sound section's value and reset show.
  STATE.timelines[0].tracks.push({ id: 'A1', kind: 'audio', role: 'effects', gain_db: 0, mute: false, solo: false, locked: false, items: [
    { id: 's_1', type: 'clip', duration_frames: 48, source: { kind: 'media', ref: 'D:/sound/rain bed.wav' }, source_in_frame: 0, source_rate: { num: 24, den: 1 }, media_info: { frames: 240, sample_rate: 48000, channels: 2 }, record_start_frame: 12, gain_db: -3, fade_in_frames: 6, fade_out_frames: 12, enabled: true, label: 'Rain bed', note: '' }
  ] })
  const PROJECT = { project_id: 'prj_' + '6'.repeat(32), name: 'Harbour', revision: 1, shoot: { revision: 1, state: {} } }
  const INJECT = new Function(opsBundle(PL.NM, ROOT))
  const FAKE = () => {
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}, T = window.__tl
      if (T && url === '/projects/timeline/refs') return { refs: [] }
      if (T && url.startsWith('/projects/timeline/')) {
        if (url === '/projects/timeline/read') return { exists: true, revision: T.revision, updated_at: '2026-11-03T12:00:00Z', label: T.label || '', by: T.by || 'artist', state: T.state, sources: T.sources || [] }
        if (url === '/projects/timeline/revisions') return { revisions: (T.hist || []).slice() }
        if (url === '/projects/timeline/apply') return window.__tlApply(T, body)
        return { error: { code: 'invalid_op', message: 'not faked' } }
      }
      return base(url, opts)
    }
  }
  const ITEMS = process.env.W16C_ITEMS || '1,2,3,4,5'
  const boot = async (vp, opts = {}) => {
    PL.frame = null
    await page.setViewportSize(vp)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
    await PL.install('full', { before: [INJECT, FAKE] })
    await page.evaluate(([state, framed]) => {
      // Item 5 (lane w46-d): a square cut, and Take 1 plays the red fixture stream (the viewer's pixels are read).
      if (framed) { state = JSON.parse(JSON.stringify(state)); state.timelines[0].format = { width: 1080, height: 1080, fit: 'fit' } }
      const sources = framed ? [{ ref: state.timelines[0].tracks[0].items[0].source.ref, status: 'online', stream_url: 'hermes-media://stream/' + encodeURIComponent('C:\\Users\\artist\\renders\\tl-red.mp4') }] : []
      window.__tl = { calls: [], revision: 1, state, sources, kept: {}, applied: [], hist: [] }
    }, [STATE, Boolean(opts.sources)])
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 1603 }) }, PROJECT)
    await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"]', { timeout: 8000 })
  }
  const geo = () => page.evaluate(s => {
    const l = document.querySelector(s + '[data-testid="tl-lanes"]'), r = l.getBoundingClientRect(), rows = {}
    let y = r.top
    for (const h of document.querySelectorAll(s + '.tlv-head')) { const hh = h.getBoundingClientRect().height; rows[h.dataset.row] = { y, h: hh, mid: y + hh / 2 }; y += hh }
    return { x: r.left, ppf: Number(l.dataset.ppf), start: Number(l.dataset.start), rows }
  }, TL)
  const selected = () => page.evaluate(s => (document.querySelector(s + '[data-testid="tl-selection"]') || {}).textContent || '', TL)
  // Click a clip at a frame on a row and wait until the selection line names that one clip.
  const pick = async (row, frame, label) => {
    const g = await geo()
    if (!g.rows[row]) return false
    await page.mouse.click(g.x + (frame - g.start) * g.ppf, g.rows[row].mid)
    const want = new RegExp('^(Selected: )?' + label + ' · ')
    await page.waitForFunction(([s, w]) => new RegExp(w).test((document.querySelector(s + '[data-testid="tl-selection"]') || {}).textContent || ''), [TL, want.source], { timeout: 3000 }).catch(() => {})
    return want.test(await selected())
  }
  const tab = async id => {
    await page.click(TL + `[data-testid="tl-insp-tab-${id}"]`)
    await page.waitForFunction(([s, id]) => { const e = document.querySelector(s); return e && e.dataset.tab === id }, [INSP, id], { timeout: 3000 }).catch(() => {})
  }
  const settled = () => page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running'), null, { timeout: 3000 }).catch(() => {})
  const text = id => page.evaluate(([s, id]) => { const e = document.querySelector(s + ` [data-testid="${id}"]`); return e ? e.textContent : null }, [INSP, id])
  const sections = () => page.evaluate(s => [...document.querySelectorAll(s + ' .fw-sec')].map(e => ({ id: e.dataset.blk, title: (e.querySelector('.fw-sec-t') || {}).textContent || '', value: (e.querySelector('.fw-sec-h .fw-sec-sum') || {}).textContent || '', open: !e.classList.contains('is-collapsed'), reset: Boolean(e.querySelector('.fw-sec-reset')) })), INSP)
  const head = () => page.evaluate(s => { const h = document.querySelector(s + ' .fw-ins-head'); return h ? { name: (h.querySelector('.fw-ins-name') || {}).textContent || '', meta: (h.querySelector('.fw-ins-meta') || {}).textContent || '' } : null }, INSP)
  const tabs = () => page.evaluate(s => [...document.querySelectorAll(s + ' .fw-dtabs [role="tab"]')].map(t => t.textContent), INSP)

  // ---- Item 1 (GEM-088 Cut part): Clip and Audio tabs = Tafel 4 (D4.cutClip / cutAudio / cutSound) ----
  if (ITEMS.includes('1')) for (const vp of [{ width: 1600, height: 1000 }, { width: 1024, height: 768 }]) for (const mode of ['dark', 'light']) {
    const at = `W16C ${vp.width} ${mode}`
    await boot(vp); await theme(page, mode)
    const docked = await page.evaluate(s => Boolean(document.querySelector(s)), INSP)
    PL.step(docked, `${at}: the inspector is docked beside the work`)
    if (!docked) continue
    // Clip tab, picture clip Take 1 (V1, 24 f from frame 0).
    PL.step(await pick('track:V1', 10, 'Take 1'), `${at}: one click selects Take 1 (${await selected()})`)
    await tab('clip'); await settled()
    const t1 = await tabs(), h1 = await head(), s1 = await sections()
    PL.step(JSON.stringify(t1) === '["Clip","Audio","History"]', `${at} clip: tab row Clip · Audio · History in the Tafel 4 row ${JSON.stringify(t1)}`)
    PL.step(Boolean(h1) && h1.name === 'Take 1' && h1.meta === 'V1', `${at} clip: head = clip name left, track right ${JSON.stringify(h1)}`)
    const clipSec = s1.find(s => s.id === 'clip'), speedSec = s1.find(s => s.id === 'speed')
    PL.step(Boolean(clipSec) && clipSec.title === 'Clip' && clipSec.value === '1 s 00 f' && Boolean(speedSec) && speedSec.value === '100 % · 24 f' && !speedSec.reset, `${at} clip: sections Clip (value = length) and Speed (value = the readout, no reset at 100 %) ${JSON.stringify(s1)}`)
    const rows1 = await page.evaluate(s => [...document.querySelectorAll(s + ' .fw-sec[data-blk="clip"] .fw-prow')].map(r => r.textContent), INSP)
    PL.step(JSON.stringify(rows1) === JSON.stringify(['Start01:00:00:00', 'Length1 s 00 f · 24 f', 'SourceIn 3 · Out 26', 'Rate24 fps']), `${at} clip: Start, Length · frames, Source In · Out, Rate as property rows ${JSON.stringify(rows1)}`)
    await assertInspector(PL, page, INSP, `${at} clip`)
    if (vp.width === 1600) await PL.shot(`w16-cut-clip-${vp.width}-${mode}`)
    // Audio tab of the same picture clip: its own sound Off · On.
    await tab('audio'); await settled()
    const s2 = await sections(), h2 = await head()
    PL.step(Boolean(h2) && h2.name === 'Take 1' && h2.meta === 'V1' && s2.length === 1 && s2[0].id === 'clipsound' && s2[0].title === 'Sound' && s2[0].value === 'Off', `${at} audio: head Take 1 · V1, one Sound section valued Off ${JSON.stringify({ h2, s2 })}`)
    const seg = await page.evaluate(s => { const g = document.querySelector(s + ' [data-testid="tl-insp-sound"]'); return g ? { cls: g.className, row: Boolean(g.closest('.fw-prow')), on: [...g.querySelectorAll('button')].map(b => b.getAttribute('aria-pressed')) } : null }, INSP)
    PL.step(Boolean(seg) && /\bfw-seg\b/.test(seg.cls) && seg.row && JSON.stringify(seg.on) === '["true","false"]', `${at} audio: Clip sound is the connected Off · On segment in a property row ${JSON.stringify(seg)}`)
    await assertInspector(PL, page, INSP, `${at} audio`)
    if (vp.width === 1600) await PL.shot(`w16-cut-audio-${vp.width}-${mode}`)
    // Sound clip on A1: level and fades as number fields with units, value "gain · fade in · fade out", reset.
    PL.step(await pick('track:A1', 30, 'Rain bed'), `${at}: one click selects the sound clip on A1 (${await selected()})`)
    await settled()
    const s3 = await sections(), h3 = await head()
    const snd = s3.find(s => s.id === 'sound')
    PL.step(Boolean(h3) && h3.name === 'Rain bed' && h3.meta === 'A1' && Boolean(snd) && snd.value === '−3.0 dB · 6 f · 12 f' && snd.reset, `${at} sound: head Rain bed · A1, Sound valued gain · fade in · fade out with its reset ${JSON.stringify({ h3, s3 })}`)
    const nums = await page.evaluate(s => ['tl-insp-gain', 'tl-insp-fade-in', 'tl-insp-fade-out'].map(id => { const e = document.querySelector(s + ` [data-testid="${id}"]`); return e ? { num: e.classList.contains('fw-num'), row: (e.closest('.fw-prow') || {}).textContent || '', v: (e.querySelector('input') || {}).value } : null }), INSP)
    PL.step(nums.every(n => n && n.num) && nums.map(n => n.v).join('|') === '-3.0 dB|6 f|12 f', `${at} sound: Level, Fade in, Fade out are number fields with their unit ${JSON.stringify(nums)}`)
    await assertInspector(PL, page, INSP, `${at} sound`)
    if (vp.width === 1600) await PL.shot(`w16-cut-sound-${vp.width}-${mode}`)
    // The section reset is the agent's verbs: set_gain 0 + set_fades 0/0, and the reset icon goes.
    if (vp.width === 1600 && mode === 'dark') {
      const n0 = await page.evaluate(() => window.__tl.applied.length)
      await page.click(INSP + ' .fw-sec[data-blk="sound"] .fw-sec-reset')
      await page.waitForFunction(n => window.__tl.applied.length > n, n0, { timeout: 3000 }).catch(() => {})
      const a = await page.evaluate(n => window.__tl.applied.slice(n).flatMap(x => x.ops), n0)
      const s1t = await page.evaluate(() => window.__tl.state.timelines[0].tracks.find(t => t.id === 'A1').items[0])
      await page.waitForFunction(s => !document.querySelector(s + ' .fw-sec[data-blk="sound"] .fw-sec-reset'), INSP, { timeout: 3000 }).catch(() => {})
      const left = await page.evaluate(s => Boolean(document.querySelector(s + ' .fw-sec[data-blk="sound"] .fw-sec-reset')), INSP)
      PL.step(JSON.stringify(a) === JSON.stringify([{ op: 'set_gain', clip: 's_1', gain_db: 0 }, { op: 'set_fades', clip: 's_1', fade_in_frames: 0, fade_out_frames: 0 }]) && s1t.gain_db === 0 && s1t.fade_in_frames === 0 && s1t.fade_out_frames === 0 && !left, `${at} sound: Reset sends set_gain 0 + set_fades 0/0 (agent verbs), the document follows and the reset icon goes ${JSON.stringify({ a, gain: s1t.gain_db, fi: s1t.fade_in_frames, fo: s1t.fade_out_frames, left })}`)
    }
    await theme(page, 'dark')
  }

  // ---- Item 2 (DESIGN.md §2 Inspector 7, D4.cutNoneProps): nothing selected = the cut's properties ----
  if (ITEMS.includes('2')) for (const vp of [{ width: 1600, height: 1000 }, { width: 1024, height: 768 }]) for (const mode of ['dark', 'light']) {
    const at = `W16C 2 ${vp.width} ${mode}`
    await boot(vp); await theme(page, mode)
    if (!(await page.evaluate(s => Boolean(document.querySelector(s)), INSP))) { PL.step(false, `${at}: the inspector is docked`); continue }
    await page.waitForFunction(s => Boolean(document.querySelector(s + ' .fw-dtabs')), INSP, { timeout: 3000 }).catch(() => {})
    await settled()
    const t = await tabs(), h = await head(), s = await sections()
    PL.step(JSON.stringify(t) === '["Cut","History"]', `${at}: nothing selected: tabs Cut · History ${JSON.stringify(t)}`)
    PL.step(Boolean(h) && h.name === 'Cut 1' && h.meta === '13 clips · 1 sound + song' /* w17-pcut CUT-124 (maintainer review): picture clips, the sound clip and the song named apart */, `${at}: head = cut name · clip count ${JSON.stringify(h)}`)
    // The cut's length is the head readout's (tl-length: picture or song, whichever ends later).
    const lenHead = await page.evaluate(s => ((document.querySelector(s + '[data-testid="tl-length"]') || {}).textContent || '').replace(/^Length\s*/, ''), TL)
    const want = [['format', 'Format', '1280 × 704 · 24 fps', true], ['tc', 'Timing', lenHead, true], ['markers', 'Markers', 'none', false]]
    PL.step(s.length === 3 && want.every(([id, title, value, open], i) => s[i].id === id && s[i].title === title && s[i].value === value && s[i].open === open), `${at}: sections Format · Timing · Markers with their values (Markers collapsed) ${JSON.stringify(s)}`)
    const rows = await page.evaluate(s => [...document.querySelectorAll(s + ' .fw-prow')].map(r => [r.querySelector('.fw-lbl').textContent, (r.querySelector('select') || {}).value || (r.querySelector('[aria-pressed="true"]') || {}).textContent || (r.querySelector('.fw-ins-val-t') || {}).textContent || '']), INSP)
    PL.step(Boolean(lenHead) && JSON.stringify(rows) === JSON.stringify([['Size', '1280x704'], ['Rate', '24/1'], ['Fit', 'Fit'], ['Start', '01:00:00:00'], ['End', '01:00:29:23']] /* w17-pcut CUT-120: the last frame included */), `${at}: rows Size, Rate, Fit, Start, End ${JSON.stringify(rows)}`)
    await assertInspector(PL, page, INSP, `${at} cut`)
    if (vp.width === 1600) await PL.shot(`w16-cut-none-${vp.width}-${mode}`)
    if (vp.width === 1600 && mode === 'dark') {
      // Fill writes set_format fit:fill (the op Hermes sends through continuo_timeline_apply); the document Hermes reads
      // (/projects/timeline/read = continuo_timeline_read) holds it, and the section value and segment follow.
      const n0 = await page.evaluate(() => window.__tl.applied.length)
      await page.click(INSP + ' [data-testid="tl-insp-fit"] [data-fit="fill"]')
      await page.waitForFunction(n => window.__tl.applied.length > n, n0, { timeout: 3000 }).catch(() => {})
      await page.waitForFunction(s => { const b = document.querySelector(s + ' [data-testid="tl-insp-fit"] [data-fit="fill"]'); return b && b.getAttribute('aria-pressed') === 'true' }, INSP, { timeout: 3000 }).catch(() => {})
      const a = await page.evaluate(n => window.__tl.applied.slice(n).map(x => x.ops), n0)
      const read = await page.evaluate(() => window.fakeRest('/projects/timeline/read', { body: {} }))
      const on = await page.evaluate(s => (document.querySelector(s + ' [data-testid="tl-insp-fit"] [aria-pressed="true"]') || {}).textContent, INSP)
      PL.step(JSON.stringify(a) === JSON.stringify([[{ op: 'set_format', fit: 'fill' }]]) && read.state.timelines[0].format.fit === 'fill' && on === 'Fill', `${at}: Fill sends set_format fit fill (the agent verb), the document Hermes reads holds fit fill, the segment shows Fill ${JSON.stringify({ a, fit: read.state.timelines[0].format.fit, on })}`)
      // Size select: set_format width/height.
      const n1 = await page.evaluate(() => window.__tl.applied.length)
      await page.selectOption(INSP + ' [data-testid="tl-insp-size"]', '1920x1080')
      await page.waitForFunction(n => window.__tl.applied.length > n, n1, { timeout: 3000 }).catch(() => {})
      await page.waitForFunction(s => /^1920 × 1080 · 24 fps$/.test((document.querySelector(s + ' .fw-sec[data-blk="format"] .fw-sec-sum') || {}).textContent || ''), INSP, { timeout: 3000 }).catch(() => {})
      const a1 = await page.evaluate(n => window.__tl.applied.slice(n).map(x => x.ops), n1)
      const v1 = await page.evaluate(s => (document.querySelector(s + ' .fw-sec[data-blk="format"] .fw-sec-sum') || {}).textContent, INSP)
      const f1 = await page.evaluate(() => window.__tl.state.timelines[0].format)
      PL.step(JSON.stringify(a1) === JSON.stringify([[{ op: 'set_format', width: 1920, height: 1080 }]]) && f1.width === 1920 && f1.height === 1080 && v1 === '1920 × 1080 · 24 fps', `${at}: Size sends set_format 1920 × 1080; document and section value follow ${JSON.stringify({ a1, f1, v1 })}`)
      // Markers +: add_marker at the playhead (M), the value counts it.
      const n2 = await page.evaluate(() => window.__tl.applied.length)
      await page.click(INSP + ' [data-testid="tl-insp-marker-add"]')
      await page.waitForFunction(n => window.__tl.applied.length > n, n2, { timeout: 3000 }).catch(() => {})
      await page.waitForFunction(s => (document.querySelector(s + ' .fw-sec[data-blk="markers"] .fw-sec-sum') || {}).textContent === '1', INSP, { timeout: 3000 }).catch(() => {})
      const a2 = await page.evaluate(n => window.__tl.applied.slice(n).map(x => x.ops), n2)
      const m2 = await page.evaluate(() => window.__tl.state.timelines[0].markers.length)
      const v2 = await page.evaluate(s => (document.querySelector(s + ' .fw-sec[data-blk="markers"] .fw-sec-sum') || {}).textContent, INSP)
      PL.step(JSON.stringify(a2) === JSON.stringify([[{ op: 'add_marker', frame: 0, by: 'artist' }]]) && m2 === 1 && v2 === '1', `${at}: Markers + sends add_marker at the playhead; the value counts 1 ${JSON.stringify({ a2, m2, v2 })}`)
    }
    await theme(page, 'dark')
  }

  // ---- Item 5 (lane w46-d, issue #4): Frame = a V1 clip's own fit, zoom, position and push-in (set_frame) ----
  // The cut is square (1080 x 1080) and Take 1 plays tl-red.mp4 (16:9), so Fit shows bars above and below and Fill none.
  if (ITEMS.includes('5')) for (const vp of [{ width: 1600, height: 1000 }, { width: 1024, height: 768 }]) for (const mode of ['dark', 'light']) {
    const at = `W16C 5 ${vp.width} ${mode}`
    const RX = /http:\/\/fsh\.local\/stream\/.*tl-red\.mp4/
    await page.unroute(RX).catch(() => {})
    await page.route(RX, route => {
      const body = fs.readFileSync(path.join(FIX, 'tl-red.mp4')), m = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range || '')
      if (!m) return route.fulfill({ status: 200, contentType: 'video/mp4', headers: { 'accept-ranges': 'bytes' }, body })
      const st = Number(m[1]), en = m[2] ? Math.min(Number(m[2]), body.length - 1) : body.length - 1
      return route.fulfill({ status: 206, contentType: 'video/mp4', headers: { 'accept-ranges': 'bytes', 'content-range': `bytes ${st}-${en}/${body.length}` }, body: body.subarray(st, en + 1) })
    })
    await boot(vp, { sources: true }); await theme(page, mode)
    await page.waitForFunction(s => { const f = document.querySelector(s + '[data-testid="tl-frame"]'); if (!f) return false; const r = f.getBoundingClientRect(); return r.width > 0 && Math.abs(r.width - r.height) < 2 }, TL, { timeout: 8000 }).catch(() => {})
    const engineSeek = f => page.evaluate(f => document.querySelector('[data-slot="timeline"] [data-testid="tl-frame"]').__timelineEngine.seek(f), f)
    // The look of the shown V1 picture and a pixel probe: mean light of the row at 12 % of the frame's height.
    const look = async () => {
      await page.waitForFunction(s => { const l = document.querySelector(s + '.tlp-layer[data-track="V1"]'); const v = l && [...l.querySelectorAll('video.tlp-media')].find(m => m.style.visibility === 'visible'); return v && v.readyState >= 2 && !v.seeking }, TL, { timeout: 5000 }).catch(() => {})
      const g = await page.evaluate(s => {
        const box = document.querySelector(s + '[data-testid="tl-frame"]'), r = box.getBoundingClientRect()
        const l = box.querySelector('.tlp-layer[data-track="V1"]'), v = l && [...l.querySelectorAll('.tlp-media')].find(m => m.style.visibility === 'visible')
        const cs = v ? getComputedStyle(v) : null
        return { x: r.left, y: r.top, w: r.width, h: r.height, fit: cs ? cs.objectFit : null, transform: cs ? cs.transform : null, zoom: v ? Number(v.dataset.zoom) : null }
      }, TL)
      const png = PNG.sync.read(await page.screenshot({ clip: { x: Math.round(g.x), y: Math.round(g.y), width: Math.round(g.w), height: Math.round(g.h) } }))
      const row = Math.round(png.height * 0.12)
      let sum = 0
      for (let x = Math.round(png.width * 0.3); x < Math.round(png.width * 0.7); x++) { const i = (row * png.width + x) * 4; sum += png.data[i] }
      return { ...g, light: Math.round(sum / Math.round(png.width * 0.4)) }
    }
    const scaleOf = t => { const m = /matrix\(([^,]+),/.exec(t || ''); return m ? Number(m[1]) : (t === 'none' ? 1 : null) }
    if (!(await pick('track:V1', 10, 'Take 1'))) { PL.step(false, `${at}: Take 1 is selected`); continue }
    await tab('clip'); await settled()
    const s0 = await sections(), fr0 = s0.find(s => s.id === 'frame')
    PL.step(Boolean(fr0) && fr0.title === 'Frame' && fr0.value === 'Cut fit' && !fr0.reset, `${at}: the Clip tab has a Frame section valued Cut fit, no reset ${JSON.stringify(fr0)}`)
    const rows = await page.evaluate(s => [...document.querySelectorAll(s + ' .fw-sec[data-blk="frame"] .fw-prow .fw-lbl')].map(e => e.textContent), INSP)
    PL.step(JSON.stringify(rows) === JSON.stringify(['Fit', 'Zoom', 'X', 'Y', 'Push in to']), `${at}: Frame rows Fit, Zoom, X, Y, Push in to ${JSON.stringify(rows)}`)
    await assertInspector(PL, page, INSP, `${at} frame`)
    const edges = await page.evaluate(s => { const sec = document.querySelector(s + ' .fw-sec[data-blk="frame"]'); const r = sec.getBoundingClientRect(); return [...sec.querySelectorAll('.fw-prow .fw-ins-ctl > *')].map(e => Math.round(e.getBoundingClientRect().right - r.right)) }, INSP)
    PL.step(edges.length === 5 && edges.every(d => d <= 0) && new Set(edges).size === 1, `${at}: every Frame control ends on one right edge inside its section ${JSON.stringify(edges)}`)
    await engineSeek(5)
    const l0 = await look()
    PL.step(l0.fit === 'contain' && l0.light < 20, `${at}: without a frame the viewer fits the picture (contain, bars: light ${l0.light} at 12 %) ${JSON.stringify(l0)}`)
    if (vp.width === 1600 && mode === 'dark') {
      const ops = async (act, wait) => {
        const n0 = await page.evaluate(() => window.__tl.applied.length)
        await act()
        await page.waitForFunction(n => window.__tl.applied.length > n, n0, { timeout: 3000 }).catch(() => {})
        if (wait) await page.waitForFunction(wait, INSP, { timeout: 3000 }).catch(() => {})
        return page.evaluate(n => window.__tl.applied.slice(n).flatMap(x => x.ops), n0)
      }
      const docFrame = () => page.evaluate(() => window.__tl.state.timelines[0].tracks[0].items[0].frame || null)
      const before5 = await page.evaluate(() => JSON.parse(JSON.stringify(window.__tl.state)))
      // Fill this clip only.
      const a1 = await ops(() => page.selectOption(INSP + ' [data-testid="tl-insp-frame-fit"]', 'fill'),
        s => (document.querySelector(s + ' .fw-sec[data-blk="frame"] .fw-sec-sum') || {}).textContent === 'Fill · 100 %')
      const f1 = await docFrame()
      await engineSeek(6); await engineSeek(5)
      const l1 = await look()
      PL.step(JSON.stringify(a1) === JSON.stringify([{ op: 'set_frame', clip: 'c_1', fit: 'fill' }]) && JSON.stringify(f1) === JSON.stringify({ fit: 'fill', zoom: 1000, x: 0, y: 0 }),
        `${at}: Fill sends set_frame fit fill (the agent verb) and the document holds it ${JSON.stringify({ a1, f1 })}`)
      PL.step(l1.fit === 'cover' && l1.light > 80, `${at}: the viewer fills the frame with this clip (cover, no bars: light ${l1.light} at 12 %) ${JSON.stringify(l1)}`)
      await PL.shot(`w46d-frame-fill-${vp.width}-${mode}`)
      // Push in to 108 %: one smooth move over the clip (24 f).
      const a2 = await ops(async () => { await page.fill(INSP + ' [data-testid="tl-insp-frame-end"] input', '108'); await page.keyboard.press('Tab') },
        s => /→ 108 %$/.test((document.querySelector(s + ' .fw-sec[data-blk="frame"] .fw-sec-sum') || {}).textContent || ''))
      const f2 = await docFrame()
      // The artist's two Frame edits, pinned for the agent parity test (tests/backend/test_timeline_artist_parity.py):
      // the same ops through continuo_timeline_apply on the sample cut give the same document. W16C_RECORD=1 writes it.
      const pinned = { name: 'frame-fill-push-in', before: 'inline', before_state: before5, ops: [...a1, ...a2], after: await page.evaluate(() => window.__tl.state) }
      const pinFile = path.join(FIX, 'artist-ops', 'frame-fill-push-in.json')
      if (process.env.W16C_RECORD === '1') fs.writeFileSync(pinFile, JSON.stringify(pinned, null, 1) + '\n')
      const onDisk = fs.existsSync(pinFile) ? JSON.parse(fs.readFileSync(pinFile, 'utf8')) : null
      const canon = v => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(key => [key, x[key]])) : x))
      PL.step(Boolean(onDisk) && canon(onDisk.ops) === canon(pinned.ops) && canon(onDisk.before_state) === canon(pinned.before_state) && canon(onDisk.after) === canon(pinned.after), `${at}: the Frame edits equal the pinned agent-parity fixture artist-ops/frame-fill-push-in.json`)
      PL.step(JSON.stringify(a2) === JSON.stringify([{ op: 'set_frame', clip: 'c_1', move: { zoom: 1080 } }]) && JSON.stringify(f2) === JSON.stringify({ fit: 'fill', zoom: 1000, x: 0, y: 0, move: { zoom: 1080, x: 0, y: 0, ease: 'smooth' } }),
        `${at}: Push in to 108 % sends set_frame move zoom 1080; the document holds the smooth move ${JSON.stringify({ a2, f2 })}`)
      const marks = []
      for (const [k, want] of [[0, 1], [12, 1 + 0.08 * ((12 / 23) ** 2 * (3 - 2 * 12 / 23))], [23, 1.08]]) { await engineSeek(k); const l = await look(); marks.push({ k, want: Math.round(want * 10000) / 10000, got: scaleOf(l.transform), zoom: l.zoom }) }
      PL.step(marks.every(m => m.got !== null && Math.abs(m.got - m.want) < 0.0005), `${at}: the viewer's scale follows the push-in on the first, middle and last frame ${JSON.stringify(marks)}`)
      await PL.shot(`w46d-frame-pushin-end-${vp.width}-${mode}`)
      // Lane w47-p3 (#8): the razor at frame 12 keeps the push-in. Both parts keep 100 -> 108 % and name their frames of it
      // (move.part); the viewer shows exactly the same scale on every frame as before the cut; the right part's Frame value
      // reads from its own first frame (smoothstep 12/23 of 80 = 42.6 -> 104.3 %) to 108 %; Zoom on it rebases it.
      const before12 = []
      for (let k = 0; k < 24; k++) { await engineSeek(k); before12.push((await look()).zoom) }
      await engineSeek(12)
      await page.evaluate(() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur() }) // keys go to the cut, not the Push-in field
      const aK = await ops(() => page.keyboard.press('Control+Shift+K'))
      const parts = await page.evaluate(() => window.__tl.state.timelines[0].tracks[0].items.slice(0, 2).map(i => ({ id: i.id, d: i.duration_frames, frame: i.frame })))
      const mv = p => ({ fit: 'fill', zoom: 1000, x: 0, y: 0, move: { zoom: 1080, x: 0, y: 0, ease: 'smooth', part: p } })
      PL.step(JSON.stringify(aK) === JSON.stringify([{ op: 'split', at_frame: 12 }]) && JSON.stringify(parts.map(p => [p.d, p.frame])) === JSON.stringify([[12, mv({ at: 0, of: 24 })], [12, mv({ at: 12, of: 24 })]]),
        `${at}: the razor keeps the original push-in on both parts with move.part ${JSON.stringify({ aK, parts })}`)
      const after12 = []
      for (let k = 0; k < 24; k++) { await engineSeek(k); after12.push((await look()).zoom) }
      PL.step(after12.every((z, k) => z === before12[k] && z !== null), `${at}: every viewer frame of both parts shows the unsplit push-in ${JSON.stringify({ before12, after12 })}`)
      await engineSeek(18)
      const pickedRight = await pick('track:V1', 18, 'Take 1')
      await tab('clip'); await settled()
      const frR = (await sections()).find(s => s.id === 'frame')
      const zoomShown = await page.evaluate(s => (document.querySelector(s + ' [data-testid="tl-insp-frame-zoom"] input') || {}).value, INSP)
      const fits = await page.evaluate(s => { const e = document.querySelector(s + ' .fw-sec[data-blk="frame"] .fw-sec-sum'); return e ? { sw: e.scrollWidth, cw: e.clientWidth } : null }, INSP)
      PL.step(pickedRight && Boolean(frR) && frR.value === 'Fill · 104.3 → 108 %' && /^104\.3/.test(zoomShown || '') && Boolean(fits) && fits.sw <= fits.cw, `${at}: the right part's Frame shows its own first and last frame, whole on one line ${JSON.stringify({ frR, zoomShown, fits })}`)
      await PL.shot(`w47p3-split-part-${vp.width}-${mode}`)
      const aZ = await ops(async () => { await page.fill(INSP + ' [data-testid="tl-insp-frame-zoom"] input', '110'); await page.keyboard.press('Tab') })
      const fZ = await page.evaluate(id => window.__tl.state.timelines[0].tracks[0].items.find(i => i.id === id).frame, parts[1].id)
      PL.step(JSON.stringify(aZ) === JSON.stringify([{ op: 'set_frame', clip: parts[1].id, zoom: 1100 }]) && JSON.stringify(fZ) === JSON.stringify({ fit: 'fill', zoom: 1100, x: 0, y: 0, move: { zoom: 1080, x: 0, y: 0, ease: 'smooth' } }),
        `${at}: Zoom on a part rebases it (its own move, no part) ${JSON.stringify({ aZ, fZ })}`)
      await pick('track:V1', 5, 'Take 1'); await tab('clip'); await settled()
      // Reset: set_frame back to the cut's fit, 100 %, centred, no move: the frame leaves the document.
      const a3 = await ops(() => page.click(INSP + ' .fw-sec[data-blk="frame"] .fw-sec-reset'), s => !document.querySelector(s + ' .fw-sec[data-blk="frame"] .fw-sec-reset'))
      const f3 = await docFrame()
      PL.step(JSON.stringify(a3) === JSON.stringify([{ op: 'set_frame', clip: 'c_1', fit: null, zoom: 1000, x: 0, y: 0, move: null }]) && f3 === null, `${at}: the Frame reset sends set_frame back to the cut's values; the document has no frame ${JSON.stringify({ a3, f3 })}`)
      // The cut's own Fill now shows in the viewer too (it showed letterboxed before lane w46-d).
      await page.keyboard.press('Escape')
      await page.evaluate(s => { const l = document.querySelector(s + '[data-testid="tl-lanes"]'); if (l) l.click() }, TL)
      await page.waitForFunction(s => Boolean(document.querySelector(s + ' [data-testid="tl-insp-fit"]')), INSP, { timeout: 3000 }).catch(() => {})
      const a4 = await ops(() => page.click(INSP + ' [data-testid="tl-insp-fit"] [data-fit="fill"]'))
      await engineSeek(6); await engineSeek(5)
      const l4 = await look()
      PL.step(JSON.stringify(a4) === JSON.stringify([{ op: 'set_format', fit: 'fill' }]) && l4.fit === 'cover' && l4.light > 80, `${at}: the cut's Fill fills the viewer (cover, light ${l4.light}) ${JSON.stringify({ a4, l4 })}`)
    } else if (vp.width === 1600) await PL.shot(`w46d-frame-${vp.width}-${mode}`)
    await theme(page, 'dark')
    await page.unroute(RX).catch(() => {})
  }

  // ---- Item 3 (CUT-118, D-1 Tafel 1 H1): History rows: text on one x, time on one right edge, the whole text in the tooltip ----
  if (ITEMS.includes('3')) for (const vp of [{ width: 1600, height: 1000 }, { width: 1024, height: 768 }]) for (const mode of ['dark', 'light']) {
    const at = `W16C 3 ${vp.width} ${mode}`
    await boot(vp); await theme(page, mode)
    const LONG = 'Hermes: extend Take 2 by one beat and move Take 12 to the downbeat of the second chorus'
    await page.evaluate(long => { const T = window.__tl; T.revision = 4; T.hist = [
      { revision: 4, label: 'Sound on: Take 1', by: 'artist', updated_at: '2026-11-03T12:04:00Z' },
      { revision: 3, label: long, by: 'hermes', updated_at: '2026-11-03T11:58:00Z' },
      { revision: 2, label: 'Trim Take 3', by: 'artist', updated_at: '2026-11-03T11:40:00Z' },
      { revision: 1, label: 'Hermes: place the song', by: 'hermes', updated_at: '2026-11-03T09:05:00Z' }] }, LONG)
    if (!(await page.evaluate(s => Boolean(document.querySelector(s)), INSP))) { PL.step(false, `${at}: the inspector is docked`); continue }
    await tab('history')
    await page.waitForFunction(s => document.querySelectorAll(s + ' [data-testid="tl-insp-history"] li').length === 4, INSP, { timeout: 3000 }).catch(() => {})
    await settled()
    // w39-words: the label shows whole words (… after the last whole one) or whole phrases (+N); `cut` = shorter than
    // the label (it was: overflow with an ellipsis inside a word), `over` = anything past the edge.
    const rows = await page.evaluate(s => [...document.querySelectorAll(s + ' [data-testid="tl-insp-history"] li')].map(l => { const w = l.querySelector('.fw-hrow-what'), t = l.querySelector('.fw-hrow-at'), in_ = w.querySelector('[data-testid="tl-insp-history-what"]') || w; return { by: l.dataset.by, x: Math.round(w.getBoundingClientRect().left * 2) / 2, tr: t ? Math.round(t.getBoundingClientRect().right * 2) / 2 : null, time: t ? t.textContent : '', cut: in_.textContent !== l.title.split('\n')[0].replace(/ · Version \d+$/, ''), over: in_.scrollWidth > in_.clientWidth, text: in_.textContent, title: l.title } }), INSP)
    PL.step(rows.length === 4 && rows.some(r => r.by === 'hermes') && rows.some(r => r.by === 'artist') && new Set(rows.map(r => r.x)).size === 1, `${at}: History text starts at one x for Hermes' and your rows ${JSON.stringify(rows.map(r => [r.by, r.x]))}`)
    PL.step(rows.length === 4 && rows.every(r => /^\d\d:\d\d$/.test(r.time)) && new Set(rows.map(r => r.tr)).size === 1, `${at}: History times end on one right edge (the current version's row too) ${JSON.stringify(rows.map(r => [r.time, r.tr]))}`)
    const full = LONG.replace(/^Hermes:\s*/, '')
    const long = rows.find(r => r.title.split('\n')[0] === `${full} · Version 3`)
    const wholeWords = Boolean(long) && long.text.endsWith('…') && full.startsWith(long.text.slice(0, -1)) && /^[\s,;:·–-]/.test(full.slice(long.text.length - 1))
    PL.step(Boolean(long) && long.cut && wholeWords && !long.over && rows.every(r => !r.over), `${at}: a shortened History row ends on a whole word, nothing past its edge, and holds the whole text in its tooltip ${JSON.stringify(long && { text: long.text, over: long.over, title: long.title })}`)
    await assertInspector(PL, page, INSP, `${at} history`)
    if (vp.width === 1600) await PL.shot(`w16-cut-history-${vp.width}-${mode}`)
    await theme(page, 'dark')
  }

  // ---- Item 4 (BRIEF 4a.6): width sweep 496-1920 in 40 px steps + the split tile (840): every inspector state that is
  // docked shows no cut label, header value or row value and nothing overflows; below 900 px the clip strip stays inside. ----
  if (ITEMS.includes('4')) {
    const cutText = () => page.evaluate(s => { const r = document.querySelector(s); if (!r) return null; return [...r.querySelectorAll('.fw-sec-t, .fw-sec-sum, .fw-lbl, .fw-ins-val-t, .fw-ins-name, .fw-ins-meta, .fw-tab, .fw-hrow-at')].filter(e => e.getClientRects().length && e.scrollWidth > e.clientWidth + 1).map(e => `${e.textContent.slice(0, 30)} ${e.clientWidth}/${e.scrollWidth} in ${Math.round(r.getBoundingClientRect().width)}`) }, INSP)
    const widths = []; for (let w = 496; w <= 1920; w += 40) widths.push(w); widths.push(840)
    const bad = []
    let n = 0
    await boot({ width: 1600, height: 1000 })
    for (const w of widths) {
      await page.setViewportSize({ width: w, height: 1000 }); PL.frame = null
      await page.waitForFunction(w => document.documentElement.clientWidth === w, w, { timeout: 3000 }).catch(() => {})
      await settled()
      const docked = await page.evaluate(s => Boolean(document.querySelector(s)), INSP)
      const nh = await PL.noHScroll()
      if (!nh.scroll || nh.offenders.length) bad.push({ w, hscroll: nh.offenders.slice(0, 3) })
      if (!docked) continue
      n += 1
      for (const [state, prep] of [['cut', async () => { await page.keyboard.press('Escape') }], ['clip', async () => { await pick('track:V1', 10, 'Take 1'); await tab('clip') }], ['sound', async () => { await pick('track:A1', 30, 'Rain bed'); await tab('audio') }]]) {
        await prep(); await settled()
        const cut = await cutText()
        const { bad: g } = await (async () => { const { measureInspector, checkInspector } = require('../lib/design-grammar.cjs'); const m = await measureInspector(page, INSP); return { bad: checkInspector(m) } })()
        if ((cut && cut.length) || g.length) bad.push({ w, state, cut, grammar: g.map(x => x.prop) })
      }
      await page.keyboard.press('Escape')
    }
    PL.step(n > 0 && !bad.length, `W16C 4: width sweep ${widths.length} widths 496..1920 (+840): ${n} with the docked inspector; no cut label/value, grammar holds, no horizontal page scroll ${JSON.stringify(bad.slice(0, 6))}`)
  }
}
