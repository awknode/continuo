// One block for the detail panel and the large view (lane fs-ctrl): Extract ▸ layers, the layers of this
// source grouped under it, and the large layer view (overlay / side by side) with the layer's own marks.
import { useState } from "../../shared/util/react.js";
import { jsx, jsxs } from "react/jsx-runtime";
import { useMediaMarks, withMarks, writeMediaMarks } from "../feed/media-marks.js";
import { MEDIA_MARKS_CSS, MediaMarksBar } from "../view/media-marks-bar.js";
import { CONTROL_CSS, ControlExtract, ControlLayers, controlSource, layersOf, useControl } from "./media-control.js";
import { ControlViewer } from "./control-viewer.js";

function ControlPanel({ ownerScope, item, testid = 'media-control' }) {
  const [open, setOpen] = useState(null)
  const control = useControl(ownerScope)
  const marks = useMediaMarks(ownerScope)
  const onMark = marks.state === 'ok' ? changes => void writeMediaMarks(ownerScope, changes) : null
  const source = controlSource(item)
  if (!source || !(item.kind === 'video' || item.kind === 'image')) return null
  // The open layer is re-read from the store, so a mark written in the viewer shows at once.
  const live = open ? layersOf(control, source.key).find(layer => layer.id === open.id) || open : null
  const layer = live ? withMarks(live, marks) : null
  return jsxs('div', { className: 'fsp-ctl-panel', 'data-testid': testid, children: [
    jsx('style', { children: CONTROL_CSS }, 'css'),
    jsx(ControlExtract, { ownerScope, item, testid: testid + '-extract' }, 'x'),
    jsx(ControlLayers, { ownerScope, item, testid: testid + '-layers', selectedId: open ? open.id : '', onOpenLayer: next => setOpen(next) }, 'l'),
    layer ? jsx(ControlViewer, { ownerScope, layer, source: item, onClose: () => setOpen(null), marks: onMark ? jsxs('div', { className: 'fsp-ctl-marks', children: [
      jsx('style', { children: MEDIA_MARKS_CSS }, 'c'),
      jsx('button', { type: 'button', className: 'fsp-m-btn is-small fw-b', 'data-testid': 'ctl-view-keep', 'aria-pressed': Boolean(layer.kept), title: layer.kept ? 'Unkeep (K)' : 'Keep this layer (K)', onClick: () => onMark([{ item_id: layer.id, kept: !layer.kept }]), children: layer.kept ? '⚑ Kept' : 'Keep' }, 'k'),
      jsx(MediaMarksBar, { item: layer, onMark, testid: 'ctl-view-marks' }, 'm')
    ] }) : null, onMark }, 'v') : null
  ] })
}

// Tiles: how many layers a source has (a badge), and whether it has the layer the filter asks for.
function layerCount(control, item) {
  const source = controlSource(item)
  return source ? layersOf(control, source.key).length : 0
}
function hasLayer(control, item, want) {
  if (!want) return true
  const source = controlSource(item)
  const layers = source ? layersOf(control, source.key) : []
  return want === 'any' ? layers.length > 0 : layers.some(layer => layer.layer === want)
}

export { ControlPanel, hasLayer, layerCount };
