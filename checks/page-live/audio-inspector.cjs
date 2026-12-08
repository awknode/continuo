'use strict'
// Film Suite page-live section W17Ainsp (run alone with --only W17Ainsp): lane w17-ainsp, the Audio inspector on the
// Tafel 4 grammar after D-2 Tafel 2 (the approved Audio board 2a, kit tafel2-kit variants-d2.js
// D2.s2a `songSecs`; DESIGN.md §2 Inspector; reference: the Image inspector's ✕ and Ctrl+[).
// Item 1 (GEM-088 Audio, AUD-077): one 36 px tab row Song · History with the Hide ✕; the sections in the order of
// D2.s2a (Analysis, Tempo, Meter, Bar 1, Markers, Stems, Song map); the footer holds the Source select and Use in Cut
// (36 px); assertInspector holds at 1600 and 1024, dark and light. ✕, Ctrl+[ and Hermes' set_inspector hide it, the
// bar button and Ctrl+[ bring it back, the work column widens, the state survives a page switch and Hermes reads it in
// music.inspector.
// Item 2 (AUD-009 superseded by charta audio decision 14, AUD-051): Tempo, Meter and Bar 1 are their own sections with
// their values in the head; there is no Save / Discard; a typed BPM is stored without any click (the stored
// /music/interpretation read back from the fake store), Undo restores it, a Hermes set_meter stores the same body as
// the hand's meter select, exactly one unsure mark at the tempo, selected segment values reach AA (look A).
// Every wait waits for a signal (DOM state, published bridge state, the end of CSS transitions).
const { assertInspector } = require('../lib/design-grammar.cjs')

