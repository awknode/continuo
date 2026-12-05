// Migrated declarations: original text and comments preserved.
import { storageGet, storageSet } from "../../shared/api/storage.js";
import { useEffect, useState } from "../../shared/util/react.js";
import { selCrc } from "../selection-crc.js";
import { distance2 } from "../develop/develop-planes.js";

const SEL_HISTORY_MAX = 60
const SEL_TINT_A = 0.35
const SEL_QUICK_A = 0.5
function selCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h)
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c
}
/** Fill a path (source px) into a fresh mask; the canvas antialiases curved edges. */
function selRaster(w, h, draw) {
  const c = selCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true })
  g.fillStyle = '#fff'; g.beginPath(); draw(g); g.fill()
  const d = g.getImageData(0, 0, w, h).data, out = new Uint8Array(w * h)
  for (let i = 0, j = 3; i < out.length; i++, j += 4) out[i] = d[j]
  return out
}
function selShape(w, h, shape) {
  if (shape.kind === 'rect' || shape.kind === 'ellipse') {
    const x0 = Math.round(Math.min(shape.x0, shape.x1)), y0 = Math.round(Math.min(shape.y0, shape.y1))
    const x1 = Math.round(Math.max(shape.x0, shape.x1)), y1 = Math.round(Math.max(shape.y0, shape.y1))
    if (x1 - x0 < 1 || y1 - y0 < 1) return null
    return selRaster(w, h, g => (shape.kind === 'rect' ? g.rect(x0, y0, x1 - x0, y1 - y0) : g.ellipse((x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, 0, 0, Math.PI * 2)))
  }
  const pts = shape.points || []
  if (pts.length < 3) return null
  return selRaster(w, h, g => { g.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]); g.closePath() })
}
function selCombine(base, shape, mode) {
  if (!shape) return base
  if (!base || mode === 'new') return shape
  const out = new Uint8Array(shape.length)
  for (let i = 0; i < out.length; i++) {
    const a = base[i], b = shape[i]
    out[i] = mode === 'add' ? (a > b ? a : b) : mode === 'subtract' ? (a < 255 - b ? a : 255 - b) : (a < b ? a : b)
  }
  return out
}
function selArea(mask) { if (!mask) return 0; let n = 0; for (let i = 0; i < mask.length; i++) if (mask[i] >= 128) n++; return n }
function selBBox(mask, w, h) {
  if (!mask) return null
  let x0 = w, y0 = h, x1 = -1, y1 = -1
  for (let y = 0; y < h; y++) { const row = y * w; for (let x = 0; x < w; x++) if (mask[row + x] >= 128) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y } }
  return x1 < 0 ? null : [x0, y0, x1 - x0 + 1, y1 - y0 + 1]
}
function selInvert(mask) { const out = new Uint8Array(mask.length); for (let i = 0; i < out.length; i++) out[i] = 255 - mask[i]; return out }
function selFull(n) { return new Uint8Array(n).fill(255) }
/** Exact squared Euclidean distance to the nearest pixel whose state is `target` (Felzenszwalb). */
function selDist2(mask, w, h, target) {
  const hit = new Uint8Array(w * h)
  for (let i = 0; i < hit.length; i++) hit[i] = ((mask[i] >= 128) === target) ? 1 : 0
  return distance2(hit, w, h)
}
/** Grow (px > 0) or shrink (px < 0) by an exact Euclidean distance; soft values inside are kept. */
function selGrow(mask, w, h, px) {
  const r2 = px * px, out = new Uint8Array(mask.length)
  if (px > 0) { const d = selDist2(mask, w, h, true); for (let i = 0; i < out.length; i++) out[i] = d[i] <= r2 ? (mask[i] >= 128 ? mask[i] : 255) : mask[i] }
  else { const d = selDist2(mask, w, h, false); for (let i = 0; i < out.length; i++) out[i] = d[i] > r2 ? mask[i] : 0 }
  return out
}
/** Box blur of a float plane in place: `passes` horizontal + vertical box passes of radius r (edges clamp). */
function selBox(a, w, h, r, passes) {
  if (r < 1) return a
  const b = new Float32Array(a.length)
  const box = (src, dst, len, count, stride, step) => {
    for (let c = 0; c < count; c++) {
      const base = c * stride, at = i => base + Math.max(0, Math.min(len - 1, i)) * step
      let sum = 0
      for (let i = -r; i <= r; i++) sum += src[at(i)]
      for (let i = 0; i < len; i++) { dst[base + i * step] = sum / (2 * r + 1); sum += src[at(i + r + 1)] - src[at(i - r)] }
    }
  }
  for (let p = 0; p < passes; p++) { box(a, b, w, h, w, 1); box(b, a, h, w, 1, w) }
  return a
}
const selToBytes = a => { const out = new Uint8Array(a.length); for (let i = 0; i < out.length; i++) out[i] = Math.max(0, Math.min(255, Math.round(a[i]))); return out }
/** Feather: three box passes ≈ a Gaussian with sigma ≈ 0.6 × px, so the 5–95 % edge spans about 2 × px (Photoshop). */
function selFeather(mask, w, h, px) {
  const r = Math.max(1, Math.round(0.6 * px - 0.5)), a = Float32Array.from(mask)
  return selToBytes(selBox(a, w, h, r, 3))
}
/** One brush segment: round stamps every size/4 px, soft edge from the hardness, at most cap × 255; erase lowers. Returns the touched box. */
function selStroke(mask, w, h, x0, y0, x1, y1, size, hardness, erase, cap = 1) {
  const r = Math.max(0.5, size / 2), rh = r * Math.max(0, Math.min(1, hardness)), top = 255 * Math.max(0, Math.min(1, cap))
  const len = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.ceil(len / Math.max(0.5, size / 4)))
  const box = [w, h, -1, -1]
  for (let s = 0; s <= n; s++) {
    const cx = x0 + (x1 - x0) * s / n, cy = y0 + (y1 - y0) * s / n
    const xa = Math.max(0, Math.floor(cx - r)), xb = Math.min(w - 1, Math.ceil(cx + r)), ya = Math.max(0, Math.floor(cy - r)), yb = Math.min(h - 1, Math.ceil(cy + r))
    if (xa < box[0]) box[0] = xa; if (ya < box[1]) box[1] = ya; if (xb > box[2]) box[2] = xb; if (yb > box[3]) box[3] = yb
    for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) {
      const dd = Math.hypot(x + 0.5 - cx, y + 0.5 - cy)
      if (dd > r) continue
      const v = Math.round(top * (dd <= rh || r === rh ? 1 : (r - dd) / (r - rh))), i = y * w + x
      if (erase) { const keep = 255 - v; if (mask[i] > keep) mask[i] = keep } else if (mask[i] < v) mask[i] = v
    }
  }
  return box
}
// ---- Selection parity (the selection parity plan) ----------
// Every operation reads and writes the 8-bit mask; soft values are kept.
/** Move by whole picture px; values travel unchanged, what leaves the picture is dropped. */
function selShift(mask, w, h, dx, dy) {
  const out = new Uint8Array(w * h)
  dx = Math.round(dx); dy = Math.round(dy)
  const x0 = Math.max(0, dx), x1 = Math.min(w, w + dx)
  if (x1 <= x0) return out
  for (let y = Math.max(0, dy); y < Math.min(h, h + dy); y++) { const sy = y - dy; out.set(mask.subarray(sy * w + x0 - dx, sy * w + x1 - dx), y * w + x0) }
  return out
}
const SEL_XF_ID = { tx: 0, ty: 0, sx: 1, sy: 1, rot: 0 }
/** A source point through the transform t = { tx, ty, sx, sy, rot } about the centre of box [x, y, w, h]. */
function selXfPoint(box, t, x, y) {
  const cx = box[0] + box[2] / 2, cy = box[1] + box[3] / 2, c = Math.cos(t.rot), s = Math.sin(t.rot)
  const dx = (x - cx) * t.sx, dy = (y - cy) * t.sy
  return [cx + t.tx + c * dx - s * dy, cy + t.ty + s * dx + c * dy]
}
/** Transform Selection: scale / rotate / move about the box centre, bilinear so soft edges stay soft. */
function selXform(mask, w, h, box, t) {
  const out = new Uint8Array(w * h)
  if (Math.abs(t.sx) < 1e-3 || Math.abs(t.sy) < 1e-3) return out
  const cx = box[0] + box[2] / 2, cy = box[1] + box[3] / 2, c = Math.cos(t.rot), s = Math.sin(t.rot)
  const pts = [[box[0], box[1]], [box[0] + box[2], box[1]], [box[0], box[1] + box[3]], [box[0] + box[2], box[1] + box[3]]].map(([x, y]) => selXfPoint(box, t, x, y))
  const xa = Math.max(0, Math.floor(Math.min(...pts.map(p => p[0])) - 2)), xb = Math.min(w - 1, Math.ceil(Math.max(...pts.map(p => p[0])) + 2))
  const ya = Math.max(0, Math.floor(Math.min(...pts.map(p => p[1])) - 2)), yb = Math.min(h - 1, Math.ceil(Math.max(...pts.map(p => p[1])) + 2))
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : mask[y * w + x])
  for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) {
    const px = x + 0.5 - cx - t.tx, py = y + 0.5 - cy - t.ty
    const lx = (c * px + s * py) / t.sx + cx - 0.5, ly = (-s * px + c * py) / t.sy + cy - 0.5
    const x0 = Math.floor(lx), y0 = Math.floor(ly), fx = lx - x0, fy = ly - y0
    const v = (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy
    out[y * w + x] = Math.round(v)
  }
  return out
}
/** Signed distance to the 50 % edge in px (positive inside). */
function selSigned(mask, w, h) {
  const din = selDist2(mask, w, h, false), dout = selDist2(mask, w, h, true), out = new Float32Array(w * h)
  for (let i = 0; i < out.length; i++) out[i] = mask[i] >= 128 ? Math.sqrt(din[i]) - 0.5 : 0.5 - Math.sqrt(dout[i])
  return out
}
/** Border: a band px wide centred on the 50 % edge, anti-aliased (Photoshop Select > Modify > Border). */
function selBorder(mask, w, h, px) {
  const sd = selSigned(mask, w, h), out = new Uint8Array(w * h), half = px / 2
  for (let i = 0; i < out.length; i++) out[i] = Math.round(255 * Math.max(0, Math.min(1, half - Math.abs(sd[i]) + 0.5)))
  return out
}
/** Smooth: holes and specks smaller than about px vanish; the edge stays anti-aliased. */
function selSmooth(mask, w, h, px) {
  const a = selBox(Float32Array.from(mask), w, h, Math.max(1, Math.round(px)), 2)
  for (let i = 0; i < a.length; i++) a[i] = (a[i] - 127.5) * 3 + 127.5
  return selToBytes(a)
}
/** Contrast 0–100 %: steepens the soft edge around 50 % (100 % = hard). */
function selContrast(mask, pct) {
  const k = 1 / (1 - Math.min(0.99, Math.max(0, pct) / 100)), out = new Uint8Array(mask.length)
  for (let i = 0; i < out.length; i++) out[i] = Math.max(0, Math.min(255, Math.round((mask[i] - 127.5) * k + 127.5)))
  return out
}
/** Shift edge by px (negative = in): the 50 % edge moves, the result has a 1 px anti-aliased edge. */
function selShiftEdge(mask, w, h, px) {
  const sd = selSigned(mask, w, h), out = new Uint8Array(w * h)
  for (let i = 0; i < out.length; i++) out[i] = Math.round(255 * Math.max(0, Math.min(1, sd[i] + px + 0.5)))
  return out
}
/**
 * Colour-aware edge refinement (Select and Mask "Radius"): inside a band of `radius` px around the
 * edge (plus pixels painted with the refine edge brush), alpha = where the pixel colour sits between the
 * local foreground and background colour means. Smart radius halves the band where the picture is flat.
 * Returns { mask, band }.
 */
