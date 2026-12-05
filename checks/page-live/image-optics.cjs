'use strict'
// Film Suite page-live section ImageOptics (lane w12-o-shared, --only ImageOptics). Etappe 9 optics, section 9 "A":
// - M-40: every selected/pressed/checked CONTROL on Image = Hermes SegmentedControl active, literally: background
//   = the theme's --background, box-shadow = Hermes shadow-sm, border colour transparent, no accent share;
//   segment groups sit on the neutral track (w12-look2: --fw-track = --ui-base over chrome, never the Nous tier
//   --ui-bg-tertiary; 2 px padding, radius 5 px, option 3 px); a pressed toggle outside a track = --fw-press, no shadow.
// - M-41: no Image text is painted in the off-Hermes 86 % tier; --fw-t2 resolves to --ui-text-secondary.
// - M-38: inspector section heads are 30 px, unfilled (transparent), one radius 2-4 px.
// - M-79: at the narrowest inspector (220 px) no head or label is cut, and a Box final-prompt row never wraps.
// - text tabs (role=tab .fw-tab) = Hermes TextTab: no fill, underline in currentColor at 40 % (w12-look2: 25 % measured Δ9, too faint), never the accent.
// Measured at 1600x1000 and 496x790, dark and light, with a magenta sentinel accent; transitions are finished first.
// At 496 the inspector is a sheet: it is opened with the same button the artist uses.
module.exports = PL => async () => {
  const IM = '[data-slot="image"] '
  const at = 'ImageOptics'
  const P = PL.page
  const SENT = '#ff00ff'
  const ACC = `--ui-accent:${SENT};--dt-primary-solid:${SENT};--dt-primary:${SENT};--dt-ring:${SENT}`
  const THEMES = {
    dark: `:root{--background:#0b0c0e;--dt-foreground:#e9e7e4;--ui-bg-tertiary:#1f2225;${ACC}}`,
    light: `:root{--theme-fg:#202020;--ui-base:#202020;--ui-text-primary:#202020f0;--ui-text-secondary:#202020bd;--background:#ffffff;--dt-foreground:#202020;--ui-bg-chrome:#f6f6f6;--ui-bg-sidebar:#f8f8f8;--ui-bg-tertiary:#f2f2f2;--ui-stroke-secondary:#dadada;--ui-stroke-tertiary:#e6e6e6;${ACC}}html,body,#root{background:#fefefe;color:#202020}`
  }
  const theme = css => P.evaluate(c => { document.querySelectorAll('style[data-opt-theme]').forEach(e => e.remove()); const st = document.createElement('style'); st.dataset.optTheme = 'x'; st.textContent = c; document.head.appendChild(st) }, css)
  const ready = () => P.waitForFunction(s => { const r = document.querySelector(s + '.fw-insp'); return r && r.getBoundingClientRect().width > 0 && document.querySelectorAll(s + '.fw-sec-h').length > 0 }, IM, { timeout: 8000 }).catch(() => {})
  const frames = () => P.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => { for (const a of document.getAnimations()) { try { a.finish() } catch {} } r() }))))
  const sheet = async () => { const on = await P.evaluate(s => { const f = document.querySelector(s + '[data-testid="fim"]'); const b = document.querySelector(s + '[data-testid="fw-sheet-btn-controls"]'); return { on: Boolean(f && f.dataset.sheet === 'controls'), btn: Boolean(b && b.getClientRects().length) } }, IM); if (!on.on && on.btn) { await P.click(IM + '[data-testid="fw-sheet-btn-controls"]'); await P.waitForFunction(s => document.querySelectorAll(s + '.fw-sec-h').length > 0 && [...document.querySelectorAll(s + '.fw-sec-h')].some(h => h.getClientRects().length), IM, { timeout: 4000 }).catch(() => {}) } }
  const measure = () => P.evaluate(s => {
    const root = document.querySelector(s + '.fw') || document.querySelector(s)
    const probe = css => { const d = document.createElement('div'); d.style.cssText = css; root.appendChild(d); const cs = getComputedStyle(d); const v = { bg: cs.backgroundColor, sh: cs.boxShadow, c: cs.color }; d.remove(); return v }
    // The literal Hermes values (never the suite's own tokens): bg-background, shadow-sm, the track, text tiers.
    const want = probe('background:var(--background);box-shadow:0 0 0 .0625rem color-mix(in srgb,var(--dt-foreground) 6%,transparent),0 .125rem .5rem color-mix(in srgb,#000 4%,transparent)')
    const track = probe('background:var(--fw-track)').bg, press = probe('background:var(--fw-press)').bg
    const t86 = probe('color:color-mix(in srgb,var(--ui-base) 86%,transparent)').c
    const t2 = probe('color:var(--fw-t2)').c, sec = probe('color:var(--ui-text-secondary)').c
    const acc = c => { const m = /([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:[ ,/]+([\d.]+))?/.exec(c || ''); if (!m) return 0; let [r, g, b, a] = [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]]; if (/color\(srgb/.test(c)) { r *= 255; g *= 255; b *= 255 } return Math.abs(r - b) <= 8 && r - g > 15 ? Math.round((r - g) / 255 * a * 100) / 100 : 0 }
    const shown = e => e.getClientRects().length && !e.closest('[hidden]')
    const name = e => (e.dataset.testid || e.className || e.tagName) + ' "' + (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 20) + '"'
    const states = [...document.querySelectorAll(s + 'button[aria-pressed=true],' + s + '[role=tab][aria-selected=true],' + s + '[role=option][aria-selected=true],' + s + '[aria-checked=true]:not(input),' + s + 'button.is-kept')].filter(shown)
    // Picture tiles mark the pick on the picture (neutral ring), not as a control: measured for accent only.
    const pic = e => Boolean(e.querySelector('img,canvas')) && e.getBoundingClientRect().height >= 40
    const bad = []
    for (const e of states) {
      const cs = getComputedStyle(e)
      const accHit = [cs.backgroundColor, cs.borderTopColor, cs.borderBottomColor, ...String(cs.boxShadow).split(/,(?![^(]*\))/)].map(acc).some(x => x >= 0.06)
      if (accHit) { bad.push(name(e) + ' accent'); continue }
      if (pic(e)) continue
      const bw = parseFloat(cs.borderTopWidth) || 0
      if (e.matches('[role=tab].fw-tab') && !e.closest('.fw-rail')) { const line = probe('color:' + cs.color + ';box-shadow:inset 0 -2px 0 color-mix(in srgb,currentColor 40%,transparent)').sh; if (!/rgba\(0, 0, 0, 0\)/.test(cs.backgroundColor) || cs.boxShadow !== line) bad.push(`${name(e)} text tab bg ${cs.backgroundColor} sh ${cs.boxShadow} (want ${line})`); continue }
      const onTrack = Boolean(e.parentElement && e.parentElement.closest('.fw-seg,.fim-model-chips,.fsb-mid,.tlv-tgroup,.fml-seg,.fmc-types,.aet,.aud-mode'))
      const isPress = !onTrack && cs.backgroundColor === press && cs.boxShadow === 'none'
      if (!isPress && (cs.backgroundColor !== want.bg || cs.boxShadow !== want.sh) || (bw > 0 && !/, 0\)$|\/ 0\)$|transparent/.test(cs.borderTopColor) && cs.borderTopColor !== 'rgba(0, 0, 0, 0)')) bad.push(`${name(e)} bg ${cs.backgroundColor} sh ${cs.boxShadow.slice(0, 60)} bd ${bw}px ${cs.borderTopColor}`)
    }
    const segs = [...document.querySelectorAll(s + '.fw-seg,' + s + '.fim-model-chips')].filter(shown).map(g => { const cs = getComputedStyle(g); const b = g.querySelector('button'); return { bg: cs.backgroundColor === track, pad: cs.paddingTop, r: cs.borderTopLeftRadius, bw: cs.borderTopWidth, opt: b ? getComputedStyle(b).borderTopLeftRadius : null } })
    const texts = [...document.querySelectorAll(s + '*')].filter(e => shown(e) && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && getComputedStyle(e).color === t86).map(name)
    const heads = [...document.querySelectorAll(s + '.fw-insp .fw-sec-h')].filter(shown).map(h => { const cs = getComputedStyle(h); return { h: Math.round(h.getBoundingClientRect().height), bg: cs.backgroundColor, r: cs.borderTopLeftRadius } })
    const insp = document.querySelector(s + '.fw-insp')
    const cut = [...document.querySelectorAll(s + '.fw-insp *')].filter(e => shown(e) && !e.closest('textarea,input,select,pre,[role=listbox],[role=menu]') && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && e.scrollWidth > e.clientWidth + 1).map(e => (e.className || e.tagName) + ': ' + e.textContent.trim().slice(0, 24))
    return { n: states.length, bad, segs, texts: texts.slice(0, 8), nTexts: texts.length, t2ok: t2 === sec, heads, inspW: insp ? Math.round(insp.getBoundingClientRect().width) : 0, cut }
  }, IM)
  // The Box final-prompt list, rendered with the real stylesheet at the real inspector width: one line per row.
  const finalRows = () => P.evaluate(s => {
    const host = document.querySelector(s + '.fw-insp .fw-insp-b') || document.querySelector(s + '.fw-insp')
    const pre = document.createElement('pre'); pre.className = 'fw-box-final-rows'
    pre.textContent = ['apple  from picture  src 120,80,460,390  →  –  “red apple”', 'square  new  src –  →  500,500,900,940  “grey square”'].join('\n')
    host.appendChild(pre); const lh = parseFloat(getComputedStyle(pre).lineHeight) || 16; const h = pre.scrollHeight; const w = pre.clientWidth; pre.remove()
    return { lines: Math.round(h / lh), w }
  }, IM)

  for (const size of [{ width: 1600, height: 1000 }, { width: 496, height: 790 }]) {
    const W = size.width
    PL.frame = null; await P.setViewportSize(size)
    await P.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'image'; window.__storage['filmSuite.page.jobsOpen'] = false; window.__storage['filmSuite.image.inspectorWidth'] = 220 })
    PL.shootLive = false; PL.liveMode = null
    await PL.install('full')
    for (const mode of ['dark', 'light']) {
      await theme(THEMES[mode]); await ready(); if (W < 800) await sheet(); await frames()
      const m = await measure()
      const tag = `${at} ${W} ${mode}`
      PL.step(m.n >= 2 && m.bad.length === 0, `${tag}: M-40 every selected control = Hermes bg-background + shadow-sm (on a track) or the neutral pressed fill --fw-press (a toggle off a track, w12-look2), no border colour, no accent (${m.n} states) ${JSON.stringify(m.bad.slice(0, 4))}`)
      PL.step(m.segs.length >= 1 && m.segs.every(g => g.bg && g.pad === '2px' && g.r === '5px' && g.bw === '0px' && g.opt === '3px'), `${tag}: M-40 segment groups on the Hermes track, 2 px padding, radius 5/3 ${JSON.stringify(m.segs.slice(0, 3))}`)
      PL.step(m.nTexts === 0 && m.t2ok, `${tag}: M-41 no text in the 86 % tier, --fw-t2 = --ui-text-secondary (${m.nTexts}: ${JSON.stringify(m.texts)}; alias ${m.t2ok})`)
      PL.step(m.heads.length >= 2 && m.heads.every(h => h.h === 30 && /, 0\)$|\/ 0\)$/.test(h.bg) && h.r === m.heads[0].r && parseFloat(h.r) >= 2 && parseFloat(h.r) <= 4), `${tag}: M-38 inspector heads 30 px, unfilled, one radius 2-4 px ${JSON.stringify(m.heads.slice(0, 3))}`)
      if (W === 1600) {
        const f = await finalRows()
        PL.step(m.inspW <= 232 && m.cut.length === 0 && f.lines === 2, `${tag}: M-79 inspector at ${m.inspW} px: no cut head or label ${JSON.stringify(m.cut.slice(0, 6))}; Box final rows = ${f.lines} lines (2 rows) at ${f.w} px`)
      }
      await PL.shot(`image-optics-${W}-${mode}`)
    }
  }
}
