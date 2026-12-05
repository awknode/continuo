// The shot vocabulary of the planning layer (lane w20-plan item 5): the same codes the backend's
// dashboard/planning/shot_plan.py VOCABULARY accepts (it refuses any other code). StudioBinder's shot list and
// ShotDeck's terms; maintainer fixes: MCS = Medium Close Shot, Full Shot exists, Drone is equipment, lens choices
// 18/24/35/50/85/135 mm plus a custom value. Menus show the code first, then the name.
const SHOT_VOCAB = {
  size: [['ECU', 'Extreme Close-up'], ['CU', 'Close-up'], ['MCU', 'Medium Close-up'], ['MCS', 'Medium Close Shot'], ['MS', 'Medium Shot'],
    ['MWS', 'Medium Wide Shot'], ['FS', 'Full Shot'], ['WS', 'Wide Shot'], ['EWS', 'Extreme Wide Shot'], ['INSERT', 'Insert']],
  // w20-plan2 A3 (owner review): the field reads Framing: Single, Two shot, Over the shoulder, POV, Insert, Cutaway, Group.
  type: [['single', 'Single'], ['two_shot', 'Two shot'], ['ots', 'Over the shoulder'], ['pov', 'POV'], ['insert', 'Insert'], ['cutaway', 'Cutaway'], ['group', 'Group']],
  angle: [['eye', 'Eye level'], ['high', 'High'], ['low', 'Low'], ['overhead', 'Overhead'], ['dutch', 'Dutch'], ['ground', 'Ground']],
  move: [['static', 'Static'], ['pan', 'Pan'], ['tilt', 'Tilt'], ['dolly_in', 'Dolly in'], ['dolly_out', 'Dolly out'], ['truck', 'Truck'], ['pedestal', 'Pedestal'],
    ['crane', 'Crane'], ['arc', 'Arc'], ['zoom', 'Zoom'], ['handheld', 'Handheld']],
  equipment: [['tripod', 'Tripod'], ['dolly', 'Dolly'], ['slider', 'Slider'], ['crane', 'Crane/Jib'], ['steadicam', 'Steadicam'], ['gimbal', 'Gimbal'], ['drone', 'Drone'], ['handheld_rig', 'Handheld rig']]
}
const SHOT_LENSES = [18, 24, 35, 50, 85, 135]
const SHOT_ROLES = [['storyboard', 'Storyboard'], ['keyframe', 'Keyframe'], ['reference', 'Reference'], ['previz', 'Previz']]
const SHOT_FIELDS = [['size', 'Size'], ['type', 'Framing'], ['angle', 'Angle'], ['move', 'Movement'], ['equipment', 'Equipment']]

/** The display word of a code ("dolly_in" -> "Dolly in"; sizes stay codes: "MCS"). */
function codeWord(field, code) {
  const row = (SHOT_VOCAB[field] || []).find(r => r[0] === code)
  if (!row) return ''
  return field === 'size' ? (code === 'INSERT' ? 'Insert' : code) : row[1]
}
/** "2.5 s" / "6 s" (tabular in the card). */
function durText(dur) {
  if (typeof dur !== 'number' || !(dur > 0)) return ''
  return `${Number(dur.toFixed(2))} s`
}
/** The card line after the number: Size · Movement · Duration, unset parts left out (board panel 2). */
function shotCodes(details) {
  const d = details || {}
  return [codeWord('size', d.size), codeWord('move', d.move), durText(d.dur)].filter(Boolean).join(' · ')
}

export { SHOT_FIELDS, SHOT_LENSES, SHOT_ROLES, SHOT_VOCAB, codeWord, durText, shotCodes }
