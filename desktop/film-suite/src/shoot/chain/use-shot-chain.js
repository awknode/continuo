// The Video page's view of the shot chain (lane w9-chain-ui, w9-chain-spec.md §5): which chain the shot
// has, the selected target's studio.video-step/1 manifest, the guide picker sync (the Motion guide slot IS
// the chain's guide: set_guide / clear_guide), the mark gestures of the keyframe track (add / move /
// remove / rename), Refine in Image, Shoot (again) and Measure. Every write is one /projects/chain/apply.
import { atom, useValue } from "@hermes/plugin-sdk";
import { $imageRestoreRequest } from "../../shared/api/state.js";
import { storageGet, storageSet } from "../../shared/api/storage.js";
import { FPS } from "../../shared/util/constants.js";
import { useEffect, useRef, useState } from "../../shared/util/react.js";
import { requestPage } from "../../page/page-request.js";
import { projectRefForContext } from "../../project/context/project-state-keys.js";
import { chainApply, chainList, chainMeasure, chainRead, chainRequestId, chainShoot, errorText, readVideoSteps } from "./chain-api.js";

// Bumped after a write outside the hook (Image's kept result bound to its mark): the page re-reads.
const $chainStale = atom(0)
const CHAIN_KEY = 'filmSuite.shoot.chainByProject'
const GUIDE_SLOT = 'control_video'
const STEP_ARGS = ['duration_seconds', 'seed', 'aspect_ratio', 'megapixels', 'steps', 'sampler_name', 'scheduler']

/** Guide frame <-> shot frame (the shot runs at FPS; offset 0). */
const toShot = (frame, guide) => { const fps = Number(guide && guide.fps) || FPS; return Math.round((Number(frame) || 0) * FPS / fps) }
const toGuide = (frame, guide) => { const fps = Number(guide && guide.fps) || FPS; return Math.round((Number(frame) || 0) * fps / FPS) }

/** The latest take's changes (status.stale of the newest take), [] when it is current. */
function staleWhy(chain) {
  const takes = chain && Array.isArray(chain.takes) ? chain.takes : []
  const latest = takes[takes.length - 1]
  const stale = chain && chain.status && Array.isArray(chain.status.stale) ? chain.status.stale : []
  const hit = latest ? stale.find(s => s && s.studio_job_id === latest.studio_job_id) : null
  return hit && Array.isArray(hit.why) ? hit.why : []
}