function selRefineEdge(mask, w, h, rgba, radius, smart, extra) {
  const n = w * h, sd = selSigned(mask, w, h), band = new Uint8Array(n)
  let detail = null
  if (smart) {
    detail = new Float32Array(n)
    const lum = i => 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; detail[i] = Math.abs(lum(i + 1) - lum(i - 1)) + Math.abs(lum(i + w) - lum(i - w)) }
    selBox(detail, w, h, Math.max(1, Math.round(radius / 4)), 1)
  }
  for (let i = 0; i < n; i++) { const r = detail && detail[i] < 2 ? radius / 2 : radius; if (Math.abs(sd[i]) <= r || (extra && extra[i])) band[i] = 1 }
  const k = Math.max(4, Math.ceil(radius * 2.5)), planes = []
  for (let p = 0; p < 8; p++) planes.push(new Float32Array(n))
  const [fr, fg, fb, fw, br, bg, bb, bw] = planes
  for (let i = 0; i < n; i++) {
    if (band[i]) continue
    const j = i * 4
    if (sd[i] > 0) { fr[i] = rgba[j]; fg[i] = rgba[j + 1]; fb[i] = rgba[j + 2]; fw[i] = 1 } else { br[i] = rgba[j]; bg[i] = rgba[j + 1]; bb[i] = rgba[j + 2]; bw[i] = 1 }
  }
  for (const p of planes) selBox(p, w, h, k, 1)
  const out = mask.slice()
  for (let i = 0; i < n; i++) {
    if (!band[i] || fw[i] < 1e-4 || bw[i] < 1e-4) continue
    const F = [fr[i] / fw[i], fg[i] / fw[i], fb[i] / fw[i]], B = [br[i] / bw[i], bg[i] / bw[i], bb[i] / bw[i]], j = i * 4
    const d = [F[0] - B[0], F[1] - B[1], F[2] - B[2]], l2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2]
    if (l2 < 400) continue
    const a = ((rgba[j] - B[0]) * d[0] + (rgba[j + 1] - B[1]) * d[1] + (rgba[j + 2] - B[2]) * d[2]) / l2
    out[i] = Math.round(255 * Math.max(0, Math.min(1, a)))
  }
  return { mask: out, band }
}
/** Magic wand: pixels within `tol` of the clicked colour (per channel), contiguous (4-neighbours) or everywhere; anti-alias softens the edge by one pixel. */
function selWand(rgba, w, h, x, y, tol, contiguous, aa) {
  x = Math.floor(x); y = Math.floor(y)
  if (x < 0 || y < 0 || x >= w || y >= h) return null
  const j0 = (y * w + x) * 4, r0 = rgba[j0], g0 = rgba[j0 + 1], b0 = rgba[j0 + 2], n = w * h, out = new Uint8Array(n)
  const near = i => { const j = i * 4; return Math.abs(rgba[j] - r0) <= tol && Math.abs(rgba[j + 1] - g0) <= tol && Math.abs(rgba[j + 2] - b0) <= tol }
  if (!contiguous) { for (let i = 0; i < n; i++) if (near(i)) out[i] = 255 } else {
    const stack = new Int32Array(n); let sp = 0
    const i0 = y * w + x; out[i0] = 255; stack[sp++] = i0
    while (sp) {
      const i = stack[--sp], px = i % w
      if (px > 0 && !out[i - 1] && near(i - 1)) { out[i - 1] = 255; stack[sp++] = i - 1 }
      if (px < w - 1 && !out[i + 1] && near(i + 1)) { out[i + 1] = 255; stack[sp++] = i + 1 }
      if (i >= w && !out[i - w] && near(i - w)) { out[i - w] = 255; stack[sp++] = i - w }
      if (i < n - w && !out[i + w] && near(i + w)) { out[i + w] = 255; stack[sp++] = i + w }
    }
  }
  return aa ? selToBytes(selBox(Float32Array.from(out), w, h, 1, 1)) : out
}
/**
 * Attached parts: the SAM object plus every part of the subject mask that touches it and lies within
 * r px of it (an apple's stem). The backend keeps only the largest region of a click/box result.
 */
