// Scene Fountain <-> editor elements.
//
// The editor holds one paragraph per element; a scene is stored as Fountain text
// (studio.script/1, backend/film-suite/dashboard/script/fountain.py `elements`). `read` follows
// the backend classifier rule for rule (so a page count from the editor equals the backend's
// derived.pages), keeping three things the backend folds into Action: Shot, a cue still
// waiting for its dialogue, and whether a line was forced with `!`. `write` is canonical
// Fountain that the backend classifier reads back to the same types: one blank line between
// blocks, none inside a speech, forcing characters only where a line would be misread.

export const TYPES = ['heading', 'action', 'character', 'parenthetical', 'dialogue', 'transition', 'shot']
export const LABEL = {
  heading: 'Scene Heading', action: 'Action', character: 'Character', parenthetical: 'Parenthetical',
  dialogue: 'Dialogue', transition: 'Transition', shot: 'Shot', centered: 'Centered', lyric: 'Lyric', page_break: 'Page Break'
}
export const HEADING_RE = /^(?:int|ext|est|int\.?\/ext|i\/e)[. ]/i
const TRANSITION_RE = /^[^a-z]*TO:$/
const EXTENSION_RE = /\s*\([^()]*\)/g
const SHOT_RE = /^(?:ANGLE ON|ANGLE|CLOSE ON|CLOSE UP|CLOSE-UP|CLOSEUP|EXTREME CLOSE|ECU|CU|INSERT|POV|WIDE ON|WIDE SHOT|WIDE|MEDIUM SHOT|MEDIUM|TWO SHOT|ESTABLISHING|AERIAL|BACK TO|REVERSE ON|REVERSE|TRACKING|OVER THE SHOULDER|OTS|SERIES OF SHOTS|MONTAGE|ON )\b/

export function isHeading(line) {
  const s = String(line).trim()
  if (s.startsWith('.') && !s.startsWith('..') && s.length > 1) return true
  return HEADING_RE.test(s)
}

