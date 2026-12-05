'use strict'
// WP8 B4 source guard: the Image radius scale. Pictures, canvas and thumb
// edges are square, controls round at most 4 px, no pills. A circle is kept
// only for a genuinely round indicator: `border-radius:50%` on a rule whose
// selector names a dot (dot, knob, thumb of a range, spinner, radio, swatch) or
// is the Grading colour wheel itself (.fw-dev-wheel, exactly).
// Scans every string/template in src/image and src/shared/ui (CSS lives in
// template literals) plus inline React style objects; comments are ignored.
const fs = require('fs')
const path = require('path')
const { ROOT, NM } = require('./lib/mount.cjs')
const acorn = require(path.join(NM, 'acorn'))
const roots = ['desktop/film-suite/src/image', 'desktop/film-suite/src/shared/ui'].map(dir => path.join(ROOT, dir))
const MAX_PX = 4
const ROUND_OK = /dot|knob|spin|radio|::-webkit-slider-thumb|::-moz-range-thumb|\.fw-obj-line::before$|^\.iwb-check$|^\.iwb-key i$|^\.iwb-none$|^\.stb-on$|^\.fw-dev-wheel$/i
// Wave 12 rule A (maintainer decision): the segment TRACK is Hermes SegmentedControl literally, rounded-[5px];
// 5 px is allowed only on the track rule itself (.fw-seg / .fim-model-chips, no descendant, no other selector).
const TRACK = /^(?:\.fw-seg|\.fw \.fim-model-chips)(?:\s*,\s*(?:\.fw-seg|\.fw \.fim-model-chips))*$/
// A picture edge (thumb, tile, frame, canvas, img) is square.
const PICTURE = /(?:-(?:g?tile|img|pic|thumb|th|frame|canvas|take|rbox)|(?:^|\s)img)$/

// Each value must be <= 4px per corner, 0, a var() of the token scale, or
// 50% on a round-indicator selector.
function badValue(value, selector) {
  const v = value.trim().replace(/\s*!important$/, '')
  if (/^(?:0|0px|inherit)$/.test(v)) return null
  const last = selector.split(',').map(s => s.trim().replace(/:{1,2}[a-z-]+(?:\([^)]*\))?$/i, ''))
  if (last.some(s => PICTURE.test(s))) return 'a picture edge is square'
  for (const part of v.split(/[\s/]+/).filter(Boolean)) {
    if (part === '0') continue
    if (/^var\(--fw-r[0-2]\)$/.test(part)) continue
    if (part === 'var(--fw-r-track)' && TRACK.test(selector.trim())) continue // w12-fix token for the Hermes track's 5 px; only on the track rule, value pinned below
    if (/^var\(/.test(part)) return `unknown radius token ${part}`
    const px = /^(\d*\.?\d+)px$/.exec(part)
    if (px) { if (Number(px[1]) === 5 && TRACK.test(selector.trim())) continue; if (Number(px[1]) > MAX_PX) return `${part} > ${MAX_PX}px`; continue }
    if (part === '50%' && ROUND_OK.test(selector)) continue
    return `${part} is not on the radius scale`
  }
  return null
}

// Token definitions are radius values too.
function scanCss(css, report) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '')
  for (const m of clean.matchAll(/--fw-r-track\s*:\s*([^;}]+)/g)) if (m[1].trim() !== '5px') report(`--fw-r-track: ${m[1].trim()} (the Hermes SegmentedControl track is exactly 5px)`)
  for (const m of clean.matchAll(/--fw-r(\d)\s*:\s*([^;}]+)/g)) {
    const why = badValue(m[2], '')
    if (why) report(`--fw-r${m[1]}: ${m[2].trim()} (${why})`)
  }
  for (const rule of clean.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
    const selector = rule[1].trim()
    for (const d of rule[2].matchAll(/border(?:-(?:top|bottom)-(?:left|right))?-radius\s*:\s*([^;}]+)/g)) {
      const why = badValue(d[1], selector)
      if (why) report(`${selector.slice(-80)} { border-radius:${d[1].trim()} } (${why})`)
    }
  }
}

