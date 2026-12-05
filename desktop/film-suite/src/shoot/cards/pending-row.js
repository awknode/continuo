// Migrated declarations: original text and comments preserved.
import { canCancelJob, elapsedClock, generationDurationLabel, isActive, isFailed, normalizeStatus } from "../../shared/api/jobs/normalize-status.js";
import { previewSrc, mediaStreamUrl } from "../../shared/ui/thumbnails/media-stream-url.js";
import { MODES, REASON_LABELS, TILE_FRAME } from "../../shared/util/constants.js";
import { currentProviderLabel } from "../../catalog/legacy-state-migration.js";
import { JOB_STATES } from "../../shared/jobs/job-state.js";
import { basename, desktopShell, formatBytes } from "../../shared/util/paths/is-url.js";
import { useCallback, useEffect, useState } from "../../shared/util/react.js";
import { Badge, Button, Codicon, CopyButton, GlyphSpinner, Tip, cn, icons, relativeTime } from "@hermes/plugin-sdk";
import { revealPath } from "../../shared/api/runtime.js";
import { jsx, jsxs } from "react/jsx-runtime";


/** The same media-object row as a real job, because it becomes one. Built once
 *  and shared by queued and submitting: those two states are seconds apart, and
 *  two hand-written rows drifted into two different heights, so the entry
 *  visibly resized on its way out instead of just changing its badge. */
function PendingRow({ entry, glyph, badge, badgeVariant, meta, action }) {
  return jsx('article', {
    className: cn('rounded-[4px] px-2 py-1.5', action && 'transition-colors hover:bg-(--chrome-action-hover)'),
    children: jsxs('div', {
      className: 'flex items-start gap-2.5',
      children: [
        jsx('div', {
          className: cn(TILE_FRAME, 'border border-dashed border-(--fw-line)'),
          children: glyph
        }),
        jsxs('div', {
          className: 'flex min-w-0 flex-1 flex-col gap-1',
          children: [
            jsxs('div', {
              className: 'flex items-center gap-2',
              children: [
                jsx('span', { className: 'min-w-0 flex-1 truncate text-xs font-medium', children: entry.name }),
                jsx(Badge, { size: 'xs', variant: badgeVariant, children: badge }),
                action
              ]
            }),
            jsx('div', {
              className: 'flex items-center gap-1 text-xs tabular-nums text-(--ui-text-quaternary)',
              children: jsx('span', { className: 'truncate', children: meta })
            }),
            // Always rendered, so the row keeps its height when the prompt is
            // short and when the entry has none at all.
            jsx('p', {
              className: 'line-clamp-2 min-h-3 text-xs leading-snug text-(--ui-text-tertiary)',
              children: (entry.args && entry.args.prompt) || ''
            })
          ]
        })
      ]
    })
  })
}

function QueuedCard({ entry, waitMs, first, held, onDrop }) {
  const ModeIcon = (MODES[entry.mode] && MODES[entry.mode].icon) || icons.MonitorPlay
  const modeLabel = MODES[entry.mode] ? MODES[entry.mode].label : ''
  const when = !first ? 'waiting' : held ? 'after the current clip' : `next in ${elapsedClock(waitMs)}`

  return jsx(PendingRow, {
    entry,
    glyph: jsx(ModeIcon, { className: 'size-4 opacity-40' }),
    badge: JOB_STATES.queued.word, // p13-vid GEM-058 (shared/jobs/job-state.js)
    badgeVariant: 'muted',
    meta: [modeLabel, when].filter(Boolean).join(' · '),
    action: jsx(Tip, {
      label: 'Remove from queue',
      children: jsx(Button, {
        type: 'button',
        variant: 'ghost',
        size: 'icon-xs',
        'aria-label': `Remove ${entry.name} from the queue`,
        onClick: () => onDrop(entry.key),
        children: jsx(icons.XIcon, {})
      })
    })
  })
}

