'use strict'
// Film Suite page-live section P6Name (lane p6-name; run alone with --only P6Name).
// Item 2 (GEM-068, Project decision 10): a running job's row in the Jobs popover shows the file name its result gets
// (result_name from /jobs/list, the project rule's name reserved at submit), cut in the middle: the end (take, date,
// extension) stays whole; the prompt is the tooltip. A row without a name keeps its label.
// Conditions only (DOM attributes, the published row), never fixed waits.
const { FRAME_FAKE, frameData, seedScript, scriptViews } = require('../lib/frame-fake.cjs')
const { SIZES, setSize, theme } = require('../lib/frame-measure.cjs')

function NAME_FAKE() {
  const base = window.fakeRest
  const N = window.__p6n = { extra: [] }
  window.fakeRest = async (url, opts = {}) => {
    if (url === '/jobs/list') {
      const out = await base(url, opts)
      return { ...out, jobs: [...N.extra, ...(out.jobs || [])] }
    }
    return base(url, opts)
  }
}

// The backend of items 3 + 4 (routes/projects/naming_1.py) as a fake, refusing exactly like it: a template without
// {take} or {date} = name_template_not_unique, an unknown token = name_template_invalid, an empty name = name_invalid.
function SETTINGS_FAKE() {
  const base = window.fakeRest
  const S = window.__p6s = { dir: 'C:/Users/artist/Videos/Continuo/Harbour film', name: 'Harbour film', template: null, renames: [], naming: [] }
  const DEF = '{project}_{page}_{scene}_{take}_{date}'
  const tokens = () => ({ project: S.name.replace(/\s+/g, '-'), page: 'image', scene: 'free', take: '3', date: '20261029-140509' })
  const pub = () => { const t = S.template || DEF; return { name_template: t, name_template_default: !S.template, name_tokens: tokens(), name_example: t.replace(/\{([a-z]+)\}/g, (_m, k) => tokens()[k]) + '.png' } }
  window.fakeRest = async (url, opts = {}) => {
    const body = opts.body || {}
    if (url === '/projects/state' && (opts.method || 'GET') === 'POST') {
      const out = await base(url, opts).catch(() => ({}))
      return { ...(out || {}), revision: 1, state: (out && out.state) || {}, output_folder: S.dir + '\\output', output_folder_default: true, project_folder: S.dir,
        approved_roots: [S.dir + '\\sound', 'D:/Stills'], ...pub() }
    }
    if (url === '/projects/settings/naming') {
      S.naming.push(JSON.parse(JSON.stringify(body)))
      const t = body.template
      if (t !== null) {
        const bad = (String(t).match(/\{([^{}]*)\}/g) || []).map(x => x.slice(1, -1)).find(x => !['project', 'page', 'scene', 'take', 'date'].includes(x))
        if (bad !== undefined) return { ok: false, reason_code: 'name_template_invalid', message: `Unknown token {${bad}}.` }
        if (!String(t).includes('{take}') && !String(t).includes('{date}')) return { ok: false, reason_code: 'name_template_not_unique', message: 'The template needs {take} or {date} to keep names unique.' }
      }
      S.template = t === null || t === DEF ? null : t
      return { ok: true, reason_code: null, message: null, ...pub() }
    }
    if (url === '/projects/rename') {
      S.renames.push(JSON.parse(JSON.stringify(body)))
      if (!String(body.name || '').trim()) return { ok: false, reason_code: 'name_invalid', message: 'The name is empty or has a control character.' }
      S.name = String(body.name).trim()
      return { ok: true, reason_code: null, message: null, project_id: body.project_ref.project_id, name: S.name, folder_renamed: false }
    }
    return base(url, opts)
  }
}

