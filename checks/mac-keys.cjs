// Lane w41-mac-a item 3 (PR #2 487c2ff by @ShawnCRMer): the Cmd keys and labels, Windows unchanged.
// Bundles shared/util/constants.js twice (navigator.platform 'Win32' and 'MacIntel') and reads modChord / modKey; then
// checks that every source spot the PR changed reads them instead of a fixed "Ctrl" text or a bare ctrlKey.
// Usage: node checks/mac-keys.cjs   (NODE_PATH / HERMES_NODE_MODULES = the build tree's node_modules)
'use strict'
const fs = require('fs')
const path = require('path')
const esbuild = require('esbuild')

const ROOT = path.resolve(__dirname, '..')
const SRC = path.join(ROOT, 'desktop/film-suite/src')
let steps = 0, failed = 0
const step = (ok, name) => { steps++; if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`) }

function constantsOn (platform) {
  const out = esbuild.buildSync({ entryPoints: [path.join(SRC, 'shared/util/constants.js')], bundle: true, write: false, format: 'cjs', platform: 'neutral', logLevel: 'error', external: ['@hermes/plugin-sdk'] })
  const mod = { exports: {} }
  const navigator = { platform, userAgent: '' }
  const fakeRequire = name => { if (name === '@hermes/plugin-sdk') return { icons: new Proxy({}, { get: () => null }) }; throw new Error(`unexpected import ${name}`) }
  new Function('module', 'exports', 'navigator', 'require', out.outputFiles[0].text)(mod, mod.exports, navigator, fakeRequire)
  return mod.exports
}

const win = constantsOn('Win32')
const mac = constantsOn('MacIntel')
step(win.IS_MAC === false && mac.IS_MAC === true, 'IS_MAC follows navigator.platform')

// Labels: Windows exactly the old texts; Mac the ⌘ spelling (as the PR wrote it, without the PR's ⇧ glyph: the
// house spelling of modChord, already used by Image Edit's selection keys, is ⌘Shift+D).
const labels = { Z: ['Ctrl+Z', '⌘Z'], Y: ['Ctrl+Y', '⌘Y'], 'Shift+V': ['Ctrl+Shift+V', '⌘Shift+V'], 'Shift+D': ['Ctrl+Shift+D', '⌘Shift+D'],
  'Shift+C': ['Ctrl+Shift+C', '⌘Shift+C'], 'Alt+Shift+C': ['Ctrl+Alt+Shift+C', '⌘Alt+Shift+C'], Enter: ['Ctrl+Enter', '⌘↵'] }
for (const [rest, [w, m]] of Object.entries(labels)) {
  step(win.modChord(rest) === w, `Windows label ${rest} = ${JSON.stringify(win.modChord(rest))} (want ${w})`)
  step(mac.modChord(rest) === m, `Mac label ${rest} = ${JSON.stringify(mac.modChord(rest))} (want ${m})`)
}
step(win.modChord('O') === 'Ctrl+O' && mac.modChord('O') === '⌘O', 'existing modChord callers keep their text (Open ⌘O / Ctrl+O)')

// Keys: Ctrl on Windows, ⌘ on a Mac; never both, and the other key alone never counts.
const ev = (ctrlKey, metaKey) => ({ ctrlKey, metaKey })
const missing = () => false
if (typeof win.modKey !== 'function') { win.modKey = missing; mac.modKey = missing }
step(win.modKey(ev(true, false)) && !win.modKey(ev(false, true)), 'Windows: Ctrl is the command key, ⊞/Meta is not')
step(mac.modKey(ev(false, true)) && !mac.modKey(ev(true, false)), 'Mac: ⌘ is the command key, Control is not (Control+Z stays the text field\'s own)')
step(!win.modKey(null) && !mac.modKey(undefined), 'no event, no key')

// Every spot the PR changed reads the helpers (no fixed "Ctrl+" text, no bare ctrlKey in those checks).
const read = rel => fs.readFileSync(path.join(SRC, rel), 'utf8')
const spots = [
  ['script/editor/index.js', /modKey\(event\) && event\.shiftKey && !event\.altKey && event\.code === 'KeyV'/],
  ['script/page/script-write.js', /e\.key === 'Enter' && modKey\(e\)/],
  ['script/page/script-write.js', /modKey\(event\) && event\.shiftKey && !event\.altKey && event\.code === 'KeyD'/],
  ['script/page/script-write.js', /modKey\(event\) && !event\.shiftKey && !event\.altKey && event\.code === 'KeyZ'/],
  ['script/page/script-write.js', /title: `Undo \(\$\{modChord\('Z'\)\}\)`/],
  ['script/page/script-write.js', /className: 'fss2-key', children: modChord\('Shift\+D'\)/],
  ['script/page/script-write.js', /id: 'undo', label: 'Undo', keys: modChord\('Z'\)/],
  ['script/page/script-write.js', /id: 'paste_fountain', label: 'Paste Fountain as elements', keys: modChord\('Shift\+V'\)/],
  ['script/page/script-write.js', /id: 'focus_mode', label: 'Focus mode', keys: modChord\('Shift\+D'\)/],
  ['timeline/view/timeline-add.js', /\$\{modChord\('Z'\)\} undoes` : `Added/],
  ['timeline/view/timeline-continue.js', /\$\{modChord\('Z'\)\} undoes`/],
  ['timeline/view/timeline-edit-session.js', /\$\{label\} · \$\{modChord\('Z'\)\} undoes/],
  ['media/column/media-cuts.js', /Undo with \$\{modChord\('Z'\)\} in Cut/],
  ['image/box/use-image-box.js', /`Apply \(\$\{modChord\('Enter'\)\}\)`/],
  ['image/module/parts/use-image-outpaint.js', /`Outpaint \(\$\{modChord\('Enter'\)\} in the prompt\)`/],
  ['image/module/parts/use-image-develop-presets.js', /adjustment group of this picture \(\$\{modChord\('Shift\+C'\)\}\)/],
  ['image/module/parts/use-image-develop-presets.js', /onto this picture \(\$\{modChord\('Shift\+V'\)\}, one undo step\)/]
]
for (const [rel, re] of spots) step(re.test(read(rel)), `${rel} reads the helper: ${re.source.slice(0, 60)}`)
const scriptWrite = read('script/page/script-write.js')
step(!/event\.ctrlKey && (!?event\.shiftKey)/.test(scriptWrite) && !/e\.key === 'Enter' && e\.ctrlKey/.test(scriptWrite), 'Script page: no bare ctrlKey left in the four PR key checks')
step(!/'Ctrl\+Z'|'Ctrl\+Shift\+D'|'Ctrl\+Shift\+V'|'Undo \(Ctrl\+Z\)'/.test(scriptWrite), 'Script page: no fixed Ctrl label left for Z / Shift+D / Shift+V')

// The bundle carries the helpers (rebuilt from src; never committed).
const bundle = fs.readFileSync(path.join(ROOT, 'desktop/film-suite/plugin.js'), 'utf8')
step(/modKey = \(event\) => Boolean\(event && \(IS_MAC \? event\.metaKey : event\.ctrlKey\)\)/.test(bundle), 'plugin.js is built from this src (modKey present)')

console.log(`${steps} steps, ${failed ? failed + ' failed' : 'all passed'}`)
process.exit(failed ? 1 : 0)
