'use strict'
// Lane w24-rest (Deliver QC d): the Jobs chip's total and the Render queue row's "left" come from one estimate.
// Maintainer report: the chip read "Export Film · 0:08 / ~6:34" while the row said "about 0:04 left" for a ~12 s export
// (the chip took the median of earlier export runs, which include their queue wait).
// node checks/rest-job-estimate.cjs [plugin.js]   reads the BUILT bundle: the chip's summary function.
const fs = require('fs')
const path = require('path')
const bundle = fs.readFileSync(path.resolve(process.argv[2] || path.join(__dirname, '..', 'desktop', 'film-suite', 'plugin.js')), 'utf8')
let pass = 0, fail = 0
const step = (ok, what) => { ok ? pass++ : fail++; console.log(`${ok ? 'ok' : 'FAIL'}: ${what}`) }
const grab = name => { const a = bundle.indexOf(`function ${name}(`); if (a < 0) return null; let d = 0, i = bundle.indexOf('{', a); for (; i < bundle.length; i++) { if (bundle[i] === '{') d++; else if (bundle[i] === '}' && --d === 0) break } return bundle.slice(a, i + 1) }
// Changed by w26-gatefix: w25-imgfix (48e6f1ac, one estimate for chip/tile/pane) made jobsSummary call kindEstimateMs
// (rendered runs only for Image) instead of estimateMs; the slice takes that helper and its constant too, so the chip is
// measured with the estimate imgfix designed, not a stand-in.
const importTarget = (bundle.match(/IMAGE_IMPORT_TARGET_ID = ("[^"]*")/) || [])[1]
const src = [importTarget ? `const IMAGE_IMPORT_TARGET_ID = ${importTarget}` : null, ...['estimateMs', 'kindEstimateMs', 'jobsSummary', 'leftMs', 'totalMs'].map(grab)].filter(Boolean).join('\n')
const clock = ms => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }
const make = new Function('clock', 'filmSuiteFirstSeen', 'PROGRESS_MIN', `${src}; return jobsSummary`)
const jobsSummary = make(clock, new Map(), 0.05)
const now = 1_000_000
// Two earlier exports that waited 6+ minutes behind other jobs (their frame rows count from submit), one running now.
const jobs = [
  { jobId: 'a', module: 'export', state: 'done', startedAt: now - 900_000, finishedAt: now - 506_000 },
  { jobId: 'b', module: 'export', state: 'done', startedAt: now - 800_000, finishedAt: now - 406_000 },
  { jobId: 'c', module: 'export', state: 'running', startedAt: now - 8_000, progress: 0.66 },
]
const sum = jobsSummary(jobs, now)
const rowLeft = clock((8_000 * (1 - 0.66)) / 0.66)
step(sum.elapsed === '0:08' && sum.estimate === clock(8_000 / 0.66), `chip total follows the job's own pace: 0:08 / ~${sum.estimate} (row: about ${rowLeft} left)`)
const noProgress = jobsSummary([{ jobId: 'd', module: 'music', state: 'running', startedAt: now - 5_000 }, { jobId: 'e', module: 'music', state: 'done', startedAt: now - 70_000, finishedAt: now - 10_000 }], now)
step(noProgress.estimate === '1:00', `without progress the typical length of its kind stays (${noProgress.estimate})`)
console.log(`w24-rest-job-estimate: PASS=${pass} FAIL=${fail}`)
process.exit(fail ? 1 : 0)
