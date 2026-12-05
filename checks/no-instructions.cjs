'use strict'
// No-instructions gate (lane p0-fix item 2; VISION "Never" 1 + 2, maintainer review:
// a prime example of what to avoid). Renders every page of the REAL plugin.js with the design-states harness (checks/lib/mount.cjs,
// fake I/O, no network) at 1600 x 1000 and 496 x 790, dark and light, in the states the artist reaches first (a fresh
// project: empty prompts, an empty cut, nothing selected), and fails on VISIBLE text of the sort:
//   1. instruction prose: a sentence addressed to the user that tells the next step ("Write a prompt first",
//      "Choose an output folder", "Add a picture to start", "… and press Generate", "Drop takes here", "Pick …"),
//   2. a next-step button: a button whose label is such an instruction ("Write a prompt") instead of its own action,
//   3. bare status words standing alone as a call or a state ("Ready", "Idle", "Nothing here yet", "No … yet").
// Facts stay (an error reason in noun/fact form: "Output folder not approved", "Offline: 7 picture clips").
// Exceptions: EXEMPT below, each with a one-line reason; nothing else is exempt.
//   node checks/no-instructions.cjs <plugin.js> [--list] [--dump]   (--dump: print every visible text, for surveys)
const path = require('path')
const fs = require('fs')
const { mount, ROOT } = require('./lib/mount.cjs')
const { FRAME_FAKE, frameData, scriptViews, seedScript } = require('./lib/frame-fake.cjs')

const FILE = process.argv[2]
const LIST = process.argv.includes('--list')
const DUMP = process.argv.includes('--dump')
const SAMPLE_CUT = JSON.parse(fs.readFileSync(path.join(ROOT, 'checks', 'fixtures', 'timeline', 'sample-cut.json'), 'utf8'))
const SIZES = [[1600, 1000], [496, 790]]
const PROJECT = { project_id: 'prj_' + '5'.repeat(32), name: 'Harbour Demo', revision: 1, shoot: { revision: 1, state: {} } }

// The sort. Imperative verbs that open a to-do sentence (a button whose own action is that verb is fine: see isAction).
const VERBS = 'write|choose|pick|add|select|open|drop|press|click|type|enter|set|make|load|import|start|use|try|locate|describe|draw|record|connect|install|create|finish|wait|mark|place|move|save'
const INSTR = new RegExp(`^(?:${VERBS})\\b[^]*?(?:\\bfirst\\b|\\bto (?:start|begin|continue)\\b|\\bhere\\b|\\band press\\b|\\bthen\\b|[.!])\\s*$`, 'i')
const ADDRESSED = /\b(?:your [a-z]+ (?:plays|appears|shows|goes|lands) here|appears? here|will appear|plays here|shows here|to get started|get started|start by|first,? (?:write|add|pick|choose)|(?:write|add|pick|choose|select|open|drop) (?:a|an|some|one|the) [a-z ]+ (?:first|to start|to begin)|press [A-Z][a-z]+ to)\b/i
const STATUS = /^(?:ready|idle|waiting for input|nothing here(?: yet)?|nothing yet|no [a-z ]+ yet|empty|ready to (?:generate|render|go))[.!]?$/i
// Exceptions: [regex on the text, one-line reason].
const EXEMPT = [
]

function COLLECT() {
  const seen = new Set(), out = []
  const shown = el => { for (let e = el; e && e !== document.body; e = e.parentElement) { const s = getComputedStyle(e); if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0 || e.hidden) return false } const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth }
  const name = el => (el.getAttribute('data-testid') || el.className && String(el.className).split(' ')[0] || el.tagName.toLowerCase())
  const root = document.querySelector('[data-testid="film-suite-page"]') || document.querySelector('[data-testid="project-start"]') || document.body
  // Buttons (label) and leaf text blocks (an element whose own text nodes carry the words).
  for (const b of root.querySelectorAll('button, [role="button"], a')) {
    if (!shown(b)) continue
    const t = (b.innerText || '').replace(/\s+/g, ' ').trim()
    if (!t) continue
    const key = 'B|' + t; if (seen.has(key)) continue; seen.add(key)
    out.push({ kind: 'button', text: t, el: name(b), disabled: Boolean(b.disabled), title: b.title || '' })
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const blocks = new Set()
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.nodeValue.trim()) continue
    const el = n.parentElement
    if (!el || el.closest('button, [role="button"], a, select, option, textarea, script, style, [contenteditable="true"], .fss2-page, canvas, svg')) continue
    let blk = el
    while (blk.parentElement && blk.parentElement !== root && getComputedStyle(blk).display === 'inline') blk = blk.parentElement
    blocks.add(blk)
  }
  for (const b of blocks) {
    if (!shown(b)) continue
    const t = (b.innerText || '').replace(/\s+/g, ' ').trim()
    if (!t || t.length > 240) continue
    const key = 'T|' + t; if (seen.has(key)) continue; seen.add(key)
    out.push({ kind: 'text', text: t, el: name(b) })
  }
  // Placeholders are visible text too (a field's empty prompt).
  for (const f of root.querySelectorAll('input[placeholder], textarea[placeholder]')) {
    if (!shown(f) || f.value) continue
    const t = f.placeholder.trim(); const key = 'P|' + t; if (!t || seen.has(key)) continue; seen.add(key)
    out.push({ kind: 'placeholder', text: t, el: name(f) })
  }
  return out
}

