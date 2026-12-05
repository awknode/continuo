'use strict'
// Media column day groups across a DST change (gate118: MediaColumn went red on 26 Oct 2026, the day after the
// clocks went back in Europe/Berlin). "Yesterday" is the calendar day before, not "today - 24 h": on a 25-hour
// day that cut-off is 01:00, so yesterday 00:00-00:59 fell into "Oct 25"; after a 23-hour day it reached into
// the day before yesterday.  node checks/media-day-label.cjs [plugin.js] [older file]   (runs the source function, TZ fixed)
process.env.TZ = 'Europe/Berlin'
const path = require('path')
const fs = require('fs')
const SRC = path.join(__dirname, '..', 'desktop', 'film-suite', 'src', 'media', 'column', 'day-label.js')
let pass = 0, fail = 0
const step = (ok, what) => { ok ? pass++ : fail++; console.log(`${ok ? 'ok' : 'FAIL'}: ${what}`) }
;(async () => {
  // [file]: an older copy of the function to counter-check (a day-label.js, or the old media-column-model.js text)
  const file = process.argv[3] ? path.resolve(process.argv[3]) : SRC
  let text = fs.readFileSync(file, 'utf8')
  if (!/export function dayLabel/.test(text)) { // old layout: dayLabel lived inside media-column-model.js
    const a = text.indexOf('const dayStart = ms =>'), b = text.indexOf('\n}\n', text.indexOf('function dayLabel')) + 3
    text = text.slice(a, b).replace('function dayLabel', 'export function dayLabel')
  }
  const mod = { exports: {} }; new Function('module', 'exports', text.replace(/export function dayLabel/, 'exports.dayLabel = function dayLabel'))(mod, mod.exports)
  const { dayLabel } = mod.exports
  if (typeof dayLabel !== 'function') throw new Error('dayLabel is not exported')
  const at = (y, mo, d, h, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime()
  const cases = [
    // after the 25-hour day (clocks back at 03:00 on 25 Oct 2026)
    [at(2026, 10, 26, 0, 30), at(2026, 10, 25, 0, 30), 'Yesterday', 'after DST end: yesterday 00:30 is Yesterday'],
    [at(2026, 10, 26, 0, 30), at(2026, 10, 25, 12), 'Yesterday', 'after DST end: yesterday noon is Yesterday'],
    [at(2026, 10, 26, 0, 30), at(2026, 10, 24, 23, 30), 'Oct 24', 'after DST end: the day before yesterday 23:30 is its date'],
    // after the 23-hour day (clocks forward on 29 Mar 2026)
    [at(2026, 3, 30, 12), at(2026, 3, 29, 0, 30), 'Yesterday', 'after DST start: yesterday 00:30 is Yesterday'],
    [at(2026, 3, 30, 12), at(2026, 3, 28, 23, 30), 'Mar 28', 'after DST start: the day before yesterday 23:30 is its date, not Yesterday'],
    // plain days
    [at(2026, 6, 10, 9), at(2026, 6, 10, 0, 1), 'Today', 'a normal day: this morning is Today'],
    [at(2026, 6, 10, 9), at(2026, 6, 9, 0, 0), 'Yesterday', 'a normal day: yesterday 00:00 is Yesterday'],
    [at(2026, 6, 10, 9), at(2026, 6, 8, 23, 59), 'Jun 8', 'a normal day: two days ago is its date'],
  ]
  for (const [now, ms, want, what] of cases) { const got = dayLabel(ms, now); step(got === want, `${what} (${got})`) }
  console.log(`media-day-label: PASS=${pass} FAIL=${fail}`)
  process.exit(fail ? 1 : 0)
})().catch(e => { console.error(e); process.exit(1) })
