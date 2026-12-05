// Drop from outside (the design notes, maintainer review): files dropped on
// the Media column or the library land in Media › Imported through the existing import route
// (POST /projects/image-producer/import, the same as Import… and the Image canvas). While the files
// are over the target a veil says what will happen (how many pictures, where they land, what is not
// taken); Esc cancels: the veil goes and the drop that follows is ignored.
import { importPicture, isImportPath } from "../../image/import/import-api.js";
import { $mediaFeedStale } from "../../shared/api/state.js";
import { basename, pathsFromDrop } from "../../shared/util/paths/is-url.js";
import { useEffect, useRef, useState } from "../../shared/util/react.js";
import { jsx } from "react/jsx-runtime";

const IMAGE_TYPE = /^image\/(png|jpeg|webp|tiff)$/
const hasFiles = event => [...((event.dataTransfer && event.dataTransfer.types) || [])].includes('Files')
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

// What the drag carries, as far as the browser tells before the drop (items: kind + type only).
function preview(event) {
  const items = [...((event.dataTransfer && event.dataTransfer.items) || [])].filter(item => item.kind === 'file')
  const pictures = items.filter(item => IMAGE_TYPE.test(item.type || '')).length
  return { files: items.length, pictures, other: items.length - pictures }
}
function veilText(p) {
  if (!p.files) return 'Drop to import into Media › Imported · Esc cancels'
  if (!p.pictures) return `${plural(p.other, 'file')}: only pictures (PNG, JPEG, WebP, TIFF) import · Esc cancels`
  return `Import ${plural(p.pictures, 'picture')} into Media › Imported${p.other ? ` · ${plural(p.other, 'other file')} skipped` : ''} · Esc cancels`
}

// One hook for both targets. onImported(pictures) runs after at least one picture landed.
function useFileDrop({ ownerScope, wake = null, onImported = null }) {
  const [over, setOver] = useState(null)
  const [note, setNote] = useState('')
  const depth = useRef(0)
  const cancelled = useRef(false)
  useEffect(() => {
    if (!over) return undefined
    const onKey = event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancelled.current = true; depth.current = 0; setOver(null); setNote('Drop cancelled.') } }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [over])
  const run = async event => {
    const desktopPaths = pathsFromDrop(event).filter(path => !/^https?:/i.test(path))
    const files = [...((event.dataTransfer && event.dataTransfer.files) || [])]
    const jobs = desktopPaths.length ? desktopPaths.map(path => ({ path, name: basename(path) })) : files.map(file => ({ file, name: file.name || 'file' }))
    const ok = [], skipped = [], failed = []
    for (const job of jobs) {
      const picture = job.path ? isImportPath(job.path) : IMAGE_TYPE.test(job.file.type || '') || isImportPath(job.name)
      if (!picture) { skipped.push(job.name); continue }
      try { ok.push(await importPicture(ownerScope, job.path ? { path: job.path, wake } : { file: job.file, wake })) } catch (error) { failed.push(`${job.name}: ${String((error && error.message) || error)}`) }
    }
    if (ok.length) { $mediaFeedStale.set($mediaFeedStale.get() + 1); if (onImported) onImported(ok) }
    const parts = [ok.length ? `${plural(ok.length, 'picture')} imported into Imported.` : '', skipped.length ? `Not imported (pictures only): ${skipped.join(', ')}.` : '', ...failed]
    setNote(parts.filter(Boolean).join(' ') || 'That drop carried no readable file.')
  }
  const props = {
    onDragEnter: event => { if (!hasFiles(event)) return; event.preventDefault(); if (depth.current === 0) cancelled.current = false; depth.current += 1; if (!cancelled.current) setOver(preview(event)) },
    onDragOver: event => { if (!hasFiles(event)) return; event.preventDefault(); if (event.dataTransfer) event.dataTransfer.dropEffect = cancelled.current ? 'none' : 'copy' },
    onDragLeave: event => { if (!hasFiles(event)) return; depth.current = Math.max(0, depth.current - 1); if (!depth.current) setOver(null) },
    onDrop: event => {
      if (!hasFiles(event)) return
      event.preventDefault(); event.stopPropagation()
      depth.current = 0; setOver(null)
      if (cancelled.current) { cancelled.current = false; return }
      if (!ownerScope) { setNote('No project or Loose work open'); return }
      void run(event)
    }
  }
  return { props, over, note, clearNote: () => setNote('') }
}

function DropVeil({ over, testid = 'media-drop-veil' }) {
  return over ? jsx('div', { className: 'fml-drop', role: 'status', 'data-testid': testid, children: veilText(over) }) : null
}

export { DropVeil, useFileDrop, veilText };
