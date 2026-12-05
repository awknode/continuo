'use strict'
// Lane w17-aedit item 1 (AUD-064; DESIGN.md "Time view / Grid thinning"): the Audio grid is thinned on the NARROWEST
// drawn interval inside the view, never on the first bar only. Pure check on src/music/view/audio-lanes.js with equal
// bars, a long first bar (song-a.mp3: a longer intro bar), a tempo change mid-song and a 0-length bar.
// Usage: node checks/aedit-grid.cjs <plugin.js> (the plugin path selects the tree).
const assert = require('assert')
const path = require('path')
const fs = require('fs')

const plugin = path.resolve(process.argv[2] || 'desktop/film-suite/plugin.js')
const src = path.join(path.dirname(plugin), 'src', 'music', 'view', 'audio-lanes.js')
let pass = 0, fail = 0
const check = (name, fn) => { try { fn(); pass++; console.log('ok: ' + name) } catch (e) { fail++; console.log('FAIL: ' + name + ' :: ' + (e && e.message)) } }

let m = null
check('audio-lanes.js loads', () => {
  assert.ok(fs.existsSync(src), 'missing ' + src)
  const NP = require('../tools/node-packages.cjs').checkModules()
  const esbuild = require(path.join(NP, 'esbuild'))
  const code = esbuild.buildSync({ entryPoints: [src], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' }).outputFiles[0].text
  const mod = { exports: {} }; new Function('module', 'exports', 'require', code)(mod, mod.exports, require); m = mod.exports
  assert.strictEqual(typeof m.audioBarLines, 'function')
})

// Songs: bar times in seconds.
const equal = Array.from({ length: 187 }, (_, i) => i * (270 / 187))
const SPB = 60 / 176.5 * 4 // song-a.mp3: 176.5 BPM, 4/4 -> 1.36 s per bar
const longFirst = [0, ...Array.from({ length: 186 }, (_, i) => 4.0 + i * SPB)] // a 4 s intro bar, then 176.5 BPM
const tempoChange = [...Array.from({ length: 60 }, (_, i) => i * 2.4), ...Array.from({ length: 120 }, (_, i) => 144 + (i + 1) * 1.2)] // 100 BPM then 200 BPM
const zeroBar = [...equal.slice(0, 50), equal[49], ...equal.slice(50)] // a duplicated downbeat (0-length bar)
const px = (bars, a, b, w) => bars.map(t => ((t - a) / (b - a)) * w)
const minGap = xs => { const s = [...xs].sort((p, q) => p - q); return s.slice(1).reduce((mn, x, i) => Math.min(mn, x - s[i]), Infinity) }
const tw = n => 7 * String(n).length

const songs = { equal, longFirst, tempoChange, zeroBar }
if (m) {
  for (const [name, bars] of Object.entries(songs)) {
    const end = bars[bars.length - 1] + 1.4
    for (const w of [1100, 1456, 1920, 600]) {
      check(`${name} @${w}: drawn bar lines >= 8 px apart everywhere`, () => {
        const lines = m.audioBarLines(bars, 0, end, w)
        assert.ok(lines.length >= 2, 'too few lines ' + lines.length)
        const g = minGap(px(lines, 0, end, w))
        assert.ok(g >= m.AUDIO_BAR_MIN_PX - 1e-9, `min gap ${g.toFixed(2)} px`)
      })
      check(`${name} @${w}: bar numbers >= 8 px between boxes, >= 20 px centre gap, >= 20 px before the end line`, () => {
        const nums = m.audioBarNumbers(bars, 0, end, w, tw)
        assert.ok(nums.length >= 2, 'too few numbers ' + nums.length)
        const s = [...nums].sort((p, q) => p.x - q.x)
        for (let i = 1; i < s.length; i++) {
          const box = s[i].x - (s[i - 1].x + tw(s[i - 1].n))
          assert.ok(box >= 8 - 1e-9 && s[i].x - s[i - 1].x >= m.AUDIO_BAR_NUM_PX - 1e-9, `${s[i - 1].n}->${s[i].n}: box gap ${box.toFixed(2)} centre ${(s[i].x - s[i - 1].x).toFixed(2)}`)
        }
        assert.ok(s[s.length - 1].x <= w - m.AUDIO_BAR_NUM_PX, 'last number too close to the end line')
      })
    }
  }
  check('equal bars with room: every bar drawn (no needless thinning)', () => {
    assert.strictEqual(m.audioBarLines(equal.slice(0, 20), 0, 30, 1456).length, 20)
  })
  check('long first bar: the stride follows the narrow bars (song-a shape @1456 draws every 2nd bar at most)', () => {
    const lines = m.audioBarLines(longFirst, 0, longFirst[186] + 1.4, 1456)
    // 1.36 s bars over 258 s at 1456 px = 7.7 px -> stride 2 (15.4 px). Base picks stride 1 from the 4 s intro (22 px).
    assert.ok(lines.length <= 94, `${lines.length} lines drawn`)
  })
  check('beat lines: shown only when the narrowest beat gap in view is >= 12 px', () => {
    assert.strictEqual(typeof m.audioMinGap, 'function', 'audioMinGap missing')
    const beats = [0, 1, 2, 2.1, 3] // one 0.1 s beat
    assert.ok(!m.audioBeatsShown(m.audioMinGap(beats, 0, 3, 300)), 'narrow beat ignored')
    assert.ok(m.audioBeatsShown(m.audioMinGap([0, 1, 2, 3], 0, 3, 300)))
  })
}
console.log(`w17-aedit-grid: ${pass} ok, ${fail} FAIL`)
process.exitCode = fail ? 1 : 0
