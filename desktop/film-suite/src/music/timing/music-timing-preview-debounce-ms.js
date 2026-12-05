// Migrated declarations: original text and comments preserved.
import { MUSIC_TIMING_METER_DENOMINATORS, MUSIC_TIMING_METER_NUMERATOR_MAX, MUSIC_TIMING_METER_NUMERATOR_MIN } from "./music-timing-meter-numerator-min.js";


const MUSIC_TIMING_PREVIEW_DEBOUNCE_MS = 120;

function musicTimingStableBytes(value) {
  if (value && typeof value === 'object') {
    if (Array.isArray(value)) return `[${value.map(musicTimingStableBytes).join(',')}]`
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${musicTimingStableBytes(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

function musicTimingCanonicalBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('music timing body must be an object')
  return JSON.parse(JSON.stringify(body))
}

function musicTimingDefaultBody() {
  return {
    tempo: { mode: 'inherit', selected_candidate_id: null, bpm: null, beat_unit: 'quarter', grid_source: 'inherit', confirmed_by_artist: false },
    meter: { mode: 'inherit', numerator: null, denominator: null, regions: [], confirmed_by_artist: false },
    downbeat: { mode: 'inherit', anchor_seconds: null, confirmed_by_artist: false },
    sections: [],
    lyrics: null
  }
}

function musicTimingInitialDraft(readResult, context) {
  const envelope = readResult && typeof readResult === 'object' && !Array.isArray(readResult) ? readResult : {}
  const interpretation =
    envelope.interpretation && typeof envelope.interpretation === 'object' && !Array.isArray(envelope.interpretation)
      ? envelope.interpretation
      : null
  const exists = envelope.exists === true && interpretation !== null
  const fallback = musicTimingDefaultBody()
  const baseBody = musicTimingCanonicalBody({
    tempo: exists && interpretation.tempo !== undefined ? interpretation.tempo : fallback.tempo,
    meter: exists && interpretation.meter !== undefined ? interpretation.meter : fallback.meter,
    downbeat: exists && interpretation.downbeat !== undefined ? interpretation.downbeat : fallback.downbeat,
    sections: exists && interpretation.sections !== undefined ? interpretation.sections : fallback.sections,
    lyrics: exists && interpretation.lyrics !== undefined ? interpretation.lyrics : fallback.lyrics
  })
  return {
    trackSha256: context.trackSha256,
    evidenceId: context.evidenceId,
    scope: context.scope,
    epoch: context.epoch,
    exists,
    revision: exists && Number.isInteger(envelope.revision) && envelope.revision >= 0 ? envelope.revision : 0,
    baseBody,
    draftBody: musicTimingCanonicalBody(baseBody),
    generation: 0,
    dirty: false
  }
}

function fetchMusicTimingDraft(restFn, request) {
  return restFn('/music/interpretation/read', {
    method: 'POST',
    body: {
      track_sha256: request.trackSha256,
      ...(request.projectRef ? { project_ref: request.projectRef } : {})
    },
    timeoutMs: 30_000
  }).then(response => ({ token: request.token, epoch: request.epoch, readResult: response }))
}

function fetchMusicEvidence(restFn, request) {
  return restFn('/music/evidence/read', {
    method: 'POST',
    body: {
      track_sha256: request.trackSha256,
      evidence_id: request.evidenceId
    },
    timeoutMs: 30_000
  }).then(response => ({ token: request.token, epoch: request.epoch, evidence: response }))
}

function musicTimingTempoCandidates(evidence) {
  const families = evidence && typeof evidence === 'object' && !Array.isArray(evidence) ? evidence.families : null
  const tempo = families && typeof families === 'object' && !Array.isArray(families) ? families.tempo : null
  if (!tempo || typeof tempo !== 'object' || Array.isArray(tempo) || !Array.isArray(tempo.candidates)) return []
  return tempo.candidates
    .filter(row => row && typeof row === 'object' && !Array.isArray(row) && typeof row.bpm === 'number' && Number.isFinite(row.bpm))
    .map(row => ({
      candidate_id: typeof row.candidate_id === 'string' ? row.candidate_id : '',
      bpm: row.bpm,
      relation: typeof row.relation === 'string' ? row.relation : '',
      source: typeof row.source === 'string' ? row.source : '',
      method: typeof row.method === 'string' ? row.method : '',
      confidence: typeof row.confidence === 'number' && Number.isFinite(row.confidence) ? row.confidence : null,
      selected_for_grid: row.selected_for_grid === true
    }))
}

function musicTimingEditDraft(draft, nextBody) {
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) throw new Error('music timing draft must be an object')
  const next = musicTimingCanonicalBody(nextBody)
  return {
    trackSha256: draft.trackSha256,
    evidenceId: draft.evidenceId,
    scope: draft.scope,
    epoch: draft.epoch,
    exists: draft.exists,
    revision: draft.revision,
    baseBody: musicTimingCanonicalBody(draft.baseBody),
    draftBody: next,
    generation: draft.generation + 1,
    dirty: musicTimingStableBytes(next) !== musicTimingStableBytes(musicTimingCanonicalBody(draft.baseBody))
  }
}

function musicTimingDiscardDraft(draft) {
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) throw new Error('music timing discard requires a draft')
  const baseBody = musicTimingCanonicalBody(draft.baseBody)
  return {
    trackSha256: draft.trackSha256,
    evidenceId: draft.evidenceId,
    scope: draft.scope,
    epoch: draft.epoch,
    exists: draft.exists,
    revision: draft.revision,
    baseBody,
    draftBody: musicTimingCanonicalBody(baseBody),
    generation: draft.generation + 1,
    dirty: false
  }
}

function musicTimingPreviewRequest(draft) {
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) throw new Error('music timing draft must be an object')
  if (typeof draft.trackSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(draft.trackSha256)) {
    throw new Error('music timing preview requires a track sha256')
  }
  if (typeof draft.evidenceId !== 'string' || !/^[0-9a-f]{64}$/.test(draft.evidenceId)) {
    throw new Error('music timing preview requires an evidence id')
  }
  const body = musicTimingCanonicalBody(draft.draftBody)
  return {
    track_sha256: draft.trackSha256,
    evidence_id: draft.evidenceId,
    value: {
      tempo: body.tempo,
      meter: body.meter,
      downbeat: body.downbeat,
      sections: body.sections,
      lyrics: body.lyrics
    }
  }
}

