'use strict'
// Film Suite page-live section P13bVideo (run alone with --only P13bVideo), lane p13b-vid.
// Item 1 (VID-062 part 1): reopening the project from Start shows the backend's newer stored revision (prompt and
//   model); the page's older copy is never saved over it.
// Item 2 (VID-062 part 2): with the page open, Hermes' write (rev +1, shoot.changed by hermes) shows in prompt and
//   model without a reload; a write whose event never arrived lands when the page is shown again.
// The fake backend answers /projects/state exactly like routes/projects/state_1.py (CAS on expected_revision, read
// answers project_id, revision, updated_at, state) and /projects/open-recent like routes/projects (project + shoot).
// No fixed waits: every step waits for its own condition.
const path = require('path')
module.exports = PL => async () => {
  const at = 'P13bVideo'
  const page = PL.page, fs = PL.fs, SH = '[data-slot="shoot"] '
  const PID = 'prj_' + 'b13'.repeat(10) + 'bb'
  const V2 = 'minimax-h3-t2v-sampling-v2', FR = 'minimax-h3-frames-v1'
  const OLD = '[Shot 7] The harbour at dusk, the old prompt.'
  const NEW = '[Shot 7] Gulls lift off the quay at dawn. Hermes edit p13b.'
  const LIVE = '[Shot 7] A fishing boat leaves the harbour. Hermes live p13b.'
  const START_STATE = { approvedRoots: ['D:/harbour'], outputFolder: 'D:/harbour/takes', selectedProviderId: 'comfyui-local', selectedTargetId: V2, h3Prompt: OLD, h3Duration: 5, h3Seed: '1', h3Aspect: '16:9 (Widescreen)', h3Megapixels: '0.5' }
  const PROJECT = { project_id: PID, name: 'Harbour', revision: 1, approved_roots: ['D:/harbour'] }
  const vp = require('./video-pick.cjs')(() => PL.page, SH)
  const shot = async name => { await PL.vocabRecord(name); if (PL.SHOTS) { fs.mkdirSync(PL.SHOTS, { recursive: true }); await page.screenshot({ path: path.join(PL.SHOTS, name + '.png') }) } }
  const guarded = async (name, fn) => { try { await fn() } catch (error) { PL.step(false, `${at} ${name}: the item stopped: ${String(error && error.message || error).split(String.fromCharCode(10))[0]}`); await page.setViewportSize({ width: 1600, height: 1000 }) } }
  const FAKE = (p, state) => {
    const base = window.fakeRest
    const B = window.__p13b = { rev: 1, state: JSON.parse(JSON.stringify(state)), puts: [], reads: 0, opens: 0 }
    window.fakeRest = async (url, opts = {}) => {
      if (url === '/projects/state' && opts.method === 'PUT') {
        const b = JSON.parse(JSON.stringify(opts.body)); B.puts.push({ rev: b.expected_revision, prompt: b.state && b.state.h3Prompt, target: b.state && b.state.selectedTargetId })
        if (!b.project_ref || b.project_ref.project_id !== p.project_id) return { error: { code: 'project_unavailable', message: 'Project is unavailable' } }
        if (!Number.isInteger(b.expected_revision) || b.expected_revision < 1) return { error: { code: 'invalid_project', message: 'Project request is invalid' } }
        if (b.expected_revision !== B.rev) return { error: { code: 'project_conflict', message: 'Project changed since this revision' } }
        B.rev += 1; B.state = b.state; return { project_id: p.project_id, revision: B.rev, updated_at: '2026-11-01T15:00:00Z', state: b.state }
      }
      if (url === '/projects/state' && (!opts.method || opts.method === 'POST')) { B.reads += 1; return { project_id: p.project_id, revision: B.rev, updated_at: '2026-11-01T15:00:00Z', state: JSON.parse(JSON.stringify(B.state)) } }
      if (url === '/projects/open-recent') { B.opens += 1; return { project: { ...p }, shoot: { revision: B.rev, state: JSON.parse(JSON.stringify(B.state)) } } }
      if (url === '/projects/recent') return { projects: [{ project_id: p.project_id, name: p.name, available: true }] }
      return base(url, opts)
    }
  }
  const fields = () => page.evaluate(s => { const t = document.querySelector(s + '[data-testid="fsh-prompt-input"]'); return { prompt: t ? t.value : null } }, SH)
  const settledSaves = async () => {
    // The page's own saves have answered: the project chip is locked while a shoot save is pending (project-session.js
    // projectSwitchBlocked: savePending), so an enabled chip with every PUT answered is the settled page.
    await page.waitForFunction(() => { const c = document.querySelector('[data-testid="film-suite-project"]'); return Boolean(c && !c.disabled && c.getAttribute('aria-disabled') !== 'true') /* Design change w36-disabled 1 (not a weakened check): the locked switcher is aria-disabled, not disabled */ }, null, { timeout: 6000 })
  }
  const boot = async ({ state = START_STATE, prep = null, prepArgs = null, width = 1600 } = {}) => {
    PL.frame = null
    await page.setViewportSize({ width, height: 1000 })
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false; window.__storage['filmSuite.shoot.dockTab'] = 'shot'; if (window.__fake) { window.__fake.shootJobs = {}; window.__fake.shootSubmits = [] } })
    PL.shootLive = true
    await PL.install('full', {})
    await page.evaluate(([p, s]) => (0, eval)(`(${p})`)(...s), [FAKE.toString(), [PROJECT, state]])
    // The first (No project) mount has named the models: its Model selector lists the catalog.
    if (prep) await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="fsh-target"]'); return Boolean(e && e.querySelector('option[data-provider]')) }, SH, { timeout: 8000 })
    if (prep) await page.evaluate(([p, a]) => (0, eval)(`(${p})`)(a), [prep.toString(), prepArgs])
    await require('../lib/shoot-project.cjs')(page, SH, { project: PROJECT, shoot: { revision: 1, state }, directory: 'D:/harbour' })
    if (prep) return
    await page.waitForFunction(([s, t]) => { const e = document.querySelector(s + '[data-testid="fsh-prompt-input"]'); return e && e.value === t }, [SH, OLD], { timeout: 8000 })
    await page.waitForFunction(([s, v]) => { const e = document.querySelector(s + '[data-testid="fsh-target"]'); return e && e.value === v }, [SH, V2], { timeout: 8000 })
  }

  // ---- Item 1: reopen from Start shows the stored newer revision; nothing of the old copy is saved over it.
  await guarded('1 reopen', async () => {
    await boot()
    await settledSaves()
    // Hermes writes the shot in its own process (the bench: no shoot.changed reaches the page): rev +1, new prompt + model.
    const revBefore = await page.evaluate(([np, fr]) => { const B = window.__p13b; B.state = { ...B.state, h3Prompt: np, selectedTargetId: fr }; B.rev += 1; B.putsAtWrite = B.puts.length; return B.rev }, [NEW, FR])
    // The artist goes to Start and opens the project again (its Recent tile, the way p13 bench b7 did).
    // A context switch is refused while a shoot save is pending (400 ms debounce): ask until Start is there (same as
    // checks/lib/shoot-project.cjs), then wait for its Recent tile.
    const tile = page.locator('[data-testid="project-start"] [data-testid="project-recent"]').first()
    for (let i = 0; i < 20 && !(await page.locator('[data-testid="project-start"]').count()); i++) {
      const asked = await page.evaluate(() => window.__changeShootContext('open-project'))
      await page.locator('[data-testid="project-start"]').first().waitFor({ state: 'visible', timeout: 500 }).catch(() => {})
      if (i === 19) PL.step(false, `${at} 1 reopen: Start did not open (${asked})`)
    }
    await tile.waitFor({ state: 'visible', timeout: 6000 })
    await tile.click({ timeout: 3000 })
    await page.waitForSelector('[data-testid="project-start"]', { state: 'detached', timeout: 6000 })
    // The page shows the stored revision: the prompt Hermes wrote and its model (Frames).
    const shown = await page.waitForFunction(([s, np]) => { const e = document.querySelector(s + '[data-testid="fsh-prompt-input"]'); return e && e.value === np }, [SH, NEW], { timeout: 6000 }).then(() => true, () => false)
    const target = await vp.current()
    // Settled: the page's saves (if any) have answered; none of them carries the old prompt or the old model, none on the old revision.
    await settledSaves()
    const B = await page.evaluate(() => { const B = window.__p13b; return { rev: B.rev, puts: B.puts.slice(B.putsAtWrite), state: { prompt: B.state.h3Prompt, target: B.state.selectedTargetId } } })
    const banner = await page.evaluate(s => Boolean(document.querySelector(s + '.fsh-banner[role="alert"]')), SH)
    const f = await fields()
    PL.step(shown && target === FR && f.prompt === NEW && !banner && B.state.prompt === NEW && B.state.target === FR && B.puts.every(x => x.prompt !== OLD && x.target !== V2 && x.rev >= revBefore),
      `${at} 1 reopen: the stored revision ${revBefore} (Hermes' prompt + Frames) shows after reopening from Start, no old copy saved over it, no banner ${JSON.stringify({ shown, target, f, banner, B })}`)
    await shot('p13b-video-1-reopen-1600')
  })
  // ---- Item 2: the open page follows Hermes' write: with the event (gateway process) and without it (a tool in its
  // own process, the bench). History lists the change with Undo; Undo puts the page's values back.
  const hist = () => page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fsh-history-row"]')].map(r => ({ who: r.dataset.who, text: r.textContent.trim(), undo: Boolean(r.querySelector('[data-testid="fsh-history-undo"]:not([disabled])')) })), SH)
  const openHistory = async () => { await page.click(SH + '[data-testid="fw-dock-tab-history"]'); await page.waitForSelector(SH + '[data-testid="fsh-history"], ' + SH + '[data-testid="fsh-history-empty"]', { timeout: 4000 }) }
  const backToShot = async () => { await page.click(SH + '[data-testid="fw-dock-tab-shot"]'); await page.waitForSelector(SH + '[data-testid="fsh-prompt-input"]', { timeout: 4000 }) }
  await guarded('2 event', async () => {
    await boot()
    await settledSaves()
    const rev = await page.evaluate(([lp, fr, pid]) => { const B = window.__p13b; B.state = { ...B.state, h3Prompt: lp, selectedTargetId: fr }; B.rev += 1; B.putsAtWrite = B.puts.length; window.__emit('shoot.changed', { v: 1, at: Date.now(), project_id: pid, by: 'hermes' }); return B.rev }, [LIVE, FR, PID])
    const shown = await page.waitForFunction(([s, lp]) => { const e = document.querySelector(s + '[data-testid="fsh-prompt-input"]'); return e && e.value === lp }, [SH, LIVE], { timeout: 4000 }).then(() => true, () => false)
    const target = await vp.current()
    await openHistory()
    await page.waitForFunction(s => [...document.querySelectorAll(s + '[data-testid="fsh-history-row"]')].some(r => r.dataset.who === 'hermes'), SH, { timeout: 4000 }).catch(() => {})
    const h = await hist()
    // w33-design GEM-231: Video's History row is the shared row: a Hermes row carries Hermes' mark (<= 20 px) like Image's.
    const mk = await page.evaluate(s => { const r = [...document.querySelectorAll(s + '[data-testid="fsh-history-row"][data-who="hermes"]')][0]; const m = r && r.querySelector('.fw-hrow-who .fw-hmark'); const b = m && m.getBoundingClientRect(); return { shared: Boolean(r && r.classList.contains('fw-hrow')), mark: b ? [Math.round(b.width), Math.round(b.height)] : null } }, SH)
    PL.step(mk.shared && mk.mark && mk.mark[0] > 0 && mk.mark[0] <= 20 && mk.mark[1] <= 20, `${at} GEM-231: Video's History Hermes row is the shared row with Hermes' mark ${JSON.stringify(mk)}`)
    await shot('p13b-video-2-event-history-1600')
    await backToShot()
    PL.step(shown && target === FR && h.filter(r => r.who === 'hermes').length === 1 && h[0].who === 'hermes' && h[0].undo,
      `${at} 2 event: Hermes' write (shoot.changed by hermes, rev ${rev}) shows prompt + model on the open page; History has one Hermes row with Undo ${JSON.stringify({ shown, target, h })}`)
  })
  await guarded('2 silent', async () => {
    await boot()
    await settledSaves()
    // The bench case: the tool runs in its own process, the file changes, no event reaches the page.
    const rev = await page.evaluate(([lp, fr]) => { const B = window.__p13b; B.state = { ...B.state, h3Prompt: lp, selectedTargetId: fr }; B.rev += 1; B.putsAtWrite = B.puts.length; return B.rev }, [LIVE, FR])
    const shown = await page.waitForFunction(([s, lp]) => { const e = document.querySelector(s + '[data-testid="fsh-prompt-input"]'); return e && e.value === lp }, [SH, LIVE], { timeout: 8000 }).then(() => true, () => false)
    const target = await vp.current()
    await settledSaves()
    const B = await page.evaluate(() => { const B = window.__p13b; return { rev: B.rev, puts: B.puts.slice(B.putsAtWrite) } })
    await openHistory()
    await page.waitForFunction(s => document.querySelectorAll(s + '[data-testid="fsh-history-row"][data-who="elsewhere"]').length === 1, SH, { timeout: 4000 }).catch(() => {})
    const h = await hist()
    await shot('p13b-video-2-silent-history-1600')
    PL.step(shown && target === FR && B.rev === rev && B.puts.every(x => x.prompt !== OLD) && h.length >= 1 && h[0].who === 'elsewhere' && /Prompt/.test(h[0].text) && /Model/.test(h[0].text) && h[0].undo,
      `${at} 2 silent: a write without shoot.changed (rev ${rev}) shows prompt + model on the open page within 8 s, the old copy is not saved over it, History has the row with Undo ${JSON.stringify({ shown, target, B, h })}`)
    // Undo puts the page's values back (prompt and model) and saves them as the artist's change on the new revision.
    await page.click(SH + '[data-testid="fsh-history-row"][data-who="elsewhere"] [data-testid="fsh-history-undo"]')
    await backToShot()
    const back = await page.waitForFunction(([s, op]) => { const e = document.querySelector(s + '[data-testid="fsh-prompt-input"]'); return e && e.value === op }, [SH, OLD], { timeout: 4000 }).then(() => true, () => false)
    await page.waitForFunction(op => window.__p13b.state.h3Prompt === op, OLD, { timeout: 6000 }).catch(() => {})
    const after = await page.evaluate(() => { const B = window.__p13b; return { rev: B.rev, prompt: B.state.h3Prompt, target: B.state.selectedTargetId } })
    PL.step(back && (await vp.current()) === V2 && after.prompt === OLD && after.target === V2 && after.rev > rev,
      `${at} 2 undo: Undo of the stored change puts the page's prompt and model back and saves them on the next revision ${JSON.stringify(after)}`)
  })
  // ---- Item 3: the take strip shows every take whole with its picture; the Model selector names the stored model while
  // the catalog is checking. Real-data shape: three finished takes with files whose ledger poster cannot be read (the
  // bench's Harbour copy: /media/feed/poster answers media_not_found), the newest selected, the catalog still checking.
  const TAKES = [1, 2, 3].map(n => ({ id: 'studio:' + String(n).repeat(32), mode: 'text_to_video', name: `Harbour-take-${n}.mp4`, prompt: OLD, providerId: 'comfyui-local', targetId: V2, providerLabel: 'Local', targetLabel: 'MiniMax H3 · Text', rowContract: 4, expectedProjectId: PID, originContextKey: 'project:' + PID, status: 'ready', outcome: 'ready', rawStatus: 'ready', startedAt: 1793264703666 + n * 1000, queuedAt: 1793264703.4 + n, runningAt: 1793264710 + n, completedAt: 1793264805 + n, savedPath: `D:/harbour/takes/Harbour-take-${n}.mp4`, args: { fps: 24, duration_seconds: 5 } }))
  const stripRead = () => page.evaluate(s => {
    const box = document.querySelector(s + '[data-testid="fsh-takes"]'); if (!box) return null
    const b = box.getBoundingClientRect()
    const cards = [...box.querySelectorAll('[data-testid="fsh-take"]')].map(c => { const r = c.getBoundingClientRect(); const img = c.querySelector('img')
      return { id: c.dataset.jobId, current: c.classList.contains('is-current'), whole: r.left >= b.left - 0.5 && r.right <= b.right + 0.5 && r.width > 0, l: Math.round(r.left), r: Math.round(r.right), img: Boolean(img && img.complete && img.naturalWidth > 0) } })
    const sel = document.querySelector(s + '[data-testid="fsh-target"]')
    return { box: [Math.round(b.left), Math.round(b.right)], cards, model: sel ? (sel.options[sel.selectedIndex] || {}).text || '' : null, health: (document.querySelector(s + '[data-testid="fsh-health"]') || {}).textContent || '' }
  }, SH)
  // Before the project opens: the ledger poster is refused (the bench's copy), the clips answer frame 0 through
  // /media/frame, and the catalog request stays open (Checking). The first No-project mount already read the catalog.
  const HOLD = ([png]) => {
    const base = window.fakeRest
    window.__p13bHold = { catalog: true, frames: [] }
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}
      if (url === '/media/feed/poster') return { error: { code: 'media_not_found', message: 'That clip is not in this project.' } }
      if (url === '/media/frame' && /Harbour-take-\d\.mp4$/.test(body.path || '')) { window.__p13bHold.frames.push(body.path); return { path: body.path, frame: body.frame, fps: body.fps, width: 320, media_time: 0, data_url: png } }
      if (url === '/generation/catalog' && window.__p13bHold.catalog) return new Promise(resolve => { window.__p13bHold.release = () => resolve(base(url, opts)) })
      return base(url, opts)
    }
  }
  const PNG16 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAJCAIAAAC0SDtlAAAAGElEQVR4nGNkYPjPQApgIkn1qIZRDcNKAwBJ+gESLcbFYAAAAABJRU5ErkJggg=='
  for (const width of [1600, 840]) {
    await guarded(`3 strip ${width}`, async () => {
      await boot({ state: { ...START_STATE, jobs: TAKES }, prep: HOLD, prepArgs: [PNG16], width })
      await page.waitForFunction(s => document.querySelectorAll(s + '[data-testid="fsh-take"]').length === 3, SH, { timeout: 8000 })
      // Settled: every card's picture request has answered (an img that loaded, or none after the refused poster).
      await page.waitForFunction(s => [...document.querySelectorAll(s + '[data-testid="fsh-take"] img')].every(i => i.complete), SH, { timeout: 8000 })
      await page.evaluate(() => Promise.all(document.getAnimations().filter(a => a.effect && a.effect.getComputedTiming().iterations !== Infinity).map(a => a.finished)))
      const r = await stripRead()
      await shot(`p13b-video-3-strip-${width}`)
      const cur = r && r.cards.find(c => c.current)
      PL.step(Boolean(r && r.cards.length === 3 && cur && cur.whole && r.cards.every(c => c.img)),
        `${at} 3 strip ${width}: the selected take is whole inside the strip and every finished take shows its picture (ledger poster refused -> frame 0 of its file) ${JSON.stringify(r)}`)
      PL.step(Boolean(r && r.model && r.model.trim() && r.model !== V2),
        `${at} 3 model ${width}: while the catalog is checking the Model selector names the stored model ${JSON.stringify({ model: r && r.model, health: r && r.health })}`)
      await page.evaluate(() => { window.__p13bHold.catalog = false; if (window.__p13bHold.release) window.__p13bHold.release() })
      PL.frame = null
    })
  }
}
