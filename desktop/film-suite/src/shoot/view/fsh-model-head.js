// Shoot view, split by responsibility (lane w10-fixa item 9, source-size): the Model head (Model select grouped
// Local / Cloud · paid, where it runs, model files, health, runtime note) and the Mode row (catalog Mode or FLUX
// Mode), board E10; and the footer line under Generate × N, board E12. Moved verbatim out of film-suite-shoot-view.js:
// fshModelHead is a plain function returning the same keyed children, so the rendered tree is unchanged.
import { FwIcon } from "../../shared/ui/icons.js";
import { FwSeg } from "../../shared/ui/primitives/slider.js";
import { FshModelFiles } from "../panel/model-files.js";
import { continueDirections, videoModeFor, videoModes } from "../../catalog/video-modes.js";
import { catalogControlLabel, draftKey } from "../../catalog/targets/derive-provider-target.js";
import { jsx, jsxs } from "react/jsx-runtime";
import { useLayoutEffect, useRef } from "../../shared/util/react.js";
import { cn } from "@hermes/plugin-sdk";
import { storageGet, storageSet } from "../../shared/api/storage.js";

/** The inspector's fixed head: [model block, Mode switch | null, Direction switch | null, FLUX Mode row | null] (keys model / cmode / cdir / fmode). */
// Lane p13b-vid item 3: the model names the catalog gave, remembered per target (plugin storage), so the selector
// names the stored model while the catalog is still checking (never an empty selector); data only, never a name list.
const MODEL_NAMES_KEY = 'filmSuite.shoot.modelNames'
function rememberModelNames(groups) {
  const names = {}
  for (const [, list] of groups) for (const m of list) for (const t of m.targets) names[t.id] = m.label
  if (!Object.keys(names).length) return
  const known = storageGet(MODEL_NAMES_KEY, {})
  const before = known && typeof known === 'object' && !Array.isArray(known) ? known : {}
  if (Object.keys(names).every(id => before[id] === names[id])) return
  storageSet(MODEL_NAMES_KEY, { ...before, ...names })
}
function storedModelName(targetId) {
  const known = storageGet(MODEL_NAMES_KEY, {})
  return (known && typeof known === 'object' && typeof known[targetId] === 'string' && known[targetId]) || String(targetId || '')
}
function fshModelHead({ wb, model, modelGroups, pickProvider, healthTone, healthTitle, healthText, runtimeNote, isCat, modeOptions, continueShown = null }) {
  // Mode (charter Video decision 1, lane p5b-vid): one switch from what the selected model declares; Direction inside Continue.
  const modes = isCat && model && model.targets.length > 1 ? videoModes(model.targets) : []
  const modeNow = videoModeFor(modes, wb.selectedTargetId)
  const directions = modeNow && modeNow.id === 'continue' ? continueDirections(model.targets) : []
  // Lane p8-vid (VID-108, decision 13): Continue takes the take shown in the player as its source when it can be
  // continued on this model (continueShown answers false otherwise and the slot stays as it is).
  const pickMode = id => { const m = modes.find(x => x.id === id); if (!m || (modeNow && modeNow.id === id)) return; if (id === 'continue' && continueShown && continueShown(m.target)) return; wb.selectTarget(m.target.provider_id, m.target.id) }
  // Lane p6-vid (decision 6): the take stays in its slot when the direction changes (its source moves to the new target).
  const pickDirection = id => {
    const d = directions.find(x => x.id === id)
    if (!d || d.target.id === wb.selectedTargetId) return
    const take = ((wb.catalogMedia && wb.catalogMedia.source) || []).filter(Boolean)
    wb.selectTarget(d.target.provider_id, d.target.id)
    if (take.length) wb.setCatalogMedia('source', take, draftKey(d.target.provider_id, d.target.id))
  }
  if (modelGroups.length) rememberModelNames(modelGroups)
  return [
  // Model head: the model, whether it answers, and where it runs.
  jsxs('div', { className: 'fsh-model', 'data-testid': 'fsh-model', children: [
    jsxs('div', { className: 'fsh-model-top', children: [
      // Board E10 (lane w4-video): one Model list for every model, FLUX (directed) included.
      jsx('select', { className: 'fw-select fsh-model-sel', 'aria-label': 'Model', 'data-testid': 'fsh-target', title: model ? `${model.name} · ${model.where}` : '', value: model ? model.value : wb.selectedTargetId,
            onChange: event => { const v = event.target.value; const other = (wb.catalog || []).find(t => t.id === v); if (!other) return; if (other.form_kind === 'directed') pickProvider(other.provider_id); else wb.selectTarget(other.provider_id, v) },
            // Board E10: names only, grouped Local / Cloud · paid; the group says where it runs.
            children: modelGroups.length ? modelGroups.map(([group, list]) => jsx('optgroup', { label: group, children: list.map(m => jsx('option', { value: m.value, 'data-model': m.key, 'data-provider': m.providerId, 'data-targets': m.targets.map(t => t.id).join(' '), title: `${m.name} · ${m.where}`, children: m.label }, m.key)) }, group))
              // Lane p13b-vid item 3: while the catalog is checking, the stored model's name (never an empty selector).
              : wb.selectedTargetId ? jsx('option', { value: wb.selectedTargetId, 'data-pending': 'true', children: storedModelName(wb.selectedTargetId) }, 'stored') : null }, 't'),
      model ? jsx('span', { className: 'fsh-model-where', 'data-testid': 'fsh-model-where', title: `Runs on ${model.where}`, children: model.group === 'Local' ? 'Local' : model.where }, 'w') : null,
      jsx(FshModelFiles, { target: wb.selectedTarget }, 'mf'),
      (healthTone === 'good' ? jsx('span', { className: 'fsh-health', 'data-testid': 'fsh-health', 'data-tone': healthTone, title: healthTitle }, 'h') : jsxs('span', { className: 'fsh-health', 'data-testid': 'fsh-health', 'data-tone': healthTone, title: healthTitle, children: [jsx('span', { 'aria-hidden': 'true', children: healthTone === 'bad' ? '✕ ' : '… ' }, 'g'), healthText] }, 'h')) // p0-fix item 2: no bare "Ready"; only a problem is named
    ] }, 'top'),
    runtimeNote ? jsx('p', { className: 'fsh-runtime-note', 'data-testid': 'fsh-runtime-note', children: runtimeNote }, 'rt') : null
  ] }, 'model'),
  // Lane p5b-vid (VID-058/VID-016, charter Video decision 1): ONE Mode switch from what the model's catalog targets
  // declare (catalog/video-modes.js): Text · Picture · Keyframes · References · Continue; Sampling is not a mode (its
  // section holds the sampling variant). Inside Continue a smaller Direction switch: Extend · Prepend · Fill gap.
  modes.length > 1 && modeNow
    ? jsx('div', { className: 'fsh-cmode', children: jsx(FwSeg, { label: 'Mode', testid: 'fsh-mode-switch', className: 'fsh-mode-switch', fill: true, value: modeNow.id, onChange: pickMode,
        options: modes.map(m => ({ id: m.id, label: m.label, title: `${m.label} · ${(m === modeNow && wb.selectedTarget ? wb.selectedTarget : m.target).label}`, attrs: { 'data-mode': m.id, 'data-target': m.target.id, 'data-targets': m.targets.map(t => t.id).join(' ') } })) }) }, 'cmode')
    : null,
  modeNow && modeNow.id === 'continue' && directions.length
    ? jsx('div', { className: 'fsh-cmode fsh-cdir', children: jsx(FwSeg, { label: 'Direction', testid: 'fsh-direction', className: 'fsh-direction', fill: true, value: wb.selectedTarget ? wb.selectedTarget.continuation_role : '', onChange: pickDirection,
        options: directions.map(d => ({ id: d.id, label: d.label, title: `${d.label} · ${d.target.label}`, attrs: { 'data-direction': d.id, 'data-target': d.target.id } })) }) }, 'cdir')
    : null,
  // Board E10 (lane w4-video): FLUX (directed) reads the same Model + Mode way: Text | Picture | Keyframes | Continue.
  !isCat && modeOptions.length
    ? jsx('div', { className: 'fsh-cmode', 'data-testid': 'fsh-flux-mode', children: jsx(FwSeg, { label: 'Mode', testid: 'fsh-mode', className: 'fsh-modes', fill: true, value: wb.mode, onChange: id => wb.selectWorkMode(id),
        options: modeOptions.map(([id, label, title]) => ({ id, label, title, attrs: { 'data-mode': id } })) }) }, 'fmode')
    : null
  ]
}

