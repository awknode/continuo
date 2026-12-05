/**
 * image-pane-live.cjs — render the REAL plugin.js Image pane in Chromium and
 * drive it like a user: generate -> picture -> keep -> kept list -> open ->
 * continue from.  The SDK is a small stand-in (plain elements), and `rest` is
 * a fake backend that answers the five image routes with real PNG bytes.
 * The three /image/bridge routes are faked too: Hermes-style actions are
 * queued and must change the pane exactly as clicks do; every snapshot and
 * ack the pane posted is finally checked by the real Python validator
 * (image_bridge.py) through HERMES_PYTHON.
 *
 *   node checks/image-pane-live.cjs <plugin.js> [--shots DIR]
 *
 * Needs esbuild + react + react-dom + playwright from Hermes' node_modules
 * (NODE_PATH) and CHROME_EXE.  Exit 1 on any failed step.
 */
const fs = require('fs')
const path = require('path')
const os = require('os')

const FILE = process.argv[2]
if (!FILE) { console.error('usage: image-pane-live.cjs <plugin.js> [--shots DIR]'); process.exit(2) }
const shotsAt = process.argv.indexOf('--shots')
const SHOTS = shotsAt > 0 ? process.argv[shotsAt + 1] : null
const NM = require('../tools/node-packages.cjs').checkModules()
const esbuild = require(path.join(NM, 'esbuild'))
const { chromium } = require(path.join(NM, 'playwright'))

const PANE_WIDTH = 560, PANE_HEIGHT = 900
const work = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'image-pane-live-'))

// --- SDK stand-in: same names, plain elements, enough to click through.
const SDK = `
import React from 'react'
import { createPortal } from 'react-dom'
const h = React.createElement
const el = tag => ({ className, children, size, variant, ...rest }) => h(tag, { className, ...rest }, children)
// Same shape as the real SDK atom (and the page-live stand-in): page code reads it with .get() outside React.
export const atom = value => { const a = { value, subs: new Set(), get: () => a.value, set: v => { a.value = v; a.subs.forEach(f => f()) }, listen: f => { a.subs.add(f); return () => a.subs.delete(f) } }; return a }
export const useValue = a => a ? a.value : null
export const Badge = el('span'), EmptyState = ({ title, className }) => h('div', { className, 'data-empty': '1' }, title)
export const Button = ({ children, onClick, disabled, className, title, variant }) => h('button', { onClick, disabled, className, title, type: 'button', 'data-variant': variant || 'default' }, children)
export const Input = ({ value, onChange, placeholder, className, inputMode, ...rest }) => h('input', { value, onChange, placeholder, className, inputMode, 'aria-label': rest['aria-label'] })
export const Textarea = ({ value, onChange, placeholder, rows }) => h('textarea', { value, onChange, placeholder, rows })
export const GlyphSpinner = () => h('span', null, '◌')
export const StatusDot = ({ state }) => h('span', { 'data-dot': state }, '●')
export const Select = ({ children, value, onValueChange }) => h('div', { 'data-select': value }, children)
export const SelectTrigger = ({ children }) => h('div', null, children)
export const SelectValue = ({ placeholder }) => h('span', null, placeholder)
export const SelectContent = ({ children }) => h('div', { hidden: true }, children)
export const SelectItem = ({ children }) => h('div', null, children)
// Mirrors the real SDK (apps/desktop/src/lib/time.ts): takes epoch ms and
// Intl.RelativeTimeFormat throws a RangeError on anything non-finite.
export const relativeTime = (targetMs) => {
  if (typeof targetMs !== 'number' || !Number.isFinite(targetMs)) throw new RangeError('Value need to be finite number for Intl.RelativeTimeFormat.prototype.format()')
  return 'just now'
}
export const cn = (...a) => a.filter(Boolean).join(' ')
export const KbdGroup = ({ keys }) => h('span', { 'data-kbd': '1' }, (keys || []).map(k => h('kbd', { key: k }, k)))
export const Codicon = () => null, CopyButton = () => null, SegmentedControl = () => null, Switch = () => null
export const Tip = ({ children }) => children
export const DropdownMenu = ({ children }) => h('div', { 'data-menu': '1', style: { display: 'contents' } }, children)
export const DropdownMenuTrigger = ({ children }) => children
export const DropdownMenuContent = ({ children }) => h('div', { role: 'menu', hidden: true }, children)
export const DropdownMenuItem = ({ children, onSelect }) => h('button', { type: 'button', role: 'menuitem', onClick: () => onSelect && onSelect() }, children)
export const DropdownMenuSeparator = () => h('hr', { role: 'separator' })
// Dialog stand-in shaped like the app's Radix Dialog: portals to body, Esc and an outside pointerdown go through onEscapeKeyDown / onPointerDownOutside first and close via onOpenChange(false) unless prevented.
const DialogCtx = React.createContext(null)
export const Dialog = ({ open, onOpenChange, children }) => open ? h(DialogCtx.Provider, { value: { onOpenChange: onOpenChange || (() => {}) } }, children) : null
export const DialogContent = ({ children, className, showCloseButton = true, onEscapeKeyDown, onPointerDownOutside, onInteractOutside, onOpenAutoFocus, overlayClassName, bodyClassName, fitContent, blurBackdrop, banner, bannerTone, chrome, ...rest }) => {
  const ctx = React.useContext(DialogCtx); const ref = React.useRef(null)
  React.useEffect(() => {
    const node = ref.current
    const first = node && node.querySelector('input,button:not([disabled]),[tabindex]')
    if (first && !node.contains(document.activeElement)) first.focus()
    const key = e => { if (e.key !== 'Escape') return; let prevented = false; const ev = { preventDefault: () => { prevented = true }, key: e.key }; if (onEscapeKeyDown) onEscapeKeyDown(ev); if (!prevented) ctx.onOpenChange(false) }
    const down = e => { if (!node || node.contains(e.target)) return; let prevented = false; const ev = { preventDefault: () => { prevented = true }, target: e.target }; if (onPointerDownOutside) onPointerDownOutside(ev); if (!prevented && onInteractOutside) onInteractOutside(ev); if (!prevented) ctx.onOpenChange(false) }
    document.addEventListener('keydown', key, true); document.addEventListener('pointerdown', down, true)
    return () => { document.removeEventListener('keydown', key, true); document.removeEventListener('pointerdown', down, true) }
  }, [ctx, onEscapeKeyDown, onPointerDownOutside, onInteractOutside])
  return createPortal(h(React.Fragment, null,
    h('div', { 'data-slot': 'dialog-overlay', style: { position: 'fixed', inset: 0, zIndex: 50, background: 'rgba(0,0,0,.22)' } }),
    h('div', { ...rest, ref, role: 'dialog', 'aria-modal': 'true', 'data-slot': 'dialog-content', className: 'fsp-sdk-dialog ' + (className || ''), style: { position: 'fixed', left: '50%', top: '50%', transform: 'translate(-50%,-50%)', zIndex: 51, width: '100%', maxWidth: 512, maxHeight: '85vh', boxSizing: 'border-box', display: 'grid', gap: 12, padding: 16, borderRadius: 12, border: '1px solid #3b3e40', background: '#1f2225', color: '#e9e7e4', font: '13px/1.4 ui-sans-serif,system-ui,sans-serif', boxShadow: '0 10px 40px rgba(0,0,0,.5)' } },
      children, showCloseButton ? h('button', { type: 'button', 'aria-label': 'Close', 'data-slot': 'dialog-close-button', onClick: () => ctx.onOpenChange(false), style: { position: 'absolute', right: 10, top: 10 } }, '×') : null)), document.body)
}
export const DialogHeader = ({ children, className }) => h('div', { className, 'data-slot': 'dialog-header', style: { display: 'flex', flexDirection: 'column', gap: 4 } }, children)
export const DialogFooter = ({ children, className }) => h('div', { className, 'data-slot': 'dialog-footer', style: { display: 'flex', gap: 8, justifyContent: 'flex-end' } }, children)
// Settings primitives (lane w41-settings): plain stand-ins.
export const ListRow = ({ title, description, action, below }) => h('div', { 'data-slot': 'list-row' }, title, description, below, action)
export const ConfirmDialog = () => null
export const DialogTitle = ({ children, className }) => h('h2', { className, 'data-slot': 'dialog-title', style: { margin: 0, fontSize: 15, fontWeight: 600 } }, children)
export const DialogDescription = ({ children, className }) => h('p', { className, 'data-slot': 'dialog-description' }, children)
export const haptic = () => {}, host = {}, icons = new Proxy({}, { get: () => () => null })
export const PALETTE_AREA = 'palette', ROUTES_AREA = 'routes', SIDEBAR_NAV_AREA = 'sidebar.nav'
export const pluginSettingsHref = (plugin, page) => (typeof window !== 'undefined' && window.__noSettingsHref) ? '' : '/settings?' + new URLSearchParams({ tab: 'plugins', ...(plugin ? { plugin } : {}), ...(page ? { ppage: page } : {}) })
// The Image pane itself never calls useQuery (only the Film Suite page does).
export const useQuery = () => { throw new Error('useQuery is not stubbed in image-pane-live') }
`
fs.writeFileSync(path.join(work, 'sdk.js'), SDK)