// A media-object row: one leading visual, then a single content column that
// title, meta, prompt and actions all hang from. EVERY card gets the tile,
// finished or not, so the list keeps one content axis to scan down instead of
// the three left edges a bare thumbnail would introduce.
function JobCard({ job, now, stale, onCheck, busy, onEdit, onCancel, cancelling }) {
  const active = isActive(job)
  const failed = isFailed(job)
  // Failure badges use finite reason-code language from the normalized
  // outcome; raw vendor prose never renders in the card.
  // p13-vid GEM-058: an unresolved job's badge is its job-state word (Waiting / Running / Cancelled), never the raw
  // ledger status ("queued").
  const statusKey = normalizeStatus(job.status)
  const stateWord = statusKey === 'queued' ? JOB_STATES.queued.word : statusKey === 'cancelled' ? JOB_STATES.cancelled.word : active ? JOB_STATES.running.word : ''
  const failureLabel = REASON_LABELS[job.outcome] || (failed ? (statusKey === 'cancelled' ? JOB_STATES.cancelled.word : 'Generation failed') : stateWord || statusKey || job.status)
  const startedAt = job.startedAt || now
  // Playback is on demand. The pane keeps both tabs mounted, so a clip the user
  // opened stays open and buffered across tab switches instead of refetching.
  const [open, setOpen] = useState(false)
  // If the shell can't serve the file (moved, deleted, remote gateway) the
  // player retires. Remembering the path that failed, not a flag, re-arms it
  // if the job later saves somewhere else.
  const [failedSrc, setFailedSrc] = useState('')

  // Once the service has written the file, its real name IS the best title —
  // that is what the user will look for on disk. Before then it is the quiet
  // sequence label, never the prompt: the prompt has its own line below, and
  // printing it twice reads like a placeholder nobody finished.
  const title = basename(job.savedPath) || job.requestedBasename || job.name || 'Clip'
  const modeLabel = job.mode && MODES[job.mode] ? MODES[job.mode].label : ''
  const meta = [
    // Provider and target labels captured at submission; a changed catalog
    // cannot rewrite what the card says the job was sent to.
    // An old stored "This PC" reads as today's "Local" (owner decision); every other captured label stays as it was.
    [currentProviderLabel(job.providerLabel), job.targetLabel].filter(Boolean).join(' · ') || modeLabel,
    active ? elapsedClock(now - startedAt) : generationDurationLabel(job) || relativeTime(startedAt),
    formatBytes(job.bytes),
    stale ? 'auto-checks paused' : ''
  ].filter(Boolean)

  const playable = Boolean(job.savedPath) && failedSrc !== job.savedPath && Boolean(desktopShell())

  const reveal = () => {
    void revealPath(job.savedPath)
  }

  // The player's native fullscreen button works, but the card's height cap
  // would follow the element in and pin the clip to 14rem of a black screen.
  // Lift it only while this element IS the fullscreen one.
  const fitFullscreen = useCallback(node => {
    if (!node) return undefined
    const sync = () => {
      node.style.maxHeight = document.fullscreenElement === node ? '100vh' : ''
    }
    node.addEventListener('fullscreenchange', sync)
    return () => node.removeEventListener('fullscreenchange', sync)
  }, [])

  // The tile is the row's whole state indicator, which is why no status dot
  // sits in the title beside it: a still means finished, a spinner means
  // running, the mode's own glyph means there is nothing to show yet.
  const ModeIcon = (job.mode && MODES[job.mode] && MODES[job.mode].icon) || icons.MonitorPlay
  const frame = TILE_FRAME

  const tile = playable
    ? jsx(Tip, {
        label: open ? 'Hide' : 'Play',
        children: jsxs('button', {
          type: 'button',
          onClick: () => setOpen(!open),
          'aria-label': `${open ? 'Hide' : 'Play'} ${title}`,
          className: cn(
            frame,
            'group relative border border-(--fw-line) bg-black hover:border-(--fw-line-strong)'
          ),
          children: [
            // The `#t=` fragment asks the media pipeline for one frame at that
            // timestamp — metadata plus a single seek, not the whole file.
            jsx('video', {
              src: `${mediaStreamUrl(job.savedPath)}#t=0.1`,
              preload: 'metadata',
              muted: true,
              playsInline: true,
              tabIndex: -1,
              className: 'pointer-events-none size-full object-cover',
              onError: () => setFailedSrc(job.savedPath)
            }),
            jsx(open ? icons.XIcon : icons.Play, {
              className: 'absolute size-4 text-white opacity-80 group-hover:opacity-100'
            })
          ]
        })
      })
    : jsx('div', {
        className: cn(frame, 'border border-dashed border-(--fw-line)'),
        children:
          active && !stale
            ? jsx(GlyphSpinner, { ariaLabel: job.status, className: 'text-xs text-(--ui-accent)' })
            : jsx(ModeIcon, { className: cn('size-4', failed ? 'text-destructive opacity-60' : 'opacity-40') })
      })

  return jsxs('article', {
    className: 'flex flex-col gap-1.5 rounded-[4px] px-2 py-1.5 transition-colors hover:bg-(--chrome-action-hover)',
    children: [
      jsxs('div', {
        className: 'flex items-start gap-2.5',
        children: [
          tile,
          jsxs('div', {
            className: 'flex min-w-0 flex-1 flex-col gap-1',
            children: [
              jsxs('div', {
                className: 'flex items-center gap-2',
                children: [
                  jsx(Tip, {
                    label: job.savedPath || '',
                    children: jsx('span', {
                      className: 'min-w-0 flex-1 truncate text-xs font-medium',
                      children: title
                    })
                  }),
                  // A written filename beside a visible still already says
                  // "done" — the badge is only worth its width while the job
                  // is unresolved. On a failure it carries the most useful
                  // normalized reason when the service supplied one, without
                  // exposing the service's tool-facing prose.
                  job.savedPath && !failed
                    ? null
                    : jsx(Badge, {
                        size: 'xs',
                        variant: failed ? 'destructive' : active && !stale ? 'default' : 'muted',
                        children: failureLabel
                      })
                ]
              }),
              // Facts only. "Job ID" carried no value of its own here — it
              // read as a label someone forgot to fill in, sitting in the one
              // line the eye scans for what this clip actually is. It is a
              // thing you do, so it moved down to the things you do.
              jsx('div', {
                className: 'flex items-center gap-1 text-xs tabular-nums text-(--ui-text-quaternary)',
                children: jsx('span', { className: 'truncate', children: meta.join(' · ') })
              }),
              // The prompt is here on EVERY card, failures included — a refused
              // generation is exactly when the user wants their wording back.
              job.prompt
                ? jsx(CopyButton, {
                    appearance: 'inline',
                    text: job.prompt,
                    label: 'Copy prompt',
                    showLabel: true,
                    iconClassName: 'hidden',
                    className:
                      'block w-auto px-0 py-0 text-left text-xs leading-snug text-(--ui-text-tertiary)',
                    children: jsx('span', { className: 'line-clamp-2', children: job.prompt })
                  })
                : null,
              job.id
                ? jsxs('div', {
                    className: 'flex flex-wrap items-center gap-x-2 gap-y-0.5',
                    children: [
                      // Auto-polling runs itself, so there is no Refresh
                      // anywhere — except here, on the one card where it has
                      // given up and manual is the only way left.
                      stale
                        ? jsxs(Button, {
                            type: 'button',
                            variant: 'text',
                            size: 'micro',
                            disabled: busy,
                            onClick: () => onCheck(job),
                            children: [jsx(icons.RefreshCw, {}), busy ? 'Checking' : 'Check now']
                          })
                        : null,
                      job.savedPath
                        ? jsxs(Button, {
                            type: 'button',
                            variant: 'text',
                            size: 'micro',
                            onClick: reveal,
                            children: [jsx(icons.FolderOpen, {}), 'Show in folder']
                          })
                        : null,
                      canCancelJob(job)
                        ? jsxs(Button, {
                            type: 'button',
                            variant: 'text',
                            size: 'micro',
                            disabled: busy || cancelling,
                            onClick: () => onCancel(job),
                            children: [jsx(icons.XIcon, {}), cancelling ? 'Cancelling…' : 'Cancel']
                          })
                        : null,
                      // Not "run again": a generation costs money, so the
                      // recipe goes back to the form and the user decides what
                      // to change before spending another one.
                      job.entry
                        ? jsxs(Button, {
                            type: 'button',
                            variant: 'text',
                            size: 'micro',
                            onClick: () => onEdit(job),
                            children: [jsx(icons.Pencil, {}), 'Edit in Create']
                          })
                        : null,
                      // The id itself is far too long to print, so it lives in
                      // the tooltip and the click copies it. Last, because it
                      // is the one thing here you reach for only when something
                      // has gone wrong enough to quote a job to someone.
                      jsx(CopyButton, {
                        appearance: 'inline',
                        text: job.id,
                        label: 'Job ID',
                        title: job.id,
                        showLabel: true,
                        iconClassName: 'hidden',
                        className: 'shrink-0 px-0 py-0 text-xs text-(--ui-text-quaternary)'
                      }),
                      // Raw vendor/backend prose is never rendered below the
                      // prompt; it lives only behind this explicit diagnostic
                      // copy action, for quoting a failure to someone.
                      job.rawVendorDetail || job.rawMessage
                        ? jsx(CopyButton, {
                            appearance: 'inline',
                            text: String(job.rawVendorDetail || job.rawMessage || ''),
                            label: 'Diagnostic',
                            title: 'Copy the raw diagnostic text',
                            showLabel: true,
                            iconClassName: 'hidden',
                            className: 'shrink-0 px-0 py-0 text-xs text-(--ui-text-quaternary)'
                          })
                        : null
                    ]
                  })
                : null
            ]
          })
        ]
      }),
      // Full card width, below the row — the content column is too narrow to
      // watch anything in. The tile stays put and doubles as the collapse
      // control, so no Hide button is needed in the action row.
      open && playable
        ? jsx('video', {
            ref: fitFullscreen,
            src: mediaStreamUrl(job.savedPath),
            controls: true,
            autoPlay: true,
            preload: 'metadata',
            playsInline: true,
            'aria-label': title,
            className: 'max-h-56 w-full rounded-[4px] bg-black object-contain',
            onError: () => setFailedSrc(job.savedPath)
          })
        : null
    ]
  })
}

