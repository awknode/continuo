'use strict'
// Continuo page-live section W25CutfixOffline (lane w25-cutfix item 1, CUT-182; --only W25CutfixOffline).
// Install 130, Sample film 2: the still of "Lighthouse still" was renamed; Cut hatched it Offline, Hermes'
// continuo_timeline_export_check blocked, Deliver still read "ready · All 4 sources online". The page's check is the
// same export check (the fake answers like export_check.py: block inside the range, offline_outside warn outside it)
// and is read again when the sources move without a new revision (timeline read reports the clip offline,
// media.changed, the page shown again). Fixture checks/fixtures/timeline/sample-cut.json; conditions only, no fixed waits.
const path = require('path')

module.exports = PL => async () => {
  const fs = PL.fs, page = PL.page, at = 'W25CutfixOffline'
  const TL = '[data-slot="timeline"] ', D = TL + '[data-testid="tl-deliver"] '
  const SAMPLE_CUT = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'timeline', 'sample-cut.json'), 'utf8'))
  const PROJECT = { project_id: 'prj_' + 'a'.repeat(32), name: 'Sample film 2', revision: 1, shoot: { revision: 1, state: {} } }
  const DUR = [72, 48, 96, 48] // Rough cut 2: Harbour, wide · Ferryman · Ferry leaves · Lighthouse still (216-264)
  const state = JSON.parse(JSON.stringify(SAMPLE_CUT.state)), t = state.timelines[0]
  const v1 = t.tracks.find(x => x.id === 'V1')
  v1.items = v1.items.slice(0, 4).map((it, i) => ({ ...it, id: 'c' + (10 + i), label: ['Harbour, wide', 'Ferryman', 'Ferry leaves', 'Lighthouse still'][i], duration_frames: DUR[i], source_in_frame: 0 }))
  t.tracks = t.tracks.filter(x => x.id === 'V1')
  t.markers = []
  const FAKE = () => {
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}, T = window.__w25
      if (!T) return base(url, opts)
      if (url === '/projects/timeline/read') return { exists: true, revision: 1, updated_at: '2026-11-07T18:20:00Z', label: '', by: 'artist', state: T.state,
        sources: T.state.timelines[0].tracks.flatMap(x => x.items || []).filter(i => i.source).map(i => T.gone.includes(i.id) ? { ref: i.source.ref, status: 'offline', reason: 'file_missing' } : { ref: i.source.ref, status: 'online' }) }
      if (url === '/projects/timeline/revisions') return { revisions: [{ revision: 1, label: '', by: 'artist', updated_at: '2026-11-07T18:20:00Z' }] }
      if (url === '/projects/timeline/export/check') {
        T.checks += 1
        // export_check.py: an offline clip inside the range blocks; outside it, offline_outside (warn).
        const inside = id => { if (!body.range) return true; const a = T.at[id]; return a[0] < body.range.out_frame && body.range.in_frame < a[1] }
        const off = T.fileGone.filter(inside), away = T.fileGone.filter(id => !inside(id)), items = []
        if (off.length) items.push({ code: 'offline', severity: 'block', clips: off, fix: 'locate', message: `Offline: ${off.length} picture clip${off.length > 1 ? 's' : ''}.`, hint: 'The files moved.' })
        if (away.length) items.push({ code: 'offline_outside', severity: 'warn', clips: away, fix: 'locate', message: `Offline: ${away.length} picture clip${away.length > 1 ? 's' : ''}, outside the range.`, hint: 'The range renders without them.' })
        return { schema: 'studio.timeline-export-check/1', ok: !off.length, blocking: off.length ? 1 : 0, warnings: away.length, rate: { num: 24, den: 1 }, items, package_name: 'Sample-film_deliver_free_12', package_stamp: '20261107-182654' }
      }
      if (url === '/projects/timeline/export/queue') return { schema: 'studio.timeline-export-queue/1', action: body.action || 'list', jobs: [], running: null, waiting: 0 }
      if (url === '/projects/timeline/export') { T.exports.push(body); return { schema: 'studio.timeline-export/1', job_id: 'tlexp_' + 'b'.repeat(32), state: 'waiting', number: 13, progress: 0 } }
      if (url === '/media/feed/poster' || url === '/media/thumb') return { error: { code: 'no', message: 'no poster' } }
      return base(url, opts)
    }
  }
  await page.setViewportSize({ width: 1600, height: 1000 })
  PL.frame = null
  await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
  PL.shootLive = false
  await PL.install('full', { before: [FAKE] })
  await page.evaluate(s => { const at = {}; let f = 0; for (const i of s.timelines[0].tracks[0].items) { at[i.id] = [f, f + i.duration_frames]; f += i.duration_frames } window.__w25 = { state: s, at, gone: [], fileGone: [], checks: 0, exports: [] } }, state)
  await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 2501 }) }, PROJECT)
  await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"]', { timeout: 8000 })
  await page.evaluate(s => document.querySelector(s + '[data-testid="tl"]').focus(), TL)
  await page.keyboard.press('Control+m')
  const ready = () => page.waitForSelector(D + '[data-testid="tl-deliver-check"][data-state]:not([data-state="running"])', { timeout: 8000 })
  await ready()
  // IN-OUT 01:00:02:19 - 01:00:06:17 (frames 67-161, the artist's range of Job 12 / 13).
  const seek = f => page.evaluate(([s, f]) => document.querySelector(s + '[data-testid="tl-frame"]').__timelineEngine.seek(f), [D, f])
  const tcNow = () => page.evaluate(s => document.querySelector(s + '[data-testid="tl-deliver-tc"]').textContent, D)
  const t0 = await tcNow(); await seek(67); await page.waitForFunction(([s, t]) => document.querySelector(s + '[data-testid="tl-deliver-tc"]').textContent !== t, [D, t0], { timeout: 3000 })
  await page.click(D + '[data-testid="tl-deliver-tc"]'); await page.keyboard.press('i')
  const t1 = await tcNow(); await seek(161); await page.waitForFunction(([s, t]) => document.querySelector(s + '[data-testid="tl-deliver-tc"]').textContent !== t, [D, t1], { timeout: 3000 })
  await page.keyboard.press('o')
  await /* Design change w35-ui D (GEM-229, not a weakened check): the render range is one select */ page.selectOption(D + '[data-testid="tl-deliver-range"]', 'marks')
  // Design change w35-ui D (GEM-229, not a weakened check): In / Out are one read-only line under the Render select (marks set with I / O)
  await page.waitForFunction(s => { const l = document.querySelector(s + '[data-testid="tl-deliver-range-line"]'); return Boolean(l && /^In 01:00:02:19 · Out 01:00:06:17 · /.test(l.textContent)) }, D, { timeout: 4000 })
  await page.waitForFunction(s => { const c = document.querySelector(s + '[data-testid="tl-deliver-check"]'); return c && c.dataset.state === 'ok' && /All 4 sources online/.test(c.textContent) }, D, { timeout: 8000 })
  const read = () => page.evaluate(s => { const c = document.querySelector(s + '[data-testid="tl-deliver-check"]'), b = document.querySelector(s + '[data-testid="tl-deliver-go"]'); return { state: c && c.dataset.state, text: c ? c.textContent : '', go: b ? { disabled: b.disabled, title: b.title } : null, checks: window.__w25.checks } }, D)
  const r0 = await read()
  PL.step(/All 4 sources online/.test(r0.text) && r0.state === 'ok', `${at}: every source online, IN-OUT: the check reads all online ${JSON.stringify(r0)}`)

  // a) The still is renamed: no new timeline revision; the next timeline read reports c13 offline (Cut hatches it).
  await page.evaluate(() => { window.__w25.gone = ['c13']; window.__w25.fileGone = ['c13']; window.__emit('timeline.changed', {}) })
  const outside = await page.waitForFunction(s => { const c = document.querySelector(s + '[data-testid="tl-deliver-check"]'); return c && c.dataset.state !== 'running' && /outside the range/.test(c.textContent) ? c.textContent : false }, D, { timeout: 8000 }).then(h => h.jsonValue())
  const r1 = await read()
  PL.step(outside && !/sources online/.test(r1.text) && /Offline: 1 picture clip, outside the range/.test(r1.text),
    `${at}: a renamed still outside IN-OUT: the check is read again and names it, never "All 4 sources online" ${JSON.stringify(r1)}`)
  await PL.shot('w25-cutfix-offline-outside-1600')

  // b) Entire timeline: the still is inside; Deliver blocks and adds nothing (Resolve refuses offline media).
  await page.selectOption(D + '[data-testid="tl-deliver-range"]', 'all')
  await page.waitForFunction(s => { const c = document.querySelector(s + '[data-testid="tl-deliver-check"]'); return c && c.dataset.state === 'blocked' }, D, { timeout: 8000 })
  const r2 = await read()
  const n0 = await page.evaluate(() => window.__w25.exports.length)
  if (r2.go && !r2.go.disabled) await page.click(D + '[data-testid="tl-deliver-go"]')
  await page.keyboard.press('Control+Enter')
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
  const sent = await page.evaluate(n => window.__w25.exports.length - n, n0)
  PL.step(r2.state === 'blocked' && /Offline: 1 picture clip\./.test(r2.text) && r2.go && r2.go.disabled && r2.go.title === 'Add to render queue: 1 picture clip offline' && sent === 0,
    `${at}: Entire timeline with the still offline shows "Offline: 1 picture clip" and queues nothing (sent ${sent}) ${JSON.stringify(r2)}`)
  await PL.shot('w25-cutfix-offline-blocked-1600')

  // c) The file comes back without any timeline change (media.changed only): the check is read again.
  const c0 = r2.checks
  await page.evaluate(() => { window.__w25.fileGone = []; window.__emit('media.changed', { owner_scope: 'film_owner:prj_' + 'a'.repeat(32) }) })
  const back = await page.waitForFunction(s => { const c = document.querySelector(s + '[data-testid="tl-deliver-check"]'); return c && c.dataset.state === 'ok' }, D, { timeout: 8000 }).then(() => true)
  const r3 = await read()
  PL.step(back && r3.checks > c0 && !/Offline/.test(r3.text), `${at}: media.changed reads the check again (the file is back: no offline row) ${JSON.stringify(r3)}`)
}

