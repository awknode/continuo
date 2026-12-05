'use strict'
// Media's human times and type lines (lane w36-media, HANDWRITING 7, 22): "Today 14:02", "Yesterday 09:10", "Nov 6",
// never "178 minutes ago"; lengths m:ss; a file's line "Video · MP4". node checks/media-human-when.cjs [plugin] [older file]
process.env.TZ = 'Europe/Berlin'
const path = require('path')
const fs = require('fs')
const DIR = path.join(__dirname, '..', 'desktop', 'film-suite', 'src', 'media', 'column')
let pass = 0, fail = 0
const step = (ok, what) => { ok ? pass++ : fail++; console.log(`${ok ? 'ok' : 'FAIL'}: ${what}`) }
const load = file => {
  const mod = { exports: {} }
  const day = fs.readFileSync(path.join(DIR, 'day-label.js'), 'utf8').replace(/export function dayLabel/, 'exports.dayLabel = function dayLabel')
  const dl = { exports: {} }; new Function('module', 'exports', day)(dl, dl.exports)
  const text = fs.readFileSync(file, 'utf8').replace(/^import .*$/m, '').replace(/export function (\w+)/g, 'exports.$1 = function $1')
  new Function('module', 'exports', 'dayLabel', text)(mod, mod.exports, dl.exports.dayLabel)
  return mod.exports
}
const file = process.argv[3] ? path.resolve(process.argv[3]) : path.join(DIR, 'human-when.js')
let m = {}
try { m = load(file) } catch (e) { console.log('FAIL: human-when.js loads (' + String(e.message).slice(0, 120) + ')'); fail++ }
const at = (y, mo, d, h, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime()
const now = at(2026, 11, 9, 21, 40)
const H = m.humanWhen || (() => null), C = m.clockText || (() => null), F = m.fileTileLine || (() => null)
step(H(at(2026, 11, 9, 18, 42), now) === 'Today 18:42', `three hours ago reads "Today 18:42" (${H(at(2026, 11, 9, 18, 42), now)})`)
step(H(at(2026, 11, 8, 9, 5), now) === 'Yesterday 09:05', `yesterday reads "Yesterday 09:05" (${H(at(2026, 11, 8, 9, 5), now)})`)
step(H(at(2026, 11, 6, 12), now) === 'Nov 6', `an older day reads its date (${H(at(2026, 11, 6, 12), now)})`)
step(H(at(2025, 11, 6, 12), now) === 'Nov 6, 2025', `another year carries the year (${H(at(2025, 11, 6, 12), now)})`)
step(H(0, now) === '' && H(NaN, now) === '', 'no time is an empty string, never "time not recorded" on a tile')
step(C(5.17) === '0:05' && C(31.5) === '0:32' && C(3725) === '1:02:05', `lengths are m:ss / h:mm:ss (${[C(5.17), C(31.5), C(3725)]})`)
step(F({ kind: 'video', label: 'shot-01.mp4' }) === 'Video · MP4' && F({ kind: 'audio', label: 'pad.mp3' }) === 'Sound · MP3' && F({ kind: 'image', label: 'x' }) === 'Picture',
  `a file's line is "Type · FORMAT" (${[F({ kind: 'video', label: 'shot-01.mp4' }), F({ kind: 'audio', label: 'pad.mp3' }), F({ kind: 'image', label: 'x' })]})`)
console.log(`media-human-when: ${pass + fail} steps, ${fail ? 'FAILED' : 'all passed'}`)
process.exit(fail ? 1 : 0)
