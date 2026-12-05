// Finding AI mask shapes: one job per request key, the answer kept by sha256 (develop/mask-segs.js),
// stored segmentations loaded when the picture opens, a lost one found again from its request.
import { useEffect, useRef, useState } from "../../../shared/util/react.js";
import { segLoad, segOnReady, segPut, segReady } from "../../develop/mask-segs.js";
import { maskAiFound, maskAiKey, maskAiRequest, maskIsAi, masksSegs } from "../../develop/masks.js";
import { sha256Bytes } from "../../selection/sel-history-max.js";
import { maskCapabilities, maskJob, maskJobBody, maskJobFailText, maskJobThrownText, maskKindOffText } from "../../api/mask-job.js";

const EMPTY_TEXT = { subject: 'No subject found.', background: 'No subject found.', sky: 'No sky found.', object: 'Nothing found there. Click inside the object or drag a box around it.', words: 'Nothing found for these words.' }
const b64Bytes = b64 => { const s = atob(b64), out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out }

export function useMaskFinder({ doc, masks, scope, pictureJob, bump, redraw }) {
  const [jobs, setJobs] = useState({}) // key -> { state: 'running' | 'failed', text }
  const jobsRef = useRef({})
  const setJob = (key, v) => { jobsRef.current = { ...jobsRef.current }; if (v) jobsRef.current[key] = v; else delete jobsRef.current[key]; setJobs(jobsRef.current) }
  const [segTick, setSegTick] = useState(0)
  const lostRef = useRef(new Set())
  const canFind = Boolean(scope && pictureJob)
  useEffect(() => segOnReady(() => { setSegTick(t => t + 1); if (redraw) redraw() }), [])
  // A found segmentation is a cache of the request, not an edit: it goes into every History row
  // that asks the same (so Undo / Redo keep it) without a row of its own.
  const fill = (d0, key, sha) => {
    const put = d => {
      if (!d || !Array.isArray(d.masks)) return d
      let hit = false
      const ms = d.masks.map(m => ({ ...m, components: m.components.map(c => (maskIsAi(c) && maskAiKey(c) === key && !(c.seg === sha && c.segFor === key) ? (hit = true, { ...c, seg: sha, segFor: key }) : c)) }))
      return hit ? { ...d, masks: ms } : d
    }
    d0.dev = put(d0.dev)
    for (const row of d0.hist) if (row.dev) row.dev = put(row.dev)
    d0.ver += 1
    if (bump) bump()
  }
  const find = async k => {
    const key = maskAiKey(k), d0 = doc
    if (!d0 || (jobsRef.current[key] && jobsRef.current[key].state === 'running')) return
    if (!canFind) { setJob(key, { state: 'failed', text: 'AI masks work on pictures made by the image engine.' }); return }
    setJob(key, { state: 'running' })
    try {
      const answer = await maskJob(maskJobBody(scope, pictureJob, maskAiRequest(k, d0.w, d0.h)))
      if (answer.state === 'failed') { setJob(key, { state: 'failed', text: maskJobFailText(answer.error) }); return }
      if (answer.state !== 'done') { setJob(key, { state: 'failed', text: maskJobFailText({ code: 'mask_job_timeout' }) }); return }
      if (answer.empty || !answer.mask || !answer.mask.png_b64) { setJob(key, { state: 'failed', text: EMPTY_TEXT[k.kind], empty: true }); return }
      const b64 = answer.mask.png_b64, sha = typeof answer.mask.sha256 === 'string' && /^[0-9a-f]{64}$/.test(answer.mask.sha256) ? answer.mask.sha256 : sha256Bytes(b64Bytes(b64))
      await segPut(sha, b64)
      lostRef.current.delete(sha)
      setJob(key, null)
      fill(d0, key, sha)
    } catch (error) {
      setJob(key, { state: 'failed', text: maskJobThrownText(error) })
    }
  }
  const retry = k => { setJob(maskAiKey(k), null); setTimeout(() => void find(k), 0) }
  // Stored segmentations come back when the picture opens; a lost one is found again.
  const segList = masksSegs(masks).join(',')
  useEffect(() => {
    if (!segList) return
    for (const sha of segList.split(',')) if (!segReady(sha)) void segLoad(sha).then(ok => { if (!ok && !lostRef.current.has(sha)) { lostRef.current.add(sha); setSegTick(t => t + 1) } })
  }, [doc ? doc.key : '', segList])
  // Every AI shape that is not found (new, changed, or lost) is found once; a failure waits for Retry.
  useEffect(() => {
    if (!doc) return
    for (const m of masks) for (const k of m.components) {
      if (!maskIsAi(k) || (maskAiFound(k) && !lostRef.current.has(k.seg))) continue
      if (!jobsRef.current[maskAiKey(k)]) void find(k)
    }
  }, [doc ? doc.key : '', doc ? doc.ver : -1, segTick])
  // What the engine can run: asked when a shape menu opens (one request at a time, the backend keeps
  // ComfyUI's answer two minutes), never by a timer.
  const [caps, setCaps] = useState(null)
  const asking = useRef(false)
  const probe = () => {
    if (!canFind || asking.current) return
    asking.current = true
    void maskCapabilities().then(c => { asking.current = false; setCaps(c) })
  }
  const kindOff = kind => (canFind ? maskKindOffText(caps, kind) : 'AI masks work on pictures made by the image engine')
  const jobOf = k => (maskIsAi(k) ? jobs[maskAiKey(k)] || null : null)
  const statusOf = k => { const j = jobOf(k); return j ? (j.state === 'running' ? 'finding' : 'failed') : maskAiFound(k) && !lostRef.current.has(k.seg) ? (segReady(k.seg) ? 'found' : 'loading') : 'finding' }
  return { canFind, jobOf, statusOf, retry, probe, kindOff }
}
