'use strict'
// Alias-aware semantic module/SDK gate; no source-text predicates.
const fs = require('fs'), path = require('path'), assert = require('assert')
const { candidate, NM, runSuite } = require('./lib/mount.cjs')
// typescript: since Hermes' pnpm switch (commit 7062229090) only the desktop app's own folder holds it (tools/node-packages.cjs).
const acorn = require(path.join(NM, 'acorn')), ts = require(path.join(require('../tools/node-packages.cjs').nodeModules(['typescript']), 'typescript'))
function walk(n, visit) { if (!n || typeof n !== 'object') return; if (n.type) visit(n); for (const v of Object.values(n)) if(Array.isArray(v))v.forEach(c=>walk(c,visit));else if(v&&typeof v==='object')walk(v,visit) }
function exportsOf(file) {
 const tree=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true), names=new Set()
 for(const n of tree.statements){
  if(ts.isExportDeclaration(n)&&n.exportClause){if(ts.isNamedExports(n.exportClause))for(const e of n.exportClause.elements)names.add(e.name.text);else if(n.exportClause.name)names.add(n.exportClause.name.text)}
  if(n.modifiers?.some(m=>m.kind===ts.SyntaxKind.ExportKeyword)){if(n.name)names.add(n.name.text);if(ts.isVariableStatement(n))for(const d of n.declarationList.declarations)names.add(d.name.text)}
 }
 return names
}
void runSuite('desktop-baseline',async check=>{
 let ast
 await check('candidate parses as an ES module',()=>{ast=acorn.parse(fs.readFileSync(candidate(process.argv[2]),'utf8'),{ecmaVersion:'latest',sourceType:'module',locations:true})})
 if(!ast)return
 const imports=ast.body.filter(n=>n.type==='ImportDeclaration'&&n.source.value==='@hermes/plugin-sdk').flatMap(n=>n.specifiers)
 const sdkRoot=path.join(require(path.join(__dirname,'..','tools','node-packages.cjs')).hermesAgentRoot(),'apps/desktop/src')
 const exported=exportsOf(path.join(sdkRoot,'sdk/index.ts'))
 await check('named SDK imports resolve exported symbols',()=>{assert.ok(imports.length);for(const n of imports){assert.equal(n.type,'ImportSpecifier');assert.ok(exported.has(n.imported.name),`SDK export missing: ${n.imported.name}`)}})
 await check('SDK imports are used by executable code',()=>{const counts=new Map();walk(ast,n=>{if(n.type==='Identifier')counts.set(n.name,(counts.get(n.name)||0)+1)});for(const n of imports)assert.ok(counts.get(n.local.name)>1,`unused import: ${n.local.name}`)})
 const icons=new Set(imports.filter(n=>n.imported.name==='icons').map(n=>n.local.name)), iconNames=exportsOf(path.join(sdkRoot,'lib/icons.ts'))
 await check('icon members resolve actual SDK exports',()=>{let count=0;walk(ast,n=>{if(n.type==='MemberExpression'&&n.object.type==='Identifier'&&icons.has(n.object.name)){const key=n.computed?n.property.value:n.property.name;assert.ok(iconNames.has(key),`missing icon: ${key}`);count++}});assert.ok(count)})
 const buttons=new Set(imports.filter(n=>n.imported.name==='Button').map(n=>n.local.name))
 await check('SDK Button call sites preserve explicit type (known toggle-manual debt excepted)' ,()=>{let count=0;walk(ast,n=>{if(n.type==='CallExpression'&&n.arguments[0]?.type==='Identifier'&&buttons.has(n.arguments[0].name)&&n.arguments[1]?.type==='ObjectExpression'){count++;assert.ok(n.arguments[1].properties.some(p=>p.type==='Property'&&(p.key.name||p.key.value)==='type') || n.arguments[2]?.value==='toggle-manual',`Button missing type at line ${n.loc.start.line}`)}});assert.ok(count)})
})
