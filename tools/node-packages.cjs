'use strict'
// The one rule by which Continuo's build, checks, gate and installer find their Node packages (w41-host item 3).
//
//   1. HERMES_NODE_MODULES, when set: that folder and no other (a package missing there is a refusal, not a fallback).
//   2. Else the Hermes install's own folders, in this order, the first that holds every package the caller needs:
//        <hermes-agent>/node_modules                     Hermes before commit 7062229090 (flat npm layout)
//        <hermes-agent>/node_modules/.pnpm/node_modules  Hermes since then (pnpm, isolated linker: the store's hoist)
//        <hermes-agent>/apps/desktop/node_modules        Hermes since then: the desktop app's own packages (typescript)
//      <hermes-agent> = HERMES_AGENT_ROOT, else <LOCALAPPDATA>/hermes/hermes-agent, else <home>/AppData/Local/hermes/hermes-agent.
//   3. Else one refusal that names every missing package and every folder it looked in (exit code 3 on the command line).
// Nothing is installed or copied. The folder is returned exactly as given or found; tools/build.cjs names each bundled
// package file node_modules/<name>@<version>/<file> (tools/bundle-paths.cjs), so the folder does not change the
// bundle's bytes, only the package versions in it do. The gate (checks/run-gate.sh) resolves it once and hands it to every check in HERMES_NODE_MODULES.
//
// Node:  const NM = require('<repo>/tools/node-packages.cjs').nodeModules(list)   (throws NodePackagesMissing)
// Shell: node tools/node-packages.cjs [--checks | package ...]   prints the folder, or the refusal on stderr (exit 3)
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')

// What tools/build.cjs bundles or runs.
const BUILD_PACKAGES = ['esbuild', '@codemirror/commands', '@codemirror/state', '@codemirror/view', 'three']
// What the checks under checks/ load (the build's packages, the browser harness, the parsers). Every check asks for
// this one list, so every check of a run resolves the same folder.
const CHECK_PACKAGES = [...BUILD_PACKAGES, 'playwright', 'react', 'react-dom', '@tanstack/react-query', 'acorn', 'pngjs']
const MISSING_EXIT = 3

function hermesAgentRoot(env = process.env) {
  if (env.HERMES_AGENT_ROOT && env.HERMES_AGENT_ROOT.trim()) return env.HERMES_AGENT_ROOT.trim()
  const base = env.LOCALAPPDATA && env.LOCALAPPDATA.trim() ? env.LOCALAPPDATA.trim() : path.join(os.homedir(), 'AppData', 'Local')
  return path.join(base, 'hermes', 'hermes-agent')
}

function candidates(env = process.env) {
  const root = hermesAgentRoot(env)
  return [path.join(root, 'node_modules'), path.join(root, 'node_modules', '.pnpm', 'node_modules'), path.join(root, 'apps', 'desktop', 'node_modules')]
}

const has = (dir, name) => fs.existsSync(path.join(dir, name, 'package.json'))

class NodePackagesMissing extends Error {}

function lookup(packages = BUILD_PACKAGES, env = process.env) {
  const wanted = packages && packages.length ? packages : BUILD_PACKAGES
  const configured = env.HERMES_NODE_MODULES
  const places = configured ? [configured] : candidates(env)
  const looked = []
  for (const dir of places) {
    const missing = wanted.filter(name => !has(dir, name))
    if (!missing.length) return { dir, looked }
    looked.push(`${dir} (missing ${missing.join(', ')})`)
  }
  const source = configured ? 'HERMES_NODE_MODULES' : 'the Hermes install (HERMES_NODE_MODULES is not set)'
  return { dir: null, looked, message: `Node packages not found in ${source}. Looked in: ${looked.join('; ')}.` }
}

function nodeModules(packages = BUILD_PACKAGES, env = process.env) {
  const found = lookup(packages, env)
  if (!found.dir) throw new NodePackagesMissing(found.message)
  return found.dir
}

// The folder every check uses: resolved once per process, so every check file of a run gets the same answer.
let checkFolder = null
function checkModules() {
  if (checkFolder === null) checkFolder = nodeModules(CHECK_PACKAGES)
  return checkFolder
}

module.exports = { nodeModules, checkModules, lookup, candidates, hermesAgentRoot, BUILD_PACKAGES, CHECK_PACKAGES, MISSING_EXIT, NodePackagesMissing }

if (require.main === module) {
  const args = process.argv.slice(2)
  const found = lookup(args.length === 1 && args[0] === '--checks' ? CHECK_PACKAGES : args)
  if (found.dir) process.stdout.write(found.dir + '\n')
  else { process.stderr.write(found.message + '\n'); process.exitCode = MISSING_EXIT }
}
