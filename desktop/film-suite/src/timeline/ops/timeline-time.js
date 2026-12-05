// Timeline time: integer frames at rational rates. The one module that converts
// between record frames (sequence rate), source frames (the source's own rate) and the
// seconds of a music map. BigInt keeps every product exact; division floors like Python's //.

const big = v => BigInt(v)
// Floor division for BigInt (BigInt `/` truncates toward zero).
export function floorDiv(n, d) {
  const q = n / d
  return (n % d !== 0n && (n < 0n) !== (d < 0n)) ? q - 1n : q
}

// Record frames -> source frames, toward zero (a clip's head/tail in its own frames).
export function toSrc(frames, sourceRate, rate) {
  const magnitude = Number(big(Math.abs(frames)) * big(sourceRate.num) * big(rate.den) / (big(sourceRate.den) * big(rate.num)))
  return frames >= 0 ? magnitude : -magnitude
}

// Source frames -> record frames, floored.
export function toRec(frames, sourceRate, rate) {
  return Number(floorDiv(big(frames) * big(sourceRate.den) * big(rate.num), big(sourceRate.num) * big(rate.den)))
}

// An exact rational [p, q] from a JSON number's shortest decimal form, so 1.0714285714285714 s
// becomes exactly the value the map wrote (the same digits Python's repr gives).
const NUMBER_RE = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/
export function decimal(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  const m = NUMBER_RE.exec(String(value))
  if (!m) return null
  const [, sign, whole, fraction = '', exponent = '0'] = m
  let p = big(whole + fraction) * (sign ? -1n : 1n), q = 10n ** big(fraction.length)
  const shift = Number(exponent)
  if (shift >= 0) p *= 10n ** big(shift); else q *= 10n ** big(-shift)
  return [p, q]
}

// Seconds (as [p, q]) -> nearest frame at `rate` plus the residual in millionths of a frame.
// Beat times are not frame-aligned (the sketch lesson): the residual keeps the cut honest.
export function secondsToFrame([p, q], rate) {
  const num = p * big(rate.num), den = q * big(rate.den)
  const nearest = floorDiv(2n * num + den, 2n * den)
  const residual = floorDiv(2n * (num - nearest * den) * 1000000n + den, 2n * den)
  return { frame: Number(nearest), residual_ppm: Number(residual) }
}
