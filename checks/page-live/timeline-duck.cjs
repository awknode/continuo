'use strict'
// Film Suite page-live section TlDuck (run alone with --only TlDuck): dialogue ducking and volume keys in
// the Timeline (lane fs-duck). The TlSound cut (A1 dialogue a_1 12-60, A2 music a_2 0-72, A3 effects).
//  1. "Duck under dialogue" on the A2 music header (not on A1 / A3) opens a popover with 5 values
//     (defaults −12 dB, 250, 250, 500, 600 ms); every value whole, >= the type floor, controls >= 24 px.
//  2. A value drags / steps with the keys and resets on double-click; Duck sends ONE auto_duck with
//     exactly the shown values (the route fills speech); the faked route answers like the backend.
//  3. The music clip draws the volume line with a dot per key, the ducked span shaded (canvas hook +
//     pixels), the button reads pressed; Ctrl+Z undoes the duck in one step.
//  4. Drag a key (set_volume_key with from_frame), Alt+click adds a key, double-click removes it; each
//     ONE verb, and each op list equals the pinned agent op list (checks/fixtures/timeline/duck-ops),
//     replayed by tests/backend/test_timeline_duck_ui.py through the backend algebra (P12).
//  5. Off clears only auto keys (a hand key stays). 6. The preview mix plays the keys (offline render,
//     −12 dB in the ducked frames). 7. Both sizes; dark + light theme contrast.
const path = require('path')
const { SEL_LOOK, isSelLook, isOffLook } = require('../lib/sel-look.cjs')
// Lane p13-cut: a lit toggle = fill and icon exactly the resolved strong-tier tokens, no shadow, no visible border, no accent (sentinel armed).
const isLitLook = (l, lit) => !!l && !!lit && l.bg === lit.bg && l.color === lit.color && l.shadow === 'none' && (l.bw === 0 || /rgba\([^)]*,\s*0\)$|transparent/.test(l.border)) && l.armed && l.accent === 0
const { opsBundle } = require('./timeline-fake.cjs')
module.exports = PL => async () => {
  const fs = PL.fs, page = PL.page
  const TL = '[data-slot="timeline"] '
  const ROOT = path.join(__dirname, '..', '..')
  const FIX = path.join(__dirname, '..', 'fixtures', 'timeline', 'sound')
  const OPS = path.join(__dirname, '..', 'fixtures', 'timeline', 'duck-ops')
  const RECORD = process.env.TL_RECORD === '1'
  const PROJECT = { project_id: 'prj_' + '6'.repeat(32), name: 'Night Bus', revision: 1, shoot: { revision: 1, state: {} } }
  const DOCS = JSON.parse(fs.readFileSync(path.join(FIX, 'docs.json'), 'utf8'))
  const PEAKS = JSON.parse(fs.readFileSync(path.join(FIX, 'peaks.json'), 'utf8'))
  const PEAK_BY_REF = Object.fromEntries(Object.keys(PEAKS).map(k => [DOCS.refs[k], PEAKS[k]]))
  const FLAC = Object.fromEntries(Object.keys(PEAKS).map(k => [DOCS.refs[k], fs.readFileSync(path.join(FIX, k + '.flac')).toString('base64')]))
  // What the speech detector answers for the voice (source ms): the line 250..1500 ms of voice.flac.
  const SPEECH = { [DOCS.refs.voice]: [[250, 1500]] }
  const canon = v => JSON.stringify(sort(v))
  function sort(v) { if (Array.isArray(v)) return v.map(sort); if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map(k => [k, sort(v[k])])); return v }
  const INJECT = new Function(opsBundle(PL.NM, ROOT))
  const FAKE = () => {
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}, T = window.__tl
      if (T && url === '/projects/timeline/peaks') {
        const p = window.__peaks[body.ref]
        if (!p) return { error: { code: 'source_offline', message: body.ref + ' is offline', retryable: false, next: '' } }
        return { ref: body.ref, buckets_per_second: p.buckets_per_second, samples: p.samples, sample_rate: p.sample_rate, channels: p.channels, peaks: p.peaks, loudness: null,
          ...(body.sound ? { sound: { format: 'flac', data_base64: window.__flac[body.ref] } } : {}) }
      }
      if (T && url.startsWith('/projects/timeline/')) {
        T.calls.push({ url, body: JSON.parse(JSON.stringify(body)) })
        if (url === '/projects/timeline/read') return { exists: true, revision: T.revision, updated_at: '2026-10-21T12:00:00Z', label: T.label || '', by: T.by || 'artist', state: T.state, sources: [] }
        if (url === '/projects/timeline/revisions') { const kept = T.kept && T.kept[body.revision]; return kept ? { exists: true, revision: body.revision, updated_at: '2026-10-21T11:00:00Z', label: '', by: 'artist', state: kept } : { error: { code: 'revision_unknown', message: 'not kept', retryable: false, next: '' } } }
        if (url === '/projects/timeline/write') {
          if (body.expected_revision !== T.revision) return { error: { code: 'timeline_conflict', message: 'the timeline is at revision ' + T.revision } }
          T.kept = T.kept || {}; T.kept[T.revision] = T.state; T.revision += 1; T.state = body.state; T.by = body.by; T.label = body.label
          return { revision: T.revision, updated_at: '2026-10-21T12:00:00Z', created: [], removed: [], changed: [] }
        }
        if (url === '/projects/timeline/apply') {
          // routes/projects/timeline_duck_1.py: auto_duck without speech gets the detector's regions.
          const ops = body.ops.map(o => (o.op === 'auto_duck' && !('speech' in o) ? { ...o, speech: window.__speech } : o))
          return window.__tlApply(T, { ...body, ops })
        }
        return { error: { code: 'invalid_op', message: 'not faked' } }
      }
      return base(url, opts)
    }
  }
  const boot = async (vp, state) => {
    PL.frame = vp.width === 496 ? { w: 496, h: vp.height } : null
    await page.setViewportSize(vp.width === 496 ? { width: 496 + 960, height: vp.height } : { width: /* w2-shell: + the docked Media column (256 px), so the page keeps the width measured here */ 256 + vp.width, height: vp.height })
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = true
    await PL.install('full', { before: [INJECT, FAKE] })
    await page.evaluate(([state, peaks, speech, flac]) => {
      window.__peaks = peaks; window.__speech = speech; window.__flac = flac
      window.__tl = { calls: [], revision: 1, state, kept: {}, applied: [], resolve: {} }
    }, [state, PEAK_BY_REF, SPEECH, FLAC])
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 932 }) }, PROJECT)
    await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"]', { timeout: 8000 }).catch(() => {})
    await page.waitForTimeout(600)
    // w4-cutdel item 1 (board E5-A, replaced behaviour): the Cut at 496 opens at 2x Fit; these steps measure
    // the fitted view, so a 496 boot presses Shift+Z (Fit) first.
    if (vp.width === 496) { await page.evaluate(s => { const e = document.querySelector(s + '[data-testid="tl"]'); if (e) e.focus() }, TL); await page.keyboard.press('Shift+Z'); await page.waitForTimeout(200) }
  }
  const T = () => page.evaluate(() => { const t = window.__tl; return { revision: t.revision, state: t.state, applied: t.applied.length } })
  const music = st => st.timelines[0].tracks.find(t => t.id === 'A2')
  const keysOf = st => music(st).items[0].volume_keys || []
  const settle = async () => {
    await page.waitForFunction(s => { const e = document.querySelector(s + '[data-testid="tl"]'); return e && e.dataset.revision === String(window.__tl.revision) && !e.dataset.busy }, TL, { timeout: 5000 }).catch(() => {})
    await page.waitForTimeout(250)
  }
  const once = async fn => { const n = (await T()).applied; await fn(); await page.waitForFunction(n => window.__tl.applied.length > n, n, { timeout: 5000 }).catch(() => {}); await settle(); return page.evaluate(n => window.__tl.applied.slice(n), n) }
  const pinned = []
  const pin = (name, ops, before, after) => {
    const file = path.join(OPS, name + '.json')
    if (RECORD) { fs.mkdirSync(OPS, { recursive: true }); fs.writeFileSync(file, JSON.stringify({ name, before_state: before, ops, after }, null, 1) + '\n') }
    const p = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null
    pinned.push(name)
    return Boolean(p) && canon(p.ops) === canon(ops) && canon(p.after) === canon(after) && canon(p.before_state) === canon(before)
  }
  const geo = () => page.evaluate(s => {
    const l = document.querySelector(s + '[data-testid="tl-lanes"]'), r = l.getBoundingClientRect(), c = document.querySelector(s + '[data-testid="tl-canvas"]')
    const rows = {}; let y = r.top
    for (const e of document.querySelectorAll(s + '.tlv-head')) { const h = e.getBoundingClientRect().height; rows[e.dataset.row] = { top: y, h }; y += h }
    return { x: r.left, top: r.top, w: r.width, rows, sounds: JSON.parse(c.dataset.sounds || '[]') }
  }, TL)
  const box = sel => page.evaluate(sel => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return { x: r.left, y: r.top, w: r.width, h: r.height, text: e.textContent, font: parseFloat(cs.fontSize), whole: e.scrollWidth <= e.clientWidth + 1, pressed: e.getAttribute('aria-pressed'), value: e.dataset.value } }, sel)
  const SIZES = [{ width: 1600, height: 1000 }, { width: 496, height: 790 }]
  const MIX = DOCS.mix
  const FIELDS = ['depth_db', 'lookahead_ms', 'attack_ms', 'hold_ms', 'release_ms']

  for (const vp of SIZES) {
    const W = vp.width
    await boot(vp, JSON.parse(JSON.stringify(MIX)))
    // --- 1. The Duck button sits on the music track only, and opens the popover with the five values. ---
    const btns = await page.evaluate(s => ['A1', 'A2', 'A3'].map(id => Boolean(document.querySelector(s + `[data-testid="tl-duck-${id}"]`))), TL)
    const btn = await box(TL + '[data-testid="tl-duck-A2"]')
    PL.step(canon(btns) === canon([false, true, false]) && btn && btn.w >= 24 && btn.h >= 24 && btn.pressed === 'true',
      `TLD ${W}: "Duck under dialogue" is on the music track (A2) only, ${btn && Math.round(btn.w) + 'x' + Math.round(btn.h)} px, pressed: ducking is on by default (p12-cutb) ${JSON.stringify(btns)}`)
    if (!btn) return
    await page.click(TL + '[data-testid="tl-duck-A2"]'); await page.waitForTimeout(150)
    const pop = await box(TL + '[data-testid="tl-duck-pop"]')
    const vals = await Promise.all(FIELDS.map(f => box(TL + `[data-testid="tl-duck-${f}"]`)))
    const pane = await page.evaluate(s => { const r = document.querySelector(s + '[data-testid="tl"]').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height } }, TL)
    const inside = pop && pop.x >= pane.x - 1 && pop.x + pop.w <= pane.x + pane.w + 1 && pop.y >= pane.y - 1 && pop.y + pop.h <= pane.y + pane.h + 1
    PL.step(Boolean(pop) && vals.every(v => v && v.whole && v.font >= __typeFloor && v.h >= 24) && vals.map(v => v.text).join('|') === '−12 dB|250 ms|250 ms|500 ms|600 ms' && inside,
      `TLD ${W}: the popover shows Depth −12 dB, Look-ahead 250, Attack 250, Hold 500, Release 600 ms, every value whole, >= ${__typeFloor} px, >= 24 px high, inside the pane ${JSON.stringify({ pop, pane, vals: vals.map(v => v && [v.text, v.font, Math.round(v.h), v.whole]) })}`)
    await PL.shot(`duck-popover-${W}`)
    // --- 2. Values: ArrowUp on depth = 13, double-click resets to 12; Arrow on look-ahead +10. ---
    await page.focus(TL + '[data-testid="tl-duck-depth_db"]'); await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp')
    const up = await box(TL + '[data-testid="tl-duck-depth_db"]')
    await page.dblclick(TL + '[data-testid="tl-duck-depth_db"]')
    const reset = await box(TL + '[data-testid="tl-duck-depth_db"]')
    await page.focus(TL + '[data-testid="tl-duck-lookahead_ms"]'); await page.keyboard.press('ArrowUp')
    PL.step(up.value === '14' && reset.value === '12' && (await box(TL + '[data-testid="tl-duck-lookahead_ms"]')).value === '260',
      `TLD ${W}: ↑ steps a value (depth 12 → ${up.value}), double-click resets it (${reset.value}); look-ahead ↑ = 260`)
    let before = (await T()).state
    let a = await once(() => page.click(TL + '[data-testid="tl-duck-go"]'))
    let t = await T()
    // The page's own request carries no speech: the route fills it from the detector (the fake does it like the route).
    const sent = await page.evaluate(() => window.__tl.calls.filter(c => c.url === '/projects/timeline/apply').map(c => c.body.ops).pop())
    const want = [{ op: 'auto_duck', target_role: 'music', key_role: 'dialogue', depth_db: 12, attack_ms: 250, release_ms: 600, lookahead_ms: 260, hold_ms: 500 }]
    const keys = keysOf(t.state)
    PL.step(a.length === 1 && a[0].by === 'artist' && canon(sent) === canon(want) && canon(a[0].ops) === canon([{ ...want[0], speech: SPEECH }]) && keys.length >= 4 && keys.every(k => k.auto) && Math.min(...keys.map(k => k.gain_db)) === -12 && music(t.state).duck && music(t.state).duck.lookahead_ms === 260,
      `TLD ${W}: Duck sends ONE auto_duck with the shown values (no speech: the route runs the detector); the music clip gets ${keys.length} auto keys down to −12 dB ${JSON.stringify({ sent, keys })}`)
    if (W === 1600) PL.step(pin('duck', a[0] && a[0].ops, before, t.state), 'TLD: Duck equals the pinned agent op list duck-ops/duck.json')
    // Look-ahead: the music is fully down (−12) at the voice's first word: a_1 starts at 12, speech at 250 ms = 6 f -> 18.
    const firstDown = keys.find(k => k.gain_db === -12), startKey = keys.find(k => k.gain_db === 0)
    PL.step(firstDown && firstDown.source_frame === 18 && startKey && startKey.source_frame === 18 - 6, `TLD ${W}: look-ahead: the duck starts at ${startKey && startKey.source_frame} f and is fully down at ${firstDown && firstDown.source_frame} f = the first word (12 + 6 f)`)
    // --- 3. Drawn: volume line with key dots, the ducked span shaded; the button reads pressed. ---
    let g = await geo()
    let sm = g.sounds.find(s => s.id === 'a_2')
    await page.mouse.move(2, 2); await page.waitForTimeout(80)
    const pressed = await box(TL + '[data-testid="tl-duck-A2"]')
    // Lane p13-cut (CUT-043; replaces w12-fix M-116's selection look, which measured 1.09:1 against the dark header): Duck on = lit in the
    // neutral mid tone (fill exactly 55 % --fw-t1 over --fw-s1, icon exactly --fw-s1, no shadow, no visible border, no accent by sentinel); M / S off =
    // transparent, no shadow, text secondary; they differ in fill and text.
    await page.evaluate(SEL_LOOK)
    const look = await page.evaluate(s => { const q = id => window.__selLook(document.querySelector(s + `[data-testid="${id}"]`)); const b = document.querySelector(s + '[data-testid="tl-duck-A2"]'), d = document.createElement('div'); d.style.cssText = 'position:absolute;width:1px;height:1px;background:color-mix(in srgb,var(--fw-t1) 85%,var(--fw-s1));color:var(--fw-s1)'; b.parentElement.appendChild(d); const cs = getComputedStyle(d), lit = { bg: cs.backgroundColor, color: cs.color }; d.remove(); return { duck: q('tl-duck-A2'), mute: q('tl-mute-A2'), solo: q('tl-solo-A2'), lit } }, TL)
    PL.step(isLitLook(look.duck, look.lit) && isOffLook(look.mute) && isOffLook(look.solo) && look.duck.bg !== look.mute.bg && look.duck.color !== look.mute.color, `TLD ${W}: the pressed Duck reads on: lit in the strongest neutral fill (85 %), no accent (p13b-cut), unlike M / S (transparent, secondary) ${JSON.stringify({ duck: [look.duck.color, look.duck.bg, look.duck.shadow, look.duck.accent], mute: [look.mute.color, look.mute.bg, look.mute.shadow, look.mute.accent], solo: look.solo && [look.solo.color, look.solo.bg, look.solo.accent], want: look.duck.want })}`)
    PL.step(sm && sm.keys && sm.keys.length === keys.length && sm.keys.filter(k => k.auto).length === keys.length && sm.ducked && sm.ducked.length === 1 && sm.ducked[0][1] > sm.ducked[0][0] && pressed.pressed === 'true' && !(await box(TL + '[data-testid="tl-duck-pop"]')),
      `TLD ${W}: the music clip draws ${sm && sm.keys && sm.keys.length} key dots on its volume line and one ducked span ${JSON.stringify(sm && sm.ducked)}; Duck reads pressed; the popover closed`)
    if (W === 1600 && sm) {
      const row = g.rows['track:A2']
      const px = await page.evaluate(([s, sm, rowTop, rowH]) => {
        const c = document.querySelector(s + '[data-testid="tl-canvas"]'), gx = c.getContext('2d'), d = devicePixelRatio || 1
        // The volume line's y at a column inside the duck vs outside: the line sits lower (quieter) inside.
        const lineY = x => { const img = gx.getImageData(Math.round(x * d), Math.round((rowTop + 20) * d), 1, Math.round((rowH - 22) * d)); let best = -1, bestL = 0
          for (let y = 0; y < img.height; y++) { const i = y * 4; const l = img.data[i] + img.data[i + 1] + img.data[i + 2]; if (l > bestL) { bestL = l; best = y } } return best / d }
        const inX = (sm.ducked[0][0] + sm.ducked[0][1]) / 2, outX = sm.x + 3
        return { inside: lineY(inX), outside: lineY(outX) }
      }, [TL, sm, row.top - g.top, row.h])
      PL.step(px.inside > px.outside + 4, `TLD: canvas pixels: the volume line is ${Math.round(px.inside - px.outside)} px lower inside the duck than before it`)
      await PL.shot('duck-keys-1600')
    }
    await page.keyboard.press('Control+z'); await settle()
    t = await T()
    PL.step(keysOf(t.state).length === 0 && !music(t.state).duck, `TLD ${W}: one Ctrl+Z undoes the duck (keys ${keysOf(t.state).length}, duck ${JSON.stringify(music(t.state).duck || null)})`)
    await page.keyboard.press('Control+Shift+z'); await settle()

    // --- 4. Keys by hand: drag a key, Alt+click adds, double-click removes. ---
    g = await geo(); sm = g.sounds.find(s => s.id === 'a_2')
    const k0 = sm.keys.find(k => k.db === -12)
    before = (await T()).state
    a = await once(async () => { await page.mouse.move(g.x + k0.x, g.top + k0.y); await page.mouse.down(); await page.mouse.move(g.x + k0.x, g.top + k0.y + 6, { steps: 3 }); await page.mouse.up() })
    t = await T()
    const moved = keysOf(t.state).find(k => k.source_frame === k0.source)
    PL.step(a.length === 1 && a[0].ops.length === 1 && a[0].ops[0].op === 'set_volume_key' && a[0].ops[0].clip === 'a_2' && a[0].ops[0].source_frame === k0.source && a[0].ops[0].gain_db < -12 && moved && moved.auto === false,
      `TLD ${W}: dragging a duck key down sends ONE set_volume_key (${JSON.stringify(a.map(x => x.ops))}); the key is now a hand key`)
    if (W === 1600) PL.step(pin('key-drag', a[0] && a[0].ops, before, t.state), 'TLD: key drag equals duck-ops/key-drag.json')
    g = await geo(); sm = g.sounds.find(s => s.id === 'a_2')
    const ax = g.x + sm.x + sm.w - 20, row2 = g.rows['track:A2']
    before = (await T()).state
    a = await once(async () => { await page.keyboard.down('Alt'); await page.mouse.click(ax, row2.top + row2.h - 8); await page.keyboard.up('Alt') })
    t = await T()
    const added = a[0] && a[0].ops[0]
    // The line's level at that frame (a_2: source frame = record frame), dB-linear between the keys before.
    const lineAt = (ks, f) => { if (f <= ks[0].source_frame) return ks[0].gain_db; for (let i = 0; i + 1 < ks.length; i++) { const p = ks[i], q = ks[i + 1]; if (p.source_frame <= f && f <= q.source_frame) return p.gain_db + (q.gain_db - p.gain_db) * (f - p.source_frame) / (q.source_frame - p.source_frame) } return ks[ks.length - 1].gain_db }
    const expectDb = added ? Math.round(lineAt(keysOf(before), added.source_frame) * 10) / 10 : null
    PL.step(a.length === 1 && added && added.op === 'set_volume_key' && Math.abs(added.gain_db - expectDb) < 0.051 && !('from_frame' in added) && keysOf(t.state).some(k => k.source_frame === added.source_frame && !k.auto),
      `TLD ${W}: Alt+click on the music clip adds ONE key at the line's level there (${expectDb} dB): ${JSON.stringify(a.map(x => x.ops))}`)
    if (W === 1600) PL.step(pin('key-add', a[0] && a[0].ops, before, t.state), 'TLD: Alt+click equals duck-ops/key-add.json')
    g = await geo(); sm = g.sounds.find(s => s.id === 'a_2')
    const kAdd = sm.keys.find(k => k.source === added.source_frame)
    before = (await T()).state
    a = await once(() => page.mouse.dblclick(g.x + kAdd.x, g.top + kAdd.y))
    t = await T()
    PL.step(a.length >= 1 && canon(a[a.length - 1].ops) === canon([{ op: 'remove_volume_key', clip: 'a_2', source_frame: added.source_frame }]) && !keysOf(t.state).some(k => k.source_frame === added.source_frame),
      `TLD ${W}: double-click on a key removes it with ONE remove_volume_key (${JSON.stringify(a.map(x => x.ops))})`)

    // --- 5. Off: only the auto keys go; the hand key (the dragged one) stays. ---
    await page.click(TL + '[data-testid="tl-duck-A2"]'); await page.waitForTimeout(150)
    before = (await T()).state
    a = await once(() => page.click(TL + '[data-testid="tl-duck-off"]'))
    t = await T()
    PL.step(a.length === 1 && canon(a[0].ops) === canon([{ op: 'clear_volume_keys', track: 'A2', auto_only: true }]) && keysOf(t.state).length === 1 && keysOf(t.state)[0].auto === false && music(t.state).duck && music(t.state).duck.on === false,
      `TLD ${W}: Off sends ONE clear_volume_keys {auto_only}; the hand key stays (${JSON.stringify(keysOf(t.state))})`)
    if (W === 1600) PL.step(pin('duck-off', a[0] && a[0].ops, before, t.state), 'TLD: Off equals duck-ops/duck-off.json')
  }

  // --- 6. The preview mix hears the keys: A2 alone (soloed in the cut), offline render before
  //        and after Duck; in the fully ducked frames the music is 12 dB lower, before the duck equal. ---
  {
    const st = JSON.parse(JSON.stringify(MIX))
    // A2 soloed: the music alone is heard, the (unmuted) dialogue on A1 still keys the duck.
    for (const t of st.timelines[0].tracks) if (t.id === 'A2') t.solo = true
    await boot(SIZES[0], st)
    const render = () => page.evaluate(async s => {
      const e = document.querySelector(s + '[data-testid="tl-frame"]').__timelineEngine
      if (!e || !e.mix) return null
      await e.mix.whenReady()
      const [L, R] = await e.mix.renderOffline(0, 72)
      const db = (f0, f1) => { const a = f0 * 2000, b = f1 * 2000; let sum = 0; for (let i = a; i < b; i++) sum += (L[i] * L[i] + R[i] * R[i]) / 2; return Math.round(2000 * Math.log10(Math.sqrt(sum / (b - a)) || 1e-6)) / 100 }
      return { before: db(2, 10), down: db(22, 30) }
    }, TL)
    const dry = await render()
    await page.click(TL + '[data-testid="tl-duck-A2"]'); await page.waitForTimeout(150)
    await once(() => page.click(TL + '[data-testid="tl-duck-go"]'))
    const k = keysOf((await T()).state)
    await page.waitForTimeout(300)
    const wet = await render()
    const dDown = dry && wet ? +(wet.down - dry.down).toFixed(2) : null, dBefore = dry && wet ? +(wet.before - dry.before).toFixed(2) : null
    PL.step(dry && wet && Math.abs(dDown + 12) <= 0.5 && Math.abs(dBefore) <= 0.1 && k.some(x => x.gain_db === -12 && x.source_frame <= 22),
      `TLD: the preview mix plays the keys: music alone in frames 22-30 is ${dDown} dB after Duck (want −12), frames 2-10 ${dBefore} dB (want 0) ${JSON.stringify({ dry, wet })}`)
  }

  // --- 7. Dark and light: the popover's texts >= the type floor at AA contrast, controls >= 24 px. ---
  {
    const fg = '#1f2328', primary = '#0053fd', seed = '#ffffff'
    const LIGHT = `:root{--theme-fg:${fg};--ui-base:${fg};--ui-accent:${primary};--dt-primary-solid:${primary};--dt-ring:${primary};--dt-primary-solid-foreground:#fcfcfc;--ui-bg-chrome:color-mix(in srgb,${seed} 92%,#f3f3f3);--ui-bg-sidebar:#f6f8fa;--ui-bg-secondary:color-mix(in srgb,${primary} 11%,color-mix(in srgb,${fg} 7%,transparent));--ui-bg-tertiary:color-mix(in srgb,${primary} 8%,color-mix(in srgb,${fg} 5%,transparent));--ui-text-primary:color-mix(in srgb,${fg} 94%,transparent);--ui-text-secondary:color-mix(in srgb,${fg} 74%,transparent);--ui-text-tertiary:color-mix(in srgb,${fg} 54%,transparent);--ui-text-quaternary:color-mix(in srgb,${fg} 36%,transparent);--ui-stroke-primary:color-mix(in srgb,${primary} 24%,color-mix(in srgb,${fg} 10%,transparent));--ui-stroke-secondary:color-mix(in srgb,${primary} 16%,color-mix(in srgb,${fg} 7%,transparent));--ui-stroke-tertiary:color-mix(in srgb,${primary} 10%,color-mix(in srgb,${fg} 5%,transparent));--ui-red:#cf2d56;--ui-yellow:#c08532;--ui-green:#1f8a65;--ui-cyan:#4c7f8c;--ui-blue:#0053fd;--ui-purple:#9e94d5}html,body,#root{background:${seed};color:${fg}}`
    const theme = css => page.evaluate(c => { document.querySelectorAll('style[data-tl-theme]').forEach(e => e.remove()); if (c) { const st = document.createElement('style'); st.dataset.tlTheme = 'x'; st.textContent = c; document.head.appendChild(st) } }, css)
    for (const [name, css, base] of [['dark', '', [23, 25, 27]], ['light', LIGHT, [255, 255, 255]]]) {
      for (const vp of SIZES) {
        await boot(vp, JSON.parse(JSON.stringify(MIX))); await theme(css); await page.waitForTimeout(250)
        await page.click(TL + '[data-testid="tl-duck-A2"]').catch(() => {}); await page.waitForTimeout(150)
        const m = await page.evaluate(([s, base]) => {
          const parse = c => { let m = c.match(/rgba?\(([^)]+)\)/); if (m) { const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1] }
            m = c.match(/color\(srgb ([^)]+)\)/); if (m) { const p = m[1].split(/[ /]+/).filter(Boolean).map(Number); return [p[0] * 255, p[1] * 255, p[2] * 255, p.length > 3 ? p[3] : 1] } return null }
          const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
          const over = (top, under) => [0, 1, 2].map(i => top[i] * top[3] + under[i] * (1 - top[3]))
          const contrast = el => { const layers = []; for (let n = el; n; n = n.parentElement) { const bg = parse(getComputedStyle(n).backgroundColor); if (bg && bg[3] > 0) { layers.push(bg); if (bg[3] >= 1) break } }
            let b0 = base; for (const l of layers.reverse()) b0 = over(l, b0); const fg = over(parse(getComputedStyle(el).color), b0); const a = lum(fg), b = lum(b0); return Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100 }
          const pop = document.querySelector(s + '[data-testid="tl-duck-pop"]')
          if (!pop) return { pop: false, texts: [], ctlMin: 0 }
          const texts = [...pop.querySelectorAll('*')].filter(e => e.getClientRects().length && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()))
          const ctl = [...pop.querySelectorAll('button,[role=slider]')].map(b => Math.round(b.getBoundingClientRect().height))
          return { pop: true, texts: texts.map(e => ({ t: e.textContent.trim().slice(0, 14), px: parseFloat(getComputedStyle(e).fontSize), c: contrast(e) })), ctlMin: ctl.length ? Math.min(...ctl) : 0 }
        }, [TL, base])
        const bad = m.texts.filter(x => x.px < __typeFloor || x.c < 4.5)
        PL.step(m.pop && m.texts.length >= 11 && bad.length === 0 && m.ctlMin >= 24,
          `TLD ${vp.width} ${name}: every popover text >= ${__typeFloor} px at >= 4.5:1, controls >= 24 px (${m.texts.length} texts, min contrast ${m.texts.length ? Math.min(...m.texts.map(x => x.c)) : '-'}, min control ${m.ctlMin} px${bad.length ? ' bad ' + JSON.stringify(bad) : ''})`)
        await PL.shot(`duck-theme-${name}-${vp.width}`)
      }
    }
    await theme('')
  }
  console.log('TLD pinned: ' + pinned.join(', '))
}
