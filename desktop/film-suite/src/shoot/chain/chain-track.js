// The keyframe track as the chain's mark track (lane w9-chain-ui, w9-chain-spec.md §5): the guide's frames
// as the track's background (one small /media/frame thumbnail per second tick, cached per guide sha and
// frame), the end slots of a first_last step, and the selected mark's inspector line: label (rename_mark),
// frame (move_mark), its picture (Still or Refined) with Refine in Image / Use still, Remove.
import { rest } from "../../shared/api/runtime.js";
import { FwButton } from "../../shared/ui/primitives/slider.js";
import { FwIcon } from "../../shared/ui/icons.js";
import { FPS } from "../../shared/util/constants.js";
import { formatFrameTimecode } from "../continuation/format-frame-timecode.js";
// Lane p6-vid (VID-091): SMPTE, the one time notation of the Video page.
const frameLabel = frame => formatFrameTimecode(frame, FPS)
import { useEffect, useState } from "../../shared/util/react.js";
import { cn } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";
import { toGuide } from "./use-shot-chain.js";
import { requestContext } from "../../project/context/request-context.js";

const THUMB_W = 96
const thumbs = new Map() // `${sha}:${frame}` -> Promise<data_url | ''>

function guideThumb(guide, frame, roots) {
  const key = `${guide.sha256}:${frame}`
  if (!thumbs.has(key)) {
    thumbs.set(key, rest('/media/frame', { method: 'POST', body: { path: guide.path, frame, fps: Number(guide.fps) || FPS, width: THUMB_W, ...requestContext(roots) }, timeoutMs: 30_000 })
      .then(out => (out && typeof out.data_url === 'string' ? out.data_url : ''))
      .catch(() => ''))
  }
  return thumbs.get(key)
}

/** The guide's frames behind the marks: one thumbnail per second tick of the shot, in guide frames. */
function ChainStrip({ chain, inset, laneW, maxFrame }) {
  const guide = chain.guide
  const ticks = []
  for (let f = 0; f <= maxFrame; f += FPS) ticks.push(f)
  const key = `${guide.sha256}|${ticks.length}`
  const [urls, setUrls] = useState({})
  useEffect(() => {
    let live = true
    for (const f of ticks) {
      const g = Math.min(Math.max(0, (Number(guide.frames) || 1) - 1), toGuide(f, guide))
      void guideThumb(guide, g, chain.approvedRoots).then(url => { if (live && url) setUrls(cur => (cur[f] === url ? cur : { ...cur, [f]: url })) })
    }
    return () => { live = false }
  }, [key])
  const cellW = ticks.length ? laneW / ticks.length : laneW
  return jsx('div', { className: 'fsh-kf-strip', 'data-testid': 'fsh-chain-strip', 'data-guide': guide.sha256, 'aria-hidden': 'true', style: { left: `${inset}px`, width: `${laneW}px` },
    children: ticks.map((f, i) => jsx('span', { className: 'fsh-kf-sf', 'data-testid': 'fsh-chain-sf', 'data-frame': f, style: { left: `${Math.round(i * cellW)}px`, width: `${Math.ceil(cellW)}px` },
      children: urls[f] ? jsx('img', { src: urls[f], alt: '', draggable: false }) : null }, f)) })
}

/** first_last steps take a picture only at the two ends: the free ones are offered as slots. */
function chainSlots({ chain, rows, maxFrame, geo, inset, laneW, placeOf }) {
  if (chain.placement !== 'first_last' || rows.length >= chain.max) return []
  return [0, maxFrame].filter(f => !rows.some(r => Number(r.frame) === f)).map(f => jsx('button', {
    type: 'button', className: 'fsh-kf-slot fw-b', 'data-testid': 'fsh-kf-slot', 'data-frame': f,
    style: { left: `${f === 0 ? inset : inset + laneW - geo.picW}px`, width: `${geo.picW}px` },
    'aria-label': `Add a mark at ${placeOf(f)}`, title: `Add a mark at ${placeOf(f)}: its still is pulled from the guide`,
    onClick: () => void chain.ops.add(f), children: jsx(FwIcon, { name: 'plus' }) }, 'end' + f))
}

