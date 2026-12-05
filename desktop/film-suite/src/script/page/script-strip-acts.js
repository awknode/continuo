// The strip's act labels (lane p5e-frm, script decision 17, SCR-070): an act label never shortens to two letters.
// STRIP_ACT_GAP mirrors script-write.js (the space between act groups).
const STRIP_ACT_GAP = 12

/** Lays out the strip's act labels (absolute inside their group). A label starts above its own cells, or right after
 *  the previous label when that one runs over; it keeps its full name while it ends before the next label must start.
 *  A collision = a label that would leave no foothold for the next one above that act's cells: the shorter name yields
 *  (ellipsis, full name as tooltip). Runs after every layout, writes styles only (no state, no render loop). */
// The natural width is the fractional box width rounded up: scrollWidth rounds to whole pixels, so a 28.3 px name
// measured 28 and drew "AKT…" in the real app (its font gives fractional widths; the harness font happened not to).
function placeActLabels(strip) {
  const groups = [...strip.querySelectorAll('.fss2-strip-act')]
  const labels = groups.map(g => g.querySelector('.fss2-strip-actl'))
  for (const l of labels) { l.style.left = '0px'; l.style.maxWidth = 'none' }
  const box = groups.map((g, i) => ({ left: g.offsetLeft, right: g.offsetLeft + g.offsetWidth, natural: labels[i].textContent.trim() ? Math.ceil(labels[i].getBoundingClientRect().width) : 0 }))
  const end = box.length ? Math.max(box[box.length - 1].right, strip.clientWidth - parseFloat(getComputedStyle(strip).paddingRight || '0')) : 0
  const FOOT = 16, SEP = 8
  const x = box.map(b => b.left), w = box.map(b => b.natural)
  for (let i = 0; i < box.length; i++) {
    const b = box[i], next = box[i + 1]
    if (i > 0 && box[i - 1].natural) x[i] = Math.max(b.left, x[i - 1] + w[i - 1] + SEP)
    // A label pushed past its own cells (the previous, longer one runs over them) yields: it ends at its cells' gap.
    if (x[i] > b.left) w[i] = Math.min(w[i], Math.max(FOOT, b.right + STRIP_ACT_GAP - SEP - x[i]))
    if (next && b.natural) {
      const foothold = Math.max(next.left, next.right - FOOT)
      // Collision: the full name ends after the next act's last foothold; the shorter one of the two yields.
      if (x[i] + w[i] + SEP > foothold && w[i] <= next.natural) w[i] = Math.max(0, next.left - SEP - x[i])
    }
    if (x[i] + w[i] > end) w[i] = Math.max(0, end - x[i])
    labels[i].style.left = (x[i] - b.left) + 'px'
    labels[i].style.maxWidth = w[i] + 'px'
  }
}

export { placeActLabels }
