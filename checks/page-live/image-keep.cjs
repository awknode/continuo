'use strict'
// Film Suite page-live section IMAGEKEEP (lane img-persist, --only ImageKeep): a picture's edits (develop
// values + History) are kept with the project by the backend (POST /image/edits/read|write, faked here
// exactly like routes/image/edits_1.py: per scope, per sha256, its own revision, 409 on conflict), not in
// the plugin's localStorage, where the release before kept 64 pictures of develop values and 16 Histories
// and dropped the oldest. A reload is a fresh page with EMPTY plugin storage over the same backend fake.
// Synthetic pictures only: 66 flat 96 x 64 PNGs with a number, served as Recent items.
module.exports = PL => async () => {
  const IM = '[data-slot="image"] '
  const q = s => IM + s
  const P = PL.page
  const N = 66
  const P1 = { project_id: 'prj_' + '1'.repeat(32), name: 'Keep one', revision: 1, shoot: { revision: 1, state: {} } }
  const P2 = { project_id: 'prj_' + '2'.repeat(32), name: 'Keep two', revision: 1, shoot: { revision: 1, state: {} } }
  const S1 = 'film_owner:' + P1.project_id, S2 = 'film_owner:' + P2.project_id
  const ids = Array.from({ length: N }, (_, i) => 'imgjob_' + (0xabc000 + i).toString(16).padStart(32, '0'))
  // Served before the bundle loads (install opts.before): the 66 Recent pictures and their bytes.
  const seedPictures = () => {
    const S = window.__fake, ids = Array.from({ length: 66 }, (_, i) => 'imgjob_' + (0xabc000 + i).toString(16).padStart(32, '0'))
    const now = Date.now() / 1000
    S.feedExtra = ids.map((id, i) => ({ kind: 'image', module: 'image', item_id: id, label: 'Keep ' + (i + 1), prompt: 'keep picture ' + (i + 1), render_spec: null, width: 96, height: 64, target_id: 'krea2-turbo-t2i-create', finished_at: now - 1000 - i, kept: false, kept_name: null, kept_at: null }))
    const cache = {}
    const pic = i => cache[i] || (cache[i] = (() => { const c = document.createElement('canvas'); c.width = 96; c.height = 64; const g = c.getContext('2d'); g.fillStyle = `hsl(${(i * 37) % 360},45%,${35 + (i % 4) * 8}%)`; g.fillRect(0, 0, 96, 64); g.fillStyle = '#fff'; g.font = '20px sans-serif'; g.fillText(String(i + 1), 30, 40); return c.toDataURL('image/png').split(',')[1] })())
    const prev = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const b = opts.body || {}, i = ids.indexOf(b.image_producer_job_id)
      if (url === '/projects/image-producer/picture' && i >= 0) return { mime_type: 'image/png', width: 96, height: 64, data_base64: pic(i) }
      return prev(url, opts)
    }
  }
  const agent1 = (action, payload = {}) => P.evaluate(async ([action, payload]) => {
    const B = window.__fake.bridge
    for (let i = 0; i < 160 && !B.state; i += 1) await new Promise(r => setTimeout(r, 25))
    const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
    const t = Date.now() / 1000
    B.pending.push({ schema: 'studio.image-ui-action/1', action_id: id, window_id: B.window, action, payload, expected_revision: B.revision, context_key: B.state.context_key, created_at: t, expires_at: t + 30 })
    for (let i = 0; i < 200; i += 1) { if (B.acks[id]) return B.acks[id]; await new Promise(r => setTimeout(r, 25)) }
    return null
  }, [action, payload])
  const agent = async (action, payload = {}) => { for (let i = 0; ; i++) { const a = await agent1(action, payload); if (!a || a.reason_code !== 'image_state_conflict' || i === 6) return a; await P.waitForTimeout(250) } }
  const shaNow = () => P.evaluate(s => { const o = document.querySelector(s + '[data-testid="fw-layer-original"]'); return o ? o.dataset.sha || '' : '' }, IM)
  const layers = () => P.click(q('[data-testid="fw-dock-tab-layers"]')).catch(() => {})
  // Open picture i (agent open_result, as a Recent click) and wait until Edit shows its Original.
  const open = async (i, notSha) => {
    const a = await agent('open_result', { job_id: ids[i] })
    await P.waitForFunction(([s, notSha]) => { const o = document.querySelector(s + '[data-testid="fw-layer-original"]'); return o && o.dataset.sha && o.dataset.sha !== notSha }, [IM, notSha || ''], { timeout: 8000 }).catch(() => {})
    return { ack: a, sha: await shaNow() }
  }
  // The pane has decided the restore (History read) and the bridge state shows it.
  const settled = () => P.waitForTimeout(500)
  const dev = () => P.evaluate(() => { const d = (window.__fake.bridge.state || {}).develop || {}; return { light: d.light || null, color: d.color || null, masks: (d.masks || []).length, rows: d.history ? d.history.steps.map(x => x.label) : [], at: d.history ? d.history.at : -1, first: d.history ? d.history.first : -1 } })
  const kept = (scope, sha) => P.evaluate(([scope, sha]) => { const e = ((window.__fake.edits || {})[scope] || {})[sha]; return e ? JSON.parse(JSON.stringify(e)) : null }, [scope, sha])
  const writesFor = sha => P.evaluate(sha => window.__fake.editsCalls.filter(c => c.url === '/image/edits/write' && c.body.sha256 === sha).length, sha)
  const waitKept = (scope, sha, pred) => P.waitForFunction(([scope, sha, pred]) => { const e = ((window.__fake.edits || {})[scope] || {})[sha]; return Boolean(e) && new Function('e', 'return ' + pred)(e) }, [scope, sha, pred], { timeout: 6000 }).catch(() => {})
  // Race (gate110 p2a [null,0]): a fixed 500 ms let the agent's open_result carry the OLD project's context_key under
  // load, so Image refused it (image_context_changed) and P2 never opened A. Wait until the pane publishes the new context.
  const setProject = async (p, epoch) => { await P.evaluate(([p, epoch]) => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: epoch }) }, [p, epoch])
    await P.waitForFunction(key => { const st = (window.__fake.bridge || {}).state; return Boolean(st && st.context_key === key) }, 'project:' + p.project_id, { timeout: 8000 }) }
  const localEdits = () => P.evaluate(() => Object.keys(window.__storage || {}).filter(k => k === 'filmSuite.image.develop' || k.startsWith('filmSuite.image.history')))
  const start = async (opts = {}) => {
    await PL.install('full', { before: seedPictures, ...opts })
    await P.waitForSelector(q('[data-testid="fim-model"][data-source="catalog"]'), { timeout: 8000 }).catch(() => {})
  }
  const enterEdit = async () => { await P.click(q('[data-ws="edit"]')).catch(() => {}); await P.click(q('[data-testid="fw-emode-adjust"]')).catch(() => {}); await layers() }

  // ---- Set-up: empty plugin storage and an empty edits backend; project P1 open ----
  PL.frame = null; await P.setViewportSize({ width: 1600, height: 1000 })
  await P.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false; if (window.__fake) window.__fake.edits = {} })
  PL.savedEdits = null; PL.shootLive = false; PL.modelMode = 'ready'; PL.v2Mode = 'v2'; PL.liveMode = null
  await start()
  await setProject(P1, 951)
  const o0 = await open(0)
  await enterEdit()
  const shaA = o0.sha || await shaNow()

  // ---- 1. Edit picture A: sliders (UI), a mask and Color (agent); its History holds every row ----
  await P.click(q('[data-testid="fw-dock-tab-controls"]')).catch(() => {}) // w4-image: the sliders are on Properties (enterEdit shows Layers)
  await P.fill(q('[data-testid="fw-dev-exposure"] input'), '0.65'); await P.keyboard.press('Tab'); await P.waitForTimeout(250)
  await agent('set_develop_masks', { masks: [{ components: [{ kind: 'radial', c: [0.5, 0.5], rx: 0.3, ry: 0.2 }], local: { exposure: 0.4 } }] }); await P.waitForTimeout(250)
  await agent('set_develop', { color: { temp: -25, vibrance: 15 } }); await P.waitForTimeout(250)
  await P.fill(q('[data-testid="fw-dev-shadows"] input'), '20'); await P.keyboard.press('Tab'); await P.waitForTimeout(250)
  await agent('edit_undo'); await P.waitForTimeout(300)
  await waitKept(S1, shaA, "e.develop && e.develop.color && e.develop.color.temp === -25 && e.history && e.history.at === e.history.rows.length - 2")
  const a0 = await dev(), k0 = await kept(S1, shaA)
  PL.step(Boolean(shaA) && a0.light && a0.light.exposure === 0.65 && a0.light.shadows === 0 && a0.color.temp === -25 && a0.masks === 1 && a0.rows.slice(-4).join('|') === 'Exposure|Masks (Hermes)|Color (Hermes)|Shadows' && a0.at === a0.first + a0.rows.length - 2 &&
    k0 && k0.revision >= 1 && k0.develop.light.exposure === 0.65 && k0.develop.color.temp === -25 && k0.develop.masks.length === 1 && k0.history.rows.map(r => r[0]).join('|') === a0.rows.join('|') && k0.history.at === a0.at - a0.first,
    'KEEP picture A edited (Exposure 0.65 typed, a radial mask and Color by Hermes, Shadows then Undo): the backend keeps its develop values and its History with the undone row, for project P1 ' + JSON.stringify({ sha: shaA.slice(0, 12), a0, kept: k0 && { rev: k0.revision, rows: k0.history && k0.history.rows.length, at: k0.history && k0.history.at } }))

  // ---- 2. 65 more pictures edited: every one is kept, A stays exactly as it was ----
  const t0 = Date.now()
  let prev = shaA, shas = [shaA]
  for (let i = 1; i < N; i++) {
    const o = await open(i, prev)
    const before = await writesFor(o.sha)
    await agent('set_develop', { light: { exposure: Math.round(i * 1.5) / 100 } })
    await P.waitForFunction(([sha, n]) => window.__fake.editsCalls.filter(c => c.url === '/image/edits/write' && c.body.sha256 === sha).length > n, [o.sha, before], { timeout: 6000 }).catch(() => {})
    prev = o.sha; shas.push(o.sha)
  }
  await P.waitForTimeout(600)
  const all = await P.evaluate(s => Object.keys((window.__fake.edits || {})[s] || {}).sort(), S1)
  const k1 = await kept(S1, shaA), local1 = await localEdits()
  PL.step(new Set(shas).size === N && all.length === N && shas.every(s => all.includes(s)) && JSON.stringify(k1) === JSON.stringify(k0) && local1.length === 0,
    `KEEP ${N} pictures edited one after the other (${Math.round((Date.now() - t0) / 1000)} s): all ${N} are kept with the project, picture A's entry is byte-identical, and nothing is written to the plugin's localStorage ` + JSON.stringify({ distinct: new Set(shas).size, kept: all.length, aSame: JSON.stringify(k1) === JSON.stringify(k0), local1 }))

  // ---- 3. A fresh page with EMPTY plugin storage over the same backend: A is back exactly ----
  await P.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
  await start()
  const fresh = await P.evaluate(() => Object.keys(window.__storage || {}).filter(k => k.startsWith('filmSuite.image')))
  await setProject(P1, 952)
  await open(0)
  await enterEdit(); await settled()
  await P.waitForFunction(() => { const d = (window.__fake.bridge.state || {}).develop; return d && d.light && d.light.exposure === 0.65 && d.history && d.history.steps.length > 1 }, null, { timeout: 8000 }).catch(() => {})
  const a1 = await dev()
  await P.click(q('[data-testid="fw-dock-tab-controls"]')).catch(() => {}) /* w4-image: one inspector; History is a tab beside Properties, read in place */; await P.waitForTimeout(200)
  const domRows = await P.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fw-sel-hist-row"]')].map(r => (r.className.includes('is-undone') ? '~' : '') + r.textContent + (r.getAttribute('aria-current') === 'true' ? '*' : '')), IM)
  await PL.shot('imagekeep-1600-restored')
  PL.step(fresh.every(k => k === 'filmSuite.image.editsMigrated') && JSON.stringify(a1) === JSON.stringify(a0) && domRows.slice(-4).join('|') === 'Exposure|Masks (Hermes)|Color (Hermes)*|~Shadows',
    'KEEP after a reload with empty plugin storage, picture A opens with its develop values (Exposure 0.65, Temp -25, one mask) and its History (Shadows greyed as undone, Color current), same as before ' + JSON.stringify({ fresh, a1, domRows: domRows.slice(-4) }))
  // The agent reads the same values the pane shows (continuo_image_edits_read answers this document).
  const k2 = await kept(S1, shaA)
  PL.step(k2 && a1.light.exposure === k2.develop.light.exposure && a1.color.temp === k2.develop.color.temp && a1.color.vibrance === k2.develop.color.vibrance && a1.masks === k2.develop.masks.length && k2.history.rows.map(r => r[0]).join('|') === a1.rows.join('|') && k2.history.at === a1.at - a1.first,
    'KEEP agent parity: the kept document (what continuo_image_edits_read returns) has the values and History rows the pane shows (continuo_image_state) ' + JSON.stringify({ kept: k2 && { exposure: k2.develop.light.exposure, temp: k2.develop.color.temp, rows: k2.history.rows.length, at: k2.history.at } }))
  const undoAfter = await agent('edit_redo'); await P.waitForTimeout(300)
  const a1r = await dev()
  PL.step(undoAfter && undoAfter.ok && a1r.light.shadows === 20 && a1r.at === a0.at + 1, 'KEEP Redo after the reload brings the undone Shadows 20 back (the kept History is the real one) ' + JSON.stringify({ ack: undoAfter && (undoAfter.reason_code || undoAfter.ok), shadows: a1r.light.shadows }))
  await agent('edit_undo'); await P.waitForTimeout(600)

  // ---- 4. A slider drag is one write after it settles, not one per step ----
  await P.click(q('[data-testid="fw-dock-tab-controls"]')).catch(() => {}) // w4-image: the sliders are on Properties
  const w0 = await writesFor(shaA)
  const box = await P.evaluate(s => { const t = document.querySelector(s + '[data-testid="fw-dev-exposure"]'); const row = t && t.closest('.fw-devrow'); const tr = row && row.querySelector('.fw-devrow-track'); if (!tr) return null; tr.scrollIntoView({ block: 'center' }); const r = tr.getBoundingClientRect(); return { x: r.left, y: r.top + r.height / 2, w: r.width } }, IM)
  let dragSteps = 0
  if (box) { await P.mouse.move(box.x + box.w * 0.6, box.y); await P.mouse.down(); for (let k = 1; k <= 24; k++) { await P.mouse.move(box.x + box.w * (0.6 + k * 0.01), box.y); dragSteps++; await P.waitForTimeout(16) } await P.mouse.up() }
  await P.waitForTimeout(1200)
  const w1 = await writesFor(shaA), exp1 = (await dev()).light.exposure
  PL.step(box && w1 - w0 === 1 && exp1 > 0.65, `KEEP a slider drag of ${dragSteps} steps is ONE write to the backend after it settles (${w1 - w0}), not one per step; Exposure ${exp1}`)

  // ---- 5. Conflict: Hermes (another writer) kept newer edits of A; the pane keeps its draft and says so ----
  await P.evaluate(([s, sha]) => { const e = window.__fake.edits[s][sha]; e.revision += 1; e.develop = { ...e.develop, light: { ...e.develop.light, exposure: -1 } } }, [S1, shaA])
  const revOther = (await kept(S1, shaA)).revision
  await P.fill(q('[data-testid="fw-dev-exposure"] input'), '0.9'); await P.keyboard.press('Tab')
  await P.waitForSelector(q('[data-testid="fw-dev-keep"][data-kind="conflict"]'), { timeout: 5000 }).catch(() => {})
  const c1 = await P.evaluate(s => { const e = document.querySelector(s + '[data-testid="fw-dev-keep"]'); const d = (window.__fake.bridge.state || {}).develop || {}
    return { text: e ? e.textContent : null, role: e ? e.getAttribute('role') : null, kind: e ? e.dataset.kind : null, title: e ? e.title : null, exposure: d.light && d.light.exposure, outbox: Object.keys(window.__storage['filmSuite.image.editsOutbox'] || {}).length, dialogs: document.querySelectorAll('[role="dialog"],[role="alertdialog"]').length } }, IM)
  const kc = await kept(S1, shaA)
  PL.step(c1.text === 'Changed elsewhere · yours kept here' && c1.role === 'status' && c1.dialogs === 0 && c1.exposure === 0.9 && c1.outbox === 1 && kc.revision === revOther && kc.develop.light.exposure === -1,
    'KEEP conflict: another writer kept a newer revision; the pane says so in one line (role status, no dialog), keeps its draft on the picture (Exposure 0.9) and in the outbox, and overwrites nothing (backend still -1) ' + JSON.stringify({ c1, kept: { rev: kc.revision, exposure: kc.develop.light.exposure } }))
  // Measured at both sizes, dark and light: on screen, 12 px, AA contrast.
  const fg = '#1f2328', seed = '#ffffff'
  const LIGHT = `:root{--theme-fg:${fg};--ui-base:${fg};--ui-bg-chrome:#f6f6f6;--ui-bg-sidebar:#f6f8fa;--ui-bg-secondary:#eef0f3;--ui-bg-tertiary:#f3f4f6;--ui-text-primary:color-mix(in srgb,${fg} 94%,transparent);--ui-text-secondary:color-mix(in srgb,${fg} 74%,transparent);--ui-text-tertiary:color-mix(in srgb,${fg} 54%,transparent);--ui-text-quaternary:color-mix(in srgb,${fg} 36%,transparent);--ui-stroke-primary:#d0d7de;--ui-stroke-secondary:#d8dee4;--ui-stroke-tertiary:#e1e4e8;--ui-red:#cf2d56}html,body,#root{background:${seed};color:${fg}}`
  const theme = css => P.evaluate(c => { document.querySelectorAll('style[data-keep-theme]').forEach(e => e.remove()); if (c) { const st = document.createElement('style'); st.dataset.keepTheme = 'x'; st.textContent = c; document.head.appendChild(st) } }, css)
  const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
  const measure = () => P.evaluate(s => { const e = document.querySelector(s + '[data-testid="fw-dev-keep"]'); if (!e) return null
    e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(), hit = document.elementFromPoint(r.left + Math.min(20, r.width / 2), r.top + r.height / 2)
    const rgb = v => { const c = document.createElement('canvas').getContext('2d'); c.fillStyle = v; c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data] }
    let bg = null; for (let n = e; n && !bg; n = n.parentElement) { const v = getComputedStyle(n).backgroundColor; const px = rgb(v); if (px[3] > 250) bg = px.slice(0, 3) } if (!bg) bg = rgb(getComputedStyle(document.body).backgroundColor).slice(0, 3)
    const fgc = rgb(getComputedStyle(e).color), a = fgc[3] / 255, mix = [0, 1, 2].map(i => Math.round(fgc[i] * a + bg[i] * (1 - a)))
    const ins = document.querySelector(s + '[data-testid="fim-controls"]'), ir = ins ? ins.getBoundingClientRect() : null
    // The text starts where the groups' labels start (the inspector's 12 px inset): Range of the text node vs the Light header.
    const rg = document.createRange(); rg.selectNodeContents(e); const tx = rg.getBoundingClientRect(), lh = document.querySelector(s + '[data-testid="fw-dev-light"] .fw-sec-h')
    const lb = lh ? [...lh.querySelectorAll('*')].map(n => { const rr = document.createRange(); rr.selectNodeContents(n); return rr.getBoundingClientRect() }).filter(x => x.width > 0).sort((p, q) => p.left - q.left)[0] : null
    const textLeft = Math.round(tx.left * 10) / 10, headLeft = lb ? Math.round(lb.left * 10) / 10 : null
    return { textLeft, headLeft, onScreen: Boolean(hit && e.contains(hit)) && r.bottom <= innerHeight && r.right <= innerWidth, w: Math.round(r.width), h: Math.round(r.height), font: parseFloat(getComputedStyle(e).fontSize), inside: ir ? r.left >= ir.left - 0.5 && r.right <= ir.right + 0.5 : null, clipped: e.scrollWidth > e.clientWidth + 1, fg: mix, bg } }, IM)
  const ratio = m => { const x = lum(m.fg), y = lum(m.bg); return Math.round(((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)) * 100) / 100 }
  const looks = []
  for (const [tag, css] of [['dark', ''], ['light', LIGHT]]) {
    await theme(css); await P.waitForTimeout(200)
    const m = await measure()
    looks.push({ size: 1600, tag, ...m, ratio: m ? ratio(m) : 0 })
    await PL.shot(`imagekeep-1600-conflict-${tag}`)
  }
  await theme('')

  // ---- 6. The artist's next change saves over the other writer's edits (against its revision) ----
  await P.fill(q('[data-testid="fw-dev-exposure"] input'), '0.95'); await P.keyboard.press('Tab')
  await waitKept(S1, shaA, 'e.develop.light.exposure === 0.95')
  await P.waitForTimeout(300)
  const kn = await kept(S1, shaA), line6 = await P.evaluate(s => Boolean(document.querySelector(s + '[data-testid="fw-dev-keep"]')), IM)
  const outbox6 = await P.evaluate(() => Object.keys(window.__storage['filmSuite.image.editsOutbox'] || {}).length)
  PL.step(kn.revision === revOther + 1 && kn.develop.light.exposure === 0.95 && !line6 && outbox6 === 0, 'KEEP after the conflict the next change is written against the newer revision (rev ' + kn.revision + '), the line goes and the outbox is empty')

  // ---- 7. Offline: the change waits in the outbox, the line says so; the next open sends it (replay) ----
  await P.evaluate(() => { window.__fake.editsMode = 'offline' })
  await P.fill(q('[data-testid="fw-dev-exposure"] input'), '0.33'); await P.keyboard.press('Tab')
  await P.waitForSelector(q('[data-testid="fw-dev-keep"][data-kind="offline"]'), { timeout: 5000 }).catch(() => {})
  const off = await P.evaluate(s => { const e = document.querySelector(s + '[data-testid="fw-dev-keep"]'); const o = window.__storage['filmSuite.image.editsOutbox'] || {}; const k = Object.keys(o)[0]; return { text: e ? e.textContent : null, n: Object.keys(o).length, exp: k ? o[k].develop.light.exposure : null } }, IM)
  await P.evaluate(() => { window.__fake.editsMode = '' })
  // A restart: install() carries this computer's plugin storage (the outbox) over to the fresh page.
  await start()
  await setProject(P1, 953)
  await open(0); await enterEdit()
  await waitKept(S1, shaA, 'e.develop.light.exposure === 0.33')
  await P.waitForTimeout(400)
  const k7 = await kept(S1, shaA), a7 = await dev(), outbox7 = await P.evaluate(() => Object.keys(window.__storage['filmSuite.image.editsOutbox'] || {}).length)
  PL.step(off.text === 'Not saved · kept on this computer' && off.n === 1 && off.exp === 0.33 && k7.develop.light.exposure === 0.33 && k7.revision === kn.revision + 1 && a7.light.exposure === 0.33 && outbox7 === 0,
    'KEEP a write that fails stays in the outbox (Exposure 0.33) with a one-line note; the next open sends it (replay) and the outbox empties ' + JSON.stringify({ off, kept: { rev: k7.revision, exp: k7.develop.light.exposure }, pane: a7.light.exposure, outbox7 }))

  // ---- 8. Project switch: the other project shows its own edits of the same picture, and back ----
  await setProject(P2, 954)
  await open(0); await enterEdit()
  // Wait for the condition, not a fixed time: under gate load the pane's develop state can still be empty after 500 ms.
  await P.waitForFunction(() => { const d = (window.__fake.bridge.state || {}).develop; return Boolean(d && d.light && d.history) }, null, { timeout: 8000 }).catch(() => {})
  const p2a = await dev()
  await agent('set_develop', { light: { exposure: -0.4 } })
  await waitKept(S2, shaA, 'e.develop.light.exposure === -0.4')
  await setProject(P1, 955)
  await open(0); await enterEdit(); await settled()
  await P.waitForFunction(() => { const d = (window.__fake.bridge.state || {}).develop; return d && d.light && d.light.exposure === 0.33 }, null, { timeout: 6000 }).catch(() => {})
  const p1b = await dev(), k8a = await kept(S1, shaA), k8b = await kept(S2, shaA)
  PL.step(p2a.light && p2a.light.exposure === 0 && p2a.rows.length === 1 && k8b && k8b.develop.light.exposure === -0.4 && p1b.light.exposure === 0.33 && k8a.develop.light.exposure === 0.33,
    'KEEP project switch: in project P2 picture A opens without P1\'s edits (neutral, one History row); its P2 edit (Exposure -0.4) is kept for P2; back in P1, A shows P1\'s Exposure 0.33 ' + JSON.stringify({ p2a: [p2a.light && p2a.light.exposure, p2a.rows.length], p1b: p1b.light.exposure }))

  // ---- 9. The pane at 496 x 790 (split pane), dark and light: the conflict line measured there too ----
  PL.frame = { w: 496, h: 790 }
  await start()
  await setProject(P1, 956)
  await open(0); await enterEdit(); await settled()
  await P.evaluate(([s, sha]) => { const e = window.__fake.edits[s][sha]; e.revision += 1 }, [S1, shaA])
  const sheet = await P.$(q('[data-testid="fw-sheet-btn-controls"]'))
  const insVisible = await P.evaluate(s => { const e = document.querySelector(s + '[data-testid="fw-dev-exposure"] input'); if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 }, IM)
  if (!insVisible && sheet) { await sheet.click(); await P.waitForTimeout(300) }
  await P.fill(q('[data-testid="fw-dev-exposure"] input'), '0.5').catch(() => {}); await P.keyboard.press('Tab')
  await P.waitForSelector(q('[data-testid="fw-dev-keep"][data-kind="conflict"]'), { timeout: 5000 }).catch(() => {})
  for (const [tag, css] of [['dark', ''], ['light', LIGHT]]) {
    await theme(css); await P.waitForTimeout(200)
    const m = await measure()
    looks.push({ size: 496, tag, ...m, ratio: m ? ratio(m) : 0 })
    await PL.shot(`imagekeep-496-conflict-${tag}`)
  }
  await theme('')
  PL.frame = null
  PL.step(looks.length === 4 && looks.every(m => m.onScreen && m.font === 12 && m.h >= 16 && m.h <= 32 && !m.clipped && m.inside !== false && m.ratio >= 4.5 && m.headLeft != null && Math.abs(m.textLeft - m.headLeft) <= 2),
    'KEEP the conflict line at 1600 x 1000 and 496 x 790, dark and light: on screen inside the inspector, inset like the group headers, one line of 12 px, not clipped, contrast AA >= 4.5:1 ' + JSON.stringify(looks.map(m => ({ s: m.size, t: m.tag, on: m.onScreen, font: m.font, w: m.w, h: m.h, clip: m.clipped, inside: m.inside, ratio: m.ratio, textLeft: m.textLeft, headLeft: m.headLeft }))))

  // ---- 10. One-time migration: this computer's old localStorage edits go into the scope open at the first
  // start after the update (here No project, where the page starts); a picture the scope keeps already is left. ----
  const legacy = await P.evaluate(([shaA, shaB]) => ({ 'filmSuite.image.develop': { [shaA]: { at: 1, dev: { schema: 'studio.image-develop/1', light: { exposure: 1.25 } } }, [shaB]: { at: 2, dev: { schema: 'studio.image-develop/1', light: { exposure: 0.2 }, color: { temp: 30 } } } } }), [shaA, shas[1]])
  const S3 = 'film_owner:scratch'
  // The release before is closed (a blank page); its plugin storage holds the old edits; the backend keeps one entry.
  await P.goto('about:blank')
  PL.savedStorage = { ...legacy, 'filmSuite.page.module': 'image', 'filmSuite.page.jobsOpen': false }
  PL.savedEdits = { [S3]: { [shaA]: { revision: 3, updated_at: '2026-10-01T00:00:00Z', develop: { schema: 'studio.image-develop/1', light: { exposure: -2 } }, history: null } } }
  await start()
  await P.waitForFunction(() => Boolean((window.__storage || {})['filmSuite.image.editsMigrated']), null, { timeout: 8000 }).catch(() => {})
  const m1 = await P.evaluate(([S3, a, b]) => ({ a: window.__fake.edits[S3][a], b: window.__fake.edits[S3][b], marker: window.__storage['filmSuite.image.editsMigrated'], legacyKept: Boolean(window.__storage['filmSuite.image.develop']) && Object.keys(window.__storage['filmSuite.image.develop']).length === 2, writes: window.__fake.editsCalls.filter(c => c.url === '/image/edits/write').length }), [S3, shaA, shas[1]])
  await open(1); await enterEdit(); await settled()
  await P.waitForFunction(() => { const d = (window.__fake.bridge.state || {}).develop; return d && d.color && d.color.temp === 30 }, null, { timeout: 6000 }).catch(() => {})
  const mB = await dev()
  await P.evaluate(() => { window.__fake.editsCalls = [] })
  await start(); await P.waitForTimeout(800)
  const m2 = await P.evaluate(() => window.__fake.editsCalls.filter(c => c.url === '/image/edits/write').length)
  PL.step(m1.b && m1.b.revision === 1 && m1.b.develop.light.exposure === 0.2 && m1.a.revision === 3 && m1.a.develop.light.exposure === -2 && m1.marker && m1.marker.uploaded.length === 1 && m1.marker.skipped.length === 1 && m1.legacyKept && m1.writes === 1 && mB.color.temp === 30 && mB.light.exposure === 0.2 && m2 === 0,
    'KEEP migration: the first start after the update uploads the old local develop values of a picture the open scope keeps none for (Exposure 0.2, Temp 30; it opens with them), leaves the scope\'s own entry untouched (rev 3, -2), deletes nothing locally and runs once ' + JSON.stringify({ m1: { b: m1.b && m1.b.develop, a: m1.a && [m1.a.revision, m1.a.develop.light.exposure], marker: m1.marker && { up: m1.marker.uploaded.length, skip: m1.marker.skipped.length }, legacyKept: m1.legacyKept, writes: m1.writes }, mB: [mB.light && mB.light.exposure, mB.color && mB.color.temp], secondRunWrites: m2 }))

  // Leave the harness as found: no project, no edits backend, empty storage.
  await P.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__fake.edits = {}; window.__shootContext.set({ kind: 'no-project', project: null }) })
  PL.savedEdits = null
}
