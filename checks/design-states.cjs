'use strict'
// Design-states gate (lane inv-look, Etappe 9 rules): renders every page of the REAL plugin.js in Chromium
// (checks/lib/mount.cjs harness, fake I/O, no network) and fails for
//   1. a selected / pressed / current / checked state whose background, border or box-shadow resolves to the
//      theme accent or primary (the design notes); focus rings are excluded (the focused element is blurred before measuring);
//   2. more than ONE primary action per surface (a button filled with the accent that is not a state);
//   3. pill radii on controls (corner radius >= half the smaller side; principles §6 "no pills");
//   4. glow (a box-shadow with blur > 0 in a saturated colour);
//   5. gradients on controls (a smooth gradient; hard-stop fills such as a range's progress are not gradients);
//   6. accent-neighbour (lane w12-look2): an UNSELECTED sibling of a selected element (the other options of its
//      group, e.g. "Fit selection" beside the pressed Snap, the "All" chip beside Pictures) painted with accent
//      share >= 0.04; the selected element itself fails accent-state from share >= 0.04 (was 0.06);
//   7. selection-invisible (lane w12-look2): a selected element and its unselected sibling of the same kind differ
//      by less than dE 6 (CIE76, from screenshot pixels) in the fill, the 2 px bottom band (underline) AND the
//      1 px bands above/below (ring); a selection told apart by text tone only is invisible. Pairs hidden under an
//      overlay (the element is not the topmost at its centre) are not measured.
//   8. rounded highlight blobs (lane p0-fix): tab-fill / tab-rounded-line / row-blob on tabs and list rows at rest,
//      hover, pressed and focus (see blobPass).
// How "resolves to the accent" is measured: the gate renders with a SENTINEL accent. Every accent/primary token
// Hermes hands a plugin (--ui-accent, --dt-primary-solid, --dt-primary, --dt-ring, --primary, and the
// primary-derived --ui-control-active-background, which Hermes mixes from the primary) is set to pure magenta
// #ff00ff. The Hermes fill/stroke tiers (--ui-bg-primary..quinary, --ui-bg-card, --ui-stroke-*, --ui-control-*-
// background, --ui-row-*) are derived exactly as the Nous skin derives them: the (sentinel) accent at the alpha
// measured on the bench (inv-look/inventory/look/hermes-tokens.md, e.g. --ui-bg-tertiary 12.6 %, --ui-stroke-
// secondary 21.9 %), so any element painting such a tier shows an accent share. Every other token (--ui-base, text,
// --ui-bg-chrome/sidebar/editor/elevated, --background) is a neutral grey or a status hue that is never r == b. A computed colour with
// r ≈ b and r - g > 0 is therefore a mix of the accent, and (r - g) / 255 * alpha is its accent share. Share
// >= 0.5 = filled with the accent, >= 0.06 = an accent tint; both fail on a state.
// Pages: Start, Image Create, Image Edit, Video, Cut, Deliver, Audio, Script, Media library, at 1600 x 1000 and
// 496 x 790, dark and light. Each failure line names page, size, theme, rule, the element and the measured value.
// Documented exceptions (Etappe 9 section 9, maintainer decision; nothing else is exempt):
//   - the Box outline on pictures (.fw-box and its number tag inside the picture overlay) keeps the accent: it is a
//     drawing on the picture, not a control state (guard probe "Box outline on a picture" stays clean, while the
//     same accent on any other selected element is still caught);
//   - the screenplay page body is 16 px (Courier, industry layout), not 12/11/14: this gate measures no font size, the
//     exception is recorded here so a later font-size rule exempts .fss2-page text and nothing else.
//   node checks/design-states.cjs <plugin.js> [--list]   (--list: print every finding, not only the first 12/page)
const path = require('path')
const { mount, ROOT } = require('./lib/mount.cjs')
const { FRAME_FAKE, frameData, scriptViews, seedScript } = require('./lib/frame-fake.cjs')
const fs = require('fs')

