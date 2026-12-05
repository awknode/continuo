'use strict'
// w41-img-a F1: Vary one setting, CFG on the Raw preset. Krea's own CFG is cond + g*(cond - uncond), ComfyUI's is
// uncond + s*(cond - uncond), so Krea g = ComfyUI g - 1. The suggested Raw cells were [current, 2.5, 3.5, 5] (Krea
// 1.5 / 2.5 / 4); they become [current, 3.5, 4.5, 5.5] = the artist's recipe, the official Krea 3.5, and one above.
// Turbo keeps [1, 1.3, 1.6].  node checks/vary-raw-cfg.cjs [vary-max-cells.js]   (runs the source function)
const path = require('path')
const fs = require('fs')
const SRC = path.join(__dirname, '..', 'desktop', 'film-suite', 'src', 'image', 'vary', 'vary-max-cells.js')
let pass = 0, fail = 0
const step = (ok, what) => { ok ? pass++ : fail++; console.log(`${ok ? 'ok' : 'FAIL'}: ${what}`) }
const text = fs.readFileSync(process.argv[2] ? path.resolve(process.argv[2]) : SRC, 'utf8')
const a = text.indexOf('function varyDefaultValues(')
const b = text.indexOf('\n}\n', a) + 3
if (a < 0 || b < 3) throw new Error('varyDefaultValues not found')
const varyUnique = values => values.filter((value, index) => values.findIndex(other => other === value) === index)
// eslint-disable-next-line no-new-func
const varyDefaultValues = new Function('varyUnique', 'varyRandomSeed', text.slice(a, b) + '\nreturn varyDefaultValues')(varyUnique, () => 7)
const cfg = { id: 'cfg' }
const cells = current => JSON.stringify(varyDefaultValues(cfg, current))
step(cells({ profile: 'raw', cfg: 3.5 }) === '[3.5,4.5,5.5]', `Raw at the artist's 3.5: ${cells({ profile: 'raw', cfg: 3.5 })}`)
step(cells({ profile: 'raw', cfg: 3 }) === '[3,3.5,4.5,5.5]', `Raw at another value keeps it first: ${cells({ profile: 'raw', cfg: 3 })}`)
step(cells({ profile: 'raw', cfg: 4.5 }) === '[4.5,3.5,5.5]', `Raw at the official 4.5: ${cells({ profile: 'raw', cfg: 4.5 })}`)
step(cells({ profile: 'turbo', cfg: 1 }) === '[1,1.3,1.6]', `Turbo unchanged: ${cells({ profile: 'turbo', cfg: 1 })}`)
step(varyDefaultValues(cfg, { profile: 'raw', cfg: 2 }).length <= 4, 'never more than four cells')
console.log(`${pass + fail} steps, ${fail ? `${fail} failed` : 'all passed'}`)
process.exit(fail ? 1 : 0)