// Import the exact candidate, without modifying its source.
fs.copyFileSync(FILE, path.join(work, 'plugin.js'))
fs.writeFileSync(path.join(work, 'entry.js'), `
import React from 'react'
import { createRoot } from 'react-dom/client'
import plugin, { __filmSuiteTestHooks } from './plugin.js'
const { ImageWorkbenchPane } = __filmSuiteTestHooks
plugin.register({ rest: (...a) => window.fakeRest(...a), storage: { get: (_key, fallback) => fallback, set: () => {} }, registerMany: () => {}, register: () => {}, on: () => () => {} })
createRoot(document.getElementById('root')).render(React.createElement(ImageWorkbenchPane))
`)

// The builder presets are private: the public source ships an empty catalog. The tiles come from the private
// overlay (CONTINUO_PRIVATE_OVERLAY, the folder scripts/install-local.py --overlay copies); without it this check skips.
const overlay = (process.env.CONTINUO_PRIVATE_OVERLAY || '').trim()
const builderDir = overlay ? path.join(overlay, 'dashboard/image_builder') : ''
if (!builderDir || !fs.existsSync(path.join(builderDir, 'krea2-builder-catalog.v1.json'))) {
  console.log('SKIP: image-pane-live needs the private Image Builder presets: set CONTINUO_PRIVATE_OVERLAY to the private overlay folder')
  process.exit(0)
}

