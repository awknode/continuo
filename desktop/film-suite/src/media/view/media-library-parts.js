// The Media library (lane w36-media, GEM-232 redesign; Lightroom Library, Resolve Media Pool, Premiere Project panel,
// Eagle): a page of the suite frame. Left: the ONE sidebar that says where the artist is (Library bins, Work, Folders).
// Top: ONE 36 px bar (Back · Media · search · type · sort · layers · size · view · Select). Centre: one grid of results
// and folder files (aspect-fit thumbnails, length badge, names cut in the middle). Right: the inspector, only while
// something is selected. The library and the Media column are ONE state (media-column-model.js) and count from ONE
// model (media-counts.js). This file holds the library's own parts; film-suite-media.js composes them.
import { storageGet, storageSet } from "../../shared/api/storage.js";
import { FilmSuiteMediaPreview, FilmSuiteThumb } from "../feed/normalize-media-item.js";
import { MEDIA_SORT_OPTIONS } from "./media-facets.js";
import { BIN_LABEL, MEDIA_BINS, MEDIA_TYPES } from "../column/media-column-model.js";
import { FwButton, FwSeg } from "../../shared/ui/primitives/slider.js";
import { FwIcon } from "../../shared/ui/icons.js";
import { isOffline } from "../files/media-offline.js";
import { cn } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";

const LIBRARY_VIEW_KEY = 'filmSuite.media.libraryView'
// Critic run 3 #17: Media's two-picture view is "Side by side" (two existing pictures, A | B); "Compare" stays Image's
// vary-one-setting run and Video's take review.
// w36-media (HANDWRITING 5, GEM-213): Resolve's view switch, icons in the one FwSeg: Grid | List | Loupe | Side by side.
const LIBRARY_VIEWS = [
  { id: 'grid', label: 'Grid', icon: 'grid', title: 'Grid' },
  { id: 'list', label: 'List', icon: 'list', title: 'List: name, type, length, marks, made' },
  { id: 'loupe', label: 'Loupe', icon: 'loupe', title: 'Loupe: the selected item large, the others in a strip' },
  { id: 'compare', label: 'Side by side', icon: 'ab', title: 'Side by side: two pictures, A | B' }
]
const TYPE_LABEL = { image: 'Pictures', video: 'Videos', audio: 'Sound' }
const readLibraryView = () => { const v = storageGet(LIBRARY_VIEW_KEY, 'grid'); return LIBRARY_VIEWS.some(x => x.id === v) ? v : 'grid' }
const storeLibraryView = v => storageSet(LIBRARY_VIEW_KEY, v)

// The bins the library lists: the cut bins only with a project.
const libraryBins = col => MEDIA_BINS.filter(b => col.hasCut || (b !== 'cut' && b !== 'uncut'))
const WORK_BINS = ['running', 'failed']
const basenameOf = p => String(p || '').replace(/[\\/]+$/, '').split(/[\\/]/).pop() || p

