'use strict'
// Lane w18-aedit2 (owner review of w18-aedit; board D2-TAFEL-2a; Logic Pro bar ruler + Arrangement track, Pro Tools /
// Logic thinning of dense events at low zoom): pure rules measured on the REAL bar lists and song maps of song-a.mp3 and
// song B (checks/page-live/audio-edit-songs.json). Usage: node checks/aedit2-lanes.cjs <plugin.js>.
//   1 a bar number stands exactly at its bar's downbeat (<= 1 px), none before Bar 1 (songA: Bar 1 = 0:10.519)
//   2 adjacent equal parts merge (one shared function), a part label is the full name or >= 3 letters + "…", else none
//   4 drum hits closer than 3 px draw density columns; no 100 % ink run > 40 px unless every column holds a hit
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
const lanes = load('music/view/audio-lanes.js')
const parts = load('music/markers/song-parts.js')
const tw = s => 7 * String(s).length
const W = [496 - 88, 1600 - 88 - 256, 1920 - 88 - 256]
// song A's stored grid: Bar 1 anchored at 10.519 s, 176.47 BPM 4/4 (the bench's interpretation); the Beat This! downbeats
// (0.20, 2.98, …, a 0.68 s stub at index 4) are what the w18-aedit bench numbered from 0:00.
const SONG_A_BAR1 = 10.519, SONG_A_BAR = 240 / 176.47
const songAGrid = Array.from({ length: 187 }, (_, i) => SONG_A_BAR1 + i * SONG_A_BAR)
const cases = [
  ['song-a detected downbeats, Bar 1 = 0:10.519', SONGS.songA.downbeats, SONG_A_BAR1, SONGS.songA.duration],
  ['song-a stored grid', songAGrid, SONG_A_BAR1, SONGS.songA.duration],
  ["song B detected downbeats, Bar 1 = 0:00.440", SONGS.songB.downbeats, SONGS.songB.downbeats[0], SONGS.songB.duration]
]
for (const [name, bars, one, dur] of cases) {
  for (const w of W) {
    check(`item 1 ${name} @${w}: every number at its downbeat (<= 1 px), none before Bar 1, 1 first, >= 40 px`, () => {
      const nums = lanes.audioBarNumbers(bars, 0, dur, w, tw, one)
      assert.ok(nums.length >= 2, 'too few numbers')
      assert.strictEqual(nums[0].n, 1, 'first number is ' + nums[0].n)
      assert.ok(Math.abs(nums[0].t - one) <= 1e-3, `bar 1 at ${nums[0].t.toFixed(3)} s, Bar 1 = ${one}`)
      const counted = [one, ...bars.filter(t => t > one + 0.5)]
      nums.forEach(b => {
        assert.ok(b.t >= one - 1e-3, `number ${b.n} at ${b.t.toFixed(3)} s stands before Bar 1 (${one})`)
        const want = counted[b.n - 1] / dur * w
        assert.ok(Math.abs(b.x - want) <= 1, `number ${b.n} at x ${b.x.toFixed(1)}, its downbeat at ${want.toFixed(1)}`)
      })
      const g = nums.slice(1).reduce((m, b, i) => Math.min(m, b.x - nums[i].x), Infinity)
      assert.ok(g >= 40 - 1e-9, 'min gap ' + g.toFixed(1))
    })
  }
}
for (const [key, song] of Object.entries(SONGS)) {
  check(`item 2 ${key}: no two adjacent parts share a name (merged in songParts)`, () => {
    const p = parts.songParts({ map: song.sections, basic: song.basic_sections, duration: song.duration }).parts
    p.forEach((x, i) => { if (i > 0 && x.label === p[i - 1].label) assert.fail(`${x.label} twice at ${p[i - 1].time.toFixed(1)} / ${x.time.toFixed(1)}`) })
    p.forEach((x, i) => assert.ok(i + 1 >= p.length || Math.abs(x.end - p[i + 1].time) < 1e-6, 'gap after a merge'))
  })
}
check('item 2 songA: the merged parts read Intro Verse Chorus Verse Chorus Verse Chorus', () => {
  const s = SONGS.songA, p = parts.songParts({ map: s.sections, basic: s.basic_sections, duration: s.duration }).parts
  assert.deepStrictEqual(p.map(x => x.label), ['Intro', 'Verse', 'Chorus', 'Verse', 'Chorus', 'Verse', 'Chorus'])
  assert.deepStrictEqual(p.map(x => x.index), [0, 1, 2, 3, 4, 5, 6])
})
check('item 2: a part label is the full name, >= 3 letters + "…", or nothing (no "C…", no "Ve…")', () => {
  assert.strictEqual(typeof lanes.audioPartLabel, 'function', 'audioPartLabel missing')
  for (const label of ['Intro', 'Verse', 'Chorus', 'Outro', 'Bridge']) {
    for (let px = 0; px <= 80; px += 1) {
      const t = lanes.audioPartLabel(label, px, tw)
      // Changed by w18-amapc item 2 (AUD-140): else its initial when the box (room + 12 px padding) holds it + 4 px; no text only below that.
      // Changed by w18-amapd D2 (owner: the two-letter short form in a chip, never a lone initial): the chip (glyphs + 2 px) + 4 px must fit the box.
      const SH = { Intro: 'In', Verse: 'Ve', Chorus: 'Ch', Outro: 'Ou', Bridge: 'Br' }[label]
      assert.ok((t === '' && tw(SH) + 2 + 4 > px + 12) || t === label || (/^.{3,}…$/.test(t) && label.startsWith(t.slice(0, -1))) || (t === SH && tw(t) + 2 + 4 <= px + 12), `${label} @${px}: ${JSON.stringify(t)}`)
      assert.ok(tw(t) <= px || t === '' || (t === SH && tw(t) + 2 + 4 <= px + 12), `${label} @${px}: ${JSON.stringify(t)} wider than its room`)
    }
  }
  assert.strictEqual(lanes.audioPartLabel('Chorus', tw('Chorus'), tw), 'Chorus')
  assert.strictEqual(lanes.audioPartLabel('Chorus', tw('Cho…'), tw), 'Cho…')
  assert.strictEqual(lanes.audioPartLabel('Chorus', tw('Ch…'), tw), 'Ch') // Changed by w18-amapd D2 (was 'C'): the two-letter short form  // Changed by w18-amapc item 2 (was ''): the initial
  assert.strictEqual(lanes.audioPartLabel('Chorus', -12, tw, tw('Ch') + 2 + 3), '') // Changed by w18-amapd D2: below chip + 4 px no text (was letter + 4 px)
  assert.strictEqual(lanes.audioPartLabel('Chorus', -12, tw, tw('Ch') + 2 + 4), 'Ch') // w18-amapd D2: at chip + 4 px the chip
  assert.strictEqual(lanes.audioPartLabel('Instrumental', 0, tw, tw('Is') + 2 + 4), 'Is') // w18-amapd D2: owner list (instrumental -> Is)
  assert.strictEqual(lanes.audioPartLabel('Pre-chorus', 0, tw, tw('Pr') + 2 + 4), 'Pr')
})
check('item 4 song-a hat @ whole song: density instead of single ticks; no full-ink run > 40 px over empty columns', () => {
  assert.strictEqual(typeof lanes.audioHitDensity, 'function', 'audioHitDensity missing')
  const s = SONGS.songA, w = 1600 - 88 - 256
  const ev = s.hat.map(h => ({ t: h.t, value: h.value }))
  const d = lanes.audioHitDensity(ev, 0, s.duration, w)
  assert.ok(d && Array.isArray(d.cols) && d.cols.length, 'hat at whole song draws no density')
  const has = new Set(ev.map(e => Math.round(e.t / s.duration * w)))
  d.cols.forEach(c => assert.ok(has.has(c.x), `ink at column ${c.x} without a hit`))
  assert.ok(d.cols.every(c => c.a > 0 && c.a <= 1), 'opacity outside (0, 1]')
  assert.ok(new Set(d.cols.map(c => c.a)).size > 1, 'one flat opacity: density does not follow hits per column')
  // no run of full ink (a >= 0.99) longer than 40 px unless every column in it holds a hit
  let run = 0
  for (let x = 0; x < w; x += 1) { const c = d.cols.find(k => k.x === x); if (c && c.a >= 0.99) { run += 1; assert.ok(run <= 40 || has.has(x), 'full-ink run over an empty column') } else run = 0 }
})
check('item 4: zoomed in (hits >= 3 px apart) the lane draws single ticks again (no density)', () => {
  const s = SONGS.songA, ev = s.hat.map(h => ({ t: h.t, value: h.value }))
  assert.strictEqual(lanes.audioHitDensity(ev, 60, 64, 1256), null)
})
console.log(`w18-aedit2-lanes: ${pass} ok, ${fail} FAIL`)
process.exitCode = fail ? 1 : 0
