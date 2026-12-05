import { FieldRow } from "../../shared/ui/components/workstation.js";
import { FwIcon } from "../../shared/ui/icons.js";
import { FwButton, FwNumber, FwSelect, FwSlider } from "../../shared/ui/primitives/slider.js";
import { useState } from "../../shared/util/react.js";
import { cn } from "@hermes/plugin-sdk";
import { addReference, defaultRole, removeReference } from "./reference-strip.js";
import { jsx, jsxs } from "react/jsx-runtime";

// WP6 M4: catalog workflow controls on the inspector's own widgets.
// integer / number with bounds -> slider + number field; select -> FwSelect;
// boolean -> the shared check; textarea -> the shared input look.
// IMG-073: the enhancer/upsampler switch of any target is the one manual 'Enhance prompt' checkbox (off unless ticked).
const ENHANCE_IDS = new Set(['prompt_enhancer', 'prompt_upsampler'])
const ENHANCE_TIP = 'Enhance prompt: a local model rewrites your prompt before the run (slower)'
// w35-ui GEM-219 (maintainer review): the page's word for a catalog label. Guidance is CFG (the pros' word); a label too long
// for the 68 px label column gets a short word and keeps its full meaning in the tooltip, so every number row stays one
// line beside its control. The catalog label and the control id (what Hermes reads and sets) stay as they are.
const CONTROL_WORDS = {
  'Guidance': ['CFG', 'CFG (classifier-free guidance): how closely the picture follows the prompt'],
  'Schedule mu': ['Mu', 'Schedule mu: where the noise schedule centres its steps'],
  'Schedule std': ['Std', 'Schedule std: how widely the noise schedule spreads its steps'],
  'Reference size': ['Ref size', 'Reference size: the reference pictures are scaled to this many pixels'],
  'Turbo LoRA strength': ['Turbo', 'Turbo LoRA strength'],
  'LoRA strength': ['LoRA', 'LoRA strength'],
  'Grounding size': ['Grounding', 'Grounding size'],
  'Reference boost (last image)': ['Ref boost', 'Reference boost (last image)'],
  'Scene boost (image 1, two images)': ['Scene boost', 'Scene boost (image 1, two images)']
}
// text = the visible label; name = the field's accessible name (the full label; Guidance is CFG everywhere).
export function imageControlWord(label) {
  const w = CONTROL_WORDS[String(label)]
  const name = String(label) === 'Guidance' ? 'CFG' : String(label)
  return w ? { text: w[0], title: w[1], name } : { text: String(label), title: String(label), name }
}
export function ImageTargetControls({ target }) {
  // w41 img-b F12: a model with a side limit (run.size.max_side_px) says so on its Megapixels label, as a fact.
  const sideMax = target.run && target.run.size && target.run.size.max_side_px
  // w46-c (IMG-228): with a reference above the model's soft size (run.size.soft_above_mp_with_references), one quiet line
  // under Megapixels says so; nothing is disabled or lowered.
  const soft = target.run && target.run.size && target.run.size.soft_above_mp_with_references
  const hasRefs = Object.values(target.media || {}).some(rows => Array.isArray(rows) && rows.length > 0)
  return target.descriptor.controls.map(c0 => {
    const word = imageControlWord(c0.label)
    if (c0.id === 'megapixels' && sideMax) word.title = `${word.title} · this model makes at most ${sideMax} px per side; a larger value is lowered to fit the format`
    const c = { ...c0, label: word.name };
    const value = target.values[c.id];
    const set = next => target.setControl(c.id, next);
    const bounded = Number.isFinite(c.min) && Number.isFinite(c.max);
    let control;
    if (c.kind === 'select') control = jsx(FwSelect, { label: c.label, value, options: c.options, labels: c.option_labels || null, onChange: set });
    else if (c.kind === 'boolean') control = jsx('label', { className: 'fw-check fim-target-check', ...(ENHANCE_IDS.has(c.id) ? { title: ENHANCE_TIP } : {}), children: jsx('input', { type: 'checkbox', 'aria-label': c.label, checked: Boolean(value), onChange: e => set(e.target.checked) }, 'i') });
    else if (c.kind === 'textarea') control = jsx('textarea', { className: 'fw-input fim-target-text', 'aria-label': c.label, rows: 2, value, onChange: e => set(e.target.value) });
    else {
      const step = c.step || (c.kind === 'integer' ? 1 : 0.01);
      control = [
        bounded ? jsx(FwSlider, { label: `${c.label} slider`, min: c.min, max: c.max, step, value, onChange: set }, 's') : null,
        jsx(FwNumber, { label: c.label, value, min: bounded ? c.min : -1e9, max: bounded ? c.max : 1e9, step, integer: c.kind === 'integer', spin: true, onCommit: set }, 'n')
      ];
    }
    // A label longer than the 68 px column ("Negative prompt") stacks above its control; checks keep one row.
    const wide = c.kind !== 'boolean' && String(word.text).length > 11;
    const softLine = c.id === 'megapixels' && soft && hasRefs && Number(value) > soft
      ? jsx('div', { className: 'fw-faint fim-target-fact', 'data-testid': 'fim-mp-soft', children: `With a reference picture, results turn soft above ${soft}\u00a0MP` }, c.id + ':fact') : null;
    const row = jsxs(FieldRow, { className: cn('fw-prow', wide && 'fim-target-wide', c.kind === 'boolean' && 'fim-target-bool'), children: [
      jsx('span', { className: 'fw-lbl', title: word.title, children: word.text }, 'label'),
      jsx('div', { className: 'fw-pctl', children: control }, 'control')
    ] }, c.id);
    return softLine ? [row, softLine] : row;
  });
}

const REF_DRAG = 'application/x-film-suite-ref-slot';

