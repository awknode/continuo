'use strict'
// The shared IN/OUT sign (lane fs-inout, owner board E17): pure geometry, the drag tooltip text, the three
// states (none / in-only / range) and the edge cursors pinned to the approved assets. The page-live section
// InOut drives the mounted sign in Music, the source monitor and the Shoot trim.
// Usage: node checks/inout-range.cjs <plugin.js> (the plugin path selects the tree).
const assert = require('assert')
const path = require('path')
const fs = require('fs')

const plugin = path.resolve(process.argv[2] || 'desktop/film-suite/plugin.js')
const dir = path.join(path.dirname(plugin), 'src', 'shared', 'inout')
const src = path.join(dir, 'inout-range.js')
let pass = 0, fail = 0
const check = (name, fn) => { try { fn(); pass++; console.log('ok: ' + name) } catch (e) { fail++; console.log('FAIL: ' + name + ' :: ' + (e && e.message)) } }

let m = null
check('the shared IN/OUT module exists and loads', () => {
  assert.ok(fs.existsSync(src), 'missing ' + path.relative(process.cwd(), src))
  const esbuild = require(path.join(require('../tools/node-packages.cjs').checkModules(), 'esbuild'))
  const code = esbuild.buildSync({ entryPoints: [src], bundle: true, write: false, format: 'cjs', platform: 'node', external: ['@hermes/plugin-sdk', 'react', 'react/jsx-runtime'], logLevel: 'silent' }).outputFiles[0].text
  const stub = id => (id === 'react/jsx-runtime' ? { jsx: () => null, jsxs: () => null } : id === 'react' ? { useRef: () => ({}), useState: v => [v, () => {}], useEffect: () => {}, useMemo: f => f(), useCallback: f => f } : require(id))
  const mod = { exports: {} }; new Function('module', 'exports', 'require', code)(mod, mod.exports, stub); m = mod.exports
  for (const k of ['InoutRange', 'inoutGeometry', 'inoutState', 'inoutTooltip', 'inoutClock', 'INOUT_CSS']) assert.ok(m[k], 'export ' + k)
})

if (m) {
  check('states: whole file = none, IN only = in-only (to the end), IN < OUT = range', () => {
    assert.strictEqual(m.inoutState(0, 92, 92), 'none')
    assert.strictEqual(m.inoutState(null, null, 92), 'none')
    assert.strictEqual(m.inoutState(24, null, 92), 'in-only')
    assert.strictEqual(m.inoutState(24, 92, 92), 'in-only')
    assert.strictEqual(m.inoutState(24, 44, 92), 'range')
    assert.strictEqual(m.inoutState(30, 30, 92), 'none')
    assert.strictEqual(m.inoutState(0, 44, 92), 'range')
  })
  check('drag tooltip reads "OUT 0:31.500 · 1.500 s" (edge, clock, length)', () => {
    assert.strictEqual(m.inoutTooltip('out', 31.5, 1.5), 'OUT 0:31.500 · 1.500 s')
    assert.strictEqual(m.inoutTooltip('in', 24, 20), 'IN 0:24.000 · 20.000 s')
    assert.strictEqual(m.inoutClock(92.0004), '1:32.000')
  })
  check('geometry: band between the edges, dim outside, in percent of the view', () => {
    const g = m.inoutGeometry({ start: 30, end: 31.5, duration: 92, viewStart: 20, viewEnd: 50 })
    assert.strictEqual(g.state, 'range')
    assert.ok(Math.abs(g.inPct - 100 / 3) < 1e-9 && Math.abs(g.outPct - 115 / 3) < 1e-9)
    assert.ok(Math.abs(g.band.width - 5) < 1e-9 && Math.abs(g.dimL.width + g.band.width + g.dimR.width - 100) < 1e-9)
    assert.ok(g.inVisible && g.outVisible)
    // 1.5 s at 496 px over a 30 s view: the edges are 24.8 px apart, two 12 px grab areas never overlap.
    const px = (g.outPct - g.inPct) / 100 * 496
    assert.ok(px >= m.INOUT_GRAB_PX, `edges ${px.toFixed(1)} px apart`)
  })
  check('geometry: IN only highlights to the end of the file and has no OUT edge', () => {
    const g = m.inoutGeometry({ start: 24, end: null, duration: 92, viewStart: 20, viewEnd: 50 })
    assert.strictEqual(g.state, 'in-only'); assert.strictEqual(g.end, null); assert.strictEqual(g.outVisible, false)
    assert.ok(Math.abs(g.band.left + g.band.width - 100) < 1e-9 && g.dimR.width < 1e-9)
  })
  check('geometry: an edge outside the view is clamped and not drawn', () => {
    const g = m.inoutGeometry({ start: 5, end: 60, duration: 92, viewStart: 20, viewEnd: 50 })
    assert.ok(!g.inVisible && !g.outVisible && g.band.left === 0 && g.band.width === 100)
  })
  check('no text and no green/orange on the canvas: the CSS uses the theme accent only', () => {
    assert.ok(!/green|orange|#55a583|#db704b/i.test(m.INOUT_CSS))
    assert.ok(/--ui-accent/.test(m.INOUT_CSS) && /width:12px/.test(m.INOUT_CSS))
  })
  check('edge cursors: the approved SVGs (24 px) with a 48 px image-set variant, hotspot on the bar, ew-resize fallback', () => {
    const cur = fs.readFileSync(path.join(dir, 'inout-cursors.js'), 'utf8')
    for (const n of ['in', 'out']) {
      const svg = fs.readFileSync(path.join(dir, 'assets', `cur-${n}.svg`)).toString('base64')
      const png = fs.readFileSync(path.join(dir, 'assets', `cur-${n}-48.png`))
      assert.ok(cur.includes(svg), `cur-${n}.svg is the embedded cursor`)
      assert.ok(cur.includes(png.toString('base64')), `cur-${n}-48.png is the embedded 2x cursor`)
      assert.strictEqual(png.readUInt32BE(16), 48); assert.strictEqual(png.readUInt32BE(20), 48)
    }
    assert.ok(/x: 8, y: 12/.test(cur) && /x: 16, y: 12/.test(cur), 'hotspots on the bars (IN x 8, OUT x 16)')
    assert.ok(/ew-resize/.test(cur) && /image-set\(/.test(cur))
  })
}
console.log(`inout-range: ${pass} ok, ${fail} FAIL`)
process.exitCode = fail ? 1 : 0
