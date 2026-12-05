'use strict'
// Static no-instructions gate over the bundled renderer source (lane p0-fe; VISION "Never" 1, rest of sort P0-2).
// checks/no-instructions.cjs renders 36 page states and never sees a text that only appears on failure: a refusal,
// an error, a toast, a disabled reason, a retry hint, a drop-zone line. This check reads every module tools/build.cjs
// bundles (desktop/film-suite/src/**/*.js, parsed with acorn, comments are not texts) and judges each string literal
// and template literal by the place it lands in:
//   text    (why / reason / error / message / text / note / issue / hint / unavailable / blocked keys, the children of a
//            non-button element, Error(...), note/setNote/setIssue/setError/onNotice/refuse/reject/bad/fail/invalid
//            calls, returned, assigned or bound strings): a reason names the fact, in the same rules as the backend
//            test tests/backend/test_no_instruction_texts.py (no clause opening with an imperative verb, no closing
//            "first", no "try again"), plus no "again", "retry", "then" or "Nothing starts".
//   tooltip (title / aria-label keys): the action name plus its shortcut. An imperative opening is the action
//            ("Move (V)"); a second sentence, a later imperative clause, "first", "try again" or "Nothing starts" is
//            explanation.
//   label   (children of a button, label keys): the action; no "first", "then", "try again".
// Every place: a drop zone has no sentence ("Drop …", "Drag …", "Release …", "Hold …" are never shown text).
//   node checks/no-instructions-src.cjs [plugin.js] [--list]   (the plugin argument is accepted like every gate check;
//   the source is what it is built from: tools/build.cjs --check in the gate proves the two are the same)
const fs = require('fs')
const path = require('path')
const acorn = require('acorn')

const ROOT = path.resolve(__dirname, '..')
// --src <dir>: scan another tree (the base's src, for the red line); default the worktree's src.
const SRC_ARG = process.argv.indexOf('--src')
const SRC = SRC_ARG > 0 ? path.resolve(process.argv[SRC_ARG + 1]) : path.join(ROOT, 'desktop', 'film-suite', 'src')
const LIST = process.argv.includes('--list')

// Agent-facing texts (exempt, listed below): a refusal the page bridge returns to Hermes names the next
// tool call ("open_result it first", "refine_edit_selection {cancel: true}"), because Hermes needs the next step.
// Only the text argument of refuse()/reject() inside these bridge files is exempt; every other string in them is
// judged like any other (they also render UI). None of these texts is shown in the UI: the bridges answer
// acknowledgeBridgeAction / the suite action reply only.
const AGENT_FILES = [
  'image/selection/sel-agent.js',               // continuo_image_action refusals (Select and Mask)
  'image/workbench/parts/use-image-bridge.js',  // continuo_image_action refusals (open_result, LoRA tiles, state)
  'music/timeline/parts/use-music-timeline-bridge.js', // continuo_music_action refusals
  'script/page/script-write.js'                 // continuo_suite_action script writes (script_not_open)
]
const AGENT_CALLS = new Set(['refuse', 'reject'])
// In the same files the ok-answers' message / note keys are agent-facing too (a reply to Hermes, never rendered).
const AGENT_KEYS = new Set(['message', 'note'])
// Agent-only texts outside the bridge files: [file, regex on the text, reason]. Each is a refusal of an apply()
// that only the page bridge calls (one caller each, use-image-bridge.js), naming the tool's own parameters.
const AGENT_TEXTS = [
  ['image/canvas-nav/canvas-view.js', /give a zoom number with center/, 'set_canvas apply(): only use-image-bridge.js calls view.apply'],
  ['image/compare/use-image-compare.js', /give a and b/, 'compare apply(): only use-image-bridge.js calls surface.apply'],
  ['image/compare/use-image-survey.js', /give ids/, 'survey apply(): only use-image-bridge.js calls surface.apply']
]

// Same verb lists as the backend test (tests/backend/test_no_instruction_texts.py).
const STRONG = 'choose|pick|approve|reopen|select|wait|try|retry|give|send|name|use|put|locate|fix|ask|start|type|shorten|' +
  'omit|separate|unlink|resolve|list|read|reload|refresh|restart|install|connect|press|click|enter|describe|draw|' +
  'provide|configure|enable|turn|switch|please|merge|repeat|bind|align|speed|go|play|let|drag|release|stay|check'
const WEAK = 'set|add|open|write|create|import|load|make|drop|record|mark|place|move|save|run|remove|delete|rename|' +
  'download|edit|trim|split|cancel|close|stop|plan|apply|shoot|keep|analyse|analyze|update|finish|prepare|adjust'
