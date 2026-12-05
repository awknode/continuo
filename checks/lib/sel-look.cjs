'use strict'
// In-page probe for the wave-12 selection look (Etappe 9 section 9, maintainer decision).
// `await page.evaluate(SEL_LOOK)` installs window.__selLook(el). It returns the element's computed paint and,
// resolved in the element's own scope, the values it must equal when selected: --fw-sel-bg, --fw-sel-shadow,
// --ui-text-primary (and --ui-text-secondary for the unselected state).
// "No accent" uses the sentinel method of checks/design-states.cjs: for one synchronous read every accent/primary
// token Hermes hands a plugin is set to pure magenta (transitions off), so a computed colour with r == b and
// r - g > 0 is an accent mix; its share (r - g) / 255 * alpha is reported per paint (bg, border, shadow, outline,
// text). The real tokens are restored before the function returns.
const SEL_LOOK = `(() => {
  if (window.__selLook) return
  const SENT = '#ff00ff'
  const TOKENS = '--ui-accent:' + SENT + '!important;--dt-primary-solid:' + SENT + '!important;--dt-primary:' + SENT + '!important;--dt-ring:' + SENT + '!important;--primary:' + SENT + '!important;--ring:' + SENT + '!important;--ui-blue:' + SENT + '!important;--ui-control-active-background:color-mix(in srgb,' + SENT + ' 12%,transparent)!important'
  const cv = document.createElement('canvas'); cv.width = cv.height = 1
  const cx = cv.getContext('2d', { willReadFrequently: true })
  const rgba = c => { if (!c || c === 'none' || c === 'transparent') return null; cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255] }
  const share = c => { const v = rgba(c); if (!v || v[3] === 0) return 0; if (Math.abs(v[0] - v[2]) > 8) return 0; const s = (Math.min(v[0], v[2]) - v[1]) / 255; return s > 0 ? Math.round(s * v[3] * 100) / 100 : 0 }
  const split = s => { const out = []; let d = 0, cur = ''; for (const ch of s) { if (ch === '(') d++; if (ch === ')') d--; if (ch === ',' && d === 0) { out.push(cur.trim()); cur = '' } else cur += ch } if (cur.trim()) out.push(cur.trim()); return out }
  const colorIn = p => { const m = /^((?:rgba?|color|oklch|oklab|lab|lch|hsla?)\\([^)]*\\)|#[0-9a-f]+)/i.exec(p); return m ? m[1] : null }
  const paint = e => { const cs = getComputedStyle(e); const bw = ['Top', 'Right', 'Bottom', 'Left'].map(s => parseFloat(cs['border' + s + 'Width']) || 0)
    return { bg: cs.backgroundColor, shadow: cs.boxShadow, color: cs.color, bw: Math.max(...bw), border: cs.borderTopColor, outlineW: cs.outlineStyle === 'none' ? 0 : parseFloat(cs.outlineWidth) || 0, outline: cs.outlineColor, deco: cs.textDecorationLine,
      accent: { bg: share(cs.backgroundColor), border: Math.max(0, ...['Top', 'Right', 'Bottom', 'Left'].filter((s, i) => bw[i] > 0).map(s => share(cs['border' + s + 'Color']))), shadow: cs.boxShadow === 'none' ? 0 : Math.max(0, ...split(cs.boxShadow).map(p => share(colorIn(p)))), outline: cs.outlineStyle === 'none' ? 0 : share(cs.outlineColor), text: share(cs.color) } } }
  const resolve = (host, prop, value) => { const d = document.createElement('div'); d.style.cssText = 'position:absolute;width:1px;height:1px;pointer-events:none;' + prop + ':' + value; host.appendChild(d); const cs = getComputedStyle(d); const v = prop === 'background' ? cs.backgroundColor : prop === 'box-shadow' ? cs.boxShadow : cs.color; d.remove(); return v }
  window.__selLook = el => {
    if (!el) return null
    const host = el.parentElement || document.body
    const real = paint(el)
    const want = { bg: resolve(host, 'background', 'var(--fw-sel-bg,var(--background,var(--ui-bg-chrome)))'), shadow: resolve(host, 'box-shadow', 'var(--fw-sel-shadow)'), xs: resolve(host, 'box-shadow', '0 0.0625rem 0.125rem color-mix(in srgb,#000 5%,transparent)'), press: resolve(host, 'background', 'var(--fw-press)'), row: resolve(host, 'background', 'var(--fw-row-sel)'), primary: resolve(host, 'color', 'var(--ui-text-primary)'), secondary: resolve(host, 'color', 'var(--ui-text-secondary)') }
    const st = document.createElement('style'); st.textContent = 'html:root{' + TOKENS + '}html:root *{--fw-accent:' + SENT + '!important;--fw-accent-ring:' + SENT + '!important}*,*::before,*::after{transition:none!important;animation:none!important}'; document.head.appendChild(st)
    // The sentinel must reach the element's scope (a token redefined nearer than :root would hide an accent): armed = every accent token resolves to magenta there.
    const armed = ['--ui-accent', '--dt-primary-solid', '--dt-ring', '--fw-accent'].every(t => share(resolve(host, 'color', 'var(' + t + ',' + SENT + ')')) >= 0.99)
    const sent = paint(el); st.remove(); getComputedStyle(el).color
    const accent = Math.max(...Object.values(sent.accent))
    return { ...real, accent, accentBy: sent.accent, armed, want }
  }
})()`
// The selected look of section 9: background --fw-sel-bg, box-shadow --fw-sel-shadow (where the scope defines it; else exactly Hermes shadow-xs, the tabs value), no visible border, text primary, no accent anywhere.
const isSelLook = l => !!l && l.bg === l.want.bg && l.shadow !== 'none' && l.shadow === (l.want.shadow !== 'none' ? l.want.shadow : l.want.xs) && (l.bw === 0 || /rgba\([^)]*,\s*0\)$|transparent/.test(l.border)) && l.color === l.want.primary && l.armed && l.accent === 0
// The unselected look: transparent, no shadow, text secondary, no accent.
const isOffLook = l => !!l && /rgba\([^)]*,\s*0\)$|transparent/.test(l.bg) && l.shadow === 'none' && l.color === l.want.secondary && l.armed && l.accent === 0
// w12-look2 (owner decisions 3/4): a pressed toggle outside a track = the neutral pressed fill --fw-press (--ui-base 10 %),
// a selected list row = --fw-row-sel (--ui-base 9 % over chrome); both without shadow or border, text primary, no accent.
const isPressLook = l => !!l && l.bg === l.want.press && l.shadow === 'none' && (l.bw === 0 || /rgba\([^)]*,\s*0\)$|transparent/.test(l.border)) && l.color === l.want.primary && l.armed && l.accent === 0
const isRowLook = l => !!l && l.bg === l.want.row && l.shadow === 'none' && (l.bw === 0 || /rgba\([^)]*,\s*0\)$|transparent/.test(l.border)) && l.color === l.want.primary && l.armed && l.accent === 0
module.exports = { SEL_LOOK, isSelLook, isOffLook, isPressLook, isRowLook }
