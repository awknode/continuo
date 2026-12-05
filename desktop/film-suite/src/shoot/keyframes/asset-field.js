// Migrated declarations: original text and comments preserved.
import { GroupLabel } from "../../shared/ui/primitives/slider.js";
import { MediaThumb, dropHasMedia } from "../../shared/ui/thumbnails/media-stream-url.js";
import { IMAGE_FILTERS, VIDEO_FILTERS } from "../../shared/util/constants.js";
import { wrongKind } from "../../shared/util/media/by-frame.js";
import { isPreparedPath } from "../../shared/api/legacy-plugin-migration.js";
import { DROP_NO_PATH, basename, droppedFiles, isUrl, pathsFromDrop, pickPaths } from "../../shared/util/paths/is-url.js";
import { droppedPictures, stageDroppedPictures } from "./dropped-picture.js";
import { useState } from "../../shared/util/react.js";
import { Badge, Button, Input, Tip, cn, haptic, icons } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";


// Names for files the suite prepared itself (Use in Shoot copies a picture to
// prepared/opening-frames/<sha256>.png): the field shows the picture's name,
// never the hash. Unknown prepared files (after a reload) read as what they are.
const assetNames = new Map()
const rememberAssetName = (path, name) => { if (path && name) assetNames.set(path, String(name)) }
const assetName = value => {
  if (assetNames.has(value)) return assetNames.get(value)
  const file = basename(value)
  return isPreparedPath(value) && /^[0-9a-f]{32,}\.[a-z0-9]+$/i.test(file) ? 'Picture from Image' : file
}

/** One media source: drop a file, pick one natively, or paste a URL. The
 *  thumbnail is the acceptance receipt — if it renders, the service will get
 *  the same bytes. */
function AssetField({ id, label, hint, kind, value, onChange, onNotice, defaultPath }) {
  const [over, setOver] = useState(false)
  const filled = value.trim().length > 0
  const isVideo = kind === 'video'

  // One gate for both routes in: the native picker filters by extension, but a
  // drop (and "All files" in the dialog) can hand over anything.
  const accept = picked => {
    const refusal = wrongKind(picked, kind)
    if (refusal) {
      onNotice(refusal)
      haptic('error')
      return
    }
    onChange(picked)
    haptic('selection')
  }

  const browse = async () => {
    const [picked] = await pickPaths({
      filters: isVideo ? VIDEO_FILTERS : IMAGE_FILTERS,
      defaultPath,
      title: isVideo ? 'Choose a source clip' : 'Choose an opening frame'
    })
    if (picked) accept(picked)
  }

  const drop = event => {
    event.preventDefault()
    setOver(false)
    const [picked] = pathsFromDrop(event)
    if (picked) { accept(picked); return }
    // A file from outside Hermes: a picture comes in by its bytes (imported, then staged for Video); a clip cannot.
    const pictures = isVideo ? [] : droppedPictures(event).slice(0, 1)
    if (pictures.length) { void stageDroppedPictures(pictures).then(({ paths, labels, error }) => { if (paths[0]) { rememberAssetName(paths[0], labels[paths[0]]); accept(paths[0]) } else onNotice(error || 'No readable file in the drop') }); return }
    onNotice(droppedFiles(event).length ? DROP_NO_PATH : 'No readable file in the drop')
  }

  return jsxs('div', {
    className: 'flex flex-col gap-1.5',
    children: [
      jsx(GroupLabel, {
        label,
        action: jsx('span', { className: 'fw-asset-hint text-xs', 'data-testid': id + '-hint', children: hint })
      }),
      jsxs('div', {
        onDrop: drop,
        onDragOver: event => {
          if (!dropHasMedia(event)) return
          event.preventDefault()
          setOver(true)
        },
        onDragLeave: () => setOver(false),
        className: cn(
          'fw-asset-drop flex min-w-0 items-center gap-2 rounded-[4px] border border-dashed p-2 transition-colors',
          over ? 'border-(--ui-accent) bg-(--chrome-action-hover)' : 'border-(--fw-line)'
        ),
        children: [
          jsx(MediaThumb, {
            source: isVideo ? '' : value,
            fallbackIcon: isVideo ? icons.MonitorPlay : icons.ImageIcon,
            onPick: browse,
            label: filled ? 'Replace' : 'Choose a file',
            className: 'h-10 w-14'
          }),
          jsxs('div', {
            className: 'fw-asset-body flex min-w-0 flex-1 flex-col gap-1',
            children: [
              filled
                ? jsxs('div', {
                    className: 'fw-asset-name-row flex min-w-0 items-center gap-1.5',
                    children: [
                      jsx(Tip, {
                        label: value,
                        children: jsx('span', {
                          className: 'fw-asset-name min-w-0 truncate text-xs font-medium',
                          'data-testid': id + '-name', title: value,
                          children: assetName(value)
                        })
                      }),
                      jsx(Badge, { size: 'xs', variant: 'muted', children: isUrl(value) ? 'URL' : 'Local' })
                    ]
                  })
                : jsx('span', {
                    className: 'text-xs text-(--ui-text-tertiary)',
                    children: over ? 'Release to use this file' : 'No file'
                  }),
              jsx(Input, {
                id,
                size: 'xs',
                value,
                onChange: event => onChange(event.target.value),
                placeholder: 'path or https:// URL',
                'aria-label': label
              })
            ]
          }),
          filled
            ? jsx(Tip, {
                label: 'Clear',
                children: jsx(Button, {
                  type: 'button',
                  variant: 'ghost',
                  size: 'icon-xs',
                  'aria-label': 'Clear',
                  onClick: () => onChange(''),
                  children: jsx(icons.XIcon, {})
                })
              })
            : null
        ]
      })
    ]
  })
}

export { AssetField, assetName, rememberAssetName };
