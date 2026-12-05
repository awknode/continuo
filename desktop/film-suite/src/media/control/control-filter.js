// "Layers" filter in Media (lane fs-ctrl): all sources, or only the ones with a control layer (any, or a kind).
import { jsx, jsxs } from "react/jsx-runtime";
import { CONTROL_LAYERS } from "./media-control.js";

const LAYER_FILTER_KEY = 'filmSuite.media.layerFilter'
const LAYER_FILTERS = [{ id: '', label: 'All' }, { id: 'any', label: 'With layers' }, ...CONTROL_LAYERS.map(layer => ({ id: layer.id, label: layer.label }))]
const readLayerFilter = () => { try { const v = JSON.parse(window.localStorage.getItem(LAYER_FILTER_KEY) || '""'); return LAYER_FILTERS.some(f => f.id === v) ? v : '' } catch { return '' } }
const storeLayerFilter = value => { try { window.localStorage.setItem(LAYER_FILTER_KEY, JSON.stringify(value)) } catch { /* fine */ } }

// bare (w36-media, HANDWRITING 3): the select alone, its label is the row it sits in (View options), never "Layers: All".
function ControlFilter({ value, onChange, bare = false }) {
  if (bare) return jsx('select', { className: 'fw-select', value, 'aria-label': 'Filter by control layers', 'data-testid': 'media-layer-filter', 'data-active': value ? 'true' : undefined, onChange: event => onChange(event.target.value), children: LAYER_FILTERS.map(f => jsx('option', { value: f.id, children: f.id ? f.label : 'All sources' }, f.id)) })
  return jsxs('label', { className: 'fsp-ctl-filter', 'data-testid': 'media-layer-filter', title: 'Show only sources with control layers (double-click resets)', onDoubleClick: () => onChange(''), children: [
    jsx('span', { children: 'Layers' }, 'l'),
    jsx('select', { className: 'fw-select', value, 'aria-label': 'Filter by control layers', 'data-active': value ? 'true' : undefined, onChange: event => onChange(event.target.value), children: LAYER_FILTERS.map(f => jsx('option', { value: f.id, children: f.label }, f.id || 'all')) }, 's')
  ] })
}

const CONTROL_FILTER_CSS = `
.fsp-ctl-filter select[data-active]{border-color:var(--ui-accent);color:var(--ui-text-primary)}
`

export { CONTROL_FILTER_CSS, ControlFilter, LAYER_FILTERS, readLayerFilter, storeLayerFilter };
