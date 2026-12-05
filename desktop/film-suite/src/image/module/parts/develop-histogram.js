// The histogram above the Adjust panel (like Lightroom's): the red, green and blue counts of the
// picture as shown (the render, or the Original at neutral / in Before), with the clipping marks
// at its top corners. Sampled at HIST_EDGE px on the long side (point sampling, so clipped pixels
// stay clipped); counts of 8-bit encoded values.
const HIST_EDGE = 320
let scratch = null

function count(data, stride) {
  const r = new Uint32Array(256), g = new Uint32Array(256), b = new Uint32Array(256)
  let n = 0, low = 0, high = 0, sum = 0, lowCh = 0, highCh = 0
  for (let i = 0; i < data.length; i += stride) {
    const R = data[i], G = data[i + 1], B = data[i + 2]
    r[R]++; g[G]++; b[B]++; n++; sum += R + G + B
    if (R === 0 || G === 0 || B === 0) { low++; lowCh |= (R === 0 ? 4 : 0) | (G === 0 ? 2 : 0) | (B === 0 ? 1 : 0) }
    if (R === 255 || G === 255 || B === 255) { high++; highCh |= (R === 255 ? 4 : 0) | (G === 255 ? 2 : 0) | (B === 255 ? 1 : 0) }
  }
  return { r, g, b, n, lowCh, highCh, mean: n ? sum / (3 * n) : 0, low: n ? (low / n) * 100 : 0, high: n ? (high / n) * 100 : 0 }
}

// From the GL canvas (preserveDrawingBuffer) after a render.
export function histogramOfCanvas(canvas, w, h) {
  const s = Math.min(1, HIST_EDGE / Math.max(w, h)), sw = Math.max(1, Math.round(w * s)), sh = Math.max(1, Math.round(h * s))
  if (!scratch) scratch = document.createElement('canvas')
  scratch.width = sw; scratch.height = sh
  const g = scratch.getContext('2d', { willReadFrequently: true })
  g.imageSmoothingEnabled = false; g.drawImage(canvas, 0, 0, sw, sh)
  return count(g.getImageData(0, 0, sw, sh).data, 4)
}

// From the Original's RGBA pixels (row-major), every k-th pixel in both directions.
export function histogramOfPixels(px, w, h) {
  const k = Math.max(1, Math.ceil(Math.max(w, h) / HIST_EDGE)), cols = Math.ceil(w / k), rows = Math.ceil(h / k)
  const out = new Uint8Array(cols * rows * 4)
  let o = 0
  for (let y = 0; y < h; y += k) for (let x = 0; x < w; x += k) { const i = (y * w + x) * 4; out[o] = px[i]; out[o + 1] = px[i + 1]; out[o + 2] = px[i + 2]; o += 4 }
  return count(out.subarray(0, o), 4)
}

const CHANNELS = [['r', 'rgba(214,72,72,0.8)'], ['g', 'rgba(72,180,88,0.8)'], ['b', 'rgba(72,112,230,0.8)']]
export function paintHistogram(el, H) {
  const dpr = window.devicePixelRatio || 1, w = Math.max(1, Math.round(el.clientWidth * dpr)), h = Math.max(1, Math.round(el.clientHeight * dpr))
  if (el.width !== w) el.width = w
  if (el.height !== h) el.height = h
  const g = el.getContext('2d')
  g.clearRect(0, 0, w, h)
  g.strokeStyle = 'rgba(255,255,255,0.06)'; g.lineWidth = 1
  g.beginPath(); for (let q = 1; q < 4; q++) { const x = Math.round(q * w / 4) + 0.5; g.moveTo(x, 0); g.lineTo(x, h) } g.stroke()
  if (!H) return
  // Scale to the 99.5th percentile of the bins, so one spike (a clipped end) does not flatten the rest.
  const all = Array.from(H.r).concat(Array.from(H.g), Array.from(H.b)).sort((a, b) => a - b)
  const top = Math.max(1, all[Math.floor((all.length - 1) * 0.995)]), room = h - 4 * dpr
  g.globalCompositeOperation = 'lighter'
  for (const [ch, col] of CHANNELS) {
    const bins = H[ch]
    g.fillStyle = col; g.beginPath(); g.moveTo(0, h)
    for (let i = 0; i < 256; i++) g.lineTo(((i + 0.5) / 256) * w, h - Math.min(1, bins[i] / top) * room)
    g.lineTo(w, h); g.closePath(); g.fill()
  }
  g.globalCompositeOperation = 'source-over'
  // Clipping marks: lit when any pixel has a channel at 0 (left) or 255 (right).
  const t = 8 * dpr, m = 8 * dpr
  const chCol = m => `rgb(${m & 4 ? 242 : 70},${m & 2 ? 242 : 70},${m & 1 ? 242 : 70})`
  const tri = (x0, dir, lit) => { g.fillStyle = lit ? chCol(lit) : 'rgba(255,255,255,0.18)'; g.beginPath(); g.moveTo(x0, m); g.lineTo(x0 + dir * t, m); g.lineTo(x0, m + t); g.closePath(); g.fill() }
  tri(m, 1, H.low > 0 ? H.lowCh : 0); tri(w - m, -1, H.high > 0 ? H.highCh : 0)
}
