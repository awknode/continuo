// w35-ui item 2 (critic run 3 #2, P1): the Script bar clips (overflow hidden), so an open File / View menu was cut off
// at the bar's edge and the pointer landed on the screenplay or the inspector under it (measured by hit-test). Every
// open popover in the bar is placed fixed under its button (its right edge; .fss2-pop-left: its left edge), outside
// every clip; it follows a resize. W35Crit 2 measures the real hit-test.
import { useLayoutEffect, useRef } from "../../shared/util/react.js";

function placeBarPopovers(bar) {
  for (const pop of bar.querySelectorAll('.fss2-pop')) {
    const anchor = pop.parentElement && pop.parentElement.querySelector('button')
    if (!anchor) continue
    const r = anchor.getBoundingClientRect()
    pop.style.position = 'fixed'
    pop.style.top = `${Math.round(r.bottom + 4)}px`
    pop.style.zIndex = '40'
    if (pop.classList.contains('fss2-pop-left')) { pop.style.left = `${Math.round(r.left)}px`; pop.style.right = 'auto' }
    else { pop.style.right = `${Math.round(document.documentElement.clientWidth - r.right)}px`; pop.style.left = 'auto' }
  }
}

function useBarPopovers() {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const bar = ref.current
    if (!bar) return undefined
    const place = () => placeBarPopovers(bar)
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  })
  return ref
}

export { placeBarPopovers, useBarPopovers };