/** The fact line under Generate × N (charter Video 11): "Local · ~2 min · Take N" (place · price · ~time · next take). */
// Lane p9-vid (VID-113): the line breaks only at its separators: each fact is one piece, the separator rides at the
// piece's start and is not drawn when the piece starts a line (data-row-start), so no line ends or starts with "·".
// Inside a group (place · time, or the Continue line) the separator is text of its piece; between the two groups it
// is drawn by the next group's first piece (is-join) and kept once as text (fsh-nl-s) for copy and the text tree, so
// each group's text stays exactly its facts.
// w39-face 2 (GEM-220, maintainer review): like Image's footer (the shared RunsOnChip
// rule: a local run names no place), no "Local" and no usual time on the line; the usual time stays in the line's
// tooltip, the Take tab's Next block and the running take's stage line. Shown: a remote provider and its declared
// price, the queue word, the lock and the next take.
function FshNextLine({ where, price, priceTitle, eta, etaTitle, next, lock }) {
  const left = [where === 'Local' ? '' : where, price, eta && eta.startsWith('after') ? eta : ''].filter(Boolean).join(' · ')
  const lineRef = useRef(null)
  useLayoutEffect(() => {
    const line = lineRef.current
    if (!line) return undefined
    // Measure with every separator drawn; a piece that wraps loses its leading separator. Should the piece then fit
    // on the line above (the separator was what pushed it down), it keeps the separator and stays wrapped.
    const mark = () => {
      const all = [...line.querySelectorAll('.fsh-nl-a')]
      for (const piece of all) delete piece.dataset.rowStart
      const starts = []
      let top = null
      for (const piece of all) { const t = piece.offsetTop; starts.push(top === null || t > top + 1); top = t }
      all.forEach((piece, i) => { if (starts[i]) piece.dataset.rowStart = 'true' })
      all.forEach((piece, i) => { if (i && starts[i] && all[i - 1].offsetTop === piece.offsetTop) delete piece.dataset.rowStart })
    }
    mark()
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(mark) : null
    if (ro) ro.observe(line)
    return () => { if (ro) ro.disconnect() }
  }, [left, next, lock])
  const pieces = (text, testid, join) => jsx('span', { className: 'fsh-nl-g', 'data-testid': testid, children: String(text || '').split(' · ').filter(Boolean).map((part, i) =>
    jsxs('span', { className: cn('fsh-nl-a', i === 0 && join && 'is-join'), children: [i === 0 ? null : jsx('span', { className: 'fsh-nl-d', children: ' · ' }, 'd'), part] }, i)) }, testid)
  return jsxs('p', { ref: lineRef, className: 'fw-meta-line fsh-next-line', 'data-testid': 'fsh-foot-line', title: [where, price ? priceTitle || price : '', etaTitle, next].filter(Boolean).join(' · '), children: [
    pieces(left, 'fsh-foot-where'),
    lock ? jsxs('span', { className: 'fw-meta-lock', title: lock, children: [jsx(FwIcon, { name: 'lock' }, 'i'), jsx('span', { className: 'fw-sr', 'data-testid': 'fsh-no-cancel', 'aria-label': lock, children: 'Can’t be stopped once started' }, 't')] }, 'k') : null,
    left && next ? jsx('span', { className: 'fsh-nl-s', 'aria-hidden': 'true', children: ' · ' }, 's') : null,
    pieces(next, 'fsh-foot-next', Boolean(left))
  ] })
}

// R-12: the Bin names only the places the current model takes a picture.
function binDropHintFor(wb, catMedia, isCat) {
  const names = [...(wb.selectedTarget?.capabilities?.keyframes ? ['the keyframe track'] : []),
    ...catMedia.filter(control => control.kind === 'image').map(control => catalogControlLabel(wb.selectedTarget, control))]
  return names.length
    ? `Pictures: ${names.length > 1 ? names.slice(0, -1).join(', ') + ' or ' + names[names.length - 1] : names[0]}`
    : !isCat && wb.mode === 'image_to_video' ? 'Pictures: the opening frame' : ''
}
export { FshNextLine, binDropHintFor, fshModelHead };
