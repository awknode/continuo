#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const root = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
if (args.some(arg => arg !== '--check') || args.length > 1) {
  console.error('Usage: node tools/build.cjs [--check]');
  process.exit(2);
}
// Node packages: esbuild and the bundled renderer libraries (the Script editor's @codemirror/*, MIT; three) come
// from the one lookup in tools/node-packages.cjs (HERMES_NODE_MODULES, else the Hermes install's own folders);
// react and the SDK stay external. The bundle names each package file as node_modules/<package>@<version>/<file>
// (tools/bundle-paths.cjs), so its bytes are the same wherever that folder is.
const { lookup, BUILD_PACKAGES, MISSING_EXIT } = require('./node-packages.cjs');
const { normalise } = require('./bundle-paths.cjs');
const found = lookup(BUILD_PACKAGES);
if (!found.dir) { console.error(found.message); process.exit(MISSING_EXIT); }
const modules = found.dir;
const esbuild = require(path.join(modules, 'esbuild'));
const target = path.join(root, 'desktop/film-suite/plugin.js');
const result = esbuild.buildSync({
  absWorkingDir: root,
  entryPoints: ['desktop/film-suite/src/index.js'],
  outfile: 'desktop/film-suite/plugin.js',
  bundle: true, write: false, format: 'esm', platform: 'browser', target: 'es2022',
  external: ['react', 'react/jsx-runtime', '@hermes/plugin-sdk'],
  nodePaths: [modules],
  charset: 'utf8', legalComments: 'inline', logLevel: 'warning', metafile: true,
  banner: { js: '// GENERATED from desktop/film-suite/src by tools/build.cjs — do not edit' }
});
const bytes = Buffer.from(normalise(result.outputFiles[0].text, result.metafile, root), 'utf8');
if (args.includes('--check')) {
  // Build to a scratch file, with the SAME logical outfile used above so path
  // comments and code generation are independent of the temporary location.
  const scratch = process.env.HERMES_SCRATCH_DIR || process.env.TMPDIR || os.tmpdir();
  fs.mkdirSync(scratch, { recursive: true });
  const temp = fs.mkdtempSync(path.join(scratch, 'film-suite-build-'));
  try {
    const candidate = path.join(temp, 'plugin.js');
    fs.writeFileSync(candidate, bytes);
    if (!fs.existsSync(target) || !fs.readFileSync(target).equals(fs.readFileSync(candidate))) {
      console.error('Stale Film Suite bundle. Run node tools/build.cjs, verify checks, and commit desktop/film-suite/plugin.js. Never edit plugin.js by hand.');
      console.error(`Node packages used: ${modules} (only the package versions there decide the bundle, not the folder)`);
      process.exitCode = 1;
    } else console.log('PASS: Film Suite bundle matches source modules.');
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
} else {
  fs.writeFileSync(target, bytes);
  console.log(`Built desktop/film-suite/plugin.js (${bytes.length} bytes).`);
}
