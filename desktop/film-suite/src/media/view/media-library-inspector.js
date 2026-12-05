// The Media library's inspector (lane w36-media, HANDWRITING 16-21; board D-1 Tafel 4, as on Image, Video and Cut):
// InspectorFrame with the object's NAME as its head (InspectorHead: name 14/600 left, "Type · source" right), the
// preview, then FwSections in the house grammar (icon · title · value right · chevron): Prompt (only when one was
// recorded and it is not just the file name), Settings (PropRow label column; the section is absent when nothing was
// recorded, never "not recorded" rows), Marks, Actions (secondary buttons in one row). ONE primary action in the pinned
// footer, offered only when it does something: Use these settings (recorded settings) or Open in Video (a take);
// an imported picture or a folder file has no primary at all.
import { InspectorFrame, InspectorHead, PropRow, PropValue } from "../../shared/ui/components/inspector.js";
import { FwButton, FwSection } from "../../shared/ui/primitives/slider.js";
import { HermesMark } from "../../shared/ui/hermes-mark.js";
import { useState } from "../../shared/util/react.js";
import { cn } from "@hermes/plugin-sdk";
import { jsx, jsxs } from "react/jsx-runtime";
import { FilmSuiteMediaPreview, MediaCopyPrompt, MediaKeep, MediaOpeningFrame, mediaCanUse, mediaSettingRows, mediaTileLine } from "../feed/normalize-media-item.js";
import { MediaFileActions, MediaFilePreview, mediaFileSeconds, useProbedFile } from "../files/media-file-of.js";
import { MediaFilmAdd } from "../../project/film-add/film-add-key.js";
import { formatBytes, parentPath } from "../../shared/util/paths/is-url.js";
import { clockText, fileTileLine, humanWhen } from "../column/human-when.js";

function useOpenSections() {
  const [open, setOpen] = useState({ prompt: true, settings: true, file: true, marks: true, more: false })
  return [open, id => setOpen(cur => ({ ...cur, [id]: !cur[id] }))]
}

// The facts every item states once, in the Settings / File section (never on the tile, never twice).
function fileRows(file) {
  const rows = []
  const sec = mediaFileSeconds(file)
  // While the length is read the row says "…" (calm loading, GEM-212); a failed read shows no length, no error.
  if (sec) rows.push(['Length', clockText(sec)])
  else if (file.kind === 'video' && file.probe === 'checking') rows.push(['Length', '…'])
  if (file.width && file.height) rows.push(['Size', `${file.width} × ${file.height}`])
  if (file.fps) rows.push(['Rate', `${Math.round(Number(file.fps) * 100) / 100} fps`])
  if (Number(file.bytes) > 0) rows.push(['File', formatBytes(file.bytes)])
  return rows
}

function resultRows(item, when) {
  const rows = []
  const sec = Number(item.settings && item.settings.duration_seconds) || 0
  if (item.kind !== 'image' && sec) rows.push(['Length', clockText(sec)])
  if (item.width && item.height) rows.push(['Size', `${item.width} × ${item.height}`])
  rows.push(['Made by', item.by === 'hermes' ? 'Hermes' : item.targetId === 'filmsuite-import-v1' ? 'Imported' : 'You'])
  return rows
}

function Rows({ rows, testid, probe }) {
  return jsx('div', { className: 'fml-rows', 'data-testid': testid, 'data-probe': probe, children: rows.map(([k, v]) => jsx(PropRow, { label: k, children: jsx(PropValue, { children: v }) }, k)) })
}

