// The artist's marks on one result, in the detail panel and the large view:
// Rating 1-5 (keys 1-5, 0 clears), Reject (X), tags. Keep has its own control
// (MediaKeep). Shown only when the marks store answers (a newer backend).
import { useState } from "../../shared/util/react.js";
import { jsx, jsxs } from "react/jsx-runtime";

const MEDIA_MARKS_CSS = `
.fsp-m-marks{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;min-width:0}
.fsp-m-rate{display:inline-flex;align-items:center;gap:2px}
.fsp-m-rate button,.fsp-m-rej,.fsp-m-tag button{height:24px;min-width:24px;border:1px solid var(--fw-line-strong);border-radius:3px;background:transparent;color:var(--ui-text-secondary);font:inherit;font-size:var(--fw-fs,.75rem);cursor:pointer;padding:0 6px;font-variant-numeric:tabular-nums}
.fsp-m-rate button{border-color:transparent;font-size:var(--fw-fs-title,.875rem);min-width:24px;padding:0 3px;color:var(--ui-text-primary)}
.fsp-m-rate button:hover{border-color:var(--fw-line-strong)}
.fsp-m-rate button[aria-pressed=true]{color:var(--ui-text-primary)}
.fsp-m-rej[aria-pressed=true]{border-color:var(--ui-red);color:var(--ui-red);font-weight:600}
.fsp-m-rate button:focus-visible,.fsp-m-rej:focus-visible,.fsp-m-tag button:focus-visible,.fsp-m-tagin:focus-visible{outline:2px solid var(--ui-accent);outline-offset:1px}
.fsp-m-mlabel{font-size:var(--fw-fs,.75rem);color:var(--fsp-m-fg2,var(--ui-text-secondary))}
.fsp-m-tags{display:inline-flex;flex-wrap:wrap;align-items:center;gap:4px;min-width:0}
.fsp-m-tag{display:inline-flex;align-items:center;gap:2px;height:24px;padding:0 0 0 7px;border:1px solid var(--fw-line);border-radius:3px;font-size:var(--fw-fs,.75rem);color:var(--ui-text-primary)}
.fsp-m-tag button{border:0;min-width:22px;height:22px;padding:0 4px}
.fsp-m-tagin{width:96px;height:24px;border:1px solid var(--fw-line-strong);border-radius:3px;background:var(--fw-track);color:var(--ui-text-primary);font:inherit;font-size:var(--fw-fs,.75rem);padding:0 6px}
`

function MediaMarksBar({ item, onMark, testid = 'media-marks' }) {
  const [tag, setTag] = useState('')
  if (!item || !onMark) return null
  const rating = item.rating || 0
  const tags = item.tags || []
  const addTag = () => {
    const text = tag.split(/\s+/).filter(Boolean).join(' ').slice(0, 40)
    setTag('')
    if (text && !tags.some(t => t.toLowerCase() === text.toLowerCase())) onMark([{ item_id: item.id, tags: [...tags, text] }])
  }
  return jsxs('div', { className: 'fsp-m-marks', 'data-testid': testid, 'data-rating': rating, 'data-rejected': item.rejected ? 'true' : 'false', children: [
    jsxs('span', { className: 'fsp-m-rate', role: 'group', 'aria-label': 'Rating', children: [
      jsx('span', { className: 'fsp-m-mlabel', title: 'Double-click clears the rating', onDoubleClick: () => onMark([{ item_id: item.id, rating: 0 }]), children: 'Rating' }, 'l'),
      ...[1, 2, 3, 4, 5].map(n => jsx('button', { type: 'button', 'data-rate': n, 'aria-pressed': n <= rating, 'aria-label': `Rate ${n} of 5`, title: n === rating ? 'Clear rating (0)' : `Rate ${n} of 5 (${n})`, onClick: () => onMark([{ item_id: item.id, rating: n === rating ? 0 : n }]), children: n <= rating ? '★' : '☆' }, n))
    ] }, 'r'),
    jsx('button', { type: 'button', className: 'fsp-m-rej', 'data-testid': testid + '-reject', 'aria-pressed': Boolean(item.rejected), title: item.rejected ? 'Rejected (X brings it back)' : 'Reject: hide it from every view but Rejected (X)', onClick: () => onMark([{ item_id: item.id, rejected: !item.rejected }]), children: item.rejected ? 'Rejected' : 'Reject' }, 'x'),
    jsxs('span', { className: 'fsp-m-tags', role: 'group', 'aria-label': 'Tags', children: [
      ...tags.map(t => jsxs('span', { className: 'fsp-m-tag', 'data-testid': testid + '-tag', 'data-user-text': 'tag', children: [t, jsx('button', { type: 'button', 'aria-label': `Remove tag ${t}`, title: `Remove tag ${t}`, onClick: () => onMark([{ item_id: item.id, tags: tags.filter(x => x !== t) }]), children: '✕' }, 'x')] }, t)),
      tags.length < 20 ? jsx('input', { className: 'fsp-m-tagin', style: { fontSize: 'var(--fw-fs,.75rem)', height: 24, borderRadius: 3 }, 'data-testid': testid + '-tag-input', 'aria-label': 'Add a tag', placeholder: 'Add tag', maxLength: 40, value: tag, onChange: event => setTag(event.target.value),
        onKeyDown: event => { if (event.key === 'Enter') { event.preventDefault(); addTag() } else if (event.key === 'Escape' && tag) { event.stopPropagation(); setTag('') } }, onBlur: () => { if (tag.trim()) addTag() } }, 'in') : null
    ] }, 't')
  ] })
}

export { MEDIA_MARKS_CSS, MediaMarksBar };
