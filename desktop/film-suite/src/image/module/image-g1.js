// Board E19 / G1 (lane w4-image): the Create half of Image shows the takes of this session under the
// picture, each only as its picture and its number (like Video's strip, E12). One click opens a take on
// the canvas; the current one is marked. History (inspector) lists the same takes with their state.
import { GlyphSpinner, cn } from "@hermes/plugin-sdk";
import { HermesMark } from "../../shared/ui/hermes-mark.js";
import { jsx, jsxs } from "react/jsx-runtime";

/** The session's takes, oldest first: finished pictures of every run and every Vary cell, once each. */
export function imageSessionTakes(seen, { runJobs = [], job = null, shownPicture = null, cells = [], prompt = '', isHermes = () => false }) {
  const out = seen.slice()
  const has = id => out.some(t => t.jobId === id)
  const add = (jobId, picture, spec, label) => { if (jobId && picture && picture.src && !has(jobId)) out.push({ jobId, picture, spec: spec || null, prompt, label: label || '', ...(isHermes(jobId) ? { by: 'hermes' } : {}) }) }
  for (const item of runJobs) add(item.jobId, item.picture, item.spec)
  if (job && job.image_producer_job_id && job.state === 'published') add(job.image_producer_job_id, shownPicture, job.render_spec)
  for (const cell of cells) if (cell.state === 'done') add(cell.jobId, cell.picture, cell.spec, cell.label)
  return out.length > 48 ? out.slice(out.length - 48) : out
}

export function ImageTakesStrip({ takes, current, onPick, hermes = [] }) {
  // w31-fix4 item 0 (IMG-217): Hermes' direct runs that did not take the stage sit after the session's takes, each with
  // Hermes' mark: running = the busy tile (spinner + elapsed in the tooltip), done = its picture; a click opens it.
  const own = new Set(takes.map(t => t.jobId))
  const extra = hermes.filter(h => !own.has(h.jobId) && !h.failed)
  // Create reserves the strip's height from the start (WP10 A1): the first finished take never moves the stage.
  if (!takes.length && !extra.length) return jsx('div', { className: 'fim-takes-strip is-empty', 'aria-hidden': 'true', 'data-testid': 'fim-takes-strip' })
  const total = takes.length + extra.length
  return jsx('div', { className: 'fim-takes-strip', role: 'list', 'aria-label': `Takes · ${total}`, 'data-testid': 'fim-takes-strip', children: [...takes.map((t, i) =>
    jsx('div', { role: 'listitem', className: 'fim-tk-li', children: jsxs('button', { type: 'button', className: cn('fim-tk fw-b', t.jobId === current && 'is-current'), 'data-testid': 'fim-tk', 'data-job': t.jobId, 'data-by': t.by === 'hermes' ? 'hermes' : undefined, 'aria-current': t.jobId === current ? 'true' : undefined,
      'aria-label': `Take ${i + 1}`, title: `Take ${i + 1}${t.by === 'hermes' ? ' · Hermes' : ''}${t.label ? ' · ' + t.label : ''} (click opens it)`, onClick: () => onPick(t), children: [
        jsx('img', { src: t.picture.src, alt: '', draggable: false }, 'i'),
        jsx('span', { className: 'fim-tk-n', 'aria-hidden': 'true', children: String(i + 1) }, 'n'),
        t.by === 'hermes' ? jsx(HermesMark, { decorative: true, className: 'fim-tk-h' }, 'h') : null
      ] }) }, t.jobId)), ...extra.map((h, k) => {
      const n = takes.length + k + 1, busy = !h.picture
      return jsx('div', { role: 'listitem', className: 'fim-tk-li', children: jsxs('button', { type: 'button', className: cn('fim-tk fw-b', busy && 'is-busy', h.jobId === current && 'is-current'), 'data-testid': 'fim-tk', 'data-job': h.jobId, 'data-by': 'hermes', 'data-state': busy ? 'running' : 'done',
        'aria-current': h.jobId === current ? 'true' : undefined, 'aria-label': `Take ${n} · Hermes${busy ? ' · Running' : ''}`, title: `Take ${n} · Hermes · ${busy ? 'Running' : 'Done'} (click opens it)`, onClick: () => onPick({ ...h, hermes: true }), children: [
          busy ? jsx('span', { className: 'fim-tk-busy', children: jsx(GlyphSpinner, {}) }, 's') : jsx('img', { src: h.picture.src, alt: '', draggable: false }, 'i'),
          jsx('span', { className: 'fim-tk-n', 'aria-hidden': 'true', children: String(n) }, 'n'),
          jsx(HermesMark, { decorative: true, className: 'fim-tk-h' }, 'h')
        ] }) }, h.jobId)
    })] })
}