/** A finished result (picture, take, generated sound). */
function ResultInspector({ ownerScope, item, label, now, busy, onKeep, onUseSettings, onOpenShoot, onOpenLarge, openingFrame, marks, onClipKeep, extra, onHide }) {
  const [open, toggle] = useOpenSections()
  const settings = item.kind === 'image' && !item.spec ? [] : mediaSettingRows(item)
  // The prompt has its own block even when the name repeats it: the name is cut, the prompt is whole and copyable.
  // An imported picture has no prompt (its "prompt" is the file name): no section for it.
  const promptShown = Boolean(item.prompt && item.prompt.trim()) && item.targetId !== 'filmsuite-import-v1'
  const when = humanWhen(item.finishedAt || item.keptAt, now)
  const primary = mediaCanUse(item) && item.spec
    ? { label: 'Use these settings', title: 'Load prompt, seed, sampling and LoRAs into Image', testid: 'media-use-settings', onClick: () => onUseSettings(item) }
    : item.kind === 'video' && onOpenShoot ? { label: 'Open in Video', title: 'Show this take in Video', testid: 'media-open-shoot', onClick: () => onOpenShoot(item) } : null
  return jsxs(InspectorFrame, { label: 'Details', title: 'Details', testid: 'media-inspector', className: 'fml-insp', onHide, hideTitle: 'Close (Esc)', footer: primary, result: when, children: [
    jsx(InspectorHead, { name: jsxs('span', { className: 'fml-ihead', children: [item.by === 'hermes' ? jsx(HermesMark, { label: 'Made by Hermes', testid: 'media-insp-hermes' }, 'h') : null, jsx('span', { className: 'fml-ihead-t', 'data-testid': 'media-title', 'data-user-text': 'name', title: label, children: label }, 't')] }), meta: mediaTileLine(item), testid: 'media-insp-head' }, 'head'),
    jsx('div', { className: cn('fsp-m-prev fml-prev', item.kind === 'video' && 'is-video'), 'data-testid': 'media-preview', children: jsx(FilmSuiteMediaPreview, { ownerScope, item }) }, 'prev'),
    jsx('div', { className: 'fml-detail', 'data-testid': 'media-detail', 'data-kind': item.kind, children: [
      promptShown ? jsx(FwSection, { id: 'prompt', title: 'Prompt', icon: 'pencil', open: open.prompt, onToggle: () => toggle('prompt'), value: (n => `${n} word${n === 1 ? '' : 's'}`)(item.prompt.trim().split(/\s+/).length), testid: 'media-prompt-block', children: [
        jsx('p', { className: 'fml-prompt select-text', 'data-testid': 'media-prompt', children: item.prompt }, 'p'),
        jsx(MediaCopyPrompt, { text: item.prompt }, 'c')
      ] }, 'prompt') : null,
      jsx(FwSection, { id: 'info', title: 'Info', icon: 'info', open: open.file, onToggle: () => toggle('file'), value: when, children: jsx(Rows, { rows: resultRows(item, when), testid: 'media-info' }) }, 'info'),
      settings.length ? jsx(FwSection, { id: 'settings', title: 'Settings', icon: 'sliders', open: open.settings, onToggle: () => toggle('settings'), value: settings.length + ' recorded', children: jsx(Rows, { rows: settings, testid: 'media-settings' }) }, 'settings') : null,
      marks ? jsx(FwSection, { id: 'marks', title: 'Marks', icon: 'star', open: open.marks, onToggle: () => toggle('marks'), value: [item.kept ? 'Kept' : '', item.rating ? `★ ${item.rating}` : '', item.rejected ? 'Rejected' : ''].filter(Boolean).join(' · ') || 'none', children: marks }, 'marks') : null,
      jsxs('div', { className: 'fml-acts', 'data-testid': 'media-actions', children: [
        jsx(MediaKeep, { item, busy, onKeep: () => onKeep([item]), onClipKeep }, 'k'),
        onOpenLarge ? jsx(FwButton, { className: 'fw-b', 'data-testid': 'media-open-large', title: 'Large view (← → results)', onClick: onOpenLarge, children: 'Open large' }, 'ol') : null,
        jsx(MediaOpeningFrame, { ownerScope, item, openingFrame, testid: 'media-opening-frame' }, 'of')
      ] }, 'acts'),
      // fix-141: a refused "Use as opening frame" says why here (the old detail panel did; w36-media's inspector lost it).
      openingFrame && openingFrame.issue && openingFrame.issue.jobId === item.id
        ? jsx('p', { className: 'fsp-m-hint is-error', role: 'alert', 'data-testid': 'media-opening-frame-issue', children: openingFrame.issue.text }, 'ofi')
        : null,
      jsx(MediaFilmAdd, { ownerScope, item }, 'film'),
      extra
    ] }, 'body')
  ] })
}

