// Stage F3a: useMusicTransportActions; preserve call position and hook order.
import { rest } from "../../../shared/api/runtime.js";
import { frameJob } from "../../../page/frame/frame-jobs.js";

// Analysis jobs the Jobs popover shows, settled when the job is done, stopped or failed.
const analyseDone = new Map()
import { isUrl } from "../../../shared/util/paths/is-url.js";
import { useCallback, useEffect } from "../../../shared/util/react.js";
import { musicSeekLogical, musicTransportKeyboardStep, musicTransportMediaOut, musicTransportPlayAttempt, musicTransportPlayPlan, musicTransportScrubTransition, musicTransportSelectionEdit } from "../../transport/format-music-time.js";
import { musicSelectionOptions } from "../../transport/music-transport-transition.js";
import { musicShortcutStep } from "../../transport/music-shortcuts.js";
import { requestContext } from "../../../project/context/request-context.js";

// fs-inout (E18): the surface before an analysis: the song's length and proxy, no beats, bars, sections or tempo.
export function musicTimeOnlyAnalysis(opened) {
  return {
    time_only: true,
    track_sha256: opened.track_sha256,
    proxy_path: opened.proxy_path,
    decoded_audio: { duration_seconds: Number(opened.duration) || 0 },
    beats: [], downbeats: [], sections: [], accents: [], energy: [],
    tempo_global: { bpm: null, status: 'none' },
    meter: { value: null, status: 'none' }
  }
}

