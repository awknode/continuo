// Video page, Sampling > Passes > Custom (lane w46-b, VID-182): the run's steps split into passes, each with its own
// sampler and noise (POST /generation/h3/controls row "passes", kind pass_list). The backend's rules, shown here and
// refused there alike: at most `max` passes, their steps add up to Steps, the first pass adds the noise. A pass's noise
// value (s_noise; s_noise_end for samplers that ramp it) is offered only for the samplers the descriptor names.
import { FwButton } from "../../shared/ui/primitives/slider.js";
import { FshSwitch } from "../composer/fsh-prompt-max.js";
import { jsx, jsxs } from "react/jsx-runtime";

const num = value => (value === '' || value === null || value === undefined ? undefined : Number(value))

/** The pass rows as /submit sends them (only set noise values; key order steps, sampler, noise, s_noise, s_noise_end). */
function passArgs(rows) {
  return (Array.isArray(rows) ? rows : []).filter(row => row && typeof row === 'object').map(row => {
    const out = { steps: Number(row.steps), sampler: String(row.sampler || ''), noise: row.noise === true }
    if (num(row.s_noise) !== undefined) out.s_noise = num(row.s_noise)
    if (num(row.s_noise_end) !== undefined) out.s_noise_end = num(row.s_noise_end)
    return out
  })
}

/** Why Generate cannot send these args (the backend's own refusal, in the artist's words), or ''. */
function passesBlocker(args) {
  if (!args || args.recipe !== 'custom') return ''
  const rows = Array.isArray(args.passes) ? args.passes : []
  if (!rows.length) return 'Custom needs at least one pass'
  if (rows.some(row => !Number.isInteger(row.steps) || row.steps < 1)) return 'Each pass needs at least one step'
  if (rows[0].noise !== true) return 'The first pass adds the noise'
  const sum = rows.reduce((total, row) => total + row.steps, 0)
  const steps = Number(args.steps)
  // w47-r2 item 4 (cold review M2): the same words as the refusal after a submit and Hermes' answer.
  return Number.isInteger(steps) && sum !== steps ? `The passes add up to ${sum} steps; the shot has ${steps}` : ''
}

/** The first pass of a new Custom run: every step, the Generation sampler (when the engine lists it), noise on. */
function firstPasses(control, steps, sampler) {
  const list = samplersOf(control, sampler)
  return [{ steps: Number.isInteger(steps) && steps > 0 ? steps : 1, sampler: list.includes(sampler) ? sampler : list[0] || 'euler', noise: true }]
}

function samplersOf(control, current) {
  const live = Array.isArray(control.samplers) && control.samplers.length ? control.samplers : Array.isArray(control.noise_samplers) ? control.noise_samplers : []
  return current && !live.includes(current) ? [...live, current] : live
}