const FILE = process.argv[2]
const LIST = process.argv.includes('--list')
const SAMPLE_CUT = JSON.parse(fs.readFileSync(path.join(ROOT, 'checks', 'fixtures', 'timeline', 'sample-cut.json'), 'utf8'))
const SENT = '#ff00ff'
// Nous skin tier alphas (bench, hermes-tokens.md): each tier = the accent at this alpha.
const TIERS = { 'ui-bg-primary': 24.4, 'ui-bg-secondary': 17.2, 'ui-bg-tertiary': 12.6, 'ui-bg-quaternary': 8.8, 'ui-bg-quinary': 5.9, 'ui-bg-card': 7.8, 'ui-row-hover-background': 6.9, 'ui-row-active-background': 12.6, 'ui-control-hover-background': 9.8, 'ui-control-active-background': 12.6, 'ui-stroke-primary': 31.6, 'ui-stroke-secondary': 21.9, 'ui-stroke-tertiary': 14.5, 'ui-stroke-quaternary': 8.8 }
const TIER_TOKENS = Object.entries(TIERS).map(([k, a]) => `--${k}:color-mix(in srgb,${SENT} ${a}%,transparent)`).join(';')
const ACCENT_TOKENS = `${TIER_TOKENS};--ui-accent:${SENT};--dt-primary-solid:${SENT};--dt-primary:${SENT};--dt-ring:${SENT};--primary:${SENT};--ring:${SENT};--ui-blue:${SENT};--dt-primary-solid-foreground:#fcfcfc`
const DARK = `:root{--ui-base:#e9e9e9;--ui-text-primary:#e9e9e9f0;--ui-text-secondary:#e9e9e9bd;--ui-text-tertiary:#e9e9e98a;--ui-text-quaternary:#e9e9e95c;--ui-bg-chrome:#161616;--ui-bg-editor:#141414;--ui-bg-elevated:#1c1c1c;--background:#161616;--dt-background:#161616;--dt-foreground:#e9e9e9f0;--ui-bg-sidebar:#0a0a0a;--ui-green:#55a583;--ui-yellow:#c08532;--ui-red:#e75e78;--ui-cyan:#6f9ba6;--ui-purple:#9e94d5;--ui-orange:#db704b;${ACCENT_TOKENS}}html,body,#root{background:#121212;color:#e9e9e9}`
const LIGHT = `:root{--theme-fg:#202020;--ui-base:#202020;--ui-text-primary:#202020f0;--ui-text-secondary:#202020bd;--ui-text-tertiary:#2020208a;--ui-text-quaternary:#2020205c;--ui-bg-chrome:#f6f6f6;--ui-bg-editor:#fafafa;--ui-bg-elevated:#fdfdfd;--background:#fefefe;--dt-background:#fefefe;--dt-foreground:#202020f0;--ui-bg-sidebar:#f8f8f8;--ui-green:#1f8a65;--ui-yellow:#c08532;--ui-red:#cf2d56;--ui-cyan:#4c7f8c;--ui-purple:#9e94d5;--ui-orange:#db704b;${ACCENT_TOKENS}}html,body,#root{background:#fefefe!important;color:#202020}`
const SIZES = [[1600, 1000], [496, 790]]
const PROJECT = { project_id: 'prj_' + '5'.repeat(32), name: 'Harbour Demo', revision: 1, shoot: { revision: 1, state: {} } }

