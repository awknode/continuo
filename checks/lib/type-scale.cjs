'use strict'
/*
 * One place for the suite's type floor (design pass, package 2, artist's choice).
 *
 *   BODY  12 px  = Hermes text-xs (.75rem): every text a user reads to decide or act.
 *   META  11 px  = Hermes PanelSectionLabel / SegmentedControl (.6875rem): badges, counts,
 *                  section labels, units - never a value the user reads to decide.
 *   TITLE 14 px  = Hermes text-sm (.875rem): view and dialog titles.
 *
 * Before this the checks asserted "at least 13 px" in ~60 places. They now read MIN_TEXT_PX
 * (Node side) or window.__typeFloor (browser side), so a future scale change touches one line.
 * The contrast half of those checks (AA 4.5:1) is unchanged.
 */
const MIN_TEXT_PX = 12
const META_TEXT_PX = 11
const TITLE_TEXT_PX = 14
const INIT_SCRIPT = `window.__typeFloor = ${MIN_TEXT_PX}; window.__typeMeta = ${META_TEXT_PX}; window.__typeTitle = ${TITLE_TEXT_PX};`
globalThis.__typeFloor = MIN_TEXT_PX
globalThis.__typeMeta = META_TEXT_PX
module.exports = { MIN_TEXT_PX, META_TEXT_PX, TITLE_TEXT_PX, INIT_SCRIPT }
