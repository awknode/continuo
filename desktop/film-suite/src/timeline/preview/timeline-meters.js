// Peak meters of the preview mix (lane fs-a3): one bar per sound track A1-A3 and the master, dBFS
// (-60..0), with a 1.5 s peak hold, beside the program monitor. Visible while the cut has sound
// tracks; the bars move while playing. Drawn on one small canvas per frame (rAF), never through
// React per frame; the levels come from the mix's AnalyserNodes.
import { useEffect, useRef } from "../../shared/util/react.js";
import { jsx, jsxs } from "react/jsx-runtime";

const FLOOR = -60
const HOLD_MS = 1500
const BAR = 8, GAP = 2

const pos = db => (Number.isFinite(db) ? Math.max(0, Math.min(1, (db - FLOOR) / -FLOOR)) : 0)

function SoundMeters({ engineRef, tracks }) {
  const canvasRef = useRef(null)
  const holdRef = useRef({})
  const ids = [...tracks.map(t => t.id), 'master']
  const width = ids.length * (BAR + GAP) + GAP + 3
  useEffect(() => {
    let raf = 0
    const draw = () => {
      raf = requestAnimationFrame(draw)
      const c = canvasRef.current
      const engine = engineRef.current
      if (!c) return
      const levels = engine && engine.mix && engine.playing ? engine.mix.levels() : null
      const g = c.getContext('2d'), h = c.clientHeight, dpr = window.devicePixelRatio || 1
      if (c.height !== Math.round(h * dpr)) { c.height = Math.round(h * dpr); c.width = Math.round(width * dpr) }
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      const cs = getComputedStyle(c)
      g.clearRect(0, 0, width, h)
      const now = performance.now()
      const out = {}
      ids.forEach((id, i) => {
        const x = GAP + i * (BAR + GAP) + (id === 'master' ? 3 : 0)
        const db = levels ? levels[id] : -Infinity
        const hold = holdRef.current[id] || { db: -Infinity, at: 0 }
        if (db >= hold.db || now - hold.at > HOLD_MS) holdRef.current[id] = { db, at: now }
        const peak = holdRef.current[id]
        g.fillStyle = cs.getPropertyValue('--tlm-bg') || '#222'; g.fillRect(x, 0, BAR, h)
        const y = Math.round(h * (1 - pos(db)))
        g.fillStyle = db > -1 ? (cs.getPropertyValue('--tlm-over') || '#e75e78') : db > -9 ? (cs.getPropertyValue('--tlm-hot') || '#c08532') : (cs.getPropertyValue('--tlm-ok') || '#55a583')
        if (y < h) g.fillRect(x, y, BAR, h - y)
        if (Number.isFinite(peak.db)) { g.fillStyle = cs.getPropertyValue('--tlm-hold') || '#eee'; g.fillRect(x, Math.round(h * (1 - pos(peak.db))), BAR, 2) }
        out[id] = { db: Number.isFinite(db) ? Math.round(db * 10) / 10 : null, hold: Number.isFinite(peak.db) ? Math.round(peak.db * 10) / 10 : null }
      })
      // Test / agent-inspection hook: what each bar shows now.
      c.dataset.levels = JSON.stringify(out)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [ids.join('|')])
  return jsxs('div', { className: 'tlv-meters', 'data-testid': 'tl-meters', role: 'img', 'aria-label': `Levels: ${ids.map(i => (i === 'master' ? 'master' : i)).join(', ')} (dBFS, peak hold)`,
    title: `Peak meters ${ids.filter(i => i !== 'master').join(' / ')} and master, dBFS with peak hold`, children: [
    jsx('canvas', { ref: canvasRef, className: 'tlv-meters-c', 'data-testid': 'tl-meters-canvas', style: { width: width + 'px' } }, 'c'),
    jsx('span', { className: 'tlv-meters-l', 'aria-hidden': 'true', children: ids.map(i => jsx('span', { style: { width: BAR + 'px', marginLeft: (i === 'master' ? GAP + 3 : GAP) + 'px' }, children: i === 'master' ? 'M' : i.slice(1) }, i)) }, 'l')
  ] })
}

const METER_CSS = `
.tlv-meters{position:absolute;right:6px;top:6px;bottom:6px;z-index:2;display:flex;flex-direction:column;gap:2px;padding:4px 3px 2px;box-sizing:border-box;background:color-mix(in srgb,var(--fw-s0) 82%,transparent);border-radius:var(--fw-r1);
  --tlm-bg:color-mix(in srgb,var(--ui-base,#e9e7e4) 10%,var(--ui-bg-chrome,#15171a));--tlm-ok:var(--ui-green,#55a583);--tlm-hot:var(--ui-yellow,#c08532);--tlm-over:var(--ui-red,#e75e78);--tlm-hold:var(--ui-text-primary,#eee)}
.tlv-monitor.has-meters{padding-right:52px;box-sizing:border-box}
.tlv-meters-c{flex:1 1 auto;min-height:0;display:block}
.tlv-meters-l{display:flex;color:var(--fw-t3);font-size:var(--fw-fs,.75rem);line-height:1;text-align:center}
.tlv-meters-l span{display:inline-block;flex:none;overflow:visible}
`

export { METER_CSS, SoundMeters }