function musicTimingDraftFingerprint(draft) {
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) throw new Error('music timing draft must be an object')
  return musicTimingStableBytes(musicTimingCanonicalBody(draft.draftBody))
}

function musicTimingPreviewDispatch(draft) {
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) throw new Error('music timing draft must be an object')
  return {
    trackSha256: draft.trackSha256,
    evidenceId: draft.evidenceId,
    scope: draft.scope,
    epoch: draft.epoch,
    generation: draft.generation,
    fingerprint: musicTimingDraftFingerprint(draft)
  }
}

function musicTimingPreviewShouldCommit(dispatched, current) {
  if (!dispatched || typeof dispatched !== 'object' || Array.isArray(dispatched)) return false
  if (!current || typeof current !== 'object' || Array.isArray(current)) return false
  const snapshot = musicTimingPreviewDispatch(current)
  return (
    dispatched.trackSha256 === snapshot.trackSha256 &&
    dispatched.evidenceId === snapshot.evidenceId &&
    dispatched.scope === snapshot.scope &&
    dispatched.epoch === snapshot.epoch &&
    dispatched.generation === snapshot.generation &&
    dispatched.fingerprint === snapshot.fingerprint
  )
}

function musicTimingPreviewSchedule(state, event, debounceMs = MUSIC_TIMING_PREVIEW_DEBOUNCE_MS) {
  if (!state || typeof state !== 'object' || Array.isArray(state)) throw new Error('music timing preview scheduler state must be an object')
  if (!event || typeof event !== 'object' || Array.isArray(event)) throw new Error('music timing preview scheduler event must be an object')
  const base = {
    inFlight: state.inFlight && typeof state.inFlight === 'object' ? { ...state.inFlight } : null,
    pendingLatest: state.pendingLatest !== undefined ? state.pendingLatest : null,
    lastValid: state.lastValid !== undefined ? state.lastValid : null,
    debounceDueAt: typeof state.debounceDueAt === 'number' ? state.debounceDueAt : null,
    lastToken: Number.isInteger(state.lastToken) && state.lastToken >= 0 ? state.lastToken : 0
  }
  const dispatchNow = (parent, draft) => {
    const token = parent.lastToken + 1
    const snapshot = musicTimingPreviewDispatch(draft)
    return {
      state: { ...parent, inFlight: { ...snapshot, token }, pendingLatest: null, debounceDueAt: null, lastToken: token },
      dispatch: { ...snapshot, token, draft }
    }
  }
  if (event.kind === 'edit') {
    if (!event.draft || typeof event.draft !== 'object') throw new Error('music timing preview edit must carry a draft')
    if (base.inFlight) return { state: { ...base, pendingLatest: event.draft, debounceDueAt: null }, dispatch: null }
    return { state: { ...base, pendingLatest: event.draft, debounceDueAt: event.now + debounceMs }, dispatch: null }
  }
  if (event.kind === 'tick') {
    if (!base.inFlight && base.pendingLatest && base.debounceDueAt !== null && event.now >= base.debounceDueAt) {
      return dispatchNow(base, base.pendingLatest)
    }
    return { state: base, dispatch: null }
  }
  if (event.kind === 'pointer-release') {
    if (!event.draft || typeof event.draft !== 'object') throw new Error('music timing preview pointer release must carry a draft')
    if (base.inFlight) return { state: { ...base, pendingLatest: event.draft, debounceDueAt: null }, dispatch: null }
    return dispatchNow(base, event.draft)
  }
  if (event.kind === 'settled') {
    if (!base.inFlight || base.inFlight.token !== event.token) {
      return { state: base, dispatch: null, accepted: false }
    }
    const cleared = { ...base, inFlight: null }
    if (event.ok) cleared.lastValid = event.preview
    if (cleared.pendingLatest) {
      const next = dispatchNow(cleared, cleared.pendingLatest)
      next.state.lastValid = cleared.lastValid
      return { state: next.state, dispatch: next.dispatch, accepted: true }
    }
    return { state: cleared, dispatch: null, accepted: true }
  }
  throw new Error('unknown music timing preview scheduler event')
}

