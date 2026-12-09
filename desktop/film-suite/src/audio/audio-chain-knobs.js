// Audio page, Edit, chain builder: one stage's knobs. The engine lists every knob of the stage (a plugin by name, a
// built-in effect, or a kept stage of the chain being edited with its state applied) with the plugin's own label and
// value text (/audio/effects/stage/knobs). A slider moves a knob's position (0..1); its text comes from the plugin's
// own table (per step of a switch, per percent of a knob), so "2.4 kHz" shows while the slider moves without asking
// the engine again. Only moved knobs are saved, on top of the stage's state: everything else stays as it was.
import { Input } from "@hermes/plugin-sdk";
import { rest } from "../shared/api/runtime.js";
import { useEffect, useState } from "../shared/util/react.js";
import { FwButton, FwSlider } from "../shared/ui/primitives/slider.js";
import { jsx, jsxs } from "react/jsx-runtime";

const SHOWN = 160
// Answers by stage, for the session (the engine keeps them too; this saves the round trip).
const knobCache = new Map()

/** One stage's knobs (kept for the session); null with the engine's reason in .error when refused. */
async function readKnobs(spec) {
  const key = JSON.stringify(spec)
  if (knobCache.has(key)) return knobCache.get(key)
  const out = await rest('/audio/effects/stage/knobs', { method: 'POST', body: spec, timeoutMs: 240_000 }).catch(() => null)
  if (out && out.ok) { knobCache.set(key, out); return out }
  return { ok: false, error: (out && out.error && (out.error.message || out.error)) || 'The engine did not answer.' }
}

/** What the engine is asked for this stage: a kept stage by its index in the chain read, else the plugin or built-in. */
function knobSpec(stage, baseName) {
  if (stage.keep != null && baseName) return { chain: baseName, stage: stage.keep }
  return stage.kind === 'builtin' ? { builtin: stage.name } : { plugin: stage.name }
}

/** Drops the kept answers for a chain's stages (after it is saved, its knobs rest elsewhere). */
function forgetKnobs(chain) {
  for (const key of [...knobCache.keys()]) { try { if (JSON.parse(key).chain === chain) knobCache.delete(key) } catch { /* not a chain stage */ } }
}

function trimNumber(value) {
  const abs = Math.abs(value)
  return abs >= 1000 ? value.toFixed(0) : abs >= 100 ? value.toFixed(1) : abs >= 10 ? value.toFixed(2) : value.toFixed(3)
}

/** The text a knob shows at a position: the plugin's own words where it gave them, else the built-in's value. */
function knobText(knob, pos) {
  const p = Math.max(0, Math.min(1, Number(pos) || 0))
  if (knob.table && knob.table.length) {
    const last = knob.table.length - 1
    return knob.table[Math.round(p * last)]
  }
  if (knob.range && knob.scale) {
    const [lo, hi] = knob.range
    if (knob.param === 'stage_mix') return `${Math.round(p * 100)}%`
    const value = knob.scale === 'log' && lo > 0 ? lo * Math.pow(hi / lo, p) : lo + (hi - lo) * p
    return knob.scale === 'int' ? String(Math.round(value)) : trimNumber(value)
  }
  return `${Math.round(p * 100)}%`
}

function matchKnobs(knobs, query) {
  const q = String(query || '').trim().toLowerCase()
  return q ? knobs.filter(k => k.label.toLowerCase().includes(q) || k.param.toLowerCase().includes(q)) : knobs
}