// The one place that says where the artist is: Library (bins with counts), Work (running, failed), Folders (each
// approved folder a place of its own) + Add folder…. One row is pressed; nothing else repeats the location.
function LibrarySidebar({ col, counts, place, onPlace, roots, folderCounts, onAddFolder, adding, reading, onImport = null, scopeText = '', offline = [], onFolderMenu = null }) {
  const row = (id, label, n, title) => {
    const folder = id.startsWith('folder:')
    // An unplugged approved folder (p13b-med item 2) says so on its place row too: data-state + tooltip.
    const gone = folder && isOffline(offline, id.slice(7))
    if (gone) title = `Offline · ${id.slice(7)}`
    // The first folder row keeps the old source switch's test id (media-source-files): it is that place now.
    return jsxs('button', { type: 'button', className: 'fml-bin fw-b', 'data-testid': folder ? (id === 'folder:' + roots[0] ? 'media-source-files' : 'media-bin-folder') : 'media-bin', 'data-folder': folder ? 'true' : undefined, 'data-bin': folder ? undefined : id, 'data-bin-row': id, 'data-root': folder ? id.slice(7) : undefined, 'data-state': folder ? (gone ? 'offline' : 'online') : undefined,
      'aria-pressed': place === id, onClick: () => onPlace(id), title: title || label,
      // w39-face 9: a folder row's own menu (right click; the menu key or Shift+F10 from the keyboard): Remove folder….
      ...(folder && onFolderMenu ? { 'aria-haspopup': 'menu', 'data-hermes-context-menu-trigger': '',
        onContextMenu: event => { event.preventDefault(); event.stopPropagation(); onFolderMenu(id.slice(7), event.clientX, event.clientY) },
        onKeyDown: event => { if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) { event.preventDefault(); const r = event.currentTarget.getBoundingClientRect(); onFolderMenu(id.slice(7), r.left + 12, r.bottom) } } } : {}),
      children: [id === 'kept' ? jsx(FwIcon, { name: 'flag', className: 'fml-binic' }, 'i') : null, jsx('span', { className: 'fml-binname', children: label }, 'n'), n == null ? null : jsx('span', { className: 'fml-bincount', children: String(n) }, 'c')] }, id)
  }
  const bins = libraryBins(col)
  return jsxs('nav', { className: 'fml-bins', 'aria-label': 'Library', 'data-testid': 'media-bins', children: [
    // Loose work names its scope here (with a project the frame bar names it; GEM-232 2: the location once).
    jsxs('h3', { className: 'fml-binh', children: ['Library', scopeText ? jsx('span', { className: 'fml-scope', 'data-testid': 'media-scope', title: scopeText, children: scopeText }, 's') : null] }, 'h1'),
    ...bins.filter(b => !WORK_BINS.includes(b)).map(b => row(b, BIN_LABEL[b], counts.bins[b])),
    jsx('h3', { className: 'fml-binh', children: 'Work' }, 'h2'),
    ...WORK_BINS.map(b => row(b, BIN_LABEL[b], counts.bins[b])),
    roots.length || onAddFolder ? jsx('h3', { className: 'fml-binh', children: 'Folders' }, 'h-folders') : null,
    ...roots.map(root => row('folder:' + root, basenameOf(root), reading ? null : folderCounts[root] || 0, root)),
    onImport ? jsx('button', { type: 'button', className: 'fml-bin is-add fw-b', 'data-testid': 'media-lib-import', title: 'Import a picture into the project (Ctrl+I)', onClick: onImport, children: 'Import…' }, 'imp') : null,
    onAddFolder ? jsx('button', { type: 'button', className: 'fml-bin is-add fw-b', 'data-testid': 'media-add-folder', disabled: adding, title: 'Add a local folder · only you, with the folder picker (not Hermes)', onClick: onAddFolder, children: adding ? 'Choosing…' : 'Add folder…' }, 'add') : null
  ] })
}
// At 496 the sidebar is this one select in the bar (same places, same counts).
// Add folder… and Import… are its last options, as they are the sidebar's last rows.
function LibraryPlaceSelect({ col, counts, place, onPlace, roots, folderCounts = {}, reading = false, onAddFolder = null, onImport = null }) {
  const opts = [...libraryBins(col).map(b => [b, `${BIN_LABEL[b]} ${counts.bins[b]}`]), ...roots.map(r => ['folder:' + r, reading ? basenameOf(r) : `${basenameOf(r)} ${folderCounts[r] || 0}`]),
    ...(onAddFolder ? [['+folder', 'Add folder…']] : []), ...(onImport ? [['+import', 'Import…']] : [])]
  const pick = value => { if (value === '+folder') onAddFolder(); else if (value === '+import') onImport(); else onPlace(value) }
  return jsx('select', { className: 'fw-select fml-place', 'aria-label': 'Show', 'data-testid': 'media-lib-bin', value: place, onChange: event => pick(event.target.value),
    children: opts.map(([v, l]) => jsx('option', { value: v, 'data-testid': v === '+folder' ? 'media-add-folder-opt' : undefined, children: l }, v)) })
}