module.exports = PL => async () => {
  const page = PL.page
  const at = 'P6Name'
  const PROJECT = { project_id: 'prj_' + '7'.repeat(32), name: 'Harbour film', revision: 1 }
  const views = scriptViews(PROJECT.name)
  const TOGGLE = '[data-testid="film-suite-jobs-toggle"]', POP = '[data-testid="film-suite-jobs"]'
  const NAME = 'Harbour-film_image_free_1001_20261029-140509.png'
  const RUNNING = { module: 'image', job_id: 'imgjob_' + '9'.repeat(32), state: 'running', raw_state: 'running', label: 'Pier at dusk, long lens, film still',
    result_name: NAME, target_id: 'krea2-turbo', created_at: Date.now() / 1000 - 5, started_at: Date.now() / 1000 - 4, finished_at: null, error: null }
  for (const size of SIZES) {
    const W = size.tag
    await setSize(PL, size)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image' })
    PL.shootLive = false
    await PL.install('full', { before: [seedScript(frameData({ views })), FRAME_FAKE, NAME_FAKE] })
    await page.evaluate(([p, row]) => { window.__p6n.extra.push(row); window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 91 }) }, [PROJECT, RUNNING])
    await page.waitForSelector(TOGGLE, { timeout: 8000 })
    await theme(page, 'light')
    await page.click(TOGGLE)
    await page.waitForSelector(`${POP} [data-testid="film-suite-job"][data-job-id="${RUNNING.job_id}"] [data-testid="film-suite-job-name"]`, { timeout: 8000 })
    const r = await page.evaluate(([sel, id]) => {
      const li = document.querySelector(`${sel} [data-testid="film-suite-job"][data-job-id="${id}"]`)
      const n = li.querySelector('[data-testid="film-suite-job-name"]')
      const b = n.querySelector('.fsp-job-name-b').getBoundingClientRect(), box = n.getBoundingClientRect()
      const others = [...document.querySelectorAll(`${sel} [data-testid="film-suite-job"]`)].filter(x => x !== li)
      return { state: li.dataset.state, text: n.textContent, name: n.dataset.name, title: n.title, endInside: b.right <= box.right + 0.5 && b.left >= box.left - 0.5,
        oneLine: Math.round(box.height) <= 20, otherLabels: others.map(x => (x.querySelector('.fsp-job-label') || {}).textContent || '') }
    }, [POP, RUNNING.job_id])
    PL.step(r.state === 'running' && r.text === NAME && r.name === NAME && r.title === `${NAME} · ${RUNNING.label}` && r.endInside && r.oneLine,
      `${at} ${W}: the running job's row shows its result file name (one line, the take/date end whole), the prompt is the tooltip ${JSON.stringify(r)}`)
    PL.step(r.otherLabels.every(t => t && !/_free_/.test(t)), `${at} ${W}: rows without a result name keep their label ${JSON.stringify(r.otherLabels)}`)
    await PL.shot(`p6-name-jobs-running-${W}-light`)
  }

  // ---- items 3 + 4: Project settings › Name (rename) and File names (template + live example), relative folders ----
  const CHIP = '[data-testid="frame-bar"] [data-testid="film-suite-project"]', MENU = '[data-testid="project-menu"]', SHEET = '[data-testid="project-settings"]'
  const NAME_IN = `${SHEET} [data-testid="project-settings-name"]`, TPL = `${SHEET} [data-testid="project-settings-naming"]`, EX = `${SHEET} [data-testid="project-settings-naming-example"]`
  const look = () => page.evaluate(([s, c]) => {
    const n = document.querySelector(s); if (!n) return null
    const q = id => n.querySelector(`[data-testid="${id}"]`)
    const out = q('project-settings-output'), ex = q('project-settings-naming-example'), tpl = q('project-settings-naming'), nm = q('project-settings-name')
    const roots = [...n.querySelectorAll('[data-testid="project-settings-roots"] [role="listitem"] [data-path]')].map(e => ({ text: e.textContent, path: e.dataset.path, title: e.title, rel: e.dataset.relative === 'true' }))
    const r = n.getBoundingClientRect()
    const clipped = [...n.querySelectorAll('input,button,.fps-ex,.fps-path')].filter(e => { const b = e.getBoundingClientRect(); return b.right > r.right + 0.5 || b.left < r.left - 0.5 }).map(e => e.dataset.testid || e.className)
    return { name: nm && nm.value, nameTag: nm && nm.tagName, tpl: tpl && tpl.value, ex: ex && ex.textContent, exErr: ex && ex.classList.contains('is-error'), reset: Boolean(q('project-settings-naming-reset')),
      out: out && { text: out.textContent, path: out.dataset.path, title: out.title, rel: out.dataset.relative === 'true' }, roots, clipped,
      fieldH: tpl ? Math.round(tpl.getBoundingClientRect().height) : 0, chip: (document.querySelector(c) || {}).textContent || '' }
  }, [SHEET, CHIP])
  for (const size of SIZES) {
    const W = size.tag
    await setSize(PL, size)
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image' })
    PL.shootLive = false
    await PL.install('full', { before: [seedScript(frameData({ views })), FRAME_FAKE, SETTINGS_FAKE] })
    await page.evaluate(p => window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 92 }), PROJECT)
    await page.waitForFunction(([c, n]) => { const b = document.querySelector(c); return b && b.getAttribute('aria-label') === `Project: ${n} · Change project` && !b.disabled }, [CHIP, PROJECT.name], { timeout: 8000 })
    await page.click(CHIP)
    await page.waitForSelector(`${MENU}[data-ready="true"]`, { timeout: 8000 })
    await page.click(`${MENU} [data-testid="project-menu-settings"]`)
    await page.waitForSelector(`${SHEET}[data-ready="true"] [data-testid="project-settings-naming-example"]`, { timeout: 8000 })
    await page.waitForFunction(e => /_image_free_3_/.test((document.querySelector(e) || {}).textContent || ''), EX, { timeout: 8000 })
    await theme(page, 'light')
    const A = await look()
    PL.step(A && A.nameTag === 'INPUT' && A.name === PROJECT.name && A.tpl === '{project}_{page}_{scene}_{take}_{date}' && A.ex === 'Harbour-film_image_free_3_20261029-140509.png' && !A.reset && A.fieldH >= 24 && A.clipped.length === 0,
      `${at} ${W}: Project settings has Name and File names as value fields, the next real name under the template, no Reset at the default, nothing clipped ${JSON.stringify(A)}`)
    PL.step(A && A.out && A.out.rel && A.out.text === '\u2039Harbour film\u203a\\output' && A.out.path === 'C:/Users/artist/Videos/Continuo/Harbour film\\output' && A.out.title === A.out.path
      && A.roots.length === 2 && A.roots[0].rel && A.roots[0].text === '\u2039Harbour film\u203a\\sound' && A.roots[0].title === A.roots[0].path && !A.roots[1].rel,
      `${at} ${W}: folders inside the project show relative (\u2039Project\u203a\\output, \u2039Project\u203a\\sound), full path as tooltip; a folder outside stays a path ${JSON.stringify(A && { out: A.out, roots: A.roots })}`)
    // Live example while typing; a template that could not stay unique says so under the field; Esc reverts.
    await page.fill(TPL, '{project}-{take}')
    await page.waitForFunction(e => (document.querySelector(e) || {}).textContent === 'Harbour-film-3.png', EX, { timeout: 8000 })
    await page.fill(TPL, '{project}_{page}')
    await page.waitForFunction(e => (document.querySelector(e) || {}).textContent === 'Needs {take} or {date}', EX, { timeout: 8000 })
    await page.keyboard.press('Escape')
    await page.waitForFunction(([t, s]) => (document.querySelector(t) || {}).value === '{project}_{page}_{scene}_{take}_{date}' && Boolean(document.querySelector(s)), [TPL, SHEET], { timeout: 8000 })
    PL.step(true, `${at} ${W}: the example follows the typed template live, a non-unique template is named under the field, Esc reverts and keeps the sheet open`)
    // Enter applies through PUT /projects/settings/naming; Reset appears; Reset sends null.
    await page.fill(TPL, '{project}-{page}-{take}')
    await page.press(TPL, 'Enter')
    await page.waitForSelector(`${SHEET} [data-testid="project-settings-naming-reset"]`, { timeout: 8000 })
    const B = await look(), sentN = await page.evaluate(() => window.__p6s.naming.slice())
    PL.step(B.tpl === '{project}-{page}-{take}' && B.ex === 'Harbour-film-image-3.png' && sentN.length === 1 && JSON.stringify(sentN[0]) === JSON.stringify({ project_ref: { project_id: PROJECT.project_id }, template: '{project}-{page}-{take}' }),
      `${at} ${W}: Enter applies the template (PUT /projects/settings/naming), the example is the next real name, Reset appears ${JSON.stringify({ B: { tpl: B.tpl, ex: B.ex }, sentN })}`)
    await page.click(`${SHEET} [data-testid="project-settings-naming-reset"]`)
    await page.waitForFunction(s => !document.querySelector(s + ' [data-testid="project-settings-naming-reset"]'), SHEET, { timeout: 8000 })
    const sentR = await page.evaluate(() => window.__p6s.naming.slice())
    PL.step(sentR.length === 2 && sentR[1].template === null, `${at} ${W}: Reset sends template null ${JSON.stringify(sentR)}`)
    // Rename by hand: Esc reverts an edit, Enter applies; the bar's chip follows; the folder is untouched.
    await page.fill(NAME_IN, 'Pier film')
    await page.press(NAME_IN, 'Escape')
    await page.waitForFunction(([n, v]) => (document.querySelector(n) || {}).value === v, [NAME_IN, PROJECT.name], { timeout: 8000 })
    await page.fill(NAME_IN, 'Die Bootsverleiherin')
    await page.press(NAME_IN, 'Enter')
    await page.waitForFunction(c => /Die Bootsverleiherin/.test((document.querySelector(c) || {}).getAttribute('aria-label') || ''), CHIP, { timeout: 8000 })
    const C = await look(), sentRn = await page.evaluate(() => window.__p6s.renames.slice())
    PL.step(C.name === 'Die Bootsverleiherin' && sentRn.length === 1 && JSON.stringify(sentRn[0]) === JSON.stringify({ project_ref: { project_id: PROJECT.project_id }, name: 'Die Bootsverleiherin' }) && C.out.path === 'C:/Users/artist/Videos/Continuo/Harbour film\\output',
      `${at} ${W}: Esc reverts the name; Enter renames (POST /projects/rename) and the bar's project chip follows; the folder keeps its name ${JSON.stringify({ name: C.name, chip: C.chip, sentRn, out: C.out })}`)
    await PL.shot(`p6-name-settings-${W}-light`)
    await theme(page, 'dark')
    await PL.shot(`p6-name-settings-${W}-dark`)
    // Rename by Hermes: project.changed (the route's event) -> the open page follows without a reload.
    await page.evaluate(id => window.__emit('project.changed', { project_id: id, name: 'Harbour B', by: 'hermes', v: 1, at: Date.now() }), PROJECT.project_id)
    const hermesFollowed = await page.waitForFunction(c => /Harbour B/.test((document.querySelector(c) || {}).getAttribute('aria-label') || ''), CHIP, { timeout: 8000 }).then(() => true, () => false)
    PL.step(hermesFollowed, `${at} ${W}: a rename by Hermes (project.changed) renames the bar's project chip in the open page`)
    await page.keyboard.press('Escape')
  }
}
