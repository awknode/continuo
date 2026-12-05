'use strict'
// Film Suite page-live section R1 (run alone with --only R1).
// Moved verbatim out of film-suite-page-live.cjs; harness names resolve through PL.
module.exports = PL => async () => {
    const IM = '[data-slot="image"] '
    const PROJECT = { project_id: 'prj_' + '5'.repeat(32), name: 'Night Market', revision: 1, shoot: { revision: 1, state: {} } }
    const look = () => PL.page.evaluate(s => {
      const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true })
      const rgb = (c, base) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = base || '#000'; cx.fillRect(0, 0, 1, 1); cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); return [...cx.getImageData(0, 0, 1, 1).data].slice(0, 3) }
      const lum = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
      const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
      const segs = [...document.querySelectorAll(s + '.fw-seg, ' + s + '.fim-model-chips')].filter(e => e.getClientRects().length)
      const sel = [], un = [], contrast = []
      for (const seg of segs) {
        const track = getComputedStyle(seg).backgroundColor
        for (const b of seg.querySelectorAll('button')) {
          if (!b.getClientRects().length) continue
          const cs = getComputedStyle(b); const key = [cs.backgroundColor, cs.borderTopColor, cs.fontWeight, cs.color, cs.boxShadow].join('|')
          // Wave 12 rule A: the indicator is the raised option (bg-background + shadow-sm), not a border: the selected
          // TEXT must read >= 4.5:1 on its own fill, and the fill must differ from the track with a shadow present.
          if (b.getAttribute('aria-pressed') === 'true') { sel.push(key); const tr = rgb(track, '#161618'); const fill = rgb(cs.backgroundColor, 'rgb(' + tr.join(',') + ')'); contrast.push(fill.join() !== tr.join() && cs.boxShadow !== 'none' && cs.borderTopColor === 'rgba(0, 0, 0, 0)' ? Math.round(ratio(rgb(cs.color, 'rgb(' + fill.join(',') + ')'), fill) * 100) / 100 : 0) } else if (!b.disabled) un.push(key)
        }
      }
      const diff = sel.length && un.length ? sel[0].split('|').filter((v, i) => v !== un[0].split('|')[i]).length : 0
      const btns = [...document.querySelectorAll(s + '.fw-btn-secondary')].filter(e => e.getClientRects().length && e.getAttribute('aria-pressed') !== 'true' && !e.disabled).map(e => { const c = getComputedStyle(e); return [c.backgroundColor, c.borderTopColor, c.borderRadius, c.fontSize].join('|') })
      const selects = [...document.querySelectorAll(s + 'select')].filter(e => e.getClientRects().length).map(e => getComputedStyle(e).appearance)
      const icons = [...document.querySelectorAll(s + 'svg.fw-ic')].filter(e => e.getClientRects().length).map(e => getComputedStyle(e).strokeWidth)
      return { segs: segs.length, sel: [...new Set(sel)], diff, contrast, secondary: [...new Set(btns)].length, selects: [...new Set(selects)], icons: [...new Set(icons)] }
    }, IM)
    const zoomNow = () => PL.page.evaluate(s => { const pic = document.querySelector(s + '[data-testid="image-result"]'); const img = pic && pic.querySelector('img'); const r = pic.getBoundingClientRect(); const ro = document.querySelector(s + '[data-testid="fw-zoom-readout"]')
      return { text: ro.textContent, scale: Number(ro.dataset.scale), shown: img && img.naturalWidth ? Math.round(r.width / img.naturalWidth * 100) : null, left: Math.round(r.left), top: Math.round(r.top), fit: document.querySelector(s + '[data-testid="fw-zoom-fit"]').getAttribute('aria-pressed') } }, IM)
    // L8-02: Image's commands are rows of Hermes' own palette (Ctrl/⌘+K), registered while Image is on
    // screen. The rows a user would see there right now, and running one like a click on it.
    const rows = () => PL.page.evaluate(() => window.__paletteRows().filter(r => r.id.startsWith('film-suite.image.')).map(r => ({ cmd: r.id.slice('film-suite.image.'.length), label: r.label, detail: r.detail, icon: r.icon })))
    const runCmd = async id => { const row = (await rows()).find(r => r.cmd === id); if (!row || row.detail) return false; await PL.page.evaluate(label => window.__runPalette(label), row.label); await PL.page.waitForTimeout(350); return true }
    const ran = {}
    for (const S of [{ tag: '1920', w: 1920, h: 1080 }, { tag: '1600', w: 1600, h: 1000 }, { tag: 'split', w: 496, h: 790, split: true }]) {
      PL.frame = S.split ? { w: S.w, h: S.h } : null
      await PL.page.setViewportSize(S.split ? { width: S.w + 960, height: S.h } : { width: S.w, height: S.h })
      await PL.page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false })
      PL.shootLive = false; PL.modelMode = 'ready'
      await PL.install('full')
      await PL.page.waitForSelector(IM + '[data-testid="fim-model"][data-source="catalog"]', { timeout: 8000 }).catch(() => {})
      await PL.page.waitForTimeout(400)
      const at = 'R1 ' + S.tag
      const st = await PL.page.evaluate(s => { const q = x => document.querySelector(s + x); const vis = e => Boolean(e && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden')
        const ins = q('[data-testid="fim-controls"]').getBoundingClientRect(), g = q('[data-testid="fim-generate"]').getBoundingClientRect(), m = document.querySelector('[data-testid="film-suite-module"]').getBoundingClientRect(), c = q('[data-testid="fim-stage"]').getBoundingClientRect()
        // w10-image item 1 (G1 approval): the mode row is Create | Edit; Compare is ONE view toggle right before the zoom.
        const cmpB = [...document.querySelectorAll(s + '[data-testid="fw-bar"] [data-testid="fw-view-compare"]')].filter(vis), cmpHost = cmpB[0] ? (cmpB[0].closest('.fw-view-cmp') || cmpB[0]) : null
        return { ws: [...document.querySelectorAll(s + '[data-testid="fw-workspace"] button')].map(b => b.textContent), cmp: cmpB.length === 1 && cmpB[0].getAttribute('aria-label') === 'Compare' && Boolean(cmpHost.nextElementSibling && cmpHost.nextElementSibling.classList.contains('fw-zoom')), rail: [...document.querySelectorAll(s + '[data-testid="fw-rail"] .fw-tool')].map(b => b.dataset.tool + (b.getAttribute('aria-disabled') === 'true' ? (b.title.endsWith('· Next update') ? ':next' : ':BAD') : ':on')),
          dock: vis(q('[data-testid="fw-dock"]')), tabs: [...document.querySelectorAll(s + '[data-testid="fim-insp-tabs"] [role="tab"]')].filter(vis).map(t => t.textContent), insp: Math.round(ins.width), left: Math.round(ins.left - c.right), /* w4-image: G1 inspector tabs */ strip: vis(document.querySelector('[data-testid="media-column"]')) || vis(document.querySelector('[data-testid="media-col-show"]')), // w2-shell: the Media column (or its Show button in the 496 drawer) replaces the filmstrip
          genPinned: g.bottom <= ins.bottom + 1 && ins.bottom - g.bottom <= 16 && g.bottom <= window.innerHeight, canvasFirst: c.top < g.top, share: Math.round(c.width * c.height / (m.width * m.height) * 100), sheetBtns: document.querySelectorAll(s + '[data-testid^="fw-sheet-btn-"]').length } }, IM)
      // WP3 C4: the rail shows only working tools (Crop and Text are hidden until they ship).
      PL.step(JSON.stringify(st.ws) === '["Create","Edit"]' && st.cmp && st.rail.join() === 'move:on,hand:on,rect:on,lasso:on' + (PL.R3_OBJECT ? ',object:on' : '') + ',wand:on' /* w23-img IMG-007: Magic wand is its own rail tool */ + ',brush:on,eraser:on,box:on' /* w3-image: + Image Box (E19) */ && st.strip && st.genPinned, at + ': workspace switch Create | Edit with Compare as one view toggle before the zoom, rail (Move, Hand and the R3 selection tools work; the rest say "Next update"), filmstrip, Generate pinned at the foot of the controls ' + JSON.stringify(st))
      // WP3 acceptance: the rendered Image tab (text, titles, labels, placeholders) has no slop or developer notes,
      // and the idle Generate view has no sentence longer than 6 words outside tooltips.
      const wp3 = await PL.page.evaluate(s => { const root = document.querySelector(s + '[data-testid="fim"]'); const vis = e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden'
        const text = [root.innerText, ...[...root.querySelectorAll('[title],[aria-label],[placeholder]')].map(e => [e.title, e.getAttribute('aria-label'), e.getAttribute('placeholder')].join(' '))].join(' \n ')
        const deny = [/next update/i, /\brestart/i, /this\s+pc/i, /\bfree\b/i, /matches the controls/i, /Type a prompt first/i, /\+ style/]
        // "words" only as visible text (the prompt counter); the Object tool's tooltip names the "Select by words" feature.
        const wordsHit = /\bwords\b/i.test(root.innerText) ? ['words'] : []
        const long = [...root.querySelectorAll('p, span, b, div, label')].filter(e => vis(e) && !e.closest('.fim-sr, .fw-sr') && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())).map(e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join(' ').trim()).filter(t => t.split(/\s+/).length > 6 && /[.!?]$|\s/.test(t) && !/^[\d\s×·.,–-]+$/.test(t))
        return { hits: deny.filter(rx => rx.test(text)).map(String).concat(wordsHit), long } }, IM)
      PL.step(wp3.hits.length === 0 && wp3.long.length === 0, at + ': WP3 no slop in the Image tab (next update, restart, This PC, free, matches the controls, Type a prompt first, + style, words) and no idle sentence over 6 words ' + JSON.stringify(wp3))
      // w4-image (E19/G1): the left dock is gone; the inspector on the right has the tabs Settings · History in Create.
      if (S.split) PL.step(!st.dock && st.canvasFirst && st.sheetBtns === 2, at + ': canvas first, no dock; the inspector opens as a side sheet on Settings or History (2 sheet buttons), Generate reachable without scrolling ' + JSON.stringify({ dock: st.dock, canvasFirst: st.canvasFirst, sheetBtns: st.sheetBtns }))
      else PL.step(!st.dock && JSON.stringify(st.tabs) === '["Settings","History"]' && st.left >= -1 && st.insp === 300 && st.share >= 55, at + ': no left dock; the inspector right of the canvas (300 px) with the tabs Settings · History (E19/G1); canvas share ' + st.share + '% of the module (>= 55) ' + JSON.stringify({ tabs: st.tabs, insp: st.insp, left: st.left }))
      await PL.page.mouse.move(1, 1)
      const lk = await look()
      PL.step(lk.sel.length === 1 && lk.diff >= 3 && lk.contrast.every(x => x >= 4.5) && lk.segs >= (S.split ? 1 : 2), at + ': ONE selected style across all segmented controls (' + lk.segs + ' groups), differs in ' + lk.diff + ' properties (>= 3 of bg, border, weight, colour, shadow), raised Hermes option with no border colour, selected text ' + JSON.stringify(lk.contrast) + ' >= 4.5:1 on its fill')
      PL.step(lk.secondary <= 1 && lk.selects.every(a => a === 'none') && lk.icons.length === 1 && lk.icons[0] === '1.5px', at + ': one secondary button style, themed selects (appearance ' + JSON.stringify(lk.selects) + '), one icon stroke ' + JSON.stringify(lk.icons))
      // A label must sit inside its own button and its button inside the segmented frame (a vision review found 'Compare' running past the frame).
      const segOver = await PL.page.evaluate(s => [...document.querySelectorAll(s + '.fw-seg')].filter(g => g.getClientRects().length).flatMap(g => { const gb = g.getBoundingClientRect(); return [...g.querySelectorAll('button')].filter(b => b.getClientRects().length).map(b => { const bb = b.getBoundingClientRect(); return { t: b.textContent.trim(), out: Math.round(Math.max(gb.left - bb.left, bb.right - gb.right, 0)), clip: b.scrollWidth - b.clientWidth } }) }).filter(x => x.out > 0 || x.clip > 1), IM)
      PL.step(segOver.length === 0, at + ': every segmented button and its label stay inside the segmented frame ' + JSON.stringify(segOver.slice(0, 6)))
      await PL.shot('r1-' + S.tag + '-generate')
      // Edit without a picture: one honest line how to get one, no fake button on the canvas.
      await PL.page.click(IM + '[data-ws="edit"]'); await PL.page.waitForTimeout(150)
      // WP3 T8, replaced by w15-img item 2 (IMG-114): the empty Edit canvas carries no sentence and exactly one real
      // canvas button, the primary Open… (runs the import path), nothing else.
      PL.step(/^Open…$/.test((await PL.page.textContent(IM + '[data-testid="fw-edit-empty"]').catch(() => '')).trim()) && JSON.stringify(await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fim-stage"] button')].filter(b => b.getClientRects().length).map(b => b.getAttribute('data-testid') + ':' + b.classList.contains('fw-btn-primary')), IM)) === '["fw-edit-open:true"]', at + ': Edit without a picture shows no sentence and one primary Open… as its only canvas button')
      await PL.page.click(IM + '[data-ws="generate"]'); await PL.page.waitForTimeout(150)
      // A picture.
      await PL.page.fill(IM + 'textarea[aria-label="Prompt"]', 'a quiet harbour at dawn')
      const sub0 = await PL.page.evaluate(() => window.__fake.submits.length)
      await runCmd('generate').then(ok => { if (ok) ran.generate = true })
      await PL.page.waitForSelector(IM + '[data-testid="image-result"] img', { timeout: 10000 }).catch(() => {})
      PL.step(await PL.page.evaluate(() => window.__fake.submits.length) === sub0 + 1, at + ': palette "Generate" submits exactly once')
      await PL.page.waitForTimeout(400)
      const z0 = await zoomNow()
      PL.step(z0.text === z0.shown + '%' && // WP4: percent without a space (81%), like the rest of the app
         Math.round(z0.scale * 100) === z0.shown && z0.fit === 'true', at + ': ONE zoom readout = the computed scale on screen at Fit ' + JSON.stringify(z0))
      await PL.page.click(IM + '[data-testid="fw-zoom-in"]'); await PL.page.waitForTimeout(150)
      const z1 = await zoomNow()
      PL.step(z1.text === z1.shown + '%' && // WP4: no space before %
         Math.abs(z1.shown - Math.round(z0.scale * 125)) <= 1 && z1.fit === 'false', at + ': zoom in = x1.25, readout follows ' + JSON.stringify(z1))
      if (!S.split) { await PL.page.click(IM + '[data-testid="fw-zoom-100"]'); await PL.page.waitForTimeout(150); const z2 = await zoomNow(); PL.step(z2.text === '100%' && z2.shown === 100, /* WP4: no space before % */ at + ': 100 % shows actual pixels ' + JSON.stringify(z2)) }
      const cb = await PL.page.locator(IM + '[data-testid="fim-stage"]').boundingBox()
      const pa = await zoomNow(); await PL.page.mouse.move(cb.x + cb.width / 2, cb.y + cb.height / 2); await PL.page.mouse.down(); await PL.page.mouse.move(cb.x + cb.width / 2 + 40, cb.y + cb.height / 2 + 25, { steps: 4 }); await PL.page.mouse.up(); await PL.page.waitForTimeout(100)
      const pb = await zoomNow()
      PL.step(Math.abs(pb.left - pa.left - 40) <= 1 && Math.abs(pb.top - pa.top - 25) <= 1, at + ': Hand drag pans the picture by the drag (' + (pb.left - pa.left) + ', ' + (pb.top - pa.top) + ')')
      // Part B: the readout opens the zoom presets; Fit via its menu entry.
      await PL.page.click(IM + '[data-testid="fw-zoom-readout"]'); await PL.page.click(IM + '[data-testid="fw-zoom-preset"][data-zoom="fit"]').catch(() => {}); await PL.page.waitForTimeout(100)
      if ((await zoomNow()).fit !== 'true') await PL.page.keyboard.press('Control+0')
      await PL.page.waitForTimeout(150)
      await PL.shot('r1-' + S.tag + '-results')
      // Palette (L8-02): one palette. Ctrl/⌘+K is Hermes' (the module opens nothing of its own), the
      // Commands button opens Hermes' palette, and Image's actions are rows there with icons; a row
      // that cannot run says why and changes nothing when run.
      const pal = (await rows()).map(r => r.cmd + (r.detail ? ':off' : ''))
      PL.step(!pal.some(p => /^(film|shoot)\b/.test(p)) && ['generate', 'keep', 'restore', 'preset-turbo', 'preset-raw', 'ws-compare', 'media', 'jobs'].every(id => pal.some(p => p.startsWith(id))) && (await rows()).every(r => r.label.startsWith('Image: ') && r.icon), at + ': Hermes\' palette lists Image\'s actions as "Image: …" rows with icons, no assignment row (lane w14-img: film/shoot gone) ' + JSON.stringify(pal))
      await PL.page.evaluate(() => { window.__actions = []; window.__appKeys = [] })
      await PL.page.click(IM + '[data-testid="fw-bar"]', { position: { x: 4, y: 20 } }).catch(() => {}); await PL.page.keyboard.press('Control+k'); await PL.page.waitForTimeout(150)
      const ownPalette = await PL.page.locator('[role="dialog"][aria-label="Commands"], [data-testid="fw-palette"]').count()
      // Design change w35-ui GEM-218 (not a weakened check): the bar's Commands button is gone (maintainer review); Ctrl+K still
      // opens only Hermes' palette, and no command-search button remains in Image (proven in W35Ui 1a).
      const opened = await PL.page.evaluate(() => ({ actions: window.__actions.slice(), keys: window.__appKeys.slice() }))
      const cmdBtn = await PL.page.locator(IM + '[data-testid="fw-palette-open"]').count()
      PL.step(ownPalette === 0 && opened.keys.join() === 'nav.commandPalette' && cmdBtn === 0, at + ': Ctrl+K opens only Hermes\' palette (no second one in Image); no Commands button in the bar (w35-ui GEM-218) ' + JSON.stringify({ ownPalette, opened, cmdBtn }))
      const offRow = (await rows()).find(r => r.detail)
      const notes0 = await PL.page.evaluate(() => window.__notes.length)
      if (offRow) await PL.page.evaluate(label => window.__runPalette(label), offRow.label)
      const note = await PL.page.evaluate(n => window.__notes.slice(n), notes0)
      PL.step(offRow && note.length === 1 && note[0].message === offRow.detail, at + ': a row that cannot run says why in Hermes\' palette, and running it shows that reason (nothing else) ' + JSON.stringify({ offRow, note }))
      const k0 = await PL.page.evaluate(() => window.__fake.keeps.length)
      if (await runCmd('keep')) ran.keep = true
      await PL.page.waitForSelector(IM + '[data-testid="fim-keep"].is-kept', { timeout: 4000 }).catch(() => {})
      PL.step(await PL.page.evaluate(() => window.__fake.keeps.length) === k0 + 1 && await PL.page.locator(IM + '[data-testid="fim-keep"].is-kept').count() === 1, at + ': palette "Keep" keeps the picture through the keep route')
      if (await runCmd('preset-raw')) ran['preset-raw'] = true
      const raw = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fim-presets"] [aria-pressed="true"]')].map(b => b.dataset.preset).join(), IM)
      if (await runCmd('preset-turbo')) ran['preset-turbo'] = true
      const turbo = await PL.page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="fim-presets"] [aria-pressed="true"]')].map(b => b.dataset.preset).join(), IM)
      PL.step(raw === 'raw' && turbo === 'turbo', at + ': palette presets switch Raw then Turbo (' + raw + ', ' + turbo + ')')
      // w15-img item 3 (IMG-117): in the split the Create sections are collapsed headers under the stage; the artist
      // opens Generation (its header opens the inspector sheet) before typing a seed, so the step does the same.
      if (S.split) { await PL.page.click(IM + '[data-testid="fim-generation"] > .fw-sec-h'); await PL.page.waitForSelector(IM + 'input[aria-label="Seed"]', { timeout: 5000 }) }
      await PL.page.evaluate(s => { const i = document.querySelector(s + 'input[aria-label="Seed"]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, '777'); i.dispatchEvent(new Event('input', { bubbles: true })) }, IM)
      await PL.page.waitForTimeout(100)
      if (await runCmd('restore')) ran.restore = true
      PL.step(await PL.page.inputValue(IM + 'input[aria-label="Seed"]') === '42', at + ': palette "Use these settings" puts the picture seed back (42)')
      if (await runCmd('jobs')) ran.jobs = true
      PL.step(await PL.page.locator('[data-testid="film-suite-jobs"]').count() === 1, at + ': palette "Open Jobs" opens the jobs list')
      await PL.page.keyboard.press('Escape'); if (await PL.page.locator('[data-testid="film-suite-jobs"]').count()) await PL.page.click('[data-testid="film-suite-jobs-toggle"]')
      await PL.page.waitForTimeout(150)
      // w4-image (G1): Kept is the Media column's flag and Bin, no longer a dock tab; History (inspector tab, split:
      // its side sheet) holds the picture's settings and this session's takes.
      if (S.split) await PL.page.click(IM + '[data-testid="fw-sheet-btn-history"]'); else await PL.page.click(IM + '[data-testid="fw-dock-tab-history"]')
      await PL.page.waitForTimeout(250)
      const kd = await PL.page.evaluate(s => { const vis = e => Boolean(e && e.getClientRects().length); const ins = document.querySelector(s + '[data-testid="fim-controls"]'); const h = document.querySelector(s + '[data-testid="fw-history"]'); const i = document.querySelector(s + '[data-testid="fw-info"]'); const r = h && h.getBoundingClientRect()
        return { inInsp: Boolean(h && i && ins.contains(h) && ins.contains(i)), hist: vis(h) && r.width > 100, info: vis(i), kept: document.querySelectorAll('[data-testid="media-col-item"][data-kept="true"]').length, keptTab: document.querySelectorAll(s + '[data-testid="fw-kept"], ' + s + '[data-testid$="-kept"][role="tab"]').length, onCanvas: document.querySelectorAll(s + '[data-testid="fim-stage"] [data-testid="fim-take"]').length } }, IM)
      PL.step(kd.inInsp && kd.hist && kd.info && kd.keptTab === 0 && kd.onCanvas === 0 && (S.split || kd.kept >= 2), at + ': History (picture settings + session takes) is an inspector tab; kept pictures live in the Media column (flagged), no Kept tab, none on the canvas ' + JSON.stringify(kd))
      await PL.shot('r1-' + S.tag + '-history-tab')
      if (S.split) await PL.page.click(IM + '[data-testid="fw-sheet-insp-close"]'); else await PL.page.click(IM + '[data-testid="fw-dock-tab-controls"]')
      // Compare: Vary one setting on the canvas.
      if (await runCmd('ws-compare')) ran['ws-compare'] = true
      PL.step(await PL.page.evaluate(s => document.querySelector(s + '[data-testid="fim"]').dataset.ws, IM) === 'compare', at + ': palette "Compare" opens Vary one setting')
      await PL.page.selectOption(IM + '[aria-label="Setting to vary"]', 'cfg').catch(() => {})
      await PL.page.click(IM + '[data-testid="vary-strip"] .iwb-run').catch(() => {})
      await PL.page.waitForFunction(s => { const c = [...document.querySelectorAll(s + '[data-testid="vary-cell"]')]; return c.length && c.every(e => e.dataset.state === 'done') }, IM, { timeout: 30000 }).catch(() => {})
      PL.step(await PL.page.locator(IM + '[data-testid="vary-cell"][data-state="done"]').count() === 3, at + ': Vary runs 3 takes on the canvas')
      await PL.shot('r1-' + S.tag + '-vary')
      if (await runCmd('ws-generate')) ran['ws-generate'] = true
      if (await runCmd('media')) ran.media = true
      const mediaRows = (await rows()).length
      PL.step(await PL.page.evaluate(() => document.querySelector('[data-testid="film-suite-page"]').dataset.screen) === 'media' && mediaRows === 0, at + ': palette "Open Media" opens Media; Image\'s rows leave Hermes\' palette while Image is not on screen (' + mediaRows + ')')
      await PL.page.click('[data-testid="film-suite-media-tab"]'); await PL.page.waitForTimeout(250)
      if (S.tag === '1600') {
        // Lane w14-img item 1 (IMG-083, owner decision 8): with a project open and a kept picture on the canvas, Image
        // still offers no Add to film… and no Use in Video row (Media and Video own them); running them is not possible.
        await PL.page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 901 }) }, PROJECT); await PL.page.waitForTimeout(400)
        await PL.page.click(IM + '[data-testid="fim-clear"]').catch(() => {}); await PL.page.waitForTimeout(200)
        await PL.page.click('[data-testid="media-col-item"][data-job-id="imgjob_' + 'e'.repeat(32) + '"] .fmc-tile'); await PL.page.waitForTimeout(500) // w4-image: the kept picture opens from the Media column
        const assignRows = (await rows()).filter(r => r.cmd === 'film' || r.cmd === 'shoot' || /add to film|use in (video|shoot)|use as /i.test(r.label)).map(r => r.cmd)
        PL.step(assignRows.length === 0 && !(await runCmd('film')) && !(await runCmd('shoot')) && await PL.page.locator(IM + '[data-testid="image-film-panel"], ' + IM + '[data-testid="fim-use-in-shoot"]').count() === 0, at + ': a kept picture in a project: no Add to film… / Use in Video row or button in Image ' + JSON.stringify(assignRows))
        await PL.page.click('[data-seg="image"]'); await PL.page.waitForTimeout(300)
      }
      const words = await PL.page.evaluate(s => { const root = document.querySelector(s + '[data-testid="fim"]'); const t = [root.innerText, ...[...root.querySelectorAll('[title],[aria-label],[placeholder]')].map(e => [e.title, e.getAttribute('aria-label'), e.getAttribute('placeholder')].join(' '))].join(' '); return (t.match(/opening[ -]frame/gi) || []).length }, IM)
      PL.step(words === 0, at + ': no "opening frame" anywhere in Image (' + words + ')')
    }
    const all = ['generate', 'keep', 'restore', 'preset-turbo', 'preset-raw', 'ws-compare', 'ws-generate', 'media', 'jobs']
    PL.step(all.every(id => ran[id]), 'R1: every palette entry ran at least once ' + JSON.stringify(all.filter(id => !ran[id])))
    PL.frame = null
    await PL.page.setViewportSize({ width: 1600, height: 1000 })
  }
