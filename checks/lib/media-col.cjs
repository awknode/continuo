'use strict'
// The Media column's controls (lane w39-p2-chrome; the artist's design, notes 1 and 2): ONE column toggle in
// the bottom bar (data-testid media-col-show, aria-pressed = the column is shown), present whether the column is shown or
// hidden, and ONE library button (film-suite-media-tab); the key G also opens the library with the column's filter and
// selection. The column head is Media · Filter (the drawer adds Close, Esc). Every check reaches these through here.
const COL_TOGGLE = '[data-testid="media-col-show"]'
// Present only while the column is hidden: a click shows it (the old Show button's selector meaning).
const SHOW_COL = COL_TOGGLE + '[aria-pressed="false"]'
// Present only while the column is shown: a click hides it (was the head's media-col-hide).
const HIDE_COL = COL_TOGGLE + '[aria-pressed="true"]'
const LIBRARY = '[data-testid="film-suite-media-tab"]'

// G = the column's own "open the library" (was the head's media-col-enlarge): same filter and selection. A focused field
// would take the key as text, so it is left first.
async function openLibrary(page) {
  await page.evaluate(() => { const a = document.activeElement; if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) a.blur() })
  await page.keyboard.press('g')
}

module.exports = { COL_TOGGLE, SHOW_COL, HIDE_COL, LIBRARY, openLibrary }
