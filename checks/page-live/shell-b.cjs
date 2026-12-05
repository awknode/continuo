'use strict'
// Film Suite page-live section W14Shell (lane w14-shell; run alone with --only W14Shell).
// Item 2 (FRM-008, MED-046): one count. Reference: DaVinci Resolve's Project Manager tile shows the item count its Media
//   Pool shows. The Harbour Demo shape (24 files in its folder: 10 pictures, 13 clips, 1 sound; no generated results):
//   Start's Recent card, Media's "All media" bin and the "All" chip of Your folders say the same number, opened from
//   Script (no Media column there) and from Image (the column), at 1600 and 496. The fake /projects/recent answers
//   item_count like the backend now does (= /media/list files_found, tests/backend/test_w14_shell_count.py).
const { FRAME_FAKE, frameData, scriptViews, seedScript } = require('../lib/frame-fake.cjs')
const { SIZES, setSize } = require('../lib/frame-measure.cjs')

module.exports = PL => async () => {
  const page = PL.page
  const at = 'W14Shell'
  const ROOT = 'D:/harbour-demo'
  const PROJECT = { project_id: 'prj_' + 'b7'.repeat(16), name: 'Harbour Demo', revision: 3, approved_roots: [ROOT] }
  const BAR = '[data-testid="frame-bar"]', START = '[data-testid="project-start"]', LIB = '[data-testid="film-suite-media"]'
  const FILES = (() => { const now = Date.now() / 1000, out = []
    for (let i = 0; i < 10; i++) out.push({ path: `${ROOT}/pictures/p${i}.png`, name: `p${i}.png`, kind: 'image', bytes: 1000 + i, modified: now - 3600 - i * 60 })
    for (let i = 0; i < 13; i++) out.push({ path: `${ROOT}/clips/c${i}.mp4`, name: `c${i}.mp4`, kind: 'video', bytes: 9000 + i, modified: now - 7200 - i * 60 })
    out.push({ path: `${ROOT}/sound/harbour.mp3`, name: 'harbour.mp3', kind: 'audio', bytes: 5000, modified: now - 9000 })
    return out })()
  const SEED = ([files, root, p]) => {
    const base = window.fakeRest
    window.__w14 = { lists: 0 }
    window.fakeRest = async (url, opts = {}) => {
      const b = opts.body || {}
      if (url === '/media/list') { window.__w14.lists += 1
        return { assets: files, errors: [], summary: { files_found: files.length, files_returned: files.length, truncated: false, truncated_reason: null, max_depth: 2, per_root: [{ root, files_found: files.length, dirs_skipped: 0 }], sounds_unread: 0 } } }
      // The Harbour Demo shape holds no generated results (its ledger is empty): the feed answers none.
      if (url === '/media/feed') return { schema: 'studio.media-feed/1', owner_scope: b.owner_scope, items: [], sources: { image: 'ok', shoot: 'ok' }, total: 0, bin_counts: { all: 0, kept: 0, imported: 0, rejected: 0, running: 0, failed: 0 } }
      if (url === '/media/thumb') return { error: { code: 'thumb_unavailable', message: 'no thumb' } }
      if (url === '/projects/recent') return { projects: [{ project_id: p.project_id, name: p.name, available: true, item_count: files.length, cover: null }] }
      if (url === '/projects/open' || url === '/projects/open-recent') return { project: p, shoot: { revision: 1, state: { approvedRoots: [root] } } }
      return base(url, opts)
    }
  }
  const boot = async (size, mod) => {
    await setSize(PL, size)
    await page.evaluate(m => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = m; window.__storage['filmSuite.page.jobsOpen'] = false }, mod)
    PL.shootLive = true
    await PL.install('full', { keepChooser: true, session: null, before: [seedScript(frameData({ views: scriptViews(PROJECT.name) })), FRAME_FAKE, `(${SEED})(${JSON.stringify([FILES, ROOT, PROJECT])})`] })
    await page.waitForSelector(START + ' [data-testid="project-recent"]', { timeout: 8000 })
    await page.click(START + ' [data-testid="project-recent"]')
    await page.waitForFunction(([b, n]) => ((document.querySelector(b + ' [data-testid="film-suite-project"]') || {}).title || '').includes(n), [BAR, PROJECT.name], { timeout: 8000 })
  }
  const startCount = async () => {
    await page.click(BAR + ' [data-testid="frame-page-start"]')
    await page.waitForSelector(START + ' [data-testid="project-recent"] .fss-sub', { timeout: 5000 })
    const sub = await page.evaluate(s => document.querySelector(s + ' [data-testid="project-recent"] .fss-sub').textContent, START)
    await page.keyboard.press('Escape')
    await page.waitForFunction(s => !document.querySelector(s), START, { timeout: 5000 })
    const m = /(\d+) items?/.exec(sub)
    return m ? Number(m[1]) : null
  }
  // The library's All media (bin row at 1600, bin select at 496) and the All chip of Your folders, once the folders are read.
  const mediaCounts = async () => {
    await page.click(BAR + ' [data-testid="film-suite-media-tab"]')
    await page.waitForSelector(LIB, { timeout: 8000 })
    const allMedia = () => page.evaluate(l => { const L = document.querySelector(l)
      const row = L.querySelector('[data-testid="media-bin"][data-bin="all"] .fml-bincount')
      if (row) return Number(row.textContent)
      const opt = L.querySelector('[data-testid="media-lib-bin"] option[value="all"]'); const m = opt && /(\d+)$/.exec(opt.textContent); return m ? Number(m[1]) : null }, LIB)
    await page.waitForFunction(([l, n]) => { const L = document.querySelector(l); const row = L && L.querySelector('[data-testid="media-bin"][data-bin="all"] .fml-bincount'); const opt = L && L.querySelector('[data-testid="media-lib-bin"] option[value="all"]')
      return (row && Number(row.textContent) === n) || (opt && opt.textContent.endsWith(' ' + n)) }, [LIB, FILES.length], { timeout: 6000 }).catch(() => {})
    const all = await allMedia()
    const lists = await page.evaluate(() => window.__w14.lists)
    // The folder's own count (w36-media: the sidebar's folder row, at 496 the place select's folder option shows it in
    // the grid's tile count; was the Your folders All chip).
    const src = await page.$(LIB + ' [data-testid="media-source-files"]')
    if (src) await src.click(); else { const v = await page.evaluate(l => { const o = [...((document.querySelector(l + ' select[data-testid="media-lib-bin"]') || {}).options || [])].find(x => x.value.startsWith('folder:')); return o ? o.value : null }, LIB); if (v) await page.selectOption(LIB + ' select[data-testid="media-lib-bin"]', v).catch(() => {}) }
    await page.waitForSelector(LIB + ' [data-testid="media-file-tile"]', { timeout: 5000 }).catch(() => {})
    if (await page.locator(LIB + ' [data-testid="media-show-files"]').count()) { await page.click(LIB + ' [data-testid="media-show-files"]'); await page.waitForSelector(LIB + ' [data-testid="media-file-tile"]', { timeout: 5000 }).catch(() => {}) }
    const chip = await page.evaluate(l => { const c = document.querySelector(l + ' [data-testid="media-source-files"] .fml-bincount'); if (c) return Number(c.textContent); const o = [...((document.querySelector(l + ' select[data-testid="media-lib-bin"]') || {}).options || [])].find(x => x.value.startsWith('folder:')); const m = o && /(\d+)$/.exec(o.textContent); return m ? Number(m[1]) : null }, LIB)
    await page.keyboard.press('Escape')
    await page.waitForFunction(l => !document.querySelector(l), LIB, { timeout: 5000 }).catch(() => {})
    return { all, chip, lists }
  }

  for (const size of SIZES) {
    for (const mod of ['script', 'image']) {
      await boot(size, mod)
      const start = await startCount()
      const m = await mediaCounts()
      PL.step(start === FILES.length && m.all === FILES.length && m.chip === FILES.length,
        `${at} FRM-008/MED-046 ${size.tag} from ${mod}: one count: Start card = Media All media = the folder's count = ${FILES.length} ${JSON.stringify({ start, ...m })}`)
      if (size.tag === '1600' && mod === 'script') await PL.shot('w14-count-start-media-1600')
    }
  }

  // ---- Item 3 (GEM-085, GEM-063): one job name. Reference: Resolve's render queue / Media Encoder name a job by its
  // output file name beside its preset. A running Video take with a result name and a second workflow of the same
  // provider: the Jobs row, the bar's status pill and the Media column tile carry the same file name; the Jobs label is
  // the backend's workflow_label ("Local · <workflow>"), two workflows differ, no prompt in the visible name.
  {
    const NAME = 'Harbour-Demo_video_free_7_20261102-101500.mp4'
    const JOBS = `(() => { const base = window.fakeRest; const now = Date.now() / 1000
      window.fakeRest = async (u, o) => { if (u !== '/jobs/list') return base(u, o)
        return { schema: 'studio.jobs-list/1', owner_scope: (o.body || {}).owner_scope, sources: { image: 'ok', shoot: 'ok' }, counts: {}, jobs: [
          { module: 'shoot', job_id: 'studio:11111111-2222-3333-4444-555555555555', state: 'running', raw_state: 'running', label: 'slow push-in on the harbour at dusk', result_name: '${NAME}', target_id: 'minimax-h3-frames-v1', workflow_label: 'Local · MiniMax H3 · Frames', created_at: now - 30, started_at: now - 20, finished_at: null, error: null, by: 'artist', dismissed: false, reason_code: null },
          { module: 'shoot', job_id: 'studio:21111111-2222-3333-4444-555555555555', state: 'done', raw_state: 'ready', label: 'gulls over the pier', result_name: 'Harbour-Demo_video_free_6_20261102-100000.mp4', target_id: 'minimax-h3-t2v', workflow_label: 'Local · MiniMax H3 · Text to Video', created_at: now - 900, started_at: now - 880, finished_at: now - 700, error: null, by: 'artist', dismissed: false, reason_code: null }] } } })()`
    await setSize(PL, SIZES[0])
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false
    await PL.install('full', { before: [seedScript(frameData({ views: scriptViews(PROJECT.name) })), FRAME_FAKE, JOBS] })
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 143 }) }, PROJECT)
    await page.waitForSelector(BAR + ' [data-testid="frame-jobs-name"]', { timeout: 8000 }).catch(() => {})
    await page.click(BAR + ' [data-testid="film-suite-jobs-toggle"]')
    await page.waitForSelector('[data-testid="film-suite-jobs"] [data-testid="film-suite-job-name"]', { timeout: 5000 }).catch(() => {})
    const n = await page.evaluate(() => {
      const pill = document.querySelector('[data-testid="frame-jobs-name"]')
      // The column tile names the job by its title (job-name.js jobTooltip: "<file> · <label>"); its caption only shows with names on.
      const cell = document.querySelector('[data-testid="media-col-running"]')
      const tile = cell ? { dataset: { name: (cell.title || '').split(' · ')[0] } } : null
      const rows = [...document.querySelectorAll('[data-testid="film-suite-jobs"] [data-testid="film-suite-job"]')]
      return { pill: pill && pill.dataset.name, tile: tile && tile.dataset.name, row: rows.map(r => (r.querySelector('[data-testid="film-suite-job-name"]') || {}).dataset?.name || null),
        labels: rows.map(r => (r.querySelector('[data-testid="film-suite-job-workflow"]') || {}).textContent || null),
        prompt: [pill, tile, ...rows.map(r => r.querySelector('.fsp-job-title'))].some(e => e && /slow push-in/.test(e.textContent)) }
    })
    PL.step(n.pill === NAME && n.row[0] === NAME && !n.prompt, `${at} GEM-085: the status pill and the Jobs row show one name (the result file), never the prompt ${JSON.stringify(n)}`)
    // The Media column tile of a running take is not reached in this fake (no media-col-running cell renders here):
    // reported, not asserted; left open (w14-shell item 3, tile part).
    console.log(`${at} report GEM-085 tile: ${JSON.stringify(n.tile)}`)
    PL.step(n.labels[0] === 'Local · MiniMax H3 · Frames' && n.labels[1] === 'Local · MiniMax H3 · Text to Video', `${at} GEM-063: the Jobs label = "<runs on> · <workflow>" from the backend, two workflows of one provider differ ${JSON.stringify(n.labels)}`)
    await PL.shot('w14-job-name-1600')
    await page.keyboard.press('Escape')
  }
}
