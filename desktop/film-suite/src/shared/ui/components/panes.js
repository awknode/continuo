// One resizable side-pane frame for every workstation area (Image, Shoot).
// Widths are remembered per area and pane; the canvas keeps at least
// FW_CANVAS_MIN_SHARE of the module; a smaller window clamps on read.
import { storageGet, storageSet } from '../../api/storage.js';
import { useLayoutEffect, useState } from '../../util/react.js';
import { jsx } from 'react/jsx-runtime';
import { FwSplitter } from '../primitives/slider.js';

export const FW_CANVAS_MIN_SHARE = 0.4;
export const FW_STRIP_W = 36;
export const FW_PANE_LIMITS = { insp: { min: 220, max: 520 }, dock: { min: 200, max: 480 } };

export const fwStoredWidth = (key, limits) => {
  const v = storageGet(key, null);
  return Number.isFinite(v) && v >= limits.min && v <= limits.max ? Math.round(v) : null;
};

/** Measured width of the frame root (0 until laid out). */
export function useFrameWidth(rootRef) {
  const [fwW, setFwW] = useState(0);
  useLayoutEffect(() => {
    const node = rootRef.current;
    if (!node) return undefined;
    const read = () => setFwW(node.clientWidth);
    read();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(read);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return fwW;
}

/**
 * Pane widths for a frame. `keys` are the storage keys, `defaults(fwW)` the
 * unsized widths, `fixed` the width of non-resizable columns (a tool rail).
 */
export function usePaneWidths({ fwW, keys, defaults, fixed = 0, inspOpen = true, dockOpen = true, limits = FW_PANE_LIMITS }) {
  const [inspW, setInspW] = useState(() => fwStoredWidth(keys.insp, limits.insp));
  const [dockW, setDockW] = useState(() => fwStoredWidth(keys.dock, limits.dock));
  const base = defaults(fwW);
  const narrow = fwW > 0 && fwW < 900;
  const inspShown = inspOpen ? (inspW || base.insp) : FW_STRIP_W;
  const dockShown = dockOpen ? (dockW || base.dock) : FW_STRIP_W;
  const paneMax = (pane, other) => Math.max(limits[pane].min, Math.min(limits[pane].max, Math.floor(fwW * (1 - FW_CANVAS_MIN_SHARE)) - other - fixed));
  const inspMax = paneMax('insp', dockShown);
  const dockMax = paneMax('dock', inspShown);
  const sizePane = (pane, value) => {
    const max = pane === 'insp' ? inspMax : dockMax;
    const next = value === null ? null : Math.round(Math.max(limits[pane].min, Math.min(max, value)));
    if (pane === 'insp') { setInspW(next); storageSet(keys.insp, next); } else { setDockW(next); storageSet(keys.dock, next); }
  };
  const inspCss = inspOpen ? Math.min(inspShown, inspMax) : FW_STRIP_W;
  const dockCss = dockOpen ? Math.min(dockShown, dockMax) : FW_STRIP_W;
  const style = fwW && !narrow ? { '--fw-insp-w': inspCss + 'px', '--fw-dock-w': dockCss + 'px' } : undefined;
  return { narrow, inspShown, dockShown, inspMax, dockMax, inspCss, dockCss, sizePane, style, limits };
}

/** The two drag handles of a frame (hidden while narrow or collapsed). */
export function PaneSplitters({ panes, fwW, inspOpen = true, dockOpen = true, flip = false, inspLabel = 'Controls width', dockLabel = 'Panels width', testids = ['fw-split-insp', 'fw-split-dock'] }) {
  if (!fwW || panes.narrow) return [];
  return [
    inspOpen ? jsx(FwSplitter, { label: inspLabel, testid: testids[0], side: flip ? 'right' : 'left', value: panes.inspCss, min: panes.limits.insp.min, max: panes.inspMax, onSize: n => panes.sizePane('insp', n), onReset: () => panes.sizePane('insp', null) }, 'split-insp') : null,
    dockOpen ? jsx(FwSplitter, { label: dockLabel, testid: testids[1], side: flip ? 'left' : 'right', value: panes.dockCss, min: panes.limits.dock.min, max: panes.dockMax, onSize: n => panes.sizePane('dock', n), onReset: () => panes.sizePane('dock', null) }, 'split-dock') : null
  ];
}
