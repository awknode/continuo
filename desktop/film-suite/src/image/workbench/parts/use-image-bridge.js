// Stage F3a: useImageBridge; preserve call position and hook order.
import { createMusicBridgeWindowId } from "../../../music/pro/music-bridge-snapshot.js";
import { isEventMode, usePluginEvent, usePollInterval, usePushMode } from "../../../shared/api/plugin-events.js";
import { rest } from "../../../shared/api/runtime.js";
import { registerBridgeOperations } from "./bridge-operations.js";
import { useCallback, useEffect, useRef, useState } from "../../../shared/util/react.js";
import { IMAGE_BRIDGE_NOTE_MS, bridgeText, imageBridgeSnapshot } from "../../bridge/image-bridge-schema.js";
import { IMAGE_BUILDER_AXES, countPromptWords, imageTileKey } from "../../builder-model/status-poll-limit.js";
import { LORA_MAX } from "../../loras/lora-api.js";
import { DEVELOP_GROUPS } from "../../develop/develop-doc.js";
import { panelBridgeAction, panelSnapshot } from "../../panel/panel-bridge.js";
import { targetBridgeAction, targetModelSnapshot } from "../../panel/target-bridge.js";
import { modelBridgeAction } from "../../panel/model-bridge.js";
import { addReference, referencesSnapshot, refSlot, removeReference } from "../../components/reference-strip.js";
import { editsSettle } from "../../selection/sel-history-store.js";
import { recordImageStep } from "../../history/image-steps.js";
import { breakSettingsMerge } from "../../history/settings-undo.js";

// Below the agent's 4 s ack wait, so one missed push hint never withdraws an action (M-202).
const IMAGE_BRIDGE_EVENT_ACTIONS_MS = 2_000
// HER-048 (frame-bridge.js rule): a failed state publish (a backend timeout, e.g. while a project loads) is sent again
// this soon, so the pane stays fresh for Hermes (20 s) between 15 s heartbeats; only a missing route (404) waits for the next beat.
const IMAGE_BRIDGE_RETRY_MS = 2_000
const imageBridgeRouteMissing = e => (e && e.statusCode === 404) || /^404\b/.test(String((e && e.message) || e))
// What the agent can act on; the running clock alone is not a change.
const bridgeSemantic = state => JSON.stringify({ ...state, job: state && state.job ? { ...state.job, elapsed_seconds: 0 } : null })

