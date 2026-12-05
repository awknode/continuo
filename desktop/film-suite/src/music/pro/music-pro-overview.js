// Lane w25-audio2 (source-size cap): the overview strip, moved out of music-bridge-snapshot.js unchanged (it re-exports it).
import { useEffect, useRef, useState } from "../../shared/util/react.js";
import { formatMusicTime, musicTransportOverviewStep } from "../transport/format-music-time.js";
import { MusicProCanvas } from "./music-pro-canvas.js";
import { jsx, jsxs } from "react/jsx-runtime";

function MusicProOverview({ duration, peaks, rate, viewStart, viewEnd, playhead, onViewCenter, zoom = 1, maxZoom = 1, onZoom = null, height = 44, fill = 0.4 }) {
  const hostRef = useRef(null)
  const dragging = useRef(false)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const host = hostRef.current
    if (!host) return undefined
    const measure = () => setWidth(Math.max(1, Math.round(host.getBoundingClientRect().width)))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(host)
    return () => observer.disconnect()
  }, [])
  const move = event => {
    if (!dragging.current) return
    const box = hostRef.current.getBoundingClientRect()
    if (!box.width) return
    onViewCenter(Math.min(duration, Math.max(0, ((event.clientX - box.left) / box.width) * duration)))
  }
  const left = (viewStart / duration) * 100
  const right = (viewEnd / duration) * 100
  return jsxs('div', {
    className: 'mpro-ov', ref: hostRef, role: 'slider', tabIndex: 0, 'data-testid': 'mpro-overview', 'aria-label': 'Visible range',
    'aria-valuemin': 0, 'aria-valuemax': duration, 'aria-valuenow': (viewStart + viewEnd) / 2, 'aria-valuetext': `${formatMusicTime(viewStart, true)} to ${formatMusicTime(viewEnd, true)}`,
    title: 'Whole song',
    onWheel: onZoom ? event => { if (!event.deltaY) return; const next = Math.max(1, Math.min(Math.max(1, maxZoom), zoom * (event.deltaY < 0 ? 1.25 : 0.8))); if (next !== zoom) { const box = hostRef.current.getBoundingClientRect(); onZoom(next); if (box.width) onViewCenter(Math.min(duration, Math.max(0, ((event.clientX - box.left) / box.width) * duration))) } } : undefined,
    onKeyDown: event => {
      const next = musicTransportOverviewStep((viewStart + viewEnd) / 2, event.key, event.shiftKey, viewEnd - viewStart, duration)
      if (next === null) return
      event.preventDefault()
      onViewCenter(next)
    },
    onPointerDown: event => { dragging.current = true; event.currentTarget.setPointerCapture?.(event.pointerId); move(event) },
    onPointerMove: move,
    onPointerUp: event => { dragging.current = false; event.currentTarget.releasePointerCapture?.(event.pointerId) },
    onPointerCancel: () => { dragging.current = false },
    children: [
      jsx(MusicProCanvas, { peaks, rate, viewStart: 0, viewEnd: duration, width, height, fill }, 'cv'),
      jsx('div', { className: 'mpro-ov-dim', style: { left: 0, width: `${left}%` } }, 'dl'),
      jsx('div', { className: 'mpro-ov-dim', style: { left: `${right}%`, right: 0 } }, 'dr'),
      jsx('div', { className: 'mpro-ov-win', 'data-testid': 'mpro-ov-window', style: { left: `${left}%`, width: `${Math.max(0.5, right - left)}%` } }, 'w'),
      Number.isFinite(playhead) && playhead >= 0 && playhead <= duration ? jsx('div', { className: 'mpro-ov-ph', style: { left: `${(playhead / duration) * 100}%` } }, 'p') : null
    ]
  })
}

export { MusicProOverview }
