// Video page, "Frame at playhead → Keyframe" (lane w4-video, board E12): the frame of the shown take
// under the player's playhead becomes a keyframe picture at the same frame of the shot's keyframe
// track. It runs the agent's own chain, so Hermes does the same with its tools: the frame
// (continuo_media_frame, POST /media/frame; the player's own decoded frame when the browser allows
// reading it, which is full size), an owned picture (continuo_image_import, POST
// /projects/image-producer/import), its prepared path (continuo_use_in_shoot, POST
// /projects/image-producer/stage-opening-frame), and the keyframe row in the Shoot state
// (continuo_project_state_write keyframes / continuo_video_submit args.keyframes).
import { stageOpeningFrame } from "../../image/components/fim-model-header.js";
import { importPicture } from "../../image/import/import-api.js";
import { rest } from "../../shared/api/runtime.js";
import { newKeyframe } from "../../shared/util/media/by-frame.js";
import { requestContext } from "../../project/context/request-context.js";

/** The frame of `video` at its playhead as PNG bytes, or null when the browser refuses (cross-origin). */
async function playerFrame(video) {
  try {
    if (!video || !video.videoWidth || !video.videoHeight) return null
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth; canvas.height = video.videoHeight
    canvas.getContext('2d').drawImage(video, 0, 0)
    const blob = await new Promise((resolve, reject) => { try { canvas.toBlob(b => resolve(b), 'image/png') } catch (error) { reject(error) } })
    return blob && blob.size ? blob : null
  } catch { return null }
}

/** The same frame from the backend (POST /media/frame, the agent's continuo_media_frame). */
async function backendFrame(job, frame, fps, roots) {
  const out = await rest('/media/frame', { method: 'POST', body: { path: job.savedPath, frame, fps, width: 640, ...requestContext(roots) }, timeoutMs: 60_000 })
  if (!out || out.error || typeof out.data_url !== 'string') throw new Error((out && out.error && (out.error.message || out.error)) || 'No frame could be read from this take')
  const bytes = Uint8Array.from(atob(out.data_url.split(',')[1] || ''), c => c.charCodeAt(0))
  return new Blob([bytes], { type: 'image/jpeg' })
}

/** Returns { text, tone } for the page note; the keyframe row is set on the workbench. */
async function frameToKeyframe({ wb, video, job, label, fps, ownerScope, maxFrame, max }) {
  if (!video || !job || !job.savedPath) return { text: 'No frame to take.', tone: 'warn' }
  video.pause()
  const frame = Math.max(0, Math.round(Number(video.currentTime || 0) * fps))
  const at = maxFrame > 0 ? Math.min(frame, maxFrame) : frame
  const rows = Array.isArray(wb.keyframes) ? wb.keyframes : []
  const same = rows.find(row => Number(row.frame) === at)
  if (!same && rows.filter(row => row && String(row.source || '').trim()).length >= max) return { text: `Keyframe track full (${max})`, tone: 'warn' }
  try {
    const blob = (await playerFrame(video)) || (await backendFrame(job, frame, fps, [...(wb.approvedRoots || [])]))
    const name = `${label} frame ${frame}.${blob.type === 'image/png' ? 'png' : 'jpg'}`
    const picture = await importPicture(ownerScope, { file: new File([blob], name, { type: blob.type }) })
    const staged = await stageOpeningFrame(ownerScope, picture.jobId)
    if (!staged.path) throw new Error(staged.error || 'The picture could not be prepared for Video')
    wb.setKeyframes(current => {
      const list = Array.isArray(current) ? current : []
      const hit = list.find(row => Number(row.frame) === at)
      return hit ? list.map(row => (row === hit ? { ...row, source: staged.path } : row)) : [...list.filter(row => row && String(row.source || '').trim()), { ...newKeyframe(at), source: staged.path }]
    })
    return { text: `${label}, frame ${frame} is the keyframe at frame ${at}${at !== frame ? ` (the shot ends at frame ${maxFrame})` : ''}.`, tone: 'ok', frame, at }
  } catch (error) {
    return { text: `The frame could not become a keyframe: ${String((error && error.message) || error)}`, tone: 'warn' }
  }
}

export { frameToKeyframe };
