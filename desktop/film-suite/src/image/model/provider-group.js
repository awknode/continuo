// w6-gptimage: the provider-group part of the Image model menu. A family the
// catalog serves through a subscription provider (GPT Image via ChatGPT (Codex))
// carries `provider_group`; its rows sit after the local models under their own
// heading, in both the runnable list and the "Not available" fold. Local rows
// render exactly as before (no heading, same order).
import { jsx } from "react/jsx-runtime";

const imageProviderGroup = (modelCatalog, familyId) => {
  const family = modelCatalog && Array.isArray(modelCatalog.families) ? modelCatalog.families.find(f => f.id === familyId) : null
  const g = family && family.provider_group
  return g && typeof g.id === 'string' && typeof g.label === 'string' ? { id: g.id, label: g.label, billing: g.billing || '', connected: g.connected === true } : null
}

// Rows keep their order; grouped rows move after the local ones (stable).
const imageGroupRows = (modelCatalog, rows) => {
  const local = rows.filter(row => !imageProviderGroup(modelCatalog, row.id))
  return [...local, ...rows.filter(row => imageProviderGroup(modelCatalog, row.id))]
}

// The option nodes of one list with a heading before each provider group.
function imageGroupedOptions(modelCatalog, rows, option) {
  const out = []
  let current = null
  for (const row of imageGroupRows(modelCatalog, rows)) {
    const group = imageProviderGroup(modelCatalog, row.id)
    if (group && group.id !== current) {
      out.push(jsx('div', { role: 'presentation', className: 'fim-model-group', 'data-testid': 'fim-model-group', 'data-group': group.id, 'data-billing': group.billing, 'data-connected': group.connected ? 'true' : 'false',
        title: group.connected ? `${group.label} · billed to your subscription` : `${group.label} · Not connected`,
        style: { minHeight: 'var(--fw-ctl-h-sm,24px)', display: 'flex', alignItems: 'center', padding: '6px 8px 2px', fontSize: 'var(--fw-fs-meta,.6875rem)', color: 'var(--ui-text-secondary)', borderTop: '1px solid var(--fw-line)' },
        children: group.label }, 'group:' + group.id))
      current = group.id
    }
    out.push(option(row))
  }
  return out
}

export { imageGroupRows, imageGroupedOptions, imageProviderGroup };
