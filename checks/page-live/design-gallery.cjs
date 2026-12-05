'use strict'
// Film Suite page-live section DesignGallery (lane w15-ui; run alone with --only DesignGallery).
// Every block of DESIGN.md §2 that exists in src/shared/ui, in every state, on one page, through the real modules:
// the gallery imports the blocks from the candidate's BUILT plugin.js (its __filmSuiteTestHooks export, lane w16-ui;
// bundled with React the way the harness bundles the plugin), so the run proves the bundle under test. It mounts over the harness' host theme (#root, with its stand-in for unclassed host buttons), light and dark,
// at 496 and 1600 px, shoots `gallery-<w>-<theme>.png`, and measures each block against DESIGN.md's numbers with
// checks/lib/design-grammar.cjs. This page is the reference the next lanes compare against.
// Then, read-only, it probes today's Image / Script / Cut / Deliver inspectors with the same measurement and writes
// $TMPDIR/grammar-today.json and $TMPDIR/unclassed-buttons.json (numbers only; only the gallery is asserted, and Image).
// Counter-check in the same run: a mutant gallery (one 76 px label column, one 32 px control) must fail by name.
const fs = require('fs')
const path = require('path')
const { theme } = require('../lib/frame-measure.cjs')
const { assertInspector, checkInspector, measureInspector, unclassedButtons } = require('../lib/design-grammar.cjs')
const { FRAME_FAKE, frameData, scriptViews, seedScript } = require('../lib/frame-fake.cjs')
const SDK = require('../lib/sdk.cjs')

