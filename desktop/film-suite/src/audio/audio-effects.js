// Audio page, Edit: effects. A saved chain of the artist's own VST3 plugins (the comfyui-vst-chain node pack on the local
// engine) runs on the open sound file. The state lives here (AudioEffects renders nothing); the inspector's Effects
// section shows and drives it with the same functions the agent's bridge action `effects` calls. Every action is one
// /audio/effects route, each also an agent tool (continuo_audio_effects_*). The source is never changed; Play and Add act
// on the exact result that was heard (its result_id).
import { atom, useValue } from "@hermes/plugin-sdk";
import { rest } from "../shared/api/runtime.js";
import { frameJob } from "../page/frame/frame-jobs.js";
import { useEffect, useRef, useState } from "../shared/util/react.js";
import { FwButton, FwSelect, FwSeg } from "../shared/ui/primitives/slider.js";
import { $shootContext } from "../shared/api/state.js";
import { jsx, jsxs } from "react/jsx-runtime";
import { requestContext } from "../project/context/request-context.js";
import { CHAIN_BUILDER_CSS, ChainBuilder, openChainBuilder } from "./audio-chain-builder.js";
import { shootMediaApi } from "../shoot/workbench.js";
import { AUTOMATION_CSS, AutomationEditor, laneKey, lanesForEngine, lanesOf, openAutomation, useLanes } from "./audio-automation.js";

// What the inspector's Effects section reads (null = no sound file open in Edit).
const $audioEffectsView = atom(null)
// The last applied result of the song open in Audio, for Use in Cut ("Effects · <chain>"): its chain, length and the
// Add to Media that makes it a project file the Cut can place. Kept while the Effects section is closed too.
const $audioEffectsResult = atom(null)
const TARGETS = [-14, -16, -23]
const failure = out => (out && out.error && (out.error.message || out.error)) || (out && out.message) || 'Effects are unavailable.'
const minus = n => String(n).replace('-', '−')
const fileName = path => String(path || '').split(/[\\/]/).pop()

/** The loudness choices: Off, then the three targets and the chain's own target (when it is none of them), loudest first. */
function loudnessOptions(chainTarget) {
  const targets = typeof chainTarget === 'number' && !TARGETS.includes(chainTarget) ? [...TARGETS, chainTarget] : TARGETS
  const ids = ['off', ...[...targets].sort((a, b) => b - a).map(String)]
  return ids.map(id => ({ id, label: id === 'off' ? 'Off' : minus(id) }))
}
/** The selected choice of a setting ({loudness, target}) for a chain whose own target is chainTarget. */
function loudnessId(setting, chainTarget) {
  if (setting.loudness === 'off') return 'off'
  if (setting.loudness === 'target') return String(setting.target)
  return typeof chainTarget === 'number' ? String(chainTarget) : 'off'
}
/** A choice back to a setting: the chain's own value stays "chain default", so the same sound is the same result. */
function loudnessSetting(id, chainTarget) {
  if (id === loudnessId({ loudness: 'chain' }, chainTarget)) return { loudness: 'chain', target: null }
  if (id === 'off') return { loudness: 'off', target: null }
  const n = Number(id)
  return TARGETS.includes(n) ? { loudness: 'target', target: n } : { loudness: 'chain', target: null }
}
/** The measured facts of a result as one value: loudness (or "not measurable"), true peak, channels, length.
 *  A number and its unit are joined by a no-break space, so a narrow row never leaves a unit alone on a line. */
function measuredText(m) {
  if (!m) return ''
  const loud = m.lufs == null ? 'not measurable' : `${minus(m.lufs.toFixed(1))}\u00a0LUFS`
  const peak = m.true_peak_dbtp == null ? '' : ` · ${minus(m.true_peak_dbtp.toFixed(1))}\u00a0dBTP`
  const longer = m.longer_by_seconds > 0.05 ? ` · +${m.longer_by_seconds.toFixed(1)}\u00a0s` : ''
  return `${loud}${peak} · ${m.channels === 1 ? 'mono' : 'stereo'}${longer}`
}