function scanFile(file, rel, failures) {
  const text = fs.readFileSync(file, 'utf8')
  const report = line => msg => failures.push(`${rel}:${line}: ${msg}`)
  const syntax = acorn.parse(text, { ecmaVersion: 'latest', sourceType: 'module', locations: true })
  const walk = node => {
    if (!node || typeof node !== 'object') return
    if (node.type === 'TemplateLiteral') for (const q of node.quasis) { if (/radius|--fw-r\d/.test(q.value.cooked || '')) scanCss(q.value.cooked, report(q.loc.start.line)) }
    if (node.type === 'Literal' && typeof node.value === 'string' && /radius\s*:/.test(node.value)) scanCss(node.value.includes('{') ? node.value : `x{${node.value}}`, report(node.loc.start.line))
    // Inline style objects: { borderRadius: 7 } / '7px' / '50%'.
    if (node.type === 'Property' && /^border(?:Top|Bottom)?(?:Left|Right)?Radius$/.test(node.key?.name || node.key?.value || '')) {
      const v = node.value
      const value = v.type === 'Literal' ? (typeof v.value === 'number' ? v.value + 'px' : String(v.value)) : null
      if (value === null) failures.push(`${rel}:${node.loc.start.line}: borderRadius is not a literal`)
      else { const why = badValue(value, ''); if (why) failures.push(`${rel}:${node.loc.start.line}: borderRadius ${value} (${why})`) }
    }
    for (const value of Object.values(node)) if (Array.isArray(value)) value.forEach(walk); else if (value?.type) walk(value)
  }
  walk(syntax)
}

function scan(dirs, failures = [], base = path.join(ROOT, 'desktop/film-suite/src')) {
  for (const dir of dirs) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name)
      if (entry.isDirectory()) { scan([file], failures, base); continue }
      if (entry.name.endsWith('.js')) scanFile(file, path.relative(base, file).replaceAll('\\', '/'), failures)
    }
  }
  return failures
}

const failures = scan(roots)
const probes = [
  ['pill in CSS', 'const c = `.a{border-radius:999px}`', true],
  ['6px control', 'const c = `.a{height:28px;border-radius:6px}`', true],
  ['circle on a button', 'const c = `.fw-btn{border-radius:50%}`', true],
  ['inline pill', 'const s = { borderRadius: 7 }', true],
  ['large token', 'const c = `.fw{--fw-r1:6px}`', true],
  ['corner override', 'const c = `.a{border-top-left-radius:8px}`', true],
  ['4px control', 'const c = `.a{border-radius:4px}`', false],
  ['Hermes segment track 5px', 'const c = `.fw-seg,.fw .fim-model-chips{border-radius:5px}`', false],
  ['5px on a segment option', 'const c = `.fw-seg button{border-radius:5px}`', true],
  ['5px on another control', 'const c = `.fw-btn{border-radius:5px}`', true],
  ['6px on the track', 'const c = `.fw-seg{border-radius:6px}`', true],
  ['track token on the track', 'const c = `.fw{--fw-r-track:5px}.fw-seg,.fw .fim-model-chips{border-radius:var(--fw-r-track)}`', false],
  ['track token off the track', 'const c = `.fw{--fw-r-track:5px}.fw-btn{border-radius:var(--fw-r-track)}`', true],
  ['track token not 5px', 'const c = `.fw{--fw-r-track:9px}.fw-seg{border-radius:var(--fw-r-track)}`', true],
  ['token', 'const c = `.a{border-radius:var(--fw-r1)}`', false],
  ['square picture', 'const c = `.img{border-radius:0}`', false],
  ['rounded picture', 'const c = `.stb-img{border-radius:3px}`', true],
  ['rounded result box', 'const c = `.fim-rbox{border-radius:4px}`', true],
  ['rounded history thumb', 'const c = `.fw-hist-th{border-radius:4px}`', true],
  ['rounded img element', 'const c = `.lrb-ex img{border-radius:var(--fw-r1)}`', true],
  ['big shared token', 'const c = `.fw{--fw-r2:12px}`', true],
  ['scrollbar thumb', 'const c = `.a::-webkit-scrollbar-thumb{border-radius:2px}`', false],
  ['dot circle', 'const c = `.fw-live-dot{border-radius:50%}`', false],
  ['colour wheel', 'const c = `.fw-dev-wheel{border-radius:50%}`', false],
  ['beside the wheel', 'const c = `.fw-dev-wheel-read{border-radius:50%}`', true],
  ['comment', 'const c = `/* border-radius:999px */ .a{color:red}`', false]
]
const temporary = fs.mkdtempSync(path.join(process.env.HERMES_SCRATCH_DIR || process.env.TMPDIR, 'radius-scale-'))
let proved = 0
try {
  for (const [name, text, blocked] of probes) {
    fs.writeFileSync(path.join(temporary, 'probe.js'), text)
    if (Boolean(scan([temporary], [], temporary).length) !== blocked) failures.push('guard mutation: ' + name)
    else proved++
  }
} finally { fs.rmSync(temporary, { recursive: true, force: true }) }
for (const failure of failures) console.error('FAIL: ' + failure)
console.log(`radius-scale: PASS=${proved + (failures.length ? 0 : 1)} FAIL=${failures.length}`)
if (failures.length) process.exitCode = 1
