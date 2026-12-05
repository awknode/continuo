// Migrated declarations: original text and comments preserved.
import { mediaStreamUrl } from "../../shared/ui/thumbnails/media-stream-url.js";
import { useEffect, useRef, useState } from "../../shared/util/react.js";
import { jsx, jsxs } from "react/jsx-runtime";


function formatFrameTimecode(frame, fps) {
  const rate = Math.max(1, Math.round(Number(fps) || 1))
  const total = Math.max(0, Math.round(Number(frame) || 0))
  const seconds = Math.floor(total / rate)
  const pad = value => String(value).padStart(2, '0')
  return `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor((seconds % 3600) / 60))}:${pad(seconds % 60)}:${pad(
    total % rate
  )}`
}

function continuationSeekTime(frame, fps, maxFrame) {
  const rate = Number(fps)
  if (!Number.isFinite(rate) || rate <= 0) return 0
  const last = Math.max(0, Math.round(Number(maxFrame) || 0))
  const target = Math.max(0, Math.min(last, Math.round(Number(frame) || 0)))
  return (target + 0.5) / rate
}

function continuationPresentedFrame(mediaTime, fps, maxFrame) {
  const rate = Number(fps)
  const time = Number(mediaTime)
  if (!Number.isFinite(rate) || rate <= 0 || !Number.isFinite(time)) return 0
  const last = Math.max(0, Math.round(Number(maxFrame) || 0))
  return Math.max(0, Math.min(last, Math.round(time * rate)))
}

function requestContinuationPresentedFrame(video, requestedFrame, fps, maxFrame, onPresented) {
  if (!video) return null
  video.currentTime = continuationSeekTime(requestedFrame, fps, maxFrame)
  if (typeof video.requestVideoFrameCallback !== 'function' || typeof onPresented !== 'function') return null
  return video.requestVideoFrameCallback((_now, metadata) => {
    const mediaTime = Number(metadata?.mediaTime)
    if (!Number.isFinite(mediaTime)) return
    onPresented({ frame: continuationPresentedFrame(mediaTime, fps, maxFrame), mediaTime })
  })
}

function createContinuationFrameRequester() {
  let owner = 0
  let active = null

  const cancel = () => {
    owner += 1
    const previous = active
    active = null
    if (previous?.callbackId !== null && typeof previous?.video?.cancelVideoFrameCallback === 'function') {
      previous.video.cancelVideoFrameCallback(previous.callbackId)
    }
  }

  const request = (video, source, requestedFrame, fps, maxFrame, onPresented) => {
    cancel()
    const requestOwner = owner
    active = { video, source, callbackId: null }
    const callbackId = requestContinuationPresentedFrame(video, requestedFrame, fps, maxFrame, value => {
      if (owner === requestOwner && active?.video === video && active?.source === source) onPresented(value)
    })
    if (owner === requestOwner && active) active.callbackId = callbackId
    return callbackId
  }

  return { request, cancel }
}

function ContinuationFramePreview({ source, label, requestedFrame, fps, maxFrame }) {
  const videoRef = useRef(null)
  const requesterRef = useRef(null)
  if (!requesterRef.current) requesterRef.current = createContinuationFrameRequester()
  const [presented, setPresented] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    const video = videoRef.current
    setError('')
    setPresented(null)

    const requestId = requesterRef.current.request(video, source, requestedFrame, fps, maxFrame, setPresented)
    if (requestId === null) setError('Presented-frame feedback is unavailable in this renderer.')

    return () => requesterRef.current.cancel()
  }, [fps, maxFrame, requestedFrame, source])

  return jsxs('div', {
    className: 'min-w-0 w-1/2',
    children: [
      jsxs('div', {
        className: 'flex items-center justify-between gap-2',
        children: [
          jsx('p', { className: 'text-xs text-(--ui-text-quaternary)', children: label }),
          jsx('p', {
            className: 'truncate text-right font-mono tabular-nums text-xs text-(--ui-text-secondary)',
            children: presented
              ? `Presented ${presented.frame} · ${formatFrameTimecode(presented.frame, fps)} · ${presented.mediaTime.toFixed(6)} s`
              : `Requested ${requestedFrame} · ${formatFrameTimecode(requestedFrame, fps)}`
          })
        ]
      }),
      jsx('div', {
        className: 'relative aspect-video overflow-hidden rounded-[3px] bg-(--fw-track)',
        children: jsx('video', {
          ref: videoRef,
          src: mediaStreamUrl(source),
          preload: 'auto',
          muted: true,
          playsInline: true,
          'aria-label': `${label} presented-frame preview`,
          className: 'h-full w-full object-contain'
        })
      }),
      error ? jsx('p', { className: 'text-xs text-destructive', children: error }) : null
    ]
  })
}

export { ContinuationFramePreview, continuationPresentedFrame, continuationSeekTime, createContinuationFrameRequester, formatFrameTimecode, requestContinuationPresentedFrame };
