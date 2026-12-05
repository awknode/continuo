// Image Box (board E19): boxes with an intent on the picture in Edit. Pure data helpers: the box
// list, what /image/edit/capabilities offers per family, the prompt references (<id>) and the
// request bodies of /image/edit (operation "box"), /image/box/prompt and /image/box/find.
// No model names live here: the families, their labels, the method and `move` come from the backend.

export const BOX_INTENTS = ['add', 'change', 'move', 'keep', 'remove']
export const BOX_INTENT_LABEL = { add: 'Add', change: 'Change', move: 'Move', keep: 'Keep', remove: 'Remove' }
export const BOX_INTENT_TITLE = {
  add: 'Add: new content in the box (describe it)',
  change: 'Change: what is in the box becomes what you describe',
  move: 'Move: carry what is in the box to a new place',
  keep: 'Keep: what is in the box stays as it is',
  remove: 'Remove: take it out and fill with the background'
}
export const BOX_MAX = 16
export const BOX_DESC_MAX = 160
const MASK_OP = { remove: 'remove', add: 'fill', change: 'replace' }
// Owner decision (w3): FLUX.3 Klein for Remove / Keep / Change, FLUX.2 Klein for Add, where offered.
const PREFER_NATIVE = 'flux3-klein'
const PREFER_ADD = 'flux2-klein'

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))

/** The families that take boxes, in the backend's order: [{ id, label, native, move, intents, variantsMax }]. */
export function boxFamilies(caps) {
  const fams = caps && Array.isArray(caps.families) ? caps.families : []
  const out = [], seen = new Set()
  for (const f of fams) {
    if (!f || typeof f.family !== 'string' || seen.has(f.family)) continue
    const box = f.operations && f.operations.box
    if (!box || !box.available) continue
    seen.add(f.family)
    const native = box.method === 'native_boxes'
    const ops = f.operations || {}
    const intents = BOX_INTENTS.filter(i => i === 'move' ? box.move === true : i === 'keep' ? true : native ? true : Boolean(ops[MASK_OP[i]] && ops[MASK_OP[i]].available))
    out.push({ target: typeof box.target_id === 'string' ? box.target_id : '', method: typeof box.method === 'string' ? box.method : '', id: f.family, label: typeof f.label === 'string' && f.label ? f.label.replace(/ Edit$/, '') : f.family, native, move: box.move === true, intents, variantsMax: Number.isInteger(box.variants_max) ? clamp(box.variants_max, 1, 4) : 4 })
  }
  return out
}

/** The intents the option bar offers: every intent some box family answers (Move only where `move: true`). */
export function boxIntentsOffered(families) {
  return BOX_INTENTS.filter(i => families.some(f => f.intents.includes(i)))
}

/** Can this family run these boxes? '' or the reason. */
export function boxFamilyWhy(family, boxes) {
  if (!family) return 'No edit model takes boxes'
  const bad = boxes.find(b => !family.intents.includes(b.intent))
  if (bad) return `${BOX_INTENT_LABEL[bad.intent]} is not available for ${family.label}`
  if (!family.native) {
    const changing = new Set(boxes.filter(b => b.intent !== 'keep').map(b => b.intent))
    if (changing.size > 1) return `${family.label} edits through one mask: more than one intent besides Keep`
    if (!changing.size) return 'Keep boxes alone change nothing'
  }
  return ''
}

/** The default model for these boxes (owner decision), else the first family that can run them. */
export function boxDefaultFamily(families, boxes) {
  const ok = f => f && !boxFamilyWhy(f, boxes)
  const find = id => families.find(f => f.id === id)
  const changing = boxes.filter(b => b.intent !== 'keep')
  const allAdd = changing.length > 0 && changing.every(b => b.intent === 'add')
  if (allAdd && ok(find(PREFER_ADD))) return find(PREFER_ADD)
  if (ok(find(PREFER_NATIVE))) return find(PREFER_NATIVE)
  return families.find(ok) || find(PREFER_NATIVE) || families[0] || null
}

const ID_RE = /^[A-Za-z_][A-Za-z0-9_]{0,31}$/
/** A prompt id from a description: "lighthouse tower" -> "tower" (the last word), unique in the list. */
export function boxIdFrom(desc, taken, fallback) {
  const words = String(desc || '').toLowerCase().replace(/[^a-z0-9_ ]+/g, ' ').split(/\s+/).filter(Boolean)
  let base = words.length ? words[words.length - 1].replace(/^[0-9]+/, '') : ''
  if (!base || !ID_RE.test(base)) base = fallback
  base = base.slice(0, 28)
  let id = base, n = 2
  while (taken.has(id)) id = `${base}_${n++}`
  return id
}

