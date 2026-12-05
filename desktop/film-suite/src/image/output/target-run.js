// Create on a catalog target (w3-image item 2): Generate × N (the target's `run.batch` bounds, 1-8)
// and the LoRAs section showing only what the catalog `run.loras` block allows: rendered -> rows from the
// engine's LoRA list (filtered by the family label in the name or base model), wired (w39-face 6) -> the same rows, its evidence as the tooltip
// unsupported -> "Not available" with the reason. Nothing that the block refuses is ever sent.
import { FwButton, FwNumber, FwSection, FwSelect } from "../../shared/ui/primitives/slider.js";
import { cn } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";

export const RUN_STATE_LABEL = { rendered: '', wired: '', unsupported: 'Not available' }

/** The Generate × N picker for the footer (null when the target has no batch block). */
export function TargetBatchPicker({ target }) {
  if (!target || !target.run || !(target.batchMax > 1)) return null
  const opts = Array.from({ length: target.batchMax - target.batchMin + 1 }, (_, i) => String(target.batchMin + i))
  return jsx('div', { className: 'fw-box-n-sel fim-batch-n', 'data-testid': 'fim-batch-n', title: `Pictures per Generate (${target.batchMin}–${target.batchMax}, seed + index)`, children: jsx(FwSelect, { label: 'Pictures', value: String(target.batch), options: opts, labels: Object.fromEntries(opts.map(n => [n, `× ${n}`])), onChange: v => target.setBatch(Number(v)) }) })
}

/** The LoRAs section of a catalog target (E19 Create: Generation · Style · LoRAs · Sampling). */
export function TargetLoraSection({ target, lib, open, onToggle, onBrowse }) {
  const sup = target && target.loraSupport
  if (!sup) return null
  const rows = target.loras || []
  const state = sup.state || (sup.available ? 'rendered' : 'unsupported')
  // w39-face 6 (maintainer review): every target the backend offers (rendered or
  // wired) has the full section; its evidence line (render record or none) is only the section's tooltip.
  const on = Boolean(sup.available)
  const summary = on ? (rows.length ? rows.map(r => r.label || r.file).join(', ') : 'None') : RUN_STATE_LABEL[state] || 'Not available'
  const remove = file => target.setLoras(rows.filter(r => r.file !== file))
  const setStrength = (file, n) => target.setLoras(rows.map(r => (r.file === file ? { ...r, strength: n } : r)))
  const max = sup.max || 32
  const section = jsxs(FwSection, { id: 'target-lora', testid: 'fim-target-lora', className: cn('fim-target-lora', `is-${state}`), title: 'LoRAs', icon: 'lora', summary, open, onToggle,
    action: on ? jsx(FwButton, { variant: 'ghost', icon: 'plus', 'data-testid': 'fim-target-lora-add', 'aria-label': 'Add LoRA', disabled: rows.length >= max, title: rows.length >= max ? `Up to ${max} LoRAs` : 'Add LoRA', onClick: onBrowse }) : null,
    children: !on
      ? [jsxs('p', { className: 'fw-faint', 'data-testid': 'fim-target-lora-why', 'data-state': state, title: sup.reason || undefined, children: [jsx('b', { children: RUN_STATE_LABEL[state] || 'Not available' }, 'b'), sup.reason ? ` · ${sup.reason}` : ''] }, 'why')]
      : rows.length ? rows.map(r => jsxs('div', { className: 'fw-prow fim-target-lora-row', 'data-testid': 'fim-target-lora-row', 'data-file': r.file, children: [
          jsx('span', { className: 'fw-lbl', title: r.file, children: r.label || r.file }, 'l'),
          jsxs('div', { className: 'fw-pctl', children: [
            jsx(FwNumber, { label: `${r.label || r.file} strength`, testid: 'fim-target-lora-strength', value: r.strength, min: (sup.strength && sup.strength.min) || 0, max: (sup.strength && sup.strength.max) || 2, step: 0.05, onCommit: n => setStrength(r.file, Math.round(n * 100) / 100) }, 'n'),
            jsx(FwButton, { variant: 'ghost', icon: 'x', 'data-testid': 'fim-target-lora-remove', 'aria-label': `Remove ${r.label || r.file}`, title: 'Remove', onClick: () => remove(r.file) }, 'x')
          ] }, 'c')
        ] }, r.file)) : [jsx('p', { className: 'fw-faint', 'data-testid': 'fim-target-lora-none', children: lib && lib.state === 'loading' ? 'Reading the LoRAs…' : 'None' }, 'none')]
  }, 'target-lora')
  return on && sup.reason ? jsx('div', { className: 'fim-target-lora-wrap', 'data-testid': 'fim-target-lora-evidence', 'data-state': state, title: sup.reason, children: section }, 'target-lora') : section
}

/** Add one LoRA (from the browser row) to the target's list; strength 1. */
export const targetLoraAdd = (target, row) => {
  if (!target || !target.loraSupport || !target.loraSupport.available) return false
  const rows = target.loras || []
  if (rows.some(r => r.file === row.name) || rows.length >= (target.loraSupport.max || 32)) return false
  target.setLoras([...rows, { file: row.name, label: String(row.label || row.name).replace(/\.safetensors$/i, '').split('/').pop(), strength: 1 }])
  return true
}