function selAttach(obj, subj, w, h, r) {
  const n = w * h, seen = new Uint8Array(n), stack = new Int32Array(n)
  let sp = 0
  for (let i = 0; i < n; i++) if (obj[i] >= 128 && subj[i] >= 128) { seen[i] = 1; stack[sp++] = i }
  while (sp) {
    const i = stack[--sp], x = i % w
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < n && !seen[j] && subj[j] >= 128) { seen[j] = 1; stack[sp++] = j }
  }
  const d = selDist2(obj, w, h, true), r2 = r * r, out = obj.slice()
  for (let i = 0; i < n; i++) if (seen[i] && d[i] <= r2 && subj[i] > out[i]) out[i] = subj[i]
  return out
}
// zlib (deflate) via the platform streams; a stored-block fallback keeps it working without them.
async function selDeflate(bytes) {
  if (typeof CompressionStream !== 'undefined') {
    try { return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer()) } catch { /* stored blocks below */ }
  }
  const blocks = Math.max(1, Math.ceil(bytes.length / 65535)), out = new Uint8Array(2 + bytes.length + blocks * 5 + 4)
  out[0] = 0x78; out[1] = 0x01
  let o = 2
  for (let b = 0; b < blocks; b++) {
    const part = bytes.subarray(b * 65535, Math.min(bytes.length, (b + 1) * 65535)), len = part.length
    out[o++] = b === blocks - 1 ? 1 : 0; out[o++] = len & 255; out[o++] = len >> 8; out[o++] = ~len & 255; out[o++] = (~len >> 8) & 255
    out.set(part, o); o += len
  }
  let a = 1, c = 0
  for (let i = 0; i < bytes.length; i++) { a = (a + bytes[i]) % 65521; c = (c + a) % 65521 }
  out[o++] = c >> 8; out[o++] = c & 255; out[o++] = a >> 8; out[o++] = a & 255
  return out
}
async function selInflate(bytes) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer())
}
const selB64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s) }
const selUnB64 = text => { const bin = atob(text), out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out }
/** The selection as the mask R4 edits consume: 8-bit greyscale PNG (colour type 0) at picture size, 255 = selected, soft values kept. */
async function selMaskPng(mask, w, h) {
  const raw = new Uint8Array((w + 1) * h)
  for (let y = 0; y < h; y++) raw.set(mask.subarray(y * w, (y + 1) * w), y * (w + 1) + 1)
  const chunk = (type, data) => {
    const out = new Uint8Array(12 + data.length), view = new DataView(out.buffer)
    view.setUint32(0, data.length); for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
    out.set(data, 8); view.setUint32(8 + data.length, selCrc(out.subarray(4, 8 + data.length)))
    return out
  }
  const ihdr = new Uint8Array(13), hv = new DataView(ihdr.buffer)
  hv.setUint32(0, w); hv.setUint32(4, h); ihdr[8] = 8; ihdr[9] = 0
  const parts = [Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', await selDeflate(raw)), chunk('IEND', new Uint8Array(0))]
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) { out.set(p, o); o += p.length }
  return out
}
function selDownload(bytes, name) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'image/png' })), a = document.createElement('a')
  a.href = url; a.download = name; a.style.display = 'none'; document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
