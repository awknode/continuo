// Lane w34-fix item 5 (MOD-006 / IMG-223 follow-up): plain words as a structured JSON caption (prompt_grammar
// ideogram_json). Found live (Install 138): "Wide on the ferry. Ferry cabin, night." went out with the same sentence
// in high_level_description, background AND the one element, under a thin style block, and the model drew its own grey
// "Image blocked by safety filter" card; the model card's template caption (Comfy-Org workflow_templates
// image_ideogram4_t2i.json: a full style_description with color_palette, a background distinct from the elements, framed
// elements with bbox + desc + color_palette) renders cleanly through the same graph. So the words are split into what
// they say: the framing (wide / close / medium ...) goes to style.photo, the time of day to style.lighting, the first
// sentence (or the part before " at / in / on ") is the subject element, the rest is the background; no field repeats
// another. Pure, no imports: checks/caption-json.cjs runs it directly.
// Lane w35-ui item 6 (MOD-006, found live, seed 0): with the terse words verbatim in high_level_description the
// model painted "Image blocked by safety filter" as text over a real scene; one full descriptive sentence there rendered
// clean. So the summary is built as ONE sentence (framing -> "A ... shot", subject, setting, time-of-day light), >= 20
// words, keeping every word the artist wrote; never the raw fragments.

const SHOTS = [
  [/\b(extreme\s+wide|establishing)\b/i, 'Extreme wide shot'], [/\bwide\b/i, 'Wide shot'], [/\b(extreme\s+close[- ]?up|ecu)\b/i, 'Extreme close-up'],
  [/\bclose[- ]?up\b|\bclose\b/i, 'Close-up'], [/\bmedium\b|\bmid[- ]?shot\b/i, 'Medium shot'], [/\bover[- ]the[- ]shoulder\b/i, 'Over-the-shoulder shot'],
  [/\blow[- ]angle\b/i, 'Low-angle shot'], [/\bhigh[- ]angle\b/i, 'High-angle shot']
]
// The light each time of day gives the summary sentence (same order as TIMES); no time: soft natural light.
const LIGHT_WORDS = ['warm lamp light falling across deep natural shadows', 'low soft dawn light through a gentle haze',
  'warm low sun casting long soft shadows', 'soft natural daylight']
const STOP = new Set(['a', 'an', 'the', 'on', 'in', 'at', 'of', 'to', 'and', 'with', 'by', 'for', 'is', 'are', 'it'])
const DETERMINER = /^(?:a|an|the|this|that|these|those|his|her|their|its|our|my|your|one|two|three|some)\s/i
const TIMES = [
  [/\bnight\b|\bmidnight\b/i, 'Night: low practical light, soft pools of lamp light, deep natural shadows', ['#1B2230', '#2E3A4F', '#C9A86A', '#5B6573', '#0E1218']],
  [/\bdawn\b|\bsunrise\b/i, 'Early dawn light, low soft sun, gentle haze', ['#3C4A5E', '#C9A27E', '#E8D6C0', '#7A8796', '#2A2F38']],
  [/\bdusk\b|\bsunset\b|\bevening\b|\bgolden hour\b/i, 'Warm low evening sun, long soft shadows', ['#3A3340', '#C47F4A', '#E9C79A', '#6C6A73', '#22202A']],
  [/\bnoon\b|\bmidday\b|\bday(light)?\b|\bmorning\b|\bafternoon\b/i, 'Soft natural daylight', ['#7A8C9E', '#D9D4C7', '#5E6B5A', '#A89F8E', '#3B4048']]
]
const NEUTRAL = ['#2F3437', '#6B7177', '#A7A39A', '#D8D3C8', '#4A5560']
const PLACE_WORDS = /\s+(?:at|in|on|inside|outside|by|near|under|over)\s+/i

const clean = s => String(s || '').replace(/\s+/g, ' ').replace(/^[\s,.;:-]+|[\s,.;:-]+$/g, '')
const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : s)
const strip = (s, re) => clean(String(s || '').replace(new RegExp(re.source, 'gi'), ' ').replace(/\b(?:shot|angle)\b/gi, ' '))

