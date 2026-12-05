'use strict'
// The screenplay editor module (desktop/film-suite/src/script/editor/**), lane w1-editor.
//
// Two halves, both against the module SOURCE (no page mounts it yet; the Script page lane will):
//  * logic, in Node: the pagination twin answers tests/backend/fixtures/script/pages/cases.json
//    exactly like backend/film-suite/dashboard/script/pages.py (tests/backend/test_script_pages.py),
//    and the Fountain bridge reads every OpenDraft golden like the backend classifier.
//  * behaviour, in headless Chromium: a test page that mounts only the editor (checks/script-editor/
//    page-entry.js) with a fake of the script verbs; key sequences -> the resulting scene Fountain,
//    exact; autosave, conflicts, Hermes as co-writer, find/replace, paste, page breaks and the
//    measured page geometry.
//   node checks/script-editor.cjs <plugin.js> [--only <Section>] [--shots <dir>]
const fs = require('fs'), path = require('path'), assert = require('assert')
const { runSuite, ROOT, NM, candidate } = require('./lib/mount.cjs')
const esbuild = require(path.join(NM, 'esbuild'))
const SRC = path.join(ROOT, 'desktop/film-suite/src/script/editor')
const args = process.argv.slice(2)
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null
const shots = args.includes('--shots') ? path.resolve(args[args.indexOf('--shots') + 1]) : null
const want = name => !only || only === name

function loadLogic() {
  const out = esbuild.buildSync({
    stdin: { contents: "export * as pages from './pages.js'; export * as fountain from './fountain.js'", resolveDir: SRC },
    bundle: true, write: false, platform: 'node', format: 'cjs', nodePaths: [NM], logLevel: 'silent'
  })
  const mod = { exports: {} }
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require)
  return mod.exports
}

void runSuite('script-editor', async check => {
  candidate(args[0])
  const sections = [require('./script-editor/logic.cjs')]
  try { sections.push(require('./script-editor/behaviour.cjs')) } catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error }
  const ctx = { check, want, loadLogic, ROOT, NM, SRC, shots, assert }
  for (const section of sections) await section(ctx)
})
