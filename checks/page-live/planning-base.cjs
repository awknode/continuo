'use strict'
// Film Suite page-live section W20Plan (lane w20-plan; run alone with --only W20Plan). Planning layer base on the Script
// page against the REAL script modules (checks/lib/script-backend.py) and the REAL shot-record rules
// (checks/lib/plan-backend.py over dashboard/planning/shot_plan.py). References: planning board round 2 (variant A,
// panels 1, 2, 3, 4/5/10), DESIGN.md "Planning layer (Script views)"; StudioBinder shot list + storyboard, ShotDeck terms.
// Item 3: the shot list beside the page shows picture, number and the size code from the shot record; an empty shot is a
//   calm solid tile (never dashed).
// Item 4: the Board view: Write | Board in the bar; grids fill the width and reflow; + Shot per scene; drop a Media
//   picture on a card; drag a card to reorder; Hermes' script_view and the published script.view / script.shot.
// Item 5: shot details (tab Shot): Size (MCS = Medium Close Shot, Full Shot), Type, Angle, Movement, Equipment (Drone),
//   Lens 18-135 + Custom mm, Duration, Notes; the picture shows once; values land in the record and on the card.
// Item 6: elements (characters, places, props) with versions: calm portraits, pick through the Media column (Cut's pick),
//   + Prop, New version, a shot picks an element's version.
// No fixed waits: every step waits for a DOM state, the published bridge state, the end of animations or two frames.
const path = require('path')
const http = require('http')
const fs = require('fs')
const { spawn } = require('child_process')
const { FRAME_FAKE, frameData, seedScript } = require('../lib/frame-fake.cjs')
const { setSize, theme } = require('../lib/frame-measure.cjs')
const ROOT = path.resolve(__dirname, '..', '..')
const PY = process.env.HERMES_PYTHON || 'python'

const SCRIPT = `Title: Harbour

EXT. HARBOUR - DAWN

Pink sky over still water. A red fishing boat sits at the quay.

WIDE ON THE QUAY

MARA comes down the stone steps, a letter in her hand.

CLOSE ON THE LETTER

MARA
You kept the boat.

INT. LIGHTHOUSE - NIGHT

The lamp turns.

ANGLE ON THE KEEPER

INSERT THE SWITCH
`

function startPy(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(PY, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let err = ''
    child.stderr.on('data', d => { err += d })
    child.stdout.once('data', d => { try { resolve({ child, port: JSON.parse(String(d)).port }) } catch (e) { reject(new Error('backend: ' + d + err)) } })
    child.once('exit', code => reject(new Error('backend exited ' + code + ': ' + err)))
  })
}
const request = (port, method, p, body) => new Promise((resolve, reject) => {
  const raw = body === undefined ? '' : JSON.stringify(body)
  const rq = http.request({ host: '127.0.0.1', port, path: p, method, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw) } }, res => {
    let out = ''; res.on('data', d => { out += d }); res.on('end', () => { try { resolve(JSON.parse(out)) } catch (e) { reject(e) } })
  })
  rq.on('error', reject); rq.end(raw)
})

function W20_PLAN() {
  const base = window.fakeRest
  window.__w20 = { calls: [], feed: [] }
  window.fakeRest = async (url, opts = {}) => {
    if (url === '/media/feed') return { items: JSON.parse(JSON.stringify(window.__w20.feed)), sources: {} }
    if (url.startsWith('/projects/shot-plan/') || url.startsWith('/projects/elements/')) {
      const body = JSON.parse(JSON.stringify(opts.body || {}))
      window.__w20.calls.push({ url, body })
      return (await window.__w20Plan(url, body)).body
    }
    if (!url.startsWith('/projects/script/')) return base(url, opts)
    const body = JSON.parse(JSON.stringify(opts.body || {}))
    const out = await window.__w20Script(url, body)
    if (out.status === 409) { const e = new Error('409: ' + JSON.stringify(out.body)); e.statusCode = 409; e.body = out.body; throw e }
    return out.body
  }
}