export function useMusicTransportActions(ctx) {
  // fs-inout (E18): opening a song never analyses it. /music/open answers its length, waveform and playback proxy,
  // and the stored analysis of the same file content when there is one. Without one the surface is time only
  // (musicTimeOnlyAnalysis: no beats, bars or sections); "Analyse" (or the agent) starts the analysis as a job.
  // p13b-aud item 2 (maintainer decision): open(engine) shows that engine's stored analysis (never another engine's
  // under its name); without one the surface is time only and Analyse runs that engine.
  const open = useCallback(async (engine) => {
    const source = ctx.source
    const named = engine === 'beat_this' || engine === 'librosa' ? engine : null
    if (!source || isUrl(source)) {
      ctx.setError('Music needs a local track on the desktop backend.')
      return
    }
    ctx.setBusy(true)
    ctx.setError('')
    try {
      let opened = await rest('/music/open', { method: 'POST', body: { path: source, ...requestContext(ctx.approvedRoots), ...(named ? { engine: named } : {}) }, timeoutMs: 120_000 })
      // Lane p12-aud (AUD-003/059; charter audio owner decisions 4 and 10): waveform and transport never depend on the
      // analysis. When the song cannot be opened through the engine (e.g. "numpy not installed"), the waveform comes
      // from /music/peaks (the FFmpeg proxy) and the fact goes to Analyse (disabled, tooltip), never onto the canvas.
      if (opened && opened.ok !== true && !opened.reason_code) {
        const fact = String(opened.error || opened.message || '')
        const p = await rest('/music/peaks', { method: 'POST', body: { path: source, ...requestContext(ctx.approvedRoots) }, timeoutMs: 120_000 }).catch(() => null)
        const seconds = p && Array.isArray(p.peaks) && p.peaks.length ? Number(p.duration) || p.peaks.length / (Number(p.buckets_per_sec) || 200) : 0
        if (seconds > 0) opened = { ok: true, track_sha256: p.track_sha256 || null, duration: seconds, proxy_path: p.proxy_path || source, peaks: p.peaks, buckets_per_sec: p.buckets_per_sec, analysed: false, analysis: null, engines: [], analysis_error: fact }
      }
      if (!opened || opened.ok !== true) throw new Error(opened?.error || opened?.message || 'That track could not be opened.')
      ctx.setAnalyse({ status: opened.analysed ? 'done' : 'none', progress: opened.analysed ? 1 : 0, jobId: null, engines: opened.engines || [], engine: opened.engine || named || opened.default_engine || 'librosa', stored: Array.isArray(opened.stored_engines) ? opened.stored_engines : [], error: opened.analysis_error || '' })
      ctx.onAnalysis(opened.analysed && opened.analysis ? opened.analysis : musicTimeOnlyAnalysis(opened), source)
      ctx.onPeaks({ peaks: opened.peaks || [], buckets_per_sec: opened.buckets_per_sec }, source)
      ctx.peaksRef.current = { source, peaks: { peaks: opened.peaks || [], buckets_per_sec: opened.buckets_per_sec } }
      return opened
    } catch (caught) {
      ctx.setError(caught instanceof Error ? caught.message : 'That track could not be opened.')
      return null
    } finally {
      ctx.setBusy(false)
    }
  }, [ctx.approvedRoots, ctx.onAnalysis, ctx.onPeaks, ctx.source])

  const finishJob = (status, source) => {
    if (source !== ctx.source) return
    if (status.status === 'done' && status.analysis) {
      // p13b-aud item 2: the select names the engine whose numbers are shown (a Beat This! run that fell back is librosa's).
      const record = status.analysis.engine && typeof status.analysis.engine === 'object' ? status.analysis.engine : null
      const ran = record ? (record.id === 'beat_this' ? 'beat_this' : 'librosa') : null
      ctx.setAnalyse(current => ({ ...current, status: 'done', progress: 1, jobId: null, ...(ran ? { engine: ran, stored: [...new Set([...(current.stored || []), ran])] } : {}) }))
      // The IN-OUT set before the analysis stays (the host resets the selection on a new analysis).
      const kept = ctx.currentSelection
      ctx.onAnalysis(status.analysis, source)
      if (kept && typeof ctx.onSelection === 'function') ctx.onSelection({ start: kept.start, end: kept.end })
      const peaks = ctx.peaksRef.current
      if (peaks && peaks.source === source) ctx.onPeaks(peaks.peaks, source)
    } else if (status.status === 'stopped') {
      ctx.setAnalyse(current => ({ ...current, status: 'none', progress: 0, jobId: null }))
    } else {
      ctx.setAnalyse(current => ({ ...current, status: 'none', progress: 0, jobId: null }))
      ctx.setError(status.error || status.message || 'The analysis did not finish.')
    }
  }
  const watchJob = (jobId, source) => {
    const token = (ctx.analysePollRef.current = { jobId, live: true })
    const tick = async () => {
      if (!token.live) return
      let status = null
      try { status = await rest('/music/analyse/status', { method: 'POST', body: { job_id: jobId }, timeoutMs: 15_000 }) } catch { status = null }
      if (!token.live) return
      if (status && status.ok === true && status.status === 'running') {
        ctx.setAnalyse(current => current.jobId === jobId ? { ...current, progress: Number(status.progress) || 0, stage: status.stage || '' } : current)
        setTimeout(tick, 400)
        return
      }
      token.live = false
      const settle = analyseDone.get(jobId); analyseDone.delete(jobId)
      if (settle) settle(status && (status.status === 'done' || status.status === 'stopped') ? status : { error: (status && (status.error || status.message)) || 'The analysis did not finish.' })
      finishJob(status || { status: 'error', error: 'The analysis did not answer.' }, source)
    }
    setTimeout(tick, 250)
  }
  const analyze = async (engine) => {
    const source = ctx.source
    if (!source || isUrl(source)) {
      ctx.setError('Music analysis needs a local track on the desktop backend.')
      return null
    }
    ctx.setError('')
    const chosen = engine || ctx.analyse.engine || undefined
    try {
      const started = await rest('/music/analyse/start', { method: 'POST', body: { path: source, ...requestContext(ctx.approvedRoots), ...(chosen ? { engine: chosen } : {}) }, timeoutMs: 30_000 })
      if (!started || started.ok !== true) throw new Error(started?.error || started?.message || 'The analysis could not start.')
      ctx.setAnalyse(current => ({ ...current, status: 'running', progress: Number(started.progress) || 0, stage: started.stage || '', jobId: started.job_id, engine: started.engine || chosen }))
      // Continuo bar: the analysis is a job of the Jobs popover until it is done, stopped or failed (lane w1-frame).
      if (started.status === 'running') { frameJob('music', 'Beat analysis', () => new Promise(resolve => analyseDone.set(started.job_id, resolve))).catch(() => {}); watchJob(started.job_id, source) }
      else finishJob(started, source)
      return started
    } catch (caught) {
      ctx.setError(caught instanceof Error ? caught.message : 'The analysis could not start.')
      return null
    }
  }
  const stopAnalysis = async () => {
    const jobId = ctx.analyse.jobId
    if (!jobId) return null
    return rest('/music/analyse/stop', { method: 'POST', body: { job_id: jobId }, timeoutMs: 15_000 }).catch(() => null)
  }

  useEffect(() => {
    if (!ctx.source || isUrl(ctx.source)) {
      ctx.hydrationSourceRef.current = ''
      return undefined
    }
    if (!ctx.surfaceVisible || ctx.analysis || ctx.hydrationSourceRef.current === ctx.source) return undefined
    ctx.hydrationSourceRef.current = ctx.source
    if (ctx.analysePollRef.current) ctx.analysePollRef.current.live = false
    void open()
    return undefined
  }, [ctx.analysis, open, ctx.source, ctx.surfaceVisible])

  // L5-02: mode 'song' plays from the playhead to the end of the song (Space);
  // mode 'range' plays IN -> OUT (the Play button, Shift+Space), looping when
  // Loop is on.
  // Any press while playing pauses.
  const togglePlay = useCallback(async (mode = 'range') => {
    const audio = ctx.audioRef.current
    const current = ctx.transportRef.current
    if (!audio || !ctx.currentSelection || !current.ready || current.status === 'error') return false
    const sourceToken = current.sourceToken
    const song = mode === 'song'
    if (current.playing || !audio.paused) {
      ctx.activePlayAttemptRef.current?.cancel()
      ctx.activePlayAttemptRef.current = null
      audio.pause()
      return true
    }
    const plan = musicTransportPlayPlan(
      current.logicalTransportTime,
      audio.currentTime,
      song ? 0 : ctx.currentSelection.start,
      song ? ctx.duration : ctx.currentSelection.end,
      ctx.duration,
      current.mediaDuration,
      { mediaOut: musicTransportMediaOut, seekLogical: musicSeekLogical }
    )
    if (!plan) return false
    if (ctx.playModeRef) ctx.playModeRef.current = song ? 'song' : 'range'
    ctx.setPlayMode?.(song ? 'song' : 'range')
    if (plan.shouldSeek) {
      audio.currentTime = plan.physicalTime
      const next = { ...ctx.transportRef.current, logicalTransportTime: plan.logicalTransportTime }
      ctx.transportRef.current = next
      ctx.setTransport(next)
      ctx.setPlayhead(next.logicalTransportTime)
    }
    const attempt = musicTransportPlayAttempt(
      audio,
      ctx.transportRef,
      ctx.playIntentRef,
      sourceToken,
      ctx.updateTransport,
      ctx.setError,
      ctx.playAcceptanceRef
    )
    ctx.activePlayAttemptRef.current = attempt
    void attempt.promise.then(() => {
      if (ctx.activePlayAttemptRef.current === attempt) ctx.activePlayAttemptRef.current = null
    })
    const result = await attempt.promise
    return result.status === 'playing'
  }, [ctx.currentSelection, ctx.duration, ctx.updateTransport])

  const seek = useCallback(time => {
    const audio = ctx.audioRef.current
    const current = ctx.transportRef.current
    if (!audio || !current.mediaDuration || !current.ready || current.status === 'error') return null
    const result = musicSeekLogical(time, ctx.duration, current.mediaDuration)
    if (!result) return null
    audio.currentTime = result.physicalTime
    const next = { ...ctx.transportRef.current, logicalTransportTime: result.logicalTransportTime }
    ctx.transportRef.current = next
    ctx.setTransport(next)
    ctx.setPlayhead(next.logicalTransportTime)
    return result
  }, [ctx.duration])

  const nudgePlayhead = useCallback((key, shiftKey) => {
    const current = Number.isFinite(ctx.playhead) ? ctx.playhead : ctx.currentSelection?.start
    // P8: one frame per arrow, Shift one beat (the same step as the module keys).
    if (key !== 'ArrowLeft' && key !== 'ArrowRight') return false
    const next = musicShortcutStep(current, key === 'ArrowRight' ? 1 : -1, shiftKey, ctx.analysis?.beats, ctx.duration)
    if (next === null) return false
    seek(next)
    return true
  }, [ctx.analysis, ctx.currentSelection?.start, ctx.duration, ctx.playhead, seek])

  const commitScrub = useCallback((type, position) => {
    const current = ctx.transportRef.current
    const result = musicTransportScrubTransition(
      current,
      { type, position },
      ctx.duration,
      current.mediaDuration,
      { seekLogical: musicSeekLogical }
    )
    if (!result) return
    const { physicalSeekTime, ...nextTransport } = result
    ctx.transportRef.current = nextTransport
    ctx.setTransport(nextTransport)
    ctx.setPlayhead(nextTransport.logicalTransportTime)
    const audio = ctx.audioRef.current
    if (audio && physicalSeekTime !== null) audio.currentTime = physicalSeekTime
  }, [ctx.duration])

  const startScrub = useCallback(position => {
    const audio = ctx.audioRef.current
    ctx.activePlayAttemptRef.current?.cancel()
    ctx.activePlayAttemptRef.current = null
    audio?.pause()
    commitScrub('begin', position)
  }, [commitScrub])

  const moveScrub = useCallback(position => {
    commitScrub('move', position)
    if (ctx.scrubFrameRef.current !== null) return
    ctx.scrubFrameRef.current = requestAnimationFrame(() => {
      ctx.scrubFrameRef.current = null
      commitScrub('frame')
    })
  }, [commitScrub])

  const endScrub = useCallback(position => {
    ctx.cancelPendingScrub()
    commitScrub('end', position)
  }, [ctx.cancelPendingScrub, commitScrub])

  const applySelection = useCallback(nextSelection => {
    const current = ctx.transportRef.current
    const result = musicTransportSelectionEdit(
      current,
      nextSelection,
      ctx.duration,
      ctx.maxGenerationSeconds,
      { normalizeSelection: musicSelectionOptions(ctx.variant).normalizeSelection, seekLogical: musicSeekLogical }
    )
    if (!result) return null
    // L5-02 (pro surface): IN / OUT are a range to loop and to send to Shoot, not a
    // fence around the playhead. Editing them moves the playhead only while IN -> OUT
    // is playing (it pauses at the new boundary, as before); otherwise it stays put.
    const rangePlaying = (current.playing || Boolean(ctx.activePlayAttemptRef.current)) && (!ctx.playModeRef || ctx.playModeRef.current !== 'song')
    if (ctx.variant === 'pro' && !rangePlaying) {
      ctx.onSelection(result.selection)
      return { ...result, transport: { ...current }, physicalSeekTime: null, shouldPause: false }
    }
    const audio = ctx.audioRef.current
    if (result.shouldPause && (current.playing || ctx.activePlayAttemptRef.current)) {
      ctx.activePlayAttemptRef.current?.cancel()
      ctx.activePlayAttemptRef.current = null
      audio?.pause()
    }
    if (audio && result.physicalSeekTime !== null) audio.currentTime = result.physicalSeekTime
    ctx.transportRef.current = result.transport
    ctx.setTransport(result.transport)
    ctx.setPlayhead(result.transport.logicalTransportTime)
    ctx.onSelection(result.selection)
    return result
  }, [ctx.duration, ctx.maxGenerationSeconds, ctx.onSelection])
  // p13b-aud item 2: the engine select (by hand or Hermes show_engine) shows that engine's stored result, no analysis.
  const showEngine = async (engine) => {
    if (engine !== 'beat_this' && engine !== 'librosa') return { ok: false, reason: 'music_engine_unknown' }
    if (ctx.analyse.status === 'running') return { ok: false, reason: 'music_analysis_running' }
    if (ctx.analyse.engine === engine && ctx.analyse.status === 'done') return { ok: true, engine, analysed: true }
    const opened = await open(engine)
    return opened ? { ok: true, engine, analysed: opened.analysed === true } : { ok: false, reason: 'music_open_failed' }
  }
  return {
  analyze, stopAnalysis, showEngine, togglePlay, seek, nudgePlayhead,
  startScrub, moveScrub, endScrub, applySelection
  };
}