// In-page scan of the whole document. Returns { primaries, findings }.
function SCAN() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1
  const cx = cv.getContext('2d', { willReadFrequently: true })
  const cache = new Map()
  const rgba = c => {
    if (!c || c === 'none' || c === 'transparent') return null
    if (cache.has(c)) return cache.get(c)
    cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = c
    let v = null
    const m = /^rgba?\(([^)]+)\)$/.exec(cx.fillStyle)
    if (m) { const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); v = [p[0], p[1], p[2], p.length > 3 ? p[3] : 1] }
    else if (/^#/.test(cx.fillStyle)) { cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; v = [d[0], d[1], d[2], d[3] / 255] }
    else { cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; v = [d[0], d[1], d[2], d[3] / 255] }
    cache.set(c, v); return v
  }
  // Accent share of a colour (sentinel = magenta: a mix keeps r == b, the share is (r - g) / 255 * alpha).
  const share = c => { const v = rgba(c); if (!v || v[3] === 0) return 0; if (Math.abs(v[0] - v[2]) > 8) return 0; const s = (Math.min(v[0], v[2]) - v[1]) / 255; return s > 0 ? Math.round(s * v[3] * 100) / 100 : 0 }
  const sat = c => { const v = rgba(c); if (!v) return 0; const [r, g, b] = v.slice(0, 3).map(x => x / 255); const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; return mx === mn ? 0 : (mx - mn) / (1 - Math.abs(2 * l - 1)) }
  // Split a computed list (box-shadow, gradient args) at depth-0 commas.
  const split = s => { const out = []; let d = 0, cur = ''; for (const ch of s) { if (ch === '(') d++; if (ch === ')') d--; if (ch === ',' && d === 0) { out.push(cur.trim()); cur = '' } else cur += ch } if (cur.trim()) out.push(cur.trim()); return out }
  const colorIn = part => { const m = /^((?:rgba?|color|oklch|oklab|lab|lch|hsla?)\([^)]*\)|#[0-9a-f]+|[a-z]+)/i.exec(part); return m ? m[1] : null }
  const shadows = s => !s || s === 'none' ? [] : split(s).map(p => { const col = colorIn(p) || ''; const nums = p.replace(col, '').replace('inset', '').trim().split(/\s+/).map(parseFloat).filter(n => !Number.isNaN(n)); return { col, inset: /inset/.test(p), x: nums[0] || 0, y: nums[1] || 0, blur: nums[2] || 0, spread: nums[3] || 0 } })
  const shown = e => { if (!e.getClientRects().length || e.closest('[hidden],[aria-hidden="true"]')) return false; const cs = getComputedStyle(e); if (cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight }
  const name = e => { const t = (e.getAttribute('aria-label') || e.getAttribute('title') || e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 28); const cl = String(e.className && e.className.baseVal !== undefined ? e.className.baseVal : e.className || '').trim().split(/\s+/).slice(0, 3).join('.'); return `${e.tagName.toLowerCase()}${e.dataset.testid ? '[' + e.dataset.testid + ']' : ''}${cl ? '.' + cl : ''} "${t}"` }
  const STATE_CLASS = /^(?:is-|has-)?(?:on|active|sel|selected|current|picked|checked|pressed|chosen)$/
  const stateOf = e => {
    const why = []
    for (const a of ['aria-pressed', 'aria-selected', 'aria-checked']) if (e.getAttribute(a) === 'true' || e.getAttribute(a) === 'mixed') why.push(a)
    const cur = e.getAttribute('aria-current'); if (cur && cur !== 'false') why.push('aria-current')
    if (/^(?:active|on|checked)$/.test(e.dataset.state || '')) why.push('data-state=' + e.dataset.state)
    if (e.dataset.active === 'true' || e.dataset.selected === 'true' || e.dataset.on === 'true') why.push('data-active')
    if ((e.tagName === 'INPUT' && (e.type === 'checkbox' || e.type === 'radio') && e.checked)) why.push(':checked')
    const cls = typeof e.className === 'string' ? e.className.split(/\s+/) : []
    for (const c of cls) if (STATE_CLASS.test(c)) why.push('.' + c)
    return why
  }
  const CONTROL = 'button,select,textarea,input:not([type=hidden]),a[href],[role=button],[role=tab],[role=switch],[role=option],[role=radio],[role=checkbox],[role=menuitem],[role=menuitemradio],[role=slider],[class*=chip],[class*=pill],[class*=badge]'
  const COLOR_DATA = /wheel|hue|swatch|picker|temp|tint|ramp|spectrum|grad-|-grad|gamut|lut/i
  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur()
  const findings = [], pairs = []
  const all = [...document.querySelectorAll('body *')].filter(e => !['STYLE', 'SCRIPT', 'svg', 'path', 'OPTION', 'OPTGROUP'].includes(e.tagName) && !(e instanceof SVGElement) && shown(e))
  // 1. States painted with the accent.
  const EXEMPT = e => Boolean(e.closest('.fw-box')) // the Box outline on pictures (documented exception above)
  const stateEls = all.filter(e => stateOf(e).length && !EXEMPT(e))
  for (const e of stateEls) {
    const why = stateOf(e).join(' ')
    const TH = 0.04
    const probe = (cs, where) => {
      const hits = []
      const bg = share(cs.backgroundColor); if (bg >= TH) hits.push(`background ${cs.backgroundColor} (accent ${bg})`)
      for (const side of ['Top', 'Right', 'Bottom', 'Left']) { const w = parseFloat(cs['border' + side + 'Width']); if (w > 0 && cs['border' + side + 'Style'] !== 'none') { const s = share(cs['border' + side + 'Color']); if (s >= TH) { hits.push(`border-${side.toLowerCase()} ${w}px ${cs['border' + side + 'Color']} (accent ${s})`); break } } }
      for (const sh of shadows(cs.boxShadow)) { const s = share(sh.col); if (s >= TH && (sh.blur > 0 || sh.spread !== 0 || sh.x || sh.y)) hits.push(`box-shadow ${sh.inset ? 'inset ' : ''}${sh.x} ${sh.y} ${sh.blur} ${sh.spread} ${sh.col} (accent ${s})`) }
      if (/gradient\(/.test(cs.backgroundImage)) for (const part of split(cs.backgroundImage.replace(/^[a-z-]+gradient\(/, '').replace(/\)$/, ''))) { const s = share(colorIn(part)); if (s >= TH) { hits.push(`background-image stop ${colorIn(part)} (accent ${s})`); break } }
      return hits.map(h => (where ? where + ' ' : '') + h)
    }
    const cs = getComputedStyle(e)
    const hits = [...probe(cs, ''), ...probe(getComputedStyle(e, '::before'), '::before'), ...probe(getComputedStyle(e, '::after'), '::after')]
    // A direct child that paints the state (a tile frame, a segment's inner label) counts for the state too.
    for (const k of [...e.children].filter(shown).slice(0, 6)) if (!stateOf(k).length && !k.matches(CONTROL)) hits.push(...probe(getComputedStyle(k), '> ' + k.tagName.toLowerCase() + (k.className && typeof k.className === 'string' ? '.' + k.className.split(/\s+/)[0] : '')))
    if (hits.length) findings.push({ rule: 'accent-state', el: name(e), why, value: hits.slice(0, 3).join('; ') })
    // 6./7. The unselected siblings of the same kind (same tag, role and first class) in the same group.
    const kind = k => `${k.tagName}|${k.getAttribute('role') || ''}|${typeof k.className === 'string' ? k.className.split(/\s+/)[0] : ''}`
    const sibs = e.parentElement ? [...e.parentElement.children].filter(k => k !== e && kind(k) === kind(e) && shown(k) && !stateOf(k).length && !EXEMPT(k) && share(getComputedStyle(k).backgroundColor) < 0.5) : []
    for (const k of sibs.slice(0, 8)) {
      const kh = [...probe(getComputedStyle(k), ''), ...probe(getComputedStyle(k, '::before'), '::before'), ...probe(getComputedStyle(k, '::after'), '::after')]
      for (const c of [...k.children].filter(shown).slice(0, 6)) if (!c.matches(CONTROL)) kh.push(...probe(getComputedStyle(c), '> ' + c.tagName.toLowerCase()))
      if (kh.length) findings.push({ rule: 'accent-neighbour', el: name(k), why: 'sibling of ' + name(e), value: kh.slice(0, 2).join('; ') })
    }
    // Only a pair the user can see: both centres hit the element itself (not an overlay such as the Media library
    // over the Image page), so the pixels measured are its own.
    const top = x => { const r = x.getBoundingClientRect(), h = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return Boolean(h && (h === x || x.contains(h))) }
    const k = sibs.find(top)
    if (k && top(e)) { const r = e.getBoundingClientRect(), q = k.getBoundingClientRect(); if (r.width >= 8 && r.height >= 8 && q.width >= 8 && q.height >= 8) pairs.push({ el: name(e), sib: name(k), why, a: [r.x, r.y, r.width, r.height], b: [q.x, q.y, q.width, q.height] }) }
  }
  // 2. Primary actions: buttons filled with the accent that are not a state.
  const primaries = all.filter(e => e.matches('button,[role=button],a[href]') && !stateOf(e).length && share(getComputedStyle(e).backgroundColor) >= 0.5).map(name)
  // 3. Pills.
  for (const e of all.filter(e => e.matches(CONTROL) && !e.matches('input[type=radio],input[type=range],input[type=checkbox],[role=slider]'))) {
    const r = e.getBoundingClientRect(), cs = getComputedStyle(e), side = Math.min(r.width, r.height)
    const rad = Math.max(...['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomLeftRadius', 'borderBottomRightRadius'].map(k => { const v = cs[k]; return /%/.test(v) ? parseFloat(v) / 100 * side : parseFloat(v) || 0 }))
    if (side >= 10 && rad > 4 && rad >= side / 2 - 0.5) findings.push({ rule: 'pill', el: name(e), why: 'control', value: `radius ${Math.round(rad * 10) / 10}px on ${Math.round(r.width)}x${Math.round(r.height)}` })
  }
  // 4. Glow: a blurred shadow in a saturated colour.
  for (const e of all) {
    const cs = getComputedStyle(e)
    for (const sh of shadows(cs.boxShadow)) { const v = rgba(sh.col); if (sh.blur > 0 && v && v[3] >= 0.1 && sat(sh.col) >= 0.35) { findings.push({ rule: 'glow', el: name(e), why: 'box-shadow', value: `blur ${sh.blur}px ${sh.col}${share(sh.col) ? ' (accent ' + share(sh.col) + ')' : ''}` }); break } }
    const f = /drop-shadow\(([^)]*\)[^)]*)\)/.exec(cs.filter || ''); if (f) { const col = colorIn(f[1]); if (col && sat(col) >= 0.35) findings.push({ rule: 'glow', el: name(e), why: 'filter', value: cs.filter.slice(0, 80) }) }
  }
  // 5. Smooth gradients on controls (colour data such as a hue ramp is exempt by class).
  for (const e of all.filter(e => e.matches(CONTROL))) {
    const bi = getComputedStyle(e).backgroundImage
    if (!/gradient\(/.test(bi) || COLOR_DATA.test(String(e.className))) continue
    let smooth = false
    for (const g of split(bi)) {
      const stops = split(g.replace(/^[a-z-]+gradient\(/, '').replace(/\)$/, '')).filter(p => colorIn(p) && !/^(?:to |at |\d+deg|circle|ellipse|closest|farthest)/.test(p)).map(p => { const c = colorIn(p); const pos = p.slice(c.length).trim().split(/\s+/).filter(Boolean); return { c: String(rgba(c)), pos } })
      for (let i = 1; i < stops.length; i++) { const a = stops[i - 1], b = stops[i]; if (a.c === b.c) continue; const pa = a.pos[a.pos.length - 1], pb = b.pos[0]; if (!(pa && pb && pa === pb)) smooth = true }
    }
    if (smooth) findings.push({ rule: 'gradient', el: name(e), why: 'control', value: bi.slice(0, 120) })
  }
  return { primaries, findings, pairs }
}

