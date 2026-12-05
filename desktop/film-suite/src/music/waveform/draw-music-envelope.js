// Migrated declarations: original text and comments preserved.
import { DURATION_MAX, MUSIC_HANDLE_GRAB_PX, MUSIC_SNAP_PX } from "../../shared/util/constants.js";
import { useEffect, useMemo, useRef, useState } from "../../shared/util/react.js";
import { formatMusicTime, musicEventTime, musicSnapEvents, musicTimeRulerTicks, musicTransportOverviewStep, nearestMusicSnap } from "../transport/format-music-time.js";
import { musicNormalizeSelection, musicSelectionMutation } from "../transport/music-transport-transition.js";
import { jsx, jsxs } from "react/jsx-runtime";


function drawMusicEnvelope(context, { peaks, bucketsPerSecond, viewStart, viewEnd, width, height, color }) {
  const rate = Math.max(0, Number(bucketsPerSecond) || 0)
  const samples = Array.isArray(peaks) ? peaks : []
  if (!rate || !samples.length || !width || !height || viewEnd <= viewStart) return
  const first = Math.max(0, Math.floor(viewStart * rate))
  const last = Math.min(samples.length - 1, Math.ceil(viewEnd * rate) - 1)
  if (last < first) return
  const span = viewEnd - viewStart
  const mid = height / 2
  const halfHeight = height * 0.44
  const columns = Math.max(1, Math.floor(width))
  context.strokeStyle = color
  context.globalAlpha = 0.72
  context.lineWidth = 1
  context.beginPath()
  for (let column = 0; column < columns; column += 1) {
    const leftTime = viewStart + (column / columns) * span
    const rightTime = viewStart + ((column + 1) / columns) * span
    const start = Math.max(first, Math.floor(leftTime * rate))
    const end = Math.min(last, Math.max(start, Math.ceil(rightTime * rate) - 1))
    if (end < start) continue
    let minimum = 1
    let maximum = -1
    for (let index = start; index <= end; index += 1) {
      const point = samples[index]
      if (!Array.isArray(point) || point.length < 2) continue
      const low = Number(point[0])
      const high = Number(point[1])
      if (!Number.isFinite(low) || !Number.isFinite(high)) continue
      minimum = Math.min(minimum, low)
      maximum = Math.max(maximum, high)
    }
    if (maximum < minimum) continue
    const x = column + 0.5
    context.moveTo(x, mid + Math.max(-1, Math.min(1, minimum)) * halfHeight)
    context.lineTo(x, mid + Math.max(-1, Math.min(1, maximum)) * halfHeight)
  }
  context.stroke()
  context.globalAlpha = 1
}

