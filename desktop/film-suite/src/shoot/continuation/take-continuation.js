// Take continuation (lane fs-obvb): Extend · Prepend · Bridge to… on a take that carries its
// continuation data (the backend reports mctx_state "paired" and the take's mctx facts), and the
// take's lineage (which take it continues, which takes continue it). The targets come from the
// catalog (descriptor continuation_role), never from model names. Nothing here sends anything:
// an action selects the continuation target and puts the take(s) into its places; Generate sends.
import { draftKey } from "../../catalog/targets/derive-provider-target.js";
import { ToolbarButton } from "../../shared/ui/components/workstation.js";
import { jsx, jsxs } from "react/jsx-runtime";
import { continueRequestOf } from "../../timeline/view/timeline-continue.js";

// "bridge" is a deny-listed UI word (UI standard §2.2): the artist sees "Fill gap to…".
const ROLE_WORD = { extend: 'Extend', prepend: 'Prepend', bridge: 'Fill gap to…' }
const ROLE_TITLE = {
  extend: 'Continue after this take: picture and sound run on from its end',
  prepend: 'Lead into this take: a new part that ends where this take starts',
  bridge: 'Fill between this take and another take'
}
// What the new take is, seen from it (the take's own header relation).
const RELATION_WORD = { extends: 'Continues', prepends: 'Leads into', bridges: 'Fills gap' }

const paired = job => Boolean(job && job.mctxState === 'paired' && job.mctx && typeof job.mctx.self_id === 'string' && job.savedPath)

// The catalog's continuation targets of one provider, by role.
function continuationTargets(catalog, providerId) {
  const byRole = {}
  for (const target of catalog || []) {
    if (target && target.continuation_role && target.provider_id === providerId && !byRole[target.continuation_role]) byRole[target.continuation_role] = target
  }
  return byRole
}

// P3S-1 (VISION Never 5): the target "Continue from this take" uses: a continuation target of the take's OWN provider
// (the selected one when it is that), else none. Never another provider (was: any catalog target with
// capabilities.continuation, which turned a local H3 take into FLUX 3 · Nous Portal); local H3 takes have Extend / Prepend.
function sameProviderContinuation(catalog, selected, job) {
  const provider = job && job.providerId ? job.providerId : ''
  if (!provider) return null
  if (selected && selected.capabilities?.continuation && selected.provider_id === provider) return selected
  return (catalog || []).find(target => target && target.capabilities?.continuation && target.provider_id === provider) || null
}

// Take labels by content id (the mp4's SHA-256 = the sidecar's self_id).
function takesById(takes) {
  const map = {}
  for (const take of takes || []) {
    const job = take && take.kind === 'job' ? take.job : null
    if (paired(job)) map[job.mctx.self_id] = take
  }
  return map
}

// Lineage rows for the Take tab: [label, value] like the other meta rows.
function lineageRows(job, takes) {
  if (!paired(job)) return []
  const byId = takesById(takes)
  const parents = (Array.isArray(job.mctx.parents) ? job.mctx.parents : []).map(id => (byId[id] ? byId[id].label : 'a take not listed here'))
  const rows = []
  const word = RELATION_WORD[job.mctx.relation]
  if (word && parents.length) rows.push([word, parents.join(' → ')])
  const children = (takes || []).filter(take => take.kind === 'job' && paired(take.job) && (take.job.mctx.parents || []).includes(job.mctx.self_id)).map(take => take.label)
  if (children.length) rows.push(['Continued by', children.join(', ')])
  return rows
}

// "continues Take 12" for the viewer's recorded line.
function relationLine(job, takes) {
  const rows = lineageRows(job, takes)
  const first = rows.find(([label]) => label !== 'Continued by')
  return first ? `${first[0].toLowerCase()} ${first[1]}` : ''
}

// Other paired takes of the same picture size: what a bridge may end on.
function bridgeTargets(job, takes) {
  if (!paired(job)) return []
  return (takes || []).filter(take => take.kind === 'job' && take.job !== job && paired(take.job) && take.job.mctx.self_id !== job.mctx.self_id &&
    Number(take.job.mctx.width) === Number(job.mctx.width) && Number(take.job.mctx.height) === Number(job.mctx.height))
}

// Select the role's target and put the take(s) into its places (source, bridge: target).
function startContinuation(wb, role, job, other) {
  const byRole = continuationTargets(wb.catalog, job.providerId)
  const target = byRole[role]
  if (!target) return false
  const keyOf = draftKey(target.provider_id, target.id)
  wb.selectTarget(target.provider_id, target.id)
  wb.setCatalogMedia('source', [job.savedPath], keyOf)
  if (role === 'bridge') wb.setCatalogMedia('target', other && other.savedPath ? [other.savedPath] : [], keyOf)
  return true
}

// Viewer actions for a finished take; [] when the take offers no continuation.
function continuationActions({ wb, job, takes, state, onBridge, open = false }) {
  if (state !== 'done' || !paired(job)) return []
  const byRole = continuationTargets(wb.catalog, job.providerId)
  const others = bridgeTargets(job, takes)
  return ['extend', 'prepend', 'bridge'].filter(role => byRole[role]).map(role => {
    const blocked = role === 'bridge' && !others.length ? 'Needs a second take of the same size' : ''
    return jsx(ToolbarButton, {
      type: 'button', className: 'fim-btn fsh-cont-btn', 'data-testid': `fsh-cont-${role}`, disabled: Boolean(blocked), ...(role === 'bridge' ? { 'aria-expanded': open ? 'true' : 'false' } : {}),
      title: blocked || ROLE_TITLE[role],
      onClick: () => (role === 'bridge' ? onBridge() : startContinuation(wb, role, job)),
      children: ROLE_WORD[role]
    }, `cont-${role}`)
  })
}