module.exports = PL => async () => {
  const page = PL.page
  const at = 'W20Plan'
  const SS = '[data-slot="script"] '
  const scr = fs.mkdtempSync(path.join(process.env.TMPDIR || require('os').tmpdir(), 'w20-plan-'))
  const sb = await startPy([path.join(ROOT, 'checks', 'lib', 'script-backend.py'), path.join(ROOT, 'backend', 'film-suite'), path.join(scr, 'exports')])
  const pb = await startPy([path.join(ROOT, 'checks', 'lib', 'plan-backend.py'), path.join(ROOT, 'backend', 'film-suite')])
  await page.exposeFunction('__w20Script', (url, body) => request(sb.port, 'POST', '/call', { url, body })).catch(() => {})
  await page.exposeFunction('__w20Plan', (url, body) => request(pb.port, 'POST', '/call', { url, body })).catch(() => {})
  const until = (fn, arg, ms = 8000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true).catch(() => false)
  const frames = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))))
  const settled = () => page.evaluate(() => Promise.all(document.getAnimations().map(a => a.finished.catch(() => null))).then(() => true))
  const pushBefore = PL.pushEvents
  const fix = frameData()
  const PIC = 'imgjob_' + 'c'.repeat(32)
  let n = 0
  const mount = async (size, feed) => {
    const PROJECT = { project_id: 'prj_' + (['8', '9', 'a', 'b', 'e', 'f'][n++ % 6]).repeat(32), name: 'Harbour', revision: 1 }
    await request(sb.port, 'POST', '/reset', { project_id: PROJECT.project_id, fountain: SCRIPT })
    const real = (await request(sb.port, 'POST', '/call', { url: '/projects/script/read', body: { view: 'structured' } })).body
    await setSize(PL, size)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'script' })
    PL.shootLive = false
    PL.pushEvents = true
    await PL.install('full', { before: [seedScript(fix), FRAME_FAKE, W20_PLAN] })
    await page.evaluate(f => { window.__w20.feed = f }, feed(real.derived.shots))
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 5200 + Math.floor(Math.random() * 1000) }) }, PROJECT)
    await until(s => Boolean(document.querySelector(s + '[data-testid="script-page"] .cm-content .cm-line')), SS, 12000)
    await until(() => { const b = window.__fm && window.__fm.bridge.states; const l = b && b[b.length - 1]; return Boolean(l && l.script && l.script.state === 'ready') }, null)
    await frames()
    return { PROJECT, shots: real.derived.shots }
  }
  try {
    // ---- Item 3: the shot list beside the page (board panel 1): picture, number, size code; calm empty tile.
    for (const size of [{ tag: '1600', w: 1600, h: 1000, frame: null }, { tag: '496', w: 496, h: 790, frame: { w: 496, h: 790 } }]) {
      // The record: 1.1 WIDE ON THE QUAY = WS, 1.2 CLOSE ON THE LETTER = MCS with the picture; others unset.
      await request(pb.port, 'POST', '/reset', {})
      const { shots } = await mount(size, s => [{ kind: 'image', module: 'image', item_id: PIC, label: 'letter', kept: true, kept_name: 'letter', prompt: 'letter', width: 64, height: 36, finished_at: Date.now() / 1000, tags: [] }])
      const w = await request(pb.port, 'POST', '/call', { url: '/projects/shot-plan/write', body: { expected_revision: 0, changes: [{ shot: shots[0].id, details: { size: 'WS' } }, { shot: shots[1].id, details: { size: 'MCS', move: 'dolly_in' }, pictures: [{ item: PIC }] }] } })
      // The page reads the record on media.changed (what the route announces after a write).
      await page.evaluate(() => window.__emit && window.__emit('media.changed', {}))
      const shown = await until(([s, id]) => { const e = document.querySelector(s + `[data-testid="script-shot"][data-shot="${id}"]`); return Boolean(e && e.dataset.picture && e.querySelector('[data-testid="script-shot-size"]')) }, [SS, shots[1].id], 8000)
      for (const mode of ['dark', 'light']) {
        await theme(page, mode); await settled(); await frames()
        const m = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="script-shot"]')].map(e => {
          const f = e.querySelector('.fss2-shot-frame'), cs = getComputedStyle(f), sz = e.querySelector('[data-testid="script-shot-size"]')
          return { id: e.dataset.shot, pic: e.dataset.picture || null, size: sz ? sz.textContent : null, sizeShown: Boolean(sz && sz.getClientRects().length && getComputedStyle(sz).display !== 'none'), num: (e.querySelector('.fss2-shot-num') || {}).textContent, dashed: cs.borderTopStyle === 'dashed', fill: cs.backgroundColor, text: e.textContent.replace(/\s+/g, ' ').trim() }
        }), SS)
        const byId = Object.fromEntries(m.map(x => [x.id, x]))
        const a = byId[shots[0].id], b = byId[shots[1].id], empty = m.filter(x => !x.pic)
        const wide = size.tag === '1600'
        PL.step(Boolean(w.body && w.body.ok) && shown && a && b && b.pic === PIC && b.size === 'MCS' && a.size === 'WS' && !m.some(x => /Dolly/.test(x.text)) &&
          (!wide || (a.sizeShown && b.sizeShown)) && empty.length >= 2 && empty.every(x => !x.dashed && !/rgba\(0, 0, 0, 0\)|transparent/.test(x.fill)),
          `${at} item 3 ${size.tag} ${mode}: shot list = picture (record's first), number, size code from the record (no movement); empty shots a solid tile, never dashed ${JSON.stringify(m)}`)
        // w33-design GEM-210: the shot record's picture (no shot:<id> tag) is the one source for margin, inspector Shots list
        // and scene strip; a compact margin entry is a square >= 24 px thumbnail, never a squeezed sliver.
        const src = await page.evaluate(([s, id]) => {
          const ins = document.querySelector(s + `[data-testid="script-insp-shot"][data-shot="${id}"]`)
          const strip = [...document.querySelectorAll(s + '[data-testid="script-strip-cell"]')].map(c => c.querySelector('img')).filter(Boolean).length
          const thumbs = [...document.querySelectorAll(s + '[data-testid="script-shot"][data-picture] .fss2-shot-frame')].map(f => { const r = f.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)] })
          return { insp: ins ? ins.dataset.picture || null : 'none', strip, thumbs }
        }, [SS, shots[1].id])
        PL.step((src.insp === PIC || src.insp === 'none') && src.strip >= 1 && src.thumbs.length >= 1 && src.thumbs.every(([w, h]) => w >= 24 && h >= 24),
          `${at} GEM-210 ${size.tag} ${mode}: the record's picture shows in the inspector Shots list and the scene strip as in the margin; margin thumbnails are >= 24x24 ${JSON.stringify(src)}`)
      }
      await PL.shot(`w20-plan-item3-${size.tag}-dark`)
    }
    // ---- Item 4: the Board view (board panel 2): Write | Board in the bar; per scene a grid that fills the width and
    // reflows; "+ Shot" per scene appends a Shot line; a Media picture dropped on a card joins the shot; a card dragged onto
    // another reorders (the record's board order); Hermes switches the view with script_view and reads script.view.
    const agent = (a, payload) => page.evaluate(async ([a, p]) => {
      const B = window.__fm.bridge
      const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
      const now = Date.now() / 1000
      B.pending.push({ schema: 'studio.suite-ui-action/1', action_id: id, window_id: B.window, action: a, payload: p, created_at: now, expires_at: now + 30 })
      window.__emit('bridge.action', { surface: 'suite', window_id: B.window, action_id: id })
      return new Promise(resolve => { const tick = () => { const k = B.acks.find(x => x.action_id === id); if (k) resolve(k.ack); else requestAnimationFrame(tick) }; tick() })
    }, [a, payload])
    const lastScript = () => page.evaluate(() => { const b = window.__fm.bridge.states; const l = b[b.length - 1]; return l && l.script ? { view: l.script.view, shot: l.script.shot } : null })
    const boardGeom = () => page.evaluate(s => {
      const b = document.querySelector(s + '[data-testid="plan-board"]'); if (!b) return null
      const br = b.getBoundingClientRect()
      const grids = [...b.querySelectorAll('[data-testid="plan-grid"]')].map(g => {
        const cards = [...g.querySelectorAll('[data-testid="plan-card"]')].map(c => { const f = c.querySelector('[data-testid="plan-card-frame"]').getBoundingClientRect(); return { l: Math.round(f.left), t: Math.round(f.top), w: Math.round(f.width), h: Math.round(f.height), r: getComputedStyle(c.querySelector('[data-testid="plan-card-frame"]')).borderTopLeftRadius, dashed: getComputedStyle(c.querySelector('[data-testid="plan-card-frame"]')).borderTopStyle === 'dashed' } })
        const gr = g.getBoundingClientRect(), last = cards.length ? Math.max(...cards.map(c => c.l + c.w)) : 0
        // The tracks (auto-fill) as laid out: the columns span the grid's width (tracks + gaps = width), so the grid fills
        // the width whatever the card count; cols = the track count.
        const cs = getComputedStyle(g), tracks = cs.gridTemplateColumns.split(' ').map(parseFloat).filter(Number.isFinite), gap = parseFloat(cs.columnGap) || 0
        const span = tracks.reduce((a, b) => a + b, 0) + gap * Math.max(0, tracks.length - 1)
        return { w: Math.round(gr.width), cols: tracks.length, cards, rightGap: Math.round(gr.width - span), lastRight: Math.round(gr.right - last) }
      })
      const desk = document.querySelector(s + '.fss2-desk')
      return { w: Math.round(br.width), hscroll: b.scrollWidth > b.clientWidth + 1, page: document.scrollingElement.scrollWidth > document.scrollingElement.clientWidth + 1, deskHidden: Boolean(desk && desk.hidden), grids, adds: b.querySelectorAll('[data-testid="plan-add-shot"]').length, scenes: b.querySelectorAll('[data-testid="plan-scene"]').length }
    }, SS)
    for (const size of [{ tag: '1600', w: 1600, h: 1000, frame: null }, { tag: '1024', w: 1024, h: 900, frame: { w: 1024, h: 900 } }, { tag: '496', w: 496, h: 790, frame: { w: 496, h: 790 } }]) {
      await request(pb.port, 'POST', '/reset', {})
      const { shots } = await mount(size, () => [{ kind: 'image', module: 'image', item_id: PIC, label: 'letter', kept: true, kept_name: 'letter', prompt: 'letter', width: 64, height: 36, finished_at: Date.now() / 1000, tags: [] }])
      await page.click(SS + '[data-testid="script-view-board"]')
      const on = await until(s => Boolean(document.querySelector(s + '[data-testid="plan-board"] [data-testid="plan-card"]')), SS)
      await settled(); await frames()
      const g = await boardGeom()
      const pub = await until(() => { const b = window.__fm.bridge.states; const l = b[b.length - 1]; return Boolean(l && l.script && l.script.view === 'board') }, null)
      // Fill: the grid's last column ends within one gap (12 px) + rounding of the grid's right edge; every frame 16:9, radius 0, not dashed.
      PL.step(on && pub && g && g.deskHidden && !g.hscroll && !g.page && g.scenes === 2 && g.adds === 2 && g.grids.every(x => x.cards.every(c => Math.abs(c.w / c.h - 16 / 9) < 0.03 && c.r === '0px' && !c.dashed && c.w >= 150) && x.rightGap <= 1),
        `${at} item 4 ${size.tag}: Board = per-scene grids filling the width (no gap at the right), 16:9 radius-0 tiles, one + Shot per scene, no horizontal scroll, script.view board published ${JSON.stringify({ on, pub, w: g && g.w, grids: g && g.grids.map(x => ({ w: x.w, cols: x.cols, n: x.cards.length, rightGap: x.rightGap, c0: x.cards[0] })), hscroll: g && g.hscroll, page: g && g.page, adds: g && g.adds })}`)
      if (size.tag === '1600') {
        // Reflow: the same grid at a narrower container has fewer columns per row and still fills.
        const cols1600 = g.grids[0].cols
        // + Shot in scene 1: one more card in that grid (the script got a Shot line), the new shot selected.
        const before = g.grids[0].cards.length
        await page.click(SS + '[data-testid="plan-scene"]:first-child [data-testid="plan-add-shot"]')
        const added = await until(([s, n]) => document.querySelectorAll(s + '[data-testid="plan-scene"]:first-child [data-testid="plan-card"]').length === n + 1, [SS, before], 10000)
        const read = (await request(sb.port, 'POST', '/call', { url: '/projects/script/read', body: { view: 'structured' } })).body
        const sel = await until(() => { const b = window.__fm.bridge.states; const l = b[b.length - 1]; return Boolean(l && l.script && /^sh-/.test(l.script.shot || '')) }, null)
        PL.step(added && read.derived.shots.filter(s => s.scene === shots[0].scene).length === before + 1 && sel, `${at} item 4 1600: + Shot appends a Shot line to the scene (script read ${read.derived.shots.length} shots), its card appears and is selected (script.shot published)`)
        // Drop the Media picture on card 1.1 (the Media column's own drag payload).
        await page.evaluate(([s, id, pic]) => {
          const card = document.querySelector(s + `[data-testid="plan-card"][data-shot="${id}"]`)
          const dt = new DataTransfer(); dt.setData('application/x-fsh-bin', JSON.stringify({ id: pic, kind: 'image', label: 'letter' }))
          for (const type of ['dragenter', 'dragover', 'drop']) card.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }))
        }, [SS, shots[0].id, PIC])
        const dropped = await until(([s, id, pic]) => { const c = document.querySelector(s + `[data-testid="plan-card"][data-shot="${id}"]`); return Boolean(c && c.dataset.picture === pic) }, [SS, shots[0].id, PIC])
        const doc1 = await request(pb.port, 'GET', '/doc')
        PL.step(dropped && doc1.shots[shots[0].id] && doc1.shots[shots[0].id].pictures[0].item === PIC, `${at} item 4 1600: a Media picture dropped on card 1.1 joins the shot record (pictures ${JSON.stringify(doc1.shots[shots[0].id] && doc1.shots[shots[0].id].pictures)}) and shows on the card`)
        // Reorder: drag card 1.2 onto 1.1 -> the scene's board order is [1.2, 1.1, ...]; the cards follow; the script is unchanged.
        await page.evaluate(([s, from, to]) => {
          const a = document.querySelector(s + `[data-testid="plan-card"][data-shot="${from}"]`), b = document.querySelector(s + `[data-testid="plan-card"][data-shot="${to}"]`)
          const dt = new DataTransfer(); a.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }))
          for (const type of ['dragenter', 'dragover', 'drop']) b.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }))
        }, [SS, shots[1].id, shots[0].id])
        const reordered = await until(([s, a, b]) => { const ids = [...document.querySelectorAll(s + '[data-testid="plan-scene"]:first-child [data-testid="plan-card"]')].map(c => c.dataset.shot); return ids[0] === a && ids[1] === b }, [SS, shots[1].id, shots[0].id])
        const doc2 = await request(pb.port, 'GET', '/doc')
        const read2 = (await request(sb.port, 'POST', '/call', { url: '/projects/script/read', body: { view: 'structured' } })).body
        PL.step(reordered && JSON.stringify((doc2.board_order[shots[0].scene] || []).slice(0, 2)) === JSON.stringify([shots[1].id, shots[0].id]) && read2.derived.shots[0].id === shots[0].id,
          `${at} item 4 1600: dragging card 1.2 onto 1.1 reorders the Board (record board_order ${JSON.stringify(doc2.board_order)}), the script's order stays`)
        await PL.shot('w20-plan-item4-board-1600-dark')
        // Reflow: 1100 px wide frame -> fewer columns, still filling.
        await setSize(PL, { tag: '1100', w: 1100, h: 900, frame: { w: 1100, h: 900 } }); await settled(); await frames()
        const g2 = await boardGeom()
        // Reflow: at each width the track count is what fits (auto-fill, min 176 px, 12 px gap) and the tracks fill the width.
        const fits = x => x.cols === Math.max(1, Math.floor((x.w + 12) / (176 + 12)))
        PL.step(g2 && g2.grids[0].w !== g.grids[0].w && g2.grids[0].cols !== cols1600 && fits(g.grids[0]) && fits(g2.grids[0]) && g2.grids.every(x => x.rightGap <= 1) && !g2.hscroll,
          `${at} item 4: the grid reflows with its width (${g.grids[0].w} px: ${cols1600} columns, ${g2 && g2.grids[0].w} px: ${g2 && g2.grids[0].cols}), each the count that fits, and still fills it`)
        // Hermes: script_view write -> the page shows Write, script.view write published.
        const ack = await agent('script_view', { view: 'write' })
        const back = await until(s => { const d = document.querySelector(s + '.fss2-desk'); return Boolean(d && !d.hidden && !document.querySelector(s + '[data-testid="plan-board"]')) }, SS)
        const st = await until(() => { const b = window.__fm.bridge.states; const l = b[b.length - 1]; return Boolean(l && l.script && l.script.view === 'write') }, null)
        // Changed by w20-plan2 (Previz stage 1): previz is a view now; an unknown view (grid) is the refused one, as strict.
        const bad = await agent('script_view', { view: 'grid' })
        PL.step(Boolean(ack && ack.ok) && back && st && bad && bad.ok === false, `${at} item 4: Hermes' script_view {view: write} shows Write and publishes script.view; grid is refused ${JSON.stringify({ ack, bad })}`)
      }
      if (size.tag === '496') await PL.shot('w20-plan-item4-board-496-dark')
    }
    // ---- Item 5: shot details (board panel 3) with the professional vocabulary; the board's known errors fixed.
    {
      await request(pb.port, 'POST', '/reset', {})
      const { shots } = await mount({ tag: '1600', w: 1600, h: 1000, frame: null }, () => [{ kind: 'image', module: 'image', item_id: PIC, label: 'letter', kept: true, kept_name: 'letter', prompt: 'letter', width: 64, height: 36, finished_at: Date.now() / 1000, tags: [] }])
      await request(pb.port, 'POST', '/call', { url: '/projects/shot-plan/write', body: { expected_revision: 0, changes: [{ shot: shots[1].id, pictures: [{ item: PIC, role: 'storyboard' }] }] } })
      await page.evaluate(() => window.__emit && window.__emit('media.changed', {}))
      await page.click(SS + '[data-testid="script-view-board"]')
      await until(([s, id]) => { const c = document.querySelector(s + `[data-testid="plan-card"][data-shot="${id}"]`); return Boolean(c && c.dataset.picture) }, [SS, shots[1].id])
      await page.click(SS + `[data-testid="plan-card"][data-shot="${shots[1].id}"]`)
      const tab = await until(([s, id]) => { const e = document.querySelector(s + `[data-testid="plan-shot-tab"][data-shot="${id}"]`); return Boolean(e) }, [SS, shots[1].id])
      const v = await page.evaluate(s => {
        const root = document.querySelector(s + '[data-testid="plan-shot-tab"]')
        const opts = f => [...root.querySelectorAll(`[data-testid="plan-${f}"] option`)].map(o => ({ v: o.value, t: o.textContent }))
        const rows = [...root.querySelectorAll('.fw-prow > .fw-lbl')].map(e => e.textContent)
        return { size: opts('size'), move: opts('move'), equipment: opts('equipment'), lens: opts('lens'), rows, headImgs: root.querySelectorAll('[data-testid="plan-shot-head"] img, [data-testid="plan-shot-head"] .fpl-frame').length, pics: root.querySelectorAll('[data-testid="plan-picture"]').length, selTab: (document.querySelector(s + '[role="tab"][aria-selected="true"]') || {}).textContent }
      }, SS)
      const sizes = v.size.map(o => o.t)
      // Changed by w20-plan2 (A3, owner review): the field "Type" reads "Framing"; same rows, same order, same strictness.
      PL.step(tab && v.selTab === 'Shot' && JSON.stringify(v.rows) === JSON.stringify(['Size', 'Framing', 'Angle', 'Movement', 'Equipment', 'Lens', 'Duration', 'Notes']) &&
        sizes.includes('MCS · Medium Close Shot') && sizes.includes('FS · Full Shot') && !sizes.some(x => /Cowboy/.test(x)) &&
        !v.move.some(o => /drone/i.test(o.v + o.t)) && v.equipment.some(o => o.v === 'drone' && o.t === 'Drone') &&
        JSON.stringify(v.lens.map(o => o.v)) === JSON.stringify(['', '18', '24', '35', '50', '85', '135', 'custom']) && v.headImgs === 0 && v.pics === 1,
        `${at} item 5: a clicked card opens tab Shot: Size·Type·Angle·Movement·Equipment·Lens·Duration·Notes; MCS = Medium Close Shot, Full Shot; Drone only under Equipment; lens 18-135 + Custom; the picture once (Pictures), none in the head ${JSON.stringify(v)}`)
      // Set Size MCS, Movement Dolly in, Lens custom 28 mm, Duration 4.5 -> the record, the card line and the shot list follow.
      const sel = async (f, val) => { await page.selectOption(SS + `[data-testid="plan-${f}"]`, val) }
      await sel('size', 'MCS')
      const gotSize = await until(() => window.__w20.calls.some(c => c.url === '/projects/shot-plan/write' && JSON.stringify(c.body.changes).includes('"MCS"')), null)
      await until(([s, id]) => { const c = document.querySelector(s + `[data-testid="plan-card"][data-shot="${id}"] [data-testid="plan-card-codes"]`); return Boolean(c && c.textContent === 'MCS') }, [SS, shots[1].id])
      await sel('move', 'dolly_in')
      await until(([s, id]) => { const c = document.querySelector(s + `[data-testid="plan-card"][data-shot="${id}"] [data-testid="plan-card-codes"]`); return Boolean(c && c.textContent === 'MCS · Dolly in') }, [SS, shots[1].id])
      await sel('lens', 'custom')
      await until(s => Boolean(document.querySelector(s + '[data-testid="plan-lens-mm"] input')), SS)
      await page.fill(SS + '[data-testid="plan-lens-mm"] input', '28')
      await until(() => window.__w20.calls.some(c => c.url === '/projects/shot-plan/write' && JSON.stringify(c.body.changes).includes('"lens":28')), null)
      await page.fill(SS + '[data-testid="plan-dur"] input', '4.5')
      await until(([s, id]) => { const c = document.querySelector(s + `[data-testid="plan-card"][data-shot="${id}"] [data-testid="plan-card-codes"]`); return Boolean(c && c.textContent === 'MCS · Dolly in · 4.5 s') }, [SS, shots[1].id])
      const doc = await request(pb.port, 'GET', '/doc')
      const det = doc.shots[shots[1].id].details
      const sec = await page.evaluate(s => ((document.querySelector(s + '[data-testid="plan-sec-details"] .fw-sec-sum') || document.querySelector(s + '[data-testid="plan-sec-details"]')) || {}).textContent || '', SS)
      PL.step(gotSize && det.size === 'MCS' && det.move === 'dolly_in' && det.lens === 28 && det.dur === 4.5, `${at} item 5: Size, Movement, a custom 28 mm lens and 4.5 s land in the shot record and the card reads "MCS · Dolly in · 4.5 s" ${JSON.stringify({ det, sec: sec.slice(0, 80) })}`)
      // Tafel 4 grammar on the Shot tab: one label column (68 px + 8), every control on one left edge and one right edge,
      // control heights 28; the bar's Write | Board shows which view is on (selected fill differs from its neighbour).
      const geo = await page.evaluate(s => {
        const rows = [...document.querySelectorAll(s + '[data-testid="plan-shot-tab"] .fpl-rows > .fw-prow')]
        const r = rows.map(row => { const l = row.querySelector('.fw-lbl').getBoundingClientRect(), el = row.querySelector('.fw-pctl').firstElementChild, c = el.getBoundingClientRect(); return { num: el.classList.contains('fw-num'), lab: Math.round(l.left), ctl: Math.round(c.left), right: Math.round(c.right), h: Math.round(c.height) } })
        const seg = [...document.querySelectorAll(s + '[data-testid="script-views"] button')].map(b => getComputedStyle(b).backgroundColor)
        return { r, seg }
      }, SS)
      // A number field keeps the block's own width (96 px, at the value edge: DESIGN.md Field), so it shares the right edge.
      const one = (k, rows = geo.r) => new Set(rows.map(x => x[k])).size === 1
      PL.step(geo.r.length === 8 && one('lab') && one('ctl', geo.r.filter(x => !x.num)) && one('right') && geo.r.slice(0, 7).every(x => x.h === 28) && geo.r[0].ctl - geo.r[0].lab === 76 && geo.seg[0] !== geo.seg[1],
        `${at} item 5: Shot tab rows on the inspector grammar (label 68 + 8, one left edge for menus and text, one right edge for all, controls 28 px); Write | Board selected differs from its neighbour ${JSON.stringify(geo)}`)
      // Hermes selects a shot: script_shot {shot} -> tab Shot of that shot, script.shot published.
      const ack = await agent('script_shot', { shot: shots[0].id })
      const t2 = await until(([s, id]) => Boolean(document.querySelector(s + `[data-testid="plan-shot-tab"][data-shot="${id}"]`)), [SS, shots[0].id])
      const pub = await until(id => { const b = window.__fm.bridge.states; const l = b[b.length - 1]; return Boolean(l && l.script && l.script.shot === id) }, shots[0].id)
      PL.step(Boolean(ack && ack.ok) && t2 && pub, `${at} item 5: Hermes' script_shot {shot} shows that shot's details and publishes script.shot ${JSON.stringify(ack)}`)
      for (const mode of ['dark', 'light']) { await theme(page, mode); await settled(); await frames(); await PL.shot(`w20-plan-item5-details-1600-${mode}`) }
    }
    // ---- Item 6: elements and versions (board panels 4/5/10): on the Board with nothing selected the inspector lists the
    // script's characters and places (calm initial portraits); a click on a portrait shows the Media column and the next
    // picture clicked there joins that version (Cut's pick); "+ Prop" adds a prop; a new version; a shot names an element
    // and picks its version (the shot record).
    {
      const PROJ = { project_id: 'prj_' + 'd'.repeat(32), name: 'Harbour', revision: 1 }
      await request(sb.port, 'POST', '/reset', { project_id: PROJ.project_id, fountain: SCRIPT })
      const real = (await request(sb.port, 'POST', '/call', { url: '/projects/script/read', body: { view: 'structured' } })).body
      await request(pb.port, 'POST', '/reset', { derived: real.derived, references: [] })
      const { shots } = await mount({ tag: '1600', w: 1600, h: 1000, frame: null }, () => [{ kind: 'image', module: 'image', item_id: PIC, label: 'mara', kept: true, kept_name: 'mara', prompt: 'mara', width: 64, height: 36, finished_at: Date.now() / 1000, tags: [] }])
      await page.click(SS + '[data-testid="script-view-board"]')
      const listed = await until(s => document.querySelectorAll(s + '[data-testid="plan-element"]').length >= 3, SS)
      const e0 = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="plan-element"]')].map(e => { const p = e.querySelector('[data-testid="plan-portrait"]'); const cs = getComputedStyle(p); return { key: e.dataset.key, kind: e.dataset.kind, pic: p.dataset.picture || null, w: Math.round(p.getBoundingClientRect().width), r: cs.borderTopLeftRadius, dashed: cs.borderTopStyle === 'dashed', initial: (p.querySelector('.fpl-ini-t') || {}).textContent, plusShown: getComputedStyle(p.querySelector('.fpl-ini-plus')).visibility } }), SS)
      const mara = e0.find(x => x.key === 'mara')
      PL.step(listed && mara && mara.kind === 'character' && e0.some(x => x.key === 'harbour' && x.kind === 'place') && e0.every(x => !x.pic && x.w === 32 && x.r === '0px' && !x.dashed && x.plusShown === 'hidden'),
        `${at} item 6: nothing selected on the Board = the script's elements (characters, places) with calm 32 px initial portraits, no dashed outline, "+" hidden at rest ${JSON.stringify(e0)}`)
      // Pick: portrait -> Media column -> click the picture.
      await page.click(SS + '[data-testid="plan-element"][data-key="mara"] [data-testid="plan-portrait"]')
      const col = await until(pic => { const t = document.querySelector(`[data-testid="media-col-item"][data-job-id="${pic}"] .fmc-tile`); return Boolean(t && t.getClientRects().length) }, PIC, 10000)
      if (col) await page.click(`[data-testid="media-col-item"][data-job-id="${PIC}"] .fmc-tile`)
      const got = await until(([s, pic]) => { const p = document.querySelector(s + '[data-testid="plan-element"][data-key="mara"] [data-testid="plan-portrait"]'); return Boolean(p && p.dataset.picture === pic) }, [SS, PIC], 8000)
      const doc = await request(pb.port, 'GET', '/elements')
      const m = doc.elements.find(e => e.key === 'mara')
      PL.step(col && got && m && m.versions[0].pictures[0] === PIC, `${at} item 6: MARA's portrait opens the Media column as picker; the picture clicked there becomes version 1's primary (record ${JSON.stringify(m && m.versions)})`)
      // + Prop and a new version.
      // Changed by w20-plan2 (A2, owner review): one add menu (+ Element: Character / Place / Prop) replaces "+ Prop"; a
      // one-version element has no version menu, its row's "+" adds the version. Same results asserted below.
      await page.selectOption(SS + '[data-testid="plan-add-element"]', 'prop')
      const prop = await until(s => Boolean(document.querySelector(s + '[data-testid="plan-element"][data-kind="prop"]')), SS)
      await page.hover(SS + '[data-testid="plan-element"][data-key="mara"]')
      await page.click(SS + '[data-testid="plan-element"][data-key="mara"] [data-testid="plan-element-add-version"]')
      const two = await until(s => document.querySelectorAll(s + '[data-testid="plan-element"][data-key="mara"] [data-testid="plan-element-version"] option').length === 3, SS)
      const doc2 = await request(pb.port, 'GET', '/elements')
      PL.step(prop && two && doc2.elements.some(e => e.kind === 'prop') && doc2.elements.find(e => e.key === 'mara').versions.length === 2, `${at} item 6: + Prop adds a prop; New version adds MARA's second version (${JSON.stringify(doc2.elements.map(e => [e.key, e.kind, e.versions.length]))})`)
      await PL.shot('w20-plan-item6-elements-1600-dark')
      // A shot names MARA in its second version.
      await page.click(SS + `[data-testid="plan-card"][data-shot="${shots[0].id}"]`)
      await until(s => Boolean(document.querySelector(s + '[data-testid="plan-shot-element-add"]')), SS)
      await page.selectOption(SS + '[data-testid="plan-shot-element-add"]', 'mara')
      await until(s => Boolean(document.querySelector(s + '[data-testid="plan-shot-element"][data-key="mara"]')), SS)
      const v2 = doc2.elements.find(e => e.key === 'mara').versions[1].id
      await page.selectOption(SS + '[data-testid="plan-shot-element"][data-key="mara"] [data-testid="plan-shot-element-version"]', v2)
      const ok = await until(([sh, v]) => window.__w20.calls.some(c => c.url === '/projects/shot-plan/write' && JSON.stringify(c.body.changes).includes(v)), [shots[0].id, v2])
      const plan = await request(pb.port, 'GET', '/doc')
      // Changed by w20-plan2 (contract 1, owner steer): the shot's element also carries the element's immutable id (stricter).
      const maraId = doc2.elements.find(e => e.key === 'mara').id
      PL.step(ok && /^el-[0-9a-f]{8}$/.test(maraId) && JSON.stringify(plan.shots[shots[0].id].elements) === JSON.stringify([{ id: maraId, key: 'mara', version: v2 }]), `${at} item 6: shot 1.1 names MARA in version 2 (shot record ${JSON.stringify(plan.shots[shots[0].id].elements)})`)
      await PL.shot('w20-plan-item6-shot-elements-1600-dark')
    }
  } finally {
    PL.pushEvents = pushBefore
    sb.child.kill(); pb.child.kill()
  }
}