function MusicOverview({ duration, peaks, bucketsPerSecond, viewStart, viewEnd, playhead, onViewCenter }) {
  const drag = useRef(false)
  const canvasRef = useRef(null)
  const [size, setSize] = useState({ width: 0, height: 56 })
  const move = event => {
    if (!drag.current) return
    const box = event.currentTarget.getBoundingClientRect()
    if (!box.width) return
    const time = ((event.clientX - box.left) / box.width) * duration
    onViewCenter(Math.min(duration, Math.max(0, time)))
  }
  const keyboardMove = event => {
    const next = musicTransportOverviewStep(
      (viewStart + viewEnd) / 2,
      event.key,
      event.shiftKey,
      viewEnd - viewStart,
      duration
    )
    if (next === null) return
    event.preventDefault()
    onViewCenter(next)
  }
  useEffect(() => {
    const canvas = canvasRef.current
    const host = canvas?.parentElement
    if (!host) return undefined
    const resize = () => {
      const box = host.getBoundingClientRect()
      setSize({ width: Math.max(1, Math.round(box.width)), height: 56 })
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(host)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !size.width || !duration) return
    const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1))
    canvas.width = Math.round(size.width * dpr)
    canvas.height = Math.round(size.height * dpr)
    canvas.style.width = `${size.width}px`
    canvas.style.height = `${size.height}px`
    const context = canvas.getContext('2d')
    if (!context) return
    context.setTransform(dpr, 0, 0, dpr, 0, 0)
    context.clearRect(0, 0, size.width, size.height)
    const styles = getComputedStyle(canvas)
    const envelope = styles.getPropertyValue('--ui-text-quaternary').trim() || styles.color
    const accent = styles.getPropertyValue('--ui-accent').trim() || styles.color
    drawMusicEnvelope(context, {
      peaks,
      bucketsPerSecond,
      viewStart: 0,
      viewEnd: duration,
      width: size.width,
      height: size.height,
      color: envelope
    })
    context.globalAlpha = 0.8
    context.lineWidth = 2
    context.beginPath()
    context.rect(
      (viewStart / duration) * size.width,
      1,
      ((viewEnd - viewStart) / duration) * size.width,
      size.height - 2
    )
    context.stroke()
    if (Number.isFinite(playhead) && playhead >= 0 && playhead <= duration) {
      context.globalAlpha = 0.65
      context.strokeStyle = accent
      context.lineWidth = 1
      context.beginPath()
      const x = (playhead / duration) * size.width
      context.moveTo(x, 0)
      context.lineTo(x, size.height)
      context.stroke()
    }
    context.globalAlpha = 1
  }, [bucketsPerSecond, duration, peaks, playhead, size, viewEnd, viewStart])
  return jsx('div', {
    className: 'relative w-full touch-none select-none rounded border border-(--fw-line)',
    style: { height: '4rem' },
    role: 'slider',
    tabIndex: 0,
    'aria-label': 'Visible range',
    'aria-valuemin': 0,
    'aria-valuemax': duration,
    'aria-valuenow': (viewStart + viewEnd) / 2,
    'aria-valuetext': `${formatMusicTime(viewStart, true)} to ${formatMusicTime(viewEnd, true)}`,
    onKeyDown: keyboardMove,
    onPointerDown: event => {
      drag.current = true
      event.currentTarget.setPointerCapture?.(event.pointerId)
      move(event)
    },
    onPointerMove: move,
    onPointerUp: event => {
      drag.current = false
      event.currentTarget.releasePointerCapture?.(event.pointerId)
    },
    onPointerCancel: () => {
      drag.current = false
    },
    children: jsx('canvas', {
      ref: canvasRef,
      className: 'absolute inset-0 h-full w-full',
      'aria-hidden': 'true'
    })
  })
}