function FshPasses({ control, value, steps, setValue }) {
  const rows = Array.isArray(value) ? value : []
  const max = Number(control.max) || 4
  const noise = control.noise || { min: 0, max: 64, default: 1 }
  const noiseSamplers = Array.isArray(control.noise_samplers) ? control.noise_samplers : []
  const endSamplers = Array.isArray(control.noise_end_samplers) ? control.noise_end_samplers : []
  const put = next => setValue('passes', next)
  const patch = (index, change) => put(rows.map((row, i) => {
    if (i !== index) return row
    const next = { ...row, ...change }
    if (!noiseSamplers.includes(next.sampler)) { delete next.s_noise; delete next.s_noise_end }
    if (!endSamplers.includes(next.sampler)) delete next.s_noise_end
    return next
  }))
  const sum = rows.reduce((total, row) => total + (Number(row.steps) || 0), 0)
  const noiseInput = (row, index, key, word) => jsx('input', { type: 'number', className: 'fw-input fsh-pass-n', 'data-testid': key === 's_noise' ? 'fsh-pass-s-noise' : 'fsh-pass-s-noise-end',
    'aria-label': `Pass ${index + 1} ${word}`, title: `${word}: ${noise.min} to ${noise.max}; empty runs the sampler's own (${noise.default})`, min: noise.min, max: noise.max, step: 0.01,
    placeholder: key === 's_noise_end' && num(row.s_noise) !== undefined ? String(row.s_noise) : String(noise.default), value: row[key] === undefined || row[key] === null ? '' : String(row[key]),
    onChange: event => patch(index, { [key]: event.target.value === '' ? undefined : Number(event.target.value) }) }, key)
  return jsxs('div', { className: 'fsh-passes', 'data-testid': 'fsh-passes', children: [
    jsx('div', { className: 'fsh-passes-rows', children: rows.map((row, index) => jsxs('div', { className: 'fsh-pass', 'data-testid': 'fsh-pass', children: [
      jsx('input', { type: 'number', className: 'fw-input fsh-pass-steps', 'data-testid': 'fsh-pass-steps', 'aria-label': `Pass ${index + 1} steps`, title: `Pass ${index + 1}: steps`, min: 1, max: 100, step: 1,
        value: String(row.steps ?? ''), onChange: event => patch(index, { steps: event.target.value === '' ? '' : Math.round(Number(event.target.value)) }) }, 'n'),
      jsx('select', { className: 'fw-select', 'data-testid': 'fsh-pass-sampler', 'aria-label': `Pass ${index + 1} sampler`, title: `Pass ${index + 1}: sampler`, value: row.sampler || '',
        onChange: event => patch(index, { sampler: event.target.value }), children: samplersOf(control, row.sampler).map(name => jsx('option', { value: name, children: name }, name)) }, 's'),
      jsx(FwButton, { icon: 'x', 'aria-label': `Remove pass ${index + 1}`, title: `Remove pass ${index + 1}`, disabled: rows.length <= 1, disabledReason: rows.length <= 1 ? 'Remove · Custom keeps at least one pass' : undefined, onClick: () => put(rows.filter((_, i) => i !== index)) }, 'x'),
      jsxs('div', { className: 'fsh-pass-noise', children: [
        jsx(FshSwitch, { label: 'Noise', testid: 'fsh-pass-noise', checked: row.noise === true, onChange: next => patch(index, { noise: next }) }, 'w'),
        noiseSamplers.includes(row.sampler) ? jsx('span', { className: 'fsh-pass-nl', title: 'The sampler\u2019s noise per step (s_noise)', children: 'Amount' }, 'l') : null,
        noiseSamplers.includes(row.sampler) ? noiseInput(row, index, 's_noise', 'Noise amount') : null,
        endSamplers.includes(row.sampler) ? jsx('span', { className: 'fsh-pass-to', 'aria-hidden': 'true', children: '\u2192' }, 'a') : null,
        endSamplers.includes(row.sampler) ? noiseInput(row, index, 's_noise_end', 'Noise amount at the end') : null
      ] }, 'z')
    ] }, index)) }, 'r'),
    jsxs('div', { className: 'fsh-passes-foot', children: [
      jsx('span', { className: 'fsh-pass-sum', 'data-testid': 'fsh-pass-sum', title: 'The steps of the passes against Steps', children: `${sum} of ${steps} steps` }, 'sum'),
      jsx(FwButton, { icon: 'plus', 'data-testid': 'fsh-pass-add', disabled: rows.length >= max, disabledReason: rows.length >= max ? `Pass · At most ${max} passes` : undefined, title: `Add a pass (at most ${max})`,
        onClick: () => put([...rows, { steps: 1, sampler: (rows[rows.length - 1] || {}).sampler || samplersOf(control)[0] || 'euler', noise: false }]), children: 'Pass' }, 'add')
    ] }, 'f')
  ] })
}

const PASSES_CSS = `
.fsh-passes{display:grid;gap:6px;min-width:0;margin-top:4px}
.fsh-passes-rows{display:grid;gap:6px;min-width:0}
.fsh-pass{display:grid;grid-template-columns:52px minmax(0,1fr) 28px;gap:4px;align-items:center;padding:4px 0;border-top:1px solid var(--fw-line)}
.fsh-pass-noise{grid-column:1 / -1;display:grid;grid-template-columns:minmax(0,1fr) auto 56px 12px 56px;gap:4px;align-items:center;min-width:0}
.fsh-pass-noise .fsh-switch{grid-column:1;min-width:0;white-space:nowrap}
.fsh-pass-nl{grid-column:2;color:var(--fw-t2);white-space:nowrap}
.fsh-pass-noise [data-testid=fsh-pass-s-noise]{grid-column:3}
.fsh-pass-to{grid-column:4;color:var(--fw-t2);text-align:center}
.fsh-pass-noise [data-testid=fsh-pass-s-noise-end]{grid-column:5}
.fsh .fsh-pass input[type=number]{text-align:right;font-variant-numeric:tabular-nums}
.fsh .fsh-pass-n{width:56px;min-width:0}
.fsh-passes-foot{display:flex;gap:6px;align-items:center;justify-content:space-between}
.fsh-pass-sum{color:var(--fw-t2);font-variant-numeric:tabular-nums}
`

export { FshPasses, PASSES_CSS, firstPasses, passArgs, passesBlocker };
