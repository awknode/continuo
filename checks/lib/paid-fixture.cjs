'use strict'
// Lane p5-vid (VID-020, charter Video decision 2): the product catalog is local only (registry.py
// PAID_VIDEO_TARGETS_OFFERED = False). Checks of the KEPT paid-provider logic (the classic FLUX form, job migration
// of old FLUX/GMI records, provider labels of history) mount on this test-only fixture: the same backend registry
// with the paid targets registered explicitly (create_default_registry(paid_targets=True)). The product never reads it.
const fs = require('fs')
const path = require('path')
const ROOT = path.resolve(__dirname, '..', '..')
const ARGS = ['-c', 'import sys; sys.path.insert(0, sys.argv[1]); from dashboard.generation.registry import create_default_registry; print(create_default_registry(paid_targets=True).to_json())', path.join(ROOT, 'backend/film-suite')]
function paidGenerationCatalog() { return require('./py-once.cjs').pyJson('paid catalog fixture', ARGS) }
function paidCatalogs() {
  const image = JSON.parse(fs.readFileSync(path.join(ROOT, 'backend/film-suite/dashboard/image_builder/krea2-builder-catalog.v1.json'), 'utf8'))
  image.sampling = { samplers: ['euler'], schedulers: ['simple'], batch_max: 1 }
  return { generation: paidGenerationCatalog(), image }
}
/** The mount library with the paid fixture as the default catalogs (a check passes its own `catalogs` as before). */
function paidMountLib() {
  const lib = require('./mount.cjs')
  return { ...lib, catalogs: paidCatalogs, generationCatalog: paidGenerationCatalog, mount: (file, options = {}) => lib.mount(file, { ...options, catalogs: options.catalogs || paidCatalogs() }) }
}
module.exports = { paidGenerationCatalog, paidCatalogs, paidMountLib }
