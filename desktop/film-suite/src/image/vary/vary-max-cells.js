// Migrated declarations: original text and comments preserved.
import { IMAGE_PRESENTATION } from "../../catalog/image-presentation.js";
import { rest } from "../../shared/api/runtime.js";
import { useEffect, useMemo, useRef, useState } from "../../shared/util/react.js";
import { PICTURE_FETCH_RETRIES, STATUS_POLL_INTERVAL_MS, STATUS_POLL_LIMIT, imageOptionLabel, imageRunDone, imageRunSettled, newOperationId } from "../builder-model/status-poll-limit.js";
import { imageStateLabel } from "../kept/kept-thumb-limit.js";
import { bridgeOperationId } from "../workbench/parts/bridge-operations.js";
import { Button, GlyphSpinner, cn } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";


/* ---------------------------------------------------------------------------
 * Vary one setting
 *
 * Freeze everything, change exactly one named setting, run 2-4 single-image
 * submits one after another through the ordinary submit route, and show the
 * results side by side. The header is computed from the specs the backend
 * echoed, never from what the user meant to vary: if more than one field
 * differs, it says so.
 * ------------------------------------------------------------------------- */
const VARY_MAX_CELLS = 4
const VARY_AXES = [['style', 'Style'], ['shot', 'Framing'], ['scene', 'Scene'], ['outfit', 'Outfit']]
const VARY_FIELD_LABEL = { seed: 'Seed', steps: 'Steps', cfg: 'CFG', sampler: 'Sampler', scheduler: 'Scheduler', profile: 'Preset', negative: 'Negative', width: 'Width', height: 'Height', batch_size: 'Batch', prompt: 'Prompt' }
const varyRandomSeed = () => { const b = new Uint32Array(1); crypto.getRandomValues(b); return b[0] % 1_000_000_000 }
const varyUnique = values => values.filter((value, index) => values.findIndex(other => other === value) === index)
const loraShortName = file => String(file || '').split('/').pop().replace(/\.safetensors$/i, '')

// What each variable is, what its values look like, and how a value reads
// on a cell. `choices` variables pick from a closed list; the rest are typed.
function varyVariables({ catalog, selectedLoraOptions, manualEdit }) {
  const list = [
    { id: 'seed', label: 'Seed', kind: 'int', min: 0, max: Number.MAX_SAFE_INTEGER },
    { id: 'steps', label: 'Steps', kind: 'int', min: 1, max: 100 },
    { id: 'cfg', label: 'CFG', kind: 'number', min: 0.1, max: 20 },
    { id: 'sampler', label: 'Sampler', kind: 'choice', choices: (catalog && catalog.sampling && catalog.sampling.samplers) || ['euler'] },
    { id: 'scheduler', label: 'Scheduler', kind: 'choice', choices: (catalog && catalog.sampling && catalog.sampling.schedulers) || ['simple'] },
    { id: 'profile', label: 'Preset (Turbo/Raw)', kind: 'choice', choices: ['turbo', 'raw'] }
  ]
  for (const option of selectedLoraOptions) {
    list.push({ id: 'lora:' + option.key, label: `${option.label} strength`, kind: 'number', min: 0, max: 2, lora: option })
  }
  for (const [axis, label] of VARY_AXES) {
    const options = catalog ? catalog.options.filter(option => option.axis === axis) : []
    if (catalog && !options.length) continue // w27-catalog: an axis with no tile (the published catalog ships none) is not offered
    list.push({ id: 'axis:' + axis, label, kind: 'choice', axis, disabled: manualEdit || !options.length,
      choices: options.map(option => option.key), choiceLabel: key => { const o = options.find(item => item.key === key); return o ? imageOptionLabel(o) : key } })
  }
  return list
}

function varyValueLabel(variable, value) {
  if (!variable) return String(value)
  if (variable.id === 'seed') return `seed ${value}`
  if (variable.id === 'steps') return `${value} steps`
  if (variable.id === 'cfg') return `cfg ${value}`
  if (variable.id === 'profile') return value === 'raw' ? 'Raw' : 'Turbo'
  if (variable.lora) return `${variable.lora.label} ${value}`
  if (variable.choiceLabel) return variable.choiceLabel(value)
  return String(value)
}

