'use strict'
// Neutral-tier ratchet (lane w12-look2, owner decision 1): in the Nous skin every Hermes fill/stroke tier is an
// accent mix (inv-look/inventory/look/hermes-tokens.md), so Film Suite never paints one. Every track, well, hover,
// stroke and selected fill reads the neutral tiers defined once in src/shared/ui/styles/workstation.js
// (--fw-track, --fw-hover, --fw-row-sel, --fw-line, --fw-line-strong = --ui-base over the surface).
// Fails when any file in desktop/film-suite/src references a Nous tier token outside a comment, unless the file
// and token are listed in EXCEPTIONS below (one line each, with the reason). The allowed count is 0.
//   node checks/neutral-tiers.cjs [srcdir]
const fs = require('fs')
const path = require('path')

// The gate calls every top-level check as `node <check> <plugin.js>`: a file argument means the src tree beside it.
const ARG = process.argv[2] ? path.resolve(process.argv[2]) : null
const SRC = ARG && fs.statSync(ARG).isDirectory() ? ARG : ARG ? path.join(path.dirname(ARG), 'src') : path.join(__dirname, '..', 'desktop', 'film-suite', 'src') // [srcdir]: counter-check an older tree
const TIER = /--ui-(?:bg-(?:primary|secondary|tertiary|quaternary|quinary|card)|stroke-(?:primary|secondary|tertiary|quaternary)|control-(?:hover|active)-background|row-(?:hover|active)-background)\b(?!-)/g
// 'relative/path.js --token': reason   (none today)
const EXCEPTIONS = {}

const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1')
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : /\.js$/.test(e.name) ? [path.join(d, e.name)] : [])
let bad = 0, files = 0, exempt = 0
for (const f of walk(SRC)) {
  files++
  const rel = path.relative(SRC, f).replace(/\\/g, '/')
  const lines = strip(fs.readFileSync(f, 'utf8')).split('\n')
  lines.forEach((ln, i) => {
    for (const m of ln.matchAll(TIER)) {
      if (EXCEPTIONS[`${rel} ${m[0]}`]) { exempt++; continue }
      bad++
      console.error(`FAIL: ${rel}:${i + 1}: Nous tier ${m[0]} (use --fw-track/--fw-hover/--fw-row-sel/--fw-line/--fw-line-strong)`)
    }
  })
}
console.log(`neutral-tiers: files=${files} tier-uses=${bad} exceptions=${exempt} ${bad ? 'FAIL' : 'PASS'}`)
if (bad || files < 50) process.exitCode = 1
