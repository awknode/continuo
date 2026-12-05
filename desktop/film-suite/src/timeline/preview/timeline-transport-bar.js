// The transport under the viewer (board E5-A, E7-resolve; lane w10-cut item 1): timecode left, the five
// buttons centred on the viewer (go to start, step back, play/pause, step forward, go to end), `end` right.
// One component for the Cut page and Deliver's mid column; the keys stay the module's (Space J K L ← → Home End).
import { jsx, jsxs } from "react/jsx-runtime";
import { FwButton } from "../../shared/ui/primitives/slider.js";
import { formatTimecode } from "../view/timeline-model.js";

const TRANSPORT_CSS = `
.tlt{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:8px;flex:0 0 auto;min-width:0;height:var(--fw-bar-h,2.25rem);padding:0 8px;border-top:1px solid var(--fw-line);background:var(--fw-s2);box-sizing:border-box}
.tlt-tc{justify-self:start;font:600 var(--fw-fs-title,.875rem)/1 var(--fw-font,inherit);font-variant-numeric:tabular-nums;color:var(--fw-t1);white-space:nowrap}
.tlt-btns{display:flex;gap:2px}
.tlt-btns .fw-btn{width:28px;min-height:var(--fw-ctl-h,1.75rem);padding:0}
.tlt-end{justify-self:end;min-width:0;display:flex;align-items:center;gap:6px;color:var(--fw-t2);font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden}
`

/**
 * `transport` (useTimelineTransport), `model`, `from` / `to` = the frames Go to start / end land on
 * (Deliver: the render range), `end` = what stands at the right, `testid` for the row.
 */
function TransportBar({ transport, model, from = 0, to = null, end = null, testid = 'tl-transport', tcTestid, playTestid }) {
  const playing = Boolean(transport.speed)
  const last = to === null ? Math.max(0, model.total - 1) : to
  const step = d => { transport.pause(); transport.seek(transport.frame + d) }
  return jsxs('div', { className: 'tlt', 'data-testid': testid, children: [
    jsx('span', { className: 'tlt-tc', 'data-testid': tcTestid, title: 'Playhead timecode', children: formatTimecode(model.startTc + transport.frame, model.rate) }, 'tc'),
    jsxs('div', { className: 'tlt-btns', role: 'group', 'aria-label': 'Transport', 'data-testid': 'tl-transport-btns', children: [
      jsx(FwButton, { variant: 'ghost', icon: 'stepb', 'aria-label': 'Go to start', title: 'Go to start (Home)', onClick: () => { transport.pause(); transport.seek(from) } }, 'a'),
      jsx(FwButton, { variant: 'ghost', icon: 'chev-l', 'aria-label': 'Step back', title: 'Step back one frame (←)', onClick: () => step(-1) }, 'b'),
      jsx(FwButton, { variant: 'ghost', icon: playing ? 'pause' : 'play', 'data-testid': playTestid || testid + '-play', 'aria-label': playing ? 'Pause' : 'Play', title: playing ? 'Pause (Space or K)' : 'Play (Space or L)', onClick: () => (playing ? transport.pause() : transport.play(1)) }, 'p'),
      jsx(FwButton, { variant: 'ghost', icon: 'chev-r', 'aria-label': 'Step forward', title: 'Step forward one frame (→)', onClick: () => step(1) }, 'c'),
      jsx(FwButton, { variant: 'ghost', icon: 'stepf', 'aria-label': 'Go to end', title: 'Go to end (End)', onClick: () => { transport.pause(); transport.seek(last) } }, 'd')
    ] }, 'btns'),
    jsx('div', { className: 'tlt-end', children: end }, 'end')
  ] })
}

export { TRANSPORT_CSS, TransportBar }