export function useImageBridge(ctx) {
  const [bridgeWindowId] = useState(() => createMusicBridgeWindowId())
  const [agentNote, setAgentNote] = useState(null)
  const varyBridgeRef = useRef(null)
  // The Edit canvas registers its develop document here (null while Edit shows no picture).
  const developBridgeRef = useRef(null)
  // The canvas view (zoom, pan, full view) registers here while a picture is on the canvas.
  const canvasBridgeRef = useRef(null)
  // The Generate control panel registers its handlers here (lane panel; null in Edit).
  const panelBridgeRef = useRef(null)
  const jobClockRef = useRef({ id: '', at: 0 })
  const jobIdNow = ctx.job && ctx.job.image_producer_job_id ? ctx.job.image_producer_job_id : ''
  if (jobClockRef.current.id !== jobIdNow) jobClockRef.current = { id: jobIdNow, at: Date.now() }
  const liveRef = useRef(null)
  liveRef.current = {
    contextKey: ctx.contextKey, ownerScope: ctx.ownerScope, catalog: ctx.catalog, selections: ctx.selections, selectedLoraOptions: ctx.selectedLoraOptions, loraStrengths: ctx.loraStrengths, intent: ctx.intent, manualEdit: ctx.manualEdit, manualPrompt: ctx.manualPrompt,
    compiled: ctx.compiled, effectivePrompt: ctx.effectivePrompt, renderSpec: ctx.renderSpec, busy: ctx.busy, running: Boolean(ctx.running), done: ctx.done, varyRunning: ctx.varyRunning, issue: ctx.issue, job: ctx.job, shownPicture: ctx.shownPicture, keptAs: ctx.keptAsShown,
    keptRows: ctx.keptRows, profile: ctx.profile, samplingByProfile: ctx.samplingByProfile, jobStartedAt: jobClockRef.current.at,
    get vary() { return varyBridgeRef.current ? varyBridgeRef.current.snapshot() : null },
    get develop() { return developBridgeRef.current ? developBridgeRef.current.snapshot() : null },
    get canvas() { return canvasBridgeRef.current ? canvasBridgeRef.current.snapshot() : null },
    get panel() { return panelSnapshot(panelBridgeRef.current) },
    get edit() { const dev = developBridgeRef.current; return dev && dev.selection ? { selection: dev.selection.state(), ...(dev.box ? { boxes: dev.box.state() } : {}) } : null },
    get compare() { const c = canvasBridgeRef.current && canvasBridgeRef.current.compare; return c ? c.compare.snapshot() : null },
    get survey() { const c = canvasBridgeRef.current && canvasBridgeRef.current.compare; return c ? c.survey.snapshot() : null },
    get commands() { const c = canvasBridgeRef.current && canvasBridgeRef.current.commands; return c ? c.list() : null },
    // w24-rest HER-016: the Create reference strip as Hermes reads it (null without a catalog target).
    imageTarget: ctx.imageTarget, modelCatalog: ctx.modelCatalog, specV2: ctx.specV2, liveFiles: ctx.liveFiles, setFileChoice: ctx.setFileChoice, applyPreset: ctx.applyPreset, // w27-model HER-013
    get model() { const t = ctx.imageTarget; return targetModelSnapshot(t, t ? { family: t.familyId, label: t.familyLabel, variant: ctx.profile, targetId: t.targetId } : null) }, // w26-player HER-089
    get references() { const t = ctx.imageTarget; return t && t.descriptor ? referencesSnapshot(t.descriptor, t.media) : null },
    surfaceVisible: ctx.surfaceVisible, freePromptFirst: ctx.freePromptFirst, noTemplates: Boolean(ctx.options.noTemplates), pickBuilderOption: ctx.pickBuilderOption, pickTemplate: ctx.pickTemplate, setMode: ctx.setMode, submitGeneration: ctx.submitGeneration, keepResult: ctx.keepResult, restoreSettings: ctx.restoreSettings, openKept: ctx.openKept, openVaryCell: ctx.openVaryCell, startFresh: ctx.startFresh,
    setIntent: ctx.setIntent, setManualPrompt: ctx.setManualPrompt, setManualEdit: ctx.setManualEdit, setProfile: ctx.setProfile, setSamplingByProfile: ctx.setSamplingByProfile, setLoraStrengths: ctx.setLoraStrengths, setSeed: ctx.setSeed
  }
  const bridgeRevisionRef = useRef(0)
  const bridgePublishRef = useRef({ promise: null, again: false, timer: null, retry: null })
  const bridgeRetryRef = useRef(null)
  const bridgeStartedAtRef = useRef(Date.now() / 1000)
  const bridgeSeenRef = useRef(new Set())
  const bridgeQueueRef = useRef(Promise.resolve())
  // Weg A1: in event mode the heartbeat is 15 s, hidden or not (the backend
  // counts a pane as connected for 20 s, so the agent can still drive a hidden
  // pane; its actions arrive by push), and a render publishes only when the
  // snapshot changed. Outside event mode: 1.5 s and every render, as before.
  const bridgeBusy = Boolean(ctx.busy || ctx.running || ctx.varyRunning)
  const heartbeatMs = usePollInterval(1500, 15_000, { keepAlive: true })
  // Lane w11-fixb M-202 (the suite bridge's rule, frame-bridge.js): in event mode actions are read at once on
  // the bridge.action hint and polled every 2 s under it, visible or not. The agent waits 4 s for the ack
  // (_handle_image_action); a hint that never reaches this window (the tool runs in another process) left
  // the action unread on an idle window until it was withdrawn. Outside event mode: 350 ms, as before.
  const pushMode = usePushMode()
  const actionsMs = pushMode === 'events' ? IMAGE_BRIDGE_EVENT_ACTIONS_MS : 350
  const bridgeSentRef = useRef('')

  // Resolves with the revision of a snapshot taken after the call: a caller
  // arriving mid-publish waits for one more round instead of a stale number.
  const publishBridge = useCallback(() => {
    const gate = bridgePublishRef.current
    if (!rest) return Promise.resolve(bridgeRevisionRef.current)
    if (gate.promise) { gate.again = true; return gate.promise }
    gate.promise = (async () => {
      try {
        do {
          gate.again = false
          const state = imageBridgeSnapshot(liveRef.current)
          bridgeSentRef.current = bridgeSemantic(state)
          const response = await rest('/image/bridge/state', { method: 'POST', body: { window_id: bridgeWindowId, state }, timeoutMs: 5_000 })
          if (response && response.ok === true && Number.isInteger(response.revision)) bridgeRevisionRef.current = response.revision
        } while (gate.again)
      } catch (e) {
        // The stored snapshot turns stale on its own; the agent never sees a
        // falsely fresh pane. A timeout is retried soon, not left to the next heartbeat.
        if (!imageBridgeRouteMissing(e) && !gate.retry) gate.retry = setTimeout(() => { gate.retry = null; if (bridgeRetryRef.current) void bridgeRetryRef.current() }, IMAGE_BRIDGE_RETRY_MS)
      } finally {
        gate.promise = null
      }
      return bridgeRevisionRef.current
    })()
    return gate.promise
  }, [bridgeWindowId])
  bridgeRetryRef.current = publishBridge
  const scheduleBridgePublish = useCallback(() => {
    const gate = bridgePublishRef.current
    if (gate.timer) clearTimeout(gate.timer)
    gate.timer = setTimeout(() => {
      gate.timer = null
      if (isEventMode() && !gate.promise && bridgeSemantic(imageBridgeSnapshot(liveRef.current)) === bridgeSentRef.current) return
      void publishBridge()
    }, 300)
  }, [publishBridge])
  useEffect(() => { scheduleBridgePublish() })
  useEffect(() => {
    const timer = heartbeatMs == null ? null : setInterval(() => void publishBridge(), heartbeatMs)
    return () => { if (timer) clearInterval(timer); if (bridgePublishRef.current.timer) clearTimeout(bridgePublishRef.current.timer) }
  }, [publishBridge, heartbeatMs])
  useEffect(() => () => { const gate = bridgePublishRef.current; bridgeRetryRef.current = null; if (gate.retry) { clearTimeout(gate.retry); gate.retry = null } }, [])
  useEffect(() => {
    if (!agentNote) return undefined
    const timer = setTimeout(() => setAgentNote(null), IMAGE_BRIDGE_NOTE_MS)
    return () => clearTimeout(timer)
  }, [agentNote])

  const applyBridgeAction = useCallback(async action => {
    const live = liveRef.current
    const p = action.payload || {}
    const refuse = (reason_code, message) => ({ ok: false, reason_code, message, applied: null })
    const optionOf = (axis, key) => { const k = imageTileKey(live.catalog, axis, key); return live.catalog ? live.catalog.options.find(option => option.axis === axis && option.key === k) || null : null } // w27-model: old keys resolve
    const axisName = axis => (IMAGE_BUILDER_AXES.find(([key]) => key === axis) || [axis, axis])[1]
    if (action.context_key && action.context_key !== live.contextKey) return refuse('image_context_changed', 'Image switched project before this action arrived.')
    if (Number.isInteger(action.expected_revision) && action.expected_revision !== bridgeRevisionRef.current) {
      // The agent may have read a revision the server assigned to a snapshot
      // whose response has not reached this pane yet; settle that first.
      const inFlight = bridgePublishRef.current.promise
      if (inFlight) await inFlight.catch(() => {})
    }
    if (Number.isInteger(action.expected_revision) && action.expected_revision !== bridgeRevisionRef.current) {
      return refuse('image_state_conflict', 'Image changed since it was read; read the state again before retrying.')
    }
    if (action.action === 'set_model') return modelBridgeAction(p, { ...live, develop: developBridgeRef.current }, refuse) // w27-model HER-013: the picker's own path
    const onModel = targetBridgeAction(action.action, p, live.imageTarget, refuse); if (onModel) return onModel // w26-player HER-089: set_* write the visible model's fields
    switch (action.action) {
      case 'select_tile': {
        const option = optionOf(p.axis, p.key)
        if (!option) return refuse('image_option_unknown', `No ${axisName(p.axis)} tile “${p.key}”.`)
        p.key = option.key // w27-model: an old (renamed) key acts on, and answers, the tile's current key
        if (live.noTemplates && p.axis !== 'lora') return refuse('image_templates_removed', 'Image has no template tiles any more; write the words into the prompt instead.')
        if (p.axis === 'lora' && p.key !== 'none') {
          const current = Array.isArray(live.selections.loras) ? live.selections.loras : []
          if (!current.includes(p.key) && current.length >= LORA_MAX) return refuse('image_lora_limit', `Up to ${LORA_MAX} LoRAs can be stacked.`)
          live.pickBuilderOption('lora', p.key)
          const removed = current.includes(p.key)
          return { ok: true, applied: { axis: 'lora', key: p.key, selected: !removed }, note: `${removed ? 'removed' : 'selected'} LoRA · ${option.label}` }
        }
        live.pickTemplate(p.axis, p.key)
        return { ok: true, applied: { axis: p.axis, key: p.key }, note: `selected ${axisName(p.axis)} · ${option.neutral ? 'None' : option.label}`,
          message: live.manualEdit ? 'Tile set; the prompt is in manual mode, so the manual text is what Generate sends.' : null }
      }
      case 'clear_axis': {
        if (p.axis === 'character' && live.freePromptFirst) { live.pickBuilderOption('character', null); return { ok: true, applied: { axis: 'character', key: null }, note: 'cleared Character' } }
        if (p.axis === 'character') return refuse('image_axis_required', 'Character has no None tile; pick another character instead.')
        if (p.axis === 'lora') { live.pickBuilderOption('lora', 'none'); return { ok: true, applied: { axis: 'lora', key: 'none' }, note: 'cleared LoRA' } }
        const neutral = live.catalog && live.catalog.options.find(option => option.axis === p.axis && (option.neutral || option.key === 'none' || option.key === 'free'))
        if (!neutral) return refuse('image_option_unknown', `${axisName(p.axis)} has no None tile.`)
        live.pickBuilderOption(p.axis, neutral.key)
        return { ok: true, applied: { axis: p.axis, key: neutral.key }, note: `cleared ${axisName(p.axis)}` }
      }
      case 'set_intent':
        live.setIntent(p.text)
        return { ok: true, applied: { intent_chars: p.text.length }, note: 'wrote the intent',
          message: live.manualEdit ? 'Intent set; the prompt is in manual mode, so the manual text is what Generate sends.' : null }
      case 'set_manual_prompt':
        live.setManualPrompt(p.text)
        live.setManualEdit(true)
        return { ok: true, applied: { mode: 'manual', words: countPromptWords(p.text) }, note: 'edited the prompt manually' }
      case 'set_mode':
        if (live.noTemplates && p.mode !== 'manual') return refuse('image_templates_removed', 'Image has no template tiles any more; the prompt is always your own words.')
        live.setMode(p.mode)
        return { ok: true, applied: { mode: p.mode }, note: p.mode === 'manual' ? 'switched to manual prompt' : 'switched to the builder' }
      case 'set_sampling': {
        const target = p.profile || live.profile
        const sampling = live.catalog && live.catalog.sampling ? live.catalog.sampling : { samplers: ['euler'], schedulers: ['simple'] }
        if (p.sampler !== undefined && !sampling.samplers.includes(p.sampler)) return refuse('image_sampling_invalid', `Sampler “${p.sampler}” is not offered.`)
        if (p.scheduler !== undefined && !sampling.schedulers.includes(p.scheduler)) return refuse('image_sampling_invalid', `Scheduler “${p.scheduler}” is not offered.`)
        if (p.negative !== undefined && p.negative !== '' && target !== 'raw') return refuse('image_sampling_invalid', 'A negative prompt applies to the Raw preset only.')
        if (p.profile) live.setProfile(p.profile)
        const patch = {}
        for (const key of ['steps', 'cfg', 'sampler', 'scheduler', 'negative']) if (p[key] !== undefined) patch[key] = p[key]
        if (Object.keys(patch).length) live.setSamplingByProfile(current => ({ ...current, [target]: { ...current[target], ...patch } }))
        const parts = [p.profile ? (p.profile === 'raw' ? 'Raw' : 'Turbo') : null, patch.steps !== undefined ? `${patch.steps} steps` : null, patch.cfg !== undefined ? `CFG ${patch.cfg}` : null, patch.sampler, patch.scheduler, patch.negative !== undefined ? 'negative' : null].filter(Boolean)
        return { ok: true, applied: { profile: target, ...patch }, note: `set sampling · ${parts.join(' · ')}` }
      }
      case 'set_lora_strength': {
        const option = live.selectedLoraOptions.find(item => item.file === p.file)
        if (!option) return refuse('image_lora_not_selected', 'Select that LoRA tile first.')
        live.setLoraStrengths(current => ({ ...current, [option.key]: p.strength }))
        return { ok: true, applied: { file: p.file, strength: p.strength, effective_strength: Number((p.strength * (live.profile === 'raw' ? 0.6 : 1)).toFixed(3)) }, note: `set ${option.label} strength · ${p.strength}` }
      }
      case 'set_seed':
        live.setSeed(p.seed)
        return { ok: true, applied: { seed: p.seed }, note: `set seed · ${p.seed}` }
      case 'generate': {
        if (!live.ownerScope) return refuse('image_scope_unavailable', 'Image has no place to generate into.')
        // E1: during a run Generate queues the next one, as the button does.
        if (live.busy) return refuse('image_busy', 'A generation is already starting.')
        if (live.varyRunning) return refuse('image_busy', 'A comparison is running — one run at a time.')
        if (!String(live.effectivePrompt || '').trim()) return refuse('image_prompt_empty', 'No prompt')
        const outcome = await live.submitGeneration()
        if (!outcome || outcome.error || !outcome.jobId) return refuse('image_submit_failed', bridgeText((outcome && outcome.error) || 'Generation could not start.', 240))
        return { ok: true, applied: { job_id: outcome.jobId, state: outcome.state || 'queued' }, note: outcome.queued ? 'Generate waiting after the current run' : 'started Generate' }
      }
      case 'keep': {
        const vary = varyBridgeRef.current
        const cellHit = p.job_id && vary ? vary.findCell(p.job_id) : null
        if (cellHit) {
          if (cellHit.cell.state !== 'done') return refuse('image_nothing_to_keep', 'That comparison cell has no picture.')
          if (cellHit.cell.keptAs) return refuse('image_already_kept', `Already kept as “${cellHit.cell.keptAs}”.`)
          const kept = await vary.keep(cellHit.index, p.name)
          if (!kept || kept.error) return refuse('image_keep_failed', bridgeText((kept && kept.error) || 'Could not keep this picture.', 240))
          return { ok: true, applied: { job_id: p.job_id, name: kept.name }, note: `kept “${kept.name}”` }
        }
        const current = live.job && live.job.image_producer_job_id
        if (p.job_id && p.job_id !== current) return refuse('image_result_not_open', 'That picture is not open in Image; open_result it first.')
        if (!live.done || !live.shownPicture) return refuse('image_nothing_to_keep', 'There is no finished picture to keep.')
        if (live.keptAs) return refuse('image_already_kept', `Already kept as “${live.keptAs}”.`)
        const kept = await live.keepResult(p.name)
        if (!kept || kept.error) return refuse('image_keep_failed', bridgeText((kept && kept.error) || 'Could not keep this result.', 240))
        return { ok: true, applied: { job_id: current, name: kept.name }, note: `kept “${kept.name}”` }
      }
      case 'vary': {
        const vary = varyBridgeRef.current
        if (!vary) return refuse('image_catalog_loading', 'Image is still loading its tiles.')
        const started = vary.start(p.variable, p.values, action.action_id) // w45-s7 HER-101: each cell's submit names this action
        if (started.reason) return refuse(started.reason, started.message)
        // Acknowledge once the first cell's submit was accepted (or refused);
        // later cells start one after another and show up in the state.
        let first = null
        for (let waited = 0; waited < 25_000 && !first; waited += 100) {
          await new Promise(resolve => setTimeout(resolve, 100))
          first = varyBridgeRef.current && varyBridgeRef.current.firstSubmit(started.runId)
        }
        if (!first) return { ok: true, applied: { variable: started.variable.id, values: started.values, first_job_id: null }, message: 'The comparison started; the first submit has not answered yet — read the state.', note: `started Vary · ${started.variable.label}` }
        if (first.error) return refuse('image_submit_failed', bridgeText(first.error, 240))
        return { ok: true, applied: { variable: started.variable.id, values: started.values, first_job_id: first.jobId }, note: `started Vary · ${started.variable.label} × ${started.values.length}` }
      }
      case 'vary_stop': {
        const vary = varyBridgeRef.current
        if (!vary || !vary.stop()) return refuse('image_vary_idle', 'No comparison is running.')
        return { ok: true, applied: { stopping: true }, note: 'stopping Vary after the current cell' }
      }
      case 'restore': {
        const row = live.keptRows.find(item => item.revisionId === p.revision_id)
        if (!row) return refuse('image_revision_unknown', 'No kept picture with that revision in Image.')
        const note = live.restoreSettings(row, row.label)
        return { ok: true, applied: { restored: note.restored, not_recorded: note.notRecorded, not_applied: note.notApplied }, note: `used settings of “${row.label}”` }
      }
      case 'open_result': {
        const vary = varyBridgeRef.current
        const cellHit = vary ? vary.findCell(p.job_id) : null
        if (cellHit) {
          if (cellHit.cell.state !== 'done') return refuse('image_nothing_to_open', 'That comparison cell has no picture.')
          live.openVaryCell(cellHit.cell)
          return { ok: true, applied: { job_id: p.job_id, source: 'vary' }, note: `opened ${cellHit.cell.label}` }
        }
        const row = live.keptRows.find(item => item.jobId === p.job_id)
        // A kept picture opens with its recorded prompt/settings, as the Media column's click does (WP10 A6).
        const recorded = row && canvasBridgeRef.current && canvasBridgeRef.current.keptRecorded ? canvasBridgeRef.current.keptRecorded(row) : row
        if (row) { void live.openKept(recorded); return { ok: true, applied: { job_id: p.job_id, source: 'kept', label: row.label }, note: `opened “${row.label}”` } }
        if (live.job && live.job.image_producer_job_id === p.job_id) return { ok: true, applied: { job_id: p.job_id, source: 'current' }, note: null }
        // Any finished picture of this project in Recent / Media opens like a Recent click.
        const recent = canvasBridgeRef.current && canvasBridgeRef.current.openRecent ? canvasBridgeRef.current.openRecent(p.job_id) : null
        if (recent) return { ok: true, applied: { job_id: p.job_id, source: 'recent', label: recent.label }, note: `opened “${recent.label}”` }
        return refuse('image_nothing_to_open', 'That picture is not in Image.')
      }
      case 'set_develop': {
        const dev = developBridgeRef.current
        if (!dev) return refuse('image_no_edit_picture', 'No picture open in Edit')
        const groups = DEVELOP_GROUPS.map(g => g.id).filter(g => p[g])
        const done = dev.apply(Object.fromEntries(groups.map(g => [g, p[g]])))
        return { ok: true, applied: { ...Object.fromEntries(DEVELOP_GROUPS.map(g => [g.id, done[g.id]])), changed: done.changed }, note: done.changed ? `adjusted ${groups.join(' and ')}` : null }
      }
      case 'reset_develop': {
        const dev = developBridgeRef.current
        if (!dev) return refuse('image_no_edit_picture', 'No picture open in Edit')
        if (p.group) { const was = dev.resetGroup(p.group); return { ok: true, applied: { reset: was, group: p.group }, note: was ? `reset ${p.group}` : null } }
        const was = dev.reset()
        return { ok: true, applied: { reset: was }, note: was ? 'reset all adjustments' : null }
      }
      case 'auto_tone': {
        const dev = developBridgeRef.current
        if (!dev) return refuse('image_no_edit_picture', 'No picture open in Edit')
        const done = dev.autoTone(Array.isArray(p.sliders) ? p.sliders : null)
        if (!done.ok) return refuse('image_auto_tone_unavailable', bridgeText(done.reason || 'Auto tone is not available.', 240))
        return { ok: true, applied: { light: { ...done.light }, changed: done.changed }, note: done.changed ? 'set the Light sliders by Auto (one undo step)' : 'already at Auto' }
      }
      case 'set_develop_group': {
        const dev = developBridgeRef.current
        if (!dev) return refuse('image_no_edit_picture', 'No picture open in Edit')
        const was = dev.setGroupOn(p.group, p.on)
        return { ok: true, applied: { group: p.group, on: p.on, changed: was }, note: was ? `turned ${p.group} ${p.on ? 'on' : 'off'}` : null }
      }
      case 'set_develop_masks': {
        const dev = developBridgeRef.current
        if (!dev) return refuse('image_no_edit_picture', 'No picture open in Edit')
        if (p.overlay && !dev.setMaskOverlay(p.overlay)) return refuse('image_mask_overlay_invalid', 'overlay takes show, mode red|mask|bw|black|white|edge, colour red|green|blue|cyan|magenta and opacity 0..100.')
        const done = p.masks ? dev.setMasks(p.masks) : { masks: [], changed: false }
        // select {id, component?}: what a click on a pin selects; pins: Show pins.
        if (p.select && !dev.selectMask(p.select.id, p.select.component || 0)) return refuse('image_mask_unknown', `There is no mask ${p.select.id}.`)
        if (typeof p.pins === 'boolean') dev.setMaskPins(p.pins)
        return { ok: true, applied: { ...(p.masks ? { masks: done.masks.length } : {}), changed: done.changed, ...(p.select ? { selected: p.select } : {}), ...(typeof p.pins === 'boolean' ? { pins: p.pins } : {}), ...(p.overlay ? { overlay: p.overlay } : {}) }, note: done.changed ? `${done.masks.length} mask${done.masks.length === 1 ? '' : 's'}` : p.select ? `selected mask ${p.select.id}` : null }
      }
      case 'set_edit_crop': {
        const dev = developBridgeRef.current
        if (!dev) return refuse('image_no_edit_picture', 'No picture open in Edit')
        const done = dev.setCrop(p)
        return { ok: true, applied: { crop: done.crop, px: done.px, changed: done.changed }, note: done.changed ? (done.px ? `${done.px.w} x ${done.px.h} px` : 'whole picture') : null }
      }
      case 'generate_edit': {
        const dev = developBridgeRef.current
        if (!dev) return refuse('image_no_edit_picture', 'No picture open in Edit')
        const done = dev.generate({ ...p, bridgeActionId: action.action_id }) // w45-s9: its variants' submit names this action
        if (!done.ok) return refuse('image_edit_not_ready', done.reason)
        // w24-edit2: a model the matrix measured bad for this operation runs; its measured reason comes back as a warning
        return { ok: true, applied: { operation: p.operation, started: true, ...(done.warning ? { warning: bridgeText(done.warning, 240) } : {}) }, note: done.warning ? `started with a warning: ${bridgeText(done.warning, 240)}; follow state.develop.generative.job` : 'started; follow state.develop.generative.job, the layer appears in state.develop.generative.layers' }
      }
      case 'set_edit_light': {
        const dev = developBridgeRef.current
        if (!dev) return refuse('image_no_edit_picture', 'No picture open in Edit')
        if (dev.mode() !== 'generate' && !dev.setMode('generate')) return refuse('image_mode_not_ready', 'generate is not available now.')
        const done = dev.setLight(p)
        if (!done.ok) return refuse('image_edit_not_ready', done.reason)
        return { ok: true, applied: { ...p, from: done.from, light: done.light, lights: done.lights }, note: 'Relight is open; state.develop.generative.light.shape says when the live light shows' }
      }
      case 'outpaint_edit': {
        const dev = developBridgeRef.current
        if (!dev) return refuse('image_no_edit_picture', 'No picture open in Edit')
        const done = dev.outpaint({ ...p, bridgeActionId: action.action_id }) // w45-s9: its variants' submit names this action
        if (!done.ok) return refuse('image_edit_not_ready', bridgeText(done.reason || 'Outpaint could not start.', 240))
        return { ok: true, applied: { started: true, width: done.width, height: done.height }, note: 'started; follow state.develop.outpaint.job, the variants appear in state.develop.outpaint.result; accept_outpaint keeps one' }
      }
      case 'accept_outpaint': {
        const dev = developBridgeRef.current
        if (!dev) return refuse('image_no_edit_picture', 'No picture open in Edit')
        const done = await dev.acceptOutpaint(p.variant, p.name)
        if (!done.ok) return refuse('image_accept_failed', bridgeText(done.reason || 'The version could not be saved.', 240))
        return { ok: true, applied: { job_id: done.job_id, revision_id: done.revision_id, name: done.name, width: done.width, height: done.height }, note: `kept “${done.name}” (${done.width} x ${done.height}) as a version; it is open in Edit with the develop settings carried over${done.dropped_masks ? `; ${done.dropped_masks} mask(s) not carried over (turned crop)` : ''}` }
      }
      case 'discard_outpaint': {
        const dev = developBridgeRef.current
        if (!dev) return refuse('image_no_edit_picture', 'No picture open in Edit')
        const done = dev.discardOutpaint()
        if (!done.ok) return refuse('image_edit_idle', bridgeText(done.reason, 240))
        return { ok: true, applied: { discarded: true }, note: 'the Outpaint result is gone; the margins stay' }
      }
      case 'stop_edit': {
        const dev = developBridgeRef.current
        if (!dev) return refuse('image_no_edit_picture', 'No picture open in Edit')
        const done = await dev.stopEdit()
        if (!done.ok) return refuse('image_edit_idle', done.reason)
        return { ok: true, applied: { stopping: true }, note: 'stopping; finished variants stay and become the layer' }
      }
      case 'export_edit': {
        const dev = developBridgeRef.current
        if (!dev || !dev.output) return refuse('image_no_edit_picture', 'No picture open in Edit')
        const done = await dev.output.export(p)
        if (!done.ok) return refuse('image_export_failed', bridgeText(done.reason || 'The export failed.', 240))
        return { ok: true, applied: { file: done.file, width: done.width, height: done.height, format: done.format, bit_depth: done.bit_depth, metadata: done.metadata, shown: done.shown }, note: `wrote ${done.file} (${done.width} x ${done.height}) ${done.shown ? 'as Edit shows it' : 'from the Original (no edits)'}` }
      }
      case 'accept_edit': {
        const dev = developBridgeRef.current
        if (!dev) return refuse('image_no_edit_picture', 'No picture open in Edit')
        const done = await dev.accept(p.name)
        if (!done.ok) return refuse('image_accept_failed', bridgeText(done.reason || 'The version could not be saved.', 240))
        return { ok: true, applied: { job_id: done.job_id, revision_id: done.revision_id, name: done.name, width: done.width, height: done.height }, note: `kept “${done.name}” as a version; it is open in Edit` }
      }
      case 'remove_background': {
        const dev = developBridgeRef.current
        if (!dev) return refuse('image_no_edit_picture', 'No picture open in Edit')
        if (dev.mode() !== 'generate' && !dev.setMode('generate')) return refuse('image_mode_not_ready', 'generate is not available now.')
        const done = dev.removeBackground()
        if (!done.ok) return refuse('image_edit_not_ready', bridgeText(done.reason || 'Remove background could not start.', 240))
        return { ok: true, applied: { started: true }, note: 'finding the subject; the layer mask appears in state.develop.generative.layers (operation remove_background)' }
      }
      case 'regenerate_layer': {
        const dev = developBridgeRef.current
        if (!dev) return refuse('image_no_edit_picture', 'No picture open in Edit')
        if (dev.mode() !== 'generate' && !dev.setMode('generate')) return refuse('image_mode_not_ready', 'generate is not available now.')
        const done = dev.regenerate(p.layer, action.action_id) // w45-s9: its variants' submit names this action
        if (!done.ok) return refuse('image_edit_not_ready', bridgeText(done.reason || 'Regenerate could not start.', 240))
        return { ok: true, applied: { layer: p.layer, started: true }, note: 'started; follow state.develop.generative.job, the same layer gets new variants and stale false' }
      }
      case 'set_layer_mask': {
        const dev = developBridgeRef.current
        if (!dev) return refuse('image_no_edit_picture', 'No picture open in Edit')
        const done = dev.setLayerMask(p.layer, p)
        if (!done) return refuse('image_edit_layer_unknown', `Layer ${p.layer} has no layer mask.`)
        return { ok: true, applied: { layer: p.layer, changed: done.changed, mask: done.mask }, note: null }
      }
      case 'set_edit_layer': {
        const dev = developBridgeRef.current
        if (!dev) return refuse('image_no_edit_picture', 'No picture open in Edit')
        const done = dev.setLayer(p.layer, p)
        if (!done) return refuse('image_edit_layer_unknown', `There is no layer ${p.layer}.`)
        return { ok: true, applied: { layer: p.layer, changed: done.changed }, note: null }
      }
      case 'set_develop_clipping': {
        const dev = developBridgeRef.current
        if (!dev) return refuse('image_no_edit_picture', 'No picture open in Edit')
        const was = dev.clip(), next = { shadows: p.shadows === undefined ? was.shadows : p.shadows, highlights: p.highlights === undefined ? was.highlights : p.highlights }
        dev.setClip(next)
        return { ok: true, applied: next, note: next.shadows || next.highlights ? 'showing clipping on the picture' : 'clipping view off' }
      }
      case 'set_develop_preset': {
        const dev = developBridgeRef.current
        if (!dev) return refuse('image_no_edit_picture', 'No picture open in Edit')
        if (dev.mode() !== 'adjust' && !dev.setMode('adjust')) return refuse('image_mode_not_ready', 'adjust is not available now.')
        const done = dev.setPreset(p)
        if (!done.ok) return refuse('image_preset_refused', bridgeText(done.reason || 'The preset could not be used.', 240))
        const applied = { op: p.op, ...(done.name ? { name: done.name } : {}), ...(typeof done.changed === 'boolean' ? { changed: done.changed } : {}), ...(done.groups ? { groups: done.groups } : {}), ...(done.replaced ? { replaced: true } : {}), ...(done.names ? { names: done.names } : {}), ...(done.file ? { file: done.file, chars: done.chars } : {}), ...(done.renamed ? { renamed: done.renamed } : {}), ...(done.document ? { document: done.document } : {}) }
        return { ok: true, applied, note: p.op === 'export' ? `saved ${done.file} (${done.names.length} preset${done.names.length === 1 ? '' : 's'}) through the app's download` : p.op === 'import' ? `imported ${done.names.join(', ')}` : p.op === 'preview' ? `previewing “${done.name}” on the picture (no History row; preview_end restores it)` : p.op === 'preview_end' ? 'preview ended; the picture shows its own settings' : p.op === 'copy' ? (p.groups ? `copied ${done.groups.join(', ')}; paste puts them on another picture` : 'copied every adjustment group; paste puts them on another picture') : p.op === 'save' ? `saved “${done.name}” (${done.groups.join(', ')})` : p.op === 'delete' ? `deleted “${done.name}”` : done.changed ? (p.op === 'paste' ? 'pasted the copied settings' : `applied “${p.name}”`) : null }
      }
      case 'set_develop_white_balance': {
        const dev = developBridgeRef.current
        if (!dev) return refuse('image_no_edit_picture', 'No picture open in Edit')
        if (dev.mode() !== 'adjust' && !dev.setMode('adjust')) return refuse('image_mode_not_ready', 'adjust is not available now.')
        const done = dev.setWb(p)
        if (!done.ok) return refuse('image_white_balance_missed', bridgeText(done.reason || 'No white balance there.', 240))
        if (typeof done.picking === 'boolean') return { ok: true, applied: { picking: done.picking }, note: done.picking ? 'the picker is on: the artist clicks something grey; state.develop.white_balance follows' : 'picker off' }
        return { ok: true, applied: { temp: done.temp, tint: done.tint, changed: Boolean(done.changed), ...(done.clamped ? { clamped: true } : {}) }, note: done.clamped ? 'Temp/Tint reached their end; the spot is not fully neutral' : done.changed ? `Temp ${done.temp}, Tint ${done.tint}` : null }
      }
      case 'set_develop_before': {
        const dev = developBridgeRef.current
        if (!dev) return refuse('image_no_edit_picture', 'No picture open in Edit')
        if (dev.before() === p.on) return { ok: true, applied: { before: p.on }, note: null }
        if (!dev.setBefore(p.on)) return refuse('image_nothing_to_compare', 'There are no adjustments to compare with.')
        return { ok: true, applied: { before: p.on }, note: p.on ? 'showing the picture before the adjustments' : 'showing the adjustments' }
      }
      case 'set_edit_mode': {
        const dev = developBridgeRef.current
        if (!dev) return refuse('image_no_edit_picture', 'No picture open in Edit')
        if (dev.mode() === p.mode) return { ok: true, applied: { mode: p.mode }, note: null }
        if (!dev.setMode(p.mode)) return refuse('image_mode_not_ready', `${p.mode} is not available now.`)
        return { ok: true, applied: { mode: p.mode }, note: `showed ${p.mode}` }
      }
      case 'edit_undo':
      case 'edit_redo':
      case 'edit_history_jump': {
        const dev = developBridgeRef.current
        if (!dev) return refuse('image_no_edit_picture', 'No picture open in Edit')
        const moved = action.action === 'edit_undo' ? dev.undo() : action.action === 'edit_redo' ? dev.redo() : dev.jump(p.at)
        const pos = dev.position()
        if (!moved) return refuse('image_history_edge', action.action === 'edit_history_jump' ? `No History step ${p.at} (0..${pos.count - 1}), or it is the current one.` : `Nothing to ${action.action === 'edit_undo' ? 'undo' : 'redo'}.`)
        return { ok: true, applied: pos, note: `${action.action === 'edit_redo' ? 'redid' : action.action === 'edit_undo' ? 'undid' : 'went to'} · ${pos.label}` }
      }
      case 'view_edit': {
        const dev = developBridgeRef.current
        if (!dev) return refuse('image_no_edit_picture', 'No picture open in Edit')
        const shot = dev.view(p.edge || 1024)
        if (!shot) return refuse('image_picture_loading', 'The picture is still loading; try again in a moment.')
        // The pixels travel beside the acknowledgement (which stays small): the tool returns them as an image.
        const stored = await rest('/image/bridge/view', { method: 'POST', body: { window_id: bridgeWindowId, action_id: action.action_id, data_url: shot.data_url, width: shot.width, height: shot.height }, timeoutMs: 10_000 }).catch(() => null)
        if (!stored || stored.ok !== true) return refuse('image_view_failed', 'The view could not be handed over.')
        return { ok: true, applied: { width: shot.width, height: shot.height, source_width: shot.source_width, source_height: shot.source_height, rendered: shot.rendered, position: dev.position() }, note: null }
      }
      case 'targeted_adjust': {
        const dev = developBridgeRef.current
        if (!dev) return refuse('image_no_edit_picture', 'No picture open in Edit')
        if (dev.mode() !== 'adjust' && !dev.setMode('adjust')) return refuse('image_mode_not_ready', 'adjust is not available now.')
        const done = dev.targeted(p)
        if (!done.ok) return refuse('image_targeted_refused', bridgeText(done.reason || 'The targeted adjustment could not be made.', 240))
        if (done.group === 'mixer') return { ok: true, applied: { group: 'mixer', changed: done.changed, property: done.property, bands: done.bands }, note: done.changed ? `${done.property}: ${done.bands.map(b => `${b.band} ${b.value}`).join(', ')}` : null }
        return { ok: true, applied: { group: done.group, changed: done.changed, channel: done.channel, input: done.input, added: done.added, points: done.points }, note: done.changed ? `${done.channel === 'master' ? 'RGB' : done.channel} curve at input ${Math.round(done.input * 255)}` : null }
      }
      case 'set_canvas': {
        const view = canvasBridgeRef.current
        if (!view) return refuse('image_nothing_to_open', 'There is no picture on the canvas.')
        const out = view.apply(p)
        if (!out.ok) return refuse('image_canvas_refused', out.reason)
        return { ok: true, applied: out.applied, note: 'canvas view set' }
      }
      case 'start_fresh':
        live.startFresh()
        return { ok: true, applied: { cleared: true }, note: 'closed the picture' }
      case 'add_reference':
      case 'remove_reference': {
        // w24-rest HER-016: the strip's own verbs (reference-strip.js), the hand's limits and refusals.
        if (p.surface === 'box') return refuse('image_refs_none', 'The Box edit model takes no references.')
        const t = live.imageTarget
        const slot = t && t.descriptor ? refSlot(t.descriptor, p.slot) : null
        if (!slot) return refuse('image_refs_none', t && t.descriptor ? `No reference slot ${p.slot}.` : 'This model takes no references.')
        const rows = t.media[slot.id] || []
        const done = action.action === 'add_reference' ? addReference(rows, slot, p.job_id, p.role, live.keptRows || []) : removeReference(rows, p.index - 1)
        if (!done.ok) return refuse(done.code, done.why)
        t.setMedia(slot.id, done.rows)
        return { ok: true, applied: { slot: slot.id, count: done.rows.length, items: done.rows.map(r => ({ job_id: r.image_producer_job_id, role: r.role })) }, note: `${slot.label} ${done.rows.length}/${slot.max}` }
      }
      case 'set_seed_mode':
      case 'set_size':
        return panelBridgeAction(action.action, p, panelBridgeRef.current, refuse)
      case 'set_edit_selection':
      case 'set_edit_tool':
      case 'refine_edit_selection': {
        const dev = developBridgeRef.current
        if (!dev || !dev.selection) return refuse('image_no_edit_picture', 'No picture open in Edit')
        const api = dev.selection
        return action.action === 'set_edit_selection' ? api.select(p) : action.action === 'set_edit_tool' ? api.tool(p) : api.refine(p)
      }
      case 'set_edit_boxes':
      case 'find_edit_boxes':
      case 'run_edit_boxes': {
        // Image Box: the same handlers as the option bar, the box list and Apply.
        const dev = developBridgeRef.current
        if (!dev || !dev.box) return refuse('image_no_edit_picture', 'No picture open in Edit')
        if (action.action === 'set_edit_boxes') { const done = dev.box.set(p); if (!done.ok) return refuse('image_box_refused', bridgeText(done.reason, 240)); return { ok: true, applied: { ...p, ...(p.boxes ? { boxes: done.boxes } : {}) }, note: 'the Box tool is on; state.edit.boxes lists the boxes' } }
        if (action.action === 'find_edit_boxes') { const done = await dev.box.find(p.query); if (!done.ok) return refuse('image_box_find_failed', bridgeText(done.reason, 240)); return { ok: true, applied: { query: p.query, added: done.added }, note: `${done.added} box${done.added === 1 ? '' : 'es'} added` } }
        const done = dev.box.run({ ...p, bridgeActionId: action.action_id }) // w45-s9: its variants' submit names this action
        if (!done.ok) return refuse('image_edit_not_ready', bridgeText(done.reason, 240))
        return { ok: true, applied: { started: true }, note: 'started; follow state.develop.generative.job, the layer "Box edit" appears in state.develop.generative.layers' }
      }
      case 'run_command': {
        // Keys & Palette: the rows Image adds to Hermes' palette (state.commands), run as a click on the row runs them.
        const commands = canvasBridgeRef.current && canvasBridgeRef.current.commands
        if (!commands) return refuse('image_command_unavailable', 'Image is not on screen.')
        const row = commands.list().find(item => item.id === p.id)
        const done = commands.run(p.id, action.action_id) // w45-s9: a Generate it starts names this action
        if (!done.ok) return refuse(row ? 'image_command_refused' : 'image_command_unknown', bridgeText(done.why, 240))
        return { ok: true, applied: { id: p.id }, note: `ran ${row ? row.label : p.id}` }
      }
      case 'compare':
      case 'survey': {
        // Lane compare: the same functions as the Compare / Survey bar, keys and pointer.
        const surface = canvasBridgeRef.current && canvasBridgeRef.current.compare
        if (!surface) return refuse('image_compare_unavailable', 'The Image canvas is not on screen.')
        const out = await surface[action.action].apply(p)
        if (!out.ok) return refuse(action.action === 'compare' ? 'image_compare_refused' : 'image_survey_refused', bridgeText(out.reason, 240))
        return { ok: true, applied: out.applied, note: out.note }
      }
      default:
        return refuse('image_action_unsupported', 'This Image action is not supported.')
    }
  }, [])

  const handleBridgeAction = useCallback(async action => {
    let result
    // w47-q4 item 1: the operation ids the tool allocated for this action; its submits take exactly these.
    registerBridgeOperations(action && action.action_id, action && action.operation_ids)
    try {
      result = await applyBridgeAction(action)
    } catch (error) {
      result = { ok: false, reason_code: 'image_action_failed', message: bridgeText((error && error.message) || 'The action failed.', 240), applied: null }
    }
    if (result.ok) breakSettingsMerge(liveRef.current.ownerScope) // w25-imgfix item 5: Hermes' change is its own undo step
    if (result.ok) noteHermesStep(liveRef.current.ownerScope, action, result) // w25-imgfix item 3: History names Hermes' step
    // w25-imgfix item 4 (Rule 5 Quiet): the chip names the action in the artist's words ("Hermes · Fill · a red boat");
    // the tool's answer for the agent (state paths, follow-up instructions) stays in the ack, never on the page.
    if (result.note) setAgentNote({ text: hermesChipText(action, result), refused: false, key: action.action_id })
    else if (!result.ok) setAgentNote({ text: `Hermes · ${actionWords(action.action)} · Not done`, title: result.message ? bridgeText(result.message, 240) : undefined, refused: true, key: action.action_id })
    // Let the change render, then report the revision the agent can act on.
    await new Promise(resolve => setTimeout(resolve, 60))
    // Lane w21-rel (IMG-210): applied is not saved. The open picture's edits are written now and the ack names
    // where they are (applied.saved: saved | kept | conflict | unsaved | saving when the write outlasts the ack).
    if (result.ok) {
      let late = 0
      const held = await Promise.race([editsSettle(liveRef.current.ownerScope), new Promise(resolve => { late = setTimeout(() => resolve({ saved: 'saving' }), 2_500) })]).catch(() => null)
      clearTimeout(late)
      if (held && held.saved) result = { ...result, applied: { ...(result.applied || {}), saved: held.saved } }
    }
    const revision = await publishBridge()
    try {
      await rest('/image/bridge/ack', {
        method: 'POST',
        body: {
          window_id: bridgeWindowId,
          action_id: action.action_id,
          ack: { ok: Boolean(result.ok), reason_code: result.ok ? null : result.reason_code || 'image_action_failed', message: result.message ? String(result.message).slice(0, 240) : null, applied: result.applied || null, revision, context_key: liveRef.current.contextKey }
        },
        timeoutMs: 5_000
      })
    } catch {
      // A lost acknowledgement is never turned into a success claim; the
      // next snapshot remains the truth.
    }
  }, [applyBridgeAction, publishBridge, bridgeWindowId])

  const bridgeActionsReadRef = useRef(null)
  useEffect(() => {
    let inFlight = false
    let again = false
    const poll = async () => {
      // A push hint arriving mid-read asks once more right after it.
      if (inFlight) { again = true; return }
      if (!rest) return
      inFlight = true
      again = false
      try {
        const response = await rest('/image/bridge/actions', { method: 'POST', body: { window_id: bridgeWindowId, since: bridgeStartedAtRef.current }, timeoutMs: 5_000 })
        for (const action of Array.isArray(response && response.actions) ? response.actions : []) {
          if (!action || bridgeSeenRef.current.has(action.action_id)) continue
          bridgeSeenRef.current.add(action.action_id)
          // One at a time, in order, each seeing the state the last one left.
          bridgeQueueRef.current = bridgeQueueRef.current.then(() => handleBridgeAction(action))
        }
      } catch {
        // Polling retries on the next tick.
      } finally {
        inFlight = false
      }
      if (again) void poll()
    }
    bridgeActionsReadRef.current = poll
    void poll()
    const timer = actionsMs == null ? null : setInterval(() => void poll(), actionsMs)
    return () => { if (timer) clearInterval(timer) }
  }, [bridgeWindowId, handleBridgeAction, actionsMs])
  // An agent's action reaches this pane at once, visible or not.
  usePluginEvent('bridge.action', payload => {
    if (payload.surface && payload.surface !== 'image') return
    if (payload.window_id && payload.window_id !== bridgeWindowId) return
    if (bridgeActionsReadRef.current) void bridgeActionsReadRef.current()
  })
  return {
  agentNote, varyBridgeRef, developBridgeRef, canvasBridgeRef, panelBridgeRef, scheduleBridgePublish
  };
}

