// Spatial planes on the CPU (built once per picture, uploaded as textures): Gaussian as three box
// passes, Box/Bilinear resampling, separable median and the (fast) guided filter of He & Sun.
// Ported from LightCraft raster/src/{blur,resample}.rs and pipeline/src/local.rs (see README).
const MAX_SIGMA = 65536
const roundAway = x => (x < 0 ? -Math.round(-x) : Math.round(x))

export function boxRadii(sigma) {
  const s = Number.isNaN(sigma) ? 0 : Math.min(MAX_SIGMA, Math.max(0, sigma)), n = 3
  let wl = Math.floor(Math.sqrt(12 * s * s / n + 1))
  if (wl % 2 === 0) wl -= 1
  const wu = wl + 2, m = roundAway((12 * s * s - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4))
  return [0, 1, 2].map(i => Math.max(0, Math.trunc(((i < m ? wl : wu) - 1) / 2)))
}

// The standard deviation three box passes for `sigma` actually make (LightCraft blur.rs box_sigma).
export function boxSigma(sigma) {
  if (Number.isNaN(sigma) || sigma <= 0.3) return 0
  return Math.sqrt(boxRadii(sigma).reduce((s, r) => s + ((2 * r + 1) ** 2 - 1) / 12, 0))
}

// One clamped-edge box pass along a line of `n` samples at `stride`, in place via `tmp`.
function boxLine(a, off, n, stride, r, tmp) {
  if (r === 0 || n === 0) return
  for (let i = 0; i < n; i++) tmp[i] = a[off + i * stride]
  const last = n - 1, inv = 1 / (2 * r + 1)
  let acc = 0
  for (let i = 0; i <= 2 * r; i++) acc += tmp[Math.min(Math.max(i - r, 0), last)]
  for (let x = 0; x < n; x++) {
    a[off + x * stride] = acc * inv
    acc += tmp[Math.min(x + r + 1, last)] - tmp[Math.max(x - r, 0)]
  }
}

// boxLine down every column at once, row by row (cache-friendly; per column the same operations in
// the same order, so the result is bit-identical to boxLine(a, x, h, w, r)).
function boxColumns(a, w, h, r, src, acc) {
  if (r === 0 || h === 0) return
  src.set(a)
  const last = h - 1, inv = 1 / (2 * r + 1)
  acc.fill(0)
  for (let i = 0; i <= 2 * r; i++) { const o = Math.min(Math.max(i - r, 0), last) * w; for (let x = 0; x < w; x++) acc[x] += src[o + x] }
  for (let y = 0; y < h; y++) {
    const o = y * w, add = Math.min(y + r + 1, last) * w, sub = Math.max(y - r, 0) * w
    for (let x = 0; x < w; x++) { a[o + x] = acc[x] * inv; acc[x] += src[add + x] - src[sub + x] }
  }
}

export function gaussian(p, w, h, sigma) {
  const out = Float32Array.from(p)
  if (Number.isNaN(sigma) || sigma <= 0.3 || !w || !h) return out
  const radii = boxRadii(Math.min(sigma, Math.max(w, h) * 2)), tmp = new Float64Array(Math.max(w, h))
  for (let y = 0; y < h; y++) for (const r of radii) boxLine(out, y * w, w, 1, r, tmp)
  const src = new Float32Array(out.length), acc = new Float64Array(w)
  for (const r of radii) boxColumns(out, w, h, r, src, acc)
  return out
}

// Per destination sample: [first source index, normalised weights] (resize; also the GPU tables).
export function weights(src, dst, filter) {
  const scale = src / dst, fscale = Math.max(scale, 1), support = (filter === 'box' ? 0.5 : 1) * fscale
  const ev = filter === 'box' ? x => (Math.abs(x) <= 0.5 ? 1 : 0) : x => Math.max(1 - Math.abs(x), 0)
  const out = []
  for (let i = 0; i < dst; i++) {
    const c = (i + 0.5) * scale, lo = Math.max(Math.floor(c - support), 0), hi = Math.min(Math.ceil(c + support), src)
    const ws = []
    for (let j = lo; j < hi; j++) ws.push(ev((j + 0.5 - c) / fscale))
    const sum = ws.reduce((s, v) => s + v, 0)
    out.push([lo, Math.abs(sum) > 1e-8 ? ws.map(v => v / sum) : ws.map(() => 1 / ws.length)])
  }
  return out
}

export function resize(p, w, h, nw, nh, filter) {
  if (w === nw && h === nh) return Float32Array.from(p)
  const wx = weights(w, nw, filter), wy = weights(h, nh, filter), tmp = new Float32Array(nw * h), out = new Float32Array(nw * nh)
  for (let y = 0; y < h; y++) for (let x = 0; x < nw; x++) { const [lo, ws] = wx[x]; let a = 0; for (let k = 0; k < ws.length; k++) a += p[y * w + lo + k] * ws[k]; tmp[y * nw + x] = a }
  for (let y = 0; y < nh; y++) { const [lo, ws] = wy[y]; for (let x = 0; x < nw; x++) { let a = 0; for (let k = 0; k < ws.length; k++) a += tmp[(lo + k) * nw + x] * ws[k]; out[y * nw + x] = a } }
  return out
}