function judge(item) {
  // Glyphs around a word are decoration ("✓ Ready", "… Idle"): judged without them.
  const t = item.text.replace(/^[\s✓✕✔✗…•·]+|[\s✓✕✔✗…•·]+$/g, '')
  for (const [re] of EXEMPT) if (re.test(t)) return null
  if (STATUS.test(t)) return 'status-word'
  if (ADDRESSED.test(t)) return item.kind === 'button' ? 'next-step-button' : 'instruction'
  if (item.kind === 'button') {
    // A button names its own action ("Add to render queue", "Open folder…"); an instruction-shaped label is a
    // pointer: "Write a prompt" (it only focused the field), "Choose a song first".
    if (/^(?:write|describe|type|enter) (?:a|an|the|your) /i.test(t) || /\bfirst$/i.test(t) || /^(?:write|choose|pick|add|select|open|draw|set|make) [^·]*\bfirst\b/i.test(t)) return 'next-step-button'
    return null
  }
  if (item.kind === 'placeholder') return null
  // Text that opens with an imperative verb and an article is a to-do ("Choose an output folder for this project").
  if (/^(?:write|choose|pick|select|open|drop|press|click|type|enter|describe|draw|record|approve|add|locate|import|reopen) (?:a|an|the|your|one|some|it|them)\b/i.test(t)) return 'instruction'
  // Text: a whole sentence (ends with . or !) or a to-do clause that opens with an imperative verb.
  if (INSTR.test(t) && t.split(' ').length >= 2) return 'instruction'
  return null
}

function DS_FAKE() {
  const base = window.fakeRest
  window.fakeRest = async (url, opts = {}) => {
    const body = opts.body || {}, D = window.__ds || {}
    if (url === '/projects/recent') return { projects: [['5', 'Harbour Demo'], ['6', 'Night bus'], ['7', 'Project A']].map(([c, name]) => ({ project_id: 'prj_' + c.repeat(32), name, available: true, item_count: 6 })) }
    if (url === '/projects/open-recent') return { project: D.project, shoot: { revision: 1, state: {} } }
    if (D.timeline && url === '/projects/timeline/read') return { exists: true, revision: 1, updated_at: '2026-10-20T12:00:00Z', label: '', by: 'artist', state: D.timeline, sources: D.sources || [] }
    if (D.timeline && url === '/projects/timeline/revisions') return { revisions: [] }
    if (url === '/projects/timeline/export/queue') return { schema: 'studio.timeline-export-queue/1', action: body.action || 'list', jobs: [], running: null, waiting: 0 }
    if (url === '/projects/timeline/export/check') return { schema: 'studio.timeline-export-check/1', ok: true, blocking: 0, warnings: 0, rate: { num: 24, den: 1 }, items: [] }
    return base(url, opts)
  }
}

