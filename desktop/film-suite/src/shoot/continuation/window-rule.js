// Lane p9-vid (VID-112): the held-window rule of H3 continuation, the page's copy of h3_continuation._window_at.
// Extend snaps the OUT frame DOWN onto the 17-frame latent grid and needs a whole 39-frame window before it; Prepend
// snaps UP and needs the window inside the take (plus its pinned tail). A frame without room is refused before
// Generate, as the backend refuses it at submit (source_frame_out_of_range). Proven equal to the backend on the
// committed fixture checks/fixtures/h3-window-rule.json (tests/backend/test_p9_vid_window_rule.py + page-live P9Video).
// No imports: the check loads this module in node as it is.

const WINDOW = 39, GROUP = 17
const mod = (a, b) => ((a % b) + b) % b

/** _window_at: side 'tail' (extend) | 'head' (prepend) → [take_from, frame] or null (no room). */
function windowAt(head, tail, delivered, side, frame) {
  if (!Number.isInteger(frame) || frame < 0 || frame >= delivered) return null
  if (side === 'tail') {
    let end = frame + 1
    end -= mod(head + end - WINDOW, GROUP)
    if (end < WINDOW || head + end < WINDOW) return null
    return end === delivered ? ['tail', 0] : ['at_frame', end]
  }
  let end = frame + WINDOW
  end += mod(GROUP - mod(head + end - WINDOW, GROUP), GROUP)
  if (end > delivered + tail) return null
  return end === WINDOW ? ['head', 0] : ['at_frame', end]
}

/** used_source_frame for an artist-chosen frame: Extend = the last frame the parent plays, Prepend = the first frame
 *  the parent resumes at; null = refused. */
function usedFrameAt(head, tail, delivered, side, frame) {
  const w = windowAt(head, tail, delivered, side, frame)
  if (!w) return null
  if (side === 'tail') return (w[0] === 'tail' ? delivered : w[1]) - 1
  return w[0] === 'head' ? 0 : w[1] - WINDOW
}

/** The continuation facts of a take (its .mctx header numbers); `frames` stands in when the take has none. */
function windowFacts(mctx, frames) {
  const head = Number(mctx && mctx.pinned_head_frames) || 0, tail = Number(mctx && mctx.pinned_tail_frames) || 0
  const delivered = Number(mctx && mctx.delivered_frames) || Math.round(Number(frames) || 0)
  return { head, tail, delivered }
}

/** The bound OUT may sit at: Extend = the earliest accepted frame ('min'), Prepend = the latest ('max'); null = none. */
function windowBound(facts, side) {
  const { head, tail, delivered } = facts
  if (side === 'tail') { for (let f = 0; f < delivered; f += 1) if (windowAt(head, tail, delivered, side, f)) return { kind: 'min', frame: f } }
  else { for (let f = delivered - 1; f >= 0; f -= 1) if (windowAt(head, tail, delivered, side, f)) return { kind: 'max', frame: f } }
  return null
}

export { WINDOW, GROUP, windowAt, usedFrameAt, windowFacts, windowBound }
