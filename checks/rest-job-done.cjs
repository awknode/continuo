'use strict'
// Lane w24-rest (Jobs timing): a finished Jobs row says how long the job took. Seen in use: "Create subtitles
// from audio" (59 s real) read "Done · in 1 sec." (a relative date of a finish time a second ahead of the window's clock).
// node checks/rest-job-done.cjs [plugin.js]   reads the BUILT bundle's Jobs row status code.
const fs = require('fs')
const path = require('path')
const bundle = fs.readFileSync(path.resolve(process.argv[2] || path.join(__dirname, '..', 'desktop', 'film-suite', 'plugin.js')), 'utf8')
let pass = 0, fail = 0
const step = (ok, what) => { ok ? pass++ : fail++; console.log(`${ok ? 'ok' : 'FAIL'}: ${what}`) }
const grab = name => { const a = bundle.indexOf(`function ${name}(`); if (a < 0) return null; let d = 0, i = bundle.indexOf('{', a); for (; i < bundle.length; i++) { if (bundle[i] === '{') d++; else if (bundle[i] === '}' && --d === 0) break } return bundle.slice(a, i + 1) }
const relative = (t, now) => { const s = Math.round((t - now) / 1000); return s > 0 ? `in ${s} sec.` : `${-s} sec. ago` }
const clock = grab('elapsedClock')
// The status line as the row builds it: the head's helper, or the base's inline expression.
const helper = grab('jobDoneText')
const done = helper ? new Function('relativeTime', `${clock}; ${helper}; return (job, now) => jobDoneText(job, now, relativeTime)`)(relative)
  : (job, now) => (job.finishedAt ? `Done · ${relative(job.finishedAt, now)}` : 'Done')
const now = 1_800_000_000_000
const sub = { startedAt: now - 58_000, createdAt: now - 59_000, finishedAt: now + 900 }
const t = done(sub, now)
step(/^Done · took 0:59$/.test(t), `a 59 s job (finish 0.9 s ahead of this clock) reads its length: "${t}"`)
const noStart = done({ finishedAt: now + 900 }, now)
step(!/^Done · in /.test(noStart), `without a start time the row never says the job finishes in the future: "${noStart}"`)
console.log(`w24-rest-job-done: PASS=${pass} FAIL=${fail}`)
process.exit(fail ? 1 : 0)
