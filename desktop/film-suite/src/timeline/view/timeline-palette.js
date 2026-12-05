// The timeline canvas palette from the running Hermes theme (lane fs-t3, item 3; L8-04). A canvas cannot
// read CSS variables, so every colour is a CSS expression over the theme's own --ui-* / --dt-* tokens,
// resolved to rgba() through one hidden probe element inside the Timeline (computed `color`), and
// resolved again when the theme changes (Hermes rewrites :root's class / inline tokens, or a theme
// stylesheet comes or goes). No new tokens: mixes of existing ones only. The hex after a token is the
// fallback for a host that lacks it (the dark values the canvas had before), never the themed value.
import { TL_COLORS } from "./timeline-draw.js";

const mix = (a, pct, b = 'transparent') => `color-mix(in srgb, ${a} ${pct}%, ${b})`
const BASE = 'var(--ui-base, #e9e7e4)', CHROME = 'var(--ui-bg-chrome, #15171a)'
const TL_TOKENS = {
  bg: CHROME,
  lane: mix(BASE, 3, CHROME),
  laneAlt: mix(BASE, 5, CHROME),
  line: mix(BASE, 8),
  line2: mix(BASE, 16),
  // Clip outlines read against the lane in every theme (>= 3:1, measured by TlTheme).
  edge: mix(BASE, 56),
  text: 'var(--ui-text-primary, #f4f4f6f0)',
  text2: 'var(--ui-text-secondary, #f4f4f6cc)',
  text3: mix(BASE, 74),
  take: mix('var(--ui-blue, #4a84fe)', 22, CHROME),
  picture: mix('var(--ui-purple, #9e94d5)', 26, CHROME),
  media: mix('var(--ui-cyan, #6f9ba6)', 24, CHROME),
  offline: mix('var(--ui-red, #e75e78)', 24, CHROME),
  offlineLine: 'var(--ui-red, #e75e78)',
  sel: BASE,
  wave: 'var(--ui-cyan, #6f9ba6)',
  musicBg: mix('var(--ui-cyan, #6f9ba6)', 6, CHROME),
  section: mix(BASE, 8, CHROME),
  // Lane w23-subs: a subtitle cue on ST1, its own tint like Resolve's subtitle clips (readable on light and dark).
  subtitle: mix('var(--ui-yellow, #c08532)', 36, CHROME),
  sectionLine: 'var(--fw-line-strong, #4a4e52)',
  downbeat: 'var(--ui-yellow, #c08532)',
  beat: mix(BASE, 22),
  marker: 'var(--ui-yellow, #c08532)',
  hermes: 'var(--ui-purple, #9e94d5)',
  marks: mix('var(--dt-primary-solid, #2c5fe6)', 22),
  marksLine: 'var(--dt-primary-solid, #7ea4ff)',
  gap: mix('var(--ui-bg-sidebar, #0a0a0b)', 70, CHROME),
  // Lifted toward the ink so the snap line stands out from the downbeat ticks (bright on dark, deep on light).
  snap: mix('var(--ui-yellow, #c08532)', 65, BASE),
  limit: 'var(--ui-red, #e75e78)',
  scrim: mix(CHROME, 84),
  trim: 'var(--ui-green, #55a583)'
}

// "rgb(1 2 3)", "rgba(1, 2, 3, .5)", "color(srgb .1 .2 .3 / .5)" -> "rgba(r, g, b, a)" (canvas-safe).
function toRgba(text) {
  const s = String(text || '').trim()
  let m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(s)
  if (m) return `rgba(${Math.round(+m[1])}, ${Math.round(+m[2])}, ${Math.round(+m[3])}, ${m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : +m[4]})`
  m = /^color\(srgb\s+([-\d.e]+)\s+([-\d.e]+)\s+([-\d.e]+)(?:\s*\/\s*([\d.]+%?))?\s*\)$/.exec(s)
  if (m) {
    const c = v => Math.round(Math.max(0, Math.min(1, +v)) * 255)
    return `rgba(${c(m[1])}, ${c(m[2])}, ${c(m[3])}, ${m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : +m[4]})`
  }
  return ''
}

/** Resolve every token expression inside `host` (the Timeline root): { key: 'rgba(...)' }. */
function resolvePalette(host) {
  if (!host || typeof getComputedStyle !== 'function' || !host.ownerDocument) return { ...TL_COLORS }
  const probe = host.ownerDocument.createElement('span')
  probe.setAttribute('aria-hidden', 'true')
  probe.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;visibility:hidden;pointer-events:none'
  host.appendChild(probe)
  const out = {}
  try {
    for (const [key, expr] of Object.entries(TL_TOKENS)) {
      probe.style.color = ''
      probe.style.color = expr
      out[key] = toRgba(getComputedStyle(probe).color) || TL_COLORS[key] || TL_COLORS.text
    }
  } finally { probe.remove() }
  return out
}

/** Call `onChange` when the theme may have changed: :root class/style, <head> stylesheets, colour scheme. */
function watchTheme(onChange) {
  if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return () => {}
  const observer = new MutationObserver(() => onChange())
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] })
  if (document.head) observer.observe(document.head, { childList: true, subtree: true, characterData: true })
  const media = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null
  if (media && media.addEventListener) media.addEventListener('change', onChange)
  return () => { observer.disconnect(); if (media && media.removeEventListener) media.removeEventListener('change', onChange) }
}

export { TL_TOKENS, resolvePalette, toRgba, watchTheme }
