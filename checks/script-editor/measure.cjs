'use strict'
// Item 6: the page measured, 1600x1000 and 496x790, dark and light. US Letter at Courier 12:
// the page is 85ch x 66 lines (8.5in x 11in), left margin 15ch (1.5in), right 10ch (1in),
// top/bottom 6 lines (1in), 54 lines of text; columns from the left margin: Character 22ch,
// Dialogue 10ch (35 wide), Parenthetical 16ch (25 wide). One line = font size; ch = 0.6em.
// Screenshots go to --shots <dir> (Pillow checks of the same pixels: tools in the report).

const SCRIPT = (() => {
  const beats = Array.from({ length: 36 }, (_, i) => `Beat ${i + 1}.`).join('\n')
  const speech = Array.from({ length: 24 }, (_, i) => `Line ${i + 1} of what she says.`).join('\n')
  return [
    `INT. KITCHEN - NIGHT\n\nMara waits by the window. The kettle starts to sing and she does not move.\n\nMARA\n(quietly)\nWhere were you?\n\nJONAH\nOut.\n\n${beats}\n\nMARA\n${speech}\n\nCUT TO:`,
    'EXT. HARBOUR - DAWN\n\nGulls.\n\nMARA\nNow.\n\nJONAH ^\nNow!'
  ]
})()

