#!/usr/bin/env node
'use strict';
// Run with: node --experimental-vm-modules tools/split/test.cjs
// Public migration replay, declaration preservation, and native ESM evaluation.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const acorn = require('acorn');
const root = path.resolve(__dirname, '../..');
const map = require('./module-map.json');
const scratch = process.env.HERMES_SCRATCH_DIR || process.env.TMPDIR || os.tmpdir();
fs.mkdirSync(scratch, { recursive: true });
const temp = fs.mkdtempSync(path.join(scratch, 'film-suite-split-test-'));
const parse = source => acorn.parse(source, { sourceType: 'module', ecmaVersion: 'latest' });
function files(dir) { return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)]).sort(); }
async function main() {
  try {
    const replay = path.join(temp, 'src');
    execFileSync(process.execPath, [path.join(__dirname, 'codemod.cjs'), '--out', replay], { cwd: root, stdio: 'pipe' });
    const actual = path.join(root, 'desktop/film-suite/src');
    for (const file of files(replay)) assert.deepEqual(fs.readFileSync(file), fs.readFileSync(path.join(actual, path.relative(replay, file))), `Replay differs: ${file}`);
    console.log('PASS: deterministic migration replay matches committed modules');
    const original = execFileSync('git', ['show', map.sourceRevision + ':' + map.sourcePath], { cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
    const declarations = parse(original).body.filter(n => n.type !== 'ImportDeclaration').map(n => original.slice(n.start, n.end));
    const emitted = files(replay).filter(f => !f.endsWith(path.sep + 'index.js')).flatMap(file => {
      const source = fs.readFileSync(file, 'utf8');
      return parse(source).body.filter(n => n.type !== 'ImportDeclaration' && !(n.type === 'ExportNamedDeclaration' && !n.declaration)).map(n => source.slice(n.start, n.end));
    });
    assert.deepEqual(emitted.sort(), declarations.sort());
    console.log(`PASS: ${declarations.length} original declarations preserved byte-for-byte`);
    const oversized = [];
    for (const file of files(actual)) {
      const source = fs.readFileSync(file, 'utf8');
      if (source.split('\n').length - 1 <= 800) continue;
      const big = parse(source).body.filter(n => source.slice(n.start, n.end).split('\n').length > 800);
      assert.equal(big.length, 1, `Oversized module must contain exactly one indivisible large declaration: ${file}`);
      const declaration = big[0].declaration || big[0];
      oversized.push(declaration.id?.name);
    }
    assert.deepEqual(oversized.sort(), ['FilmSuiteImageModule', 'MusicTimeline', 'ShootWorkspaceView', 'useImageWorkbench', 'useShootWorkbench'].sort());
    console.log('PASS: all ordinary modules <=800 lines; exactly five documented indivisible exceptions');
    // A bundle lowers lexical bindings; evaluate the actual unbundled ESM
    // graph as well, so cross-module evaluation-order/TDZ bugs cannot hide.
    const context = vm.createContext({ console, setTimeout, clearTimeout, setInterval, clearInterval, URL, AbortController });
    const modules = new Map();
    const externalNames = new Map();
    for (const file of files(actual)) {
      const source = fs.readFileSync(file, 'utf8');
      for (const node of parse(source).body.filter(n => n.type === 'ImportDeclaration' && !n.source.value.startsWith('.'))) {
        if (!externalNames.has(node.source.value)) externalNames.set(node.source.value, new Set());
        for (const s of node.specifiers) externalNames.get(node.source.value).add(s.type === 'ImportDefaultSpecifier' ? 'default' : s.imported.name);
      }
      modules.set(file, new vm.SourceTextModule(source, { context, identifier: file }));
    }
    const noop = () => null;
    const icons = new Proxy({}, { get: () => noop });
    const react = Object.fromEntries(['useCallback', 'useEffect', 'useLayoutEffect', 'useMemo', 'useRef', 'useState'].map(name => [name, noop]));
    react.memo = component => component;
    const atom = initial => { let value = initial; return { get: () => value, set: next => { value = next; } }; };
    for (const [id, names] of externalNames) {
      modules.set(id, new vm.SyntheticModule([...names], function () {
        for (const name of names) this.setExport(name, name === 'default' ? react : name === 'atom' ? atom : name === 'icons' ? icons : noop);
      }, { context, identifier: id }));
    }
    const entry = modules.get(path.join(actual, 'index.js'));
    await entry.link((specifier, from) => {
      const key = specifier.startsWith('.') ? path.resolve(path.dirname(from.identifier), specifier) : specifier;
      assert.ok(modules.has(key), `Missing module ${key}`);
      return modules.get(key);
    });
    await entry.evaluate();
    assert.equal(entry.namespace.default.id, 'flux3-console');
    assert.equal(typeof entry.namespace.__filmSuiteTestHooks.useShootWorkbench, 'function');
    console.log('PASS: native ESM graph evaluates without TDZ; entry exports intact');
    const fixture = path.join(temp, 'build-fixture');
    fs.mkdirSync(path.join(fixture, 'tools'), { recursive: true });
    fs.copyFileSync(path.join(root, 'tools/build.cjs'), path.join(fixture, 'tools/build.cjs'));
    fs.cpSync(actual, path.join(fixture, 'desktop/film-suite/src'), { recursive: true });
    fs.mkdirSync(path.join(fixture, 'desktop/flux3-console'), { recursive: true });
    const build = path.join(fixture, 'tools/build.cjs');
    execFileSync(process.execPath, [build], { stdio: 'pipe' });
    execFileSync(process.execPath, [build, '--check'], { stdio: 'pipe' });
    const bundle = path.join(fixture, 'desktop/flux3-console/plugin.js');
    const committed = fs.readFileSync(bundle);
    const constants = path.join(fixture, 'desktop/film-suite/src/shared/util/constants.js');
    const content = fs.readFileSync(constants, 'utf8');
    assert.ok(content.includes("const ID = 'flux3-console'"));
    fs.writeFileSync(constants, content.replace("const ID = 'flux3-console'", "const ID = 'stale-build-test'"));
    assert.throws(() => execFileSync(process.execPath, [build, '--check'], { stdio: 'pipe' }), error => error.status === 1 && error.stderr.toString().includes('Stale Film Suite bundle'));
    assert.deepEqual(fs.readFileSync(bundle), committed, '--check must not overwrite stale bytes');
    fs.writeFileSync(constants, content);
    fs.appendFileSync(bundle, '// Hand edit\n');
    assert.throws(() => execFileSync(process.execPath, [build, '--check'], { stdio: 'pipe' }), error => error.status === 1);
    console.log('PASS: build --check accepts matching bytes, rejects changed source and hand edits without writes');
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
