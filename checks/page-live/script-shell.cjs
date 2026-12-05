'use strict'
// Film Suite page-live section ScriptShell (lane w1-frame, item 4; run alone with --only ScriptShell).
// The Script page shell (board E21-script-clean panel 2; no editor, lane w1-editor builds it). The script
// answers are computed by the REAL backend modules (dashboard/script via checks/lib/frame-fake.cjs):
// - a project without a script: exactly "No script in this project" + New script (primary) + Import…, nothing else
// - New script sends POST /projects/script/title-page at expected_revision 0 (by artist, Title = project name)
//   and the page reads revision 1 (exists, title)
// - Import… of the Fountain fixture (checks/fixtures/script/harbour.fountain) through the native picker sends
//   POST /projects/script/import (format fountain, the file's text, name) and the page shows its three scenes:
//   number · heading, in order, and the Fountain text read-only in a page-like column (no id notes)
// - the agent reads the same: continuo_suite_state's script block (state, revision, title, scenes) equals the page
// - measured at 1600 x 1000 and 496 x 790, dark and light
const { FRAME_FAKE, frameData, lastBridge, scriptViews, seedScript } = require('../lib/frame-fake.cjs')
const { SIZES, audit, setSize, theme } = require('../lib/frame-measure.cjs')
module.exports = PL => async () => {
  const page = PL.page
  const at = 'ScriptShell'
  const SS = '[data-slot="script"] '
  const fix = frameData()
  let n = 0
  const shell = () => page.evaluate(s => {
    const root = document.querySelector(s + '[data-testid="script-shell"]'); if (!root) return null
    const shown = e => e.getClientRects().length && !e.closest('[hidden]')
    const texts = [...root.querySelectorAll('*')].filter(e => e.tagName !== 'STYLE' && shown(e) && [...e.childNodes].some(x => x.nodeType === 3 && x.textContent.trim())).map(e => e.textContent.trim())
    const btns = [...root.querySelectorAll('button')].filter(shown).map(b => ({ t: b.textContent.trim(), primary: b.classList.contains('is-primary'), h: Math.round(b.getBoundingClientRect().height) }))
    const scenes = [...root.querySelectorAll('[data-testid="script-scene"]')].map(b => ({ id: b.dataset.id, num: (b.querySelector('.fss2-num') || {}).textContent, head: (b.querySelector('.fss2-head') || {}).textContent }))
    // w2-script: the page is the editor (Write); its paper is .cm-content (radius 0, Courier).
    const pg = root.querySelector('[data-testid="script-page"]')
    const paper = pg && pg.querySelector('.cm-content')
    const pr = paper && paper.getBoundingClientRect()
    return { state: root.dataset.state, texts, btns, scenes, page: paper ? { text: paper.innerText, editable: paper.getAttribute('contenteditable') === 'true', w: Math.round(pr.width), rad: parseFloat(getComputedStyle(paper).borderTopLeftRadius), font: getComputedStyle(paper).fontFamily } : null, revision: (root.querySelector('[data-testid="script-view"]') || { dataset: {} }).dataset.revision }
  }, SS)
  // Reads are not changes: the script read and the review read (w14: /projects/script/review without baselines/clear/undo).
  const calls = () => page.evaluate(() => window.__fm.scriptCalls.filter(c => c.url !== '/projects/script/read' && !(c.url === '/projects/script/review' && !(c.body && (c.body.baselines || c.body.clear || c.body.undo)))))

  for (const size of SIZES) {
    const W = size.tag
    const PROJECT = { project_id: 'prj_' + (['5', '6'][n++]).repeat(32), name: 'Harbour film', revision: 1 }
    const views = scriptViews(PROJECT.name)
    await setSize(PL, size)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'script' })
    PL.shootLive = false
    await PL.install('full', { before: [seedScript({ ...fix, views }), FRAME_FAKE] })
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 55 }) }, PROJECT)
    await page.waitForSelector(SS + '[data-testid="script-shell"][data-state="none"]', { timeout: 8000 }).catch(() => {})
    await page.waitForTimeout(300)
    const e0 = await shell()
    PL.step(Boolean(e0), `${at} ${W}: the Script page mounts its shell in its own slot (Script is first in the bar)`)
    if (!e0) return
    // 1. Empty state: one line, two buttons, nothing else (E21 panel 2).
    PL.step(e0.state === 'none' && JSON.stringify(e0.texts) === '["No script in this project","New script","Import…"]' && e0.btns.length === 2 && e0.btns[0].primary && !e0.btns[1].primary && e0.btns.every(b => b.h >= 24),
      `${at} ${W}: a project without a script shows exactly "No script in this project", New script (primary) and Import… ${JSON.stringify(e0 && { texts: e0.texts, btns: e0.btns })}`)
    const sb0 = await lastBridge(page)
    PL.step(sb0 && sb0.page === 'script' && sb0.script && sb0.script.state === 'none' && sb0.script.revision === 0 && sb0.script.scenes.length === 0, `${at} ${W}: the agent reads page script, script state none, revision 0 ${JSON.stringify(sb0 && sb0.script)}`)
    for (const mode of ['dark', 'light']) {
      await theme(page, mode); await page.waitForTimeout(150)
      const m = await audit(page, SS + '[data-testid="script-shell"]')
      PL.step(m && m.lowC.length === 0 && m.small.length === 0 && m.lowCtl.length === 0 && m.roundCtl.length === 0, `${at} ${W} ${mode} empty: text ${JSON.stringify(m && m.sizes)} px, contrast >= 4.5:1 (lowest ${m && m.minC}), controls >= 24 px, radius <= 4 ${JSON.stringify(m && { low: m.lowC, ctl: m.lowCtl, round: m.roundCtl })}`)
      await PL.shot(`script-empty-${W}-${mode}`)
    }
    await theme(page, 'dark')
    if (size.tag === '1600') {
      // 2. New script -> revision 1 with the project's name as title (POST /projects/script/title-page at 0).
      await page.click(SS + '[data-testid="script-new"]')
      await page.waitForSelector(SS + '[data-testid="script-page"] .cm-content', { timeout: 6000 }).catch(() => {})
      await page.waitForTimeout(700)
      const c1 = await calls(), v1 = await shell(), sb1 = await lastBridge(page)
      PL.step(c1.length === 1 && c1[0].url === '/projects/script/title-page' && c1[0].body.expected_revision === 0 && c1[0].body.by === 'artist' && JSON.stringify(c1[0].body.entries) === '[{"key":"Title","value":"Harbour film"}]' && c1[0].body.project_ref.project_id === PROJECT.project_id,
        `${at}: New script sends one title-page change at expected_revision 0, by artist, Title = the project name ${JSON.stringify(c1)}`)
      // w2-script: the title shows in the Write toolbar (the editor's page holds the scenes; empty for a new script).
      PL.step(v1 && v1.state === 'ready' && v1.revision === '1' && v1.scenes.length === 0 && v1.texts.includes('Harbour film') && v1.page && v1.page.editable && sb1.script.state === 'ready' && sb1.script.revision === 1 && sb1.script.title === 'Harbour film',
        `${at}: the page reads revision 1 (the script exists, titled Harbour film) and so does the agent ${JSON.stringify({ rev: v1 && v1.revision, agent: sb1 && sb1.script })}`)
      await PL.shot('script-new-1600')
    } else {
      // 3. Import… of the Fountain fixture -> its three scenes, numbered, in order; the text read-only.
      // w39-p4-sdk: Import… reads the file in the page (the app's open dialog through a file input), no desktop bridge.
      const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 6000 }), page.click(SS + '[data-testid="script-import"]')])
      const accept = await chooser.element().getAttribute('accept')
      await page.evaluate(a => { window.__pickOpts = { accept: a, multiple: false } }, accept)
      await chooser.setFiles({ name: 'harbour.fountain', mimeType: 'text/plain', buffer: Buffer.from(fix.fixtureText, 'utf8') })
      await page.waitForSelector(SS + '[data-testid="script-page"] .cm-content', { timeout: 6000 }).catch(() => {})
      await page.waitForTimeout(700)
      const c2 = await calls(), v2 = await shell(), sb2 = await lastBridge(page)
      const opts = await page.evaluate(() => window.__pickOpts)
      PL.step(opts && opts.accept === '.fountain,.fdx,.spmd,.txt' && !chooser.isMultiple() && c2.length === 1 && c2[0].url === '/projects/script/import' && c2[0].body.format === 'fountain' && c2[0].body.text === fix.fixtureText && c2[0].body.name === 'harbour.fountain' && c2[0].body.expected_revision === 0,
        `${at} ${W}: Import… opens the app's file dialog for Fountain/FDX (one file) and sends the file's text once (format fountain, name harbour.fountain: the file name History shows, w39-p2-detail a37933a8, at revision 0) ${JSON.stringify({ accept: opts && opts.accept, calls: c2.map(c => ({ url: c.url, format: c.body.format, name: c.body.name, rev: c.body.expected_revision })) })}`)
      const want = [['1', 'EXT. HARBOUR - DAWN'], ['2', 'INT. BUS - NIGHT'], ['3', 'LIGHTHOUSE']]
      // w2-script: the text is on the page in the editor (Write), so the page is editable now (was read-only).
      PL.step(v2 && JSON.stringify(v2.scenes.map(s => [s.num, s.head])) === JSON.stringify(want) && v2.page && v2.page.editable && /A red boat leaves the quay/.test(v2.page.text) && !/\[\[s-/.test(v2.page.text) && v2.page.rad === 0 && /Courier/.test(v2.page.font),
        `${at} ${W}: the imported script shows its scenes number · heading in order and its text on the editor's page (no id notes, radius 0, Courier) ${JSON.stringify(v2 && { scenes: v2.scenes.map(s => [s.num, s.head]), page: v2.page && { editable: v2.page.editable, w: v2.page.w, rad: v2.page.rad } })}`)
      PL.step(sb2 && sb2.script.state === 'ready' && sb2.script.revision === 1 && sb2.script.title === 'Harbour' && JSON.stringify(sb2.script.scenes.map(s => [s.number, s.heading])) === JSON.stringify(want) && JSON.stringify(sb2.script.scenes.map(s => s.id)) === JSON.stringify(v2.scenes.map(s => s.id)),
        `${at} ${W}: the agent reads the same scenes (ids, numbers, headings) and title as the page ${JSON.stringify(sb2 && sb2.script)}`)
      // A scene in the list scrolls its text into view (w2-script: the caret goes to its heading in the editor;
      // at 496 the list is a drawer opened by Scenes).
      if (size.tag === '496') { await page.click(SS + '[data-testid="script-show-scenes"]'); await page.waitForTimeout(200) }
      await page.click(SS + '[data-testid="script-scenes"] li [data-testid="script-scene"][data-id="' + v2.scenes[2].id + '"]'); await page.waitForTimeout(500)
      const vis = await page.evaluate(([s, head]) => { const t = [...document.querySelectorAll(s + '.cm-line')].find(l => l.textContent === head); const d = document.querySelector(s + '.cm-scroller').getBoundingClientRect(); const r = t.getBoundingClientRect(); const on = document.querySelector(s + '[data-testid="script-scene"].is-on'); return { top: Math.round(r.top - d.top), inView: r.top >= d.top - 1 && r.bottom <= d.bottom + 1, on: Boolean(on) && on.dataset.id === document.querySelector(s + '[data-testid="script-inspector"]').dataset.scene } }, [SS, 'LIGHTHOUSE'])
      PL.step(vis.inView && vis.on, `${at} ${W}: clicking scene 3 marks it and scrolls its text into view ${JSON.stringify(vis)}`)
    }
    for (const mode of ['dark', 'light']) {
      await theme(page, mode); await page.waitForTimeout(150)
      const m = await audit(page, SS + '[data-testid="script-shell"]')
      PL.step(m && m.lowC.length === 0 && m.small.length === 0 && m.lowCtl.length === 0 && m.roundCtl.length === 0, `${at} ${W} ${mode} with a script: text ${JSON.stringify(m && m.sizes)} px, contrast >= 4.5:1 (lowest ${m && m.minC}), controls >= 24 px, radius <= 4 ${JSON.stringify(m && { low: m.lowC, ctl: m.lowCtl, round: m.roundCtl })}`)
      await PL.shot(`script-with-${W}-${mode}`)
    }
    await theme(page, 'dark')
  }
  // 4. Loose work (no project): Script stays in the bar; it says so and offers to open a project.
  await setSize(PL, SIZES[0])
  await PL.install('full', { before: [seedScript(fix), FRAME_FAKE] })
  await page.click('[data-testid="frame-page-script"]'); await page.waitForTimeout(400)
  const lw = await shell()
  PL.step(lw && lw.state === 'no_project' && JSON.stringify(lw.texts) === '["No script in Loose work","Open project…"]', `${at}: in Loose work the Script page says "No script in Loose work" with Open project… ${JSON.stringify(lw && lw.texts)}`)
  PL.frame = null
}
