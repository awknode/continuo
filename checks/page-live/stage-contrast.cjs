'use strict'
// Contrast of a visible stage label over its actual dark stage, in both host themes.
const themes = require('./music-themes.cjs')
module.exports = async (PL, selector, background, label) => {
  for (const mode of ['dark', 'light']) {
    await PL.page.evaluate(vars => {
      let style = document.getElementById('w36-stage-theme')
      if (!style) { style = document.createElement('style'); style.id = 'w36-stage-theme'; document.head.appendChild(style) }
      style.textContent = vars ? ':root{' + Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';') + '}' : ''
    }, mode === 'light' ? themes.light : null)
    const result = await PL.page.evaluate(([sel, bg]) => {
      const e = document.querySelector(sel), ground = document.querySelector(bg)
      if (!e || !ground) return null
      const parse = color => { const c = document.createElement('canvas').getContext('2d'); c.fillStyle = color; c.fillRect(0, 0, 1, 1); return [...c.getImageData(0, 0, 1, 1).data] }
      const fore = parse(getComputedStyle(e).color), base = parse(getComputedStyle(ground).backgroundColor)
      const opaque = base.slice(0, 3).map((x, i) => x * base[3] / 255)
      const luminance = rgb => rgb.map(x => x / 255).map(x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4).reduce((a, x, i) => a + x * [.2126, .7152, .0722][i], 0)
      const text = opaque.map((x, i) => fore[i] * fore[3] / 255 + x * (1 - fore[3] / 255))
      const a = luminance(text), b = luminance(opaque), rect = e.getBoundingClientRect()
      return { text: e.textContent.trim(), contrast: (Math.max(a, b) + .05) / (Math.min(a, b) + .05), width: rect.width, height: rect.height, color: getComputedStyle(e).color, background: getComputedStyle(ground).backgroundColor }
    }, [selector, background])
    PL.step(Boolean(result && result.text && result.width > 0 && result.height > 0 && result.contrast >= 4.5), `${label} ${mode}: visible on-stage status has text and >= 4.5:1 contrast ${JSON.stringify(result)}`)
  }
  await PL.page.evaluate(() => document.getElementById('w36-stage-theme')?.remove())
}