// Saved selections persist per picture (keyed by the Original's sha256) in plugin storage, bounded.
const FW_SAVED_KEY = 'filmSuite.image.savedSelections'
const SEL_SAVED_PER_PICTURE = 12
const SEL_SAVED_PICTURES = 16
const SEL_SAVED_CHARS = 3_000_000
async function selPersist(sha, d) {
  if (!sha || !d) return
  for (const item of d.saved) if (!item.z) item.z = selB64(await selDeflate(selUnpack(item.packed, d.w * d.h)))
  const all = { ...(storageGet(FW_SAVED_KEY, null) || {}) }
  if (d.saved.length) all[sha] = { at: Date.now(), w: d.w, h: d.h, items: d.saved.slice(-SEL_SAVED_PER_PICTURE).map(item => ({ name: item.name, area: item.area, z: item.z })) }
  else delete all[sha]
  const oldest = () => Object.keys(all).filter(k => k !== sha).sort((a, b) => (all[a].at || 0) - (all[b].at || 0))[0]
  while (Object.keys(all).length > SEL_SAVED_PICTURES || JSON.stringify(all).length > SEL_SAVED_CHARS) { const k = oldest(); if (!k) break; delete all[k] }
  storageSet(FW_SAVED_KEY, all)
}
async function selRestore(sha, d) {
  const entry = (storageGet(FW_SAVED_KEY, null) || {})[sha]
  if (!entry || entry.w !== d.w || entry.h !== d.h || !Array.isArray(entry.items)) return false
  const items = []
  for (const item of entry.items.slice(-SEL_SAVED_PER_PICTURE)) {
    try { const mask = await selInflate(selUnB64(item.z)); if (mask.length === d.w * d.h) items.push({ name: String(item.name).slice(0, 60), area: selArea(mask), packed: selPack(mask), z: item.z }) } catch { /* a damaged entry is skipped */ }
  }
  const names = new Set(d.saved.map(item => item.name))
  d.saved = [...items.filter(item => !names.has(item.name)), ...d.saved]
  return items.length > 0
}
/** Run-length copy for the history (selections are mostly long runs). */
function selPack(mask) {
  if (!mask) return null
  const runs = []
  let v = mask[0], n = 0
  for (let i = 0; i < mask.length; i++) { if (mask[i] === v && n < 16777215) n++; else { runs.push(v * 16777216 + n); v = mask[i]; n = 1 } }
  runs.push(v * 16777216 + n)
  return Float64Array.from(runs)
}
function selUnpack(packed, len) {
  if (!packed) return null
  const out = new Uint8Array(len)
  let at = 0
  for (const run of packed) { const v = Math.floor(run / 16777216), n = run % 16777216; out.fill(v, at, at + n); at += n }
  return out
}
/** Outline of the 50 % edge as merged horizontal/vertical runs [x1,y1,x2,y2,...] in source px. */
function selOutline(mask, w, h) {
  const segs = []
  const on = i => mask[i] >= 128
  for (let y = 0; y <= h; y++) {
    let start = -1
    for (let x = 0; x <= w; x++) {
      const a = y > 0 && x < w && on((y - 1) * w + x), b = y < h && x < w && on(y * w + x)
      const e = x < w && a !== b
      if (e && start < 0) start = x
      else if (!e && start >= 0) { segs.push(start, y, x, y); start = -1 }
    }
  }
  for (let x = 0; x <= w; x++) {
    let start = -1
    for (let y = 0; y <= h; y++) {
      const a = x > 0 && y < h && on(y * w + x - 1), b = x < w && y < h && on(y * w + x)
      const e = y < h && a !== b
      if (e && start < 0) start = y
      else if (!e && start >= 0) { segs.push(x, start, x, y); start = -1 }
    }
  }
  return Float32Array.from(segs)
}
// Session documents, one per picture: selection, history, saved selections.
const SEL_DOCS = new Map()
function selDocFor(key, w, h) {
  let d = SEL_DOCS.get(key)
  if (!d || d.w !== w || d.h !== h) {
    d = { key, w, h, mask: null, dev: null, ver: 0, hist: [{ label: 'Open picture', packed: null, dev: null }], at: 0, saved: [], outline: null, outlineVer: -1, areaVer: -1, area: 0 }
    SEL_DOCS.set(key, d)
    if (SEL_DOCS.size > 12) SEL_DOCS.delete(SEL_DOCS.keys().next().value)
  }
  return d
}
function selCommit(d, mask, label, merge) {
  // Reselect (Ctrl+Shift+D) brings back the last selection that was removed.
  if (d.mask && !(mask && selArea(mask))) d.lastSel = d.mask
  // Consecutive nudges are one History row (Photoshop).
  if (merge && d.at > 0 && d.at === d.hist.length - 1 && d.hist[d.at].label === label) { d.hist.pop(); d.at -= 1 }
  d.mask = mask && selArea(mask) ? mask : null
  d.ver += 1
  d.hist = d.hist.slice(0, d.at + 1)
  d.hist.push({ label, packed: selPack(d.mask), dev: d.dev })
  if (d.hist.length > SEL_HISTORY_MAX + 1) d.hist.splice(0, d.hist.length - SEL_HISTORY_MAX - 1)
  d.at = d.hist.length - 1
}
function selJump(d, at) {
  if (at < 0 || at >= d.hist.length || at === d.at) return false
  d.at = at; d.mask = selUnpack(d.hist[at].packed, d.w * d.h); d.dev = d.hist[at].dev || null; d.ver += 1
  return true
}
// One picture document, one history: a develop change is a step beside the selection steps.
// `merge` folds a repeat of the same label into the last step (keyboard nudges).
function docDevelop(d, dev, label, merge) {
  if (merge && d.at > 0 && d.at === d.hist.length - 1 && d.hist[d.at].label === label) { d.hist.pop(); d.at -= 1 }
  d.dev = dev
  d.ver += 1
  d.hist = d.hist.slice(0, d.at + 1)
  d.hist.push({ label, packed: d.hist[d.at].packed, dev, kind: 'develop' })
  if (d.hist.length > SEL_HISTORY_MAX + 1) d.hist.splice(0, d.hist.length - SEL_HISTORY_MAX - 1)
  d.at = d.hist.length - 1
}
/** Soft pixels (0 < v < 255) and the sum of the mask: proves that an operation kept the soft edge. */
function selStatsOf(d) {
  if (d.statsVer !== d.ver) { let soft = 0, sum = 0; const m = d.mask; if (m) for (let i = 0; i < m.length; i++) { const v = m[i]; sum += v; if (v > 0 && v < 255) soft++ } d.stats = { soft, sum }; d.statsVer = d.ver }
  return d.stats
}
function selAreaOf(d) { if (d.areaVer !== d.ver) { d.area = selArea(d.mask); d.areaVer = d.ver } return d.area }
function selOutlineOf(d) { if (d.outlineVer !== d.ver) { d.outline = d.mask ? selOutline(d.mask, d.w, d.h) : null; d.outlineVer = d.ver } return d.outline }
const SEL_MODE_WORD = { new: '', add: ' add', subtract: ' subtract', intersect: ' intersect' }
const selModeOf = (event, fallback) => (event.shiftKey && event.altKey ? 'intersect' : event.shiftKey ? 'add' : event.altKey ? 'subtract' : fallback)
/** Plain sha256 (FIPS 180-4) for contexts without crypto.subtle. */
function sha256Bytes(bytes) {
  const K = new Uint32Array([0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2])
  const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19])
  const n = bytes.length, total = Math.ceil((n + 9) / 64) * 64, buf = new Uint8Array(total)
  buf.set(bytes); buf[n] = 0x80
  const view = new DataView(buf.buffer)
  view.setUint32(total - 8, Math.floor(n / 0x20000000)); view.setUint32(total - 4, (n << 3) >>> 0)
  const W = new Uint32Array(64), rotr = (x, k) => (x >>> k) | (x << (32 - k))
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) W[i] = view.getUint32(off + i * 4)
    for (let i = 16; i < 64; i++) { const a = W[i - 15], b = W[i - 2]; W[i] = (W[i - 16] + (rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3)) + W[i - 7] + (rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10))) >>> 0 }
    let [a, b, c, d, e, f, g, h] = H
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + W[i]) >>> 0
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0
    }
    H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h
  }
  return [...H].map(x => x.toString(16).padStart(8, '0')).join('')
}
/** sha256 of a data: URL's bytes (the Original's fingerprint). */
async function picSha256(src) {
  try {
    const b64 = String(src || '').split(',')[1] || ''
    const bin = atob(b64), bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    if (typeof crypto !== 'undefined' && crypto.subtle && crypto.subtle.digest) {
      try { const digest = await crypto.subtle.digest('SHA-256', bytes); return [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, '0')).join('') } catch { /* fall through */ }
    }
    return sha256Bytes(bytes)
  } catch { return '' }
}
function usePicSha(src) {
  const [sha, setSha] = useState({ src: '', sha: '' })
  useEffect(() => { let live = true; if (src && sha.src !== src) void picSha256(src).then(value => { if (live) setSha({ src, sha: value }) }); return () => { live = false } }, [src])
  return sha.src === src ? sha.sha : ''
}

