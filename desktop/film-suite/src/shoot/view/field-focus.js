// Lane p13-vid (GEM-054; reference: Finder / Resolve "Show in ..." select the item): a failed job's Show model /
// Open settings lands on the Video page with the field focused (request from shared/jobs/job-state.js).
import { onFieldFocus, peekFieldFocus, takeFieldFocus } from "../../shared/jobs/job-state.js";
import { useEffect } from "../../shared/util/react.js";

function useFieldFocusLanding(frameRef, setDockTab, setSheet) {
  // Lane p13-vid (GEM-054; reference: Finder / Resolve "Show in ..." select the item): a failed job's Show model /
  // Open settings lands here with the field focused: the Shot tab, then the model menu, or the Generation section
  // opened and its first setting focused. Each step waits for the next painted frame, never for time.
  useEffect(() => {
    let raf = 0
    const land = request => {
      if (!request || request.module !== 'shoot') return
      const req = takeFieldFocus('shoot', request.seq); if (!req) return
      setDockTab('shot')
      let frames = 0
      const tick = () => {
        frames += 1
        const root = frameRef.current
        const visible = el => Boolean(el && el.offsetParent !== null)
        if (req.kind === 'model') {
          const sel = root && root.querySelector('[data-testid="fsh-target"]')
          if (visible(sel)) { sel.focus(); root.dataset.fieldFocus = 'model'; return }
          if (sel && !visible(sel) && frames === 2) setSheet('controls')
        } else {
          const sec = root && root.querySelector('[data-testid="fsh-sec-generation"]')
          const head = sec && sec.querySelector('button[aria-expanded]')
          if (head && head.getAttribute('aria-expanded') === 'false') head.click()
          const field = sec && sec.querySelector('[data-testid^="fsh-ctl-"]')
          if (visible(field)) { field.focus(); root.dataset.fieldFocus = 'settings'; return }
          if (sec && !visible(sec) && frames === 2) setSheet('controls')
        }
        if (frames < 120) raf = requestAnimationFrame(tick)
      }
      raf = requestAnimationFrame(tick)
    }
    land(peekFieldFocus())
    const off = onFieldFocus(land)
    return () => { off(); cancelAnimationFrame(raf) }
  }, [])
}

export { useFieldFocusLanding };