const ENTRY = `
import React from 'react'
import { createRoot } from 'react-dom/client'
import { jsx, jsxs } from 'react/jsx-runtime'
import { __filmSuiteTestHooks as H } from '@PLUGIN@'
const { FW_CSS, FwButton, FwNumber, FwSection, FwSeg, FwSelect, InspectorFrame, InspectorHead, NameList, PropRow, PropValue, HISTORY_ROW_CSS, HistoryRow, FwIcon, HERMES_MARK_CSS } = H
const MISSING = ['FW_CSS', 'FwButton', 'FwNumber', 'FwSection', 'FwSeg', 'FwSelect', 'InspectorFrame', 'InspectorHead', 'NameList', 'PropRow', 'PropValue', 'HISTORY_ROW_CSS', 'HistoryRow', 'FwIcon', 'HERMES_MARK_CSS'].filter(k => !H[k])
window.__galMissing = MISSING
const LAYOUT = \`
.fw.fw-gal{display:block;height:100%;overflow:auto;background:var(--fw-s1);grid-template-columns:none;grid-template-areas:none}
.fw-gal-bar{height:var(--fw-bar-h);grid-area:auto}
.fw-gal-cols{display:flex;flex-wrap:wrap;align-items:flex-start;gap:16px;padding:16px}
.fw-gal-col{flex:0 0 auto;width:300px;max-width:100%;height:860px;max-height:calc(100vh - 68px);border:1px solid var(--fw-line)}
.fw-gal-menuhost{position:relative;flex:0 0 auto;width:220px;height:200px}
.fw-gal-menuhost>.fw-menu{top:0;left:0;width:200px}
\`
function useToggle(v) { const [on, set] = React.useState(v); return [on, () => set(!on)] }
function Gallery({ mutant }) {
  const [tab, setTab] = React.useState('settings')
  const [fit, setFit] = React.useState('fit')
  const [fps, setFps] = React.useState('24')
  const [gain, setGain] = React.useState(-3)
  const [name, setName] = React.useState('Harbour cut')
  const [o1, t1] = useToggle(true), [o2, t2] = useToggle(false), [o3, t3] = useToggle(true), [o4, t4] = useToggle(true), [o5, t5] = useToggle(true)
  const [o6, t6] = useToggle(true), [o7, t7] = useToggle(true)
  const [changed, setChanged] = React.useState(true)
  const [result, setResult] = React.useState('Added as Job 3')
  const lines = [
    { id: 'l1', name: 'MARA', text: 'You rent the boats out, or you just watch them rot in the harbour all winter long?', testid: 'gal-line' },
    { id: 'l2', name: 'OLD FISHERMAN', text: 'Both.', testid: 'gal-line' },
    { id: 'l3', name: 'BOATHOUSE KEEPER', text: 'The blue one leaks. The red one leaks less.', testid: 'gal-line' }
  ]
  return jsxs('div', { className: 'fw fw-gal', 'data-testid': 'gal', children: [
    jsx('style', { children: FW_CSS + HERMES_MARK_CSS + HISTORY_ROW_CSS + LAYOUT }),
    // Bar: page name, document, values; ghost icon actions; framed value field with a chevron; groups by space.
    jsxs('div', { className: 'fw-bar fw-gal-bar', 'data-testid': 'gal-bar', children: [
      jsx('span', { className: 'fw-ins-title', children: 'Cut' }, 'p'),
      jsx(FwButton, { variant: 'ghost', icon: 'undo', 'aria-label': 'Undo', title: 'Undo (Ctrl+Z)', 'data-testid': 'gal-undo' }, 'u'),
      jsx(FwButton, { variant: 'ghost', icon: 'redo', 'aria-label': 'Redo', title: 'Redo (Ctrl+Shift+Z)', 'data-testid': 'gal-redo' }, 'r'),
      jsx('span', { className: 'fw-grow' }, 'g'),
      jsxs('button', { type: 'button', className: 'fw-btn fw-btn-field fw-cmd', 'data-testid': 'gal-bar-select', title: 'Zoom', children: [jsx('span', { className: 'fw-btn-t', children: '100 %' }, 't'), jsx(FwIcon, { name: 'chev' }, 'c')] }, 'z'),
      jsx(FwButton, { variant: 'ghost', icon: 'more', 'aria-label': 'More', title: 'More', 'data-testid': 'gal-more' }, 'm')
    ] }, 'bar'),
    jsxs('div', { className: 'fw-gal-cols', children: [
      // Inspector 1: tabs for objects, head, every section state, every row kind, footer with primary + result.
      jsx('div', { className: 'fw-gal-col', 'data-testid': 'gal-col-a', children: jsxs(InspectorFrame, { testid: 'gal-insp', label: 'Clip inspector',
        tabs: [{ id: 'settings', label: 'Settings' }, { id: 'history', label: 'History' }], tab, onTab: setTab, onHide: () => {},
        footer: { label: 'Add to Render Queue', testid: 'gal-primary', onClick: () => setResult('Added as Job 4') }, result, children: [
        jsx(InspectorHead, { name: 'Harbour at dawn', meta: 'V1', testid: 'gal-head' }, 'h'),
        jsxs(FwSection, { id: 'format', testid: 'gal-sec-open', title: 'Format', icon: 'film', value: fit === 'fit' ? 'Fit · ' + fps + ' fps' : 'Fill · ' + fps + ' fps', valueTestid: 'gal-val-open', open: o1, onToggle: t1, children: [
          jsx(PropRow, { label: 'Name', testid: 'gal-row-field', children: jsx('input', { className: 'fw-input', 'aria-label': 'Name', value: name, onChange: e => setName(e.target.value), 'data-testid': 'gal-field' }) }, 'n'),
          jsx(PropRow, { label: 'Rate', testid: 'gal-row-select', children: jsx(FwSelect, { label: 'Rate', value: fps, options: ['23.976', '24', '25', '30'], labels: { '23.976': '23.976 fps', 24: '24 fps', 25: '25 fps', 30: '30 fps' }, onChange: setFps }) }, 'r'),
          jsx(PropRow, { label: 'Scale', testid: 'gal-row-seg', children: jsx(FwSeg, { label: 'Scale', testid: 'gal-seg', value: fit, onChange: setFit, options: [{ id: 'fit', label: 'Fit' }, { id: 'fill', label: 'Fill' }, { id: 'stretch', label: 'Stretch' }] }) }, 's'),
          mutant
            ? jsxs('div', { className: 'fw-prow', style: { gridTemplateColumns: '76px minmax(0,1fr)' }, 'data-testid': 'gal-mutant-row', children: [jsx('span', { className: 'fw-lbl', children: 'Mutant' }, 'l'), jsx('div', { className: 'fw-pctl', children: jsx('input', { className: 'fw-input', style: { height: '32px' }, 'aria-label': 'Mutant', defaultValue: 'x' }) }, 'c')] })
            : null
        ] }, 'format'),
        jsx(FwSection, { id: 'timing', testid: 'gal-sec-collapsed', title: 'Timing', icon: 'clock', value: '00:01:12:04', valueTestid: 'gal-val-collapsed', open: o2, onToggle: t2, children: jsx(PropRow, { label: 'Start', children: jsx(PropValue, { children: '00:00:00:00' }) }) }, 'timing'),
        jsxs(FwSection, { id: 'audio', testid: 'gal-sec-changed', title: 'Audio', icon: 'vol', value: gain + ' dB', valueTestid: 'gal-val-changed', open: o3, onToggle: t3, changed, onReset: () => { setGain(0); setChanged(false) }, children: [
          jsx(PropRow, { label: 'Gain', testid: 'gal-row-num', children: jsx(FwNumber, { label: 'Gain', testid: 'gal-num', value: gain, min: -60, max: 12, step: 1, onCommit: n => { setGain(n); setChanged(n !== 0) } }) }, 'g'),
          jsx(PropRow, { label: 'Channels', testid: 'gal-row-ro', children: jsx(PropValue, { testid: 'gal-ro', children: 'Stereo' }) }, 'c'),
          jsx(PropRow, { label: 'Rate', testid: 'gal-row-locked', children: jsx(PropValue, { testid: 'gal-locked', locked: true, lockTitle: 'Set by the project', children: '48 kHz' }) }, 'l')
        ] }, 'audio'),
        jsxs(FwSection, { id: 'source', testid: 'gal-sec-action', title: 'Source', icon: 'folder', value: '1 file', valueTestid: 'gal-val-action', open: o4, onToggle: t4,
          action: jsx(FwButton, { variant: 'ghost', icon: 'plus', 'aria-label': 'Add a file', title: 'Add a file', 'data-testid': 'gal-sec-plus' }), children: [
          jsx(PropRow, { label: 'File', top: true, testid: 'gal-row-path', children: jsx(PropValue, { wrap: true, testid: 'gal-path', children: 'D:/Projects/Harbour Demo/footage/day 2/camera B/A007_C012_harbour_dawn_take_04.mov' }) }, 'p'),
          // w16-ui item 2: a long Windows path and a long file name (break only after / \ _ - ., never inside a word).
          jsx(PropRow, { label: 'Proxy', top: true, testid: 'gal-row-winpath', children: jsx(PropValue, { wrap: true, testid: 'gal-winpath', children: 'C:\\\\Users\\\\artist\\\\AppData\\\\Local\\\\Continuo Proxies\\\\Harbour Demo\\\\day 2\\\\A007_C012_harbour_dawn_take_04_graded.mov' }) }, 'w'),
          jsx(PropRow, { label: 'Name', top: true, testid: 'gal-row-longname', children: jsx(PropValue, { wrap: true, testid: 'gal-longname', children: 'harbour_demo_reel-two_dawn-crossing_wide-master_take-12.graded-v3.final.mov' }) }, 'f')
        ] }, 'source'),
        jsx(FwSection, { id: 'lines', testid: 'gal-sec-list', title: 'Lines', icon: 'type', value: String(lines.length), open: o5, onToggle: t5, children: jsx(NameList, { rows: lines, label: 'Lines', testid: 'gal-list' }) }, 'lines')
      ] }) }, 'a'),
      // Inspector 2: a panel without tabs (title row), buttons in their three tiers, History rows.
      jsx('div', { className: 'fw-gal-col', 'data-testid': 'gal-col-b', children: jsxs(InspectorFrame, { testid: 'gal-insp-b', label: 'Cut properties', title: 'Cut', onHide: () => {}, children: [
        jsx(InspectorHead, { name: 'Harbour Demo', meta: '14 clips', testid: 'gal-head-b' }, 'h'),
        jsx(FwSection, { id: 'buttons', testid: 'gal-sec-buttons', title: 'Buttons', icon: 'sliders', value: 'Secondary · Ghost', open: o6, onToggle: t6, children: jsxs('div', { className: 'fw-row', children: [
          jsx(FwButton, { variant: 'secondary', 'data-testid': 'gal-secondary', title: 'Export (Ctrl+E)', children: 'Export' }, 's'),
          jsx(FwButton, { variant: 'ghost', icon: 'more', 'aria-label': 'More', title: 'More', 'data-testid': 'gal-ghost' }, 'g'),
          // w17-pgem (GEM-095, DESIGN.md Controls "Disabled"): the same two tiers disabled, tooltip action · reason.
          jsx(FwButton, { variant: 'secondary', disabled: true, 'data-testid': 'gal-secondary-off', title: 'Export · Nothing in the cut', children: 'Export' }, 's0'),
          jsx(FwButton, { variant: 'ghost', icon: 'more', disabled: true, 'aria-label': 'More', title: 'More · Nothing selected', 'data-testid': 'gal-ghost-off' }, 'g0')
        ] }) }, 'b'),
        jsx(FwSection, { id: 'history', testid: 'gal-sec-history', title: 'History', icon: 'history', value: '3', open: o7, onToggle: t7, children: jsx('ul', { className: 'fw-hist', 'data-testid': 'gal-hist', children: [
          jsx(HistoryRow, { by: 'artist', what: 'Current version', at: '10:44', now: true, testid: 'gal-hrow' }, '3'),
          jsx(HistoryRow, { by: 'hermes', what: 'Trimmed shot 4 to the beat of the second chorus and moved the dissolve before it', at: '10:42', open: true, testid: 'gal-hrow', action: { word: 'Undo', title: 'Undo this change', testid: 'gal-hrow-act' } }, '1'),
          jsx(HistoryRow, { by: 'artist', what: 'Moved clip 2 after clip 5', at: '10:40', testid: 'gal-hrow', action: { word: 'Restore', title: 'Restore this version', testid: 'gal-hrow-act' } }, '2')
        ] }) }, 'hist')
      ] }) }, 'b'),
      // Menu (fallback class; items 28 px).
      jsx('div', { className: 'fw-gal-menuhost', 'data-testid': 'gal-menuhost', children: jsxs('div', { className: 'fw-menu', role: 'menu', 'data-testid': 'gal-menu', children: [
        jsxs('button', { type: 'button', role: 'menuitem', className: 'fw-menu-i', children: [jsx('span', { className: 'fw-grow', children: 'Export the cut' }, 't'), jsx('span', { className: 'fw-menu-k', children: 'Ctrl+E' }, 'k')] }, '1'),
        jsxs('button', { type: 'button', role: 'menuitem', className: 'fw-menu-i', children: [jsx('span', { className: 'fw-grow', children: 'Import a cut' }, 't'), jsx('span', { className: 'fw-menu-k', children: 'Ctrl+I' }, 'k')] }, '2'),
        jsx('div', { className: 'fw-menu-sep', role: 'separator' }, 's'),
        jsx('button', { type: 'button', role: 'menuitem', className: 'fw-menu-i', 'aria-disabled': 'true', children: 'Relink media' }, '3')
      ] }) }, 'm')
    ] }, 'cols')
  ] })
}
const host = document.createElement('div')
host.id = 'gallery'
host.setAttribute('data-testid', 'film-suite-page')
host.style.cssText = 'position:absolute;inset:0;z-index:5'
document.getElementById('root').appendChild(host)
if (!MISSING.length) createRoot(host).render(jsx(Gallery, { mutant: Boolean(window.__galMutant) }))
`

