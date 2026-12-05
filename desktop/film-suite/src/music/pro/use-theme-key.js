// fs-music5: canvases read their ink from CSS (--ui-* tokens) when they draw, so
// a theme switch (Hermes applyTheme sets the tokens on <html>; a skin can also
// swap a <style>) must redraw them. This hook returns a number that changes
// whenever the document's theme may have changed; pass it as a draw dependency.
import { useEffect, useState } from "../../shared/util/react.js";

function useThemeKey() {
  const [key, setKey] = useState(0)
  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver !== 'function') return undefined
    let frame = 0
    const bump = () => { if (frame) return; frame = requestAnimationFrame(() => { frame = 0; setKey(k => k + 1) }) }
    const observer = new MutationObserver(bump)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-hermes-mode', 'data-hermes-theme'] })
    if (document.head) observer.observe(document.head, { childList: true, subtree: true, characterData: true })
    const media = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null
    media?.addEventListener?.('change', bump)
    return () => { observer.disconnect(); media?.removeEventListener?.('change', bump); if (frame) cancelAnimationFrame(frame) }
  }, [])
  return key
}

/** Relative luminance (0-1) of a computed CSS colour (rgb(), rgba(), color(srgb ...)); null when unreadable. */
function musicInkLuminance(css) {
  const text = String(css || '')
  let rgb = null
  const m = /rgba?\(([^)]+)\)/.exec(text)
  if (m) rgb = m[1].split(/[ ,/]+/).filter(Boolean).slice(0, 3).map(Number)
  const c = !rgb && /color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)/.exec(text)
  if (c) rgb = [c[1], c[2], c[3]].map(v => Number(v) * 255)
  if (!rgb || rgb.some(v => !Number.isFinite(v))) return null
  const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) }
  return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2])
}

export { musicInkLuminance, useThemeKey };
