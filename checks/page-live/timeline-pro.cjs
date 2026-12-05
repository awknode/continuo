'use strict'
// Film Suite page-live section TlPro (run alone with --only TlPro): timeline pro parity, picture side
// (lane fs-tlpro). Fixture: short-film-like cut (checks/fixtures/timeline/sample-cut.json, 12 V1 clips of
// 8-54 f, source in 3 of 361 frames). The fake /projects/timeline/apply runs the REAL ops twin in the
// page (page-live/timeline-fake.cjs), so every button is read back from the document the algebra
// produced, and every op list a button sends is compared with the agent verb it stands for (P12).
// Covered: the Cut sheet (switch / new / duplicate / rename cut, size, fit, rate locked once clips are
// in, markers add / rename / move / remove / seek, revisions list and Restore + Ctrl+Z), the clip
// menu's Speed (percent, reverse, sampling, freeze at the playhead) and Transition items (dissolve,
// dip to black / white, change kind, remove), the bowtie drawn on V1 and the readouts.
// Both sizes: 1600x1000 and the 496x790 split pane (P10); the Cut sheet in the dark host theme and in
// github-light (its text >= 4.5:1 on its background, measured from computed colours).
const path = require('path')
const { opsBundle } = require('./timeline-fake.cjs')
module.exports = PL => async () => {
  const fs = PL.fs, page = PL.page
  const TL = '[data-slot="timeline"] '
  const ROOT = path.join(__dirname, '..', '..')
  const FIX = path.join(__dirname, '..', 'fixtures', 'timeline')
  const SAMPLE_CUT = JSON.parse(fs.readFileSync(path.join(FIX, 'sample-cut.json'), 'utf8'))
  const PROJECT = { project_id: 'prj_' + '7'.repeat(32), name: 'Night Drive', revision: 1, shoot: { revision: 1, state: {} } }
  const LENS = SAMPLE_CUT.state.timelines[0].tracks[0].items.map(i => i.duration_frames)
  const STARTS = LENS.reduce((a, d, i) => (a.push(i ? a[i - 1] + LENS[i - 1] : 0), a), [])
  const INJECT = new Function(opsBundle(PL.NM, ROOT))
  const CLIPS = JSON.parse(JSON.stringify(SAMPLE_CUT.state))
  CLIPS.timelines[0].tracks[0].items[1].source_in_frame = 40
  const FAKE = () => {
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}, T = window.__tl
      if (T && url.startsWith('/projects/timeline/')) {
        T.calls.push({ url, body: JSON.parse(JSON.stringify(body)) })
        if (url === '/projects/timeline/read') return { exists: true, revision: T.revision, updated_at: '2026-10-21T12:00:00Z', label: T.label || '', by: T.by || 'artist', state: T.state, sources: [] }
        if (url === '/projects/timeline/revisions') {
          if (body.revision === undefined || body.revision === null) return { revision: T.revision, revisions: Object.keys(T.kept).map(Number).concat([T.revision]).map(r => ({ revision: r, updated_at: '2026-10-21T12:00:00Z', label: (T.labels || {})[r] || '', by: (T.bys || {})[r] || 'artist' })) }
          const kept = body.revision === T.revision ? T.state : T.kept[body.revision]
          return kept ? { exists: true, revision: body.revision, updated_at: '2026-10-21T11:00:00Z', label: (T.labels || {})[body.revision] || '', by: 'artist', state: kept } : { error: { code: 'revision_unknown', message: `revision ${body.revision} is not kept`, retryable: false, next: '' } }
        }
        if (url === '/projects/timeline/write') {
          if (body.expected_revision !== T.revision) return { error: { code: 'timeline_conflict', message: 'the timeline is at revision ' + T.revision } }
          T.kept[T.revision] = T.state; T.revision += 1; T.state = body.state; T.by = body.by; T.label = body.label
          ;(T.labels = T.labels || {})[T.revision] = body.label
          return { revision: T.revision, updated_at: '2026-10-21T12:00:00Z', created: [], removed: [], changed: [] }
        }
        if (url === '/projects/timeline/apply') { const out = window.__tlApply(T, body); if (!out.error && !out.dry_run) { (T.labels = T.labels || {})[T.revision] = out.label; (T.bys = T.bys || {})[T.revision] = body.by === 'artist' ? 'artist' : 'hermes' } return out }
        return { error: { code: 'invalid_op', message: 'not faked' } }
      }
      if (T && url === '/media/feed/poster') return { error: { code: 'no', message: 'no poster' } }
      return base(url, opts)
    }
  }
  const boot = async (vp, state) => {
    PL.frame = vp.width === 496 ? { w: 496, h: vp.height } : null
    await page.setViewportSize(vp.width === 496 ? { width: 496 + 960, height: vp.height } : vp)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false
    await PL.install('full', { before: [INJECT, FAKE] })
    await page.evaluate(st => { window.__tl = { calls: [], revision: 1, state: st, kept: {}, applied: [], labels: { 1: 'Assemble' } } }, state)
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 913 }) }, PROJECT)
    await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"]', { timeout: 8000 })
    await page.waitForTimeout(400)
  }
  const settle = async () => {
    await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="tl"]'); return e && e.dataset.revision === String(window.__tl.revision) && !e.dataset.busy }, TL, { timeout: 5000 }).catch(() => {})
    await page.waitForTimeout(150)
  }
  const doc = () => page.evaluate(() => { const t = window.__tl; return { revision: t.revision, state: t.state, label: t.label, by: t.by, applied: t.applied.map(a => ({ ops: a.ops, by: a.by, label: a.label })) } })
  const active = st => st.timelines.find(t => t.id === st.active)
  const lastOps = async () => { const d = await doc(); const a = d.applied[d.applied.length - 1]; return a ? a.ops : null }
  const geo = () => page.evaluate(s => {
    const l = document.querySelector(s + '[data-testid="tl-lanes"]'), r = l.getBoundingClientRect(), rows = {}
    let y = r.top
    for (const h of document.querySelectorAll(s + '.tlv-head')) { const hh = h.getBoundingClientRect().height; rows[h.dataset.row] = { y, h: hh, mid: y + hh / 2 }; y += hh }
    return { x: r.left, y: r.top, w: r.width, ppf: Number(l.dataset.ppf), start: Number(l.dataset.start), rows }
  }, TL)
  const seek = f => page.evaluate(f => document.querySelector('[data-slot="timeline"] [data-testid="tl-frame"]').__timelineEngine.seek(f), f).then(() => page.waitForTimeout(80))
  // Right click the middle of V1 clip k: the clip menu; answers its items.
  const menuOn = async (k, shift = 0) => {
    const g = await geo()
    const mid = (STARTS[k] + shift + Math.min(LENS[k] / 2, 4) - g.start) * g.ppf
    await page.mouse.click(g.x + mid, g.rows['track:V1'].mid, { button: 'right' })
    await page.waitForSelector(TL + '[data-testid="tl-menu"]', { timeout: 3000 }).catch(() => {})
    return page.evaluate(s => { const m = document.querySelector(s + '[data-testid="tl-menu"]'); if (!m) return null; const r = m.getBoundingClientRect(), root = document.querySelector(s + '[data-testid="tl"]').getBoundingClientRect(); return { inside: r.left >= root.left - 1 && r.right <= root.right + 1 && r.bottom <= root.bottom + 1 && r.top >= root.top - 1, items: [...m.querySelectorAll('[data-cmd]')].map(b => ({ cmd: b.dataset.cmd, t: b.querySelector('.tlv-menu-t').textContent, off: b.getAttribute('aria-disabled') === 'true', why: b.title || '', hint: (b.querySelector('.fw-menu-k') || {}).textContent || '' })), heads: [...m.querySelectorAll('.fw-menu-h')].map(h => h.textContent) } }, TL)
  }
  const pick = async cmd => { await page.click(TL + `[data-testid="tl-menu"] [data-cmd="${cmd}"]`); await settle() }
  const sheet = () => page.evaluate(s => {
    const d = document.querySelector(s + '[data-testid="tl-cut"]'); if (!d) return null
    const root = document.querySelector(s + '[data-testid="tl"]').getBoundingClientRect(), r = d.getBoundingClientRect()
    const pressed = id => { const b = d.querySelector(`[data-testid="${id}"] button[aria-pressed="true"]`); return b ? b.textContent : '' }
    const btns = [...d.querySelectorAll('button,select,input')].filter(b => b.getClientRects().length).map(b => ({ t: (b.textContent || b.getAttribute('aria-label') || b.value || '').slice(0, 24), h: Math.round(b.getBoundingClientRect().height) }))
    const small = [...d.querySelectorAll('*')].filter(e => e.getClientRects().length && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 12).map(e => e.textContent.slice(0, 20))
    return { inside: r.left >= root.left - 1 && r.right <= root.right + 1 && r.bottom <= root.bottom + 1, cut: d.querySelector('[data-testid="tl-cut-pick"]').value, cuts: [...d.querySelectorAll('[data-testid="tl-cut-pick"] option')].map(o => o.textContent),
      name: d.querySelector('[data-testid="tl-cut-name"]').value, size: pressed('tl-cut-size'), fit: pressed('tl-cut-fit'), rate: pressed('tl-cut-rate'),
      rateOff: [...d.querySelectorAll('[data-testid="tl-cut-rate"] button')].filter(b => b.disabled).length, rateTitle: (d.querySelector('[data-testid="tl-cut-rate"] button:disabled') || {}).title || '',
      markers: [...d.querySelectorAll('[data-testid="tl-markers"] [data-marker]')].map(li => ({ id: li.dataset.marker, at: li.querySelector('[data-testid="tl-marker-go"]').textContent, name: li.querySelector('[data-testid="tl-marker-name"]').value })),
      revisions: [...d.querySelectorAll('[data-testid="tl-revisions"] [data-revision]')].map(li => ({ r: Number(li.dataset.revision), t: li.textContent, restore: Boolean(li.querySelector('[data-testid="tl-revision-restore"]')) })), btns, small }
  }, TL)
  const openSheet = async () => { if (!(await sheet())) await page.click(TL + '[data-testid="tl-cut-select"]'); await page.waitForSelector(TL + '[data-testid="tl-cut"]', { timeout: 3000 }).catch(() => {}); await page.waitForTimeout(150) }
  const bar = () => page.evaluate(s => (document.querySelector(s + '[data-testid="tl-selection"]') || {}).textContent || '', TL)
  const drawn = () => page.evaluate(s => JSON.parse(document.querySelector(s + '[data-testid="tl-canvas"]').dataset.transitions || '[]'), TL)
  const deep = v => JSON.stringify(v)

  for (const vp of [{ width: 1600, height: 1000 }, { width: 496, height: 790 }]) {
    const W = vp.width
    await boot(vp, SAMPLE_CUT.state)
    // 1. The bar's Cut button opens the sheet: the cut, its format and rate, no markers yet, the revision list.
    const btn = await page.evaluate(s => { const b = document.querySelector(s + '[data-testid="tl-cut-select"]'); if (!b) return null; const r = b.getBoundingClientRect(), bar = document.querySelector(s + '[data-testid="tl-bar"]').getBoundingClientRect(); return { h: Math.round(r.height), inBar: r.right <= bar.right + 1 && r.left >= bar.left - 1, title: b.title, popup: b.getAttribute('aria-haspopup'), chev: Boolean(b.querySelector('svg')), text: b.textContent } }, TL)
    PL.step(Boolean(btn) && btn.inBar && btn.h >= 24 && /1280×704 · 24 fps/.test(btn.title) && btn.popup && btn.chev && btn.text === 'Cut 1', `TLP ${W}: the bar has the cut's name as a selector with a chevron (${btn && btn.h} px; p5e-cut item 3, was a "Cut" button) titled with the cut's format and rate ${deep(btn)}`)
    await openSheet()
    let s = await sheet()
    PL.step(s && s.inside && s.cuts.length === 1 && s.size === '1280×704' && s.fit === 'Fit' && s.rate === '24' && s.rateOff === 7 && /fixed once clips are in/.test(s.rateTitle) && s.markers.length === 0 && s.revisions.length === 1 && /Assemble/.test(s.revisions[0].t) && !s.revisions[0].restore && s.small.length === 0 && s.btns.every(b => b.h >= 24),
      `TLP ${W}: the Cut sheet shows the one cut, 1280×704 Fit at 24 fps (the other 7 rates locked: clips are in), no markers, revision 1 "Assemble" on screen; text >= 12 px, controls >= 24 px ${deep(s && { cuts: s.cuts, size: s.size, fit: s.fit, rate: s.rate, rateOff: s.rateOff, revisions: s.revisions, small: s.small, btns: s.btns.filter(b => b.h < 24) })}`)
    if (W === 1600) await PL.shot('timeline-pro-cut-1600'); else await PL.shot('timeline-pro-cut-496')
    // 2. Size and fit: set_format, read back from the document.
    await page.click(TL + '[data-testid="tl-cut-size"] [data-size="1920x1080"]'); await settle()
    const o1 = await lastOps()
    await page.click(TL + '[data-testid="tl-cut-fit"] [data-fit="fill"]'); await settle()
    const o2 = await lastOps()
    let d = await doc(); s = await sheet()
    PL.step(deep(o1) === deep([{ op: 'set_format', width: 1920, height: 1080 }]) && deep(o2) === deep([{ op: 'set_format', fit: 'fill' }]) && deep(active(d.state).format) === deep({ width: 1920, height: 1080, fit: 'fill' }) && s.size === 'HD 1080' && s.fit === 'Fill' && d.applied.every(a => a.by === 'artist'),
      `TLP ${W}: HD 1080 and Fill send set_format {width 1920, height 1080} and {fit fill}; the document's format is ${deep(active(d.state).format)}; the sheet shows HD 1080 / Fill`)
    await page.click(TL + '[data-testid="tl-cut-fit"] [data-fit="stretch"]'); await settle()
    d = await doc()
    PL.step(d.state.timelines[0].format.fit === 'stretch', `TLP ${W}: Stretch is a 1.1 fit the document keeps (${d.state.timelines[0].format.fit})`)
    // 2b. Custom size: W 2048 (even) via the number field; 2560×1080 Scope is a preset.
    await page.fill(TL + '[data-testid="tl-cut-w"] input', '2048'); await page.press(TL + '[data-testid="tl-cut-w"] input', 'Tab'); await settle()
    const oW = await lastOps()
    d = await doc()
    const wOk = d.state.timelines[0].format.width === 2048
    await page.click(TL + '[data-testid="tl-cut-size"] [data-size="2560x1080"]'); await settle()
    d = await doc()
    PL.step(wOk && deep(oW) === deep([{ op: 'set_format', width: 2048 }]) && deep(d.state.timelines[0].format) === deep({ width: 2560, height: 1080, fit: 'stretch' }), `TLP ${W}: Custom W 2048 sends set_format {width 2048}; Scope sets 2560×1080 ${deep(d.state.timelines[0].format)}`)
    // 3. Markers: add at the playhead (two), rename one, move it to the playhead, seek to it, remove it.
    await seek(30); await page.click(TL + '[data-testid="tl-marker-add"]'); await settle()
    await seek(100); await page.click(TL + '[data-testid="tl-marker-add"]'); await settle()
    s = await sheet()
    const first = s.markers[0]
    await page.fill(TL + `[data-marker="${first.id}"] [data-testid="tl-marker-name"]`, 'Drop'); await page.press(TL + `[data-marker="${first.id}"] [data-testid="tl-marker-name"]`, 'Enter'); await settle()
    const oName = await lastOps()
    await seek(60); await page.click(TL + `[data-marker="${first.id}"] [data-testid="tl-marker-here"]`); await settle()
    const oMove = await lastOps()
    d = await doc(); s = await sheet()
    const mk = active(d.state).markers
    PL.step(mk.length === 2 && mk.some(m => m.id === first.id && m.frame === 60 && m.name === 'Drop') && mk.some(m => m.frame === 100) && deep(oName) === deep([{ op: 'set_marker', id: first.id, name: 'Drop' }]) && deep(oMove) === deep([{ op: 'move_marker', id: first.id, frame: 60 }]) && s.markers[0].name === 'Drop' && s.markers[0].at === '01:00:02:12',
      `TLP ${W}: Add at playhead (30, 100), rename "Drop" (set_marker) and To playhead (move_marker to 60) land in the document ${deep(mk.map(m => [m.id, m.frame, m.name]))}; the list reads ${deep(s.markers)}`)
    await page.click(TL + `[data-marker="${s.markers[1].id}"] [data-testid="tl-marker-go"]`); await page.waitForTimeout(150)
    const at = await page.evaluate(s => document.querySelector(s + '[data-testid="tl-frame-no"]').textContent, TL)
    await page.click(TL + `[data-marker="${s.markers[1].id}"] [data-testid="tl-marker-remove"]`); await settle()
    d = await doc()
    PL.step(at === '100 f' && active(d.state).markers.length === 1 && (await lastOps())[0].op === 'remove_marker', `TLP ${W}: a marker's timecode moves the playhead to it (${at}); × removes it (remove_marker; ${active(d.state).markers.length} left)`)
    // 3b. Drag the remaining marker's flag on the markers row from 60 to ~90: move_marker on release.
    await page.click(TL + '[data-testid="tl-cut-close"]'); await page.waitForTimeout(100)
    let gm = await geo()
    const mx = gm.x + (60 - gm.start) * gm.ppf, my = gm.rows.markers.y + 6
    await page.mouse.move(mx, my); await page.mouse.down(); await page.mouse.move(mx + 15 * gm.ppf, my, { steps: 4 }); await page.mouse.move(mx + 30 * gm.ppf, my, { steps: 4 })
    const dragBar = await bar()
    await page.mouse.up(); await settle()
    d = await doc()
    const oDrag = await lastOps()
    PL.step(oDrag && oDrag[0].op === 'move_marker' && Math.abs(active(d.state).markers[0].frame - 90) <= 1 && /^Marker Drop → 01:00:03:/.test(dragBar), `TLP ${W}: dragging the marker's flag moves it (readout "${dragBar}"; move_marker to ${active(d.state).markers[0].frame})`)
    await openSheet()
    // 4. Cuts: duplicate (the copy is active, same clips, new ids), rename, switch back, new empty cut at another rate.
    await page.click(TL + '[data-testid="tl-cut-duplicate"]'); await settle()
    d = await doc()
    const copy = active(d.state)
    const sameClips = deep(copy.tracks[0].items.map(i => [i.duration_frames, i.source.ref])) === deep(d.state.timelines[0].tracks[0].items.map(i => [i.duration_frames, i.source.ref]))
    const freshIds = copy.tracks[0].items.every(i => !d.state.timelines[0].tracks[0].items.some(j => j.id === i.id))
    await page.fill(TL + '[data-testid="tl-cut-name"]', 'Alt ending'); await page.press(TL + '[data-testid="tl-cut-name"]', 'Enter'); await settle()
    d = await doc(); s = await sheet()
    PL.step(d.state.timelines.length === 2 && d.state.active === copy.id && sameClips && freshIds && active(d.state).name === 'Alt ending' && deep(s.cuts) === deep(['Cut 1', 'Alt ending']) && s.name === 'Alt ending',
      `TLP ${W}: Duplicate makes the copy active (same ${copy.tracks[0].items.length} clips, new ids) and rename_timeline names it "Alt ending"; the picker lists ${deep(s.cuts)}`)
    await page.selectOption(TL + '[data-testid="tl-cut-pick"]', d.state.timelines[0].id); await settle()
    d = await doc(); s = await sheet()
    PL.step(d.state.active === d.state.timelines[0].id && deep(await lastOps()) === deep([{ op: 'set_active', id: d.state.timelines[0].id }]) && s.name === 'Cut 1', `TLP ${W}: picking Cut 1 sends set_active and the cut on screen is ${s.name}`)
    await page.click(TL + '[data-testid="tl-cut-new"]'); await settle()
    s = await sheet()
    const freeRates = s.rateOff
    await page.click(TL + '[data-testid="tl-cut-rate"] [data-rate="25/1"]'); await settle()
    d = await doc(); s = await sheet()
    const fresh = active(d.state)
    PL.step(d.state.timelines.length === 3 && fresh.name === 'Cut 3' && freeRates === 0 && deep(fresh.rate) === deep({ num: 25, den: 1 }) && s.rate === '25' && await page.evaluate(s => document.querySelector(s + '[data-testid="tl"]').dataset.state, TL) === 'empty',
      `TLP ${W}: New makes an empty "Cut 3" whose rate is free (0 locked); 25 sends set_format rate and the document's rate is ${deep(fresh.rate)}`)
    await page.selectOption(TL + '[data-testid="tl-cut-pick"]', d.state.timelines[0].id); await settle()
    // 5. Revisions: the list shows every write with its label; Restore brings an old one back, Ctrl+Z undoes the restore.
    s = await sheet()
    d = await doc()
    const target = s.revisions.find(r => /Fit fill/.test(r.t))
    await page.click(TL + `[data-testid="tl-revisions"] [data-revision="${target.r}"] [data-testid="tl-revision-restore"]`); await settle()
    const after = await doc()
    PL.step(s.revisions.length === d.revision && s.revisions[0].r === d.revision && /On screen/.test(s.revisions[0].t) && after.revision === d.revision + 1 && deep(after.state) === deep(await page.evaluate(r => window.__tl.kept[r], target.r)) && /^Back to version \d+: Fit fill$/.test(after.label) && after.state.timelines.length === 1,
      `TLP ${W}: Revisions lists ${s.revisions.length} writes newest first (${deep(s.revisions.slice(0, 3).map(r => r.t))}); Restore on "${target.t}" writes that state back as revision ${after.revision} ("${after.label}": one cut again, Fill)`)
    await PL.shot(`timeline-pro-versions-${W}`)
    await page.click(TL + '[data-testid="tl-cut-close"]'); await page.waitForTimeout(100)
    await page.click(TL + '[data-testid="tl-lanes"]', { position: { x: 30, y: 10 } })
    await page.keyboard.press('Control+z'); await settle()
    const undone = await doc()
    PL.step(undone.revision === after.revision + 1 && deep(undone.state) === deep(d.state) && !(await sheet()), `TLP ${W}: Close (×) closes the sheet; Ctrl+Z undoes the restore (revision ${undone.revision} equals the state before it: ${undone.state.timelines.length} cuts)`)
    // Back to one cut for the clip tests; Take 2 starts at source frame 40 (handles for a centred transition).
    await boot(vp, CLIPS)
    // 6. Speed: 50 % on Take 3 (36 f -> 72 f, the cut ripples), then reverse, then Frame blend; the bar names the speed.
    let m = await menuOn(2)
    const speedItems = m && m.items.filter(i => /^speed:|^reverse$|^freeze$/.test(i.cmd)).map(i => i.cmd)
    PL.step(m && m.inside && deep(speedItems) === deep(['speed:25', 'speed:50', 'speed:200', 'speed:400', 'reverse', 'freeze']) && m.heads.includes('Speed') && m.heads.some(h => /^Transition to next · 12 f$/.test(h)), `TLP ${W}: the clip menu (inside the pane) has Speed 25 / 50 / 200 / 400 %, Reverse, Freeze frame at playhead, and Transition to next · 12 f ${deep({ speedItems, heads: m && m.heads })}`)
    await pick('speed:50')
    d = await doc()
    const c3 = d.state.timelines[0].tracks[0].items[2]
    PL.step(deep(await lastOps()) === deep([{ op: 'set_retime', clip: 'c_3', percent: 50 }]) && c3.duration_frames === 72 && deep(c3.retime) === deep({ speed: { num: 1, den: 2 }, reverse: false, sampling: 'flow' }) && d.state.schema === undefined && d.state.timelines[0].tracks[0].items[3].duration_frames === 8,
      `TLP ${W}: 50 % sends set_retime {c_3, percent 50}: 36 f -> ${c3.duration_frames} f at speed 1/2 with optical flow (the measured default) ${deep(c3.retime)}`)
    m = await menuOn(2)
    const link = m.items.filter(i => /^link:/.test(i.cmd))
    PL.step(m.heads.includes('Speed · 50 %') && m.items.find(i => i.cmd === 'speed:50').hint === 'On' && m.items.some(i => i.cmd === 'sampling:blend') && m.items.find(i => i.cmd === 'sampling:flow').hint === 'On' && link.length === 3 && link.every(i => i.off && /* Changed by w39-regress: 251120ba (w33-design item 3, GEM-206; DESIGN.md banned word "yet") turned the reason into the state "... its sound is not retimed". Was a /not retimed yet/ match; now the exact text, and "yet" must not come back. */ i.why === 'The clip changes speed: its sound is not retimed' && !/\byet\b/i.test(i.why)), `TLP ${W}: the menu now reads "Speed · 50 %" with 50 % and Optical flow marked On; Detach sound to A1-A3 is off and says the sound is not retimed (a state, no "yet") ${deep({ heads: m.heads, link })}`)
    await pick('reverse')
    await menuOn(2); await pick('sampling:blend')
    d = await doc()
    await page.mouse.click(0, 0); await page.waitForTimeout(80)
    const g = await geo()
    await page.mouse.click(g.x + (STARTS[2] + 30 - g.start) * g.ppf, g.rows['track:V1'].mid); await page.waitForTimeout(120)
    const b1 = await bar()
    PL.step(deep(d.state.timelines[0].tracks[0].items[2].retime) === deep({ speed: { num: 1, den: 2 }, reverse: true, sampling: 'blend' }) && /· 50 % reverse/.test(b1), `TLP ${W}: Reverse and Frame blend keep 50 % (${deep(d.state.timelines[0].tracks[0].items[2].retime)}); the bar reads "${b1}"`)
    // 6b. Own sound: Take 3 has its own sound; at 50 % reversed the item is off and says why (lane w6-tempo:
    // one speed of 50-200 % forward keeps it, reverse / ramps / holds do not); the menu also offers AI frames.
    m = await menuOn(2)
    const snd = m.items.find(i => i.cmd === 'audio')
    PL.step(snd && snd.off && /one speed of 50–200 % forward only/.test(snd.why) && m.items.some(i => i.cmd === 'sampling:ai' && i.t === 'AI frames (RIFE)'), `TLP ${W}: the reversed clip's Own sound item is off and says why; AI frames (RIFE) is offered ${deep(snd)}`)
    await page.keyboard.press('Escape'); await page.waitForTimeout(60)
    m = await menuOn(5, 36)
    const snd2 = m.items.find(i => i.cmd === 'audio')
    await pick('audio')
    d = await doc()
    PL.step(snd2 && !snd2.off && snd2.t === 'Own sound: off' && d.state.timelines[0].tracks[0].items[5].audio === 'on' && deep(await lastOps()) === deep([{ op: 'set_audio', clip: 'c_6', audio: 'on' }]), `TLP ${W}: Own sound on Take 6 sends set_audio on (default off under music) ${deep(snd2)}`)
    // 7. Freeze frame at the playhead inside Take 5 (V1 index 4, starts after Take 3 grew by 36 f).
    const s5 = STARTS[4] + 36
    await seek(s5 + 6)
    m = await menuOn(4, 36)
    const fz = m.items.find(i => i.cmd === 'freeze')
    await pick('freeze')
    d = await doc()
    const items = d.state.timelines[0].tracks[0].items
    const hold = items[5]
    PL.step(fz && !fz.off && deep(await lastOps()) === deep([{ op: 'freeze_frame', clip: 'c_5', at_frame: s5 + 6, duration_frames: 24 }]) && items.length === 14 && items[4].duration_frames === 6 && deep(hold.retime) === deep({ speed: { num: 0, den: 1 }, reverse: false, sampling: 'nearest' }) && hold.duration_frames === 24 && hold.source_in_frame === 9 && items[6].source_in_frame === 9,
      `TLP ${W}: Freeze frame at playhead (frame ${s5 + 6}, 6 f into Take 5) splits it and holds source frame 9 for 1 s (24 f) ${deep(items.slice(4, 7).map(i => [i.duration_frames, i.source_in_frame, i.retime ? i.retime.speed.num : 1]))}`)
    // 8. Transitions: dissolve after Take 1 (12 f centred), change to dip to black, the bowtie on V1 and the cut readout; remove.
    m = await menuOn(0)
    const tr = m.items.filter(i => /^trans:/.test(i.cmd))
    await pick('trans:dissolve')
    d = await doc()
    let t = d.state.timelines[0].transitions
    await page.waitForTimeout(150)
    let bow = await drawn()
    const g2 = await geo()
    const want0 = Math.round((24 - 6 - g2.start) * g2.ppf), want1 = Math.round((24 + 6 - g2.start) * g2.ppf)
    PL.step(tr.length === 3 && tr.every(i => !i.off) && deep(await lastOps()) === deep([{ op: 'add_transition', left: 'c_1', kind: 'dissolve', duration_frames: 12, alignment: 'center' }]) && t.length === 1 && t[0].right === 'c_2' && bow.length === 1 && Math.abs(bow[0].x0 - want0) <= 1 && Math.abs(bow[0].x1 - want1) <= 1,
      `TLP ${W}: Transition to next → Dissolve sends add_transition {c_1, 12 f, centre}; the document has ${deep(t)}; V1 draws the bowtie over frames 18-30 (x ${deep(bow)} vs ${want0}-${want1})`)
    await page.keyboard.press('ArrowDown'); await page.waitForTimeout(60)
    await seek(10); await page.keyboard.press('ArrowDown'); await page.waitForTimeout(150)
    const b2 = await bar()
    m = await menuOn(0)
    const kinds = m.items.filter(i => /^tkind:|^tremove$/.test(i.cmd)).map(i => i.cmd)
    await pick('tkind:dip_black')
    d = await doc(); t = d.state.timelines[0].transitions; bow = await drawn()
    PL.step(/Cut .* at 01:00:01:00 · Dissolve 12 f/.test(b2) && deep(kinds) === deep(['tkind:dip_black', 'tkind:dip_white', 'tremove']) && t[0].kind === 'dip_black' && deep(await lastOps()) === deep([{ op: 'set_transition', id: t[0].id, kind: 'dip_black' }]) && bow[0].kind === 'dip_black',
      `TLP ${W}: the cut readout names it ("${b2}"); the menu offers Dip to black / Dip to white / Remove; Dip to black sends set_transition (${t[0].kind}, drawn ${bow[0] && bow[0].kind})`)
    // After Take 4 the next clip is the freeze's head part (source in 3: 3 spare head frames): the 12 f
    // transition cannot centre there, so the item aligns it to start at the cut or says why not.
    m = await menuOn(3, 36)
    const tight = m.items.find(i => i.cmd === 'trans:dissolve')
    await page.keyboard.press('Escape'); await page.waitForTimeout(60)
    m = await menuOn(0); await pick('tremove')
    d = await doc()
    PL.step(tight && (tight.off ? /No spare frames/.test(tight.why) : /cut/.test(tight.hint)) && d.state.timelines[0].transitions.length === 0 && (await drawn()).length === 0, `TLP ${W}: where a clip lacks frames the item says so or aligns to the cut (${deep(tight)}); Remove transition clears it (remove_transition)`)
    if (W === 1600) { m = await menuOn(0); await pick('trans:dip_white'); await PL.shot('timeline-pro-transition-1600') }
    // 10. Light theme: the sheet follows the host theme; label, value and input text >= 4.5:1 on it.
    const LIGHT = `:root{--theme-fg:#1f2328;--ui-base:#1f2328;--ui-accent:#196d31;--ui-bg-chrome:#ffffff;--ui-bg-sidebar:#f6f8fa;--ui-bg-secondary:#eef0f2;--ui-bg-tertiary:#f3f4f6;--ui-text-primary:#1f2328;--ui-text-secondary:#3d434a;--ui-text-tertiary:#59636e;--ui-text-quaternary:#818b98;--ui-stroke-primary:#d1d9e0;--ui-stroke-secondary:#dfe4ea;--ui-stroke-tertiary:#eceff3}html,body,#root{background:#ffffff;color:#1f2328}`
    await page.evaluate(css => { const st = document.createElement('style'); st.dataset.tlTheme = 'light'; st.textContent = css; document.head.appendChild(st) }, LIGHT)
    await openSheet(); await page.waitForTimeout(150)
    const contrast = await page.evaluate(s => {
      const d = document.querySelector(s + '[data-testid="tl-cut"]'); if (!d) return null
      const cv = document.createElement('canvas').getContext('2d')
      const rgb = c => { cv.fillStyle = '#000'; cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); const p = cv.getImageData(0, 0, 1, 1).data; return [p[0], p[1], p[2]] }
      const lum = p => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) }; return 0.2126 * f(p[0]) + 0.7152 * f(p[1]) + 0.0722 * f(p[2]) }
      const ratio = (a, b) => { const x = lum(a), y = lum(b); return Math.round((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) * 100) / 100 }
      const bgOf = e => { for (let n = e; n; n = n.parentElement) { const c = getComputedStyle(n).backgroundColor; if (c && !/rgba\(0, 0, 0, 0\)|transparent/.test(c)) return rgb(c) } return [255, 255, 255] }
      const sheetBg = bgOf(d)
      const texts = [...d.querySelectorAll('.tld-lbl,.tld-val,.tlc-input,.tlc-sech span,h2')].filter(e => e.getClientRects().length).map(e => ({ t: (e.textContent || e.value || '').slice(0, 16), r: ratio(rgb(getComputedStyle(e).color), bgOf(e)) }))
      return { bgLum: Math.round(lum(sheetBg) * 100) / 100, min: Math.min(...texts.map(x => x.r)), worst: texts.sort((a, b) => a.r - b.r).slice(0, 3) }
    }, TL)
    PL.step(contrast && contrast.bgLum > 0.6 && contrast.min >= 4.5, `TLP ${W} light: the Cut sheet follows the light theme (background luminance ${contrast && contrast.bgLum}); its text is >= 4.5:1 (lowest ${contrast && contrast.min}: ${deep(contrast && contrast.worst)})`)
    await PL.shot(`timeline-pro-cut-light-${W}`)
    await page.evaluate(() => document.querySelectorAll('style[data-tl-theme]').forEach(e => e.remove()))
    await page.click(TL + '[data-testid="tl-cut-close"]').catch(() => {})
    // 9. Every op list a button sent is an agent verb the apply tool accepts (P12): replay them through the twin.
    d = await doc()
    const verbs = [...new Set(d.applied.flatMap(a => a.ops.map(o => o.op)))]
    const known = await page.evaluate(v => v.filter(x => !(x in window.__tlOps.OPS)), verbs)
    PL.step(known.length === 0 && d.applied.every(a => a.by === 'artist'), `TLP ${W}: every button wrote an agent verb (${verbs.join(', ')}) as the artist`)
  }
}
