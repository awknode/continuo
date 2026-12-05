'use strict'
// FCPXML 1.9 against Apple's DTD, in the gate (X2). The real exporter writes the cut-mixed
// fixture (tests/backend/fixtures/timeline_export) and checks/lib/dtd_validate.py (stdlib-only
// DTD validator: lxml is not in the Hermes venv) validates it against FCPXMLv1_9.dtd.
// The DTD text is (c) Apple, "All rights reserved", so it is not committed: it is fetched from the
// CommandPost mirror and accepted only with the pinned sha256, then cached in TMPDIR. Without
// network and without a cached copy this check FAILS (fail closed); it never skips.
// Override with FCPXML_DTD=<path> (still sha-checked). Pure backend proof: the plugin path is unused.
const fs = require('fs'), path = require('path'), crypto = require('crypto'), assert = require('assert')
const { spawnSync } = require('child_process')
const { runSuite, ROOT } = require('./lib/mount.cjs')

const DTD_URL = 'https://raw.githubusercontent.com/CommandPost/CommandPost/develop/src/extensions/cp/apple/fcpxml/dtd/FCPXMLv1_9.dtd'
const DTD_SHA256 = 'a93b8974035de3b7da4956800db64078c5dee0dab5e5d985f4b21be9ea912db2'
const PY = process.env.HERMES_PYTHON || 'python'
const FFMPEG = process.env.FFMPEG_PATH || 'C:/ffmpeg/bin/ffmpeg.exe'
const sha = buf => crypto.createHash('sha256').update(buf).digest('hex')

async function pinnedDtd() {
  const cacheDir = path.join(process.env.TMPDIR, 'fcpxml-dtd-cache'), cached = path.join(cacheDir, `${DTD_SHA256}.dtd`)
  const local = process.env.FCPXML_DTD || (fs.existsSync(cached) ? cached : null)
  if (local) {
    const got = sha(fs.readFileSync(local))
    assert.equal(got, DTD_SHA256, `${local} is not the pinned FCPXML 1.9 DTD`)
    return local
  }
  const res = await fetch(DTD_URL, { signal: AbortSignal.timeout(30000) })
  assert.equal(res.status, 200, `DTD download ${DTD_URL} answered ${res.status}`)
  const body = Buffer.from(await res.arrayBuffer())
  assert.equal(sha(body), DTD_SHA256, 'the downloaded DTD does not match the pinned sha256')
  fs.mkdirSync(cacheDir, { recursive: true })
  fs.writeFileSync(cached, body)
  return cached
}

void runSuite('fcpxml-dtd', async check => {
  let dtd = null, proof = null
  const work = fs.mkdtempSync(path.join(process.env.TMPDIR, 'fcpxml-dtd-'))
  try {
    await check('the Apple FCPXML 1.9 DTD is present with the pinned sha256', async () => { dtd = await pinnedDtd() })
    await check('the real exporter writes the cut-mixed fixture and the validator runs', () => {
      assert.ok(dtd, 'no DTD')
      const res = spawnSync(PY, [path.join(ROOT, 'checks/lib/fcpxml_dtd_proof.py'), dtd, work, FFMPEG], { encoding: 'utf8', cwd: ROOT, timeout: 300000 })
      assert.equal(res.status, 0, res.stderr || res.stdout)
      proof = JSON.parse(res.stdout.trim().split('\n').pop())
    })
    await check('the validator itself: 1 valid and 9 single-fault documents are judged right', () => {
      assert.ok(proof, 'no proof')
      assert.deepEqual(Object.entries(proof.self_test).filter(([, ok]) => !ok).map(([name]) => name), [])
      assert.equal(Object.keys(proof.self_test).length, 10)
    })
    await check('the exported FCPXML is valid against Apple\'s FCPXML 1.9 DTD (0 errors)', () => {
      assert.ok(proof, 'no proof')
      assert.deepEqual(proof.errors, [])
      assert.equal(proof.assets, 6); assert.equal(proof.media_reps, 6)
      assert.equal(proof.verification_dtd_valid, true)
    })
    await check('control: the same file with src on <asset> (the pre-fix form) is rejected by the DTD', () => {
      assert.ok(proof, 'no proof')
      assert.ok(proof.legacy_errors.some(e => e.includes('attribute src of <asset> is not declared')), JSON.stringify(proof.legacy_errors.slice(0, 3)))
      assert.ok(proof.legacy_errors.some(e => e.includes('children of <asset>')), 'media-rep+ is required')
    })
  } finally { fs.rmSync(work, { recursive: true, force: true }) }
})
