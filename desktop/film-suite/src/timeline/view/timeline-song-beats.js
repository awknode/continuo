// Lane w36-audio item 1 (owner decision): a song on the Cut's music lane gets its beats by itself. When the lane's read
// says the song has not been analysed on this computer, the Cut starts the existing analysis job in the background
// (/music/analyse/start by the song's content id, the Audio page's Analyse job; the backend runs one job per file) and
// reads the lane again when it is done, so Fit to beats turns on. One start per file per window, never two at once;
// a failed or stopped analysis is kept as the answer (the calm reason stays), never started again in a loop.
import { rest } from "../../shared/api/runtime.js";
import { musicProjectRef } from "../../project/context/project-state-keys.js";
import { useEffect, useState } from "../../shared/util/react.js";

const SHA = /^[0-9a-f]{64}$/
// sha256 -> { status: 'running' | 'done' | 'error', error }
const RUNS = new Map()
const listeners = new Set()
const tell = () => { for (const fn of [...listeners]) fn() }
const POLL_MS = 1000

async function runAnalysis(run, project, sha) {
  const done = (status, error = '') => { run.status = status; run.error = error; tell() }
  try {
    const projectRef = musicProjectRef(project)
    let out = await rest('/music/analyse/start', { method: 'POST', body: { track_sha256: sha, ...(projectRef ? { project_ref: projectRef } : {}) }, timeoutMs: 30_000 })
    while (out && out.ok === true && out.status === 'running') {
      await new Promise(resolve => setTimeout(resolve, POLL_MS))
      out = await rest('/music/analyse/status', { method: 'POST', body: { job_id: out.job_id }, timeoutMs: 15_000 })
    }
    if (out && out.ok === true && out.status === 'done') done('done')
    else done('error', (out && (out.error || out.message)) || 'The analysis did not finish.')
  } catch (caught) {
    done('error', caught instanceof Error ? caught.message : 'The analysis did not finish.')
  }
}

/** Start the song's analysis once (per content id); answers its run. */
function startSongAnalysis(project, sha) {
  if (!SHA.test(sha || '')) return null
  const known = RUNS.get(sha)
  if (known) return known
  const run = { status: 'running', error: '' }
  RUNS.set(sha, run)
  tell()
  void runAnalysis(run, project, sha)
  return run
}

/** The music lane's beats: starts the analysis when the read says the song is not analysed, reads again when done.
 *  Answers { analysing, failed } for Fit to beats' reason. */
function useSongBeats(project, music, query) {
  const [, setTick] = useState(0)
  useEffect(() => { const fn = () => setTick(n => n + 1); listeners.add(fn); return () => { listeners.delete(fn) } }, [])
  const sha = music && !music.empty && SHA.test(music.trackSha256 || '') ? music.trackSha256 : ''
  const unanalysed = Boolean(sha && query && query.error && /not been analysed/.test(String(query.error.message || query.error)))
  // In the background: whether or not Cut is the page shown (the module stays mounted with the project).
  useEffect(() => { if (unanalysed && project) startSongAnalysis(project, sha) }, [unanalysed, sha, project && project.project_id])
  const run = sha ? RUNS.get(sha) : null
  const status = run ? run.status : ''
  useEffect(() => { if (status === 'done' && unanalysed && query && typeof query.refetch === 'function') void query.refetch() }, [status, unanalysed])
  return { analysing: status === 'running', failed: status === 'error' ? run.error : '' }
}

export { startSongAnalysis, useSongBeats }