function musicTimingReadShouldCommit(envelope, current) {
  if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) return false
  if (!current || typeof current !== 'object' || Array.isArray(current)) return false
  return envelope.epoch === current.epoch && envelope.token === current.token
}

function musicTimingDraftValidity(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return false
  const tempo = body.tempo
  if (!tempo || typeof tempo !== 'object' || Array.isArray(tempo)) return false
  if (tempo.mode === 'fixed') {
    if (typeof tempo.bpm !== 'number' || !Number.isFinite(tempo.bpm)) return false
    if (tempo.bpm < MUSIC_TIMING_BPM_MIN || tempo.bpm > MUSIC_TIMING_BPM_MAX) return false
    if (!MUSIC_TIMING_BEAT_UNIT_COMPATIBLE.includes(tempo.beat_unit)) return false
  } else if (!['inherit', 'variable', 'no_pulse'].includes(tempo.mode)) {
    return false
  }
  const meter = body.meter
  if (!meter || typeof meter !== 'object' || Array.isArray(meter)) return false
  if (meter.mode === 'fixed') {
    if (!Number.isInteger(meter.numerator) || meter.numerator < MUSIC_TIMING_METER_NUMERATOR_MIN || meter.numerator > MUSIC_TIMING_METER_NUMERATOR_MAX) {
      return false
    }
    if (!MUSIC_TIMING_METER_DENOMINATORS.includes(meter.denominator)) return false
  } else if (meter.mode === 'mixed') {
    if (!Array.isArray(meter.regions) || meter.regions.length > MUSIC_TIMING_MIXED_REGION_LIMIT) return false
    for (const region of meter.regions) {
      if (!region || typeof region !== 'object' || Array.isArray(region)) return false
      if (typeof region.start_seconds !== 'number' || !Number.isFinite(region.start_seconds)) return false
      if (typeof region.end_seconds !== 'number' || !Number.isFinite(region.end_seconds)) return false
      if (!(region.start_seconds < region.end_seconds)) return false
      if (!Number.isInteger(region.numerator)) return false
      if (!MUSIC_TIMING_METER_DENOMINATORS.includes(region.denominator)) return false
    }
  } else if (!['inherit', 'none'].includes(meter.mode)) {
    return false
  }
  const downbeat = body.downbeat
  if (!downbeat || typeof downbeat !== 'object' || Array.isArray(downbeat)) return false
  if (downbeat.mode === 'anchor') {
    if (typeof downbeat.anchor_seconds !== 'number' || !Number.isFinite(downbeat.anchor_seconds)) return false
  } else if (!['inherit', 'none'].includes(downbeat.mode)) {
    return false
  }
  return true
}

