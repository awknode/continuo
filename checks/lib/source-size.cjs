'use strict'
const fs = require('fs'), path = require('path')
const LIMIT = 800
const lineCount = text => text ? text.split(/\r\n|\n|\r/).length - (/[\r\n]$/.test(text) ? 1 : 0) : 0
function inspectSource(root, allowlist = {}) {
  const files = [], failures = [], seen = new Set()
  for (const [name, entry] of Object.entries(allowlist)) {
    if (!entry || typeof entry.reason !== 'string' || !entry.reason.trim() || !Number.isInteger(entry.maxLines) || entry.maxLines <= LIMIT) failures.push(`${name}: exception requires a reason and a finite maxLines > ${LIMIT}`)
  }
  function walk(dir) {
    for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, item.name)
      if (item.isDirectory()) { walk(file); continue }
      if (!/\.(?:js|mjs|cjs|css)$/.test(item.name)) continue
      const name = path.relative(root, file).replace(/\\/g, '/'), lines = lineCount(fs.readFileSync(file, 'utf8'))
      seen.add(name); files.push({ name, lines })
      const exception = allowlist[name], max = exception?.maxLines || LIMIT
      if (lines > max) failures.push(`${name}: ${lines} lines > ${max}`)
      if (exception && lines <= LIMIT) failures.push(`${name}: stale exception; remove it`)
    }
  }
  walk(root)
  for (const name of Object.keys(allowlist)) if (!seen.has(name)) failures.push(`${name}: exception target missing`)
  return { files, failures }
}
module.exports = { LIMIT, lineCount, inspectSource }