// Section W25CutfixSwitch (lane w25-cutfix item 2, CUT-183; --only W25CutfixSwitch). Install 130: Hermes'
// continuo_timeline_apply with only set_active (Rough cut 2) made the Hermes bar read "Show Rough cut 2: Harbour, wide
// added on V1 · Ferryman added on V1 · …" and dashed every clip as changed. Resolve: switching timelines edits nothing.
// The bar shows the label only, no clip is marked, and there is no Show change.
module.exports.switch = PL => async () => {
  const fs = PL.fs, page = PL.page, at = 'W25CutfixSwitch'
  const TL = '[data-slot="timeline"] '
  const SAMPLE_CUT = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'timeline', 'sample-cut.json'), 'utf8'))
  const PROJECT = { project_id: 'prj_' + 'c'.repeat(32), name: 'Sample film 2', revision: 1, shoot: { revision: 1, state: {} } }
  const s1 = JSON.parse(JSON.stringify(SAMPLE_CUT.state)), cut1 = s1.timelines[0]
  cut1.tracks = cut1.tracks.filter(x => x.id === 'V1'); cut1.markers = []
  cut1.tracks[0].items = cut1.tracks[0].items.slice(0, 4)
  const cut2 = JSON.parse(JSON.stringify(cut1)); cut2.id = 'tl_2'; cut2.name = 'Rough cut 2'
  cut2.tracks[0].items = cut2.tracks[0].items.slice(0, 3).map((it, i) => ({ ...it, id: 'c' + (10 + i), label: ['Harbour, wide', 'Ferryman', 'Ferry leaves'][i] }))
  s1.timelines = [cut1, cut2]; s1.active = 'tl_1'
  const s2 = { ...JSON.parse(JSON.stringify(s1)), active: 'tl_2' }
  const FAKE = () => {
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}, T = window.__w25s
      if (!T) return base(url, opts)
      const doc = T.docs[T.at]
      if (url === '/projects/timeline/read') return { exists: true, revision: doc.revision, updated_at: '2026-11-07T18:29:00Z', label: doc.label, by: doc.by, state: doc.state, sources: [] }
      if (url === '/projects/timeline/revisions') { const d = T.docs.find(x => x.revision === body.revision); return d ? { revision: d.revision, state: d.state, label: d.label, by: d.by } : { revisions: T.docs.map(x => ({ revision: x.revision, label: x.label, by: x.by, updated_at: '2026-11-07T18:29:00Z' })) } }
      if (url === '/media/feed/poster' || url === '/media/thumb') return { error: { code: 'no', message: 'no poster' } }
      if (url.startsWith('/projects/timeline/')) return { error: { code: 'invalid_op', message: 'not faked' } }
      return base(url, opts)
    }
  }
  await page.setViewportSize({ width: 1600, height: 1000 })
  PL.frame = null
  await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
  PL.shootLive = false
  await PL.install('full', { before: [FAKE] })
  await page.evaluate(([a, b]) => { window.__w25s = { at: 0, docs: [{ revision: 1, by: 'artist', label: 'Sample film', state: a }, { revision: 2, by: 'hermes', label: 'Hermes: Show Rough cut 2', state: b }] } }, [s1, s2])
  await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 2502 }) }, PROJECT)
  await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"][data-revision="1"]', { timeout: 8000 })
  await page.evaluate(() => { window.__w25s.at = 1; window.__emit('timeline.changed', {}) })
  await page.waitForSelector(TL + '[data-testid="tl-hermes"][data-after="2"]', { timeout: 8000 })
  const r = await page.evaluate(s => { const e = document.querySelector(s + '[data-testid="tl-hermes"]'), c = document.querySelector(s + '[data-testid="tl-canvas"]')
    return { text: e.querySelector('[data-testid="tl-hermes-text"]').textContent, show: Boolean(e.querySelector('[data-testid="tl-hermes-show"]')), hermesTiles: JSON.parse((c && c.dataset.hermes) || '[]') } }, TL)
  PL.step(/^Hermes \d\d:\d\d · Show Rough cut 2$/.test(r.text) && !r.show,
    `${at}: a cut switch by Hermes shows only its label, no "added" lines, no Show change ${JSON.stringify(r)}`)
  PL.step(Array.isArray(r.hermesTiles) && r.hermesTiles.length === 0, `${at}: no clip is drawn as changed by Hermes (drawn ${JSON.stringify(r.hermesTiles)})`)
  await PL.shot('w25-cutfix-switch-1600')
}
