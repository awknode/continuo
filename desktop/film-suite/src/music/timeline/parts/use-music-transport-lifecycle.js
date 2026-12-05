// Stage F3a: useMusicTransportLifecycle; preserve call position and hook order.
import { useCallback, useEffect } from "../../../shared/util/react.js";
import { formatMusicTime, musicObservePhysical, musicTransportContinuePlayback, musicTransportMediaOut, musicTransportOwnsSource, musicTransportPlayAttempt, musicTransportPlaybackStep, musicTransportRafStep, musicTransportRevealPlayhead, musicTransportSourceWiring, musicTransportViewportFollow, musicTransportVisibilityTransition, parseMusicTime } from "../../transport/format-music-time.js";
import { musicSelectionMutation, musicSelectionOptions, musicTransportTransition } from "../../transport/music-transport-transition.js";

export function useMusicTransportLifecycle(ctx) {
  const cancelPendingScrub = useCallback(() => {
    if (ctx.scrubFrameRef.current !== null) {
      cancelAnimationFrame(ctx.scrubFrameRef.current)
      ctx.scrubFrameRef.current = null
    }
  }, [])

  const pauseForHiddenSurface = useCallback(() => {
    const audio = ctx.audioRef.current
    const current = ctx.transportRef.current
    ctx.activePlayAttemptRef.current?.cancel()
    ctx.activePlayAttemptRef.current = null
    audio?.pause()
    cancelPendingScrub()
    if (ctx.rafRef.current !== null) {
      cancelAnimationFrame(ctx.rafRef.current)
      ctx.rafRef.current = null
    }
    if (!current.playing) return
    const next = musicTransportVisibilityTransition(
      current,
      { type: 'hidden', physicalTime: audio?.currentTime },
      ctx.playModeRef?.current === 'song' ? ctx.duration : ctx.currentSelection?.end,
      ctx.duration,
      current.mediaDuration,
      { mediaOut: musicTransportMediaOut, observePhysical: musicObservePhysical }
    )
    ctx.transportRef.current = next
    ctx.setTransport(next)
    ctx.setPlayhead(next.logicalTransportTime)
  }, [cancelPendingScrub, ctx.currentSelection?.end, ctx.duration])

  const republishVisibleSurface = useCallback(() => {
    const current = ctx.transportRef.current
    if (!current.visibilityPaused) return
    const next = musicTransportVisibilityTransition(
      current,
      { type: 'visible' },
      ctx.currentSelection?.end,
      ctx.duration,
      current.mediaDuration,
      { mediaOut: musicTransportMediaOut, observePhysical: musicObservePhysical }
    )
    ctx.transportRef.current = next
    ctx.setTransport(next)
    ctx.setPlayhead(next.republishLogicalTransportTime)
  }, [ctx.currentSelection?.end, ctx.duration])

  // w20-song AUD-013 (Logic / Resolve: the transport keeps running while you switch pages): leaving the Audio page
  // for another page of the suite keeps the song playing (the hidden surface still follows it and publishes
  // surface_visible=false); a window that is hidden (visibilitychange below) still pauses.
  useEffect(() => {
    const wasVisible = ctx.surfaceWasVisibleRef.current
    ctx.surfaceWasVisibleRef.current = ctx.surfaceVisible
    if (ctx.surfaceVisible && !wasVisible) republishVisibleSurface()
  }, [republishVisibleSurface, ctx.surfaceVisible])

  // One transport at a time: another player of the page (Cut, Source, a Media preview) starting pauses the song.
  useEffect(() => {
    if (typeof document === 'undefined') return undefined
    const onOtherPlay = event => {
      const audio = ctx.audioRef.current
      if (audio && event.target !== audio && event.target instanceof HTMLMediaElement && !audio.paused) audio.pause()
    }
    document.addEventListener('play', onOtherPlay, true)
    return () => document.removeEventListener('play', onOtherPlay, true)
  }, [])

  useEffect(() => () => cancelPendingScrub(), [cancelPendingScrub])


  useEffect(() => {
    if (!ctx.currentSelection) return
    // fs-inout: only IN set (the range runs to the end) = OUT reads "–".
    const openEnd = ctx.variant === 'pro' && ctx.currentSelection.start > 1e-6 && ctx.currentSelection.end >= ctx.duration - 1e-6
    ctx.setTimeFields({
      in: formatMusicTime(ctx.currentSelection.start, true),
      out: openEnd ? '–' : formatMusicTime(ctx.currentSelection.end, true),
      // w18-aedit item 5 (AUD-083; DESIGN.md "Audio writes positions and lengths as m:ss.mmm"): the pro transport's Length.
      length: ctx.variant === 'pro' ? formatMusicTime(ctx.currentSelection.end - ctx.currentSelection.start, true) : (ctx.currentSelection.end - ctx.currentSelection.start).toFixed(3)
    })
  }, [ctx.currentSelection?.end, ctx.currentSelection?.start])

  const commitTimeField = (field, value) => {
    if (!ctx.currentSelection) return
    const parsed = parseMusicTime(value)
    if (parsed === null) return
    if (field === 'length') {
      ctx.applySelection(
        musicSelectionMutation(ctx.currentSelection, "field-length", parsed, ctx.duration, ctx.maxGenerationSeconds, musicSelectionOptions(ctx.variant))
      )
      return
    }
    ctx.applySelection(
      musicSelectionMutation(ctx.currentSelection, field === 'in' ? "field-in" : "field-out", parsed, ctx.duration, ctx.maxGenerationSeconds, musicSelectionOptions(ctx.variant))
    )
  }

  const fitSelection = () => {
    if (!ctx.currentSelection || !ctx.duration) return
    ctx.setFollowSuspended(true)
    const targetSpan = Math.min(ctx.duration, Math.max(5, (ctx.currentSelection.end - ctx.currentSelection.start) * 1.25))
    ctx.setViewCenter((ctx.currentSelection.start + ctx.currentSelection.end) / 2)
    ctx.setZoom(Math.max(1, ctx.duration / targetSpan))
  }

  const changeZoom = useCallback(value => {
    ctx.setFollowSuspended(true)
    ctx.setZoom(value)
  }, [])

  const changeViewCenter = useCallback(value => {
    ctx.setFollowSuspended(true)
    ctx.setViewCenter(value)
  }, [])

  const revealPlayhead = useCallback(() => {
    if (!Number.isFinite(ctx.playhead) || !ctx.duration) return null
    const revealed = musicTransportRevealPlayhead(ctx.viewStart, ctx.viewEnd, ctx.playhead, ctx.duration)
    if (!revealed) return null
    ctx.setFollowSuspended(false)
    ctx.setViewCenter(revealed.viewCenter)
    return revealed
  }, [ctx.duration, ctx.playhead, ctx.viewEnd, ctx.viewStart])

  useEffect(() => {
    if (!ctx.duration) return
    ctx.setViewCenter(ctx.currentSelection ? (ctx.currentSelection.start + ctx.currentSelection.end) / 2 : ctx.duration / 2)
    ctx.setZoom(current => Math.min(current, Math.max(1, ctx.duration / 5)))
  }, [ctx.duration, ctx.currentSelection?.end, ctx.currentSelection?.start])

  useEffect(() => {
    if (ctx.playhead === null || !ctx.duration) return
    const followed = musicTransportViewportFollow(
      ctx.viewStart,
      ctx.viewEnd,
      ctx.playhead,
      ctx.duration,
      ctx.transport.playing,
      ctx.followSuspended,
      { reveal: musicTransportRevealPlayhead }
    )
    if (followed && followed.viewCenter !== ctx.viewCenter) ctx.setViewCenter(followed.viewCenter)
  }, [ctx.duration, ctx.followSuspended, ctx.playhead, ctx.transport.playing, ctx.viewCenter, ctx.viewEnd, ctx.viewStart])

  const updateTransport = useCallback(event => {
    ctx.setTransport(current => {
      const next = musicTransportTransition(current, event, { ownsSource: musicTransportOwnsSource })
      ctx.transportRef.current = next
      return next
    })
  }, [])

  const applyPlaybackStep = useCallback((physicalTime, sourceToken) => {
    const current = ctx.transportRef.current
    const selectionSnapshot = ctx.selectionRef.current
    const evidenceDuration = ctx.durationRef.current
    if (!musicTransportOwnsSource(current, sourceToken) || !selectionSnapshot || !current.mediaDuration) return
    // L5-02: the song plays to its end (no loop); IN -> OUT stops or loops at OUT.
    const song = ctx.playModeRef?.current === 'song'
    const result = musicTransportRafStep(
      current,
      physicalTime,
      song ? 0 : selectionSnapshot.start,
      song ? evidenceDuration : selectionSnapshot.end,
      evidenceDuration,
      current.mediaDuration,
      song ? false : ctx.loopSelectionRef.current,
      { mediaOut: musicTransportMediaOut, observePhysical: musicObservePhysical, playbackStep: musicTransportPlaybackStep }
    )
    if (!result) return
    const { physicalSeekTime, shouldPause, shouldContinue, shouldResume, displayOnly, ...nextTransport } = result
    ctx.transportRef.current = nextTransport
    ctx.setTransport(nextTransport)
    ctx.setPlayhead(nextTransport.logicalTransportTime)
    const audio = ctx.audioRef.current
    if (audio && physicalSeekTime !== null) audio.currentTime = physicalSeekTime
    if (audio && shouldPause) {
      ctx.activePlayAttemptRef.current?.cancel()
      ctx.activePlayAttemptRef.current = null
      audio.pause()
    }
    if (audio) {
      const continuePlayback = () => {
        const attempt = musicTransportPlayAttempt(
          audio,
          ctx.transportRef,
          ctx.playIntentRef,
          sourceToken,
          updateTransport,
          ctx.setError,
          ctx.playAcceptanceRef
        )
        ctx.activePlayAttemptRef.current = attempt
        void attempt.promise.then(() => {
          if (ctx.activePlayAttemptRef.current === attempt) ctx.activePlayAttemptRef.current = null
        })
      }
      musicTransportContinuePlayback(audio, result, { playAttempt: continuePlayback })
    }
    return shouldContinue
  }, [])

  useEffect(() => {
    const audio = ctx.audioRef.current
    const next = musicTransportTransition(
      ctx.transportRef.current,
      { type: ctx.playbackSrc ? 'source' : 'unmount' },
      { ownsSource: musicTransportOwnsSource }
    )
    ctx.transportRef.current = next
    ctx.setTransport(next)
    ctx.setPlayhead(next.logicalTransportTime)
    if (!audio) return undefined
    const sourceToken = next.sourceToken
    const cleanup = musicTransportSourceWiring(audio, ctx.playbackSrc, sourceToken, {
      currentAudio: () => ctx.audioRef.current,
      transportRef: ctx.transportRef,
      playAcceptanceRef: ctx.playAcceptanceRef,
      evidenceDuration: ctx.duration,
      updateTransport,
      onPlaybackStep: applyPlaybackStep,
      invalidatePlay: () => {
        ctx.activePlayAttemptRef.current?.cancel()
        ctx.activePlayAttemptRef.current = null
      }
    })
    return () => {
      if (ctx.proxySrcRef.current !== ctx.proxySrc) cancelPendingScrub()
      cleanup?.()
    }
  }, [cancelPendingScrub, ctx.duration, ctx.playbackSrc, updateTransport])

  useEffect(() => {
    if (!ctx.transport.playing || !ctx.currentSelection || !ctx.transport.mediaDuration) return undefined
    const sourceToken = ctx.transport.sourceToken
    const tick = () => {
      ctx.rafRef.current = null
      if (!musicTransportOwnsSource(ctx.transportRef.current, sourceToken) || !ctx.transportRef.current.playing) return
      const shouldContinue = applyPlaybackStep(ctx.audioRef.current?.currentTime, sourceToken)
      if (shouldContinue && ctx.transportRef.current.playing) ctx.rafRef.current = requestAnimationFrame(tick)
    }
    ctx.rafRef.current = requestAnimationFrame(tick)
    return () => {
      if (ctx.rafRef.current !== null) cancelAnimationFrame(ctx.rafRef.current)
      ctx.rafRef.current = null
    }
  }, [applyPlaybackStep, ctx.currentSelection, ctx.transport.mediaDuration, ctx.transport.playing, ctx.transport.sourceToken])

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        pauseForHiddenSurface()
      } else if (ctx.surfaceVisible) {
        republishVisibleSurface()
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => document.removeEventListener('visibilitychange', onVisibilityChange)
  }, [pauseForHiddenSurface, republishVisibleSurface, ctx.surfaceVisible])
  return {
  cancelPendingScrub, commitTimeField, fitSelection, changeZoom,
  changeViewCenter, revealPlayhead, updateTransport
  };
}
