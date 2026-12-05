'use strict'

// Static check: the desktop plugin loader's import scanner must accept this file.
//
// The loader does not parse the module; it runs a REGEX over the source and
// rejects the whole plugin if it finds a bare specifier:
//
//   /(from\s*|import\s*\(\s*|import\s+)(['"])([^'"]+)\2/g
//
// That means ordinary prose can brick a plugin. A UI label ending in the word
// "from" — `children: 'Continue from'` — is read as `from '...'` with the NEXT
// string as its specifier, and the plugin never loads: no pane, and the whole
// right-hand sidebar stops opening. ESM syntax checks cannot see this, because
// the file is perfectly valid JavaScript.
//
// Run against an explicit candidate path so this composes with the other
// portable renderer gates and never reads a live installation.

const fs = require('fs')
const path = require('path')

const targetArgument = process.argv[2]
if (!targetArgument) {
  console.error('usage: node checks/plugin-import-scanner.cjs <target-plugin.js>')
  process.exit(2)
}

const target = path.resolve(targetArgument)
if (!fs.existsSync(target)) {
  console.error(`target plugin does not exist: ${target}`)
  process.exit(2)
}

const source = fs.readFileSync(target, 'utf8')

// The loader's own regex, copied verbatim from the shipped SDK bundle.
const SCANNER = () => /(from\s*|import\s*\(\s*|import\s+)(['"])([^'"]+)\2/g

// What the loader maps to real modules; everything else is "unsupported".
const ALLOWED = new Set(['@hermes/plugin-sdk', 'react', 'react/jsx-runtime'])

const offenders = []
for (const match of source.matchAll(SCANNER())) {
  const specifier = match[3]
  if (!specifier) continue
  if (/^[./]/.test(specifier)) continue
  if (/^[a-z][a-z0-9+.-]*:/i.test(specifier)) continue
  if (ALLOWED.has(specifier)) continue
  const line = source.slice(0, match.index).split('\n').length
  const context = source.slice(Math.max(0, match.index - 70), match.index + 40).replace(/\s+/g, ' ')
  offenders.push({ line, context })
}

if (offenders.length) {
  console.error('The loader would reject this plugin. Offending matches:\n')
  for (const offender of offenders) {
    console.error(`  line ${offender.line}: ...${offender.context}...`)
  }
  console.error('\nA string ending in the word "from" (or containing "import") is')
  console.error('enough. Reword the label — e.g. "Continue from" -> "Based on".')
  process.exit(1)
}

console.log(`ok: the loader's import scanner accepts this file (${source.split('\n').length} lines)`)
console.log('plugin-import-scanner: all checks passed')