// The "Bridge to" chooser (Take tab): the other takes this one can bridge to.
function BridgeChooser({ wb, job, takes, onDone }) {
  const others = bridgeTargets(job, takes)
  if (!others.length) return null
  return jsxs('div', { className: 'fsh-bridge', 'data-testid': 'fsh-bridge', role: 'group', 'aria-label': 'Fill gap to', children: [
    jsx('p', { className: 'fw-info-title', children: 'Fill gap to' }, 'h'),
    ...others.map(take => jsx(ToolbarButton, { type: 'button', className: 'fim-btn fsh-cont-btn', 'data-testid': 'fsh-bridge-to', 'data-take': take.label,
      title: `Fill between this take and ${take.label}`, onClick: () => { startContinuation(wb, 'bridge', job, take.job); onDone() }, children: take.label }, take.id)),
    jsx(ToolbarButton, { type: 'button', className: 'fim-btn fsh-cont-btn', 'data-testid': 'fsh-bridge-cancel', title: 'Close (Esc)', onClick: onDone, children: 'Cancel' }, 'x')
  ] })
}

// "Place with its parent" on a finished continuation take: the Timeline joins it at its seam frames.
// Parents in the header's order (bridges: the exit take, then the entry take); [] when one is not listed.
function placeRequest(job, takes) {
  if (!paired(job) || !RELATION_WORD[job.mctx.relation]) return { request: null, why: '' }
  const byId = takesById(takes)
  const seams = job.mctx.seams || {}
  const order = job.mctx.relation === 'bridges' ? [seams.exit && seams.exit.source_id, seams.entry && seams.entry.source_id] : [job.mctx.parent_id || (job.mctx.parents || [])[0]]
  const parents = order.map(id => (id && byId[id] ? { ref: byId[id].job.id, label: byId[id].label } : null))
  if (parents.some(p => !p)) return { request: null, why: 'Its parent take is not listed here' }
  const self = (takes || []).find(t => t.kind === 'job' && t.job === job)
  return continueRequestOf({ ref: job.id, label: self ? self.label : '' }, parents, job.mctx)
}

function PlaceWithParent({ job, takes, state, onPlace }) {
  if (state !== 'done' || !paired(job) || !RELATION_WORD[job.mctx.relation]) return null
  const { request, why } = placeRequest(job, takes)
  const blocked = !onPlace ? 'No project open' : why
  return jsx(ToolbarButton, { type: 'button', className: 'fim-btn fsh-cont-btn', 'data-testid': 'fsh-cont-place', disabled: Boolean(blocked),
    title: blocked || 'Put this take into the cut, joined to its parent take', onClick: () => { if (request && onPlace) onPlace(request) }, children: 'Place with its parent' }, 'place')
}

// The Take tab's block: the three actions and, after Fill gap to…, the takes to fill the gap to;
// on a continuation take also "Place with its parent".
function TakeContinuation({ wb, job, takes, state, open, onOpen, onClose, onPlace = null }) {
  const actions = continuationActions({ wb, job, takes, state, onBridge: onOpen, open })
  const place = PlaceWithParent({ job, takes, state, onPlace })
  if (place) actions.unshift(place)
  if (!actions.length) return null
  return jsxs('div', { className: 'fsh-cont', 'data-testid': 'fsh-cont', children: [
    jsx('div', { className: 'fsh-cont-row', role: 'group', 'aria-label': 'Continue this take', children: actions }, 'a'),
    open ? jsx(BridgeChooser, { wb, job, takes, onDone: onClose }, 'b') : null
  ] })
}

const TAKE_CONTINUATION_CSS = `
.fsh-cont{margin-top:8px;container:fsh-cont/inline-size}
/* w39-p2-video: Extend · Prepend · Fill gap to… in equal columns on the panel's right edge (as the Take actions);
   below 290 px one column. The chooser is a one-column list of takes: whole rows, never a ragged remainder. */
.fsh-cont-row{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.fsh-cont-row>*{flex:1 1 0;min-width:0;box-sizing:border-box}
.fsh-cont-row>.fsh-cont-btn{justify-content:center;padding:0 6px}
@container fsh-cont (max-width:289.98px){.fsh-cont-row>*{flex-basis:100%}}
.fsh-bridge{display:grid;grid-template-columns:minmax(0,1fr);gap:6px;margin-top:8px}
.fsh-bridge>.fsh-cont-btn{justify-content:center}
.fsh-bridge .fw-info-title{margin:0}
.fsh .fsh-cont-btn{font-size:.8125rem}
`

export { BridgeChooser, PlaceWithParent, TAKE_CONTINUATION_CSS, TakeContinuation, bridgeTargets, continuationActions, sameProviderContinuation, continuationTargets, lineageRows, paired as takeOffersContinuation, placeRequest, relationLine, startContinuation };