function musicTimingSaveEligibility(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('music timing save eligibility input must be an object')
  const draft = input.draft
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) throw new Error('music timing save eligibility requires a draft')
  if (input.valid !== true) return { enabled: false, reason: 'invalid' }
  if (draft.dirty !== true) return { enabled: false, reason: 'clean' }
  if (typeof input.previewFingerprint !== 'string' || input.previewFingerprint !== musicTimingDraftFingerprint(draft)) {
    return { enabled: false, reason: 'preview-stale' }
  }
  if (input.conflict) return { enabled: false, reason: 'conflict' }
  if (input.saveInFlight) return { enabled: false, reason: 'save-in-flight' }
  if (input.readInFlight) return { enabled: false, reason: 'read-in-flight' }
  if (input.previewInFlight) return { enabled: false, reason: 'preview-in-flight' }
  return { enabled: true, reason: 'ready' }
}

function musicTimingSaveTarget(draft, ...rest) {
  if (rest.length > 0) throw new Error('music timing save scope accepts no cross-scope override')
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) throw new Error('music timing save target requires a draft')
  if (draft.scope !== 'project' && draft.scope !== 'scratch') {
    throw new Error('music timing save scope must be the active project or scratch context')
  }
  if (typeof draft.trackSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(draft.trackSha256)) {
    throw new Error('music timing save target requires a track sha256')
  }
  if (draft.exists === true && (!Number.isInteger(draft.revision) || draft.revision < 0)) {
    throw new Error('music timing save target requires a committed revision')
  }
  return {
    scope: draft.scope,
    trackSha256: draft.trackSha256,
    expectedRevision: draft.exists === true ? draft.revision : 0,
    isDefault: draft.exists !== true
  }
}

