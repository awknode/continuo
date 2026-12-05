// The pictures Compare and Survey can show, by job id: the canvas picture, a
// picture of the take, a History take, a kept picture or a Recent picture.
// An item is { key, label, named, picture, spec, prompt, kept, missing? };
// `picture` is null until it is read (cmpLoad).

/** The picture on the canvas as an item (A of a click-to-compare). */
function cmpStageItem(ctx) {
  return { key: ctx.stageId || 'stage', label: ctx.stageKeptAs || '', named: Boolean(ctx.stageKeptAs), picture: ctx.stagePicture, spec: ctx.stageSpec, prompt: ctx.stagePrompt, kept: Boolean(ctx.stageKeptAs) }
}

function cmpItemOf(ctx, id) {
  if (typeof id !== 'string' || !id) return null
  const keptAs = (ctx.keptJobs && ctx.keptJobs[id]) || ''
  if (id === ctx.stageId && ctx.stagePicture) return cmpStageItem(ctx)
  const runJobs = (ctx.w && ctx.w.runJobs) || []
  const run = runJobs.find(item => item.jobId === id)
  if (run) return { key: id, label: keptAs || `Picture ${run.index != null ? run.index + 1 : runJobs.indexOf(run) + 1}`, named: Boolean(keptAs), picture: run.picture || null, spec: run.spec || null, prompt: ctx.prompt ? ctx.prompt.trim() : ctx.stagePrompt, kept: Boolean(keptAs) }
  const cell = (ctx.sessionTakes || []).find(item => item.jobId === id)
  if (cell) return { key: id, label: cell.keptAs || keptAs || cell.label, named: Boolean(cell.keptAs || keptAs), picture: cell.picture || null, spec: cell.spec || null, prompt: cell.prompt, kept: Boolean(cell.keptAs || keptAs) }
  const row = (ctx.keptRows || []).find(item => item.jobId === id)
  if (row) return { key: id, label: row.label, named: true, picture: null, spec: row.render_spec || null, prompt: row.sent_prompt ?? row.prompt, kept: true }
  const media = ((ctx.feed && ctx.feed.items) || []).find(item => item.id === id && item.kind === 'image')
  if (media) return { key: id, label: media.keptName || media.label, named: Boolean(media.keptName), picture: null, spec: media.spec || null, prompt: media.prompt, kept: Boolean(media.kept || keptAs) }
  return null
}

/** Read a picture that is not on screen yet; `put(key, patch)` stores it where it still belongs. */
function cmpLoad(ctx, item, put) {
  if (item.picture) return
  void ctx.fetchPicture(item.key)
    .then(picture => put(item.key, { picture }))
    .catch(() => put(item.key, { missing: true }))
}

const cmpReady = item => Boolean(item && (item.picture || item.missing))

export { cmpItemOf, cmpLoad, cmpReady, cmpStageItem };