/** The effects state of the open file. `api` (a ref) receives the same functions for the agent bridge. */
function AudioEffects({ track, approvedRoots, project: given = null, visible = true, api = null, seconds: songSeconds = 0, beats = null }) {
  const context = useValue($shootContext)
  const project = (context && context.project) || given
  const [chain, setChainState] = useState(null)
  const [setting, setSetting] = useState({ loudness: 'chain', target: null })
  const [info, setInfo] = useState(null)
  const [result, setResult] = useState(null)
  const [job, setJob] = useState(null)
  const [note, setNote] = useState('')
  const [playing, setPlaying] = useState('')
  const [reread, setReread] = useState(0)  // a chain saved in the chain builder: read the list again
  const audio = useRef(null)
  // The Jobs list entry of the run in progress: settled whenever the run leaves this page's view, never left open.
  const settleRef = useRef(null)
  const settle = () => { const fn = settleRef.current; settleRef.current = null; if (fn) fn() }
  const base = { path: track, ...requestContext(approvedRoots || [], project) }
  const body = { ...base, ...(chain ? { chain } : {}), loudness: setting.loudness, ...(setting.loudness === 'target' ? { target_lufs: setting.target } : {}) }
  const chains = (info && info.chains) || []
  const row = chains.find(c => c.name === chain) || null
  // Automation lanes of this song and chain: sent with the read (the kept render of this drawing) and with Apply.
  const lanes = useLanes(track && chain ? laneKey(project, track, chain) : null)
  const automation = lanesForEngine(lanes, row ? row.stages : null)
  const autoSig = automation ? JSON.stringify(automation) : ''
  const fileSeconds = Number(info && info.source && info.source.seconds) || Number(songSeconds) || 0
  if (automation) body.automation = automation

  const read = async () => {
    if (!track) return
    const out = await rest('/audio/effects/read', { method: 'POST', body, timeoutMs: 30_000 }).catch(() => null)
    if (!out || !out.ok) {  // the reason stays on Apply, never an endless "reading"
      const message = failure(out)
      setNote(message)
      setInfo(prev => ({ ...(prev || { chains: [] }), readiness: { ready: false, state: 'refused', reason: message } }))
      return
    }
    setInfo(out)
    setResult(out.result || null)
    if (!chain) { const first = (out.chains || []).find(c => c.runnable) || (out.chains || [])[0]; if (first) setChainState(first.name) }
  }
  const stopSound = () => { if (audio.current) { audio.current.pause(); URL.revokeObjectURL(audio.current.src) } audio.current = null; setPlaying('') }
  useEffect(() => { settle(); setResult(null); setJob(null); setNote(''); stopSound(); if (track && visible) void read() }, [track, chain, setting.loudness, setting.target, visible && 'v', reread, autoSig])
  useEffect(() => () => { stopSound(); settle() }, [])
  useEffect(() => { if (!visible) stopSound() }, [visible])
  useEffect(() => {
    if (!job || job.status !== 'running') return undefined
    let live = true
    const t = setInterval(async () => {
      const out = await rest('/audio/effects/status', { method: 'POST', body: { job_id: job.job_id }, timeoutMs: 15_000 }).catch(() => null)
      if (!live || !out) return
      if (!out.ok) { setJob(null); settle(); return }
      setJob(j => ({ ...j, ...out }))
      if (out.status === 'done') { setResult(out.result); settle() }
      if (out.status === 'error') { setNote(failure(out)); settle() }
      if (out.status === 'stopped') { setNote('Stopped; nothing was kept.'); settle() }
    }, 1000)
    return () => { live = false; clearInterval(t) }
  }, [job && job.job_id, job && job.status])

  // The bridge may choose a chain or loudness in the same call: those arrive here, never through not-yet-rendered state.
  const apply = async (over = {}) => {
    if (!track) return { ok: false, reason_code: 'effects_no_file', message: 'No sound file open' }
    if (job && job.status === 'running') return { ok: false, reason_code: 'effects_running', message: 'Already running' }
    const use = chains.find(c => c.name === (over.chain || chain)) || null
    if (!use) return { ok: false, reason_code: 'effects_no_chain', message: 'No chain chosen' }
    const set = over.loudness ? loudnessSetting(over.loudness, use.defaults ? use.defaults.target_lufs : null) : setting
    setNote('')
    const lanesUsed = use.name === chain ? automation : lanesForEngine(lanesOf(laneKey(project, track, use.name)), use.stages)
    const sent = { ...base, chain: use.name, revision: use.revision, loudness: set.loudness, ...(set.loudness === 'target' ? { target_lufs: set.target } : {}), ...(lanesUsed ? { automation: lanesUsed } : {}) }
    const out = await rest('/audio/effects/start', { method: 'POST', body: sent, timeoutMs: 60_000 }).catch(() => null)
    if (!out || !out.ok) {
      const message = failure(out)
      setNote(message)
      if (out && out.error && out.error.code === 'effects_chain_changed') void read()  // show the chain as it is now
      return { ok: false, reason_code: (out && out.error && out.error.code) || 'effects_unavailable', message }
    }
    if (out.status === 'done') { setResult(out.result); return { ok: true, status: 'done', job_id: null, result_id: out.result.result_id } }
    settle()
    frameJob('music', 'Effects', () => new Promise(resolve => { settleRef.current = resolve })).catch(() => {})
    setJob(out)
    return { ok: true, status: out.status, job_id: out.job_id }
  }
  const stop = async () => {
    if (!job || job.status !== 'running') return { ok: false, reason_code: 'effects_not_running', message: 'Nothing is running' }
    const out = await rest('/audio/effects/stop', { method: 'POST', body: { job_id: job.job_id }, timeoutMs: 15_000 }).catch(() => null)
    return out && out.ok ? { ok: true, status: out.status, job_id: job.job_id } : { ok: false, reason_code: 'effects_stop_failed', message: 'Could not stop' }
  }
  const play = async (which = 'result') => {
    if (audio.current) { const was = playing; stopSound(); if (was === which) return { ok: true, playing: false } }
    if (!result) return { ok: false, reason_code: 'effects_no_result', message: 'Nothing applied' }
    const out = await rest('/audio/effects/sound', { method: 'POST', body: { ...base, result_id: result.result_id, which }, timeoutMs: 120_000 }).catch(() => null)
    if (!out || !out.ok) { setNote(failure(out)); return { ok: false, reason_code: 'effects_sound_failed', message: failure(out) } }
    const bytes = Uint8Array.from(atob(out.data_b64), c => c.charCodeAt(0))
    const el = new Audio(URL.createObjectURL(new Blob([bytes], { type: out.mime })))
    audio.current = el
    setPlaying(which)
    el.addEventListener('ended', stopSound)
    await el.play().catch(() => {})
    return { ok: true, playing: which, result_id: result.result_id }
  }
  const toMedia = async () => {
    if (!project || !project.project_id) return { ok: false, reason_code: 'effects_no_project', message: 'No project open' }
    if (!result) return { ok: false, reason_code: 'effects_no_result', message: 'Nothing applied' }
    const out = await rest('/audio/effects/to-media', { method: 'POST', body: { ...base, project_ref: { project_id: project.project_id }, result_id: result.result_id }, timeoutMs: 120_000 }).catch(() => null)
    if (!out || !out.ok) { setNote(failure(out)); return { ok: false, reason_code: 'effects_to_media_failed', message: failure(out) } }
    setNote(`In Media · ${out.folder}`)
    // Media lists folder files from its last read: read again so the new file shows in the column now.
    try { if (shootMediaApi) void Promise.resolve(shootMediaApi.refresh()).catch(() => {}) } catch { /* the column reads again when shown */ }
    return { ok: true, added: out.added.item_id, name: out.added.name, path: out.added.path || null }
  }
  // While a run is in progress the choice stays put: a new choice would leave the run unseen.
  const setChain = name => {
    if (job && job.status === 'running') return { ok: false, reason_code: 'effects_running', message: 'Stop the run first' }
    if (!chains.some(c => c.name === name)) return { ok: false, reason_code: 'effects_chain_unknown', message: 'No such chain' }
    setChainState(name)
    return { ok: true, chain: name }
  }
  const setLoudness = id => {
    if (job && job.status === 'running') return { ok: false, reason_code: 'effects_running', message: 'Stop the run first' }
    const target = row && row.defaults ? row.defaults.target_lufs : null
    if (!loudnessOptions(target).some(o => o.id === id) && !['chain', ...TARGETS.map(String)].includes(id)) return { ok: false, reason_code: 'effects_loudness_invalid', message: 'Loudness is Off, −14, −16 or −23' }
    setSetting(id === 'chain' ? { loudness: 'chain', target: null } : loudnessSetting(id, target))
    return { ok: true, loudness: id }
  }
  const readiness = (info && info.readiness) || null
  const running = Boolean(job && job.status === 'running')
  const state = { chain, loudness: setting.loudness, target_lufs: setting.target, status: job ? job.status : result ? 'done' : 'none', progress: job ? job.progress : result ? 1 : 0,
    result_id: result ? result.result_id : null, measured: result ? result.measured : null, ready: readiness ? readiness.ready : null, state: readiness ? readiness.state : null }
  // A chain the builder just saved is chosen even before the list is read again (the read follows the choice).
  const chainSaved = name => { if (job && job.status === 'running') return; setChainState(name); setReread(n => n + 1) }
  const kit = { apply, stop, play: () => play('result'), playSource: () => play('source'), toMedia, setChain, setLoudness, chainSaved, state }
  if (api) api.current = kit
  const kitRef = useRef(kit)
  kitRef.current = kit
  const seconds = result && result.measured ? Number(result.measured.seconds) : 0
  useEffect(() => {
    $audioEffectsResult.set(track && result && seconds > 0 ? { track, chain: result.chain, seconds, resultId: result.result_id, project: project && project.project_id ? { project_id: project.project_id } : null, toMedia: () => kitRef.current.toMedia() } : null)
  }, [track, result ? result.result_id : '', seconds, project ? project.project_id : ''])
  useEffect(() => () => $audioEffectsResult.set(null), [])

  const viewKey = `${track}|${chain}|${setting.loudness}|${setting.target}|${job ? job.status : ''}|${job ? Math.round((job.progress || 0) * 100) : ''}|${result ? result.result_id : ''}|${note}|${playing}|${readiness ? readiness.state : ''}|${chains.map(c => c.name + c.revision).join()}`
  useEffect(() => {
    $audioEffectsView.set(track && visible ? { track, chain, row, chains, setting, info, result, running, pct: running ? Math.round((job.progress || 0) * 100) : 0, note, playing, kit,
      automation: { key: chain ? laneKey(project, track, chain) : null, lanes: automation ? automation.length : 0, drawn: lanes.length, seconds: fileSeconds, beats: beats || [] } } : null)
  }, [viewKey, visible, autoSig, lanes.length, fileSeconds, beats ? beats.length : 0])
  useEffect(() => () => $audioEffectsView.set(null), [])
  return null
}