module.exports = PL => async () => {
  const page = PL.page
  const at = 'DesignGallery'
  const keyNotes = []
  page.on('console', async msg => { if (msg.type() === 'error' && /same key/.test(msg.text())) { try { keyNotes.push((await Promise.all(msg.args().map(a => a.jsonValue()))).map(String).join(' ').slice(0, 300)) } catch (e) { keyNotes.push('?') } } })
  const NM = PL.NM
  const esbuild = require(path.join(NM, 'esbuild'))
  const TMP = process.env.TMPDIR || require('os').tmpdir()
  const out = path.join(TMP, 'w15-gallery')
  fs.mkdirSync(out, { recursive: true })
  const r = (x, n) => Math.round(x * (n || 1)) / (n || 1)

  // ---- bundle the gallery against the candidate's built plugin.js ----
  const entry = path.join(out, 'gallery-entry.js')
  fs.writeFileSync(path.join(out, 'sdk.js'), SDK)
  let bundle = null, buildError = ''
  try {
    fs.copyFileSync(PL.FILE, path.join(out, 'plugin.js'))
    fs.writeFileSync(entry, ENTRY.split('@PLUGIN@').join('./plugin.js'))
    const built = await esbuild.build({ entryPoints: [entry], bundle: true, write: false, format: 'iife', nodePaths: [NM], logLevel: 'silent',
      define: { 'process.env.NODE_ENV': '"development"' }, alias: { '@hermes/plugin-sdk': path.join(out, 'sdk.js') }, jsx: 'automatic' })
    bundle = built.outputFiles[0].text
  } catch (e) { buildError = String(e.message || e).split('\n').slice(0, 3).join(' | ') }
  PL.step(Boolean(bundle), `${at}: the gallery imports the shared/ui blocks from the built bundle under test (__filmSuiteTestHooks) ${buildError}`)
  if (!bundle) return

  const mount = async (size, mode, mutant = false) => {
    PL.frame = null
    await page.setViewportSize({ width: size.w, height: size.h })
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image' })
    PL.shootLive = false
    await PL.install('empty')
    // The gallery shows the blocks alone: the mounted page's own stylesheets (an area's CSS, e.g. Image's tab row) are
    // switched off (media="not all", the DOM stays React's), only the host theme and the gallery's FW_CSS apply.
    await page.evaluate(m => { window.__galMutant = m; const g = document.getElementById('gallery'); if (g) g.remove()
      for (const st of document.querySelectorAll('#page style')) st.media = 'not all'; const p = document.getElementById('page'); if (p) p.style.visibility = 'hidden' }, mutant)
    await page.addScriptTag({ content: bundle })
    const missing = await page.evaluate(() => window.__galMissing)
    if (missing.length) return missing
    await page.waitForSelector('#gallery [data-testid="gal-insp"]', { timeout: 8000 })
    await theme(page, mode)
    await page.evaluate(() => Promise.all(document.getAnimations().map(a => a.finished.catch(() => null))))
    return []
  }
  const box = sel => page.evaluate(s => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height, r: b.right, b: b.bottom } }, sel)
  const G = '#gallery '
  const SIZES = [{ tag: '1600', w: 1600, h: 1000 }, { tag: '496', w: 496, h: 790 }]
  // w16-ui item 3: WCAG 2.x contrast of every text tier and resting icon against the background painted under it.
  const measureAA = () => page.evaluate(s => {
      const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true })
      const rgba = str => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = str; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255] }
      const over = (top, bot) => { const a = top[3]; return [0, 1, 2].map(i => top[i] * a + bot[i] * (1 - a)).concat(1) }
      const bgOf = el => { const layers = []; for (let e = el; e; e = e.parentElement) { const c = rgba(getComputedStyle(e).backgroundColor); if (c[3] > 0) layers.push(c); if (c[3] >= 1) break }
        let acc = [255, 255, 255, 1]; for (const l of layers.reverse()) acc = over(l, acc); return acc }
      const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]) }
      const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
      const op = el => { let o = 1; for (let e = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity); return o }
      const TIERS = [
        ['title', '.fw-ins-name', 4.5, 'color'], ['value', '.fw-ins-val-t', 4.5, 'color'], ['field', '.fw-input', 4.5, 'color'], ['label', '.fw-lbl', 4.5, 'color'],
        ['section', '.fw-sec-t', 4.5, 'color'], ['header value', '.fw-sec-sum', 4.5, 'color'], ['tab', '.fw-tab', 4.5, 'color'], ['head meta', '.fw-ins-meta', 4.5, 'color'],
        ['result', '.fw-ins-result', 4.5, 'color'], ['list name', '.fw-ins-li-n', 4.5, 'color'], ['list text', '.fw-ins-li-t', 4.5, 'color'], ['history text', '.fw-hrow-what', 4.5, 'color'],
        ['history time', '.fw-hrow-at', 4.5, 'color'], ['menu', '.fw-menu-i:not([aria-disabled=true])', 4.5, 'color'], ['menu key', '.fw-menu-k', 4.5, 'color'], ['secondary', '.fw-btn-secondary', 4.5, 'color'],
        ['section icon', '.fw-sec-ic', 3, 'color'], ['chevron', '.fw-sec-chev:not(.is-blank)', 3, 'color'], ['ghost icon', '.fw-btn-icon', 3, 'color'], ['lock', '.fw-ins-lock', 3, 'color'], ['artist icon', '.fw-hrow-user', 3, 'stroke']]
      const out = []
      for (const [tier, sel, min, prop] of TIERS) for (const el of document.querySelectorAll(s + sel)) {
        if (!el.getClientRects().length || op(el) < 1) continue
        const bg = bgOf(el), fg = over(rgba(getComputedStyle(el)[prop]), bg), r = Math.round(ratio(fg, bg) * 100) / 100
        out.push({ tier, min, r, fg: fg.slice(0, 3).map(Math.round).join(','), bg: bg.slice(0, 3).map(Math.round).join(',') })
      }
      const worst = {}; for (const o of out) if (!worst[o.tier] || o.r < worst[o.tier].r) worst[o.tier] = o
      return { n: out.length, tiers: Object.keys(worst).length, fails: out.filter(o => o.r < o.min), worst: Object.values(worst).map(o => `${o.tier} ${o.r} (${o.fg} on ${o.bg})`) }
  }, G)
  const results = {}
  for (const size of SIZES) for (const mode of ['dark', 'light']) {
    const tag = `${size.tag} ${mode}`
    const missing = await mount(size, mode)
    if (!results.exports) { results.exports = missing; PL.step(missing.length === 0, `${at}: the built bundle exports every gallery block through __filmSuiteTestHooks (missing ${JSON.stringify(missing)})`) }
    if (missing.length) return
    // ---- the measured inspector grammar on both gallery inspectors ----
    const a = await assertInspector(PL, page, G + '[data-testid="gal-insp"]', `${at} ${tag} inspector A`)
    const b = await assertInspector(PL, page, G + '[data-testid="gal-insp-b"]', `${at} ${tag} inspector B`)
    results[tag] = { a: a.m, b: b.m }
    // ---- block by block (DESIGN.md §2 numbers) ----
    const m = await page.evaluate(s => {
      const q = x => document.querySelector(s + x), qa = x => [...document.querySelectorAll(s + x)]
      const b = e => e ? e.getBoundingClientRect() : null, cs = e => getComputedStyle(e)
      const head = q('[data-testid="gal-head"]'), name = head.querySelector('.fw-ins-name'), meta = head.querySelector('.fw-ins-meta')
      const secs = ['open', 'collapsed', 'changed', 'action'].map(k => { const sec = q(`[data-testid="gal-sec-${k}"]`), h = sec.querySelector('.fw-sec-h'), v = sec.querySelector('.fw-sec-sum'), ch = sec.querySelector('.fw-sec-chev')
        return { k, open: !sec.classList.contains('is-collapsed'), h: Math.round(b(h).height), val: v ? v.textContent : null, valR: v ? Math.round(b(v).right) : null, valVis: v ? v.getClientRects().length > 0 && b(v).width > 4 : false, chevL: Math.round(b(ch).left),
          reset: Boolean(sec.querySelector('.fw-sec-reset')), acts: sec.querySelectorAll('.fw-sec-act .fw-btn').length, ruleBelow: parseFloat(cs(sec).borderBottomWidth) } })
      const lastSec = qa('[data-testid="gal-insp"] .fw-ins-b > .fw-sec').pop()
      const row = q('[data-testid="gal-row-field"]'), lab = row.children[0], ctl = row.children[1]
      const ro = q('[data-testid="gal-ro"]'), field = q('[data-testid="gal-field"]')
      const fieldText = b(field).left + parseFloat(cs(field).borderLeftWidth) + parseFloat(cs(field).paddingLeft)
      const roText = b(ro.querySelector('.fw-ins-val-t')).left
      const locked = q('[data-testid="gal-locked"]'), lockIc = locked.querySelector('.fw-ins-lock svg')
      const pathEl = q('[data-testid="gal-path"] .fw-ins-val-t'), pathRow = q('[data-testid="gal-row-path"]')
      const names = qa('[data-testid="gal-list"] .fw-ins-li-n'), texts = qa('[data-testid="gal-list"] .fw-ins-li-t')
      const lh = parseFloat(cs(texts[0]).lineHeight) || 16
      const go = q('[data-testid="gal-primary"]'), foot = q('[data-testid="gal-insp-foot"]'), res = q('[data-testid="gal-insp-result"]')
      const footIn = b(foot).width - parseFloat(cs(foot).paddingLeft) - parseFloat(cs(foot).paddingRight)
      const seg = q('[data-testid="gal-seg"]'), segOn = seg.querySelector('[aria-pressed=true]'), segOff = seg.querySelector('[aria-pressed=false]')
      const ghost = q('[data-testid="gal-ghost"]'), sec2 = q('[data-testid="gal-secondary"]')
      const tabs = q('[data-testid="gal-insp-tabs"]'), tabOn = tabs.querySelector('[aria-selected=true]'), hide = q('[data-testid="gal-insp-hide"]')
      const titleRow = q('[data-testid="gal-insp-b-tabs"]')
      const num = q('[data-testid="gal-num"]'), sel = q('[data-testid="gal-row-select"] select')
      const menuI = qa('[data-testid="gal-menu"] .fw-menu-i').map(e => Math.round(b(e).height))
      const hrow = qa('[data-testid="gal-hrow"]'), hact = q('[data-testid="gal-hrow-act"]')
      const bar = q('[data-testid="gal-bar"]'), barBtns = [...bar.querySelectorAll('.fw-btn-icon')]
      return {
        head: { fs: parseFloat(cs(name).fontSize), fw: cs(name).fontWeight, metaRight: Math.round(b(meta).right), headRight: Math.round(b(head).right - parseFloat(cs(head).paddingRight)), prose: /[.!?]$/.test(meta.textContent) },
        secs, lastRule: parseFloat(cs(lastSec).borderBottomWidth),
        row: { lab: Math.round(b(lab).width), gap: Math.round(b(ctl).left - b(lab).right), h: Math.round(b(row).height) },
        ro: { field: Math.round(fieldText * 2) / 2, ro: Math.round(roText * 2) / 2, bg: cs(ro).backgroundColor, border: cs(ro).borderTopWidth },
        locked: { glyph: Boolean(lockIc && lockIc.getBoundingClientRect().width >= 10), bg: cs(locked).backgroundColor, color: cs(locked.querySelector('.fw-ins-val-t')).color, normal: cs(ro.querySelector('.fw-ins-val-t')).color },
        path: { lines: Math.round(b(pathEl).height / (parseFloat(cs(pathEl).lineHeight) || 16)), full: pathEl.scrollWidth <= pathEl.clientWidth + 1 && pathEl.textContent.endsWith('take_04.mov'), labTop: Math.round(b(pathRow.children[0]).top - b(pathRow).top) },
        list: { nameW: [...new Set(names.map(e => Math.round(b(e).left)))].length, nameCol: Math.round(Math.max(...names.map(e => b(e).width))), textL: [...new Set(texts.map(e => Math.round(b(e).left)))].length,
          maxLines: Math.max(...texts.map(e => Math.round(b(e).height / lh))), clamped: texts[0].scrollHeight > texts[0].clientHeight + 1, clamp: cs(texts[0]).webkitLineClamp },
        foot: { goW: Math.round(b(go).width), footIn: Math.round(footIn), goH: Math.round(b(go).height), resTop: Math.round(b(res).top), goBottom: Math.round(b(go).bottom), resFs: parseFloat(cs(res).fontSize), res: res.textContent, goBg: cs(go).backgroundColor, accent: getComputedStyle(go).getPropertyValue('--fw-accent'), pinned: Math.round(b(foot).bottom) === Math.round(b(q('[data-testid="gal-insp"]')).bottom) },
        seg: { h: Math.round(b(seg).height), on: cs(segOn).backgroundColor, off: cs(segOff).backgroundColor, onShadow: cs(segOn).boxShadow },
        ghost: { w: Math.round(b(ghost).width), h: Math.round(b(ghost).height), border: cs(ghost).borderTopColor, bg: cs(ghost).backgroundColor },
        secondary: { h: Math.round(b(sec2).height), bg: cs(sec2).backgroundColor },
        tabs: { h: Math.round(b(tabs).height), line: cs(tabOn).boxShadow, hideIn: hide && b(hide).right <= b(tabs).right + 0.5 && b(hide).top >= b(tabs).top && b(hide).bottom <= b(tabs).bottom, titleH: Math.round(b(titleRow).height), title: titleRow.classList.contains('is-title') },
        num: { h: Math.round(b(num).height), steppers: num.querySelectorAll('button').length }, select: { h: Math.round(b(sel).height), native: cs(sel).appearance },
        menuI, hist: { n: hrow.length, icon: hrow.map(e => Math.round(b(e.querySelector('.fw-hrow-who')).width)), actOpacity: cs(hact).opacity, dot: Boolean(q('[data-testid="history-row-open"]')), atR: hrow.map(e => Math.round(b(e.querySelector('.fw-hrow-at')).right * 2) / 2), rowR: hrow.map(e => Math.round(b(e).right * 2) / 2), whatR: hrow.map(e => Math.round(b(e.querySelector('.fw-hrow-what')).right)), atL: hrow.map(e => Math.round(b(e.querySelector('.fw-hrow-at')).left)) },
        bar: { h: Math.round(b(bar).height), square: barBtns.every(e => Math.round(b(e).width) === Math.round(b(e).height)), framed: barBtns.filter(e => parseFloat(cs(e).borderTopWidth) > 0 && cs(e).borderTopColor !== 'rgba(0, 0, 0, 0)').length, chev: Boolean(q('[data-testid="gal-bar-select"] .fw-ic')) }
      }
    }, G)
    const S = Object.fromEntries(m.secs.map(s => [s.k, s]))
    PL.step(m.tabs.h === 36 && m.tabs.line !== 'none' && m.tabs.hideIn && m.tabs.titleH === 36 && m.tabs.title, `${at} ${tag}: tab row 36 px, selected tab = underline, Hide ✕ inside the row; a panel without tabs uses the same 36 px row with its title ${JSON.stringify(m.tabs)}`)
    PL.step(m.head.fs === 14 && Number(m.head.fw) >= 600 && Math.abs(m.head.metaRight - m.head.headRight) <= 1 && !m.head.prose, `${at} ${tag}: head = name 14 px / 600 left, one meta value at the right edge, no prose ${JSON.stringify(m.head)}`)
    PL.step(m.secs.every(s => s.h === 30), `${at} ${tag}: section header 30 px ${JSON.stringify(m.secs.map(s => s.h))}`)
    PL.step(S.open.open && S.open.valVis && !S.collapsed.open && S.collapsed.valVis && new Set(m.secs.map(s => s.valR)).size === 1, `${at} ${tag}: the header value shows open AND collapsed, right-aligned on one edge ${JSON.stringify(m.secs.map(s => [s.k, s.open, s.val, s.valR]))}`)
    PL.step(S.changed.reset && !S.open.reset && !S.collapsed.reset && !S.action.reset && S.action.acts === 1, `${at} ${tag}: the reset icon only on the changed section; the action section has its one icon action ${JSON.stringify(m.secs.map(s => [s.k, s.reset, s.acts]))}`)
    PL.step(m.lastRule === 0 && S.open.ruleBelow > 0, `${at} ${tag}: a rule between sections, none under the last (${m.lastRule}, between ${S.open.ruleBelow})`)
    PL.step(m.row.lab === 68 && m.row.gap === 8 && m.row.h === 28, `${at} ${tag}: property row = 68 px label column + 8 px gap, 28 px ${JSON.stringify(m.row)}`)
    PL.step(Math.abs(m.ro.field - m.ro.ro) <= 0.5 && (m.ro.bg === 'rgba(0, 0, 0, 0)') && m.ro.border === '0px', `${at} ${tag}: a read-only value is text on the field-text edge, no field ${JSON.stringify(m.ro)}`)
    PL.step(m.locked.glyph && m.locked.bg === 'rgba(0, 0, 0, 0)' && m.locked.color === m.locked.normal, `${at} ${tag}: a locked value carries the lock glyph and keeps its text colour (never a greyed field) ${JSON.stringify(m.locked)}`)
    PL.step(m.path.lines >= 2 && m.path.full && m.path.labTop <= 1, `${at} ${tag}: a long path wraps (its end stays visible), its label top-aligned ${JSON.stringify(m.path)}`)
    PL.step(m.list.nameW === 1 && m.list.textL === 1 && m.list.nameCol <= 96 && m.list.maxLines <= 2 && m.list.clamped && String(m.list.clamp) === '2', `${at} ${tag}: name list = one name column (<= 96 px), text up to two lines cut with an ellipsis ${JSON.stringify(m.list)}`)
    PL.step(Math.abs(m.foot.goW - m.foot.footIn) <= 1 && m.foot.goH === 36 && m.foot.resTop >= m.foot.goBottom && m.foot.resFs === 11 && m.foot.res === 'Added as Job 3' && m.foot.pinned, `${at} ${tag}: footer pinned, primary full width 36 px, its result right below in 11 px meta ${JSON.stringify(m.foot)}`)
    PL.step(m.seg.h === 28 && m.seg.on !== m.seg.off && m.seg.onShadow !== 'none', `${at} ${tag}: segmented control 28 px, selected item = sel fill + sel shadow ${JSON.stringify(m.seg)}`)
    PL.step(m.ghost.w === m.ghost.h && m.ghost.h === 28 && m.ghost.bg === 'rgba(0, 0, 0, 0)' && m.secondary.h === 28 && m.secondary.bg !== 'rgba(0, 0, 0, 0)', `${at} ${tag}: three button tiers: ghost icon square and borderless, secondary 28 px neutral fill, primary only in the footer ${JSON.stringify({ g: m.ghost, s: m.secondary })}`)
    PL.step(m.num.h === 28 && m.num.steppers === 2 && m.select.h === 28 && m.select.native === 'none', `${at} ${tag}: number field with steppers inside its frame, select without the native look, both 28 px ${JSON.stringify({ n: m.num, s: m.select })}`)
    PL.step(m.menuI.length === 3 && m.menuI.every(h => h === 28), `${at} ${tag}: menu items 28 px ${JSON.stringify(m.menuI)}`)
    PL.step(m.hist.n === 3 && m.hist.icon.every(w => w === 14) && m.hist.actOpacity === '0' && m.hist.dot, `${at} ${tag}: history rows: 14 px icon column, action only on hover/focus, review dot ${JSON.stringify(m.hist)}`)
    // w16-ui item 3 (WCAG 2.2 SC 1.4.3 / 1.4.11): every text tier of the gallery is measured against the background
    // actually painted under it (computed colours, alpha composed up the ancestor chain, canvas-normalised so color-mix
    // and oklch resolve): titles, values, labels, meta (11 px = small text) >= 4.5; icons at rest >= 3.
    const aa = await measureAA()
    PL.step(aa.tiers === 21 && aa.fails.length === 0, `${at} ${tag}: AA contrast against the painted background: text and meta >= 4.5, icons at rest >= 3 (${aa.n} elements, worst per tier ${JSON.stringify(aa.worst)}) fails ${JSON.stringify(aa.fails.slice(0, 6))}`)
    // w17-pgem (GEM-095, DESIGN.md Controls "Disabled"): a disabled control keeps its place, size and tooltip; its ink
    // (colour composed with its opacity) sits 1.5-2.5:1 against the ground, the resting one >= 4.5 (text) / >= 3 (icon).
    const ink = await page.evaluate(s => {
      const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true })
      const rgba = str => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = str; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255] }
      const over = (top, bot, a = top[3]) => [0, 1, 2].map(i => top[i] * a + bot[i] * (1 - a)).concat(1)
      const ground = el => { const layers = []; for (let e = el.parentElement; e; e = e.parentElement) { const c = rgba(getComputedStyle(e).backgroundColor); if (c[3] > 0) layers.push(c); if (c[3] >= 1) break } let acc = [255, 255, 255, 1]; for (const l of layers.reverse()) acc = over(l, acc); return acc }
      const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]) }
      const ratio = (a, b) => { const x = lum(a), y = lum(b); return Math.round((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) * 100) / 100 }
      const one = id => { const el = document.querySelector(s + `[data-testid="${id}"]`); const cs = getComputedStyle(el), g = ground(el), op = Number(cs.opacity)
        const face = over(rgba(cs.backgroundColor), g, rgba(cs.backgroundColor)[3] * op), fg = over(rgba(cs.color), face, rgba(cs.color)[3] * op), b = el.getBoundingClientRect()
        return { id, r: ratio(fg, face), op, w: Math.round(b.width), h: Math.round(b.height), title: el.title, disabled: el.disabled } }
      return ['gal-secondary', 'gal-secondary-off', 'gal-ghost', 'gal-ghost-off'].map(one)
    }, G)
    const [sOn, sOff, gOn, gOff] = ink
    PL.step(sOn.r >= 4.5 && gOn.r >= 3 && sOff.r >= 1.5 && sOff.r <= 2.5 && gOff.r >= 1.5 && gOff.r <= 2.5 && sOff.disabled && gOff.disabled && sOff.h === sOn.h && gOff.w === gOn.w && gOff.h === gOn.h && / · /.test(sOff.title) && / · /.test(gOff.title),
      `${at} ${tag}: disabled ink 1.5-2.5:1 to its ground, resting >= 4.5 text / >= 3 icon; place, size, tooltip (action · reason) kept ${JSON.stringify(ink)}`)
    // w17-pgem (GEM-094, DESIGN.md §2 Inspector 6): the pinned footer casts its shadow only while content runs on under it.
    const castOf = () => page.evaluate(s => { const body = document.querySelector(s + '[data-testid="gal-insp"] .fw-insp-b'), foot = document.querySelector(s + '[data-testid="gal-insp-foot"]')
      return { under: body.scrollHeight - body.clientHeight - body.scrollTop > 1, shadow: getComputedStyle(foot).boxShadow, attr: foot.hasAttribute('data-under'), sh: body.scrollHeight, ch: body.clientHeight, st: Math.round(body.scrollTop) } }, G)
    const castIs = want => page.waitForFunction(([s, w]) => { const body = document.querySelector(s + '[data-testid="gal-insp"] .fw-insp-b'), foot = document.querySelector(s + '[data-testid="gal-insp-foot"]')
      const under = body.scrollHeight - body.clientHeight - body.scrollTop > 1; return under === w && (getComputedStyle(foot).boxShadow !== 'none') === w }, [G, want], { timeout: 3000 }).then(() => true, () => false)
    // Scrolled to the end: nothing under the footer.
    await page.evaluate(s => { const b = document.querySelector(s + '[data-testid="gal-insp"] .fw-insp-b'); b.scrollTop = b.scrollHeight }, G)
    const endOk = await castIs(false), end = await castOf()
    // At the top of a body that overflows (the sections open): content under the footer.
    await page.evaluate(s => { const b = document.querySelector(s + '[data-testid="gal-insp"] .fw-insp-b'); b.scrollTop = 0 }, G)
    const top = await castOf()
    const topOk = top.sh > top.ch + 1 ? await castIs(true) : (top.shadow === 'none')
    PL.step(endOk && end.shadow === 'none' && topOk, `${at} ${tag}: footer shadow only while content runs under it (end ${JSON.stringify(end)}, top ${JSON.stringify(top)})`)
    // w16-ui item 2 (DESIGN.md §2 Inspector 4): a wrapped path breaks only right after / \ _ - . (never at a space, never
    // inside a word); the last segment (the file name's end) is whole on the last line; the copied text is the value as given.
    const wraps = await page.evaluate(s => ['gal-path', 'gal-winpath', 'gal-longname'].map(id => {
      const el = document.querySelector(s + `[data-testid="${id}"] .fw-ins-val-t`), lines = [], walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      for (let n = walk.nextNode(); n; n = walk.nextNode()) for (let i = 0; i < n.data.length; i++) { const rg = document.createRange(); rg.setStart(n, i); rg.setEnd(n, i + 1); const rr = [...rg.getClientRects()].filter(x => x.width > 0)
        const top = rr.length ? Math.round(rr[0].top) : (lines.length ? lines[lines.length - 1].top : 0); let L = lines.find(l => Math.abs(l.top - top) <= 2); if (!L) lines.push(L = { top, t: '' }); L.t += n.data[i] }
      lines.sort((x, y) => x.top - y.top)
      const value = el.closest('[data-testid]').getAttribute('title'), last = value.split(/[\/\\_\-.]/).pop()
      return { id, lines: lines.map(l => l.t), ends: lines.slice(0, -1).map(l => l.t.slice(-1)), lastWhole: lines.length > 0 && lines[lines.length - 1].t.endsWith(last), copy: el.textContent === value, fits: el.scrollWidth <= el.clientWidth + 1 } }), G)
    PL.step(wraps.every(w => w.lines.length >= 2 && w.ends.every(c => '/\\_-.'.includes(c)) && w.lastWhole && w.copy && w.fits), `${at} ${tag}: long paths and file names wrap only after / \ _ - ., the last segment whole, the copied text unchanged ${JSON.stringify(wraps)}`)
    // w16-ui item 1 (GEM-086, Lightroom/Resolve history lists): the time sits on ONE right edge, whatever the text
    // length and whether the row has an action; the text never runs into it; hovering a row does not move it.
    const hov = await (async () => { await page.hover(G + '[data-testid="gal-hrow"]:nth-child(2) .fw-hrow-what')
      await page.evaluate(() => Promise.all(document.getAnimations().map(a => a.finished.catch(() => null))))
      const r = await page.evaluate(s => [...document.querySelectorAll(s + '[data-testid="gal-hrow"]')].map(e => ({ at: Math.round(e.querySelector('.fw-hrow-at').getBoundingClientRect().right * 2) / 2, act: getComputedStyle(e.querySelector('.fw-hrow-act')).opacity })), G)
      await page.mouse.move(0, 0); return r })()
    PL.step(new Set(m.hist.atR).size === 1 && m.hist.atR.every((x, i) => m.hist.rowR[i] - x <= 8) && m.hist.whatR.every((x, i) => x <= m.hist.atL[i] - 8) && hov.every(h => h.at === m.hist.atR[0]) && hov[1].act === '1', `${at} ${tag}: history time on one right edge at the row end (with and without an action, short and long text), the text stops 8 px before it, hovering shows the action without moving the time ${JSON.stringify({ atR: m.hist.atR, rowR: m.hist.rowR, whatR: m.hist.whatR, atL: m.hist.atL, hov })}`)
    PL.step(m.bar.h === 36 && m.bar.square && m.bar.framed === 0 && m.bar.chev, `${at} ${tag}: bar 36 px, icon buttons square and frameless, the selector has a chevron ${JSON.stringify(m.bar)}`)
    // Interactions: the collapsed value stays when folding, the reset disappears after a reset, the result line follows.
    await page.click(G + '[data-testid="gal-sec-open"] .fw-sec-h')
    const folded = await page.evaluate(s => { const sec = document.querySelector(s + '[data-testid="gal-sec-open"]'); const v = sec.querySelector('.fw-sec-sum'); return { c: sec.classList.contains('is-collapsed'), v: v && v.textContent, r: v && Math.round(v.getBoundingClientRect().right) } }, G)
    await page.click(G + '[data-testid="gal-sec-open"] .fw-sec-h')
    PL.step(folded.c && folded.v === S.open.val && folded.r === S.open.valR, `${at} ${tag}: folding keeps the header value in place ${JSON.stringify(folded)}`)
    await page.click(G + '[data-testid="gal-sec-changed-reset"]')
    await page.waitForFunction(s => !document.querySelector(s + '[data-testid="gal-sec-changed-reset"]'), G, { timeout: 3000 })
    const after = await page.evaluate(s => ({ v: document.querySelector(s + '[data-testid="gal-val-changed"]').textContent, r: Math.round(document.querySelector(s + '[data-testid="gal-val-changed"]').getBoundingClientRect().right), o: Math.round(document.querySelector(s + '[data-testid="gal-val-open"]').getBoundingClientRect().right) }), G)
    PL.step(after.v === '0 dB' && after.r === after.o, `${at} ${tag}: after Reset the value is the default, the reset icon is gone and the value edge did not move ${JSON.stringify(after)}`)
    const unc = await unclassedButtons(page, '#gallery')
    PL.step(unc && unc.length === 0, `${at} ${tag}: every gallery button carries an fw- class or sits inside .fw (DESIGN.md §3 rule 3) ${JSON.stringify(unc)}`)
    ;(results.unclassed = results.unclassed || {})['gallery ' + tag] = unc
    if (PL.SHOTS) { fs.mkdirSync(PL.SHOTS, { recursive: true }); await page.screenshot({ path: path.join(PL.SHOTS, `gallery-${size.tag}-${mode}.png`), fullPage: false }) }
    await theme(page, 'dark')
  }

  // ---- counter-check in the same run: a mutant gallery (76 px label column, one 32 px control) fails by name ----
  await mount(SIZES[0], 'dark', true)
  const mm = await measureInspector(page, G + '[data-testid="gal-insp"]')
  const bad = checkInspector(mm).map(x => x.prop)
  PL.step(bad.includes('labelWidths') && bad.includes('labelEdges') && bad.includes('controlHeights'), `${at}: the mutant gallery (76 px label, 32 px field) fails the grammar by name ${JSON.stringify(checkInspector(mm))}`)
  // Counter-check of the AA step in the same run: the label/meta token at 35 % fails by tier.
  await page.evaluate(() => { const st = document.createElement('style'); st.id = 'gal-aa-mutant'; st.textContent = '#gallery .fw{--fw-t3:color-mix(in srgb,var(--ui-text-secondary) 35%,transparent)}'; document.head.appendChild(st) })
  const aaM = await measureAA()
  await page.evaluate(() => document.getElementById('gal-aa-mutant').remove())
  PL.step(aaM.fails.some(f => f.tier === 'label') && aaM.fails.some(f => f.tier === 'head meta'), `${at}: the mutant (label/meta token at 35 %) fails the AA step by tier ${JSON.stringify([...new Set(aaM.fails.map(f => f.tier))])}`)
  fs.writeFileSync(path.join(TMP, 'grammar-mutant.json'), JSON.stringify({ measured: mm, failures: checkInspector(mm) }, null, 1))
  await page.evaluate(() => { const g = document.getElementById('gallery'); if (g) g.remove() })

  // ---- read-only probe: today's inspectors, same measurement (numbers recorded; Image asserted) ----
  const today = {}
  const ROOT = path.resolve(__dirname, '..', '..')
  // Today's pages use their own classes; the probe names their rows, sections, tab row and header values.
  const OWN = {
    cut: { rows: '.tli-row', sections: '.tli-sec', tabRow: '.tli-tabs', headerValues: '.tli-sech > :last-child' },
    deliver: { rows: '.tld-row', sections: '.tld-sethead, .tld-h2', tabRow: '.tld-sethead', headerValues: '.tld-sum' },
    script: { rows: '.fss2-insp-pane [class*="-row"]', sections: '.fss2-insp-pane > section, .fss2-ilist', tabRow: '.fss2-insp > [role=tablist], .fss2-insp [role=tablist]', headerValues: '.fss2-insp-num' }
  }
  const probe = async (name, sel, own) => {
    const m = await measureInspector(page, sel, own || {})
    const unc = await unclassedButtons(page, '#root')
    today[name] = { root: sel, measured: m, failures: checkInspector(m), pass: checkInspector(m).length === 0 }
    ;(results.unclassed = results.unclassed || {})[name] = unc
    return today[name]
  }
  const clean = mod => page.evaluate(mod => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = mod; window.__storage['filmSuite.page.jobsOpen'] = false }, mod)
  for (const size of SIZES) {
    PL.frame = size.tag === '496' ? { w: 496, h: size.h } : null
    await page.setViewportSize(size.tag === '496' ? { width: 496 + 960, height: size.h } : { width: size.w, height: size.h })
    // Image (the reference): must pass.
    await clean('image'); PL.shootLive = false
    await PL.install('full')
    await page.waitForSelector('[data-slot="image"] [data-testid="fim-controls"] [data-testid="image-workbench-body"]', { timeout: 8000 })
    const im = await probe(`Image ${size.tag}`, '[data-slot="image"] [data-testid="fim-controls"]')
    // Image is the reference of Tafel 4. Maintainer decision (w15-ui open question 1): the tab row is DESIGN.md's 36 px,
    // the bar height, at every width; Image follows (canvas-view.js). The probe asserts every property, the tab row included.
    const imBad = im.failures
    // At 496 Image shows the compact inspector (prompt + Generate under the canvas): no property rows to measure there.
    PL.step(imBad.length === 0 && im.measured && im.measured.sections > 0 && (size.tag === '496' || im.measured.rows > 0), `${at} probe: today's Image inspector passes the grammar at ${size.tag} (tab row 36, label edge, value edge, header-value edge, heights, overflow, last rule) ${JSON.stringify(imBad)}`)
    // Cut (the clip inspector) and Deliver (render settings): recorded only.
    try {
      const { opsBundle } = require('./timeline-fake.cjs')
      const INJECT = new Function(opsBundle(NM, ROOT))
      const SAMPLE_CUT = JSON.parse(fs.readFileSync(path.join(ROOT, 'checks', 'fixtures', 'timeline', 'sample-cut.json'), 'utf8'))
      const FAKE = () => { const base = window.fakeRest; window.fakeRest = async (url, opts = {}) => { const T = window.__tl
        if (T && url === '/projects/timeline/refs') return { refs: [] }
        if (T && url === '/projects/timeline/read') return { exists: true, revision: T.revision, updated_at: '2026-11-02T12:00:00Z', label: '', by: 'artist', state: T.state, sources: [] }
        if (T && url === '/projects/timeline/revisions') return { revisions: [] }
        if (T && url === '/projects/timeline/export/check') return { schema: 'studio.timeline-export-check/1', ok: true, blocking: 0, warnings: 0, rate: { num: 24, den: 1 }, items: [] }
        if (T && url === '/projects/timeline/export/queue') return { schema: 'studio.timeline-export-queue/1', action: 'list', jobs: [] }
        if (T && url === '/media/feed/poster') return { error: { code: 'no', message: 'no poster' } }
        return base(url, opts) } }
      await clean('timeline')
      await PL.install('full', { before: [INJECT, FAKE] })
      await page.evaluate(state => { window.__tl = { calls: [], revision: 1, state, sources: [], kept: {}, applied: [] } }, JSON.parse(JSON.stringify(SAMPLE_CUT.state)))
      await page.evaluate(() => { window.__shootContext.set({ kind: 'project', project: { project_id: 'prj_' + '7'.repeat(32), name: 'Harbour Demo', revision: 1, shoot: { revision: 1, state: {} } }, contextEpoch: 1515 }) })
      await page.waitForSelector('[data-slot="timeline"] [data-testid="tl"][data-state="ready"]', { timeout: 8000 })
      const cut0 = await probe(`Cut (nothing selected) ${size.tag}`, '[data-slot="timeline"] [data-testid="tl-inspector"]', OWN.cut)
      // At 496 the Cut shows no inspector beside the work (recorded as missing; stage 2 decides the narrow layout).
      if (cut0.measured) {
        // Select the first V1 clip (as timeline-speed.cjs does: a click on its row in the lanes) and wait for the clip tab.
        const g = await page.evaluate(() => { const s = '[data-slot="timeline"] '; const l = document.querySelector(s + '[data-testid="tl-lanes"]'), r = l.getBoundingClientRect(); let y = r.top, mid = null
          for (const h of document.querySelectorAll(s + '.tlv-head')) { const hh = h.getBoundingClientRect().height; if (h.dataset.row === 'track:V1') mid = y + hh / 2; y += hh }
          return { x: r.left, ppf: Number(l.dataset.ppf), start: Number(l.dataset.start), mid } })
        const first = JSON.parse(JSON.stringify(SAMPLE_CUT.state)).timelines[0].tracks[0].items[0]
        await page.mouse.click(g.x + ((first.start || first.at || 0) + 4 - g.start) * g.ppf, g.mid)
        await page.waitForSelector('[data-slot="timeline"] [data-testid="tl-inspector"] [data-testid="tl-insp-title"]', { timeout: 4000 })
        await probe(`Cut (clip) ${size.tag}`, '[data-slot="timeline"] [data-testid="tl-inspector"]', OWN.cut)
      } else await page.click('[data-slot="timeline"] [data-testid="tl-lanes"]', { position: { x: 30, y: 10 } })
      await page.keyboard.press('Control+m')
      await page.waitForSelector('[data-slot="timeline"] [data-testid="tl-deliver-settings"]', { timeout: 8000 })
      await probe(`Deliver ${size.tag}`, '[data-slot="timeline"] [data-testid="tl-deliver-settings"]', OWN.deliver)
    } catch (e) { today[`Cut/Deliver ${size.tag}`] = { error: String(e.message || e).split('\n')[0] } }
    // Script (scene inspector of the test screenplay).
    try {
      const PROJECT = { project_id: 'prj_' + '8'.repeat(32), name: 'Bootsverleiherin', revision: 1 }
      await clean('script')
      await PL.install('full', { before: [seedScript(frameData({ views: scriptViews(PROJECT.name) })), FRAME_FAKE] })
      await page.evaluate(pid => { const F = window.__fm; F.script[pid] = { revision: 1, view: F.views.imported } }, PROJECT.project_id)
      await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 1616 }) }, PROJECT)
      await page.waitForSelector('[data-testid="script-page"] .cm-content .cm-line', { timeout: 12000 })
      await probe(`Script ${size.tag}`, '[data-testid="script-inspector"]', OWN.script)
    } catch (e) { today[`Script ${size.tag}`] = { error: String(e.message || e).split('\n')[0] } }
  }
  PL.frame = null
  if (keyNotes.length) console.log('key notes: ' + [...new Set(keyNotes)].join(' || '))
  fs.writeFileSync(path.join(TMP, 'grammar-today.json'), JSON.stringify(today, null, 1))
  fs.writeFileSync(path.join(TMP, 'unclassed-buttons.json'), JSON.stringify(results.unclassed, null, 1))
  fs.writeFileSync(path.join(TMP, 'grammar-gallery.json'), JSON.stringify(results, null, 1))
  console.log(`${at}: grammar-today ` + Object.entries(today).map(([k, v]) => `${k}=${v.error ? 'ERROR ' + v.error : v.pass ? 'PASS' : 'FAIL(' + v.failures.map(f => f.prop).join(',') + ')'}`).join(' ; '))
  console.log(`${at}: unclassed buttons ` + Object.entries(results.unclassed).map(([k, v]) => `${k}=${v ? v.length : 'n/a'}`).join(' ; '))
}
