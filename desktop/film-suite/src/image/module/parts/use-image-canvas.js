import { HermesMark } from "../../../shared/ui/hermes-mark.js";
import { EmptySurface } from "../../../shared/ui/components/workstation.js";
// Stage F3a: useImageCanvas; preserve call position and hook order.
import { FwIcon } from "../../../shared/ui/icons.js";
import { FwButton } from "../../../shared/ui/primitives/slider.js";
import { useEffect, useState } from "../../../shared/util/react.js";
import { FimKeepToggle, FimKeptBadge, fimAutoName, fimDetailCells, fimDetailRows, fimMissingFiles, fimSpecDiff, fimSpecLine } from "../../components/fim-model-header.js";
import { imageStageState } from "../image-stage-state.js";
import { imageStateLabel } from "../../kept/kept-thumb-limit.js";
import { FwLiveGraphs, FwStepHistory, FwSwapImg, liveOverlayLine, liveSizeLine, useStepHistory } from "../../live-preview/live-poll-ms.js";
import { GlyphSpinner, cn } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";

export function useImageCanvas(ctx) {
  const box1 = (picture, badge, extra) => jsxs('div', { className: cn('fim-rbox', ctx.running && !picture && 'is-running', extra && extra.className), 'data-testid': extra && extra.testid, 'data-hold': extra && extra.hold ? 'true' : undefined, style: extra && extra.style, children: [
    extra && extra.hold
      ? jsx(FwSwapImg, { src: picture ? picture.src : '', holdSrc: extra.hold, alt: badge.alt || 'Picture', onDone: extra.onHoldDone }, 'swap')
      : picture
        ? jsx('img', { src: picture.src, alt: badge.alt || 'Picture', draggable: false }, 'img')
        : jsx(EmptySurface, { skin: 'result', className: 'fim-rbox-empty', children: badge.empty }, 'empty'),
    badge.pill ? jsx('span', { className: 'fim-pill', children: badge.pill }, 'pill') : null,
    badge.kept ? jsx(FimKeptBadge, {}, 'star') : null,
    extra && extra.overlay ? extra.overlay : null
  ] })

  // WP2: the stage centre is the only per-run status; imageStageState decides it.
  const stage = imageStageState({ job: ctx.job, issue: ctx.w.stageIssueText, picture: ctx.stagePicture, live: ctx.liveNow, elapsed: ctx.runningFor })
  const stageBar = stage.total ? jsx('span', { className: 'fw-livebar', 'aria-hidden': 'true', children: jsx('i', { style: { width: `${Math.round(stage.step / stage.total * 100)}%` } }) }, 'b') : null
  const stageRetry = stage.retry === 'generate' ? () => void ctx.w.submitGeneration() : stage.retry ? () => ctx.w.retryStage(stage.retry) : null
  // WP3 T8: an empty stage stays empty (Generate and its shortcut say the rest).
  let stageEmpty = ''
  if (stage.kind === 'queued' || stage.kind === 'running' || stage.kind === 'fetching') stageEmpty = jsxs('span', { className: 'fim-wait', role: 'status', 'data-testid': 'fim-stage-status', 'data-stage': stage.kind, children: [jsx(GlyphSpinner, {}, 's'), jsx('span', { children: stage.text }, 't'), stageBar] })
  else if (stage.kind === 'failed') stageEmpty = jsxs('span', { className: 'fim-fail', role: 'alert', 'data-testid': 'fim-stage-status', 'data-stage': 'failed', children: [jsx('span', { children: stage.text }, 't'), stageRetry ? jsx(FwButton, { variant: 'ghost', 'data-testid': 'fim-stage-retry', onClick: stageRetry, children: 'Retry' }, 'r') : null] })
  else if (ctx.opened && !ctx.openedPicture) stageEmpty = 'Loading…'

  const picStyle = ctx.box.w ? { width: ctx.picW + 'px', height: ctx.picH + 'px', left: Math.round(ctx.picLeft) + 'px', top: Math.round(ctx.picTop) + 'px' } : undefined
  // The live picture is fitted by the take's own size (the preview frame is smaller).
  const liveStyle = (() => {
    if (!ctx.box.w) return undefined
    const sp = (ctx.job && ctx.job.render_spec) || ctx.w.renderSpec
    const lw = Math.max(1, Number(sp.width) || 1024), lh = Math.max(1, Number(sp.height) || 1024)
    const s = Math.max(0.02, Math.min((ctx.box.w - 2 * ctx.inset) / lw, (ctx.box.h - 2 * ctx.inset) / lh))
    return { width: lw * s + 'px', height: lh * s + 'px', left: Math.round((ctx.box.w - lw * s) / 2) + 'px', top: Math.round((ctx.box.h - lh * s) / 2) + 'px' }
  })()
  // R2 results grid: a take of N pictures shows all N; each has its actions
  // on hover/focus; arrow keys move between pictures, Enter opens one.
  const runJobs = ctx.w.runJobs
  const showGrid = ctx.view === 'result' && !ctx.compare && runJobs.length > 1 && ctx.gridMode
  useEffect(() => { if (runJobs.length > 1) ctx.setGridMode(true); ctx.setGridSel(0); ctx.setGridHot(null) }, [runJobs.length > 1 ? runJobs[0].runId : ''])
  // R2d step history: the picture the Info dock describes (grid selection or the canvas picture).
  const stepsPick = showGrid && !ctx.liveTarget ? runJobs[Math.min(ctx.gridSel, runJobs.length - 1)] || null : null
  const stepsJob = ctx.view !== 'result' || ctx.compare || ctx.liveTarget ? '' : showGrid ? (stepsPick && stepsPick.picture ? stepsPick.jobId : '') : ctx.stagePicture && ctx.stageId && (ctx.job ? ctx.done : Boolean(ctx.opened)) ? ctx.stageId : ''
  const steps = useStepHistory({ ownerScope: ctx.w.ownerScope, jobId: stepsJob })
  const stepOverlay = steps.active ? jsxs('div', { className: 'fw-step-ov', 'data-testid': 'fw-step-overlay', 'data-job': stepsJob, 'data-step': steps.frame.step, children: [
    steps.shown ? jsx('img', { className: 'fw-step-img', src: steps.shown.src, alt: steps.label, draggable: false, 'data-testid': 'fw-step-img', 'data-step': steps.shown.step }, 'i') : null,
    jsx('span', { className: 'fw-livecap fw-step-cap', role: 'status', 'data-testid': 'fw-step-label', children: steps.label }, 'l')
  ] }, 'stepov') : null
  const gridLayout = (() => {
    if (!showGrid || !ctx.box.w) return null
    const first = runJobs.find(item => item.spec) || null
    const spec0 = (first && first.spec) || (ctx.job && ctx.job.render_spec) || ctx.w.renderSpec
    const ar = Math.max(0.2, Math.min(5, (spec0.width || 1) / (spec0.height || 1)))
    const gap = 8, pad = ctx.box.w < 700 ? 8 : 20, n = runJobs.length
    let best = { cols: 1, w: 0 }
    for (let cols = 1; cols <= n; cols++) {
      const rows = Math.ceil(n / cols)
      const tw = Math.min((ctx.box.w - 2 * pad - gap * (cols - 1)) / cols, ((ctx.box.h - 2 * pad - gap * (rows - 1)) / rows) * ar)
      if (tw > best.w) best = { cols, w: tw }
    }
    return { cols: best.cols, w: Math.floor(best.w), h: Math.floor(best.w / ar) }
  })()
  const openGridPicture = item => {
    if (!item.picture) return
    ctx.setGridMode(false)
    ctx.openVaryCell({ jobId: item.jobId, prompt: ctx.prompt.trim(), spec: item.spec, picture: item.picture, keptAs: ctx.keptJobs[item.jobId] || '' })
  }
  const [gridKeeping, setGridKeeping] = useState('')
  const keepGridPicture = async item => {
    if (gridKeeping || ctx.keptJobs[item.jobId]) return
    setGridKeeping(item.jobId)
    try { await ctx.keepJob(item.jobId, `${fimAutoName(ctx.prompt)} · ${item.index + 1}`) } catch (error) { ctx.w.setIssue(String((error && error.message) || error)) } finally { setGridKeeping('') }
  }
  const gridKey = event => {
    const tiles = ctx.gridRef.current ? [...ctx.gridRef.current.querySelectorAll('[data-testid="fw-grid-tile"]')] : []
    const at = tiles.indexOf(document.activeElement)
    if (at < 0 || !gridLayout) return
    const move = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: gridLayout.cols, ArrowUp: -gridLayout.cols }[event.key]
    if (move) { event.preventDefault(); const next = tiles[Math.max(0, Math.min(tiles.length - 1, at + move))]; if (next) next.focus() }
    else if (event.key === 'Enter' && event.target === tiles[at]) { event.preventDefault(); openGridPicture(runJobs[at]) }
  }
  const gridBody = showGrid
    ? jsx('div', { ref: ctx.gridRef, className: 'fw-grid', role: 'grid', 'aria-label': `Take · ${runJobs.length} pictures`, 'data-testid': 'fw-grid', 'data-cols': gridLayout ? gridLayout.cols : 0, onKeyDown: gridKey,
        onPointerLeave: () => ctx.setGridHot(ctx.gridRef.current && ctx.gridRef.current.contains(document.activeElement) ? ctx.gridSel : null),
        onBlur: event => { if (!event.currentTarget.contains(event.relatedTarget)) ctx.setGridHot(null) },
        style: gridLayout ? { gridTemplateColumns: `repeat(${gridLayout.cols}, ${gridLayout.w}px)` } : undefined,
        children: runJobs.map((item, i) => {
          const kept = ctx.keptJobs[item.jobId] || ''
          const label = `Picture ${i + 1} of ${runJobs.length}`
          const keepWord = gridLayout && gridLayout.w >= 280
          return jsxs('div', { className: cn('fw-gtile', kept && 'is-kept', i === ctx.gridSel && 'is-sel', i === ctx.gridHot && 'is-act'), role: 'gridcell', tabIndex: i === ctx.gridSel ? 0 : -1, 'aria-selected': i === ctx.gridSel ? 'true' : 'false', 'data-testid': 'fw-grid-tile', 'data-job': item.jobId, 'data-state': item.picture ? 'done' : item.failed ? 'failed' : 'running', 'aria-label': `${label}${item.seed != null ? ` · seed ${item.seed}` : ''}${kept ? ', kept' : ''}`,
            style: gridLayout ? { width: gridLayout.w + 'px', height: gridLayout.h + 'px' } : undefined,
            onPointerMove: () => { if (ctx.gridHot !== i) ctx.setGridHot(i) },
            onFocus: () => { ctx.setGridSel(i); ctx.setGridHot(i) },
            onClick: () => ctx.setGridSel(i),
            onDoubleClick: () => openGridPicture(item),
            title: item.seed != null ? `Seed ${item.seed}` : undefined,
            children: [
              item.picture
                ? (ctx.holdOf(item.jobId) ? jsx(FwSwapImg, { src: item.picture.src, holdSrc: ctx.holdOf(item.jobId), alt: label, onDone: ctx.holdDone(item.jobId) }, 'i') : jsx('img', { src: item.picture.src, alt: label, draggable: false }, 'i'))
                : item.jobId === ctx.liveTarget && ctx.liveSrc
                  ? jsx('img', { key: 'live', className: 'fw-live-img', src: ctx.liveSrc, alt: `${label}, live`, draggable: false, 'data-testid': 'fw-grid-live' }, 'l')
                  : ctx.holdOf(item.jobId) && !item.failed
                    ? jsx(FwSwapImg, { src: '', holdSrc: ctx.holdOf(item.jobId), alt: label }, 'i')
                  // WP2: a tile waits with a spinner; the run's status lives on the stage centre only.
                  : jsx('span', { className: 'fw-gtile-wait', children: item.failed ? 'Failed' : jsxs('span', { className: 'fim-wait', title: imageStateLabel(item.state || 'queued'), children: [jsx(GlyphSpinner, {}, 's'), jsx('span', { children: label }, 't')] }) }, 'w'),
              !item.picture && item.jobId === ctx.liveTarget && ctx.liveNow && liveOverlayLine(ctx.liveNow) ? jsx('span', { className: 'fw-gtile-live', children: liveOverlayLine(ctx.liveNow) }, 'll') : null,
              stepOverlay && item.jobId === stepsJob ? stepOverlay : null,
              jsx('span', { className: 'fw-gtile-n', 'aria-hidden': 'true', children: String(i + 1) }, 'n'),
              kept ? jsx(FimKeptBadge, {}, 'k') : null,
              item.picture
                ? jsxs('div', { className: 'fw-gtile-acts', role: 'group', 'aria-label': `${label} actions`, children: [
                    // Lane w14-img item 4 (IMG-066, owner decision 3): a Temporary / Saved toggle (Lightroom flag), not a "Kept" word.
                    jsx(FwButton, { icon: 'star', 'data-testid': 'fw-grid-keep', 'aria-pressed': Boolean(kept), 'aria-label': kept ? 'Saved' : 'Temporary', disabled: Boolean(gridKeeping), title: kept ? `Saved in the project as “${kept}”` : 'Temporary · save in the project', onClick: () => void keepGridPicture(item), children: keepWord ? (kept ? 'Saved' : 'Temporary') : undefined }, 'k'),
                    jsx(FwButton, { icon: 'restore', 'data-testid': 'fw-grid-restore', title: 'Put this picture’s prompt, seed and settings back into the controls', 'aria-label': 'Use these settings', onClick: () => ctx.restoreSettings({ prompt: ctx.prompt.trim(), render_spec: item.spec }, label.toLowerCase()) }, 'r'),
                    jsx(FwButton, { icon: 'vary', 'data-testid': 'fw-grid-vary', title: 'Vary one setting of this picture', 'aria-label': 'Vary', onClick: () => { ctx.restoreSettings({ prompt: ctx.prompt.trim(), render_spec: item.spec }, label.toLowerCase()); ctx.setView('vary'); ctx.setCompare(null) } }, 'v'),
                    jsx(FwButton, { icon: 'fit', 'data-testid': 'fw-grid-open', title: 'Open this picture on the canvas (Enter)', 'aria-label': 'Open', onClick: () => openGridPicture(item) }, 'o')
                  ] }, 'a')
                : null
            ]
          }, item.jobId)
        }) }, 'grid')
    : null
  const canvasBody = ctx.view === 'edit'
    ? jsxs('div', { className: 'fw-edit-wrap', children: [ctx.editStage || ctx.editEmpty, ctx.objectLine] }, 'editwrap')
    : ctx.view === 'vary'
      ? (ctx.catalog
          ? null
          : jsx(EmptySurface, { skin: 'edit', className: 'fw-later', children: ctx.catalogIssue || 'Loading…' }, 'wait'))
      // Lane compare: Compare (two-up / wipe slider) and Survey (N-up), image/compare/.
      : ctx.cmpSurface.view
        ? ctx.cmpSurface.view
        : gridBody || (ctx.running && !ctx.stagePicture && (ctx.liveSrc || ctx.liveNow || ctx.liveWhyText)
          ? jsxs('div', { className: 'fim-rbox fw-pic fw-live', 'data-testid': 'image-result', 'data-live': ctx.liveSrc ? 'picture' : 'steps', style: liveStyle, children: [
              ctx.liveSrc
                ? jsx('img', { key: ctx.liveNow.img_rev, className: 'fw-live-img', src: ctx.liveSrc, alt: 'Live picture of the take being made', draggable: false, 'data-testid': 'fw-live-img', 'data-rev': ctx.liveNow.img_rev }, 'img-' + ctx.liveNow.img_rev)
                : ctx.holdOf(ctx.liveTarget)
                  ? jsx('img', { className: 'fw-hold-img', src: ctx.holdOf(ctx.liveTarget), alt: 'Last step of the take', draggable: false, 'data-testid': 'fw-hold-img' }, 'hold')
                  // The live caption below is this run's one status line; the empty surface only spins.
                  : jsx(EmptySurface, { skin: 'result', className: 'fim-rbox-empty', children: stage.kind === 'failed' ? stageEmpty : jsx(GlyphSpinner, {}) }, 'empty'),
              // lane p7-jobs (IMG-119): the caption is never an empty dark box: a run whose state is not read yet
              // (no step, no stage text) still names itself "Running · m:ss".
              // A failed run says why on the surface above, so it has no caption at all.
              stage.kind === 'failed' ? null : jsxs('div', { className: 'fw-livecap', role: 'status', 'data-testid': 'fw-live-line', children: [
                // w31-fix4 item 0 (IMG-217): a run Hermes sent directly names its origin on the same running line a hand run uses.
                ctx.w.isHermesJob && ctx.w.isHermesJob(ctx.jobId) ? jsxs('span', { className: 'fw-livecap-by', 'data-testid': 'fw-live-by', title: 'Sent by Hermes', children: [jsx(HermesMark, { decorative: true }, 'm'), 'Hermes'] }, 'by') : null,
                jsx('span', { className: 'fw-livecap-t', children: stage.text || `Running${ctx.runningFor ? ` · ${ctx.runningFor}` : ''}` }, 't'),
                ctx.liveNow && Number.isInteger(ctx.liveNow.step) && ctx.liveNow.total ? jsx('span', { className: 'fw-livebar', 'aria-hidden': 'true', children: jsx('i', { style: { width: `${Math.round(ctx.liveNow.step / ctx.liveNow.total * 100)}%` } }) }, 'b') : null
              ] }, 'cap'),
              ctx.liveWhyText ? jsx('p', { className: 'fw-live-why', 'data-testid': 'fw-live-why', children: ctx.liveWhyText }, 'why') : null
            ] }, 'live')
          : box1(ctx.stagePicture, { alt: ctx.stagePrompt, kept: Boolean(ctx.stageKeptAs), empty: stageEmpty, pill: ctx.stageBack ? 'Cancelled' : '' /* w35-ui item 15: the stopped run, quiet over the picture brought back */ }, { testid: 'image-result', className: 'fw-pic', style: picStyle, hold: ctx.job && ctx.stageId === ctx.jobId && stage.kind !== 'failed' ? ctx.holdOf(ctx.jobId) : '', onHoldDone: ctx.holdDone(ctx.jobId), overlay: stepOverlay }))

  const capWord = ctx.opened && !ctx.job ? ctx.opened.label : ''
  const capDiff = ctx.stagePicture && (ctx.opened || ctx.done) ? fimSpecDiff(ctx.stageSpec, ctx.currentSpec) || [] : []
  // WP10 A1: the bar under the picture is always there in the result view, one
  // fixed row, so idle -> live preview -> finished never moves the stage. The
  // picture actions keep their place and are disabled until they apply; Clear
  // sits last behind a divider and is marked destructive.
  // Item 19: one Close for whatever is on the canvas (a take or an opened picture).
  // It is not destructive: the picture stays in Recent and Media, prompt and settings stay.
  const canClear = Boolean((ctx.job && !ctx.running) || (ctx.opened && !ctx.job))
  const clearBar = [
    jsx('span', { className: 'fw-cap-sep', 'aria-hidden': 'true' }, 'sep'),
    jsx(FwButton, { variant: 'ghost', icon: 'x', className: 'fw-cap-clear', 'data-testid': 'fim-clear', disabled: !canClear, disabledReason: canClear ? '' : ctx.job && ctx.running ? 'Close · The picture is still running' : 'Close · No picture open', onClick: ctx.startFresh, title: 'Close picture', children: 'Close' }, 'clear')
  ]
  // Item 17: the full view shows the picture alone on the plugin page (zoom and pan stay); Esc returns.
  const largeOk = Boolean(ctx.stagePicture && !ctx.compare && (ctx.job ? ctx.done : ctx.opened))
  const sumParts = []
  if (capWord) sumParts.push(jsx('b', { children: capWord }, 'b'))
  if (capDiff.length) sumParts.push(jsx('span', { 'data-testid': 'fim-differs', title: `Made with ${capDiff.join(' · ')}`, children: 'Settings differ' }, 'd'))
  if (ctx.stagePicture && ctx.stagePicture.width && !(ctx.stageSpec && ctx.stageSpec.width === ctx.stagePicture.width && ctx.stageSpec.height === ctx.stagePicture.height)) sumParts.push(`picture ${ctx.stagePicture.width} × ${ctx.stagePicture.height}`)
  const caption = ctx.view === 'result' && showGrid
    ? jsxs('div', { className: 'fw-cap fim-caption', 'data-testid': 'fim-caption', 'data-grid': 'true', children: [
        jsxs('span', { className: 'fim-sum', title: ctx.stagePrompt, children: [
          // WP3 T5: seeds and kept count only; each tile shows its own seed on hover.
          // Lane w14-img item 4 (IMG-066): the info follows the selected picture (Lightroom: metadata of the selected cell).
          (pick => pick ? jsx('span', { 'data-testid': 'fim-grid-pick', children: `Picture ${Math.min(ctx.gridSel, runJobs.length - 1) + 1} · seed ${pick.spec && Number.isSafeInteger(pick.spec.seed) ? pick.spec.seed : pick.seed} of ` /* w39-p2-green3 (IMG-066 + w39-p2-wins b8f32734): the word seed once, naming the SELECTED picture's seed; the run's range follows bare */ }, 'p') : null)(runJobs[Math.min(ctx.gridSel, runJobs.length - 1)]),
          jsx('b', { children: `${runJobs[0].seed}–${runJobs[runJobs.length - 1].seed}` }, 'b'),
          (n => (n ? ` · ${n} kept` : ''))(runJobs.filter(item => ctx.keptJobs[item.jobId]).length)
        ] }, 'sum'),
        (done => jsx(FwButton, { variant: 'ghost', icon: 'grid', 'data-testid': 'fim-survey-open', disabled: done.length < 2 || done.length > 12, title: 'Survey: the finished pictures side by side', onClick: () => ctx.cmpSurface.startSurveyIds(done.map(item => item.jobId)), children: 'Survey' }, 'survey'))(runJobs.filter(item => item.picture)),
        ...clearBar
      ] }, 'cap')
    : ctx.view === 'result'
    ? jsxs('div', { className: 'fw-cap fim-caption', 'data-testid': 'fim-caption', children: [
        runJobs.length > 1 && !ctx.gridMode ? jsx(FwButton, { variant: 'ghost', icon: 'image', 'data-testid': 'fim-back-to-grid', title: 'Back to all pictures of this take', onClick: () => { ctx.setGridMode(true); ctx.setCompare(null) }, children: `All ${runJobs.length}` }, 'grid') : null,
        // T3: no state word (the stage says it) and no "matches the controls":
        // the caption speaks only when the shown picture's settings differ.
        jsxs('span', { className: cn('fim-sum select-text', !sumParts.length && !ctx.compare && 'is-empty'), title: ctx.stagePrompt, children: [
          ctx.cmpSurface.compareOpen ? jsx('b', { 'data-testid': 'fim-compare-sum', children: 'Compare' }, 'cv') : null,
          ctx.cmpSurface.surveyOpen ? jsx('b', { 'data-testid': 'fim-survey-sum', children: `Survey · ${ctx.cmpSurface.surveyCount} pictures` }, 'sv') : null,
          ...(ctx.cmpSurface.surveyOpen || ctx.cmpSurface.compareOpen ? [] : sumParts.flatMap((part, i) => (i ? [' · ', part] : [part])))
        ] }, 'sum'),
        capDiff.length && !ctx.compare ? jsx(FwButton, { variant: 'ghost', icon: 'restore', 'data-testid': 'fim-caption-restore', title: 'Put this picture’s prompt, seed, sampling and LoRAs back into the controls', onClick: ctx.restoreStage, children: 'Use these settings' }, 'restore') : null,
        // Compare / Survey: Keep, Use in Shoot and Full view would act on A only; they return with the single picture.
        ctx.cmpSurface.view ? null : jsx(FimKeepToggle, { keptAs: ctx.stagePicture ? ctx.stageKeptAs : '', busy: ctx.keeping, disabled: !(ctx.stagePicture && ctx.job && ctx.done), onKeep: () => ctx.keepResult(fimAutoName(ctx.stageTitle || ctx.stagePrompt)) }, 'keep'),
        ctx.cmpSurface.view ? null : jsx(FwButton, { variant: 'ghost', icon: 'fit', 'data-testid': 'fim-open-large', 'aria-label': 'Full view', disabled: !largeOk, disabledReason: largeOk ? '' : !ctx.stagePicture ? 'Full view · No picture open' : ctx.compare ? 'Full view · Compare is open' : 'Full view · The picture is not finished', title: 'Full view (Shift+F)', onClick: event => { if (ctx.viewerRef.current) ctx.viewerRef.current.open(event.currentTarget) }, children: 'Full view' }, 'large'),
        ctx.opened && !ctx.job ? jsx(FwButton, { variant: 'ghost', title: 'The next Generate builds on this kept picture', onClick: () => ctx.continueFrom(ctx.opened), children: 'Continue from this' }, 'cont') : null,
        ...(ctx.cmpSurface.bar || []),
        ctx.cmpSurface.compareOpen ? jsx(FwButton, { variant: 'ghost', icon: 'x', 'data-testid': 'fim-close-compare', title: 'Close compare (Esc)', onClick: () => ctx.setCompare(null), children: 'Close compare' }, 'cc') : null,
        ctx.cmpSurface.surveyOpen ? jsx(FwButton, { variant: 'ghost', icon: 'x', 'data-testid': 'fim-close-survey', title: 'Close survey (Esc)', onClick: ctx.cmpSurface.closeSurvey, children: 'Close survey' }, 'cs') : null,
        // While comparing, Close compare / Close survey (Esc) is the one way out; the picture's Close returns with it.
        ...(ctx.cmpSurface.view ? [] : clearBar),
      ] }, 'cap')
    : null

  // --- inspector History tab (Create): the picture's settings, then the session's takes ---------------
  // (G1: the kept pictures live in the Media column, Bin "Kept"; no Kept tab here.)
  // On the results grid the dock describes the selected picture and says which.
  const gridPick = showGrid && !ctx.liveTarget ? runJobs[Math.min(ctx.gridSel, runJobs.length - 1)] || null : null
  const gridPickSpec = gridPick ? gridPick.spec || null : null
  const gridPickTitle = gridPick ? `Picture ${gridPick.index != null ? gridPick.index + 1 : runJobs.indexOf(gridPick) + 1} of ${runJobs.length}${gridPick.seed != null ? ` · seed ${gridPick.seed}` : ''}` : ''
  const gridPickDiff = gridPickSpec ? fimSpecDiff(gridPickSpec, ctx.currentSpec) : null
  const gridPickNoop = Boolean(gridPickDiff && !gridPickDiff.length && ctx.manualEdit && ctx.prompt.trim() === ctx.effectivePrompt.trim())
  const infoPanel = jsx('div', { className: 'fw-dbody', 'data-testid': 'fw-info', children: ctx.liveTarget ? [
    jsx('p', { className: 'fw-faint fw-num-t', 'data-testid': 'fw-info-live', children: liveSizeLine(ctx.liveNow, (ctx.job && ctx.job.render_spec) || ctx.w.renderSpec) || 'Waiting for the first step…' }, 'l'),
    jsx(FwLiveGraphs, { live: ctx.liveNow }, 'g'),
    ctx.liveWhyText ? jsx('p', { className: 'fw-faint', children: ctx.liveWhyText }, 'w') : null
  ] : gridPick ? [
    jsx('p', { className: 'fw-info-title', 'data-testid': 'fw-info-title', children: gridPickTitle }, 'h'),
    jsx('dl', { className: 'fw-meta select-text', children: fimDetailCells(fimDetailRows(gridPickSpec, fimMissingFiles(gridPickSpec, ctx.w.specV2, ctx.w.liveFiles))) }, 'kv'),
    jsx('p', { className: 'fw-prompt-read select-text', 'data-testid': 'fw-info-prompt', children: ctx.prompt.trim() || '—' }, 'p'),
    !gridPickSpec || gridPickNoop ? null
      : jsx(FwButton, { className: 'fw-btn-block', 'data-testid': 'fim-restore', icon: 'restore', title: `Put the prompt, seed, sampling and LoRAs of ${gridPickTitle.toLowerCase()} back into the controls`, onClick: () => ctx.restoreSettings({ prompt: ctx.prompt.trim(), render_spec: gridPickSpec }, gridPickTitle.split(' · ')[0].toLowerCase()), children: 'Use these settings' }, 'restore'),
    stepsJob ? jsx(FwStepHistory, { steps, jobId: stepsJob }, 'steps') : null
  ] : ctx.stagePicture ? [
    jsx('dl', { className: 'fw-meta select-text', children: fimDetailCells(fimDetailRows(ctx.stageSpec, fimMissingFiles(ctx.stageSpec, ctx.w.specV2, ctx.w.liveFiles))) }, 'kv'),
    jsx('p', { className: 'fw-prompt-read select-text', 'data-testid': 'fw-info-prompt', children: ctx.stagePrompt || '—' }, 'p'),
    ctx.restoreIsNoop
      ? null
      : jsx(FwButton, { className: 'fw-btn-block', 'data-testid': 'fim-restore', icon: 'restore', title: 'Put this picture’s prompt, seed, sampling and LoRAs back into the controls', onClick: ctx.restoreStage, children: 'Use these settings' }, 'restore'),
    stepsJob ? jsx(FwStepHistory, { steps, jobId: stepsJob }, 'steps') : null
  ] : null })
  const historyPanel = jsx('div', { className: 'fw-dbody', 'data-testid': 'fw-history', children: ctx.job || ctx.sessionTakes.length
    ? jsx('ul', { className: 'fw-hist', children: [
        ctx.job && !ctx.sessionTakes.some(cell => cell.jobId === ctx.jobId) ? jsxs('li', { 'aria-current': !ctx.compare && ctx.stageId === ctx.jobId ? 'true' : undefined, 'data-testid': 'fw-history-row', 'data-job': ctx.jobId, children: [
          jsx(FwIcon, { name: 'image' }, 'i'), jsx('span', { className: 'fw-grow', title: ctx.stagePrompt, children: `Generate · ${fimAutoName(ctx.prompt)}` }, 'l'), jsx('span', { className: 'fw-faint', children: imageStateLabel(ctx.job.state) }, 's')
        ] }, 'main') : null,
        ...ctx.sessionTakes.map(cell => jsx('li', { 'data-testid': 'fw-history-row', 'data-job': cell.jobId, 'aria-current': (ctx.compare && ctx.compare.key === cell.jobId) || (!ctx.compare && cell.jobId === ctx.stageId) ? 'true' : undefined, children: jsxs('button', { type: 'button', className: 'fw-hist-btn', disabled: cell.state !== 'done' || !cell.picture || cell.jobId === ctx.stageId, title: `${cell.label} — ${ctx.stagePicture && ctx.view !== 'edit' ? 'compare' : 'open'}`, onClick: () => ctx.pickTake({ kind: 'cell', cell }), children: [
          cell.picture ? jsx('img', { className: 'fw-hist-th', src: cell.picture.src, alt: '', draggable: false }, 'i') : jsx(FwIcon, { name: 'vary' }, 'i'),
          jsx('span', { className: 'fw-grow', children: `Take · ${cell.label}` }, 'l'),
          ctx.cellKept(cell) ? jsx(FwIcon, { name: 'star', className: 'is-kept' }, 'k') : null,
          jsx('span', { className: 'fw-faint', children: cell.state === 'done' ? 'Done' : cell.state === 'running' ? 'Running' : cell.state === 'queued' ? 'Waiting' : cell.state === 'failed' ? 'Failed' : cell.state }, 's')
        ] }) }, cell.jobId))
      ] })
    : jsx('p', { className: 'fw-faint', children: 'No takes' }) })
  return {
  showGrid, steps, canvasBody, caption,
  infoPanel, historyPanel
  };
}