// The ONE toolbar row (36 px; HANDWRITING 1-5): Back · Media · Search · Type · Sort · [grow] · View options · View · Select.
// Every control is a shared block at 28 px / radius 3 (fw-input, fw-select, fw-seg, fw-btn). Tile size and Layers are
// secondary: behind the one "View options" icon (the Media column's View popover), marked when not at their default.
const TYPE_OPTS = [{ id: 'all', label: 'All types' }, ...MEDIA_TYPES.map(id => ({ id, label: TYPE_LABEL[id] }))]
function LibraryBar({ col, back, place, size, sizes, setSize, libView, setLibView, narrow, layers, layerOn, selectBtn, more, onMore }) {
  const v = col.view
  // One state with the column: a pair (Video's pictures + videos) is named as it is, never shown as "All types".
  const pair = col.libTypes.length === 2 ? MEDIA_TYPES.filter(t => col.libTypes.includes(t)).join('+') : null
  const typeVal = col.libTypes.length === 1 ? col.libTypes[0] : pair || 'all'
  const typeOpts = pair ? [...TYPE_OPTS, { id: pair, label: MEDIA_TYPES.filter(t => col.libTypes.includes(t)).map(t => TYPE_LABEL[t]).join(' + ') }] : TYPE_OPTS
  const sizeSeg = jsx(FwSeg, { label: 'Tile size', testid: 'media-size', options: sizes.map(s => ({ id: s.id, label: s.label, title: s.title, attrs: { 'data-size': s.id } })), value: size, onChange: setSize }, 'size')
  const typeSel = jsx('select', { className: 'fw-select fml-type', 'aria-label': 'Type', 'data-testid': 'media-lib-type', value: typeVal, onChange: event => col.setLibTypes(event.target.value === 'all' ? MEDIA_TYPES : event.target.value.split('+')), children: typeOpts.map(o => jsx('option', { value: o.id, children: o.label }, o.id)) }, 'type')
  const sortSel = jsx('select', { className: 'fw-select fml-sort', 'aria-label': 'Sort', 'data-testid': 'media-sort-select', title: 'Sort', value: v.sort, onChange: event => col.setFilter({ sort: event.target.value }),
    children: MEDIA_SORT_OPTIONS.map(s => jsx('option', { value: s.id, children: s.label }, s.id)) }, 'sort')
  const search = jsx('input', { type: 'search', className: 'fw-input fml-search', 'data-testid': 'media-search', 'aria-label': 'Search names, prompts and tags', placeholder: 'Search', title: 'Search names, prompts and tags (Esc clears)', value: v.query, maxLength: 200,
    onChange: event => col.setFilter({ query: event.target.value }), onKeyDown: event => { if (event.key === 'Escape' && v.query) { event.stopPropagation(); col.setFilter({ query: '' }) } } }, 'q')
  const views = jsx(FwSeg, { label: 'View', testid: 'media-lib-views', className: 'fml-views', options: LIBRARY_VIEWS.map(x => ({ id: x.id, icon: x.icon, label: x.label, title: x.title, attrs: { 'data-testid': 'media-lib-view-' + x.id, 'data-view': x.id, 'aria-label': x.label } })), value: libView, onChange: setLibView }, 'views')
  const ratingSel = jsx('select', { className: 'fw-select', 'aria-label': 'Rating at least', 'data-testid': 'media-lib-rating', value: v.minRating, onChange: event => col.setFilter({ minRating: Number(event.target.value) }),
    children: [0, 1, 2, 3, 4, 5].map(n => jsx('option', { value: n, children: n ? `${'★'.repeat(n)} or more` : 'Any rating' }, n)) }, 'rating')
  const optsOn = size !== 'm' || layerOn || Boolean(v.minRating)
  const optsBtn = jsx(FwButton, { variant: 'ghost', icon: 'sliders', className: cn('fml-opts', optsOn && 'is-on'), 'aria-label': 'View options', title: `View options · tile size, layers${optsOn ? ' (changed)' : ''}`, 'aria-expanded': Boolean(more), 'data-testid': 'media-lib-more', onClick: onMore }, 'more')
  const menu = rows => (more ? jsx('div', { className: 'fw-menu fml-more', role: 'dialog', 'aria-label': 'View options', 'data-testid': 'media-lib-more-menu', children: rows }, 'mm') : null)
  const row = (label, control) => jsxs('div', { className: 'fml-mrow', children: [jsx('span', { className: 'fml-mlabel', children: label }, 'l'), control] }, label)
  if (narrow) {
    // 496: place · search · options · select; type, sort, view, tile size and layers in the options (nothing dropped).
    return jsxs('div', { className: 'fw-bar fml-bar', role: 'toolbar', 'aria-label': 'Library', 'data-testid': 'media-lib-tools', children: [
      back, place, search, optsBtn, selectBtn,
      menu([row('Type', typeSel), row('Sort', sortSel), row('Rating', ratingSel), row('View', views), row('Tiles', sizeSeg), layers ? row('Layers', layers) : null])
    ] })
  }
  return jsxs('div', { className: 'fw-bar fml-bar', role: 'toolbar', 'aria-label': 'Library', 'data-testid': 'media-lib-tools', children: [
    back,
    jsx('h2', { className: 'fml-title', children: 'Media' }, 'h'),
    search, typeSel, sortSel,
    jsx('span', { className: 'fw-grow' }, 'g'),
    optsBtn, views, selectBtn,
    menu([row('Rating', ratingSel), row('Tiles', sizeSeg), layers ? row('Layers', layers) : null])
  ] })
}