export const IMAGE_G1_CSS = `
/* P3S-7 (IMG-066): the selected tile's actions are always visible, not only on hover; other tiles stay quiet until hover/focus. */
.fw .fw-gtile.is-sel .fw-gtile-acts{opacity:1;visibility:visible;transition:none}
/* G1: no left dock (the Media column sits there); one inspector on the right with its tab row. */
/* w32-fix5 GEM-203: by specificity, never by style order. The shared FW_CSS (.fw.is-right: dock column first) is injected
   again by every module that uses it (Video); mounted after Image it won the equal-weight tie and put the 36 px collapsed
   dock column between the Media column and the stage (the 37 px gutter). The viewer keeps its own one-cell grid. */
.fw.fim-g1,.fw.fim-g1.is-right:not(.is-viewer){grid-template-columns:var(--fw-rail-w) minmax(0,1fr) var(--fw-insp-w);grid-template-areas:"rail bar insp" "rail canvas insp" "rail cap insp"}
.fw.fim-g1.no-controls,.fw.fim-g1.is-right.no-controls:not(.is-viewer){grid-template-columns:var(--fw-rail-w) minmax(0,1fr) var(--fw-insp-w)}
/* W-15: the inspector tab row is the bar height (DESIGN.md Inspector 1, 36 px), at every width. */
.fw.fim-g1 .fim-itabs{height:var(--fw-bar-h)}
.fw.fim-g1 .fim-tabpane{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;overflow-y:auto;overflow-x:hidden}
.fw.fim-g1 .fim-tabpane[hidden]{display:none}
.fw.fim-g1 .fim-tabpane>.fw-dbody{flex:0 0 auto;overflow:visible}
.fw.fim-g1 .fim-tabpane>.fw-dbody+.fw-dbody{border-top:1px solid var(--fw-line)}
.fw.fim-g1 .fw-insp-b[hidden]{display:none}
/* the modules (Adjust, Masks, Generative, Crop) as icons in the rail beside the tools */
.fw.fim-g1 .fw-rail .fw-emodes{flex:none;height:auto;padding:0;border:0}
.fw.fim-g1 .fw-rail .fw-tabs{flex-direction:column;gap:2px;height:auto}
.fw.fim-g1 .fw-rail .fw-tab{width:var(--fim-rail-tab);height:var(--fim-rail-tab);justify-content:center;padding:0;border-radius:var(--fw-r1);box-shadow:none;color:var(--fw-t3)}
.fw.fim-g1 .fw-rail .fw-tab .fw-ic{display:block;width:1.125rem;height:1.125rem}
.fw.fim-g1 .fw-rail .fw-tab .fw-tab-l{display:none}
.fw.fim-g1 .fw-rail .fw-tab[aria-selected=true]{background:var(--fw-press);border-color:transparent;box-shadow:none;color:var(--ui-text-primary)}
.fw.fim-g1 .fw-rail .fw-tab:hover{background:var(--fw-hover,var(--fw-s2));color:var(--fw-t1)}
/* takes under the picture: picture + number */
.fim-capwrap{grid-area:cap;display:flex;flex-direction:column;min-width:0}
.fim-capwrap>.fw-cap{grid-area:auto}
.fim-takes-strip{display:flex;gap:6px;min-width:0;overflow-x:auto;overflow-y:hidden;padding:6px 8px 4px;border-top:1px solid var(--fw-line);background:var(--fw-s1);scrollbar-width:thin;box-sizing:border-box;flex:none;height:calc(var(--fim-tk-h) + .6875rem)}
/* lane p7-jobs (IMG-119): the empty strip keeps its height (the first take never moves the stage) but paints
   nothing: no unlabelled dark bar under the artboard while the first run is on. */
.fim-takes-strip.is-empty{background:transparent;border-top-color:transparent}
.fim-tk-li{flex:none;display:flex}
/* w31-fix4 item 0 (IMG-217): Hermes' mark on its takes (top-right), a running take is the busy tile. */
.fim-tk .fim-tk-h{position:absolute;right:2px;top:2px;width:var(--fw-hmark,.875rem);height:var(--fw-hmark,.875rem);object-fit:contain}
.fw-livecap .fw-livecap-by{display:flex;align-items:center;gap:4px;flex:none;color:var(--fw-on-scrim)}
.fim-tk-busy{display:flex;align-items:center;justify-content:center;width:100%;height:100%;color:var(--fw-t3);background:var(--fw-track)}
.fim-tk{position:relative;flex:none;width:var(--fim-tk-w);height:var(--fim-tk-h);padding:0;border:1px solid var(--fw-line-2);border-radius:0;background:var(--fw-stage);cursor:pointer;overflow:hidden}
/* w33-design GEM-230: the picture only; the Hermes mark inside a Hermes take is not the picture (it drew full-tile). */
.fim-tk>img:not(.fw-hmark){display:block;width:100%;height:100%;object-fit:cover}
.fim-tk[aria-current=true]{box-shadow:0 0 0 2px var(--fw-pick);border-color:transparent}
.fim-tk:focus-visible{outline:2px solid var(--fw-focus,var(--ui-accent));outline-offset:1px}
.fim-tk-n{position:absolute;left:0;bottom:0;min-width:16px;padding:0 3px;background:var(--fw-scrim);color:var(--fw-on-scrim);font-size:var(--fw-fs);line-height:1.34;text-align:center}
.fw.fim-g1{--fim-tk-w:64px;--fim-tk-h:48px;--fim-rail-tab:36px;--fim-edit-bar-h:40px;--fim-topts-h:calc(var(--fw-ctl-h,1.75rem) + 5px)}
/* w10-image item 7: section headers are controls (radius 2-4 px). */
.fw.fim-g1 .fw-sec-h,.fw.fim-g1 .fim-blk-h{border-radius:var(--fw-r1)}
/* w10-image item 4: the document title with Undo / Redo (E19 top row). */
.fw.fim-g1 .fw-bar > .fw-dochead{display:flex;align-items:center;gap:2px;flex:0 1 auto;min-width:0}
.fw.fim-g1 .fw-doc-title{min-width:0;padding:0 6px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--fw-t1);font-size:var(--fw-fs,.75rem)}
.fw.fim-g1 .fw-dochead > .fw-btn{flex:none}
.fw.fim-g1 .fw-bar > .fw-view-cmp{display:flex;flex:none}
.fw.fim-g1 .fw-view-cmp-b[aria-pressed=true]{background:var(--fw-sel-bg);box-shadow:var(--fw-sel-shadow);color:var(--fw-t1)}
/* w10-image item 5: in Edit the tool options are their own line under the mode row, over the picture; they wrap. */
/* w15-img item 1 (IMG-111): the bar is one row of --fw-bar-h in every workspace and width (DESIGN.md §2 Bar); in Edit
   the tool options are a second line under it, in the same grid cell. */
.fw.fim-g1{grid-template-rows:auto minmax(0,1fr) auto}
.fim-barwrap{grid-area:bar;display:flex;flex-direction:column;min-width:0}
.fw.fim-g1 .fim-barwrap > .fw-bar{flex:none;height:var(--fw-bar-h);box-sizing:border-box}
.fw.fim-g1 .fim-barwrap > .fw-bar > .fw-dochead{gap:2px}
.fw.fim-g1 .fim-barwrap > .fw-topts{min-width:0;min-height:var(--fim-topts-h);box-sizing:border-box;flex-wrap:wrap;row-gap:4px;padding:2px 8px;border-left:0;border-bottom:1px solid var(--fw-line);background:var(--fw-s1)}
.fw.fim-g1 .fim-barwrap > .fw-topts .fw-box-find{flex:1 1 120px;min-width:96px;max-width:200px}
.fw.fim-g1 .fw-bar > .fw-cmd{width:var(--fw-ctl-h);padding:0}
.fw.fim-g1 .fw-edit-empty{gap:12px}
/* w15-img item 4 (GEM-049): the + Frame context line, meta type above the prompt; it wraps, never cuts the shot number. */
.fw.fim-g1 .fim-context{font-size:var(--fw-fs-meta,.6875rem);line-height:var(--fw-lh,1rem);color:var(--fw-t3);overflow-wrap:anywhere;padding:0 0 4px}
/* w15-img item 3 (GEM-018 on Image): the more-below cue is a hairline, never a gradient. */
.fw.fim-g1 .fw-cue{background:none;height:0;border-top:1px solid var(--fw-line-strong)}
.fw.fim-g1 .fw-sheetbtns .fw-btn[aria-pressed=true]{background:var(--fw-sel-bg);box-shadow:var(--fw-sel-shadow);color:var(--fw-t1)}
.fw.fim-g1 .fw-edit-empty-ic{width:2rem;height:2rem;color:var(--fw-t3)}
.fw.fim-g1 .fim-run-line{flex:1 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fw.fim-g1 .fw-seg button:disabled{opacity:.4;cursor:default}
@container fim (max-width:899px){
  /* w10-image item 7: at 496 the inspector tabs and the model row stay reachable under the picture. */
  .fw.fim-g1:not([data-sheet]) .fim-itabs{display:flex}
  [data-image-workbench].fw.fim-g1:not([data-sheet=controls]) .fw-insp-b > .fim-model{display:flex;padding:6px 8px}
  .fw.fim-g1,.fw.fim-g1.no-controls,.fw.fim-g1.is-right:not(.is-viewer),.fw.fim-g1.is-right.no-controls:not(.is-viewer){grid-template-columns:var(--fw-rail-w) minmax(0,1fr);grid-template-rows:auto minmax(0,1fr) auto auto;grid-template-areas:"rail bar" "rail canvas" "rail cap" "rail insp"}
  .fw.fim-g1 .fw-view-cmp-b .fw-btn-t{display:none} .fw.fim-g1 .fw-view-cmp-b{width:var(--fw-ctl-h);padding:0;justify-content:center} /* GEM-209: Compare is an icon at 496, nothing is cut */
  .fw.fim-g1 .fw-doc-title{max-width:30cqi;min-width:min(30cqi,9ch)} /* w33-design: the 12 px bar groups never squeeze the name to nothing */
  .fw.fim-g1[data-sheet] .fim-itabs{display:none}
  /* w15-img item 3 (IMG-117): every Create section header under the stage, collapsed (the body opens in the sheet). */
  [data-image-workbench].fw.fim-g1:not([data-sheet=controls]):not([data-ws=edit]) .fw-insp-b{overflow-y:auto}
  [data-image-workbench].fw.fim-g1:not([data-sheet=controls]):not([data-ws=edit]) .fw-insp-b > .fw-sec{display:block}
  [data-image-workbench].fw.fim-g1:not([data-sheet=controls]):not([data-ws=edit]) .fw-insp-b{display:flex;flex-direction:column}
  /* the prompt stays last, so Generate sits directly under it (split-pane rule); the headers sit between model and prompt */
  [data-image-workbench].fw.fim-g1:not([data-sheet=controls]):not([data-ws=edit]) .fw-insp-b > .fim-prompt{order:10;border-bottom:0;position:sticky;bottom:0;z-index:1;background:var(--fw-s2)}
  /* the work keeps the larger share (DESIGN.md principle 2): the stage row has a floor, the header list scrolls */
  [data-image-workbench].fw.fim-g1:not([data-sheet]):not([data-ws=edit]){grid-template-rows:auto minmax(52%,1fr) auto minmax(0,auto)}
  [data-image-workbench].fw.fim-g1:not([data-sheet]):not([data-ws=edit]) .fw-insp{min-height:0;overflow:hidden}
  [data-image-workbench].fw.fim-g1:not([data-sheet=controls]):not([data-ws=edit]) .fw-insp-b{flex:1 1 auto;min-height:0}
  .fw.fim-g1{--fim-tk-w:48px;--fim-tk-h:36px;--fim-rail-tab:32px}
}
`
