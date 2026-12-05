// Hermes' change mark (lane p14-sam, HER-050): the Nous Girl mascot, Hermes' own brand mark, wherever Hermes marks
// its change (Script scene list, Script page heading, Script Hermes line, Cut Hermes line, Cut History). Reference:
// Hermes apps/desktop/src/components/brand-mark.tsx. At 18 px only the black bob survives, so both themes use the
// light artwork (black girl): on a white tile in the light theme, on a muted #b4b8be tile in the dark theme. Pictures: Hermes apps/desktop/public/nous-girl.png and
// nous-girl-dark.png, MIT License, Copyright (c) 2025 Nous Research, embedded by tools/make-hermes-mark.py with a
// 1.5 px rim so the tile keeps its edge on a page of its own colour. One size token (--fw-hmark, 14 px since maintainer decision: Hermes' own inline icon size (size-3.5); the owner probe's
// first size where the figure reads). The theme is read from the Hermes ink token (--ui-base: light ink = dark mode)
// and every mark on the page follows a theme switch (no reload, no re-render needed: the CodeMirror widget too).
import { jsx } from 'react/jsx-runtime'
import { HERMES_MARK_SRC } from './hermes-mark-data.js'

let variant = null
let watching = false
let probe = null

function luminance(css) {
  const m = /rgba?\(([^)]+)\)/.exec(String(css || ''))
  if (!m) return null
  const rgb = m[1].split(/[ ,/]+/).filter(Boolean).slice(0, 3).map(Number)
  if (rgb.length < 3 || rgb.some(v => !Number.isFinite(v))) return null
  const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) }
  return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2])
}

function readVariant() {
  if (typeof document === 'undefined' || !document.body) return 'dark'
  if (!probe || !probe.isConnected) {
    probe = document.createElement('span')
    probe.setAttribute('aria-hidden', 'true')
    probe.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;overflow:hidden;visibility:hidden;color:var(--ui-base,#e9e7e4)'
    document.body.appendChild(probe)
  }
  const l = luminance(getComputedStyle(probe).color)
  return l !== null && l < 0.5 ? 'light' : 'dark'
}

function refresh() {
  const next = readVariant()
  if (next === variant) return
  variant = next
  for (const img of document.querySelectorAll('img.fw-hmark')) { img.src = HERMES_MARK_SRC[next]; img.setAttribute('data-variant', next) }
}

function watch() {
  if (watching || typeof document === 'undefined' || typeof MutationObserver !== 'function') return
  watching = true
  let frame = 0
  const bump = () => { if (frame) return; frame = requestAnimationFrame(() => { frame = 0; refresh() }) }
  const observer = new MutationObserver(bump)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-theme', 'data-hermes-mode', 'data-hermes-theme'] })
  if (document.head) observer.observe(document.head, { childList: true, subtree: true, characterData: true })
  const media = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null
  if (media && media.addEventListener) media.addEventListener('change', bump)
}

/** The variant for a resolved Hermes ink colour (rgb()/rgba() text; the --ui-base rule above), or null when unreadable. */
function hermesMarkVariantOf(ink) {
  const l = luminance(ink)
  return l === null ? null : l < 0.5 ? 'light' : 'dark'
}

/** 'dark' or 'light': the picture the current theme shows. */
function hermesMarkVariant() {
  if (variant === null) variant = readVariant()
  watch()
  return variant
}

const MARK_S = 'var(--fw-hmark-s,var(--fw-hmark,.875rem))'
const MARK_SIZE = { width: MARK_S, height: MARK_S, maxWidth: '20px', maxHeight: '20px' }

function markProps({ at, label, testid, className, decorative }) {
  const v = hermesMarkVariant()
  const text = label || `Changed by Hermes ${at}`
  // w33-design GEM-207: the mark sizes itself to the one icon token wherever it lands. A page whose picture rule reaches
  // every img (Image's ".fw .fw-pic img{width:100%}" around the running line) or that never loaded HERMES_MARK_CSS drew
  // the 72 px artwork at full size ("Hermes · Running" on an empty Image stage). Inline size beats any page rule.
  const own = { className: 'fw-hmark' + (className ? ' ' + className : ''), src: HERMES_MARK_SRC[v], 'data-variant': v, draggable: false, style: MARK_SIZE }
  if (testid) own['data-testid'] = testid
  return decorative ? { ...own, alt: '', 'aria-hidden': 'true' } : { ...own, alt: text, role: 'img', 'aria-label': text, title: text }
}

/** The mark as a React element: { at } names "Changed by Hermes HH:MM"; { label } another name; { decorative }. */
function HermesMark(props) {
  return jsx('img', markProps(props))
}

/** The same mark as a DOM element (CodeMirror widgets). */
function hermesMarkElement(props) {
  const el = document.createElement('img')
  for (const [key, value] of Object.entries(markProps(props))) {
    if (key === 'className') el.className = value
    else if (key === 'draggable') el.draggable = false
    else if (key === 'style') Object.assign(el.style, value)
    else el.setAttribute(key, value)
  }
  return el
}

const HERMES_MARK_CSS = `
.fw-hmark{--fw-hmark-s:var(--fw-hmark,.875rem);display:block;flex:none;box-sizing:border-box;width:var(--fw-hmark-s);height:var(--fw-hmark-s);min-width:0;max-width:none;margin:0;padding:0;border:0;object-fit:contain;user-select:none;-webkit-user-drag:none;pointer-events:auto}
`

export { HERMES_MARK_CSS, HermesMark, hermesMarkElement, hermesMarkVariant, hermesMarkVariantOf };
