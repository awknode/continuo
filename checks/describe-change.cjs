'use strict'
// Lane w39-p2-detail2 item 4 (rule 5: a count says what it counts): describeChange named a clip that a freeze cut into
// pieces as two "added" lines with the same label ("Lighthouse beam added on V1" twice, first pass's table). One line now.
// node checks/describe-change.cjs [plugin.js]   reads the BUILT bundle.
const fs = require('fs')
const path = require('path')
const bundle = fs.readFileSync(path.resolve(process.argv[2] || path.join(__dirname, '..', 'desktop', 'film-suite', 'plugin.js')), 'utf8')
let pass = 0, fail = 0
const step = (ok, what) => { ok ? pass++ : fail++; console.log(`${ok ? 'ok' : 'FAIL'}: ${what}`) }
// The Cut's describeChange (beforeModel, afterModel); the bundler may number it (Video has its own describeChange).
const grab = () => { const m = /function (describeChange\d*)\(beforeModel, afterModel\) \{/.exec(bundle); if (!m) return null; const a = m.index; let d = 0, i = bundle.indexOf('{', a); for (; i < bundle.length; i++) { if (bundle[i] === '{') d++; else if (bundle[i] === '}' && --d === 0) break } return { name: m[1], body: bundle.slice(a, i + 1) } }
const src = grab()
step(Boolean(src), 'the bundle holds describeChange')
if (src) {
  const describeChange = new Function(`${src.body}; return ${src.name}`)()
  const clip = (id, label, start, duration, extra = {}) => ({ type: 'clip', id, label, start, duration, ref: 'r-' + label, sourceIn: 0, enabled: true, ...extra })
  const model = items => ({ cutEnd: 300, tracks: [{ id: 'V1', items }] })
  // A freeze in the middle of "Lighthouse beam": the clip keeps its id (head), two new pieces carry its label.
  const before = model([clip('a', 'Harbour, wide', 0, 96), clip('b', 'Lighthouse beam', 96, 72)])
  const after = model([clip('a', 'Harbour, wide', 0, 96), clip('b', 'Lighthouse beam', 96, 30), clip('c', 'Lighthouse beam', 126, 12, { sourceIn: 30 }), clip('d', 'Lighthouse beam', 138, 42, { sourceIn: 30 })])
  const d = describeChange(before, after)
  const same = d.lines.filter(l => /^Lighthouse beam (added|split)/.test(l))
  step(same.length === 1 && same[0] === 'Lighthouse beam split into 3 pieces on V1', `a clip split by a freeze is one line that names the pieces ${JSON.stringify(d.lines)}`)
  step(d.ids.has('c') && d.ids.has('d'), 'both new pieces stay marked as changed on the timeline')
  // A new clip is still named once; two new clips with one new label are counted with their unit.
  const d2 = describeChange(before, model([...before.tracks[0].items, clip('e', 'Ferryman', 168, 24)]))
  step(JSON.stringify(d2.lines) === '["Ferryman added on V1"]', `one new clip: "Ferryman added on V1" ${JSON.stringify(d2.lines)}`)
  const d3 = describeChange(before, model([...before.tracks[0].items, clip('e', 'Ferryman', 168, 24), clip('f', 'Ferryman', 192, 24)]))
  step(JSON.stringify(d3.lines) === '["Ferryman added 2 times on V1"]', `two new clips with one label: one line with its count ${JSON.stringify(d3.lines)}`)
}
console.log(`w39-describe-change: PASS=${pass} FAIL=${fail}`)
process.exit(fail ? 1 : 0)
