'use strict'
// w45-s15 item 3 (MED-041, ship review REV-10 "0 of 0 results"): the Media column footer shows a count only when there is
// something; an empty column with nothing running prints nothing. Unit check of footCount()
// (desktop/film-suite/src/media/column/media-column.js), loaded from the source text.
//   node checks/media-foot-count.cjs [plugin.js] [older media-column.js]   (red-before: pass the base file)
const fs = require('fs')
const path = require('path')
const file = process.argv[3] ? path.resolve(process.argv[3]) : path.join(__dirname, '..', 'desktop', 'film-suite', 'src', 'media', 'column', 'media-column.js')
let pass = 0, fail = 0
const step = (ok, what) => { ok ? pass++ : fail++; console.log(`${ok ? 'ok' : 'FAIL'}: ${what}`) }
const text = fs.readFileSync(file, 'utf8')
const m = text.match(/\nfunction footCount\([\s\S]*?\n}\n/)
step(Boolean(m), 'footCount() exists in ' + path.basename(file))
if (m) {
  const footCount = new Function(m[0] + '\nreturn footCount')()
  const f = col => footCount({ unit: 'results', runningCount: 0, ...col }, 0)
  step(f({ count: 0, total: 0 }) === '', `empty column, nothing running: no count (got ${JSON.stringify(f({ count: 0, total: 0 }))})`)
  step(f({ count: 0, total: 0, unit: 'items' }) === '', `empty folder listing: no "0 items" (got ${JSON.stringify(f({ count: 0, total: 0, unit: 'items' }))})`)
  step(f({ count: 0, total: 0, runningCount: 1 }) === '1 running', `empty but one running: "1 running" only (got ${JSON.stringify(f({ count: 0, total: 0, runningCount: 1 }))})`)
  step(f({ count: 4, total: 9 }) === '4 of 9 results', `something shown: the count stays (got ${JSON.stringify(f({ count: 4, total: 9 }))})`)
  step(f({ count: 6, total: 6, unit: 'items', runningCount: 2 }) === '6 items · 2 running', `items and running (got ${JSON.stringify(f({ count: 6, total: 6, unit: 'items', runningCount: 2 }))})`)
}
console.log(`media-foot-count: ${pass + fail} steps, ${fail ? 'FAILED' : 'all passed'}`)
process.exit(fail ? 1 : 0)