function useShotChain(wb, project) {
  const ref = projectRefForContext(project)
  const pid = ref ? ref.project_id : ''
  const stale = useValue($chainStale)
  const [steps, setSteps] = useState([])
  const [chain, setChain] = useState(null)
  const [busy, setBusy] = useState('')
  const pressRef = useRef('')
  const live = useRef(true)
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])
  useEffect(() => { let on = true; void readVideoSteps().then(list => { if (on) setSteps(list) }); return () => { on = false } }, [])
  const manifest = steps.find(step => step.id === wb.selectedTargetId) || null

  const remember = id => { const all = { ...(storageGet(CHAIN_KEY, {}) || {}) }; all[pid] = id; storageSet(CHAIN_KEY, all) }
  const load = async () => {
    if (!pid || !manifest) { setChain(null); return }
    const listed = await chainList(project)
    const wanted = (storageGet(CHAIN_KEY, {}) || {})[pid]
    const hit = listed.chains.find(c => c.chain_id === wanted) || listed.chains[0]
    const doc = hit ? await chainRead(project, hit.chain_id) : null
    if (live.current) setChain(doc)
  }
  useEffect(() => { void load() }, [pid, manifest ? manifest.id : '', stale])

  const adopt = out => { if (out && out.chain) { setChain({ ...out.chain, status: out.status }); remember(out.chain.chain_id) } }
  const apply = async (ops, label) => {
    setBusy(label || 'apply')
    try {
      const out = await chainApply(project, chain ? chain.chain_id : null, chain ? chain.revision : 0, chain ? ops : [{ op: 'create', label: 'Shot' }, ...ops])
      if (out.error) { wb.note(out.error, 'warn'); return null }
      adopt(out)
      return out
    } finally { if (live.current) setBusy('') }
  }

  // The Motion guide slot is the chain's guide picker: a new clip there is set_guide, an emptied slot clear_guide.
  const slot = wb.catalogMedia && Array.isArray(wb.catalogMedia[GUIDE_SLOT]) ? String(wb.catalogMedia[GUIDE_SLOT][0] || '') : ''
  const lastSlot = useRef(null)
  const guideOn = Boolean(pid && manifest && manifest.motion_guide)
  useEffect(() => {
    if (!guideOn) { lastSlot.current = slot; return }
    const before = lastSlot.current
    lastSlot.current = slot
    if (before === null || before === slot) return
    const has = chain && chain.guide ? chain.guide.path : ''
    // The step goes along only when it is complete (the backend refuses a step without prompt text); otherwise the
    // step sync below sends it once the prompt is written.
    const step = stepArgs()
    if (slot && slot !== has) void apply([{ op: 'set_guide', path: slot, approved_roots: [...(wb.approvedRoots || [])] }, ...(step.prompt.trim() ? [{ op: 'set_step', target_id: manifest.id, args: step }] : [])], 'guide')
    else if (!slot && has) void apply([{ op: 'clear_guide' }], 'guide')
  }, [slot, guideOn])
  // A chain read with a guide fills an empty slot (no write: the slot follows the chain).
  useEffect(() => {
    if (!guideOn || !chain || !chain.guide || slot) return
    lastSlot.current = chain.guide.path
    wb.setCatalogMedia(GUIDE_SLOT, [chain.guide.path])
  }, [guideOn, chain ? chain.chain_id : '', chain && chain.guide ? chain.guide.path : ''])

  function stepArgs() {
    const args = { prompt: String(wb.catalogPrompt || '') }
    for (const key of STEP_ARGS) { const v = wb.catalogValue(key); if (v !== undefined && v !== null && v !== '') args[key] = /^-?\d+(\.\d+)?$/.test(String(v)) ? Number(v) : v }
    return args
  }

  // The chain's step follows the Video page's prompt and controls: a settled change (700 ms after the last edit) is
  // ONE set_step apply; Shoot sends a pending change first, so a take is never shot from an older prompt.
  const canon = args => JSON.stringify(Object.keys(args || {}).sort().map(k => [k, args[k]]))
  const stepNow = manifest ? stepArgs() : null
  const stepKey = stepNow && stepNow.prompt.trim() ? JSON.stringify([manifest.id, canon(stepNow)]) : ''
  const chainStepKey = chain && chain.step ? JSON.stringify([chain.step.target_id, canon(chain.step.args)]) : ''
  const stepDue = Boolean(chain && chain.guide && stepKey && stepKey !== chainStepKey)
  const syncStep = () => apply([{ op: 'set_step', target_id: manifest.id, args: stepArgs() }], 'step')
  useEffect(() => {
    if (!stepDue || busy) return undefined
    const timer = setTimeout(() => { void syncStep() }, 700)
    return () => clearTimeout(timer)
  }, [stepKey, chainStepKey, stepDue, busy])

  const guide = chain && chain.guide ? chain.guide : null
  const active = Boolean(manifest && chain && guide)
  const marks = active ? [...chain.marks].sort((a, b) => a.frame - b.frame) : []
  const markStatus = id => ((chain && chain.status && chain.status.marks) || []).find(m => m.mark_id === id) || null
  const rows = marks.map(m => ({ id: m.mark_id, frame: toShot(m.frame, guide), source: m.picture ? m.picture.path : '', fit: 'fill', mark: m, stale: markStatus(m.mark_id) }))

  const ops = {
    add: (frame, label) => apply([{ op: 'add_mark', frame: toGuide(frame, guide), label: label || `Mark ${marks.length + 1}` }], 'mark'),
    move: (id, frame) => apply([{ op: 'move_mark', mark_id: id, frame: toGuide(frame, guide) }], 'mark'),
    remove: id => apply([{ op: 'remove_mark', mark_id: id }], 'mark'),
    rename: (id, label) => apply([{ op: 'rename_mark', mark_id: id, label: String(label || '').slice(0, 80) }], 'mark'),
    unbind: id => apply([{ op: 'unbind_picture', mark_id: id }], 'mark'),
    refine: id => {
      const m = marks.find(x => x.mark_id === id)
      if (!m || !m.still) return
      $imageRestoreRequest.set({ prompt: '', render_spec: null, label: `Video · ${chain.label || 'Shot'} · ${m.label}`, chain_id: chain.chain_id, mark_id: m.mark_id, reference: m.still.image_job_id })
      requestPage('image')
    }
  }

  // Shoot: one call per press, a stable client_request_id per press.
  const why = staleWhy(chain)
  const status = chain && chain.status ? chain.status : null
  const ready = Boolean(status && status.ready)
  const reason = status && Array.isArray(status.reasons) && status.reasons.length ? String(status.reasons[0]) : ''
  const shoot = async () => {
    if (!active || busy) return null
    let current = chain
    if (stepDue) {
      const synced = await syncStep()
      if (!synced) return null
      current = { ...synced.chain, status: synced.status }
    }
    if (!(current.status && current.status.ready)) return null
    const press = chainRequestId('shoot')
    pressRef.current = press
    setBusy('shoot')
    try {
      const out = await chainShoot(project, current.chain_id, current.revision, press)
      if (!out || out.error || !out.studio_job_id) { wb.note(errorText(out) || 'The shot could not start', 'warn'); return null }
      wb.applyPayload(out.studio_job_id, { details: { status: 'queued' } }, { entry: { providerId: manifest.provider_id, targetId: manifest.id, targetLabel: manifest.label, args: { ...(chain.step && chain.step.args) }, rowContract: 4, expectedProjectId: pid }, prompt: String((chain.step && chain.step.args && chain.step.args.prompt) || '') })
      await load()
      return out
    } finally { if (live.current) setBusy('') }
  }
  const takeOf = jobId => (chain && Array.isArray(chain.takes) ? chain.takes.find(t => t.studio_job_id === jobId) : null) || null
  const measure = async jobId => {
    setBusy('measure')
    try {
      const out = await chainMeasure(project, chain.chain_id, jobId)
      if (!out || out.error) { wb.note(errorText(out) || 'The camera could not be measured', 'warn'); return }
      await load()
    } finally { if (live.current) setBusy('') }
  }
  return { manifest, chain, guide, active, rows, marks, ops, busy, why, ready, reason, shoot, takeOf, measure, reload: load, steps }
}

export { $chainStale, GUIDE_SLOT, staleWhy, toGuide, toShot, useShotChain };
