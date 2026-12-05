#!/usr/bin/env node
'use strict'
// Lane w39-p2-detail2 item 2: the wordings the orchestrator decided (first pass's list 2, 3, 6-11), pinned on the BUILT bundle.
// node checks/decided-words.cjs [plugin.js]
const fs = require('fs')
const path = require('path')
const bundle = fs.readFileSync(path.resolve(process.argv[2] || path.join(__dirname, '..', 'desktop', 'film-suite', 'plugin.js')), 'utf8')
const backend = fs.readFileSync(path.join(__dirname, '..', 'backend', 'film-suite', 'dashboard', 'routes', 'projects', 'sample_1.py'), 'utf8')
let pass = 0, fail = 0
const step = (ok, what) => { ok ? pass++ : fail++; console.log(`${ok ? 'ok' : 'FAIL'}: ${what}`) }
const Q = s => s.replace(/'/g, '"') // the bundler writes string literals in double quotes
const has = s => bundle.includes(s) || bundle.includes(Q(s))
const grab = name => { const a = bundle.indexOf(`function ${name}(`); if (a < 0) return null; let d = 0, i = bundle.indexOf('{', a); for (; i < bundle.length; i++) { if (bundle[i] === '{') d++; else if (bundle[i] === '}' && --d === 0) break } return bundle.slice(a, i + 1) }
// 2: the Sample film's first Cut version names the change.
step(/label="Sample film opened"/.test(backend), '2: Cut History first row of the Sample film reads "Sample film opened"')
// 3: Script import rows.
const srw = grab('scriptRowWords')
const words = srw && new Function('SCRIPT_FORMATS', `${srw}; return scriptRowWords`)({ fountain: 'Fountain', fdx: 'Final Draft' })
step(Boolean(words) && words('import fountain script.fountain') === 'Imported Fountain · script.fountain' && words('import fountain sample') === 'Imported Fountain' && words('import fdx Pilot.fdx') === 'Imported Final Draft · Pilot.fdx' && words('import fountain') === 'Imported Fountain' && words('write script') === 'Write script',
  `3: Script History reads "Imported Fountain · <file>", never "sample" ${words ? JSON.stringify([words('import fountain script.fountain'), words('import fountain sample')]) : 'scriptRowWords missing'}`)
step(/name=manifest\["script"\]/.test(backend), '3: the sample imports under its file name (script.fountain)')
// 6: one spelling of the reasons after "·": sentence case.
const lower = ['Undo · nothing to undo', 'Redo · nothing to redo', '· nothing to ${', '· no take shown', '· this model has n', 'Keyframe · working', 'Not placed · the ', 'Not placed · no project']
step(lower.every(s => !bundle.includes(s)), `6: no lower-case reason after · (${JSON.stringify(lower.filter(s => bundle.includes(s)))})`)
step(['Undo · Nothing to undo', '· No take shown', '· Nothing to ${'].every(s => bundle.includes(s)), '6: the sentence-case forms are in the bundle')
// 7: Generate · No prompt on Image and Video.
step(!bundle.includes('Write a prompt first') && !bundle.includes('Add a prompt or picture') && has("`Generate · ${generateWhy || 'No prompt'}`") && bundle.includes('`Generate · ${why}`'), '7: Generate · No prompt (Image and Video), no instruction as a reason')
// 8: Video: no "Nothing." and no fit sentence as text.
step(!/children: ['"]Nothing\.['"]/.test(bundle) && has("icon: 'history', testid: 'fsh-history-empty'"), '8: an empty Video History is the quiet well, not "Nothing."')
// 9: Audio: Beats · basic, the reason in the tooltip; no lane sentence.
step(has("'Beats · basic'") && has("'Basic beats · Beat This! failed'") && !bundle.includes('lanes need the song engine') && bundle.includes('Needed by ${missing.length} lanes: '), '9: Beats · basic with the reason as tooltip; the song-engine count is a tooltip fact')
// 10: Jobs: Import · shot 01, no model-id row for an import.
const jr = ['promptStart', 'jobRunName'].map(grab)
const imp = bundle.match(/(?:const|var) IMPORT_TARGET_ID = [^\n]+\n(?:const|var) isImportJob = [^\n]+\n(?:const|var) importName = [^\n]+/)
let run = null
if (jr.every(Boolean) && imp) run = new Function('RUN_PROMPT_MAX', `${imp[0]}\n${jr.join('\n')}; return [jobRunName, isImportJob]`)(48)
step(Boolean(run) && run[0]({ module: 'image', targetId: 'filmsuite-import-v1', modelLabel: 'Import', label: 'shot-01.png' }) === 'Import · shot 01' && run[1]({ targetId: 'filmsuite-import-v1' }) === true && run[0]({ module: 'image', modelLabel: 'Krea 2 Turbo', label: 'a harbour' }) === 'Krea 2 Turbo · a harbour',
  `10: an import row reads "Import · shot 01" ${run ? run[0]({ module: 'image', targetId: 'filmsuite-import-v1', modelLabel: 'Import', label: 'shot-01.png' }) : 'jobRunName missing'}`)
step(/const namedId = !isImportJob\(job\)/.test(bundle), '10: an import has no model-id row in Details')
// 11: the song's place is project-relative.
const pot = grab('projectOutputText')
const rel = pot && new Function(`${pot}; return projectOutputText`)()
step(Boolean(rel) && rel({ folder: 'D:\\P\\Sample film\\sound\\harbour-pad.mp3', projectFolder: 'D:\\P\\Sample film' }, 'Sample film') === '\u2039Sample film\u203a\\sound\\harbour-pad.mp3' && /['"]data-testid['"]: ['"]aud-insp-name['"], title: track \? \(?projectOutputText\(/.test(bundle),
  '11: the Audio song name\'s tooltip is ‹Sample film›\\sound\\harbour-pad.mp3, never the full path')
console.log(`w39-decided-words: PASS=${pass} FAIL=${fail}`)
process.exit(fail ? 1 : 0)
