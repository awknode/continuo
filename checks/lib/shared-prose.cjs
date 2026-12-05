'use strict'
// Lane w10-shared item 3: explanatory prose in the shared surfaces (src/media, src/page, src/project, src/shared;
// not the Image-scoped workstation styles, not the test hooks). Reads the bundle's per-file sections and returns every
// string literal that reads as a sentence: 7 or more words ending in ".", or two sentences, or a tooltip over 14 words.
// Labels, values and short tooltips (action + shortcut) pass. Interpolations count as one word.
const fs = require('fs')
const SHARED = /^(media|page|project|shared)\//
const SKIP = /^shared\/ui\/styles\/workstation\.js|^page\/test-hooks\.js|^shared\/api\//
function sharedProse(bundlePath) {
  const src = fs.readFileSync(bundlePath, 'utf8')
  const out = new Set()
  for (const part of src.split(/^\/\/ desktop\/film-suite\/src\//m).slice(1)) {
    const file = part.slice(0, part.indexOf('\n')).trim()
    if (!SHARED.test(file) || SKIP.test(file)) continue
    const rx = /"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g
    let m
    while ((m = rx.exec(part))) {
      const raw = m[1] != null ? m[1] : m[2] != null ? m[2] : m[3]
      const t = raw.replace(/\$\{[^}]*\}/g, 'N').trim()
      if (/[{};=<>|\\]|^\.|https?:|\/\//.test(t) || !/^[A-Z“"(N]/.test(t)) continue
      const words = t.split(/\s+/).filter(Boolean).length
      const sentences = (t.match(/[a-z)\d”][.!?](\s|$)/g) || []).length
      if ((words >= 7 && /[.!?]$/.test(t)) || sentences >= 2 || words > 14) out.add(file + ' | ' + t)
    }
  }
  return [...out]
}
module.exports = { sharedProse }
if (require.main === module) { const r = sharedProse(process.argv[2]); console.log(r.length); for (const x of r) console.log(x) }
