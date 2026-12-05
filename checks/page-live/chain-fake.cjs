'use strict'
// Page-live fake of the shot-chain routes (lane w9-chain-ui) in EXACTLY the shapes of
// the chain spec: GET /generation/video-steps (studio.video-step/1 manifests), POST
// /projects/chain/list|read|apply|shoot|measure (studio.shot-chain/1 + computed status, §3) and the
// camera-flow answer (§4). Layered over the harness fakeRest like timeline-fake.cjs / frame-fake.cjs.
// Runs in the page (install `before`); window.__ch holds the state and every call. Nothing here is a
// field the spec does not list. add_mark / move_mark pull the still in the same apply (an owned Image
// picture of that guide frame), a moved mark keeps a bound refined picture but marks it stale, and a
// take is stale when the canonical inputs (guide sha, step, per mark (shot frame, picture sha)) differ.
function CHAIN_FAKE() {
  const base = window.fakeRest
  const hex = (n, w) => n.toString(16).padStart(w, '0').slice(-w)
  const C = window.__ch = window.__ch || {
    calls: [], applies: [], shoots: [], measures: [], frames: [], footage: [],
    steps: [
      { schema: 'studio.video-step/1', id: 'minimax-h3-references-v1', label: 'References', provider_id: 'comfyui-local', billing: 'local', platforms: ['windows'], evidence: 'ev-refs-1',
        frame_grid: { fps: 24, rule: 'round_then_align', modulus: 17, remainder: 5, min_seconds: 4, max_seconds: 15 },
        keyframes: { max: 10, placement: 'any', mapping: 'guides' }, motion_guide: { max: 1, accepts: ['video'], length_rule: 'cut to the shot' }, agent_note: 'Pictures at frames plus a motion guide.' },
      { schema: 'studio.video-step/1', id: 'minimax-h3-frames-v1', label: 'Frames', provider_id: 'comfyui-local', billing: 'local', platforms: ['windows'], evidence: null,
        frame_grid: { fps: 24, rule: 'round_then_align', modulus: 17, remainder: 5, min_seconds: 4, max_seconds: 15 },
        keyframes: { max: 2, placement: 'first_last', mapping: 'first_last_guides' }, motion_guide: null, agent_note: 'Opening and closing frame only.' }
    ],
    chains: {}, seq: 0, imgSeq: 0, hold: false, refuse: null
  }
  const clone = v => JSON.parse(JSON.stringify(v))
  const sha = s => { let h = 2166136261; const t = String(s); for (let i = 0; i < t.length; i += 1) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0 } return (hex(h, 8) + hex(t.length, 8)).repeat(4) }
  const toShot = (f, g) => Math.round(f * 24 / ((g && g.fps) || 24))
  const inputs = doc => sha(JSON.stringify({ g: doc.guide ? doc.guide.sha256 : null, s: doc.step, m: [...doc.marks].sort((a, b) => a.frame - b.frame).map(m => [toShot(m.frame, doc.guide), m.picture ? m.picture.sha256 : null]) }))
  const still = (doc, frame) => { C.imgSeq += 1; const id = 'imgjob_c' + hex(C.imgSeq, 31) /* its own range: never one of the harness' Image run ids */; return { image_job_id: id, path: 'C:/stills/still-' + C.imgSeq + '-f' + frame + '.png', sha256: sha(id), guide_sha256: doc.guide.sha256, frame } }
  const status = doc => {
    const reasons = []
    if (!doc.guide) reasons.push('Set a guide clip first.')
    if (!doc.marks.length) reasons.push('Place at least one mark on the guide.')
    if (C.refuse) reasons.push(C.refuse)
    const now = inputs(doc)
    const stale = doc.takes.filter(t => t.inputs_sha256 !== now).map(t => ({ studio_job_id: t.studio_job_id, why: whyOf(t.snap, doc) }))
    const marks = doc.marks.map(m => { const moved = m.picture && m.picture.kind === 'refined' && m.still && m.refinedAt !== undefined && m.refinedAt !== m.frame
      return { mark_id: m.mark_id, picture_stale: Boolean(moved), why: moved ? `the still was pulled at frame ${m.refinedAt}; the mark is at ${m.frame}` : null } })
    return { ready: reasons.length === 0, reasons, stale, marks }
  }
  const snap = doc => ({ guide: doc.guide ? doc.guide.sha256 : null, step: JSON.stringify(doc.step), marks: doc.marks.map(m => ({ id: m.mark_id, label: m.label, frame: m.frame, pic: m.picture ? m.picture.sha256 : null, kind: m.picture ? m.picture.kind : null })) })
  const whyOf = (was, doc) => {
    const out = []
    if (was.guide !== (doc.guide ? doc.guide.sha256 : null)) out.push('guide changed')
    for (const m of was.marks) { const cur = doc.marks.find(x => x.mark_id === m.id); if (!cur) out.push(`mark ${m.label} removed`); else { if (cur.frame !== m.frame) out.push(`mark ${cur.label} moved ${m.frame} → ${cur.frame}`); if ((cur.picture && cur.picture.sha256) !== m.pic) out.push(`picture of ${cur.label} ${cur.picture && cur.picture.kind === 'refined' ? 'refined' : 'changed'}`) } }
    for (const m of doc.marks) if (!was.marks.some(x => x.id === m.mark_id)) out.push(`mark ${m.label} added`)
    if (was.step !== JSON.stringify(doc.step)) out.push('step changed')
    return out
  }
  const pub = doc => { const d = clone(doc); for (const m of d.marks) delete m.refinedAt; for (const t of d.takes) delete t.snap; return d }
  const answer = doc => ({ revision: doc.revision, chain: pub(doc), status: status(doc) })
  const fail = (code, message) => ({ error: { code, message, retryable: code === 'chain_conflict', next: '' } })
  const OPS = {
    create: (doc, op) => { doc.label = op.label; doc.shot_id = op.shot_id || null },
    set_guide: (doc, op) => { if (!/\.mp4$/i.test(op.path)) throw ['invalid_chain', 'The guide must be a video.']; doc.guide = { path: op.path, media_id: 'file:' + sha(op.path), sha256: sha(op.path), fps: 24, frames: 144, width: 1280, height: 720, label: op.path.split('/').pop() } },
    clear_guide: doc => { doc.guide = null },
    add_mark: (doc, op) => { if (!doc.guide) throw ['invalid_chain', 'Set a guide first.']; C.seq += 1; const s = still(doc, op.frame); doc.marks.push({ mark_id: 'mk-' + hex(C.seq, 8), frame: op.frame, label: op.label, still: s, picture: { image_job_id: s.image_job_id, path: s.path, sha256: s.sha256, kind: 'still' } }) },
    move_mark: (doc, op) => { const m = mark(doc, op.mark_id); const s = still(doc, op.frame); if (m.picture && m.picture.kind === 'refined') { if (m.refinedAt === undefined) m.refinedAt = m.frame } else m.picture = { image_job_id: s.image_job_id, path: s.path, sha256: s.sha256, kind: 'still' }; m.still = s; m.frame = op.frame },
    rename_mark: (doc, op) => { mark(doc, op.mark_id).label = op.label },
    remove_mark: (doc, op) => { mark(doc, op.mark_id); doc.marks = doc.marks.filter(m => m.mark_id !== op.mark_id) },
    bind_picture: (doc, op) => { const m = mark(doc, op.mark_id); m.picture = { image_job_id: op.image_job_id, path: 'C:/refined/' + op.image_job_id + '.png', sha256: sha(op.image_job_id), kind: 'refined' }; m.refinedAt = m.frame },
    unbind_picture: (doc, op) => { const m = mark(doc, op.mark_id); m.picture = { image_job_id: m.still.image_job_id, path: m.still.path, sha256: m.still.sha256, kind: 'still' }; delete m.refinedAt },
    // As the backend's check_step: exactly the eight scalar keys, and the prompt must contain text.
    set_step: (doc, op) => {
      const keys = ['aspect_ratio', 'duration_seconds', 'megapixels', 'prompt', 'sampler_name', 'scheduler', 'seed', 'steps']
      if (!op.args || JSON.stringify(Object.keys(op.args).sort()) !== JSON.stringify(keys)) throw ['invalid_step_args', 'step args are exactly ' + keys.join(', ')]
      if (typeof op.args.prompt !== 'string' || !op.args.prompt.trim()) throw ['invalid_step_args', 'prompt must contain text']
      doc.step = { target_id: op.target_id, args: clone(op.args) }
    }
  }
  const mark = (doc, id) => { const m = doc.marks.find(x => x.mark_id === id); if (!m) throw ['mark_unknown', 'No mark ' + id]; return m }
  window.__chSeed = (doc) => { C.chains[doc.chain_id] = doc; return doc }
  window.fakeRest = async (url, opts = {}) => {
    const body = opts.body || {}
    if (url === '/generation/video-steps') { C.calls.push({ url }); return { steps: clone(C.steps) } }
    if (url === '/media/frame' && C.guidePaths && C.guidePaths.includes(body.path)) { C.frames.push({ frame: body.frame, width: body.width }); const c = document.createElement('canvas'); c.width = 48; c.height = 27; const g = c.getContext('2d'); g.fillStyle = 'hsl(' + (body.frame * 2 % 360) + ',60%,45%)'; g.fillRect(0, 0, 48, 27); return { path: body.path, frame: body.frame, fps: body.fps, width: 48, media_time: body.frame / 24, data_url: c.toDataURL('image/jpeg') } }
    if (url === '/projects/metadata' && opts.method === 'PUT') { C.meta = (C.meta || 1) + 1; return { revision: C.meta } }
    if (url === '/projects/timeline/footage/add') { C.footage.push(clone(body)); return { footage: body.paths.map(p => ({ ref: 'file:' + sha(p), name: p.split('/').pop(), kind: 'video', frames: 144, rate: { num: 24, den: 1 } })), errors: [] } }
    if (!url.startsWith('/projects/chain/')) return base(url, opts)
    C.calls.push({ url, body: clone(body) })
    const pid = body.project_ref && body.project_ref.project_id
    if (url === '/projects/chain/list') return { chains: Object.values(C.chains).filter(d => d.project_id === pid).map(d => ({ chain_id: d.chain_id, shot_id: d.shot_id, label: d.label, revision: d.revision, marks: d.marks.length, takes: d.takes.length, stale: status(d).stale.length > 0 })) }
    if (url === '/projects/chain/read') { const d = C.chains[body.chain_id]; return d ? { ...pub(d), status: status(d) } : fail('chain_unknown', 'No chain ' + body.chain_id) }
    if (url === '/projects/chain/apply') {
      C.applies.push(clone(body))
      let doc = body.chain_id ? C.chains[body.chain_id] : null
      if (body.chain_id && !doc) return fail('chain_unknown', 'No chain')
      if (!doc && !(body.ops[0] && body.ops[0].op === 'create')) return fail('invalid_chain', 'A new chain starts with create')
      if (doc && body.expected_revision !== doc.revision) return fail('chain_conflict', 'The chain is at revision ' + doc.revision)
      if (C.hold) await new Promise(r => { C.release = r })
      C.seq += 1
      const next = doc ? clone(doc) : { schema: 'studio.shot-chain/1', chain_id: 'ch-' + hex(C.seq, 8), project_id: pid, shot_id: null, label: '', revision: 0, updated_at: '', by: 'artist', guide: null, marks: [], step: { target_id: 'minimax-h3-references-v1', args: {} }, takes: [] }
      try { for (const op of body.ops) { if (!OPS[op.op]) throw ['invalid_chain', 'Unknown op ' + op.op]; OPS[op.op](next, op) } } catch (e) { return Array.isArray(e) ? fail(e[0], e[1]) : fail('invalid_chain', String(e)) }
      next.revision += 1; next.updated_at = '2026-10-24T12:00:0' + (next.revision % 10) + 'Z'; next.by = body.by || 'hermes'
      C.chains[next.chain_id] = next
      return answer(next)
    }
    if (url === '/projects/chain/shoot') {
      const doc = C.chains[body.chain_id]
      C.shoots.push(clone(body))
      if (!doc) return fail('chain_unknown', 'No chain')
      const st = status(doc)
      if (!st.ready) return { error: { code: 'not_supported', message: st.reasons[0], reasons: st.reasons } }
      // The backend's own support check (§1b) can still refuse a ready chain: its reasons come back.
      if (C.refuseShoot) return { error: { code: 'not_supported', message: C.refuseShoot, reasons: [C.refuseShoot] } }
      const id = 'studio:' + hex(0xc0de0000 + C.shoots.length, 32)
      const S = window.__fake
      if (S) S.shootJobs[id] = { polls: 0, fail: false, prompt: (doc.step.args && doc.step.args.prompt) || '', createdAt: Date.now() / 1000, finishedAt: null, state: 'running', error: null }
      doc.takes.push({ studio_job_id: id, inputs_sha256: inputs(doc), made_at: '2026-10-24T12:00:00Z', camera: null, snap: snap(doc) })
      doc.revision += 1
      return { revision: doc.revision, studio_job_id: id, inputs_sha256: inputs(doc) }
    }
    if (url === '/projects/chain/measure') {
      const doc = C.chains[body.chain_id]
      C.measures.push(clone(body))
      const take = doc && doc.takes.find(t => t.studio_job_id === body.studio_job_id)
      if (!take) return fail('take_unknown', 'No such take')
      take.camera = clone(C.camera)
      return { camera: clone(C.camera) }
    }
    return fail('invalid_chain', 'not faked: ' + url)
  }
  C.camera = { schema: 'studio.camera-flow/1', guide: { zoom: 1.32, tx: -84, ty: 6, rot_deg: 1.2, inliers: 0.81 }, take: { zoom: 1.14, tx: -61, ty: 2, rot_deg: 0.3, inliers: 0.77 },
    transfer: { zoom: 0.45, tx: 0.73, ty: null, rot_deg: null }, note: 'the take keeps 45 % of the guide’s push-in and 73 % of its pan' }
  return true
}

module.exports = { CHAIN_FAKE }