function musicTimingSaveRequest(draft, projectRef) {
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) throw new Error('music timing save request requires a draft')
  if (draft.scope !== 'project' && draft.scope !== 'scratch') {
    throw new Error('music timing save scope must be the active project or scratch context')
  }
  if (typeof draft.trackSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(draft.trackSha256)) {
    throw new Error('music timing save request requires a track sha256')
  }
  if (typeof draft.evidenceId !== 'string' || !/^[0-9a-f]{64}$/.test(draft.evidenceId)) {
    throw new Error('music timing save request requires an evidence id')
  }
  const target = musicTimingSaveTarget(draft)
  const value = musicTimingCanonicalBody(draft.draftBody)
  if (draft.scope === 'project') {
    if (!projectRef || typeof projectRef !== 'object' || Array.isArray(projectRef)) {
      throw new Error('music timing save request requires the active project_ref')
    }
    if (typeof projectRef.project_id !== 'string' || !projectRef.project_id) {
      throw new Error('music timing save request requires the active project_ref')
    }
    if ('directory' in projectRef) throw new Error('music timing save project_ref must be ID-only')
    return {
      track_sha256: draft.trackSha256,
      evidence_id: draft.evidenceId,
      expected_revision: target.expectedRevision,
      project_ref: { project_id: projectRef.project_id },
      value
    }
  }
  if (projectRef !== undefined && projectRef !== null) {
    throw new Error('music timing save scope accepts no cross-scope project ref')
  }
  return {
    track_sha256: draft.trackSha256,
    evidence_id: draft.evidenceId,
    expected_revision: target.expectedRevision,
    value
  }
}

function musicTimingWriteFence(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('music timing write fence input must be an object')
  if (input.saveInFlight) return { editsBlocked: true, transitionsBlocked: true }
  return { editsBlocked: false, transitionsBlocked: false }
}

function musicTimingAdoptSaveSuccess(draft, response) {
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) throw new Error('music timing save adoption requires a draft')
  if (!response || typeof response !== 'object' || Array.isArray(response)) throw new Error('music timing save adoption requires a response')
  if (response.ok !== true) throw new Error('music timing save adoption requires a successful response')
  if (!Number.isInteger(response.revision) || response.revision < 1) {
    throw new Error('music timing save adoption requires a saved revision')
  }
  const interpretation = response.interpretation
  if (!interpretation || typeof interpretation !== 'object' || Array.isArray(interpretation)) {
    throw new Error('music timing save adoption requires a saved interpretation')
  }
  const savedBody = musicTimingCanonicalBody({
    tempo: interpretation.tempo,
    meter: interpretation.meter,
    downbeat: interpretation.downbeat,
    sections: interpretation.sections,
    lyrics: interpretation.lyrics
  })
  return {
    trackSha256: draft.trackSha256,
    evidenceId: draft.evidenceId,
    scope: draft.scope,
    epoch: draft.epoch,
    exists: true,
    revision: response.revision,
    baseBody: savedBody,
    draftBody: musicTimingCanonicalBody(savedBody),
    generation: draft.generation,
    dirty: false
  }
}

function musicTimingPostSaveResolveRequest(draft, projectRef) {
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) throw new Error('music timing post-save resolve requires a draft')
  if (draft.scope !== 'project' && draft.scope !== 'scratch') {
    throw new Error('music timing resolve scope must be the active project or scratch context')
  }
  if (typeof draft.trackSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(draft.trackSha256)) {
    throw new Error('music timing post-save resolve requires a track sha256')
  }
  if (typeof draft.evidenceId !== 'string' || !/^[0-9a-f]{64}$/.test(draft.evidenceId)) {
    throw new Error('music timing post-save resolve requires an evidence id')
  }
  if (draft.scope === 'project') {
    if (!projectRef || typeof projectRef !== 'object' || Array.isArray(projectRef)) {
      throw new Error('music timing post-save resolve requires the active project_ref')
    }
    if (typeof projectRef.project_id !== 'string' || !projectRef.project_id) {
      throw new Error('music timing post-save resolve requires the active project_ref')
    }
    if ('directory' in projectRef) throw new Error('music timing resolve project_ref must be ID-only')
    return {
      track_sha256: draft.trackSha256,
      evidence_id: draft.evidenceId,
      project_ref: { project_id: projectRef.project_id }
    }
  }
  if (projectRef !== undefined && projectRef !== null) {
    throw new Error('music timing resolve scope accepts no cross-scope project ref')
  }
  return {
    track_sha256: draft.trackSha256,
    evidence_id: draft.evidenceId
  }
}