/**
 * The Edit canvas: the locked Original, the selection display (tint, quick mask or a Select and
 * Mask view) at source resolution, and a screen-resolution overlay with marching ants, the shape
 * being drawn, the polygon rubber line, the brush circle and the transform box.
 * Parity rows: the selection parity plan (move by dragging inside, Space while
 * drawing, Transform Selection, Alt+right-drag brush size, right-click menu, magic wand).
 */
const SEL_CURSOR_MOVE = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><path d="M2 2v15l4-4 3 7 2-1-3-7h6z" fill="#fff" stroke="#000" stroke-width="1"/><rect x="13.5" y="14.5" width="8" height="6" fill="none" stroke="#000" stroke-dasharray="2 1.5"/></svg>')}") 2 2, move`
const SEL_CURSOR_ROTATE = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><path d="M5 12a7 7 0 0 1 12-5" fill="none" stroke="#fff" stroke-width="4"/><path d="M5 12a7 7 0 0 1 12-5" fill="none" stroke="#000" stroke-width="1.6"/><path d="M18 3v6h-6z" fill="#000" stroke="#fff" stroke-width=".8"/></svg>')}") 12 12, alias`
function selChecker() {
  const c = selCanvas(16, 16), g = c.getContext('2d')
  g.fillStyle = '#fff'; g.fillRect(0, 0, 16, 16); g.fillStyle = '#c8c8c8'; g.fillRect(0, 0, 8, 8); g.fillRect(8, 8, 8, 8)
  return c
}
/** Compose the selection display into the source-size canvas `c` (show: { fill, colour, opacity, where }). */
function selPaintTint(c, w, h, maskC, show, xf, edgeC) {
  const g = c.getContext('2d')
  g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.clearRect(0, 0, w, h)
  if (!show || !maskC) return
  const put = () => {
    if (xf && xf.t) {
      const b = xf.box, t = xf.t, cx = b[0] + b[2] / 2, cy = b[1] + b[3] / 2, co = Math.cos(t.rot), si = Math.sin(t.rot)
      g.setTransform(co * t.sx, si * t.sx, -si * t.sy, co * t.sy, cx + t.tx - (co * t.sx * cx - si * t.sy * cy), cy + t.ty - (si * t.sx * cx + co * t.sy * cy))
    } else if (xf) g.setTransform(1, 0, 0, 1, xf.dx, xf.dy)
    g.drawImage(maskC, 0, 0)
    g.setTransform(1, 0, 0, 1, 0, 0)
  }
  const fillAll = () => {
    g.fillStyle = show.fill === 'checker' ? g.createPattern(selChecker(), 'repeat') : `rgb(${show.colour.join(',')})`
    g.globalAlpha = show.opacity; g.fillRect(0, 0, w, h); g.globalAlpha = 1
  }
  if (show.fill === 'none') { /* outline only */ } else if (show.fill === 'bw') { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); put() } else if (show.where === 'inside') { put(); g.globalCompositeOperation = 'source-in'; fillAll() } else { fillAll(); g.globalCompositeOperation = 'destination-out'; put() }
  g.globalCompositeOperation = 'source-over'
  if (edgeC) g.drawImage(edgeC, 0, 0)
}
/** The 8-bit mask as a white canvas whose alpha is the mask (dirty box only when given). */
function selMaskCanvas(c, mask, w, h, box) {
  const g = c.getContext('2d')
  const [x0, y0, x1, y1] = box && box[2] >= box[0] ? box : [0, 0, w - 1, h - 1]
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1, img = g.createImageData(bw, bh), px = img.data
  for (let y = 0; y < bh; y++) { const row = (y0 + y) * w + x0; for (let x = 0, j = y * bw * 4; x < bw; x++, j += 4) { px[j] = px[j + 1] = px[j + 2] = 255; px[j + 3] = mask ? mask[row + x] : 0 } }
  g.putImageData(img, x0, y0)
}
const SEL_XF_HANDLES = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]]
// Select > Modify (Photoshop names; Krita: Grow / Shrink / Border / Smooth / Feather). Values in picture px.
const SEL_MODIFY = {
  border: { label: 'Border', title: 'Border selection', field: 'Width', px: 8, max: 200, run: (m, w, h, px) => selBorder(m, w, h, px), help: 'A band this wide on the selection edge.' },
  smooth: { label: 'Smooth', title: 'Smooth selection', field: 'Sample radius', px: 4, max: 100, run: (m, w, h, px) => selSmooth(m, w, h, px), help: 'Removes notches and specks smaller than about this size.' },
  expand: { label: 'Expand', title: 'Expand selection', field: 'Expand by', px: 8, max: 500, run: (m, w, h, px) => selGrow(m, w, h, px), help: 'Moves the edge out by this distance.' },
  contract: { label: 'Contract', title: 'Contract selection', field: 'Contract by', px: 8, max: 500, run: (m, w, h, px) => selGrow(m, w, h, -px), help: 'Moves the edge in by this distance.' },
  feather: { label: 'Feather', title: 'Feather selection', field: 'Feather radius', px: 8, max: 250, run: (m, w, h, px) => selFeather(m, w, h, px), help: 'Softens the edge; it fades over about twice this distance.' }
}
// Select and Mask view modes (Photoshop order; F cycles, X shows the picture without the view).
const SEL_SM_VIEWS = [
  { id: 'onion', label: 'Onion skin', key: 'O', fill: 'checker', opacity: 0.5, title: 'The selection over a checkerboard' },
  { id: 'ants', label: 'Marching ants', key: 'M', fill: 'none', opacity: 0, title: 'Only the outline' },
  { id: 'overlay', label: 'Overlay', key: 'V', fill: 'colour', colour: [255, 40, 40], opacity: 0.5, title: 'A colour over what is not selected' },
  { id: 'black', label: 'On black', key: 'A', fill: 'colour', colour: [0, 0, 0], opacity: 1, title: 'The selection on black' },
  { id: 'white', label: 'On white', key: 'T', fill: 'colour', colour: [255, 255, 255], opacity: 1, title: 'The selection on white' },
  { id: 'bw', label: 'Black & white', key: 'K', fill: 'bw', opacity: 1, title: 'The mask itself: white is selected' },
  { id: 'layers', label: 'On layers', key: 'Y', fill: 'checker', opacity: 1, title: 'The selection over transparency' }
]
const SEL_SM_DEFAULT = { view: 'overlay', opacity: {}, colour: [255, 40, 40], radius: 0, smart: false, smooth: 0, feather: 0, contrast: 0, shift: 0, out: 'selection' }
const SEL_QM_COLOURS = { red: [255, 40, 40], green: [0, 200, 80], blue: [40, 110, 255], cyan: [0, 200, 220], magenta: [230, 0, 200] }
const SEL_QM_DEFAULT = { indicates: 'masked', colour: 'red', opacity: 50 }

