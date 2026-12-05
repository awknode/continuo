'use strict'

// Static check: every PALETTE_AREA contribution carries a `label`.
//
// The desktop palette keeps only rows with `label && run`
// (usePaletteContributions in apps/desktop/src/app/command-palette/contrib.ts).
// A row written with `title` instead is dropped without any error - it simply
// never appears in Cmd+K. That shipped once and stranded a closed pane.

const fs = require('fs')

const file = process.argv[2]
if (!file) {
  console.error('usage: node checks/palette-labels.cjs <plugin.js>')
  process.exit(2)
}
const src = fs.readFileSync(file, 'utf8')

const failures = []
let count = 0
const re = /area:\s*PALETTE_AREA\s*,\s*data:\s*\{/g
let m
while ((m = re.exec(src)) !== null) {
  count += 1
  // Walk the balanced `data: { ... }` object.
  let depth = 1
  let i = re.lastIndex
  for (; i < src.length && depth > 0; i++) {
    const ch = src[i]
    if (ch === '{') depth += 1
    else if (ch === '}') depth -= 1
  }
  const body = src.slice(re.lastIndex, i)
  // Only top-level keys count: strip nested objects/functions.
  let flat = ''
  let d = 0
  for (const ch of body) {
    if (ch === '{') d += 1
    if (d === 0) flat += ch
    if (ch === '}') d -= 1
  }
  const line = src.slice(0, m.index).split('\n').length
  if (!/(^|[\s,])label\s*:/.test(flat)) failures.push(`line ${line}: palette row has no top-level label`)
  if (!/(^|[\s,])run\s*[:(]/.test(flat)) failures.push(`line ${line}: palette row has no top-level run`)
}

if (count === 0) {
  console.log('palette-labels: no PALETTE_AREA contributions found')
  process.exit(0)
}
if (failures.length) {
  for (const f of failures) console.log('FAIL ' + f)
  console.log(`palette-labels: FAILED (${failures.length} of ${count} rows)`)
  process.exit(1)
}
console.log(`palette-labels: OK (${count} rows)`)