function musicTimingMapRefreshPendingLabel() {
  return 'Saved timing · Map refresh pending'
}

function musicTimingResolveRetryRequest(draft, projectRef) {
  const request = musicTimingPostSaveResolveRequest(draft, projectRef)
  if (request.project_ref) {
    return {
      track_sha256: request.track_sha256,
      evidence_id: request.evidence_id,
      project_ref: { project_id: request.project_ref.project_id }
    }
  }
  return {
    track_sha256: request.track_sha256,
    evidence_id: request.evidence_id
  }
}

function musicTimingConflictFromSaveError(draft, error) {
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) throw new Error('music timing conflict handling requires a draft')
  if (!error || typeof error !== 'object' || Array.isArray(error)) return null
  const reasonCode = typeof error.reason_code === 'string' ? error.reason_code : null
  const directCode = typeof error.code === 'string' ? error.code : null
  if (reasonCode !== 'music_conflict' && directCode !== 'music_conflict' && directCode !== 'scratch_conflict') return null
  return {
    draft: JSON.parse(JSON.stringify(draft)),
    conflict: {
      reason: 'conflict',
      expectedRevision: draft.exists === true && Number.isInteger(draft.revision) && draft.revision >= 0 ? draft.revision : 0
    }
  }
}

function musicTimingReapplyLatest(localDraft, latestReadResult) {
  if (!localDraft || typeof localDraft !== 'object' || Array.isArray(localDraft)) throw new Error('music timing reapply requires a draft')
  if (!latestReadResult || typeof latestReadResult !== 'object' || Array.isArray(latestReadResult)) {
    throw new Error('music timing reapply requires the latest read result')
  }
  const interpretation = latestReadResult.interpretation
  if (latestReadResult.exists !== true || !interpretation || typeof interpretation !== 'object' || Array.isArray(interpretation)) {
    throw new Error('music timing reapply requires the latest saved interpretation')
  }
  if (!Number.isInteger(latestReadResult.revision) || latestReadResult.revision < 1) {
    throw new Error('music timing reapply requires the latest saved revision')
  }
  const latestBody = musicTimingCanonicalBody({
    tempo: interpretation.tempo,
    meter: interpretation.meter,
    downbeat: interpretation.downbeat,
    sections: interpretation.sections,
    lyrics: interpretation.lyrics
  })
  const localBody = musicTimingCanonicalBody(localDraft.draftBody)
  const nextBody = musicTimingCanonicalBody({
    tempo: localBody.tempo,
    meter: localBody.meter,
    downbeat: localBody.downbeat,
    sections: latestBody.sections,
    lyrics: latestBody.lyrics
  })
  return {
    trackSha256: localDraft.trackSha256,
    evidenceId: localDraft.evidenceId,
    scope: localDraft.scope,
    epoch: localDraft.epoch,
    exists: true,
    revision: latestReadResult.revision,
    baseBody: latestBody,
    draftBody: nextBody,
    generation: localDraft.generation + 1,
    dirty: musicTimingStableBytes(nextBody) !== musicTimingStableBytes(latestBody)
  }
}

function musicTimingSaveShouldCommit(dispatched, current) {
  if (!dispatched || typeof dispatched !== 'object' || Array.isArray(dispatched)) return false
  if (!current || typeof current !== 'object' || Array.isArray(current)) return false
  if (!Number.isInteger(dispatched.token) || !Number.isInteger(current.token)) return false
  return (
    dispatched.token === current.token &&
    dispatched.epoch === current.epoch &&
    dispatched.trackSha256 === current.trackSha256 &&
    dispatched.evidenceId === current.evidenceId &&
    dispatched.scope === current.scope &&
    dispatched.generation === current.generation
  )
}

