'use strict'
// VISION "Never" 3 (accent only on the one primary and on keyboard focus) and register GEM-083: no glyph in the UI may
// render as a colour emoji. Hermes' font stack (apps/desktop/src/styles.css --dt-font-sans) ends in 'Segoe UI Emoji' /
// 'Noto Color Emoji', so an emoji-capable character with no text variation selector (U+FE0E) after it is drawn as a
// coloured picture: P3 measured the Video and Audio play button "▶" as a blue tile (161 of 924 px blue), while the
// computed style said transparent/grey. Measured in the gate's Chromium 149 (a probe page):
// ▶ ◀ ↖ ⚠ 🔒 🔇 🔊 colour without U+FE0E and grey with it; ■ ⛶ ⟲ ⚑ ♪ ★ ❚ are not emoji-capable and stay grey.
// Rule: every character with the Unicode property Emoji (except the keycap bases 0-9 # *) inside a string or template
// literal of the bundled source is followed by U+FE0E, or the control uses an SVG icon (shared/ui/icons.js).
//   node checks/no-color-emoji.cjs [plugin.js] [--src <dir>] [--list]
const fs = require('fs')
const path = require('path')
const acorn = require('acorn')

const ROOT = path.resolve(__dirname, '..')
const SRC_ARG = process.argv.indexOf('--src')
const SRC = SRC_ARG > 0 ? path.resolve(process.argv[SRC_ARG + 1]) : path.join(ROOT, 'desktop', 'film-suite', 'src')
const EMOJI = /(?![0-9#*])\p{Emoji}/u

function files(dir) {
  const out = []
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name)
    if (fs.statSync(p).isDirectory()) out.push(...files(p))
    else if (name.endsWith('.js')) out.push(p)
  }
  return out
}

function walk(node, visit) {
  if (!node || typeof node.type !== 'string') return
  visit(node)
  for (const key of Object.keys(node)) {
    const v = node[key]
    if (Array.isArray(v)) v.forEach(x => walk(x, visit))
    else if (v && typeof v.type === 'string') walk(v, visit)
  }
}

const hits = []
for (const file of files(SRC)) {
  const text = fs.readFileSync(file, 'utf8')
  const ast = acorn.parse(text, { ecmaVersion: 'latest', sourceType: 'module', locations: true })
  walk(ast, node => {
    let value = null
    if (node.type === 'Literal' && typeof node.value === 'string' && !node.regex) value = node.value
    else if (node.type === 'TemplateElement') value = node.value.cooked ?? node.value.raw
    if (!value) return
    const chars = [...value]
    chars.forEach((ch, i) => {
      if (EMOJI.test(ch) && chars[i + 1] !== '\uFE0E') {
        hits.push(`${path.relative(SRC, file).replace(/\\/g, '/')}:${node.loc.start.line} ${ch} U+${ch.codePointAt(0).toString(16).toUpperCase()} in ${JSON.stringify(value.slice(0, 60))}`)
      }
    })
  })
}

if (process.argv.includes('--list') || hits.length) for (const h of hits) console.log(h)
if (hits.length) {
  console.log(`no-color-emoji: FAIL count=${hits.length} (a glyph that Hermes' font stack draws as a colour emoji; add U+FE0E or use an SVG icon)`)
  process.exit(1)
}
console.log('no-color-emoji: PASS count=0')