const quiet = page => page.waitForFunction(() => {
  const n = window.__requests ? window.__requests.length : 0, now = performance.now()
  if (window.__dsN !== n) { window.__dsN = n; window.__dsAt = now; return false }
  return now - window.__dsAt > 350
}, null, { timeout: 8000, polling: 50 }).catch(() => {}).then(() => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))))

// Fake answers the pages read on top of mount's fakeRest (FRAME_FAKE adds script/bridge/gpu).
function DS_FAKE() {
  const base = window.fakeRest
  window.fakeRest = async (url, opts = {}) => {
    const body = opts.body || {}, D = window.__ds || {}
    if (url === '/projects/recent') return { projects: [['5', 'Harbour Demo'], ['6', 'Night bus'], ['7', 'Project A']].map(([c, name]) => ({ project_id: 'prj_' + c.repeat(32), name, available: true, item_count: 6 })) }
    if (url === '/projects/open-recent') return { project: D.project, shoot: { revision: 1, state: {} } }
    if (D.timeline && url === '/projects/timeline/read') return { exists: true, revision: 1, updated_at: '2026-10-20T12:00:00Z', label: '', by: 'artist', state: D.timeline, sources: D.sources || [] }
    if (D.timeline && url === '/projects/timeline/revisions') return { revisions: [] }
    if (url === '/projects/timeline/export/queue') return { schema: 'studio.timeline-export-queue/1', action: body.action || 'list', jobs: [], running: null, waiting: 0 }
    if (url === '/projects/timeline/export/check') return { schema: 'studio.timeline-export-check/1', ok: true, blocking: 0, warnings: 0, rate: { num: 24, den: 1 }, items: [] }
    return base(url, opts)
  }
}