function varyDefaultValues(variable, current) {
  if (!variable) return []
  if (variable.id === 'seed') return [current.seed, varyRandomSeed(), varyRandomSeed(), varyRandomSeed()]
  if (variable.id === 'steps') return varyUnique([current.steps, 4, 8, 16]).slice(0, 4)
  // Krea 2 Turbo burns in above ~cfg 1.6; its useful sweep is narrow.
  // w41-img-a F1: Raw cells in ComfyUI CFG (Krea g = ComfyUI g - 1): the house 3.5, the official Krea 3.5 = 4.5, one above.
  if (variable.id === 'cfg') return current.profile === 'raw' ? varyUnique([current.cfg, 3.5, 4.5, 5.5]).slice(0, 4) : [1, 1.3, 1.6]
  if (variable.id === 'profile') return ['turbo', 'raw']
  if (variable.id === 'sampler' || variable.id === 'scheduler') {
    return varyUnique([current[variable.id], ...variable.choices]).slice(0, 2)
  }
  if (variable.lora) {
    const now = current.loras[variable.lora.file]
    return varyUnique([now, 0.5, 1, 1.5].filter(v => typeof v === 'number')).slice(0, 4)
  }
  if (variable.axis) {
    const picked = current.selections[variable.axis]
    const others = variable.choices.filter(key => key !== picked && key !== 'none' && key !== 'free')
    return varyUnique([picked, ...others]).filter(Boolean).slice(0, 3)
  }
  return []
}

// Typed values: comma-separated, parsed and range-checked. An error says
// which entry is wrong instead of silently dropping it.
function parseVaryValues(variable, text) {
  const parts = String(text || '').split(/[\s,;]+/).filter(Boolean)
  const values = []
  for (const part of parts) {
    const n = Number(part)
    if (!Number.isFinite(n) || (variable.kind === 'int' && !Number.isInteger(n))) return { error: `“${part}” is not a ${variable.kind === 'int' ? 'whole number' : 'number'}.` }
    if (n < variable.min || n > variable.max) return { error: `${part} is outside ${variable.min}–${variable.max}.` }
    if (!values.includes(n)) values.push(n)
  }
  return { values }
}

// Which fields differ across the cells' actual specs (and prompts).
function varyDiffFields(cells) {
  const specs = cells.filter(cell => cell.spec)
  if (specs.length < 2) return []
  const fields = []
  const keys = new Set()
  for (const cell of specs) for (const key of Object.keys(cell.spec)) if (key !== 'loras' && key !== 'schema') keys.add(key)
  for (const key of keys) {
    const first = JSON.stringify(specs[0].spec[key])
    if (specs.some(cell => JSON.stringify(cell.spec[key]) !== first)) fields.push(VARY_FIELD_LABEL[key] || key)
  }
  const files = new Set()
  for (const cell of specs) for (const lora of cell.spec.loras || []) files.add(lora.file)
  for (const file of files) {
    const strengthOf = cell => ((cell.spec.loras || []).find(item => item.file === file) || { strength: 'absent' }).strength
    const first = strengthOf(specs[0])
    if (specs.some(cell => strengthOf(cell) !== first)) fields.push(`${loraShortName(file)} strength`)
  }
  if (specs.some(cell => cell.prompt !== specs[0].prompt)) fields.push('Prompt')
  return fields
}