// Loupe: the selected item large (a clip plays here), the shown results in one strip below.
function LibraryLoupe({ ownerScope, item, list, selectedId, onPick, marks = null, label }) {
  return jsxs('div', { className: 'fml-loupe', 'data-testid': 'media-loupe', children: [
    jsx('div', { className: 'fml-stage', 'data-testid': 'media-loupe-stage', 'data-id': item ? item.id : undefined, children: item ? jsx(FilmSuiteMediaPreview, { ownerScope, item }) : null }, 's'),
    item ? jsxs('div', { className: 'fml-cap', children: [jsx('span', { className: 'fml-capname', 'data-user-text': '1', children: label(item) }, 'n'), marks] }, 'c') : null,
    jsx(LibraryStrip, { ownerScope, list, onPick, mark: id => (id === selectedId ? 'is-on' : '') }, 'strip')
  ] })
}

function LibraryStrip({ ownerScope, list, onPick, mark, badge = () => '' }) {
  return jsx('ul', { className: 'fml-strip', 'data-testid': 'media-strip', 'aria-label': 'Results', children: list.slice(0, 120).map(item => jsx('li', { children: jsxs('button', { type: 'button', className: cn('fml-stripb fw-b', mark(item.id)), 'data-testid': 'media-strip-item', 'data-id': item.id, 'aria-pressed': mark(item.id) === 'is-on', title: item.label, onClick: () => onPick(item.id), children: [
    jsx(FilmSuiteThumb, { ownerScope, item, className: 'fml-stripimg' }, 't'),
    badge(item.id) ? jsx('span', { className: 'fml-ab', 'data-testid': 'media-strip-ab', children: badge(item.id) }, 'b') : null
  ] }) }, item.id)) })
}

