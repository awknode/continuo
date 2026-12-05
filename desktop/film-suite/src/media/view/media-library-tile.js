// The Media library's one tile and one list row (lane w36-media, house rules 6-12, 14):
// every item, a result, a folder file or a sound, draws from the same cell model, so captions, badges and times
// read the same. Tile: 16:10 frame (aspect-fit on the stage colour), badges in fixed corners (Kept flag top left,
// Hermes' mark top right, In the cut bottom left, length bottom right), then exactly two caption lines (the name cut
// in the middle; "Type · source"). Row (List view, Resolve's Media Pool list): the same facts in columns.
// Skeletons hold the final size while the library reads (GEM-212: the grid appears in one piece).
import { HermesMark } from "../../shared/ui/hermes-mark.js";
import { FwIcon } from "../../shared/ui/icons.js";
import { cn } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";
import { MediaName } from "./media-name.js";
import { clockText } from "../column/human-when.js";

const CUT_GLYPH = '<circle cx="7" cy="17" r="2.5"/><circle cx="17" cy="17" r="2.5"/><path d="M8.8 15.2L17 4.5M15.2 15.2L7 4.5"/>'
const cutGlyph = () => jsx('svg', { className: 'fw-ic', viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false', dangerouslySetInnerHTML: { __html: CUT_GLYPH } })

/** The badges of one cell, in their fixed corners. */
function CellBadges({ cell }) {
  return [
    cell.kept ? jsx('span', { className: 'fml-bdg is-tl', role: 'img', 'aria-label': 'Kept', title: 'Kept', 'data-testid': 'media-tile-kept', children: jsx(FwIcon, { name: 'flag' }) }, 'k') : null,
    cell.hermes ? jsx('span', { className: 'fml-bdg is-tr is-mark', 'data-testid': 'media-tile-hermes', title: 'Made by Hermes', children: jsx(HermesMark, { label: 'Made by Hermes' }) }, 'h') : null,
    cell.rejected
      ? jsx('span', { className: 'fml-bdg is-bl', 'data-testid': 'media-tile-rejected', title: 'Rejected (X brings it back)', children: 'Rejected' }, 'x')
      : cell.inCut ? jsx('span', { className: 'fml-bdg is-bl', role: 'img', 'aria-label': 'In the cut', title: 'In the cut', 'data-testid': 'media-tile-cut', children: cutGlyph() }, 'c') : null,
    // A file that cannot be read says so in the length corner (in words, its reason in the tooltip and on line 2).
    cell.flag ? jsx('span', { className: 'fml-bdg is-br', 'data-testid': cell.durTestid, title: cell.line, children: cell.flag }, 'f') :
    cell.seconds > 0 ? jsx('span', { className: 'fml-bdg is-br', 'data-testid': cell.durTestid, title: `Length ${clockText(cell.seconds)} (${Math.round(cell.seconds * 10) / 10} s)`, children: clockText(cell.seconds) }, 'd') : null,
    cell.extra || null
  ]
}

/** One tile: frame + two caption lines. `button` carries the item's own handlers (select, drag, menu, keys). */
function LibraryTile({ cell, button, after = null }) {
  return jsxs('li', { className: 'fsp-m-cell fml-cell', children: [
    jsxs('button', { type: 'button', ...button, className: cn('fsp-m-tile fml-tile fw-b', cell.kind === 'video' && 'is-video', cell.kind === 'audio' && 'is-sound', cell.selected && 'is-selected', cell.picked && 'is-picked', cell.rejected && 'is-rejected'),
      'data-kept': cell.kept ? 'true' : 'false', 'data-rejected': cell.rejected ? 'true' : undefined, 'data-in-cut': cell.inCut ? 'true' : undefined, 'data-by': cell.hermes ? 'hermes' : undefined, 'data-rating': cell.rating || 0,
      children: [
        jsxs('span', { className: 'fsp-m-frame fml-frame', 'data-testid': cell.frameTestid, children: [cell.thumb, cell.check ? jsx('span', { className: 'fsp-m-check', 'aria-hidden': 'true', children: '✓' }, 'ck') : null, ...CellBadges({ cell })] }, 'f'),
        jsxs('span', { className: 'fml-caption', 'data-testid': 'media-tile-caption-box', children: [
          jsx(MediaName, { name: cell.name, testid: cell.nameTestid, names: cell.names }, 'n'),
          jsxs('span', { className: 'fsp-m-sub fml-line', 'data-testid': cell.lineTestid, children: [
            jsx('span', { className: 'fml-line-t', children: cell.line }, 't'),
            cell.rating ? jsx('span', { className: 'fml-rate', role: 'img', 'aria-label': `Rated ${cell.rating} of 5`, title: `Rated ${cell.rating} of 5`, 'data-testid': 'media-tile-rating', children: `★ ${cell.rating}` }, 'r') : null
          ] }, 'l')
        ] }, 'c')
      ]
    }, 'b'),
    after
  ] }, cell.id)
}

/** One list row (List view): thumb · name · type line · length · made. */
function LibraryRow({ cell, button, after = null }) {
  return jsxs('li', { className: 'fml-row', role: 'row', children: [
    jsxs('button', { type: 'button', ...button, className: cn('fml-rowb fw-b', cell.selected && 'is-selected', cell.picked && 'is-picked', cell.rejected && 'is-rejected'),
      'data-kept': cell.kept ? 'true' : 'false', 'data-rejected': cell.rejected ? 'true' : undefined, 'data-in-cut': cell.inCut ? 'true' : undefined, 'data-by': cell.hermes ? 'hermes' : undefined,
      children: [
        jsx('span', { className: 'fml-rthumb', children: cell.thumb }, 't'),
        jsxs('span', { className: 'fml-rname', children: [cell.hermes ? jsx(HermesMark, { label: 'Made by Hermes', testid: 'media-row-hermes' }, 'h') : null, jsx(MediaName, { name: cell.name, testid: cell.nameTestid, names: cell.names }, 'n')] }, 'n'),
        jsx('span', { className: 'fml-rcol', 'data-testid': cell.lineTestid, children: cell.line }, 'l'),
        jsx('span', { className: 'fml-rcol is-num', 'data-testid': cell.seconds > 0 ? cell.durTestid : undefined, children: cell.seconds > 0 ? clockText(cell.seconds) : '' }, 'd'),
        jsxs('span', { className: 'fml-rcol is-marks', children: [
          cell.kept ? jsx(FwIcon, { name: 'flag', className: 'fml-rkept' }, 'k') : null,
          cell.inCut ? cutGlyph() : null,
          cell.rating ? `★ ${cell.rating}` : null,
          cell.rejected ? 'Rejected' : null
        ] }, 'm'),
        jsx('span', { className: 'fml-rcol is-when', children: cell.when }, 'w')
      ] }, 'b'),
    after
  ] }, cell.id)
}

const LIST_HEAD = ['', 'Name', 'Type', 'Length', 'Marks', 'Made']
function LibraryListHead() {
  return jsx('li', { className: 'fml-row is-head', role: 'row', 'aria-hidden': 'true', children: jsx('span', { className: 'fml-rowb', children: LIST_HEAD.map((h, i) => jsx('span', { className: i === 0 ? 'fml-rthumb' : i === 1 ? 'fml-rname' : cn('fml-rcol', i === 3 && 'is-num', i === 4 && 'is-marks', i === 5 && 'is-when'), children: h }, i)) }) }, 'head')
}

/** Skeleton cells at the final tile (or row) size while the library reads: no spinner sentence, nothing pops in. */
function LibrarySkeleton({ n = 8, list = false }) {
  return Array.from({ length: n }, (_, i) => list
    ? jsx('li', { className: 'fml-row is-skel', 'aria-hidden': 'true', 'data-testid': 'media-skeleton', children: jsxs('span', { className: 'fml-rowb', children: [jsx('span', { className: 'fml-rthumb fml-skel' }, 't'), jsx('span', { className: 'fml-rname fml-skel is-bar' }, 'n')] }) }, 'sk' + i)
    : jsx('li', { className: 'fsp-m-cell fml-cell is-skel', 'aria-hidden': 'true', 'data-testid': 'media-skeleton', children: jsxs('span', { className: 'fml-tile', children: [
        jsx('span', { className: 'fml-frame fml-skel' }, 'f'),
        jsxs('span', { className: 'fml-caption', children: [jsx('span', { className: 'fml-skel is-bar' }, 'a'), jsx('span', { className: 'fml-skel is-bar is-short' }, 'b')] }, 'c')
      ] }) }, 'sk' + i))
}

const LIBRARY_TILE_CSS = `
/* Tiles: one frame, two caption lines of one fixed height (rule 6), badges in fixed corners (rule 9). */
.fsp-media.is-library .fml-tile{display:flex;flex-direction:column;gap:6px;width:100%;padding:0;border:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}
.fsp-media.is-library .fml-frame{position:relative;display:block;width:100%;aspect-ratio:16/10;margin:0;overflow:hidden;background:var(--fw-stage);outline:1px solid var(--fw-line);outline-offset:-1px}
.fsp-media.is-library .fml-frame > img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;animation:fml-in .16s ease-out}
.fsp-media.is-library .fml-tile.is-selected .fml-frame{outline:2px solid var(--fw-t1);outline-offset:-2px}
.fsp-media.is-library .fml-tile.is-rejected .fml-frame > img{opacity:.45}
.fml-caption{display:flex;flex-direction:column;gap:2px;min-width:0;padding-right:4px;height:calc(2 * var(--fw-lh,1rem) + .125rem);overflow:hidden}
.fml-caption > .fsp-m-name{font-size:var(--fw-fs);line-height:var(--fw-lh,1rem);color:var(--fw-t1);font-weight:400;padding:0}
.fml-tile.is-selected .fml-caption > .fsp-m-name{font-weight:600}
.fml-line{display:flex!important;align-items:center;gap:6px;min-width:0;padding:0!important;font-size:var(--fw-fs);line-height:var(--fw-lh,1rem);color:var(--fw-t3)}
.fml-line-t{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fml-rate{flex:none;color:var(--fw-t2,var(--fw-t1));font-variant-numeric:tabular-nums}
.fml-bdg{position:absolute;z-index:1;display:inline-flex;align-items:center;justify-content:center;gap:2px;min-width:1.25rem;height:1.25rem;padding:0 4px;box-sizing:border-box;border-radius:var(--fw-r1);background:var(--fw-scrim,rgb(0 0 0 / .72));color:var(--fw-on-scrim,#fff);font-size:var(--fw-fs,.75rem);font-weight:600;line-height:1;font-variant-numeric:tabular-nums;white-space:nowrap}
.fml-bdg .fw-ic{width:var(--fw-hmark,.875rem);height:var(--fw-hmark,.875rem)}
.fml-bdg.is-tl{left:4px;top:4px}
.fml-bdg.is-tr{right:4px;top:4px}
.fml-bdg.is-bl{left:4px;bottom:4px}
.fml-bdg.is-br{right:4px;bottom:4px}
/* Hermes' mark: the shared 14 px mark (GEM-230/231) on the same scrim chip as every badge, legible on any picture */
.fml-bdg.is-mark{padding:0 2px}
.fml-bdg.is-mark .fw-hmark{width:var(--fw-hmark,.875rem);height:var(--fw-hmark,.875rem)}
/* the sound's play button sits on its 16:10 frame */
.fsp-media.is-library .fsp-snd-play.is-tile{top:calc(100cqw * 10 / 16 - 34px);right:6px;bottom:auto}
/* List (rule 5, Resolve's Media Pool list) */
.fml-list{list-style:none;margin:0;padding:0 0 24px;flex:1 1 auto;min-height:0;overflow-y:auto;display:flex;flex-direction:column}
.fml-row{display:flex;align-items:stretch;min-width:0;position:relative}
.fml-rowb{display:grid;grid-template-columns:48px minmax(0,1fr) 160px 64px 88px 120px;align-items:center;gap:12px;width:100%;min-height:var(--fw-bar-h);padding:3px 12px;box-sizing:border-box;border:0;border-bottom:1px solid var(--fw-line);background:transparent;color:var(--fw-t1);font:inherit;font-size:var(--fw-fs);text-align:left;cursor:pointer}
.fml-row.is-head .fml-rowb{min-height:var(--fw-ctl-h);color:var(--fw-t3);cursor:default;position:sticky;top:0;z-index:1;background:var(--fw-s1)}
.fml-row.is-head .fml-rthumb{background:transparent;aspect-ratio:auto}
.fml-rname > .fw-hmark{flex:none}
.fml-rowb:hover{background:var(--fw-hover)}
.fml-rowb.is-selected{background:var(--fw-row-sel)}
.fml-rowb.is-rejected .fml-rthumb{opacity:.45}
.fml-rthumb{position:relative;display:block;width:48px;aspect-ratio:16/10;overflow:hidden;background:var(--fw-stage)}
.fml-rthumb > img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}
.fml-rname{display:flex;align-items:center;gap:6px;min-width:0}
.fml-rname > .fsp-m-name{flex:1 1 auto;padding:0;font-size:var(--fw-fs);color:var(--fw-t1)}
.fml-rcol{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--fw-t3)}
.fml-rcol.is-num{text-align:right;font-variant-numeric:tabular-nums}
.fml-rcol.is-marks{display:flex;align-items:center;gap:6px}
.fml-rcol .fw-ic{width:var(--fw-hmark,.875rem);height:var(--fw-hmark,.875rem)}
/* Skeletons at the final size (GEM-212) */
.fml-skel{display:block;background:var(--fw-track);border-radius:var(--fw-r1);animation:fml-pulse 1.4s ease-in-out infinite}
.fml-frame.fml-skel{border-radius:0;outline:0}
.fml-skel.is-bar{height:.625rem;margin:3px 0;width:80%}
.fml-skel.is-short{width:50%}
@keyframes fml-pulse{0%,100%{opacity:.55}50%{opacity:1}}
@keyframes fml-in{from{opacity:0}to{opacity:1}}
@media (prefers-reduced-motion:reduce){.fml-skel,.fsp-media.is-library .fml-frame > img{animation:none}}
`

export { LIBRARY_TILE_CSS, LibraryListHead, LibraryRow, LibrarySkeleton, LibraryTile };