// Dirty-transition intents. A requested Track or Shoot context change while
// the timing draft is dirty owns one pending record {token,kind,target?}.
// Picked track and direct No-Project carry an exact target; open-project is
// targetless until the existing chooser selects one after resolution.
function musicTimingDirtyTransitionIntent(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null
  if (input.dirty !== true) return null
  if (!['track', 'no-project', 'open-project'].includes(input.kind)) return null
  if (!Number.isInteger(input.token)) return null
  const pending = { token: input.token, kind: input.kind }
  if (input.target !== undefined) pending.target = input.target
  return pending
}
function musicTimingDirtyTransitionResolve(pending, currentToken, choice) {
  if (!pending || typeof pending !== 'object' || Array.isArray(pending)) return { effect: 'stay' }
  if (!Number.isInteger(pending.token) || pending.token !== currentToken) return { effect: 'stay' }
  if (choice === 'stay') return { effect: 'stay' }
  if (choice === 'discard') {
    const decision = { effect: 'switch', kind: pending.kind }
    if (pending.target !== undefined) decision.target = pending.target
    return decision
  }
  // Save-then-switch defers here: the immediate effect stays so nothing mutates
  // before Save completes. The async save-then-switch branch in
  // resolveMusicDirtyDecision freezes this pending record, completes Save,
  // then decides against the live token.
  if (choice === 'save-then-switch') return { effect: 'stay' }
  return { effect: 'stay' }
}
function musicTimingDirtyTransitionAfterSave(pending, currentToken, saveOk) {
  if (saveOk !== true) return { effect: 'stay' }
  if (!pending || typeof pending !== 'object' || Array.isArray(pending)) return { effect: 'stay' }
  if (!Number.isInteger(pending.token) || pending.token !== currentToken) return { effect: 'stay' }
  const decision = { effect: 'switch', kind: pending.kind }
  if (pending.target !== undefined) decision.target = pending.target
  return decision
}

function musicGhostSavedLayer(musicMap) {
  if (!musicMap || typeof musicMap !== 'object' || Array.isArray(musicMap)) return null
  return musicMap
}

function musicGhostDraftLayer(musicMapPreview) {
  if (!musicMapPreview || typeof musicMapPreview !== 'object' || Array.isArray(musicMapPreview)) return null
  const preview = musicMapPreview.preview
  if (!preview || typeof preview !== 'object' || Array.isArray(preview)) return null
  return preview
}

function musicGhostPreviewShouldCommit(previewResponse, draft) {
  if (!previewResponse || typeof previewResponse !== 'object' || Array.isArray(previewResponse)) return false
  if (previewResponse.ok !== true) return false
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) return false
  if (typeof draft.trackSha256 !== 'string' || typeof draft.evidenceId !== 'string') return false
  const preview = previewResponse.preview
  if (!preview || typeof preview !== 'object' || Array.isArray(preview)) return false
  return preview.track_sha256 === draft.trackSha256 && preview.evidence_id === draft.evidenceId
}

function musicGhostGridLabel(gridSource) {
  if (gridSource === 'regular_grid') return 'your grid'
  if (gridSource === 'detected_beats') return 'detected beats'
  return 'no grid'
}

function musicGhostSavedLabel(saved) {
  const layer = musicGhostSavedLayer(saved)
  if (!layer) return null
  const tempo = layer.tempo && typeof layer.tempo === 'object' && !Array.isArray(layer.tempo) ? layer.tempo : null
  return `Saved · ${musicGhostGridLabel(tempo ? tempo.grid_source : undefined)}`
}

function musicGhostPreviewLabel(previewResponse) {
  const layer = musicGhostDraftLayer(previewResponse)
  if (!layer) return null
  const tempo = layer.tempo && typeof layer.tempo === 'object' && !Array.isArray(layer.tempo) ? layer.tempo : null
  return `Preview · ${musicGhostGridLabel(tempo ? tempo.grid_source : undefined)} · unsaved`
}