// Separable median: (2r+1) taps along rows, then along columns (clamped edges). A sorted sliding
// window: each step removes the leaving sample and inserts the arriving one (O(r) per pixel).
export function medianHV(p, w, h, r) {
  if (!r) return Float32Array.from(p)
  const k = 2 * r + 1, win = new Float64Array(k)
  const remove = v => { let i = 0; while (win[i] !== v) i++; win.copyWithin(i, i + 1, k) }
  const insert = (v, n) => { let i = n; while (i > 0 && win[i - 1] > v) { win[i] = win[i - 1]; i-- } win[i] = v }
  const pass = (src, n, lines, step, stride) => {
    const out = new Float32Array(src.length), at = (off, x) => src[off + Math.min(Math.max(x, 0), n - 1) * step]
    for (let l = 0; l < lines; l++) {
      const off = l * stride
      for (let j = 0; j < k; j++) insert(at(off, j - r), j)
      for (let x = 0; x < n; x++) {
        out[off + x * step] = win[r]
        if (x + 1 < n) { remove(at(off, x - r)); insert(at(off, x + r + 1), k - 1) }
      }
    }
    return out
  }
  return pass(pass(p, w, h, 1, w), h, w, w, 1)
}

function guidedCoeffs(p, w, h, sigma, eps) {
  const mean = gaussian(p, w, h, sigma), corr = gaussian(p.map(v => v * v), w, h, sigma)
  const a = new Float32Array(p.length), b = new Float32Array(p.length)
  for (let i = 0; i < p.length; i++) { const v = Math.max(corr[i] - mean[i] * mean[i], 0); a[i] = v / (v + eps); b[i] = mean[i] - a[i] * mean[i] }
  return [gaussian(a, w, h, sigma), gaussian(b, w, h, sigma)]
}

// Guided filter of `p` by itself at full resolution (noise reduction's small radii).
export function guided(p, w, h, sigma, eps) {
  const [ma, mb] = guidedCoeffs(p, w, h, sigma, eps), q = new Float32Array(p.length)
  for (let i = 0; i < q.length; i++) q[i] = ma[i] * p[i] + mb[i]
  return q
}

export function guidedFast(p, w, h, sigma, eps) {
  const s = Math.min(16, Math.max(1, Math.floor(sigma / 3)))
  let ma, mb
  if (s <= 1) [ma, mb] = guidedCoeffs(p, w, h, sigma, eps)
  else {
    const lw = Math.max(1, Math.ceil(w / s)), lh = Math.max(1, Math.ceil(h / s))
    const [a, b] = guidedCoeffs(resize(p, w, h, lw, lh, 'box'), lw, lh, sigma / s, eps)
    ma = resize(a, lw, lh, w, h, 'bilinear'); mb = resize(b, lw, lh, w, h, 'bilinear')
  }
  const q = new Float32Array(p.length)
  for (let i = 0; i < q.length; i++) q[i] = ma[i] * p[i] + mb[i]
  return q
}

// Edge-aware base: the fast guided filter of a fine median (detail px) of `l`.
export const edgeAwareBase = (l, w, h, sigma, detail, eps) => guidedFast(detail ? medianHV(l, w, h, detail) : l, w, h, sigma, eps)

// Exact squared Euclidean distance (px) from every pixel to the nearest pixel with hit[i] = 1
// (Felzenszwalb & Huttenlocher 2012, two 1-D passes). No hit anywhere: 1e20.
export function distance2(hit, w, h) {
  const INF = 1e20, n = Math.max(w, h), grid = new Float64Array(w * h)
  for (let i = 0; i < grid.length; i++) grid[i] = hit[i] ? 0 : INF
  const f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1)
  const pass = len => {
    let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF
    for (let q = 1; q < len; q++) {
      let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k])
      while (s <= z[k]) { k--; s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]) }
      k++; v[k] = q; z[k] = s; z[k + 1] = INF
    }
    k = 0
    for (let q = 0; q < len; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) * (q - v[k]) + f[v[k]] }
  }
  for (let x = 0; x < w; x++) { for (let y = 0; y < h; y++) f[y] = grid[y * w + x]; pass(h); for (let y = 0; y < h; y++) grid[y * w + x] = d[y] }
  for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) f[x] = grid[y * w + x]; pass(w); for (let x = 0; x < w; x++) grid[y * w + x] = d[x] }
  return grid
}
// Moves the 0.5 outline of a weight plane out (px > 0) or in (px < 0) by an exact distance; the new
// outline is antialiased over one pixel (soften it with Edge). Signed distance to the outline, +inside.
export function growPlane(p, w, h, px) {
  if (!px) return p
  const n = w * h, inside = new Uint8Array(n), outside = new Uint8Array(n)
  for (let i = 0; i < n; i++) { const on = p[i] >= 0.5; inside[i] = on ? 1 : 0; outside[i] = on ? 0 : 1 }
  const toIn = distance2(inside, w, h), toOut = distance2(outside, w, h), out = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const sd = inside[i] ? Math.sqrt(toOut[i]) - 0.5 : 0.5 - Math.sqrt(toIn[i])
    out[i] = Math.min(Math.max(sd + px + 0.5, 0), 1)
  }
  return out
}
