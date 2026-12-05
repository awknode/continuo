'use strict'
// Film Suite page-live section ScriptShots (lane w5-script; run alone with --only ScriptShots).
// Board E21 panel 1: the shots at the margin of the Script page Write, against the REAL script modules
// (checks/lib/script-backend.py, as ScriptWrite). Every Shot line has a stable id (derived.shots); its
// margin entry sits at the line's height beside the page and shows the assigned picture (a Media picture
// tagged shot:<id>) as its frame with the number <scene>.<n>; a shot without picture shows only its number
// (and + Frame, item 4). Click opens the picture in Media. "Shots" toggles the margin.
// Item 2 page step: a shot typed above an assigned one leaves the picture on its shot (id, not position).
// Measured at 1600 x 1000 and 496 x 790, dark and light (AA, controls >= 24 px, radius pictures 0).
const fs = require('fs')
const path = require('path')
const http = require('http')
const { spawn } = require('child_process')
const { FRAME_FAKE, frameData, seedScript } = require('../lib/frame-fake.cjs')
const { audit, setSize, theme } = require('../lib/frame-measure.cjs')
const { scriptBar } = require('../lib/script-bar.cjs') // lane p5c-scr: the toolbar's entries at every width (More at <= 900 px)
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

JONAS
Someone had to.

INT. BUS - NIGHT

Rain on the window.

