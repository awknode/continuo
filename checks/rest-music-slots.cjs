'use strict'
// Lane w24-rest (maintainer acceptance): Audio -> Use in Video wrote 10 empty guide keyframes from the song's
// beats (a 14 s range) into a page whose H3 shot is 5 s; the page then warned "8 keyframes past the 5 s end".
// Keyframe slots follow the shot the page will make: never past its last frame, never more than its keyframe limit.
// Reference: Resolve / Premiere add markers only inside the clip's duration.
// node checks/rest-music-slots.cjs [plugin.js]   reads the BUILT bundle (musicKeyframeSlots + musicEventsInRange).
const fs = require('fs')
const path = require('path')
const bundle = fs.readFileSync(path.resolve(process.argv[2] || path.join(__dirname, '..', 'desktop', 'film-suite', 'plugin.js')), 'utf8')
let pass = 0, fail = 0
const step = (ok, what) => { ok ? pass++ : fail++; console.log(`${ok ? 'ok' : 'FAIL'}: ${what}`) }
const grab = name => { const a = bundle.indexOf(`function ${name}(`); if (a < 0) return null; let d = 0, i = bundle.indexOf(') {', a) + 2; for (; i < bundle.length; i++) { if (bundle[i] === '{') d++; else if (bundle[i] === '}' && --d === 0) break } return bundle.slice(a, i + 1) }
const src = ['musicEventTime', 'musicEventsInRange', 'musicKeyframeSlots'].map(grab).filter(Boolean).join('\n')
const FPS = 24
const make = new Function('FPS', 'MAX_FRAME', 'MAX_KEYFRAMES', 'byFrame', 'newKeyframe', `${src}; return { musicEventsInRange, musicKeyframeSlots }`)
let n = 0
const { musicEventsInRange, musicKeyframeSlots } = make(FPS, 480, 10, (a, b) => Number(a.frame) - Number(b.frame), (frame = 0) => ({ id: 'k' + (++n), source: '', frame, fit: 'original' }))
// The owner's case: a song range of 14 s with a beat every 0.68 s (176.5 BPM-ish halves), downbeats every 4 beats.
const beats = [], downbeats = []
for (let t = 0.2, i = 0; t < 14; t += 0.68, i++) { beats.push(t); if (i % 4 === 0) downbeats.push(t) }
const analysis = { beats, downbeats, accents: [], sections: [{ time: 7.1, label: 'Chorus' }] }
const range = { start: 0, end: 14 }
// H3 Frames, 5 s: last frame 123 (catalogLastFrame), the model takes at most 10 keyframes.
const lim = { maxFrame: 123, max: 10 }
const rows = musicKeyframeSlots([], musicEventsInRange(analysis, range, { limit: lim.max }), lim)
const past = rows.filter(r => r.frame > lim.maxFrame)
step(rows.length >= 1 && past.length === 0, `5 s H3 shot: no slot past its last frame 123 (${rows.length} slots, ${past.length} past: ${JSON.stringify(rows.map(r => r.frame))})`)
step(rows.length <= lim.max, `at most the model's keyframe count (${rows.length} <= ${lim.max})`)
// A model with a smaller keyframe limit (4) gets at most 4.
const four = musicKeyframeSlots([], musicEventsInRange(analysis, range, { limit: 4 }), { maxFrame: 480, max: 4 })
step(four.length <= 4, `a 4-keyframe model gets at most 4 slots (${four.length})`)
// The artist's filled keyframes stay, even past the end (the page names them; never dropped silently).
const mine = [{ id: 'm', source: 'C:/p/a.png', frame: 200, fit: 'original' }]
const kept = musicKeyframeSlots(mine, musicEventsInRange(analysis, range), lim)
step(kept.some(r => r.id === 'm' && r.frame === 200) && kept.filter(r => !r.source).every(r => r.frame <= 123), `a filled keyframe stays; only empty guide slots are bounded ${JSON.stringify(kept.map(r => [r.frame, Boolean(r.source)]))}`)
console.log(`w24-rest-music-slots: PASS=${pass} FAIL=${fail}`)
process.exit(fail ? 1 : 0)
