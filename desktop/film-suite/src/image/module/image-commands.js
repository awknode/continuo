// Image's commands as rows of Hermes' own palette (Ctrl/⌘+K): id, label, icon, the reason it cannot run
// (empty = it can) and what it runs. Moved out of film-suite-image-module.js unchanged (source-size,
// lane w10-fixb); the module passes its live values in each render. Lane w14-img item 1 (IMG-083, charter
// owner decision 8): no assignment rows ("Add to film…", "Use in Video"): Image makes and keeps, Video and Script use.
import { fimAutoName } from "../components/fim-model-header.js";
import { SEL_MODIFY } from "../selection/sel-history-max.js";
import { modelPickerShown, openModelPicker } from "../panel/model-bridge.js";

function imageCommands({ canGenerate, editOn, generateWhy, imp, keepResult, keepable, modOpen, objectBusy, objectCanRun, onOpenJobs, onOpenMedia, profile, restoreIsNoop, restoreStage, selAreaNow, selDoc, selExportPng, selInv, selNone, selReselect, selectBackground, selectSubject, setCompare, setStylesOpen, setView, smOpen, stageKeptAs, stagePicture, stagePrompt, submitGeneration, varyOff, varyWhy, w, xfStart }) {
  return [
    { id: 'generate', label: 'Generate', icon: 'play', why: canGenerate ? '' : generateWhy, run: () => submitGeneration(), agentRun: bridgeActionId => submitGeneration({ bridgeActionId }) },
    { id: 'keep', label: 'Keep this picture', icon: 'star', why: keepable ? '' : stageKeptAs ? 'Already kept' : 'Nothing finished to keep', run: () => keepResult(fimAutoName(stagePrompt)) },
    { id: 'restore', label: 'Use these settings', icon: 'restore', why: !stagePicture ? 'No picture open' : restoreIsNoop ? 'The controls already hold these settings' : '', run: restoreStage },
    { id: 'preset-turbo', label: 'Preset: Turbo', icon: 'sliders', why: profile === 'turbo' ? 'Already on Turbo' : '', run: () => w.applyPreset('turbo') },
    { id: 'preset-raw', label: 'Preset: Raw', icon: 'sliders', why: profile === 'raw' ? 'Already on Raw' : '', run: () => w.applyPreset('raw') },
    // w27-model HER-013: the model picker as a row (Hermes: set_model). Edit has its own Model select per operation.
    { id: 'model', label: 'Choose model…', icon: 'image', why: editOn ? 'Edit is open' : modelPickerShown() ? '' : 'No model list here', run: openModelPicker },
    { id: 'ws-compare', label: 'Compare: Vary one setting', icon: 'vary', why: varyOff ? varyWhy : '', run: () => { setView('vary'); setCompare(null) } },
    { id: 'styles', label: 'Browse styles…', icon: 'grid', why: editOn ? 'Edit is open' : '', run: () => setStylesOpen(true) },
    { id: 'ws-generate', label: 'Generate workspace', icon: 'image', why: '', run: () => { setView('result'); setCompare(null) } },
    { id: 'ws-edit', label: 'Edit workspace', icon: 'pencil', why: '', run: () => { setView('edit'); setCompare(null) } },
    { id: 'sel-subject', label: 'Select subject', icon: 'object', why: objectCanRun ? (objectBusy ? 'A selection job is running' : '') : 'No picture open in Edit', run: selectSubject },
    { id: 'sel-background', label: 'Select background', icon: 'object', why: objectCanRun ? (objectBusy ? 'A selection job is running' : '') : 'No picture open in Edit', run: selectBackground },
    { id: 'sel-invert', label: 'Invert selection', icon: 'rect', why: selDoc ? '' : 'No picture open in Edit', run: selInv },
    { id: 'sel-none', label: 'Deselect', icon: 'rect', why: selAreaNow ? '' : 'Nothing is selected', run: selNone },
    { id: 'sel-reselect', label: 'Reselect', icon: 'rect', why: selDoc && selDoc.lastSel ? '' : 'Nothing was deselected', run: selReselect },
    { id: 'sel-mask', label: 'Select and Mask…', icon: 'sliders', why: selDoc ? '' : 'No picture open in Edit', run: smOpen },
    { id: 'sel-transform', label: 'Transform selection', icon: 'rect', why: selAreaNow ? '' : 'Nothing is selected', run: xfStart },
    ...Object.entries(SEL_MODIFY).map(([id, def]) => ({ id: 'sel-' + id, label: def.label + '…', icon: 'rect', why: selAreaNow ? '' : 'Nothing is selected', run: () => modOpen(id) })),
    { id: 'sel-png', label: 'Save mask as PNG', icon: 'image', why: selAreaNow ? '' : 'Nothing is selected', run: () => void selExportPng() },
    { id: 'media', label: 'Open Media', icon: 'folder', why: onOpenMedia ? '' : 'Not available here', run: () => onOpenMedia && onOpenMedia() },
    { id: 'jobs', label: 'Open Jobs', icon: 'history', why: onOpenJobs ? '' : 'Not available here', run: () => onOpenJobs && onOpenJobs() },
    imp.command
  ]
}

export { imageCommands };
