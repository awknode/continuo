'use strict'
// Static vocabulary gate (lane p5c-voc; charter Video VID-054, charter Frame decision 7, rows FRM-001 / HER-029).
// One name for each thing in every text a person (or Hermes, who repeats it to the artist) reads:
//   the page is "Video", never "Shoot"; the product is "Continuo", never "Film Suite" (except the approved Start
//   lockup kicker, board C-lockup: Film Suite small and spaced above the wordmark) and never "FLUX 3" / "Flux 3".
// Scanned:
//   renderer  every module tools/build.cjs bundles (desktop/film-suite/src/**/*.js, parsed with acorn: comments are
//             not texts): every string literal and template literal quasi, CSS comments inside template strings
//             removed. Ids, test ids, class names, route paths and tool names are lowercase ("shoot", "film-suite",
//             "continuo_use_in_shoot") and never match the case-sensitive words.
//   backend   every .py under backend/film-suite (comments and docstrings are not texts): every string literal, so
//             refusals, error messages, job labels, event titles and the agent tool description rows are all judged.
// Exempt: only the EXEMPT rows below (file + exact text + one-line reason). Nothing else.
//   node checks/vocabulary.cjs [plugin.js] [--src <renderer src dir>] [--backend <backend dir>]
//   (the plugin argument is accepted like every gate check; the source is what it is built from: tools/build.cjs
//   --check in the gate proves the two are the same). Exit 1 on any hit, with file:line and the text.
const fs = require('fs')
const path = require('path')
const acorn = require('acorn')

const ROOT = path.resolve(__dirname, '..')
const argAt = name => { const i = process.argv.indexOf(name); return i > 0 ? path.resolve(process.argv[i + 1]) : null }
const SRC = argAt('--src') || path.join(ROOT, 'desktop', 'film-suite', 'src')
const BACKEND = argAt('--backend') || path.join(ROOT, 'backend', 'film-suite')

const WORDS = [
  [/\bShoot\b/, 'Shoot (the page is Video)'],
  [/Film Suite/, 'Film Suite (the product is Continuo)'],
  [/\bFLUX 3\b|\bFlux 3\b/, 'FLUX 3 (model-neutral text)']
]
// lane w33-design GEM-206 (DESIGN.md §1 principle 5: "Banned words: Generating, queued, pane, yet"; register rows GEM-001,
// GEM-012, GEM-054, VID-080/081, MED-047): a state is a value, never a promise of later or a developer word. Judged on the
// renderer only (what a person reads on the page and Hermes repeats); a text counts when it reads as words (two words with a
// space, no code punctuation), so ids, CSS and route paths never match.
const PAGE_WORDS = [
  [/\byet\b/i, 'yet (a state is a value: "Not saved", never "not saved yet")'],
  [/\bqueued\b/i, 'queued (the job word is Waiting)'],
  [/\bGenerating\b/, 'Generating (the job word is Running)'],
  [/\bpanes?\b/i, 'pane (name the part: Media, inspector)'],
  [/\bworkflow\b/i, 'workflow (developer word)'],
  [/\b(?:payload|endpoint|snapshot|lease|undefined|NaN)\b/, 'developer word']
]
// w45-s15 item 5 (GEM-163, the design notes): the place is called "Local". Judged on every renderer
// text (also refusal sentences with code punctuation such as "is a link; ..."), comments are not texts.
const PLACE_WORD = /\bthis PC\b/i
const isWords = t => /[A-Za-z]{2,} [A-Za-z]{2,}/.test(t) && !/[{};<>]|=>|\$\{|^[.#@]|https?:|^\s*\//.test(t) && t.length < 240
let pageHits = 0
const judgePage = (rel, line, text) => {
  if (PLACE_WORD.test(text) && !exempt(rel, text)) { pageHits++; hits.push(`src/${rel}:${line}  this PC (the place is called Local)  ${JSON.stringify(text.length > 160 ? text.slice(0, 157) + '…' : text)}`); return }
  if (!isWords(text) || exempt(rel, text)) return
  for (const [re, why] of PAGE_WORDS) if (re.test(text)) { const d = DEFERRED.find(([t, f, x]) => t === 'src' && f === rel && x === text); if (d) { deferred.push(`src/${rel}:${line}  DEFERRED (${d[3]})  ${JSON.stringify(text)}`); return } pageHits++; hits.push(`src/${rel}:${line}  ${why}  ${JSON.stringify(text.length > 160 ? text.slice(0, 157) + '…' : text)}`); return }
}
// [file relative to its tree, exact text, reason]
const EXEMPT = [
  ['project/start/project-start-screen.js', 'Film Suite', 'the approved Start lockup kicker above "Continuo" (charter Frame, board C-lockup, Schriftzug A)'],
  ['catalog/legacy-state-migration.js', 'FLUX 3', 'model name of a historical FLUX take (receipt fact, like "MiniMax H3"); FRM-001 is about the plugin name, a model keeps its name'],
  ['dashboard/generation/registry.py', 'FLUX 3', 'catalog display name of the FLUX model (paid, not offered; pinned by submit-equivalence E12/E10); a model keeps its name'],
  ['catalog/legacy-state-migration.js', 'This PC', 'the old stored provider label the migration maps to "Local" (data, never shown)'],
  ['image/module/film-suite-image-module.js', 'fw-kbd fim-queued', 'a class name (CSS hook), never shown'],
  ['music/map/words-lane.js', 'a an the and but or nor so yet to of in on at by for from with as if than that this these those ', 'the stop-word list the Words lane skips (data, never shown)'],
  ['dashboard/script/pdf.py', '<< /Producer (Continuo Film Suite) /Title (%s) >>', 'PDF producer metadata = the approved lockup "Continuo" + subtitle "Film Suite"']
]
// Hits in files lane p5c-voc may not edit (task "Owned files"): listed for the owner, printed on every run, and
// pinned EXACTLY (file + text), so a new hit anywhere still fails. Remove a row when its owner changes the text.
const DEFERRED = [
  // w33-design GEM-206: these refusals mirror the backend's timeline ops word for word (ops_pro.py / ops_audio.py, pinned by
  // tests/backend/fixtures/timeline); change both sides together in a timeline lane.
  ['src', 'timeline/ops/timeline-pro.js', ' (sound is not retimed yet)', 'mirror of backend timeline ops_pro.py refusal'],
  ['src', 'timeline/view/timeline-cut-edit.js', ' changes speed: speed is not copied yet', 'timeline lane: copy of a retimed clip']
]
const exempt = (rel, text) => EXEMPT.some(([f, t]) => f === rel && t === text)
const deferred = []

const hits = []
const judge = (tree, rel, line, text) => {
  const clean = text.replace(/\/\*[\s\S]*?\*\//g, '')
  for (const [re, why] of WORDS) {
    if (!re.test(clean) || exempt(rel, text)) continue
    const d = DEFERRED.find(([t, f, x]) => t === tree && f === rel && x === text)
    if (d) { deferred.push(`${tree}/${rel}:${line}  DEFERRED (${d[3]})  ${JSON.stringify(text)}`); return }
    hits.push(`${tree}/${rel}:${line}  ${why}  ${JSON.stringify(text.length > 160 ? text.slice(0, 157) + '…' : text)}`)
    return
  }
}

const walkFiles = (dir, ext, out = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (e.name === 'node_modules' || e.name === '__pycache__') continue
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walkFiles(p, ext, out)
    else if (e.name.endsWith(ext)) out.push(p)
  }
  return out
}

// ---- renderer ----------------------------------------------------------------------------------------------
const visit = (node, fn) => {
  if (!node || typeof node.type !== 'string') return
  fn(node)
  for (const k of Object.keys(node)) {
    if (k === 'loc' || k === 'start' || k === 'end') continue
    const v = node[k]
    if (Array.isArray(v)) v.forEach(c => c && typeof c.type === 'string' && visit(c, fn))
    else if (v && typeof v.type === 'string') visit(v, fn)
  }
}
let rendererFiles = 0
for (const file of walkFiles(SRC, '.js')) {
  const rel = path.relative(SRC, file).split(path.sep).join('/')
  const src = fs.readFileSync(file, 'utf8')
  const ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'module', locations: true, allowHashBang: true })
  rendererFiles++
  visit(ast, n => {
    if (n.type === 'Literal' && typeof n.value === 'string') { judge('src', rel, n.loc.start.line, n.value); judgePage(rel, n.loc.start.line, n.value) }
    else if (n.type === 'TemplateElement') { const t = n.value.cooked == null ? n.value.raw : n.value.cooked; judge('src', rel, n.loc.start.line, t); judgePage(rel, n.loc.start.line, t) }
  })
}

