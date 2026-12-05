'use strict'
// Ideogram caption shape (lane w34-fix item 5, MOD-006 / IMG-223 follow-up). Found live (Install 138): plain words
// "Wide on the ferry. Ferry cabin, night." went out with the sentence copied into high_level_description, background AND
// the one element under a thin style block, and Ideogram 4 drew its own grey "Image blocked by safety filter" card; the
// model card's template caption (Comfy-Org workflow_templates image_ideogram4_t2i.json) renders cleanly through the same
// graph. This check runs the page's prompt function on plain words and asserts the template's shape: style with medium,
// lighting, photo and a color_palette; a background distinct from the element; an element with bbox + desc +
// color_palette; no field repeating the raw sentence except the summary. A JSON prompt goes as written; other grammars
// pass through. No GPU, no network.
// Lane w35-ui item 6 (MOD-006, found live): the summary copied the terse words ("Wide on the ferry. Ferry cabin,
// night.") and Ideogram 4 painted "Image blocked by safety filter" over a real scene; the same caption with one full
// descriptive sentence as high_level_description rendered clean. So the summary must be ONE sentence of >= 20 words that
// keeps every content word of the artist's input (never the raw fragments).
//   node checks/caption-json.cjs [plugin.js] [--src <src dir>]   (runs the source; the plugin arg is accepted like every gate check)
const fs = require('fs')
const path = require('path')
const SRC_ARG = process.argv.indexOf('--src')
const SRC = SRC_ARG > 0 ? path.resolve(process.argv[SRC_ARG + 1]) : path.join(__dirname, '..', 'desktop', 'film-suite', 'src')
let pass = 0, fail = 0
const step = (ok, what) => { ok ? pass++ : fail++; console.log(`${ok ? 'ok' : 'FAIL'}: ${what}`) }

function load() {
  const own = path.join(SRC, 'image', 'workbench', 'parts', 'caption-json.js')
  if (fs.existsSync(own)) {
    const text = fs.readFileSync(own, 'utf8').replace(/^export function /gm, 'function ')
    const mod = new Function(text + ';return { captionPrompt, captionPromptNote }')()
    return { prompt: mod.captionPrompt, note: mod.captionPromptNote }
  }
  // The base (c71e192f): imageTargetPrompt lived in use-image-target.js with no note; run that function alone.
  const text = fs.readFileSync(path.join(SRC, 'image', 'workbench', 'parts', 'use-image-target.js'), 'utf8')
  const a = text.indexOf('export function imageTargetPrompt'), body = text.slice(a).replace('export function imageTargetPrompt', 'function imageTargetPrompt')
  return { prompt: new Function(body + '\nreturn imageTargetPrompt')(), note: null }
}

const { prompt, note } = load()
const isHex = c => /^#[0-9A-Fa-f]{6}$/.test(c)
const cases = ['Wide on the ferry. Ferry cabin, night.', 'A red wooden fishing boat moored at a stone quay at dawn.', 'An old ferryman', 'Close-up of a gull on a wet railing',
  'Low angle on Anna at the harbour wall, evening.', 'Establishing shot. Harbour town. Morning fog.']
const STOP = new Set(['a', 'an', 'the', 'on', 'in', 'at', 'of', 'to', 'and', 'with', 'by', 'for', 'is', 'are', 'it'])
const tokens = s => (String(s).toLowerCase().match(/[a-z0-9][a-z0-9'-]*/g) || [])
const content = s => tokens(s).filter(w => !STOP.has(w))
for (const words of cases) {
  let c = null
  try { c = JSON.parse(prompt('ideogram_json', words)) } catch { c = null }
  const st = c && c.style_description, cd = c && c.compositional_deconstruction, els = cd && cd.elements
  // w35-ui item 6 (MOD-006): one full descriptive sentence, never the raw fragments, every artist word kept.
  const hl = c && typeof c.high_level_description === 'string' ? c.high_level_description : ''
  const have = new Set(tokens(hl)), missing = content(words).filter(w => !have.has(w))
  const short = tokens(words).length < 20
  step(Boolean(hl) && missing.length === 0 && hl.trim() !== words.trim() && /^[^.!?]+\.$/.test(hl.trim()) && (!short || tokens(hl).length >= 20) && !/\b(\w+) \1\b/i.test(hl),
    `"${words}": the summary is one full sentence (${tokens(hl).length} words, >= 20) holding every content word of the input ${JSON.stringify({ hl, missing })}`)
  step(Boolean(st) && ['aesthetics', 'lighting', 'photo', 'medium'].every(k => typeof st[k] === 'string' && st[k].length >= 8) && Array.isArray(st.color_palette) && st.color_palette.length >= 3 && st.color_palette.every(isHex),
    `"${words}": a full style (aesthetics, lighting, photo, medium, color_palette of hex colours) ${JSON.stringify(st)}`)
  const el = Array.isArray(els) && els[0]
  step(Array.isArray(els) && els.length >= 1 && els.every(e => e.type === 'obj' && Array.isArray(e.bbox) && e.bbox.length === 4 && typeof e.desc === 'string' && e.desc && Array.isArray(e.color_palette) && e.color_palette.every(isHex)),
    `"${words}": framed elements with bbox, desc and color_palette ${JSON.stringify(els)}`)
  const raw = words.trim().toLowerCase()
  step(Boolean(cd) && typeof cd.background === 'string' && cd.background.length > 0 && Boolean(el) && cd.background.toLowerCase() !== el.desc.toLowerCase() && cd.background.toLowerCase() !== raw && el.desc.toLowerCase() !== raw,
    `"${words}": background and element say different things, neither repeats the raw sentence ${JSON.stringify({ background: cd && cd.background, element: el && el.desc })}`)
}
// The live prompt: the framing and the time of day land in the style, the cabin in the background, the ferry in the element.
let live = null; try { live = JSON.parse(prompt('ideogram_json', cases[0])) } catch { live = null }
step(Boolean(live) && /wide/i.test(live.style_description.photo) && /night/i.test(live.style_description.lighting) && /cabin/i.test(live.compositional_deconstruction.background) && /ferry/i.test(live.compositional_deconstruction.elements[0].desc) && !/night/i.test(live.compositional_deconstruction.elements[0].desc),
  `"${cases[0]}": Wide -> photo, night -> lighting, cabin -> background, ferry -> element ${JSON.stringify(live)}`)
const json = '{"high_level_description": "a poster"}'
step(prompt('ideogram_json', json) === json, 'a prompt that already is a JSON object goes as written')
step(prompt('krea_prose', 'A harbour') === 'A harbour', 'other prompt grammars pass the words through')
step(typeof note === 'function' && /JSON caption/.test(note('ideogram_json')) && note('krea_prose') === '', 'the page has one quiet note for a JSON-caption model and none for others')
console.log(`caption-json: PASS=${pass} FAIL=${fail}`)
process.exit(fail ? 1 : 0)
