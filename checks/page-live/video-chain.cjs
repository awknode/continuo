'use strict'
// Film Suite page-live section W20Vid (lane w20-vid, run alone with --only W20Vid): the F3 chain on a fresh project.
// Item 1 (VID-001 hand chain, VID-079): a Media picture dragged onto the untouched MiniMax H3 Frames track lands in
//   keyframe 1 (First · 0), wherever on the track or the empty First card it is dropped; it never makes a new Guide
//   keyframe and leaves First empty. Reference: Resolve/Premiere fill the slot under the pointer; the editor's own rule
//   "an empty keyframe on the drop frame takes the picture".
// Item 3 (VID-025, Hermes half): Hermes hands a picture to Video the way its tools can: continuo_use_in_shoot (a staged
//   path) then continuo_project_state_write (image = that path) from its own process (no event reaches the page).
//   3a: Hermes writes the picture and MiniMax H3 Frames in one write: keyframe 1 shows it. 3b: Hermes writes the picture
//   on a References model; the artist then switches to MiniMax H3 Frames: keyframe 1 shows it.
// Item 4 (VID-071, shown part): a take's length is the measured one: the take's delivered frame count (mctx
//   delivered_frames, written from the decoded file) over its frame rate, in Take › Length (and the running/stage line), never only
//   the requested 5 s (Live 120: Take 4 head '5 s', the player ended at 00:00:04:09 = 105 frames). Reference: Resolve
//   Clip Attributes / Media Pool 'Duration' is the media's own length.
// Item 5 (VID-083, F6): a kept + Frame picture handed to Video later (Media › Use in Video, not straight from Image)
//   keeps its shot: the Video prompt is the shot's frame prompt (Script's framePrompt words) and the shot context line
//   names Script · Scene 1 · Shot 1.1. The job's shot comes from its recipe (image-producer status shot_id), the
//   words from the script read. A prompt the artist already typed is never overwritten.
// Item 6 (VID-037, bench finding): a take the engine failed (receipt reason_code execution_failed,
//   result null, no error text: the real /poll answer of studio:a3d57b79) names that reason, never "The model could not be
//   reached." (a guess from the details JSON); Copy error copies the reason alone; Retry sends a new take.
// No fixed waits: every step waits for the state it reads.
module.exports = PL => async () => {
  const at = 'W20Vid'
  const page = PL.page
  const SH = '[data-slot="shoot"] '
  const W = SH + '[data-testid="fsh-work"] '
  const FR = 'minimax-h3-frames-v1'
  const PIC = 'D:/harbour/pictures/harbour-quay.png'
  const vp = require('./video-pick.cjs')(() => PL.page, SH)
  const shot = async name => { await PL.vocabRecord(name); if (PL.SHOTS) { PL.fs.mkdirSync(PL.SHOTS, { recursive: true }); await page.screenshot({ path: PL.path.join(PL.SHOTS, name + '.png') }) } }
  const guarded = async (name, fn) => { try { await fn() } catch (error) { PL.step(false, `${at} ${name}: the item stopped: ${String(error && error.message || error).split(String.fromCharCode(10))[0]}`) } }
  const errors0 = PL.errors.length
  const markers = () => page.evaluate(w => [...document.querySelectorAll(w + '[data-testid="fsh-kf-marker"]')].map(e => [Number(e.dataset.frame), e.dataset.source || '', (e.querySelector('[data-testid="fsh-kf-cap"]') || {}).textContent || '']), W)

  const boot = async () => {
    PL.frame = null
    await page.setViewportSize({ width: 1600, height: 1000 })
    await page.evaluate(() => {
      if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false }
      if (window.__fake) { window.__fake.shootJobs = {}; window.__fake.shootSubmits = [] }
    })
    PL.shootLive = true
    await PL.install('full')
    await PL.decideNoProject()
    await page.waitForSelector(SH + '[data-testid="fsh"]', { timeout: 8000 })
    await page.evaluate(() => {
      const c = document.createElement('canvas'); c.width = 160; c.height = 90; const g = c.getContext('2d'); g.fillStyle = '#3a7fc0'; g.fillRect(0, 0, 160, 90)
      const url = c.toDataURL('image/png')
      window.hermesDesktop.readFileDataUrl = async () => url
    })
    await vp.choose(SH + '[data-testid="fsh-provider"]', 'comfyui-local')
    await vp.choose(SH + '[data-testid="fsh-target"]', FR)
    await page.waitForFunction(w => { const m = document.querySelectorAll(w + '[data-testid="fsh-kf-marker"]'); return m.length === 1 && !m[0].dataset.source && Number(m[0].dataset.frame) === 0 }, W, { timeout: 8000 })
  }
  // A Media column picture drag (application/x-fs-picture, the Media column's own payload) dropped at frame `frame`'s x
  // on the track, or on the element `onto`.
  const dropPicture = async ({ frame = null, onto = '' }) => {
    await page.evaluate(([w, pic, f, sel]) => {
      const lane = document.querySelector(w + '[data-testid="fsh-kf-lane"]').getBoundingClientRect()
      const max = Number(document.querySelector(w + 'input[aria-label$="position in frames"]').getAttribute('max'))
      const target = document.querySelector(w + (sel || '[data-testid="fsh-kf-track"]'))
      const box = target.getBoundingClientRect()
      const x = f === null ? box.left + box.width / 2 : lane.left + (f / max) * lane.width
      const dt = new DataTransfer(); dt.setData('application/x-fs-picture', JSON.stringify({ path: pic, label: 'harbour-quay.png' }))
      for (const type of ['dragenter', 'dragover', 'drop']) target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: box.top + box.height - 6 }))
    }, [W, PIC, frame, onto])
    await page.waitForFunction(w => [...document.querySelectorAll(w + '[data-testid="fsh-kf-marker"]')].some(e => e.dataset.source), W, { timeout: 5000 })
  }

  await guarded('item 1', async () => {
    // 1a: the drop lands at 3 s on the free track (the P3 f3 finding: 'Guide · 73').
    await boot()
    await dropPicture({ frame: 73 })
    const a = await markers()
    PL.step(JSON.stringify(a) === JSON.stringify([[0, PIC, 'First · 0']]), `${at} 1a VID-079: a Media picture dropped on the untouched H3 Frames track at frame 73 lands in keyframe 1 'First · 0' (no new Guide keyframe, First not empty) ${JSON.stringify(a)}`)
    await shot('w20vid-1a-drop-first')
    // 1b: the drop lands on the empty First card itself but right of its frame (x of frame 9, inside the card).
    await boot()
    await dropPicture({ frame: 9 })
    const b = await markers()
    PL.step(JSON.stringify(b) === JSON.stringify([[0, PIC, 'First · 0']]), `${at} 1b VID-079: a drop on the empty First card at x of frame 9 fills keyframe 1 ${JSON.stringify(b)}`)
    // 1c: with keyframe 1 filled, a second picture dropped at frame 73 is a Guide there (the track's normal rule stays).
    await page.evaluate(([w, pic]) => {
      const lane = document.querySelector(w + '[data-testid="fsh-kf-lane"]').getBoundingClientRect()
      const max = Number(document.querySelector(w + 'input[aria-label$="position in frames"]').getAttribute('max'))
      const target = document.querySelector(w + '[data-testid="fsh-kf-track"]'); const box = target.getBoundingClientRect()
      const dt = new DataTransfer(); dt.setData('application/x-fs-picture', JSON.stringify({ path: pic.replace('quay', 'boat'), label: 'harbour-boat.png' }))
      for (const type of ['dragenter', 'dragover', 'drop']) target.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt, clientX: lane.left + (73 / max) * lane.width, clientY: box.top + box.height - 6 }))
    }, [W, PIC])
    await page.waitForFunction(w => document.querySelectorAll(w + '[data-testid="fsh-kf-marker"]').length === 2, W, { timeout: 5000 })
    const c = await markers()
    PL.step(c.length === 2 && c[0][0] === 0 && c[0][1] === PIC && c[1][0] === 73 && /boat/.test(c[1][1]) && /^Guide · 73$/.test(c[1][2]), `${at} 1c: with First filled, a second picture at frame 73 is a Guide there ${JSON.stringify(c)}`)
  })

  // ---- Item 3: a picture Hermes hands to Video survives the switch to MiniMax H3 (keyframe 1) ----
  const PID = 'prj_' + 'w20'.repeat(10) + 'vv'
  const RF = 'minimax-h3-references-v1', V2 = 'minimax-h3-t2v-sampling-v2'
  const STAGED = 'D:/harbour/.film-suite/staged/opening-quay.png'
  const PROJECT = { project_id: PID, name: 'Harbour', revision: 1, approved_roots: ['D:/harbour'] }
  const START = { approvedRoots: ['D:/harbour'], selectedProviderId: 'comfyui-local', selectedTargetId: V2, h3Prompt: '[Shot 1] The quay at dawn.', h3Duration: 5, h3Seed: '1', h3Aspect: '16:9 (Widescreen)', h3Megapixels: '0.5' }
  const STORE = (p, state) => {
    const base = window.fakeRest
    const B = window.__w20 = { rev: 1, state: JSON.parse(JSON.stringify(state)), puts: [] }
    window.fakeRest = async (url, opts = {}) => {
      if (url === '/projects/state' && opts.method === 'PUT') {
        const b = JSON.parse(JSON.stringify(opts.body)); B.puts.push({ rev: b.expected_revision, keyframes: b.state && b.state.keyframes })
        if (b.expected_revision !== B.rev) return { error: { code: 'project_conflict', message: 'Project changed since this revision' } }
        B.rev += 1; B.state = b.state; return { project_id: p.project_id, revision: B.rev, updated_at: '2026-11-05T10:00:00Z', state: b.state }
      }
      if (url === '/projects/state' && (!opts.method || opts.method === 'POST')) return { project_id: p.project_id, revision: B.rev, updated_at: '2026-11-05T10:00:00Z', state: JSON.parse(JSON.stringify(B.state)) }
      if (url === '/projects/open-recent') return { project: { ...p }, shoot: { revision: B.rev, state: JSON.parse(JSON.stringify(B.state)) } }
      return base(url, opts)
    }
  }
  const settled = () => page.waitForFunction(() => { const c = document.querySelector('[data-testid="film-suite-project"]'); return Boolean(c && !c.disabled && c.getAttribute('aria-disabled') !== 'true') /* Design change w36-disabled 1 (not a weakened check): the locked switcher is aria-disabled, not disabled */ }, null, { timeout: 6000 })
  const bootProject = async (start = START) => {
    PL.frame = null
    await page.setViewportSize({ width: 1600, height: 1000 })
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false; window.__storage['filmSuite.shoot.dockTab'] = 'shot'; if (window.__fake) { window.__fake.shootJobs = {}; window.__fake.shootSubmits = [] } })
    PL.shootLive = true
    await PL.install('full', {})
    await page.evaluate(([f, a]) => (0, eval)(`(${f})`)(...a), [STORE.toString(), [PROJECT, start]])
    await require('../lib/shoot-project.cjs')(page, SH, { project: PROJECT, shoot: { revision: 1, state: start }, directory: 'D:/harbour' })
    await page.waitForFunction(([s, v]) => { const e = document.querySelector(s + '[data-testid="fsh-target"]'); return e && e.value === v }, [SH, start.selectedTargetId], { timeout: 8000 })
    await settled()
  }
  // Hermes' continuo_project_state_write from its own process: the stored revision moves, no event reaches the page.
  const hermesWrite = patch => page.evaluate(pt => { const B = window.__w20; B.state = { ...B.state, ...pt }; B.rev += 1; return B.rev }, patch)
  const kf1 = () => page.evaluate(w => { const m = document.querySelector(w + '[data-testid="fsh-kf-marker"][data-frame="0"]'); return m ? { source: m.dataset.source || '', cap: (m.querySelector('[data-testid="fsh-kf-cap"]') || {}).textContent || '' } : null }, W)
  await guarded('item 3a', async () => {
    await bootProject()
    const rev = await hermesWrite({ image: STAGED, selectedTargetId: FR })
    await page.waitForFunction(([s, v]) => { const e = document.querySelector(s + '[data-testid="fsh-target"]'); return e && e.value === v }, [SH, FR], { timeout: 8000 })
    const shown = await page.waitForFunction(([w, p]) => { const m = document.querySelector(w + '[data-testid="fsh-kf-marker"][data-frame="0"]'); return Boolean(m && m.dataset.source === p) }, [W, STAGED], { timeout: 8000 }).then(() => true, () => false)
    const k = await kf1()
    await shot('w20vid-3a-hermes-image-frames')
    PL.step(shown && k && k.source === STAGED && k.cap === 'First · 0', `${at} 3a VID-025: Hermes writes the staged picture and MiniMax H3 Frames in one write (rev ${rev}, no event): keyframe 1 'First · 0' shows the picture ${JSON.stringify(k)}`)
  })
  await guarded('item 3b', async () => {
    // The shot stands on MiniMax H3 References (stored); Hermes hands the picture over; the artist switches to Frames.
    await bootProject({ ...START, selectedTargetId: RF })
    await page.evaluate(() => { window.__w20took = []; window.addEventListener('film-suite:shoot-stored-change', e => window.__w20took.push(e.detail)) })
    await hermesWrite({ image: STAGED })
    // The page's signal that it took a stored revision written elsewhere (use-shoot-persistence STORED_CHANGE_EVENT).
    await page.waitForFunction(() => window.__w20took.some(d => (d.keys || []).includes('image')), null, { timeout: 10000 })
    await vp.choose(SH + '[data-testid="fsh-target"]', FR)
    const shown = await page.waitForFunction(([w, p]) => { const m = document.querySelector(w + '[data-testid="fsh-kf-marker"][data-frame="0"]'); return Boolean(m && m.dataset.source === p) }, [W, STAGED], { timeout: 8000 }).then(() => true, () => false)
    const k = await kf1()
    PL.step(shown && k && k.source === STAGED, `${at} 3b VID-025: Hermes writes the staged picture on MiniMax H3 References, the artist switches to MiniMax H3 Frames: keyframe 1 shows it ${JSON.stringify(k)}`)
  })

  // ---- Item 4: the measured length of a take (VID-071) ----
  await guarded('item 4', async () => {
    await boot()
    await page.evaluate(() => {
      const base = window.fakeRest; const mine = {}
      window.fakeRest = async (url, opts = {}) => {
        const body = opts.body || {}
        if (url === '/submit' && body.provider_id === 'comfyui-local') { const r = await base(url, opts); if (r && r.details && window.__fake.shootJobs[r.details.id]) { window.__fake.shootJobs[r.details.id].fail = false; mine[r.details.id] = true } return r }
        const r = await base(url, opts)
        if (url === '/poll' && r && r.details && r.details.status === 'ready' && mine[body.id]) {
          const mctx = { self_id: 'b'.repeat(64), parent_id: '', parents: [], relation: 'root', pins: [], width: 960, height: 544, delivered_frames: 105, pinned_head_frames: 0, pinned_tail_frames: 0, seams: {} }
          return { ...r, details: { ...r.details, mctx_state: 'paired', mctx } }
        }
        return r
      }
    })
    await page.fill(SH + '[data-testid="fsh-prompt-input"]', '[Shot 1] The gull lifts off the harbour wall.')
    await page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, SH, { timeout: 5000 }) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
    const n = await page.evaluate(() => window.__fake.shootSubmits.length)
    await page.click(SH + '[data-testid="fsh-generate"]')
    await page.waitForFunction(n => window.__fake.shootSubmits.length > n && Object.values(window.__fake.shootJobs).every(j => j.state !== 'running'), n, { timeout: 25000 })
    const asked = await page.evaluate(() => { const a = window.__fake.shootSubmits; return a[a.length - 1].args.duration_seconds })
    await page.waitForSelector(SH + '[data-testid="fsh-take"][data-state="done"]', { timeout: 8000 })
    await page.click(SH + '[data-testid="fsh-take"]', { timeout: 3000 })
    await page.click(SH + '[data-testid="fw-dock-tab-take"]', { timeout: 3000 }).catch(() => {})
    await page.waitForSelector(SH + '[data-testid="fsh-take-meta"]', { timeout: 5000 })
    const got = await page.evaluate(s => {
      const meta = {}; const dl = document.querySelector(s + '[data-testid="fsh-take-meta"]')
      if (dl) for (const dt of dl.querySelectorAll('dt')) meta[dt.textContent] = dt.nextElementSibling ? dt.nextElementSibling.textContent : ''
      return { length: meta.Length || '', head: /* Design change w39-face 3 (not a weakened check): the recorded line is the take name's tooltip */ (document.querySelector(s + '[data-testid="fsh-showing"]') || {}).title || '' }
    }, SH)
    await shot('w20vid-4-measured-length')
    // 105 frames at 24 fps = 4.375 s (Live 120: the player ended at 00:00:04:09 while the head said 5 s).
    PL.step(asked === 5 && got.length === '4.38 s · 105 f',
      `${at} 4 VID-071: a take of 105 delivered frames (asked 5 s) shows its measured length in Take › Length '4.38 s · 105 f', never the asked '5 s' ${JSON.stringify({ asked, ...got })}`)
    // 4b (Live 120: 'Take 4 head 5 s', the player ended at 00:00:04:09): the viewer bar's line says the measured length.
    PL.step(/(^| · )4\.38 s( · |$)/.test(got.head) && !/(^| · )5 s( · |$)/.test(got.head), `${at} 4b VID-071: the viewer bar line names the measured 4.38 s, not the asked 5 s ${JSON.stringify(got.head)}`)
  })

  // ---- Item 5: a + Frame picture handed to Video keeps its shot (VID-083) ----
  const SHOT = 'sh-0a1b2c3d', SCENE = 's-11aa22bb', JOB = 'imgjob_' + 'b'.repeat(32)
  const FRAME_FAKE5 = ([shot, scene, job]) => {
    const base = window.fakeRest
    window.__w20s = { status: 0, read: 0 }
    window.fakeRest = async (url, opts = {}) => {
      const b = opts.body || {}
      if (url === '/projects/image-producer/status' && b.image_producer_job_id === job) { window.__w20s.status += 1; return { schema: 'studio.image-producer-operation/1', kind: 'image_producer_status_result', image_producer_job_id: job, state: 'published', picture: 'available', shot_id: shot } }
      if (url === '/projects/script/read') { window.__w20s.read += 1; return { exists: true, revision: 4, state: { order: [scene], scenes: { [scene]: { text: 'EXT. HARBOUR - DAWN\n\nWide on the quay.' } } }, derived: { numbers: { [scene]: '1' }, shots: [{ id: shot, scene, n: 1, number: '1.1', text: 'WIDE ON THE QUAY' }] } } }
      return base(url, opts)
    }
  }
  const handOver5 = async () => {
    const MD = '[data-testid="film-suite-media"] '
    await page.click('[data-testid="film-suite-media-tab"]', { timeout: 4000 })
    await page.click(MD + `[data-testid="media-tile"][data-id="${JOB}"]`, { timeout: 5000 })
    await page.waitForFunction(s => { const b = document.querySelector(s + '[data-testid="media-opening-frame"]'); return b && !b.disabled }, MD, { timeout: 5000 })
    await page.click(MD + '[data-testid="media-opening-frame"]', { timeout: 4000 })
    await page.waitForFunction(() => document.querySelector('[data-testid="film-suite-page"]').dataset.module === 'shoot', null, { timeout: 5000 })
  }
  const shot5 = () => page.evaluate(s => ({ prompt: (document.querySelector(s + '[data-testid="fsh-prompt-input"]') || {}).value, ctx: (document.querySelector(s + '[data-testid="fsh-shot-context"]') || { dataset: {} }).dataset.shot || '', ctxText: (document.querySelector(s + '[data-testid="fsh-shot-context"]') || {}).title || '' }), SH)
  await guarded('item 5', async () => {
    await bootProject()
    await page.fill(SH + '[data-testid="fsh-prompt-input"]', '')
    await settled()
    await page.evaluate(([f, a]) => (0, eval)(`(${f})`)(a), [FRAME_FAKE5.toString(), [SHOT, SCENE, JOB]])
    await handOver5()
    const ok = await page.waitForFunction(([s, sh]) => { const c = document.querySelector(s + '[data-testid="fsh-shot-context"]'); const p = document.querySelector(s + '[data-testid="fsh-prompt-input"]'); return Boolean(c && c.dataset.shot === sh && p && p.value) }, [SH, SHOT], { timeout: 8000 }).then(() => true, () => false)
    const a = await shot5()
    await shot('w20vid-5-frame-shot')
    PL.step(ok && a.prompt === 'Wide on the quay. Harbour, dawn.' && a.ctx === SHOT && /Scene 1 · Shot 1\.1/.test(a.ctxText),
      `${at} 5a VID-083: a kept + Frame picture handed to Video from Media keeps its shot: prompt = the shot's frame prompt, context line Script · Scene 1 · Shot 1.1 ${JSON.stringify(a)}`)
    // 5b: the artist's own prompt stays; the shot line still comes.
    await bootProject({ ...START, h3Prompt: '[Shot 1] My own words.' })
    await page.evaluate(([f, a]) => (0, eval)(`(${f})`)(a), [FRAME_FAKE5.toString(), [SHOT, SCENE, JOB]])
    await handOver5()
    await page.waitForFunction(([s, sh]) => { const c = document.querySelector(s + '[data-testid="fsh-shot-context"]'); return Boolean(c && c.dataset.shot === sh) }, [SH, SHOT], { timeout: 8000 })
    const b = await shot5()
    PL.step(b.prompt === '[Shot 1] My own words.' && b.ctx === SHOT, `${at} 5b VID-083: an artist's prompt is kept; the shot line still shows ${JSON.stringify(b)}`)
  })

  // ---- Item 6: a failed take names its real reason (VID-037) ----
  await guarded('item 6', async () => {
    await boot()
    await page.evaluate(() => {
      const base = window.fakeRest; const mine = {}
      window.__w20copied = []
      try { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async s => { window.__w20copied.push(String(s)) } } }) } catch {}
      window.fakeRest = async (url, opts = {}) => {
        const body = opts.body || {}
        if (url === '/submit' && body.provider_id === 'comfyui-local') { const r = await base(url, opts); if (r && r.details && window.__fake.shootJobs[r.details.id]) mine[r.details.id] = (mine[r.details.id] || 0) + 1; return r }
        if (url === '/poll' && mine[body.id]) {
          mine[body.id] += 1
          if (mine[body.id] < 3) return { result: null, details: { id: body.id, status: 'running', provider_id: 'comfyui-local', target_id: 'minimax-h3-frames-v1', running_at: Date.now() / 1000 }, reason_code: null, retry_after: null }
          if (window.__fake.shootJobs[body.id]) window.__fake.shootJobs[body.id].state = 'failed'
          // The real bench answer (scratch poll-failed.json), shortened: no error text, the reason as a code.
          return { result: null, details: { id: body.id, provider_job_id: '06db6192-4d0e-4113-a005-84719c372444', provider_id: 'comfyui-local', target_id: 'minimax-h3-frames-v1', status: 'failed', saved_path: null, saved_bytes: null, row_contract: 4,
            runtime: { comfyui_version: '0.41.0', required_frontend_version: '1.55.17' }, runtime_tested: true }, reason_code: 'execution_failed', retry_after: null }
        }
        return base(url, opts)
      }
    })
    await page.fill(SH + '[data-testid="fsh-prompt-input"]', '[Shot 1] The boat drifts past the harbour wall.')
    await page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, SH, { timeout: 5000 }) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
    const n = await page.evaluate(() => window.__fake.shootSubmits.length)
    await page.click(SH + '[data-testid="fsh-generate"]')
    await page.waitForSelector(SH + '[data-testid="fsh-take"][data-state="failed"]', { timeout: 25000 })
    await page.click(SH + '[data-testid="fsh-take"][data-state="failed"]')
    await page.waitForSelector(SH + '[data-testid="fsh-fail-plain"]', { timeout: 5000 })
    const f = await page.evaluate(s => ({ head: (document.querySelector(s + '.fim-fail') || {}).textContent || '', plain: (document.querySelector(s + '[data-testid="fsh-fail-plain"]') || {}).textContent || '' }), SH)
    await page.click(SH + '[data-testid="fsh-copy-error"]')
    await page.waitForFunction(() => window.__w20copied.length > 0, null, { timeout: 4000 })
    const copied = await page.evaluate(() => window.__w20copied[window.__w20copied.length - 1])
    await shot('w20vid-6-failed-reason')
    PL.step(f.plain === 'The engine stopped with an error.' && !/could not be reached/.test(f.plain + f.head) && copied === 'The engine stopped with an error.',
      `${at} 6a VID-037: a take the engine failed (execution_failed, no error text) names that reason and Copy error copies it alone ${JSON.stringify({ ...f, copied })}`)
    const retry = page.locator(SH + '[data-testid="fsh-retry"]')
    await retry.click({ timeout: 4000 })
    await page.waitForFunction(k => window.__fake.shootSubmits.length > k + 1, n, { timeout: 8000 })
    const subs = await page.evaluate(() => window.__fake.shootSubmits.slice(-2).map(s => [s.client_request_id || '', s.args && s.args.prompt]))
    PL.step(subs.length === 2 && subs[0][0] !== subs[1][0] && subs[0][1] === subs[1][1], `${at} 6b VID-037: Retry sends the same take again as a new request ${JSON.stringify(subs)}`)
  })

  // ---- Item 7 (VID-030): a take plays large in the app's own player: the video fills the stage width (one px frame),
  // 16:9 box for a 16:9 take (no bands), no browser controls, the app bar under it, at 1600, the 1456 split and 496.
  await guarded('item 7', async () => {
    await boot()
    await page.fill(SH + '[data-testid="fsh-prompt-input"]', '[Shot 1] The gull lifts off the harbour wall.')
    await page.waitForFunction(s => { const g = document.querySelector(s + '[data-testid="fsh-generate"]'); return g && !(g.disabled || g.getAttribute('aria-disabled') === 'true') }, SH, { timeout: 5000 }) /* Design change w36-disabled 1 (not a weakened check): an off Generate is aria-disabled, not disabled */
    await page.click(SH + '[data-testid="fsh-generate"]')
    await page.waitForSelector(SH + '[data-testid="fsh-take"][data-state="done"]', { timeout: 25000 })
    await page.click(SH + '[data-testid="fsh-take"]')
    await page.waitForFunction(s => { const v = document.querySelector(s + '[data-testid="fsh-video"]'); return Boolean(v && v.videoWidth > 0) }, SH, { timeout: 8000 })
    const rows = []
    for (const [w, h] of [[1600, 1000], [1456, 900], [496, 790]]) {
      await page.setViewportSize({ width: w, height: h })
      await page.waitForFunction(([s, w]) => { const st = document.querySelector(s + '.fsh-stage-in'); const v = document.querySelector(s + '[data-testid="fsh-video"]'); return st && v && Math.abs(v.getBoundingClientRect().width - (st.getBoundingClientRect().width - 2)) <= 1 && window.innerWidth === w }, [SH, w], { timeout: 5000 }).catch(() => {})
      rows.push(await page.evaluate(([s, w]) => { const v = document.querySelector(s + '[data-testid="fsh-video"]'), st = document.querySelector(s + '.fsh-stage-in'), bar = document.querySelector(s + '[data-testid="fsh-bar"]')
        const V = v.getBoundingClientRect(), S = st.getBoundingClientRect(), B = bar ? bar.getBoundingClientRect() : null
        return { w, vw: Math.round(V.width), sw: Math.round(S.width), ratio: Math.round((V.width / V.height) * 1000) / 1000, src: Math.round((v.videoWidth / v.videoHeight) * 1000) / 1000, dh: Math.round(Math.abs(V.height - V.width * v.videoHeight / v.videoWidth) * 100) / 100, controls: v.controls, bar: Boolean(B && B.top >= V.bottom - 1 && B.width >= V.width - 2) } }, [SH, w]))
    }
    await page.setViewportSize({ width: 1600, height: 1000 })
    await shot('w20vid-7-player')
    PL.step(rows.every(r => /* Changed by owner (gate 173): no bands = the drawn height matches width / source aspect within 1 px; a ratio
    // test at 0.01 fails on pixel rounding alone at 496 px (222 x 124 reads 1.790 against 1.778). */ r.vw >= r.sw - 2 && r.dh <= 1 && r.controls === false && r.bar),
      `${at} 7 VID-030: the take fills the stage width in the app's player (no browser controls, its bar under it, no bands) at 1600 / 1456 / 496 ${JSON.stringify(rows)}`)
  })

  PL.step(PL.errors.length === errors0, `${at}: no page errors` + (PL.errors.length > errors0 ? ': ' + PL.errors.slice(errors0, errors0 + 2).join(' | ') : ''))
}
