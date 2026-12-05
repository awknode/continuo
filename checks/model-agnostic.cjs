'use strict'
// Source guard, independent of the generated candidate passed by the parity runner.
// Comments and the dedicated test-hook module are not product decisions.
// No allowlist: user-visible model copy must come from catalog/receipt data.
const fs = require('fs')
const path = require('path')
const { ROOT, NM } = require('./lib/mount.cjs')
const acorn = require(path.join(NM, 'acorn'))
const sourceRoot = path.join(ROOT, 'desktop/film-suite/src')
const migration = 'catalog/legacy-state-migration.js'
const forbidden = /flux3-managed|comfyui-local|gmi-cloud|(?:^|[^a-z0-9])(?:flux|wan|h3|minimax|hailuo|krea|qwen)(?=$|[^a-z0-9])/i
function scan(dir, failures = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name)
    if (entry.isDirectory()) { scan(file, failures); continue }
    if (!entry.name.endsWith('.js')) continue
    const relative = path.relative(sourceRoot, file).replaceAll('\\', '/')
    if (relative === migration || relative === 'page/test-hooks.js') continue
    const text = fs.readFileSync(file, 'utf8')
    const syntax = acorn.parse(text, { ecmaVersion: 'latest', sourceType: 'module' })
    const testHookRanges = new Set()
    const htmlRanges = new Set()
    function walk(node) {
      if (!node || typeof node !== 'object') return
      // h3 is an HTML heading tag, not a model identity. Only the actual
      // renderer element-creation argument is exempt, never arbitrary text.
      if (node.type === 'CallExpression' && ['jsx', 'jsxs'].includes(node.callee?.name) && node.arguments[0]?.value === 'h3') htmlRanges.add(node.arguments[0].start)
      if (node.type === 'Property' && ['data-testid'].includes(node.key?.value || node.key?.name) && node.value?.type === 'Literal') testHookRanges.add(node.value.start)
      for (const value of Object.values(node)) if (Array.isArray(value)) value.forEach(walk); else if (value?.type) walk(value)
    }
    walk(syntax)
    const tokenizer = acorn.tokenizer(text, { ecmaVersion: 'latest', sourceType: 'module', locations: true })
    for (let token = tokenizer.getToken(); token.type.label !== 'eof'; token = tokenizer.getToken()) {
      if (testHookRanges.has(token.start) || htmlRanges.has(token.start)) continue
      let value = typeof token.value === 'object' ? token.value?.pattern : token.value
      // CSS has intrinsic HTML type selectors. Exempt that selector syntax
      // only; model names in CSS content strings still fail.
      if (typeof value === 'string' && /^\s*[.@#]/.test(value)) value = value.replace(/\/\*[\s\S]*?\*\//g, '').replace(/([,\s])h3(?=[,{):])/g, '$1heading')
      if (typeof value === 'string' && forbidden.test(value)) failures.push(`${relative}:${token.loc.start.line}: ${value.slice(0, 160)}`)
    }
  }
  return failures
}
const failures = scan(sourceRoot)
const probes = [
  ['provider id', 'if (provider.id === "flux3-managed") {}', true],
  ['local provider id', 'const id = "comfyui-local"', true],
  ['cloud provider id', 'const id = "gmi-cloud"', true],
  ['visible model copy', 'const label = "FLUX 3"', true],
  ['template model copy', 'const label = `MiniMax ${version}`', true],
  ['model identifier', 'const wan = true', true],
  ['combined model name', 'const label = "hailuo_h3"', true],
  ['other model names', 'const label = "Krea Qwen"', true],
  ['CSS model copy', 'const style = `.a{content:"H3"}`', true],
  ['comment only', 'const value = 1 // FLUX and gmi-cloud are historical', false],
  ['HTML heading tag', 'const heading = jsx("h3", {})', false],
  ['CSS heading selector', 'const style = `.a h3{color:red}`', false],
  ['explicit test hook', 'const props = { "data-testid": "fsh-flux-settings" }', false]
]
const temporary = fs.mkdtempSync(path.join(process.env.HERMES_SCRATCH_DIR || process.env.TMPDIR, 'model-agnostic-'))
let proved = 0
try {
  for (const [name, text, blocked] of probes) {
    fs.writeFileSync(path.join(temporary, 'probe.js'), text)
    if (Boolean(scan(temporary).length) !== blocked) failures.push('guard mutation: ' + name)
    else proved++
  }
} finally { fs.rmSync(temporary, { recursive: true, force: true }) }
for (const failure of failures) console.error('FAIL: ' + failure)
console.log(`model-agnostic: PASS=${proved + (failures.length ? 0 : 1)} FAIL=${failures.length}`)
if (failures.length) process.exitCode = 1
