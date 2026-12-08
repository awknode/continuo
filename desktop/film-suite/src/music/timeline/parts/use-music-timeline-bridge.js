// Stage F3a: useMusicTimelineBridge; preserve call position and hook order.
import { $audioEffectsApi, $audioStemsApi, setAudioMode } from "../../../audio/audio-mode.js";
import { audioActor, setAudioInspOpen } from "../../../audio/audio-edit-inspector.js";
import { usePluginEvent, usePollInterval, usePushMode } from "../../../shared/api/plugin-events.js";
import { rest } from "../../../shared/api/runtime.js";
import { useCallback, useEffect, useRef } from "../../../shared/util/react.js";
import { musicBridgeSnapshot } from "../../pro/music-bridge-snapshot.js";
import { smapSetHidden } from "../../map/song-map-rows.js";

// Below the agent's 3 s ack wait, so one missed push hint never withdraws an action (M-202).
const MUSIC_BRIDGE_EVENT_ACTIONS_MS = 2_000
// HER-048 (frame-bridge.js rule): a failed state publish (a backend timeout, e.g. while a project loads) is sent again
// this soon, so the window stays fresh for Hermes (20 s) between 15 s heartbeats; only a missing route (404) waits for the next beat.
const MUSIC_BRIDGE_RETRY_MS = 2_000
const musicBridgeRouteMissing = e => (e && e.statusCode === 404) || /^404\b/.test(String((e && e.message) || e))
// What counts as a change worth publishing at once: the snapshot, without the playhead while playing.
const musicBridgeSemantic = input => {
  const snap = musicBridgeSnapshot(input)
  if (snap.transport && snap.transport.playing) snap.transport = { ...snap.transport, logical_time: null }
  // w25-audio2: Bar.Beat and the level move with the playhead; like it, they ride the heartbeat while playing.
  if (snap.transport && snap.transport.playing && snap.music && snap.music.readout) snap.music = { ...snap.music, readout: { ...snap.music.readout, bar_beat: null, level: null } }
  return JSON.stringify(snap)
}

