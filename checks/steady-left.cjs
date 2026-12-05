'use strict'
// Lane w39-p2-detail2 (Deliver, maintainer note 15): the Render queue row's time left is
// measured or not shown. Shown only once progress has moved in two consecutive polls (before: elapsed time); once shown it
// never jumps back up while a stage holds its percentage. Base evidence: 0:05 -> 0:08 at 49 % (w39-p2-detail REPORT item 3).
// node checks/steady-left.cjs [plugin.js]   reads the BUILT bundle.
const fs = require('fs')
const path = require('path')
const bundle = fs.readFileSync(path.resolve(process.argv[2] || path.join(__dirname, '..', 'desktop', 'film-suite', 'plugin.js')), 'utf8')
let pass = 0, fail = 0
const step = (ok, what) => { ok ? pass++ : fail++; console.log(`${ok ? 'ok' : 'FAIL'}: ${what}`) }
const grab = name => { const a = bundle.indexOf(`function ${name}(`); if (a < 0) return null; let d = 0, i = bundle.indexOf('{', a); for (; i < bundle.length; i++) { if (bundle[i] === '{') d++; else if (bundle[i] === '}' && --d === 0) break } return bundle.slice(a, i + 1) }
const src = ['leftMs', 'steadyLeft'].map(grab)
step(src.every(Boolean), 'the bundle holds leftMs and steadyLeft')
if (src.every(Boolean)) {
  const steadyLeft = new Function('PROGRESS_MIN', `${src.join('\n')}; return steadyLeft`)(0.05)
  // Polls of the base run: 0 %, 6 %, 6 %, 30 %, 49 %, 49 %, 49 %, 75 %, 98 %; elapsed grows by 1 s per poll.
  const polls = [0, 0.06, 0.06, 0.30, 0.49, 0.49, 0.49, 0.75, 0.98]
  let st = null
  const out = polls.map((p, i) => (st = steadyLeft(st, p, (i + 1) * 1000)).left)
  step(out[0] === null && out[1] === null && out[2] === null && out[3] === null, `no time left before two moves in a row (0 %, 6 %, 6 %, 30 %): ${JSON.stringify(out.slice(0, 4))}`)
  step(out[4] !== null, `after 6 % -> 30 % -> 49 % the time left is shown (${out[4]} ms)`)
  const shown = out.slice(4)
  step(shown.every((v, i) => v !== null && (i === 0 || v <= shown[i - 1])), `once shown it never goes back up while 49 % holds: ${JSON.stringify(shown.map(v => Math.round(v)))}`)
  const fresh = steadyLeft(null, 0.5, 4000)
  step(fresh.left === null, 'a job seen first at 50 % shows no guess on its first poll')
}
console.log(`w39-steady-left: PASS=${pass} FAIL=${fail}`)
process.exit(fail ? 1 : 0)