/** Why Apply cannot run now, as "Apply chain · reason" (null when it can). */
function applyReason(view) {
  if (!view.track) return 'Apply chain · No file open'
  const readiness = view.info && view.info.readiness
  if (!readiness) return 'Apply chain · Reading the engine'
  if (!readiness.ready && readiness.state !== 'chain_unavailable') return `Apply chain · ${readiness.reason || 'The engine is not ready'}`
  if (!view.row) return 'Apply chain · No chain'
  if (!view.row.runnable) return `Apply chain · ${view.row.reason || 'This chain cannot run on the engine'}`
  if (view.running) return 'Apply chain · Already running'
  return null
}

/** The inspector's Effects section (File · Engine · Chain · Loudness · Ceiling, Apply, the result row, Add to Media). */
function EffectsSection() {
  const view = useValue($audioEffectsView)
  if (!view) return null
  const { track, chain, row, chains, setting, info, result, running, pct, note, playing, kit, automation } = view
  const file = fileName(track)
  const readiness = info && info.readiness
  const engine = info && info.engine
  const notReady = readiness && !readiness.ready && readiness.state !== 'chain_unavailable'
  const target = row && row.defaults ? row.defaults.target_lufs : null
  const why = applyReason(view)
  // Building needs the pack on a reachable engine; a chain list with nothing runnable yet is exactly when it helps.
  const canBuild = Boolean(readiness && ['ready', 'chain_unavailable', 'no_chains'].includes(readiness.state))
  // The inspector's one row grammar (label column, control column), as Analysis and Markers.
  const prow = (label, ctl, key, testid) => jsxs('div', { className: 'fw-prow', children: [jsx('span', { className: 'fw-lbl', children: label }, 'l'),
    jsx('div', { className: 'fw-pctl aei-fx-ctl', 'data-testid': testid, children: ctl }, 'c')] }, key)
  return jsxs('div', { className: 'aei-fx', 'data-testid': 'aud-insp-effects', 'data-state': running ? 'running' : result ? 'done' : 'none', 'data-ready': readiness ? readiness.state : 'reading', children: [
    prow('File', file || '—', 'file', 'aud-fx-file'),
    prow('Engine', engine ? `${engine.label}${engine.local ? ' · Local' : ''}${notReady ? ' · not ready' : ''}` : '—', 'engine', 'aud-fx-engine'),
    notReady ? prow('Reason', readiness.reason, 'reason', 'aud-fx-reason') : null,
    prow('Chain', chains.length ? jsx(FwSelect, { label: 'Chain', value: chain || '', options: chains.map(c => c.name), onChange: name => kit.setChain(name) }) : 'No chains', 'chain', chains.length ? 'aud-fx-chain' : 'aud-fx-chain-none'),
    // The chain builder: a new chain from the engine's plugins, or the chosen one edited (the dialog saves on the engine).
    prow('Build', [
      jsx(FwButton, { variant: 'secondary', icon: 'plus', disabled: !canBuild, disabledReason: !canBuild ? 'New chain · the engine is not ready' : '', onClick: () => openChainBuilder({ mode: 'new' }), 'data-testid': 'aud-fx-new-chain', children: 'New chain' }, 'n'),
      jsx(FwButton, { variant: 'secondary', icon: 'pencil', disabled: notReady || !row, disabledReason: notReady || !row ? 'Edit chain · no chain chosen' : '', onClick: () => openChainBuilder({ mode: 'edit', name: chain }), 'data-testid': 'aud-fx-edit-chain', children: 'Edit' }, 'e')
    ], 'build', 'aud-fx-build'),
    // Automation: knobs of the chosen chain moving over the song (lanes kept per song and chain, sent with Apply).
    prow('Automate', [
      jsx(FwButton, { variant: 'secondary', icon: 'kf-track', disabled: notReady || !row || !(automation.seconds > 0) || running,
        disabledReason: notReady || !row ? 'Automation · no chain chosen' : !(automation.seconds > 0) ? 'Automation · the song length is not known yet' : running ? 'Automation · applying' : '',
        onClick: () => openAutomation({ key: automation.key, chain, seconds: automation.seconds, beats: automation.beats }), 'data-testid': 'aud-fx-automate', children: 'Automation' }, 'a'),
      jsx('span', { className: 'aei-fx-meta', 'data-testid': 'aud-fx-lanes', children: automation.lanes ? `${automation.lanes} lane${automation.lanes === 1 ? '' : 's'}${automation.drawn > automation.lanes ? ` · ${automation.drawn - automation.lanes} for stages that moved` : ''}` : 'None' }, 'n')
    ], 'automate', 'aud-fx-automate-row'),
    jsx(AutomationEditor, {}, 'automation'),
    jsx(ChainBuilder, { onSaved: name => kit.chainSaved(name) }, 'builder'),
    // The full name, what it does and its stages stay visible (no tooltip carries them).
    row ? jsx('p', { className: 'aei-fx-about', 'data-testid': 'aud-fx-about', children: [row.name, row.description, row.stages.join(' → ')].filter(Boolean).join(' · ') }, 'about') : null,
    prow('Loudness', jsx(FwSeg, { label: 'Loudness', testid: 'aud-fx-loudness', value: loudnessId(setting, target), onChange: id => kit.setLoudness(id), fill: true,
      options: loudnessOptions(target).map(o => ({ ...o, attrs: { 'data-chain': o.id === loudnessId({ loudness: 'chain' }, target) ? 'true' : undefined } })) }), 'loud'),
    prow('Ceiling', `${minus(((info && info.contract && info.contract.ceiling_dbtp) ?? -1).toFixed(1))} dBTP`, 'ceiling', 'aud-fx-ceiling'),
    result && !running ? prow('Result', jsx('span', { className: 'aei-fx-name', 'data-testid': 'aud-fx-result', 'data-id': result.result_id, children: `${file.replace(/\.[^.]+$/, '')} · ${result.chain}${result.settings && result.settings.automation ? ` · ${result.settings.automation.lanes} lane${result.settings.automation.lanes === 1 ? '' : 's'}` : ''}` }), 'result') : null,
    // A/B: the result that was heard against its untouched source, at the same place in the inspector.
    result && !running ? prow('Listen', [
      jsx(FwButton, { variant: 'secondary', 'aria-pressed': playing === 'result', onClick: () => void kit.play(), 'data-testid': 'aud-fx-play', children: playing === 'result' ? 'Stop' : 'Play' }, 'p'),
      jsx(FwButton, { variant: 'secondary', 'aria-pressed': playing === 'source', onClick: () => void kit.playSource(), 'data-testid': 'aud-fx-source', children: playing === 'source' ? 'Stop' : 'Source' }, 's')
    ], 'listen') : null,
    result && !running ? prow('Check', measuredText(result.measured), 'check', 'aud-fx-measured') : null,
    prow('Run', running
      ? [jsx(FwButton, { variant: 'secondary', onClick: () => void kit.stop(), 'data-testid': 'aud-fx-stop', children: 'Stop' }, 's'),
         jsx('span', { className: 'mti-meta', role: 'status', 'data-testid': 'aud-fx-status', children: `Applying · ${pct} %` }, 't')]
      : [jsx(FwButton, { variant: 'secondary', className: 'mti-fill', disabled: Boolean(why), disabledReason: why || undefined, onClick: () => void kit.apply(), 'data-testid': 'aud-fx-apply', children: result ? 'Apply again' : 'Apply chain' }, 'a'),
         result ? jsx(FwButton, { variant: 'secondary', onClick: () => void kit.toMedia(), 'data-testid': 'aud-fx-to-media', children: 'Add to Media' }, 'm') : null], 'run'),
    note ? jsx('p', { className: 'aei-note', role: 'status', 'data-testid': 'aud-fx-note', children: note }, 'note') : null
  ] })
}