// Lane w25-imgfix item 3 (IMG-213): the steps Hermes made through the bridge, in History's words.
const HERMES_STEP = {
  generate: (p, a) => ({ what: 'Generate', kind: 'generate', jobId: a && a.job_id }),
  keep: (p, a) => ({ what: `Keep · ${(a && a.name) || ''}`.replace(/ · $/, ''), kind: 'keep' }),
  set_sampling: p => ({ what: ['Settings', p.profile ? (p.profile === 'raw' ? 'Raw' : 'Turbo') : null, p.steps !== undefined ? `${p.steps} steps` : null, p.cfg !== undefined ? `CFG ${p.cfg}` : null].filter(Boolean).join(' · '), kind: 'settings' }),
  set_seed: p => ({ what: `Seed · ${p.seed}`, kind: 'settings' }),
  set_manual_prompt: () => ({ what: 'Prompt', kind: 'settings' }),
  restore: () => ({ what: 'Use these settings', kind: 'settings' }),
  generate_edit: p => ({ what: `Edit · ${String(p.operation || 'Generate').replace(/^./, c => c.toUpperCase())}`, kind: 'edit' }),
  accept_edit: () => ({ what: 'Edit · Accept', kind: 'edit' })
}
function noteHermesStep(scope, action, result) {
  const make = HERMES_STEP[action.action]
  if (!make) return
  const step = make(action.payload || {}, result.applied || {})
  recordImageStep(scope, 'hermes', step.what, { kind: step.kind, ...(step.jobId ? { jobId: step.jobId } : {}) })
}

