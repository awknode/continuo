'use strict'
// Evaluate the authored ESM graph without esbuild lowering lexical bindings.
const fs = require('fs'), path = require('path'), vm = require('vm')
const { ROOT, NM } = require('../checks/lib/mount.cjs')
const acorn = require(path.join(NM, 'acorn'))
const entry = path.join(ROOT, 'desktop/film-suite/src/index.js')
const cache = new Map(), sdkNames = new Set()
function scan(dir) { for (const item of fs.readdirSync(dir, { withFileTypes: true })) { const file = path.join(dir, item.name); if (item.isDirectory()) scan(file); else if (item.name.endsWith('.js')) for (const n of acorn.parse(fs.readFileSync(file, 'utf8'), { ecmaVersion: 'latest', sourceType: 'module' }).body) if (n.type === 'ImportDeclaration' && n.source.value === '@hermes/plugin-sdk') for (const s of n.specifiers) sdkNames.add(s.imported.name) } }
scan(path.dirname(entry))
const atom = value => ({ get: () => value, set: next => { value = next }, listen: () => () => {} })
const noop = () => null
const sdk = new vm.SyntheticModule([...sdkNames], function () { for (const name of sdkNames) this.setExport(name, name === 'atom' ? atom : name === 'icons' ? new Proxy({}, { get: () => noop }) : name === 'host' ? {} : name === 'cn' ? (...values) => values.filter(Boolean).join(' ') : name.endsWith('_AREA') ? name : noop) })
function external(name) { if (cache.has(name)) return cache.get(name); const value = require(path.join(NM, name)); const keys = [...new Set(['default', ...Object.keys(value)])]; const module = new vm.SyntheticModule(keys, function () { for (const key of keys) this.setExport(key, key === 'default' ? value : value[key]) }); cache.set(name, module); return module }
function load(file) {
  if (cache.has(file)) return cache.get(file)
  const text = fs.readFileSync(file, 'utf8')
  const module = file.endsWith('.json')
    ? new vm.SyntheticModule(['default'], function () { this.setExport('default', JSON.parse(text)) }, { identifier: file })
    : new vm.SourceTextModule(text, { identifier: file })
  cache.set(file, module)
  return module
}
async function main() {
  const module = load(entry)
  await module.link((name, parent) => name === '@hermes/plugin-sdk' ? sdk : name.startsWith('.') ? load(path.resolve(path.dirname(parent.identifier), name)) : external(name))
  await module.evaluate()
  if (!module.namespace.default || !module.namespace.__filmSuiteTestHooks) throw new Error('missing runtime exports')
  console.log(`PASS: native ESM graph evaluated (${[...cache.keys()].filter(n => path.isAbsolute(n)).length} authored modules); no TDZ or missing export`)
}
main().catch(error => { console.error(error.stack); process.exitCode = 1 })
