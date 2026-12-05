// w20-plan2 A3: the shot's title (its Shot line) edited in the Shot inspector. The line is replaced in its scene's text
// and written through the scene's own write route (the same route + Shot uses); the backend's shot reconcile keeps the
// shot id for a line edited in place, so the record, the Board and the list stay on the same shot. A text that would no
// longer read as a Shot (the editor's own isShotLine, the backend's rule) is refused before anything is written.
import { isShotLine } from "../script/editor/fountain.js";

const ok = applied => ({ ok: true, reason_code: null, message: null, applied })
const refuse = (reason_code, message) => ({ ok: false, reason_code, message, applied: null })

async function renameShotLine({ shot, text, editorRef, query, ownRest, projectRef, own }) {
  const next = String(text || '').trim().toUpperCase()
  if (!next || next.length > 200 || /\n/.test(next) || !isShotLine(next)) return refuse('script_shot_text', 'A Shot line opens with a shot word (CLOSE ON, WIDE ON, INSERT, ANGLE ON …).')
  if (editorRef.current) await editorRef.current.flush()
  const fresh = (await query.refetch()).data
  const scene = fresh && fresh.state && fresh.state.scenes[shot.scene]
  const mine = ((fresh && fresh.derived && fresh.derived.shots) || []).filter(s => s.scene === shot.scene)
  const at = mine.findIndex(s => s.id === shot.id)
  if (!scene || at < 0) return refuse('script_shot_unknown', 'No such shot in the script.')
  // The at-th Shot line of the scene: the same text, counted in order among the scene's shots with that text.
  const same = mine.slice(0, at).filter(s => s.text === mine[at].text).length
  const lines = scene.text.split('\n')
  let seen = -1
  const index = lines.findIndex(l => l.trim() === mine[at].text && ++seen === same)
  if (index < 0) return refuse('script_shot_unknown', 'The shot line was not found in its scene.')
  lines[index] = lines[index].replace(mine[at].text, next)
  const out = await ownRest('/projects/script/scene/write', { method: 'POST', body: { project_ref: projectRef, expected_revision: fresh.revision, by: 'artist', scene: shot.scene, text: lines.join('\n') }, timeoutMs: 20_000 }).catch(e => ({ error: { message: String((e && e.message) || e) } }))
  if (!out || out.error) return refuse('script_conflict', 'The scene changed meanwhile.')
  await query.refetch()
  if (editorRef.current) { await editorRef.current.reload(); own.current.seen = Math.max(own.current.seen, editorRef.current.sync().revision) }
  return ok({ shot: shot.id, text: next })
}

export { renameShotLine }
