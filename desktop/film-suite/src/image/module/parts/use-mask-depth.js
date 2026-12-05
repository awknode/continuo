// Masks > Depth Range: the picture's depth from the geometry job (/image/geometry-job: MoGe-2 in the
// image engine, the same job Relight reads, cached per picture by the backend), read once per
// picture when a Depth Range component exists. The develop engine, the overlay and the eyedropper
// read it through mask-kinds.js (disparity 255 near .. 0 far; depth = 1 - value / 255).
import { useEffect, useRef, useState } from "../../../shared/util/react.js";
import { geometryJob } from "../../api/geometry-job.js";
import { maskDepthKey, maskDepthSet } from "../../develop/mask-kinds.js";

const decode = (b64, w, h) => new Promise((resolve, reject) => {
  const img = new Image()
  img.onload = () => {
    try {
      const c = document.createElement('canvas'); c.width = w; c.height = h
      const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, w, h)
      const d = g.getImageData(0, 0, w, h).data, a = new Uint8Array(w * h)
      for (let i = 0; i < a.length; i++) a[i] = d[i * 4]
      resolve(a)
    } catch (error) { reject(error) }
  }
  img.onerror = () => reject(new Error('The depth could not be read'))
  img.src = `data:image/png;base64,${b64}`
})
// What the artist reads when the depth cannot be measured.
export function depthFailText(failure) {
  const code = failure && failure.code
  if (code === 'comfyui_unreachable') return 'Image engine off'
  if (code === 'geometry_node_missing' || code === 'geometry_model_missing') return `Depth needs a part the image engine is missing: ${String((failure && failure.message) || '').replace(/^ComfyUI has no /, '')}`
  return 'The depth of the picture could not be read'
}

export function useMaskDepth({ doc, masks, scope, pictureJob, bump, redraw }) {
  const want = Boolean(doc && masks.some(m => m.components.some(k => k.kind === 'depth')))
  const keyOf = doc && pictureJob ? `${pictureJob}|${doc.w}x${doc.h}` : ''
  const [st, setSt] = useState({ key: '', state: 'idle', text: '' })
  const runRef = useRef('')
  const load = () => {
    const key = keyOf
    if (!key || !scope) { setSt({ key, state: 'failed', text: 'Depth needs a picture made in the image engine.' }); return }
    runRef.current = key
    setSt({ key, state: 'reading', text: '' })
    geometryJob(scope, pictureJob, () => runRef.current !== key).then(async geo => {
      if (!geo) return
      if (geo.state !== 'done' || !geo.depth || !geo.depth.png_b64) throw Object.assign(new Error('no depth'), { failure: geo.error || {} })
      const { width: w, height: h } = geo.depth, a = await decode(geo.depth.png_b64, w, h)
      if (runRef.current !== key) return
      maskDepthSet({ key: `${key}|${geo.depth.sha256 || ''}`, a, w, h })
      setSt({ key, state: 'ready', text: '' })
      if (bump) bump()
      if (redraw) redraw()
    }).catch(error => {
      if (runRef.current !== key) return
      const raw = String((error && error.message) || error || '')
      setSt({ key, state: 'failed', text: depthFailText(error && error.failure ? error.failure : { code: /unreachable|ECONN|Failed to fetch/i.test(raw) ? 'comfyui_unreachable' : '' }) })
    })
  }
  // Another picture never reads this one's depth.
  useEffect(() => { const k = maskDepthKey(); if (k && !k.startsWith(keyOf + '|')) maskDepthSet(null) }, [keyOf])
  useEffect(() => {
    if (!want || !keyOf || (st.key === keyOf && st.state !== 'idle')) return
    if (maskDepthKey().startsWith(keyOf + '|')) { setSt({ key: keyOf, state: 'ready', text: '' }); return }
    load()
  }, [want, keyOf])
  const state = !want ? 'idle' : st.key === keyOf && st.state !== 'idle' ? st.state : 'reading'
  return { state, text: state === 'failed' ? st.text : '', retry: load }
}