// ---- backend -----------------------------------------------------------------------------------------------
// A small Python lexer: comments are skipped; a triple-quoted string that opens a statement (only whitespace before
// it on its line) is a docstring and skipped; every other string literal (any prefix, implicit concatenation parts
// judged one by one) is a text.
function pyStrings(src) {
  const out = []
  let i = 0, line = 1
  const n = src.length
  while (i < n) {
    const c = src[i]
    if (c === '\n') { line++; i++; continue }
    if (c === '#') { while (i < n && src[i] !== '\n') i++; continue }
    const pre = /^[rRbBuUfF]{0,2}(?=['"])/.exec(src.slice(i, i + 3))
    const isStart = pre && (i === 0 || !/[A-Za-z0-9_]/.test(src[i - 1]))
    if (isStart) {
      const q0 = i + pre[0].length
      const triple = src.startsWith(src[q0].repeat(3), q0)
      const quote = triple ? src[q0].repeat(3) : src[q0]
      const startLine = line
      const lineStart = src.lastIndexOf('\n', i - 1) + 1
      const docstring = triple && /^\s*$/.test(src.slice(lineStart, i))
      let j = q0 + quote.length, body = ''
      while (j < n && !src.startsWith(quote, j)) {
        if (src[j] === '\\') { body += src[j] + (src[j + 1] || ''); if (src[j + 1] === '\n') line++; j += 2; continue }
        if (src[j] === '\n') { line++; if (!triple) break }
        body += src[j]; j++
      }
      i = j + quote.length
      if (!docstring) out.push([startLine, body])
      continue
    }
    i++
  }
  return out
}
let backendFiles = 0
for (const file of walkFiles(BACKEND, '.py')) {
  const rel = path.relative(BACKEND, file).split(path.sep).join('/')
  backendFiles++
  for (const [line, text] of pyStrings(fs.readFileSync(file, 'utf8'))) judge('backend/film-suite', rel, line, text)
}

if (!rendererFiles || !backendFiles) { console.error(`vocabulary: nothing scanned (renderer ${rendererFiles}, backend ${backendFiles})`); process.exit(2) }
for (const h of hits) console.log(h)
for (const d of deferred) console.log(d)
console.log(`vocabulary: ${deferred.length} deferred to their owners; ${hits.length} hit(s) in ${rendererFiles} renderer + ${backendFiles} backend files (Shoot -> Video, Film Suite -> Continuo, FLUX 3 -> model-neutral)`)
process.exit(hits.length ? 1 : 0)
