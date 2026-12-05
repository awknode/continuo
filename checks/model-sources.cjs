#!/usr/bin/env node
// Model sources check (lane w5-backend item 5; maintainer decision: weights never in the repo, agents must
// know what a workflow needs on another machine). Every model file a workflow names - its manifest's models,
// a loader input in fixed_assertions, or a loader input in its pinned graphs - has an entry in
// workflows/model-sources.json with a source: url (Hugging Face resolve/<40-hex commit>/... or a GitHub
// release, never main), bytes, sha256, license, gated - or a null url WITH a reason. Custom nodes (classes
// not in ComfyUI core per the manifest's required_classes) name node_packages {repo, commit} or a reason.
// Usage: node checks/model-sources.cjs [repo-root | plugin.js]
'use strict'
const fs = require('fs')
const path = require('path')

// The gate passes every check the shipped plugin.js; only a directory argument names another repo root.
const ARG = process.argv[2]
const ROOT = ARG && fs.existsSync(ARG) && fs.statSync(ARG).isDirectory() ? path.resolve(ARG) : path.join(__dirname, '..')
const WF = path.join(ROOT, 'workflows')
const LOADER_KEYS = new Set(['unet_name', 'clip_name', 'clip_name1', 'clip_name2', 'vae_name', 'lora_name', 'model_name', 'ckpt_name', 'upscale_model'])
const MODEL_FILE = /\.(safetensors|gguf|pth|pt|ckpt|bin|onnx)$/
const fails = []
const fail = msg => fails.push(msg)
const base = name => String(name).replace(/\\/g, '/')

function namedModels(dir) {
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'))
  const names = new Set()
  const m = manifest.models
  if (Array.isArray(m)) for (const e of m) names.add(base(e.name || e.filename))
  else if (m && typeof m === 'object') for (const e of Object.values(m)) names.add(base(e.filename || e.name))
  for (const [pointer, value] of Object.entries(manifest.fixed_assertions || {})) {
    if (LOADER_KEYS.has(pointer.split('/').pop()) && typeof value === 'string' && MODEL_FILE.test(value)) names.add(base(value))
  }
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith('.json') || file === 'manifest.json') continue
    let graph
    try { graph = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')) } catch { continue }
    if (!graph || typeof graph !== 'object' || Array.isArray(graph)) continue
    const nodes = Object.values(graph)
    if (!nodes.length || !nodes.every(n => n && typeof n === 'object' && 'class_type' in n)) continue
    for (const n of nodes) for (const [k, v] of Object.entries(n.inputs || {})) if (LOADER_KEYS.has(k) && typeof v === 'string' && MODEL_FILE.test(v)) names.add(base(v))
  }
  return names
}

const sourcesPath = path.join(WF, 'model-sources.json')
if (!fs.existsSync(sourcesPath)) {
  console.log('FAIL: workflows/model-sources.json is missing: no workflow names where its models come from')
  console.log('model-sources: FAILED'); process.exit(1)
}
const sources = JSON.parse(fs.readFileSync(sourcesPath, 'utf8'))
const models = sources.models || {}
const listed = sources.workflows || {}
const URL_OK = /^https:\/\/(huggingface\.co\/[^/]+\/[^/]+\/resolve\/[0-9a-f]{40}\/.+|github\.com\/[^/]+\/[^/]+\/releases\/download\/[^/]+\/.+)$/
for (const [key, e] of Object.entries(models)) {
  const where = `model ${key}`
  for (const k of ['name', 'folder']) if (typeof e[k] !== 'string' || !e[k]) fail(`${where}: ${k} missing`)
  if (e.url === null || e.url === undefined) { if (typeof e.reason !== 'string' || e.reason.length < 12) fail(`${where}: no url and no reason`) }
  else {
    if (!URL_OK.test(e.url)) fail(`${where}: url is not pinned (resolve/<commit sha> or a GitHub release): ${e.url}`)
    if (/\/resolve\/main\//.test(e.url)) fail(`${where}: url points at main`)
    if (!Number.isInteger(e.bytes) || e.bytes <= 0) fail(`${where}: bytes missing`)
    if (!/^[0-9a-f]{64}$/.test(e.sha256 || '')) fail(`${where}: sha256 missing`)
  }
  if (e.bytes !== null && e.bytes !== undefined && !Number.isInteger(e.bytes)) fail(`${where}: bytes not an integer`)
  if (e.sha256 !== null && e.sha256 !== undefined && !/^[0-9a-f]{64}$/.test(e.sha256)) fail(`${where}: sha256 malformed`)
  if (!('license' in e)) fail(`${where}: license key missing (null with a reason when unknown)`)
  if (e.license === null && !(e.license_reason || e.reason)) fail(`${where}: license null without a reason`)
  if (typeof e.gated !== 'boolean' && !(e.gated === null && (e.reason || e.gated_reason))) fail(`${where}: gated is not true/false`)
}
let checked = 0
for (const id of fs.readdirSync(WF).sort()) {
  const dir = path.join(WF, id)
  if (!fs.existsSync(path.join(dir, 'manifest.json'))) continue
  const names = namedModels(dir)
  const entry = listed[id]
  if (!entry) { if (names.size) fail(`workflow ${id}: names ${names.size} model files but is not in model-sources.json`); continue }
  const have = new Set((entry.models || []).map(k => models[k] && base(models[k].name)))
  for (const n of names) { checked += 1; if (!have.has(n) && ![...have].some(h => h && h.endsWith('/' + n))) fail(`workflow ${id}: ${n} has no source entry`) }
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'))
  if (Array.isArray(manifest.required_classes) && manifest.required_classes.length) {
    const pk = entry.node_packages
    if (!Array.isArray(pk)) fail(`workflow ${id}: node_packages missing`)
    else for (const p of pk) if (!((p.repo && /^[0-9a-f]{40}$/.test(p.commit || '')) || (p.commit === null && typeof p.reason === 'string' && p.reason.length >= 12))) fail(`workflow ${id}: node package ${JSON.stringify(p)} has no pinned commit or reason`)
  }
}
for (const f of fails) console.log('FAIL: ' + f)
const urls = Object.values(models).filter(e => e.url).length
console.log(`model-sources: ${checked} model names over ${Object.keys(listed).length} workflows; ${Object.keys(models).length} files, ${urls} with a pinned url; ${fails.length ? 'FAILED' : 'all passed'}`)
process.exit(fails.length ? 1 : 0)