// 7. Selection visible, from pixels: screenshot -> in-page canvas, CIE76 dE of the selected element vs its sibling in
// the fill (mode colour of the inside), the 2 px bottom band (underline) and the 1 px bands just outside (ring).
async function visible(page, pairs) {
  if (!pairs.length) return []
  const png = (await page.screenshot({ type: 'png' })).toString('base64')
  return page.evaluate(async ([png, pairs]) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + png; await img.decode()
    const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height
    const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(img, 0, 0)
    const sx = img.width / innerWidth
    const mode = (x0, y0, x1, y1) => {
      x0 = Math.max(0, Math.round(x0 * sx)); y0 = Math.max(0, Math.round(y0 * sx)); x1 = Math.min(img.width, Math.round(x1 * sx)); y1 = Math.min(img.height, Math.round(y1 * sx))
      if (x1 <= x0 || y1 <= y0) return null
      const d = cx.getImageData(x0, y0, x1 - x0, y1 - y0).data, c = new Map(); let best = null, bn = 0
      for (let i = 0; i < d.length; i += 4) { const k = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2]; const n = (c.get(k) || 0) + 1; c.set(k, n); if (n > bn) { bn = n; best = k } }
      return [best >> 16 & 255, best >> 8 & 255, best & 255]
    }
    const lab = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; const R = f(r), G = f(g), B = f(b); const X = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047, Y = R * 0.2126 + G * 0.7152 + B * 0.0722, Z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883; const t = v => v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116; return [116 * t(Y) - 16, 500 * (t(X) - t(Y)), 200 * (t(Y) - t(Z))] }
    const dE = (p, q) => { if (!p || !q) return 0; const a = lab(p), b = lab(q); return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) }
    const bands = ([x, y, w, h]) => ({ fill: mode(x + 3, y + 3, x + w - 3, y + h - 3), line: mode(x + 4, y + h - 2, x + w - 4, y + h), top: mode(x + 4, y - 1, x + w - 4, y), bot: mode(x + 4, y + h, x + w - 4, y + h + 1) })
    return pairs.map(p => { const A = bands(p.a), B = bands(p.b); const d = { fill: dE(A.fill, B.fill), line: dE(A.line, B.line), ring: Math.max(dE(A.top, B.top), dE(A.bot, B.bot)) }; return { ...p, d, max: Math.max(d.fill, d.line, d.ring) } })
  }, [png, pairs])
}

