// Speed curves (lane w6-tempo): twin of backend/film-suite/dashboard/timeline/speed_curve.py, the ONE
// mapping from a clip's record frames to its source frames. Exact (BigInt rationals) so the preview,
// the speed lane and the agent read the same frames as the export; the shared fixtures
// (tests/backend/fixtures/timeline/speed.json) hold both equal.
// Keys {frame, percent, ease}: frame = record frame inside the clip (0 = first), percent 0 = hold,
// ease linear | smooth (smoothstep) | step (the key's speed until the next key). A hold never ramps:
// a 0 % key holds until the next key, the segment into a 0 % key keeps its own speed.

export const EASES = ['linear', 'smooth', 'step']
export const MAX_KEYS = 200
export const MAX_PERCENT = 10000

const big = v => (typeof v === 'bigint' ? v : BigInt(v))
const gcd = (a, b) => { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b) [a, b] = [b, a % b]; return a }
/** An exact fraction n/d (d > 0). */
export class Q {
  constructor(n, d = 1n) { n = big(n); d = big(d); if (d < 0n) { n = -n; d = -d } const g = gcd(n, d) || 1n; this.n = n / g; this.d = d / g }
  static of(v) { return v instanceof Q ? v : new Q(big(v)) }
  add(o) { o = Q.of(o); return new Q(this.n * o.d + o.n * this.d, this.d * o.d) }
  sub(o) { o = Q.of(o); return new Q(this.n * o.d - o.n * this.d, this.d * o.d) }
  mul(o) { o = Q.of(o); return new Q(this.n * o.n, this.d * o.d) }
  div(o) { o = Q.of(o); return new Q(this.n * o.d, this.d * o.n) }
  pow(k) { let r = new Q(1n); for (let i = 0; i < k; i += 1) r = r.mul(this); return r }
  cmp(o) { o = Q.of(o); const a = this.n * o.d, b = o.n * this.d; return a < b ? -1 : a > b ? 1 : 0 }
  floor() { const q = this.n / this.d; return Number(this.n < 0n && q * this.d !== this.n ? q - 1n : q) }
  ceil() { return -new Q(-this.n, this.d).floor() }
  toNumber() { return Number(this.n) / Number(this.d) }
  toString() { return this.d === 1n ? String(this.n) : `${this.n}/${this.d}` }
}

export const keysOf = item => { const r = item && item.retime; return r && Array.isArray(r.curve) && r.curve.length ? r.curve : null }
export const qOf = (sourceRate, rate) => new Q(big(sourceRate.num) * big(rate.den), big(sourceRate.den) * big(rate.num))

function segmentIntegral(a, b, length, ease, x) {
  if (a.cmp(b) === 0 || ease === 'step' || a.n === 0n || b.n === 0n) return a.mul(x)
  const t = x.div(length)
  if (ease === 'smooth') return a.mul(x).add(b.sub(a).mul(length).mul(t.pow(3).sub(t.pow(4).div(2))))
  return a.mul(x).add(b.sub(a).mul(x).mul(t).div(2))
}

/** Source frames passed after `x` record frames (exact Q). */
export function position(keys, q, x) {
  x = Q.of(x)
  let total = new Q(0n)
  for (let i = 0; i < keys.length; i += 1) {
    const k = keys[i], start = k.frame
    if (x.cmp(start) <= 0) break
    const a = Q.of(k.percent)
    if (i + 1 < keys.length) {
      const nx = keys[i + 1], length = nx.frame - start
      const end = x.cmp(nx.frame) < 0 ? x : Q.of(nx.frame)
      total = total.add(segmentIntegral(a, Q.of(nx.percent), length, k.ease || 'linear', end.sub(start)))
    } else total = total.add(a.mul(x.sub(start)))
  }
  return total.mul(q).div(100)
}

/** Speed in percent at record offset `x` (a number, for drawing). */
export function speedAt(keys, x) {
  for (let i = 0; i < keys.length; i += 1) {
    if (i + 1 < keys.length && x >= keys[i + 1].frame) continue
    const k = keys[i]
    if (i + 1 >= keys.length || x <= k.frame || k.ease === 'step') return k.percent
    const nx = keys[i + 1]
    if (k.percent === 0 || nx.percent === 0) return k.percent
    let t = (x - k.frame) / (nx.frame - k.frame)
    if (k.ease === 'smooth') t = 3 * t * t - 2 * t * t * t
    return k.percent + (nx.percent - k.percent) * t
  }
  return keys[keys.length - 1].percent
}