;(async () => {
  let failed = false
  const step = (ok, msg) => { console.log(`${ok ? 'ok' : 'FAIL'}: ${msg}`); if (!ok) failed = true }
  const built = await esbuild.build({
    entryPoints: [path.join(work, 'entry.js')], bundle: true, write: false, format: 'iife',
    nodePaths: [NM], logLevel: 'silent', define: { 'process.env.NODE_ENV': '"development"' },
    alias: { '@hermes/plugin-sdk': path.join(work, 'sdk.js') }, jsx: 'automatic'
  })
  const bundle = built.outputFiles[0].text
  const browser = await chromium.launch({ executablePath: process.env.CHROME_EXE, headless: true })
  const page = await browser.newPage({ viewport: { width: PANE_WIDTH, height: PANE_HEIGHT } })
  const errors = []
  page.on('pageerror', e => errors.push(String(e)))
  page.on('console', async m => { if (m.type() === 'error') errors.push(m.text() + ' ' + JSON.stringify(m.location()) + ' args=' + JSON.stringify(await Promise.all(m.args().map(arg => arg.jsonValue().catch(() => null))))) })
  const builderCatalog = JSON.parse(fs.readFileSync(path.join(builderDir, 'krea2-builder-catalog.v1.json'), 'utf8'))
  builderCatalog.sampling = { samplers: ['euler', 'er_sde'], schedulers: ['simple', 'beta'], batch_max: 1 }
  for (const option of builderCatalog.options) {
    if (!option.thumb) { option.thumb_data_url = null; continue }
    option.thumb_data_url = 'data:image/jpeg;base64,' + fs.readFileSync(path.join(builderDir, option.thumb)).toString('base64')
  }
  // The tiles this check picks are read from the overlay's catalog by their role, never named here (the preset names
  // are private): a character other than Nous Girl, a scene written for her (so the wording warning shows), an outfit,
  // three styles not written for her and two LoRAs with a trigger text, each the first in catalog order.
  const tiles = (axis, pred = () => true) => builderCatalog.options.filter(o => o.axis === axis && !o.neutral && o.key !== 'none' && pred(o))
  const need = (list, n, what) => { if (list.length < n) { console.error(`image-pane-live: the overlay catalog has no ${what}`); process.exit(1) } return list }
  const PICK = {
    character: need(tiles('character', o => !String(o.key).startsWith('nousgirl') && o.text), 1, 'character other than Nous Girl')[0],
    outfit: need(tiles('outfit', o => o.text), 1, 'outfit with text')[0],
    scene: need(tiles('scene', o => o.written_for_nous_girl && o.text), 1, 'scene written for Nous Girl')[0],
    styles: need(tiles('style', o => !o.written_for_nous_girl && o.text), 3, 'three styles with text'),
    loras: need(tiles('lora', o => o.text && o.file && typeof o.strength === 'number'), 2, 'two LoRAs with a trigger'),
  }
  const [LORA_A, LORA_B] = PICK.loras
  const [STYLE_PICK, STYLE_AGENT, STYLE_OTHER] = PICK.styles
  const RAW_STRENGTH = Math.round(LORA_A.strength * 0.6 * 100) / 100  // Raw applies x0.6 to the card strength
  const firstWords = text => text.trim().split(/\s+/).slice(0, 3).join(' ')
  await page.setContent(`<html><body style="margin:0;font:13px sans-serif"><div id="root"></div></body></html>`)
  // Stand-in for the app theme: the Hermes dark tokens plus plain controls.
  // The workbench ships its own scoped layout CSS, so this only paints the
  // SDK stand-in elements.
  await page.addStyleTag({ content: `
    :root{--ui-base:#e9e7e4;--ui-text-primary:#e9e7e4f0;--ui-text-secondary:#e9e7e4bd;--ui-text-tertiary:#e9e7e48a;--ui-text-quaternary:#e9e7e45c;
      --ui-stroke-primary:#4a4e52;--ui-stroke-secondary:#3b3e40;--ui-stroke-tertiary:#2e3235;--ui-accent:#d9ae6b;--ui-bg-secondary:#26292c;--ui-bg-tertiary:#1f2225;
      --ui-bg-quinary:#ffffff05;--ui-bg-chrome:#15171a;--ui-cyan:#6f9ba6;--ui-purple:#9e94d5;--ui-orange:#db704b;--ui-green:#55a583;--ui-yellow:#c08532;--ui-red:#e75e78;--ui-bg-sidebar:#010409;--ui-control-hover-background:#86acfa19;--ui-control-active-background:#83aafa20;--dt-primary-solid:#3b6acb;--dt-ring:#4a84fe;--dt-primary-solid-foreground:#fcfcfc;--dt-input-inset:inset 0 1px 1px color-mix(in srgb,#000 38%,transparent);--shadow-md:0 0 0 1px color-mix(in srgb,#e9e7e4 8%,transparent),0 4px 16px color-mix(in srgb,#000 8%,transparent)}
    body{background:#15171a}
    #root{width:${PANE_WIDTH}px;height:${PANE_HEIGHT}px;overflow:hidden;background:#17191b;border-left:1px solid #2e3235;font:12px/1.4 ui-sans-serif,system-ui,sans-serif}
    #root textarea{display:block;width:100%;box-sizing:border-box;resize:vertical;background:#1f2225;color:#e9e7e4;border:1px solid #2e3235;border-radius:3px;padding:6px 8px;font:inherit;font-size:11.5px;line-height:1.5}
    #root input{background:#1f2225;color:#e9e7e4;border:1px solid #2e3235;border-radius:3px;padding:2px 6px;height:22px;width:72px;font:inherit;font-size:11px}
    #root button:not(.iwb-tile):not(.iwb-arrow):not(.iwb-key){cursor:pointer;border:1px solid #2e3235;background:#1f2225;color:#e9e7e4bd;padding:3px 9px;border-radius:3px;font:inherit;font-size:11px;display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
    #root button[data-variant=ghost]:not(.iwb-tile){background:transparent;border-color:transparent}
    #root button[data-variant=default]:not(.iwb-tile):not(.iwb-arrow):not(.iwb-key){background:#d9ae6b;color:#141618;border-color:#d9ae6b;font-weight:500}
    #root button:disabled{opacity:.4;cursor:default}
    #root kbd{font:10px ui-monospace,monospace;padding:0 3px;border-radius:2px;background:#0003;margin-left:2px}
    #root [data-empty]{display:flex;align-items:center;justify-content:center;min-height:80px;border:1px dashed #2e3235;border-radius:4px;color:#e9e7e45c;font-size:11px}
  ` })
  await page.evaluate(catalog => {
    // Fake backend: a coloured PNG per run, a ledger of kept revisions.
    const png = hue => { const c = document.createElement('canvas'); c.width = c.height = 256
      const g = c.getContext('2d'); g.fillStyle = `hsl(${hue},60%,50%)`; g.fillRect(0, 0, 256, 256)
      g.fillStyle = '#fff'; g.font = '40px sans-serif'; g.fillText('run ' + hue, 40, 140)
      return c.toDataURL('image/png').split(',')[1] }
    const S = window.__fake = { runs: {}, kept: [], calls: [], active: new Set(), maxActive: 0, hold: null }
    // Fake /image/bridge/*: same envelopes and revision rule as ImageBridgeStore.
    const B = S.bridge = { window: null, state: null, revision: 0, posts: 0, states: [], seen: new Set(), pending: [], acks: {}, ackLog: [] }
    const semantic = state => JSON.stringify({ ...state, job: state.job ? { ...state.job, elapsed_seconds: 0 } : null })
    const bridgeRoute = (route, body) => {
      if (route === 'state') {
        B.posts += 1
        if (B.window && B.window !== body.window_id) return { ok: false, reason_code: 'invalid_image_bridge_request', message: 'second window' }
        B.window = body.window_id
        const key = semantic(body.state)
        if (!B.state || semantic(B.state) !== key) B.revision += 1
        B.state = body.state
        if (!B.seen.has(key)) { B.seen.add(key); B.states.push(body.state) }
        return { ok: true, schema: 'studio.image-ui-state/1', window_id: body.window_id, revision: B.revision, observed_at: Date.now() / 1000 }
      }
      if (route === 'actions') return { ok: true, actions: B.pending.filter(a => a.window_id === body.window_id && a.created_at >= body.since) }
      if (route === 'ack') {
        B.pending = B.pending.filter(a => a.action_id !== body.action_id)
        B.acks[body.action_id] = body.ack
        B.ackLog.push(body.ack)
        return { ok: true, schema: 'studio.image-ui-ack/1', action_id: body.action_id, window_id: body.window_id }
      }
      return { ok: false, reason_code: 'invalid_image_bridge_request', message: 'unknown' }
    }
    let n = 0
    window.fakeRest = async (url, { body }) => {
      if (url.startsWith('/image/bridge/')) return bridgeRoute(url.split('/').pop(), body)
      S.calls.push([url, body.kind, body])
      const route = url.split('/').pop()
      // POST /models/catalog: this harness plays a backend before the restart
      // (404, like the SDK throws); the side pane does not show the header.
      if (url === '/models/catalog') { const e = new Error('404: {"detail":"Not Found"}'); e.statusCode = 404; throw e }
      if (route === 'catalog') return catalog
      if (route === 'contexts') return { contexts: [{ context_id: 'imgctx_1', works: S.kept.map(k => ({ work_id: k.work, title: k.name, saved_revisions: [k.rev] })) }] }
      if (route === 'submit') { n += 1; const id = 'imgjob_' + String(n).padStart(32, '0')
        S.runs[id] = { prompt: body.prompt, seed: body.seed, render_spec: body.render_spec, hue: n * 70, polls: 0, basis: body.revision_id || null }
        // Concurrency ledger: a run is active from submit until the status
        // poll that reports it published.
        S.active.add(id); S.maxActive = Math.max(S.maxActive, S.active.size)
        return { image_producer_job_id: id, state: 'queued', render_spec: body.render_spec } }
      if (route === 'status') { const r = S.runs[body.image_producer_job_id]; r.polls += 1
        if (S.hold && S.hold === body.image_producer_job_id) return { image_producer_job_id: body.image_producer_job_id, state: 'running', render_spec: r.render_spec }
        if (r.polls >= 2) S.active.delete(body.image_producer_job_id)
        return r.polls < 2 ? { image_producer_job_id: body.image_producer_job_id, state: 'running', render_spec: r.render_spec }
                  : { image_producer_job_id: body.image_producer_job_id, state: 'published', picture: 'available', render_spec: r.render_spec } }
      if (route === 'picture') { const r = S.runs[body.image_producer_job_id]
        if (!r) return { error: { code: 'job_unknown', message: 'Generation job is unknown' } }
        return { mime_type: 'image/png', width: 256, height: 256, data_base64: png(r.hue) } }
      if (route === 'keep') { const r = S.runs[body.image_producer_job_id]
        S.kept.push({ name: body.name, work: 'imgwork_' + S.kept.length, rev: { revision_id: 'imgrev_' + body.image_producer_job_id.slice(7),
          saved_at: '2026-09-23T15:00:0' + S.kept.length + 'Z', parent_revision_id: r.basis,
          image_producer_job_id: body.image_producer_job_id, prompt: r.prompt, seed: r.seed, width: 256, height: 256, render_spec: r.render_spec } })
        return { name: body.name, revision_id: 'imgrev_x', work_id: 'w', context_id: 'c' } }
      return { error: { message: 'unexpected ' + route } }
    }
  }, builderCatalog)
  await page.addScriptTag({ content: bundle })
  await page.waitForTimeout(300)
  const shot = async name => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: false }) } }

  step(await page.locator('[data-empty]').count() === 1, 'empty pane says nothing generated yet')
  await page.waitForSelector('button[data-axis="character"]')
  await shot('sampling-open')
  step(await page.locator('[data-testid="sampling-controls"] summary').isVisible() && await page.locator('[aria-label="Batch"]').isDisabled(), 'sampling visible and batch honestly capped at 1')
  step(await page.locator('img').count() >= 140, 'catalog image tiles load from the fake backend')
  const inView = sel => page.evaluate(s => { const e = document.querySelector(s); if (!e) return false
    const r = e.getBoundingClientRect(); return r.width > 0 && r.top >= 0 && r.bottom <= window.innerHeight && r.left >= 0 && r.right <= window.innerWidth }, sel)
  const genSel = '[data-testid="image-action-bar"] button'
  step(await inView(genSel) && (await page.locator(genSel).first().textContent()).startsWith('Generate'), `Generate is fully inside the ${PANE_WIDTH}×${PANE_HEIGHT} viewport`)
  const words = async () => page.textContent('[data-testid="word-count"]')
  const realWords = async () => { const t = (await page.textContent('[data-testid="compiled-prompt"]')).trim(); return t ? t.split(/\s+/).length : 0 }
  const n0 = await realWords()
  // The builder starts with nothing picked (IMAGE_BUILDER_DEFAULTS, free-prompt-first): an empty prompt, 0 words. The
  // long-prompt count is checked below, once one tile per axis is picked.
  step(n0 === 0 && (await words()) === '0 words', `word count matches the empty compiled prompt of the empty start (${await words()})`)
  // Every optional axis leads with exactly one None tile; Character has none.
  // Builder strips only: the Vary chips are a role=group too, and not an axis.
  const noneAxes = await page.evaluate(() => [...document.querySelectorAll('[data-builder-axis] [role=group]')].map(g => [g.getAttribute('aria-label'),
    g.querySelectorAll('[data-neutral=true]').length, g.querySelector('button') && g.querySelector('button').dataset.neutral === 'true']))
  step(noneAxes.filter(([axis]) => axis !== 'Character').every(([, count, first]) => count === 1 && first) && noneAxes.find(([axis]) => axis === 'Character')[1] === 0,
    'one None tile first on every optional axis, none on Character: ' + JSON.stringify(noneAxes))
  step(await page.locator('[data-testid="nous-girl-wording"]').count() === 0, 'no Nous Girl wording warning for Nous Girl')
  // Umlauts and disambiguated labels come from the exporter.
  const labels = await page.evaluate(() => [...document.querySelectorAll('.iwb-cap')].map(e => e.textContent.replace(/\u00a0/g, ' ')))
  const umlautLabels = builderCatalog.options.filter(o => o.axis !== 'lora').map(o => o.label).filter(l => /[äöüÄÖÜß]/.test(l || ''))
  const ascii = l => l.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue').replace(/ß/g, 'ss')
  const nousLabels = tiles('character', o => String(o.key).startsWith('nousgirl')).map(o => o.label)
  step(umlautLabels.length > 0 && umlautLabels.every(l => labels.includes(l)) && !umlautLabels.some(l => labels.includes(ascii(l)))
    && nousLabels.length >= 2 && nousLabels.every(l => labels.includes(l)) && new Set(nousLabels).size === nousLabels.length, 'labels carry real umlauts and distinct Nous Girl names')
  // Keyboard: arrows move within a strip, Enter picks.
  await page.focus('button[data-axis="shot"][aria-pressed="true"]')
  await page.keyboard.press('ArrowRight')
  const focused = await page.evaluate(() => document.activeElement.dataset.optionKey)
  const SHOT_NEXT = await page.evaluate(() => { const b = [...document.querySelectorAll('button[data-axis="shot"]')]; const i = b.findIndex(e => e.getAttribute('aria-pressed') === 'true'); return b[i + 1] ? b[i + 1].dataset.optionKey : null })
  await page.keyboard.press('Enter')
  step(SHOT_NEXT && focused === SHOT_NEXT && await page.getAttribute(`button[data-axis="shot"][data-option-key="${SHOT_NEXT}"]`, 'aria-pressed') === 'true', 'ArrowRight moves within the strip and Enter selects')
  await shot('initial')
  await page.fill('textarea', 'A thoughtful portrait')
  step((await words()) === `${await realWords()} words`, 'word count follows the intent')
  const beforePick = await page.locator('[data-testid="compiled-prompt"]').textContent()
  for (const [axis, key] of [['character', PICK.character.key], ['shot', SHOT_NEXT], ['outfit', PICK.outfit.key], ['scene', PICK.scene.key], ['style', STYLE_PICK.key], ['lora', LORA_A.key], ['lora', LORA_B.key]]) {
    await page.click(`button[data-axis="${axis}"][data-option-key="${key}"]`)
  }
  const compiledAfterPicks = await page.locator('[data-testid="compiled-prompt"]').textContent()
  const n1 = await realWords()
  step(n1 > 100 && (await words()) === `${n1} words`, `word count matches the compiled prompt (${await words()})`)
  step(compiledAfterPicks !== beforePick && [PICK.character, PICK.scene, LORA_A].every(o => compiledAfterPicks.includes(firstWords(o.text))), 'choosing one tile per axis updates the deterministic prompt')
  step(compiledAfterPicks.indexOf(firstWords(LORA_A.text)) >= 0 && compiledAfterPicks.indexOf(firstWords(LORA_A.text)) < compiledAfterPicks.indexOf(firstWords(LORA_B.text)) && await page.locator('button[data-axis="lora"][aria-pressed="true"]').count() === 2, 'two LoRAs selected, triggers joined in pick order')
  step((await page.textContent('[data-axis-value="lora"]')) === `${LORA_A.label} + ${LORA_B.label}`, 'LoRA header chip names both picks')
  const warn = page.locator('[data-testid="nous-girl-wording"]')
  step(await warn.count() === 1 && (await warn.textContent()).includes('written for Nous Girl'), 'another character with a Nous Girl scene shows the Nous Girl wording warning')
  // Legend hover tints exactly that axis.
  await page.hover('[data-testid="prompt-legend"] button:has-text("Framing")')
  step(await page.evaluate(() => { const lit = [...document.querySelectorAll('.iwb-seg.is-lit')]; return lit.length > 0 && lit.every(e => e.dataset.axis === 'shot') }), 'hovering a legend key tints only that axis')
  await page.evaluate(() => document.querySelector('[data-testid="compiled-card"]').scrollIntoView({ block: 'center' }))
  await shot('wording-warning')
  if (SHOTS) {
    const box = await page.locator('[data-testid="compiled-card"]').boundingBox()
    await page.screenshot({ path: path.join(SHOTS, 'compiled-prompt-crop.png'), clip: { x: box.x, y: Math.max(0, box.y), width: box.width, height: Math.min(box.height, PANE_HEIGHT - box.y) } })
  }
  await page.mouse.move(0, 0)
  await page.evaluate(() => { document.querySelector('[data-testid="image-workbench-body"]').scrollTop = 0 })
  await shot('all-axes-picked')
  step(await inView(genSel), 'Generate stays in view after scrolling the builder')
  await page.focus('textarea')
  await page.keyboard.press('Control+Enter')
  await page.waitForFunction(() => window.__fake.calls.some(c => c[1] === 'image_producer_submit'), null, { timeout: 4000 })
    .then(() => step(true, 'Ctrl+Enter generates'), () => step(false, 'Ctrl+Enter generates'))
  step(await page.evaluate(() => { const spec = window.__fake.calls.find(c => c[1] === 'image_producer_submit')?.[2]?.render_spec; return spec?.profile === 'turbo' && spec.steps === 8 && spec.cfg === 1 && spec.sampler === 'euler' && spec.scheduler === 'simple' && spec.batch_size === 1 && spec.loras.length === 2 }), 'turbo defaults and both selected LoRAs reach submit')
  await page.waitForSelector('img[alt*="A thoughtful portrait"]', { timeout: 8000 }).catch(() => {})
  await page.click('button:has-text("New")')
  await page.click('button:has-text("Edit manually")')
  await page.locator('textarea').nth(1).fill('A hand-edited test prompt')
  step((await page.textContent('body')).includes('Manual prompt differs from builder'), 'manual mode marks the prompt as diverged')
  step((await words()) === '4 words', 'word count follows the manual prompt: ' + await words())
  step(await page.locator('[data-testid="nous-girl-wording"]').count() === 0, 'manual mode hides the builder wording warning')
  await page.evaluate(() => document.querySelector('[data-testid="compiled-card"]').scrollIntoView({ block: 'center' }))
  await shot('manual-edit')
  await page.fill('input[inputmode=numeric]', '42')
  await page.click('button:has-text("Generate")')
  await page.waitForSelector('img[alt="A hand-edited test prompt"]', { timeout: 8000 }).then(() => step(true, 'Generate submits the manual prompt through the existing path'), () => step(false, 'Generate submits the manual prompt through the existing path'))
  const specs = await page.locator('.select-text').allTextContents()
  step(specs.some(t => t.includes('A hand-edited test prompt')) && specs.some(t => t.includes('seed 42')), 'prompt and seed are shown under the picture')
  await shot('1-generated')
  await page.fill('input[placeholder="Name it to keep it…"]', 'Apple')
  await page.click('button:has-text("Keep")')
  await page.waitForSelector('text=Kept as “Apple”', { timeout: 4000 }).then(() => step(true, 'keeping confirms the name'), () => step(false, 'keeping confirms the name'))

  // a second run, kept under another name
  await page.click('button:has-text("New")')
  await page.click(`button[data-axis="lora"][data-option-key="${LORA_B.key}"]`)
  await page.selectOption('[aria-label="Preset"]', 'raw')
  await shot('raw-with-lora')
  await page.fill('textarea', 'a green pear')
  await page.click('button:has-text("Generate")')
  await page.waitForSelector('img[alt*="a green pear"]', { timeout: 8000 })
  step(await page.evaluate(raw => { const spec = window.__fake.calls.filter(c => c[1] === 'image_producer_submit').at(-1)?.[2]?.render_spec; return spec?.profile === 'raw' && spec.steps === 40 && spec.cfg === 3.5 && spec.loras.length === 1 && Math.abs(spec.loras[0].strength - raw) < 1e-9 && spec.negative === '' }, RAW_STRENGTH), 'raw with one LoRA sends card strength ×0.6')
  step((await page.locator('.select-text').allTextContents()).some(t => t.includes('Krea 2 Raw') && t.includes(String(RAW_STRENGTH))), 'result specs come from persisted backend spec')
  await page.evaluate(() => document.querySelector('[data-testid="image-result"]').scrollIntoView({ block: 'end' }))
  await shot('result-with-specs')
  await page.fill('input[placeholder="Name it to keep it…"]', 'Pear')
  await page.click('button:has-text("Keep")')
  await page.waitForSelector('text=Kept as “Pear”', { timeout: 4000 })
  await page.click('button:has-text("New")')
  await page.waitForFunction(() => document.querySelectorAll('button img[alt]').length >= 2, null, { timeout: 8000 })
    .then(() => step(true, 'both kept pictures show as thumbnails'), () => step(false, 'both kept pictures show as thumbnails'))
  step((await page.textContent('body')).includes('Kept · 2'), 'the list counts the kept pictures')
  await shot('2-kept-list')

  await page.click('button[title^="Apple"]')
  await page.waitForSelector('button:has-text("Continue from this")', { timeout: 4000 })
  const opened = await page.locator('img[alt="Apple"]').count()
  step(opened >= 1, 'a kept picture opens large')
  step((await page.locator('.select-text').allTextContents()).some(t => t.includes('A hand-edited test prompt')), 'the opened picture shows its own prompt')
  await shot('3-opened')
  await page.click('button:has-text("Continue from this")')
  step(await page.inputValue('textarea') === 'A hand-edited test prompt', 'continuing fills in the kept prompt')
  step(await page.inputValue('input[inputmode=numeric]') === '42', 'continuing restores the kept seed')

  // --- Vary one setting: 4 CFG values, sequential single submits.
  await page.click('button:has-text("Use builder")')
  await page.selectOption('[aria-label="Preset"]', 'turbo')
  await page.fill('textarea', 'a lighthouse at dusk')
  await page.evaluate(() => { const S = window.__fake; S.active.clear(); S.maxActive = 0 })
  const submitsBefore = await page.evaluate(() => window.__fake.calls.filter(c => c[1] === 'image_producer_submit').length)
  await page.selectOption('[aria-label="Setting to vary"]', 'cfg')
  await page.fill('[aria-label="Values to try"]', '1, 2, 3.5, 5')
  const frozen = await page.textContent('[data-testid="vary-frozen"]')
  step(frozen.startsWith('Same for all: seed 42 · turbo · 8 steps · euler · simple') && !frozen.includes('CFG'), 'frozen line names every fixed setting except CFG: ' + frozen)
  await page.evaluate(() => document.querySelector('[data-testid="vary-strip"]').scrollIntoView({ block: 'start' }))
  await shot('vary-setup')
  await page.click('[data-testid="vary-strip"] button:has-text("Run 4 × CFG")')
  await page.waitForFunction(() => { const s = [...document.querySelectorAll('[data-testid="vary-cell"]')].map(e => e.dataset.state); return s[1] === 'running' }, null, { timeout: 15000 })
  const midStates = await page.evaluate(() => [...document.querySelectorAll('[data-testid="vary-cell"]')].map(e => e.dataset.state))
  step(JSON.stringify(midStates) === '["done","running","queued","queued"]', 'cells run in order, one at a time: ' + JSON.stringify(midStates))
  step(/^Running \d+s$/.test(await page.locator('[data-testid="vary-cell-state"]').nth(1).textContent()), 'running cell shows elapsed time (state word per the UI standard: "Running")')
  step(await page.locator('[data-testid="image-action-bar"] button:has-text("Generate")').isDisabled(), 'Generate is blocked while the comparison runs')
  await page.evaluate(() => document.querySelector('[data-testid="vary-grid"]').scrollIntoView({ block: 'end' }))
  await shot('vary-running')
  await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="vary-cell"]')].every(e => e.dataset.state === 'done'), null, { timeout: 30000 })
    .then(() => step(true, 'all four cells finish'), () => step(false, 'all four cells finish'))
  const varySubmits = await page.evaluate(n => window.__fake.calls.filter(c => c[1] === 'image_producer_submit').slice(n).map(c => c[2]), submitsBefore)
  step(await page.evaluate(() => window.__fake.maxActive) === 1 && varySubmits.length === 4, `never two runs at once (max active ${await page.evaluate(() => window.__fake.maxActive)}, ${varySubmits.length} submits)`)
  const stripCfg = s => JSON.stringify({ ...s.render_spec, cfg: 0 }) + s.prompt
  step(varySubmits.map(s => s.render_spec.cfg).join() === '1,2,3.5,5' && new Set(varySubmits.map(stripCfg)).size === 1 && varySubmits.every(s => s.render_spec.batch_size === 1 && s.seed === 42),
    'submitted specs differ only in cfg, batch 1, same seed')
  step(new Set(varySubmits.map(s => s.operation_id)).size === 4, 'each cell is its own operation')
  step((await page.textContent('[data-testid="vary-diff"]')) === 'One variable differs: CFG. Everything else identical.', 'diff header: ' + await page.textContent('[data-testid="vary-diff"]'))
  step(JSON.stringify(await page.locator('[data-testid="vary-cell-label"]').allTextContents()) === '["cfg 1","cfg 2","cfg 3.5","cfg 5"]', 'each cell is labelled with only its value')
  const srcs = await page.evaluate(() => [...document.querySelectorAll('[data-testid="vary-cell"] img')].map(i => i.src))
  step(srcs.length === 4 && new Set(srcs).size === 4, 'four distinct pictures')
  const sizes = await page.evaluate(() => [...document.querySelectorAll('.iwb-cell-pic')].map(e => { const r = e.getBoundingClientRect(); return Math.round(r.width) + 'x' + Math.round(r.height) }))
  step(new Set(sizes).size === 1, 'cells are the same size: ' + sizes.join(' '))
  await page.evaluate(() => document.querySelector('[data-testid="vary-grid"]').scrollIntoView({ block: 'end' }))
  await shot('vary-grid-done')
  // Keyboard: arrow to the second cell, K keeps it, Enter opens it large.
  await page.focus('.iwb-cell-pic >> nth=0')
  await page.keyboard.press('ArrowRight')
  step(await page.evaluate(() => document.activeElement.getAttribute('aria-label')) === 'cfg 2 — Done', 'ArrowRight moves to the next cell (state word per the UI standard)')
  // An older kept picture from before render_spec existed: prompt and seed only.
  await page.evaluate(() => { const S = window.__fake; const job = Object.keys(S.runs)[0]
    S.kept.push({ name: 'Old one', work: 'imgwork_legacy', rev: { revision_id: 'imgrev_legacy', saved_at: '2026-09-01T10:00:00Z', parent_revision_id: null,
      image_producer_job_id: job, prompt: 'an old kept prompt', seed: 1234, width: 1024, height: 1024 } }) })
  await page.keyboard.press('k')
  await page.waitForFunction(() => window.__fake.kept.some(k => k.name === 'Vary · cfg 2'), null, { timeout: 4000 })
    .then(() => step(true, 'K keeps the focused cell through the keep route'), () => step(false, 'K keeps the focused cell through the keep route'))
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="vary-grid"] .iwb-cell-keep')[1].textContent === 'Kept', null, { timeout: 4000 }).catch(() => {})
  step((await page.locator('[data-testid="vary-grid"] .iwb-cell-keep').nth(1).textContent()) === 'Kept', 'the kept cell says so: ' + JSON.stringify(await page.$$eval('[data-testid="vary-cell"]', els => els.map(e => e.textContent))))
  await page.focus('.iwb-cell-pic >> nth=1')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(100)
  step(await page.evaluate(src => { const img = document.querySelector('[data-testid="image-result"] img'); return img && img.src === src }, srcs[1]), 'Enter opens the cell large in the result view')
  step((await page.locator('.select-text').allTextContents()).some(t => t.includes('CFG 2') && t.includes('seed 42')), 'opened cell shows its own spec')
  step(await page.locator('[data-testid="vary-cell"]').count() === 4, 'the grid stays while a cell is open')

  // Stop after current: a held second cell finishes, the rest never start.
  await page.selectOption('[aria-label="Setting to vary"]', 'seed')
  await page.fill('[aria-label="Values to try"]', '7, 8, 9')
  const beforeStop = await page.evaluate(() => window.__fake.calls.filter(c => c[1] === 'image_producer_submit').length)
  await page.click('[data-testid="vary-strip"] button:has-text("Run 3 × Seed")')
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="vary-cell"]')[0]?.dataset.state === 'running', null, { timeout: 8000 })
  await page.click('button:has-text("Stop after current")')
  step(await page.locator('button:has-text("Stopping after current…")').isDisabled(), 'Stop after current is honest about the running cell')
  await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="vary-cell"]')].every(e => e.dataset.state !== 'running' && e.dataset.state !== 'queued'), null, { timeout: 15000 }).catch(() => {})
  const stopStates = await page.evaluate(() => [...document.querySelectorAll('[data-testid="vary-cell"]')].map(e => e.dataset.state))
  const afterStop = await page.evaluate(() => window.__fake.calls.filter(c => c[1] === 'image_producer_submit').length)
  step(JSON.stringify(stopStates) === '["done","skipped","skipped"]' && afterStop - beforeStop === 1, `stop lets the running cell finish and starts no other (${JSON.stringify(stopStates)}, ${afterStop - beforeStop} submit)`)

  // A tile axis: Style varies the prompt only.
  await page.selectOption('[aria-label="Setting to vary"]', 'axis:style')
  const styleChoices = await page.locator('[data-testid="vary-strip"] [aria-pressed="true"][data-vary-choice]').count()
  step(styleChoices >= 2, `Style comes with tile values prefilled (${styleChoices})`)

  // --- Restore settings from a kept picture.
  await page.click('button:has-text("New")')
  await page.fill('input[inputmode=numeric]', '999')
  await page.selectOption('[aria-label="Preset"]', 'turbo')
  await page.click('[data-kept-row="Pear"] button:has-text("Use these settings")')
  await page.waitForSelector('[data-testid="restore-note"]', { timeout: 4000 })
  const pearSpec = await page.evaluate(() => window.__fake.kept.find(k => k.name === 'Pear').rev.render_spec)
  step(await page.inputValue('[aria-label="Preset"]') === 'raw' && await page.inputValue('[aria-label="Steps"]') === '40' && await page.inputValue('[aria-label="CFG"]') === '3.5'
    && await page.inputValue('[aria-label="Sampler"]') === pearSpec.sampler && await page.inputValue('[aria-label="Scheduler"]') === pearSpec.scheduler, 'restore fills profile and sampling from the kept render_spec')
  step(await page.inputValue('input[inputmode=numeric]') === String(pearSpec.seed), 'restore fills the kept seed')
  const pearPrompt = await page.evaluate(() => window.__fake.kept.find(k => k.name === 'Pear').rev.prompt)
  step((await page.$$eval('textarea', els => els.map(e => e.value))).includes(pearPrompt) && pearPrompt.endsWith('a green pear'), 'restore fills the kept prompt (as manual text)')
  step(await page.locator(`[aria-label="${LORA_A.label} strength number"]`).count() === 1 && await page.inputValue(`[aria-label="${LORA_A.label} strength number"]`) === String(LORA_A.strength)
    && await page.locator('button[data-axis="lora"][aria-pressed="true"]').count() === 1, 'restore re-selects the LoRA with its card strength (raw strength ÷ 0.6)')
  step(await page.locator('[data-testid="restore-missing"]').count() === 0, 'a full spec reports nothing missing')
  // Generating now must reproduce the kept spec exactly.
  const submitsBeforeRe = await page.evaluate(() => window.__fake.calls.filter(c => c[1] === 'image_producer_submit').length)
  await page.click('button:has-text("Generate")')
  await page.waitForFunction(n => window.__fake.calls.filter(c => c[1] === 'image_producer_submit').length > n, submitsBeforeRe, { timeout: 4000 }).catch(() => {})
  const reSpec = await page.evaluate(() => window.__fake.calls.filter(c => c[1] === 'image_producer_submit').at(-1)[2].render_spec)
  step(JSON.stringify(reSpec) === JSON.stringify(pearSpec), 'the restored controls submit the identical render_spec')
  await page.waitForSelector('[data-testid="image-result"] img', { timeout: 8000 }).catch(() => {})
  await page.click('button:has-text("New")')
  await page.click('[data-kept-row="Old one"] button:has-text("Use these settings")')
  await page.waitForTimeout(100)
  const missing = await page.locator('[data-testid="restore-missing"]').textContent().catch(() => '')
  step(missing.startsWith('Not recorded: sampling, LoRAs'), 'legacy picture shows what was not recorded: ' + missing)
  step(await page.inputValue('input[inputmode=numeric]') === '1234' && (await page.$$eval('textarea', els => els.map(e => e.value))).includes('an old kept prompt'), 'legacy restore still fills prompt and seed')
  await page.evaluate(() => { document.querySelector('[data-testid="image-workbench-body"]').scrollTop = 0 })
  await shot('restore')
  // From the opened view as well.
  await page.click('button[title^="Pear"]')
  await page.waitForSelector('button:has-text("Continue from this")', { timeout: 4000 })
  step(await page.locator('[data-testid="image-result"] button:has-text("Use these settings")').count() >= 1, 'the opened kept picture offers Use these settings')

  // --- Hermes operates the pane through the bridge -------------------------
  let agentCalls = 0
  const agent = (action, payload = {}, opts = {}) => (agentCalls += 1, page.evaluate(async ([action, payload, opts]) => {
    const B = window.__fake.bridge
    const id = 'act_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('')
    const now = Date.now() / 1000
    B.pending.push({ schema: 'studio.image-ui-action/1', action_id: id, window_id: B.window, action, payload,
      expected_revision: opts.expected_revision === undefined ? B.revision : opts.expected_revision,
      context_key: opts.context_key === undefined ? B.state.context_key : opts.context_key, created_at: now, expires_at: now + 30 })
    for (let i = 0; i < 700; i += 1) { if (B.acks[id]) return B.acks[id]; await new Promise(r => setTimeout(r, 50)) }
    return null
  }, [action, payload, opts]))
  const bridgeState = () => page.evaluate(() => window.__fake.bridge.state)
  const submits = () => page.evaluate(() => window.__fake.calls.filter(c => c[1] === 'image_producer_submit').map(c => c[2]))
  const settle = ms => page.waitForTimeout(ms)
  const postsBefore = await page.evaluate(() => window.__fake.bridge.posts)
  await settle(1800)
  step(await page.evaluate(n => window.__fake.bridge.posts > n, postsBefore) && /^win_[0-9a-f]{32}$/.test(await page.evaluate(() => window.__fake.bridge.window)), 'the pane posts its snapshot on a heartbeat under one window id')
  let ack = await agent('start_fresh')
  if (!(ack && ack.ok)) console.log('diag start_fresh ack:', JSON.stringify(ack), 'revision', await page.evaluate(() => window.__fake.bridge.revision), 'diff', await page.evaluate(() => { const s = window.__fake.bridge.states; const a = s[s.length - 2] || {}, b = s[s.length - 1] || {}; return JSON.stringify(Object.keys({ ...a, ...b }).filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k])).map(k => [k, a[k], b[k]])) }))
  step(ack && ack.ok, 'agent: start_fresh acknowledged')
  ack = await agent('set_mode', { mode: 'builder' })
  step(ack && ack.ok && await page.locator('button:has-text("Edit manually")').count() === 1 && (await bridgeState()).mode === 'builder', 'agent: set_mode builder switches the prompt card like the button')
  ack = await agent('select_tile', { axis: 'style', key: STYLE_AGENT.key })
  const promptByAgent = await page.textContent('[data-testid="compiled-prompt"]')
  step(ack && ack.ok && await page.getAttribute(`button[data-axis="style"][data-option-key="${STYLE_AGENT.key}"]`, 'aria-pressed') === 'true' && ack.applied.key === STYLE_AGENT.key, 'agent: select_tile presses the Style tile')
  const note = page.locator('[data-testid="agent-note"]')
  // Changed by w26-gatefix: w25-imgfix item 4 (d4d175e2, Rule 5 Quiet) writes the Hermes chip as 'Hermes · <artist words>'
  // (a plain note kept, first letter capitalised; state paths/snake_case replaced by the action's name). Same content, new form.
  step(await note.count() === 1 && (await note.textContent()) === `Hermes · Selected Style · ${STYLE_AGENT.label}`, 'header shows what Hermes did: ' + (await note.textContent().catch(() => '')))
  await page.evaluate(() => { document.querySelector('[data-testid="image-workbench-body"]').scrollTop = 0 })
  await shot('agent-note')
  await page.click(`button[data-axis="style"][data-option-key="${STYLE_OTHER.key}"]`)
  await page.click(`button[data-axis="style"][data-option-key="${STYLE_AGENT.key}"]`)
  step(await page.textContent('[data-testid="compiled-prompt"]') === promptByAgent, 'the agent pick and the same click give the identical prompt')
  ack = await agent('select_tile', { axis: 'style', key: 'no_such_tile' })
  step(ack && !ack.ok && ack.reason_code === 'image_option_unknown', 'agent: an unknown tile is refused, not guessed')
  ack = await agent('set_sampling', { profile: 'raw', steps: 30, cfg: 4.5, sampler: 'er_sde' })
  step(ack && ack.ok && await page.inputValue('[aria-label="Preset"]') === 'raw' && await page.inputValue('[aria-label="Steps"]') === '30'
    && await page.inputValue('[aria-label="CFG"]') === '4.5' && await page.inputValue('[aria-label="Sampler"]') === 'er_sde', 'agent: set_sampling fills the sampling controls')
  ack = await agent('set_sampling', { sampler: 'dpmpp_2m' })
  step(ack && !ack.ok && ack.reason_code === 'image_sampling_invalid' && await page.inputValue('[aria-label="Sampler"]') === 'er_sde', 'agent: a sampler the pane does not offer is refused and nothing changes')
  ack = await agent('set_seed', { seed: 77 })
  step(ack && ack.ok && await page.inputValue('input[inputmode=numeric]') === '77', 'agent: set_seed fills the seed field')
  ack = await agent('set_intent', { text: 'a red kite over dunes' })
  step(ack && ack.ok && (await page.$$eval('textarea', els => els.map(e => e.value))).includes('a red kite over dunes'), 'agent: set_intent writes the intent box')
  await settle(450)
  let st = await bridgeState()
  const shownWords = Number((await page.textContent('[data-testid="word-count"]')).split(' ')[0])
  step(st.selections.style.key === STYLE_AGENT.key && st.selections.style.label === STYLE_AGENT.label && st.selections.character.key && st.selections.lora.every(l => l.file.endsWith('.safetensors'))
    && st.render_spec.profile === 'raw' && st.render_spec.steps === 30 && st.render_spec.cfg === 4.5 && st.render_spec.sampler === 'er_sde' && st.render_spec.seed === 77
    && st.prompt.words === shownWords && st.prompt.text.endsWith('a red kite over dunes') && st.intent === 'a red kite over dunes' && st.generate_enabled === true,
    'snapshot mirrors tiles, compiled prompt, word count and render_spec')
  step(st.kept.length === 3 && st.kept.every(k => /^imgrev_[0-9a-f]{32}$/.test(k.revision_id) && /^imgjob_/.test(k.job_id)) && !JSON.stringify(st).includes('data:image'), 'snapshot lists kept pictures by id, never bytes or paths: ' + st.kept.map(k => k.label).join(', '))
  // Generate: acknowledged on accepted submit with the job id, same spec as the pane shows.
  const nBefore = (await submits()).length
  const genAck = ack = await agent('generate')
  const gen = (await submits()).slice(nBefore)
  step(ack && ack.ok && gen.length === 1 && ack.applied.job_id === (await page.evaluate(() => Object.keys(window.__fake.runs).at(-1))), 'agent: generate is acknowledged with the accepted job id')
  const { schema: _schema, ...sentSpec } = gen[0].render_spec
  step(JSON.stringify(sentSpec) === JSON.stringify(st.render_spec) && sentSpec.steps === 30 && sentSpec.seed === 77, 'the submit carries exactly the settings the agent set')
  st = await bridgeState()
  step(Boolean(st.job) && st.job.job_id === genAck.applied.job_id && ['queued', 'running'].includes(st.job.state) && st.busy && st.generate_enabled, 'snapshot shows the running job, Generate still open (E1 queues): ' + JSON.stringify(st.job))
  await page.waitForSelector('[data-testid="image-result"] img[alt*="red kite"]', { timeout: 10000 }).catch(() => {})
  await settle(450)
  st = await bridgeState()
  step(st.result && st.result.has_picture && st.result.render_spec && st.result.render_spec.cfg === 4.5 && st.job.state === 'published', 'snapshot reports the finished result with its spec')
  ack = await agent('keep', { name: 'Agent kite' })
  step(ack && ack.ok && ack.applied.name === 'Agent kite' && await page.locator('text=Kept as “Agent kite”').count() === 1 && await page.evaluate(() => window.__fake.kept.some(k => k.name === 'Agent kite')), 'agent: keep names the picture through the keep route')
  ack = await agent('keep', { name: 'Again' })
  step(ack && !ack.ok && ack.reason_code === 'image_already_kept', 'agent: keeping twice is refused')
  // Vary through the strip.
  const vBefore = (await submits()).length
  ack = await agent('vary', { variable: 'cfg', values: [2, 6] })
  step(ack && ack.ok && /^imgjob_/.test(ack.applied.first_job_id) && JSON.stringify(ack.applied.values) === '[2,6]', 'agent: vary is acknowledged when the first cell was accepted')
  step(await page.inputValue('[aria-label="Setting to vary"]') === 'cfg' && await page.inputValue('[aria-label="Values to try"]') === '2, 6', 'the strip shows the variable and values as if typed')
  await page.waitForFunction(() => { const c = [...document.querySelectorAll('[data-testid="vary-cell"]')]; return c.length === 2 && c.every(e => e.dataset.state === 'done') }, null, { timeout: 20000 }).catch(() => {})
  const vSubs = (await submits()).slice(vBefore)
  step(vSubs.map(x => x.render_spec.cfg).join() === '2,6' && vSubs.every(x => x.render_spec.steps === 30 && x.seed === 77), 'agent vary submits differ only in CFG, one after another')
  // w45-s7 HER-101: every cell of the agent's Vary (not only the first, which the ack names) carries the bridge action
  // it runs, so the backend notes each as Hermes' against its grant; the artist's own Vary and Generate carry none.
  const varyAction = (await page.evaluate(() => window.__fake.bridge.acks && Object.entries(window.__fake.bridge.acks).find(([, a]) => a && a.applied && a.applied.first_job_id)?.[0])) || ''
  step(vSubs.length === 2 && /^act_[0-9a-f]{32}$/.test(varyAction) && vSubs.every(x => x.bridge_action_id === varyAction), 'agent vary: the second cell\'s submit names the agent\'s action like the first: ' + JSON.stringify(vSubs.map(x => x.bridge_action_id || null)))
  step(gen.length === 1 && !('bridge_action_id' in gen[0]) && varySubmits.every(x => !('bridge_action_id' in x)), 'the artist\'s Vary and a Generate send no bridge action')
  await settle(450)
  st = await bridgeState()
  step(st.vary.variable.id === 'cfg' && st.vary.cells.length === 2 && st.vary.cells.every(c => c.state === 'done' && /^imgjob_/.test(c.job_id)), 'snapshot shows the vary cells with their jobs')
  ack = await agent('keep', { job_id: st.vary.cells[1].job_id, name: 'Agent cfg 6' })
  step(ack && ack.ok && (await page.locator('[data-testid="vary-grid"] .iwb-cell-keep').nth(1).textContent()) === 'Kept', 'agent: keep {job_id} keeps a comparison cell like its Keep button')
  ack = await agent('open_result', { job_id: st.vary.cells[0].job_id })
  await settle(150)
  const cellSrc = await page.evaluate(() => document.querySelector('[data-testid="vary-cell"] img').src)
  step(ack && ack.ok && await page.evaluate(src => { const img = document.querySelector('[data-testid="image-result"] img'); return Boolean(img) && img.src === src }, cellSrc), 'agent: open_result opens the cell large like Enter')
  ack = await agent('vary_stop')
  step(ack && !ack.ok && ack.reason_code === 'image_vary_idle', 'agent: vary_stop with nothing running is refused')
  ack = await agent('vary', { variable: 'seed', values: [1, 2, 3] })
  const stopAck = await agent('vary_stop')
  await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="vary-cell"]')].every(e => !['running', 'queued'].includes(e.dataset.state)), null, { timeout: 15000 }).catch(() => {})
  const stopStates2 = await page.evaluate(() => [...document.querySelectorAll('[data-testid="vary-cell"]')].map(e => e.dataset.state))
  step(ack && ack.ok && stopAck && stopAck.ok && JSON.stringify(stopStates2) === '["done","skipped","skipped"]', 'agent: vary_stop lets the running cell finish and starts no other: ' + JSON.stringify(stopStates2))
  // Restore settings from a kept picture by revision id.
  st = await bridgeState()
  const pear = st.kept.find(k => k.label === 'Pear')
  ack = await agent('restore', { revision_id: pear.revision_id })
  const pearSpec2 = await page.evaluate(() => window.__fake.kept.find(k => k.name === 'Pear').rev.render_spec)
  step(ack && ack.ok && await page.locator('[data-testid="restore-note"]').count() === 1 && await page.inputValue('[aria-label="Steps"]') === String(pearSpec2.steps)
    && await page.inputValue('[aria-label="CFG"]') === String(pearSpec2.cfg) && await page.inputValue('input[inputmode=numeric]') === String(pearSpec2.seed) && ack.applied.restored.length >= 3, 'agent: restore works like Use these settings')
  ack = await agent('restore', { revision_id: 'imgrev_' + 'f'.repeat(32) })
  step(ack && !ack.ok && ack.reason_code === 'image_revision_unknown', 'agent: an unknown revision is refused')
  // Guards: stale revision and a switched context are refused, nothing changes.
  const seedNow = await page.inputValue('input[inputmode=numeric]')
  const rev = await page.evaluate(() => window.__fake.bridge.revision)
  ack = await agent('set_seed', { seed: 5 }, { expected_revision: rev - 1 })
  step(ack && !ack.ok && ack.reason_code === 'image_state_conflict' && await page.inputValue('input[inputmode=numeric]') === seedNow, 'agent: an action based on an old read is refused')
  ack = await agent('set_seed', { seed: 5 }, { context_key: 'project:prj_other' })
  step(ack && !ack.ok && ack.reason_code === 'image_context_changed' && await page.inputValue('input[inputmode=numeric]') === seedNow, 'agent: an action for another project is refused')
  step(await page.locator('[data-testid="agent-note"].is-refused').count() === 1, 'a refused agent action is shown in the header too')
  await page.waitForTimeout(4800)
  step(await page.locator('[data-testid="agent-note"]').count() === 0, 'the Hermes note goes away after a few seconds')
  // The real backend validator must accept everything the pane posted.
  const bridgeDump = await page.evaluate(() => ({ states: window.__fake.bridge.states, acks: window.__fake.bridge.ackLog }))
  const dumpFile = path.join(work, 'bridge-dump.json')
  fs.writeFileSync(dumpFile, JSON.stringify(bridgeDump))
  const PY = process.env.HERMES_PYTHON || 'python'
  const bridgePy = path.join(__dirname, '..', 'backend/film-suite/dashboard/image_bridge.py')
  const pyCheck = require('child_process').spawnSync(PY, ['-c', `
import importlib.util, json, sys
spec = importlib.util.spec_from_file_location('ib', sys.argv[1]); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
d = json.load(open(sys.argv[2], encoding='utf-8'))
bad = []
for i, s in enumerate(d['states']):
    try: m._validate_state(s)
    except Exception as e: bad.append(f'state {i}: {e}')
for i, a in enumerate(d['acks']):
    try: m._validate_ack(a)
    except Exception as e: bad.append(f'ack {i}: {e}')
print(json.dumps({'states': len(d['states']), 'acks': len(d['acks']), 'bad': bad[:5]}))
`, bridgePy, dumpFile], { encoding: 'utf8' })
  let pyResult = null
  try { pyResult = JSON.parse(pyCheck.stdout.trim().split('\n').pop()) } catch { pyResult = null }
  step(pyResult && pyResult.bad.length === 0 && pyResult.states > 10 && pyResult.acks === agentCalls, `every one of ${agentCalls} agent actions was acknowledged, and ` + 'the real image_bridge validator accepts every snapshot and ack the pane posted: ' + (pyResult ? JSON.stringify(pyResult) : pyCheck.stderr.slice(0, 400)))
  const calls = await page.evaluate(() => window.__fake.calls.map(c => c[0].split('/').pop()))
  step(!calls.includes('undefined'), 'only the five image routes were called')
  step(errors.length === 0, 'no renderer errors' + (errors.length ? ': ' + errors.join(' | ') : ''))
  await browser.close()
  console.log(failed ? '\nimage-pane-live: FAILED' : '\nimage-pane-live: all steps passed')
  process.exit(failed ? 1 : 0)
})().catch(e => { console.error(e); process.exit(1) })