module.exports = async ({ check, want, openPage, assert, shots, fs, path }) => {
  if (!want('Measure')) return
  const results = []
  for (const [width, height] of [[1600, 1000], [496, 790]]) {
    for (const theme of ['dark', 'light']) {
      const tag = `${width}-${theme}`
      const { page, errors } = await openPage({ width, height, theme })
      await check(`Measure ${tag}: page = ${width >= 1600 ? '85ch, margins 15/10ch' : '60ch text block >= 12 px, margins shrunk 15:10'} x 66 lines, top 6 lines, columns in ch, ch = 0.6em`, async () => {
        await page.evaluate(s => window.mountEditor({ scenes: s }), SCRIPT)
        await page.evaluate(() => { const v = window.editor.view; v.dispatch({ selection: { anchor: v.state.doc.line(3).to } }) })
        const m = await page.evaluate(() => {
          const content = document.querySelector('.cm-content')
          const cs = getComputedStyle(content)
          const font = parseFloat(cs.fontSize)
          const probe = document.createElement('span')
          probe.textContent = 'x'.repeat(60)
          probe.style.cssText = 'position:absolute;visibility:hidden;white-space:pre;font:inherit'
          content.appendChild(probe)
          const ch = probe.getBoundingClientRect().width / 60
          probe.remove()
          const rect = content.getBoundingClientRect()
          const left = rect.left + parseFloat(cs.paddingLeft)
          const textLeft = sel => { const el = document.querySelector(sel); const r = document.createRange(); r.selectNodeContents(el); return r.getClientRects()[0].left }
          const lineTop = sel => document.querySelector(sel).getBoundingClientRect().top
          const gap = document.querySelector('.sp-break .sp-gap').getBoundingClientRect()
          const pageTwoFirst = document.querySelector('.sp-break').nextElementSibling
          return {
            font, ch, lineHeight: document.querySelector('.cm-line.sp-heading').getBoundingClientRect().height,
            hintLine: (() => { const l = document.querySelector('.sp-hint').closest('.cm-line'); return l.getBoundingClientRect().height - parseFloat(getComputedStyle(l).paddingTop) })(),
            hintGap: (() => { const h = document.querySelector('.sp-hint'); const l = h.closest('.cm-line'); const r = document.createRange(); r.selectNodeContents(l.firstChild); const rs = r.getClientRects(); const t = rs[rs.length - 1]; const hr = h.getBoundingClientRect(); return { dx: hr.left - t.right, above: t.top - hr.top, below: hr.bottom - t.bottom } })(),
            pageWidth: rect.width, marginLeft: parseFloat(cs.paddingLeft), marginRight: parseFloat(cs.paddingRight), marginTop: parseFloat(cs.paddingTop),
            heading: textLeft('.cm-line.sp-heading') - left,
            character: textLeft('.cm-line.sp-character') - left,
            dialogue: textLeft('.cm-line.sp-dialogue') - left,
            parenthetical: textLeft('.cm-line.sp-parenthetical') - left,
            transitionRight: (() => { const el = document.querySelector('.cm-line.sp-transition'); const r = document.createRange(); r.selectNodeContents(el); const rs = r.getClientRects(); return rect.right - parseFloat(cs.paddingRight) - rs[rs.length - 1].right })(),
            firstLineTop: lineTop('.cm-line.sp-heading') - rect.top,
            pageOneHeight: gap.top + parseFloat(getComputedStyle(content).paddingTop) - rect.top,
            gapDesk: gap.height - 2 * parseFloat(cs.paddingTop),
            pageTwoTextTop: pageTwoFirst ? pageTwoFirst.getBoundingClientRect().top - (gap.bottom) : null,
            pages: window.editor.pages().pages,
            breaks: [...document.querySelectorAll('.sp-break')].map(b => b.dataset.page),
            paper: getComputedStyle(content).backgroundColor, ink: cs.color,
            desk: getComputedStyle(document.querySelector('.sp-editor')).backgroundColor,
            hint: (() => { const h = document.querySelector('.sp-hint'); return h ? { text: h.textContent, size: getComputedStyle(h).fontSize, color: getComputedStyle(h).color } : null })(),
            scrollWidth: document.querySelector('.cm-scroller').scrollWidth, clientWidth: document.querySelector('.cm-scroller').clientWidth
          }
        })
        const near = (a, b, what, tol = 0.75) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a.toFixed(2)} vs ${b.toFixed(2)}`)
        near(m.ch / m.font, 0.6, 'ch/em', 0.01)
        near(m.lineHeight, m.font, 'line height = 1 line (12pt)')
        near(m.hintLine, m.font, 'the line with the hint stays one line', 0.25)
        assert.ok(m.hintGap.dx > 0 && m.hintGap.above <= 1 && m.hintGap.below <= 1, 'hint inside the last text row, after the text: ' + JSON.stringify(m.hintGap))
        // w2-script (maintainer review): at 496 px the font stays >= 12 px and the margins shrink first
        // (15:10), the 60ch text block stays; full size keeps 85ch with 15/10ch margins.
        const narrow = width < 1600
        if (!narrow) {
          near(m.pageWidth, 85 * m.ch, 'page width 85ch (8.5in)', 1)
          near(m.marginLeft, 15 * m.ch, 'left margin 15ch (1.5in)')
          near(m.marginRight, 10 * m.ch, 'right margin 10ch (1in)')
        } else {
          assert.ok(m.font >= 12, 'font never below 12 px: ' + m.font)
          near(m.pageWidth - m.marginLeft - m.marginRight, 60 * m.ch, 'text block 60ch (6in)', 1)
          assert.ok(m.marginLeft < 15 * m.ch && m.marginLeft > 0 && Math.abs(m.marginLeft / m.marginRight - 1.5) < 0.05, 'margins shrink first, 15:10: ' + m.marginLeft + '/' + m.marginRight)
        }
        near(m.marginTop, 6 * m.font, 'top margin 6 lines (1in)')
        near(m.heading, 0, 'heading at the margin')
        near(m.character, 22 * m.ch, 'character 22ch in')
        near(m.dialogue, 10 * m.ch, 'dialogue 10ch in')
        near(m.parenthetical, 16 * m.ch, 'parenthetical 16ch in')
        near(m.transitionRight, 0, 'transition flush right')
        near(m.pageOneHeight, 66 * m.font, 'page 1 = 66 lines (11in) up to the desk gap', 1.5)
        assert.equal(m.scrollWidth, m.clientWidth, 'no horizontal scroll')
        assert.ok(m.pages >= 2 && m.breaks.length === m.pages - 1, JSON.stringify(m.breaks))
        if (width >= 1600) assert.equal(m.font, 16, 'full size: 1rem')
        else assert.ok(m.pageWidth <= width && m.font === 12, 'fits the narrow width at 12 px')
        results.push({ tag, ...m })
        if (shots) {
          fs.mkdirSync(shots, { recursive: true })
          await page.screenshot({ path: path.join(shots, `editor-${tag}.png`) })
          const geometry = await page.evaluate(() => { const r = document.querySelector('.cm-content').getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top } })
          fs.writeFileSync(path.join(shots, `editor-${tag}.json`), JSON.stringify({ ...m, ...geometry, viewport: [width, height] }, null, 1))
        }
      })
      await check(`Measure ${tag}: ink on paper meets AA (>= 4.5:1), faint hint (--ui-text-tertiary) >= 3:1`, async () => {
        const m = results[results.length - 1]
        const parse = c => { const v = c.match(/[\d.]+/g).map(Number); return { r: v[0], g: v[1], b: v[2], a: v.length > 3 ? v[3] : 1 } }
        const over = (fg, bg) => ({ r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a) })
        const lum = c => { const f = x => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b) }
        const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
        const paper = parse(m.paper)
        const ink = ratio(over(parse(m.ink), paper), paper)
        const hint = ratio(over(parse(m.hint.color), paper), paper)
        m.contrast = { ink: +ink.toFixed(2), hint: +hint.toFixed(2) }
        assert.ok(ink >= 4.5, `ink ${ink}`)
        assert.ok(hint >= 3, `hint ${hint}`)
      })
      await check(`Measure ${tag}: no page errors`, async () => assert.deepEqual(errors, []))
      await page.close()
    }
  }
  if (shots && results.length) fs.writeFileSync(path.join(shots, 'editor-measure.json'), JSON.stringify(results, null, 1))
  for (const r of results) console.log(`measure ${r.tag}: font ${r.font}px ch ${r.ch.toFixed(3)} page ${r.pageWidth.toFixed(1)}px margins L${r.marginLeft.toFixed(1)} R${r.marginRight.toFixed(1)} T${r.marginTop.toFixed(1)} page1 ${r.pageOneHeight.toFixed(1)}px cue ${r.character.toFixed(1)} dlg ${r.dialogue.toFixed(1)} par ${r.parenthetical.toFixed(1)} pages ${r.pages} contrast ${JSON.stringify(r.contrast)}`)
}