export { FW_SAVED_KEY, docDevelop, SEL_CURSOR_MOVE, SEL_CURSOR_ROTATE, SEL_DOCS, SEL_HISTORY_MAX, SEL_MODE_WORD, SEL_MODIFY, SEL_QM_COLOURS, SEL_QM_DEFAULT, SEL_QUICK_A, SEL_SAVED_CHARS, SEL_SAVED_PER_PICTURE, SEL_SAVED_PICTURES, SEL_SM_DEFAULT, SEL_SM_VIEWS, SEL_TINT_A, SEL_XF_HANDLES, SEL_XF_ID, picSha256, selArea, selAreaOf, selAttach, selB64, selBBox, selBorder, selBox, selCanvas, selChecker, selCombine, selCommit, selContrast, selDeflate, selDist2, selDocFor, selDownload, selFeather, selFull, selGrow, selInflate, selInvert, selJump, selMaskCanvas, selMaskPng, selModeOf, selOutline, selOutlineOf, selPack, selPaintTint, selPersist, selRaster, selRefineEdge, selRestore, selShape, selShift, selShiftEdge, selSigned, selSmooth, selStatsOf, selStroke, selToBytes, selUnB64, selUnpack, selWand, selXfPoint, selXform, sha256Bytes, usePicSha };
