// The Continuo bar (Etappe 1 · Rahmen R2, board E1v3-r2b): our own bar at the bottom of the
// suite, the same in the full page, in its own tab and in the ~496 px split tile.
// Left: the project switcher. Middle: Start + the pages. Right: the jobs (every kind) and
// their popover with one GPU line. Narrow: icons only, except the current page.
import { FilmSuiteJobRow, copyJobError, filmSuiteFirstSeen, jobDisplayLabel, jobRunName, sortJobs } from "../jobs/film-suite-path.js";
import { rest } from "../../shared/api/runtime.js";
import { pickPaths } from "../../shared/util/paths/is-url.js";
import { musicProjectRef } from "../../project/context/project-state-keys.js";
import { $shootTakeLabels } from "../../shared/api/state.js";
import { FRAME_ICONS, FRAME_PAGES } from "./frame-pages.js";
import { JOB_NAME_CSS, JobName } from "./job-name.js";
import { requestFieldFocus } from "../../shared/jobs/job-state.js";
import { $frameDismissed, $jobRemedyRequest, clock, dismissFailedJobs, gpuLine, kindEstimateMs, notDismissedHere, useClock, useGpu } from "./frame-jobs.js";
import { totalMs } from "./job-estimate.js";
import { imageOwnerScope } from "../../image/builder-model/status-poll-limit.js";
import { Spinner } from "../../shared/ui/components/workstation.js";
import { FW_TOKENS } from "../../shared/ui/theme.js";
import { FwIcon } from "../../shared/ui/icons.js";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "../../shared/util/react.js";
import { cn, Tip, useValue } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";
import { PROJECT_MENU_CSS, ProjectMenu, ProjectSettingsSheet } from "../../project/settings/project-menu.js";

// Below this bar width only the current page keeps its label (board: 496 px split tile).
// lane p5d-frm: 800 (the width sweep measured the full bar scrolling at 736 and 776 px).
const FRAME_COMPACT_PX = 800
// Below this bar width the current page is its marked icon too (name in its label and tooltip), so the jobs status
// (elapsed, +waiting, failed glyph + count) always fits: split tiles narrower than the board's 496 px (maintainer review).
const FRAME_TIGHT_PX = 460
const FRAME_DISMISSABLE = job => job.state === 'failed' || job.state === 'cancelled' || job.state === 'refused'
const clearLabel = jobs => { const c = jobs.some(j => j.state === 'cancelled'), f = jobs.some(j => j.state !== 'cancelled'); return c && f ? 'Clear failed and cancelled' : c ? 'Clear cancelled' : 'Clear failed' }
const FRAME_JOB_MODULE = { image: 'Image', shoot: 'Video', music: 'Audio', export: 'Export', timeline: 'Cut', voice: 'Voice' }