;(async () => {
  const out = []
  const views = scriptViews(PROJECT.name)
  const settle = page => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
  for (const [w, h] of SIZES) {
    for (const mode of ['dark', 'light']) {
      const m = await mount(FILE, { viewport: { width: w, height: h }, seed: { 'filmSuite.page.jobsOpen': false } })
      try {
        const page = m.page
        if (mode === 'light') await page.evaluate(() => document.documentElement.classList.remove('dark'))
        await page.evaluate(([seed, ff, ds]) => { (0, eval)(seed); (0, eval)('(' + ff + ')()'); (0, eval)('(' + ds + ')()') }, [seedScript(frameData({ views })), FRAME_FAKE.toString(), DS_FAKE.toString()])
        const tag = `${w} ${mode}`
        const scan = async label => { await settle(page); out.push({ label: `${label} ${tag}`, items: await page.evaluate(COLLECT) }) }
        await page.waitForSelector('[data-testid="project-start"]', { timeout: 8000 }).catch(() => {})
        await scan('Start')
        // Two cuts: the sample cut (clips) for Cut, and an empty one for the first Deliver / Cut the artist meets.
        const empty = JSON.parse(JSON.stringify(SAMPLE_CUT.state)); for (const t of empty.timelines) { for (const k of t.tracks) { k.items = []; delete k.music } t.transitions = []; t.markers = [] }
        await page.evaluate(([p, cut]) => {
          window.__ds = { project: p, timeline: cut, sources: [] }
          window.__fm.script[p.project_id] = { revision: 0, view: window.__fm.views.empty }
        }, [PROJECT, empty])
        const loose = page.locator('[data-testid="project-loose"]')
        if (await loose.count()) await loose.first().click()
        await page.evaluate(p => window.__hooks.$shootContext.set({ kind: 'project', project: p, contextEpoch: 4242 }), PROJECT)
        await page.waitForSelector('[data-testid="frame-bar"]', { timeout: 8000 }).catch(() => {})
        const go = async id => {
          const on = await page.evaluate(i => { const b = document.querySelector(`[data-testid="frame-page-${i}"]`); return b ? b.getAttribute('aria-selected') === 'true' : null }, id)
          if (on === null) { out.push({ label: `${id} ${tag}`, items: [], unreachable: true }); return false }
          if (!on) await page.click(`[data-testid="frame-page-${id}"]`)
          return true
        }
        if (await go('image')) { await scan('Image Create')
          const ed = page.locator('[data-slot="image"] [data-ws="edit"]'); if (await ed.count()) { await ed.first().click(); await scan('Image Edit'); const cr = page.locator('[data-slot="image"] [data-ws="generate"]'); if (await cr.count()) await cr.first().click() } }
        if (await go('shoot')) { await page.waitForSelector('[data-slot="shoot"] [data-testid="fsh"]', { timeout: 8000 }).catch(() => {}); await scan('Video') }
        if (await go('timeline')) { await page.waitForSelector('[data-slot="timeline"] [data-testid="tl"]', { timeout: 8000 }).catch(() => {}); await scan('Cut (empty)') }
        if (await go('deliver')) { await page.waitForSelector('[data-testid="tl-deliver"]', { timeout: 8000 }).catch(() => {}); await scan('Deliver (empty)') }
        if (await go('music')) await scan('Audio')
        if (await go('script')) { await page.waitForSelector('[data-testid="script-shell"]', { timeout: 8000 }).catch(() => {}); await scan('Script (none)') }
        if (await go('image')) { const mt = page.locator('[data-testid="film-suite-media-tab"]'); if (await mt.count()) { await mt.first().click(); await page.waitForSelector('[data-testid="film-suite-media"]', { timeout: 6000 }).catch(() => {}); await scan('Media library'); await page.keyboard.press('Escape') } }
      } finally { await m.close() }
    }
  }
  let failN = 0, pass = 0
  const all = new Map()
  for (const p of out) {
    const fails = []
    if (p.unreachable) fails.push({ rule: 'unreachable', text: p.label, el: '' })
    if (!p.items.length && !p.unreachable) fails.push({ rule: 'not-rendered', text: 'no visible text', el: '' })
    for (const it of p.items) {
      if (DUMP) { const k = it.kind + ' | ' + it.text; all.set(k, (all.get(k) || new Set()).add(p.label.replace(/ (1600|496) (dark|light)$/, ''))) }
      const rule = judge(it); if (rule) fails.push({ rule, text: it.text, el: it.el })
    }
    if (fails.length) { failN += fails.length; console.error(`FAIL: ${p.label}: ${fails.length} finding(s)`); for (const f of (LIST ? fails : fails.slice(0, 12))) console.error(`  - ${f.rule}: "${f.text.slice(0, 120)}" [${f.el}]`) }
    else { pass++; console.log(`ok: ${p.label}: 0 findings (${p.items.length} texts)`) }
  }
  if (DUMP) for (const [k, v] of all) console.log('TEXT ' + k.slice(0, 160) + '  @ ' + [...v].join(','))
  // Guard probes: the sort is caught, facts and actions are not.
  const probes = [['Write a prompt first', 'text', 'instruction'], ['Write a prompt', 'button', 'next-step-button'], ['Ready', 'text', 'status-word'], ['Your clip plays here. Write a prompt and press Generate.', 'text', 'instruction'],
    ['Nothing here yet', 'text', 'status-word'], ['✓ Ready', 'text', 'status-word'], ['First · 0', 'button', null], ['No picture yet', 'text', 'status-word'], ['Drop takes here', 'text', 'instruction'], ['Choose a folder', 'button', null], ['Choose an output folder for this project', 'text', 'instruction'], ['No output folder', 'text', null], ['Choose an output folder first', 'text', 'instruction'], ['Output folder not approved', 'text', null], ['Offline: 7 picture clips, 1 sound clip', 'text', null],
    ['Add to render queue', 'button', null], ['Generate', 'button', null], ['Open folder…', 'button', null], ['Cut 1 · Length 32 s', 'text', null]]
  let probesBad = 0
  for (const [text, kind, want] of probes) { const got = judge({ text, kind }); if (got !== want) { probesBad++; console.error(`FAIL: guard probe "${text}" (${kind}): want ${want}, got ${got}`) } }
  const states = out.length
  console.log(`no-instructions: PASS=${pass + probes.length - probesBad} FAIL=${states - pass + probesBad} findings=${failN} states=${states} probes=${probes.length - probesBad}/${probes.length}`)
  if (failN || probesBad || states < 36) process.exitCode = 1
})().catch(e => { console.error('FAIL: harness: ' + (e.stack || e)); process.exitCode = 1 })
