'use strict'
// Fixed clock zone and locale for every gate check (lane w8-gate, item 3).
// Node side: requiring this sets TZ for this process (Node re-reads TZ on assignment) and for every child it
// starts (Python fixture computations, the script backend), so local-day math in a check (setHours, getDate)
// is the same on any machine. Browser side: CONTEXT goes into every newContext()/newPage() of the harnesses
// (mount.cjs, the page-live runner), so the page's Date, Intl and toLocale* answer the same zone and locale.
// The machine's own clock, zone and locale must never decide a check.
const TIMEZONE = 'Europe/Berlin'
const LOCALE = 'en-US'
process.env.TZ = TIMEZONE
const CONTEXT = Object.freeze({ locale: LOCALE, timezoneId: TIMEZONE })
module.exports = { TIMEZONE, LOCALE, CONTEXT }
