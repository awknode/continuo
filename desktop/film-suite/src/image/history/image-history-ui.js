// Lane w25-imgfix items 3 + 5: the Image page's History steps panel (IMG-213) and Create's settings undo/redo hook
// (PRJ-005), kept beside their models so the Image module stays within its size.
import { useEffect, useRef } from "../../shared/util/react.js";
import { useValue } from "@hermes/plugin-sdk";
import { jsx } from "react/jsx-runtime";
import { jobRunName } from "../../page/jobs/film-suite-path.js";
import { HISTORY_ROW_CSS, HistoryRow } from "../../shared/ui/components/history-row.js";
import { $imageSteps, imageHistoryRows } from "./image-steps.js";
import { breakSettingsMerge, moveSettings, noteSettings, ownTextUndo, settingsUndoKey } from "./settings-undo.js";

// IMG-213: the steps with who made them (shared History row: Hermes' mark or You, what, time), newest first, like
// Cut's Versions.
function useImageStepsPanel(ownerScope, jobs) {
  const imageSteps = useValue($imageSteps)
  const stepRows = imageHistoryRows(imageSteps, jobs, ownerScope, jobRunName)
  return stepRows.length ? jsx('ul', { className: 'fw-hist fim-steps', 'data-testid': 'fim-steps', 'aria-label': 'Steps', children: stepRows.slice(0, 60).map(row =>
    jsx(HistoryRow, { by: row.by, what: row.what, at: new Date(row.at).toISOString(), testid: 'fim-step', tip: row.what }, row.key)) }, 'steps') : null
}

// PRJ-005: Create's settings undo/redo. One stack per owner scope at module level (settings-undo.js), so leaving for
// Script and coming back keeps Undo and Redo, as in Photoshop / Resolve.
function useSettingsUndo({ w, seed, setSeed, profile, visible, inImageRef, createOnRef }) {
  const settingsNow = { seed, profile, samplingByProfile: w.samplingByProfile, runSize: w.runSize || null }
  noteSettings(w.ownerScope, settingsNow)
  const settingsApplyRef = useRef(null)
  settingsApplyRef.current = target => {
    if (target.seed !== seed) setSeed(target.seed)
    if (target.profile !== profile) w.setProfile(target.profile)
    if (JSON.stringify(target.samplingByProfile) !== JSON.stringify(w.samplingByProfile)) w.setSamplingByProfile(target.samplingByProfile)
    if (target.runSize && JSON.stringify(target.runSize) !== JSON.stringify(w.runSize)) w.setRunSize(target.runSize)
  }
  const settingsScopeRef = useRef(w.ownerScope)
  settingsScopeRef.current = w.ownerScope
  useEffect(() => {
    if (!visible || typeof document === 'undefined') return undefined
    const onKey = event => {
      const dir = settingsUndoKey(event)
      if (!dir || !createOnRef.current || !inImageRef.current || event.defaultPrevented || ownTextUndo(event.target)) return
      if (moveSettings(settingsScopeRef.current, dir, target => settingsApplyRef.current(target))) { event.preventDefault(); event.stopPropagation() }
    }
    const onLeave = () => breakSettingsMerge(settingsScopeRef.current)
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('focusout', onLeave, true)
    return () => { document.removeEventListener('keydown', onKey, true); document.removeEventListener('focusout', onLeave, true) }
  }, [visible])
}

export { HISTORY_ROW_CSS, useImageStepsPanel, useSettingsUndo }
