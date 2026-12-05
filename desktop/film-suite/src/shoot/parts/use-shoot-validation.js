// Stage F3a: useShootValidation; preserve call position and hook order.
import { countsAsLive, isActive } from "../../shared/api/jobs/normalize-status.js";
import { $activeJobs } from "../../shared/api/state.js";
import { reframeImage } from "../../shared/ui/thumbnails/media-stream-url.js";
import { CONTINUATION_MAX_SECONDS, DURATION_MAX, DURATION_MIN, FPS, MAX_AUTO_POLL_MS, MAX_FRAME, RATIO_VALUES } from "../../shared/util/constants.js";
import { wrongKind } from "../../shared/util/media/by-frame.js";
import { isUrl, joinOutput } from "../../shared/util/paths/is-url.js";
import { useEffect, useMemo, useState } from "../../shared/util/react.js";

export function useShootValidation(ctx) {
  const durationCap = ctx.mode === 'video_continuation' ? CONTINUATION_MAX_SECONDS : DURATION_MAX
  const durationRaw = ctx.durationText.trim()
  const durationSeconds = /^\d+$/.test(durationRaw) ? Number(durationRaw) : null
  const durationOk =
    !durationRaw || (durationSeconds !== null && durationSeconds >= DURATION_MIN && durationSeconds <= durationCap)
  // "auto" lets the service pick 5, 10, 15 or 20 seconds, and it refuses any
  // keyframe index past the length it picks. Absolute anchors and an unknown
  // length cannot both hold, so keyframes mode asks for a real number — and
  // until it has one it keeps the anchors inside the shortest clip auto can
  // return, rather than handing out positions that are already doomed.
  const autoLength = ctx.mode === 'keyframes_to_video' && !durationRaw
  const maxFrame =
    durationOk && durationSeconds
      ? Math.min(MAX_FRAME, durationSeconds * FPS)
      : autoLength
        ? DURATION_MIN * FPS
        : MAX_FRAME
  const outputPath = joinOutput(ctx.outputFolder, ctx.filename)

  // Reframes are baked when the choice is made, not at submit: a canvas pass
  // per still would otherwise sit between Generate and the request. Keyed by
  // source + choice + ratio, so changing the output ratio re-bakes and going
  // back to a choice already made costs nothing.
  const [reframed, setReframed] = useState({})
  const reframeJobs = useMemo(() => {
    if (ctx.mode !== 'keyframes_to_video' || !RATIO_VALUES[ctx.aspectRatio]) return []
    return ctx.keyframes
      .filter(row => row.source.trim() && row.fit && row.fit !== 'original' && !isUrl(row.source.trim()))
      .map(row => ({ key: `${row.source.trim()}|${row.fit}|${ctx.aspectRatio}`, source: row.source.trim(), fit: row.fit }))
  }, [ctx.aspectRatio, ctx.keyframes, ctx.mode])

  const reframePending = reframeJobs.some(job => !(job.key in reframed))
  // Lane w39-p4-fix: a bake that failed (no door could read the picture, or it did not decode) blocks Generate for that
  // keyframe; the unframed picture is never sent under a Crop / Pad choice.
  const unframed = useMemo(() => {
    const failed = new Set(reframeJobs.filter(job => job.key in reframed && !reframed[job.key]).map(job => job.key))
    if (!failed.size) return []
    // Numbered as the track's inspector numbers them (every keyframe, by frame).
    return [...ctx.keyframes].sort((a, b) => Number(a.frame) - Number(b.frame))
      .map((row, index) => ({ row, index, key: `${row.source.trim()}|${row.fit}|${ctx.aspectRatio}` }))
      .filter(item => item.row.source.trim() && failed.has(item.key))
  }, [ctx.aspectRatio, ctx.keyframes, reframeJobs, reframed])

  useEffect(() => {
    const missing = reframeJobs.filter(job => !(job.key in reframed))
    if (!missing.length) return undefined
    let live = true
    void Promise.all(
      missing.map(job => reframeImage(job.source, job.fit, ctx.aspectRatio).then(url => [job.key, url]))
    ).then(pairs => {
      if (!live) return
      setReframed(current => {
        const next = { ...current }
        // A failed bake is recorded as '' rather than left absent — otherwise
        // the effect would retry it forever and submit would never unblock.
        for (const [key, url] of pairs) next[key] = url
        return next
      })
    })
    return () => {
      live = false
    }
  }, [ctx.aspectRatio, reframeJobs, reframed])

  // Everything that would make the backend refuse, caught before the round-trip.
  const { blocker, invalidKeyframeIds } = useMemo(() => {
    const invalid = new Set()

    let stranded = 0
    if (ctx.mode === 'keyframes_to_video') {
      const kept = ctx.keyframes.filter(row => row.source.trim())
      const seen = new Map()
      for (const row of kept) {
        const frame = Number(row.frame)
        if (seen.has(frame)) {
          invalid.add(row.id)
          invalid.add(seen.get(frame))
        } else {
          seen.set(frame, row.id)
        }
        if (!Number.isInteger(frame) || frame < 0 || frame > maxFrame) invalid.add(row.id)
        if (frame > maxFrame) stranded += 1
      }
    }

    // Drop and pick are gated as they happen, but a path can also be typed
    // straight into the field — so the same check guards the submit.
    const mismatch =
      ctx.mode === 'image_to_video'
        ? wrongKind(ctx.image, 'image')
        : ctx.mode === 'video_continuation'
          ? wrongKind(ctx.video, 'video')
          : ctx.mode === 'keyframes_to_video'
            ? ctx.keyframes.map(row => wrongKind(row.source, 'image')).find(Boolean) || ''
            : ''

    const reason = !ctx.prompt.trim()
      ? 'No prompt'
      : !durationOk
        ? `Duration must be blank for auto, or ${DURATION_MIN}–${durationCap} seconds.`
        : ctx.mode === 'image_to_video' && !ctx.image.trim()
          ? 'No opening frame.'
          : ctx.mode === 'video_continuation' && !ctx.video.trim()
            ? 'No source clip.'
            : ctx.mode === 'keyframes_to_video' && !ctx.keyframes.some(row => row.source.trim())
              ? 'No keyframe image.'
              : autoLength
                ? `No duration — auto can return a ${DURATION_MIN}s clip and refuse anything pinned after it.`
                : reframePending
                  ? 'Reframing stills…'
                  : unframed.length
                    ? `Keyframe ${unframed[0].index + 1} cannot be ${unframed[0].row.fit === 'fill' ? 'cropped' : 'padded'} to ${ctx.aspectRatio}: its picture could not be read.`
                  : mismatch
                    ? mismatch
                    : stranded
                      ? // The track clamps an overshooting anchor to the right
                        // edge, so this is often the only way to tell that a
                        // keyframe sits one frame past the end.
                        `${stranded} keyframe${stranded > 1 ? 's' : ''} past the ${Math.round(maxFrame / FPS)}s end — park or compress them.`
                      : invalid.size
                        ? `Keyframe positions must be unique whole frames from 0 to ${maxFrame}.`
                        : ''

    return { blocker: reason, invalidKeyframeIds: invalid }
  }, [autoLength, durationCap, durationOk, ctx.aspectRatio, ctx.image, ctx.keyframes, maxFrame, ctx.mode, ctx.prompt, reframePending, unframed, ctx.video])

  // Keep the length something the slider can actually show. Keyframes mode
  // lands on the floor instead of auto, because a pinned index needs a length
  // the service has already committed to; and a restored recipe or a switch to
  // a mode with a shorter cap can leave a stale number behind, which is worth
  // quietly normalising rather than blocking on a value nobody typed.
  useEffect(() => {
    const wanted =
      durationSeconds === null
        ? durationRaw || ctx.mode === 'keyframes_to_video'
          ? DURATION_MIN
          : null
        : Math.min(durationCap, Math.max(DURATION_MIN, durationSeconds))
    if (wanted !== null && String(wanted) !== durationRaw) ctx.setDurationText(String(wanted))
  }, [durationCap, durationRaw, durationSeconds, ctx.mode])

  const activeJobs = useMemo(() => ctx.jobs.filter(isActive), [ctx.jobs])
  // Only a job we are still hearing about holds the queue. Once auto-checks
  // have expired its status is a guess, and holding on a guess would strand
  // every queued clip behind a job that may have died upstream. Letting the
  // submission through costs nothing: if the service really is busy it says
  // so, and BUSY puts the entry straight back at the head.
  const heldByRun = activeJobs.some(job => ctx.now - (job.startedAt || ctx.now) <= MAX_AUTO_POLL_MS)
  const doneJobs = useMemo(() => ctx.jobs.filter(job => !isActive(job)), [ctx.jobs])
  ctx.shootWorkState = {
    submitting: ctx.submitting,
    sending: ctx.sending.current,
    outgoing: ctx.outgoing,
    pending: ctx.pending,
    jobs: ctx.jobs,
    heldQueue: ctx.heldQueue,
    savePending: ctx.contextSavePending,
    saveIssue: Boolean(ctx.projectSaveIssue)
  }

  useEffect(() => {
    ctx.jobsRef.current = ctx.jobs
  }, [ctx.jobs])

  // The status bar's "Video · N" counts what the Video header counts: no take whose cancel is not settled.
  const liveCount = activeJobs.filter(countsAsLive).length + ctx.pending.length
  useEffect(() => {
    $activeJobs.set(liveCount)
  }, [liveCount])

  useEffect(() => () => $activeJobs.set(0), [])

  // A running job gets a per-second clock so the card reads as live between
  // polls; once everything has landed the tick drops to a lazy minute. Hidden
  // windows don't tick at all.
  useEffect(() => {
    const listed = ctx.tab === 'jobs' && ctx.jobs.length
    const live = activeJobs.length || ctx.pending.length
    if (!live && !listed) return
    ctx.setNow(Date.now())
    const timer = setInterval(
      () => {
        if (!document.hidden) ctx.setNow(Date.now())
      },
      live ? 1_000 : 60_000
    )
    return () => clearInterval(timer)
  }, [activeJobs.length, ctx.jobs.length, ctx.pending.length, ctx.tab])
  return {
  durationCap, durationRaw, durationSeconds, durationOk,
  autoLength, maxFrame, outputPath, reframed,
  setReframed, reframeJobs, reframePending, blocker,
  invalidKeyframeIds, activeJobs, heldByRun, doneJobs
  };
}