// Only owned ledger identities are submitted; there is no path/URL input.
// References are thumbnail slots: drag to reorder, × removes, the role is a
// boxed select under the picture, an empty slot adds a kept picture.
// Lane import: a file dropped from the OS imports it (fileDrop, src/image/import) and
// fills the slot it lands on (a filled slot takes the new picture, the add slot appends).
export function ImageTargetMedia({ target, keptRows, thumbs = {}, fileDrop = null }) {
  const [over, setOver] = useState('');
  const fileProps = (key, fill) => fileDrop ? {
    onDragOverCapture: e => { if (!fileDrop(fill).accepts(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setOver('file:' + key) },
    onDragLeaveCapture: e => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(current => (current === 'file:' + key ? '' : current)) },
    onDropCapture: e => { const drop = fileDrop(fill); if (!drop.accepts(e)) return; e.preventDefault(); e.stopPropagation(); setOver(''); drop.drop(e) }
  } : {};
  return target.descriptor.media_roles.map(slot => {
    const rows = target.media[slot.id] || [];
    const set = next => target.setMedia(slot.id, next);
    const move = (from, to) => { if (from === to || from < 0 || to < 0 || from >= rows.length || to >= rows.length) return; const next = [...rows]; const [item] = next.splice(from, 1); next.splice(to, 0, item); set(next) };
    const free = keptRows.filter(r => !rows.some(row => row.image_producer_job_id === r.jobId));
    return jsxs('div', { className: 'fim-refs', 'data-media-role': slot.id, children: [
      // The section already says References; a second role list names itself.
      jsxs('div', { className: 'fim-refs-h', children: [target.descriptor.media_roles.length > 1 || slot.label !== 'References' ? jsx('span', { className: 'fw-lbl', children: slot.label }, 'l') : jsx('span', { key: 'l' }), jsx('span', { className: 'fw-faint', 'data-testid': 'fim-refs-count', children: `${rows.length}/${slot.max}` }, 'n')] }, 'h'),
      jsxs('div', { className: 'fim-refs-grid', children: [
        ...rows.map((row, index) => {
          const kept = keptRows.find(r => r.jobId === row.image_producer_job_id);
          const name = kept?.label || 'Owned picture';
          const src = thumbs[row.image_producer_job_id];
          const key = `${slot.id}:${index}`;
          return jsxs('div', {
            className: cn('fim-ref', over === key && 'is-over', over === 'file:' + key && 'is-file-over'), 'data-testid': 'fim-ref', 'data-index': index, title: name, draggable: true,
            ...fileProps(key, jobId => set(rows.map((r, i) => i === index ? { ...r, image_producer_job_id: jobId } : r))),
            onDragStart: e => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData(REF_DRAG, String(index)) },
            onDragOver: e => { if ([...e.dataTransfer.types].includes(REF_DRAG)) { e.preventDefault(); setOver(key) } },
            onDragLeave: () => setOver(''),
            onDrop: e => { e.preventDefault(); setOver(''); move(Number(e.dataTransfer.getData(REF_DRAG)), index) },
            children: [
              jsxs('div', { className: 'fim-ref-pic', children: [
                src && src !== 'missing' ? jsx('img', { src, alt: name, draggable: false }, 'i') : jsx(FwIcon, { name: 'image' }, 'i'),
                jsx('span', { className: 'fim-ref-n', 'aria-hidden': 'true', children: index + 1 }, 'n'),
                jsx(FwButton, { icon: 'x', className: 'fim-ref-x', 'aria-label': `Remove ${slot.label} ${index + 1}`, title: 'Remove', onClick: () => { const done = removeReference(rows, index); if (done.ok) set(done.rows) } }, 'x'),
                index > 0 ? jsx(FwButton, { icon: 'chev-l', className: 'fim-ref-up', 'aria-label': `Move ${slot.label} ${index + 1} earlier`, title: 'Move earlier', onClick: () => move(index, index - 1) }, 'u') : null
              ] }, 'p'),
              jsx(FwSelect, { label: `${slot.label} ${index + 1} role`, value: row.role, options: slot.roles, onChange: role => set(rows.map((r, i) => i === index ? { ...r, role } : r)) }, 'r')
            ]
          }, key);
        }),
        rows.length < slot.max ? jsxs('label', { className: cn('fim-ref is-add', over === `file:${slot.id}:add` && 'is-file-over'), 'data-testid': 'fim-ref-add', title: free.length ? `Add ${slot.label}` : 'No kept pictures',
          ...fileProps(`${slot.id}:add`, jobId => set([...rows, { image_producer_job_id: jobId, role: defaultRole(slot) }])), children: [
          jsx('div', { className: 'fim-ref-pic', children: jsx(FwIcon, { name: 'plus' }) }, 'p'),
          jsx('select', { className: 'fw-select', 'aria-label': `Add ${slot.label}`, value: '', disabled: !free.length, onChange: e => { const done = e.target.value ? addReference(rows, slot, e.target.value, null, keptRows) : null; if (done && done.ok) set(done.rows) }, children: [jsx('option', { value: '', children: 'Add…' }, 'none'), ...free.map(r => jsx('option', { value: r.jobId, children: r.label }, r.key))] }, 'add')
        ] }, 'add') : null
      ] }, 'g')
    ] }, slot.id);
  });
}

// Lane w26-player (IMG-215): the collapsed References row shows the count the open strip shows ("1/10"), never "none"
// beside a filled strip (Lightroom's collapsed panel head keeps its value). A model without reference slots reads "none".
export function refsSummary(target) {
  const roles = (target && target.descriptor && target.descriptor.media_roles) || []
  if (!roles.length) return 'none'
  return roles.map(r => `${((target.media || {})[r.id] || []).length}/${r.max}`).join(' · ')
}
