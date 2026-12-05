'use strict'
// Design ratchet (DESIGN.md "Enforcement"): counts raw design values in the renderer source that bypass
// the Hermes theme and the Film Suite tokens, per file and per kind, and fails when any file's count for
// any kind goes UP against checks/design-ratchet.json. Counts may go down freely; `--update` writes the
// lower numbers back (never a higher one), so migration work is locked in as it lands.
//
// Kinds (CSS in template literals and inline React style objects alike; comments ignored):
//   color   - #hex, rgb()/rgba()/hsl()/hsla() and named colours in a colour property, outside var() fallbacks
//   radius  - a border-radius that is not 0 or a var()
//   font    - a font-size that is not a var() / rem token
//   height  - a height/min-height/line-height in px on a rule (control sizes)
// Data colours (picture content: hue wheel, temperature/tint ramps, histogram lines, mask overlays) are
// allowed only in files listed under "dataColorFiles" and only for the colour kind.
//   node checks/design-ratchet.cjs [plugin.js] [--update]
const fs = require('fs')
const path = require('path')
const { ROOT, NM } = require('./lib/mount.cjs')
const acorn = require(path.join(NM, 'acorn'))

const SRC = path.join(ROOT, 'desktop/film-suite/src')
const LEDGER = path.join(__dirname, 'design-ratchet.json')
const UPDATE = process.argv.includes('--update')
const KINDS = ['color', 'radius', 'font', 'height']
const NAMED = 'black|white|red|green|blue|yellow|orange|purple|gray|grey|silver|maroon|navy|teal|olive|lime|aqua|fuchsia|pink|brown|gold|cyan|magenta'
const COLOR_PROPS = /^(?:color|background(?:-color)?|border(?:-(?:top|right|bottom|left))?(?:-color)?|outline(?:-color)?|fill|stroke|box-shadow|text-shadow|caret-color|accent-color|text-decoration-color|column-rule-color)$/i
const REACT_COLOR = /^(?:color|background(?:Color|Image)?|border(?:Top|Right|Bottom|Left)?(?:Color)?|outline(?:Color)?|fill|stroke|boxShadow|textShadow|caretColor|accentColor)$/

// Drop var(--x, fallback) fallbacks: a raw value inside a fallback is not what renders under Hermes.
function stripVarFallbacks(v) {
  let out = '', i = 0
  while (i < v.length) {
    const j = v.indexOf('var(', i)
    if (j < 0) { out += v.slice(i); break }
    out += v.slice(i, j) + 'var('
    let k = j + 4, depth = 1, name = ''
    while (k < v.length && depth) {
      const c = v[k]
      if (c === '(') depth++
      else if (c === ')') depth--
      if (depth === 1 && c === ',') { while (k < v.length && depth) { k++; if (v[k] === '(') depth++; else if (v[k] === ')') depth-- } break }
      if (depth) name += c
      k++
    }
    out += name + ')'
    i = k + (v[k] === ')' ? 1 : 0)
  }
  return out
}
function rawColors(value) {
  const v = stripVarFallbacks(value)
  const hits = v.match(new RegExp(`#[0-9a-f]{3,8}\\b|\\b(?:rgba?|hsla?)\\(|\\b(?:${NAMED})\\b`, 'gi')) || []
  return hits.length
}
function classify(prop, value) {
  const p = prop.trim().toLowerCase(), v = value.trim()
  const out = []
  if (COLOR_PROPS.test(p) || /^--[a-z0-9-]*(?:bg|color|fg|line|stroke|text|ink|surface|accent)[a-z0-9-]*$/.test(p)) { const n = rawColors(v); for (let i = 0; i < n; i++) out.push('color') }
  if (/^border(?:-(?:top|bottom)-(?:left|right))?-radius$/.test(p) && !/^(?:0|0px|inherit|var\([^)]*\))(?:\s*!important)?$/.test(v)) out.push('radius')
  if (p === 'font-size' && !/^(?:var\(|inherit|[\d.]+r?em\b|[\d.]+%)/.test(v)) out.push('font')
  if (/^(?:height|min-height|line-height)$/.test(p) && /\b\d+(?:\.\d+)?px\b/.test(v)) out.push('height')
  return out
}
function scanCss(css, add) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '')
  for (const d of clean.matchAll(/(?:^|[;{\s])(-{0,2}[a-z][a-z0-9-]*)\s*:\s*([^;{}]+)/gi)) {
    if (/^(?:https?|data)$/i.test(d[1])) continue
    for (const kind of classify(d[1], d[2])) add(kind)
  }
}
function scanFile(file) {
  const text = fs.readFileSync(file, 'utf8')
  const counts = Object.fromEntries(KINDS.map(k => [k, 0]))
  const add = kind => { counts[kind]++ }
  let syntax
  try { syntax = acorn.parse(text, { ecmaVersion: 'latest', sourceType: 'module' }) } catch { return counts }
  // An object with a viewBox is an <svg>'s props: its width/height size the icon, not a control (no CSS height).
  const isSvgProps = node => node.type === 'ObjectExpression' && node.properties.some(q => (q.key?.name || q.key?.value) === 'viewBox')
  const walk = node => {
    if (!node || typeof node !== 'object') return
    if (isSvgProps(node)) return
    if (node.type === 'TemplateLiteral') for (const q of node.quasis) { const s = q.value.cooked || ''; if (/[:{]/.test(s)) scanCss(s, add) }
    if (node.type === 'Literal' && typeof node.value === 'string' && /[a-z-]\s*:\s*\S/.test(node.value) && /[;{]|^\s*[a-z-]+\s*:/.test(node.value)) scanCss(node.value, add)
    if (node.type === 'Property' && node.value && node.value.type === 'Literal') {
      const key = node.key?.name || node.key?.value || ''
      const v = node.value.value
      if (REACT_COLOR.test(key) && typeof v === 'string') { const n = rawColors(v); for (let i = 0; i < n; i++) add('color') }
      if (/^border(?:Top|Bottom)?(?:Left|Right)?Radius$/.test(key) && v !== 0 && v !== '0' && !(typeof v === 'string' && /^var\(/.test(v))) add('radius')
      if (key === 'fontSize' && (typeof v === 'number' || /px$/.test(String(v)))) add('font')
      if (/^(?:height|minHeight|lineHeight)$/.test(key) && (typeof v === 'number' && key !== 'lineHeight' || /px$/.test(String(v)))) add('height')
    }
    for (const value of Object.values(node)) if (Array.isArray(value)) value.forEach(walk); else if (value && value.type) walk(value)
  }
  walk(syntax)
  return counts
}
function scanTree(dir, base = dir, out = {}) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name)
    if (entry.isDirectory()) { scanTree(file, base, out); continue }
    if (!entry.name.endsWith('.js')) continue
    const c = scanFile(file)
    if (KINDS.some(k => c[k])) out[path.relative(base, file).replaceAll('\\', '/')] = c
  }
  return out
}

