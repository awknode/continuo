// Lane import (item 4): a picture from disk or the clipboard becomes an owned
// picture (POST /projects/image-producer/import) and opens through the existing
// open path ($imageOpenRequest -> openVaryCell). Local paths use the SAME approved
// folders as Shoot (the parent folder is added like a Shoot slot drop adds it,
// never a whole drive or the home folder); pasted or path-less bytes go as base64.
import { rest } from "../../shared/api/runtime.js";
import { $imageOpenRequest, $mediaFeedStale, $shootMediaFolders } from "../../shared/api/state.js";
import { mediaPathInRoot, mediaRootLargeReason } from "../../shared/util/media/by-frame.js";
import { basename, parentPath } from "../../shared/util/paths/is-url.js";
import { shootMediaApi } from "../../shoot/workbench.js";
import { requestContext } from "../../project/context/request-context.js";

const IMPORT_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'tif', 'tiff']
const IMPORT_MAX_BYTES = 64 * 1024 * 1024
const IMPORT_TYPES = /^image\/(png|jpeg|webp|tiff)$/

const importId = () => 'imgop_' + Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('')
const isImportPath = path => IMPORT_EXTENSIONS.includes(String(path || '').split(/[?#]/)[0].split('.').pop().toLowerCase())

function fileBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '')
    reader.onerror = () => reject(new Error('The picture could not be read'))
    reader.readAsDataURL(file)
  })
}

// Shoot owns the approved folders; wake it (hidden) when it is not running yet.
async function shootFolders(wake) {
  if (shootMediaApi && $shootMediaFolders.get()) return shootMediaApi
  if (wake) wake()
  for (let i = 0; i < 60 && !(shootMediaApi && $shootMediaFolders.get()); i += 1) await new Promise(r => setTimeout(r, 100))
  return shootMediaApi && $shootMediaFolders.get() ? shootMediaApi : null
}

// The roots that let the backend read `path`: already approved, or its own folder added now.
async function rootsFor(path, wake) {
  const known = ($shootMediaFolders.get() || {}).roots || []
  if (known.some(root => mediaPathInRoot(path, root))) return known
  const folder = parentPath(path)
  const why = mediaRootLargeReason(folder, [])
  if (!folder || /whole drive|home folder/.test(why)) throw new Error(`${basename(path)} is not inside a folder of its own (${why || 'no folder'}))`)
  const api = await shootFolders(wake)
  if (!api) throw new Error('Media folders not ready')
  const roots = ($shootMediaFolders.get() || {}).roots || []
  if (roots.some(root => mediaPathInRoot(path, root))) return roots
  const added = await api.add([folder])
  if (!(added > 0)) throw new Error('Media folders could not be updated')
  return [...new Set([...roots, folder])]
}

async function postImport(ownerScope, body) {
  const payload = await rest('/projects/image-producer/import', {
    method: 'POST', timeoutMs: 120_000,
    body: { schema: 'studio.image-import-request/1', owner_scope: ownerScope, operation_id: importId(), ...body }
  })
  if (!payload || payload.error || payload.state !== 'published') throw new Error((payload && payload.error && payload.error.message) || 'The picture could not be imported')
  return { jobId: payload.image_producer_job_id, width: payload.width, height: payload.height, label: (payload.imported && payload.imported.file_name) || 'Picture' }
}

// One picture: a local path (approved like a Shoot drop) or a File without a path (bytes). `picked`: the path is one
// file the artist chose in the app's open dialog; only that file is read and its folder is NOT approved (w41-safe2 VID-173).
async function importPicture(ownerScope, { path = '', file = null, wake = null, picked = false } = {}) {
  if (path) {
    if (!isImportPath(path)) throw new Error(`${basename(path)} is not a picture Continuo can open (PNG, JPEG, WebP or TIFF)`)
    if (picked) return postImport(ownerScope, { path, picked: true, ...requestContext([]) })
    const roots = await rootsFor(path, wake)
    return postImport(ownerScope, { path, ...requestContext(roots) })
  }
  if (!file) throw new Error('That drop carried no readable file')
  if (file.type && !IMPORT_TYPES.test(file.type) && !isImportPath(file.name)) throw new Error(`${file.name || 'The file'} is not a picture Continuo can open (PNG, JPEG, WebP or TIFF)`)
  if (file.size > IMPORT_MAX_BYTES) throw new Error('The file is too large to import (over 64 MB)')
  return postImport(ownerScope, { data_b64: await fileBase64(file), file_name: file.name || 'Pasted picture' })
}

// Open an imported picture exactly like a Recent click; Recent reads the feed again to list it.
function openImported(picture) {
  $mediaFeedStale.set($mediaFeedStale.get() + 1)
  $imageOpenRequest.set({ item: { id: picture.jobId, kind: 'image', module: 'image', label: picture.label, prompt: picture.label, spec: null, kept: false, keptName: null, width: picture.width, height: picture.height }, n: Date.now() })
}

export { IMPORT_EXTENSIONS, importPicture, isImportPath, openImported };
