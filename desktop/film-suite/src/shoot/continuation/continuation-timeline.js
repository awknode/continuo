// Migrated declarations: original text and comments preserved.
import { tidyError } from "../../shared/api/receipts/poll-request-body.js";
import { rest } from "../../shared/api/runtime.js";
import { GroupLabel, Slider } from "../../shared/ui/primitives/slider.js";
import { CONTINUATION_MAX_SECONDS, MAX_CONTINUATION_BYTES } from "../../shared/util/constants.js";
import { approvedRootsForPath } from "../../shared/util/media/by-frame.js";
import { formatBytes, isUrl } from "../../shared/util/paths/is-url.js";
import { useCallback, useEffect, useRef, useState } from "../../shared/util/react.js";
import { ContinuationFramePreview, formatFrameTimecode } from "./format-frame-timecode.js";
import { Button, GlyphSpinner } from "@hermes/plugin-sdk";
import { INOUT_CSS, InoutRange } from "../../shared/inout/inout-range.js";
import { jsx, jsxs } from "react/jsx-runtime";
import { requestContext } from "../../project/context/request-context.js";


function ContinuationTimeline({ source, approvedRoots, preparing, playing, onPrepare, onPlay, onRangeChange }) {
  const cleanSource = String(source || '').trim()
  const trackRef = useRef(null)
  const overviewRef = useRef(null)
  const draggingOverview = useRef(null)
  const draggingOverviewEdge = useRef(null)
  const draggingHandle = useRef(null)
  const draggingSelection = useRef(null)
  const [meta, setMeta] = useState(null)
  const [viewStart, setViewStart] = useState(0)
  const [viewEnd, setViewEnd] = useState(1)
  const [inFrame, setInFrame] = useState(0)
  const [outFrame, setOutFrame] = useState(1)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let live = true
    setMeta(null)
    setViewStart(0)
    setViewEnd(1)
    setInFrame(0)
    setOutFrame(1)
    setError('')

    if (!cleanSource || isUrl(cleanSource)) return () => void (live = false)
    if (!rest) {
      setError('The media service is not ready.')
      return () => void (live = false)
    }

    setLoading(true)
    void rest('/media/probe', {
      method: 'POST',
      body: {
        path: cleanSource,
        ...requestContext(approvedRootsForPath(cleanSource, null, approvedRoots, []))
      },
      timeoutMs: 190_000
    })
      .then(payload => {
        if (!live) return
        if (payload.error) {
          setError(tidyError(payload.error))
          return
        }
        const fps = Number(payload.fps)
        const frameCount = Math.floor(Number(payload.frame_count))
        if (!Number.isFinite(fps) || fps <= 0 || !Number.isFinite(frameCount) || frameCount < 2) {
          setError('The source has no usable frame-rate and frame-count metadata.')
          return
        }
        setMeta({
          bytes: Number(payload.bytes) || 0,
          duration: Number(payload.duration) || 0,
          fps,
          frameCount
        })
        setViewStart(0)
        setViewEnd(frameCount - 1)
        const defaultOutFrame = frameCount - 1
        const defaultSelectionFrames = Math.min(
          frameCount,
          Math.max(2, Math.floor(Math.min(CONTINUATION_MAX_SECONDS, Number(payload.duration) || 0) * fps))
        )
        setInFrame(Math.max(0, defaultOutFrame - defaultSelectionFrames + 1))
        setOutFrame(defaultOutFrame)
      })
      .catch(error => {
        if (live) setError(error instanceof Error ? error.message : 'Could not inspect the continuation source.')
      })
      .finally(() => {
        if (live) setLoading(false)
      })

    return () => {
      live = false
    }
  }, [approvedRoots, cleanSource])

  const maxFrame = meta ? Math.max(1, meta.frameCount - 1) : 1
  const maxSelectionFrames = meta
    ? Math.min(meta.frameCount, Math.max(2, Math.floor(CONTINUATION_MAX_SECONDS * meta.fps)))
    : 2
  const selectionDuration = meta ? (outFrame - inFrame + 1) / meta.fps : 0
  const overDuration = selectionDuration > CONTINUATION_MAX_SECONDS
  const overBytes = Boolean(meta && meta.bytes > MAX_CONTINUATION_BYTES)
  const viewSpan = Math.max(1, viewEnd - viewStart)
  const viewDuration = meta ? (viewSpan + 1) / meta.fps : 0
  const minDetailSpan = meta ? Math.min(maxFrame, Math.max(1, Math.round(5 * meta.fps))) : 1

  const setViewWindow = useCallback(
    (start, end) => {
      const span = Math.max(minDetailSpan, Math.min(maxFrame, Math.round(Number(end) - Number(start))))
      const nextStart = Math.max(0, Math.min(maxFrame - span, Math.round(Number(start) || 0)))
      setViewStart(nextStart)
      setViewEnd(nextStart + span)
    },
    [maxFrame, minDetailSpan]
  )

  const zoomToSpan = useCallback(
    span => {
      const nextSpan = Math.max(minDetailSpan, Math.min(maxFrame, Math.round(Number(span) || minDetailSpan)))
      const center = (inFrame + outFrame) / 2
      const nextStart = Math.max(0, Math.min(maxFrame - nextSpan, Math.round(center - nextSpan / 2)))
      setViewStart(nextStart)
      setViewEnd(nextStart + nextSpan)
    },
    [inFrame, maxFrame, minDetailSpan, outFrame]
  )

  const zoomToSeconds = useCallback(
    seconds => {
      if (!meta) return
      zoomToSpan(seconds === null ? maxFrame : Number(seconds) * meta.fps)
    },
    [maxFrame, meta, zoomToSpan]
  )

  const zoomPresets = [60, 30].filter(seconds => seconds < (meta?.duration || 0))
  const isFit = viewStart === 0 && viewEnd === maxFrame
  const detailSelectionStart = Math.max(viewStart, Math.min(viewEnd, inFrame))
  const detailSelectionEnd = Math.max(viewStart, Math.min(viewEnd, outFrame))
  const detailSelectionWidth = Math.max(0, ((detailSelectionEnd - detailSelectionStart) / viewSpan) * 100)
  const detailSelectionLeft = `${((detailSelectionStart - viewStart) / viewSpan) * 100}%`
  const showFrameTicks = viewDuration <= 5.1
  const frameTickStep = showFrameTicks && meta ? Math.max(1, Math.round(meta.fps / 12)) : 1
  const frameTicks = showFrameTicks
    ? Array.from(
        { length: Math.floor(viewSpan / frameTickStep) + 1 },
        (_, index) => viewStart + index * frameTickStep
      ).filter(frame => frame <= viewEnd)
    : []

  useEffect(() => {
    if (!meta || !onRangeChange) return
    onRangeChange({
      start: inFrame / meta.fps,
      end: (outFrame + 1) / meta.fps,
      inFrame,
      outFrame,
      fps: meta.fps
    })
  }, [inFrame, meta, onRangeChange, outFrame])

  const setHandleFrame = useCallback(
    (handle, frame) => {
      if (!meta) return { inFrame, outFrame }
      const next = Math.max(0, Math.min(maxFrame, Math.round(Number(frame) || 0)))
      if (handle === 'in') {
        const minimumIn = Math.max(0, outFrame - maxSelectionFrames + 1)
        const actual = Math.max(minimumIn, Math.min(next, Math.max(0, outFrame - 1)))
        setInFrame(actual)
        return { inFrame: actual, outFrame }
      }
      const maximumOut = Math.min(maxFrame, inFrame + maxSelectionFrames - 1)
      const actual = Math.min(maximumOut, Math.max(next, inFrame + 1))
      setOutFrame(actual)
      return { inFrame, outFrame: actual }
    },
    [inFrame, maxFrame, maxSelectionFrames, meta, outFrame]
  )

  const moveSelectionTo = useCallback(
    startFrame => {
      if (!meta) return { inFrame, outFrame }
      const span = outFrame - inFrame
      const nextIn = Math.max(0, Math.min(maxFrame - span, Math.round(Number(startFrame) || 0)))
      const nextOut = nextIn + span
      setInFrame(nextIn)
      setOutFrame(nextOut)
      return { inFrame: nextIn, outFrame: nextOut }
    },
    [inFrame, maxFrame, meta, outFrame]
  )

  const frameFromPointer = useCallback(
    clientX => {
      const track = trackRef.current
      if (!track || !meta) return viewStart
      const bounds = track.getBoundingClientRect()
      const ratio = bounds.width ? (clientX - bounds.left) / bounds.width : 0
      return Math.round(viewStart + Math.max(0, Math.min(1, ratio)) * viewSpan)
    },
    [meta, viewSpan, viewStart]
  )

  const overviewFrameFromPointer = useCallback(
    clientX => {
      const track = overviewRef.current
      if (!track || !meta) return 0
      const bounds = track.getBoundingClientRect()
      const ratio = bounds.width ? (clientX - bounds.left) / bounds.width : 0
      return Math.round(Math.max(0, Math.min(1, ratio)) * maxFrame)
    },
    [maxFrame, meta]
  )

  const onOverviewPointerDown = event => {
    if (!meta) return
    event.preventDefault()
    const span = viewEnd - viewStart
    const center = overviewFrameFromPointer(event.clientX)
    const start = Math.max(0, Math.min(maxFrame - span, Math.round(center - span / 2)))
    setViewWindow(start, start + span)
  }

  const onOverviewWindowPointerDown = event => {
    if (!meta) return
    event.preventDefault()
    event.stopPropagation()
    draggingOverview.current = { startX: event.clientX, startStart: viewStart, startEnd: viewEnd }
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  const onOverviewEdgePointerDown = (edge, event) => {
    if (!meta) return
    event.preventDefault()
    event.stopPropagation()
    draggingOverviewEdge.current = {
      edge,
      startX: event.clientX,
      startStart: viewStart,
      startEnd: viewEnd
    }
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  const onOverviewPointerMove = event => {
    const edgeDrag = draggingOverviewEdge.current
    const track = overviewRef.current
    const bounds = track?.getBoundingClientRect()
    if (edgeDrag && bounds?.width) {
      const delta = Math.round(((event.clientX - edgeDrag.startX) / bounds.width) * maxFrame)
      if (edgeDrag.edge === 'start') {
        const nextStart = Math.max(0, Math.min(edgeDrag.startEnd - minDetailSpan, edgeDrag.startStart + delta))
        setViewStart(nextStart)
        setViewEnd(edgeDrag.startEnd)
      } else {
        const nextEnd = Math.min(maxFrame, Math.max(edgeDrag.startStart + minDetailSpan, edgeDrag.startEnd + delta))
        setViewStart(edgeDrag.startStart)
        setViewEnd(nextEnd)
      }
      return
    }
    const drag = draggingOverview.current
    if (!drag || !bounds?.width) return
    const delta = Math.round(((event.clientX - drag.startX) / bounds.width) * maxFrame)
    setViewWindow(drag.startStart + delta, drag.startEnd + delta)
  }

  const onOverviewPointerUp = () => {
    draggingOverview.current = null
    draggingOverviewEdge.current = null
  }

  const onPointerDown = (handle, event) => {
    event.preventDefault()
    draggingHandle.current = handle
    event.currentTarget.setPointerCapture?.(event.pointerId)
    setHandleFrame(handle, frameFromPointer(event.clientX))
  }

  const onPointerDownSelection = event => {
    if (!meta) return
    event.currentTarget.focus?.()
    event.preventDefault()
    draggingSelection.current = {
      startX: event.clientX,
      startIn: inFrame,
      startOut: outFrame
    }
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  const onPointerMove = event => {
    const selection = draggingSelection.current
    if (selection) {
      const track = trackRef.current
      const bounds = track?.getBoundingClientRect()
      const delta = bounds?.width ? Math.round(((event.clientX - selection.startX) / bounds.width) * viewSpan) : 0
      moveSelectionTo(selection.startIn + delta)
      return
    }
    const handle = draggingHandle.current
    if (!handle) return
    setHandleFrame(handle, frameFromPointer(event.clientX))
  }

  const onPointerUp = () => {
    draggingHandle.current = null
    draggingSelection.current = null
  }

  const onHandleKeyDown = (handle, event) => {
    if (!meta || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return
    event.preventDefault()
    const delta = event.shiftKey ? Math.max(1, Math.round(meta.fps)) : 1
    const direction = event.key === 'ArrowRight' ? 1 : -1
    const current = handle === 'in' ? inFrame : outFrame
    setHandleFrame(handle, current + direction * delta)
  }

  const onSelectionKeyDown = event => {
    if (!meta || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return
    event.preventDefault()
    const delta = event.shiftKey ? Math.max(1, Math.round(meta.fps)) : 1
    const direction = event.key === 'ArrowRight' ? 1 : -1
    moveSelectionTo(inFrame + direction * delta)
  }

  if (isUrl(cleanSource)) {
    return jsx('p', {
      className: 'text-xs text-(--ui-text-quaternary)',
      children: 'Frame-accurate trimming needs a local MP4 source.'
    })
  }

  if (loading) {
    return jsxs('div', {
      className: 'flex flex-col gap-2 border-t border-(--fw-line) pt-2',
      children: [
        jsx(GroupLabel, { label: 'Frame-accurate trim' }),
        jsx(GlyphSpinner, { ariaLabel: 'Reading source frames' })
      ]
    })
  }

  if (error || !meta) {
    return jsxs('div', {
      className: 'flex flex-col gap-2 border-t border-(--fw-line) pt-2',
      children: [
        jsx(GroupLabel, { label: 'Frame-accurate trim' }),
        jsx('p', {
          className: 'text-xs text-destructive',
          children: error || 'No frame metadata is available.'
        })
      ]
    })
  }

  const overviewInPosition = `${(inFrame / maxFrame) * 100}%`
  const overviewOutPosition = `${(outFrame / maxFrame) * 100}%`
  const overviewViewStart = `${(viewStart / maxFrame) * 100}%`
  const overviewViewWidth = `${(viewSpan / maxFrame) * 100}%`
  const warning = overDuration
    ? `Selection is ${selectionDuration.toFixed(3)} s; continuation caps at ${CONTINUATION_MAX_SECONDS} s.`
    : overBytes
      ? `Source is ${formatBytes(meta.bytes)}; the re-encoded result must still be at most 50 MB.`
      : ''

  return jsxs('div', {
    className: 'flex flex-col gap-2 border-t border-(--fw-line) pt-2',
    children: [
      // fs-inout: the trim track is a 24 px row (the shared sign needs room for its 12 px grab areas; was an 8 px bar).
      jsx('style', { children: INOUT_CSS.replace(/\.io/g, '.fsh-trim-track .io') + '.fsh-trim-track{block-size:24px!important}' }, 'io-css'),
      jsx(GroupLabel, { label: 'Frame-accurate trim' }),
      jsxs('div', {
        className: 'flex gap-2',
        children: [
          jsx(ContinuationFramePreview, {
            source: cleanSource,
            label: 'IN',
            requestedFrame: inFrame,
            fps: meta.fps,
            maxFrame
          }),
          jsx(ContinuationFramePreview, {
            source: cleanSource,
            label: 'OUT',
            requestedFrame: outFrame,
            fps: meta.fps,
            maxFrame
          })
        ]
      }),
      jsxs('div', {
        className: 'flex items-center justify-between gap-2',
        children: [
          jsx('p', {
            className: 'font-mono tabular-nums text-xs text-(--ui-text-tertiary)',
            children: `Selection ${selectionDuration.toFixed(3)} s · ${formatFrameTimecode(inFrame, meta.fps)} → ${formatFrameTimecode(outFrame, meta.fps)}`
          }),
          jsx('p', {
            className: 'shrink-0 font-mono tabular-nums text-xs text-(--ui-text-secondary)',
            children: `${meta.fps.toFixed(3)} fps`
          })
        ]
      }),
      jsxs('div', {
        className: 'flex flex-col gap-1',
        children: [
          jsxs('div', {
            className: 'flex items-center justify-between gap-2',
            children: [
              jsx('p', { className: 'text-xs text-(--ui-text-quaternary)', children: 'Overview' }),
              jsx('p', {
                className: 'font-mono tabular-nums text-xs text-(--ui-text-secondary)',
                children: `View ${formatFrameTimecode(viewStart, meta.fps)} → ${formatFrameTimecode(viewEnd, meta.fps)}`
              })
            ]
          }),
          jsxs('div', {
            ref: overviewRef,
            className:
              'relative h-2 touch-none select-none rounded-[3px] border border-(--fw-line) bg-(--fw-track)',
            onPointerDown: onOverviewPointerDown,
            onPointerMove: onOverviewPointerMove,
            onPointerUp: onOverviewPointerUp,
            onPointerCancel: onOverviewPointerUp,
            children: [
              jsx('div', {
                className: 'absolute left-0 h-2 bg-(--ui-accent)',
                style: { left: overviewInPosition, width: `${((outFrame - inFrame) / maxFrame) * 100}%`, opacity: 0.55 }
              }),
              jsx('button', {
                type: 'button',
                className:
                  'absolute z-10 cursor-grab select-none touch-none border border-(--ui-accent) outline-none focus-visible:ring-2',
                style: {
                  left: overviewViewStart,
                  top: 0,
                  height: '100%',
                  width: overviewViewWidth,
                  background: 'transparent',
                  padding: 0
                },
                'aria-label': 'Move detail view window',
                onPointerDown: onOverviewWindowPointerDown,
                children: jsx('span', {
                  className: 'absolute left-0 h-2 w-px bg-(--ui-accent)',
                  style: { left: '50%', top: '50%', transform: 'translate(-50%, -50%)' }
                })
              }),
              jsx('button', {
                type: 'button',
                className: 'absolute z-20 outline-none focus-visible:ring-2',
                style: {
                  left: overviewViewStart,
                  top: '50%',
                  height: '100%',
                  width: '1rem',
                  transform: 'translate(-50%, -50%)',
                  cursor: 'ew' + '-resize',
                  background: 'transparent',
                  border: 0,
                  padding: 0
                },
                'aria-label': 'Resize detail view start',
                onPointerDown: event => onOverviewEdgePointerDown('start', event),
                children: jsx('span', {
                  className: 'absolute left-0 h-8 w-px rounded-[3px] border border-(--ui-accent) bg-(--ui-accent)',
                  style: { left: '50%', top: '50%', transform: 'translate(-50%, -50%)' }
                })
              }),
              jsx('button', {
                type: 'button',
                className: 'absolute z-20 outline-none focus-visible:ring-2',
                style: {
                  left: overviewOutPosition,
                  top: '50%',
                  height: '100%',
                  width: '1rem',
                  transform: 'translate(-50%, -50%)',
                  cursor: 'ew' + '-resize',
                  background: 'transparent',
                  border: 0,
                  padding: 0
                },
                'aria-label': 'Resize detail view end',
                onPointerDown: event => onOverviewEdgePointerDown('end', event),
                children: jsx('span', {
                  className: 'absolute left-0 h-8 w-px rounded-[3px] border border-(--ui-accent) bg-(--ui-accent)',
                  style: { left: '50%', top: '50%', transform: 'translate(-50%, -50%)' }
                })
              })
            ]
          })
        ]
      }),
      jsxs('div', {
        className: 'flex flex-col gap-1',
        children: [
          jsxs('div', {
            className: 'flex items-center justify-between gap-2',
            children: [
              jsx('p', { className: 'text-xs text-(--ui-text-quaternary)', children: 'Detail' }),
              jsx('p', {
                className: 'font-mono tabular-nums text-xs text-(--ui-text-secondary)',
                children: `${viewDuration.toFixed(3)} s visible`
              })
            ]
          }),
          jsxs('div', {
            className: 'flex items-center gap-1',
            children: [
              jsx(Button, {
                type: 'button',
                variant: 'ghost',
                size: 'micro',
                'aria-pressed': isFit,
                onClick: () => zoomToSeconds(null),
                children: 'Fit'
              }),
              ...zoomPresets.map(seconds =>
                jsx(
                  Button,
                  {
                    type: 'button',
                    variant: 'ghost',
                    size: 'micro',
                    'aria-pressed': Math.abs(viewDuration - seconds) < 0.1,
                    onClick: () => zoomToSeconds(seconds),
                    children: `${seconds} s`
                  },
                  seconds
                )
              ),
              jsx(Slider, {
                id: 'film-suite-detail-zoom',
                value: viewSpan,
                min: minDetailSpan,
                max: maxFrame,
                onChange: zoomToSpan,
                ariaLabel: 'Detail window zoom'
              })
            ]
          }),
          jsxs('div', {
            ref: trackRef,
            className:
              'fsh-trim-track relative h-2 touch-none select-none rounded-[3px] border border-(--fw-line) bg-(--fw-track)',
            onPointerMove,
            onPointerUp,
            onPointerCancel: onPointerUp,
            children: [
              ...frameTicks.map((frame, index) =>
                jsx(
                  'span',
                  {
                    className: 'absolute bottom-0 h-2 w-px bg-(--ui-text-quaternary)',
                    style: {
                      left: `${((frame - viewStart) / viewSpan) * 100}%`,
                      opacity: frame === viewStart ? 0.9 : 0.5
                    }
                  },
                  `tick-${index}`
                )
              ),
              jsx(
                'button',
                {
                  type: 'button',
                  className: 'absolute z-10 cursor-grab select-none touch-none outline-none focus-visible:ring-2',
                  style: {
                    left: detailSelectionLeft,
                    top: 0,
                    height: '100%',
                    width: `${detailSelectionWidth}%`,
                    background: 'transparent',
                    border: 0,
                    padding: 0
                  },
                  'aria-label': 'Move selected range',
                  onKeyDown: onSelectionKeyDown,
                  onPointerDown: onPointerDownSelection
                },
                'selection'
              ),
              // fs-inout: the shared IN/OUT sign (E17) replaces the accent bar and the two IN / OUT pins: tint inside, dim outside,
              // thin accent edges with the |◀ / ▶| cursors and the drag tooltip; seconds = frames / fps, OUT inclusive.
              jsx(InoutRange, {
                start: inFrame / meta.fps, end: (outFrame + 1) / meta.fps, duration: (maxFrame + 1) / meta.fps,
                viewStart: viewStart / meta.fps, viewEnd: (viewStart + viewSpan + 1) / meta.fps, z: 20, testid: 'fsh-trim-io', persistent: true,
                labels: { in: 'In frame', out: 'Out frame' }, shortcuts: {},
                aria: { max: maxFrame, now: handle => (handle === 'in' ? inFrame : outFrame), text: handle => { const f = handle === 'in' ? inFrame : outFrame; return `Frame ${f}, ${formatFrameTimecode(f, meta.fps)}` } },
                onEdge: (handle, t) => {
                  const next = setHandleFrame(handle, handle === 'in' ? Math.round(t * meta.fps) : Math.round(t * meta.fps) - 1)
                  return { start: next.inFrame / meta.fps, end: (next.outFrame + 1) / meta.fps }
                },
                nudge: (handle, event) => onHandleKeyDown(handle, event)
              }, 'io')
            ]
          })
        ]
      }),
      warning ? jsx('p', { className: 'text-xs text-destructive', children: warning }) : null,
      jsxs('div', {
        className: 'flex flex-wrap gap-1',
        children: [
          jsx(Button, {
            type: 'button',
            variant: 'ghost',
            size: 'sm',
            disabled: preparing || overDuration || outFrame <= inFrame,
            onClick: () =>
              onPrepare({
                start: inFrame / meta.fps,
                end: (outFrame + 1) / meta.fps,
                inFrame,
                outFrame,
                fps: meta.fps
              }),
            children: preparing ? 'Preparing selected range…' : 'Prepare selected range'
          }),
          jsx(Button, {
            type: 'button',
            variant: 'ghost',
            size: 'sm',
            disabled: preparing || playing || overDuration || outFrame <= inFrame,
            onClick: () =>
              onPlay({
                start: inFrame / meta.fps,
                end: (outFrame + 1) / meta.fps,
                inFrame,
                outFrame,
                fps: meta.fps
              }),
            children: playing ? 'Preparing selection…' : 'Play selected range'
          })
        ]
      })
    ]
  })
}

export { ContinuationTimeline };