const failures = []
let proved = 0
// Mutation probes: each must be counted (or not) exactly as stated.
const probes = [
  ['hex colour in CSS', 'const c = `.a{color:#fff}`', 'color', 1],
  ['rgba background', 'const c = `.a{background:rgba(0,0,0,.4)}`', 'color', 1],
  ['named colour', 'const c = `.a{border:1px solid white}`', 'color', 1],
  ['inline colour', 'const s = { color: "#123456" }', 'color', 1],
  ['token colour', 'const c = `.a{color:var(--ui-text-primary)}`', 'color', 0],
  ['fallback inside var', 'const c = `.a{color:var(--ui-text-primary, #fff)}`', 'color', 0],
  ['colour-mix of tokens', 'const c = `.a{background:color-mix(in srgb,var(--ui-accent) 10%,transparent)}`', 'color', 0],
  ['pill radius', 'const c = `.a{border-radius:999px}`', 'radius', 1],
  ['token radius', 'const c = `.a{border-radius:var(--fw-r1)}`', 'radius', 0],
  ['svg icon size', "jsx('svg', { width: 14, height: 14, viewBox: '0 0 16 16' })", 'height', 0],
  ['react control height', 'const s = { height: 22 }', 'height', 1],
  ['px font', 'const c = `.a{font-size:13px}`', 'font', 1],
  ['rem font', 'const c = `.a{font-size:.75rem}`', 'font', 0],
  ['inline font', 'const s = { fontSize: 12 }', 'font', 1],
  ['control height', 'const c = `.a{height:28px}`', 'height', 1],
  ['percent height', 'const c = `.a{height:100%}`', 'height', 0],
  ['comment', 'const c = `/* color:#fff; height:30px */ .a{display:block}`', 'color', 0]
]
const tmp = fs.mkdtempSync(path.join(process.env.HERMES_SCRATCH_DIR || process.env.TMPDIR || require('os').tmpdir(), 'design-ratchet-'))
try {
  for (const [name, text, kind, want] of probes) {
    fs.writeFileSync(path.join(tmp, 'probe.js'), text)
    const got = scanFile(path.join(tmp, 'probe.js'))[kind]
    if (got !== want) failures.push(`guard mutation: ${name} counted ${got}, want ${want}`)
    else proved++
  }
} finally { fs.rmSync(tmp, { recursive: true, force: true }) }

const now = scanTree(SRC)
const totals = Object.fromEntries(KINDS.map(k => [k, Object.values(now).reduce((s, c) => s + c[k], 0)]))
let ledger = fs.existsSync(LEDGER) ? JSON.parse(fs.readFileSync(LEDGER, 'utf8')) : null
if (!ledger) {
  if (!UPDATE) failures.push('no ledger: run node checks/design-ratchet.cjs --update once to record the baseline')
  ledger = { note: 'Design ratchet ledger. Counts may only go down; checks/design-ratchet.cjs --update lowers them.', totals: {}, files: {} }
}
const rose = []
for (const [file, c] of Object.entries(now)) {
  const was = ledger.files[file]
  for (const k of KINDS) {
    const limit = was ? was[k] || 0 : 0
    if (c[k] > limit) rose.push(`${file}: ${k} ${limit} -> ${c[k]}`)
  }
}
if (UPDATE) {
  // Lower-only: a file's limit becomes min(old, now); new files and rises are NOT accepted by --update.
  const files = {}
  for (const [file, c] of Object.entries(now)) {
    const was = ledger.files[file]
    const row = {}
    for (const k of KINDS) row[k] = was ? Math.min(was[k] || 0, c[k]) : (Object.keys(ledger.files).length ? 0 : c[k])
    if (KINDS.some(k => row[k])) files[file] = row
  }
  const out = { note: ledger.note, totals: Object.fromEntries(KINDS.map(k => [k, Object.values(files).reduce((s, c) => s + c[k], 0)])), files }
  fs.writeFileSync(LEDGER, JSON.stringify(out, null, 1) + '\n')
  console.log('design-ratchet: ledger written', JSON.stringify(out.totals))
}
if (!UPDATE) for (const r of rose) failures.push('raw design value added: ' + r)
for (const f of failures) console.error('FAIL: ' + f)
console.log(`design-ratchet: now ${JSON.stringify(totals)} ledger ${JSON.stringify(ledger.totals)}`)
console.log(`design-ratchet: PASS=${proved + (failures.length ? 0 : 1)} FAIL=${failures.length}`)
if (failures.length) process.exitCode = 1