const LIBRARY_CSS = `
/* The library is a page of the suite frame: it lies over the page in the frame's own stacking context (isolation), so
   every Hermes surface (popovers, tooltips, drawers at z-index 50) stays above it (GEM-232: was z-index 60). */
.fsp-slot.fsp-library{z-index:2;isolation:isolate;background:var(--fw-s1,var(--ui-bg-chrome))}
.fsp-media.is-library{position:relative;isolation:isolate;background:var(--fw-s1,var(--ui-bg-chrome))}
.fml-shell{flex:1 1 auto;min-height:0;min-width:0;display:flex}
.fml-main{flex:1 1 auto;min-width:0;min-height:0;display:flex;flex-direction:column}
.fml-body{flex:1 1 auto;min-height:0;min-width:0;display:flex}
.fml-bar{position:relative;flex:none;height:var(--fw-bar-h);box-sizing:border-box;gap:8px;overflow:visible}
.fml-bar > .fw-seg{flex:none}
.fml-scope{display:block;margin-top:2px;font-weight:400;text-transform:none;letter-spacing:0;color:var(--fw-t2);font-size:var(--fw-fs,.75rem);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fml-title{margin:0 4px 0 0;font-size:var(--fw-fs-title);font-weight:600;color:var(--fw-t1);flex:none}
.fml-search{flex:0 1 220px;width:auto;min-width:72px}
.fml-sort,.fml-type,.fml-place,.fml-bar .fsp-ctl-filter select{width:auto;flex:none}
.fml-place{max-width:150px;min-width:0;flex:0 1 auto}
.fml-bar .fsp-ctl-filter{display:inline-flex;align-items:center;gap:6px;flex:none;color:var(--fw-t3)}
.fml-more{position:absolute;z-index:5;right:6px;top:calc(var(--fw-bar-h) - 2px);width:236px;display:flex;flex-direction:column;gap:8px;padding:10px 12px}
.fml-mrow{display:grid;grid-template-columns:52px minmax(0,1fr);align-items:center;gap:8px}
.fml-mlabel{color:var(--fw-t3);font-size:var(--fw-fs)}
.fml-more .fw-select,.fml-more .fw-seg{width:100%}
.fml-opts.is-on{color:var(--fw-t1)}
.fml-opts.is-on::after{content:'';position:absolute;right:5px;top:5px;width:.3125rem;height:.3125rem;border-radius:var(--fw-r-pill,999rem);background:var(--ui-accent)}
.fml-opts{position:relative}
.fml-bar .fw-btn-ghost{color:var(--fw-t2,var(--fw-t1))}
.fml-views .fw-seg-t{position:absolute;width:1px;height:.0625rem;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.fml-views button{min-width:28px;padding:0 6px}
.fml-view{width:auto;flex:none}
.fml-bins{flex:0 0 200px;width:200px;display:flex;flex-direction:column;gap:2px;padding:8px;border-right:1px solid var(--fw-line);background:var(--fw-s1);overflow-y:auto;min-height:0}
.fml-binh{margin:10px 8px 4px;font-size:var(--fw-fs);font-weight:600;color:var(--fw-t3)}
.fml-binh:first-child{margin-top:2px}
.fml-bin{display:flex;align-items:center;gap:8px;min-height:var(--fw-ctl-h);padding:0 8px;border:0;border-radius:var(--fw-r1);background:transparent;color:var(--fw-t1);font:inherit;font-size:var(--fw-fs);text-align:left;cursor:pointer}
.fml-bin:hover{background:var(--fw-hover)}
.fml-bin[aria-pressed=true]{background:var(--fw-row-sel)}
.fml-bin.is-add{color:var(--fw-t3)}
.fml-bin[data-state=offline] .fml-binname{color:var(--fw-t3);text-decoration:line-through}
.fml-bin:focus-visible,.fml-stripb:focus-visible{outline:2px solid var(--fw-accent-ring,var(--ui-accent));outline-offset:-2px}
.fml-binname{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fml-binic{flex:none;width:var(--fw-hmark,.875rem);height:var(--fw-hmark,.875rem);color:var(--fw-t3)}
.fml-bincount{flex:none;color:var(--fw-t3);font-variant-numeric:tabular-nums}
.fml-insp{flex:0 0 var(--fw-insp-w,300px);width:var(--fw-insp-w,300px);min-height:0;display:flex;flex-direction:column;border-left:1px solid var(--fw-line);background:var(--fw-s2)}
.fml-insp > .fw-dtabs{flex:none}
.fml-insp .fw-ins-b{overflow-y:auto}
.fml-insp .fsp-m-detail{flex:none;width:auto;overflow:visible;border-left:0;background:transparent}
/* the bar's fields are the shared block; the host's bare-input rule (Tailwind preflight) must not repaint them */
.fsp-media .fml-bar .fw-seg{height:var(--fw-ctl-h);box-sizing:border-box}
.fsp-media .fml-bar input.fw-input{font-size:var(--fw-fs-ctl,.75rem)!important;background:var(--fw-s0)!important;color:var(--fw-t1)!important;border:1px solid var(--fw-line-2)!important;border-radius:var(--fw-r1)!important;height:var(--fw-ctl-h)!important}
.fml-insp .fsp-ctl-fdetail{display:flex;flex-direction:column}
.fml-loupe{flex:1 1 auto;min-width:0;min-height:0;display:flex;flex-direction:column;gap:8px;padding:8px 12px 10px}
.fml-stage{flex:1 1 auto;min-height:0;display:flex;align-items:center;justify-content:center;background:var(--fw-stage);overflow:hidden}
.fml-stage img,.fml-stage video{max-width:100%;max-height:100%;object-fit:contain;display:block}
.fml-cap{display:flex;align-items:center;gap:10px;min-width:0;flex-wrap:wrap}
.fml-capname{font-weight:600;color:var(--fw-t1);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.fml-strip{list-style:none;margin:0;padding:0 0 4px;display:flex;gap:6px;overflow-x:auto;flex:none;scrollbar-width:thin}
.fml-stripb{position:relative;display:block;width:88px;aspect-ratio:16/10;padding:0;margin:0;border:0;background:var(--fw-stage);box-shadow:inset 0 0 0 1px var(--fw-line);cursor:pointer;overflow:hidden}
.fml-stripb.is-on,.fml-stripb.is-a,.fml-stripb.is-b{box-shadow:inset 0 0 0 2px var(--fw-t1)}
.fml-stripimg{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}
.fml-ab{position:absolute;left:3px;top:3px;min-width:1.125rem;height:1.125rem;display:inline-flex;align-items:center;justify-content:center;border-radius:var(--fw-r0);background:var(--fw-s1);color:var(--fw-t1);font-size:var(--fw-fs);font-weight:600}
.fml-cmp{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;gap:8px;padding:0 12px 10px}
.fml-cmp > .fsp-m-compare{flex:1 1 auto;min-height:0}
.fml-drop{position:absolute;inset:6px;z-index:3;display:flex;align-items:center;justify-content:center;border:2px dashed var(--fw-accent,var(--ui-accent));background:color-mix(in srgb,var(--ui-bg-chrome) 88%,transparent);color:var(--fw-t1);font-size:var(--fw-fs-title);pointer-events:none;text-align:center;padding:12px}
/* the grid: honest thumbnails (aspect-fit on the stage colour, 16:10 frames), the length bottom right */
.fsp-media.is-library .fsp-m-frame,.fsp-media.is-library .fsp-m-tile.is-sound .fsp-m-frame{aspect-ratio:16/10;background:var(--fw-stage)}
.fsp-media.is-library .fsp-m-frame .fsp-m-img{object-fit:contain}
.fsp-media.is-library .fsp-m-badge.is-dur{left:auto;right:4px;bottom:4px;padding:2px 4px;line-height:var(--fw-lh,1rem);height:auto;border-radius:var(--fw-r1);background:var(--fw-scrim);color:var(--fw-on-scrim)}
.fsp-media.is-library .fsp-m-grid{padding:12px 12px 24px;gap:16px 12px}
.fsp-media.is-library .fsp-m-grid.is-empty{align-items:center;justify-content:center}
.fsp-media.is-narrow .fml-bar{gap:6px;padding:0 6px}
.fsp-media.is-narrow .fml-search{flex:1 1 80px;min-width:64px}
.fsp-media.is-narrow .fml-body{flex-direction:column}
.fsp-media.is-narrow .fml-insp{flex:0 0 auto;width:auto;max-height:50%;border-left:0;border-top:1px solid var(--fw-line)}
`

export { LIBRARY_CSS, LIBRARY_VIEWS, LibraryBar, LibraryLoupe, LibraryPlaceSelect, LibrarySidebar, LibraryStrip, libraryBins, readLibraryView, storeLibraryView };
