// AI mask segmentations: the model's answer for one mask component, kept by its sha256 so a mask
// never changes when the picture is opened again (LightCraft f34c7a8 stores the segmentation with
// the mask, develop/src/segmask.rs). The document holds only the sha; the PNG bytes live in
// IndexedDB (large, outside the settings store), decoded planes in a small in-memory LRU. Without
// IndexedDB the planes live for the session and a reopened picture finds its masks again.
const DB = 'hermes-film-suite-segs'
const KEEP = 400
const PLANES_MAX = 16
const planes = new Map() // sha -> { w, h, a: Uint8Array } (insertion order = LRU)
const loading = new Map() // sha -> Promise<boolean>
const listeners = new Set()

export const segReady = sha => Boolean(sha && planes.has(sha))
export const segOnReady = fn => { listeners.add(fn); return () => { listeners.delete(fn) } }
const notify = sha => { for (const fn of [...listeners]) { try { fn(sha) } catch { /* a listener's own problem */ } } }

let dbp = null
const db = () => dbp || (dbp = new Promise(resolve => {
  try {
    if (typeof indexedDB === 'undefined') { resolve(null); return }
    const r = indexedDB.open(DB, 1)
    r.onupgradeneeded = () => { r.result.createObjectStore('png'); r.result.createObjectStore('at') }
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => resolve(null)
    r.onblocked = () => resolve(null)
  } catch { resolve(null) }
}))
// One transaction; `fn(stores)` returns requests whose results are answered in order.
const tx = async (mode, fn) => {
  const d = await db()
  if (!d) return null
  return new Promise(resolve => {
    try {
      const t = d.transaction(['png', 'at'], mode)
      const reqs = fn({ png: t.objectStore('png'), at: t.objectStore('at') }) || []
      t.oncomplete = () => resolve(reqs.map(r => r.result))
      t.onerror = () => resolve(null)
      t.onabort = () => resolve(null)
    } catch { resolve(null) }
  })
}

const remember = (sha, plane) => {
  planes.delete(sha); planes.set(sha, plane)
  while (planes.size > PLANES_MAX) planes.delete(planes.keys().next().value)
}
const decode = b64 => new Promise((resolve, reject) => {
  const img = new Image()
  img.onload = () => {
    try {
      const w = img.naturalWidth, h = img.naturalHeight, c = document.createElement('canvas'); c.width = w; c.height = h
      const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0)
      const d = g.getImageData(0, 0, w, h).data, a = new Uint8Array(w * h)
      for (let i = 0, j = 0; i < a.length; i++, j += 4) a[i] = d[j]
      resolve({ w, h, a })
    } catch (error) { reject(error) }
  }
  img.onerror = () => reject(new Error('The mask could not be read'))
  img.src = `data:image/png;base64,${b64}`
})

// A model answer (8-bit PNG, base64): decoded, remembered and stored. Resolves once it is drawable.
export async function segPut(sha, b64) {
  const plane = await decode(b64)
  remember(sha, plane)
  notify(sha)
  void tx('readwrite', s => { s.png.put(b64, sha); s.at.put(Date.now(), sha); return [] }).then(trim)
  return true
}
// Find a stored segmentation (true when drawable now or after loading); false when it is gone.
export function segLoad(sha) {
  if (!sha) return Promise.resolve(false)
  if (planes.has(sha)) { remember(sha, planes.get(sha)); return Promise.resolve(true) }
  if (loading.has(sha)) return loading.get(sha)
  const p = (async () => {
    const got = await tx('readwrite', s => { const r = s.png.get(sha); s.at.put(Date.now(), sha); return [r] })
    const b64 = got && got[0]
    if (typeof b64 !== 'string') return false
    try { remember(sha, await decode(b64)) } catch { return false }
    notify(sha)
    return true
  })().finally(() => loading.delete(sha))
  loading.set(sha, p)
  return p
}
async function trim() {
  const got = await tx('readonly', s => [s.at.getAllKeys(), s.at.getAll()])
  if (!got || got[0].length <= KEEP) return
  const order = got[0].map((k, i) => [k, got[1][i]]).sort((a, b) => a[1] - b[1]).slice(0, got[0].length - KEEP)
  await tx('readwrite', s => { for (const [k] of order) { s.png.delete(k); s.at.delete(k) } return [] })
}

// The plane bilinearly resampled to w x h (pixel centres), 0..1, into `out`; false when not loaded.
export function segSample(sha, w, h, out) {
  const p = sha ? planes.get(sha) : null
  if (!p) return false
  const { a, w: sw, h: sh } = p, kx = sw / w, ky = sh / h, inv = 1 / 255
  for (let y = 0, i = 0; y < h; y++) {
    const fy = Math.min(Math.max((y + 0.5) * ky - 0.5, 0), sh - 1), y0 = Math.floor(fy), y1 = Math.min(y0 + 1, sh - 1), ty = fy - y0
    const r0 = y0 * sw, r1 = y1 * sw
    for (let x = 0; x < w; x++, i++) {
      const fx = Math.min(Math.max((x + 0.5) * kx - 0.5, 0), sw - 1), x0 = Math.floor(fx), x1 = Math.min(x0 + 1, sw - 1), tx = fx - x0
      const top = a[r0 + x0] + (a[r0 + x1] - a[r0 + x0]) * tx, bot = a[r1 + x0] + (a[r1 + x1] - a[r1 + x0]) * tx
      out[i] = (top + (bot - top) * ty) * inv
    }
  }
  return true
}
