// Migrated declarations: original text and comments preserved.
import { imageProfileLabel } from "../../catalog/image-presentation.js";
import { savedAgo } from "../builder-ui/image-workbench-css.js";
import { Button } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";


// How many kept pictures get a thumbnail, and how large. Thumbnails are made
// in the renderer from the picture the backend hands over, so no second file
// format and no path ever exist.
const KEPT_THUMB_LIMIT = 48
const KEPT_THUMB_PX = 160

const shrinkPicture = (src, size) =>
  new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => {
      const scale = Math.min(1, size / Math.max(image.naturalWidth || 1, image.naturalHeight || 1))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
      const context2d = canvas.getContext('2d')
      if (!context2d) return reject(new Error('no canvas'))
      context2d.drawImage(image, 0, 0, canvas.width, canvas.height)
      resolve(canvas.toDataURL('image/jpeg', 0.82))
    }
    image.onerror = () => reject(new Error('unreadable picture'))
    image.src = src
  })

// Under every picture: the full prompt and the settings that made it, so a
// result can be judged and reproduced without leaving the pane.
function ImageRunSpecs({ prompt, spec }) {
  const details = spec ? [
    imageProfileLabel(spec.profile),
    `${spec.steps} steps`, `CFG ${spec.cfg}`, `${spec.sampler} / ${spec.scheduler}`,
    `seed ${spec.seed}`, `${spec.width} × ${spec.height}`, `batch ${spec.batch_size}`,
    ...(spec.loras || []).map(item => `${item.file} @ ${item.strength}`),
    spec.negative ? `negative: ${spec.negative}` : 'negative: empty'
  ] : ['Run parameters unavailable']
  return jsxs('div', {
    className: 'mt-1 flex flex-col gap-1 rounded-[3px] border border-(--fw-line) p-2',
    children: [
      jsx('span', {
        className: 'select-text whitespace-pre-wrap break-words text-[0.6875rem] text-(--ui-text-secondary)',
        children: prompt || '—'
      }),
      jsx('span', {
        className: 'select-text text-[0.6875rem] tabular-nums text-(--ui-text-quaternary)',
        children: details.join(' · ')
      })
    ]
  })
}

function KeptPictureList({ rows, thumbs, onOpen, onRestore }) {
  return jsxs('div', {
    className: 'flex flex-col gap-1 pt-2',
    children: [
      jsx('span', {
        className: 'text-[0.6875rem] uppercase tracking-wider text-(--ui-text-quaternary)',
        children: `Kept · ${rows.length}`
      }),
      jsx('div', {
        className: 'grid grid-cols-3 gap-1',
        children: rows.map(row => {
          const thumb = thumbs[row.jobId]
          return jsxs('div', { className: 'flex min-w-0 flex-col', 'data-kept-row': row.label, children: [jsxs('button', {
            type: 'button',
            title: row.prompt ? `${row.label}\n${row.prompt}` : row.label,
            onClick: () => onOpen(row),
            className:
              'group flex min-w-0 flex-col gap-0.5 rounded-[3px] p-0.5 text-left hover:bg-(--fw-row-sel) focus-visible:outline focus-visible:outline-1 focus-visible:outline-(--fw-line-strong)',
            children: [
              thumb && thumb !== 'missing'
                ? jsx('img', {
                    src: thumb,
                    alt: row.label,
                    draggable: false,
                    className: 'aspect-square w-full rounded-[2px] border border-(--fw-line) object-cover'
                  })
                : jsx('div', {
                    className:
                      'flex aspect-square w-full items-center justify-center rounded-[2px] border border-dashed border-(--fw-line) text-[0.6875rem] text-(--ui-text-quaternary)',
                    children: thumb === 'missing' ? 'Unavailable' : '…'
                  }),
              jsx('span', { className: 'truncate text-[0.6875rem] text-(--ui-text-secondary)', children: row.label }),
              row.savedAt
                ? jsx('span', { className: 'truncate text-[0.6875rem] text-(--ui-text-quaternary)', children: savedAgo(row.savedAt) })
                : null
            ]
          }, 'open'),
          onRestore
            ? jsx('button', { type: 'button', className: 'iwb-cell-keep', style: { alignSelf: 'flex-start', marginLeft: 2 }, title: row.render_spec ? 'Put prompt, seed, sampling and LoRAs back into the controls' : 'Sampling and LoRAs were not recorded for this picture', onClick: () => onRestore(row), children: 'Use these settings' }, 'restore')
            : null
          ] }, row.key)
        })
      })
    ]
  })
}

function KeptPictureView({ row, picture, onClose, onContinue, onRestore }) {
  return jsxs('div', {
    className: 'flex flex-col gap-1 text-[0.6875rem]',
    children: [
      jsxs('div', {
        className: 'flex items-center gap-2',
        children: [
          jsx('span', { className: 'min-w-0 flex-1 truncate text-(--ui-text-secondary)', children: row.label }),
          onRestore ? jsx(Button, { type: 'button', size: 'sm', variant: 'secondary', onClick: onRestore, children: 'Use these settings' }) : null,
          jsx(Button, { type: 'button', size: 'sm', variant: 'secondary', onClick: onContinue, children: 'Continue from this' }),
          jsx(Button, { type: 'button', size: 'sm', variant: 'ghost', onClick: onClose, children: 'Close' })
        ]
      }),
      picture
        ? jsx('img', {
            src: picture.src,
            alt: row.label,
            width: picture.width,
            height: picture.height,
            draggable: false,
            className: 'h-auto w-full rounded-[3px] border border-(--fw-line) bg-(--fw-row-sel) object-contain'
          })
        : jsx('div', {
            className:
              'flex aspect-square w-full items-center justify-center rounded-[3px] border border-dashed border-(--fw-line) text-[0.6875rem] text-(--ui-text-quaternary)',
            children: 'Loading…'
          }),
      jsx(ImageRunSpecs, { prompt: row.prompt, spec: row.render_spec })
    ]
  })
}

const imageStateLabel = state => {
  if (state === 'ready' || state === 'published') return 'Ready'
  if (state === 'failed') return 'Failed'
  if (state === 'cancelled') return 'Cancelled'
  if (state === 'quarantined') return 'Needs your OK'
  if (state === 'queued') return 'Waiting'
  if (state === 'running') return 'Running'
  return state || 'Unknown'
}

export { ImageRunSpecs, KEPT_THUMB_LIMIT, KEPT_THUMB_PX, KeptPictureList, KeptPictureView, imageStateLabel, shrinkPicture };