// Lane w25-imgfix item 4: the Hermes chip in artist words. The note written for the agent is used only when it is plain
// words (no state path, no follow-up instruction, no snake_case verb); otherwise the action's own name.
const AGENT_WORDS = /\bstate\.|\bfollow\b|\brecorded\b|\bOK\b|[a-z]+_[a-z_]+|;|\bread the state\b/
const ACTION_WORDS = { generate_edit: 'Edit', regenerate_layer: 'Regenerate', outpaint_edit: 'Extend', accept_outpaint: 'Keep extension', discard_outpaint: 'Discard extension',
  accept_edit: 'Accept edit', stop_edit: 'Stop edit', run_edit_boxes: 'Box edit', set_edit_light: 'Relight', remove_background: 'Remove background', set_develop_white_balance: 'White balance' }
function actionWords(name) {
  const known = ACTION_WORDS[name]
  if (known) return known
  const words = String(name || '').replace(/_/g, ' ').trim()
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Action'
}
function promptWords(text, max = 40) {
  const value = String(text || '').split(/\s+/).filter(Boolean).join(' ')
  return value.length > max ? value.slice(0, max - 1).trimEnd() + '…' : value
}
function hermesChipText(action, result) {
  const p = action.payload || {}
  if (action.action === 'generate_edit' || action.action === 'regenerate_layer') {
    const op = String(p.operation || '').trim()
    return ['Hermes', op ? op.charAt(0).toUpperCase() + op.slice(1) : actionWords(action.action), promptWords(p.prompt)].filter(Boolean).join(' · ')
  }
  if (action.action === 'run_edit_boxes' || action.action === 'outpaint_edit') return ['Hermes', actionWords(action.action), promptWords(p.prompt)].filter(Boolean).join(' · ')
  const note = String(result.note || '').trim()
  const plain = note && !AGENT_WORDS.test(note) ? note.charAt(0).toUpperCase() + note.slice(1) : actionWords(action.action)
  return `Hermes · ${plain}`
}