/** A file of the artist's folders (picture or video). */
function FileInspector({ file: listed, now, onAction, onOpenLarge, extra, onHide }) {
  const file = useProbedFile(listed) || listed
  const [open, toggle] = useOpenSections()
  const rows = fileRows(file)
  return jsxs(InspectorFrame, { label: 'Details', title: 'Details', testid: 'media-inspector', className: 'fml-insp', onHide, hideTitle: 'Close (Esc)', result: '', children: [
    jsx(InspectorHead, { name: jsx('span', { className: 'fml-ihead-t', 'data-testid': 'media-file-title', 'data-user-text': 'name', title: file.label, children: file.label }), meta: fileTileLine(file), testid: 'media-insp-head' }, 'head'),
    jsx('div', { className: cn('fsp-m-prev fml-prev', file.kind === 'video' && 'is-video'), 'data-testid': 'media-preview', children: jsx(MediaFilePreview, { file }) }, 'prev'),
    jsx('div', { className: 'fml-detail', 'data-testid': 'media-detail', 'data-source': 'file', 'data-kind': file.kind, children: [
      jsx(FwSection, { id: 'file', title: 'File', icon: 'folder', open: open.file, onToggle: () => toggle('file'), value: humanWhen(Number(file.modified) * 1000, now), children: [
        jsx(Rows, { rows, testid: 'media-file-meta', probe: file.probe || (file.kind === 'video' ? 'known' : undefined) }, 'r'),
        jsx(PropRow, { label: 'Folder', top: true, children: jsx(PropValue, { wrap: true, title: parentPath(file.path), children: parentPath(file.path) }) }, 'p')
      ] }, 'file'),
      jsx('div', { className: 'fml-acts', children: jsx(MediaFileActions, { file, onAction, onOpenLarge }) }, 'acts'),
      extra
    ] }, 'body')
  ] })
}

const LIBRARY_INSPECTOR_CSS = `
.fml-insp .fw-ins-head{align-items:center}
.fml-ihead{display:flex;align-items:center;gap:6px;min-width:0}
.fml-ihead-t{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fml-prev{margin:0;border-bottom:1px solid var(--fw-line);background:var(--fw-stage);aspect-ratio:16/10;display:flex;align-items:center;justify-content:center;overflow:hidden}
.fml-prev img,.fml-prev video{max-width:100%;max-height:100%;object-fit:contain;display:block}
.fml-detail{display:flex;flex-direction:column;min-width:0}
.fml-rows{display:flex;flex-direction:column;gap:4px}
.fml-prompt{margin:0 0 6px;color:var(--fw-t1);white-space:pre-wrap;overflow-wrap:anywhere;line-height:var(--fw-lh,1rem)}
.fml-acts{display:flex;flex-wrap:wrap;gap:6px;padding:10px 12px;border-top:1px solid var(--fw-line)}
.fml-acts .fsp-m-actions{display:flex;flex-wrap:wrap;gap:6px;padding:0;margin:0}
/* approval 3: every action in the row is one secondary button (FwButton secondary), none emphasized */
.fml-acts .fsp-m-btn,.fml-acts .fsp-m-keep,.fml-acts .fw-btn{display:inline-flex;align-items:center;gap:6px;height:var(--fw-ctl-h);min-height:0;margin:0;padding:0 10px;box-sizing:border-box;border-radius:var(--fw-r1);border:1px solid var(--fw-line-2);background:var(--fw-s1);color:var(--fw-t1);font:inherit;font-size:var(--fw-fs);font-weight:400;box-shadow:none}
.fml-acts .fsp-m-keep.is-kept{border-color:var(--fw-line-2);background:var(--fw-s1);font-weight:400}
.fml-acts .fw-ic{width:var(--fw-hmark,.875rem);height:var(--fw-hmark,.875rem)}
.fml-insp .fsp-ctl-panel{padding:10px 12px;border-top:1px solid var(--fw-line)}
.fml-insp .fsp-m-marks{padding:0}
`

export { FileInspector, LIBRARY_INSPECTOR_CSS, ResultInspector };
