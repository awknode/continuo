// Lane w16-tv (source-size cap): the waveform canvas and its envelope, split out of music-bridge-snapshot.js with the
// original text unchanged; music-bridge-snapshot.js imports and re-exports them.
import React from "react";
import { useEffect, useRef } from "../../shared/util/react.js";
import { jsx } from "react/jsx-runtime";
import { musicInkLuminance, useThemeKey } from "./use-theme-key.js";

// One value per pixel column. Zoomed past the data rate the buckets are
// interpolated (no stair steps); zoomed out the min/max over the column is kept.
function musicProEnvelope(peaks, rate, viewStart, viewEnd, columns) {
  const count = Array.isArray(peaks) ? peaks.length : 0
  const out = []
  if (!count || !(rate > 0) || !(columns > 0) || viewEnd <= viewStart) return out
  const span = viewEnd - viewStart
  const read = index => {
    const point = peaks[Math.min(count - 1, Math.max(0, index))]
    const low = Array.isArray(point) ? Number(point[0]) : 0
    const high = Array.isArray(point) ? Number(point[1]) : 0
    return [Number.isFinite(low) ? low : 0, Number.isFinite(high) ? high : 0]
  }
  for (let column = 0; column < columns; column += 1) {
    const t0 = viewStart + (column / columns) * span
    const t1 = viewStart + ((column + 1) / columns) * span
    const centre = (t0 + t1) / 2
    if (centre < 0 || centre * rate > count) {
      out.push(null)
      continue
    }
    const b0 = t0 * rate
    const b1 = t1 * rate
    if (b1 - b0 <= 1) {
      const position = centre * rate - 0.5
      const index = Math.floor(position)
      const weight = position - index
      const first = read(index)
      const second = read(index + 1)
      const low = first[0] + (second[0] - first[0]) * weight, high = first[1] + (second[1] - first[1]) * weight
      out.push([low, high, Math.max(0, (high - low) / 2)])
    } else {
      let low = 1
      let high = -1
      let sum = 0
      let n = 0
      for (let index = Math.max(0, Math.floor(b0)); index <= Math.min(count - 1, Math.ceil(b1) - 1); index += 1) {
        const value = read(index)
        low = Math.min(low, value[0])
        high = Math.max(high, value[1])
        sum += Math.max(0, (value[1] - value[0]) / 2)
        n += 1
      }
      // w20-song AUD-015: [low, high, mean level] -- the mean of the buckets' half range is the body Audacity draws
      // dark inside the light peak outline, so a quiet part with loud clicks no longer reads as a full-height band.
      out.push(high < low ? null : [low, high, n ? sum / n : 0])
    }
  }
  return out
}

// w25-audio2 item 1 (board 2; Audition / RX vertical scale): `fill` = the half height amplitude 1 reaches, as a share of
// the canvas height (0.4 before; the Audio page passes the song's own peak gain so its loudest point reaches the edge).
const MusicProCanvas = React.memo(function MusicProCanvas({ peaks, rate, viewStart, viewEnd, width, height, fill = 0.4 }) {
  const ref = useRef(null)
  // fs-music5: redraw when the theme changes (the ink is read from CSS at draw time).
  const themeKey = useThemeKey()
  useEffect(() => {
    const canvas = ref.current
    if (!canvas || !width || !height) return
    const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1))
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(height * dpr)
    canvas.style.width = `${width}px`
    canvas.style.height = `${height}px`
    const context = canvas.getContext('2d')
    if (!context) return
    context.setTransform(1, 0, 0, 1, 0, 0)
    context.clearRect(0, 0, canvas.width, canvas.height)
    const styles = getComputedStyle(canvas)
    const ink = styles.color
    const columns = canvas.width
    const envelope = musicProEnvelope(peaks, rate, viewStart, viewEnd, columns)
    const mid = canvas.height / 2
    const half = canvas.height * fill
    context.strokeStyle = ink
    context.globalAlpha = 0.25
    context.lineWidth = 1
    context.beginPath()
    context.moveTo(0, Math.round(mid) + 0.5)
    context.lineTo(canvas.width, Math.round(mid) + 0.5)
    context.stroke()
    const top = []
    const bottom = []
    const bodyTop = []
    const bodyBottom = []
    envelope.forEach((value, column) => {
      if (!value) return
      const x = column + 0.5
      const high = Math.max(-1, Math.min(1, value[1]))
      const low = Math.max(-1, Math.min(1, value[0]))
      let y1 = mid - high * half
      let y2 = mid - low * half
      if (y2 - y1 < 1) {
        y1 -= 0.5
        y2 += 0.5
      }
      top.push([x, y1])
      bottom.push([x, y2])
      const level = Math.max(0, Math.min(1, Number(value[2]) || 0))
      const centre = (y1 + y2) / 2
      const reach = Math.max(0.5, Math.min((y2 - y1) / 2, level * half))
      bodyTop.push([x, centre - reach])
      bodyBottom.push([x, centre + reach])
    })
    if (!top.length) return
    context.beginPath()
    top.forEach(([x, y], index) => (index ? context.lineTo(x, y) : context.moveTo(x, y)))
    for (let index = bottom.length - 1; index >= 0; index -= 1) context.lineTo(bottom[index][0], bottom[index][1])
    context.closePath()
    context.fillStyle = ink
    // fs-music5: dark ink (a light theme) on a pale lane needs a denser body to reach 3:1; light ink (dark theme) keeps 0.5.
    // w20-song AUD-015 (Audacity: peak outline light, mean level dark inside): the peak hull is drawn light, the mean
    // level body in the dense ink, so loudness changes read as the body's height.
    const inkLum = musicInkLuminance(ink)
    const dense = inkLum !== null && inkLum < 0.2 ? 0.85 : 0.6
    context.globalAlpha = dense * 0.35
    context.fill()
    context.globalAlpha = dense
    context.beginPath()
    bodyTop.forEach(([x, y], index) => (index ? context.lineTo(x, y) : context.moveTo(x, y)))
    for (let index = bodyBottom.length - 1; index >= 0; index -= 1) context.lineTo(bodyBottom[index][0], bodyBottom[index][1])
    context.closePath()
    context.fill()
    context.globalAlpha = 1
  }, [peaks, rate, viewStart, viewEnd, width, height, fill, themeKey])
  return jsx('canvas', { ref, className: 'mpro-canvas', 'aria-hidden': 'true', 'data-testid': 'mpro-canvas', 'data-theme-key': themeKey })
})

export { MusicProCanvas, musicProEnvelope }
