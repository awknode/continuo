// Lane w25-imgfix item 3 (IMG-213): Image's History names every step and who made it, like Cut's Versions
// ("Rough cut from the script · Hermes", "Trim … · You") and Lightroom's History panel. Generate rows come from the
// Jobs ledger (/jobs/list carries by per job: the backend's provenance); steps the page applies for Hermes through the
// image bridge (its own Generate, Keep, settings) and the artist's own settings/Keep are noted here as they happen.
// A Generate the page sent for Hermes is Hermes' row, though the page made the request.
import { atom } from "@hermes/plugin-sdk";

const IMAGE_STEPS_MAX = 200
const IMPORT_TARGET = 'filmsuite-import-v1'
const $imageSteps = atom([])

function recordImageStep(scope, by, what, extra = {}) {
  if (!what) return
  const step = { scope: scope || '', by: by === 'hermes' ? 'hermes' : 'artist', what: String(what), at: Date.now(), ...extra }
  $imageSteps.set([...$imageSteps.get(), step].slice(-IMAGE_STEPS_MAX))
}

// Newest first: the scope's Generate jobs (with the run's name) and the noted steps.
function imageHistoryRows(steps, jobs, scope, runName) {
  const own = (steps || []).filter(s => s.scope === (scope || ''))
  const hermesJobs = new Set(own.filter(s => s.by === 'hermes' && s.jobId).map(s => s.jobId))
  const gen = (jobs || []).filter(j => j && j.module === 'image' && j.targetId !== IMPORT_TARGET && (j.createdAt || j.startedAt))
    .map(j => ({ key: 'job:' + j.jobId, by: hermesJobs.has(j.jobId) || j.by === 'hermes' ? 'hermes' : 'artist', what: `Generate · ${(runName && runName(j)) || j.label}`, at: j.createdAt || j.startedAt, kind: 'generate' }))
  // A noted Generate whose job the list already holds is that job's row; one the list does not hold yet stays.
  const listed = new Set(gen.map(g => g.key.slice(4)))
  const noted = own.filter(s => !(s.jobId && s.kind === 'generate' && listed.has(s.jobId))).map((s, i) => ({ key: 'step:' + s.at + ':' + i, by: s.by, what: s.what, at: s.at, kind: s.kind || 'settings' }))
  return [...gen, ...noted].sort((a, b) => b.at - a.at)
}

export { $imageSteps, imageHistoryRows, recordImageStep }
