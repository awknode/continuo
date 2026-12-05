'use strict'
// The measured inspector grammar of DESIGN.md §2 "Inspector" (board D-1 Tafel 4, approved; lane w15-ui).
// DOM geometry only, never vision. Every page-live section that shows an inspector calls assertInspector.
//
// measureInspector(page, root) -> {
//   labelEdges:       distinct x (px, rounded) where the control column of a property row starts (label column 68 + 8)
//   labelWidths:      distinct label-column widths (68 is the one label column; 76 is migration debt)
//   valueEdges:       distinct x where left-aligned value text starts (fields, selects, read-only values)
//   headerValueEdges: distinct right x of the section-header values (.fw-sec-sum) that are shown
//   controlHeights:   distinct heights of the visible controls (buttons, fields, selects, number fields, segmented
//                     controls, section headers); tabs are the tab row's own height, steppers and segment items are
//                     parts of their control
//   offHeights:       [{ what, h }] the controls whose height is outside {24, 28, 30, 36}
//   tabRowHeight:     height of the tab / title row (.fw-dtabs, or the first row the page marks data-tabrow)
//   overflowX:        the root scrolls sideways, or a visible descendant ends right of the root
//   lastSectionRule:  the last section of a section list draws a rule under itself
//   rows, sections:   counts (a probe with 0 rows has no label column)
// }
// checkInspector(m) -> [{ prop, want, got }] (empty = grammar holds). assertInspector(PL, page, root, name) makes one
// PL.step per property and returns the measurement.
const CONTROL_HEIGHTS = [24, 28, 30, 36]

// opts (a probe of a page that does not use the blocks yet): { rows, sections, tabRow, headerValues } extra selectors
// for that page's own property rows, sections, tab row and header values, so today's numbers are comparable.
function measureInspector(page, rootSelector, opts = {}) {
  return page.evaluate(([sel, allowed, o]) => {
    const root = document.querySelector(sel)
    if (!root) return null
    const vis = e => { if (!e.getClientRects().length) return false; const cs = getComputedStyle(e); return cs.visibility !== 'hidden' && cs.display !== 'none' }
    const r = e => e.getBoundingClientRect()
    const px = v => parseFloat(v) || 0
    const uniq = a => [...new Set(a)].sort((x, y) => x - y)
    const round = v => Math.round(v * 2) / 2
    const desc = q => [...root.querySelectorAll(q)].filter(vis)
    const label = e => (e.getAttribute('data-testid') || e.getAttribute('aria-label') || e.className && String(e.className).split(' ')[0] || e.tagName.toLowerCase()) + ':' + (e.textContent || '').trim().slice(0, 20)
    // Property rows: the one row block (.fw-prow) and whatever a page marks as a property row.
    const rows = desc(['.fw-prow, [data-prow]', o.rows].filter(Boolean).join(', '))
    const labelEdges = [], labelWidths = [], valueEdges = []
    for (const row of rows) {
      const kids = [...row.children].filter(vis)
      if (kids.length < 2) continue
      const lab = kids[0], ctl = kids[1]
      labelEdges.push(round(r(ctl).left))
      labelWidths.push(round(r(ctl).left - r(row).left - px(getComputedStyle(row).columnGap)))
      void lab
      // Left-aligned value text: a text field, a select, a read-only value.
      for (const f of [...ctl.querySelectorAll('input.fw-input:not([type]), input.fw-input[type=text], select, .fw-select, .fw-ins-val, textarea')].filter(vis)) {
        const cs = getComputedStyle(f)
        if (cs.textAlign === 'right' || cs.textAlign === 'center' || cs.textAlign === 'end') continue
        valueEdges.push(round(r(f).left + px(cs.borderLeftWidth) + px(cs.paddingLeft)))
      }
    }
    // Section-header values: one common right edge.
    const headerValueEdges = uniq(desc(['.fw-sec-h > .fw-sec-sum', o.headerValues].filter(Boolean).join(', ')).map(e => round(r(e).right)))
    // Controls.
    const ctlSel = 'button, input:not([type=range]):not([type=checkbox]):not([type=radio]):not([type=file]):not([type=color]), select, .fw-num, .fw-seg, .fw-sec-h'
    const controls = desc(ctlSel).filter(e => !e.closest('.fw-num') || e.classList.contains('fw-num'))
      .filter(e => !(e.parentElement && e.parentElement.closest('.fw-seg')) || e.classList.contains('fw-seg'))
      .filter(e => !e.classList.contains('fw-tab') && e.getAttribute('role') !== 'tab')
      .filter(e => !(e.tagName === 'INPUT' && e.closest('.fw-num')))
    const heights = controls.map(e => ({ what: label(e), h: Math.round(r(e).height) }))
    const offHeights = heights.filter(x => !allowed.includes(x.h))
    const tabRow = desc(['.fw-dtabs, [data-tabrow]', o.tabRow].filter(Boolean).join(', '))[0]
    const rr = r(root)
    const outside = desc('*').filter(e => { const b = r(e); return b.width > 0 && b.right > rr.right + 0.5 && getComputedStyle(e).position !== 'fixed' })
      .filter(e => { for (let p = e.parentElement; p && p !== root; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o === 'hidden' || o === 'auto' || o === 'scroll' || o === 'clip') { if (r(p).right <= rr.right + 0.5) return false } } return true })
    const scrollers = [root, ...desc('*')].filter(e => { const o = getComputedStyle(e).overflowX; return (o === 'auto' || o === 'scroll') && e.scrollWidth > e.clientWidth + 1 })
    // The last section of every section list (siblings that are .fw-sec) draws no rule under itself.
    const SEC = ['.fw-sec', o.sections].filter(Boolean).join(', ')
    const lists = new Set(desc(SEC).map(s => s.parentElement))
    const lastRules = []
    for (const p of lists) {
      const secs = [...p.children].filter(e => e.matches(SEC) && vis(e))
      const after = [...p.children].filter(vis)
      const last = secs[secs.length - 1]
      if (last && after[after.length - 1] === last && px(getComputedStyle(last).borderBottomWidth) > 0) lastRules.push(last.getAttribute('data-blk') || last.getAttribute('data-testid') || 'section')
    }
    return {
      rows: rows.length, sections: desc(SEC).length,
      labelEdges: uniq(labelEdges), labelWidths: uniq(labelWidths), valueEdges: uniq(valueEdges), headerValueEdges,
      controlHeights: uniq(heights.map(x => x.h)), offHeights: offHeights.slice(0, 12),
      tabRowHeight: tabRow ? Math.round(r(tabRow).height) : null,
      overflowX: scrollers.length > 0 || outside.length > 0, overflowWhat: [...scrollers, ...outside].slice(0, 6).map(label),
      lastSectionRule: lastRules.length > 0, lastSectionRuleOn: lastRules,
      width: Math.round(rr.width)
    }
  }, [rootSelector, CONTROL_HEIGHTS, opts])
}

