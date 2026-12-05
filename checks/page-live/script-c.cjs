'use strict'
// Film Suite page-live section W16Scr (lane w16-scr; run alone with --only W16Scr).
// Against the REAL script modules (checks/lib/script-backend.py), on the committed test screenplay
// tests/backend/fixtures/script/p14-bootsverleiherin.fountain.
// 1. GEM-088 Script part (board D-1 Tafel 4a left column, D4.script in tafel4-kit/variants.js; DESIGN.md §2 Inspector;
//    in-product reference the Image inspector): the Script inspector measures like Image through assertInspector
//    (checks/lib/design-grammar.cjs) at 1600 and 1024, light and dark, and at 496 (drawer below the page): no overflow,
//    tab row 36; the head is number + heading left, page count right; the sections Summary · In this scene · Shots · Lines.
// 2. GEM-086 Script part (board D-1 Tafel 1 H1; src/shared/ui/components/history-row.js; Cut's History tab): every
//    History row is the shared HistoryRow: 14 px icon column (Hermes' mark / the artist's icon), what, time on ONE right
//    edge, the action on hover or focus only, the full text in the tooltip; the text starts on one x in every row and no
//    row says "Hermes" or "You" as text.
// 3. SCR-073 (w14 cold probe S2b; Final Draft 13 / Google Docs refuse an edit made on an older copy): this window is
//    stale (the artist saved the scene in another window, no event reached it); its Accept of one of Hermes' changes
//    posts a baseline computed on the older text: the backend refuses it (review_stale_base), the record is unchanged
//    (the artist's words never become Hermes' change), the agent's ack names the reason, the line shows the value.
// No fixed waits: every step waits for a DOM state, the published bridge state, the end of animations or two frames.
const fs = require('fs')
const path = require('path')
const http = require('http')
const { spawn } = require('child_process')
const { FRAME_FAKE, frameData, seedScript } = require('../lib/frame-fake.cjs')
const { setSize, theme } = require('../lib/frame-measure.cjs')
const { assertInspector } = require('../lib/design-grammar.cjs')
const ROOT = path.resolve(__dirname, '..', '..')
const PY = process.env.HERMES_PYTHON || 'python'
const REAL = fs.readFileSync(path.join(ROOT, 'tests/backend/fixtures/script/p14-bootsverleiherin.fountain'), 'utf8')

function startBackend(dir) {
  return new Promise((resolve, reject) => {
    const child = spawn(PY, [path.join(ROOT, 'checks', 'lib', 'script-backend.py'), path.join(ROOT, 'backend', 'film-suite'), dir], { stdio: ['ignore', 'pipe', 'pipe'] })
    let err = ''
    child.stderr.on('data', d => { err += d })
    child.stdout.once('data', d => { try { resolve({ child, port: JSON.parse(String(d)).port }) } catch (e) { reject(new Error('script backend: ' + d + err)) } })
    child.once('exit', code => reject(new Error('script backend exited ' + code + ': ' + err)))
  })
}
const request = (port, method, p, body) => new Promise((resolve, reject) => {
  const raw = body === undefined ? '' : JSON.stringify(body)
  const rq = http.request({ host: '127.0.0.1', port, path: p, method, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw) } }, res => {
    let out = ''; res.on('data', d => { out += d }); res.on('end', () => { try { resolve(JSON.parse(out)) } catch (e) { reject(e) } })
  })
  rq.on('error', reject); rq.end(raw)
})

function W16_SCRIPT() {
  const base = window.fakeRest
  window.__w16 = { calls: [], emit: true }
  // The section pushes the backend's script.changed events itself (__w16Emit); a stale window gets none.
  window.__w16Emit = async () => { for (const e of await window.__w16Events()) if (window.__w16.emit) window.__emit('script.changed', e) }
  window.fakeRest = async (url, opts = {}) => {
    if (url === '/media/feed') return { items: [], sources: {} }
    if (!url.startsWith('/projects/script/')) return base(url, opts)
    const body = JSON.parse(JSON.stringify(opts.body || {}))
    window.__w16.calls.push({ url, body })
    const out = await window.__w16Call(url, body)
    if (out.status === 409) { const e = new Error('409: ' + JSON.stringify(out.body)); e.statusCode = 409; e.body = out.body; throw e }
    if (out.body && out.body.error) { const e = new Error('400: ' + JSON.stringify(out.body)); e.body = out.body; throw e }
    return out.body
  }
}