ANGLE ON MARA
`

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

function SCRIPT_REAL() {
  const base = window.fakeRest
  window.__ss = { calls: [], feed: [], marks: { revision: 0, items: {} }, markWrites: [], shotOf: {}, keepMarks: [], submits: [] }
  window.fakeRest = async (url, opts = {}) => {
    // Lane w6-link: like image-producer submit/workflow-submit + keep (producer_1.py): shot_id goes into the
    // job's recipe; Keep of such a job writes the Media mark shot:<id> (other tags stay). The feed shows the
    // marks' tags (feed_1.py merges them) and every picture Generate made.
    if (url === '/projects/image-producer/submit' || url === '/projects/image-producer/workflow-submit') {
      const out = await base(url, opts)
      const S = window.__ss, ids = out && out.run ? out.run.jobs.map(j => j.image_producer_job_id) : out ? [out.image_producer_job_id] : []
      S.submits.push({ url, shot_id: opts.body.shot_id ?? null, references: opts.body.references || null, ids })
      for (const id of ids) { if (opts.body.shot_id && !S.shotOf[id]) S.shotOf[id] = opts.body.shot_id; if (!S.feed.some(f => f.item_id === id)) S.feed.push({ kind: 'image', module: 'image', item_id: id, label: opts.body.prompt, prompt: opts.body.prompt, width: 64, height: 36, finished_at: Date.now() / 1000, tags: [] }) }
      return out
    }
    if (url === '/projects/image-producer/keep') {
      const out = await base(url, opts)
      const S = window.__ss, id = opts.body.image_producer_job_id, shot = S.shotOf[id], M = S.marks
      const f = S.feed.find(x => x.item_id === id); if (f) { f.kept = true; f.kept_name = opts.body.name }
      if (shot) { const tags = ((M.items[id] || {}).tags || []).filter(t => !t.startsWith('shot:')).concat(['shot:' + shot]); M.items[id] = { ...(M.items[id] || {}), tags }; M.revision += 1; S.keepMarks.push({ item_id: id, tags }) }
      setTimeout(() => window.__emit && window.__emit('media.changed', { owner_scope: opts.body.owner_scope }), 30)
      return shot ? { ...out, shot_id: shot } : out
    }
    if (url === '/media/feed') return { items: JSON.parse(JSON.stringify(window.__ss.feed)).map(f => window.__ss.marks.items[f.item_id] && window.__ss.marks.items[f.item_id].tags ? { ...f, tags: window.__ss.marks.items[f.item_id].tags } : f), sources: {} }
    // Media marks as /media/marks/* answer them (feed_1.py): revision, items {id: {tags}}.
    const M = window.__ss.marks
    if (url === '/media/marks/read') return { schema: 'studio.media-marks/1', owner_scope: opts.body.owner_scope, exists: M.revision > 0, revision: M.revision, updated_at: null, items: JSON.parse(JSON.stringify(M.items)) }
    if (url === '/media/marks/write') {
      const b = JSON.parse(JSON.stringify(opts.body)); window.__ss.markWrites.push(b)
      if (b.expected_revision !== M.revision) return { error: { code: 'media_marks_conflict', message: 'changed' } }
      for (const c of b.changes) { if (c.tags) M.items[c.item_id] = { ...(M.items[c.item_id] || {}), tags: c.tags } }
      M.revision += 1
      return { schema: 'studio.media-marks/1', owner_scope: b.owner_scope, exists: true, revision: M.revision, updated_at: null, items: JSON.parse(JSON.stringify(M.items)) }
    }
    if (!url.startsWith('/projects/script/')) return base(url, opts)
    const body = JSON.parse(JSON.stringify(opts.body || {}))
    window.__ss.calls.push({ url, body })
    const out = await window.__shotsScriptCall(url, body)
    if (out.status === 409) { const e = new Error('409: ' + JSON.stringify(out.body)); e.statusCode = 409; e.body = out.body; throw e }
    return out.body
  }
}

module.exports = PL => async () => {
  const page = PL.page
  const at = 'ScriptShots'
  const SS = '[data-slot="script"] '
  const scr = fs.mkdtempSync(path.join(process.env.TMPDIR || require('os').tmpdir(), 'script-shots-'))
  const { child, port } = await startBackend(path.join(scr, 'exports'))
  const realRead = () => request(port, 'POST', '/call', { url: '/projects/script/read', body: { view: 'structured' } }).then(o => o.body)
  await page.exposeFunction('__shotsScriptCall', (url, body) => request(port, 'POST', '/call', { url, body })).catch(() => {})
  const pushBefore = PL.pushEvents
  const fix = frameData()
  let n = 0
  try {
    for (const size of [{ tag: '1600', w: 1600, h: 1000, frame: null }, { tag: '496', w: 496, h: 790, frame: { w: 496, h: 790 } }]) {
      const W = size.tag
      const PROJECT = { project_id: 'prj_' + (['5', '6'][n++]).repeat(32), name: 'Harbour film', revision: 1 }
      await request(port, 'POST', '/reset', { project_id: PROJECT.project_id, fountain: SCRIPT })
      const real = await realRead()
      const shots = real.derived.shots
      const PIC = 'imgjob_' + 'c'.repeat(32), OTHER = 'imgjob_' + 'd'.repeat(32)
      // Media: one picture assigned to shot 1.2 (CLOSE ON THE LETTER), one unassigned.
      const feed = [
        { kind: 'image', module: 'image', item_id: PIC, label: 'Take 2 · the letter', kept: true, kept_name: 'Take 2 · the letter', prompt: 'the letter', width: 64, height: 36, finished_at: Date.now() / 1000, tags: [shots[1].tag] },
        { kind: 'image', module: 'image', item_id: OTHER, label: 'Harbour', prompt: 'harbour', width: 64, height: 36, finished_at: Date.now() / 1000 - 60, tags: [] }
      ]
      await setSize(PL, size)
      await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'script' })
      PL.shootLive = false
      PL.pushEvents = true
      await PL.install('full', { before: [seedScript(fix), FRAME_FAKE, SCRIPT_REAL] })
      await page.evaluate(f => { window.__ss.feed = f }, feed)
      await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 72 }) }, PROJECT)
      await page.waitForSelector(SS + '[data-testid="script-page"] .cm-content', { timeout: 10000 }).catch(() => {})
      await page.waitForTimeout(1200)
      const viewMenu = async () => { await scriptBar(page, SS).open('view'); await page.waitForSelector(SS + '[data-testid="script-view-menu"]') }
      const margin = () => page.evaluate(s => {
        const root = document.querySelector(s + '[data-testid="script-view"]'); if (!root) return null
        const content = root.querySelector('.cm-content').getBoundingClientRect()
        const lines = [...root.querySelectorAll('.cm-line.sp-shot')].map(l => { const r = l.getBoundingClientRect(); return { text: l.textContent, top: Math.round(r.top + parseFloat(getComputedStyle(l).paddingTop)) } })
        const m = root.querySelector('[data-testid="script-shots"]')
        return {
          on: Boolean(m), toggle: (root.querySelector('[data-testid="script-shots-toggle"]') || {}).getAttribute?.('aria-checked') ?? null,
          contentRight: Math.round(content.right), lines,
          entries: m ? [...m.querySelectorAll('[data-testid="script-shot"]')].map(e => { const r = e.getBoundingClientRect(); const f = e.querySelector('.fss2-shot-frame'); const img = e.querySelector('img'); const num = e.querySelector('.fss2-shot-num'); return { shot: e.dataset.shot, picture: e.dataset.picture || null, num: num ? num.textContent : '', img: Boolean(img), top: Math.round(r.top), left: Math.round(r.left), w: Math.round(r.width), numH: num ? Math.round(num.getBoundingClientRect().height) : 0, h: Math.round(r.height), numIn: num ? (b => b.left >= r.left - 0.5 && b.right <= r.right + 0.5 && b.top >= r.top - 0.5 && b.bottom <= r.bottom + 0.5)(num.getBoundingClientRect()) : false, numPx: num ? parseFloat(getComputedStyle(num).fontSize) : 0, numCut: num ? num.scrollWidth > num.clientWidth + 1 : true, numShown: num ? num.getClientRects().length > 0 && getComputedStyle(num).visibility !== 'hidden' : false, frameRadius: f ? getComputedStyle(f).borderTopLeftRadius : null, button: e.tagName === 'BUTTON' } }) : []
        }
      }, SS)
      await viewMenu()
      const m0 = await margin()
      await page.keyboard.press('Escape')
      const want = shots.map(s => s.id)
      const byShot = id => m0 && m0.entries.find(e => e.shot === id)
      PL.step(Boolean(m0 && m0.on && m0.toggle === 'true' && JSON.stringify(m0.entries.map(e => e.shot)) === JSON.stringify(want)),
        `${at} ${W}: "Shots" is on and the margin has one entry per Shot line, in order, by its stable id ${JSON.stringify(m0 && { toggle: m0.toggle, got: m0.entries.map(e => e.shot + ' ' + e.num), want: shots.map(s => s.id + ' ' + s.number) })}`)
      if (!m0 || !m0.on) continue
      const assigned = byShot(shots[1].id)
      const bare = m0.entries.filter(e => e.shot !== shots[1].id)
      PL.step(Boolean(assigned && assigned.picture === PIC && assigned.img && assigned.button && assigned.num === '1.2' && assigned.frameRadius === '0px' && bare.every(e => !e.img && !e.picture)
        && JSON.stringify(m0.entries.map(e => e.num)) === JSON.stringify(shots.map(s => s.number))),
        `${at} ${W}: the assigned shot 1.2 shows its picture (tagged shot:<id>) as its frame (radius 0) with its number; the others show only their number ${JSON.stringify(m0.entries.map(e => ({ n: e.num, pic: e.picture, img: e.img, r: e.frameRadius })))}`)
      // No entry covers a printed character of the page (every glyph rect of the text, both widths).
      const covered = await page.evaluate(s => {
        const boxes = [...document.querySelectorAll(s + '[data-testid="script-shot"]')].map(e => e.getBoundingClientRect())
        const hits = []
        for (const line of document.querySelectorAll(s + '.cm-line')) {
          const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT)
          for (let t = walker.nextNode(); t; t = walker.nextNode()) {
            const r = document.createRange(); r.selectNodeContents(t)
            for (const g of r.getClientRects()) for (const b of boxes) if (g.width && g.left < b.right && g.right > b.left && g.top < b.bottom && g.bottom > b.top) hits.push(line.textContent.slice(0, 30))
          }
        }
        return hits
      }, SS)
      PL.step(covered.length === 0, `${at} ${W}: no shot entry covers the page's text ${JSON.stringify(covered.slice(0, 4))}`)
      // owner fix (w5 merge): an empty shot is a frame of the same shape and place as a picture (E21), and every
      // entry lies fully inside the window and the margin column (496 clipped "+ Fram" before).
      const shape = await page.evaluate(s => {
        const col = document.querySelector(s + '[data-testid="script-shots"]'); const c = col && col.getBoundingClientRect()
        return [...document.querySelectorAll(s + '[data-testid="script-shot"]')].map(e => { const f = e.querySelector('.fss2-shot-frame').getBoundingClientRect(); const r = e.getBoundingClientRect(); const fe = e.querySelector('.fss2-shot-frame'), num = e.querySelector('.fss2-shot-num'); return { pic: Boolean(e.dataset.picture), fw: Math.round(f.width), fh: Math.round(f.height), inside: r.left >= c.left - 0.5 && r.right <= c.right + 0.5 && r.right <= window.innerWidth - 2, solid: e.dataset.picture ? null : /* Changed by w20-plan (planning board round 2 panel 1, maintainer review): an empty shot is a calm solid tile, never dashed (was: dashed frame); the number still sits inside on a clear ground */ getComputedStyle(fe).borderTopStyle !== 'dashed' && !/rgba\(0, 0, 0, 0\)|transparent/.test(getComputedStyle(fe).backgroundColor) && getComputedStyle(num).backgroundColor === 'rgba(0, 0, 0, 0)' } })
      }, SS)
      const sizes = new Set(shape.map(x => x.fw + 'x' + x.fh))
      const gaps = await page.evaluate(s => { const r = [...document.querySelectorAll(s + '[data-testid="script-shot"]')].map(e => e.getBoundingClientRect()).sort((a, b) => a.top - b.top); return r.slice(1).map((b, i) => Math.round(b.top - r[i].bottom)) }, SS)
      PL.step(shape.length === shots.length && sizes.size === 1 && shape.every(x => x.inside && x.fh >= 24 && (x.pic || (W === '496' ? x.solid === true : true)) /* Changed by w20-plan: solid tile (was: dashed) */) && gaps.every(g => g >= 2), `${at} ${W}: empty and pictured shots are one frame size, each fully inside the margin and the window, never touching the next; at 496 an empty one is a solid tile ${JSON.stringify({ shape, gaps })}`)
      // Each entry at its Shot line's height (within 2 px); at 1600 beside the page, never over its text.
      const aligned = m0.entries.map((e, k) => ({ n: e.num, dy: m0.lines[k] ? e.top - m0.lines[k].top : null, beside: e.left - m0.contentRight }))
      PL.step(m0.lines.length === shots.length && aligned.every(a => a.dy !== null && Math.abs(a.dy) <= 2) && (W !== '1600' || aligned.every(a => a.beside >= 8)) &&
        // Changed by w39-regress: since 3e2c4228 (w33-design GEM-210 a) the compact (496) margin entry is a 28 px square
        // thumbnail with the number ON it (a caption strip over a picture, the whole tile on an empty shot); it was a
        // squeezed sliver beside a 24 px number chip. Wide: the number chip >= 24 px as before. Compact: the entry itself
        // (the click target that carries the number) is a square >= 24 px, the number lies fully inside it, is shown,
        // uncut and >= 11 px type, and fills the tile (>= 24 px) on a shot without a picture.
        m0.entries.every(e => W === '496' ? (e.w >= 24 && e.h >= 24 && Math.abs(e.w - e.h) <= 1 && e.numShown && e.numIn && !e.numCut && e.numPx >= 11 && e.num !== '' && (e.img || e.numH >= 24)) : e.numH >= 24),
        `${at} ${W}: every entry sits at its Shot line's height${W === '1600' ? ' beside the page (not over the text)' : ''}; ${W === '496' ? 'each a square >= 24 px carrying its number inside, shown and uncut' : 'numbers >= 24 px'} ${JSON.stringify(aligned)} ${JSON.stringify(m0.entries.map(e => ({ n: e.num, w: e.w, h: e.h, numH: e.numH, numPx: e.numPx, numIn: e.numIn, numCut: e.numCut, img: e.img })))}`)

      if (W === '1600') {
        // Click on the frame: Media opens on that picture.
        await page.click(SS + `[data-testid="script-shot"][data-shot="${shots[1].id}"]`); await page.waitForTimeout(900)
        const opened = await page.evaluate(id => { const t = document.querySelector(`[data-slot="media"] [data-testid="media-tile"][data-id="${id}"]`); return { media: Boolean(document.querySelector('[data-slot="media"]')), selected: Boolean(t && t.classList.contains('is-selected')), focus: document.activeElement && document.activeElement.dataset.id } }, PIC)
        PL.step(opened.media && opened.selected && opened.focus === PIC, `${at}: a click on the shot's frame opens Media on that picture (selected, focused) ${JSON.stringify(opened)}`)
        await page.keyboard.press('Escape'); await page.waitForTimeout(500)
        // "Shots" hides and shows the margin; the choice is kept.
        // p5b-scr (charter decision 5): "Shots" is an entry of the View menu; the menu is open while it is read.
        await viewMenu(); await page.click(SS + '[data-testid="script-shots-toggle"]'); await page.waitForTimeout(250)
        await viewMenu(); const off = await margin(), kept = await page.evaluate(() => window.__storage['filmSuite.script.shots'])
        await page.click(SS + '[data-testid="script-shots-toggle"]'); await page.waitForTimeout(400)
        const back = await margin()
        PL.step(!off.on && off.toggle === 'false' && kept === false && back.on && back.entries.length === shots.length, `${at}: "Shots" hides the margin (kept: ${kept}) and shows it again`)
        // Item 2: type a shot above the assigned one; after the autosave the picture stays on its shot.
        await page.evaluate(([s, text]) => { const l = [...document.querySelectorAll(s + '.cm-line')].find(x => x.textContent.startsWith(text)); const v = window.__fsScriptView || null; void v; l && l.scrollIntoView({ block: 'center' }) }, [SS, 'MARA comes down'])
        const line = await page.$(`xpath=//div[contains(@class,"cm-line") and starts-with(normalize-space(.),"MARA comes down")]`)
        await line.click(); await page.keyboard.press('End')
        await page.keyboard.press('Enter'); await page.keyboard.press('Alt+7'); await page.keyboard.type('INSERT THE BOAT'); await page.waitForTimeout(400)
        await page.keyboard.press('Enter'); await page.keyboard.type('She stops.')
        await page.waitForTimeout(2600)
        const after = await realRead(), m1 = await margin()
        const close = after.derived.shots.find(s => s.id === shots[1].id), inserted = after.derived.shots.find(s => s.text === 'INSERT THE BOAT')
        const e1 = m1.entries.find(e => e.picture === PIC)
        PL.step(Boolean(close && close.number === '1.3' && inserted && inserted.number === '1.2' && inserted.id !== shots[1].id && e1 && e1.shot === shots[1].id && e1.num === '1.3' && m1.entries.length === shots.length + 1),
          `${at}: a shot typed above the assigned one gets its own id; the picture stays on its shot (now 1.3) ${JSON.stringify({ was: shots[1].id, shots: after.derived.shots.map(s => s.id + ' ' + s.number + ' ' + s.text), entry: e1 && { shot: e1.shot, n: e1.num }, writes: (await page.evaluate(() => window.__ss.calls.filter(c => c.url.endsWith('/write') || c.url.endsWith('/add')).map(c => c.body.shots))) })}`)
        await PL.shot('script-shots-1600-inserted')

        // Item 4: + Frame on a shot without picture (WIDE ON THE QUAY, 1.1) opens Image Create with the
        // reference (Script · Scene 1 · Shot 1.1) and the prompt from the shot line and the heading.
        const wide = shots[0]
        const frameBtn = SS + `[data-testid="script-shot"][data-shot="${wide.id}"] [data-testid="script-shot-frame"]`
        const fb = await page.evaluate(sel => { const b = document.querySelector(sel); if (!b) return null; const r = b.getBoundingClientRect(); return { text: b.textContent, label: b.getAttribute('aria-label'), h: Math.round(r.height), title: b.title } }, frameBtn)
        const onPictured = await page.evaluate(s => document.querySelectorAll(s + `[data-picture] [data-testid="script-shot-frame"]`).length, SS)
        await page.click(frameBtn); await page.waitForTimeout(1500)
        // w15-img item 4 (GEM-049, replaces the toast as the only place of the reference): the reference is ONE quiet
        // context line above the prompt (meta type, no button in it), and the page names it exactly once.
        const img = await page.evaluate(() => { const root = document.querySelector('[data-slot="image"] [data-testid="fim"]'); const ta = root.querySelector('textarea[aria-label="Prompt"]'); const ctx = root.querySelector('[data-testid="fim-context"]')
          const r = ctx && ctx.getBoundingClientRect(), tr = ta && ta.getBoundingClientRect()
          return { page: document.querySelector('[data-testid="film-suite-page"]').dataset.page, prompt: ta ? ta.value : null, context: ctx && ctx.getClientRects().length ? ctx.textContent : null, above: Boolean(r && tr && r.bottom <= tr.top + 1), fs: ctx ? getComputedStyle(ctx).fontSize : null, ctxButtons: ctx ? ctx.querySelectorAll('button,a').length : -1, once: (root.innerText.match(/Script · Scene 1 · Shot 1\.1/g) || []).length, assign: [...document.querySelectorAll('[data-slot="image"] button')].filter(b => /assign|use in (video|shoot)|add to film|use as /i.test(b.textContent + b.title)).length } })
        PL.step(Boolean(fb && fb.label === 'Frame for shot 1.1' && fb.text === '+' && fb.h >= 24 && onPictured === 0 && img.page === 'image' && img.prompt === 'Wide on the quay. Harbour, dawn.' && img.context === 'Script · Scene 1 · Shot 1.1' && img.above && img.fs === '11px' && img.ctxButtons === 0 && img.once === 1 && img.assign === 0),
          `${at}: + Frame (only on a shot without picture, ${fb && fb.h} px) opens Image Create with the reference at the top and the prompt from the shot line and the heading; no assign button in Image ${JSON.stringify({ fb, img })}`)
        // The run belongs to the shot: Generate, then Keep -> the kept take is the shot's picture (Media mark shot:<id>).
        const marks0 = await page.evaluate(() => window.__ss.markWrites.length)
        await page.click('[data-slot="image"] [data-testid="fim-generate"]'); await page.waitForTimeout(3500)
        await page.click('[data-slot="image"] [data-testid="fim-keep"]').catch(() => {}); await page.waitForTimeout(500)
        const nameBox = await page.$('[data-slot="image"] input[aria-label="Name"]')
        if (nameBox) { await nameBox.fill('Wide quay'); await page.keyboard.press('Enter') }
        await page.waitForTimeout(2500)
        const wroteF = await page.evaluate(n => window.__ss.markWrites.slice(n), marks0)
        const keptJob = await page.evaluate(() => { const k = window.__fake.keeps || []; return k.length ? k[k.length - 1].image_producer_job_id : null })
        const viaKeep = await page.evaluate(() => ({ keeps: window.__ss.keepMarks, sub: window.__ss.submits[window.__ss.submits.length - 1] || null }))
        // w6-link item 1 (replaces the renderer's own mark write): the submit names the shot, the backend's Keep assigns it.
        PL.step(wroteF.length === 0 && Boolean(keptJob) && viaKeep.sub && viaKeep.sub.shot_id === wide.id && viaKeep.keeps.length === 1 && viaKeep.keeps[0].item_id === keptJob && JSON.stringify(viaKeep.keeps[0].tags) === JSON.stringify([`shot:${wide.id}`]),
          `${at}: the take marked Keep becomes the shot's picture: Generate sends shot_id, Keep assigns by the recipe (Media mark shot:<id>), no mark write from the page ${JSON.stringify({ wroteF: wroteF.map(w => w.changes), keptJob, viaKeep })}`)
        await page.click('[data-testid="frame-page-script"]'); await page.waitForTimeout(1200)
        const wideNow = await margin()
        const wideEntry = wideNow && wideNow.entries.find(e => e.shot === wide.id)
        PL.step(Boolean(wideEntry && wideEntry.picture === keptJob), `${at}: back on Script the kept take is shot 1.1's frame ${JSON.stringify(wideEntry)}`)
        // Lane w14-img item 1 (IMG-083/GEM-049, replaces P3S-4's Image -> Use in Shoot hop): Image opened from + Frame
        // shows the quiet context line and the shot's prefilled prompt and carries no assignment action; the kept take
        // already is the shot's frame (step above), so nothing has to be handed to Video from Image.
        await page.click('[data-testid="frame-page-image"]')
        await page.waitForSelector('[data-slot="image"] [data-testid="fim"]', { timeout: 5000 })
        const inImg = await page.evaluate(() => { const root = document.querySelector('[data-slot="image"] [data-testid="fim"]'); const t = root.querySelector('textarea[aria-label="Prompt"]'); const words = [root.innerText, ...[...root.querySelectorAll('[title],[aria-label]')].map(e => (e.title || '') + ' ' + (e.getAttribute('aria-label') || ''))].join(' ')
          return { prompt: t ? t.value : null, context: /Script · Scene 1 · Shot 1\.1/.test(words), assign: (words.match(/use in (video|shoot)|add to film|use as /gi) || []).length } })
        PL.step(inImg.prompt === 'Wide on the quay. Harbour, dawn.' && inImg.context === true && inImg.assign === 0,
          `${at}: + Frame -> Image holds the shot's prompt, with no assignment action (IMG-083) ${JSON.stringify(inImg)}`)
        await PL.shot('script-shots-1600-frame-to-video')
        // Agent parity: script_frame {shot} is the same run; a shot that has a picture refuses.
        await page.click('[data-testid="frame-page-script"]'); await page.waitForTimeout(900)
        const agent = async (action, payload) => page.evaluate(async ([a, p]) => {
          const B = window.__fm.bridge
          const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
          const now = Date.now() / 1000
          B.pending.push({ schema: 'studio.suite-ui-action/1', action_id: id, window_id: B.window, action: a, payload: p, created_at: now, expires_at: now + 30 })
          window.__emit('bridge.action', { surface: 'suite', window_id: B.window, action_id: id })
          for (let i = 0; i < 160; i++) { const k = B.acks.find(x => x.action_id === id); if (k) return k.ack; await new Promise(r => setTimeout(r, 50)) }
          return null
        }, [action, payload])
        const last = shots[2]
        const a1 = await agent('script_frame', { shot: last.id }); await page.waitForTimeout(1200)
        const img2 = await page.evaluate(() => { const ta = document.querySelector('[data-slot="image"] textarea[aria-label="Prompt"]'); return { page: document.querySelector('[data-testid="film-suite-page"]').dataset.page, prompt: ta ? ta.value : null } })
        await page.click('[data-testid="frame-page-script"]'); await page.waitForTimeout(600)
        const a2 = await agent('script_frame', { shot: shots[1].id })
        const valid = await request(port, 'POST', '/py', { fn: 'bridge_action', action: 'script_frame', payload: { shot: last.id } })
        PL.step(Boolean(valid.ok && a1 && a1.ok && a1.applied.shot === last.id && img2.page === 'image' && img2.prompt === 'Angle on mara. Bus, night.' && a2 && a2.ok === false && a2.reason_code === 'script_shot_has_picture'),
          `${at}: the agent's script_frame {shot} (validated by suite_bridge) is the same + Frame; a shot with a picture refuses ${JSON.stringify({ a1, img2, a2: a2 && a2.reason_code })}`)

        // w6-link item 1: Generate for a shot, RELOAD the window (nothing of it survives but the backend), then
        // Keep from Media: the kept picture is on the shot (the recipe's shot_id), not lost with the window.
        await page.click('[data-testid="frame-page-script"]'); await page.waitForTimeout(800)
        const ins = (await realRead()).derived.shots.find(sh => sh.text === 'INSERT THE BOAT')
        await page.click(SS + `[data-testid="script-shot"][data-shot="${ins.id}"] [data-testid="script-shot-frame"]`); await page.waitForTimeout(1500)
        await page.click('[data-slot="image"] [data-testid="fim-generate"]', { timeout: 5000 }).catch(() => {}); await page.waitForTimeout(3500)
        const before = await page.evaluate(() => ({ sub: window.__ss.submits[window.__ss.submits.length - 1], marks: window.__ss.marks, feed: window.__ss.feed, shotOf: window.__ss.shotOf, keeps: (window.__fake.keeps || []).length }))
        const job = before.sub && before.sub.ids[0]
        await PL.install('full', { before: [seedScript(fix), FRAME_FAKE, SCRIPT_REAL] })
        await page.evaluate(b => { window.__ss.feed = b.feed; window.__ss.marks = b.marks; window.__ss.shotOf = b.shotOf }, before)
        await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 73 }) }, PROJECT)
        await page.waitForTimeout(1500)
        await page.click('[data-testid="film-suite-media-tab"]'); await page.waitForTimeout(900)
        await page.click(`[data-slot="media"] [data-testid="media-tile"][data-id="${job}"]`).catch(() => {}); await page.waitForTimeout(500)
        await page.click('[data-slot="media"] [data-testid="media-keep"]').catch(() => {}); await page.waitForTimeout(1500)
        const afterKeep = await page.evaluate(() => ({ keeps: window.__ss.keepMarks, writes: window.__ss.markWrites.length }))
        await page.keyboard.press('Escape'); await page.waitForTimeout(300)
        await page.click('[data-testid="frame-page-script"]'); await page.waitForTimeout(1500)
        const reloaded = await margin()
        const insEntry = reloaded && reloaded.entries.find(e => e.shot === ins.id)
        PL.step(Boolean(job && before.sub.shot_id === ins.id && afterKeep.keeps.length === 1 && afterKeep.keeps[0].item_id === job && JSON.stringify(afterKeep.keeps[0].tags) === JSON.stringify(['shot:' + ins.id]) && afterKeep.writes === 0 && insEntry && insEntry.picture === job),
          `${at}: a reload between Generate and Keep keeps the link: the picture kept after it is shot ${ins.number}'s frame ${JSON.stringify({ job, sent: before.sub && before.sub.shot_id, want: ins.id, afterKeep, entry: insEntry })}`)
        await PL.shot('script-shots-1600-reload-keep')
        // w6-link item 2: page code never clicks the frame bar (one $pageRequest); the shot frame opens Media on its picture.
        const src = fs.readFileSync(path.join(ROOT, 'desktop', 'film-suite', 'src', 'script', 'page', 'script-write.js'), 'utf8')
        const barClicks = (src.match(/querySelector\([^)]*(frame-page-|film-suite-media-tab)/g) || []).length
        await page.click(SS + `[data-testid="script-shot"][data-shot="${ins.id}"]`); await page.waitForTimeout(900)
        const opened2 = await page.evaluate(id => { const t = document.querySelector(`[data-slot="media"] [data-testid="media-tile"][data-id="${id}"]`); return { screen: document.querySelector('[data-testid="film-suite-page"]').dataset.screen, selected: Boolean(t && t.classList.contains('is-selected')) } }, job)
        PL.step(barClicks === 0 && opened2.screen === 'media' && opened2.selected, `${at}: the Script asks the frame for pages with one page request (bar clicks in script-write.js: ${barClicks}); its frame opens Media on the picture ${JSON.stringify(opened2)}`)
        await page.keyboard.press('Escape'); await page.waitForTimeout(300)

        // w6-link item 3: "+ Frame" passes the previous shot's kept frame of the same scene as ONE reference when
        // the chosen model has a reference slot (catalog media_roles: Qwen Image 2.1 Create "references"), else
        // none (Anima: no slot); a first shot of its scene has none; the artist removes it with the slot's x.
        const QWEN = 'qwen-image-2.1-create-pe-v3-v2', ANIMA = 'anima-turbo-create-v1'
        const drafts = target => page.evaluate(k => { const d = (window.__storage['filmSuite.image.targetDrafts'] || {})[k]; return d && d.media ? Object.values(d.media).flat().map(r => r.image_producer_job_id) : [] }, 'film_owner:' + PROJECT.project_id + '|' + target)
        const pickModel = async fam => { await page.click('[data-testid="frame-page-image"]'); await page.waitForTimeout(500); await page.click('[data-slot="image"] [data-testid="fim-family"]'); await page.click(`[data-slot="image"] [data-family="${fam}"]`); await page.waitForTimeout(500) }
        const frameOn = async id => { await page.click('[data-testid="frame-page-script"]'); await page.waitForTimeout(700); await page.click(SS + `[data-testid="script-shot"][data-shot="${id}"] [data-testid="script-shot-frame"]`); await page.waitForTimeout(1500) }
        // A new shot at the end of scene 1: its previous shot (CLOSE ON THE LETTER) has the kept picture PIC.
        await page.click('[data-testid="frame-page-script"]'); await page.waitForTimeout(700)
        const lastLine = await page.$(`xpath=//div[contains(@class,"cm-line") and starts-with(normalize-space(.),"Someone had to.")]`)
        await lastLine.click(); await page.keyboard.press('End'); await page.keyboard.press('Enter'); await page.keyboard.press('Alt+7'); await page.keyboard.type('INSERT THE BOAT AGAIN'); await page.waitForTimeout(2800)
        const all = (await realRead()).derived.shots
        const fresh = all.find(sh => sh.text === 'INSERT THE BOAT AGAIN'), first2 = all.find(sh => sh.text === 'ANGLE ON MARA')
        await pickModel('qwen_image_2_1')
        await frameOn(first2.id)
        const noPrev = await drafts(QWEN)
        await frameOn(fresh.id)
        const withPrev = await drafts(QWEN)
        await page.click('[data-slot="image"] [data-testid="fw-refs"] button').catch(() => {}); await page.waitForTimeout(300)
        const refTiles = await page.evaluate(() => [...document.querySelectorAll('[data-slot="image"] [data-media-role="references"] [data-testid="fim-ref"]')].length)
        await page.click('[data-slot="image"] [data-media-role="references"] button[aria-label="Remove References 1"]').catch(() => {}); await page.waitForTimeout(400)
        const removed = await drafts(QWEN)
        PL.step(Boolean(fresh && first2) && noPrev.length === 0 && JSON.stringify(withPrev) === JSON.stringify([PIC]) && refTiles === 1 && removed.length === 0,
          `${at}: + Frame with a reference slot (Qwen Image 2.1): the first shot of a scene gets none; the next shot gets the previous shot's kept frame as one reference; x removes it ${JSON.stringify({ noPrev, withPrev, refTiles, removed })}`)
        await pickModel('anima')
        await frameOn(fresh.id)
        const anima = await drafts(ANIMA), qwenAfter = await drafts(QWEN)
        const animaRefs = await page.evaluate(() => document.querySelectorAll('[data-slot="image"] [data-testid="fim-ref"]').length)
        PL.step(anima.length === 0 && qwenAfter.length === 0 && animaRefs === 0, `${at}: + Frame with a model without a reference slot (Anima): no reference anywhere ${JSON.stringify({ anima, qwenAfter, animaRefs })}`)
        await PL.shot('script-shots-1600-frame-refs')
        await pickModel('krea2'); await page.click('[data-testid="frame-page-script"]'); await page.waitForTimeout(500)
        // w11-small M-142 (U-113, U-114): a Shot line written from outside (route, as on the bench) into the scene the
        // caret last sat in, the editor not focused: it lands on the page, its margin row shows + Frame, + Frame opens Image.
        await page.click('[data-testid="frame-page-script"]')
        await page.waitForSelector(SS + '[data-testid="script-page"] .cm-content', { timeout: 5000 }).catch(() => {})
        await page.evaluate(s => { const l = document.querySelector(s + '.cm-line'); if (l) l.click() }, SS)
        await page.click(SS + '.cm-line'); await page.evaluate(() => document.activeElement && document.activeElement.blur())
        const rw = await realRead(), sid = rw.state.order[0], text0 = rw.state.scenes[sid].text
        const ext = await request(port, 'POST', '/call', { url: '/projects/script/scene/write', body: { project_ref: { project_id: PROJECT.project_id }, scene: sid, text: text0.replace(/\n*$/, '') + '\n\nWIDE ON THE HARBOUR WALL\n', expected_revision: rw.revision } }).then(o => o.body)
        const rw2 = await realRead(), wall = rw2.derived.shots.find(x => x.text === 'WIDE ON THE HARBOUR WALL')
        await page.evaluate(([p, r, sc]) => window.__emit('script.changed', { project_id: p, revision: r, by: 'artist', scenes: [sc] }), [PROJECT.project_id, rw2.revision, sid])
        const wallBtn = SS + `[data-testid="script-shot"][data-shot="${wall ? wall.id : 'none'}"] [data-testid="script-shot-frame"]`
        await page.waitForSelector(wallBtn, { timeout: 4000 }).catch(() => {})
        const wm = await page.evaluate(([s, b]) => ({ onPage: /WIDE ON THE HARBOUR WALL/.test((document.querySelector(s + '.cm-content') || {}).innerText || ''), row: document.querySelectorAll(b).length, rows: document.querySelectorAll(s + '[data-testid="script-shot"]').length }), [SS, wallBtn])
        PL.step(Boolean(ext && ext.saved && wall && wm.onPage && wm.row === 1), `${at}: M-142: a Shot line written from outside into the caret's scene (editor not focused) lands on the page and its margin row shows + Frame ${JSON.stringify({ saved: ext && ext.saved, shot: wall && wall.id + ' ' + wall.number, ...wm })}`)
        if (wm.row === 1) await page.click(wallBtn)
        await page.waitForFunction(() => (document.querySelector('[data-testid="film-suite-page"]') || {}).dataset?.page === 'image', null, { timeout: 4000 }).catch(() => {})
        await page.waitForFunction(() => { const ta = document.querySelector('[data-slot="image"] textarea[aria-label="Prompt"]'); return Boolean(ta && /harbour wall/i.test(ta.value)) }, null, { timeout: 4000 }).catch(() => {})
        const wi = await page.evaluate(() => { const ta = document.querySelector('[data-slot="image"] textarea[aria-label="Prompt"]'); return { page: document.querySelector('[data-testid="film-suite-page"]').dataset.page, prompt: ta ? ta.value : null } })
        PL.step(wi.page === 'image' && wi.prompt === 'Wide on the harbour wall. Harbour, dawn.', `${at}: M-142: its + Frame opens Image with the shot line as prompt ${JSON.stringify(wi)}`)
        await PL.shot('script-shots-1600-m142-frame')
        await page.click('[data-testid="frame-page-script"]'); await page.waitForSelector(SS + '[data-testid="script-page"] .cm-content', { timeout: 5000 }).catch(() => {})
        // w12 M-206: a shot line typed BY HAND directly under a scene heading (Enter on the heading gives Action) is a
        // Shot after Enter: saved as a shot (not as the forced Action "!CLOSE ON …"), its margin row shows + Frame.
        const frames0 = await page.evaluate(s => document.querySelectorAll(s + '[data-testid="script-shot-frame"]').length, SS)
        const bus = await page.$(`xpath=//div[contains(@class,"cm-line") and normalize-space(.)="INT. BUS - NIGHT"]`)
        if (bus) { await bus.click(); await page.keyboard.press('End') }
        await page.keyboard.press('Enter'); await page.keyboard.type('CLOSE ON THE RAIN'); await page.keyboard.press('Enter'); await page.keyboard.type('It runs down the glass.')
        await page.evaluate(() => document.activeElement && document.activeElement.blur())
        await page.waitForFunction(([s, n]) => document.querySelectorAll(s + '[data-testid="script-shot-frame"]').length > n, [SS, frames0], { timeout: 6000 }).catch(() => {})
        const r206 = await realRead(), rain = r206.derived.shots.find(x => x.text === 'CLOSE ON THE RAIN')
        const busSid = r206.state.order.find(id => /^INT\. BUS - NIGHT/.test(r206.state.scenes[id].text))
        const rainBtn = SS + `[data-testid="script-shot"][data-shot="${rain ? rain.id : 'none'}"] [data-testid="script-shot-frame"]`
        const m206 = await page.evaluate(([s, b]) => ({ row: document.querySelectorAll(b).length, frames: document.querySelectorAll(s + '[data-testid="script-shot-frame"]').length }), [SS, rainBtn])
        const busText = busSid ? r206.state.scenes[busSid].text : ''
        PL.step(Boolean(bus && rain && m206.row === 1 && /\nCLOSE ON THE RAIN\n/.test(busText) && !/!CLOSE ON/.test(busText)), `${at}: M-206: a shot line typed by hand under the heading is saved as a Shot (not forced Action) and its margin row shows + Frame ${JSON.stringify({ shot: rain && rain.id + ' ' + rain.number, frames: [frames0, m206.frames], row: m206.row, text: busText.slice(0, 80) })}`)
        if (m206.row === 1) await page.click(rainBtn)
        await page.waitForFunction(() => { const ta = document.querySelector('[data-slot="image"] textarea[aria-label="Prompt"]'); return Boolean(ta && /close on the rain/i.test(ta.value)) }, null, { timeout: 4000 }).catch(() => {})
        const ri = await page.evaluate(() => { const ta = document.querySelector('[data-slot="image"] textarea[aria-label="Prompt"]'); return { page: document.querySelector('[data-testid="film-suite-page"]').dataset.page, prompt: ta ? ta.value : null } })
        PL.step(ri.page === 'image' && /^Close on the rain\./.test(ri.prompt || ''), `${at}: M-206: its + Frame opens Image with the shot line as prompt ${JSON.stringify(ri)}`)
        await PL.shot('script-shots-1600-m206-frame')
        await page.click('[data-testid="frame-page-script"]'); await page.waitForSelector(SS + '[data-testid="script-page"] .cm-content', { timeout: 5000 }).catch(() => {})
      }
      for (const mode of ['dark', 'light']) {
        await theme(page, mode); await page.waitForTimeout(250)
        const a = await audit(page, SS + '[data-testid="script-shell"]')
        PL.step(a && a.lowC.length === 0 && a.small.length === 0 && a.lowCtl.length === 0 && a.roundCtl.length === 0, `${at} ${W} ${mode}: text ${JSON.stringify(a && a.sizes)} px, contrast >= 4.5:1 (lowest ${a && a.minC}), controls >= 24 px, radius <= 4 ${JSON.stringify(a && { low: a.lowC.slice(0, 4), ctl: a.lowCtl.slice(0, 4), round: a.roundCtl })}`)
        await PL.shot(`script-shots-${W}-${mode}`)
      }
      await theme(page, 'dark')
    }
    const errs = PL.errors.filter(e => /script|codemirror|cm-|shot/i.test(e))
    PL.step(errs.length === 0, `${at}: no page errors ${JSON.stringify(errs.slice(0, 3))}`)
  } finally {
    PL.pushEvents = pushBefore
    PL.frame = null
    child.kill()
  }
}
