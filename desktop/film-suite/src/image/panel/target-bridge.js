// Lane w26-player (HER-089, accept128/56 + maintainer review): Hermes sets what the artist sees. With a catalog model picked by
// hand in Create (Qwen-Image 2.1, P-H3-Image, FLUX.2 Klein, Anima, Ideogram 4, ...) the visible fields are that model's
// own controls (use-image-target.js), not the built-in model's panel. The agent's set_* verbs write those fields (the same
// target.setControl the field calls), and a verb the model has no field for is refused naming the model. The state
// names the active model and reports its visible fields (state.model). Reference: Lightroom / Photoshop scripting set
// the control the panel shows; a value the tool does not offer is an error naming the tool.

/** The active model as Hermes reads it: who it is and every field the artist sees with its value. */
function targetModelSnapshot(target, base) {
  if (target && target.descriptor) {
    const variant = target.variant || {}
    return {
      family: String(target.familyId || '').slice(0, 64), label: modelLabel(target), variant: String(variant.id || '').slice(0, 64), target_id: String(target.targetId || '').slice(0, 120),
      uses_render_spec: false,
      fields: target.descriptor.controls.slice(0, 32).map(c => fieldOf(c, target.values[c.id]))
    }
  }
  // The built-in model (its fields are the render_spec the state already carries).
  if (!base) return null
  return { family: String(base.family || '').slice(0, 64), label: String(base.label || '').slice(0, 120), variant: String(base.variant || '').slice(0, 64), target_id: String(base.targetId || '').slice(0, 120), uses_render_spec: true, fields: [] }
}

function modelLabel(target) {
  const v = target.variant || {}
  const fam = target.familyLabel || target.familyId || ''
  return String([fam, v.label].filter(Boolean).join(' ') || target.targetId || '').slice(0, 120)
}

function fieldOf(c, value) {
  const out = { id: String(c.id).slice(0, 64), label: String(c.label || c.id).slice(0, 120), kind: String(c.kind || 'number').slice(0, 16) }
  if (typeof value === 'number' || typeof value === 'boolean') out.value = value
  else out.value = String(value ?? '').slice(0, 400)
  if (Number.isFinite(c.min)) out.min = c.min
  if (Number.isFinite(c.max)) out.max = Math.min(c.max, Number.MAX_SAFE_INTEGER)
  if (Array.isArray(c.options)) out.options = c.options.slice(0, 64).map(o => String(o).slice(0, 120))
  return out
}

const controlOf = (target, id) => target.descriptor.controls.find(c => c.id === id) || null
// set_sampling's words -> the catalog control ids that carry them (CFG is cfg, Schedule is scheduler).
const SAMPLING_FIELDS = { steps: 'steps', cfg: 'cfg', sampler: 'sampler', scheduler: 'scheduler', negative: 'negative' }

function inBounds(c, value) {
  if (c.kind === 'select') return Array.isArray(c.options) && c.options.includes(value)
  if (c.kind === 'integer' && !Number.isInteger(value)) return false
  if (c.kind === 'integer' || c.kind === 'number') return typeof value === 'number' && (!Number.isFinite(c.min) || value >= c.min) && (!Number.isFinite(c.max) || value <= c.max)
  return true
}

/** One set_* verb on a catalog model's visible fields; null when no catalog model is active (the built-in panel handles it). */
function targetBridgeAction(name, p, target, refuse) {
  if (!target || !target.descriptor) return null
  const label = modelLabel(target)
  const none = what => refuse('image_control_not_offered', `${label} has no ${what} field.`)
  const writes = []
  const put = (id, value, what) => {
    const c = controlOf(target, id)
    if (!c) return none(what)
    if (!inBounds(c, value)) return refuse('image_control_invalid', c.kind === 'select' ? `${label} ${c.label}: ${value} is not offered.` : `${label} ${c.label} is ${c.min}–${c.max}.`)
    writes.push([id, value]); return null
  }
  let bad = null
  if (name === 'set_seed') bad = put('seed', p.seed, 'Seed')
  else if (name === 'set_sampling') {
    if (p.profile) return refuse('image_control_not_offered', `${label} has no Turbo / Raw preset.`)
    for (const [key, id] of Object.entries(SAMPLING_FIELDS)) if (p[key] !== undefined && !bad) bad = put(id, p[key], key === 'cfg' ? 'CFG' : key === 'negative' ? 'Negative prompt' : key[0].toUpperCase() + key.slice(1))
  } else if (name === 'set_lora_strength') bad = put('lora_strength', p.strength, 'LoRA strength') // one visible field: the model's own LoRA
  else if (name === 'set_size') {
    for (const key of ['width', 'height', 'swap', 'aspect_lock']) if (p[key] !== undefined) return refuse('image_control_not_offered', `${label} sets its size by Format and Megapixels.`)
    if (p.format !== undefined) {
      const c = controlOf(target, 'aspect_ratio')
      if (!c) bad = none('Format')
      else {
        const option = (c.options || []).find(o => String(o).split(' ')[0] === p.format)
        if (!option) return refuse('image_size_invalid', `${label} Format ${p.format} is not offered (${(c.options || []).map(o => String(o).split(' ')[0]).join(', ')}).`)
        writes.push(['aspect_ratio', option])
      }
    }
    if (p.mp !== undefined && !bad) bad = put('megapixels', Math.round(p.mp * 100) / 100, 'Megapixels')
    if (p.batch !== undefined && !bad) {
      if (!(p.batch >= target.batchMin && p.batch <= target.batchMax)) return refuse('image_size_invalid', `${label} batch is ${target.batchMin}–${target.batchMax}.`)
      target.setBatch(p.batch)
    }
  } else if (name === 'set_seed_mode') return refuse('image_control_not_offered', `${label} has no seed mode field.`)
  else return null
  if (bad) return bad
  if (writes.length) target.setControls(Object.fromEntries(writes))
  const applied = Object.fromEntries(writes)
  if (name === 'set_size' && p.batch !== undefined) applied.batch = p.batch
  return { ok: true, applied: { model: label, ...applied }, note: `${label} · ${Object.keys(applied).join(', ')}` }
}

export { targetBridgeAction, targetModelSnapshot }