/** Backend `_is_cue`: an upper-case line (extensions aside) that is no heading or transition. */
export function isCue(line) {
  const s = String(line).trim()
  if (!s) return false
  if (s.startsWith('@')) return s.length > 1
  if (/^[!.>~=#]/.test(s) || s.startsWith('[[') || isHeading(s)) return false
  const name = s.replace(/\^$/, '').trimEnd().replace(EXTENSION_RE, '')
  if (name.includes(':')) return false
  return /[A-Z]/.test(name) && !/[a-z]/.test(name) && !TRANSITION_RE.test(s)
}

/** A lone upper-case line (no dialogue under it): a Shot, a cue still waiting, or Action. */
function lone(line) {
  const s = line.trim()
  if (!/[A-Z]/.test(s) || /[a-z]/.test(s) || /^[!.>~=#@]/.test(s) || TRANSITION_RE.test(s)) return null
  if (SHOT_RE.test(s)) return 'shot'
  if (/[.!?]$/.test(s)) return null
  return s.replace(EXTENSION_RE, '').split(/\s+/).filter(Boolean).length <= 3 ? 'character' : 'shot'
}

/** A lone upper-case line of at most three words (extensions aside): a cue typed in full on an Action line. */
export const isLoneCue = line => lone(String(line).trim()) === 'character'

/** A lone upper-case line that opens with a shot word (CLOSE ON, WIDE, INSERT, POV …): a Shot, also when typed as Action. */
export function isShotLine(line) {
  const s = String(line).trim()
  return lone(s) === 'shot' && SHOT_RE.test(s)
}

const normalize = text => String(text || '').replace(/^\ufeff/, '').replace(/\r\n?/g, '\n')

/**
 * One scene's Fountain -> [{type, text, dual?, forced?}] (text may hold "\n": a line break
 * inside the element). Same blocks and types as the backend classifier, plus Shot.
 */
export function read(text) {
  const out = []
  const blocks = []
  let current = []
  for (const line of normalize(text).split('\n')) {
    if (line.trim()) current.push(line)
    else if (current.length) { blocks.push(current); current = [] }
  }
  if (current.length) blocks.push(current)
  for (let block of blocks) {
    let first = block[0].trim()
    if (isHeading(first) && !out.length) {
      out.push({ type: 'heading', text: first.startsWith('.') ? first.slice(1) : first })
      block = block.slice(1)
      if (!block.length) continue
      first = block[0].trim()
    }
    if (block.length === 1 && first === '===') { out.push({ type: 'page_break', text: '===' }); continue }
    if (block.length === 1 && first.startsWith('>') && first.endsWith('<')) { out.push({ type: 'centered', text: first.slice(1, -1).trim() }); continue }
    if (block.length === 1 && (first.startsWith('>') || (TRANSITION_RE.test(first) && !first.startsWith('!')))) {
      out.push({ type: 'transition', text: first.startsWith('>') ? first.slice(1).trim() : first })
      continue
    }
    if (block.every(line => line.trim().startsWith('~'))) { out.push({ type: 'lyric', text: block.map(line => line.trim().slice(1).trim()).join('\n') }); continue }
    if (block.length >= 2 && isCue(block[0])) {
      let cue = first.startsWith('@') ? first.slice(1) : first
      const dual = cue.endsWith('^')
      if (dual) {
        cue = cue.slice(0, -1).trimEnd()
        for (let k = out.length - 1; k >= 0; k--) {
          const previous = out[k]
          if (!['dialogue', 'parenthetical', 'character'].includes(previous.type)) break
          previous.dual = true
          if (previous.type === 'character') break
        }
      }
      out.push({ type: 'character', text: cue, ...(dual ? { dual: true } : {}) })
      let speech = []
      const flush = () => { if (speech.length) { out.push({ type: 'dialogue', text: speech.join('\n'), ...(dual ? { dual: true } : {}) }); speech = [] } }
      for (const line of block.slice(1)) {
        const s = line.trim()
        if (s.startsWith('(') && s.endsWith(')')) { flush(); out.push({ type: 'parenthetical', text: s, ...(dual ? { dual: true } : {}) }) }
        else speech.push(s)
      }
      flush()
      continue
    }
    const forced = block[0].startsWith('!')
    const body = block.map((line, i) => (i === 0 && line.startsWith('!') ? line.slice(1) : line)).join('\n')
    const kind = !forced && block.length === 1 ? lone(first) : null
    out.push({ type: kind || 'action', text: kind ? first : body, ...(forced ? { forced: true } : {}) })
  }
  return out
}

function actionNeedsForce(text) {
  const first = text.split('\n')[0]
  const s = first.trim()
  if (!s) return false
  if (/^[!@.>~=#]/.test(s) || s.startsWith('[[') || isHeading(s) || TRANSITION_RE.test(s)) return true
  if (text.split('\n').every(line => line.trim().startsWith('~'))) return true
  return /[A-Z]/.test(s) && !/[a-z]/.test(s)
}

const SPEECH_PART = new Set(['parenthetical', 'dialogue'])

/** [{type, text, dual?}] -> canonical scene Fountain (empty elements are dropped). */
export function write(elements) {
  const lines = []
  let previous = null
  let dualSeen = 0
  for (const element of elements) {
    const raw = String(element.text || '')
    const text = raw.split('\n').map(line => line.replace(/\s+$/, '')).join('\n')
    if (!text.trim() && element.type !== 'page_break') continue
    const inSpeech = SPEECH_PART.has(element.type) && previous && (previous.type === 'character' || SPEECH_PART.has(previous.type))
    if (lines.length && !inSpeech) lines.push('')
    const textLines = text.split('\n').filter(line => line.trim() || !SPEECH_PART.has(element.type))
    switch (element.type) {
      case 'heading': {
        const one = text.replace(/\n/g, ' ').trim()
        lines.push(isHeading(one) && !one.startsWith('.') ? one : (one.startsWith('.') ? one : '.' + one))
        break
      }
      case 'character': {
        let cue = text.replace(/\n/g, ' ').trim().toUpperCase()
        if (!isCue(cue)) cue = '@' + cue
        if (element.dual) { dualSeen++; if (dualSeen % 2 === 0) cue += ' ^' }
        lines.push(cue)
        break
      }
      case 'parenthetical': {
        const one = text.replace(/\n/g, ' ').trim()
        lines.push(one.startsWith('(') && one.endsWith(')') ? one : `(${one.replace(/^\(|\)$/g, '')})`)
        break
      }
      case 'dialogue': lines.push(...textLines.map(line => line.trim())); break
      case 'transition': {
        const one = text.replace(/\n/g, ' ').trim().toUpperCase()
        lines.push(TRANSITION_RE.test(one) ? one : '> ' + one)
        break
      }
      case 'shot': lines.push(text.replace(/\n/g, ' ').trim().toUpperCase()); break
      case 'centered': lines.push(`> ${text.replace(/\n/g, ' ').trim()} <`); break
      case 'lyric': lines.push(...textLines.map(line => '~' + line.trim())); break
      case 'page_break': lines.push('==='); break
      default: lines.push((actionNeedsForce(text) ? '!' : '') + textLines[0], ...textLines.slice(1))
    }
    if (element.type !== 'character' && !SPEECH_PART.has(element.type)) dualSeen = 0
    previous = element
  }
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop()
  return lines.join('\n')
}

/**
 * Fountain from anywhere (Hermes, mail, Highland) -> scenes of elements. Title page,
 * boneyard, notes, sections and synopses are left out; a heading starts a new scene.
 */
export function readPasted(text) {
  let lines = normalize(text).replace(/\/\*[\s\S]*?(\*\/|$)/g, '').replace(/\[\[[\s\S]*?\]\]/g, '').split('\n')
  let start = 0
  while (start < lines.length && !lines[start].trim()) start++
  if (start < lines.length && /^[A-Za-z][A-Za-z0-9 _-]{0,39}:/.test(lines[start]) && !isHeading(lines[start])) {
    let end = start
    while (end < lines.length && lines[end].trim()) end++
    if (lines.slice(start, end).every(line => /^[A-Za-z][A-Za-z0-9 _-]{0,39}:/.test(line) || /^[ \t]/.test(line))) lines = lines.slice(end)
  }
  lines = lines.filter(line => !/^\s*#/.test(line) && !(/^\s*=/.test(line) && !/^\s*===/.test(line)))
    .map(line => (isHeading(line) ? line.replace(/\s+#[^#\s]+#\s*$/, '') : line).replace(/\s+$/, ''))
  const scenes = []
  let current = []
  let blank = true
  for (const line of lines) {
    if (blank && line.trim() && isHeading(line) && current.some(l => l.trim())) { scenes.push(current); current = [] }
    current.push(line)
    blank = !line.trim()
  }
  if (current.some(l => l.trim())) scenes.push(current)
  return scenes.map(scene => read(scene.join('\n')))
}

/** The speaker of a cue: no extensions, no ^ and @, upper case. */
export function speakerOf(cue) {
  let name = String(cue).trim()
  if (name.endsWith('^')) name = name.slice(0, -1).trimEnd()
  if (name.startsWith('@')) name = name.slice(1)
  while (name.endsWith(')') && name.includes('(')) name = name.slice(0, name.lastIndexOf('(')).trimEnd()
  return name.toUpperCase()
}

/** Heading parts: {prefix, place, time} (time after the last " - "). */
export function headingParts(text) {
  const s = String(text)
  const m = /^((?:int\.?\/ext|ext\.?\/int|i\/e|int|ext|est)\.?\s*)/i.exec(s)
  const prefix = m ? m[1] : ''
  const rest = s.slice(prefix.length)
  const dash = rest.lastIndexOf(' - ')
  return dash >= 0 ? { prefix, place: rest.slice(0, dash), time: rest.slice(dash + 3), dash: prefix.length + dash } : { prefix, place: rest, time: null, dash: -1 }
}
