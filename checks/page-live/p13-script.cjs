'use strict'
// Film Suite page-live section P13Script (lane p13-scr; run alone with --only P13Script).
// Against the REAL script modules (checks/lib/script-backend.py), like P12Script, on a committed copy of the artist's
// screenplay (tests/backend/fixtures/script/p14-bootsverleiherin.fountain = the lane's own invented screenplay).
// 1. SCR-009, characters recognised from the text (Final Draft 13 / Highland 2 / Arc Studio: the character list comes
//    from the cues; a first appearance in action is set in caps): with no hand step, every cue line on the sheet has
//    the character tier (computed weight >= 600, full-opacity ink) while action lines stay at 400; on a script with
//    a caps introduction in action (MARA (30s), OLD PETE, 70) each introduced name is marked exactly once
//    (.sp-intro[data-character]), a later caps mention and a heading/transition are never marked; Hermes reads
//    derived.characters with speaks/introduced.
// 2. SCR-058, "In this scene" names who is there: the artist's scene 3 (#3#, BOOTSVERLEIH MORGEN) lists exactly
//    MARLEN, HERR VOSSEN, BIRGIT (then the place); the preamble shows no "In this scene" label and no chip.
// 3. HER-005 / SCR-038, "Hermes did" in Script (reference: the Cut line, timeline-readouts.js HermesDidLine): a Hermes
//    continuo_script_scene_write (real backend, by hermes) shows within 1 s the line with time, label and
//    before -> after; Hermes reads it in the published suite state (validated by suite_bridge); Undo restores the
//    scene text in the editor and the backend. An agent bridge script_replace shows its own entry; the agent's
//    script_hermes_undo brings the text back (one editor step, saved); a dismiss with nothing open names its reason.
// No fixed waits: every step waits for two animation frames and the published state.
const fs = require('fs')
const path = require('path')
const http = require('http')
const { spawn } = require('child_process')
const { FRAME_FAKE, frameData, seedScript } = require('../lib/frame-fake.cjs')
const { setSize, theme } = require('../lib/frame-measure.cjs')
const ROOT = path.resolve(__dirname, '..', '..')
const PY = process.env.HERMES_PYTHON || 'python'
const REAL = fs.readFileSync(path.join(ROOT, 'tests/backend/fixtures/script/p14-bootsverleiherin.fountain'), 'utf8')
const INTRO = 'Title: Harbour\n\n' +
  'INT. HARBOUR OFFICE - DAY\n\nMARA (30s), tired, files papers. JONAS waits at the door.\n\n' +
  'MARA\nYou kept the boat.\n\nJONAS (V.O.)\nSomeone had to.\n\nCUT TO:\n\n' +
  'EXT. QUAY - NIGHT\n\nThe boat. OLD PETE, 70, coils a rope. MARA watches.\n\n'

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

function P13_SCRIPT() {
  const base = window.fakeRest
  // GEM-089 (w15-scr): every scheduled emit is tracked; __p13Drain stops new ones, awaits the pending ones and unhooks
  // the fetch fake, so no late call reaches this section's backend after it stopped (the next section saw ECONNREFUSED).
  window.__p13 = { calls: [], pending: new Set(), off: false }
  window.__p13Emit = async () => { if (window.__p13.off) return; for (const e of await window.__p13Events()) window.__emit('script.changed', e) }
  const later = () => { const p = new Promise(r => setTimeout(r, 40)).then(() => window.__p13Emit()).catch(() => null).finally(() => window.__p13.pending.delete(p)); window.__p13.pending.add(p) }
  window.__p13Drain = async () => { window.__p13.off = true; while (window.__p13.pending.size) await Promise.all([...window.__p13.pending]); window.fakeRest = base; return true }
  window.fakeRest = async (url, opts = {}) => {
    if (url === '/media/feed') return { items: [], sources: {} }
    if (!url.startsWith('/projects/script/')) return base(url, opts)
    const body = JSON.parse(JSON.stringify(opts.body || {}))
    window.__p13.calls.push({ url, body })
    const out = await window.__p13Call(url, body)
    if (url !== '/projects/script/read' && url !== '/projects/script/revisions') later()
    if (out.status === 409) { const e = new Error('409: ' + JSON.stringify(out.body)); e.statusCode = 409; e.body = out.body; throw e }
    return out.body
  }
}

