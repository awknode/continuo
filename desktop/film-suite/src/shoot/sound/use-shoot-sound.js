// H3 sound state of the selected catalog target (lane fs-h3aud): the draft's
// `sound` value and the backend's measured answer (POST /generation/sound/check,
// the same read-only route the agent calls as continuo_h3_sound_check), so the
// running total and the refusal Shoot shows are exactly what a submit would do.
import { soundArgs, soundControlIds, soundDraft } from "../../catalog/targets/catalog-sound.js";
import { rest } from "../../shared/api/runtime.js";
import { useCallback, useEffect, useState } from "../../shared/util/react.js";
import { requestContext } from "../../project/context/request-context.js";

const SOUND_CHECK_DELAY_MS = 250

/** The request the sound check reads ({} when the target has no sound or none is placed). */
function soundCheckBody(target, sound, media, roots, duration, lengthArgs = {}) {
  if (!target || !soundControlIds(target).length) return null
  const args = soundArgs(target, sound, media)
  if (!Object.keys(args).length) return null
  const list = id => (Array.isArray(media && media[id]) ? media[id].filter(Boolean) : [])
  const extra = {}
  for (const id of ['reference_images', 'reference_videos']) if (list(id).length && (target.controls || []).some(c => c && c.id === id)) extra[id] = list(id)
  const seconds = /^\d+$/.test(String(duration || '').trim()) ? Number(duration) : 5
  // lengthArgs: a hand-off's take length on the model's grid (frames), so the shot length measured is the take's.
  return { target_id: target.id, args: { duration_seconds: seconds, ...lengthArgs, ...extra, ...args }, ...requestContext([...(roots || [])]) }
}

function useShootSound({ target, draft, media, roots, duration, lengthArgs, catalogKey, updateCatalogDraft, enabled }) {
  const sound = enabled ? soundDraft(draft) : soundDraft(null)
  const setSound = useCallback(change => {
    updateCatalogDraft(catalogKey, before => {
      const current = soundDraft(before.sound)
      return { sound: soundDraft(typeof change === 'function' ? change(current) : change) }
    })
  }, [catalogKey, updateCatalogDraft])
  const body = enabled ? soundCheckBody(target, sound, media, roots, duration, lengthArgs) : null
  const key = body ? JSON.stringify(body) : ''
  const [state, setState] = useState({ key: '', answer: null })
  useEffect(() => {
    if (!key || !rest) return undefined
    let live = true
    const timer = setTimeout(() => {
      rest('/generation/sound/check', { method: 'POST', body: JSON.parse(key), timeoutMs: 30_000 })
        .then(answer => { if (live) setState({ key, answer: answer && !answer.error ? answer : { problem: (answer && answer.error) || 'The sound could not be checked', items: [] } }) })
        .catch(() => { if (live) setState({ key, answer: { problem: 'The sound could not be checked', items: [] } }) })
    }, SOUND_CHECK_DELAY_MS)
    return () => { live = false; clearTimeout(timer) }
  }, [key])
  const answer = key && state.key === key ? state.answer : null
  return { sound, setSound, check: { placed: Boolean(key), pending: Boolean(key) && !answer, answer } }
}

export { SOUND_CHECK_DELAY_MS, soundCheckBody, useShootSound };