function varyFrozenLine(spec, prompt, variable) {
  const skip = variable ? variable.id : ''
  const parts = []
  if (skip !== 'seed') parts.push(`seed ${spec.seed}`)
  if (skip !== 'profile') parts.push(spec.profile)
  if (skip !== 'steps' && skip !== 'profile') parts.push(`${spec.steps} steps`)
  if (skip !== 'cfg' && skip !== 'profile') parts.push(`CFG ${spec.cfg}`)
  if (skip !== 'sampler' && skip !== 'profile') parts.push(spec.sampler)
  if (skip !== 'scheduler' && skip !== 'profile') parts.push(spec.scheduler)
  parts.push(`${spec.width} × ${spec.height}`)
  const loras = (spec.loras || []).filter(item => !(variable && variable.lora && variable.lora.file === item.file))
  parts.push(loras.length ? loras.map(item => `${loraShortName(item.file)} @ ${item.strength}`).join(', ') : (variable && variable.lora ? 'no other LoRA' : 'no LoRA'))
  if (spec.profile === 'raw') parts.push(spec.negative ? 'negative set' : 'negative empty')
  // WP5: no word count in the Image tab; the prompt is the field as written.
  parts.push(variable && variable.axis ? `prompt except ${variable.label}` : 'same prompt')
  return parts.join(' · ')
}

const varyElapsed = (cell, now) => {
  if (!cell.startedAt) return ''
  const s = Math.max(0, Math.round(((cell.endedAt || now) - cell.startedAt) / 1000))
  return s >= 60 ? `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s` : `${s}s`
}