function MediaAssetCard({ asset, grid, onUseImage, onKeyframe, onContinuation, onReveal, onPreview }) {
  const [thumb, setThumb] = useState('')

  useEffect(() => {
    let live = true
    if (asset.kind !== 'image') return undefined
    void previewSrc(asset.path).then(url => {
      if (live) setThumb(url)
    })
    return () => {
      live = false
    }
  }, [asset.kind, asset.path])

  const tileClass = grid ? 'h-full w-full object-cover' : 'size-16 rounded-[3px] object-cover'
  const preview =
    asset.kind === 'video'
      ? jsx('video', {
          src: `${mediaStreamUrl(asset.path)}#t=0.1`,
          preload: 'metadata',
          muted: true,
          className: tileClass
        })
      : thumb
        ? jsx('img', {
            src: thumb,
            alt: asset.name,
            className: tileClass
          })
        : jsx('div', {
            className: cn(
              grid ? 'flex h-full w-full items-center justify-center' : 'size-16 flex items-center justify-center',
              'rounded-[3px] bg-(--fw-track)'
            ),
            children: jsx(Codicon, { name: 'file-media' })
          })

  if (grid) {
    const detail = `${asset.kind} · ${formatBytes(asset.bytes)}${asset.duration ? ` · ${asset.duration.toFixed(1)} s` : ''}`
    const typeLabel = asset.kind === 'video' ? 'VID' : 'IMG'
    return jsxs('article', {
      className: 'group relative w-1/3',
      children: [
        jsx('button', {
          type: 'button',
          className: 'relative block aspect-square w-full overflow-hidden rounded-[4px]',
          'aria-label': `Preview ${asset.name}`,
          onClick: () => onPreview(asset),
          children: preview
        }),
        jsx('span', {
          className: 'absolute top-1 right-1 flex items-center gap-1 rounded-full px-1 py-0.5 text-[10px]',
          style: { backgroundColor: 'rgba(0, 0, 0, 0.65)', pointerEvents: 'none' },
          title: asset.kind === 'video' ? 'Video' : 'Image',
          children: [jsx(Codicon, { name: 'file-media', size: '0.75rem' }), typeLabel]
        }),
        jsxs('div', {
          className:
            'absolute inset-x-0 bottom-0 flex flex-col gap-1 px-1 py-0.5 opacity-0 group-hover:opacity-100 transition-opacity duration-150',
          style: { backgroundColor: 'rgba(0, 0, 0, 0.70)', pointerEvents: 'none' },
          children: [
            jsx('p', {
              className: 'truncate text-[11px] leading-tight text-(--ui-text-primary)',
              title: asset.name,
              children: asset.name
            }),
            jsx('p', {
              className: 'truncate text-[10px] leading-tight text-(--ui-text-secondary)',
              title: detail,
              children: detail
            }),
            jsxs('div', {
              className: 'flex gap-1',
              style: { pointerEvents: 'auto' },
              children: [
                asset.kind === 'image'
                  ? jsx(Button, {
                      type: 'button',
                      variant: 'ghost',
                      size: 'icon-xs',
                      'aria-label': 'Use as opening image',
                      title: 'Use as opening image',
                      onClick: () => onUseImage(asset),
                      style: { pointerEvents: 'auto' },
                      children: jsx(icons.ImageIcon, {})
                    })
                  : null,
                asset.kind === 'image'
                  ? jsx(Button, {
                      type: 'button',
                      variant: 'ghost',
                      size: 'icon-xs',
                      'aria-label': 'Add as keyframe',
                      title: 'Add as keyframe',
                      onClick: () => onKeyframe(asset),
                      style: { pointerEvents: 'auto' },
                      children: jsx(icons.Layers3, {})
                    })
                  : null,
                asset.kind === 'video'
                  ? jsx(Button, {
                      type: 'button',
                      variant: 'ghost',
                      size: 'icon-xs',
                      'aria-label': 'Prepare continuation',
                      title: 'Prepare continuation',
                      onClick: () => onContinuation(asset),
                      style: { pointerEvents: 'auto' },
                      children: jsx(icons.MonitorPlay, {})
                    })
                  : null,
                jsx(Button, {
                  type: 'button',
                  variant: 'ghost',
                  size: 'icon-xs',
                  'aria-label': 'Show in folder',
                  title: 'Show in folder',
                  onClick: () => onReveal(asset),
                  style: { pointerEvents: 'auto' },
                  children: jsx(icons.FolderOpen, {})
                })
              ]
            })
          ]
        })
      ]
    })
  }

  const clickablePreview = jsx('button', {
    type: 'button',
    className: 'cursor-pointer',
    'aria-label': `Preview ${asset.name}`,
    onClick: () => onPreview(asset),
    children: preview
  })

  return jsxs('article', {
    className: 'flex gap-2 border-b border-(--fw-line) py-2 last:border-b-0',
    children: [
      clickablePreview,
      jsxs('div', {
        className: 'min-w-0 flex-1',
        children: [
          jsx('p', { className: 'truncate text-xs font-medium', children: asset.name }),
          jsx('p', {
            className: 'truncate text-xs text-(--ui-text-quaternary)',
            children: [
              asset.kind,
              ' · ',
              formatBytes(asset.bytes),
              asset.duration ? ` · ${asset.duration.toFixed(1)} s` : ''
            ]
          }),
          jsxs('div', {
            className: 'mt-1 flex flex-wrap gap-x-2 gap-y-0.5',
            children: [
              asset.kind === 'image'
                ? jsx(Button, {
                    type: 'button',
                    variant: 'text',
                    size: 'micro',
                    onClick: () => onUseImage(asset),
                    children: 'Opening image'
                  })
                : null,
              asset.kind === 'image'
                ? jsx(Button, {
                    type: 'button',
                    variant: 'text',
                    size: 'micro',
                    onClick: () => onKeyframe(asset),
                    children: 'Keyframe'
                  })
                : null,
              asset.kind === 'video'
                ? jsx(Button, {
                    type: 'button',
                    variant: 'text',
                    size: 'micro',
                    onClick: () => onContinuation(asset),
                    children: 'Prepare continuation'
                  })
                : null,
              jsx(Button, {
                type: 'button',
                variant: 'text',
                size: 'micro',
                onClick: () => onReveal(asset),
                children: [jsx(icons.FolderOpen, {}), 'Show in folder']
              })
            ]
          })
        ]
      })
    ]
  })
}