/** The selected mark: label, frame, picture and its actions. */
function ChainInspector({ chain, row, maxFrame, onRemove }) {
  const mk = row.mark
  const [label, setLabel] = useState(mk.label)
  const [frame, setFrame] = useState(String(row.frame))
  useEffect(() => { setLabel(mk.label) }, [mk.mark_id, mk.label])
  useEffect(() => { setFrame(String(row.frame)) }, [mk.mark_id, row.frame])
  const pic = mk.picture
  const refined = Boolean(pic && pic.kind === 'refined')
  const commitLabel = () => { const next = label.trim(); if (next && next !== mk.label) void chain.ops.rename(mk.mark_id, next); else setLabel(mk.label) }
  const commitFrame = () => { const n = Math.max(0, Math.min(maxFrame, Math.round(Number(frame)))); if (Number.isFinite(n) && n !== row.frame) void chain.ops.move(mk.mark_id, n); else setFrame(String(row.frame)) }
  const enter = commit => event => { if (event.key === 'Enter') { event.preventDefault(); commit() } else if (event.key === 'Escape') { setLabel(mk.label); setFrame(String(row.frame)) } }
  return jsxs('div', { className: 'fsh-kf-insp', 'data-testid': 'fsh-kf-chosen', 'data-mark': mk.mark_id, children: [
    jsx('input', { type: 'text', className: 'fw-input fsh-ch-label', 'data-testid': 'fsh-chain-label', 'aria-label': 'Mark name', title: 'Mark name (Enter keeps it)', value: label, maxLength: 80, onChange: event => setLabel(event.target.value), onBlur: commitLabel, onKeyDown: enter(commitLabel) }, 'l'),
    jsxs('label', { className: 'fsh-kf-tc', children: [
      jsx('span', { children: 'Frame' }, 'l'),
      jsx('input', { type: 'number', className: 'fw-input', min: 0, max: maxFrame, step: 1, value: frame, 'aria-label': `Mark ${mk.label} position in frames`, title: `0 to ${maxFrame} at ${FPS} fps (Enter moves it)`, onChange: event => setFrame(event.target.value), onBlur: commitFrame, onKeyDown: enter(commitFrame) }, 'i'),
      jsx('span', { 'data-testid': 'fsh-kf-tc', children: frameLabel(row.frame) }, 't')
    ] }, 'tc'),
    jsx('span', { className: cn('fsh-ch-kind', refined && 'is-refined'), 'data-testid': 'fsh-chain-kind', title: pic ? pic.path : 'The still is pulled when the mark is placed', children: pic ? (refined ? 'Refined' : 'Still') : 'No picture' }, 'k'),
    row.stale && row.stale.picture_stale ? jsx('span', { className: 'fsh-ch-stale', 'data-testid': 'fsh-chain-stale', title: row.stale.why || '', children: 'Stale' }, 's') : null,
    jsxs('span', { className: 'fsh-kf-iacts', children: [
      jsx(FwButton, { variant: 'secondary', icon: 'image', 'data-testid': 'fsh-chain-refine', disabled: !mk.still || Boolean(chain.busy), title: 'Refine in Image: the still goes in as the reference; the picture you keep there comes back to this mark', onClick: () => chain.ops.refine(mk.mark_id), children: 'Refine in Image' }, 'r'),
      refined ? jsx(FwButton, { variant: 'ghost', icon: 'restore', 'data-testid': 'fsh-chain-unbind', disabled: Boolean(chain.busy), title: 'Use the still from the guide again (the refined picture stays in Media)', onClick: () => void chain.ops.unbind(mk.mark_id), children: 'Use still' }, 'u') : null,
      jsx(FwButton, { variant: 'secondary', icon: 'x', 'data-testid': 'fsh-kf-remove', 'aria-label': `Remove mark ${mk.label}`, title: `Remove mark ${mk.label} (Delete)`, disabled: Boolean(chain.busy), disabledReason: chain.busy ? 'Remove · The chain is working' : '', onClick: onRemove, children: 'Remove' }, 'x')
    ] }, 'a')
  ] }, 'insp')
}

const CHAIN_TRACK_CSS = `
.fsh-kf-strip{position:absolute;top:0;bottom:0;overflow:hidden;pointer-events:none;z-index:0}
.fsh-kf-sf{position:absolute;top:0;bottom:0;overflow:hidden;border-right:1px solid var(--kf-line,var(--fw-line));background:var(--fw-track,transparent)}
.fsh-kf-sf img{display:block;width:100%;height:100%;object-fit:cover;opacity:.55}
.fsh-kf-badge{position:absolute;top:1px;right:1px;padding:0 4px;font-size:var(--fw-fs-sm,.6875rem);line-height:1rem;font-weight:600;background:var(--ui-bg-sidebar,var(--fw-s0));color:var(--ui-text-primary,var(--fw-t1));border-left:2px solid var(--fw-warn,#c90)}
.fsh-kf-badge.is-ok{border-left-color:var(--fw-ok,#3a8)}
.fsh-kf-insp.is-empty{min-height:var(--fw-ctl-h,1.75rem)}
.fsh-ch-label{width:9rem;min-height:var(--fw-ctl-h,1.75rem)}
.fsh-ch-kind{font-size:var(--fw-fs,.75rem);color:var(--fw-t1)}
.fsh-ch-kind.is-refined{font-weight:600}
.fsh-ch-stale{font-size:var(--fw-fs,.75rem);font-weight:600;color:var(--fw-t1);padding:0 4px;border-left:2px solid var(--fw-warn,#c90)}
`

export { CHAIN_TRACK_CSS, ChainInspector, ChainStrip, chainSlots };
