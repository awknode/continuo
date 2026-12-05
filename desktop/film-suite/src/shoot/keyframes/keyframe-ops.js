// Pure keyframe helpers shared by the track (R-12). Frames are whole numbers
// from 0 to maxFrame; indices must stay unique because the services refuse two
// pictures on one frame.
import { FPS, SNAP_FRAMES } from "../../shared/util/constants.js";
import { byFrame } from "../../shared/util/media/by-frame.js";

/** The role a position gives a picture, derived, never chosen (owner mockup):
 *  First at frame 0, Last at the closing frame, Guide anywhere between. A model
 *  whose every picture only guides (References) says Guide for all of them. */
const kfRole = (frame, maxFrame, ends) => (!ends ? 'Guide' : Number(frame) === 0 ? 'First' : Number(frame) === maxFrame ? 'Last' : 'Guide')

/** Nearest free whole frame, searching outward from `wanted`. */
function kfFreeFrame(rows, wanted, id, maxFrame) {
  const taken = new Set(rows.filter(row => row.id !== id).map(row => Number(row.frame)))
  const start = Math.max(0, Math.min(maxFrame, Math.round(wanted)))
  if (!taken.has(start)) return start
  for (let step = 1; step <= maxFrame; step += 1) {
    if (start + step <= maxFrame && !taken.has(start + step)) return start + step
    if (start - step >= 0 && !taken.has(start - step)) return start - step
  }
  return start
}

/** Where a drag lands: whole frames always; the ends (opening / closing frame)
 *  and whole seconds pull within SNAP_FRAMES unless `free` (Alt held). */
function kfSnap(wanted, maxFrame, free) {
  const frame = Math.max(0, Math.min(maxFrame, Math.round(wanted)))
  if (free) return frame
  if (frame <= SNAP_FRAMES) return 0
  if (maxFrame - frame <= SNAP_FRAMES) return maxFrame
  const second = Math.round(wanted / FPS) * FPS
  return Math.abs(wanted - second) <= SNAP_FRAMES && second <= maxFrame ? second : frame
}

/** Pull anything past `cap` back inside it, walking from the tail so a run of
 *  overshooting keyframes stacks below the end. Takes a sorted list. */
function kfPackUnder(list, cap) {
  const out = [...list]
  let ceiling = cap
  for (let index = out.length - 1; index >= 0; index -= 1) {
    if (out[index].frame > ceiling) out[index] = { ...out[index], frame: Math.max(0, ceiling) }
    ceiling = out[index].frame - 1
  }
  return out
}

/** Scale a whole sequence, keeping order and uniqueness, then pack under cap. */
function kfScaled(list, factor, cap) {
  const out = []
  let last = -1
  for (const row of [...list].sort(byFrame)) {
    let frame = Math.max(0, Math.round((Number(row.frame) || 0) * factor))
    if (frame <= last) frame = last + 1
    last = frame
    out.push({ ...row, frame })
  }
  return kfPackUnder(out, cap)
}

/** Left edge of a w px box for x (a frame's x) inside the clip span [lo, hi]:
 *  centred on x, pulled inward at the ends, so the first and last pictures sit
 *  flush with the clip edges and nothing hangs outside it (owner mockup).
 *  `edge` says which end held it ('start' | 'end' | ''). */
function kfPlace(x, w, lo, hi) {
  const want = x - w / 2
  if (want <= lo) return { left: lo, edge: 'start' }
  if (want >= hi - w) return { left: Math.max(lo, hi - w), edge: 'end' }
  return { left: Math.round(want), edge: '' }
}

/** w35-ui item 8 (critic run 2 #1, P1): every keyframe card on the lane, never overlapping. Cards keep their x order
 *  (by frame); each is centred on its frame where room allows, pushed right past the previous card (gap px), then
 *  pulled back left from the clip end. When the lane cannot hold n full cards the cards narrow (down to minW) so each
 *  keeps a distinct box and its own centre hit. Answer: [{ left, width, edge }] in rows order. */
function kfLayout(xs, cardW, lo, hi, gap = 2, minW = 24) {
  const n = xs.length
  if (!n) return []
  const room = Math.max(0, hi - lo)
  const w = Math.max(Math.min(minW, room), Math.min(cardW, Math.floor((room - gap * (n - 1)) / n)))
  const order = xs.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(p => p[1])
  const left = new Array(n)
  let prev = -Infinity
  for (const i of order) { const want = Math.round(xs[i] - w / 2); const l = Math.max(lo, want, prev + gap); left[i] = l; prev = l + w }
  let next = Infinity
  for (let k = order.length - 1; k >= 0; k -= 1) { const i = order[k]; const l = Math.min(left[i], hi - w, next - gap - w); left[i] = l; next = l }
  return xs.map((x, i) => ({ left: Math.round(left[i]), width: w, edge: left[i] <= lo ? 'start' : left[i] >= hi - w ? 'end' : '' }))
}

/** The empty "+" slot: the widest free stretch of the clip span between the
 *  placed pictures (px), as wide as a picture when it fits, else narrower down
 *  to a 20 px target (minW; full picture height) with `pad` px of air on each side (3 px past a
 *  selected picture's outline), so a narrow pane (496 px) still shows it. Null when no stretch is minW wide. */
function kfSlotPlace(boxes, lo, hi, picW, minW = 20, pad = 6) {
  const sorted = [...boxes].sort((a, b) => a.l - b.l)
  const gaps = []
  let from = lo
  for (const box of sorted) { if (box.l > from) gaps.push([from, box.l]); from = Math.max(from, box.r) }
  if (hi > from) gaps.push([from, hi])
  let best = null
  for (const [a, b] of gaps) {
    const w = Math.min(picW, Math.max(minW, b - a - 2 * pad))
    if (b - a >= minW + 2 * pad && (!best || b - a > best.room)) best = { room: b - a, left: Math.round((a + b - w) / 2), w: Math.round(w), x: (a + b) / 2 }
  }
  return best
}

export { kfFreeFrame, kfLayout, kfPackUnder, kfPlace, kfRole, kfScaled, kfSlotPlace, kfSnap };
