// Frame rates without silent rounding (lane p12-cut, GEM-045; reference: OpenMontage README:600 "render rate fixed, a
// silent change is an error"; charter cut decision 3: other rates play in real time with a rate mark, never converted).
// A float fps (from a listing or settings) becomes a standard rational when it is one (23.976 -> 24000/1001,
// 47.952 -> 48000/1001), else its own exact rational in thousandths (47.95 -> 959/20), never the nearest integer.
const STANDARD = [[24000, 1001], [24, 1], [25, 1], [30000, 1001], [30, 1], [48000, 1001], [48, 1], [50, 1], [60000, 1001], [60, 1]]
const gcd = (a, b) => (b ? gcd(b, a % b) : a)
function rateOfFps(fps) {
  const f = Number(fps)
  if (!Number.isFinite(f) || f <= 0) return { num: 24, den: 1 }
  const hit = STANDARD.find(([n, d]) => Math.abs(n / d - f) < 0.0005)
  if (hit) return { num: hit[0], den: hit[1] }
  const num = Math.round(f * 1000), g = gcd(num, 1000)
  return { num: num / g, den: 1000 / g }
}
const sameRate = (a, b) => Boolean(a && b) && a.num * b.den === b.num * a.den
/** "47.952" / "24": a rate as the pros print it (three decimals only when it has a fraction). */
const rateText = r => { const f = r.num / r.den; return Number.isInteger(f) ? String(f) : String(Math.round(f * 1000) / 1000) }

export { rateOfFps, rateText, sameRate }