/** The caption object for plain words; high_level_description is one sentence built from the artist's words (w35-ui item 6). */
export function captionFromWords(raw) {
  const text = clean(raw)
  const shot = SHOTS.find(([re]) => re.test(text))
  const time = TIMES.find(([re]) => re.test(text))
  let rest = text
  if (shot) rest = strip(rest, shot[0])
  if (time) rest = strip(rest.replace(new RegExp(`\\b(?:at|in|by|during)\\s+(?:the\\s+)?(?=(?:${time[0].source}))`, 'gi'), ' '), time[0])
  const sentences = rest.split(/[.!?]+\s*/).map(clean).filter(Boolean)
  let subject = '', setting = ''
  let prep = 'in'
  if (sentences.length > 1) { subject = sentences[0]; setting = sentences.slice(1).join('. ') }
  else if (sentences.length === 1) { const m = PLACE_WORDS.exec(sentences[0]); if (m && m.index > 0) { subject = sentences[0].slice(0, m.index); setting = sentences[0].slice(m.index + m[0].length); prep = m[0].trim().toLowerCase() } else subject = sentences[0] }
  subject = clean(subject.replace(/^(?:on|in|at|inside|aboard)\s+/i, ''))
  setting = clean(setting)
  if (!subject) subject = setting || text
  if (!setting || setting.toLowerCase() === subject.toLowerCase()) setting = ''
  const palette = time ? time[2] : NEUTRAL
  return {
    high_level_description: summarySentence({ text, shot, time, subject, setting, prep }),
    style_description: {
      aesthetics: 'Naturalistic cinematic film still, grounded and observational, realistic textures and materials',
      lighting: time ? time[1] : 'Soft natural light with gentle contrast',
      photo: `${shot ? shot[1] : 'Medium shot'}, 35mm lens, eye level, shallow depth of field, fine film grain`,
      medium: 'Photograph',
      color_palette: palette
    },
    compositional_deconstruction: {
      background: setting ? `${cap(setting)}, the surrounding setting, softly detailed` : 'The surrounding setting of the scene, softly detailed and slightly out of focus',
      elements: [{ type: 'obj', bbox: [180, 150, 900, 850], desc: `${cap(subject)}, the main subject, clearly framed`, color_palette: palette.slice(1, 4) }]
    }
  }
}

// A word as a sentence-inner word: a phrase opening its own sentence in the artist's text ("Ferry cabin") is a common
// noun (lower case, given "the"); a capital inside a sentence ("on Anna") is a name and stays as written.
function nounPhrase(phrase, text) {
  const p = clean(String(phrase || '').replace(/[.!?;]+/g, ',')).replace(/^(?:of|on|in|at|inside|aboard)\s+/i, '')
  if (!p) return ''
  if (DETERMINER.test(p)) return p[0].toLowerCase() + p.slice(1)
  const first = p.split(' ')[0]
  const opensSentence = new RegExp(`(?:^|[.!?]\\s*)${first.replace(/[^\w-]/g, '')}\\b`).test(text)
  if (/^[A-Z]/.test(first) && !opensSentence) return p
  return 'the ' + p[0].toLowerCase() + p.slice(1)
}

function timePhrase(word) {
  const w = word.toLowerCase()
  if (/^(evening|morning|afternoon)$/.test(w)) return `in the ${w}`
  if (w === 'daylight') return 'in daylight'
  if (w === 'day') return 'by day'
  return `at ${w}`
}

/** w35-ui item 6 (MOD-006): one full descriptive sentence from the parsed parts, >= 20 words, every artist word in it. */
function summarySentence({ text, shot, time, subject, setting, prep }) {
  const shotWord = shot ? (text.match(shot[0]) || [''])[0].toLowerCase() : ''
  const framing = shotWord ? (/(up|shot)$/.test(shotWord) ? shotWord : `${shotWord} shot`) : 'medium shot'
  const timeWord = time ? (text.match(time[0]) || [''])[0] : ''
  const light = time ? LIGHT_WORDS[TIMES.indexOf(time)] : 'soft natural light with gentle contrast'
  const who = nounPhrase(subject, text) || 'the scene'
  const where = setting ? nounPhrase(setting, text) : ''
  let s = `A quiet cinematic ${framing} of ${who}${where ? `, ${prep} ${where}` : ''}${timeWord ? ` ${timePhrase(timeWord)}` : ''}, in ${light}`
  // Every content word the artist wrote stays in the sentence (a word the parts above dropped is named here).
  const has = new Set((s.toLowerCase().match(/[a-z0-9][a-z0-9'-]*/g) || []))
  const missing = [...new Set((text.match(/[A-Za-z0-9][A-Za-z0-9'-]*/g) || []).filter(w => !STOP.has(w.toLowerCase()) && !has.has(w.toLowerCase())))]
  if (missing.length) s += `, with ${missing.join(' ')}`
  return `${s}, realistic textures and a calm, grounded, observational mood.`
}

/** What the page sends for a target's prompt grammar: a JSON object prompt goes as written; plain words go as the caption. */
export function captionPrompt(grammar, text) {
  if (grammar !== 'ideogram_json') return text
  const raw = String(text || '').trim()
  if (raw.startsWith('{')) { try { const v = JSON.parse(raw); if (v && typeof v === 'object' && !Array.isArray(v)) return raw } catch { /* plain words below */ } }
  return JSON.stringify(captionFromWords(raw))
}

/** One quiet fact under Prompt for a JSON-caption model (the page cannot tell the model's own blocked card from a picture). */
export function captionPromptNote(grammar) {
  return grammar === 'ideogram_json' ? 'Reads JSON captions · plain words go out as a built caption' : ''
}