function musicGhostRefreshLabel(draftBody) {
  if (!draftBody || typeof draftBody !== 'object' || Array.isArray(draftBody)) return null
  const tempo = draftBody.tempo && typeof draftBody.tempo === 'object' && !Array.isArray(draftBody.tempo) ? draftBody.tempo : null
  return `Refreshing preview · ${musicGhostGridLabel(tempo ? tempo.grid_source : undefined)}…`
}

const MUSIC_TIMING_BPM_MIN = 20;
const MUSIC_TIMING_BPM_MAX = 400;
const MUSIC_TIMING_BEAT_UNIT_PRIMARY = ['quarter', 'eighth', 'dotted_quarter', 'half'];
const MUSIC_TIMING_BEAT_UNIT_COMPATIBLE = ['whole', 'half', 'quarter', 'eighth', 'dotted_quarter'];

function musicTimingParseBpm(value) {
  const text = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : ''
  if (!text) return null
  if (!/^[0-9]+(?:\.[0-9]+)?$/.test(text)) return null
  const parsed = Number(text)
  if (!Number.isFinite(parsed)) return null
  if (parsed < MUSIC_TIMING_BPM_MIN || parsed > MUSIC_TIMING_BPM_MAX) return null
  return parsed
}

function musicTimingBeatUnitChoices() {
  return {
    primary: [...MUSIC_TIMING_BEAT_UNIT_PRIMARY],
    compatible: [...MUSIC_TIMING_BEAT_UNIT_COMPATIBLE]
  }
}

function musicTimingHalfDoubleBpm(bpm, direction) {
  if (typeof bpm !== 'number' || !Number.isFinite(bpm)) return null
  if (bpm < MUSIC_TIMING_BPM_MIN || bpm > MUSIC_TIMING_BPM_MAX) return null
  const scaled = direction === 'half' ? bpm / 2 : direction === 'double' ? bpm * 2 : null
  if (scaled === null || !Number.isFinite(scaled)) return null
  if (scaled < MUSIC_TIMING_BPM_MIN || scaled > MUSIC_TIMING_BPM_MAX) return null
  return scaled
}

const MUSIC_TIMING_MIXED_REGION_LIMIT = 256;

export { MUSIC_TIMING_BEAT_UNIT_COMPATIBLE, MUSIC_TIMING_BEAT_UNIT_PRIMARY, MUSIC_TIMING_BPM_MAX, MUSIC_TIMING_BPM_MIN, MUSIC_TIMING_MIXED_REGION_LIMIT, MUSIC_TIMING_PREVIEW_DEBOUNCE_MS, fetchMusicEvidence, fetchMusicTimingDraft, musicGhostDraftLayer, musicGhostGridLabel, musicGhostPreviewLabel, musicGhostPreviewShouldCommit, musicGhostRefreshLabel, musicGhostSavedLabel, musicGhostSavedLayer, musicTimingAdoptSaveSuccess, musicTimingBeatUnitChoices, musicTimingCanonicalBody, musicTimingConflictFromSaveError, musicTimingDefaultBody, musicTimingDirtyTransitionAfterSave, musicTimingDirtyTransitionIntent, musicTimingDirtyTransitionResolve, musicTimingDiscardDraft, musicTimingDraftFingerprint, musicTimingDraftValidity, musicTimingEditDraft, musicTimingHalfDoubleBpm, musicTimingInitialDraft, musicTimingMapRefreshPendingLabel, musicTimingParseBpm, musicTimingPostSaveResolveRequest, musicTimingPreviewDispatch, musicTimingPreviewRequest, musicTimingPreviewSchedule, musicTimingPreviewShouldCommit, musicTimingReadShouldCommit, musicTimingReapplyLatest, musicTimingResolveRetryRequest, musicTimingSaveEligibility, musicTimingSaveRequest, musicTimingSaveShouldCommit, musicTimingSaveTarget, musicTimingStableBytes, musicTimingTempoCandidates, musicTimingWriteFence };