module.exports = PL => async () => {
  const page = PL.page
  const SH = '[data-slot="shoot"] '
  const INSP = SH + '[data-testid="fmu-aside"]'
  const THEMES = require('./music-themes.cjs')
  const paint = mode => page.evaluate(vars => { let st = document.getElementById('music-theme'); if (!vars) { if (st) st.remove(); return } if (!st) { st = document.createElement('style'); st.id = 'music-theme'; document.head.appendChild(st) } st.textContent = ':root{' + Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';') + '}' }, mode === 'light' ? THEMES.light : null)
  const settled = () => page.waitForFunction(() => !document.getAnimations().some(a => a.playState === 'running'), null, { timeout: 5000 })
  const boot = async (vp, hook) => {
    PL.frame = null
    await page.setViewportSize(vp)
    await page.evaluate(() => { if (window.__storage) { for (const k of Object.keys(window.__storage)) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'shoot'; window.__storage['filmSuite.page.jobsOpen'] = false } })
    PL.shootLive = true
    PL.savedStorage = { 'filmSuite.page.module': 'shoot', 'filmSuite.page.jobsOpen': false }
    await PL.install('full')
    // The tempo map fakes (as p13-audio): Tempo & meter reads the song's timing, so the Tempo section has its editor.
    await page.evaluate(() => { window.__fake.tm = { calls: [], by: {}, conflict: false } })
    // Changed by w39-regress (fixture, not an assertion): the core fake's /music/map/resolve answers one fixed 5 s grid
    // (bars 0, 2, 4) for every song. Since 71de1ed4 (w34-fix item 2, AUD-155 rest) the page numbers the Bars lane from the
    // resolved map's bars, so that grid replaced this song's own bars. The real resolver gives a detected-beats map with
    // a fixed 4/4 bars on the song's own beats (music_core/resolver.py; in this fixture every 4th beat = its downbeats); the fake now answers that
    // while the artist stored no interpretation of the track.
    await page.evaluate(() => { const base = window.fakeRest, LONG = 'b'.repeat(64)
      window.fakeRest = async (url, opts = {}) => { const out = await base(url, opts), b = opts.body || {}
        const stored = window.__fake.tm && window.__fake.tm.by[b.track_sha256]
        if (url === '/music/map/resolve' && b.track_sha256 === LONG && out && out.map && !(stored && stored.exists)) return { ...out, map: { ...out.map, beats: Array.from({ length: 59 }, (_, i) => (i + 1) * 0.5), downbeats: Array.from({ length: 15 }, (_, i) => i * 2), bars: Array.from({ length: 15 }, (_, i) => i * 2) } }
        return out } })
    if (hook) await page.evaluate(hook)
    await PL.decideNoProject()
    await page.click('[data-seg="music"]')
    await page.waitForSelector(SH + '[data-testid="fmu"]')
    await page.evaluate(() => { window.hermesDesktop.selectPaths = async () => ['C:/music/long-song.wav'] })
    await require('./audio-edit-open-song.cjs')(page, SH)
    await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="mpro"]'); return e && e.dataset.analysis === 'done' && document.querySelector(s + '[data-testid="mpro-canvas"]') }, SH, { timeout: 15000 })
    // Signal (base and head alike): the timing editor has read the song's timing (its BPM field is there).
    await page.waitForFunction(s => Boolean(document.querySelector(s + '[data-testid="fmu-aside"] input[aria-label="BPM in beats per minute"]')), SH, { timeout: 15000 })
    await settled()
  }
  const read = () => page.evaluate(s => {
    const q = x => document.querySelector(s + x), qa = x => [...document.querySelectorAll(s + x)]
    const vis = e => Boolean(e && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden')
    const insp = q('[data-testid="fmu-aside"]'), work = q('[data-testid="mpro-col"]'), row = q('[data-testid="aud-insp-tabs"]')
    const hide = q('[data-testid="aud-insp-hide"]'), go = q('[data-testid="aud-use-in-cut"]'), src = q('[data-testid="aud-use-source"]')
    const foot = q('[data-testid="aud-insp-foot"]')
    const rr = row && row.getBoundingClientRect(), hb = hide && hide.getBoundingClientRect()
    const primaries = [...document.querySelectorAll(s + '[data-testid="fmu"] button')].filter(vis).filter(b => {
      const cs = getComputedStyle(b), accent = getComputedStyle(document.documentElement).getPropertyValue('--ui-accent').trim()
      return b.classList.contains('fw-btn-primary') || b.getAttribute('data-primary') === 'true' || (accent && cs.backgroundColor === accent)
    }).map(b => b.getAttribute('data-testid') || b.textContent.trim())
    return {
      shown: vis(insp), tabs: insp ? [...insp.querySelectorAll('[role=tab]')].filter(vis).map(t => `${t.textContent}${t.getAttribute('aria-selected') === 'true' ? '*' : ''}`) : [],
      rowH: rr ? Math.round(rr.height) : null,
      hideInRow: Boolean(hb && rr && hb.top >= rr.top - 0.5 && hb.bottom <= rr.bottom + 0.5 && rr.right - hb.right < 12),
      sections: insp ? [...insp.querySelectorAll('.fw-sec')].filter(vis).map(e => e.getAttribute('data-blk')) : [],
      icons: insp ? [...insp.querySelectorAll('.fw-sec-h')].filter(vis).map(h => Boolean(h.querySelector('.fw-sec-ic'))) : [],
      footGo: Boolean(foot && go && foot.contains(go)), footSrc: Boolean(foot && src && foot.contains(src)), goH: go ? Math.round(go.getBoundingClientRect().height) : null,
      footBottom: foot && insp ? Math.round(insp.getBoundingClientRect().bottom - foot.getBoundingClientRect().bottom) : null,
      primaries,
      workW: work ? Math.round(work.getBoundingClientRect().width) : null,
      showBtn: vis(q('[data-testid="aud-insp-show"]')), showInBar: Boolean(q('[data-testid="fmu-controls"] [data-testid="aud-insp-show"]')),
      oldTabs: ['aud-insp-tab-timing', 'aud-insp-tab-stems'].filter(id => q(`[data-testid="${id}"]`)),
      // The stand-in Analysis row and the Beat This! box live inside the Analysis section now.
      analysisIn: Boolean(q('[data-blk="analysis"] [data-testid="mpro-analyse-box"]')) && Boolean(q('[data-blk="analysis"] [data-testid="mpro-engine"]')),
      engineGroup: (() => { const e = q('[data-blk="analysis"] [data-testid="mpro-engine"] optgroup'); return e ? e.label : null })()
    }
  }, SH)
  const state = () => page.evaluate(() => { const M = window.__fake.music; const last = M && M.states[M.states.length - 1]; return last && last.music ? last.music.inspector || null : null })
  const stateIs = open => page.waitForFunction(o => { const M = window.__fake.music; const last = M && M.states[M.states.length - 1]; return Boolean(last && last.music && last.music.inspector && last.music.inspector.open === o) }, open, { timeout: 8000 }).then(() => true, () => false)
  const shownIs = open => page.waitForFunction(([s, o]) => { const e = document.querySelector(s + '[data-testid="fmu-aside"]'); return Boolean(e && e.getClientRects().length) === o }, [SH, open], { timeout: 5000 }).then(() => true, () => false)
  const sendAction = (action, payload) => page.evaluate(([action, payload]) => {
    const M = window.__fake.music, last = M.states[M.states.length - 1], W = [...M.windows], win = W[W.length - 1]
    const id = 'act_' + Math.random().toString(16).slice(2).padEnd(32, '0').slice(0, 32)
    window.__fake.musicActions = window.__fake.musicActions || { queue: [], acks: [] }
    window.__fake.musicActions.queue.push({ schema: 'studio.music-ui-action/1', window_id: win, action_id: id, action, payload, context_epoch: last.context_epoch, created_at: Date.now() / 1000 })
    if (!window.__fake.musicActionsHooked) { window.__fake.musicActionsHooked = true; const prev = window.fakeRest
      window.fakeRest = async (url, opts = {}) => { const A = window.__fake.musicActions
        if (url === '/music/bridge/actions') { const out = A.queue.splice(0); return { ok: true, actions: out } }
        if (url === '/music/bridge/ack') { A.acks.push(opts.body); return { ok: true } }
        return prev(url, opts) } }
    return id
  }, [action, payload])
  const ackOf = id => page.waitForFunction(i => (window.__fake.musicActions.acks || []).some(a => a.action_id === i), id, { timeout: 8000 })
    .then(() => page.evaluate(i => window.__fake.musicActions.acks.find(a => a.action_id === i).ack, id), () => null)

  // A section opens by its header (the head value stays; signal: the body is there).
  // A missing section is a failed step (the base has none), never a thrown click.
  const openSec = async id => {
    if (await page.$(SH + `[data-blk="${id}"] .fw-sec-b`)) return true
    const head = await page.$(SH + `[data-blk="${id}"] .fw-sec-h`)
    if (!head) { PL.step(false, `W17A: section ${id} exists to open`); return false }
    await head.click(); await page.waitForSelector(SH + `[data-blk="${id}"] .fw-sec-b`, { timeout: 4000 }); return true
  }
  // ---- grammar at 1600 and 1024, dark and light ----
  for (const vp of [{ width: 1600, height: 1000 }, { width: 1024, height: 800 }]) {
    await boot(vp)
    await openSec('analysis')
    for (const mode of ['dark', 'light']) {
      await paint(mode); await settled()
      const at = `W17A-1 ${vp.width} ${mode}`
      const m = await read()
      PL.step(m.shown && JSON.stringify(m.tabs) === JSON.stringify(['Song*', 'History']), `${at}: tab row Song · History, Song selected (${JSON.stringify(m.tabs)})`)
      PL.step(m.rowH === 36 && m.hideInRow, `${at}: tab row 36 px with the Hide ✕ at its right end (row ${m.rowH}, ✕ in row ${m.hideInRow})`)
      // Changed by w24-rest (AUD-066): the Lyrics section (draft / the artist's lines) sits after Markers; same exact list.
      // Design change w35-ui B (not a weakened check): Song map is a row only when the song has a map (this boot has none)
      PL.step(JSON.stringify(m.sections.filter(x => x !== 'map')) === JSON.stringify(['analysis', 'tempo', 'meter', 'bar1', 'markers', 'lyrics', 'stems', 'effects']) && !m.sections.includes('map') && m.icons.every(Boolean), `${at}: sections Analysis · Tempo · Meter · Bar 1 · Markers · Lyrics · Stems · Effects (a saved VST3 chain, below Stems) · Song map, each with its icon (${JSON.stringify(m.sections)})`)
      PL.step(m.analysisIn && m.engineGroup === 'Local', `${at}: the Analysis section holds the model select (group ${m.engineGroup}) and the analyse box`)
      PL.step(m.oldTabs.length === 0, `${at}: no Timing / Stems tabs (${JSON.stringify(m.oldTabs)})`)
      PL.step(m.footGo && m.footSrc && m.goH === 36 && m.footBottom !== null && Math.abs(m.footBottom) <= 1, `${at}: footer pinned at the bottom with Source and Use in Cut 36 px (go ${m.footGo}, src ${m.footSrc}, h ${m.goH}, gap ${m.footBottom})`)
      await assertInspector(PL, page, INSP, `${at} inspector`)
      await PL.shot(`w17-ainsp-insp-${vp.width}-${mode}`)
    }
    await paint('dark')
  }

  // ---- hide / show: ✕, bar button, Ctrl+[, Hermes; the work widens; a page switch keeps it ----
  await boot({ width: 1600, height: 1000 })
  const open0 = await read()
  PL.step(await stateIs(true), `W17A-1 hide: Hermes reads music.inspector open (${JSON.stringify(await state())})`)
  const hasHide = Boolean(await page.$(SH + '[data-testid="aud-insp-hide"]'))
  PL.step(hasHide, 'W17A-1 hide: the Hide ✕ is there')
  if (hasHide) {
    await page.click(SH + '[data-testid="aud-insp-hide"]')
    const hid = await shownIs(false); await settled()
    const closed = await read()
    PL.step(hid && closed.showBtn && closed.showInBar, `W17A-1 hide: ✕ hides the inspector, the bar shows its button (hidden ${hid}, button ${closed.showBtn}, in bar ${closed.showInBar})`)
    PL.step(closed.workW >= open0.workW + 300, `W17A-1 hide: the work column widens (${open0.workW} -> ${closed.workW})`)
    PL.step(await stateIs(false), `W17A-1 hide: Hermes reads music.inspector hidden (${JSON.stringify(await state())})`)
    await page.click('[data-seg="timeline"]')
    await page.waitForFunction(s => !document.querySelector(s + '[data-testid="fmu"]') || !document.querySelector(s + '[data-testid="fmu"]').getClientRects().length, SH, { timeout: 8000 })
    await page.click('[data-seg="music"]')
    await page.waitForSelector(SH + '[data-testid="mpro"]', { timeout: 8000 })
    PL.step(!(await read()).shown, 'W17A-1 hide: the inspector stays hidden across a page switch')
    await PL.shot('w17-ainsp-hidden-1600-dark')
    await page.click(SH + '[data-testid="aud-insp-show"]')
    PL.step(await shownIs(true), 'W17A-1 show: the bar button brings the inspector back')
    await page.evaluate(() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur() })
    await page.keyboard.press('Control+BracketLeft')
    PL.step(await shownIs(false), 'W17A-1 key: Ctrl+[ hides the inspector')
    await page.keyboard.press('Control+BracketLeft')
    PL.step(await shownIs(true), 'W17A-1 key: Ctrl+[ shows it again')
    const h1 = await sendAction('set_inspector', { open: false }); const a1 = await ackOf(h1)
    PL.step(Boolean(a1 && a1.ok) && await shownIs(false) && await stateIs(false), `W17A-1 agent: set_inspector {open:false} hides it like the ✕ (${JSON.stringify(a1 && a1.applied)})`)
    const h2 = await sendAction('set_inspector', { open: true }); const a2 = await ackOf(h2)
    PL.step(Boolean(a2 && a2.ok) && await shownIs(true) && await stateIs(true), `W17A-1 agent: set_inspector {open:true} shows it again (${JSON.stringify(a2 && a2.applied)})`)
    const h3 = await sendAction('set_inspector', { open: 'no' }); const a3 = await ackOf(h3)
    PL.step(Boolean(a3 && a3.ok === false && a3.reason_code === 'audio_inspector_invalid'), `W17A-1 agent: a bad open is refused with a reason code (${JSON.stringify(a3)})`)
    await page.click(SH + '[data-testid="aud-insp-tab-history"]')
    PL.step(await page.waitForFunction(() => { const M = window.__fake.music; const last = M && M.states[M.states.length - 1]; return last && last.music && last.music.inspector && last.music.inspector.tab === 'history' }, null, { timeout: 8000 }).then(() => true, () => false), 'W17A-1 agent: Hermes reads the History tab')
  }

  // ---- item 2: timing edits are stored at once, one undo step, Hermes = hand ----
  await boot({ width: 1600, height: 1000 })
  const stored = () => page.evaluate(() => { const by = (window.__fake.tm || {}).by || {}; const k = Object.keys(by)[0]; return k ? { revision: by[k].revision, body: by[k].body } : null })
  const storedWhen = (fn, arg) => page.waitForFunction(([src, a]) => { const by = (window.__fake.tm || {}).by || {}; const k = Object.keys(by)[0]; if (!k) return false; return new Function('b', 'a', 'return ' + src)(by[k].body, a) }, [fn, arg], { timeout: 8000 }).then(() => true, () => false)
  const t2 = await page.evaluate(s => {
    const q = x => document.querySelector(s + x), qa = x => [...document.querySelectorAll(s + x)]
    const vis = e => Boolean(e && e.getClientRects().length)
    const insp = q('[data-testid="fmu-aside"]')
    const txt = insp ? insp.innerText : ''
    return {
      save: qa('[data-testid="fmu-aside"] button').filter(vis).filter(b => /^(Save|Discard changes)$/.test((b.getAttribute('aria-label') || b.textContent || '').trim())).map(b => b.getAttribute('aria-label') || b.textContent),
      unsure: (txt.match(/\bunsure\b/gi) || []).length + qa('[data-testid="fmu-aside"] [data-testid="mti-unsure"]').filter(vis).length,
      meterV: (q('[data-testid="aud-sec-meter-v"]') || {}).textContent || '', barV: (q('[data-testid="aud-sec-bar1-v"]') || {}).textContent || '', tempoV: (q('[data-testid="aud-sec-tempo-v"]') || {}).textContent || '',
      bpmField: Boolean(q('[data-blk="tempo"] input[aria-label="BPM in beats per minute"]')), bpmUnit: ((q('[data-blk="tempo"] .fw-num') || {}).textContent || '').trim(),
      tempoMode: Boolean(q('[data-blk="tempo"] select[aria-label="Tempo mode"]')), beat: Boolean(q('[data-blk="tempo"] select[aria-label="Beat unit"]')), more: Boolean(q('[data-blk="tempo"] [data-testid="mti-more"]')),
      oldCard: vis(q('[data-testid="fmu-timing"]'))
    }
  }, SH)
  PL.step(t2.save.length === 0 && !t2.oldCard, `W17A-2: no Save / Discard and no old Tempo & meter card in the inspector (${JSON.stringify(t2.save)}, card ${t2.oldCard})`)
  PL.step(t2.tempoMode && t2.bpmField && /BPM/.test(t2.bpmUnit) && t2.beat && t2.more, `W17A-2: Tempo holds Mode select, BPM field with its unit and steppers, Beat select, ×½ ×2 + More (${JSON.stringify(t2)})`)
  PL.step(t2.unsure === 1, `W17A-2: exactly one unsure mark at the tempo (${t2.unsure})`)
  PL.step((t2.unsure === 1 ? t2.tempoV === '120? BPM' : /^120(\.0)? BPM$/.test(t2.tempoV)) && /^\d+\/\d+$/ /* Changed by w18-aedit2 (owner 21:06: w18-aedit b73d9ef2 moved the tempo's unsure mark into the inspector Tempo head; with the one unsure mark the head reads exactly "120? BPM") */.test(t2.meterV) && /^\d+:\d\d\.\d{3}$/.test(t2.barV), `W17A-2: head values Tempo "${t2.tempoV}", Meter "${t2.meterV}", Bar 1 "${t2.barV}" (m:ss.mmm)`)
  const before = await stored()
  await page.fill(SH + '[data-testid="fmu-aside"] input[aria-label="BPM in beats per minute"]', '128')
  const typedStored = await storedWhen("b && b.tempo && b.tempo.mode === 'fixed' && b.tempo.bpm === 128")
  PL.step(typedStored, `W17A-2: typing 128 BPM is stored without a Save click (before ${JSON.stringify(before && before.body && before.body.tempo)}, now ${JSON.stringify(((await stored()) || {}).body?.tempo)})`)
  const undoTitle = await page.getAttribute(SH + '[data-testid="aud-undo-b"]', 'title').catch(() => '')
  PL.step(/Tempo 128 BPM/.test(undoTitle || ''), `W17A-2: the bar's Undo names the edit ("${undoTitle}")`)
  await page.click(SH + '[data-testid="aud-undo-b"]')
  PL.step(await storedWhen("b && b.tempo && b.tempo.mode !== 'fixed'"), `W17A-2: Undo stores the tempo before the edit (${JSON.stringify(((await stored()) || {}).body?.tempo)})`)
  await page.click(SH + '[data-testid="aud-insp-tab-history"]')
  const hist = await page.evaluate(s => (document.querySelector(s + '[data-testid="aud-insp-history"]') || {}).innerText || '', SH)
  PL.step(/Tempo 128 BPM/.test(hist) && /Undo · Tempo 128 BPM/.test(hist), `W17A-2: History names the edit and its undo (${JSON.stringify(hist.slice(0, 160))})`)
  await page.click(SH + (await page.$(SH + '[data-testid="aud-insp-tab-song"]') ? '[data-testid="aud-insp-tab-song"]' : '[data-testid="aud-insp-tab-timing"]'))
  // Hand: the meter select (3 beats per bar); Hermes: set_meter 3. Both store the same meter body.
  const meterSel = (await openSec('meter')) ? SH + '[data-blk="meter"] select[aria-label="Beats per bar"]' : SH + 'select[aria-label="Beats per bar"]'
  await page.selectOption(meterSel, '3')
  const handOk = await storedWhen("b && b.meter && b.meter.mode === 'fixed' && b.meter.numerator === 3")
  const hand = ((await stored()) || {}).body
  PL.step(handOk, `W17A-2: the hand's meter 3 is stored at once (${JSON.stringify(hand && hand.meter)})`)
  await page.click(SH + '[data-testid="aud-undo-b"]')
  PL.step(await storedWhen("b && b.meter && b.meter.numerator !== 3"), 'W17A-2: Undo takes the meter back')
  const hm = await sendAction('set_meter', { beats_per_bar: 3 }); const ackM = await ackOf(hm)
  const agentOk = await storedWhen("b && b.meter && b.meter.mode === 'fixed' && b.meter.numerator === 3")
  const agent = ((await stored()) || {}).body
  PL.step(Boolean(ackM && ackM.ok) && agentOk && JSON.stringify(agent.meter) === JSON.stringify(hand.meter), `W17A-2: Hermes set_meter 3 stores the same meter as the hand (${JSON.stringify(agent && agent.meter)} = ${JSON.stringify(hand && hand.meter)})`)
  const undoAgent = await page.getAttribute(SH + '[data-testid="aud-undo-b"]', 'title').catch(() => '')
  PL.step(/Meter 3\/4/.test(undoAgent || ''), `W17A-2: Hermes' edit is one undo step too ("${undoAgent}")`)
  // AUD-051: the selected segment value reads AA (look A: neutral fill, text primary), dark and light.
  for (const mode of ['dark', 'light']) {
    await paint(mode); await settled()
    const aa = await page.evaluate(s => {
      const parse = c => { const m = String(c).match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 } }
      const over = (top, bot) => ({ r: top.r * top.a + bot.r * (1 - top.a), g: top.g * top.a + bot.g * (1 - top.a), b: top.b * top.a + bot.b * (1 - top.a), a: 1 })
      const ground = e => { const stack = []; for (let p = e; p; p = p.parentElement) { const c = parse(getComputedStyle(p).backgroundColor); if (c && c.a > 0) { stack.push(c); if (c.a >= 1) break } } let acc = { r: 255, g: 255, b: 255, a: 1 }; if (stack.length && stack[stack.length - 1].a >= 1) acc = stack.pop(); while (stack.length) acc = over(stack.pop(), acc); return acc }
      const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b) }
      return [...document.querySelectorAll(s + '[data-testid="fmu-aside"] .fw-seg button[aria-pressed="true"]')].filter(b => b.getClientRects().length).map(b => {
        const bg = ground(b), fg = over(parse(getComputedStyle(b).color), bg), L1 = lum(fg), L2 = lum(bg)
        return { t: b.textContent.trim(), ratio: Math.round(((Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05)) * 100) / 100 }
      })
    }, SH)
    PL.step(aa.length >= 1 && aa.every(x => x.ratio >= 4.5), `W17A-2 ${mode}: selected segment values reach AA (${JSON.stringify(aa)})`)
  }
  // ---- w17-ainspb item 2: every value whole, one format (owner review of the song-a bench sheet; DESIGN "Time in text":
  // Audio writes m:ss.mmm; Tafel 4 inspector grammar: a value field shows its whole value next to unit and steppers).
  // Measured from the DOM: the text a control shows (value or placeholder) against the room its box gives it.
  const whole = () => page.evaluate(s => {
    const q = x => document.querySelector(s + x), qa = x => [...document.querySelectorAll(s + x)]
    const vis = e => Boolean(e && e.getClientRects().length)
    const cv = document.createElement('canvas').getContext('2d')
    const room = e => { const cs = getComputedStyle(e); return e.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) }
    const need = (e, t) => { const cs = getComputedStyle(e); cv.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; return Math.ceil(cv.measureText(t).width) }
    const field = sel => { const i = q(sel); if (!vis(i)) return null; const t = i.value || i.placeholder || ''; const box = i.closest('.fw-num'), ir = i.getBoundingClientRect()
      const parts = box ? [...box.children].filter(c => c !== i && vis(c)).map(c => c.getBoundingClientRect()) : []
      return { t, need: need(i, t), room: Math.floor(room(i)), overlap: parts.some(r => r.left < ir.right - 0.5 && r.right > ir.left + 0.5), boxClip: box ? box.scrollWidth > box.clientWidth + 1 : false, unit: box && box.querySelector('.fw-num-u') ? box.querySelector('.fw-num-u').textContent : null } }
    const segBox = q('[data-blk="meter"] .fw-seg'), segCtl = segBox && segBox.parentElement
    const segs = qa('[data-blk="meter"] .fw-seg button').filter(vis).map(b => { const r = document.createRange(); r.selectNodeContents(b); return { t: b.textContent, tip: b.title, aria: b.getAttribute('aria-label'), need: Math.ceil(r.getBoundingClientRect().width), room: Math.floor(room(b)) + 1, sw: b.scrollWidth, cw: b.clientWidth } })
    const bh = q('[data-blk="tempo"] button[aria-label="Beat here"]'), row = bh && bh.closest('.fw-prow'), sib = row ? qa('[data-blk="tempo"] .fw-btn-icon').filter(vis).filter(b => b !== bh) : [] // the section's other icon buttons (Reset, More)
    const svg = bh && bh.querySelector('svg')
    const marks = qa('[data-testid="fmu-aside"] *').filter(vis).filter(e => e.children.length === 0 && e.textContent.trim() === '?')
    const opts = qa('[data-testid="fmu-aside"] select').filter(vis).map(e => (e.options[e.selectedIndex] || {}).textContent || '').filter(t => t.trim() === '?')
    return {
      bpm: field('[data-blk="tempo"] input[aria-label="BPM in beats per minute"]'),
      segs, segW: segBox ? [Math.round(segBox.getBoundingClientRect().width), Math.round(segCtl.getBoundingClientRect().width), segCtl.className] : null,
      tempoV: (q('[data-testid="aud-sec-tempo-v"]') || {}).textContent || '', barV: (q('[data-testid="aud-sec-bar1-v"]') || {}).textContent || '', bar: field('[data-blk="bar1"] input[aria-label^="Bar 1 song time"]'),
      beatHere: bh ? { w: Math.round(bh.getBoundingClientRect().width), h: Math.round(bh.getBoundingClientRect().height), title: bh.title, svgHtml: svg ? svg.innerHTML : '', ink: svg ? (() => { const els = [...svg.children].filter(c => c.getAttribute('opacity') === null && typeof c.getBBox === 'function').map(c => c.getBBox()); if (!els.length) return 0; return Math.round((Math.max(...els.map(b => b.x + b.width)) - Math.min(...els.map(b => b.x))) * 10) / 10 })() : 0, svgW: svg ? Math.round(svg.getBoundingClientRect().width) : 0, text: bh.textContent.trim(), sib: sib.map(b => ({ w: Math.round(b.getBoundingClientRect().width), h: Math.round(b.getBoundingClientRect().height) })) } : null,
      marks: marks.map(e => ({ tag: e.tagName, title: e.title || (e.parentElement && e.parentElement.title) || '', testid: e.getAttribute('data-testid') })), selQ: opts.length,
      words: ((q('[data-testid="fmu-aside"]') || {}).innerText || '').match(/\bunsure\b/gi) || []
    }
  }, SH)
  const ICONS = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'desktop', 'film-suite', 'src', 'shared', 'ui', 'icons.js'), 'utf8')
  // Each FW_ICONS entry as its list of path d's (the DOM writes <path></path>, the source <path/>).
  const ICON_DS = [...ICONS.matchAll(/^\s*"[\w-]+":"(.*)",?\s*$/gm)].map(x => (x[1].replace(/\\"/g, '"').match(/ d="[^"]+"/g) || []).join(''))
  // ---- AUD-130 (maintainer review, item 2): the selected segment of every segmented control in the Audio inspector reads
  // AA against its own fill, light and dark, 1600 and 496 (install 120 painted it rgb(33,33,36) under dark text, ~1.1:1).
  // Every pressed button inside a group of 2+ toggle buttons in the inspector counts (fw-seg on the head, the old timing
  // card's selects-as-buttons on the base); none found = fail.
  const segAA = () => page.evaluate(s => {
    const parse = c => { const m = String(c).match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 } }
    const over = (t, b) => ({ r: t.r * t.a + b.r * (1 - t.a), g: t.g * t.a + b.g * (1 - t.a), b: t.b * t.a + b.b * (1 - t.a), a: 1 })
    const ground = e => { const st = []; for (let p = e; p; p = p.parentElement) { const c = parse(getComputedStyle(p).backgroundColor); if (c && c.a > 0) { st.push(c); if (c.a >= 1) break } } let acc = { r: 255, g: 255, b: 255, a: 1 }; if (st.length && st[st.length - 1].a >= 1) acc = st.pop(); while (st.length) acc = over(st.pop(), acc); return acc }
    const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b) }
    const insp = document.querySelector(s + '[data-testid="fmu-aside"]'); if (!insp) return []
    return [...insp.querySelectorAll('button[aria-pressed="true"]')].filter(b => b.getClientRects().length && b.textContent.trim() && b.parentElement.querySelectorAll(':scope > button[aria-pressed]').length >= 2).map(b => {
      const bg = ground(b), fg = over(parse(getComputedStyle(b).color), bg), L1 = lum(fg), L2 = lum(bg)
      return { t: b.textContent.trim(), group: b.parentElement.getAttribute('aria-label') || '', ratio: Math.round(((Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05)) * 100) / 100, bg: getComputedStyle(b).backgroundColor, fg: getComputedStyle(b).color }
    })
  }, SH)
  const item2 = async (vp, frame) => {
    PL.frame = null
    await boot(vp)
    if (frame) { PL.frame = frame; await page.setViewportSize({ width: frame.w + 960, height: frame.h }); await settled() }
    for (const id of ['tempo', 'meter', 'bar1']) await openSec(id)
    // AUD-130 first (nothing typed yet): the song's analysed state, as the artist sees it.
    for (const mode of ['light', 'dark']) {
      await paint(mode); await settled()
      const aa = await segAA()
      PL.step(aa.length >= 3 && aa.every(x => x.ratio >= 4.5), `AUD-130 ${frame ? frame.w : vp.width} ${mode}: every selected segment in the Audio inspector reads >= 4.5:1 on its own fill (${JSON.stringify(aa)})`)
    }
    await paint('dark')
    // The value song-a.mp3 is stored with on the bench (176.47, head 176.5 BPM), typed; the field shows it whole next to "BPM" and its steppers.
    await page.fill(SH + '[data-blk="tempo"] input[aria-label="BPM in beats per minute"]', '176.47')
    await storedWhen("b && b.tempo && b.tempo.mode === 'fixed' && b.tempo.bpm === 176.47")
    for (const mode of ['light', 'dark']) {
      await paint(mode); await settled()
      const at = `W17A-3 ${frame ? frame.w : vp.width} ${mode}`, m = await whole()
      PL.step(m.bpm && m.bpm.t === '176.47' && m.tempoV === '176.5 BPM' && m.bpm.need <= m.bpm.room && !m.bpm.overlap && !m.bpm.boxClip && m.bpm.unit === 'BPM', `${at}: the BPM field shows the stored 176.47 whole next to its unit and steppers, head "${m.tempoV}" (${JSON.stringify(m.bpm)})`)
      PL.step(m.segs.length >= 3 && m.segs.some(x => x.aria === 'Meter mode none' && x.tip === 'No meter') && m.segs.every(x => x.need <= x.room && x.sw <= x.cw), `${at}: no Meter option is clipped (${JSON.stringify(m.segs)} in ${JSON.stringify(m.segW)})`)
      PL.step(/^\d+:\d\d\.\d{3}$/.test(m.barV) && m.bar && m.bar.t === m.barV && m.bar.need <= m.bar.room && !m.bar.overlap && m.bar.unit === null, `${at}: Bar 1 writes one format, m:ss.mmm, in head and field (head "${m.barV}", field ${JSON.stringify(m.bar)})`)
      PL.step(m.beatHere && m.beatHere.w === m.beatHere.h && m.beatHere.w >= 24 && m.beatHere.w <= 28 && m.beatHere.sib.length >= 2 && m.beatHere.sib.every(r => r.w === m.beatHere.w && r.h === m.beatHere.h) && ICON_DS.some(ds => ds === (m.beatHere.svgHtml.match(/ d="[^"]+"/g) || []).join('')) && m.beatHere.ink >= 10 && m.beatHere.svgW >= 14 && m.beatHere.svgW <= 16 && !m.beatHere.text && /^Beat here at the playhead \(B\)$/.test(m.beatHere.title), `${at}: Beat here is a named 24-28 px icon button like its neighbours, its glyph from icons.js with full ink over >= 10 of 24 units (no stray mark), tooltip "Beat here at the playhead (B)" (${JSON.stringify(m.beatHere)})`)
      PL.step(m.marks.length === 1 && m.marks[0].testid === 'mti-unsure' && /^Unsure/.test(m.marks[0].title) && m.selQ === 0 && m.words.length === 0, `${at}: one "?" tag at the value with its tooltip, no second unsure mark or word (marks ${JSON.stringify(m.marks)}, select "?" ${m.selQ}, words ${JSON.stringify(m.words)})`)
      await PL.shot(`w17-ainspb-values-${frame ? frame.w : vp.width}-${mode}`)
    }
    await paint('dark')
  }
  await item2({ width: 1600, height: 1000 }, null)
  await item2({ width: 1600, height: 1000 }, { w: 496, h: 790 })
  // ---- w17-ainspb item 3 (AUD-024; Tafel 2 D2.s2a marksList / songSecs): Markers, Stems, Song map sections ----
  // A song map with three lanes besides its sections (the backend's studio.song-map/1 shape, as music-map.cjs answers it).
  const songMapFake = () => { const base = window.fakeRest, tr = (id, name, kind, data) => ({ id, name, kind, status: 'ready', status_label: 'Ready', reason: null, reason_text: null, engine: { id: 'rms-librosa', version: '0.11.0' }, confidence: 1, data })
    const map = { schema: 'studio.song-map/1', track_sha256: 'b'.repeat(64), engine_sha256: 'e'.repeat(64), lyrics_sha256: null, duration: 30, clock: { unit: 'seconds', beats: [], downbeats: [], bars: [], bar_rule: '' },
      tracks: [tr('sections', 'Sections', 'spans', []), tr('loudness_mix', 'Level', 'curve', { hop_s: 1, unit: 'dBFS', values: Array.from({ length: 30 }, () => -20) }), tr('kick', 'Kick', 'events', [{ t: 2, bar: 2, value: 0.8 }]), tr('silence', 'Silence', 'spans', [{ start: 29, end: 30, bar: 15.5, value: 1 }])], stems: null, job: null, made_at: 1, cached: true }
    window.fakeRest = async (url, opts = {}) => url.startsWith('/music/song-map?') ? { ok: true, schema: 'studio.song-map/1', track_sha256: map.track_sha256, map, engine: { installed: true, engine_sha256: map.engine_sha256 }, job: null } : base(url, opts) }
  const item3 = async (vp, frame) => {
    PL.frame = null
    await boot(vp, songMapFake)
    if (frame) { PL.frame = frame; await page.setViewportSize({ width: frame.w + 960, height: frame.h }); await settled() }
    await openSec('markers')
    const r = () => page.evaluate(s => {
      const q = x => document.querySelector(s + x), qa = x => [...document.querySelectorAll(s + x)]
      const vis = e => Boolean(e && e.getClientRects().length)
      const sec = q('[data-blk="markers"]'), body = sec && sec.querySelector('.fw-sec-b'), head = sec && sec.querySelector('.fw-sec-hw, .fw-sec-h')
      const add = q('[data-testid="mpro-marker-add"]'), jump = q('[data-testid="mpro-jump-size"]')
      const segs = sec ? [...sec.querySelectorAll('.fw-seg button')].filter(vis).map(b => b.textContent + (b.getAttribute('aria-pressed') === 'true' ? '*' : '')) : []
      const rows = sec ? [...sec.querySelectorAll('[data-testid="mpro-marker-list"] li > button')].filter(vis) : []
      const cur = rows.filter(b => b.classList.contains('is-cur'))
      const bgOf = e => getComputedStyle(e).backgroundColor
      const insp = q('[data-testid="fmu-aside"]'), foot = q('[data-testid="aud-insp-foot"]'), bodyEl = q('[data-testid="aud-insp-edit"]')
      const filled = [...document.querySelectorAll(s + '[data-testid="fmu"] button')].filter(vis).filter(b => { const c = getComputedStyle(b).backgroundColor, a = getComputedStyle(document.documentElement).getPropertyValue('--ui-accent').trim(); return b.classList.contains('fw-btn-primary') || b.getAttribute('data-primary') === 'true' || (a && c === a) }).map(b => b.getAttribute('data-testid'))
      return {
        h3: sec ? [...sec.querySelectorAll('h3, .fim-label')].filter(vis).map(e => e.textContent) : null,
        prose: sec ? /No markers/.test(sec.innerText) : null, headV: (q('[data-testid="aud-sec-markers-v"]') || {}).textContent,
        addInHead: Boolean(add && head && head.contains(add)), addIcon: Boolean(add && add.querySelector('svg') && !add.textContent.trim()), addKey: add && add.getAttribute('aria-keyshortcuts'), addTitle: add && add.title,
        jumpShared: Boolean(jump && jump.classList.contains('fw-select') && jump.closest('.fw-prow')), jumpOpts: jump ? [...jump.options].map(o => o.textContent) : [],
        segs, rows: rows.map(b => [...b.children].map(c => c.textContent).join(' | ')), cur: cur.length, curBg: cur[0] ? bgOf(cur[0]) : null, restBg: rows.find(b => !b.classList.contains('is-cur')) ? bgOf(rows.find(b => !b.classList.contains('is-cur'))) : null,
        rowBorder: rows[0] ? getComputedStyle(rows[0]).borderTopWidth : null,
        mapV: (q('[data-testid="aud-sec-map-v"]') || {}).textContent,
        lanes: qa('[data-testid="smap-rows"] [data-testid="smap-name"], [data-testid="smap-rows"] .mpro-hd').filter(vis).length,
        filled,
        bodyScroll: bodyEl ? getComputedStyle(bodyEl).overflowY : null, footTop: foot ? Math.round(foot.getBoundingClientRect().top) : null, inspB: insp ? Math.round(insp.getBoundingClientRect().bottom) : null, bodyB: bodyEl ? Math.round(bodyEl.getBoundingClientRect().bottom) : null
      }
    }, SH)
    const at = `W17A-4 ${frame ? frame.w : vp.width}`
    const m0 = await r()
    PL.step(m0.h3 && m0.h3.length === 0 && m0.prose === false, `${at}: Markers has no own heading and no empty-state prose (${JSON.stringify(m0.h3)}, prose ${m0.prose})`)
    PL.step(m0.addInHead && m0.addIcon && m0.addKey === 'M' && /\(M\)/.test(m0.addTitle || ''), `${at}: the + (M) is an icon button in the section head (${JSON.stringify([m0.addInHead, m0.addIcon, m0.addKey, m0.addTitle])})`)
    PL.step(JSON.stringify(m0.segs) === JSON.stringify(['Marks*', 'Bars', 'Beats']), `${at}: List is the segmented Marks · Bars · Beats, starting on Marks (${JSON.stringify(m0.segs)})`)
    PL.step(m0.jumpShared && JSON.stringify(m0.jumpOpts) === JSON.stringify(['1 bar', '2 bars', '4 bars', '8 bars']), `${at}: Jump n bars is the shared select in a row (${m0.jumpShared}, ${JSON.stringify(m0.jumpOpts)})`)
    PL.step(m0.rows.length >= 4 && m0.cur === 1 && m0.curBg !== m0.restBg && m0.rowBorder === '0px', `${at}: a quiet list (no boxes) with exactly one current row in grey (${m0.rows.length} rows, current ${m0.cur}, ${m0.curBg} vs ${m0.restBg}, border ${m0.rowBorder})`)
    await page.click(SH + '[data-blk="markers"] .fw-seg button[data-mode="bars"]')
    await page.waitForSelector(SH + '[data-testid="mpro-markers"][data-mode="bars"]')
    const m1 = await r()
    PL.step(m1.rows.length >= 4 && /^Bar 1 \| \d+:\d\d\.\d{3}$/.test(m1.rows[0]) && m1.cur === 1, `${at}: Bars lists the bars (${m1.rows.slice(0, 3).join(' | ')}; ${m1.rows.length})`)
    PL.step(/^\d+ of \d+ lanes$/.test(m0.mapV || ''), `${at}: Song map head reads "N of M lanes" ("${m0.mapV}")`)
    // w17-ainspc item 4 (Tafel 2 D2.s2a Markers head `meta: o.marks` "4 sections", "none" when empty; the board: the header count
    // equals the rows): the head counts what the list shows on its current segment, and Hermes reads the same text.
    const pub = () => page.evaluate(() => { const M = window.__fake.music; const last = M && M.states[M.states.length - 1]; return last && last.music && last.music.inspector ? last.music.inspector.markers || null : null })
    await page.click(SH + '[data-testid="mpro-marker-modes"] button[data-mode="marks"]') // the Bars step above left the list on Bars
    await page.waitForFunction(sh => { const b = document.querySelector(sh + '[data-testid="mpro-marker-modes"] button[data-mode="marks"]'); return Boolean(b && b.getAttribute('aria-pressed') === 'true') }, SH, { timeout: 8000 })
    const kinds = await page.evaluate(sh => { const sec = document.querySelector(sh + '[data-blk="markers"]'); const li = sec ? [...sec.querySelectorAll('[data-testid="mpro-marker-list"] li > button')] : []; return { secs: li.filter(b => b.getAttribute('data-testid') === 'mpro-list-row').length, marks: li.filter(b => b.getAttribute('data-testid') === 'mpro-marker-row').length } }, SH)
    const want = [kinds.secs ? `${kinds.secs} section${kinds.secs === 1 ? '' : 's'}` : '', kinds.marks ? `${kinds.marks} marker${kinds.marks === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ') || 'none'
    const pubMarks = await page.waitForFunction(w => { const M = window.__fake.music; const last = M && M.states[M.states.length - 1]; return Boolean(last && last.music && last.music.inspector && last.music.inspector.markers === w) }, want, { timeout: 8000 }).then(() => true, () => false)
    PL.step(kinds.secs >= 1 && m0.headV === want && pubMarks, `${at}: Markers head counts the Marks rows like the board ("${m0.headV}" = "${want}" for ${kinds.secs} sections + ${kinds.marks} markers; Hermes reads "${await pub()}")`)
    await page.click(SH + '[data-testid="mpro-marker-modes"] button[data-mode="bars"]')
    const barsV = await page.waitForFunction(sh => { const v = (document.querySelector(sh + '[data-testid="aud-sec-markers-v"]') || {}).textContent || ''; const n = document.querySelectorAll(sh + '[data-blk="markers"] [data-testid="mpro-marker-list"] li').length; return /^\d+ bars?$/.test(v) && Number(v.split(' ')[0]) === n && n > 0 ? v : null }, SH, { timeout: 8000 }).then(h => h.jsonValue(), () => null)
    const pubBars = barsV ? await page.waitForFunction(w => { const M = window.__fake.music; const last = M && M.states[M.states.length - 1]; return Boolean(last && last.music && last.music.inspector && last.music.inspector.markers === w) }, barsV, { timeout: 8000 }).then(() => true, () => false) : false
    PL.step(Boolean(barsV) && pubBars, `${at}: on Bars the head reads "N bars" = the rows the list shows ("${barsV}"), Hermes reads "${await pub()}"`)
    await page.click(SH + '[data-testid="mpro-marker-modes"] button[data-mode="marks"]')
    PL.step(await page.waitForFunction(([sh, w]) => (document.querySelector(sh + '[data-testid="aud-sec-markers-v"]') || {}).textContent === w, [SH, want], { timeout: 8000 }).then(() => true, () => false), `${at}: back on Marks the head reads "${want}" again`)
    PL.step(m0.filled.length === 1 && m0.filled[0] === 'aud-use-in-cut', `${at}: exactly one filled button on the page, Use in Cut (${JSON.stringify(m0.filled)})`)
    PL.step(m0.bodyScroll === 'auto' && m0.bodyB !== null && m0.footTop !== null && m0.bodyB <= m0.footTop + 0.5, `${at}: the inspector body scrolls and ends at the footer, nothing under it (overflow ${m0.bodyScroll}, body bottom ${m0.bodyB}, footer top ${m0.footTop})`)
    await PL.shot(`w17-ainspb-markers-${frame ? frame.w : vp.width}`)
  }
  await item3({ width: 1600, height: 1000 }, null)
  await item3({ width: 1600, height: 1000 }, { w: 496, h: 790 })
  await paint('dark')
  PL.frame = null
}
