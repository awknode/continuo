// Migrated declarations: original text and comments preserved.
import { canRevealPath, pickOpenFile, requestFolder } from "../../api/sdk-doors.js";


const isUrl = value => /^https?:\/\//i.test(String(value || '').trim())

/** Whether Continuo runs inside the Hermes desktop app (its SDK OS door is there): local clips then play
 *  through the app's hermes-media:// stream. The page never reaches the raw desktop bridge itself. */
const desktopShell = () => canRevealPath()

/** A client request id: unique per frozen entry, reused verbatim on retries. */
function cryptoRandomId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`
}

function joinOutput(folder, filename) {
  const cleanFolder = folder.trim()
  const cleanName = filename.trim()
  if (!cleanName) return cleanFolder
  if (!cleanFolder) return cleanName
  return `${cleanFolder.replace(/[\\/]+$/, '')}\\${cleanName}`
}

function basename(value) {
  const clean = String(value || '')
    .trim()
    .replace(/[\\/]+$/, '')
  const cut = Math.max(clean.lastIndexOf('/'), clean.lastIndexOf('\\'))
  return cut < 0 ? clean : clean.slice(cut + 1)
}

function parentPath(value) {
  const clean = String(value || '')
    .trim()
    .replace(/[\\/]+$/, '')
  const cut = Math.max(clean.lastIndexOf('/'), clean.lastIndexOf('\\'))
  return cut > 0 ? clean.slice(0, cut) : ''
}

function extensionOf(value) {
  const name = basename(String(value || '').split(/[?#]/)[0])
  const cut = name.lastIndexOf('.')
  return cut < 0 ? '' : name.slice(cut + 1).toLowerCase()
}

function formatBytes(size) {
  const bytes = Number(size) || 0
  if (bytes <= 0) return ''
  const mb = bytes / 1048576
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`
  if (mb >= 1) return `${mb.toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

/** What a drop from outside carries that the page can use: a dragged link (its URL). The Hermes plugin SDK has
 *  no verb for the location of a dropped file, so a dropped file gives no path here; callers that can take the
 *  file's bytes do (droppedFiles), the others say the drop cannot be placed (DROP_NO_PATH). */
function pathsFromDrop(event) {
  const transfer = event.dataTransfer
  if (!transfer) return []
  const text = (transfer.getData('text/uri-list') || transfer.getData('text/plain') || '').trim()
  return isUrl(text) ? [text] : []
}

/** The dropped files themselves (bytes, no location). */
const droppedFiles = event => [...((event && event.dataTransfer && event.dataTransfer.files) || [])]

/** The note for a drop of files the target can only take by location. */
const DROP_NO_PATH = 'Files dropped from outside Hermes cannot be placed here'

const dragTypes = event => [...((event.dataTransfer && event.dataTransfer.types) || [])]

/** The Hermes SDK's pickers (shared/api/runtime.js). A file: ctx.os.pickOpenPath, one file per dialog. The SDK has
 *  no several-files dialog, so `multiple` opens the dialog again after each pick until the artist cancels, picks a
 *  file already chosen, or `max` files are chosen (default 20); the files keep their pick order. A folder:
 *  ctx.files.requestFolder, the app's own folder dialog with its own title (the folder becomes a grant the artist
 *  sees in Settings › Plugins). Resolves the chosen paths; [] on cancel or when the host has no such dialog. */
async function pickPaths({ filters, multiple = false, max = 20, defaultPath, title, directories = false } = {}) {
  if (directories) { const folder = await requestFolder(); return folder ? [folder] : [] }
  const chosen = []
  const limit = multiple ? Math.max(1, Number(max) || 1) : 1
  while (chosen.length < limit) {
    const picked = await pickOpenFile({ filters, defaultPath, title: multiple && chosen.length ? `${title || 'Choose files'} · ${chosen.length} chosen` : title })
    if (!picked || chosen.includes(picked)) break
    chosen.push(picked)
  }
  return chosen
}

export { DROP_NO_PATH, basename, cryptoRandomId, desktopShell, dragTypes, droppedFiles, extensionOf, formatBytes, isUrl, joinOutput, parentPath, pathsFromDrop, pickPaths };