/** One stage's knobs. edits: {param: position} moved here; onEdit(param, position | null) (null = back to the stage's own). */
function StageKnobs({ stage, baseName, edits, onEdit }) {
  const spec = knobSpec(stage, baseName)
  const key = JSON.stringify(spec)
  const [answer, setAnswer] = useState(knobCache.get(key) || null)
  const [note, setNote] = useState('')
  const [query, setQuery] = useState('')
  useEffect(() => {
    let live = true
    setQuery(''); setNote('')
    const kept = knobCache.get(key)
    setAnswer(kept || null)
    if (!kept) {
      void rest('/audio/effects/stage/knobs', { method: 'POST', body: spec, timeoutMs: 240_000 }).catch(() => null).then(out => {
        if (!live) return
        if (out && out.ok) { knobCache.set(key, out); setAnswer(out) } else setNote((out && out.error && (out.error.message || out.error)) || 'The engine did not answer.')
      })
    }
    return () => { live = false }
  }, [key])

  const knobs = answer ? matchKnobs(answer.knobs, query) : []
  const moved = Object.keys(edits || {}).length
  return jsxs('div', { className: 'aei-cb-col aei-cb-knobs', 'data-testid': 'aud-cb-knobs', 'data-stage': stage.name, children: [
    jsxs('div', { className: 'aei-cb-khead', children: [
      jsx('span', { className: 'aei-cb-pname', children: stage.name }, 'n'),
      jsx('span', { className: 'aei-cb-meta', 'data-testid': 'aud-cb-kcount', children: answer ? [`${answer.knobs.length} knobs`, moved ? `${moved} moved` : null].filter(Boolean).join(' · ') : 'Reading the plugin' }, 'c')
    ] }, 'h'),
    jsx(Input, { 'data-testid': 'aud-cb-ksearch', 'aria-label': 'Search knobs', placeholder: 'Search knobs', value: query, spellCheck: false, onChange: event => setQuery(event.target.value) }, 'q'),
    note ? jsx('p', { className: 'aei-note', role: 'status', 'data-testid': 'aud-cb-knote', children: note }, 'note') : null,
    jsx('ul', { className: 'aei-cb-klist', 'data-testid': 'aud-cb-klist', children: knobs.slice(0, SHOWN).map(knob => {
      const edited = edits && Object.prototype.hasOwnProperty.call(edits, knob.param)
      const pos = edited ? edits[knob.param] : knob.position
      const step = knob.steps ? 1 / (knob.steps - 1) : 0.001
      return jsxs('li', { className: 'aei-cb-knob', 'data-testid': 'aud-cb-knob', 'data-param': knob.param, 'data-edited': edited ? 'true' : 'false', children: [
        jsx('span', { className: 'aei-cb-klabel', title: knob.label, children: knob.label }, 'l'),
        knob.locked
          ? jsx('span', { className: 'aei-cb-meta', children: knob.locked }, 's')
          : jsx(FwSlider, { label: knob.label, value: pos, min: 0, max: 1, step, onChange: v => onEdit(knob.param, v) }, 's'),
        jsx('span', { className: 'aei-cb-ktext', 'data-testid': 'aud-cb-ktext', children: knobText(knob, pos) }, 't'),
        jsx(FwButton, { icon: 'restore', 'aria-label': `Reset ${knob.label}`, title: 'Back to the stage\'s own', disabled: !edited, disabledReason: edited ? '' : 'Reset · not moved',
          onClick: () => onEdit(knob.param, null), 'data-testid': 'aud-cb-kreset' }, 'r')
      ] }, knob.param)
    }) }, 'l'),
    answer && knobs.length > SHOWN ? jsx('div', { className: 'aei-cb-meta', children: `${SHOWN} of ${knobs.length} · search to narrow` }, 'more') : null
  ] })
}

const CHAIN_KNOBS_CSS = `
.aei-cb-khead{display:flex;align-items:baseline;gap:8px;min-width:0}
.aei-cb-klist{list-style:none;margin:0;padding:0;overflow:auto;max-height:min(420px,52vh);display:flex;flex-direction:column;gap:2px}
.aei-cb-knob{display:grid;grid-template-columns:minmax(0,9em) minmax(60px,1fr) 6.5em auto;align-items:center;gap:6px;min-height:var(--fw-ctl-h);padding:0 4px;border-radius:var(--fw-r1,4px)}
.aei-cb-knob[data-edited=true]{background:var(--fw-s2,transparent)}
.aei-cb-knob[data-edited=true] .aei-cb-klabel{font-weight:600}
.aei-cb-klabel{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.aei-cb-ktext{font-variant-numeric:tabular-nums;text-align:right;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--fw-t2,inherit)}
`

export { CHAIN_KNOBS_CSS, StageKnobs, forgetKnobs, knobSpec, knobText, matchKnobs, readKnobs }
