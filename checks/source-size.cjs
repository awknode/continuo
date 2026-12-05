'use strict'
const fs = require('fs'), path = require('path'), assert = require('assert')
const acorn = require(path.join(require('../tools/node-packages.cjs').checkModules(), 'acorn'))
const { candidate, ROOT, runSuite } = require('./lib/mount.cjs')
const { lineCount, inspectSource } = require('./lib/source-size.cjs')
void runSuite('source-size', async check => {
  candidate(process.argv[2])
  const root = path.join(ROOT, 'desktop/film-suite/src')
  const allowlist = require('./lib/source-size-allowlist.json')
  const report = inspectSource(root, allowlist)
  await check('all renderer modules are <= 800 lines (reasoned capped exceptions only)', () => assert.deepEqual(report.failures, []))
  await check('all native ESM source modules parse', () => { for (const { name } of report.files) if (name.endsWith('.js')) acorn.parse(fs.readFileSync(path.join(root, name), 'utf8'), { ecmaVersion: 'latest', sourceType: 'module' }) })
  await check('physical line counting includes comments, blank lines and CRLF', () => { assert.equal(lineCount('x\r\n\r\n// y\r\n'), 3); assert.equal(lineCount('x\nx'), 2); assert.equal(lineCount(''), 0) })
  await check('negative controls reject 801 lines and invalid/missing/stale exceptions', () => {
    const work = fs.mkdtempSync(path.join(process.env.TMPDIR, 'size-guard-'))
    try {
      const file = path.join(work, 'probe.js')
      fs.writeFileSync(file, '// counted\n'.repeat(800)); assert.equal(inspectSource(work).failures.length, 0)
      fs.appendFileSync(file, '// oversized\n'); assert.equal(inspectSource(work).failures.length, 1)
      assert.equal(inspectSource(work, { 'probe.js': { maxLines: 801, reason: 'bounded fixture' } }).failures.length, 0)
      assert.ok(inspectSource(work, { 'probe.js': { maxLines: 801, reason: '' } }).failures.length)
      assert.ok(inspectSource(work, { 'absent.js': { maxLines: 801, reason: 'fixture' } }).failures.length)
      fs.writeFileSync(file, '// small\n'); assert.ok(inspectSource(work, { 'probe.js': { maxLines: 801, reason: 'fixture' } }).failures.length)
    } finally { fs.rmSync(work, { recursive: true, force: true }) }
  })
  console.log(`Source modules=${report.files.length}; largest=${Math.max(...report.files.map(f => f.lines))}; exceptions=${Object.keys(allowlist).length}`)
})
