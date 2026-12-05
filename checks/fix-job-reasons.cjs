'use strict'
// w28-fix item 3 (IMG-220): a failed run that ran out of memory names the model it could not load and the way out,
// the same line in the Jobs row, the Media tile and the Image stage (shared/jobs/job-state.js failureLine). Usage:
//   node checks/fix-job-reasons.cjs   (reads the source module; no bundle needed)
const fs = require('fs'), path = require('path'), vm = require('vm')
const src = fs.readFileSync(path.join(__dirname, '..', 'desktop', 'film-suite', 'src', 'shared', 'jobs', 'job-state.js'), 'utf8')
const body = src.replace(/^export \{[^}]*\};?\s*$/gm, '') + '\n;globalThis.__out = { failureLine, failureRemedy }'
const ctx = {}; vm.createContext(ctx); vm.runInContext(body, ctx)
const { failureLine } = ctx.__out
let bad = 0
const step = (ok, text) => { console.log((ok ? 'ok: ' : 'FAIL: ') + text); if (!ok) bad += 1 }
const named = failureLine('out_of_memory', { modelLabel: 'P-H3-Image' })
step(named === 'Not enough memory to load P-H3-Image; other work holds it.', `out_of_memory with a model names it: "${named}"`)
step(failureLine('out_of_memory', {}) === 'Not enough memory.', 'out_of_memory without a model keeps the short line')
step(failureLine('out_of_memory') === 'Not enough memory.', 'out_of_memory without a job keeps the short line')
console.log(bad ? `w28-fix-job-reasons: ${bad} FAILED` : 'w28-fix-job-reasons: all passed')
process.exit(bad ? 1 : 0)
