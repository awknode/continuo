// Lane w24-rest HER-016: the reference strip's verbs, one implementation for the hand (ImageTargetMedia) and Hermes
// (image bridge add_reference / remove_reference). Same limits: the slot's max, kept pictures of this project only,
// a picture once per slot, a role the slot offers. Each verb returns { ok, rows } or { ok: false, code, why }.

const defaultRole = slot => (slot.roles.includes('reference') ? 'reference' : slot.roles[0])

function refSlot(descriptor, slotId) {
  const slots = (descriptor && descriptor.media_roles) || []
  return slotId ? slots.find(s => s.id === slotId) || null : slots[0] || null
}

function addReference(rows, slot, jobId, role, keptRows) {
  if (!slot) return { ok: false, code: 'image_refs_none', why: 'This model takes no references.' }
  if (rows.length >= slot.max) return { ok: false, code: 'image_refs_full', why: `${slot.label} holds ${slot.max}.` }
  if (!keptRows.some(r => r.jobId === jobId)) return { ok: false, code: 'image_refs_not_kept', why: 'Only a kept picture of this project can be a reference.' }
  if (rows.some(r => r.image_producer_job_id === jobId)) return { ok: false, code: 'image_refs_duplicate', why: 'That picture is already a reference.' }
  const pick = role || defaultRole(slot)
  if (!slot.roles.includes(pick)) return { ok: false, code: 'image_refs_role_invalid', why: `Roles: ${slot.roles.join(', ')}.` }
  return { ok: true, rows: [...rows, { image_producer_job_id: jobId, role: pick }] }
}

function removeReference(rows, index) {
  if (!Number.isInteger(index) || index < 0 || index >= rows.length) return { ok: false, code: 'image_refs_index_invalid', why: rows.length ? `References are 1–${rows.length}.` : 'There are no references.' }
  return { ok: true, rows: rows.filter((_, i) => i !== index) }
}

// What Hermes reads: the strip per slot, in order, with the slot's limit.
function referencesSnapshot(descriptor, media) {
  const slots = (descriptor && descriptor.media_roles) || []
  return slots.map(s => ({ slot: s.id, max: s.max, roles: [...s.roles], items: (media[s.id] || []).map(r => ({ job_id: r.image_producer_job_id, role: r.role })) }))
}

export { addReference, defaultRole, referencesSnapshot, refSlot, removeReference }