function VaryOneSetting({ catalog, selectedLoraOptions, manualEdit, current, buildVariant, ownerScope, fetchPicture, keepJob, onOpen, blocked, onRunningChange, bridgeRef, onBridgeChange, onCellsChange, keptJobs, renderKeep }) {
  // A cell counts as kept when it was kept here OR the project already holds
  // its run (kept from the result view, another mount, or Hermes), so every
  // surface shows the same kept state for the same picture.
  const keptNameOf = cell => (cell && (cell.keptAs || (cell.jobId && keptJobs && keptJobs[cell.jobId]))) || ''
  const variables = useMemo(() => varyVariables({ catalog, selectedLoraOptions, manualEdit }), [catalog, selectedLoraOptions.map(o => o.key).join('|'), manualEdit])
  const [variableId, setVariableId] = useState('cfg')
  const variable = variables.find(item => item.id === variableId) || variables[0]
  const [typed, setTyped] = useState({})
  const [picked, setPicked] = useState({})
  const [cells, setCells] = useState([])
  const [runVariable, setRunVariable] = useState(null)
  const [running, setRunning] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const stopRef = useRef(false)
  const aliveRef = useRef(true)
  const gridRef = useRef(null)
  // Mirror of the cells for the agent bridge, tagged with the run that made
  // them so a new run is never confused with the previous one.
  const cellsRef = useRef([])
  const runIdRef = useRef(0)
  useEffect(() => { cellsRef.current = cells; if (onCellsChange) onCellsChange(cells) }, [cells, onCellsChange])
  const keptKey = keptJobs ? Object.keys(keptJobs).join('|') : ''
  useEffect(() => { if (onBridgeChange) onBridgeChange() }, [keptKey, onBridgeChange])
  useEffect(() => { if (onBridgeChange) onBridgeChange() }, [cells, running, stopping, onBridgeChange])
  useEffect(() => () => { aliveRef.current = false }, [])
  useEffect(() => {
    if (!running) return undefined
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [running])
  useEffect(() => { if (onRunningChange) onRunningChange(running) }, [running, onRunningChange])

  const defaults = useMemo(() => varyDefaultValues(variable, current), [variable && variable.id, current.profile])
  const isChoice = variable && variable.kind === 'choice'
  const typedText = typed[variable.id] ?? defaults.join(', ')
  const pickedValues = picked[variable.id] ?? defaults
  const parsed = isChoice ? { values: pickedValues } : parseVaryValues(variable, typedText)
  const values = parsed.values || []
  const countIssue = parsed.error || (values.length < 2 ? 'At least 2 different values needed' : values.length > VARY_MAX_CELLS ? `At most ${VARY_MAX_CELLS} values.` : '')
  const baseVariant = buildVariant(null, null)

  const patchCell = (index, patch) => { if (aliveRef.current) setCells(list => list.map((cell, i) => (i === index ? { ...cell, ...patch } : cell))) }

  // One cell = one ordinary submit, followed until it settles. The next
  // cell starts only after this returns, so two never run at once.
  const runCell = async (index, cell, bridgeActionId) => {
    const call = (route, body, timeoutMs) => rest('/projects/image-producer/' + route, { method: 'POST', body: { schema: 'studio.image-producer-operation/1', owner_scope: ownerScope, ...body }, timeoutMs })
    patchCell(index, { state: 'running', startedAt: Date.now() })
    try {
      const submitted = await call('submit', { kind: 'image_producer_submit', operation_id: bridgeOperationId(bridgeActionId, newOperationId) /* w47-q4: the cell's id from the tool */, prompt: cell.prompt, seed: cell.sent.seed, width: cell.sent.width, height: cell.sent.height, render_spec: cell.sent, ...(bridgeActionId ? { bridge_action_id: bridgeActionId } : {}) }, 60_000)
      if (!submitted || submitted.error) throw new Error((submitted && submitted.error && submitted.error.message) || 'Generation could not start')
      const jobId = submitted.image_producer_job_id
      patchCell(index, { jobId, spec: submitted.render_spec || cell.sent })
      let payload = submitted
      let pictureMisses = 0
      for (let attempt = 1; !(payload && payload.picture === 'available'); attempt += 1) {
        if (imageRunSettled(payload) && !imageRunDone(payload.state)) throw new Error(payload.failure_reason || payload.quarantine_reason || imageStateLabel(payload.state))
        if (payload && payload.state === 'ready' && payload.picture === 'unavailable' && ++pictureMisses > PICTURE_FETCH_RETRIES) throw new Error('The run finished, but its picture could not be fetched.')
        if (attempt > STATUS_POLL_LIMIT) throw new Error('Stopped following this cell — it is taking longer than expected.')
        await new Promise(resolve => setTimeout(resolve, STATUS_POLL_INTERVAL_MS))
        if (!aliveRef.current) return
        payload = await call('status', { kind: 'image_producer_status', image_producer_job_id: jobId }, 30_000)
        if (payload && payload.error) throw new Error(payload.error.message || 'Status unavailable')
        if (payload && payload.render_spec) patchCell(index, { spec: payload.render_spec })
      }
      const picture = await fetchPicture(jobId)
      patchCell(index, { state: 'done', picture, endedAt: Date.now() })
    } catch (error) {
      patchCell(index, { state: 'failed', message: String((error && error.message) || error), endedAt: Date.now() })
    }
  }

  // The button runs the chosen variable and values; the agent bridge passes
  // its own (already checked) pair through the very same path, plus the id of
  // its action: every cell's submit names it, so the backend can note each
  // cell as Hermes' against the grant it wrote for that action (w45-s7 HER-101).
  const run = async (runVariable = variable, runValues = values, bridgeActionId = null) => {
    if (running || blocked || !ownerScope) return
    if (runVariable === variable && runValues === values && countIssue) return
    const runId = ++runIdRef.current
    const planned = runValues.map(value => {
      const variant = buildVariant(runVariable.id, value)
      return { key: `${runVariable.id}:${value}`, runId, value, label: varyValueLabel(runVariable, value), prompt: variant.prompt, sent: variant.render_spec, spec: null, state: 'queued' }
    })
    setRunVariable(runVariable)
    setCells(planned)
    stopRef.current = false
    setStopping(false)
    setRunning(true)
    for (let index = 0; index < planned.length; index += 1) {
      if (!aliveRef.current) return
      if (stopRef.current) { patchCell(index, { state: 'skipped' }); continue }
      await runCell(index, planned[index], bridgeActionId)
    }
    if (aliveRef.current) { setRunning(false); setStopping(false) }
  }

  const keepCell = async (index, nameOverride) => {
    const cell = cells[index]
    if (!cell || cell.state !== 'done' || cell.keeping || keptNameOf(cell)) return null
    patchCell(index, { keeping: true })
    const name = typeof nameOverride === 'string' && nameOverride.trim() ? nameOverride.trim() : `Vary · ${cell.label}`
    try {
      const kept = await keepJob(cell.jobId, name)
      patchCell(index, { keeping: false, keptAs: kept || name })
      return { name: kept || name }
    } catch (error) {
      const message = String((error && error.message) || error)
      patchCell(index, { keeping: false, message })
      return { error: message }
    }
  }

  // Agent bridge: read the strip and act through the same run/stop/keep
  // paths the buttons use. Reassigned every render so it never goes stale.
  if (bridgeRef) {
    const shownVar = runVariable || variable
    bridgeRef.current = {
      snapshot: () => ({
        running,
        stopping,
        variable: shownVar ? { id: shownVar.id, label: shownVar.label } : null,
        values: cells.length ? cells.map(cell => cell.value) : values,
        cells: cells.map(cell => ({ label: cell.label, value: cell.value, state: cell.state, jobId: cell.jobId || null, keptAs: keptNameOf(cell) || null, message: cell.message || null }))
      }),
      start: (variableId, rawValues, actionId) => {
        const target = variables.find(item => item.id === variableId)
        if (!target) return { reason: 'vary_variable_unavailable', message: `“${variableId}” cannot be varied now${variableId.startsWith('lora:') ? ' — LoRA not selected' : ''}.` }
        if (target.disabled) return { reason: 'vary_variable_unavailable', message: `${target.label} cannot be varied while the prompt is edited manually.` }
        if (running) return { reason: 'vary_running', message: 'A comparison is already running.' }
        if (blocked) return { reason: 'image_busy', message: 'A generation is running' }
        if (!baseVariant.prompt) return { reason: 'image_prompt_empty', message: 'No prompt' }
        let chosen
        if (target.kind === 'choice') {
          const unknown = rawValues.filter(value => !target.choices.includes(value))
          if (unknown.length) return { reason: 'vary_value_invalid', message: `Not a ${target.label} choice: ${unknown.join(', ')}.` }
          chosen = varyUnique(rawValues)
        } else {
          const parsed = parseVaryValues(target, rawValues.join(', '))
          if (parsed.error) return { reason: 'vary_value_invalid', message: parsed.error }
          chosen = parsed.values
        }
        if (chosen.length < 2 || chosen.length > VARY_MAX_CELLS) return { reason: 'vary_value_invalid', message: `2 to ${VARY_MAX_CELLS} different values needed` }
        // Show the choice in the strip exactly as if it had been typed or picked.
        setVariableId(target.id)
        if (target.kind === 'choice') setPicked(currentPicked => ({ ...currentPicked, [target.id]: chosen }))
        else setTyped(currentTyped => ({ ...currentTyped, [target.id]: chosen.join(', ') }))
        const runId = runIdRef.current + 1
        void run(target, chosen, typeof actionId === 'string' ? actionId : null)
        return { runId, variable: target, values: chosen }
      },
      firstSubmit: runId => {
        const first = cellsRef.current[0]
        if (!first || first.runId !== runId) return null
        if (first.jobId) return { jobId: first.jobId }
        if (first.state === 'failed') return { error: first.message || 'The first cell could not start.' }
        return null
      },
      stop: () => {
        if (!running) return false
        stopRef.current = true
        setStopping(true)
        return true
      },
      findCell: jobId => {
        const index = cells.findIndex(cell => cell.jobId === jobId)
        return index < 0 ? null : { index, cell: { ...cells[index], keptAs: keptNameOf(cells[index]) } }
      },
      keep: (index, name) => keepCell(index, name)
    }
  }

  const cols = cells.length === 3 ? 3 : 2
  const diff = varyDiffFields(cells)
  // The value the controls hold right now, so a chip can say CURRENT.
  const currentValue = v => {
    if (!v) return undefined
    if (v.lora) return current.loras ? current.loras[v.lora.file] : undefined
    if (v.axis) return current.selections ? current.selections[v.axis] : undefined
    return current[v.id]
  }
  const nowValue = currentValue(variable)
  const cellFor = value => (runVariable && runVariable.id === variable.id ? cells.find(cell => cell.value === value) : null)
  const chipState = value => { const cell = cellFor(value); return cell ? cell.state : null }
  const chipMark = st => st === 'running' ? jsx(GlyphSpinner, {}, 'spin') : st === 'done' ? '✓' : st === 'failed' ? '!' : st === 'queued' ? '○' : st === 'skipped' ? '–' : null
  const suggested = variable.id === 'cfg' && current.profile !== 'raw' ? [1, 1.3, 1.6] : null
  const shownVariable = runVariable || variable
  const diffLine = () => {
    if (cells.filter(cell => cell.spec).length < 2) return null
    if (diff.length === 0) return jsx('span', { className: 'iwb-diff is-mixed', 'data-testid': 'vary-diff', children: jsx('b', { children: 'Nothing differs between these cells.' }) })
    const expected = diff.length === 1 && (shownVariable.axis ? diff[0] === 'Prompt' : true)
    const name = diff.length === 1 ? (shownVariable.axis ? shownVariable.label : diff[0]) : diff.join(', ')
    return expected
      ? jsxs('span', { className: 'iwb-diff', 'data-testid': 'vary-diff', children: ['One variable differs: ', jsx('b', { children: name }, 'n'), '. Everything else identical.'] })
      : jsxs('span', { className: 'iwb-diff is-mixed', 'data-testid': 'vary-diff', children: [`${diff.length} settings differ: `, jsx('b', { children: name }, 'n'), shownVariable.id === 'profile' ? ' — each profile brings its own sampling.' : '. Not a one-variable comparison.'] })
  }
  // With the shared Keep toggle the toggle itself says kept, so the state
  // keeps its timing instead of saying it twice.
  // Visible words per the UI standard; cell.state itself (and the bridge) keeps its machine values.
  const VARY_STATE_WORD = { queued: 'Waiting', running: 'Running', done: 'Done', failed: 'Failed', skipped: 'Skipped', cancelled: 'Cancelled' }
  const stateWord = st => VARY_STATE_WORD[st] || st
  const stateText = cell => cell.state === 'running' ? `Running ${varyElapsed(cell, now)}` : cell.state === 'done' ? (keptNameOf(cell) && !renderKeep ? 'Kept' : `Done ${varyElapsed(cell, now)}`) : stateWord(cell.state)
  // The value the controls hold for the variable the cells were made with:
  // its cell is marked, not only its chip.
  const runNowValue = currentValue(shownVariable)
  const settled = cells.length > 0 && !running && cells.every(cell => cell.state !== 'queued' && cell.state !== 'running')
  const sameAsLast = settled && runVariable && runVariable.id === variable.id && cells.length === values.length && cells.every((cell, i) => cell.value === values[i])
  const axisBlocked = Boolean(variable.axis && variable.disabled)

  const onCellKey = (event, index) => {
    const move = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols }[event.key]
    if (move !== undefined) {
      event.preventDefault()
      const buttons = gridRef.current ? [...gridRef.current.querySelectorAll('button.iwb-cell-pic')] : []
      const target = buttons[Math.min(buttons.length - 1, Math.max(0, index + move))]
      if (target) target.focus()
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (cells[index] && cells[index].state === 'done') onOpen(cells[index])
    } else if ((event.key === 'k' || event.key === 'K') && !event.ctrlKey && !event.metaKey) {
      event.preventDefault()
      void keepCell(index)
    }
  }

  return jsxs('section', { className: 'iwb-card iwb-vary', 'data-testid': 'vary-strip', children: [
    jsxs('div', { className: 'iwb-row', children: [
      jsx('span', { className: 'iwb-label', children: 'Vary one setting' }, 'label'),
      jsx('span', { className: 'iwb-grow' }, 'grow'),
      jsx('span', { className: 'iwb-hint', children: values.length ? `${values.length} runs · one at a time` : 'one run at a time' }, 'hint')
    ] }, 'head'),
    jsxs('div', { className: 'iwb-vary-row', children: [
      jsx('select', { 'aria-label': 'Setting to vary', value: variable.id, disabled: running, onChange: event => setVariableId(event.target.value), children: variables.map(item => jsx('option', { value: item.id, disabled: item.disabled, children: item.label + (item.axis ? ' (tiles)' : '') }, item.id)) }, 'var'),
      isChoice
        ? null
        : jsx('input', { className: 'iwb-vary-values', 'aria-label': 'Values to try', value: typedText, disabled: running, placeholder: 'e.g. 1, 1.3, 1.6', onChange: event => setTyped(current => ({ ...current, [variable.id]: event.target.value })) }, 'values'),
      suggested && typedText.replace(/\s+/g, '') !== suggested.join(',')
        ? jsx('button', { type: 'button', className: 'iwb-cell-keep', disabled: running, title: IMAGE_PRESENTATION.messages.burn_in, onClick: () => setTyped(currentTyped => ({ ...currentTyped, cfg: suggested.join(', ') })), children: `Use suggested ${suggested.join(' · ')}` }, 'suggest')
        : null
    ] }, 'pick'),
    // Typed values as chips: CURRENT marks the value the controls hold now;
    // during and after a run each chip carries its cell's state.
    !isChoice && values.length
      ? jsx('div', { className: 'iwb-choices', role: 'group', 'aria-label': `${variable.label} values in the next run`, 'data-testid': 'vary-chips', children: values.map(value => {
          const st = chipState(value)
          return jsxs('button', { type: 'button', className: 'iwb-choice is-value', 'aria-pressed': true, 'data-vary-value': String(value), 'data-state': st || undefined, disabled: running,
            title: running ? undefined : 'Remove this value', 'aria-label': `${varyValueLabel(variable, value)}${value === nowValue ? ' (current)' : ''}${st ? ' — ' + stateWord(st) : ''}`,
            onClick: () => setTyped(currentTyped => ({ ...currentTyped, [variable.id]: values.filter(item => item !== value).join(', ') })),
            children: [
              st ? jsx('span', { className: 'iwb-chip-state', children: chipMark(st) }, 'st') : null,
              jsx('span', { children: varyValueLabel(variable, value) }, 'v'),
              value === nowValue ? jsx('span', { className: 'iwb-current', children: 'current' }, 'cur') : null
            ] }, String(value))
        }) }, 'chips')
      : null,
    isChoice
      ? jsx('div', { className: 'iwb-choices', role: 'group', 'aria-label': `${variable.label} values`, children: variable.choices.map(key => {
          const on = pickedValues.includes(key)
          const st = on ? chipState(key) : null
          return jsxs('button', { type: 'button', className: 'iwb-choice', 'aria-pressed': on, disabled: running || (!on && pickedValues.length >= VARY_MAX_CELLS), 'data-vary-choice': key, 'data-state': st || undefined,
            onClick: () => setPicked(current => ({ ...current, [variable.id]: on ? pickedValues.filter(item => item !== key) : [...pickedValues, key] })),
            children: [
              st ? jsx('span', { className: 'iwb-chip-state', children: chipMark(st) }, 'st') : null,
              jsx('span', { children: varyValueLabel(variable, key) }, 'v'),
              key === nowValue ? jsx('span', { className: 'iwb-current', children: 'current' }, 'cur') : null
            ] }, key)
        }) }, 'choices')
      : null,
    axisBlocked && manualEdit ? jsx('span', { className: 'iwb-note is-accent', 'data-testid': 'vary-axis-note', children: `${variable.label} tiles cannot be varied while templates are off` }, 'manual') : null,
    jsxs('div', { className: 'iwb-frozen', 'data-testid': 'vary-frozen', children: [jsx('b', { children: 'Same for all: ' }, 'b'), varyFrozenLine(baseVariant.render_spec, baseVariant.prompt, variable)] }, 'frozen'),
    jsxs('div', { className: 'iwb-vary-row', children: [
      jsx(Button, { type: 'button', size: 'sm', variant: sameAsLast ? 'ghost' : 'secondary', className: cn('iwb-run', sameAsLast && 'is-again'), 'data-testid': 'vary-run', disabled: running || blocked || axisBlocked || Boolean(countIssue) || !baseVariant.prompt, onClick: () => run(), title: blocked ? 'Wait for the current generation to finish' : sameAsLast ? `Run the same ${values.length} × ${variable.label} again (new runs, same settings)` : undefined, children: running ? 'Running…' : sameAsLast ? `Run again · ${values.length} × ${variable.label}` : `Run ${values.length || ''} × ${variable.label}`.replace('  ', ' ') }, 'run'),
      running ? jsx(Button, { type: 'button', size: 'sm', variant: 'ghost', disabled: stopping, onClick: () => { stopRef.current = true; setStopping(true) }, title: 'The running cell cannot be cancelled; no further cells will start.', children: stopping ? 'Stopping after current…' : 'Stop after current' }, 'stop') : null,
      jsx('span', { className: 'iwb-note' + (countIssue ? ' is-accent' : ''), children: countIssue || (blocked && !running ? 'Waiting for the current generation.' : '') }, 'issue')
    ] }, 'actions'),
    cells.length ? diffLine() : null,
    cells.length ? jsx('div', { ref: gridRef, className: 'iwb-grid', style: { '--cols': cols }, 'data-testid': 'vary-grid', role: 'grid', 'aria-label': 'Comparison', children: cells.map((cell, index) => jsxs('div', { className: cn('iwb-cell', cell.value === runNowValue && 'is-current'), 'data-testid': 'vary-cell', 'data-state': cell.state, 'data-current': cell.value === runNowValue ? 'true' : undefined, children: [
      jsx('button', { type: 'button', className: 'iwb-cell-pic', 'data-state': cell.state, disabled: false, tabIndex: index === 0 ? 0 : -1,
        'aria-label': `${cell.label} — ${stateWord(cell.state)}`, title: cell.state === 'done' ? 'Enter: open large · K: keep' : undefined,
        onClick: () => { if (cell.state === 'done') onOpen(cell) }, onKeyDown: event => onCellKey(event, index),
        children: cell.picture ? jsx('img', { src: cell.picture.src, alt: cell.label, draggable: false }) : (cell.state === 'running' ? jsxs('span', { className: 'iwb-cell-wait', children: [jsx(GlyphSpinner, {}, 's'), jsx('span', { children: `Running · ${varyElapsed(cell, now)}` }, 't')] }) : cell.state === 'failed' ? 'Failed' : cell.state === 'skipped' ? 'Not run' : 'Waiting') }, 'pic'),
      jsxs('div', { className: 'iwb-cell-foot', children: [
        jsx('span', { className: 'iwb-cell-label', 'data-testid': 'vary-cell-label', title: cell.label, children: cell.label }, 'label'),
        cell.value === runNowValue ? jsx('span', { className: 'iwb-current', title: 'The value the controls hold now', children: 'current' }, 'cur') : null,
        jsx('span', { className: 'iwb-cell-state', 'data-state': cell.state, 'data-testid': 'vary-cell-state', children: stateText(cell) }, 'state'),
        jsx('span', { className: 'iwb-grow' }, 'grow'),
        renderKeep
          ? renderKeep({ keptAs: keptNameOf(cell), busy: Boolean(cell.keeping), disabled: cell.state !== 'done', onKeep: () => keepCell(index), key: 'keep' })
          : jsx('button', { type: 'button', className: cn('iwb-cell-keep', keptNameOf(cell) && 'is-kept'), disabled: cell.state !== 'done' || cell.keeping || Boolean(keptNameOf(cell)), onClick: () => keepCell(index), title: keptNameOf(cell) ? `Kept as “${keptNameOf(cell)}”` : 'Keep this picture (K)', children: keptNameOf(cell) ? 'Kept' : cell.keeping ? 'Keeping…' : 'Keep' }, 'keep')
      ] }, 'foot'),
      cell.message ? jsx('span', { className: 'iwb-cell-msg', children: cell.message }, 'msg') : null
    ] }, cell.key)) }, 'grid') : null
  ] })
}

export { VARY_AXES, VARY_FIELD_LABEL, VARY_MAX_CELLS, VaryOneSetting, loraShortName, parseVaryValues, varyDefaultValues, varyDiffFields, varyElapsed, varyFrozenLine, varyRandomSeed, varyUnique, varyValueLabel, varyVariables };