const OBJECT = '(?:a|an|the|this|that|these|those|it|its|them|one|two|your|some|either|any|another|each|every|exactly|' +
  'only|both|again|until|back|shortly|in|up|out|with|from|to|what|whole|all|other|at\\s+least)\\b'
const NOT_VERB = '(?!\\s+(?:is|are|was|were|cannot|can|could|does|has|have|needs?|will|would|must|takes|makes|unavailable|blocked|failed|pending|·)\\b)'
const IMPERATIVE = new RegExp(`^(?:(?:${STRONG})\\b${NOT_VERB}|(?:${WEAK})\\s+${OBJECT})`, 'i')
// "first" closing a clause is an order of steps; "the first", "newest first" (a sort order) are not.
const FIRST = /(?<!\b(?:the|newest|oldest|kept|centre|bottom|top|picture track) )\bfirst\b\s*(?:$|[.;,:!?)(]|then\b|or\b|and\b)/i
const TRY_AGAIN = /\btry (?:again|other|another)\b/i
const AGAIN = /\bagain\b/i
const RETRY = /\bretry(?:ing)?\b/i
const THEN = /\bthen\b/i
const NOTHING_STARTS = /\bnothing starts\b/i
// A drop-zone or drag sentence: "Drop a video here …", "Drag a picture onto …", "Hold Space to pan", "… · drag to move".
const DROP_ZONE = /(?:^|[.;:!?·,]\s*)(?:(?:drop|drag|release)\s+(?:a|an|the|it|them|one|here|onto|on|to|where|over|along|up|edges|and|or|takes)|hold\s+(?:space|shift|alt|ctrl))\b/i
const CLAUSE = /(?:[.;:!?]\s+|\s+-\s+|\s+\u2014\s+|\s+·\s+|,\s+or\s+|\s+and\s+(?=(?:retry|try|start|reopen|choose|pick|press|click)\b))/
const SENTENCE_2 = /[a-z0-9)”%][.!?]\s+[A-Z“"{]/
// An imperative with a purpose clause is an instruction in any place ("Open a project to cut its takes").
const PURPOSE = new RegExp(`^(?:${STRONG}|${WEAK})\\s+(?:a|an|the|two|one|some|your)\\s+[\\w ]+?\\bto\\s+[a-z]+`, 'i')
const ASKS = /^(?:choose|pick|select|wait|click|press|type|enter|turn|tap|drag|hold|release|let|analyse|analyze|check|open|describe)\s+(?:a|an|the|this|that|it|them|one|two|some|your|something|until|to|beats|for|another)\b/i
// Places where a text is a reason (a refusal, an error, a disabled reason, a note): a clause that opens with an
// imperative is the next step there. A bare one-clause text in children/label is a name ("Turn on", "Add to cut").
const REASON_KEYS = new Set(['why', 'reason', 'error', 'message', 'note', 'issue', 'unavailable', 'blocked', 'detail'])

// False positives: [regex on the text, one-line reason]. Nothing else is exempt.
const EXEMPT = [
  [/^Speed ramps\b/, '"Speed" is the noun (a Deliver format capability), not the verb'],
  [/^Space play · J K L shuttle · /, 'a key legend: key + action pairs ("Enter add", "Esc close"), the action-plus-shortcut form itself'],
  [/^Select and Mask$/, 'the name of the Photoshop-style refine workspace (a command name)'],
  [/^(?:Drop|Release) to (?:open|import|restore|use|add)\b/, 'drag-time affordance: rendered only while a drag is over the zone (Hermes drop-affordance)'],
  [/^(?:Generate again|Again) · /, 'the label of the re-run action itself (Chain: "Generate again · N changes"), an action name'],
  [/^joins two adjacent clips on the storyline \(left, then right\)$/, 'the order of two clips, not a step; byte-equal mirror of backend timeline/schema.py']
]

const TEXT_KEYS = new Set(['why', 'reason', 'error', 'message', 'text', 'note', 'issue', 'hint', 'unavailable', 'blocked', 'detail', 'empty', 'line', 'wait'])
const TIP_KEYS = new Set(['title', 'aria-label'])
const LABEL_KEYS = new Set(['label'])
const TEXT_CALLS = new Set(['Error', 'note', 'setNote', 'setIssue', 'setError', 'onNotice', 'refuse', 'reject', 'bad', 'fail', 'invalid', 'notify', 'toast', 'setMessage', 'setWhy', 'setReason', 'setDrag', 'patchChooser'])
const TEXT_CALL_RE = /^set[A-Z]\w*(?:Error|Note|Issue|Why|Reason|Message|Hint)$/
// A variable's name says where its string lands: addTitle / dotTitle are tooltips, generateWhy / waitWhy reasons.
const varKind = name => /title$/i.test(name) ? 'tooltip' : /(?:why|reason|error|issue|note|blocked|message|hint)$/i.test(name) ? 'reason' : /label$/i.test(name) ? 'label' : 'text'
const BUTTONS = /^(?:button|a|FwButton|Button|ToolbarButton|IconButton|ChipButton)$/

// Clauses keep their places (an interpolation-only head "{}" stays as an empty first clause).
// A tooltip's head may name the object and then the action after a middle dot ("Scene 3 · go there"); its later
// clauses are cut only at sentence punctuation.
const TIP_CLAUSE = /(?:[.;:!?]\s+|\s+-\s+|\s+\u2014\s+)/
function clauses(t, re = CLAUSE) { return t.trim().split(re).map(c => c.trim().replace(/^["'(“{}\s]+/, '')) }

function judge(text, kind, reasonish) {
  const t = text.replace(/\s+/g, ' ').trim()
  if (/[{};]\s*\n|\n\s*[.#@][\w-]|#version/.test(text)) return null // CSS / shader source, not a text
  for (const [re] of EXEMPT) if (re.test(t)) return null
  if (!/[A-Za-z]{2,}\s+[A-Za-z]/.test(t)) return null // a prose text has at least two words
  if (/^[a-z0-9_.-]+(?: [a-z0-9_.-]+)*$/.test(t) && !/\s(?:first|again|then|retry)\b/.test(t)) return null // class lists, ids
  if (NOTHING_STARTS.test(t)) return 'nothing-starts'
  if (TRY_AGAIN.test(t)) return 'try-again'
  if (FIRST.test(t)) return 'first'
  if (DROP_ZONE.test(t)) return 'drop-zone'
  if (THEN.test(t)) return 'then'
  const cl = clauses(t)
  if (kind === 'text') {
    if (PURPOSE.test(t)) return 'imperative'
    if (RETRY.test(t)) return 'retry'
    if (AGAIN.test(t)) return 'again'
    // A reason, a sentence or a text of several clauses: any imperative clause is a next step.
    if ((reasonish || /[.!?]$/.test(t) || cl.length > 1) && cl.some(c => c && IMPERATIVE.test(c))) return 'imperative'
    // A bare text that opens with a verb that only ever asks the user ("Select a sound clip", "Turn a light on",
    // "Wait until …", "Click something …"); an action label has its own kind (a button's children, label keys).
    if (cl.some(c => c && ASKS.test(c))) return 'imperative'
    return null
  }
  if (kind === 'tooltip') {
    if (SENTENCE_2.test(t)) return 'second-sentence'
    if (clauses(t, TIP_CLAUSE).slice(1).some(c => c && IMPERATIVE.test(c))) return 'imperative'
    // A gesture with a purpose explains what happens ("Kept · click to unkeep", "Detected tempo · click to use it").
    if (/(?:^|[·:]\s*)(?:click|double-click|drag|press)\s+to\b/i.test(t)) return 'explains'
    return null
  }
  return null // label: the checks above
}

function textOf(node) {
  if (!node) return null
  if (node.type === 'Literal' && typeof node.value === 'string') return node.value
  if (node.type === 'TemplateLiteral') return node.quasis.map(q => q.value.cooked).join('{}')
  return null
}
function calleeName(c) {
  if (!c) return ''
  if (c.type === 'Identifier') return c.name
  if (c.type === 'MemberExpression' && !c.computed && c.property.type === 'Identifier') return c.property.name
  return ''
}
function keyName(p) {
  if (p.computed) return ''
  if (p.key.type === 'Identifier') return p.key.name
  if (p.key.type === 'Literal') return String(p.key.value)
  return ''
}

function scanFile(abs, rel) {
  const src = fs.readFileSync(abs, 'utf8')
  const ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'module', locations: true, allowHashBang: true })
  const found = []
  const agentFile = AGENT_FILES.includes(rel)
  const seen = new Set()
  const take = (node, kind, agent, reasonish) => {
    const t = textOf(node)
    if (t == null || seen.has(node)) return
    seen.add(node)
    const verdict = judge(t, kind, reasonish)
    const agentText = AGENT_TEXTS.some(([f, re]) => f === rel && re.test(t))
    if (verdict) found.push({ file: rel, line: node.loc.start.line, kind, verdict, text: t, agent: agent || agentText })
  }
  // walk(node, kind, tag, agent): kind = where a string at this node lands (null: not shown text).
  const walk = (node, kind, tag, agent) => {
    if (!node || typeof node.type !== 'string') return
    switch (node.type) {
      case 'Literal': case 'TemplateLiteral':
        if (kind) take(node, kind === 'reason' ? 'text' : kind, agent, kind === 'reason')
        if (node.type === 'TemplateLiteral') for (const e of node.expressions) walk(e, kind, tag, agent)
        return
      case 'ConditionalExpression': walk(node.test, null, tag, agent); walk(node.consequent, kind, tag, agent); walk(node.alternate, kind, tag, agent); return
      case 'LogicalExpression': walk(node.left, node.operator === '&&' ? null : kind, tag, agent); walk(node.right, kind, tag, agent); return
      case 'BinaryExpression':
        if (node.operator === '+') { walk(node.left, kind, tag, agent); walk(node.right, kind, tag, agent) } else { walk(node.left, null, tag, agent); walk(node.right, null, tag, agent) }
        return
      case 'ArrayExpression': for (const e of node.elements) walk(e, kind, tag, agent); return
      case 'ReturnStatement': walk(node.argument, 'text', tag, agent); return
      case 'ArrowFunctionExpression':
        for (const p of node.params) walk(p, null, tag, agent)
        walk(node.body, node.body.type === 'BlockStatement' ? null : 'text', tag, agent); return
      case 'VariableDeclarator': walk(node.init, node.id && node.id.type === 'Identifier' ? varKind(node.id.name) : 'text', tag, agent); return
      case 'AssignmentExpression': walk(node.left, null, tag, agent); walk(node.right, 'text', tag, agent); return
      case 'Property': {
        const k = keyName(node)
        const vk = REASON_KEYS.has(k) ? 'reason' : TEXT_KEYS.has(k) ? 'text' : TIP_KEYS.has(k) ? 'tooltip' : LABEL_KEYS.has(k) ? 'label'
          : k === 'children' ? (BUTTONS.test(tag || '') ? 'label' : 'text') : null
        walk(node.value, vk, tag, agent || (agentFile && AGENT_KEYS.has(k))); return
      }
      case 'NewExpression': case 'CallExpression': {
        const name = calleeName(node.callee)
        walk(node.callee, null, tag, agent)
        if (name === 'jsx' || name === 'jsxs') {
          const head = node.arguments[0]
          const t = head && (head.type === 'Identifier' ? head.name : textOf(head)) || ''
          node.arguments.forEach((a, i) => walk(a, null, i === 1 ? t : tag, agent))
          return
        }
        const textCall = TEXT_CALLS.has(name) || TEXT_CALL_RE.test(name)
        const isAgent = agentFile && AGENT_CALLS.has(name)
        for (const a of node.arguments) walk(a, textCall ? 'reason' : null, tag, isAgent || agent)
        return
      }
      case 'ImportDeclaration': case 'ExportAllDeclaration': return
      case 'TaggedTemplateExpression': return
    }
    for (const key of Object.keys(node)) {
      if (key === 'loc' || key === 'type' || key === 'start' || key === 'end') continue
      const v = node[key]
      if (Array.isArray(v)) for (const c of v) walk(c, null, tag, agent)
      else if (v && typeof v.type === 'string') walk(v, null, tag, agent)
    }
  }
  walk(ast, null, '', false)
  return found
}

function files(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) files(p, out)
    else if (e.name.endsWith('.js')) out.push(p)
  }
  return out
}

const all = []
for (const abs of files(SRC)) all.push(...scanFile(abs, path.relative(SRC, abs).split(path.sep).join('/')))
const exempt = all.filter(f => f.agent)
const bad = all.filter(f => !f.agent)
const show = f => `  ${f.file}:${f.line} [${f.kind}/${f.verdict}] ${JSON.stringify(f.text.length > 160 ? f.text.slice(0, 157) + '…' : f.text)}`
if (LIST) {
  console.log(`agent-facing (exempt, ${exempt.length}):`)
  for (const f of exempt) console.log(show(f))
}
for (const f of LIST ? bad : bad.slice(0, 5)) console.log(show(f))
if (bad.length) {
  console.log(`no-instructions-src: FAIL count=${bad.length} (exempt agent-facing ${exempt.length})`)
  process.exit(1)
}
console.log(`no-instructions-src: PASS count=0 (exempt agent-facing ${exempt.length})`)
