'use strict'
// Lane w18-aedit (AUD-132/133/129/128/083; board D2-TAFEL-2a "Vorschlag", kit tafel2-kit/variants-d2.js laneInner):
// pure rules of the Audio Edit lanes, measured on the REAL bar lists and song maps of song-a.mp3 and song B
// (checks/page-live/audio-edit-songs.json, cut from the cached Beat This! analyses and SongFormer maps), next to the
// irregular w17 cases. Usage: node checks/aedit-lanes.cjs <plugin.js> (the plugin path selects the tree).
const assert = require('assert')
const path = require('path')
const fs = require('fs')

const plugin = path.resolve(process.argv[2] || 'desktop/film-suite/plugin.js')
const srcDir = path.join(path.dirname(plugin), 'src')
const SONGS = JSON.parse(fs.readFileSync(path.join(__dirname, 'page-live', 'audio-edit-songs.json'), 'utf8'))
let pass = 0, fail = 0
const check = (name, fn) => { try { fn(); pass++; console.log('ok: ' + name) } catch (e) { fail++; console.log('FAIL: ' + name + ' :: ' + (e && e.message)) } }
const NP = require('../tools/node-packages.cjs').checkModules()
const load = rel => {
  const esbuild = require(path.join(NP, 'esbuild'))
  const code = esbuild.buildSync({ entryPoints: [path.join(srcDir, rel)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' }).outputFiles[0].text
  const mod = { exports: {} }; new Function('module', 'exports', 'require', code)(mod, mod.exports, require); return mod.exports
}

let lanes = null, parts = null
check('audio-lanes.js loads', () => { lanes = load('music/view/audio-lanes.js') })
check('song-parts.js loads (one source of named parts)', () => { parts = load('music/markers/song-parts.js'); assert.strictEqual(typeof parts.songParts, 'function') })

const tw = n => 7 * String(n).length
const W = [496 - 88, 840 - 88 - 256, 1456 - 88 - 256, 1600 - 88 - 256, 1920 - 88 - 256]
if (lanes) {
  for (const [name, song] of Object.entries(SONGS)) {
    for (const w of W) {
      check(`${name} @${w}: bar numbers >= 40 px apart (AUD-132; Logic adaptive ruler)`, () => {
        const nums = lanes.audioBarNumbers(song.downbeats, 0, song.duration, w, tw)
        assert.ok(nums.length >= 2, 'too few numbers ' + nums.length)
        const g = nums.slice(1).reduce((m, b, i) => Math.min(m, b.x - nums[i].x), Infinity)
        assert.ok(g >= 40 - 1e-9, `min gap ${g.toFixed(1)} px (${nums.length} numbers)`)
        assert.ok(nums[0].n === 1, 'bar 1 is numbered first')
      })
      check(`${name} @${w}: grid lines >= 8 px apart, the numbered bars are among them`, () => {
        const lines = lanes.audioBarLines(song.downbeats, 0, song.duration, w)
        const xs = lines.map(t => t / song.duration * w)
        assert.ok(xs.slice(1).every((x, i) => x - xs[i] >= 8 - 1e-9))
        const nums = lanes.audioBarNumbers(song.downbeats, 0, song.duration, w, tw)
        nums.forEach(b => assert.ok(lines.some(t => Math.abs(t / song.duration * w - b.x) < 0.01), `number ${b.n} has no grid line`))
      })
    }
    check(`${name}: event ticks closer than 2 px merge (keep the stronger): no slab (owner audit 6)`, () => {
      assert.strictEqual(typeof lanes.audioTicks, 'function', 'audioTicks missing')
      const w = 1456 - 88 - 256
      const ticks = lanes.audioTicks(song.hat.map(h => ({ t: h.t, value: h.value })), 0, song.duration, w)
      const xs = ticks.map(t => t.x)
      assert.ok(xs.slice(1).every((x, i) => x - xs[i] >= 2 - 1e-9), 'two ticks closer than 2 px')
      assert.ok(ticks.every(t => t.h >= 3 && t.h <= 16), 'tick height outside 3..16 px')
    })
  }
  check('length in the audio format m:ss.mmm (AUD-083)', () => {
    assert.strictEqual(typeof lanes.audioLength, 'function', 'audioLength missing')
    assert.strictEqual(lanes.audioLength(264.384), '4:24.384')
    assert.strictEqual(lanes.audioLength(5), '0:05.000')
  })
}
if (parts) {
  const songB = SONGS.songB
  check("song B: named parts from the song map (AUD-133)", () => {
    const p = parts.songParts({ map: songB.sections, basic: songB.basic_sections, duration: songB.duration })
    assert.strictEqual(p.source, 'song-map')
    const got = p.parts.map(x => `${x.label} ${x.time.toFixed(1)}`)
    assert.deepStrictEqual(got, ['Intro 0.0', 'Verse 8.6', 'Chorus 25.8', 'Verse 51.1', 'Chorus 75.6', 'Outro 97.7'])
  })
  check('no song map: the basic letters read Part 1..N (they claim no repeats)', () => {
    const p = parts.songParts({ map: null, basic: songB.basic_sections, duration: songB.duration })
    assert.strictEqual(p.source, 'analysis')
    assert.deepStrictEqual(p.parts.map(x => x.label), songB.basic_sections.map((_, i) => `Part ${i + 1}`))
  })
  check('songA: parts end where the next starts, the last at the song end', () => {
    const s = SONGS.songA, p = parts.songParts({ map: s.sections, basic: s.basic_sections, duration: s.duration }).parts
    p.forEach((x, i) => assert.ok(x.end > x.time && (i + 1 < p.length ? Math.abs(x.end - p[i + 1].time) < 1e-6 : x.end <= s.duration + 1e-6)))
  })
}
console.log(`w18-aedit-lanes: ${pass} ok, ${fail} FAIL`)
process.exitCode = fail ? 1 : 0
