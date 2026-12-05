// Lane import (item 4): drop files from the OS on the Generate canvas or the Edit
// stage, Ctrl+V a picture from the clipboard, "Open picture…" (command list and
// Recent). Each one imports (import-api.js) and opens the picture through the
// existing open path; the workspace the artist is in decides where it shows.
import { pathsFromDrop, pickPaths } from "../../shared/util/paths/is-url.js";
import { dropHasMedia } from "../../shared/ui/thumbnails/media-stream-url.js";
import { FwIcon } from "../../shared/ui/icons.js";
import { useEffect, useRef, useState } from "../../shared/util/react.js";
import { IMPORT_EXTENSIONS, importPicture, openImported } from "./import-api.js";
import { $recentOpenPicture } from "../recent/recent-strip.js";
import { $mediaFeedStale } from "../../shared/api/state.js";
import { GlyphSpinner } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";

const IMPORT_CSS = `
.fw-canvas.is-import-over::after{content:"";position:absolute;inset:6px;z-index:7;border:2px dashed var(--fw-accent);border-radius:var(--fw-r1);background:color-mix(in srgb,var(--fw-accent) 8%,transparent);pointer-events:none}
.fw-import-drop{position:absolute;left:50%;top:50%;z-index:8;transform:translate(-50%,-50%);display:flex;align-items:center;gap:8px;min-height:32px;padding:4px 12px;border:1px solid var(--fw-line-2);border-radius:var(--fw-r2);background:var(--fw-s2);box-shadow:var(--fw-shadow);color:var(--fw-t1);font-size:var(--fw-fs,.75rem);line-height:18px;white-space:nowrap;pointer-events:none}
.fw-import-busy{position:absolute;left:50%;top:16px;z-index:8;transform:translateX(-50%);display:flex;align-items:center;gap:8px;min-height:32px;padding:4px 12px;border:1px solid var(--fw-line-2);border-radius:var(--fw-r2);background:var(--fw-s2);box-shadow:var(--fw-shadow);color:var(--fw-t1);font-size:var(--fw-fs,.75rem);line-height:18px;white-space:nowrap}
.fim-ref.is-file-over .fim-ref-pic{outline:2px dashed var(--fw-accent);outline-offset:-2px}
`

const PICK = { filters: [{ name: 'Pictures', extensions: IMPORT_EXTENSIONS }], multiple: false, title: 'Open picture' }
const typingIn = target => target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)

// ctx: { ownerScope, visible, rootRef, wake, setIssue }
function useImageImport(ctx) {
  const [over, setOver] = useState(false)
  const [busy, setBusy] = useState('')
  const live = useRef(ctx)
  live.current = ctx
  const run = async (label, source, then) => {
    const c = live.current
    if (!c.ownerScope || busy) return null
    setBusy(label)
    c.setIssue('')
    try {
      const picture = await importPicture(c.ownerScope, { ...source, wake: c.wake })
      if (then) { $mediaFeedStale.set($mediaFeedStale.get() + 1); then(picture) }
      else openImported(picture)
      return picture
    } catch (error) {
      live.current.setIssue(String((error && error.message) || error))
      return null
    } finally {
      setBusy('')
    }
  }
  const fromTransfer = event => {
    const paths = pathsFromDrop(event).filter(path => !/^https?:/i.test(path))
    if (paths.length) return { path: paths[0] }
    const file = [...((event.dataTransfer && event.dataTransfer.files) || [])][0]
    return file ? { file } : null
  }
  const open = async then => {
    const picked = await pickPaths(PICK)
    if (picked && picked[0]) return run('Opening', { path: picked[0] }, then)
    return null
  }
  const canvasDrop = {
    onDragOver: event => {
      if (!dropHasMedia(event)) return
      event.preventDefault()
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
      if (!over) setOver(true)
    },
    onDragLeave: event => { if (!event.currentTarget.contains(event.relatedTarget)) setOver(false) },
    onDrop: event => {
      if (!dropHasMedia(event)) return
      event.preventDefault()
      setOver(false)
      const source = fromTransfer(event)
      if (!source) { live.current.setIssue('That drop carried no readable file'); return }
      void run('Opening', source)
    }
  }
  // A file dropped on a reference slot imports and fills that slot (fill(jobId)).
  const slotDrop = fill => ({
    accepts: event => dropHasMedia(event),
    drop: event => {
      const source = fromTransfer(event)
      if (!source) { live.current.setIssue('That drop carried no readable file'); return }
      void run('Adding', source, picture => fill(picture.jobId))
    }
  })
  // Ctrl+V: a picture on the clipboard (bytes). Text paste into fields is untouched, and
  // Ctrl+Shift+V stays the Adjust presets' paste (the browser fires a paste event for it too).
  const shiftPasteAt = useRef(0)
  useEffect(() => {
    const onKey = event => { if ((event.ctrlKey || event.metaKey) && event.shiftKey && String(event.key).toLowerCase() === 'v') shiftPasteAt.current = Date.now() }
    const onPaste = event => {
      const c = live.current
      const root = c.rootRef.current
      if (!c.visible || !root || typingIn(event.target) || Date.now() - shiftPasteAt.current < 500) return
      if (event.target && event.target !== document.body && !root.contains(event.target)) return
      const item = [...((event.clipboardData && event.clipboardData.items) || [])].find(entry => entry.kind === 'file' && /^image\//.test(entry.type))
      const file = item && item.getAsFile()
      if (!file) return
      event.preventDefault()
      void run('Pasting', { file })
    }
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('paste', onPaste)
    return () => { document.removeEventListener('keydown', onKey, true); document.removeEventListener('paste', onPaste) }
  }, [])
  // Recent's "Open picture…" while Image is on screen.
  useEffect(() => {
    if (!ctx.visible) return undefined
    const entry = { run: () => void open() }
    $recentOpenPicture.set(entry)
    return () => { if ($recentOpenPicture.get() === entry) $recentOpenPicture.set(null) }
  }, [ctx.visible, ctx.ownerScope])
  const overlays = [
    over ? jsxs('div', { className: 'fw-import-drop', 'data-testid': 'fw-import-drop', 'aria-hidden': 'true', children: [jsx(FwIcon, { name: 'image' }, 'i'), jsx('span', { children: 'Drop to open' }, 't')] }, 'import-drop') : null,
    busy ? jsxs('div', { className: 'fw-import-busy', role: 'status', 'data-testid': 'fw-import-busy', children: [jsx(GlyphSpinner, { ariaLabel: busy }, 's'), jsx('span', { children: busy + '…' }, 't')] }, 'import-busy') : null
  ]
  return { over, busy, canvasDrop, slotDrop, open, overlays, command: { id: 'open-picture', label: 'Open picture…', icon: 'folder', why: ctx.ownerScope ? '' : 'Not available here', run: () => void open() } }
}

export { IMPORT_CSS, useImageImport };
