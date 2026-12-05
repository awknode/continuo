#!/usr/bin/env node
'use strict';
// One-time, byte-preserving migration. Never run this on the generated bundle.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const acorn = require('acorn');
const eslintScope = require('eslint-scope');
const root = path.resolve(__dirname, '../..');
const map = JSON.parse(fs.readFileSync(path.join(__dirname, 'module-map.json'), 'utf8'));
const args = process.argv.slice(2);
function option(name, fallback) {
  const i = args.indexOf(name);
  if (i < 0) return fallback;
  if (!args[i + 1]) throw new Error(`Missing value for ${name}`);
  return args[i + 1];
}
for (let i = 0; i < args.length; i += 2) {
  if (!['--input', '--out'].includes(args[i])) throw new Error(`Unknown option: ${args[i]}`);
}
const input = option('--input', null);
const source = input ? fs.readFileSync(path.resolve(input), 'utf8') : execFileSync('git', ['show', map.sourceRevision + ':' + map.sourcePath], { cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
if (crypto.createHash('sha256').update(source).digest('hex') !== map.sourceSha256) throw new Error('Input differs from the pinned migration source; do not split a bundle or overwrite edited modules.');
const out = path.resolve(option('--out', path.join(root, 'desktop/film-suite/src')));
if (fs.existsSync(out) && fs.readdirSync(out).length) throw new Error('Output must be empty; use --out for migration replay. src is now the source of truth.');
const ast = acorn.parse(source, { ecmaVersion: 'latest', sourceType: 'module', locations: true, ranges: true });
const scopes = eslintScope.analyze(ast, { ecmaVersion: 2024, sourceType: 'module' });
const moduleScope = scopes.scopes.find(s => s.type === 'module');
function bindingNames(n) {
  if (!n) return [];
  if (n.type === 'Identifier') return [n.name];
  if (n.type === 'RestElement') return bindingNames(n.argument);
  if (n.type === 'AssignmentPattern') return bindingNames(n.left);
  if (n.type === 'ArrayPattern') return n.elements.flatMap(bindingNames);
  if (n.type === 'ObjectPattern') return n.properties.flatMap(p => bindingNames(p.type === 'RestElement' ? p.argument : p.value));
  return [];
}
const external = new Map();
for (const n of ast.body.filter(n => n.type === 'ImportDeclaration')) {
  for (const spec of n.specifiers) external.set(spec.local.name, { source: n.source.value, spec });
}
const units = [];
let previous = 0;
for (const n of ast.body) {
  if (n.type === 'ImportDeclaration') { previous = n.end; continue; }
  const declaration = n.declaration || n;
  const names = declaration.type === 'VariableDeclaration' ? declaration.declarations.flatMap(d => bindingNames(d.id)) : declaration.id ? [declaration.id.name] : n.type === 'ExportDefaultDeclaration' ? ['__default'] : [];
  if (!names.length) throw new Error(`Unsupported top-level statement at line ${n.loc.start.line}`);
  const rule = map.rules.find(r => (r.names && names.some(name => r.names.includes(name))) || (r.prefix && names.some(name => name.startsWith(r.prefix))) || (r.regex && names.some(name => new RegExp(r.regex).test(name))) || (r.range && n.loc.start.line >= r.range[0] && n.loc.start.line <= r.range[1]));
  if (!rule) throw new Error(`Unmapped declaration: ${names}`);
  // Include all inter-declaration whitespace/comments in the next unit, exactly.
  const text = source.slice(previous, n.end);
  units.push({ n, names, text, group: rule.module, fixed: Boolean(rule.fixed), file: null, refs: new Set() });
  previous = n.end;
}
// The original leading file comment precedes imports; retain it in the entry.
const preamble = source.slice(0, ast.body[0].start);
const owner = new Map(units.flatMap(u => u.names.map(name => [name, u])));
for (const variable of moduleScope.variables) {
  for (const ref of variable.references) {
    const u = units.find(u => ref.identifier.start >= u.n.start && ref.identifier.end <= u.n.end);
    if (!u) continue;
    if (!ref.init) u.refs.add(variable.name);
    if (ref.isWrite() && !ref.init && owner.get(variable.name)?.group !== u.group) throw new Error(`Mutable binding ${variable.name} must share a module with writer ${u.names}`);
  }
}
// Pack each semantic group in original declaration order. Fixed ownership groups
// keep writers with their live mutable exports. Large declarations stay intact.
const groups = new Map();
for (const u of units) {
  if (!groups.has(u.group)) groups.set(u.group, []);
  groups.get(u.group).push(u);
}
function slug(name) { return name.replace(/\$/g, 'state-').replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/_/g, '-').toLowerCase(); }
for (const [group, members] of groups) {
  if (members.some(u => u.fixed)) { for (const u of members) u.file = group; continue; }
  let batch = [], lines = 0;
  function flush() {
    if (!batch.length) return;
    const file = group.replace(/\.js$/, '/' + slug(batch[0].names[0]) + '.js');
    for (const u of batch) u.file = file;
    batch = []; lines = 0;
  }
  for (const u of members) {
    const count = u.text.split('\n').length;
    if (batch.length && lines + count > map.packLines) flush();
    batch.push(u); lines += count;
    if (count > map.packLines) flush();
  }
  flush();
}
// Keep mutable bindings in the SAME emitted file, not merely semantic group.
for (const variable of moduleScope.variables) {
  for (const ref of variable.references.filter(r => r.isWrite() && !r.init)) {
    const writer = units.find(u => ref.identifier.start >= u.n.start && ref.identifier.end <= u.n.end);
    if (writer && owner.get(variable.name).file !== writer.file) throw new Error(`Mutable binding ${variable.name} split from its writer`);
  }
}
function relative(from, to) { const p = path.posix.relative(path.posix.dirname(from), to); return p.startsWith('.') ? p : './' + p; }
const files = new Map();
for (const u of units) {
  if (!files.has(u.file)) files.set(u.file, []);
  files.get(u.file).push(u);
}
const report = [];
for (const [file, members] of files) {
  const imports = new Map();
  const add = (from, name) => { if (!imports.has(from)) imports.set(from, new Set()); imports.get(from).add(name); };
  for (const u of members) for (const name of u.refs) {
    const target = owner.get(name);
    if (target && target.file !== file) add(relative(file, target.file), name);
    else if (external.has(name)) add(external.get(name).source, name);
  }
  const importText = [...imports].sort(([a], [b]) => a.localeCompare(b, 'en')).map(([from, names]) => {
    const defaults = [], named = [], namespaces = [];
    for (const name of [...names].sort()) {
      const spec = external.get(name)?.source === from ? external.get(name).spec : null;
      if (spec?.type === 'ImportDefaultSpecifier') defaults.push(name);
      else if (spec?.type === 'ImportNamespaceSpecifier') namespaces.push(`* as ${name}`);
      else named.push(spec && spec.imported.name !== name ? `${spec.imported.name} as ${name}` : name);
    }
    return `import ${[...defaults, ...namespaces, ...(named.length ? ['{ ' + named.join(', ') + ' }'] : [])].join(', ')} from ${JSON.stringify(from)};`;
  }).join('\n');
  const exports = members.flatMap(u => u.n.type.startsWith('Export') ? [] : u.names).sort();
  const text = '// Migrated declarations: original text and comments preserved.\n' + importText + '\n' + members.map(u => u.text).join('') + '\n' + (exports.length ? '\nexport { ' + exports.join(', ') + ' };\n' : '');
  const filename = path.join(out, file);
  fs.mkdirSync(path.dirname(filename), { recursive: true });
  fs.writeFileSync(filename, text);
  report.push({ file, lines: text.split('\n').length - 1, declarations: members.map(u => ({ names: u.names, lines: u.n.loc.end.line - u.n.loc.start.line + 1, sourceLine: u.n.loc.start.line })) });
}
const hooks = owner.get('__filmSuiteTestHooks').file;
const registration = owner.get('__default').file;
fs.writeFileSync(path.join(out, 'index.js'), preamble + `// Source entry; Hermes loads the generated single-file ESM bundle.\nexport { __filmSuiteTestHooks } from ${JSON.stringify('./' + hooks)};\nexport { default } from ${JSON.stringify('./' + registration)};\n`);
console.log(JSON.stringify({ modules: files.size + 1, report }, null, 2));