module.exports = PL => async () => {
  const page = PL.page
  const at = 'W16Scr'
  const SS = '[data-slot="script"] '
  const INSP = SS + '[data-testid="script-inspector"]'
  const scr = fs.mkdtempSync(path.join(process.env.TMPDIR || require('os').tmpdir(), 'w16-script-'))
  const { child, port } = await startBackend(path.join(scr, 'exports'))
  await page.exposeFunction('__w16Call', (url, body) => request(port, 'POST', '/call', { url, body })).catch(() => {})
  await page.exposeFunction('__w16Events', () => request(port, 'GET', '/events')).catch(() => {})
  const until = (fn, arg, ms = 8000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true).catch(() => false)
  const frames = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))))
  const settled = () => page.evaluate(() => Promise.all(document.getAnimations().map(a => a.finished.catch(() => null))).then(() => true))
  const pushBefore = PL.pushEvents
  const fix = frameData()
  const mount = async (size, PROJECT) => {
    await setSize(PL, size)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'script' })
    PL.shootLive = false
    PL.pushEvents = true
    await PL.install('full', { before: [seedScript(fix), FRAME_FAKE, W16_SCRIPT] })
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 4160 + Math.floor(Math.random() * 1000) }) }, PROJECT)
    await until(s => Boolean(document.querySelector(s + '[data-testid="script-page"] .cm-content .cm-line')), SS, 12000)
    await until(() => { const b = window.__fm && window.__fm.bridge.states; const l = b && b[b.length - 1]; return Boolean(l && l.script && l.script.state === 'ready') }, null)
    await frames()
  }
  const read = () => request(port, 'POST', '/call', { url: '/projects/script/read', body: { view: 'structured' } }).then(r => r.body)
  // The caret into the scene with the most lines of the test screenplay (a full inspector: names, lines).
  const toBusyScene = async () => {
    const st = await read()
    const count = {}
    for (const l of (st.derived && st.derived.lines) || []) count[l.scene] = (count[l.scene] || 0) + 1
    const sid = Object.keys(count).sort((a, b) => count[b] - count[a])[0]
    // The scene list (a drawer below 900 px) jumps the caret to the scene, as the artist does.
    const listShown = await page.evaluate(q => { const b = document.querySelector(q + '[data-testid="script-scene"]'); return Boolean(b && b.getClientRects().length && b.getBoundingClientRect().width > 0) }, SS)
    if (!listShown) { await page.click(SS + '[data-testid="script-show-scenes"]'); await until(q => { const b = document.querySelector(q + '[data-testid="script-scene"]'); return Boolean(b && b.getClientRects().length && b.getBoundingClientRect().width > 0) }, SS) }
    await page.click(SS + `[data-testid="script-scene"][data-id="${sid}"]`)
    const ok = await until(([s, id]) => { const e = document.querySelector(s + '[data-testid="script-inspector"]'); return Boolean(e && e.getAttribute('data-scene') === id) }, [SS, sid], 6000)
    return { sid, n: count[sid], ok }
  }
  const openDrawer = async () => {
    const shown = await page.evaluate(s => { const e = document.querySelector(s); return Boolean(e && e.getClientRects().length) }, INSP)
    if (!shown) await page.click(SS + '[data-testid="script-show-scene"]')
    await until(s => { const e = document.querySelector(s); return Boolean(e && e.getClientRects().length) }, INSP, 4000)
    await settled(); await frames()
  }
  try {
    const PROJECT = { project_id: 'prj_' + '7'.repeat(32), name: 'Bootsverleiherin', revision: 1 }
    await request(port, 'POST', '/reset', { project_id: PROJECT.project_id, fountain: REAL })
    // ---- 1. GEM-088: the Script inspector on the Tafel 4 blocks.
    for (const W of [1600, 1024, 496]) {
      const H = W === 496 ? 790 : 1000
      await mount({ tag: `w16-insp-${W}`, w: W, h: H, frame: { w: W, h: H } }, PROJECT)
      const busy = await toBusyScene()
      PL.step(busy.ok, `${at} inspector ${W}: the caret in the busiest scene selects it in the inspector ${JSON.stringify(busy)}`)
      if (W < 1040) await openDrawer()
      for (const mode of ['dark', 'light']) {
        await theme(page, mode); await settled(); await frames()
        if (W === 496) {
          const m = await page.evaluate(s => {
            const root = document.querySelector(s)
            const row = root && root.querySelector('.fw-dtabs')
            const rr = root.getBoundingClientRect()
            const out = [...root.querySelectorAll('*')].filter(e => e.getClientRects().length && e.getBoundingClientRect().width > 0 && e.getBoundingClientRect().right > rr.right + 0.5 && getComputedStyle(e).position !== 'fixed')
              .filter(e => { for (let p = e.parentElement; p && p !== root; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o !== 'visible' && p.getBoundingClientRect().right <= rr.right + 0.5) return false } return true })
            return { tab: row ? Math.round(row.getBoundingClientRect().height) : null, over: out.slice(0, 4).map(e => String(e.className) || e.tagName), scroll: root.scrollWidth > root.clientWidth + 1, page: document.scrollingElement.scrollWidth > document.scrollingElement.clientWidth + 1 }
          }, INSP)
          PL.step(m.tab === 36 && !m.over.length && !m.scroll && !m.page, `${at} inspector 496 ${mode}: tab row 36, nothing overflows ${JSON.stringify(m)}`)
        } else {
          await assertInspector(PL, page, INSP, `${at} inspector ${W} ${mode}`)
        }
        // Tafel 4a: head = number + heading left, page count right; Summary · In this scene · Shots · Lines; Lines = count.
        const s = await page.evaluate(sel => {
          const root = document.querySelector(sel)
          const head = root.querySelector('[data-testid="script-insp-head"]')
          const name = head && head.querySelector('.fw-ins-name'), meta = head && head.querySelector('.fw-ins-meta')
          const secs = [...root.querySelectorAll('.fw-sec')].map(e => ({ id: e.dataset.blk, v: ((e.querySelector('.fw-sec-h .fw-sec-sum') || {}).textContent || '').trim(), open: !e.classList.contains('is-collapsed') }))
          const tabs = [...root.querySelectorAll('[role="tab"]')].map(t => t.dataset.testid + ':' + t.textContent.trim())
          const nfs = name ? parseFloat(getComputedStyle(name).fontSize) : 0, nfw = name ? getComputedStyle(name).fontWeight : ''
          return { head: name ? name.textContent : null, meta: meta ? meta.textContent : null, nfs, nfw, secs, tabs, hide: Boolean(root.querySelector('[data-testid="script-inspector-hide"]')), sum: Boolean(root.querySelector('[data-testid="script-summary"]')), names: Boolean(root.querySelector('[data-testid="script-names"]')), lines: root.querySelectorAll('[data-testid="script-insp-line"]').length }
        }, INSP)
        const ids = s.secs.map(x => x.id).join(',')
        const lines = s.secs.find(x => x.id === 'lines') || {}
        const shots = s.secs.find(x => x.id === 'shots') || {}
        PL.step(/^\d+\S*\s+\S/.test(s.head || '') && / pg$/.test(s.meta || '') && s.nfs === 14 && String(s.nfw) === '600' && ids === 'summary,here,shots,lines' && lines.v === String(busy.n) && s.lines === busy.n && (shots.v !== 'none' || !shots.open) && s.sum && s.names && s.hide &&
          JSON.stringify(s.tabs) === JSON.stringify(['script-insp-tab-scene:Scene', 'script-insp-tab-history:History']),
          `${at} inspector ${W} ${mode} (Tafel 4a): head number + heading 14/600, page count right; Summary · In this scene · Shots · Lines (= ${busy.n}); tabs Scene · History + Hide ${JSON.stringify(s)}`)
        await PL.shot(`w16-script-insp-${W}-${mode}`)
      }
    }
    // ---- 2. GEM-086: the History rows (artist + Hermes versions) on one text edge and one time edge.
    {
      const agent = async (action, payload) => page.evaluate(async ([a, p]) => {
        const B = window.__fm.bridge
        const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
        const now = Date.now() / 1000
        B.pending.push({ schema: 'studio.suite-ui-action/1', action_id: id, window_id: B.window, action: a, payload: p, created_at: now, expires_at: now + 30 })
        window.__emit('bridge.action', { surface: 'suite', window_id: B.window, action_id: id })
        return new Promise(resolve => { const tick = () => { const k = B.acks.find(x => x.action_id === id); if (k) resolve(k.ack); else requestAnimationFrame(tick) }; tick() })
      }, [action, payload])
      const revs = async () => (await request(port, 'POST', '/call', { url: '/projects/script/revisions', body: {} })).body.revisions
      await mount({ tag: 'w16-hist-1600', w: 1600, h: 1000, frame: { w: 1600, h: 1000 } }, PROJECT)
      await theme(page, 'dark')
      // As in the app: the Image page was open first, so FW_CSS (with its own .fw-hist > li row rule) is in the document
      // while the Script History shows (the bench found the rows on four time edges after Image had loaded).
      await page.click('[data-testid="frame-page-image"]')
      await until(() => [...document.querySelectorAll('style')].some(e => e.textContent.includes('.fw-hist > li{display:flex')), null, 8000)
      await page.click('[data-testid="frame-page-script"]')
      await until(s => Boolean(document.querySelector(s + '[data-testid="script-page"] .cm-content .cm-line')), SS, 12000)
      const fwCss = await page.evaluate(() => [...document.querySelectorAll('style')].some(e => e.textContent.includes('.fw-hist > li{display:flex')))
      PL.step(fwCss, `${at} history: the Image page's FW_CSS is in the document while Script shows (as in the app)`)
      // The artist's version (the import) and a Hermes version (script_replace through the page bridge).
      await toBusyScene()
      const n0 = (await revs()).length, n1 = n0 + 1
      await page.click(SS + '.cm-content')
      const found = await agent('script_find_next', { query: 'Mit was?' })
      const ack = await agent('script_replace', { query: 'Mit was?', replacement: 'Womit?' })
      let top = null
      for (let k = 0; k < 400; k++) { top = (await revs())[0]; if (top && top.by === 'hermes') break; await frames() }
      await page.click(SS + '[data-testid="script-insp-tab-history"]')
      await until(([s, n]) => document.querySelectorAll(s + '[data-testid="script-history-row"]').length >= n, [SS, n0 + 1], 6000)
      await settled(); await frames()
      const HROWS = s => {
        const rows = [...document.querySelectorAll(s + '[data-testid="script-history-row"]')].filter(e => e.getClientRects().length)
        const r = e => e.getBoundingClientRect()
        return rows.map(row => {
          const who = row.querySelector('.fw-hrow-who'), what = row.querySelector('.fw-hrow-what'), at = row.querySelector('.fw-hrow-at'), act = row.querySelector('button.fw-hrow-act')
          return { by: row.dataset.by, whoW: who ? Math.round(r(who).width * 2) / 2 : null, mark: Boolean(row.querySelector('.fw-hmark, .fw-hrow-user')), textX: what ? Math.round(r(what).left * 2) / 2 : null, timeR: at ? Math.round(r(at).right * 2) / 2 : null,
            text: (what ? what.textContent : '').trim(), time: (at ? at.textContent : '').trim(), tip: row.getAttribute('title') || '', actOpacity: act ? getComputedStyle(act).opacity : null,
            // w39-words: the label never overflows its width (whole words, … after the last whole one).
            over: (w => w ? w.scrollWidth > w.clientWidth : false)(row.querySelector('[data-testid="script-history-what"]')) }
        })
      }
      const rows = await page.evaluate(HROWS, SS)
      const uniq = a => [...new Set(a)]
      const textXs = uniq(rows.map(x => x.textX)), timeRs = uniq(rows.map(x => x.timeR))
      const words = rows.filter(x => /^(Hermes|You)\b/.test(x.text) || /^(Hermes|You)$/.test(x.time))
      PL.step(Boolean(ack && ack.ok) && rows.length >= 2 && rows.some(x => x.by === 'hermes') && rows.some(x => x.by === 'artist') && rows.every(x => x.whoW === 14 && x.mark && !x.over && (x.tip.includes(x.text) || (x.text.endsWith('…') && new RegExp(x.text.slice(0, -1).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[\\s,;:·–-]').test(x.tip)))) && textXs.length === 1 && timeRs.length === 1 && words.length === 0 && rows.every(x => x.actOpacity === null || x.actOpacity === '0'),
        `${at} history 1600 dark: every row = 14 px mark column, what, time; ${JSON.stringify({ found, ack, n0, n1, top })}; text on one x ${JSON.stringify(textXs)}, time on one right edge ${JSON.stringify(timeRs)}, no "Hermes"/"You" as text, action hidden at rest, full text in the tooltip ${JSON.stringify(rows.slice(0, 4))}`)
      // On hover the row's action shows; the edges stay where they were.
      await page.hover(SS + '[data-testid="script-history-row"]:nth-child(1)')
      await settled(); await frames()
      const hov = await page.evaluate(HROWS, SS)
      PL.step(hov[0] && hov[0].actOpacity === '1' && JSON.stringify(uniq(hov.map(x => x.timeR))) === JSON.stringify(timeRs) && JSON.stringify(uniq(hov.map(x => x.textX))) === JSON.stringify(textXs),
        `${at} history 1600 dark: hover shows the row's action, the text and time edges do not move ${JSON.stringify(hov.slice(0, 3).map(x => [x.textX, x.timeR, x.actOpacity]))}`)
      await PL.shot('w16-script-history-1600-dark')
      await theme(page, 'light'); await settled(); await frames()
      const lt = await page.evaluate(HROWS, SS)
      PL.step(uniq(lt.map(x => x.textX)).length === 1 && uniq(lt.map(x => x.timeR)).length === 1, `${at} history 1600 light: one text edge, one time edge ${JSON.stringify(lt.slice(0, 3).map(x => [x.textX, x.timeR]))}`)
      await PL.shot('w16-script-history-1600-light')
    }
    // ---- 3. SCR-073: a stale window's older baseline is refused, never applied.
    {
      await request(port, 'POST', '/reset', { project_id: PROJECT.project_id, fountain: REAL })
      await mount({ tag: 'w16-stale-1600', w: 1600, h: 1000, frame: { w: 1600, h: 1000 } }, PROJECT)
      await theme(page, 'dark')
      const { sid } = await toBusyScene()
      const call = (url, body) => request(port, 'POST', '/call', { url, body }).then(r => r.body)
      const r0 = await read()
      const was = r0.state.scenes[sid].text
      const parts = was.split('\n\n')
      // Hermes changes two places of the scene (two changes under review).
      const hermes = [parts[0], 'Ein Kran quietscht.', ...parts.slice(1), 'Draußen bellt ein Hund.'].join('\n\n')
      const hw = await call('/projects/script/scene/write', { by: 'hermes', scene: sid, text: hermes, expected_revision: r0.revision })
      await page.evaluate(() => window.__w16Emit())
      const two = await until(() => { const b = window.__fm && window.__fm.bridge.states; const l = b && b[b.length - 1]; const d = l && l.script && l.script.hermes_did; return Boolean(d && d.changes && d.changes.length === 2) }, null, 8000)
      // The artist edits the same scene in another window: this window hears nothing.
      await page.evaluate(() => { window.__w16.emit = false })
      const r1 = await read()
      const artist = r1.state.scenes[sid].text.replace('Mit was?', 'Womit genau?')
      const aw = await call('/projects/script/scene/write', { by: 'artist', scene: sid, text: artist, expected_revision: r1.revision })
      const before = await call('/projects/script/review', {})
      const ids = await page.evaluate(() => { const b = window.__fm.bridge.states; return b[b.length - 1].script.hermes_did.changes.map(c => c.id) })
      const ack = await page.evaluate(async ([a, p]) => {
        const B = window.__fm.bridge
        const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
        const now = Date.now() / 1000
        B.pending.push({ schema: 'studio.suite-ui-action/1', action_id: id, window_id: B.window, action: a, payload: p, created_at: now, expires_at: now + 30 })
        window.__emit('bridge.action', { surface: 'suite', window_id: B.window, action_id: id })
        return new Promise(resolve => { const tick = () => { const k = B.acks.find(x => x.action_id === id); if (k) resolve(k.ack); else requestAnimationFrame(tick) }; tick() })
      }, ['script_hermes_accept', { change: ids[0] }])
      const after = await call('/projects/script/review', {})
      const shown = await until(s => { const e = document.querySelector(s + '[data-testid="script-hermes-error"]'); return Boolean(e && e.textContent.trim()) }, SS, 4000)
      const err = await page.evaluate(s => { const e = document.querySelector(s + '[data-testid="script-hermes-error"]'); return e ? e.textContent.trim() : null }, SS)
      // The refused baseline would have been computed on the text before the artist's "Womit genau?": the stored record
      // must still be the one before the post (scene by scene, text by text).
      const same = JSON.stringify(after.scenes) === JSON.stringify(before.scenes)
      PL.step(Boolean(hw && hw.saved) && Boolean(aw && aw.saved) && two && ack && ack.ok === false && ack.reason_code === 'review_stale_base' && same && shown && err === 'Changed since',
        `${at} stale window (S2b): Accept on the older text is refused (review_stale_base), the record is unchanged, the artist's words never become Hermes' change, the line shows "Changed since" ${JSON.stringify({ two, ack, err, same, before: Object.keys(before.scenes || {}), after: Object.keys(after.scenes || {}) })}`)
      await PL.shot('w16-script-stale-1600-dark')
      await page.evaluate(() => { window.__w16.emit = true })
    }
  } finally {
    PL.pushEvents = pushBefore
    PL.frame = null
    child.kill()
  }
}