function FrameIcon({ name }) {
  return jsx('svg', { className: 'fsb-ic', viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false', dangerouslySetInnerHTML: { __html: FRAME_ICONS[name] || '' } })
}

// One summary of every job: the running one by name, its elapsed time and (when measured
// runs of its kind exist) the estimate; the waiting count; failures.
function jobsSummary(jobs, now) {
  // VID-211: a take whose cancel is being settled will be cancelled; it is counted neither running nor waiting.
  const running = jobs.filter(j => j.state === 'running' && !j.resentBy && !j.cancelPending)
  const waiting = jobs.filter(j => j.state === 'queued' && !j.resentBy && !j.cancelPending).length
  const failed = jobs.filter(j => j.state === 'failed' && !j.resentBy && !j.interrupted).length // w25-imgfix: an interrupted job is never red
  // Start of a run: the ledger's start, else when this window first saw it (the clock its row shows).
  const startOf = j => { if (j.startedAt) return j.startedAt; if (!filmSuiteFirstSeen.has(j.jobId)) filmSuiteFirstSeen.set(j.jobId, now); return filmSuiteFirstSeen.get(j.jobId) }
  const lead = running.slice().sort((a, b) => startOf(a) - startOf(b))[0] || null
  const since = lead ? startOf(lead) : null
  // w24-rest (Deliver QC d): a job with progress is timed by its own pace, as its Render queue row ('about m:ss left').
  const est = lead ? totalMs(now - since, lead.progress, kindEstimateMs(jobs, lead.module)) : null
  return { running: running.length, waiting, failed, lead, elapsed: lead ? clock(now - since) : '', estimate: est ? clock(est) : '' }
}

function JobsPopover({ jobs, sources, query, now, onClose, onCancel, canStop, anchorRef, onDismiss, onRemedy }) {
  const ref = useRef(null)
  const gpu = useGpu(true)
  const lines = gpuLine(gpu.data)
  useEffect(() => {
    const onKey = event => { if (event.key === 'Escape') { event.stopPropagation(); onClose(true) } }
    // lane p12-shl: the click's path, not its target: the bar re-renders on open and the clicked failed glyph (496 px)
    // was a detached node by the time this ran, so the popover closed on the click that opened it (measured).
    const onDown = event => { const node = ref.current; const path = typeof event.composedPath === 'function' ? event.composedPath() : [event.target]
      if (!node || path.includes(node) || (anchorRef.current && path.includes(anchorRef.current)) || node.contains(event.target) || (anchorRef.current && anchorRef.current.contains(event.target))) return; onClose(false) }
    document.addEventListener('keydown', onKey, true)
    // Closed by a click outside once it has landed (a close on pointerdown re-rendered the bar under the
    // pointer and swallowed the click on a page tab in the 496 tile, measured).
    document.addEventListener('click', onDown)
    return () => { document.removeEventListener('keydown', onKey, true); document.removeEventListener('click', onDown) }
  }, [onClose])
  const ordered = sortJobs(jobs)
  // lane p7-jobs (VID-102): a cancelled row is cleared like a failure (Dismiss, Clear failed) but never counted as one.
  const failed = ordered.filter(job => FRAME_DISMISSABLE(job))
  const unavailable = Object.entries(sources || {}).filter(([, v]) => v !== 'ok').map(([k]) => FRAME_JOB_MODULE[k] || k)
  return jsxs('div', {
    ref, className: 'fsb-pop fsp-jobs is-pop', role: 'dialog', id: 'film-suite-jobs', 'aria-label': 'Jobs', 'data-testid': 'film-suite-jobs', 'data-collapsed': 'false',
    children: [
      jsxs('div', { className: 'fsb-pop-head', children: [
        jsx('span', { className: 'fsb-pop-title', children: 'Jobs' }, 't'),
        // lane p5c-frm: Clear failed (Premiere/Resolve render queue "Clear"): every failure of this list at once.
        // w35-ui item 13 (critic run 2 #9): it clears cancelled rows too, so it says so (a cancel is not a failure).
        failed.length ? jsx('button', { type: 'button', className: 'fsb-clear fsp-icon-btn', 'data-testid': 'film-suite-jobs-clear', title: clearLabel(failed), onClick: () => onDismiss(failed), children: clearLabel(failed) }, 'c') : null,
        jsx('button', { type: 'button', className: 'fsb-x fw-b', onClick: () => onClose(true), 'aria-label': 'Hide jobs', title: 'Hide jobs (Esc)', children: '✕' }, 'x')
      ] }, 'h'),
      jsxs('div', { className: 'fsb-pop-body', children: [
        query.isError && !query.data ? jsx('p', { className: 'fsp-note is-error', children: 'The jobs list could not be read.' }, 'e') : null,
        !query.data && !query.isError ? jsx('p', { className: 'fsp-note', children: 'Reading jobs…' }, 'r') : null,
        unavailable.length ? jsx('p', { className: 'fsp-note', children: `${unavailable.join(' and ')}: unavailable` }, 'u') : null,
        // An empty queue is an empty list (Resolve / Media Encoder render queue), no status sentence (GEM-001).
        query.data && !ordered.length ? jsx('div', { className: 'fsb-jobs-rows is-empty', role: 'list', 'aria-label': 'Jobs', 'data-testid': 'film-suite-jobs-empty', 'data-count': '0' }, 'n') : null,
        // lane p5c-frm: a failed row carries Dismiss (frameless icon, tooltip "Dismiss") beside the shared row.
        ordered.length ? jsx('div', { className: 'fsb-jobs-rows', children: ordered.map(job => jsxs('div', { className: 'fsb-jobrow', children: [
          jsx('ul', { className: 'fsp-jobs-list', children: jsx(FilmSuiteJobRow, { job, now, onCancel, canStop, moduleLabel: FRAME_JOB_MODULE, onRemedy }) }, 'r'),
          FRAME_DISMISSABLE(job) ? jsx('button', { type: 'button', className: 'fsb-dismiss fsp-icon-btn', 'data-testid': 'film-suite-job-dismiss', 'data-job-id': job.jobId, 'aria-label': `Dismiss ${job.label}`, title: 'Dismiss', onClick: () => onDismiss([job]), children: jsx(FrameIcon, { name: 'dismiss' }) }, 'd') : null
        ] }, job.module + ':' + job.jobId)) }, 'l') : null
      ] }, 'b'),
      jsxs('div', { className: 'fsb-gpu', 'data-testid': 'frame-gpu', 'data-state': lines ? 'ok' : gpu.isFetching && !gpu.data ? 'reading' : 'none', children: [
        jsx(FrameIcon, { name: 'gpu' }, 'i'),
        jsx('span', { className: 'fsb-gpu-k', children: 'GPU' }, 'k'),
        lines
          ? lines.map((g, i) => jsx('span', { className: 'fsb-gpu-v', title: g.name, 'data-used': g.used, 'data-total': g.total, children: g.text }, 'g' + i))
          : jsx('span', { className: 'fsb-gpu-v is-none', children: gpu.isFetching && !gpu.data ? '…' : 'Not available' }, 'n')
      ] }, 'g')
    ]
  })
}

// The project switcher (lane p5d-frm, frame decision 2): the project's name opens the project menu (recent projects,
// New project…, Open folder…, Project settings…, All projects = Start). Active Shoot work blocks it (same rule as before).
function ProjectSwitcher({ project, compact, disabled, open, onToggle, anchorRef }) {
  const name = project ? project.name : 'Loose work'
  // Disabled: the reason as a fact (GEM-002), never a next step.
  const title = disabled ? `Project: ${name} · Locked while work runs` : `Project: ${name} · Change project`
  return jsx(Tip, { label: title, children: jsxs('button', {
    ref: anchorRef, type: 'button', className: cn('fsb-project fw-b', compact && 'is-compact', open && 'is-open'), 'aria-disabled': disabled ? 'true' : undefined, 'data-testid': 'film-suite-project', title, 'aria-label': title,
    'aria-haspopup': 'menu', 'aria-expanded': open ? 'true' : 'false', onClick: event => { if (disabled) { event.preventDefault(); event.stopPropagation(); return } onToggle() },
    children: [jsx(FrameIcon, { name: 'project' }, 'i'), compact ? null : jsx('span', { className: 'fsb-project-name fsp-project-text', 'data-user-text': '1', children: name }, 'n'), jsx(FwIcon, { name: 'chev', className: 'fsb-caret' }, 'c')]
  }) })
}

function FrameBar({ project, page, onPage, startOpen, onStart, onProject, switchBlocked, jobs: allJobs, jobsQuery, jobsOpen, onJobs, onCancelJob, canStop, media, column = null }) {
  // lane p5c-frm: failures dismissed in this window (Export, Audio, local refused takes) are left out; the
  // backend's list already leaves out the ones /jobs/dismiss stored (the hand's and Hermes').
  const dismissedHere = useValue($frameDismissed)
  const jobs = notDismissedHere(allJobs, dismissedHere)
  const ownerScope = imageOwnerScope(project)
  const refetchJobs = jobsQuery && jobsQuery.refetch
  const onDismiss = useCallback(async failed => {
    await dismissFailedJobs(ownerScope, failed)
    if (refetchJobs) await refetchJobs()
  }, [ownerScope, refetchJobs])
  // lane p12-shl (GEM-054): the one remedy of a failed row does the thing. Folders -> Project settings (its folders);
  // output folder -> the folder picker, written as the project's output folder, then Project settings shows it;
  // model / settings -> the page that sent the job; anything else copies the error.
  const onRemedy = useCallback(async (kind, job) => {
    if (kind === 'copy') { copyJobError(job); return }
    if (kind === 'model' || kind === 'settings') { requestFieldFocus(kind, job); onJobs(false); onPage(job.module === 'shoot' ? 'shoot' : job.module === 'music' ? 'music' : 'image'); return } // p13-vid GEM-054: land on the field
    if (!project) return
    if (kind === 'output') {
      const [picked] = await pickPaths({ directories: true, title: 'Output folder' })
      if (!picked) return
      await Promise.resolve(rest('/projects/settings/output', { method: 'PUT', body: { project_ref: musicProjectRef(project), output_folder: picked }, timeoutMs: 30_000 })).catch(() => null)
    }
    onJobs(false)
    setProjectPop('settings')
  }, [project, onJobs, onPage])
  // lane p12-shlb: the Media job tile's remedy runs here, the same handler as the Jobs row's.
  const remedyRequest = useValue($jobRemedyRequest)
  useEffect(() => {
    if (!remedyRequest) return
    $jobRemedyRequest.set(null)
    void onRemedy(remedyRequest.kind, remedyRequest.job)
  }, [remedyRequest, onRemedy])
  const rootRef = useRef(null)
  const jobsRef = useRef(null)
  const projectRef = useRef(null)
  // lane p5d-frm: 'menu' | 'settings' | null; closing with Esc returns focus to the project name.
  const [projectPop, setProjectPop] = useState(null)
  const closeProjectPop = useCallback(refocus => { setProjectPop(null); if (refocus && projectRef.current) projectRef.current.focus() }, [])
  const [compact, setCompact] = useState(false)
  const [tight, setTight] = useState(false)
  useLayoutEffect(() => {
    const node = rootRef.current
    if (!node) return undefined
    const measure = () => { setCompact(node.clientWidth < FRAME_COMPACT_PX); setTight(node.clientWidth < FRAME_TIGHT_PX) }
    measure()
    if (typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  const active = jobs.some(j => j.state === 'running' || j.state === 'queued')
  const now = useClock(active)
  const sum = jobsSummary(jobs, now)
  const takeLabels = useValue($shootTakeLabels)
  const current = startOpen ? 'start' : page
  const tab = (id, label, icon, extra = {}) => {
    const on = current === id
    // Start is the house alone (board); a page keeps its name unless the bar is narrow.
    const showLabel = extra.label !== false && (!compact || (on && !tight))
    return jsxs('button', {
      type: 'button', role: 'tab', 'aria-selected': on, 'aria-current': on ? 'page' : undefined, tabIndex: on ? 0 : -1,
      className: cn('fsb-tab fw-b', on && 'is-on', !showLabel && 'is-icon'), 'data-page': id, 'data-seg': extra.seg, 'data-testid': 'frame-page-' + id,
      'aria-label': label, title: extra.title || label, disabled: extra.disabled, onClick: extra.onClick,
      children: [jsx(FrameIcon, { name: icon }, 'i'), showLabel ? jsx('span', { className: 'fsb-tab-t', children: label }, 't') : null]
    }, id)
  }
  // Arrow keys move along Start + pages (one tab stop, like the host's tab strips).
  const onTabsKey = event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    const tabs = [...event.currentTarget.querySelectorAll('[role="tab"]:not(:disabled)')]
    const at = tabs.indexOf(document.activeElement)
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : event.key === 'ArrowRight' ? Math.min(tabs.length - 1, at + 1) : Math.max(0, at - 1)
    if (tabs[next]) { event.preventDefault(); tabs[next].focus() }
  }
  const jobsTime = `${sum.elapsed}${sum.estimate ? ` / ~${sum.estimate}` : ''}`
  // Lane w25-imgfix item 1 (IMG-212): an Image run with a known model is named as its Jobs row names it (model · ×N ·
  // prompt start), never by its file.
  const leadRun = sum.running && sum.lead ? jobRunName(sum.lead) : null
  const jobsLabel = sum.running ? `${leadRun || (sum.lead ? jobDisplayLabel(sum.lead, takeLabels) : '')} · ${jobsTime}` : ''
  // lane p7-jobs (PRJ-016): a lead with a result name shows that name (middle-cut, prompt as tooltip) like its Jobs row.
  const leadNamed = Boolean(sum.running && sum.lead && sum.lead.resultName && !leadRun)
  const jobsTitle = [sum.running ? `${sum.running} running` : '', sum.waiting ? `${sum.waiting} waiting` : '', sum.failed ? `${sum.failed} failed` : ''].filter(Boolean).join(' · ') || 'No running jobs'
  return jsxs('nav', {
    ref: rootRef, className: cn('fsb fsp-head', compact && 'is-compact'), 'aria-label': 'Continuo', 'data-testid': 'frame-bar', 'data-compact': compact ? 'true' : 'false', 'data-tight': tight ? 'true' : 'false',
    children: [
      jsxs('div', { className: 'fsb-left', children: [
        jsx(ProjectSwitcher, { project, compact, disabled: switchBlocked, open: projectPop === 'menu', anchorRef: projectRef, onToggle: () => setProjectPop(projectPop === 'menu' ? null : 'menu') }, 'p'),
        media ? jsx('button', { type: 'button', className: cn('fsb-media fw-b', media.on && 'is-on'), 'aria-pressed': media.on, 'data-testid': 'film-suite-media-tab', 'aria-label': 'Media library', title: media.on ? 'Back to the page (Esc)' : 'Media library', onClick: media.onToggle, children: jsx(FrameIcon, { name: 'media' }) }, 'm') : null,
        // w39-p2-chrome (the artist's marks 1 and 2): ONE Media column toggle, present whether the column is shown or hidden,
        // always right of Media library (the same x on every page with the column); pressed while shown (the look of
        // .fsb-media.is-on). Its glyph is a side panel, never the library's tiles.
        column ? jsx('button', { type: 'button', className: cn('fsb-media fsb-col fw-b', column.on && 'is-on'), 'aria-pressed': column.on, 'data-testid': 'media-col-show', 'aria-label': 'Media column', title: column.on ? 'Hide the Media column' : 'Show the Media column', onClick: column.onToggle, children: jsx(FrameIcon, { name: 'column' }) }, 'col') : null,
      ] }, 'l'),
      jsxs('div', { className: 'fsb-mid', role: 'tablist', 'aria-label': 'Pages', onKeyDown: onTabsKey, children: [
        tab('start', 'Start', 'start', { onClick: onStart, title: 'Start', label: false }),
        jsx('span', { className: 'fsb-sep', 'aria-hidden': 'true' }, 'sep'),
        ...FRAME_PAGES.map(p => tab(p.id, p.label, p.icon, { onClick: () => onPage(p.id), title: p.title || p.label, seg: p.id }))
      ] }, 'm'),
      jsx('div', { className: 'fsb-right', children: jsxs('button', {
        ref: jobsRef, type: 'button', className: cn('fsb-jobs fw-b', jobsOpen && 'is-open', sum.failed && 'has-failed'), 'aria-expanded': jobsOpen, 'aria-controls': 'film-suite-jobs',
        'data-testid': 'film-suite-jobs-toggle', 'data-running': sum.running, 'data-waiting': sum.waiting, 'data-failed': sum.failed, title: jobsTitle, 'aria-label': `Jobs: ${jobsTitle}`, onClick: () => onJobs(!jobsOpen),
        children: [
          // lane p5c-frm (frame decision 3): text + the Hermes status glyph, scoped ("Jobs · 1 waiting · 4 failed"); no dot, no fill.
          !sum.running && !compact ? jsx('span', { className: 'fsb-jobs-t', children: 'Jobs' }, 'idle') : null,
          !sum.running && compact && !sum.waiting && !sum.failed ? jsx('span', { className: 'fsb-jobs-t', children: 'Jobs' }, 'idle') : null,
          sum.running ? jsx(Spinner, { label: 'Running', size: 'sm' }, 's') : null,
          sum.running ? jsx('span', { className: cn('fsb-jobs-t', leadNamed && !compact && 'is-named'), 'data-testid': 'frame-jobs-lead', 'data-user-text': '1',
            children: compact ? sum.elapsed : leadNamed ? [jsx(JobName, { job: sum.lead, label: jobDisplayLabel(sum.lead, takeLabels), testid: 'frame-jobs-name' }, 'n'), jsx('span', { className: 'fsb-jobs-time', children: ` · ${jobsTime}` }, 'c')] : jobsLabel }, 't') : null,
          sum.waiting ? jsx('span', { className: 'fsb-jobs-w', children: compact ? `+${sum.waiting}` : `· ${sum.waiting} waiting` }, 'w') : null,
          sum.failed ? jsxs('span', { className: 'fsp-failed', 'data-testid': 'film-suite-failed', children: [compact ? null : jsx('span', { className: 'fsb-dot-sep', 'aria-hidden': 'true', children: '·' }, 's'), jsx(FrameIcon, { name: 'failed' }, 'g'), compact ? String(sum.failed) : `${sum.failed} failed`] }, 'f') : null
        ]
      }) }, 'r'),
      projectPop === 'menu' ? jsx(ProjectMenu, { project, anchorRef: projectRef, onClose: closeProjectPop, onAll: onProject, onSettings: () => setProjectPop('settings') }, 'pmenu') : null,
      projectPop === 'settings' && project ? jsx(ProjectSettingsSheet, { project, anchorRef: projectRef, onClose: closeProjectPop }, 'psheet') : null,
      jobsOpen ? jsx(JobsPopover, { jobs, onDismiss, onRemedy, sources: jobsQuery.data ? jobsQuery.data.sources : {}, query: jobsQuery, now, onCancel: onCancelJob, canStop, anchorRef: jobsRef, onClose: refocus => { onJobs(false); if (refocus && jobsRef.current) jobsRef.current.focus() } }, 'pop') : null
    ]
  })
}

const FRAME_BAR_CSS = `${PROJECT_MENU_CSS}${JOB_NAME_CSS}
.fsb,.fsb-pop{${FW_TOKENS}}
.fsp-startwrap{flex:1 1 auto;display:flex;flex-direction:column;min-height:0;min-width:0}
.fsb{--fsb-h:var(--fw-bar-h,36px);--fsb-ctl:var(--fw-ctl-h,28px);--fsb-ic:16px;--fsb-x:24px;position:relative;flex:0 0 var(--fsb-h);display:flex;align-items:center;gap:8px;min-width:0;height:var(--fsb-h);padding:0 6px;border-top:1px solid var(--fw-line);background:var(--ui-bg-chrome);font-size:var(--fw-fs,.75rem);color:var(--ui-text-secondary)}
.fsb .fsb-ic{width:var(--fsb-ic);height:var(--fsb-ic);flex:none;fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}
.fsb button{font:inherit;font-size:var(--fw-fs,.75rem)}
.fsb-left{flex:1 1 0;display:flex;align-items:center;gap:4px;min-width:0}
.fsb-mid{flex:0 0 auto;display:flex;align-items:center;gap:2px;min-width:0}
.fsb-right{flex:1 1 0;display:flex;justify-content:flex-end;min-width:0}
.fsb-project,.fsb-tab,.fsb-media,.fsb-jobs{display:inline-flex;align-items:center;gap:6px;height:var(--fsb-ctl);min-width:var(--fsb-ctl);margin:0;padding:0 8px;border:1px solid transparent;border-radius:var(--fw-r2);background:transparent;color:var(--ui-text-secondary);cursor:pointer;white-space:nowrap}
.fsb-project:hover:not(:disabled):not([aria-disabled=true]),.fsb-tab:hover:not(:disabled),.fsb-media:hover,.fsb-jobs:hover{background:var(--fw-hover,var(--fw-row-sel));color:var(--ui-text-primary)}
.fsb-project:disabled,.fsb-project[aria-disabled=true],.fsb-tab:disabled{opacity:.4;cursor:default}
.fsb-project:focus-visible,.fsb-tab:focus-visible,.fsb-media:focus-visible,.fsb-jobs:focus-visible,.fsb-x:focus-visible{outline:2px solid var(--dt-ring,var(--ui-accent));outline-offset:1px}
.fsb-project{max-width:240px;min-width:0;color:var(--ui-text-primary);font-weight:600}
/* w15-shell FRM-041 (Resolve / Premiere status bar): the name is one block line cut with an ellipsis; the chevron is a
   drawn icon centred on that line (the text glyph sat under the baseline). */
.fsb-project-name{display:block;flex:0 1 auto;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.fsb{--fsb-caret:12px}
.fsb .fsb-caret{width:var(--fsb-caret);height:var(--fsb-caret);flex:none;fill:none;stroke:var(--ui-text-secondary);stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}
.fsb-project.is-compact{padding:0 5px;gap:3px}
/* w12-o-frame M-26: Open Media is a ghost button; open = the selection look (Hermes Tabs active), never the accent. */
/* w39-p2-wins item 9: ONE pressed look in the suite: a pressed bar TOGGLE (the column toggle; the library button is a page switch and keeps the selection look) = fw-ctl-toggle's pressed tokens (.fw-btn[aria-pressed=true]: --fw-press fill, no shadow), never the accent. */
.fsb-media.is-on{background:var(--fw-sel-bg,var(--background,var(--ui-bg-chrome)));box-shadow:var(--fw-sel-shadow,0 0.0625rem 0.125rem color-mix(in srgb,#000 5%,transparent));border-color:transparent;color:var(--ui-text-primary)}
.fsb-media.fsb-col.is-on,.fsb-media.fsb-col.is-on:hover{background:var(--fw-press);box-shadow:none;border-color:transparent;color:var(--ui-text-primary)}
.fsb-tab.is-icon{padding:0 5px}
/* w12-o-frame M-25: the current page = Hermes Tabs active (bg-background + shadow-xs): no tint, border or underline. */
.fsb-tab.is-on,.fsb-tab.is-on:hover:not(:disabled){background:var(--fw-sel-bg,var(--background,var(--ui-bg-chrome)));box-shadow:var(--fw-sel-shadow,0 0.0625rem 0.125rem color-mix(in srgb,#000 5%,transparent));border-color:transparent;color:var(--ui-text-primary)}
/* w12-look2 (decision 3): the page tabs sit on the neutral track, so the selected tab (look A) is visible. */
.fsb-mid{padding:2px;border-radius:var(--fw-r-track,5px);background:var(--fw-track)}
.fsb-sep{width:1px;height:var(--fsb-ic);margin:0 4px;background:color-mix(in srgb,var(--ui-base) 14%,transparent)}
.fsb-jobs{max-width:100%;min-width:0;font-variant-numeric:tabular-nums}
.fsb-jobs-t{min-width:0;overflow:hidden;text-overflow:ellipsis}
.fsb-jobs-t.is-named{display:inline-flex;align-items:center}.fsb-jobs-time{flex:none;white-space:pre}
.fsb-jobs-w{color:var(--ui-text-secondary)}
.fsb-jobs.is-open{background:var(--fw-sel-bg,var(--background,var(--ui-bg-chrome)));box-shadow:var(--fw-sel-shadow,0 0.0625rem 0.125rem color-mix(in srgb,#000 5%,transparent));border-color:transparent;color:var(--ui-text-primary)}
.fsb .fsp-failed{display:inline-flex;align-items:center;gap:5px;color:var(--ui-text-primary);font-weight:600}
/* lane p5c-frm: the failed glyph is an outline in the error tone (AA on the chrome), never a filled dot or pill. */
.fsb .fsp-failed .fsb-ic{width:var(--fsb-ic);height:var(--fsb-ic);color:color-mix(in srgb,var(--fw-err) 70%,var(--ui-text-primary))}
.fsb .fsb-dot-sep{color:var(--ui-text-secondary);font-weight:400}
.fsb-jobs-rows{display:flex;flex-direction:column;gap:2px}
.fsb-jobrow{display:flex;align-items:flex-start;gap:2px;min-width:0}
.fsb .fsb-pop button.fsp-job-remedy{align-self:flex-start;display:inline-flex;align-items:center;height:var(--fw-ctl-h-sm);margin:2px 0 0 -6px;padding:0 6px;border:1px solid transparent;border-radius:var(--fw-r1,2px);background:transparent;color:var(--ui-text-primary);font:inherit;font-size:var(--fw-fs,.75rem);font-weight:600;cursor:pointer;white-space:nowrap}
.fsb .fsb-pop button.fsp-job-remedy:hover{background:var(--fw-hover,var(--fw-track))}
.fsb .fsb-pop button.fsp-job-remedy:focus-visible{outline:2px solid var(--dt-ring,var(--ui-accent));outline-offset:1px}
.fsb-jobrow>.fsp-jobs-list{flex:1 1 auto;min-width:0}
.fsb-pop .fsb-dismiss{flex:none;display:inline-flex;align-items:center;justify-content:center;width:var(--fsb-x);height:var(--fsb-x);margin-top:2px;padding:0;border:1px solid transparent;border-radius:var(--fw-r1);background:transparent;color:var(--ui-text-secondary);cursor:pointer}
.fsb-pop .fsb-dismiss .fsb-ic{width:var(--fsb-ic);height:var(--fsb-ic);fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round}
.fsb-pop .fsb-dismiss:hover,.fsb-pop .fsb-clear:hover{background:var(--fw-hover,var(--fw-track));color:var(--ui-text-primary)}
.fsb-pop .fsb-clear{margin-left:auto;height:var(--fsb-x);padding:0 8px;border:1px solid transparent;border-radius:var(--fw-r1);background:transparent;color:var(--ui-text-secondary);font:inherit;font-size:var(--fw-fs,.75rem);cursor:pointer}
.fsb-pop .fsb-dismiss:focus-visible,.fsb-pop .fsb-clear:focus-visible{outline:2px solid var(--dt-ring,var(--ui-accent));outline-offset:1px}
.fsb.is-compact{gap:2px;padding:0 4px}
/* Narrow (board 496 tile): every item is an icon or a short number; nothing is cut. */
.fsb.is-compact .fsb-left,.fsb.is-compact .fsb-right,.fsb.is-compact .fsb-jobs{min-width:max-content}
.fsb.is-compact .fsb-media{padding:0 3px;min-width:24px}
.fsb.is-compact .fsb-mid{gap:0;padding:2px 0}.fsb.is-compact .fsb-sep{margin:0 2px}.fsb.is-compact .fsb-tab.is-icon{padding:0 4px}.fsb.is-compact .fsb-jobs{gap:4px;padding:0 6px}.fsb.is-compact .fsb-left{gap:2px}
.fsb-pop{position:absolute;z-index:65;right:6px;bottom:38px;top:auto;width:min(400px,calc(100% - 12px));max-height:min(70vh,560px);display:flex;flex-direction:column;min-height:0;border:1px solid var(--fw-line-strong);border-radius:var(--fw-r2);background:var(--ui-bg-chrome);background-image:linear-gradient(var(--fw-row-sel),var(--fw-row-sel));color:var(--ui-text-secondary);box-shadow:var(--fw-shadow)}
/* Rows inside the popover read on its own background: secondary text (AA in both themes) instead of the page's dim. */
.fsb-pop{--fsp-dim:var(--ui-text-secondary)}
.fsb-pop .fsp-job[data-state=failed] .fsp-job-status,.fsb-pop .fsp-job[data-state=failed] .fsp-job-status *{color:color-mix(in srgb,var(--fw-err) 55%,var(--ui-text-primary))}
.fsb-pop .fsp-m-why{color:color-mix(in srgb,var(--fw-err) 55%,var(--ui-text-primary))}
.fsb-pop .fsp-job.is-uncollected .fsp-job-status{color:color-mix(in srgb,var(--ui-accent) 55%,var(--ui-text-primary))}
.fsb-pop-head{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:6px 10px;border-bottom:1px solid var(--fw-line)}
.fsb-pop-title{font-size:var(--fw-fs-title,.875rem);font-weight:600;color:var(--ui-text-primary)}
.fsb-x{width:var(--fsb-x);height:var(--fsb-x);border:0;border-radius:var(--fw-r1);background:transparent;color:var(--ui-text-secondary);cursor:pointer}
.fsb-x:hover{background:var(--fw-hover,var(--fw-track));color:var(--ui-text-primary)}
.fsb-pop-body{flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:var(--fw-line-2,var(--fw-line-strong)) transparent;padding:6px 8px;display:flex;flex-direction:column;gap:6px}
.fsb-gpu{flex:0 0 auto;display:flex;align-items:center;gap:8px;min-height:var(--fsb-x);padding:4px 10px;border-top:1px solid var(--fw-line);color:var(--ui-text-secondary);font-variant-numeric:tabular-nums}
.fsb-gpu-k{font-weight:600;color:var(--ui-text-primary)}
.fsb-gpu-v{color:var(--ui-text-primary)}
.fsb-gpu-v.is-none{color:var(--ui-text-secondary)}
`

export { FRAME_BAR_CSS, FRAME_COMPACT_PX, FRAME_JOB_MODULE, FRAME_TIGHT_PX, FrameBar, FrameIcon, jobsSummary };
