// LoRA library I/O (WP7): the engine's LoRA list with local metadata, a
// bounded preview cache and one LoRA's detail (Civitai only on request).
// Only names, words, numbers and data URLs cross; never a path.
import { rest } from "../../shared/api/runtime.js";

const LORA_OP = 'studio.image-producer-operation/1'
const LORA_THUMB_BATCH = 60
const LORA_THUMB_CACHE_MAX = 600
const LORA_THUMB_RE = /^data:image\/(?:webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/
const LORA_NAME_RE = /^(?![/.])(?!.*(?:^|\/)\.{1,2}(?:\/|$))[^\\:*?"<>|\x00-\x1f]{1,240}\.safetensors$/
// E6: matches the backend sanity bound (one chained loader node per LoRA).
const LORA_MAX = 32

const thumbCache = new Map()
const thumbPending = new Set()
const thumbListeners = new Set()
const infoCache = new Map()

const loraErrorText = (error, fallback) => {
  const match = String((error && error.message) || '').match(/"message"\s*:\s*"([^"\\]{1,200})"/)
  return match ? match[1] : fallback
}

// A stable selection key for a file outside the catalog (the bridge allows [a-z0-9_]{1,64}).
function loraKeyOf(file) {
  let h1 = 0x811c9dc5, h2 = 0x01000193
  for (const ch of String(file)) { const c = ch.codePointAt(0); h1 = Math.imul(h1 ^ c, 16777619) >>> 0; h2 = Math.imul(h2 + c, 2246822519) >>> 0 }
  return 'lf_' + h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0')
}
const loraNameOk = name => typeof name === 'string' && LORA_NAME_RE.test(name) && name.split('/').every(part => part && part === part.trim())
const loraFileStem = file => String(file || '').split('/').pop().replace(/\.safetensors$/i, '')

async function loraCall(path, body, timeoutMs = 20_000) {
  if (!rest) throw new Error('LoRAs are unavailable here')
  return rest(path, { method: 'POST', body: { schema: LORA_OP, ...body }, timeoutMs })
}

// { state: 'ready' | 'unreachable' | 'unknown', loras: [...] }
async function listLoras(refresh = false) {
  const reply = await loraCall('/projects/image-producer/loras', { kind: 'image_producer_loras', refresh: Boolean(refresh) }, 30_000)
  const rows = reply && Array.isArray(reply.loras) ? reply.loras.filter(row => row && loraNameOk(row.name)) : []
  return { state: reply && (reply.state === 'ready' || reply.state === 'unreachable') ? reply.state : 'unknown', loras: rows }
}

const thumbOf = name => (thumbCache.has(name) ? thumbCache.get(name) : undefined)
const onThumbs = fn => { thumbListeners.add(fn); return () => thumbListeners.delete(fn) }
const putThumb = (name, value) => {
  if (thumbCache.size >= LORA_THUMB_CACHE_MAX && !thumbCache.has(name)) thumbCache.delete(thumbCache.keys().next().value)
  thumbCache.set(name, value)
}

async function requestLoraThumbs(names) {
  const wanted = [...new Set(names)].filter(name => loraNameOk(name) && !thumbCache.has(name) && !thumbPending.has(name))
  for (let at = 0; at < wanted.length; at += LORA_THUMB_BATCH) {
    const batch = wanted.slice(at, at + LORA_THUMB_BATCH)
    batch.forEach(name => thumbPending.add(name))
    try {
      const reply = await loraCall('/projects/image-producer/lora-thumbs', { kind: 'image_producer_lora_thumbs', names: batch })
      const thumbs = reply && reply.thumbs && typeof reply.thumbs === 'object' ? reply.thumbs : {}
      for (const name of batch) { const v = thumbs[name]; putThumb(name, typeof v === 'string' && LORA_THUMB_RE.test(v) ? v : null) }
    } catch {
      for (const name of batch) putThumb(name, null)
    } finally {
      batch.forEach(name => thumbPending.delete(name))
    }
    thumbListeners.forEach(fn => fn())
  }
}

async function readLoraInfo(name, fetch = false) {
  if (!fetch && infoCache.has(name)) return infoCache.get(name)
  const reply = await loraCall('/projects/image-producer/lora-info', { kind: 'image_producer_lora_info', name, fetch: Boolean(fetch) }, fetch ? 120_000 : 20_000)
  if (!reply || reply.name !== name) throw new Error('This LoRA could not be read')
  const info = {
    ...reply,
    triggers: Array.isArray(reply.triggers) ? reply.triggers.filter(w => typeof w === 'string') : [],
    tags: Array.isArray(reply.tags) ? reply.tags.filter(w => typeof w === 'string') : [],
    examples: Array.isArray(reply.examples) ? reply.examples.filter(e => e && typeof e.src === 'string' && LORA_THUMB_RE.test(e.src)) : [],
    link: typeof reply.link === 'string' && /^https:\/\/civitai\.com\/models\/\d+(\?modelVersionId=\d+)?$/.test(reply.link) ? reply.link : null
  }
  if (typeof reply.thumb === 'string' && LORA_THUMB_RE.test(reply.thumb)) { putThumb(name, reply.thumb); thumbListeners.forEach(fn => fn()) }
  infoCache.set(name, info)
  if (infoCache.size > 200) infoCache.delete(infoCache.keys().next().value)
  return info
}

export { LORA_MAX, listLoras, loraErrorText, loraFileStem, loraKeyOf, loraNameOk, onThumbs, readLoraInfo, requestLoraThumbs, thumbOf };