function checkInspector(m) {
  if (!m) return [{ prop: 'root', want: 'mounted', got: 'missing' }]
  const out = []
  // One edge where there is something to align: a panel without property rows has no label column, one without
  // left-aligned values no value edge, one without header values no header-value edge.
  const one = (prop, list, needed) => { if (list.length > 1 || (needed && list.length !== 1)) out.push({ prop, want: 'exactly one', got: list }) }
  one('labelEdges', m.labelEdges, m.rows > 0)
  if (m.labelWidths.some(w => w !== 68)) out.push({ prop: 'labelWidths', want: [68], got: m.labelWidths })
  one('valueEdges', m.valueEdges, false)
  one('headerValueEdges', m.headerValueEdges, false)
  if (m.offHeights.length) out.push({ prop: 'controlHeights', want: CONTROL_HEIGHTS, got: m.offHeights })
  if (m.tabRowHeight !== 36) out.push({ prop: 'tabRowHeight', want: 36, got: m.tabRowHeight })
  if (m.overflowX) out.push({ prop: 'overflowX', want: false, got: m.overflowWhat })
  if (m.lastSectionRule) out.push({ prop: 'lastSectionRule', want: false, got: m.lastSectionRuleOn })
  return out
}

async function assertInspector(PL, page, root, name) {
  const m = await measureInspector(page, root)
  const bad = checkInspector(m)
  const has = p => bad.find(b => b.prop === p)
  const say = (p, text) => PL.step(!has(p), `${name}: ${text} ${JSON.stringify(has(p) ? has(p).got : m && m[p])}`)
  if (!m) { PL.step(false, `${name}: inspector ${root} is mounted`); return { m, bad } }
  say('labelEdges', 'one label-column edge (68 px label + 8 px gap)')
  say('labelWidths', 'the label column is 68 px')
  say('valueEdges', 'one value edge (field text, select text, read-only text)')
  say('headerValueEdges', 'one header-value edge before the chevron')
  say('controlHeights', 'control heights in {24, 28, 30, 36}')
  say('tabRowHeight', 'tab row 36 px')
  say('overflowX', 'nothing overflows horizontally')
  say('lastSectionRule', 'no rule under the last section')
  return { m, bad }
}

// DESIGN.md §3 rule 3: a Suite button carries an fw- (or an area's own) class or sits inside .fw; otherwise it renders
// in the harness' stand-in for the host's Tailwind button and outside the Suite's look in the app.
function unclassedButtons(page, rootSelector = '#root') {
  return page.evaluate(sel => {
    const root = document.querySelector(sel)
    if (!root) return null
    const ok = /(^|\s)(fw-|fsp-|fim-|fss|tl|aud-)/
    return [...root.querySelectorAll('button')].filter(b => b.getClientRects().length && !ok.test(b.className || '') && !b.closest('.fw'))
      .map(b => ({ cls: String(b.className || ''), testid: b.getAttribute('data-testid') || '', text: (b.getAttribute('aria-label') || b.textContent || '').trim().slice(0, 40) }))
  }, rootSelector)
}

module.exports = { CONTROL_HEIGHTS, measureInspector, checkInspector, assertInspector, unclassedButtons }