/** The section's head value: % while running, the result's chain when there is one, else none. */
function effectsValue(view) {
  if (!view) return 'none'
  if (view.running) return `${view.pct} %`
  return view.result ? view.result.chain : 'none'
}

const AUDIO_EFFECTS_CSS = CHAIN_BUILDER_CSS + AUTOMATION_CSS + `
.aei-fx-meta{color:var(--fw-t3,var(--ui-text-secondary));font-size:var(--fw-fs-meta,.6875rem);align-self:center}
.aei-fx{display:flex;flex-direction:column;gap:8px;min-width:0;padding:4px 12px 12px}
.aei-fx-ctl{display:flex;align-items:center;gap:4px;min-width:0}
.aei-fx-ctl .fw-select,.aei-fx-ctl .fw-seg{flex:1 1 auto;min-width:0;max-width:100%}
.aei-fx-ctl>.fw-btn,.aei-fx-ctl>*>.fw-btn{flex:none}
.aei-fx-about{margin:-4px 0 0;padding-left:76px;color:var(--fw-t3,var(--ui-text-secondary));font-size:var(--fw-fs-meta,.6875rem);overflow-wrap:anywhere}
.aei-fx-name{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
`

export { $audioEffectsResult, $audioEffectsView, AUDIO_EFFECTS_CSS, AudioEffects, EffectsSection, applyReason, effectsValue, loudnessId, loudnessOptions, loudnessSetting, measuredText }
