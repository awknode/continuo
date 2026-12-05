'use strict'
// The bundle's bytes do not depend on where the Node packages are installed (w48-os7).
//
// esbuild names every bundled file by its path relative to absWorkingDir, in a comment above the module and as the
// key of a CommonJS wrapper. For a package that path runs through the node_modules folder the lookup found
// (tools/node-packages.cjs): "../../../hermes-agent/node_modules/three/..." in the CI layout,
// "../../../../../hermes-agent/node_modules/.pnpm/three@0.180.0/node_modules/three/..." for a pnpm store elsewhere.
// normalise() rewrites each such name to "node_modules/<package>@<version>/<file in the package>", the same on every
// machine. The names come from the build's metafile (the exact strings esbuild wrote), so code is never touched.
// License comments (legalComments: 'inline') stay as they are.
//
//   const { normalise } = require('./bundle-paths.cjs')
//   const text = normalise(result.outputFiles[0].text, result.metafile, absWorkingDir)   // throws BundlePathError
const fs = require('node:fs')
const path = require('node:path')

class BundlePathError extends Error {}

// "<anything>/node_modules/<name>/<file>" with the LAST node_modules segment (a pnpm store nests the package in one).
const PACKAGE_FILE = /^(.*\/)?node_modules\/((?:@[^/]+\/)?[^/@.][^/]*)\/(.+)$/

function packageName(input) {
  const match = PACKAGE_FILE.exec(input.split('\\').join('/'))
  if (!match) return null
  return { prefix: match[1] || '', name: match[2], file: match[3] }
}

function versionOf(dir, name) {
  const manifest = path.join(dir, 'package.json')
  let json
  try { json = JSON.parse(fs.readFileSync(manifest, 'utf8')) } catch (err) {
    throw new BundlePathError(`cannot read the version of bundled package ${name}: ${err.message}`)
  }
  if (typeof json.version !== 'string' || !json.version) throw new BundlePathError(`bundled package ${name} has no version`)
  return json.version
}

// The renames, sorted longest first (no name is a prefix of a longer one that is replaced later).
function renames(metafile, absWorkingDir) {
  if (!metafile || !metafile.inputs) throw new BundlePathError('the build has no metafile (set metafile: true)')
  const out = []
  for (const input of Object.keys(metafile.inputs)) {
    const parsed = packageName(input)
    if (!parsed) continue
    const dir = path.resolve(absWorkingDir, parsed.prefix + 'node_modules', parsed.name)
    out.push([input, `node_modules/${parsed.name}@${versionOf(dir, parsed.name)}/${parsed.file}`])
  }
  return out.sort((a, b) => b[0].length - a[0].length || (a[0] < b[0] ? -1 : 1))
}

function normalise(text, metafile, absWorkingDir) {
  let result = text
  for (const [from, to] of renames(metafile, absWorkingDir)) {
    if (from === to) continue
    result = result.split(from).join(to)
  }
  // Every package file must now be named without the folder it was found in.
  const left = result.match(/[^\s"'`]*\/node_modules\/[^\s"'`]*/g) || []
  if (left.length) throw new BundlePathError(`bundle still names a node_modules folder: ${left.slice(0, 3).join(', ')}`)
  return result
}

module.exports = { normalise, renames, packageName, BundlePathError }