/** Cue and action lines on the sheet (runs in the page): computed weight and colour alpha of each rendered line. */
function TIERS(s) {
  const alpha = c => { const m = /rgba?\(([^)]+)\)|color\([^ ]+ ([^)]+)\)/.exec(c); if (!m) return 1; const p = (m[1] || m[2]).split(/[ ,/]+/).filter(Boolean); return p.length > 3 ? Number(p[3]) : 1 }
  const own = l => [...l.childNodes].filter(c => !(c.classList && (c.classList.contains('sp-snum') || c.classList.contains('sp-hint') || c.classList.contains('sp-ghost')))).map(c => c.textContent).join('').trim()
  const lines = [...document.querySelectorAll(s + '.cm-content .cm-line')].filter(l => own(l))
  const tier = l => { const cs = getComputedStyle(l); return { text: own(l).slice(0, 24), w: Number(cs.fontWeight), c: cs.color, a: alpha(cs.color) } }
  return { cues: lines.filter(l => l.dataset.el === 'character').map(tier), action: lines.filter(l => l.dataset.el === 'action').map(tier) }
}

module.exports = PL => async () => {
  const page = PL.page
  const at = 'P13Script'
  const SS = '[data-slot="script"] '
  const scr = fs.mkdtempSync(path.join(process.env.TMPDIR || require('os').tmpdir(), 'p13-script-'))
  const { child, port } = await startBackend(path.join(scr, 'exports'))
  await page.exposeFunction('__p13Call', (url, body) => request(port, 'POST', '/call', { url, body })).catch(() => {})
  await page.exposeFunction('__p13Events', () => request(port, 'GET', '/events')).catch(() => {})
  const until = (fn, arg, ms = 8000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true).catch(() => false)
  const frames = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))))
  const pushBefore = PL.pushEvents
  const fix = frameData()
  let n = 0
  const open = async (size, text) => {
    const PROJECT = { project_id: 'prj_' + 'abcdef0123'[n++].repeat(32), name: 'Characters', revision: 1 }
    const reset = await request(port, 'POST', '/reset', { project_id: PROJECT.project_id, fountain: text })
    await setSize(PL, size)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'script' })
    PL.shootLive = false
    PL.pushEvents = true
    await PL.install('full', { before: [seedScript(fix), FRAME_FAKE, P13_SCRIPT] })
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 720 + Math.floor(Math.random() * 1000) }) }, PROJECT)
    await until(s => Boolean(document.querySelector(s + '[data-testid="script-page"] .cm-content .cm-line')), SS, 12000)
    await until(() => { const b = window.__fm && window.__fm.bridge.states; const l = b && b[b.length - 1]; return Boolean(l && l.script && l.script.state === 'ready') }, null)
    await frames()
    return { reset, PROJECT }
  }
  const read = () => request(port, 'POST', '/call', { url: '/projects/script/read', body: { view: 'structured' } }).then(r => r.body)
  try {
    // ---- 1. The character tier on the artist's script, no hand step.
    for (const mode of ['dark', 'light']) {
      const { reset } = await open({ tag: 'real-' + mode, w: 1600, h: 1000, frame: { w: 1600, h: 1000 } }, REAL)
      await theme(page, mode)
      // The artist's scene 3 (HERR VOSSEN and MARLEN talk): the row jumps the sheet to it.
      const st = (await read()).state
      const three = reset.ids.find(id => st.scenes[id].text.startsWith('INT. BOOTSVERLEIH, KESSEL - TAG 1, MORGEN'))
      await page.click(SS + `[data-testid="script-scene"][data-id="${three}"]`)
      await until(s => document.querySelectorAll(s + '.cm-content .cm-line[data-el="character"]').length > 0, SS)
      await frames()
      const t = await page.evaluate(TIERS, SS)
      const cueOk = t.cues.length > 0 && t.cues.every(c => c.w >= 600 && c.a === 1)
      const actOk = t.action.length > 0 && t.action.every(a => a.w <= 400)
      PL.step(cueOk && actOk, `${at} characters (${mode}): every cue on the artist's sheet has the character tier (weight >= 600, opaque ink) and action stays 400 ${JSON.stringify({ cues: t.cues.slice(0, 4), n: t.cues.length, action: t.action.slice(0, 2) })}`)
      await PL.shot(`p13-script-cues-1600-${mode}`)
    }
    // ---- 1b. Caps introductions in action, marked once, read by Hermes.
    await open({ tag: 'intro', w: 1600, h: 1000, frame: { w: 1600, h: 1000 } }, INTRO)
    await theme(page, 'dark')
    await until(s => document.querySelectorAll(s + '.sp-intro').length > 0, SS)
    const marks = await page.evaluate(s => [...document.querySelectorAll(s + '.sp-intro')].map(e => ({ name: e.dataset.character, text: e.textContent, w: Number(getComputedStyle(e).fontWeight), el: e.closest('.cm-line').dataset.el })), SS)
    const names = marks.map(m => m.name)
    PL.step(JSON.stringify(names) === JSON.stringify(['MARA', 'JONAS', 'OLD PETE']) && marks.every(m => m.text === m.name && m.w >= 600 && m.el === 'action'),
      `${at} characters: each caps introduction in action is marked once (MARA, JONAS, OLD PETE; the later "MARA watches" and the heading/transition never) ${JSON.stringify(marks)}`)
    const derived = (await read()).derived.characters
    const pete = derived.find(c => c.name === 'OLD PETE')
    PL.step(Boolean(pete) && pete.introduced && Array.isArray(pete.speaks) && pete.speaks.length === 0 && derived.every(c => Array.isArray(c.speaks)),
      `${at} characters: Hermes reads derived.characters with speaks/introduced (OLD PETE introduced, never speaks) ${JSON.stringify(derived)}`)
    await PL.shot('p13-script-intro-1600-dark')
    // ---- 2a. In this scene = speakers + caps introductions (SCR-058): the quay scene names OLD PETE (introduced there,
    // never speaks); MARA only watches there in caps after her introduction in scene 1, so she is not a chip of it.
    {
      const ids = (await read()).state.order.filter(x => typeof x === 'string')
      await page.click(SS + `[data-testid="script-scene"][data-id="${ids[1]}"]`)
      await until(([s, i]) => { const b = document.querySelector(s + `[data-testid="script-scene"][data-id="${i}"]`); return Boolean(b && b.getAttribute('aria-current') === 'true') }, [SS, ids[1]])
      await frames()
      const quay = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="script-names"] .fss2-name[data-kind="character"]')].map(e => e.dataset.name), SS)
      PL.step(JSON.stringify(quay) === JSON.stringify(['OLD PETE']), `${at} in this scene: the quay scene names the character introduced there in caps (OLD PETE), not a later caps mention ${JSON.stringify(quay)}`)
    }
    // ---- 2. In this scene: the artist's scene 3 and the preamble.
    for (const W of [1600, 840]) {
      const { reset } = await open({ tag: 'insp-' + W, w: W, h: 1000, frame: { w: W, h: 1000 } }, REAL)
      await theme(page, 'dark')
      const state = (await read()).state
      const sid = reset.ids.find(id => state.scenes[id].text.startsWith('INT. BOOTSVERLEIH, KESSEL - TAG 1, MORGEN'))
      const pre = reset.ids[0]
      const chips = async id => {
        const row = SS + `[data-testid="script-scene"][data-id="${id}"]`
        // <= 900 px the scene list is a drawer (decision 15): open it with the bar's Scenes button.
        const visible = await page.evaluate(r => { const b = document.querySelector(r); return Boolean(b && b.getClientRects().length && b.getBoundingClientRect().width > 0) }, row)
        if (!visible) { await page.click(SS + '[data-testid="script-show-scenes"]'); await until(r => { const b = document.querySelector(r); return Boolean(b && b.getClientRects().length && b.getBoundingClientRect().width > 0) }, row) }
        await page.click(row)
        await until(([s, i]) => { const b = document.querySelector(s + `[data-testid="script-scene"][data-id="${i}"]`); return Boolean(b && b.getAttribute('aria-current') === 'true') }, [SS, id])
        await frames()
        return page.evaluate(s => ({
          label: [...document.querySelectorAll(s + '[data-testid="script-inspector"] .fw-sec-t')].map(e => e.textContent), // w16-scr: FwSection titles
          chips: [...document.querySelectorAll(s + '[data-testid="script-names"] .fss2-name')].map(e => ({ name: e.dataset.name, kind: e.dataset.kind }))
        }), SS)
      }
      const three = await chips(sid)
      const who = three.chips.filter(c => c.kind === 'character').map(c => c.name)
      PL.step(JSON.stringify(who.slice().sort()) === JSON.stringify(['BIRGIT', 'HERR VOSSEN', 'MARLEN']) && three.label.includes('In this scene') && three.chips.some(c => c.kind === 'place'),
        `${at} in this scene (${W}): the artist's scene 3 names MARLEN, HERR VOSSEN, BIRGIT, then the place ${JSON.stringify(three)}`)
      await PL.shot(`p13-script-inscene-${W}-dark`)
      const preamble = await chips(pre)
      PL.step(!preamble.label.includes('In this scene') && preamble.chips.length === 0, `${at} in this scene (${W}): the preamble shows no label and no chip ${JSON.stringify(preamble)}`)
    }
    // ---- 3. Hermes did: a verb write by Hermes, then an agent bridge edit.
    for (const W of [1600, 840]) {
      const { reset } = await open({ tag: 'hermes-' + W, w: W, h: 1000, frame: { w: W, h: 1000 } }, INTRO)
      await theme(page, 'dark')
      const r0 = await read()
      const sid = reset.ids[1]
      const was = r0.state.scenes[sid].text
      const hw = (await request(port, 'POST', '/call', { url: '/projects/script/scene/write', body: { by: 'hermes', scene: sid, text: was.replace('coils a rope', 'mends a net'), expected_revision: r0.revision } })).body
      const t0 = Date.now()
      await page.evaluate(() => window.__p13Emit())
      const seen = await until(s => Boolean(document.querySelector(s + '[data-testid="script-hermes"]')), SS, 4000)
      const ms = Date.now() - t0
      await frames()
      const line = await page.evaluate(s => { const e = document.querySelector(s + '[data-testid="script-hermes-text"]'); const u = document.querySelector(s + '[data-testid="script-hermes-undo-all"]'), x = document.querySelector(s + '[data-testid="script-hermes-accept-all"]'); return e && { text: e.textContent, undo: Boolean(u && u.getClientRects().length), dismiss: Boolean(x && x.getClientRects().length), r: (() => { const r = e.closest('[data-testid="script-hermes"]').getBoundingClientRect(); return [r.left, r.right, r.top, r.bottom] })() } }, SS)
      PL.step(Boolean(hw.saved) && seen && ms <= 1000 && Boolean(line) && /^Hermes \d\d:\d\d · Scene 2 · 1 change$/.test(line.text) && line.undo && line.dismiss,
        `${at} hermes did (${W}): a Hermes scene_write shows within 1 s (${ms} ms) "Hermes hh:mm · write scene: before → after" with Undo and Dismiss ${JSON.stringify(line)}`)
      const bridge = await until(() => { const b = window.__fm && window.__fm.bridge.states; const l = b && b[b.length - 1]; return Boolean(l && l.script && l.script.hermes_did) }, null, 3000)
      const pub = await page.evaluate(() => { const b = window.__fm.bridge.states; return b[b.length - 1] })
      const valid = await request(port, 'POST', '/py', { fn: 'bridge_state', state: { schema: 'studio.suite-ui-state/1', ...pub } })
      PL.step(bridge && valid.ok === true && pub.script.hermes_did.label === 'write scene' && pub.script.hermes_did.before === 'coils a rope.' && pub.script.hermes_did.after === 'mends a net.' && pub.script.hermes_did.changes.length === 1,
        `${at} hermes did (${W}): Hermes reads the entry in the published state, suite_bridge accepts it ${JSON.stringify({ did: pub.script && pub.script.hermes_did, error: valid.error || '' })}`)
      await PL.shot(`p13-script-hermes-${W}-dark`)
      await page.click(SS + '[data-testid="script-hermes-undo-all"]')
      const gone = await until(s => !document.querySelector(s + '[data-testid="script-hermes"]'), SS)
      await until(s => document.querySelector(s + '.cm-content').textContent.includes('coils a rope'), SS)
      const back = await read()
      const onPage = await page.evaluate(s => document.querySelector(s + '.cm-content').textContent, SS)
      PL.step(gone && back.state.scenes[sid].text === was && onPage.includes('coils a rope') && !onPage.includes('mends a net'),
        `${at} hermes did (${W}): Undo restores the scene text on the page and in the backend ${JSON.stringify({ gone, stored: back.state.scenes[sid].text.slice(0, 80), revision: back.revision })}`)
      if (W !== 1600) continue
      // An agent bridge edit (continuo_suite_action script_replace) -> its entry; script_hermes_undo -> the old text.
      const agent = async (action, payload) => page.evaluate(async ([a, p]) => {
        const B = window.__fm.bridge
        const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
        const now = Date.now() / 1000
        B.pending.push({ schema: 'studio.suite-ui-action/1', action_id: id, window_id: B.window, action: a, payload: p, created_at: now, expires_at: now + 30 })
        window.__emit('bridge.action', { surface: 'suite', window_id: B.window, action_id: id })
        return new Promise(resolve => { const tick = () => { const k = B.acks.find(x => x.action_id === id); if (k) resolve(k.ack); else requestAnimationFrame(tick) }; tick() })
      }, [action, payload])
      const vr = await request(port, 'POST', '/py', { fn: 'bridge_action', action: 'script_hermes_undo', payload: {} })
      const vd = await request(port, 'POST', '/py', { fn: 'bridge_action', action: 'script_hermes_dismiss', payload: {} })
      const vbad = await request(port, 'POST', '/py', { fn: 'bridge_action', action: 'script_hermes_undo', payload: { revision: 1 } })
      PL.step(vr.ok && vd.ok && !vbad.ok, `${at} hermes did: suite_bridge allows script_hermes_undo / script_hermes_dismiss without payload and refuses extra keys ${JSON.stringify([vr, vd, vbad])}`)
      await page.click(SS + '.cm-content')
      // Find/Replace as the panel does it: the first Replace selects the match, the next one replaces it.
      const a0 = await agent('script_find_next', { query: 'files papers' })
      const a1 = await agent('script_replace', { query: 'files papers', replacement: 'sorts the mail' })
      const t1 = Date.now()
      const seen2 = await until(s => { const e = document.querySelector(s + '[data-testid="script-hermes-text"]'); return Boolean(e && /Scene 1 · 1 change/.test(e.textContent)) }, SS, 3000)
      const ms2 = Date.now() - t1
      const text2 = await page.evaluate(s => (document.querySelector(s + '[data-testid="script-hermes-text"]') || {}).textContent || '', SS)
      // The page publishes the entry after it drew the line (an effect): wait for that signal before reading it.
      await until(() => { const b = window.__fm.bridge.states; const d = b[b.length - 1].script.hermes_did; return Boolean(d && d.after === 'sorts the mail.') }, null, 3000)
      PL.step(Boolean(a0 && a0.ok) && Boolean(a1 && a1.ok) && seen2 && ms2 <= 1000 && /^Hermes \d\d:\d\d · Scene 1 · 1 change$/.test(text2) && await page.evaluate(() => { const b = window.__fm.bridge.states; const d = b[b.length - 1].script.hermes_did; return Boolean(d && d.before === 'files papers.' && d.after === 'sorts the mail.') }), `${at} hermes did: the agent's script_replace shows within 1 s (${ms2} ms) ${JSON.stringify({ ack: a1, text: text2 })}`)
      await PL.shot('p13-script-hermes-agent-1600-dark')
      const a2 = await agent('script_hermes_undo', {})
      await until(s => document.querySelector(s + '.cm-content').textContent.includes('files papers') && !document.querySelector(s + '[data-testid="script-hermes"]'), SS)
      // The undone text is saved (the agent's undo flushes the autosave): wait for the stored scene.
      await until(() => window.__p13.calls.some(c => c.url === '/projects/script/scene/write' && /files papers/.test(String(c.body.text || ''))), null)
      const stored = (await read()).state.scenes[reset.ids[0]].text
      const pg = await page.evaluate(s => document.querySelector(s + '.cm-content').textContent, SS)
      PL.step(Boolean(a2 && a2.ok) && pg.includes('files papers') && !pg.includes('sorts the mail') && stored.includes('files papers') && !stored.includes('sorts the mail'),
        `${at} hermes did: the agent's script_hermes_undo restores the text (page and saved) ${JSON.stringify({ ack: a2, stored: stored.slice(0, 60) })}`)
      const a3 = await agent('script_hermes_dismiss', {})
      PL.step(Boolean(a3) && a3.ok === false && a3.reason_code === 'script_hermes_nothing', `${at} hermes did: dismiss with no entry is refused with a reason code ${JSON.stringify(a3)}`)
    }
  } finally {
    await page.evaluate(() => (window.__p13Drain ? window.__p13Drain() : true)).catch(() => null)
    PL.pushEvents = pushBefore
    PL.frame = null
    child.kill()
  }
}
