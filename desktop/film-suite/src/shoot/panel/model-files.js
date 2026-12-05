// Video page, Shot tab: the Model files icon beside the model (lane w3-video, board E12/E10).
// Read-only: the files of the model's family as POST /models/catalog reports them (the same
// route Image's Model files uses, the agent's continuo_models_catalog), present or missing.
import { rest } from "../../shared/api/runtime.js";
import { FwButton } from "../../shared/ui/primitives/slider.js";
import { useEffect, useState } from "../../shared/util/react.js";
import { jsx, jsxs } from "react/jsx-runtime";

// Video targets and the model family that lists their files.
// The catalog names the model family whose files a target uses (model_family); no ids here.
const FAMILY_OF = target => (target && typeof target.model_family === 'string' ? target.model_family : '')

function FshModelFiles({ target }) {
  const family = FAMILY_OF(target)
  const [open, setOpen] = useState(false)
  const [answer, setAnswer] = useState(null)
  useEffect(() => {
    if (!open || answer || !rest) return
    rest('/models/catalog', { method: 'POST', body: {}, timeoutMs: 45_000 })
      .then(out => setAnswer(out && Array.isArray(out.families) ? out : { error: true }))
      .catch(() => setAnswer({ error: true }))
  }, [open])
  if (!family) return null
  const fam = answer && answer.families ? answer.families.find(item => item.id === family) : null
  const variant = fam && Array.isArray(fam.variants) ? fam.variants[0] : null
  const roles = variant && variant.files && typeof variant.files === 'object' ? Object.entries(variant.files) : []
  return jsxs('span', { className: 'fsh-mfiles', children: [
    jsx(FwButton, { icon: 'layers', variant: 'ghost', 'data-testid': 'fsh-model-files', 'aria-label': 'Model files', 'aria-expanded': open, title: 'Model files', onClick: () => setOpen(!open) }, 'b'),
    open ? jsx('div', { className: 'fsh-mfiles-pop', role: 'dialog', 'aria-label': 'Model files', 'data-testid': 'fsh-model-files-pop', children: !answer
      ? jsx('p', { className: 'fw-faint', children: 'Loading…' })
      : answer.error || !variant ? jsx('p', { className: 'fw-faint', children: 'Model files are unavailable.' })
        : jsx('dl', { className: 'fw-meta', children: roles.flatMap(([role, files]) => {
            const list = Array.isArray(files) ? files : []
            const present = list.filter(file => file && file.present)
            const text = present.length ? present.map(file => file.name).join(', ') : `Missing (${list.length} known)`
            return [jsx('dt', { children: role.replace(/_/g, ' ') }, role + 't'), jsx('dd', { title: list.map(file => `${file.name}${file.present ? '' : ' · missing'}`).join('\n'), 'data-present': present.length ? 'true' : 'false', children: text }, role + 'd')]
          }) }) }, 'p') : null
  ] })
}

const FSH_MFILES_CSS = `
.fsh-mfiles{position:relative;flex:none}
.fsh-mfiles-pop{position:absolute;right:0;top:calc(100% + 4px);z-index:40;width:min(300px,80vw);max-height:320px;overflow:auto;padding:8px 10px;border-radius:var(--fw-r1);background:var(--fw-s3);box-shadow:var(--fw-shadow);font-size:var(--fw-fs,.75rem)}
.fsh-mfiles-pop dd{white-space:normal;overflow-wrap:anywhere}
`

export { FSH_MFILES_CSS, FshModelFiles };