/** A new box at [x, y, w, h] picture px (whole, at least 2 x 2, on the picture). */
export function boxNew(list, rect, intent, size, desc = '') {
  const taken = new Set(list.map(b => b.id))
  const n = list.length + 1
  const id = desc ? boxIdFrom(desc, taken, `box${n}`) : boxIdFrom('', taken, `box${n}`)
  const b = { id, intent, desc: String(desc || '').slice(0, BOX_DESC_MAX), bbox: boxClamp(rect, size) }
  if (intent === 'move') b.target_bbox = boxMoveTarget(b.bbox, size)
  return b
}

export function boxClamp(rect, size) {
  let [x, y, w, h] = rect.map(v => Math.round(v))
  if (w < 0) { x += w; w = -w }
  if (h < 0) { y += h; h = -h }
  x = clamp(x, 0, size.w - 2); y = clamp(y, 0, size.h - 2)
  w = clamp(w, 2, size.w - x); h = clamp(h, 2, size.h - y)
  return [x, y, w, h]
}

export function boxMoveTarget(bbox, size) {
  const [x, y, w, h] = bbox
  const dx = x + w * 1.25 + w <= size.w ? Math.round(w * 1.25) : -Math.round(w * 1.25)
  return boxClamp([x + dx, y, w, h], size)
}

/** Patch one box; a description sets the id once while the prompt does not name the old one. */
export function boxPatch(list, id, patch, size, prompt = '') {
  return list.map(b => {
    if (b.id !== id) return b
    const next = { ...b, ...patch }
    if (patch.bbox) next.bbox = boxClamp(patch.bbox, size)
    if (patch.intent && patch.intent !== b.intent) {
      if (patch.intent === 'move') next.target_bbox = b.target_bbox || boxMoveTarget(next.bbox, size)
      else delete next.target_bbox
    }
    if (patch.target_bbox) next.target_bbox = boxClamp(patch.target_bbox, size)
    if (typeof patch.desc === 'string') {
      next.desc = patch.desc.replace(/[\u0000-\u001f]+/g, ' ').slice(0, BOX_DESC_MAX)
      if (/^box[0-9]+$/.test(b.id) && !prompt.includes(`<${b.id}>`) && next.desc.trim()) next.id = boxIdFrom(next.desc, new Set(list.filter(x => x !== b).map(x => x.id)), b.id)
    }
    return next
  })
}

/** The references in a prompt: [{ s, e, id, n }] for every <id> of a box in the list. */
export function boxRefs(text, list) {
  const out = []
  const re = /<([A-Za-z_][A-Za-z0-9_]{0,31})>/g
  let m
  while ((m = re.exec(text))) {
    const n = list.findIndex(b => b.id === m[1])
    if (n >= 0) out.push({ s: m.index, e: m.index + m[0].length, id: m[1], n: n + 1 })
  }
  return out
}

/** A box as the backend takes it ({id, intent, desc, bbox, target_bbox?}). */
export const boxWire = b => ({ id: b.id, intent: b.intent, desc: String(b.desc || '').trim(), bbox: b.bbox.slice(), ...(b.intent === 'move' && b.target_bbox ? { target_bbox: b.target_bbox.slice() } : {}) })

/** Why the boxes cannot run yet ('' when they can). */
export function boxRunWhy(list, family) {
  if (!list.length) return 'No box drawn'
  const need = list.find(b => (b.intent === 'add' || b.intent === 'change') && !String(b.desc || '').trim())
  if (need) return `Box ${list.indexOf(need) + 1}: no description`
  return boxFamilyWhy(family, list)
}

export function boxPromptBody(size, prompt, list, family) {
  return { schema: 'studio.image-box-prompt/1', width: size.w, height: size.h, prompt: String(prompt || '').slice(0, 2000), boxes: list.map(boxWire), ...(family ? { model: { family: family.id } } : {}) }
}

export function boxFindBody(scope, jobId, query) {
  return { schema: 'studio.image-box-find/1', owner_scope: scope, source: { image_producer_job_id: jobId }, query: String(query).trim().slice(0, 120), wait_ms: 20000 }
}

/** The one-line summary of the boxes for the inspector header. */
export const boxSummary = list => (list.length ? list.map((b, i) => `${i + 1} ${BOX_INTENT_LABEL[b.intent]}`).join(' · ') : 'none')