/** Exact speed at a whole frame, rounded half up (what add_speed_key / add_hold take). */
export function speedAtRounded(keys, x) {
  for (let i = 0; i < keys.length; i += 1) {
    if (i + 1 < keys.length && x >= keys[i + 1].frame) continue
    const k = keys[i]
    const a = Q.of(k.percent)
    if (i + 1 >= keys.length || x <= k.frame || k.ease === 'step') return a.add(new Q(1n, 2n)).floor()
    const nx = keys[i + 1]
    if (k.percent === 0 || nx.percent === 0) return k.percent
    let t = new Q(big(x - k.frame), big(nx.frame - k.frame))
    if (k.ease === 'smooth') t = t.pow(2).mul(3).sub(t.pow(3).mul(2))
    return a.add(Q.of(nx.percent).sub(a).mul(t)).add(new Q(1n, 2n)).floor()
  }
  return keys[keys.length - 1].percent
}

export const sourceFrames = (keys, q, duration) => Math.max(1, position(keys, q, duration).ceil())

/** The longest record duration whose source range fits `frames` source frames (>= 1). */
export function durationFor(keys, q, frames) {
  const last = keys[keys.length - 1]
  if (last.percent <= 0) throw new Error('the last key holds: the clip would never end')
  const tail = Q.of(last.percent).mul(q).div(100)
  let lo = 1, hi = last.frame + Math.max(2, Q.of(frames).sub(position(keys, q, last.frame)).div(tail).ceil() + 2)
  if (position(keys, q, lo).cmp(frames) > 0) return 1
  while (lo < hi) { const mid = Math.floor((lo + hi + 1) / 2); if (position(keys, q, mid).cmp(frames) <= 0) lo = mid; else hi = mid - 1 }
  return lo
}

export const offsets = (keys, q, first, count) => Array.from({ length: count }, (_, i) => position(keys, q, first + i).floor())
export const constantKeys = speed => [{ frame: 0, percent: new Q(big(speed.num) * 100n, big(speed.den)), ease: 'linear' }]

/** null when the key list is valid, else the reason (twin of check_keys). */
export function checkKeys(keys, where) {
  if (!Array.isArray(keys) || keys.length < 2 || keys.length > MAX_KEYS) return `${where} must be a list of 2..${MAX_KEYS} keys (one speed is retime.speed)`
  let previous = -1
  for (let i = 0; i < keys.length; i += 1) {
    const k = keys[i], path = `${where}[${i}]`
    if (k === null || typeof k !== 'object' || Array.isArray(k) || Object.keys(k).sort().join() !== 'ease,frame,percent') return `${path} must be {frame, percent, ease}`
    if (!Number.isInteger(k.frame) || k.frame <= previous || k.frame < 0) return `${path}.frame must be a whole frame after the previous key`
    if (i === 0 && k.frame !== 0) return `${path}.frame: the first key sits on the clip's first frame (0)`
    if (!Number.isInteger(k.percent) || !(k.percent === 0 || (k.percent >= 1 && k.percent <= MAX_PERCENT))) return `${path}.percent must be 0 (hold) or 1..${MAX_PERCENT}`
    if (!EASES.includes(k.ease)) return `${path}.ease must be ` + EASES.join(' | ')
    previous = k.frame
  }
  if (keys[keys.length - 1].percent === 0) return `${where}: the last key holds; a hold ends with a key that moves on`
  return null
}

/** The absolute source frame each record frame `first ..` of a moving picture clip shows. */
export function sourceMap(item, rate, first = 0, count = null) {
  const duration = item.duration_frames
  if (count === null) count = duration - first
  const r = item.retime, sourceIn = item.source_in_frame
  let keys
  if (!r) keys = [{ frame: 0, percent: 100, ease: 'linear' }]
  else if (r.speed.num === 0 && !keysOf(item)) return Array(count).fill(sourceIn)
  else keys = keysOf(item) || constantKeys(r.speed)
  const q = qOf(item.source_rate, rate)
  const steps = offsets(keys, q, first, count)
  if (r && r.reverse) { const last = sourceIn + sourceFrames(keys, q, duration) - 1; return steps.map(s => last - s) }
  return steps.map(s => sourceIn + s)
}

/** Each key with the source frame it lands on (op results, the speed lane, the agent). */
export function keyRows(item, rate) {
  const keys = keysOf(item)
  if (!keys) return []
  const q = qOf(item.source_rate, rate), shown = sourceMap(item, rate)
  return keys.map(k => ({ ...k, source_frame: shown[Math.min(k.frame, shown.length - 1)], source_position: position(keys, q, k.frame).toString() }))
}
