// fs-music5: the detected beats per bar the meter evidence states (the same
// value musicTimingMeterEvidenceStatement words as "Detected: N beats per bar"),
// so the inspector can show what "Use detected" means in its fields.
function musicTimingDetectedBeatsPerBar(evidenceMeter) {
  const family = evidenceMeter && typeof evidenceMeter === 'object' && !Array.isArray(evidenceMeter) ? evidenceMeter : null
  for (const candidate of family && Array.isArray(family.candidates) ? family.candidates : []) {
    const n = candidate && typeof candidate === 'object' ? candidate.beats_per_bar : null
    if (Number.isInteger(n) && n >= 1) return n
  }
  const legacy = family && family.legacy_selected && typeof family.legacy_selected === 'object' ? family.legacy_selected.beats_per_bar : null
  return Number.isInteger(legacy) && legacy >= 1 ? legacy : null
}

export { musicTimingDetectedBeatsPerBar };