function MusicWaveform({
  duration,
  peaks,
  bucketsPerSecond,
  analysis,
  selection,
  viewStart,
  viewEnd,
  playhead,
  onSelectionChange,
  onScrubStart,
  onScrubMove,
  onScrubEnd,
  maxGenerationSeconds = DURATION_MAX,
  disabled = false
}) {
  const canvasRef = useRef(null)
  const drag = useRef(null)
  const snapTimer = useRef(null)
  const [size, setSize] = useState({ width: 0, height: 128 })
  const [snapNotice, setSnapNotice] = useState('')
  const span = Math.max(0.001, viewEnd - viewStart)
  const snapEvents = useMemo(() => musicSnapEvents(analysis, duration), [analysis, duration])
  const selectionWidth = Math.max(0, selection.end - selection.start)

  useEffect(() => () => clearTimeout(snapTimer.current), [])

  useEffect(() => {
    const canvas = canvasRef.current
    const hostElement = canvas?.parentElement
    if (!hostElement) return undefined
    const resize = () => {
      const box = hostElement.getBoundingClientRect()
      setSize({ width: Math.max(1, Math.round(box.width)), height: 128 })
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(hostElement)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !size.width || !duration) return
    const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1))
    canvas.width = Math.round(size.width * dpr)
    canvas.height = Math.round(size.height * dpr)
    canvas.style.width = `${size.width}px`
    canvas.style.height = `${size.height}px`
    const context = canvas.getContext('2d')
    if (!context) return
    context.setTransform(dpr, 0, 0, dpr, 0, 0)
    context.clearRect(0, 0, size.width, size.height)
    const styles = getComputedStyle(canvas)
    const accent = styles.getPropertyValue('--ui-accent').trim() || styles.color
    const secondary = styles.getPropertyValue('--ui-text-quaternary').trim() || styles.color
    const tertiary = styles.getPropertyValue('--ui-text-tertiary').trim() || styles.color
    const span = Math.max(0.001, viewEnd - viewStart)
    const xAt = time => ((time - viewStart) / span) * size.width
    const rulerTicks = musicTimeRulerTicks(viewStart, viewEnd, size.width, {
      formatTime: time => formatMusicTime(time, true)
    })
    context.strokeStyle = tertiary
    context.lineWidth = 1
    context.beginPath()
    rulerTicks.forEach(tick => {
      const x = xAt(tick.time)
      context.moveTo(x, 0)
      context.lineTo(x, 6)
    })
    context.stroke()
    context.fillStyle = tertiary
    context.font = '10px Arial'
    rulerTicks.forEach(tick => {
      const x = xAt(tick.time)
      context.fillText(tick.label, Math.min(size.width - 42, Math.max(0, x + 3)), 12)
    })
    drawMusicEnvelope(context, {
      peaks,
      bucketsPerSecond,
      viewStart,
      viewEnd,
      width: size.width,
      height: size.height,
      color: secondary
    })
    const markerTimes = values =>
      (values || []).map(musicEventTime).filter(time => time !== null && time >= viewStart && time <= viewEnd)
    const minimumSpacing = times => {
      if (times.length < 2) return Infinity
      let minimum = Infinity
      for (let index = 1; index < times.length; index += 1) {
        minimum = Math.min(minimum, (times[index] - times[index - 1]) * (size.width / span))
      }
      return minimum
    }
    const beats = markerTimes(analysis?.beats)
    const downbeats = markerTimes(analysis?.downbeats)
    if (minimumSpacing(beats) >= 8) {
      context.globalAlpha = 0.45
      context.strokeStyle = secondary
      context.lineWidth = 1
      context.beginPath()
      beats.forEach(time => {
        const x = xAt(time)
        context.moveTo(x, 0)
        context.lineTo(x, 6)
        context.moveTo(x, size.height - 6)
        context.lineTo(x, size.height)
      })
      context.stroke()
    }
    if (minimumSpacing(downbeats) >= 4) {
      context.globalAlpha = 0.8
      context.strokeStyle = accent
      context.beginPath()
      downbeats.forEach(time => {
        const x = xAt(time)
        context.moveTo(x, 0)
        context.lineTo(x, size.height)
      })
      context.stroke()
    }
    ;(analysis?.sections || []).forEach((section, index) => {
      const time = musicEventTime(section)
      if (time === null || time < viewStart || time > viewEnd) return
      const x = xAt(time)
      context.strokeStyle = tertiary
      context.setLineDash([3, 3])
      context.beginPath()
      context.moveTo(x, 0)
      context.lineTo(x, size.height)
      context.stroke()
      context.setLineDash([])
      context.fillStyle = tertiary
      context.font = '10px Arial'
      context.fillText(section?.label || `S${index + 1}`, Math.min(size.width - 42, x + 3), 12)
    })
    const selectedInteger = Math.round(
      selection.start + Math.max(5, Math.min(20, Math.round(selection.end - selection.start)))
    )
    if (selectedInteger > viewStart && selectedInteger < viewEnd && selectedInteger <= duration) {
      const x = xAt(selectedInteger)
      context.strokeStyle = accent
      context.setLineDash([2, 2])
      context.beginPath()
      context.moveTo(x, 0)
      context.lineTo(x, size.height)
      context.stroke()
      context.setLineDash([])
    }
    context.globalAlpha = 1
    if (playhead !== null && playhead >= viewStart && playhead <= viewEnd) {
      const x = xAt(playhead)
      context.strokeStyle = accent
      context.lineWidth = 2
      context.beginPath()
      context.moveTo(x, 0)
      context.lineTo(x, size.height)
      context.stroke()
    }
  }, [analysis, bucketsPerSecond, duration, peaks, playhead, selection, size, viewEnd, viewStart])

  const timeAt = clientX => {
    const box = canvasRef.current?.parentElement?.getBoundingClientRect()
    const ratio = box?.width ? (clientX - box.left) / box.width : 0
    return Math.min(viewEnd, Math.max(viewStart, viewStart + ratio * span))
  }
  const announceSnap = snapped => {
    if (!snapped) return
    const { event } = snapped
    setSnapNotice(`Snapped to ${event.label} · ${formatMusicTime(event.time, true)}`)
    clearTimeout(snapTimer.current)
    snapTimer.current = setTimeout(() => setSnapNotice(''), 1800)
  }
  const snapTime = (time, disabled) => {
    if (disabled || !size.width) return time
    const threshold = Math.min((MUSIC_SNAP_PX / size.width) * span, Math.max(0.001, selectionWidth / 2 - 0.001))
    const snapped = nearestMusicSnap(time, snapEvents, threshold)
    announceSnap(snapped)
    return snapped ? snapped.event.time : time
  }
  const updateDrag = event => {
    if (disabled || !drag.current) return
    const time = timeAt(event.clientX)
    if (drag.current.mode === 'scrub') {
      onScrubMove(time)
      return
    }
    if (drag.current.mode === 'start') {
      const nextTime = snapTime(time, drag.current.snapDisabled)
      onSelectionChange(
        musicSelectionMutation(selection, "snap-in", nextTime, duration, maxGenerationSeconds, {
          normalizeSelection: musicNormalizeSelection
        })
      )
      return
    }
    if (drag.current.mode === 'end') {
      const nextTime = snapTime(time, drag.current.snapDisabled)
      onSelectionChange(
        musicSelectionMutation(selection, "snap-out", nextTime, duration, maxGenerationSeconds, {
          normalizeSelection: musicNormalizeSelection
        })
      )
      return
    }
    const width = drag.current.width
    const nextStart = Math.min(duration - width, Math.max(0, time - drag.current.offset))
    onSelectionChange(
      musicSelectionMutation(selection, "range-pointer", { start: nextStart, end: nextStart + width }, duration, maxGenerationSeconds, {
        normalizeSelection: musicNormalizeSelection
      })
    )
  }
  const finishDrag = event => {
    const mode = drag.current?.mode
    if (mode === 'scrub') onScrubEnd(timeAt(event.clientX))
    else updateDrag(event)
    const target = drag.current?.target
    drag.current = null
    target?.releasePointerCapture?.(event.pointerId)
  }
  const beginDrag = (mode, event, values = {}) => {
    if (disabled) return
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.focus?.()
    const time = timeAt(event.clientX)
    drag.current = {
      mode,
      target: event.currentTarget,
      snapDisabled: Boolean(event.altKey),
      ...values,
      offset: values.offset ?? time - selection.start,
      width: values.width ?? selectionWidth,
      fixedStart: values.fixedStart ?? selection.start,
      fixedEnd: values.fixedEnd ?? selection.end
    }
    event.currentTarget.setPointerCapture?.(event.pointerId)
    if (mode === 'scrub') onScrubStart(time)
    updateDrag(event)
  }
  const startCanvasDrag = event => {
    if (disabled) return
    const time = timeAt(event.clientX)
    const threshold = Math.min(
      (MUSIC_HANDLE_GRAB_PX / Math.max(1, size.width)) * span,
      Math.max(0.001, selectionWidth / 2 - 0.001)
    )
    const startDistance = Math.abs(time - selection.start)
    const endDistance = Math.abs(time - selection.end)
    const nearStart = startDistance <= threshold
    const nearEnd = endDistance <= threshold
    if (nearStart || nearEnd) {
      beginDrag(startDistance <= endDistance ? 'start' : 'end', event, {
        fixedStart: selection.start,
        fixedEnd: selection.end
      })
      return
    }
    beginDrag('scrub', event, { offset: time - selection.start, width: selectionWidth })
  }
  const startHandleDrag = (handle, event) =>
    beginDrag(handle === 'in' ? 'start' : 'end', event, {
      fixedStart: selection.start,
      fixedEnd: selection.end
    })
  const startRangeDrag = event => {
    beginDrag('range', event, { offset: timeAt(event.clientX) - selection.start, width: selectionWidth })
  }
  const handlePosition = time => `${Math.max(-100, Math.min(200, ((time - viewStart) / span) * 100))}%`
  const selectionLeft = handlePosition(selection.start)
  const selectionWidthPercent = `${Math.max(0, (selectionWidth / span) * 100)}%`

  return jsxs('div', {
    className: 'flex flex-col gap-1',
    children: [
      jsxs('div', {
        className: 'relative h-32 w-full touch-none select-none rounded border border-(--fw-line)',
        onPointerMove: updateDrag,
        onPointerUp: finishDrag,
        onPointerCancel: finishDrag,
        children: [
          jsx('canvas', {
            ref: canvasRef,
            tabIndex: -1,
            'aria-hidden': 'true',
            className: 'absolute inset-0 block h-full w-full cursor-crosshair text-(--ui-accent)',
            onPointerDown: startCanvasDrag
          }),
          jsx('button', {
            type: 'button',
            className: 'absolute z-10 cursor-grab select-none touch-none border border-(--ui-accent) outline-none focus-visible:ring-2',
            style: {
              left: selectionLeft,
              top: 0,
              height: '100%',
              width: selectionWidthPercent,
              background: 'transparent',
              border: 0,
              padding: 0
            },
            'aria-label': 'Move selected range',
            'aria-disabled': disabled,
            title: 'Selection',
            'aria-valuetext': `${formatMusicTime(selection.start, true)} to ${formatMusicTime(selection.end, true)}`,
            onPointerDown: startRangeDrag,
            onKeyDown: event => {
              if (disabled) return
              if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return
              event.preventDefault()
              const delta = event.shiftKey ? 1 : 0.01
              onSelectionChange(
                musicSelectionMutation(selection, "range-nudge", delta * (event.key === 'ArrowRight' ? 1 : -1), duration, maxGenerationSeconds, {
                  normalizeSelection: musicNormalizeSelection
                })
              )
            },
            children: jsx('span', { className: 'absolute inset-0 bg-(--ui-accent) opacity-20', 'aria-hidden': 'true' })
          }),
          ['in', 'out'].map(handle => {
            const time = handle === 'in' ? selection.start : selection.end
            return jsx(
              'button',
              {
                type: 'button',
                className: 'absolute z-20 cursor-grab outline-none focus-visible:ring-2',
                style: {
                  left: handlePosition(time),
                  top: '50%',
                  transform: 'translate(-50%, -50%)',
                  width: '1.5rem',
                  height: '100%',
                  background: 'transparent',
                  border: 0,
                  padding: 0
                },
                role: 'slider',
                tabIndex: 0,
                'aria-label': `${handle === 'in' ? 'In' : 'Out'} point`,
                'aria-disabled': disabled,
                title: `${handle === 'in' ? 'IN' : 'OUT'} point (arrow keys)`,
                'aria-valuemax': duration,
                'aria-valuenow': time,
                'aria-valuetext': formatMusicTime(time, true),
                onPointerDown: event => startHandleDrag(handle, event),
                onKeyDown: event => {
                  if (disabled) return
                  if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return
                  event.preventDefault()
                  const delta = event.shiftKey ? 0.1 : 0.01
                  const direction = event.key === 'ArrowRight' ? 1 : -1
                  const next = time + direction * delta
                  const snapped = snapTime(next, event.altKey)
                  onSelectionChange(
                    musicSelectionMutation(selection, handle === 'in' ? "snap-in" : "snap-out", snapped, duration, maxGenerationSeconds, {
                      normalizeSelection: musicNormalizeSelection
                    })
                  )
                },
                children: [
                  jsx('span', {
                    className: 'absolute left-0 h-10 w-0.5 rounded-[3px] border border-(--ui-accent) bg-(--ui-accent)',
                    style: { left: '50%', top: '50%', transform: 'translate(-50%, -50%)' }
                  }),
                  jsx('span', {
                    className: 'absolute left-1/2 top-0 -translate-x-1/2 rounded-[2px] bg-(--fw-row-sel) px-0.5 text-[0.75rem] font-semibold leading-3 text-(--ui-accent)',
                    children: handle === 'in' ? 'IN' : 'OUT'
                  })
                ]
              },
              handle
            )
          })
        ]
      }),
      snapNotice
        ? jsx('p', {
            className: 'pointer-events-none text-xs text-(--ui-accent)',
            'aria-live': 'polite',
            children: snapNotice
          })
        : null
    ]
  })
}

export { MusicOverview, MusicWaveform, drawMusicEnvelope };