// -- the pane ----------------------------------------------------------------

function MediaPreview({ asset, onClose }) {
  const [image, setImage] = useState('')

  useEffect(() => {
    let live = true
    if (asset.kind === 'image') {
      void previewSrc(asset.path).then(url => {
        if (live) setImage(url)
      })
    }
    return () => {
      live = false
    }
  }, [asset.kind, asset.path])

  const media =
    asset.kind === 'video'
      ? jsx('video', {
          src: mediaStreamUrl(asset.path),
          controls: true,
          autoPlay: true,
          playsInline: true,
          preload: 'metadata',
          className: 'max-h-56 w-full rounded-[4px] bg-black object-contain'
        })
      : image
        ? jsx('img', {
            src: image,
            alt: asset.name,
            className: 'max-h-56 w-full rounded-[4px] bg-black object-contain'
          })
        : jsx('p', {
            className: 'text-xs text-(--ui-text-quaternary)',
            children: 'Loading preview…'
          })

  return jsx('div', {
    role: 'dialog',
    'aria-modal': true,
    'aria-label': `Preview ${asset.name}`,
    className: 'fixed inset-0 z-50 flex items-center justify-center p-4',
    onClick: onClose,
    children: jsxs('div', {
      className:
        'flex w-full flex-col gap-2 rounded-[4px] border border-(--fw-line) bg-(--ui-bg-elevated) p-4',
      onClick: event => event.stopPropagation(),
      children: [
        jsxs('div', {
          className: 'flex items-center gap-2',
          children: [
            jsx('p', { className: 'min-w-0 flex-1 truncate text-xs font-medium', children: asset.name }),
            jsx(Button, {
              type: 'button',
              variant: 'ghost',
              size: 'icon-xs',
              'aria-label': 'Close preview',
              onClick: onClose,
              children: jsx(icons.XIcon, {})
            })
          ]
        }),
        media,
        jsx('p', {
          className: 'truncate text-xs text-(--ui-text-quaternary)',
          children: `${asset.kind} · ${formatBytes(asset.bytes)}${asset.duration ? ` · ${asset.duration.toFixed(1)} s` : ''}`
        })
      ]
    })
  })
}

export { JobCard, MediaAssetCard, MediaPreview, PendingRow, QueuedCard };