// 8. Rounded highlight blobs on tabs and list rows (lane p0-fix item 3; VISION Never 4; maintainer review: Script inspector
// tabs "Scene / History" and Audio "Events in selection" rows). Every tab ([role=tab], .fss2-tab, *-tab) and list row
// ([role=listitem|option|row|treeitem], *-row, *-ev) on the page is measured at rest, under the pointer (hover), pressed
// (mouse down) and focused. Tabs = TextTab: no fill in any state, and an underline (box-shadow / border-bottom) only on
// a box with radius 0 (on a rounded box the line bends up at both ends: the "rounded highlight" the artist sees).
// Rows: a fill with radius <= 2 px, also where a rounded scrolling list clips it (the row touches the list's rounded
// edge). Findings: tab-fill, tab-rounded-line, row-blob.
async function blobPass(page) {
  const n = await page.evaluate(() => {
    const vis = e => { const r = e.getBoundingClientRect(); if (r.width < 8 || r.height < 8 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) return false; for (let x = e; x; x = x.parentElement) { const s = getComputedStyle(x); if (s.display === 'none' || s.visibility === 'hidden' || x.hidden) return false } return true }
    const top = e => { const r = e.getBoundingClientRect(); const h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return Boolean(h) && (h === e || e.contains(h)) }
    const root = document.querySelector('[data-testid="film-suite-page"]') || document.body
    const pick = []
    const tabs = [...root.querySelectorAll('[role="tab"], [class*="-tab "], [class$="-tab"]')].filter(e => !e.closest('[data-testid="frame-bar"]') && !/fw-seg|fsb-/.test(e.className) && !e.closest('[role="radiogroup"], .fw-seg'))
    const rows = [...root.querySelectorAll('[role="listitem"], [role="option"], [role="row"], [role="treeitem"], [class*="-row "], [class$="-row"], [class*="-ev "], [class$="-ev"]')].filter(e => e.tagName !== 'TR' || true)
    // One representative per kind + class + selected state (a list of 40 equal rows is one measurement), at most 16.
    const sig = new Set()
    const take = (k, e) => { const s = k + '|' + String(e.className) + '|' + (e.getAttribute('aria-selected') || e.getAttribute('aria-current') || e.classList.contains('is-current') || e.classList.contains('is-active')); if (sig.has(s) || pick.length >= 16) return; sig.add(s); pick.push([k, e]) }
    for (const e of tabs) if (vis(e) && top(e)) take('tab', e)
    for (const e of rows) if (vis(e) && top(e)) take('row', e)
    pick.forEach(([k, e], i) => { e.dataset.dsBlob = k + ':' + i })
    return pick.length
  })
  const out = []
  for (let i = 0; i < n; i++) {
    const sel = `[data-ds-blob$=":${i}"]`
    const loc = page.locator(sel).first()
    const read = state => page.evaluate(([s, state]) => {
      const e = document.querySelector(s); if (!e) return null
      const kind = e.dataset.dsBlob.split(':')[0]
      const cs = getComputedStyle(e)
      const alpha = c => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return /color\(/.test(c) ? (Number((/\/\s*([\d.]+)/.exec(c) || [0, 1])[1])) : 0; const p = m[1].split(/[ ,/]+/).filter(Boolean); return p.length > 3 ? Number(p[3]) : 1 }
      const rad = Math.max(...['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomLeftRadius', 'borderBottomRightRadius'].map(k => parseFloat(cs[k]) || 0))
      const fill = alpha(cs.backgroundColor) > 0.02 ? cs.backgroundColor : ''
      const line = (cs.boxShadow !== 'none' ? cs.boxShadow : '') || (parseFloat(cs.borderBottomWidth) > 0 && alpha(cs.borderBottomColor) > 0.02 && cs.borderBottomStyle !== 'none' ? 'border-bottom ' + cs.borderBottomColor : '')
      // a rounded scrolling list clips a row's fill into a rounded shape where the row touches its edge
      let clip = 0
      for (let x = e.parentElement; x && x !== document.body; x = x.parentElement) { const s = getComputedStyle(x); if (/auto|scroll|hidden|clip/.test(s.overflow + s.overflowY)) { const r = parseFloat(s.borderTopLeftRadius) || 0; if (r > 2) { const a = x.getBoundingClientRect(), b = e.getBoundingClientRect(); if (b.top - a.top < r || a.bottom - b.bottom < r) clip = r } break } }
      const name = (e.getAttribute('data-testid') || String(e.className).split(' ').slice(0, 2).join('.')) + ` "${(e.textContent || '').trim().slice(0, 24)}"`
      const f = []
      if (kind === 'tab') {
        if (fill) f.push({ rule: 'tab-fill', el: name, why: state, value: `background ${fill}, radius ${rad}px` })
        if (line && rad > 0) f.push({ rule: 'tab-rounded-line', el: name, why: state, value: `${line.slice(0, 60)} on radius ${rad}px` })
      } else if (fill && Math.max(rad, clip) > 2) f.push({ rule: 'row-blob', el: name, why: state, value: `background ${fill}, radius ${rad}px${clip ? `, clipped by a ${clip}px list` : ''}` })
      return f
    }, [sel, state])
    const all = []
    all.push(...(await read('rest') || []))
    try {
      await loc.hover({ timeout: 300, trial: false }); all.push(...(await read('hover') || []))
      // pressed without a click: the button goes up off the element, so nothing is switched or opened
      await page.mouse.down(); all.push(...(await read('pressed') || [])); await page.mouse.move(1, 1); await page.mouse.up()
    } catch {}
    await page.evaluate(s => { const e = document.querySelector(s); if (e && e.focus) e.focus({ preventScroll: true }) }, sel)
    all.push(...(await read('focus') || []))
    await page.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur())
    const seen = new Set()
    for (const f of all) { const k = f.rule + f.el; if (!seen.has(k)) { seen.add(k); out.push(f) } }
  }
  await page.evaluate(() => document.querySelectorAll('[data-ds-blob]').forEach(e => delete e.dataset.dsBlob))
  return out
}

async function scanPage(m, label, out) {
  await quiet(m.page)
  const r = await m.page.evaluate(SCAN)
  const fails = [...r.findings]
  for (const v of await visible(m.page, r.pairs)) if (v.max < 6) fails.push({ rule: 'selection-invisible', el: v.el, why: v.why + ' vs ' + v.sib, value: `dE fill ${v.d.fill.toFixed(1)} line ${v.d.line.toFixed(1)} ring ${v.d.ring.toFixed(1)} (< 6)` })
  // A page that did not render (crash, wrong route) must not pass as clean.
  const size = await m.page.evaluate(() => document.querySelectorAll('[data-testid="film-suite-page"] *, [data-testid="project-start"] *').length)
  if (size < 20) fails.push({ rule: 'not-rendered', el: 'film-suite-page', why: '', value: `${size} elements` })
  // The blob pass clicks (pressed): only on pages where a click on a tab/row is a view change, never a submit.
  fails.push(...await blobPass(m.page))
  if (r.primaries.length > 1) fails.push({ rule: 'primary>1', el: r.primaries.join(' | ').slice(0, 200), why: 'surface', value: `${r.primaries.length} accent-filled actions` })
  out.push({ label, primaries: r.primaries.length, fails })
}