export function useMusicTimelineBridge(ctx) {
  // Weg A1: in event mode the state heartbeat is 15 s, hidden or not (the
  // backend counts a pane as connected for 20 s). Outside event mode: 750 / 350 ms.
  // Lane w11-fixb M-202 (the suite bridge's rule, frame-bridge.js): in event mode actions are read at once on
  // the bridge.action hint and polled every 2 s under it, visible or not. The agent waits 3 s for the ack
  // (_handle_music_action); a hint that never reaches this window left the action unread on an idle window
  // (the old 10 s net ran only while Music was visible) until it was withdrawn.
  const heartbeatMs = usePollInterval(750, 15_000, { keepAlive: true })
  const actionsMs = usePushMode() === 'events' ? MUSIC_BRIDGE_EVENT_ACTIONS_MS : 350
  const actionsAgainRef = useRef(false)
  // The action handler is memoised; grid corrections must act on the draft of THIS render.
  const latestCtxRef = useRef(ctx)
  latestCtxRef.current = ctx
  // P3S-10 Audio (the Image bridge's rule, use-image-bridge.js): the state is published on every change and
  // before every ack, so the ack names a revision whose state already shows the action, and Hermes never reads
  // the state of before its own action. Before: mount + the 15 s heartbeat only (measured in the real app:
  // seek 77 still read 0 s for ~5 s; the next heartbeat bumped the revision and refused a queued action as
  // music_state_conflict).
  const publishGateRef = useRef({ promise: null, again: false, timer: null, retry: null })
  const publishRef = useRef(null)
  const sentSemanticRef = useRef('')
  const acknowledgeBridgeAction = useCallback(async (action, result) => {
    if (!rest || !ctx.bridgeWindowId || !action?.action_id) return
    // Let the change render, then publish it: the ack's revision is the one Hermes reads next.
    await new Promise(resolve => setTimeout(resolve, 60))
    if (publishRef.current) await publishRef.current()
    try {
      await rest('/music/bridge/ack', {
        method: 'POST',
        body: {
          window_id: ctx.bridgeWindowId,
          action_id: action.action_id,
          ack: {
            ok: Boolean(result?.ok),
            reason_code: result?.reason_code || null,
            message: result?.message || null,
            applied: result?.applied || null,
            revision: ctx.bridgeRevisionRef.current,
            context_epoch: ctx.bridgeContextEpoch
          }
        },
        timeoutMs: 5_000
      })
    } catch {
      // The next snapshot remains the truth. A lost acknowledgement is never
      // converted into a success claim by the renderer.
    }
  }, [ctx.bridgeContextEpoch, ctx.bridgeWindowId])

  const handleBridgeAction = useCallback(async action => {
    if (!action || action.window_id !== ctx.bridgeWindowId) return
    const reject = (reasonCode, message) => ({ ok: false, reason_code: reasonCode, message, applied: null })
    if (action.context_epoch && action.context_epoch !== ctx.bridgeContextEpoch) {
      await acknowledgeBridgeAction(action, reject('music_context_mismatch', 'The Music context changed before this action was applied.'))
      return
    }
    if (Number.isInteger(action.expected_revision) && action.expected_revision !== ctx.bridgeRevisionRef.current) {
      // Hermes may have read a revision the server gave a snapshot whose response has not reached this pane yet.
      const inFlight = publishGateRef.current.promise
      if (inFlight) await inFlight.catch(() => {})
    }
    if (Number.isInteger(action.expected_revision) && action.expected_revision !== ctx.bridgeRevisionRef.current) {
      await acknowledgeBridgeAction(action, reject('music_state_conflict', 'The Music state changed; read it again before retrying.'))
      return
    }
    // Lane w24-rest (Audio History): an edit the page makes for this action is Hermes' (History row by Hermes).
    audioActor.current = 'hermes'
    try {
      let result
      switch (action.action) {
        case 'set_selection': {
          const changed = ctx.applySelection(action.payload)
          result = changed
            ? { ok: true, applied: { selection: changed.selection, transport: changed.transport } }
            : reject('music_selection_unavailable', 'The Music selection could not be applied in the current state.')
          break
        }
        case 'seek': {
          const moved = ctx.seek(action.payload.position)
          result = moved
            ? { ok: true, applied: { logical_time: moved.logicalTransportTime } }
            : reject('music_transport_unavailable', 'Audio is not ready for seeking.')
          break
        }
        case 'play': {
          if (ctx.transportRef.current.playing) {
            result = { ok: true, applied: { playing: true } }
          } else {
            const played = await ctx.togglePlay('range')
            result = played
              ? { ok: true, applied: { playing: true } }
              : reject('music_transport_unavailable', 'Audio is not ready for playback.')
          }
          break
        }
        // L5-02: Space for the agent: the song from the playhead to its end.
        case 'play_song': {
          const played = await ctx.togglePlay('song')
          result = played
            ? { ok: true, applied: { playing: true, play_mode: 'song', from: ctx.transportRef.current.logicalTransportTime } }
            : reject('music_transport_unavailable', 'Audio is not ready for playback.')
          break
        }
        case 'pause': {
          if (!ctx.transportRef.current.playing && ctx.audioRef.current?.paused !== false) {
            result = { ok: true, applied: { playing: false } }
          } else {
            const paused = await ctx.togglePlay()
            result = paused
              ? { ok: true, applied: { playing: false } }
              : reject('music_transport_unavailable', 'Audio could not be paused.')
          }
          break
        }
        case 'set_loop':
          ctx.setLoopSelection(Boolean(action.payload.enabled))
          result = { ok: true, applied: { loop: Boolean(action.payload.enabled) } }
          break
        // fs-music4 S3: the inspector's grid corrections, through the same function as the buttons.
        case 'set_tempo_factor':
        case 'nudge_grid':
        case 'beat_here':
        case 'set_bar_one': {
          const gridCorrect = latestCtxRef.current.gridCorrect
          if (typeof gridCorrect !== 'function') { result = reject('music_timing_unavailable', 'Tempo & meter is not available for this track.'); break }
          const kind = action.action === 'set_tempo_factor' ? 'factor' : action.action === 'nudge_grid' ? 'nudge' : action.action === 'set_bar_one' ? 'bar_one' : 'beat_here'
          const arg = action.action === 'set_tempo_factor' ? action.payload.factor : action.action === 'nudge_grid' ? action.payload.ms : null
          const done = gridCorrect(kind, arg)
          result = done && done.ok
            ? { ok: true, applied: { tempo: { bpm: done.body.tempo.bpm, mode: done.body.tempo.mode }, bar_one: done.body.downbeat.mode === 'anchor' ? done.body.downbeat.anchor_seconds : null, ...(done.at ? { snapped_to: done.at.kind } : {}) } }
            : reject(done?.reason || 'music_timing_unavailable', 'The grid correction could not be applied.')
          break
        }
        // p13-aud item 2 (AUD-007): the meter select for the agent (beats per bar), the same edit and save as the hand.
        case 'set_meter': {
          const gridCorrect = latestCtxRef.current.gridCorrect
          if (typeof gridCorrect !== 'function') { result = reject('music_timing_unavailable', 'Tempo & meter is not available for this track.'); break }
          const done = gridCorrect('meter', action.payload.beats_per_bar)
          result = done && done.ok
            ? { ok: true, applied: { meter: { beats_per_bar: done.body.meter.numerator, note_value: done.body.meter.denominator }, bar_one: done.body.downbeat.mode === 'anchor' ? done.body.downbeat.anchor_seconds : null } }
            : reject(done?.reason || 'music_timing_unavailable', 'The meter could not be set.')
          break
        }
        // fs-music4 S4: M, Shift+1-9, 1-9, Ctrl/Alt+arrows for the agent: the same function as the keys, by: hermes.
        case 'add_marker':
        case 'set_cue':
        case 'jump_cue':
        case 'jump_bars': {
          const p = action.payload || {}
          const shortcut = action.action === 'add_marker' ? { kind: 'marker', snap: p.snap === true }
            : action.action === 'set_cue' ? { kind: 'cue-set', n: p.n } : action.action === 'jump_cue' ? { kind: 'cue', n: p.n }
            : { kind: 'bars', direction: p.direction === -1 ? -1 : 1, count: p.count }
          const done = await latestCtxRef.current.markerKey(shortcut, 'hermes')
          result = done && done.ok
            ? { ok: true, applied: done.marker ? { marker: { id: done.marker.id, time: done.marker.time, frame: done.marker.frame, kind: 'music', by: done.marker.by } } : { logical_time: done.time, ...(done.unit ? { unit: done.unit, count: done.count } : {}), ...(done.reason ? { note: done.reason } : {}) } }
            : reject(done?.reason || 'music_marker_unavailable', 'The marker action could not be applied.')
          break
        }
        // L5-04: the Snap toggle (N).
        case 'set_snap':
          ctx.setSnapOn(Boolean(action.payload.enabled))
          result = { ok: true, applied: { snap: Boolean(action.payload.enabled) } }
          break
        case 'set_layers': {
          // The same view toggles as the Accents / Energy checkboxes.
          if (typeof ctx.setLayers !== 'function') { result = reject('music_layers_unavailable', 'The Music view layers are not available.'); break }
          const next = { accents: true, energy: true, ...(ctx.layers || {}) }
          for (const name of ['accents', 'energy']) if (typeof action.payload?.[name] === 'boolean') next[name] = action.payload[name]
          ctx.setLayers(next)
          result = { ok: true, applied: { layers: next } }
          break
        }
        // w7-spur: the track heads' eyes and "+ N hidden" for the agent: hidden is the complete list of hidden track ids
        // (the song map's row ids and 'sections' for the band); [] shows every track. The same list a click changes.
        case 'set_rows': {
          const list = action.payload?.hidden
          if (!Array.isArray(list) || !list.every(id => typeof id === 'string' && /^[a-z0-9_]{1,40}$/.test(id))) { result = reject('music_rows_invalid', 'hidden must be a list of track ids.'); break }
          result = { ok: true, applied: { rows: { hidden: smapSetHidden(list) } } }
          break
        }
        // P8 parity: the I / O / F keys.
        case 'mark_in':
        case 'mark_out': {
          const marked = typeof ctx.markAtPlayhead === 'function' ? ctx.markAtPlayhead(action.action === 'mark_in' ? 'in' : 'out') : null
          result = marked
            ? { ok: true, applied: { selection: { start: marked.start, end: marked.end } } }
            : reject('music_playhead_unavailable', 'There is no playhead to mark at.')
          break
        }
        // fs-inout (E18): the agent starts / stops the song analysis on the page the artist sees (the same as Analyse / Stop).
        case 'analyse': {
          const live = latestCtxRef.current
          const started = typeof live.analyze === 'function' ? await live.analyze(action.payload?.engine || undefined) : null
          result = started && started.ok === true
            ? { ok: true, applied: { job_id: started.job_id, engine: started.engine, status: started.status } }
            : reject('music_analysis_unavailable', 'The analysis could not start.')
          break
        }
        // p13b-aud item 2: Hermes switches the engine select like the hand (the stored result, never an analysis).
        case 'show_engine': {
          const live = latestCtxRef.current
          const shown = typeof live.showEngine === 'function' ? await live.showEngine(action.payload?.engine) : null
          result = shown && shown.ok === true
            ? { ok: true, applied: { engine: shown.engine, analysed: shown.analysed } }
            : reject(shown?.reason || 'music_engine_unavailable', shown?.reason === 'music_analysis_running' ? 'An analysis is running.' : 'That engine cannot be shown.')
          break
        }
        case 'stop_analysis': {
          const live = latestCtxRef.current
          const stopped = live.analyse?.jobId && typeof live.stopAnalysis === 'function' ? await live.stopAnalysis() : null
          result = stopped && stopped.ok === true
            ? { ok: true, applied: { job_id: stopped.job_id, status: stopped.status } }
            : reject('music_analysis_not_running', 'No analysis is running.')
          break
        }
        // w3-audio: Create | Edit of the Audio page, and the stems panel (the same functions as its buttons).
        case 'set_audio_mode': {
          result = setAudioMode(action.payload?.mode) ? { ok: true, applied: { mode: action.payload.mode } } : reject('audio_mode_invalid', 'Mode is create or edit.')
          break
        }
        // w17-ainsp item 1 (AUD-077): Hermes hides / shows the Audio inspector like the ✕ and Ctrl+[.
        case 'set_inspector': {
          result = setAudioInspOpen(action.payload?.open) ? { ok: true, applied: { inspector: { open: action.payload.open } } } : reject('audio_inspector_invalid', 'open must be true or false.')
          break
        }
        case 'stems': {
          const kit = $audioStemsApi.current
          const p = action.payload || {}
          if (!kit) { result = reject('stems_unavailable', 'Open a sound file in Audio Edit first.'); break }
          if (p.split) kit.setSplit(p.split)
          const out = p.do === 'separate' ? await kit.separate(p.split || undefined) : p.do === 'stop' ? await kit.stop() : p.do === 'play' ? await kit.play()
            : p.do === 'to_media' ? await kit.toMedia() : p.do === 'solo' || p.do === 'mute' ? kit.setStem(p.stem, p.do, p.on !== false) : { ok: true }
          result = out && out.ok ? { ok: true, applied: { ...out, stems: kit.state } } : reject((out && out.reason_code) || 'stems_failed', (out && out.message) || 'The stems action failed.')
          break
        }
        // The Effects section (the same functions as its buttons); chain / loudness choose, then apply as asked.
        case 'effects': {
          const kit = $audioEffectsApi.current
          const p = action.payload || {}
          if (!kit) { result = reject('effects_unavailable', 'Open a sound file in Audio Edit first.'); break }
          const pre = p.chain ? kit.setChain(p.chain) : { ok: true }
          const set = pre.ok && p.loudness ? kit.setLoudness(p.loudness) : pre
          const out = !set.ok || p.do === 'chain' || p.do === 'loudness' ? set : p.do === 'apply' ? await kit.apply({ chain: p.chain, loudness: p.loudness }) : p.do === 'stop' ? await kit.stop()
            : p.do === 'play' ? await kit.play() : p.do === 'play_source' ? await kit.playSource() : p.do === 'to_media' ? await kit.toMedia() : { ok: true }
          result = out && out.ok ? { ok: true, applied: { ...out, effects: kit.state } } : reject((out && out.reason_code) || 'effects_failed', (out && out.message) || 'The effects action failed.')
          break
        }
        // fs-inout: Alt+X for the agent (no IN-OUT: the whole song).
        case 'clear_range': {
          const cleared = typeof ctx.clearRange === 'function' ? ctx.clearRange() : null
          result = cleared
            ? { ok: true, applied: { selection: { start: cleared.start, end: cleared.end } } }
            : reject('music_selection_unavailable', 'There is no IN-OUT to clear.')
          break
        }
        case 'fit_selection': {
          if (typeof ctx.fitSelection !== 'function' || !ctx.currentSelection) { result = reject('music_selection_unavailable', 'There is no selection to fit.'); break }
          ctx.fitSelection()
          result = { ok: true, applied: { fit: { start: ctx.currentSelection.start, end: ctx.currentSelection.end } } }
          break
        }
        case 'return_to_in': {
          const moved = ctx.seek(ctx.currentSelection?.start)
          result = moved
            ? { ok: true, applied: { logical_time: moved.logicalTransportTime } }
            : reject('music_transport_unavailable', 'Audio is not ready for returning to IN.')
          break
        }
        case 'reveal_playhead': {
          const revealed = ctx.revealPlayhead()
          result = revealed
            ? { ok: true, applied: { view_center: revealed.viewCenter } }
            : reject('music_playhead_unavailable', 'There is no playhead to reveal.')
          break
        }
        default:
          result = reject('music_action_unsupported', 'This Music action is not supported.')
      }
      await acknowledgeBridgeAction(action, result)
    } catch {
      await acknowledgeBridgeAction(action, reject('music_action_failed', 'The Music action failed without changing the renderer state.'))
    } finally {
      audioActor.current = 'artist'
    }
  }, [acknowledgeBridgeAction, ctx.applySelection, ctx.bridgeContextEpoch, ctx.bridgeWindowId, ctx.currentSelection?.start, ctx.revealPlayhead, ctx.seek, ctx.togglePlay])

  const musicBlockRejectedRef = useRef(false)
  // Resolves with the revision of a snapshot taken after the call: a caller arriving mid-publish waits for one
  // more round instead of being dropped (before, a publish in flight swallowed the next one).
  const publishBridgeSnapshot = useCallback(() => {
    const gate = publishGateRef.current
    if (!rest || !ctx.bridgeWindowId || !ctx.bridgeInputRef.current) return Promise.resolve(ctx.bridgeRevisionRef.current)
    if (gate.promise) { gate.again = true; return gate.promise }
    ctx.bridgePublishInFlightRef.current = true
    gate.promise = (async () => {
      try {
        do {
          gate.again = false
          // A backend from before the "music" block rejects it as an unknown field:
          // publish without it from then on, so the agent keeps the base state.
          const input = musicBlockRejectedRef.current ? { ...ctx.bridgeInputRef.current, music: undefined } : ctx.bridgeInputRef.current
          sentSemanticRef.current = musicBridgeSemantic(ctx.bridgeInputRef.current)
          let response = await rest('/music/bridge/state', {
            method: 'POST',
            body: { window_id: ctx.bridgeWindowId, state: musicBridgeSnapshot(input) },
            timeoutMs: 5_000
          })
          if (response?.ok === false && response.reason_code === 'invalid_music_request' && input.music && !musicBlockRejectedRef.current) {
            musicBlockRejectedRef.current = true
            response = await rest('/music/bridge/state', {
              method: 'POST',
              body: { window_id: ctx.bridgeWindowId, state: musicBridgeSnapshot({ ...input, music: undefined }) },
              timeoutMs: 5_000
            })
          }
          if (response?.ok === true && Number.isInteger(response.revision)) ctx.bridgeRevisionRef.current = response.revision
        } while (gate.again)
      } catch (e) {
        // The file-backed state becomes stale if the backend is unavailable; it
        // must not remain falsely fresh in the agent's view. A timeout is retried soon, not left to the next heartbeat.
        if (!musicBridgeRouteMissing(e) && !gate.retry) gate.retry = setTimeout(() => { gate.retry = null; if (publishRef.current) void publishRef.current() }, MUSIC_BRIDGE_RETRY_MS)
      } finally {
        ctx.bridgePublishInFlightRef.current = false
        gate.promise = null
      }
      return ctx.bridgeRevisionRef.current
    })()
    return gate.promise
  }, [ctx.bridgeWindowId])
  publishRef.current = publishBridgeSnapshot
  // Publish on change: at most one look every 300 ms (a throttle, so continuous renders during playback never
  // starve it); only a changed snapshot is sent (while playing, the moving playhead alone is not a change -
  // the heartbeat carries it; paused, a seek is).
  useEffect(() => {
    const gate = publishGateRef.current
    if (!ctx.bridgeWindowId || gate.timer) return
    gate.timer = setTimeout(() => {
      gate.timer = null
      const input = ctx.bridgeInputRef.current
      if (input && musicBridgeSemantic(input) !== sentSemanticRef.current) void publishBridgeSnapshot()
    }, 300)
  })
  useEffect(() => () => { const gate = publishGateRef.current; publishRef.current = null; if (gate.timer) { clearTimeout(gate.timer); gate.timer = null } if (gate.retry) { clearTimeout(gate.retry); gate.retry = null } }, [])

  const pollBridgeActions = useCallback(async () => {
    if (ctx.bridgeActionPollInFlightRef.current) { actionsAgainRef.current = true; return }
    if (!rest || !ctx.bridgeWindowId) return
    ctx.bridgeActionPollInFlightRef.current = true
    actionsAgainRef.current = false
    try {
      const response = await rest('/music/bridge/actions', {
        method: 'POST',
        body: {
          window_id: ctx.bridgeWindowId,
          since: ctx.bridgeSessionStartedAtRef.current,
          context_epoch: ctx.bridgeContextEpoch
        },
        timeoutMs: 5_000
      })
      for (const action of Array.isArray(response?.actions) ? response.actions : []) {
        if (ctx.bridgeProcessedActionsRef.current.has(action.action_id)) continue
        ctx.bridgeProcessedActionsRef.current.add(action.action_id)
        void handleBridgeAction(action)
      }
    } catch {
      // Polling is the required fallback transport; a later tick retries.
    } finally {
      ctx.bridgeActionPollInFlightRef.current = false
    }
    if (actionsAgainRef.current) void pollBridgeActionsRef.current()
  }, [ctx.bridgeContextEpoch, ctx.bridgeWindowId, handleBridgeAction])
  const pollBridgeActionsRef = useRef(pollBridgeActions)
  pollBridgeActionsRef.current = pollBridgeActions

  useEffect(() => {
    if (!ctx.bridgeWindowId) return undefined
    void publishBridgeSnapshot()
    const timer = heartbeatMs == null ? null : setInterval(() => void publishBridgeSnapshot(), heartbeatMs)
    return () => { if (timer) clearInterval(timer) }
  }, [ctx.bridgeWindowId, publishBridgeSnapshot, heartbeatMs])

  // Keyed on the window, the context and the interval only: the handler's identity changes with every
  // render that brings a new seek/selection callback, and re-running this effect then sent an extra
  // /music/bridge/actions poll while Music was hidden (push c). The ref always calls the latest handler.
  useEffect(() => {
    if (!ctx.bridgeWindowId) return undefined
    void pollBridgeActionsRef.current()
    const timer = actionsMs == null ? null : setInterval(() => void pollBridgeActionsRef.current(), actionsMs)
    return () => { if (timer) clearInterval(timer) }
  }, [ctx.bridgeWindowId, ctx.bridgeContextEpoch, actionsMs])

  usePluginEvent('bridge.action', payload => {
    if (payload.surface && payload.surface !== 'music') return
    if (payload.window_id && payload.window_id !== ctx.bridgeWindowId) return
    void pollBridgeActionsRef.current()
  })
  return {

  };
}
