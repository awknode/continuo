'use strict'
// Continuo page-live section P8Cut (lane p8-cut; run alone with --only P8Cut). Fixture checks/fixtures/timeline/sample-cut.json,
// reshaped per case; the fake apply runs the REAL ops twin (timeline-fake.cjs). Conditions only (DOM attributes, published
// state, recorded requests, finished animations), never fixed waits. Items (P8_CUT_ITEMS, default all):
//   3 CUT-102: Deliver's black-tail row names the black's length from the cut ("3 min 52 s black after the picture") and
//     Range: picture is an action: a ghost button with an icon, tooltip "Set range to picture", transparent border, at
//     least the small control height, its label unclipped; at 840 (compact, check opened) and 1600
//   4 CUT-103: the clip body: the V1 filmstrip fills the clip body (no empty block under the strip), the V1 sound lane
//     shows no repeated "off", the music waveform uses its lane's height
const path = require('path')
const { opsBundle } = require('./timeline-fake.cjs')

module.exports = PL => async () => {
  const fs = PL.fs, page = PL.page
  const at = 'P8Cut'
  const TL = '[data-slot="timeline"] '
  const D = TL + '[data-testid="tl-deliver"] '
  const ROOT = path.join(__dirname, '..', '..')
  const FIX = path.join(__dirname, '..', 'fixtures', 'timeline')
  const SAMPLE_CUT = JSON.parse(fs.readFileSync(path.join(FIX, 'sample-cut.json'), 'utf8'))
  const PROJECT = { project_id: 'prj_' + '8'.repeat(32), name: 'Harbour Demo', revision: 1, shoot: { revision: 1, state: {} } }
  const INJECT = new Function(opsBundle(PL.NM, ROOT))
  const ITEMS = (process.env.P8_CUT_ITEMS || '3,4').split(',')
  const clone = o => JSON.parse(JSON.stringify(o))
  const sourcesOf = state => state.timelines[0].tracks.flatMap(t => t.items || []).filter(i => i.source).map(i => ({ ref: i.source.ref, status: 'online', stream_url: 'hermes-media://stream/' + encodeURIComponent('C:\\Users\\artist\\renders\\' + i.id + '.webm') }))
  const FAKE = () => {
    const base = window.fakeRest
    window.fakeRest = async (url, opts = {}) => {
      const body = opts.body || {}, T = window.__tl
      if (T && url.startsWith('/projects/timeline/export')) {
        if (url === '/projects/timeline/export/queue') return { schema: 'studio.timeline-export-queue/1', action: body.action || 'list', jobs: [], running: null, waiting: 0 }
        if (url === '/projects/timeline/export/check') return { schema: 'studio.timeline-export-check/1', ok: true, blocking: 0, warnings: 0, rate: { num: 24, den: 1 }, items: [] }
        return { error: { code: 'invalid_op', message: 'not faked' } }
      }
      if (T && url.startsWith('/projects/timeline/')) {
        if (url === '/projects/timeline/read') return { exists: true, revision: T.revision, updated_at: '2026-10-29T12:00:00Z', label: '', by: 'artist', state: T.state, sources: T.sources || [] }
        if (url === '/projects/timeline/revisions') return { revisions: [{ revision: T.revision, label: '', by: 'artist', updated_at: '2026-10-29T12:00:00Z' }] }
        if (url === '/projects/timeline/apply') return window.__tlApply(T, body)
        if (url === '/projects/timeline/peaks') { const n = 50 * 300; return { ref: body.ref, buckets_per_second: 50, samples: n * 960, sample_rate: 48000, channels: 2, loudness: null, peaks: Array.from({ length: n }, (_, i) => { const a = 0.2 + 0.7 * Math.abs(Math.sin(i / 9)); return [-a, a] }) } }
        return { error: { code: 'invalid_op', message: 'not faked' } }
      }
      if (T && body.track_sha256 === 'c'.repeat(64)) {
        if (url === '/music/evidence/import-v6') return { ok: true, evidence_id: 'e'.repeat(64) }
        if (url === '/music/map/resolve') return { ok: true, map: window.__tlMap }
      }
      if (T && url === '/media/feed/poster') return { schema: 'studio.media-feed/1', mime_type: 'image/png', data_base64: 'iVBORw0KGgoAAAANSUhEUgAAABAAAAAJCAIAAAC0SDtlAAAAG0lEQVR4nGNkYPjPQApgIkn1qIZRDaMaBpMGAKLmAhHlFrGUAAAAAElFTkSuQmCC' }
      return base(url, opts)
    }
  }
  const boot = async (w, h, state) => {
    PL.frame = { w, h }
    await page.setViewportSize({ width: Math.max(w, 1920) + 960, height: h })
    await page.evaluate(() => { for (const k of Object.keys(window.__storage || {})) delete window.__storage[k]; window.__storage['filmSuite.page.module'] = 'timeline'; window.__storage['filmSuite.page.jobsOpen'] = false })
    PL.shootLive = false
    await PL.install('full', { before: [INJECT, FAKE] })
    await page.evaluate(([state, sources, map]) => { window.__tlMap = map; window.__tl = { calls: [], exports: [], revision: 1, state, sources, kept: {}, applied: [], jobs: [] } }, [state, sourcesOf(state), SAMPLE_CUT.map])
    await page.evaluate(p => { window.__shootContext.set({ kind: 'project', project: p, contextEpoch: 8081 }) }, PROJECT)
    await page.waitForSelector(TL + '[data-testid="tl"][data-state="ready"]', { timeout: 8000 })
    await page.waitForFunction(s => { const f = document.querySelector(s + '[data-testid="tl-frame"]'); return f && f.__timelineEngine && f.__timelineEngine.model }, TL, { timeout: 5000 })
  }
  const settle = () => page.evaluate(() => Promise.all(document.getAnimations().map(a => a.finished)).then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))))

  // The artist's case (Harbour Demo): a 0:32 picture (783 f) under a 4:24 song (6345 f): 5562 f = 231.75 s of black.
  const SONG = 6345, PIC = 783
  const harbour = () => {
    const s = clone(SAMPLE_CUT.state), t = s.timelines[0]
    const v1 = t.tracks.find(x => x.id === 'V1')
    v1.items = v1.items.slice(0, 1); v1.items[0].duration_frames = PIC; v1.items[0].media_info.frames = PIC + 10
    t.tracks = t.tracks.filter(x => x.id !== 'V2')
    t.tracks.find(x => x.id === 'M1').music.duration_frames = SONG
    t.markers = []
    return s
  }

  // ---- item 3: Range: picture is an action that says the black (CUT-102) ----
  if (ITEMS.includes('3')) {
    for (const [w, h] of [[840, 1000], [1600, 1000]]) {
      await boot(w, h, harbour())
      await page.evaluate(s => document.querySelector(s + '[data-testid="tl"]').focus(), TL)
      await page.keyboard.press('Control+m')
      await page.waitForSelector(D + '[data-testid="tl-deliver-check"][data-state]:not([data-state="running"])', { timeout: 6000 })
      const fold = await page.$(D + '[data-testid="tl-deliver-check-open"]')
      if (fold) { await fold.click(); await page.waitForSelector(D + 'ul[data-testid="tl-deliver-check"]', { timeout: 3000 }) }
      await settle()
      const g = await page.evaluate(s => {
        const d = document.querySelector(s.trim())
        const row = [...d.querySelectorAll('[data-testid="tl-deliver-check"] li')].find(l => l.querySelector('[data-testid="tl-deliver-picture-range"]'))
        if (!row) return null
        const b = row.querySelector('[data-testid="tl-deliver-picture-range"]'), cs = getComputedStyle(b), r = b.getBoundingClientRect()
        const label = b.querySelector('.fw-btn-t'), black = row.querySelector('[data-testid="tl-deliver-black"]')
        const rr = row.getBoundingClientRect()
        return { tag: b.tagName, type: b.type, ghost: b.classList.contains('fw-btn-ghost'), icon: !!b.querySelector('svg'), title: b.title, text: label ? label.textContent : b.textContent,
          clipped: label ? label.scrollWidth > label.clientWidth + 1 : true, h: Math.round(r.height), border: cs.borderTopColor, borderW: cs.borderTopWidth, inRow: r.right <= rr.right + 0.5 && r.left >= rr.left - 0.5,
          black: black ? black.textContent : null, blackClipped: black ? black.scrollWidth > black.clientWidth + 1 : null, fact: row.querySelector('.tld-ct').textContent,
          factClipped: row.querySelector('.tld-ct').scrollWidth > row.querySelector('.tld-ct').clientWidth + 1, fs: black ? parseFloat(getComputedStyle(black).fontSize) : 0 }
      }, D)
      const transparent = g && (/rgba\(\d+, \d+, \d+, 0\)/.test(g.border) || g.border === 'transparent' || g.borderW === '0px')
      PL.step(g && g.black === '3 min 51 s 18 f black after the picture' /* w17-pcut CUT-120: frame-exact length */ && !g.blackClipped && !g.factClipped && g.fs === 11 && /^Picture ends 01:00:32:14 · song 01:04:24:08$/ /* w17-pcut CUT-120: last frames */.test(g.fact),
        `${at} 3 ${w}: the black-tail row names the black's length from the cut "${g && g.black}" (5562 f at 24 fps) at 11 px, both lines unclipped, beside the fact "${g && g.fact}" ${JSON.stringify(g)}`)
      PL.step(g && g.tag === 'BUTTON' && g.type === 'button' && g.ghost && g.icon && g.title === 'Set range to picture' && g.text === 'Range: picture' && !g.clipped && transparent && g.h >= 24 && g.inRow,
        `${at} 3 ${w}: Range: picture is an action: a ghost button with an icon, tooltip "Set range to picture", transparent border, ${g && g.h} px >= 24, label unclipped, inside its row ${JSON.stringify(g)}`)
      await PL.shot(`p8-cut-range-picture-${w}-dark`)
    }
  }

  // ---- item 4: the clip body (CUT-103) ----
  // The song as Use in Cut places it (a sound clip on the music track A1, map pinned), V1 = three takes with their own
  // sound off (the default under music), posters from /media/feed/poster.
  if (ITEMS.includes('4')) {
    const body = () => {
      const s = harbour(), t = s.timelines[0]
      t.tracks.find(x => x.id === 'M1').music = null
      const v1 = t.tracks.find(x => x.id === 'V1')
      const take = v1.items[0]; take.duration_frames = 96; take.media_info.frames = 361; take.media_info.has_audio = true; take.audio = 'off'
      v1.items = [take, { ...clone(take), id: 'c_2', label: 'Take 2' }, { ...clone(take), id: 'c_3', label: 'Take 3' }]
      t.tracks.push({ id: 'A1', kind: 'audio', role: 'music', gain_db: 0, mute: false, solo: false, locked: false, items: [{ id: 'a_1', type: 'clip', duration_frames: SONG, source: { kind: 'media', ref: 'file:' + 'c'.repeat(64) }, source_in_frame: 0, source_rate: { num: 24, den: 1 }, media_info: { frames: SONG + 10, sample_rate: 48000, channels: 2 }, record_start_frame: 0, gain_db: 0, fade_in_frames: 0, fade_out_frames: 0, enabled: true, label: 'Song', note: '', map_id: 'd'.repeat(64) }] })
      return s
    }
    for (const [w, h] of [[840, 1000], [1600, 1000]]) {
      await boot(w, h, body())
      await page.waitForFunction(s => { const c = document.querySelector(s + '[data-testid="tl-canvas"]'); if (!c) return false; const t = JSON.parse(c.dataset.tiles || '[]'), so = JSON.parse(c.dataset.sounds || '[]'), cw = JSON.parse(c.dataset.clipWaves || '[]'); return t.filter(x => x.filmstrip > 0).length === 3 && so.some(x => x.id === 'a_1' && x.wave > 0) && cw.length === 3 }, TL, { timeout: 8000 })
      const m = await page.evaluate(s => { const c = document.querySelector(s + '[data-testid="tl-canvas"]'); return { tiles: JSON.parse(c.dataset.tiles || '[]'), sounds: JSON.parse(c.dataset.sounds || '[]'), waves: JSON.parse(c.dataset.clipWaves || '[]'), rows: JSON.parse(c.dataset.rows || '[]') } }, TL)
      const takes = m.tiles.filter(x => /^c/.test(x.id))
      // The body under the 17 px name strip, inside the 2 px tile inset: h - 4 - 17.
      PL.step(takes.length === 3 && takes.every(x => x.filmstrip > 0 && typeof x.stripH === 'number' && x.stripH >= x.h - 4 - 17 - 1),
        `${at} 4 ${w}: the V1 filmstrip fills the clip body (strip height = tile height - name strip - inset, no empty block under it) ${JSON.stringify(takes.map(x => [x.id, x.h, x.stripH, x.filmstrip]))}`)
      PL.step(m.rows.includes('clipsound') && m.waves.length === 3 && m.waves.every(x => x.word === '' && x.audio === 'off' && x.cols > 0),
        `${at} 4 ${w}: the V1 sound lane draws each take's dimmed band with no repeated "off" word ${JSON.stringify(m.waves.map(x => [x.id, x.audio, x.cols, x.word]))}`)
      const song = m.sounds.find(x => x.id === 'a_1')
      PL.step(song && song.wave > 0 && song.gainLine === false && song.waveH >= song.h - 24,
        `${at} 4 ${w}: the song's waveform uses its lane's height (${song && song.waveH} of ${song && song.h} px under the name strip) and no flat 0 dB line crosses its peaks ${JSON.stringify(song)}`)
      await PL.shot(`p8-cut-clip-body-${w}-dark`)
    }
  }
}