;(async () => {
  const out = []
  let probesOk = 0, probesBad = []
  const views = scriptViews(PROJECT.name)
  for (const [w, h] of SIZES) {
    for (const [mode, css] of [['dark', DARK], ['light', LIGHT]]) {
      const m = await mount(FILE, { viewport: { width: w, height: h }, seed: { 'filmSuite.page.jobsOpen': false } })
      try {
        const page = m.page
        await page.addStyleTag({ content: css })
        await page.evaluate(([seed, ff, ds]) => { (0, eval)(seed); (0, eval)('(' + ff + ')()'); (0, eval)('(' + ds + ')()') }, [seedScript(frameData({ views })), FRAME_FAKE.toString(), DS_FAKE.toString()])
        const tag = `${w} ${mode}`
        // Start (first view, recent projects).
        await page.waitForSelector('[data-testid="project-start"]', { timeout: 8000 }).catch(() => {})
        await scanPage(m, `Start ${tag}`, out)
        // Enter the project (the frame bar + Image).
        await page.evaluate(([p, booth]) => {
          const pid = p.project_id
          window.__ds = { project: p, timeline: booth.state, sources: booth.state.timelines[0].tracks.flatMap(t => t.items || []).filter(i => i.source).map(i => ({ ref: i.source.ref, status: 'online' })) }
          window.__fm.script[pid] = { revision: 1, view: window.__fm.views.imported }
        }, [PROJECT, SAMPLE_CUT])
        const loose = page.locator('[data-testid="project-loose"]')
        if (await loose.count()) await loose.first().click()
        await page.evaluate(p => window.__hooks.$shootContext.set({ kind: 'project', project: p, contextEpoch: 4242 }), PROJECT)
        await page.waitForSelector('[data-testid="frame-bar"]', { timeout: 8000 }).catch(() => {})
        const go = async id => {
          const on = await page.evaluate(i => { const b = document.querySelector(`[data-testid="frame-page-${i}"]`); return b ? b.getAttribute('aria-selected') === 'true' : null }, id)
          if (on === null) { out.push({ label: `${id} ${tag}`, primaries: 0, fails: [{ rule: 'unreachable', el: 'frame-page-' + id, why: '', value: 'no such tab' }] }); return false }
          if (!on) await page.click(`[data-testid="frame-page-${id}"]`)
          return true
        }
        if (await go('image')) { await scanPage(m, `Image Create ${tag}`, out)
          const ed = page.locator('[data-slot="image"] [data-ws="edit"]'); if (await ed.count()) { await ed.first().click(); await scanPage(m, `Image Edit ${tag}`, out); const cr = page.locator('[data-slot="image"] [data-ws="generate"]'); if (await cr.count()) await cr.first().click() } }
        if (await go('shoot')) await scanPage(m, `Video ${tag}`, out)
        if (await go('timeline')) { await page.waitForSelector('[data-slot="timeline"] [data-testid="tl"][data-state="ready"]', { timeout: 8000 }).catch(() => {}); await scanPage(m, `Cut ${tag}`, out) }
        if (await go('deliver')) { await page.waitForSelector('[data-testid="tl-deliver"]', { timeout: 8000 }).catch(() => {}); await scanPage(m, `Deliver ${tag}`, out) }
        if (await go('music')) await scanPage(m, `Audio ${tag}`, out)
        if (await go('script')) { await page.waitForSelector('[data-testid="script-shell"]', { timeout: 8000 }).catch(() => {}); await scanPage(m, `Script ${tag}`, out) }
        if (await go('image')) { const mt = page.locator('[data-testid="film-suite-media-tab"]'); if (await mt.count()) { await mt.first().click(); await page.waitForSelector('[data-testid="film-suite-media"]', { timeout: 6000 }).catch(() => {}); await scanPage(m, `Media library ${tag}`, out); await page.keyboard.press('Escape') } }
        if (m.errors.length) out.push({ label: `page errors ${tag}`, primaries: 0, fails: m.errors.slice(0, 3).map(e => ({ rule: 'pageerror', el: '', why: '', value: e.slice(0, 200) })) })
        // Guard mutation probes, once: each must be caught (or must stay clean).
        if (w === 1600 && mode === 'dark') {
          const probes = [
            ['accent-filled selected tab', `<button aria-selected="true" style="background:var(--ui-accent)">A</button>`, 'accent-state'],
            ['accent underline on current', `<button class="x is-on" style="box-shadow:inset 0 -2px 0 var(--ui-accent)">A</button>`, 'accent-state'],
            ['accent border on pressed', `<button aria-pressed="true" style="border:1px solid var(--dt-primary-solid)">A</button>`, 'accent-state'],
            ['accent tint on picked tile', `<div class="tile is-picked" style="background:color-mix(in srgb,var(--ui-accent) 15%,transparent);width:40px;height:40px"></div>`, 'accent-state'],
            ['Box outline on a picture', `<div class="fw-box is-sel" style="position:relative;width:60px;height:40px;border:2px solid var(--ui-accent)"><span class="fw-box-n" style="background:var(--ui-accent)">1</span></div>`, null],
            ['accent on a selected box ROW (not the picture)', `<div class="fw-box-row is-sel" style="width:60px;height:24px;background:var(--ui-accent)">1</div>`, 'accent-state'],
            ['neutral selected segment', `<button aria-pressed="true" style="background:color-mix(in srgb,var(--ui-base) 9%,var(--ui-bg-chrome));border:1px solid color-mix(in srgb,var(--ui-base) 22%,transparent)">A</button>`, null],
            ['Nous tier fill on a selected button (blind spot 1)', `<button aria-pressed="true" style="background:var(--ui-control-hover-background)">Image</button>`, 'accent-state'],
            ['Nous tier tint on the unselected neighbour (blind spot 2)', `<div><button aria-pressed="true" style="background:var(--background)">Snap</button><button style="background:var(--ui-bg-tertiary)">Fit</button></div>`, 'accent-neighbour'],
            ['Nous stroke on an unselected chip', `<div><button class="c" aria-pressed="true">Pictures</button><button class="c" style="border:1px solid var(--ui-stroke-secondary)">All 24</button></div>`, 'accent-neighbour'],
            ['pill chip', `<button style="height:24px;border-radius:999px;padding:0 10px">Chip</button>`, 'pill'],
            ['4 px control', `<button style="height:24px;border-radius:4px">OK</button>`, null],
            ['accent glow', `<div style="width:30px;height:30px;box-shadow:0 0 8px var(--ui-accent)"></div>`, 'glow'],
            ['grey drop shadow', `<div style="width:30px;height:30px;box-shadow:0 4px 16px rgb(0 0 0 / .4)"></div>`, null],
            ['gradient button', `<button style="background:linear-gradient(#444,#222)">G</button>`, 'gradient'],
            ['hard-stop range fill', `<button style="background:linear-gradient(to right,#888 0%,#888 40%,#333 40%,#333 100%)">R</button>`, null],
            ['selected tab told by text tone only', `<div role="tablist"><button role="tab" aria-selected="true" style="width:60px;height:28px;background:none;border:0;color:var(--ui-text-primary)">Clip</button><button role="tab" style="width:60px;height:28px;background:none;border:0;color:var(--ui-text-secondary)">Audio</button></div>`, 'selection-invisible'],
            ['selected tab with the 40 % TextTab underline', `<div role="tablist"><button role="tab" aria-selected="true" style="width:60px;height:28px;background:none;border:0;color:var(--ui-text-primary);box-shadow:inset 0 -2px 0 color-mix(in srgb,currentColor 40%,transparent)">Clip</button><button role="tab" style="width:60px;height:28px;background:none;border:0;color:var(--ui-text-secondary)">Audio</button></div>`, null],
            ['selected row = background on a background list', `<div><div class="row is-sel" style="width:160px;height:24px;background:var(--background)">Scene 1</div><div class="row" style="width:160px;height:24px">Scene 2</div></div>`, 'selection-invisible'],
            ['tab underline on a rounded tab (Script Scene / History, p0-fix)', `<div role="tablist"><button role="tab" aria-selected="true" style="width:60px;height:28px;border:0;border-radius:4px;background:none;box-shadow:inset 0 -2px 0 color-mix(in srgb,currentColor 40%,transparent)">Scene</button><button role="tab" style="width:60px;height:28px;border:0;background:none">History</button></div>`, 'tab-rounded-line'],
            ['rounded fill on a list row (Audio Events in selection, p0-fix)', `<div role="list"><div role="listitem" class="mpro-ev is-current" style="width:200px;height:28px;border-radius:6px;background:color-mix(in srgb,var(--ui-base) 9%,transparent)">Downbeat</div><div role="listitem" class="mpro-ev" style="width:200px;height:28px">Beat</div></div>`, 'row-blob'],
            ['neutral row fill at radius 2 (allowed)', `<div role="list"><div role="listitem" class="r is-current" style="width:200px;height:28px;border-radius:2px;background:color-mix(in srgb,var(--ui-base) 9%,transparent)">Downbeat</div></div>`, null],
            ['two primaries', `<button style="background:var(--dt-primary-solid)">Go</button><button style="background:var(--dt-primary-solid)">Go 2</button>`, 'primary>1']
          ]
          const pp = await page.context().newPage()
          for (const [pname, html, rule] of probes) {
            await pp.setContent(`<html><head><style>${css}</style></head><body>${html}</body></html>`)
            const r = await pp.evaluate(SCAN)
            const vis = (await visible(pp, r.pairs)).filter(v => v.max < 6).map(() => 'selection-invisible')
            const blobs = (await blobPass(pp)).map(f => f.rule)
            const rules = r.findings.map(f => f.rule).concat(vis, blobs, r.primaries.length > 1 ? ['primary>1'] : [])
            if (rule ? rules.includes(rule) : rules.length === 0) probesOk++
            else probesBad.push(`${pname}: got ${JSON.stringify(rules)}`)
          }
          await pp.close()
        }
      } finally { await m.close() }
    }
  }
  let failN = 0
  const byPage = {}
  for (const p of out) {
    const page = p.label.replace(/ (1600|496) (dark|light)$/, '')
    byPage[page] = byPage[page] || { n: 0, rules: {} }
    for (const f of p.fails) { byPage[page].n++; byPage[page].rules[f.rule] = (byPage[page].rules[f.rule] || 0) + 1 }
    if (p.fails.length) { failN += p.fails.length; console.error(`FAIL: ${p.label}: ${p.fails.length} finding(s), ${p.primaries} primary`) ; for (const f of (LIST ? p.fails : p.fails.slice(0, 12))) console.error(`  - ${f.rule}: ${f.el} [${f.why}] ${f.value}`); if (!LIST && p.fails.length > 12) console.error(`  … ${p.fails.length - 12} more (--list)`) }
    else console.log(`ok: ${p.label}: 0 findings, ${p.primaries} primary`)
  }
  for (const b of probesBad) console.error('FAIL: guard mutation: ' + b)
  console.log('per page: ' + Object.entries(byPage).map(([k, v]) => `${k} ${v.n} ${JSON.stringify(v.rules)}`).join(' | '))
  const states = out.length
  console.log(`design-states: PASS=${states - out.filter(p => p.fails.length).length + probesOk} FAIL=${out.filter(p => p.fails.length).length + probesBad.length} findings=${failN} states=${states} probes=${probesOk}/${probesOk + probesBad.length}`)
  if (failN || probesBad.length || states < 36) process.exitCode = 1
})().catch(e => { console.error('FAIL: harness: ' + (e.stack || e)); process.exitCode = 1 })
